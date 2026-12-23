/**
 * Asynchronous OCR and RAG worker for patient documents.
 *
 * Why a worker and not a request handler: a 6-page scanned PDF through Gemini is
 * roughly 4.5 minutes (45 s per page), and Tesseract on a multi-page scan is
 * CPU-bound for tens of seconds. No HTTP request can hold that.
 *
 * Queue discipline:
 *  - `SELECT ... FOR UPDATE SKIP LOCKED` claims exactly one row, so two workers
 *    cannot process the same document and a stuck row never blocks the queue.
 *  - Attempts are counted on the document (`ocr_attempts` / `rag_attempts`) and
 *    the claim query enforces a backoff by comparing `updated_at` against
 *    `attempt * base`. No extra column, no in-memory timer that a restart loses.
 *  - The stored checksum is re-verified before OCR. If the bytes changed, the
 *    run is refused rather than producing text that does not belong to the file
 *    the user uploaded.
 *
 * Clinical content never reaches a log line. Only ids, counts and timings.
 */

const crypto = require("crypto");
const pool = require("../config/db");
const { withTransaction, dateOnly } = require("../utils/dbHelpers");
const { hasRecordedGeminiConsent } = require("../utils/documentOcrConsent");
const storageService = require("./storageService");
const ocrConfig = require("../config/ocr");
const ocrClient = require("./ocrClient");
const ragConfig = require("../config/ragConfig");
const ragClient = require("../integrations/ragClient");
const { uploadDocumentId } = require("./ragDocumentIdentity");
const auditService = require("./auditService");

const MAX_OCR_ATTEMPTS = Number(process.env.DOCUMENT_MAX_OCR_ATTEMPTS || 3);
const MAX_RAG_ATTEMPTS = Number(process.env.DOCUMENT_MAX_RAG_ATTEMPTS || 3);
const POLL_INTERVAL_MS = Number(process.env.DOCUMENT_JOB_POLL_MS || 5000);
const RETRY_BASE_SECONDS = Number(process.env.DOCUMENT_RETRY_BASE_SECONDS || 30);
/**
 * Fallback only. The RAG service DOES expose a status endpoint now, so a
 * pending document is normally resolved by asking it. This timeout is what
 * happens when the service cannot be reached at all.
 */
const RAG_RECONCILE_SECONDS = Number(process.env.RAG_RECONCILE_TIMEOUT_MS || 600_000) / 1000;
const JOBS_PER_TICK = 5;
// Longer than all HTTP attempts and bounded delays combined.
const OCR_LEASE_SECONDS = Math.ceil(((ocrConfig.timeoutMs + 60_000) * (ocrConfig.maxRetries + 1) + 60_000) / 1000);

/** Errors worth retrying at the document level. Everything else is terminal. */
const RETRYABLE_RAG_CODES = new Set([
  "rag_unavailable",
  "rag_busy",
  "rag_timeout",
  "rag_bad_response",
]);

let timer = null;
let ticking = false;

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function requestIdFor(documentId) {
  // Deterministic per document: the OCR service and the RAG both echo it, so a
  // single id ties the whole pipeline together.
  return `doc-${documentId}`;
}

function log(event, fields = {}) {
  // Metrics only — never raw_text, lines or bytes.
  console.log(JSON.stringify({ scope: "documentJobRunner", event, at: new Date().toISOString(), ...fields }));
}

async function notifyMilestone(client, document, milestone) {
  const ready = milestone === "ready";
  await client.query(
    `INSERT INTO notifications(recipient_user_id,category,channel,title,body,related_entity_type,related_entity_id,status,metadata)
     SELECT patient_user_id,'system','in_app',$2,$3,'patient_document',id,'sent',jsonb_build_object('document_milestone',$4::text)
       FROM patient_documents WHERE id=$1 AND deleted_at IS NULL ON CONFLICT DO NOTHING`,
    [document.id, ready ? "Document ready" : "Document needs attention", ready ? "Your document has been processed. View its status in Medical Records." : "Document processing needs attention. Open Medical Records for the available actions.", milestone]
  );
}

/* ------------------------------------------------------------------ */
/* Claim                                                               */
/* ------------------------------------------------------------------ */

async function claimOcrJob(client, documentId = null) {
  const { rows } = await client.query(
    `WITH candidate AS (
       SELECT id
         FROM patient_documents
        WHERE status = 'ocr_pending'
          AND deleted_at IS NULL AND ($2::uuid IS NULL OR id=$2)
          AND (ocr_attempts = 0
               OR updated_at <= now() - make_interval(secs => $1::int * ocr_attempts))
        ORDER BY created_at ASC
        LIMIT 1
        FOR UPDATE SKIP LOCKED
     )
     UPDATE patient_documents d
        SET status = 'ocr_running',
            ocr_attempts = d.ocr_attempts + 1
       FROM candidate c
      WHERE d.id = c.id
     RETURNING d.*, d.updated_at::text AS claim_stamp`,
    [RETRY_BASE_SECONDS, documentId]
  );
  return rows[0] || null;
}

async function lockOcrClaim(client, document) {
  const result = await client.query(
    `SELECT id FROM patient_documents WHERE id = $1 AND current_version_id IS NOT DISTINCT FROM $2::uuid
      AND status = 'ocr_running' AND deleted_at IS NULL AND ocr_attempts = $3
      AND updated_at = $4::timestamptz FOR UPDATE`,
    [document.id, document.current_version_id, document.ocr_attempts, document.claim_stamp]
  );
  return result.rowCount === 1;
}

async function recoverExpiredOcrClaims(documentId = null, asOf = new Date()) {
  const { rows } = await pool.query(
    `SELECT *, updated_at::text AS claim_stamp FROM patient_documents
       WHERE status = 'ocr_running' AND deleted_at IS NULL
         AND updated_at < $2::timestamptz - make_interval(secs => $1::int)
         AND ($3::uuid IS NULL OR id=$3)
       ORDER BY updated_at LIMIT 20`, [OCR_LEASE_SECONDS, asOf, documentId]
  );
  for (const row of rows) await failOcr(row, { code: "ocr_interrupted", retryable: true });
}

async function loadVersion(versionId) {
  if (!versionId) return null;
  const { rows } = await pool.query(
    `SELECT * FROM patient_document_versions WHERE id = $1`,
    [versionId]
  );
  return rows[0] || null;
}

/* ------------------------------------------------------------------ */
/* OCR                                                                 */
/* ------------------------------------------------------------------ */

async function recordOcrExecution(client, { document, version, result, detected, startedAt }) {
  const idempotencyKey = `patient-document-ocr:${version.id}`;
  const typeMismatch = Boolean(detected && detected !== document.user_selected_type);

  const inserted = await client.query(
    `INSERT INTO agent_executions
       (agent_code, status, patient_user_id, patient_document_version_id,
        engine, output_character_count, idempotency_key, attempt_number,
        input_hash, output_hash, started_at, completed_at, metadata)
     VALUES ('patient_document_ocr', 'succeeded', $1, $2, $3, $4, $5, $6,
             $7, $8, $9, now(), $10::jsonb)
     -- The idempotency guarantee is a unique INDEX, not a named constraint, so
     -- the conflict target must be the column list.
     ON CONFLICT (agent_code, idempotency_key, attempt_number) DO NOTHING
     RETURNING id`,
    [
      document.patient_user_id,
      version.id,
      result.engineUsed,
      result.output.raw_text.length,
      idempotencyKey,
      document.ocr_attempts,
      version.file_checksum_sha256,
      crypto.createHash("sha256").update(result.output.raw_text).digest("hex"),
      startedAt,
      JSON.stringify({
        detected_doc_type: detected,
        user_selected_type: document.user_selected_type,
        type_mismatch: typeMismatch,
        pages: result.pages,
        page_line_counts: result.pageLineCounts ?? null,
        // No clinical text, no prompt, no document content.
      }),
    ]
  );

  if (inserted.rows[0]) return inserted.rows[0].id;

  // A duplicate attempt is not an error: return the row that already exists.
  const existing = await client.query(
    `SELECT id FROM agent_executions
      WHERE agent_code = 'patient_document_ocr'
        AND idempotency_key = $1
        AND attempt_number = $2`,
    [idempotencyKey, document.ocr_attempts]
  );
  return existing.rows[0] ? existing.rows[0].id : null;
}

async function processClaimed(document) {
  const version = await loadVersion(document.current_version_id);
  if (!version) {
    await failOcr(document, { code: "document_version_missing", retryable: false });
    return;
  }

  let bytes;
  try {
    bytes = await storageService.get({
      provider: version.file_storage_provider,
      key: version.file_key,
    });
  } catch (err) {
    await failOcr(document, {
      code: err.code === "document_file_not_found" ? "document_file_missing" : "storage_read_failed",
      retryable: false,
    });
    return;
  }

  if (sha256Buffer(bytes) !== version.file_checksum_sha256) {
    // The bytes no longer match what was registered. OCR'ing them would attach
    // text to a file nobody approved.
    await failOcr(document, { code: "checksum_mismatch", retryable: false });
    return;
  }

  // Recheck the claim immediately before external processing.
  if (!await withTransaction(client => lockOcrClaim(client, document))) return;
  const startedAt = new Date();
  const engine = ocrConfig.patientEngineFor(document.patient_user_id);
  // Legacy jobs without recorded transfer consent need patient action.
  if (engine === "gemini" && !hasRecordedGeminiConsent(document)) {
    await failOcr(document, { code: "ocr_consent_required", retryable: false });
    return;
  }
  let result;
  try {
    result = await ocrClient.extract({
      fileBytes: bytes,
      filename: `${version.id}`,
      mimeType: version.mime_type,
      engine,
      requestId: requestIdFor(document.id),
      documentId: document.id,
    });
  } catch (err) {
    await failOcr(document, {
      code: err && err.code ? err.code : "ocr_failed",
      retryable: Boolean(err && err.retryable),
      message: err && err.message,
    });
    return;
  }

  const detected = result.output.detected_doc_type;

  const saved = await withTransaction(async (client) => {
    if (!await lockOcrClaim(client, document)) return false;
    const executionId = await recordOcrExecution(client, {
      document,
      version,
      result,
      detected,
      startedAt,
    });

    await client.query(
      `UPDATE patient_document_versions
          SET ocr_raw_text = $1,
              ocr_lines = $2::jsonb,
              ocr_detected_doc_type = $3,
              ocr_extracted_date = $4,
              ocr_engine = $5,
              ocr_execution_id = $6,
              ocr_error_code = NULL,
              ocr_error_message = NULL,
              page_count = COALESCE($8, page_count)
        WHERE id = $7`,
      [
        result.output.raw_text,
        JSON.stringify(result.output.lines),
        detected,
        result.output.extracted_date,
        result.engineUsed,
        executionId,
        version.id,
        Number.isInteger(result.pages) && result.pages > 0 ? result.pages : null,
      ]
    );

    await client.query(
      `UPDATE patient_documents
          SET status = 'ocr_succeeded',
              rag_error_code = NULL,
              rag_error_message = NULL
        WHERE id = $1`,
      [document.id]
    );

    await auditService.record(client, {
      actorUserId: null,
      actorType: "service",
      eventType: "document.ocr_completed",
      eventCategory: "clinical_access",
      entityType: "patient_document",
      entityId: document.id,
      patientUserId: document.patient_user_id,
      metadata: {
        engine: result.engineUsed,
        pages: result.pages,
        characters: result.output.raw_text.length,
        attempt: document.ocr_attempts,
        type_mismatch: Boolean(detected && detected !== document.user_selected_type),
        // Deliberately no text.
      },
    });
    return true;
  });
  if (!saved) return;

  log("ocr_completed", {
    documentId: document.id,
    engine: result.engineUsed,
    pages: result.pages,
    characters: result.output.raw_text.length,
    attempt: document.ocr_attempts,
  });

  await attemptRag(document.id);
}

async function failOcr(document, { code, retryable, message = null }) {
  const willRetry = retryable && document.ocr_attempts < MAX_OCR_ATTEMPTS;

  const saved = await withTransaction(async (client) => {
    if (!await lockOcrClaim(client, document)) return false;
    if (document.current_version_id) {
      await client.query(
        `UPDATE patient_document_versions
            SET ocr_error_code = $1, ocr_error_message = $2
          WHERE id = $3`,
        [code, message ? String(message).slice(0, 500) : null, document.current_version_id]
      );
    }

    await client.query(
      `UPDATE patient_documents SET status = $1 WHERE id = $2`,
      [willRetry ? "ocr_pending" : "ocr_failed", document.id]
    );

    await auditService.record(client, {
      actorUserId: null,
      actorType: "service",
      eventType: willRetry ? "document.ocr_retry_scheduled" : "document.ocr_failed",
      eventCategory: "system",
      entityType: "patient_document",
      entityId: document.id,
      patientUserId: document.patient_user_id,
      outcome: willRetry ? "success" : "failure",
      metadata: {
        error_code: code,
        retryable: Boolean(retryable),
        attempt: document.ocr_attempts,
        will_retry: willRetry,
      },
    });
    if (!willRetry) await notifyMilestone(client, document, "action_required");
    return true;
  });
  if (!saved) return;

  log("ocr_failed", {
    documentId: document.id,
    code,
    retryable: Boolean(retryable),
    attempt: document.ocr_attempts,
    willRetry,
  });
}

/* ------------------------------------------------------------------ */
/* RAG handoff                                                         */
/* ------------------------------------------------------------------ */

/**
 * Build the ingest envelope. The human's choices always win: the model's
 * `detected_doc_type` / `extracted_date` are forwarded as evidence, never as the
 * record.
 */
function buildIngestPayload(document, version) {
  return {
    patient_id: document.patient_user_id,
    // STABLE logical document identity, per the ingestion contract: a
    // correction or re-upload re-ingests the SAME document_id, and the RAG
    // replaces its own internal version. Keying this on the version id (the
    // previous behaviour) gave every version a different document_id, so the
    // RAG's "delete every other version of this id" never matched the old
    // points and superseded content stayed searchable forever.
    document_id: uploadDocumentId(document.id),
    uploaded_at: new Date(document.created_at).toISOString(),
    user_selected_type: document.user_selected_type,
    user_selected_date: dateOnly(document.user_selected_date),
    ocr_output: {
      raw_text: version.ocr_raw_text,
      lines: Array.isArray(version.ocr_lines) ? version.ocr_lines : [],
      detected_doc_type: version.ocr_detected_doc_type || null,
      extracted_date: dateOnly(version.ocr_extracted_date),
    },
    session_report_data: null,
  };
}

async function attemptRag(documentId) {
  const { rows } = await pool.query(
    `SELECT d.*, EXISTS (SELECT 1 FROM patient_document_ocr_reviews review WHERE review.document_version_id=d.current_version_id AND review.requires_reindex) AS requires_reindex
       FROM patient_documents d WHERE id = $1 AND deleted_at IS NULL`,
    [documentId]
  );
  const document = rows[0];
  if (!document) return { status: "missing" };
  if (document.requires_reindex) return { status: "review_pending" };
  if (!["ocr_succeeded", "rag_failed"].includes(document.status)) return { status: document.status };

  if (!ragConfig.isConfigured()) {
    // Graceful degradation (P6 option A): OCR succeeded and the text is stored;
    // indexing simply cannot run on this server. The state says so instead of
    // pretending the document is searchable.
    await pool.query(
      `UPDATE patient_documents
          SET rag_error_code = 'rag_not_configured',
              rag_error_message = $2
        WHERE id = $1`,
      [document.id, "The Medical AI service is not configured, so this document was not indexed."]
    );
    log("rag_not_configured", { documentId: document.id });
    return { status: "not_configured" };
  }

  const version = await loadVersion(document.current_version_id);
  if (!version || !version.ocr_raw_text) {
    await markRagFailed(document, "rag_missing_text", "The document has no OCR text to index.", false);
    return { status: "failed" };
  }

  const payload = buildIngestPayload(document, version);

  const claimed = await pool.query(
    `UPDATE patient_documents
        SET status = 'rag_pending',
            rag_requested_at = now(),
            rag_attempts = rag_attempts + 1,
            rag_error_code = NULL,
            rag_error_message = NULL
      WHERE id = $1 AND status = $2 AND deleted_at IS NULL AND current_version_id=$3
        AND NOT EXISTS (SELECT 1 FROM patient_document_ocr_reviews review WHERE review.document_version_id=current_version_id AND review.requires_reindex)
      RETURNING rag_requested_at::text AS request_stamp`,
    [document.id, document.status, document.current_version_id]
  );
  if (!claimed.rowCount) return { status: "not_claimed" };
  document.request_stamp = claimed.rows[0].request_stamp;

  try {
    // 202 means ACCEPTED, not indexed. The row stays `rag_pending` until the
    // reconciliation sweep either confirms nothing (timeout) or a retry fails.
    const accepted = await ragClient.ingestDocument(payload, {
      requestId: requestIdFor(document.id),
    });

    await auditService.record(pool, {
      actorUserId: null,
      actorType: "service",
      eventType: "document.rag_accepted",
      eventCategory: "system",
      entityType: "patient_document",
      entityId: document.id,
      patientUserId: document.patient_user_id,
      metadata: {
        rag_document_id: accepted.documentId,
        accepted_status: accepted.status,
        attempt: document.rag_attempts + 1,
      },
    });

    log("rag_accepted", { documentId: document.id, attempt: document.rag_attempts + 1 });
    return { status: "pending" };
  } catch (err) {
    const code = err && err.code ? err.code : "rag_failed";
    const retryable = RETRYABLE_RAG_CODES.has(code);
    await markRagFailed(document, code, "The document could not be indexed for Medical AI search.", retryable);
    return { status: "failed" };
  }
}

async function markRagFailed(document, code, message, retryable) {
  const attempts = document.rag_attempts + 1;
  const willRetry = retryable && attempts < MAX_RAG_ATTEMPTS;

  await withTransaction(async (client) => {
    const result = await client.query(
      `UPDATE patient_documents SET status = $1, rag_error_code = $2, rag_error_message = $3
        WHERE id=$4 AND deleted_at IS NULL AND status IN ('ocr_succeeded','rag_pending','rag_failed')
          AND ($5::timestamptz IS NULL OR rag_requested_at=$5::timestamptz)`,
      [willRetry ? "ocr_succeeded" : "rag_failed", code, message, document.id, document.request_stamp ?? null]
    );
    if (!result.rowCount) return;
    if (!willRetry) await notifyMilestone(client, document, "action_required");

    await auditService.record(client, {
      actorUserId: null,
      actorType: "service",
      eventType: willRetry ? "document.rag_retry_scheduled" : "document.rag_failed",
      eventCategory: "system",
      entityType: "patient_document",
      entityId: document.id,
      patientUserId: document.patient_user_id,
      outcome: willRetry ? "success" : "failure",
      metadata: { error_code: code, retryable: Boolean(retryable), attempt: attempts, will_retry: willRetry },
    });
  });

  log("rag_failed", { documentId: document.id, code, retryable: Boolean(retryable), willRetry });
}

/**
 * Reconciliation, because the RAG service exposes no status endpoint.
 *
 * A `rag_pending` row older than the timeout becomes `rag_failed` with
 * `rag_index_unconfirmed`. That is deliberately pessimistic: an honest "we could
 * not confirm indexing" is better than a silent "indexed" that nobody verified.
 */
/** Clock skew tolerance when comparing the RAG's updated_at to our request time. */
const RAG_STATUS_SKEW_MS = 120_000;

/**
 * Ask the RAG service what actually happened to each pending document.
 *
 * `202 Accepted` never meant "indexed". Before this existed the worker simply
 * gave up after a timeout and reported `rag_index_unconfirmed`, which was
 * honest but useless: a document that indexed in 3 seconds still looked
 * unconfirmed for ten minutes.
 */
async function reconcilePendingIngestions(documentId = null) {
  const { rows } = await pool.query(
    `SELECT id, patient_user_id, current_version_id, rag_requested_at, rag_requested_at::text AS request_stamp, rag_attempts
       FROM patient_documents
      WHERE status = 'rag_pending'
        AND deleted_at IS NULL
        AND current_version_id IS NOT NULL
        AND rag_requested_at IS NOT NULL AND ($1::uuid IS NULL OR id=$1)
      ORDER BY rag_requested_at ASC
      LIMIT 25`, [documentId]
  );

  let reconciled = 0;
  let unconfirmed = 0;

  for (const row of rows) {
    const documentId = uploadDocumentId(row.id);
    const requestedAt = new Date(row.rag_requested_at).getTime();

    let status;
    try {
      status = await ragClient.getDocumentStatus({
        patientId: row.patient_user_id,
        documentId,
      });
    } catch (err) {
      // The service is unreachable or misbehaving. Do NOT call that a failure:
      // the document may well be indexed. Fall through to the timeout rule.
      unconfirmed += 1;
      log("rag_status_unavailable", { documentId: row.id, code: err.code || "unknown" });
      continue;
    }

    if (status.status === "indexed") {
      const updatedAt = status.updatedAt ? Date.parse(status.updatedAt) : null;
      // A success older than our own request belongs to a previous attempt.
      // Marking it indexed would claim a newer ingest finished when it did not.
      if (updatedAt !== null && updatedAt + RAG_STATUS_SKEW_MS < requestedAt) {
        unconfirmed += 1;
        continue;
      }
      await withTransaction(async client => {
        const updated = await client.query(
          `UPDATE patient_documents SET status='rag_indexed', rag_error_code=NULL, rag_error_message=NULL
            WHERE id=$1 AND status='rag_pending' AND deleted_at IS NULL AND rag_requested_at=$2::timestamptz
              AND current_version_id=$3`, [row.id,row.request_stamp,row.current_version_id]
        );
        if (updated.rowCount) {
          const review = await client.query(`SELECT 1 FROM patient_document_ocr_reviews WHERE document_version_id=$1 AND requires_reindex LIMIT 1`, [row.current_version_id]);
          if (!review.rowCount) await notifyMilestone(client,row,"ready");
        }
      });
      reconciled += 1;
      log("rag_indexed", { documentId: row.id });
      continue;
    }

    if (status.status === "failed") {
      await markRagFailed(
        { ...row, rag_attempts: Math.max(0, row.rag_attempts - 1) },
        `rag_${status.errorCode || "index_failed"}`,
        "The Medical AI service could not index this document.",
        false
      );
      reconciled += 1;
      continue;
    }

    if (status.status === "deleted") {
      // Upstream index removal cannot delete the patient's original file.
      await markRagFailed({ ...row, rag_attempts: Math.max(0, row.rag_attempts - 1) },
        "rag_index_not_found", "Medical AI no longer contains this document.", false);
      reconciled += 1;
      continue;
    }

    if (status.status === "not_found") {
      // 202 guarantees a manifest row was written, so "not found" means it never
      // arrived or was removed. Give it the same grace period as a timeout.
      const ageSeconds = (Date.now() - requestedAt) / 1000;
      if (ageSeconds > RAG_RECONCILE_SECONDS) {
        await markRagFailed(
          { ...row, rag_attempts: Math.max(0, row.rag_attempts - 1) },
          "rag_index_not_found",
          "The Medical AI service has no record of this document.",
          true
        );
        reconciled += 1;
      } else {
        unconfirmed += 1;
      }
      continue;
    }

    // "processing": still working. Nothing to do.
    unconfirmed += 1;
  }

  return { reconciled, unconfirmed, checked: rows.length };
}

/**
 * Finish revocations the RAG service has not confirmed yet.
 *
 * Every version of a document has its own RAG document id (`doc:<version-id>`),
 * so a revocation has to cover all of them - deleting only the current version
 * would leave an older one searchable.
 */
async function synchronizeRevocations(documentId = null) {
  // A revocation is never abandoned: while it is outstanding the patient's
  // Medical AI is blocked (409 rag_revocation_pending), so giving up after N
  // attempts would wedge the account permanently. Retries back off
  // exponentially (5s, 10s, 20s ... capped at 5 min) until the RAG confirms;
  // rag_delete_attempts now only drives the backoff.
  const { rows } = await pool.query(
    `SELECT id, patient_user_id
       FROM patient_documents
      WHERE rag_delete_requested_at IS NOT NULL
        AND rag_deleted_at IS NULL AND ($1::uuid IS NULL OR id=$1)
        AND (
          rag_delete_last_attempt_at IS NULL
          OR rag_delete_last_attempt_at <= now() - make_interval(secs =>
               LEAST(300, 5 * power(2, LEAST(rag_delete_attempts, 6))))
        )
      ORDER BY rag_delete_requested_at ASC
      LIMIT 5`, [documentId]
  );

  let revoked = 0;

  for (const row of rows) {
    const versions = await pool.query(
      `SELECT id FROM patient_document_versions WHERE document_id = $1`,
      [row.id]
    );

    try {
      // The stable id is what current ingests write.
      await ragClient.deleteDocument({
        patientId: row.patient_user_id,
        documentId: uploadDocumentId(row.id),
      });
      // Documents ingested before the identity correction left one RAG id per
      // version. Revoking only the stable id would leave those points behind,
      // so every legacy id is revoked too. Idempotent upstream.
      for (const version of versions.rows) {
        await ragClient.deleteDocument({
          patientId: row.patient_user_id,
          documentId: uploadDocumentId(version.id),
        });
      }
      await pool.query(
        `UPDATE patient_documents
            SET rag_deleted_at = now(),
                rag_delete_last_attempt_at = now(),
                rag_delete_error_code = NULL
          WHERE id = $1`,
        [row.id]
      );
      revoked += 1;
      log("rag_revoked", { documentId: row.id, versions: versions.rowCount });
    } catch (err) {
      await pool.query(
        `UPDATE patient_documents
            SET rag_delete_attempts = rag_delete_attempts + 1,
                rag_delete_last_attempt_at = now(),
                rag_delete_error_code = $2
          WHERE id = $1`,
        [row.id, String(err.code || "rag_delete_failed").slice(0, 80)]
      );
      log("rag_revoke_failed", { documentId: row.id, code: err.code || "unknown" });
    }
  }

  return revoked;
}

// Index only the latest immutable correction. A unique version lets the worker
// distinguish a completed replacement from a previous successful ingest.
async function reconcileOcrCorrections(documentId = null) {
  const { rows } = await pool.query(`SELECT d.id, d.patient_user_id, d.created_at, d.user_selected_type, d.user_selected_date,
    r.id AS review_id,r.effective_text,r.effective_lines,r.verified_type,r.verified_date,
    receipt.status AS receipt_status,receipt.attempt_count
    FROM patient_documents d JOIN LATERAL (SELECT * FROM patient_document_ocr_reviews
      WHERE document_version_id=d.current_version_id ORDER BY revision_number DESC LIMIT 1) r ON true
    LEFT JOIN ocr_review_index_receipts receipt ON receipt.review_id=r.id
    WHERE d.deleted_at IS NULL AND r.requires_reindex AND (receipt.status IS DISTINCT FROM 'indexed')
      AND ($1::uuid IS NULL OR d.id=$1) AND (receipt.next_attempt_at IS NULL OR receipt.next_attempt_at<=now()) ORDER BY r.created_at LIMIT 3`,[documentId]);
  for (const row of rows) {
    const version = row.review_id.replaceAll("-", "");
    const claim = await pool.query(`INSERT INTO ocr_review_index_receipts(review_id,index_version,status,next_attempt_at)
       VALUES ($1,$2,'pending',now()+interval '30 seconds') ON CONFLICT(review_id) DO UPDATE
       SET next_attempt_at=now()+interval '30 seconds' WHERE ocr_review_index_receipts.status <> 'indexed'
       AND ocr_review_index_receipts.next_attempt_at<=now() RETURNING attempt_count`,[row.review_id,version]);
    if (!claim.rowCount) continue;
    try {
      const state = await ragClient.getDocumentStatus({patientId:row.patient_user_id, documentId:uploadDocumentId(row.id)});
      if (state.status === "indexed" && state.version === version) {
        await withTransaction(async client => {
          const updated = await client.query(`UPDATE patient_documents d SET status='rag_indexed',rag_error_code=NULL,rag_error_message=NULL
            WHERE d.id=$1 AND d.deleted_at IS NULL AND $2=(SELECT id FROM patient_document_ocr_reviews WHERE document_version_id=d.current_version_id ORDER BY revision_number DESC LIMIT 1)`,[row.id,row.review_id]);
          if (updated.rowCount) await client.query(`UPDATE ocr_review_index_receipts SET status='indexed',confirmed_at=now() WHERE review_id=$1`,[row.review_id]);
        });
        continue;
      }
      if (state.status === "processing" && state.version === version) continue;
      if (claim.rows[0].attempt_count >= MAX_RAG_ATTEMPTS) {
        await withTransaction(async client=>{
          await client.query(`UPDATE ocr_review_index_receipts SET status='failed',next_attempt_at=now()+interval '5 minutes' WHERE review_id=$1`,[row.review_id]);
          await client.query(`UPDATE patient_documents SET rag_error_code='rag_index_unconfirmed' WHERE id=$1 AND deleted_at IS NULL`,[row.id]);
        });
        continue;
      }
      const latest = await pool.query(`SELECT 1 FROM patient_documents d WHERE id=$1 AND deleted_at IS NULL
        AND $2=(SELECT id FROM patient_document_ocr_reviews WHERE document_version_id=d.current_version_id ORDER BY revision_number DESC LIMIT 1)`,[row.id,row.review_id]);
      if (!latest.rowCount) continue;
      await pool.query("UPDATE ocr_review_index_receipts SET attempt_count=attempt_count+1 WHERE review_id=$1",[row.review_id]);
      await ragClient.ingestDocument({patient_id:row.patient_user_id,document_id:uploadDocumentId(row.id),index_version:version,
        uploaded_at:new Date(row.created_at).toISOString(), user_selected_type:row.verified_type || row.user_selected_type,
        user_selected_date:dateOnly(row.verified_date || row.user_selected_date),ocr_output:{raw_text:row.effective_text,lines:row.effective_lines}},
        {requestId:requestIdFor(row.id)});
    } catch (error) {
      log("rag_correction_failed", {documentId:row.id,code:error.code || "rag_failed"});
    }
  }
}

async function reconcileRag() {
  if (!ragConfig.isConfigured()) return { reconciled: 0, retried: 0, revoked: 0 };

  await reconcileOcrCorrections();
  const ingest = await reconcilePendingIngestions();
  const revoked = await synchronizeRevocations();

  // Fallback: a document that has been pending longer than the timeout AND
  // whose status we could not read is reported as unconfirmed rather than left
  // pending forever. When the status endpoint answers, this never fires.
  const stale = await pool.query(
    `UPDATE patient_documents
        SET status = 'rag_failed',
            rag_error_code = 'rag_index_unconfirmed',
            rag_error_message = $2
      WHERE status = 'rag_pending'
        AND deleted_at IS NULL
        AND rag_requested_at IS NOT NULL
        AND rag_requested_at < now() - make_interval(secs => $1::int)
      RETURNING id, patient_user_id`,
    [
      Math.round(RAG_RECONCILE_SECONDS),
      "The Medical AI service accepted this document but never confirmed that it was indexed.",
    ]
  );

  for (const row of stale.rows) {
    await notifyMilestone(pool, row, "action_required");
    await auditService.record(pool, {
      actorUserId: null,
      actorType: "service",
      eventType: "document.rag_unconfirmed",
      eventCategory: "system",
      entityType: "patient_document",
      entityId: row.id,
      patientUserId: row.patient_user_id,
      outcome: "failure",
      metadata: { error_code: "rag_index_unconfirmed" },
    });
  }

  // Retry transient failures, bounded so one broken service cannot spin.
  const retryable = await pool.query(
    `SELECT id FROM patient_documents
      WHERE status = 'ocr_succeeded'
        AND rag_attempts < $1
        AND rag_error_code = ANY($2::text[])
        AND deleted_at IS NULL
        AND updated_at <= now() - make_interval(secs => $3::int)
      ORDER BY updated_at ASC
      LIMIT 3`,
    [MAX_RAG_ATTEMPTS, [...RETRYABLE_RAG_CODES], RETRY_BASE_SECONDS]
  );

  for (const row of retryable.rows) {
    await attemptRag(row.id);
  }

  if (ingest.reconciled > 0 || stale.rowCount > 0 || retryable.rowCount > 0 || revoked > 0) {
    log("rag_reconciled", {
      confirmed: ingest.reconciled,
      unconfirmed: stale.rowCount,
      retried: retryable.rowCount,
      revoked,
    });
  }

  return {
    reconciled: ingest.reconciled + stale.rowCount,
    retried: retryable.rowCount,
    revoked,
  };
}

/* ------------------------------------------------------------------ */
/* Scheduler                                                           */
/* ------------------------------------------------------------------ */

/** Process at most one pending document. Returns the document, or null. */
async function processOnce(documentId = null) {
  const client = await pool.connect();
  let document;
  try {
    await client.query("BEGIN");
    document = await claimOcrJob(client, documentId);
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  if (!document) return null;
  await processClaimed(document);
  return document;
}

async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    await recoverExpiredOcrClaims();
    for (let processed = 0; processed < JOBS_PER_TICK; processed += 1) {
      const job = await processOnce();
      if (!job) break;
    }
    await reconcileRag();
  } catch (err) {
    // A failed tick must never kill the process or the interval.
    console.error(`[documentJobRunner] tick failed: ${err.message}`);
  } finally {
    ticking = false;
  }
}

function runnerDisabled() {
  return process.env.DISABLE_DOCUMENT_JOB_RUNNER === "1";
}

function start() {
  if (runnerDisabled() || timer) return;
  timer = setInterval(() => {
    tick().catch(() => {});
  }, POLL_INTERVAL_MS);
  // Do not hold the event loop open (tests, graceful shutdown).
  if (typeof timer.unref === "function") timer.unref();
  console.log(`[documentJobRunner] started (poll ${POLL_INTERVAL_MS}ms)`);
}

function stop() {
  if (!timer) return;
  clearInterval(timer);
  timer = null;
  console.log("[documentJobRunner] stopped");
}

/** Wake the worker immediately after an upload instead of waiting a full poll. */
function kick() {
  // One switch disables the whole runner, so a test can drive `processOnce()`
  // deterministically without a background tick racing it.
  if (runnerDisabled()) return;
  setImmediate(() => {
    tick().catch(() => {});
  });
}

/** Manual retry: reset the counters and re-run the RAG handoff for one document. */
async function retryRag(documentId) {
  await pool.query(
    `UPDATE patient_documents SET rag_attempts = 0, rag_error_code = NULL, rag_error_message = NULL
      WHERE id = $1 AND deleted_at IS NULL AND status IN ('ocr_succeeded','rag_failed')
      AND NOT EXISTS (SELECT 1 FROM patient_document_ocr_reviews review WHERE review.document_version_id=current_version_id AND review.requires_reindex)`,
    [documentId]
  );
  return attemptRag(documentId);
}

module.exports = {
  start,
  stop,
  kick,
  tick,
  processOnce,
  recoverExpiredOcrClaims,
  reconcileRag,
  reconcilePendingIngestions,
  reconcileOcrCorrections,
  synchronizeRevocations,
  attemptRag,
  retryRag,
  buildIngestPayload,
  MAX_OCR_ATTEMPTS,
  MAX_RAG_ATTEMPTS,
};
