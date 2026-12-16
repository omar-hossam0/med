-- =============================================================================
-- Medora Healthcare — Migration 029: revocation retry timestamp
-- =============================================================================
-- The document worker revokes a deleted document's vectors from the RAG service.
-- Until that succeeds, Medical AI is blocked for the patient (409
-- rag_revocation_pending), so the revocation must NEVER be abandoned.
--
-- The previous query stopped after DOCUMENT_MAX_RAG_ATTEMPTS (3) failures. A RAG
-- outage longer than three ticks left the row permanently stuck: vectors still
-- indexed, rag_deleted_at NULL, and the patient's Medical AI blocked forever.
--
-- Retries are now unbounded with exponential backoff, which needs to know when
-- the last attempt happened. `rag_delete_attempts` alone cannot express that.
--
-- Additive only; no data rewrite.
-- =============================================================================

ALTER TABLE patient_documents
    ADD COLUMN IF NOT EXISTS rag_delete_last_attempt_at TIMESTAMPTZ NULL;

COMMENT ON COLUMN patient_documents.rag_delete_last_attempt_at IS
    'When the worker last tried to revoke this document from the RAG service. Drives the retry backoff.';
