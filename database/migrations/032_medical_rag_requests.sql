-- Durable logical ask identity, independent of historical query rows.
CREATE TABLE medical_rag_requests (
    id UUID PRIMARY KEY,
    doctor_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    patient_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    conversation_id UUID NOT NULL,
    question TEXT NOT NULL CHECK (length(btrim(question)) BETWEEN 1 AND 2000),
    filters JSONB NOT NULL DEFAULT '{}'::jsonb,
    attempt_token UUID NOT NULL,
    lease_until TIMESTAMPTZ NOT NULL,
    query_id UUID UNIQUE REFERENCES rag_queries(id) ON DELETE RESTRICT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_medical_rag_requests_owner ON medical_rag_requests(doctor_user_id, patient_user_id, conversation_id);

-- Separate mutable indexing receipts preserve the append-only review history.
CREATE TABLE ocr_review_index_receipts (
    review_id UUID PRIMARY KEY REFERENCES patient_document_ocr_reviews(id) ON DELETE RESTRICT,
    index_version VARCHAR(64) NOT NULL,
    status VARCHAR(16) NOT NULL CHECK (status IN ('pending','indexed','failed')),
    attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count>=0),
    next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    confirmed_at TIMESTAMPTZ
);
ALTER TABLE rag_citations ADD COLUMN source_index_version VARCHAR(64);
