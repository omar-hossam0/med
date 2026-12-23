const { assertUuid, sha256, dateOnly, iso, withTransaction } = require("../utils/dbHelpers");
const { UUID_REGEX } = require("../utils/validators");
const { httpError } = require("../utils/httpError");
const pool = require("../config/db");
const access = require("./accessService");
const audit = require("./auditService");

const TYPES = new Set(["lab_result", "prescription", "radiology", "medical_report"]);

function reviewView(row) {
  return {
    id: row.id, versionId: row.document_version_id, revision: row.revision_number,
    previousReviewId: row.previous_review_id, reviewerId: row.reviewer_user_id,
    reviewerName: row.reviewer_name || null, decision: row.decision,
    text: row.effective_text, lines: row.effective_lines, type: row.verified_type,
    date: dateOnly(row.verified_date), reason: row.reason, requiresReindex: row.requires_reindex,
    createdAt: iso(row.created_at),
  };
}

async function documentForReview(client, ctx, lock = false) {
  const id = assertUuid(ctx.params.id, "Document");
  const { rows: [document] } = await client.query(
    `SELECT d.id,d.patient_user_id,d.current_version_id,d.status,d.user_selected_type,d.user_selected_date,
            v.ocr_raw_text,v.ocr_lines,v.ocr_execution_id
       FROM patient_documents d JOIN patient_document_versions v ON v.id=d.current_version_id
      WHERE d.id=$1 AND d.deleted_at IS NULL ${lock ? "FOR UPDATE OF d,v" : ""}`, [id]
  );
  if (!document) throw httpError(404,"not_found","Document not found.");
  await access.assertCareAccess(client, ctx, document.patient_user_id);
  return document;
}

async function list(ctx) {
  const document = await documentForReview(pool, ctx);
  const { rows } = await pool.query(
    `SELECT r.*, (r.requires_reindex AND receipt.status IS DISTINCT FROM 'indexed') AS requires_reindex,u.full_name AS reviewer_name FROM patient_document_ocr_reviews r
       LEFT JOIN ocr_review_index_receipts receipt ON receipt.review_id=r.id
       JOIN users u ON u.id=r.reviewer_user_id WHERE document_version_id=$1 ORDER BY revision_number DESC`,
    [document.current_version_id]
  );
  await audit.recordClinicalAccess(pool,{actorUserId:ctx.actorId,patientUserId:document.patient_user_id,
    entityType:"patient_document_ocr_review",entityId:document.id,context:ctx.context});
  return { versionId: document.current_version_id, reviews: rows.map(reviewView) };
}

function validate(body) {
  if (!body || (typeof body.version_id !== "string" || !UUID_REGEX.test(body.version_id)) ||
      !Object.hasOwn(body, "expected_review_id") || (body.expected_review_id !== null && (typeof body.expected_review_id !== "string" || !UUID_REGEX.test(body.expected_review_id))) ||
      !["reviewed", "corrected"].includes(body.decision)) {
    throw httpError(400,"validation_error","Select the exact document version, review revision and decision.");
  }
  const text = typeof body.text === "string" ? body.text.replace(/\r\n?/g,"\n").trim() : null;
  const reason = typeof body.reason === "string" ? body.reason.trim() || null : null;
  const type = body.verified_type ?? null;
  const date = body.verified_date ?? null;
  const parsedDate = typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(date+"T00:00:00Z") : null;
  if ((body.decision === "corrected" && (!text || !reason)) || (text !== null && (text.length > 100000 || text.includes("\0"))) ||
      (reason && (reason.length > 1000 || reason.includes("\0"))) || (type !== null && !TYPES.has(type)) ||
      (date !== null && (!parsedDate || !Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0,10) !== date || date > new Date().toISOString().slice(0,10)))) {
    throw httpError(400,"validation_error","Provide valid correction text, reason and optional verified type and date.");
  }
  return { text, reason, type, date };
}

async function create(ctx) {
  const body = ctx.body;
  const input = validate(body);
  return withTransaction(async client => {
    const document = await documentForReview(client, ctx, true);
    if (document.current_version_id !== body.version_id || !document.ocr_raw_text ||
        !["ocr_succeeded","rag_pending","rag_indexed","rag_failed"].includes(document.status)) {
      throw httpError(409,"ocr_version_conflict","The document or its extraction changed. Refresh before reviewing.");
    }
    const { rows: [last] } = await client.query(
      `SELECT * FROM patient_document_ocr_reviews WHERE document_version_id=$1 ORDER BY revision_number DESC LIMIT 1`, [document.current_version_id]
    );
    if ((last?.id ?? null) !== body.expected_review_id) throw httpError(409,"ocr_review_conflict","Another review was saved. Refresh and compare it before trying again.");
    const hash = sha256(document.ocr_raw_text);
    if (last && last.source_text_hash !== hash) throw httpError(409,"ocr_version_conflict","The extraction changed. Refresh before reviewing.");
    const original = last?.effective_text ?? document.ocr_raw_text;
    if (body.decision === "reviewed" && input.text !== null && input.text !== original.trim()) {
      throw httpError(400,"validation_error","Use a correction when changing text.");
    }
    const text = body.decision === "corrected" ? input.text : original;
    const lines = body.decision === "corrected" ? text.split("\n").filter(line=>line.trim()) : last?.effective_lines ?? document.ocr_lines ?? text.split("\n");
    const type = input.type ?? last?.verified_type ?? null;
    const date = input.date ?? dateOnly(last?.verified_date);
    const requiresReindex = Boolean(last?.requires_reindex || body.decision === "corrected" ||
      (type && type !== document.user_selected_type) || (date && date !== dateOnly(document.user_selected_date)));
    const { rows: [review] } = await client.query(
      `INSERT INTO patient_document_ocr_reviews(document_version_id,revision_number,previous_review_id,source_ocr_execution_id,source_text_hash,
        reviewer_user_id,decision,effective_text,effective_lines,verified_type,verified_date,reason,requires_reindex)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10,$11,$12,$13) RETURNING *`,
      [document.current_version_id,(last?.revision_number ?? 0)+1,last?.id ?? null,document.ocr_execution_id,hash,ctx.actorId,
        body.decision,text,JSON.stringify(lines),type,date,input.reason,requiresReindex]
    );
    await audit.recordMutation(client,{actorUserId:ctx.actorId,eventType:"document.ocr_review_saved",eventCategory:"approval",
      entityType:"patient_document_ocr_review",entityId:review.id,patientUserId:document.patient_user_id,
      context:ctx.context,metadata:{document_id:document.id,version_id:document.current_version_id,revision:review.revision_number,decision:review.decision,requires_reindex:requiresReindex}});
    return { review: reviewView(review) };
  });
}

module.exports = { list, create };
