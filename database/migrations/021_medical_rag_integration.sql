-- =============================================================================
-- Medora Healthcare — Migration 021: Python Medical RAG integration
-- =============================================================================
-- The patient-scoped Medical AI now has TWO engines behind one UI:
--
--   1. the existing Express lexical reference retrieval
--      (POST /api/reference/rag/query, migration 012 + 015), and
--   2. the Python Medical RAG service reached through the Express gateway
--      (POST /api/doctor/patients/:id/rag/ask and .../rag/summary).
--
-- They are not the same thing and must never be presented as one. An answer
-- generated from the patient's own indexed documents is not a verbatim
-- reference excerpt, and a reference chunk citation is not a patient document.
--
-- This migration makes the difference storable without touching either
-- existing workflow.
--
-- Added to rag_queries:
--   engine      — which retrieval engine produced the row. Defaults to the
--                 existing lexical path so every row written before this
--                 migration keeps its true meaning.
--   request_id  — the correlation id echoed by the RAG service, so an operator
--                 can join a stored answer to the upstream request log.
--
-- Added to rag_citations:
--   source_document_id — the RAG's own document identifier. Kept verbatim so a
--                        citation can be mapped back to an authorised record
--                        instead of being re-derived from a label.
--   source_doc_type    — the contract document type (lab_result, prescription,
--                        radiology, medical_report, session_report).
--   source_doc_date    — the resolved document date, NULL when the service
--                        could not resolve one. Never defaulted to "today".
--
-- The citation CHECK is widened, not replaced: 'reference' still requires a
-- chunk, 'patient_record' still requires a label, and the new
-- 'patient_document' requires the document identifier. Existing rows satisfy
-- the constraint unchanged.
--
-- Do NOT add BEGIN/COMMIT: the migration runner wraps this file and its
-- schema_migrations row in one transaction.
-- =============================================================================

ALTER TABLE rag_queries
  ADD COLUMN IF NOT EXISTS engine varchar(32) NOT NULL DEFAULT 'reference_lexical',
  ADD COLUMN IF NOT EXISTS request_id varchar(128);

ALTER TABLE rag_queries
  DROP CONSTRAINT IF EXISTS rag_queries_engine_check;

ALTER TABLE rag_queries
  ADD CONSTRAINT rag_queries_engine_check
  CHECK (engine IN ('reference_lexical', 'medical_rag'));

COMMENT ON COLUMN rag_queries.engine IS
  'reference_lexical = Express verbatim reference retrieval (migration 012); medical_rag = generated answer from the Python Medical RAG service.';

ALTER TABLE rag_citations
  ADD COLUMN IF NOT EXISTS source_document_id varchar(128),
  ADD COLUMN IF NOT EXISTS source_doc_type varchar(32),
  ADD COLUMN IF NOT EXISTS source_doc_date date;

ALTER TABLE rag_citations
  DROP CONSTRAINT IF EXISTS rag_citations_source_check;

ALTER TABLE rag_citations
  ADD CONSTRAINT rag_citations_source_check
  CHECK (
    (source_type = 'reference' AND chunk_id IS NOT NULL)
    OR (source_type = 'patient_record' AND source_label IS NOT NULL)
    OR (source_type = 'patient_document' AND source_document_id IS NOT NULL)
  );

COMMENT ON COLUMN rag_citations.source_document_id IS
  'RAG document identifier, namespaced by the backend (report:<uuid> for an approved clinical report, doc:<uuid> for an uploaded document). Never a raw storage key.';

-- Citation resolution looks a document up by its identifier inside one query's
-- citations, so the index is scoped to the rows that carry one.
CREATE INDEX IF NOT EXISTS idx_rag_citations_source_document
  ON rag_citations (source_document_id)
  WHERE source_document_id IS NOT NULL;

-- The Medical AI UI lists one patient's threads for one doctor, newest first.
CREATE INDEX IF NOT EXISTS idx_rag_queries_engine_conversation
  ON rag_queries (engine, conversation_id, created_at)
  WHERE conversation_id IS NOT NULL;
