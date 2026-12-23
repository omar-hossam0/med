// Only application-owned codes and copy may cross the document API boundary.
// Historical error messages can contain arbitrary upstream exception text.
const OCR_MESSAGES = {
  ocr_consent_required: "Upload the document again and acknowledge Gemini processing to continue.",
  ocr_interrupted: "Document reading was interrupted. It can be retried.",
  ocr_empty_text: "We couldn't read any text from this file.",
  ocr_invalid_document: "This file type isn't supported, or the file is damaged.",
  ocr_too_large: "This document is too large to process.",
  ocr_unauthorized: "The document service is not configured correctly.",
  ocr_rate_limited: "The document service is busy. Please try again shortly.",
  ocr_upstream_error: "The document service failed to process this file.",
  ocr_engine_unavailable: "The selected document reader is temporarily unavailable. Please retry when it is available.",
  ocr_unreachable: "The document service is unavailable. Please try again.",
  ocr_bad_response: "The document service returned an unexpected response.",
  document_version_missing: "The document version is unavailable.",
  document_file_missing: "The original file is unavailable.",
  storage_read_failed: "The original file could not be read.",
  checksum_mismatch: "The original file could not be verified.",
  ocr_failed: "The document could not be processed.",
};

const INDEX_FAILED = "The document could not be indexed for Medical AI search.";
const RAG_MESSAGES = {
  rag_not_configured: "The Medical AI service is not configured, so this document was not indexed.",
  rag_index_not_found: "Medical AI could not locate this document in its index.",
  rag_missing_text: "The document has no OCR text to index.",
  rag_index_unconfirmed: "The Medical AI service accepted this document but never confirmed that it was indexed.",
  rag_invalid_request: INDEX_FAILED,
  rag_unauthorized: INDEX_FAILED,
  rag_document_too_large: INDEX_FAILED,
  rag_busy: INDEX_FAILED,
  rag_model_mismatch: INDEX_FAILED,
  rag_unavailable: INDEX_FAILED,
  rag_bad_response: INDEX_FAILED,
  rag_timeout: INDEX_FAILED,
  rag_failed: INDEX_FAILED,
};

function publicError(code, messages, fallback) {
  if (!code) return { errorCode: null, errorMessage: null };
  const errorCode = Object.hasOwn(messages, code) ? code : fallback;
  return { errorCode, errorMessage: messages[errorCode] };
}

function ocrError(code) {
  return publicError(code, OCR_MESSAGES, "ocr_failed");
}

function ragError(code) {
  return publicError(code, RAG_MESSAGES, "rag_failed");
}

function userMessageFor(code) {
  return ocrError(code).errorMessage || OCR_MESSAGES.ocr_failed;
}

module.exports = { ocrError, ragError, userMessageFor };
