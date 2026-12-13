-- =============================================================================
-- Medora Healthcare — Migration 024: RAG deletion synchronization
-- =============================================================================
-- A patient can delete a document at any time. PostgreSQL soft-deletes it
-- immediately (the row stops being visible), but the vectors in Qdrant are
-- owned by the Medical RAG service and can only be removed by calling it.
--
-- That call can fail: the RAG service may be down, slow, or restarting. The
-- deletion therefore has to be DURABLE - the intent must survive a process
-- restart and be retried by the existing document worker, exactly like OCR and
-- ingestion already are. These four columns are that intent.
--
-- WHY NOT REUSE rag_error_code / rag_requested_at
-- -----------------------------------------------
-- Those describe the INGESTION attempt. A document can be indexed successfully
-- and then deleted, so overloading them would make "indexed but revoked" and
-- "never indexed" indistinguishable.
--
-- WHAT THIS FILE MUST NOT DO
--   * No BEGIN/COMMIT - the migration runner owns the transaction.
--   * No DROP, no data rewrite, no change to migrations 001-023.
--   * No new deletion policy: this tracks synchronization only. Original-file
--     retention and audit history remain governed by the existing policy.
-- =============================================================================

ALTER TABLE patient_documents
    ADD COLUMN IF NOT EXISTS rag_delete_requested_at TIMESTAMPTZ NULL,
    ADD COLUMN IF NOT EXISTS rag_delete_attempts     INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS rag_delete_error_code   VARCHAR(80) NULL,
    ADD COLUMN IF NOT EXISTS rag_deleted_at          TIMESTAMPTZ NULL;

COMMENT ON COLUMN patient_documents.rag_delete_requested_at IS
    'When the application asked for the vectors to be revoked. NULL = never asked.';
COMMENT ON COLUMN patient_documents.rag_deleted_at IS
    'When the RAG service CONFIRMED the vectors are gone. NULL means the revocation is still owed.';
COMMENT ON COLUMN patient_documents.rag_delete_error_code IS
    'Last sanitized revocation failure. Never contains provider text or clinical content.';

-- A revoked document is not "indexed" any more. The status column already has a
-- 'deleted' member; this CHECK keeps the two timestamps consistent with it so a
-- half-applied revocation cannot masquerade as complete.
ALTER TABLE patient_documents
    ADD CONSTRAINT patient_documents_rag_delete_consistency_check
    CHECK (rag_deleted_at IS NULL OR rag_delete_requested_at IS NOT NULL);

ALTER TABLE patient_documents
    ADD CONSTRAINT patient_documents_rag_delete_attempts_check
    CHECK (rag_delete_attempts >= 0);

-- The worker scans only rows that still owe a revocation.
CREATE INDEX idx_patient_documents_rag_delete_queue
    ON patient_documents (rag_delete_requested_at)
    WHERE rag_delete_requested_at IS NOT NULL AND rag_deleted_at IS NULL;
