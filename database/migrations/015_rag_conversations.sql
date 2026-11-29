-- =============================================================================
-- Medora Healthcare — Migration 015: Patient-scoped RAG conversations
-- =============================================================================
-- The Medical AI Assistant asks questions about one selected patient and keeps
-- a conversation history per patient. rag_queries previously recorded only the
-- asking clinician, so a question could not be attributed to a patient and
-- there was no way to group a thread.
--
-- Added:
--   rag_queries.patient_user_id — the patient the question is about. NULL for
--     library-only questions that are not about a specific record.
--   rag_queries.conversation_id — groups consecutive questions into a thread.
--
-- ON DELETE CASCADE for patient_user_id: a query log is not an audit record
-- (audit_logs holds that), and erasing a patient should erase the questions
-- asked about them rather than block the delete behind a RESTRICT.
--
-- The CHECK keeps the model honest: a thread cannot exist without a patient.
--
-- Do NOT add BEGIN/COMMIT: the migration runner wraps this file and its
-- schema_migrations row in one transaction.
-- =============================================================================

ALTER TABLE rag_queries
  ADD COLUMN IF NOT EXISTS patient_user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS conversation_id uuid;

ALTER TABLE rag_queries
  DROP CONSTRAINT IF EXISTS rag_queries_conversation_patient_check;

ALTER TABLE rag_queries
  ADD CONSTRAINT rag_queries_conversation_patient_check
  CHECK (conversation_id IS NULL OR patient_user_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS idx_rag_queries_patient
  ON rag_queries (patient_user_id, created_at DESC)
  WHERE patient_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rag_queries_conversation
  ON rag_queries (conversation_id, created_at)
  WHERE conversation_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Citations may now quote a patient record, not only a reference chunk.
--
-- A patient-scoped answer must be able to cite the record it relied on, and a
-- patient excerpt has no reference_chunks row. chunk_id therefore becomes
-- nullable, and source_type records which kind of evidence the row holds.
-- The CHECK keeps the two shapes mutually exclusive: a reference citation
-- always names a chunk, a record citation always names its source.
-- ---------------------------------------------------------------------------

ALTER TABLE rag_citations ALTER COLUMN chunk_id DROP NOT NULL;

ALTER TABLE rag_citations
  ADD COLUMN IF NOT EXISTS source_type varchar(20) NOT NULL DEFAULT 'reference',
  ADD COLUMN IF NOT EXISTS source_label text;

ALTER TABLE rag_citations
  DROP CONSTRAINT IF EXISTS rag_citations_source_check;

ALTER TABLE rag_citations
  ADD CONSTRAINT rag_citations_source_check
  CHECK (
    (source_type = 'reference' AND chunk_id IS NOT NULL)
    OR (source_type = 'patient_record' AND source_label IS NOT NULL)
  );

-- ---------------------------------------------------------------------------
-- answer_status was varchar(20), but its own vocabulary contains
-- 'insufficient_evidence' (21 characters). Every honest "no evidence" answer
-- therefore failed with 22001 instead of being stored. Widen it to fit the
-- vocabulary the service already writes.
-- ---------------------------------------------------------------------------

ALTER TABLE rag_queries ALTER COLUMN answer_status TYPE varchar(32);
