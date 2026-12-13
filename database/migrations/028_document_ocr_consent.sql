-- =============================================================================
-- Medora Healthcare — Migration 028: patient-document external OCR consent
-- =============================================================================
-- Product decision D2 permits the existing Gemini Vision engine for patient
-- documents, but an external transfer needs an explicit, auditable patient
-- acknowledgement. The browser checkbox alone is not the control; the backend
-- records WHO acknowledged, WHEN, and under WHICH scope, and refuses external
-- processing when that record is absent.
--
-- One consent per logical document (not per version): re-uploading a new
-- version of the same document does not silently re-authorise a transfer that
-- was never granted. A retry of the same document reuses the recorded consent.
--
-- WHAT THIS FILE MUST NOT DO
--   * No BEGIN/COMMIT — the migration runner owns the transaction.
--   * No DROP, no data rewrite, no change to migrations 001-027.
--   * No default that implies consent. NULL means "not granted".
-- =============================================================================

ALTER TABLE patient_documents
    ADD COLUMN IF NOT EXISTS ocr_consent_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS ocr_consent_version VARCHAR(40),
    ADD COLUMN IF NOT EXISTS ocr_consent_scope VARCHAR(40),
    ADD COLUMN IF NOT EXISTS ocr_consent_actor_user_id UUID;

COMMENT ON COLUMN patient_documents.ocr_consent_at IS
    'IMPLEMENTED (028). When the patient acknowledged external OCR processing. NULL = never granted.';

COMMENT ON COLUMN patient_documents.ocr_consent_version IS
    'IMPLEMENTED (028). Version of the disclosure text the patient saw.';

COMMENT ON COLUMN patient_documents.ocr_consent_scope IS
    'IMPLEMENTED (028). gemini_transfer is the only scope currently accepted.';

COMMENT ON COLUMN patient_documents.ocr_consent_actor_user_id IS
    'IMPLEMENTED (028). Account that granted the consent (the patient, or the clinician who attested it).';
