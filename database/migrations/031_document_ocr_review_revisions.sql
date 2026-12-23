-- 031_document_ocr_review_revisions.sql
-- Immutable clinical review history with separate machine extraction and original file.
CREATE TABLE patient_document_ocr_reviews (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_version_id UUID NOT NULL REFERENCES patient_document_versions(id) ON DELETE RESTRICT,
    revision_number INTEGER NOT NULL CHECK (revision_number > 0),
    previous_review_id UUID NULL,
    source_ocr_execution_id UUID NULL REFERENCES agent_executions(id) ON DELETE RESTRICT,
    source_text_hash CHAR(64) NOT NULL CHECK (source_text_hash ~ '^[0-9a-f]{64}$'),
    reviewer_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    decision VARCHAR(12) NOT NULL CHECK (decision IN ('reviewed', 'corrected')),
    effective_text TEXT NOT NULL CHECK (length(btrim(effective_text)) BETWEEN 1 AND 100000),
    effective_lines JSONB NOT NULL CHECK (jsonb_typeof(effective_lines) = 'array'),
    verified_type VARCHAR(20) NULL CHECK (verified_type IN ('lab_result', 'prescription', 'radiology', 'medical_report')),
    verified_date DATE NULL,
    reason TEXT NULL CHECK (length(reason) <= 1000),
    requires_reindex BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (document_version_id, revision_number),
    UNIQUE (document_version_id, id),
    FOREIGN KEY (document_version_id, previous_review_id)
        REFERENCES patient_document_ocr_reviews(document_version_id, id) ON DELETE RESTRICT,
    CHECK ((revision_number=1) = (previous_review_id IS NULL)),
    CHECK (decision <> 'corrected' OR (reason IS NOT NULL AND length(btrim(reason)) > 0))
);

CREATE FUNCTION reject_document_ocr_review_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'patient_document_ocr_reviews is append-only' USING ERRCODE='23001';
END;
$$;
CREATE TRIGGER trg_document_ocr_review_immutable BEFORE UPDATE OR DELETE ON patient_document_ocr_reviews
FOR EACH ROW EXECUTE FUNCTION reject_document_ocr_review_mutation();

COMMENT ON TABLE patient_document_ocr_reviews IS 'Doctor-attributed immutable review/correction revisions. Raw OCR remains in patient_document_versions. requires_reindex gates stale evidence pending a confirmed replacement.';

-- One ordinary patient notification per document and terminal milestone.
CREATE UNIQUE INDEX uq_document_notification_milestone
ON notifications(recipient_user_id, related_entity_id, (metadata->>'document_milestone'))
WHERE related_entity_type='patient_document' AND metadata ? 'document_milestone';
