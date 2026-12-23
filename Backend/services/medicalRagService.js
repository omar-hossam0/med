/**
 * Medical RAG orchestration (Python service behind the Express gateway).
 *
 * This is the authorised gateway described in the integration contract:
 *
 *   Doctor browser -> Express (this module) -> Python RAG -> Qdrant / LLM
 *
 * Everything that decides *whether* a request may happen lives here:
 * authentication is upstream (requireAuth/requireRole), and this module adds
 * the record-level care check, patient-scoped conversation ownership, payload
 * construction, response validation, citation mapping, persistence and audit.
 *
 * Deliberately absent: embeddings, retrieval, prompts, Qdrant access and any
 * direct read of the RAG's SQLite manifest. Those belong to the Python service.
 * The backend never inspects the RAG's storage, and never treats its own
 * PostgreSQL transaction as covering an HTTP side effect.
 *
 * The existing lexical reference retrieval in `referenceService.js` is a
 * different subsystem and is left untouched. It returns verbatim excerpts, not
 * generated answers; the two are stored with different `rag_queries.engine`
 * values so they can never be confused later.
 */
const crypto = require("crypto");
const pool = require("../config/db");
const accessService = require("./accessService");
const auditService = require("./auditService");
const ragClient = require("../integrations/ragClient");
const { RagServiceError } = ragClient;
const { Validator } = require("../utils/validators");
const { httpError } = require("../utils/httpError");
const { assertUuid, iso, dateOnly, withTransaction } = require("../utils/dbHelpers");
const { REPORT_1, REPORT_2, PROFILE_SECTIONS, reportPresentation } = require("../utils/reportContent");
const {
  DOCUMENT_ID_MAX,
  isUuid,
  reportDocumentId,
  uploadDocumentId,
  parseDocumentId,
  isAcceptableIngestDocumentId,
} = require("./ragDocumentIdentity");

const ENGINE = "medical_rag";

const DOC_TYPE_LABEL = {
  lab_result: "Lab result",
  prescription: "Prescription",
  radiology: "Imaging report",
  medical_report: "Medical report",
  session_report: "Consultation report",
};

/** The RAG only ever forwards a short window; the service applies the same cap. */
const HISTORY_MESSAGES = 5;
const HISTORY_CHARS = 1000;

/* ------------------------------------------------------------------ */
/* Small helpers                                                      */
/* ------------------------------------------------------------------ */

function requestIdOf(ctx) {
  const raw = ctx?.req?.headers?.["x-request-id"];
  if (typeof raw === "string") {
    const text = raw.trim();
    if (text && text.length <= 128) {
      let printable = true;
      for (const char of text) {
        const code = char.charCodeAt(0);
        if (code < 0x21 || code > 0x7e) {
          printable = false;
          break;
        }
      }
      if (printable) return text;
    }
  }
  return crypto.randomUUID();
}

/**
 * Translate a RAG client failure into the application error envelope.
 *
 * 401 upstream is a service-key problem (502), never "the doctor signed out".
 * 429 upstream is "temporarily busy" (503 + Retry-After), because the doctor
 * did not exceed a per-user limit.
 */
function toHttpError(err) {
  if (!(err instanceof RagServiceError)) return err;

  switch (err.code) {
    case "rag_invalid_request":
    case "rag_bad_response":
      return httpError(502, err.code, "The Medical AI service rejected the request. This is an integration defect, not a user error.");
    case "rag_unauthorized":
      return httpError(502, err.code, "The Medical AI service is misconfigured. An administrator has been notified.");
    case "rag_document_too_large":
      return httpError(413, err.code, "The document is too large to index.");
    case "rag_model_mismatch":
      return httpError(503, err.code, "The Medical AI index must be rebuilt before it can serve requests.");
    case "rag_busy":
    case "rag_unavailable":
    case "rag_timeout":
    case "rag_not_configured":
      return httpError(503, err.code, "The Medical AI service is temporarily unavailable. Patient records are unaffected.");
    default:
      return httpError(503, "rag_unavailable", "The Medical AI service is temporarily unavailable.");
  }
}

function retryAfterOf(err) {
  if (err instanceof RagServiceError && err.retryAfterSeconds != null) {
    return String(err.retryAfterSeconds);
  }
  return null;
}

function docTypeLabel(docType, docDate) {
  const label = DOC_TYPE_LABEL[docType] || "Medical document";
  return docDate ? `${label} · ${docDate}` : label;
}

/** Only string values, trimmed and capped, reach the RAG or the database. */
function clip(value, max) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  return text.length > max ? text.slice(0, max) : text;
}

function readOptionalFilters(v, raw) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    v.fail("optional_filters", "Filters must be an object.");
    return null;
  }
  const docType = v.oneOf(raw.doc_type, "optional_filters.doc_type", Object.keys(DOC_TYPE_LABEL), {
    required: false,
    label: "Document type",
  });
  const dateFrom = v.isoDate(raw.date_from, "optional_filters.date_from", {
    required: false,
    label: "From date",
  });
  const dateTo = v.isoDate(raw.date_to, "optional_filters.date_to", { required: false, label: "To date" });
  if (dateFrom && dateTo && dateFrom > dateTo) v.fail("optional_filters.date_to", "To date must be on or after from date.");
  const documentId = raw.document_id;
  if (documentId != null && (typeof documentId !== "string" || !parseDocumentId(documentId))) v.fail("optional_filters.document_id", "Select a valid indexed document.");
  const filters = {};
  if (documentId) filters.document_id = documentId;
  if (dateTo) filters.date_to = dateTo;
  if (docType) filters.doc_type = docType;
  if (dateFrom) filters.date_from = dateFrom;
  return filters;
}

/* ------------------------------------------------------------------ */
/* Citation resolution                                                */
/* ------------------------------------------------------------------ */

/**
 * Map each RAG source back to a row the doctor may open.
 *
 * A source that cannot be mapped is still returned — the doctor must see what
 * the answer was built from — but `resolution.resolvable` is false and no link
 * is offered. A source that maps to a *different patient* is not a gap, it is a
 * leak: the caller must discard the whole answer.
 */
async function resolveSources(executor, patientId, sources, { selection = false } = {}) {
  const reportIds = [];
  const uploadIds = [];
  for (const source of sources) {
    const parsed = parseDocumentId(source.documentId);
    if (!parsed || !isUuid(parsed.id)) continue;
    if (parsed.namespace === "report") reportIds.push(parsed.id);
    // `doc:<id>` is now the STABLE logical document id. Citations stored before
    // the identity correction used `doc:<version-id>`, so both are resolved.
    if (parsed.namespace === "doc") uploadIds.push(parsed.id);
  }

  const reportsById = new Map();
  if (reportIds.length > 0) {
    const { rows } = await executor.query(
      `SELECT mr.id, mr.patient_user_id, mr.consultation_id, mr.report_type,
              mr.status, mr.publication_state,
              (SELECT v.id FROM report_versions v WHERE v.report_id=mr.id AND v.review_decision='approved' ORDER BY v.version_number DESC LIMIT 1) AS version_id
         FROM medical_reports mr
        WHERE mr.id = ANY($1::uuid[])`,
      [reportIds]
    );
    for (const row of rows) reportsById.set(row.id, row);
  }

  /** Keyed by whichever id the citation used: document id or legacy version id. */
  const uploadsById = new Map();
  if (uploadIds.length > 0) {
    const byDocument = await executor.query(
      `SELECT d.id AS document_id, d.patient_user_id, d.deleted_at, d.user_selected_type,
              d.title, d.status, d.current_version_id,
              d.current_version_id AS version_id,
              (SELECT receipt.index_version FROM patient_document_ocr_reviews review LEFT JOIN ocr_review_index_receipts receipt ON receipt.review_id=review.id
                WHERE review.document_version_id=d.current_version_id ORDER BY review.revision_number DESC LIMIT 1) AS corrected_index_version,
              COALESCE((SELECT review.requires_reindex AND receipt.status IS DISTINCT FROM 'indexed' FROM patient_document_ocr_reviews review LEFT JOIN ocr_review_index_receipts receipt ON receipt.review_id=review.id
                WHERE review.document_version_id=d.current_version_id ORDER BY review.revision_number DESC LIMIT 1),false) AS correction_pending,
              (SELECT count(*)::int FROM patient_document_versions v
                WHERE v.document_id = d.id) AS version_count
         FROM patient_documents d
        WHERE d.id = ANY($1::uuid[])`,
      [uploadIds]
    );
    for (const row of byDocument.rows) uploadsById.set(row.document_id, { ...row, matchedBy: "document" });

    const byVersion = await executor.query(
      `SELECT v.id AS version_id, v.document_id, d.patient_user_id, d.deleted_at,
              d.user_selected_type, d.title, d.status, d.current_version_id,
              (SELECT receipt.index_version FROM patient_document_ocr_reviews review LEFT JOIN ocr_review_index_receipts receipt ON receipt.review_id=review.id WHERE review.document_version_id=v.id ORDER BY review.revision_number DESC LIMIT 1) AS corrected_index_version,
              COALESCE((SELECT review.requires_reindex AND receipt.status IS DISTINCT FROM 'indexed' FROM patient_document_ocr_reviews review LEFT JOIN ocr_review_index_receipts receipt ON receipt.review_id=review.id WHERE review.document_version_id=v.id ORDER BY review.revision_number DESC LIMIT 1),false) AS correction_pending
         FROM patient_document_versions v
         JOIN patient_documents d ON d.id = v.document_id
        WHERE v.id = ANY($1::uuid[])`,
      [uploadIds]
    );
    for (const row of byVersion.rows) {
      if (!uploadsById.has(row.version_id)) {
        uploadsById.set(row.version_id, { ...row, matchedBy: "version" });
      }
    }
  }

  return sources.map((source) => {
    const parsed = parseDocumentId(source.documentId);
    if (!parsed) {
      return { ...source, resolution: { resolvable: false, reason: "unrecognised_document" } };
    }
    if (parsed.namespace === "doc") {
      const row = uploadsById.get(parsed.id);
      if (!row) {
        return { ...source, resolution: { resolvable: false, reason: "not_found" } };
      }
      if (row.patient_user_id !== patientId) {
        // The answer was generated for this patient only; a source naming
        // another patient's document must never become a link.
        return { ...source, resolution: { resolvable: false, reason: "patient_mismatch" } };
      }
      if (row.deleted_at) {
        // Revoked by the patient. The evidence may still be quoted, but the
        // file is no longer accessible and must not be offered as a link.
        return { ...source, resolution: { resolvable: false, reason: "revoked" } };
      }

      // A legacy citation names the version explicitly, so the exact file can
      // be served even after a re-upload. A stable-id citation does not carry a
      // version: it can only be honoured while the index reflects the single
      // file that was indexed. Once a document has more than one version, the
      // cited text may belong to a superseded file, and opening the current one
      // would silently substitute a different document. Report the ambiguity
      // instead of guessing.
      if (row.correction_pending) return { ...source, resolution:{ resolvable:false,reason:"ocr_correction_pending" } };
      if (!selection && row.corrected_index_version && source.indexVersion !== row.corrected_index_version) {
        return { ...source, resolution: {resolvable:false, reason:"ocr_correction_pending"} };
      }
      const exactVersionId =
        row.matchedBy === "version" ? row.version_id : row.current_version_id;

      if (
        row.matchedBy === "document" &&
        (row.status !== "rag_indexed" || Number(row.version_count) > 1)
      ) {
        return { ...source, resolution: { resolvable: false, reason: "version_ambiguous" } };
      }

      return {
        ...source,
        resolution: {
          resolvable: true,
          kind: "patient_document",
          documentId: row.document_id,
          versionId: exactVersionId,
          docType: row.user_selected_type,
          title: row.title,
          // True when the document has been superseded since this version was
          // indexed: the link still opens the cited file, but the record has
          // moved on.
          superseded: exactVersionId !== row.current_version_id,
          openPath: `/api/doctor/documents/${row.document_id}/file?version=${exactVersionId}`,
        },
      };
    }

    const row = reportsById.get(parsed.id);
    if (!row) {
      return { ...source, resolution: { resolvable: false, reason: "not_found" } };
    }
    if (row.patient_user_id !== patientId) {
      return { ...source, resolution: { resolvable: false, reason: "patient_mismatch" } };
    }
    if (!selection && row.version_id && source.indexVersion !== row.version_id.replaceAll("-", "")) return { ...source, resolution: {resolvable:false,reason:"version_ambiguous"} };
    if (!["approved","released"].includes(row.status)) return { ...source, resolution: {resolvable:false,reason:"revoked"} };
    return {
      ...source,
      resolution: {
        resolvable: true,
        kind: "clinical_report",
        reportId: row.id,
        consultationId: row.consultation_id,
        reportType: row.report_type,
        status: row.status,
        publicationState: row.publication_state,
        // The authorised report view lives inside the consultation workspace.
        openPath: `/doctor/consultation/${row.consultation_id}`,
      },
    };
  });
}

/* ------------------------------------------------------------------ */
/* Persistence                                                        */
/* ------------------------------------------------------------------ */

async function loadHistory(executor, conversationId, actorId, patientId) {
  const { rows } = await executor.query(
    `SELECT id, question, answer, answer_status
       FROM rag_queries
      WHERE conversation_id = $1 AND asked_by_user_id = $2 AND engine = $3
      ORDER BY created_at ASC`,
    [conversationId, actorId, ENGINE]
  );

  const messages = [];
  for (const row of rows) {
    if (row.id && row.answer) {
      const {rows:citations}=await executor.query("SELECT source_document_id,source_index_version FROM rag_citations WHERE rag_query_id=$1",[row.id]);
      const sources=await resolveSources(executor,patientId,citations.map(c=>({documentId:c.source_document_id,indexVersion:c.source_index_version})));
      if((row.answer_status === "answered" && !sources.length) || sources.some(source=>!source.resolution.resolvable || source.resolution.superseded)) continue;
    }
    messages.push({ role: "user", content: clip(row.question, HISTORY_CHARS) || "" });
    if (row.answer) messages.push({ role: "assistant", content: clip(row.answer, HISTORY_CHARS) || "" });
  }
  // Only the trailing window matters, and sending less patient text is better.
  return messages.filter((m) => m.content).slice(-HISTORY_MESSAGES);
}

/**
 * Verify a conversation belongs to this doctor AND this patient.
 * A conversation id from another patient or another doctor is a 404, not a 403:
 * existence is not confirmed to a caller who has no business knowing it.
 */
async function assertConversationOwnership(executor, conversationId, actorId, patientId) {
  const { rows } = await executor.query(
    `SELECT DISTINCT patient_user_id
       FROM rag_queries
      WHERE conversation_id = $1 AND asked_by_user_id = $2 AND engine = $3
      UNION SELECT patient_user_id FROM medical_rag_requests WHERE conversation_id=$1 AND doctor_user_id=$2`,
    [conversationId, actorId, ENGINE]
  );
  if (rows.length === 0) {
    throw httpError(404, "not_found", "Conversation not found.");
  }
  if (rows.some((row) => row.patient_user_id !== patientId)) {
    throw httpError(404, "not_found", "Conversation not found.");
  }
}

/**
 * Store one answered exchange and its citations.
 *
 * Runs AFTER the RAG call: a slow external HTTP request must never hold a
 * PostgreSQL transaction open, and a transaction cannot roll back an HTTP side
 * effect. The audit rows join this transaction so a stored answer always has
 * its access record.
 */
async function persistExchange({
  actorId,
  patientId,
  conversationId,
  question,
  answer,
  answerStatus,
  sources,
  latencyMs,
  requestId,
  context,
  claim = null,
}) {
  return withTransaction(async (client) => {
    await accessService.assertCareAccess(client,{actorId,context},patientId);
    await assertNoPendingOcrCorrection(client,patientId);
    await assertNoPendingRevocation(client,patientId);
    if (claim) {
      const locked = await client.query("SELECT id FROM medical_rag_requests WHERE id=$1 AND attempt_token=$2 AND query_id IS NULL FOR UPDATE", [claim.id, claim.token]);
      if (!locked.rowCount) throw httpError(409, "rag_request_replaced", "This request was superseded. Retry to recover the saved answer.");
    }
    const inserted = await client.query(
      `INSERT INTO rag_queries
         (asked_by_user_id, patient_user_id, conversation_id, question, answer,
          answer_status, latency_ms, completed_at, engine, request_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, now(), $8, $9)
       RETURNING id, created_at`,
      [
        actorId,
        patientId,
        conversationId,
        question,
        answer,
        answerStatus,
        latencyMs,
        ENGINE,
        requestId,
      ]
    );
    const queryId = inserted.rows[0].id;
    if (claim) await client.query("UPDATE medical_rag_requests SET query_id=$1 WHERE id=$2 AND attempt_token=$3", [queryId, claim.id, claim.token]);

    for (let index = 0; index < sources.length; index += 1) {
      const source = sources[index];
      await client.query(
        `INSERT INTO rag_citations
           (rag_query_id, chunk_id, rank, relevance_score, quoted_text,
            source_type, source_label, source_document_id, source_doc_type,
            source_doc_date, source_index_version)
         VALUES ($1, NULL, $2, NULL, $3, 'patient_document', $4, $5, $6, $7, $8)`,
        [
          queryId,
          index + 1,
          clip(source.referenceSnippet, 1000),
          docTypeLabel(source.docType, source.docDate),
          source.documentId,
          source.docType,
          source.docDate,
          source.indexVersion ?? null,
        ]
      );
    }

    await auditService.record(client, {
      actorUserId: actorId,
      actorType: "user",
      eventType: "rag.medical_query_answered",
      eventCategory: "system",
      entityType: "rag_query",
      entityId: queryId,
      patientUserId: patientId,
      requestId,
      ip: context?.ip ?? null,
      userAgent: context?.userAgent ?? null,
      metadata: {
        engine: ENGINE,
        answer_status: answerStatus,
        source_count: sources.length,
        unresolved_sources: sources.filter((s) => !s.resolution?.resolvable).length,
        latency_ms: latencyMs,
      },
    });

    await auditService.recordClinicalAccess(client, {
      actorUserId: actorId,
      patientUserId: patientId,
      entityType: "patient_chart",
      entityId: patientId,
      metadata: { sections: ["medical_ai"], engine: ENGINE },
      context: context || {},
    });

    return { queryId, createdAt: iso(inserted.rows[0].created_at) };
  });
}

async function recordFailure(ctx, { patientId, operation, code, requestId, upstreamStatus }) {
  try {
    await auditService.record(pool, {
      actorUserId: ctx.actorId,
      actorType: "user",
      eventType: "rag.medical_query_failed",
      eventCategory: "system",
      entityType: "patient_chart",
      entityId: patientId,
      patientUserId: patientId,
      outcome: "failure",
      requestId,
      ip: ctx.context?.ip ?? null,
      userAgent: ctx.context?.userAgent ?? null,
      metadata: { engine: ENGINE, operation, error_code: code, upstream_status: upstreamStatus ?? null },
    });
  } catch (err) {
    // An audit outage must not mask the original failure the doctor is shown.
    console.error("[medicalRag] could not record failure audit:", err.message);
  }
}

/* ------------------------------------------------------------------ */
/* Doctor: ask                                                        */
/* ------------------------------------------------------------------ */


/**
 * Refuse to answer while a revocation is still owed to the RAG service.
 *
 * A patient can delete a document at any moment. The application hides it
 * immediately and the worker revokes its vectors, but between those two the
 * content is still physically present in Qdrant. Selective exclusion at query
 * time would need a per-request filter the retriever does not expose, so the
 * safe answer is the blunt one: do not generate an answer for this patient at
 * all until the revocation is confirmed. An empty answer cannot leak a document
 * that no longer exists.
 *
 * The condition clears itself as soon as the worker succeeds, so this is a
 * short, self-healing window rather than a permanent block.
 */
async function assertNoPendingRevocation(executor, patientId) {
  const { rows } = await executor.query(
    `SELECT count(*)::int AS pending
       FROM patient_documents
      WHERE patient_user_id = $1
        AND rag_delete_requested_at IS NOT NULL
        AND rag_deleted_at IS NULL`,
    [patientId]
  );
  if ((rows[0]?.pending ?? 0) > 0) {
    throw httpError(
      409,
      "rag_revocation_pending",
      "A document was removed from this patient's record and the AI index is still being updated. Please try again shortly."
    );
  }
}

async function assertNoPendingOcrCorrection(executor, patientId) {
  const { rows } = await executor.query(
    `SELECT 1 FROM patient_documents d JOIN LATERAL (SELECT * FROM patient_document_ocr_reviews
      WHERE document_version_id=d.current_version_id ORDER BY revision_number DESC LIMIT 1) review ON true
      LEFT JOIN ocr_review_index_receipts receipt ON receipt.review_id=review.id
      WHERE d.patient_user_id=$1 AND d.deleted_at IS NULL AND review.requires_reindex AND receipt.status IS DISTINCT FROM 'indexed' LIMIT 1`, [patientId]
  );
  if (rows.length) throw httpError(409, "rag_correction_pending", "A reviewed document correction awaits indexing. Medical AI is temporarily unavailable for this patient.");
}

async function claimAsk(ctx, patientId, id, requestedConversationId, question, filters) {
  const token = crypto.randomUUID();
  const conversationId = requestedConversationId || crypto.randomUUID();
  return withTransaction(async client => {
    await client.query(`INSERT INTO medical_rag_requests(id,doctor_user_id,patient_user_id,conversation_id,question,filters,attempt_token,lease_until)
      VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,now()+interval '75 seconds') ON CONFLICT (id) DO NOTHING`,
      [id,ctx.actorId,patientId,conversationId,question,JSON.stringify(filters),token]);
    const { rows:[row] } = await client.query(`SELECT *, filters=$2::jsonb AS same_filters, lease_until>now() AS active
      FROM medical_rag_requests WHERE id=$1 FOR UPDATE`,[id,JSON.stringify(filters)]);
    if (row.doctor_user_id !== ctx.actorId || row.patient_user_id !== patientId) throw httpError(404,"not_found","Request not found.");
    if (row.question !== question || !row.same_filters || (requestedConversationId && requestedConversationId !== row.conversation_id)) throw httpError(409,"rag_request_conflict","This request belongs to a different question or evidence scope.");
    if (row.query_id) return { id, conversationId:row.conversation_id, queryId:row.query_id };
    if (row.attempt_token !== token && row.active) throw httpError(409,"rag_request_pending","The question is still being processed. Retry shortly to recover its answer.");
    await client.query("UPDATE medical_rag_requests SET attempt_token=$2, lease_until=now()+interval '75 seconds' WHERE id=$1",[id,token]);
    return { id, token, conversationId:row.conversation_id };
  });
}

async function releaseAsk(claim) {
  if (claim?.token) await pool.query("UPDATE medical_rag_requests SET lease_until=now() WHERE id=$1 AND attempt_token=$2 AND query_id IS NULL", [claim.id,claim.token]);
}

async function recoverAsk(ctx, patientId, claim) {
  const { rows:[row] } = await pool.query("SELECT * FROM rag_queries WHERE id=$1 AND asked_by_user_id=$2 AND patient_user_id=$3", [claim.queryId,ctx.actorId,patientId]);
  if (!row) throw httpError(404,"not_found","Saved answer not found.");
  const { rows:citations } = await pool.query("SELECT * FROM rag_citations WHERE rag_query_id=$1 ORDER BY rank",[row.id]);
  const sources = await resolveSources(pool,patientId,citations.map(c => ({documentId:c.source_document_id,docType:c.source_doc_type,docDate:dateOnly(c.source_doc_date),referenceSnippet:c.quoted_text,indexVersion:c.source_index_version})));
  if (sources.some(source => !source.resolution.resolvable || source.resolution.superseded)) throw httpError(409,"rag_evidence_unavailable","The saved answer's evidence is no longer available.");
  return { queryId:row.id,conversationId:row.conversation_id,patientId,question:row.question,answer:row.answer,answerStatus:row.answer_status,sources,citationMapping:true,requestId:row.request_id,createdAt:iso(row.created_at) };
}

async function ask(ctx) {
  const patientId = assertUuid(ctx.params.id, "Patient");
  const v = new Validator();
  const question = v.text(ctx.body.question, "question", {
    required: true,
    min: 1,
    max: 2000,
    label: "Question",
  });
  const requestedConversationId = v.uuid(ctx.body.conversation_id, "conversation_id");
  const logicalId = v.uuid(ctx.body.client_request_id, "client_request_id");
  const optionalFilters = readOptionalFilters(v, ctx.body.optional_filters);
  v.done();

  // Authorization BEFORE any upstream call: a denied doctor must not cause the
  // RAG service to read anything at all.
  await accessService.assertCareAccess(pool, ctx, patientId);
  await assertNoPendingOcrCorrection(pool, patientId);
  await assertNoPendingRevocation(pool, patientId);

  if (requestedConversationId) {
    await assertConversationOwnership(pool, requestedConversationId, ctx.actorId, patientId);
  }
  if (optionalFilters?.document_id) {
    const [source] = await resolveSources(pool,patientId,[{documentId:optionalFilters.document_id}], {selection:true});
    if (!source.resolution.resolvable || source.resolution.superseded) throw httpError(404,"not_found","Indexed evidence not found.");
  }
  const claim = logicalId ? await claimAsk(ctx, patientId, logicalId, requestedConversationId, question, optionalFilters || {}) : null;
  if (claim?.queryId) return recoverAsk(ctx, patientId, claim);
  const conversationId = claim?.conversationId || requestedConversationId || crypto.randomUUID();
  try {
  const history = await loadHistory(pool, conversationId, ctx.actorId, patientId);

  const requestId = logicalId || requestIdOf(ctx);
  const payload = {
    patient_id: patientId,
    doctor_query: question,
    chat_history: history,
    optional_filters: optionalFilters || {},
  };

  let result;
  try {
    result = await ragClient.askQuestion(payload, { requestId, ...(claim ? {retries:0} : {}) });
  } catch (err) {
    await recordFailure(ctx, {
      patientId,
      operation: "ask",
      code: err.code || "unknown",
      requestId,
      upstreamStatus: err.upstreamStatus,
    });
    const mapped = toHttpError(err);
    const retryAfter = retryAfterOf(err);
    mapped.headers = { "X-Request-ID": requestId, ...(retryAfter && mapped.statusCode === 503 ? {"Retry-After":retryAfter} : {}) };
    throw mapped;
  }

  await accessService.assertCareAccess(pool, ctx, patientId);
  await assertNoPendingOcrCorrection(pool, patientId);
  await assertNoPendingRevocation(pool, patientId);
  const resolved = await resolveSources(pool, patientId, result.sources);

  // A citation naming another patient's report is a data-leak signal. The
  // generated answer may already contain that patient's content, so it is
  // withheld rather than shown with the bad citation hidden.
  const mismatch = resolved.find((source) => source.resolution.reason === "patient_mismatch");
  if (mismatch) {
    console.error("[medicalRag] citation patient mismatch withheld; document:", mismatch.documentId);
    await recordFailure(ctx, {
      patientId,
      operation: "ask",
      code: "citation_patient_mismatch",
      requestId,
      upstreamStatus: 200,
    });
    throw httpError(
      502,
      "rag_citation_mismatch",
      "The Medical AI service returned evidence that does not belong to this patient. The answer was withheld."
    );
  }

  if (resolved.some(source => !source.resolution.resolvable || source.resolution.superseded ||
      (optionalFilters?.document_id && source.documentId !== optionalFilters.document_id) ||
      (optionalFilters?.doc_type && source.docType !== optionalFilters.doc_type) ||
      (optionalFilters?.date_from && (!source.docDate || source.docDate < optionalFilters.date_from)) ||
      (optionalFilters?.date_to && (!source.docDate || source.docDate > optionalFilters.date_to)))) {
    throw httpError(409,"rag_evidence_unavailable","The answer's evidence is missing, outdated or outside the selected scope.");
  }
  const answerStatus = resolved.length === 0 ? "insufficient_evidence" : "answered";
  const persisted = await persistExchange({
    actorId: ctx.actorId,
    patientId,
    conversationId,
    question,
    answer: result.answer,
    answerStatus,
    sources: resolved,
    latencyMs: Math.round(result.durationMs ?? 0),
    requestId,
    context: ctx.context,
    claim,
  });

  return {
    queryId: persisted.queryId,
    conversationId,
    patientId,
    question,
    answer: result.answer,
    answerStatus,
    sources: resolved,
    citationMapping: Boolean(claim),
    requestId,
    createdAt: persisted.createdAt,
  };
  } finally {
    await releaseAsk(claim);
  }
}

/* ------------------------------------------------------------------ */
/* Doctor: patient summary                                            */
/* ------------------------------------------------------------------ */

async function summary(ctx) {
  const patientId = assertUuid(ctx.params.id, "Patient");
  const v = new Validator();
  const language = v.oneOf(ctx.body.language, "language", ["ar", "en"], {
    required: false,
    label: "Language",
  });
  const maxDocuments = v.integer(ctx.body.max_documents, "max_documents", { min: 1, max: 50, label: "Document limit" });
  const optionalFilters = readOptionalFilters(v, ctx.body.optional_filters);
  v.done();

  await accessService.assertCareAccess(pool, ctx, patientId);
  await assertNoPendingOcrCorrection(pool, patientId);
  await assertNoPendingRevocation(pool, patientId);

  if (optionalFilters?.document_id) {
    const [source] = await resolveSources(pool,patientId,[{documentId:optionalFilters.document_id}], {selection:true});
    if (!source.resolution.resolvable || source.resolution.superseded) throw httpError(404,"not_found","Indexed evidence not found.");
  }
  const requestId = requestIdOf(ctx);
  const payload = { patient_id: patientId };
  if (language) payload.language = language;
  if (maxDocuments) payload.max_documents = maxDocuments;
  if (optionalFilters) payload.optional_filters = optionalFilters;

  let result;
  try {
    result = await ragClient.getPatientSummary(payload, { requestId });
  } catch (err) {
    await recordFailure(ctx, {
      patientId,
      operation: "summary",
      code: err.code || "unknown",
      requestId,
      upstreamStatus: err.upstreamStatus,
    });
    const mapped = toHttpError(err);
    const retryAfter = retryAfterOf(err);
    if (retryAfter && mapped.statusCode === 503) mapped.headers = { "Retry-After": retryAfter };
    throw mapped;
  }

  await accessService.assertCareAccess(pool,ctx,patientId);
  await assertNoPendingOcrCorrection(pool, patientId);
  await assertNoPendingRevocation(pool, patientId);
  const resolvedSources = await resolveSources(pool, patientId, result.sources);
  const mismatch = resolvedSources.find((source) => source.resolution.reason === "patient_mismatch");
  if (mismatch) {
    await recordFailure(ctx, {
      patientId,
      operation: "summary",
      code: "citation_patient_mismatch",
      requestId,
      upstreamStatus: 200,
    });
    throw httpError(
      502,
      "rag_citation_mismatch",
      "The Medical AI service returned evidence that does not belong to this patient. The summary was withheld."
    );
  }

  const isOutsideScope = source => !source.resolution.resolvable || source.resolution.superseded ||
    (optionalFilters?.document_id && source.documentId !== optionalFilters.document_id) ||
    (optionalFilters?.doc_type && source.docType !== optionalFilters.doc_type) ||
    (optionalFilters?.date_from && (!source.docDate || source.docDate < optionalFilters.date_from)) ||
    (optionalFilters?.date_to && (!source.docDate || source.docDate > optionalFilters.date_to));
  if (resolvedSources.some(isOutsideScope)) throw httpError(409,"rag_evidence_unavailable","The summary evidence is no longer available or outside the selected scope.");
  const sections = [];
  for (const section of result.sections) {
    const sectionSources = await resolveSources(pool,patientId,section.sources);
    if (sectionSources.some(isOutsideScope)) throw httpError(409,"rag_evidence_unavailable","The summary evidence is no longer available or outside the selected scope.");
    sections.push({
      key: section.key,
      title: section.title,
      content: section.content,
      sources: sectionSources,
    });
  }

  // A summary is a doctor brief, not a question: it is audited but NOT written
  // to rag_queries, which models conversation turns and would misrepresent it.
  await auditService.record(pool, {
    actorUserId: ctx.actorId,
    actorType: "user",
    eventType: "rag.patient_summary_generated",
    eventCategory: "system",
    entityType: "patient_chart",
    entityId: patientId,
    patientUserId: patientId,
    requestId,
    ip: ctx.context?.ip ?? null,
    userAgent: ctx.context?.userAgent ?? null,
    metadata: {
      engine: ENGINE,
      status: result.status,
      section_count: sections.length,
      source_count: resolvedSources.length,
      language: language || null,
    },
  });

  await auditService.recordClinicalAccess(pool, {
    actorUserId: ctx.actorId,
    patientUserId: patientId,
    entityType: "patient_chart",
    entityId: patientId,
    metadata: { sections: ["medical_ai_summary"], engine: ENGINE },
    context: ctx.context || {},
  });

  return {
    status: result.status,
    message: result.message,
    sections,
    sources: resolvedSources,
    patientId,
    requestId,
  };
}

/* ------------------------------------------------------------------ */
/* Doctor: conversation history                                       */
/* ------------------------------------------------------------------ */

/**
 * Threads this doctor started for this patient, newest first.
 *
 * Authorization is re-checked on every call: a conversation id is not a
 * capability, so revoked care access also revokes access to its history.
 */
async function listEvidenceSources(ctx) {
  const patientId=assertUuid(ctx.params.id,"Patient");
  await accessService.assertCareAccess(pool,ctx,patientId);
  const {rows:reports}=await pool.query(`SELECT mr.id,mr.report_type,c.started_at,
    (SELECT v.id FROM report_versions v WHERE v.report_id=mr.id AND v.review_decision='approved' ORDER BY v.version_number DESC LIMIT 1) AS version_id
    FROM medical_reports mr JOIN consultations c ON c.id=mr.consultation_id WHERE mr.patient_user_id=$1 AND mr.status IN ('approved','released')
    ORDER BY c.started_at DESC LIMIT 20`,[patientId]);
  const sources=[];
  for (const row of reports) {
    if (!row.version_id) continue;
    try {
      const id=reportDocumentId(row.id);
      const status=await ragClient.getDocumentStatus({patientId,documentId:id});
      if(status.status==='indexed' && status.version===row.version_id.replaceAll("-", "")) sources.push({documentId:id,label:`Consultation report · ${dateOnly(row.started_at) || "Date unavailable"} · ${row.report_type}`});
    } catch { break; }
  }
  return {sources};
}

async function listConversations(ctx) {
  const patientId = assertUuid(ctx.params.id, "Patient");
  await accessService.assertCareAccess(pool, ctx, patientId);

  const { rows } = await pool.query(
    `SELECT conversation_id,
            min(created_at) AS started_at,
            max(created_at) AS last_at,
            count(*)::int AS messages,
            (array_agg(question ORDER BY created_at))[1] AS title
       FROM (SELECT conversation_id,created_at,question FROM rag_queries
        WHERE asked_by_user_id=$1 AND patient_user_id=$2 AND engine=$3 AND conversation_id IS NOT NULL
        UNION ALL SELECT conversation_id,created_at,question FROM medical_rag_requests
        WHERE doctor_user_id=$1 AND patient_user_id=$2 AND query_id IS NULL) threads
      GROUP BY conversation_id
      ORDER BY last_at DESC
      LIMIT 50`,
    [ctx.actorId, patientId, ENGINE]
  );

  return {
    conversations: rows.map((row) => ({
      id: row.conversation_id,
      patientId,
      title: row.title,
      messages: row.messages,
      startedAt: iso(row.started_at),
      lastAt: iso(row.last_at),
    })),
  };
}

/** One thread, with its stored evidence, for a doctor who may still see it. */
async function getConversation(ctx) {
  const conversationId = assertUuid(ctx.params.id, "Conversation");
  const { rows } = await pool.query(
    `SELECT id, patient_user_id, question, answer, answer_status, created_at,
       EXISTS (SELECT 1 FROM medical_rag_requests req WHERE req.query_id=rag_queries.id) AS citation_mapping,
       NULL::uuid AS client_request_id,NULL::jsonb AS filters
       FROM rag_queries
      WHERE conversation_id = $1 AND asked_by_user_id = $2 AND engine = $3
      UNION ALL SELECT id,patient_user_id,question,NULL AS answer,
        CASE WHEN lease_until>now() THEN 'pending' ELSE 'failed' END,created_at,false,id,filters
      FROM medical_rag_requests WHERE conversation_id=$1 AND doctor_user_id=$2 AND query_id IS NULL
      ORDER BY created_at ASC`,
    [conversationId, ctx.actorId, ENGINE]
  );
  if (rows.length === 0) throw httpError(404, "not_found", "Conversation not found.");

  const patientId = rows[0].patient_user_id;
  await accessService.assertCareAccess(pool, ctx, patientId);

  const { rows: citations } = await pool.query(
    `SELECT rag_query_id, rank, quoted_text, source_label, source_document_id,
            source_doc_type, source_doc_date, source_index_version
       FROM rag_citations
      WHERE rag_query_id = ANY($1::uuid[])
      ORDER BY rag_query_id, rank`,
    [rows.map((row) => row.id)]
  );

  const byQuery = new Map();
  for (const citation of citations) {
    const list = byQuery.get(citation.rag_query_id) || [];
    list.push(citation);
    byQuery.set(citation.rag_query_id, list);
  }

  const historicalSources = await resolveSources(pool,patientId,citations.map(c => ({documentId:c.source_document_id,docType:c.source_doc_type,docDate:dateOnly(c.source_doc_date),referenceSnippet:c.quoted_text,indexVersion:c.source_index_version})));
  const sourceByRank = new Map(citations.map((c,i)=>[`${c.rag_query_id}:${c.rank}`, historicalSources[i]]));
  return {
    conversation: {
      id: conversationId,
      patientId,
      title: rows[0].question,
      startedAt: iso(rows[0].created_at),
      lastAt: iso(rows[rows.length - 1].created_at),
      messages: rows.map((row) => ({
        id: row.id,
        question: row.question,
        answer: (byQuery.get(row.id) || []).some(c => (!sourceByRank.get(`${c.rag_query_id}:${c.rank}`)?.resolution.resolvable || sourceByRank.get(`${c.rag_query_id}:${c.rank}`)?.resolution.superseded)) ? "The previous answer's evidence is no longer available." : row.answer,
        answerStatus: (byQuery.get(row.id) || []).some(c => (!sourceByRank.get(`${c.rag_query_id}:${c.rank}`)?.resolution.resolvable || sourceByRank.get(`${c.rag_query_id}:${c.rank}`)?.resolution.superseded)) ? "insufficient_evidence" : row.answer_status,
        createdAt: iso(row.created_at),
        citationMapping: Boolean(row.citation_mapping),
        clientRequestId: row.client_request_id,
        filters: row.filters,
        sources: (byQuery.get(row.id) || []).map((citation) => ({
          documentId: citation.source_document_id,
          docType: citation.source_doc_type,
          docDate: citation.source_doc_date ? iso(citation.source_doc_date).slice(0, 10) : null,
          indexVersion: citation.source_index_version,
          referenceSnippet: sourceByRank.get(`${citation.rag_query_id}:${citation.rank}`)?.resolution.resolvable ? citation.quoted_text : "",
          sourceLabel: citation.source_label,
          // Stored citations are shown as evidence only; the resolution is
          // recomputed on the ask response, not trusted from history.
          resolution: sourceByRank.get(`${citation.rag_query_id}:${citation.rank}`).resolution,
        })),
      })),
    },
  };
}

/* ------------------------------------------------------------------ */
/* Internal: ingestion                                                */
/* ------------------------------------------------------------------ */

/**
 * Build `session_report_data` from the report PostgreSQL actually holds.
 *
 * An `approved_at` value supplied by a caller is not proof of clinical
 * approval. Only the latest doctor-approved version of an approved report is
 * ever read, and the caller cannot supply the clinical text at all.
 */
async function buildSessionReportFromApprovedReport(client, reportId, patientId, { includeVersion = false } = {}) {
  const { rows } = await client.query(
    `SELECT mr.id, mr.patient_user_id, mr.consultation_id, mr.report_type,
            mr.status, mr.publication_state,
            c.started_at AS consultation_started_at,
            rv.id AS version_id, rv.content, rv.content_schema_version, rv.rendered_text, rv.reviewed_at
       FROM medical_reports mr
       JOIN consultations c ON c.id = mr.consultation_id
       LEFT JOIN LATERAL (
         SELECT v.id, v.content, v.content_schema_version, v.rendered_text, v.reviewed_at
           FROM report_versions v
          WHERE v.report_id = mr.id AND v.review_decision = 'approved'
          ORDER BY v.version_number DESC
          LIMIT 1
       ) rv ON TRUE
      WHERE mr.id = $1`,
    [reportId]
  );

  if (rows.length === 0) throw httpError(404, "not_found", "Clinical report not found.");
  const report = rows[0];
  if (report.patient_user_id !== patientId) {
    throw httpError(404, "not_found", "Clinical report not found.");
  }
  if (!["approved", "released"].includes(report.status)) {
    throw httpError(409, "report_not_approved", "Only an approved clinical report may be indexed.");
  }
  if (!report.version_id) {
    throw httpError(409, "report_not_approved", "The report has no doctor-approved version.");
  }

  const content = report.content && typeof report.content === "object" ? report.content : {};
  const sectionKeys = PROFILE_SECTIONS.map(([key]) => key);

  // The RAG caps the joined document text at 100 000 characters and answers
  // 413 above that. The per-field caps below keep the worst case under it, so
  // an oversized report is trimmed at a field boundary instead of failing the
  // whole ingestion after the HTTP call was already sent.
  const data = {};
  if (report.report_type === REPORT_1) {
    const summary = reportPresentation(report);
    if (summary.contentState === "available") data.full_report_text = clip(summary.renderedText, 50_000);
  } else {
    for (const key of sectionKeys) {
      const value = clip(content[key], 8_000);
      if (value) data[key] = value;
    }
    // The RAG chunker builds its parent text and labels from the named fields
    // when no separate full_report_text is supplied.
    if (report.report_type !== REPORT_2 || !sectionKeys.some((key) => data[key])) {
      const fullText = clip(report.rendered_text, 50_000);
      if (fullText) data.full_report_text = fullText;
    }
  }
  if (!data.full_report_text && !sectionKeys.some((key) => data[key])) {
    throw httpError(409, "report_not_indexable", "The approved report has no indexable clinical text.");
  }

  const consultationDate =
    report.consultation_started_at instanceof Date
      ? report.consultation_started_at.toISOString().slice(0, 10)
      : null;
  if (consultationDate) data.consultation_date = consultationDate;
  if (report.reviewed_at instanceof Date) data.approved_at = report.reviewed_at.toISOString();

  return includeVersion ? {data,version:report.version_id.replaceAll("-", "")} : data;
}

async function assertPatientExists(executor, patientId) {
  const { rows } = await executor.query(
    `SELECT 1
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN roles r       ON r.id = ur.role_id
      WHERE u.id = $1 AND r.name = 'patient' AND u.status = 'active'`,
    [patientId]
  );
  if (rows.length === 0) throw httpError(404, "not_found", "Patient not found.");
}

/**
 * Internal ingestion. Callable only with the service token — never a browser.
 *
 * Two sources, exactly one per request:
 *   ocr_output          the normalised text from the OCR pipeline (future)
 *   report_id           an approved clinical report, read from PostgreSQL
 *
 * `session_report_data` may be supplied instead of `report_id` ONLY when
 * RAG_ALLOW_SYNTHETIC_REPORTS=1 (development). Synthetic content is forced into
 * the `doc:` namespace so it can never resolve to an approved report later.
 */
async function ingest(ctx) {
  const v = new Validator();
  const patientId = v.uuid(ctx.body.patient_id, "patient_id", { required: true });
  const uploadedAt = v.datetime(ctx.body.uploaded_at, "uploaded_at", { required: true });
  const selectedType = v.oneOf(ctx.body.user_selected_type, "user_selected_type", Object.keys(DOC_TYPE_LABEL), {
    label: "Document type",
  });
  const selectedDate = v.isoDate(ctx.body.user_selected_date, "user_selected_date", {
    required: false,
    label: "Document date",
  });
  const rawReportId = v.uuid(ctx.body.report_id, "report_id");
  const hasOcr = ctx.body.ocr_output !== undefined && ctx.body.ocr_output !== null;
  const hasRawReport = ctx.body.session_report_data !== undefined && ctx.body.session_report_data !== null;
  v.done();

  if (hasOcr && (rawReportId || hasRawReport)) {
    throw httpError(400, "validation_error", "Provide exactly one of ocr_output, report_id or session_report_data.");
  }
  if (!hasOcr && !rawReportId && !hasRawReport) {
    throw httpError(400, "validation_error", "Provide exactly one of ocr_output, report_id or session_report_data.");
  }

  const syntheticAllowed = process.env.RAG_ALLOW_SYNTHETIC_REPORTS === "1";
  if (hasRawReport && !syntheticAllowed) {
    throw httpError(
      403,
      "synthetic_reports_disabled",
      "Raw session report content is only accepted in development; supply report_id instead."
    );
  }

  const client = await pool.connect();
  let payload;
  try {
    await assertPatientExists(client, patientId);

    if (hasOcr) {
      const rawText = clip(ctx.body.ocr_output?.raw_text, 100_000);
      if (!rawText) throw httpError(400, "empty_text", "ocr_output.raw_text must contain text.");
      const documentId = ctx.body.document_id;
      if (!isAcceptableIngestDocumentId(documentId)) {
        throw httpError(400, "validation_error", "document_id is required and may not use the reserved 'report:' namespace.");
      }
      payload = {
        patient_id: patientId,
        document_id: String(documentId).trim(),
        uploaded_at: uploadedAt,
        user_selected_type: selectedType,
        user_selected_date: selectedDate,
        ocr_output: {
          raw_text: rawText,
          lines: Array.isArray(ctx.body.ocr_output?.lines)
            ? ctx.body.ocr_output.lines.filter((line) => typeof line === "string").slice(0, 5_000)
            : [],
          detected_doc_type:
            typeof ctx.body.ocr_output?.detected_doc_type === "string"
              ? ctx.body.ocr_output.detected_doc_type
              : null,
          extracted_date:
            typeof ctx.body.ocr_output?.extracted_date === "string"
              ? ctx.body.ocr_output.extracted_date
              : null,
        },
        session_report_data: null,
      };
    } else if (rawReportId) {
      if (selectedType !== "session_report") {
        throw httpError(400, "validation_error", "report_id requires user_selected_type 'session_report'.");
      }
      const approved = await buildSessionReportFromApprovedReport(client,rawReportId,patientId,{includeVersion:true});
      payload = {
        patient_id: patientId,
        document_id: reportDocumentId(rawReportId),
        index_version: approved.version,
        uploaded_at: uploadedAt,
        user_selected_type: "session_report",
        user_selected_date: selectedDate,
        ocr_output: null,
        session_report_data: approved.data,
      };
    } else {
      if (selectedType !== "session_report") {
        throw httpError(400, "validation_error", "session_report_data requires user_selected_type 'session_report'.");
      }
      const documentId = ctx.body.document_id;
      if (!isAcceptableIngestDocumentId(documentId) || String(documentId).trim().startsWith("report:")) {
        throw httpError(400, "validation_error", "Synthetic reports require a document_id outside the 'report:' namespace.");
      }
      const data = {};
      const caps = {
        chief_complaint: 8_000,
        history_of_present_illness: 8_000,
        assessment_and_diagnosis: 8_000,
        treatment_plan: 8_000,
        full_report_text: 50_000,
        consultation_date: 10,
        approved_at: 40,
      };
      for (const [key, cap] of Object.entries(caps)) {
        const value = clip(ctx.body.session_report_data?.[key], cap);
        if (value) data[key] = value;
      }
      if (Object.keys(data).length === 0) {
        throw httpError(400, "empty_text", "session_report_data must contain at least one non-empty field.");
      }
      payload = {
        patient_id: patientId,
        document_id: String(documentId).trim(),
        uploaded_at: uploadedAt,
        user_selected_type: "session_report",
        user_selected_date: selectedDate,
        ocr_output: null,
        session_report_data: data,
      };
    }
  } finally {
    client.release();
  }

  const requestId = requestIdOf(ctx);
  let accepted;
  try {
    accepted = await ragClient.ingestDocument(payload, { requestId });
  } catch (err) {
    try {
      await auditService.record(pool, {
        actorUserId: null,
        actorType: "service",
        eventType: "rag.document_ingest_failed",
        eventCategory: "system",
        entityType: "patient_document",
        // audit_logs.entity_id is a UUID; a RAG document id is not one.
        entityId: null,
        patientUserId: patientId,
        outcome: "failure",
        requestId,
        metadata: {
          engine: ENGINE,
          document_id: payload.document_id,
          error_code: err.code || "unknown",
          doc_type: payload.user_selected_type,
        },
      });
    } catch (auditErr) {
      console.error("[medicalRag] could not record ingest failure:", auditErr.message);
    }
    throw toHttpError(err);
  }

  await auditService.record(pool, {
    actorUserId: null,
    actorType: "service",
    eventType: "rag.document_ingested",
    eventCategory: "system",
    entityType: "patient_document",
    // audit_logs.entity_id is a UUID; a RAG document id is not one.
    entityId: null,
    patientUserId: patientId,
    requestId,
    metadata: {
      engine: ENGINE,
      document_id: payload.document_id,
      doc_type: payload.user_selected_type,
      accepted_status: accepted.status,
      source: payload.session_report_data ? "session_report" : "ocr",
    },
  });

  return {
    documentId: accepted.documentId,
    // 202 means accepted for processing, NOT indexed. The RAG exposes no status
    // endpoint today, so this is the only honest state to report.
    status: accepted.status,
    patientId,
    requestId,
  };
}

/* ------------------------------------------------------------------ */
/* Readiness                                                          */
/* ------------------------------------------------------------------ */

/**
 * Operational probe for administrators. Liveness only: a 200 from /health does
 * not prove Qdrant, the embedding models or the LLM providers work, and this
 * response says so rather than inventing a "ready" flag.
 */
async function readiness() {
  const config = require("../config/ragConfig").describe();
  if (!config.configured) {
    return { configured: false, reachable: false, status: null, readinessVerified: false };
  }
  try {
    const health = await ragClient.getHealth();
    return {
      configured: true,
      reachable: true,
      status: health.status,
      service: health.service,
      readinessVerified: false,
      note: "Liveness only. Qdrant, embedding models and LLM providers are not verified by this probe.",
    };
  } catch (err) {
    return {
      configured: true,
      reachable: false,
      status: null,
      readinessVerified: false,
      errorCode: err.code || "rag_unavailable",
    };
  }
}

module.exports = {
  ENGINE,
  DOCUMENT_ID_MAX,
  ask,
  summary,
  ingest,
  listConversations,
  listEvidenceSources,
  getConversation,
  readiness,
  resolveSources,
  // Exported for unit tests.
  _internal: { buildSessionReportFromApprovedReport, docTypeLabel, toHttpError },
};
