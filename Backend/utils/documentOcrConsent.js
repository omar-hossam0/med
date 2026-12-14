const GEMINI_CONSENT_SCOPE = "gemini_transfer";
// Bump when the disclosure wording changes.
const GEMINI_CONSENT_VERSION = "2026-12-13";

function hasRecordedGeminiConsent(document) {
  return document.ocr_consent_scope === GEMINI_CONSENT_SCOPE &&
    document.ocr_consent_version === GEMINI_CONSENT_VERSION &&
    Boolean(document.ocr_consent_at && document.ocr_consent_actor_user_id) &&
    document.ocr_consent_actor_user_id === document.uploaded_by_user_id;
}

module.exports = { GEMINI_CONSENT_SCOPE, GEMINI_CONSENT_VERSION, hasRecordedGeminiConsent };
