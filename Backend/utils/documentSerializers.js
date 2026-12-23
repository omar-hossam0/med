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
const { ocrError, ragError } = require("./documentErrors");
const { hasRecordedGeminiConsent } = require("./documentOcrConsent");

// OCR engine names originate in a service response header.
const OCR_ENGINES = new Set(["pdfplumber_digital", "tesseract_pdf_ocr", "tesseract", "gemini_vision", "unknown"]);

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

function serializeDocument(row, { ragConfigured = false, includeText = false, externalOcrRequired = false } = {}) {
  const detected = row.ocr_detected_doc_type || null;
  const extractedDate = dateOnly(row.ocr_extracted_date);
  const selectedDate = dateOnly(row.user_selected_date);
  const typeMismatch = Boolean(detected && detected !== row.user_selected_type);
  const dateMismatch = Boolean(extractedDate && selectedDate && extractedDate !== selectedDate);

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
      engine: OCR_ENGINES.has(row.ocr_engine) ? row.ocr_engine : null,
      pages: row.page_count || null,
      pageLineCounts: Array.isArray(row.ocr_page_line_counts) ? row.ocr_page_line_counts : null,
      detectedType: detected,
      detectedTypeLabel: detected ? DOC_TYPE_LABELS[detected] || detected : null,
      extractedDate,
      // Both sides of the human-in-the-loop rule, so a disagreement is visible.
      typeMismatch,
      dateMismatch,
      hasText: row.ocr_has_text ?? Boolean(row.ocr_raw_text),
      ...ocrError(row.ocr_error_code),
      attempts: row.ocr_attempts,
    },
    rag: {
      status: row.requires_reindex ? "review_pending" : ragStatusOf(row, ragConfigured),
      attempts: row.rag_attempts,
      ...ragError(row.rag_error_code),
      requestedAt: iso(row.rag_requested_at),
    },
    // Mirrors the retry rules in documentService: a failed OCR, a failed RAG
    // stage, or an OCR-succeeded document whose RAG step never ran. An
    // `upload_failed` row cannot be retried because the bytes were never stored.
    canRetry: !row.requires_reindex && ["ocr_failed", "rag_failed", "ocr_succeeded"].includes(row.status)
      && !(row.status === "ocr_failed" && externalOcrRequired && !hasRecordedGeminiConsent(row)),
    review: { status: row.review_decision || "unreviewed", reviewedAt: iso(row.reviewed_at), requiresReindex: Boolean(row.requires_reindex) },
    // External-processing disclosure state. A missing record is visible, not
    // implied: the patient can see that no transfer was authorised.
    consent: {
      externalRequired: Boolean(externalOcrRequired),
      scope: row.ocr_consent_scope || null,
      version: row.ocr_consent_version || null,
      grantedAt: iso(row.ocr_consent_at),
    },
    // Machine-read evidence, never a clinical result. `needsReview` is a
    // deterministic flag, not a confidence score: it is raised only when the
    // machine disagrees with the human-supplied type or date. Short documents
    // with little text are NOT flagged — a prescription may legitimately have
    // very few lines, and line count is not evidence of accuracy.
    quality: {
      machineRead: true,
      needsReview: typeMismatch || dateMismatch,
      reason: typeMismatch ? "type_mismatch" : dateMismatch ? "date_mismatch" : null,
    },
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };

  if (includeText) {
    // Doctor detail after the service checked care access, or the patient's own
    // detail when they asked for the extracted text (?include=text).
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
