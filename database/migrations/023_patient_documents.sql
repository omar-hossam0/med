-- =============================================================================
-- Medora Healthcare — Migration 022: Patient Medical Documents + OCR
-- =============================================================================
-- Adds the storage and provenance model for a patient-uploaded medical
-- document, its immutable file versions and its OCR output.
--
-- WHY THIS MIGRATION EXISTS
-- `agent_executions` could not represent the primary OCR use case. Its CHECK
-- constraints are mutually exclusive for a patient upload:
--   * `ocr_extraction` / `digital_text_extraction` REQUIRE a
--     reference_document_version_id and FORBID patient_user_id (008:308-322);
--   * every other agent_code REQUIRES a consultation_id (008:334).
-- A patient uploading a lab result has a patient but no consultation, so it
-- satisfied neither family. This migration adds a `patient_document_ocr` code
-- that is patient-scoped, consultation-free and document-scoped, and points it
-- at the version it processed.
--
-- WHAT THIS FILE MUST NOT DO
--   * No BEGIN/COMMIT — the migration runner owns the transaction.
--   * No DROP TABLE, no data rewrite, no change to migrations 001-020.
--   * No blanket CASCADE: clinical history and approval data are preserved, so
--     every FK here is ON DELETE RESTRICT. A document is retired, never deleted
--     out from under a citation.
--
-- CLINICAL CONTENT
-- `patient_document_versions.ocr_raw_text` and `ocr_lines` are clinical content.
-- They must never be copied into `audit_logs.before_state/after_state/metadata`
-- or into application logs.
-- =============================================================================


-- -----------------------------------------------------------------------------
-- 1. patient_documents — one logical document, owned by a patient
-- -----------------------------------------------------------------------------
CREATE TABLE patient_documents (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- The patient the document belongs to. Never derived from the request body:
    -- the backend resolves it from the authenticated session or from a verified
    -- care relationship.
    patient_user_id      UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,

    -- Who actually uploaded it. A doctor may upload on a patient's behalf, so
    -- this is deliberately separate from patient_user_id.
    uploaded_by_user_id  UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,

    -- The HUMAN's confirmed type. Mandatory: making it optional would let the
    -- model's guess become the record, which violates the RAG contract's
    -- human-in-the-loop rule. `session_report` is intentionally absent — it is
    -- Backend-only and a browser must never be able to select it.
    user_selected_type   VARCHAR(20) NOT NULL
        CONSTRAINT patient_documents_user_type_check
        CHECK (user_selected_type IN ('lab_result', 'prescription', 'radiology', 'medical_report')),

    user_selected_date   DATE NULL,
    title                VARCHAR(300) NULL,

    -- State machine. `upload_failed` is reachable when object storage rejects
    -- the write after the row committed; the user can retry from there.
    status               VARCHAR(20) NOT NULL DEFAULT 'uploaded'
        CONSTRAINT patient_documents_status_check
        CHECK (status IN (
            'uploaded',
            'upload_failed',
            'ocr_pending',
            'ocr_running',
            'ocr_succeeded',
            'ocr_failed',
            'rag_pending',
            'rag_indexed',
            'rag_failed',
            'deleted'
        )),

    current_version_id   UUID NULL,  -- FK added in section 3 (circular dependency)

    -- Attempt counters. The job runner enforces a maximum of 3 OCR and 3 RAG
    -- attempts; keeping the counters here avoids a MAX() over agent_executions
    -- inside the claim query.
    ocr_attempts         INTEGER NOT NULL DEFAULT 0
        CONSTRAINT patient_documents_ocr_attempts_check CHECK (ocr_attempts >= 0),
    rag_attempts         INTEGER NOT NULL DEFAULT 0
        CONSTRAINT patient_documents_rag_attempts_check CHECK (rag_attempts >= 0),

    -- When the RAG handoff was last attempted. Reconciliation uses this to
    -- decide that a `rag_pending` document has been pending too long, because
    -- midecalRag exposes no status endpoint to ask.
    rag_requested_at     TIMESTAMPTZ NULL,
    rag_error_code       VARCHAR(80) NULL,
    rag_error_message    TEXT NULL,

    deleted_at           TIMESTAMPTZ NULL,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- A document is either live or soft-deleted, never both half-way.
    CONSTRAINT patient_documents_deleted_consistency_check
        CHECK ((status = 'deleted') = (deleted_at IS NOT NULL))
);

COMMENT ON TABLE patient_documents IS
    'IMPLEMENTED (migration 022). A patient-uploaded medical document. Soft-deleted via status/deleted_at so citations and the audit trail survive.';
COMMENT ON COLUMN patient_documents.user_selected_type IS
    'The human-confirmed document type. Always wins over the OCR model guess, which is stored separately on the version.';
COMMENT ON COLUMN patient_documents.status IS
    'uploaded | upload_failed | ocr_pending | ocr_running | ocr_succeeded | ocr_failed | rag_pending | rag_indexed | rag_failed | deleted';

CREATE INDEX idx_patient_documents_patient
    ON patient_documents (patient_user_id, created_at DESC);
CREATE INDEX idx_patient_documents_uploader
    ON patient_documents (uploaded_by_user_id);
-- Partial indexes: the queue only ever scans one pending state, so a full-table
-- index on `status` would be larger and less selective for no benefit.
CREATE INDEX idx_patient_documents_ocr_queue
    ON patient_documents (created_at)
    WHERE status = 'ocr_pending';
CREATE INDEX idx_patient_documents_rag_queue
    ON patient_documents (rag_requested_at)
    WHERE status = 'rag_pending';

CREATE TRIGGER trg_patient_documents_updated_at
    BEFORE UPDATE ON patient_documents
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();


-- -----------------------------------------------------------------------------
-- 2. patient_document_versions — immutable file + its OCR result
-- -----------------------------------------------------------------------------
CREATE TABLE patient_document_versions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id           UUID NOT NULL
        REFERENCES patient_documents (id) ON DELETE RESTRICT,
    version_number        INTEGER NOT NULL
        CONSTRAINT patient_document_versions_number_check CHECK (version_number > 0),

    -- Object storage pointer. The key is generated by the server from
    -- (patient, document, version) so a path-traversal attempt is structurally
    -- impossible; the client never supplies it.
    file_storage_provider VARCHAR(50) NOT NULL,
    file_key              TEXT NOT NULL,
    file_checksum_sha256  CHAR(64) NOT NULL
        CONSTRAINT patient_document_versions_checksum_check
        CHECK (file_checksum_sha256 ~ '^[0-9a-f]{64}$'),
    mime_type             VARCHAR(100) NOT NULL,
    file_size_bytes       BIGINT NOT NULL
        CONSTRAINT patient_document_versions_size_check CHECK (file_size_bytes > 0),
    page_count            INTEGER NULL
        CONSTRAINT patient_document_versions_page_count_check
        CHECK (page_count IS NULL OR page_count > 0),

    -- OCR output, exactly the frozen cross-team contract fields. Stored
    -- separately from the user's choices so a disagreement is auditable.
    ocr_raw_text          TEXT NULL,
    ocr_lines             JSONB NULL
        CONSTRAINT patient_document_versions_lines_check
        CHECK (ocr_lines IS NULL OR jsonb_typeof(ocr_lines) = 'array'),
    ocr_detected_doc_type VARCHAR(20) NULL
        CONSTRAINT patient_document_versions_detected_type_check
        CHECK (ocr_detected_doc_type IS NULL
               OR ocr_detected_doc_type IN ('lab_result', 'prescription', 'radiology', 'medical_report')),
    ocr_extracted_date    DATE NULL,
    ocr_engine            VARCHAR(40) NULL,
    ocr_execution_id      UUID NULL
        REFERENCES agent_executions (id) ON DELETE RESTRICT,
    ocr_error_code        VARCHAR(80) NULL,
    ocr_error_message     TEXT NULL,

    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT patient_document_versions_document_version_key
        UNIQUE (document_id, version_number),
    -- Supports the composite FK from patient_documents.current_version_id, which
    -- is what stops a document pointing at another document's version.
    CONSTRAINT patient_document_versions_document_id_id_key
        UNIQUE (document_id, id)
);

COMMENT ON TABLE patient_document_versions IS
    'IMPLEMENTED (migration 022). One immutable file version and its OCR output. A re-upload creates version N+1, never a second version 1.';
COMMENT ON COLUMN patient_document_versions.ocr_raw_text IS
    'CLINICAL CONTENT. Never copy into audit_logs or application logs.';
COMMENT ON COLUMN patient_document_versions.file_checksum_sha256 IS
    'SHA-256 of the stored bytes. The OCR job refuses to process a file whose checksum no longer matches.';

CREATE INDEX idx_patient_document_versions_document
    ON patient_document_versions (document_id, version_number DESC);
CREATE INDEX idx_patient_document_versions_execution
    ON patient_document_versions (ocr_execution_id)
    WHERE ocr_execution_id IS NOT NULL;


-- -----------------------------------------------------------------------------
-- 3. current_version_id — same-document integrity
-- -----------------------------------------------------------------------------
-- The composite FK is deliberate. A plain FK to patient_document_versions(id)
-- would let document A claim document B's version as its current one. Requiring
-- (document_id, id) to match makes that unrepresentable.
-- MATCH SIMPLE (the default) means the constraint is skipped while
-- current_version_id is NULL, which is the correct state between insert and
-- first version write.
ALTER TABLE patient_documents
    ADD CONSTRAINT patient_documents_current_version_fk
    FOREIGN KEY (id, current_version_id)
    REFERENCES patient_document_versions (document_id, id)
    ON DELETE RESTRICT;


-- -----------------------------------------------------------------------------
-- 4. File fields are immutable once written
-- -----------------------------------------------------------------------------
-- The checksum only proves anything if the row it describes cannot be edited
-- afterwards. OCR columns stay mutable: they are populated by the job.
CREATE OR REPLACE FUNCTION enforce_patient_document_file_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.document_id      IS DISTINCT FROM OLD.document_id
       OR NEW.version_number IS DISTINCT FROM OLD.version_number
       OR NEW.file_storage_provider IS DISTINCT FROM OLD.file_storage_provider
       OR NEW.file_key      IS DISTINCT FROM OLD.file_key
       OR NEW.file_checksum_sha256 IS DISTINCT FROM OLD.file_checksum_sha256
       OR NEW.mime_type     IS DISTINCT FROM OLD.mime_type
       OR NEW.file_size_bytes IS DISTINCT FROM OLD.file_size_bytes
    THEN
        RAISE EXCEPTION
            'patient_document_versions: the stored file identity is immutable; create a new version instead'
            USING ERRCODE = '23001';
    END IF;
    RETURN NEW;
END;
$$;

COMMENT ON FUNCTION enforce_patient_document_file_immutability() IS
    'Refuses edits to the file pointer, checksum, MIME type, size or version number. OCR columns remain mutable.';

CREATE TRIGGER trg_patient_document_versions_file_immutable
    BEFORE UPDATE ON patient_document_versions
    FOR EACH ROW EXECUTE FUNCTION enforce_patient_document_file_immutability();


-- -----------------------------------------------------------------------------
-- 5. agent_executions — a new patient-scoped, consultation-free OCR code
-- -----------------------------------------------------------------------------
-- Additive: the four extraction CHECKs from 008 do not mention the new code, so
--   extraction_source_check          does not constrain it,
--   extraction_engine_check          does not require an engine,
--   extraction_no_patient_check      does not forbid a patient,
--   extraction_no_consultation_check does not forbid a null consultation.
-- Only the two constraints below have to change.

ALTER TABLE agent_executions
    DROP CONSTRAINT agent_executions_agent_code_check,
    ADD CONSTRAINT agent_executions_agent_code_check
        CHECK (agent_code IN (
            'speech_to_text',
            'agent_1_report_generation',
            'agent_2_profile_organization',
            'agent_3_follow_up_scheduling',
            'ocr_extraction',
            'digital_text_extraction',
            'patient_document_ocr'
        ));

ALTER TABLE agent_executions
    DROP CONSTRAINT agent_executions_consultation_required_check,
    ADD CONSTRAINT agent_executions_consultation_required_check
        CHECK (agent_code IN ('ocr_extraction', 'digital_text_extraction', 'patient_document_ocr')
               OR consultation_id IS NOT NULL);

ALTER TABLE agent_executions
    ADD COLUMN patient_document_version_id UUID NULL
        REFERENCES patient_document_versions (id) ON DELETE RESTRICT;

-- Biconditional, mirroring the extraction family: the new code MUST carry a
-- version, and no other code may.
ALTER TABLE agent_executions
    ADD CONSTRAINT agent_executions_patient_document_source_check
        CHECK ((agent_code = 'patient_document_ocr') = (patient_document_version_id IS NOT NULL));

COMMENT ON COLUMN agent_executions.patient_document_version_id IS
    'Set only for agent_code = patient_document_ocr. Points at the exact file version that was processed, so a re-upload cannot be confused with the original run.';

CREATE INDEX idx_agent_executions_patient_document_version
    ON agent_executions (patient_document_version_id)
    WHERE patient_document_version_id IS NOT NULL;
