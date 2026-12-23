/**
 * Orchestration for patient-uploaded medical documents.
 *
 * The upload path is deliberately split into three steps with different failure
 * semantics:
 *
 *   1. validate      — pure, no I/O. A bad file never creates a row.
 *   2. transaction   — document + version + audit commit together. The key and
 *                      checksum are already known because the key is derived
 *                      from ids and the checksum is computed from the buffer.
 *   3. storage write — OUTSIDE the transaction. Holding a database transaction
 *                      across a network/disk write is how connection pools die.
 *                      If it fails the document becomes `upload_failed`, which is
 *                      the recoverable ordering.
 *
 * Authorization is never inferred from the body: a patient's id is the session
 * id, and a doctor must pass `accessService.assertCareAccess` for the patient.
 */
const crypto = require("crypto");
const pool = require("../config/db");
const { httpError } = require("../utils/httpError");
const { assertUuid, withTransaction, pagination, page } = require("../utils/dbHelpers");
const { serializeDocument } = require("../utils/documentSerializers");
const { GEMINI_CONSENT_SCOPE, GEMINI_CONSENT_VERSION, hasRecordedGeminiConsent } = require("../utils/documentOcrConsent");
const storageService = require("./storageService");
const auditService = require("./auditService");
const accessService = require("./accessService");
const ragConfig = require("../config/ragConfig");
const ocrConfig = require("../config/ocr");
const documentJobRunner = require("./documentJobRunner");

const ALLOWED_TYPES = new Set(["lab_result", "prescription", "radiology", "medical_report"]);

/**
 * True when the configured patient-document engine sends bytes to a provider
 * outside this deployment. Tesseract and digital-PDF extraction stay local.
 */
function externalTransferRequired(patientUserId) {
  return ocrConfig.patientEngineFor(patientUserId) === "gemini";
}

function parseConsent(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const value = String(raw).trim().toLowerCase();
  if (value !== GEMINI_CONSENT_SCOPE) {
    throw httpError(400, "validation_error", `consent must be "${GEMINI_CONSENT_SCOPE}" when supplied.`);
  }
  return GEMINI_CONSENT_SCOPE;
}

/**
 * Fail closed BEFORE the file is stored or queued: an external transfer
 * without a recorded acknowledgement is refused, and no retry can add one.
 */
function assertConsent(patientUserId, granted) {
  if (externalTransferRequired(patientUserId) && !granted) {
    throw httpError(
      400,
      "consent_required",
      "This document can only be read by an external OCR provider after you acknowledge the transfer."
    );
  }
}

// Lists, uploads, retries and patient detail need only the presence of text.
// Storage pointers and provider diagnostics are never part of a response query.
function documentSelect({ includeText = false } = {}) {
  return `
  SELECT d.id, d.patient_user_id, d.uploaded_by_user_id, d.user_selected_type,
         d.user_selected_date, d.title, d.status,
         d.ocr_attempts, d.rag_attempts, d.rag_requested_at,
         d.rag_error_code, d.created_at, d.updated_at,
         d.ocr_consent_at, d.ocr_consent_version, d.ocr_consent_scope,
         d.ocr_consent_actor_user_id,
         v.id AS version_id, v.version_number, v.mime_type, v.file_size_bytes,
         ${includeText ? "v.ocr_raw_text, v.ocr_lines," : ""}
         COALESCE(v.ocr_raw_text <> '', false) AS ocr_has_text,
         v.page_count, v.ocr_detected_doc_type, v.ocr_extracted_date,
         v.ocr_engine, v.ocr_error_code, job.metadata->'page_line_counts' AS ocr_page_line_counts,
         review.decision AS review_decision, review.requires_reindex, review.created_at AS reviewed_at
    FROM patient_documents d
    LEFT JOIN patient_document_versions v ON v.id = d.current_version_id
    LEFT JOIN agent_executions job ON job.id=v.ocr_execution_id
    LEFT JOIN LATERAL (SELECT r.decision, (r.requires_reindex AND receipt.status IS DISTINCT FROM 'indexed') AS requires_reindex, r.created_at FROM patient_document_ocr_reviews r
      LEFT JOIN ocr_review_index_receipts receipt ON receipt.review_id=r.id
      WHERE r.document_version_id=v.id ORDER BY r.revision_number DESC LIMIT 1) review ON true
`;
}

const DOCUMENT_SELECT = documentSelect();
const DOCTOR_DETAIL_SELECT = documentSelect({ includeText: true });

function serialize(row, { includeText = false } = {}) {
  return serializeDocument(row, {
    ragConfigured: ragConfig.isConfigured(),
    externalOcrRequired: externalTransferRequired(row.patient_user_id),
    includeText,
  });
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/* ------------------------------------------------------------------ */

function parseSelectedType(raw) {
  const value = String(raw === undefined || raw === null ? "" : raw).trim().toLowerCase();
  if (!value) {
    throw httpError(400, "validation_error", "user_selected_type is required.");
  }
  if (value === "session_report") {
    // Backend-only by contract: a browser must never be able to mint one.
    throw httpError(
      400,
      "validation_error",
      "session_report cannot be selected for an uploaded document."
    );
  }
  if (!ALLOWED_TYPES.has(value)) {
    throw httpError(
      400,
      "validation_error",
      `user_selected_type must be one of ${[...ALLOWED_TYPES].join(", ")}.`
    );
  }
  return value;
}

function parseSelectedDate(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return null;
  const text = String(raw).trim();

  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw httpError(400, "validation_error", "user_selected_date must be in YYYY-MM-DD format.");
  }

  const parsed = new Date(`${text}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
    throw httpError(400, "validation_error", "user_selected_date is not a real calendar date.");
  }

  const today = new Date().toISOString().slice(0, 10);
  if (text > today) {
    throw httpError(400, "validation_error", "user_selected_date cannot be in the future.");
  }

  return text;
}

function parseTitle(raw) {
  if (raw === undefined || raw === null) return null;
  const text = String(raw).trim();
  if (!text) return null;
  if (text.length > 300) {
    throw httpError(400, "validation_error", "title must be 300 characters or fewer.");
  }
  return text;
}

/* ------------------------------------------------------------------ */
/* Upload                                                              */
/* ------------------------------------------------------------------ */

async function createDocument(ctx, patientUserId) {
  const file = ctx.req && ctx.req.file;
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw httpError(400, "file_required", "A document file is required.");
  }

  const userSelectedType = parseSelectedType(ctx.body.user_selected_type);
  const userSelectedDate = parseSelectedDate(ctx.body.user_selected_date);
  const title = parseTitle(ctx.body.title);
  const consent = parseConsent(ctx.body.consent);
  // Refuse before a row or a stored object exists.
  assertConsent(patientUserId, consent === GEMINI_CONSENT_SCOPE);

  // Fail before any row exists. storageService re-checks on write.
  const { mimeType, sizeBytes } = storageService.validateUpload({
    buffer: file.buffer,
    mimeType: file.mimetype,
  });

  const documentId = crypto.randomUUID();
  const versionNumber = 1;
  const fileKey = storageService.buildKey({ patientId: patientUserId, documentId, versionNumber });
  const checksumSha256 = crypto.createHash("sha256").update(file.buffer).digest("hex");
  const providerName = storageService.PROVIDER;

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO patient_documents
         (id, patient_user_id, uploaded_by_user_id, user_selected_type,
          user_selected_date, title, status,
          ocr_consent_at, ocr_consent_version, ocr_consent_scope, ocr_consent_actor_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, 'uploaded',
               CASE WHEN $7::text IS NULL THEN NULL ELSE now() END, $8, $7, $9)`,
      [
        documentId, patientUserId, ctx.actorId, userSelectedType, userSelectedDate, title,
        consent, consent ? GEMINI_CONSENT_VERSION : null, consent ? ctx.actorId : null,
      ]
    );

    await client.query(
      `INSERT INTO patient_document_versions
         (document_id, version_number, file_storage_provider, file_key,
          file_checksum_sha256, mime_type, file_size_bytes)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [documentId, versionNumber, providerName, fileKey, checksumSha256, mimeType, sizeBytes]
    );

    await client.query(
      `UPDATE patient_documents SET current_version_id = (
         SELECT id FROM patient_document_versions
          WHERE document_id = $1 AND version_number = $2
       ) WHERE id = $1`,
      [documentId, versionNumber]
    );

    await auditService.record(client, {
      actorUserId: ctx.actorId,
      eventType: "document.uploaded",
      eventCategory: "clinical_access",
      entityType: "patient_document",
      entityId: documentId,
      patientUserId,
      metadata: {
        doc_type: userSelectedType,
        has_user_date: Boolean(userSelectedDate),
        mime_type: mimeType,
        size_bytes: sizeBytes,
        version: versionNumber,
        external_ocr_required: externalTransferRequired(patientUserId),
        ocr_consent_scope: consent,
        ocr_consent_version: consent ? GEMINI_CONSENT_VERSION : null,
      },
      context: ctx.context || {},
    });
  });

  // Outside the transaction on purpose.
  try {
    await storageService.put({
      buffer: file.buffer,
      mimeType,
      patientId: patientUserId,
      documentId,
      versionNumber,
    });
  } catch (err) {
    await pool.query(`UPDATE patient_documents SET status = 'upload_failed' WHERE id = $1`, [documentId]);
    await auditService
      .record(pool, {
        actorUserId: ctx.actorId,
        eventType: "document.upload_failed",
        eventCategory: "system",
        entityType: "patient_document",
        entityId: documentId,
        patientUserId,
        outcome: "failure",
        metadata: { error_code: err.code || "storage_write_failed" },
        context: ctx.context || {},
      })
      .catch(() => {});
    throw httpError(503, "storage_unavailable", "The document could not be stored. Please try again.");
  }

  await pool.query(`UPDATE patient_documents SET status = 'ocr_pending' WHERE id = $1`, [documentId]);

  await auditService
    .record(pool, {
      actorUserId: ctx.actorId,
      eventType: "document.ocr_queued",
      eventCategory: "system",
      entityType: "patient_document",
      entityId: documentId,
      patientUserId,
      metadata: { version: versionNumber },
      context: ctx.context || {},
    })
    .catch(() => {});

  documentJobRunner.kick();

  return { document: await readMetadata(documentId, patientUserId) };
}

/** Patient uploading their own document. */
async function uploadOwnDocument(ctx) {
  return createDocument(ctx, ctx.actorId);
}

/** Doctor uploading on behalf of a patient under active care. */
async function uploadForPatient(ctx) {
  const patientUserId = assertUuid(ctx.params.id, "Patient");
  await accessService.assertCareAccess(pool, ctx, patientUserId);
  return createDocument(ctx, patientUserId);
}

/* ------------------------------------------------------------------ */
/* Reads                                                               */
/* ------------------------------------------------------------------ */

async function listForPatient(ctx, patientUserId) {
  const { limit, offset } = pagination(ctx.query, { defaultLimit: 20, maxLimit: 100 });
  const { rows } = await pool.query(
    `${DOCUMENT_SELECT}
      WHERE d.patient_user_id = $1 AND d.deleted_at IS NULL
      ORDER BY d.created_at DESC`,
    [patientUserId]
  );
  const sliced = page(rows, { limit, offset });
  return {
    documents: sliced.rows.map((row) => serialize(row)),
    pagination: sliced.pagination,
  };
}

async function listOwnDocuments(ctx) {
  return listForPatient(ctx, ctx.actorId);
}

async function listPatientDocumentsForDoctor(ctx) {
  const patientUserId = assertUuid(ctx.params.id, "Patient");
  await accessService.assertCareAccess(pool, ctx, patientUserId);
  return listForPatient(ctx, patientUserId);
}

// Recheck ownership and soft deletion when an upload or retry finishes too.
async function readMetadata(id, patientUserId) {
  const { rows } = await pool.query(
    `${DOCUMENT_SELECT} WHERE d.id = $1 AND d.patient_user_id = $2 AND d.deleted_at IS NULL`,
    [id, patientUserId]
  );
  if (rows.length === 0) {
    throw httpError(404, "not_found", "Document not found.");
  }
  return serialize(rows[0]);
}

async function getOwnDocument(ctx) {
  const id = assertUuid(ctx.params.id, "Document");

  // The list omits the extracted text (it can be long and the list shows many
  // rows). The patient's own detail can include it on demand, so they can see
  // what the reader actually produced for their upload.
  const includeText = String(ctx.query.include || "").toLowerCase() === "text";
  if (!includeText) {
    return { document: await readMetadata(id, ctx.actorId) };
  }

  const { rows } = await pool.query(
    `${documentSelect({ includeText: true })}
      WHERE d.id = $1 AND d.patient_user_id = $2 AND d.deleted_at IS NULL`,
    [id, ctx.actorId]
  );
  if (rows.length === 0) {
    throw httpError(404, "not_found", "Document not found.");
  }
  return { document: serialize(rows[0], { includeText: true }) };
}

async function getDocumentForDoctor(ctx) {
  const id = assertUuid(ctx.params.id, "Document");
  const { rows } = await pool.query(`${DOCTOR_DETAIL_SELECT} WHERE d.id = $1 AND d.deleted_at IS NULL`, [id]);
  if (rows.length === 0) {
    throw httpError(404, "not_found", "Document not found.");
  }
  // Record-specific authorization: a doctor role alone is not enough.
  await accessService.assertCareAccess(pool, ctx, rows[0].patient_user_id);
  return { document: serialize(rows[0], { includeText: true }) };
}

/* ------------------------------------------------------------------ */
/* Deletion and retry                                                  */
/* ------------------------------------------------------------------ */

/**
 * Soft delete (decision D5).
 *
 * The row is retained with `status='deleted'` so citations and the audit trail
 * survive, and the stored object is removed so the bytes are actually erased.
 * The RAG vectors cannot be removed yet: midecalRag exposes no delete endpoint
 * (audit finding G1), so that half of the erasure is recorded as outstanding
 * rather than silently assumed.
 */
async function deleteOwnDocument(ctx) {
  const id = assertUuid(ctx.params.id, "Document");
  const { rows } = await pool.query(
    `SELECT id, patient_user_id, current_version_id FROM patient_documents
      WHERE id = $1 AND patient_user_id = $2 AND deleted_at IS NULL`,
    [id, ctx.actorId]
  );
  if (rows.length === 0) {
    throw httpError(404, "not_found", "Document not found.");
  }
  const document = rows[0];

  const version = document.current_version_id
    ? (await pool.query(
        `SELECT file_storage_provider, file_key FROM patient_document_versions WHERE id = $1`,
        [document.current_version_id]
      )).rows[0]
    : null;

  await withTransaction(async (client) => {
    await client.query(
      // The revocation is owed from this moment. The worker picks it up; if the
      // RAG service is down the intent survives, which is the whole point of
      // storing it instead of calling out inside this transaction.
      `UPDATE patient_documents
          SET status = 'deleted',
              deleted_at = now(),
              rag_delete_requested_at = now()
        WHERE id = $1`,
      [document.id]
    );
    await auditService.record(client, {
      actorUserId: ctx.actorId,
      eventType: "document.deleted",
      eventCategory: "clinical_access",
      entityType: "patient_document",
      entityId: document.id,
      patientUserId: document.patient_user_id,
      metadata: { soft_delete: true },
      context: ctx.context || {},
    });
  });

  let objectDeleted = false;
  if (version) {
    try {
      await storageService.remove({
        provider: version.file_storage_provider,
        key: version.file_key,
      });
      objectDeleted = true;
    } catch {
      objectDeleted = false;
    }
  }

  await auditService
    .record(pool, {
      actorUserId: ctx.actorId,
      eventType: "document.object_deleted",
      eventCategory: "system",
      entityType: "patient_document",
      entityId: document.id,
      patientUserId: document.patient_user_id,
      outcome: objectDeleted ? "success" : "failure",
      metadata: {
        object_deleted: objectDeleted,
        // Outstanding dependency, stated explicitly instead of implied.
        rag_vectors_deleted: false,
        rag_delete_unavailable: true,
      },
      context: ctx.context || {},
    })
    .catch(() => {});

  return { deleted: true, objectDeleted, ragVectorsDeleted: false };
}

/**
 * Retry a failed stage.
 *
 * `upload_failed` is deliberately NOT retryable: the bytes were never stored and
 * the server does not keep them, so the only correct action is to upload again.
 */
async function retryDocument(ctx, { patientUserId = null } = {}) {
  const id = assertUuid(ctx.params.id, "Document");

  const { rows } = await pool.query(
    `SELECT id, patient_user_id, current_version_id, status, uploaded_by_user_id,
            ocr_consent_scope, ocr_consent_version, ocr_consent_at, ocr_consent_actor_user_id,
            COALESCE((SELECT review.requires_reindex AND receipt.status IS DISTINCT FROM 'indexed' FROM patient_document_ocr_reviews review LEFT JOIN ocr_review_index_receipts receipt ON receipt.review_id=review.id WHERE review.document_version_id=current_version_id ORDER BY review.revision_number DESC LIMIT 1),false) AS requires_reindex
       FROM patient_documents
      WHERE id = $1 AND deleted_at IS NULL ${patientUserId ? "AND patient_user_id = $2" : ""}`,
    patientUserId ? [id, patientUserId] : [id]
  );
  if (rows.length === 0) {
    throw httpError(404, "not_found", "Document not found.");
  }
  const document = rows[0];

  if (!patientUserId) {
    await accessService.assertCareAccess(pool, ctx, document.patient_user_id);
  }

  if (document.status === "upload_failed") {
    throw httpError(
      409,
      "upload_must_be_repeated",
      "This upload never reached storage. Upload the document again."
    );
  }

  if (document.requires_reindex) {
    if (patientUserId) throw httpError(409,"ocr_review_reindex_pending","Corrected evidence is awaiting indexing by the clinical workflow.");
    await pool.query(`UPDATE ocr_review_index_receipts SET status='pending',attempt_count=0,next_attempt_at=now()
      WHERE status='failed' AND review_id=(SELECT id FROM patient_document_ocr_reviews WHERE document_version_id=$1 ORDER BY revision_number DESC LIMIT 1)`,[document.current_version_id]);
    documentJobRunner.kick();
    return {retried:"rag",outcome:"queued",document:await readMetadata(document.id,document.patient_user_id)};
  }

  if (document.status === "rag_failed" || document.status === "ocr_succeeded") {
    const outcome = await documentJobRunner.retryRag(document.id);
    const refreshed = await readMetadata(document.id, document.patient_user_id);
    return { retried: "rag", outcome: outcome.status, document: refreshed };
  }

  if (document.status === "ocr_failed") {
    assertConsent(document.patient_user_id, hasRecordedGeminiConsent(document));
    await pool.query(
      `UPDATE patient_documents
          SET status = 'ocr_pending', ocr_attempts = 0, rag_attempts = 0,
              rag_error_code = NULL, rag_error_message = NULL
        WHERE id = $1 AND status='ocr_failed' AND deleted_at IS NULL`,
      [document.id]
    );
    if (document.current_version_id) {
      await pool.query(
        `UPDATE patient_document_versions SET ocr_error_code = NULL, ocr_error_message = NULL WHERE id = $1`,
        [document.current_version_id]
      );
    }
    documentJobRunner.kick();
    const refreshed = await readMetadata(document.id, document.patient_user_id);
    return { retried: "ocr", outcome: "queued", document: refreshed };
  }

  throw httpError(409, "not_retryable", `A document in state "${document.status}" cannot be retried.`);
}

async function retryOwnDocument(ctx) {
  return retryDocument(ctx, { patientUserId: ctx.actorId });
}

async function retryDocumentForDoctor(ctx) {
  return retryDocument(ctx);
}


/* ------------------------------------------------------------------ */
/* Original file                                                       */
/* ------------------------------------------------------------------ */

const FILE_COLUMNS = `
  d.id, d.patient_user_id, d.title, d.user_selected_type, d.deleted_at,
  v.id AS version_id, v.file_storage_provider, v.file_key, v.mime_type,
  v.file_size_bytes, v.file_checksum_sha256
`;

/** Only formats the OCR pipeline accepts are ever served back. */
const SERVEABLE_MIME = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

const EXTENSION_BY_MIME = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

/**
 * Build a Content-Disposition filename that cannot break out of the header.
 *
 * Everything outside a conservative ASCII set is replaced, so a title
 * containing quotes, CR/LF or a path separator can never inject a header or
 * escape the download name.
 */
function safeFilename(row) {
  const base = String(row.title || "").trim() || `document-${row.id}`;
  const cleaned = base
    .replace(/[^A-Za-z0-9 ._-]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80) || `document-${row.id}`;
  const extension = EXTENSION_BY_MIME[row.mime_type] || "bin";
  return cleaned.toLowerCase().endsWith(`.${extension}`) ? cleaned : `${cleaned}.${extension}`;
}

/**
 * Load the bytes for one document version.
 *
 * `requestedVersionId` comes from a citation link. When it is supplied it must
 * belong to THIS document: serving the current version instead would silently
 * substitute a different file for the one that was cited.
 */
async function loadDocumentFile(row, { requestedVersionId = null } = {}) {
  let version = row;

  if (requestedVersionId && requestedVersionId !== row.version_id) {
    const { rows } = await pool.query(
      `SELECT v.id AS version_id, v.file_storage_provider, v.file_key, v.mime_type,
              v.file_size_bytes, v.file_checksum_sha256
         FROM patient_document_versions v
        WHERE v.id = $1 AND v.document_id = $2`,
      [requestedVersionId, row.id]
    );
    if (rows.length === 0) {
      throw httpError(404, "document_version_not_found", "That version of the document no longer exists.");
    }
    version = { ...row, ...rows[0] };
  }

  if (!SERVEABLE_MIME.has(version.mime_type)) {
    // A stored type the pipeline never accepts means the row is inconsistent.
    throw httpError(409, "document_file_unsupported", "This document cannot be served.");
  }

  const bytes = await storageService.get({
    provider: version.file_storage_provider,
    key: version.file_key,
  });

  // The checksum is the only proof that the bytes on disk are the bytes that
  // were uploaded. Serving a silently corrupted clinical file is worse than a
  // 409.
  const digest = crypto.createHash("sha256").update(bytes).digest("hex");
  if (digest !== version.file_checksum_sha256) {
    throw httpError(409, "document_file_corrupt", "The stored file no longer matches its checksum.");
  }

  return {
    bytes,
    mimeType: version.mime_type,
    filename: safeFilename(row),
    size: bytes.length,
  };
}

/** Patient downloading their own original file. */
async function getOwnFile(ctx) {
  const id = assertUuid(ctx.params.id, "Document");
  const requestedVersionId = typeof ctx.query.version === "string" ? ctx.query.version : null;

  const { rows } = await pool.query(
    `SELECT ${FILE_COLUMNS}
       FROM patient_documents d
       JOIN patient_document_versions v ON v.id = d.current_version_id
      WHERE d.id = $1 AND d.patient_user_id = $2 AND d.deleted_at IS NULL`,
    [id, ctx.actorId]
  );
  if (rows.length === 0) throw httpError(404, "not_found", "Document not found.");

  return loadDocumentFile(rows[0], { requestedVersionId });
}

/** Doctor opening the original file: a role alone is not enough. */
async function getFileForDoctor(ctx) {
  const id = assertUuid(ctx.params.id, "Document");
  const requestedVersionId = typeof ctx.query.version === "string" ? ctx.query.version : null;

  const { rows } = await pool.query(
    `SELECT ${FILE_COLUMNS}
       FROM patient_documents d
       JOIN patient_document_versions v ON v.id = d.current_version_id
      WHERE d.id = $1 AND d.deleted_at IS NULL`,
    [id]
  );
  if (rows.length === 0) throw httpError(404, "not_found", "Document not found.");

  await accessService.assertCareAccess(pool, ctx, rows[0].patient_user_id);

  await auditService.recordClinicalAccess(pool, {
    actorUserId: ctx.actorId,
    patientUserId: rows[0].patient_user_id,
    entityType: "patient_document_file",
    entityId: rows[0].id,
    metadata: { version_id: requestedVersionId || rows[0].version_id },
    context: ctx.context,
  });

  return loadDocumentFile(rows[0], { requestedVersionId });
}

module.exports = {
  uploadOwnDocument,
  uploadForPatient,
  listOwnDocuments,
  listPatientDocumentsForDoctor,
  getOwnDocument,
  getDocumentForDoctor,
  deleteOwnDocument,
  retryOwnDocument,
  retryDocumentForDoctor,
  getOwnFile,
  getFileForDoctor,
  parseSelectedType,
  parseSelectedDate,
  parseTitle,
  ALLOWED_TYPES,
};
