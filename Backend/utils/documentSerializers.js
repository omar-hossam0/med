/**
 * Response shapes for patient documents.
 *
 * Two rules:
 *  1. Internal storage details (`file_key`, `file_storage_provider`, checksum)
 *     never leave the server. The client gets an id it can ask the API about;
 *     it never gets a path.
 *  2. The OCR model's guess and the user's choice are reported **separately**,
 *     with an explicit mismatch flag. Collapsing them would destroy the audit
 *     trail that the human-in-the-loop rule depends on.
 */
const { iso, dateOnly } = require("./dbHelpers");

const DOC_TYPE_LABELS = {
  lab_result: "Lab result",
  prescription: "Prescription",
  radiology: "Imaging report",
  medical_report: "Medical report",
};

/**
 * The RAG stage is derived, not stored, when OCR has finished but the handoff
 * never started. `not_configured` is the honest state on a server where the
 * Medical AI service has no URL or key — it is not the same as "failed".
 */
function ragStatusOf(row, ragConfigured) {
  switch (row.status) {
    case "rag_pending":
      return "pending";
    case "rag_indexed":
      return "indexed";
    case "rag_failed":
      return "failed";
    case "ocr_succeeded":
      return ragConfigured ? "not_started" : "not_configured";
    default:
      return "not_started";
  }
}

function serializeDocument(row, { ragConfigured = false, includeText = false } = {}) {
  const detected = row.ocr_detected_doc_type || null;
  const extractedDate = dateOnly(row.ocr_extracted_date);
  const selectedDate = dateOnly(row.user_selected_date);

  const document = {
    id: row.id,
    patientUserId: row.patient_user_id,
    uploadedByUserId: row.uploaded_by_user_id,
    type: row.user_selected_type,
    typeLabel: DOC_TYPE_LABELS[row.user_selected_type] || row.user_selected_type,
    date: selectedDate,
    title: row.title,
    status: row.status,
    version: row.version_id
      ? {
          id: row.version_id,
          number: row.version_number,
          mimeType: row.mime_type,
          sizeBytes: Number(row.file_size_bytes),
          pageCount: row.page_count,
        }
      : null,
    ocr: {
      engine: row.ocr_engine || null,
      pages: row.page_count || null,
      detectedType: detected,
      detectedTypeLabel: detected ? DOC_TYPE_LABELS[detected] || detected : null,
      extractedDate,
      // Both sides of the human-in-the-loop rule, so a disagreement is visible.
      typeMismatch: Boolean(detected && detected !== row.user_selected_type),
      dateMismatch: Boolean(extractedDate && selectedDate && extractedDate !== selectedDate),
      hasText: Boolean(row.ocr_raw_text),
      errorCode: row.ocr_error_code || null,
      errorMessage: row.ocr_error_message || null,
      attempts: row.ocr_attempts,
    },
    rag: {
      status: ragStatusOf(row, ragConfigured),
      attempts: row.rag_attempts,
      errorCode: row.rag_error_code || null,
      errorMessage: row.rag_error_message || null,
      requestedAt: iso(row.rag_requested_at),
    },
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };

  if (includeText) {
    // Clinical content. Only on the detail endpoint, never in a list.
    document.ocrText = row.ocr_raw_text || null;
    document.ocrLines = Array.isArray(row.ocr_lines) ? row.ocr_lines : [];
  }

  return document;
}

module.exports = {
  DOC_TYPE_LABELS,
  serializeDocument,
  ragStatusOf,
};
