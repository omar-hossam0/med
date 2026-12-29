/**
 * Transcripts and reports (Phase 5).
 *
 * Version rows are immutable once reviewed; status columns on transcripts and
 * medical_reports are maintained by database triggers and are NEVER written
 * directly here. Only a doctor-approved transcript version may feed a report,
 * and only a doctor-approved Report 1 may be published to a patient.
 */
const pool = require("../config/db");
const { generateProfileProposals } = require("./profileProposals");
const reportDispatch = require("./reportDispatch");
const auditService = require("./auditService");
const accessService = require("./accessService");
const { Validator } = require("../utils/validators");
const { httpError } = require("../utils/httpError");
const { assertUuid, sha256, iso, withTransaction } = require("../utils/dbHelpers");
const { serializeReport } = require("../utils/clinicalSerializers");
const { loadPublishedReports } = require("./publishedReportService");
const { REPORT_1, REPORT_2, PROFILE_SECTIONS, SUMMARY_VERSION, summaryContent, profileDraftContent, reportPresentation } = require("../utils/reportContent");

const REPORT_TYPES = [
  "report_1_patient_summary",
  "report_2_structured_profile",
  "report_3_medical_report",
];

function transcriptRow(row) {
  return {
    id: row.id,
    consultationId: row.consultation_id,
    recordingId: row.recording_id || null,
    source: row.source,
    language: row.language,
    status: row.status,
    createdAt: iso(row.created_at),
  };
}

function transcriptVersionRow(row, { includeContent = false } = {}) {
  const version = {
    id: row.id,
    transcriptId: row.transcript_id,
    versionNumber: row.version_number,
    contentFormat: row.content_format,
    isDoctorEdited: Boolean(row.is_doctor_edited),
    contentHash: row.content_hash,
    reviewDecision: row.review_decision || null,
    reviewedByUserId: row.reviewed_by_user_id || null,
    reviewedAt: iso(row.reviewed_at),
    reviewNote: row.review_note || null,
    createdAt: iso(row.created_at),
  };
  if (includeContent) version.content = row.content;
  return version;
}

function requireSummary(summary, status) {
  if (summary.contentState === "available") return;
  const errors = {
    conflict: ["report_content_conflict", "Structured sections and rendered text do not match."],
    unsupported: ["report_schema_unsupported", "This report content schema is unsupported."],
    invalid: ["report_content_invalid", "A report requires complete sections with non-empty text."],
  };
  throw httpError(status, ...errors[summary.contentState]);
}

function reportRow(row) {
  return {
    id: row.id,
    consultationId: row.consultation_id,
    patientUserId: row.patient_user_id,
    doctorUserId: row.doctor_user_id,
    reportType: row.report_type,
    status: row.status,
    publicationState: row.publication_state,
    publishedVersionId: row.published_version_id || null,
    publishedAt: iso(row.published_at),
    createdAt: iso(row.created_at),
  };
}

function reportVersionRow(row, { includeContent = false, reportType = row.report_type } = {}) {
  const version = {
    id: row.id,
    reportId: row.report_id,
    versionNumber: row.version_number,
    contentSchemaVersion: row.content_schema_version,
    sourceTranscriptVersionId: row.source_transcript_version_id,
    ...reportPresentation(row, reportType),
    generatedByExecutionId: row.generated_by_execution_id || null,
    editedByUserId: row.edited_by_user_id || null,
    contentHash: row.content_hash,
    reviewDecision: row.review_decision || null,
    reviewedByUserId: row.reviewed_by_user_id || null,
    reviewedAt: iso(row.reviewed_at),
    reviewNote: row.review_note || null,
    createdAt: iso(row.created_at),
  };
  if (includeContent) version.content = reportType === REPORT_1 ? { sections: version.sections } : row.content;
  return version;
}

/* ------------------------------- transcripts ------------------------------ */

async function listConsultationTranscripts(ctx) {
  const consultationId = assertUuid(ctx.params.id, "Consultation");
  await accessService.assertConsultationAccess(pool, ctx, consultationId);
  const { rows } = await pool.query(
    `SELECT * FROM transcripts WHERE consultation_id = $1 ORDER BY created_at DESC`,
    [consultationId]
  );
  return { transcripts: rows.map(transcriptRow) };
}

async function getTranscript(ctx) {
  const id = assertUuid(ctx.params.id, "Transcript");
  const transcript = await accessService.assertTranscriptAccess(pool, ctx, id);
  const { rows } = await pool.query(
    `SELECT * FROM transcript_versions WHERE transcript_id = $1 ORDER BY version_number`,
    [id]
  );
  await auditService.recordClinicalAccess(pool, {
    actorUserId: ctx.actorId,
    patientUserId: transcript.patient_user_id,
    entityType: "transcript",
    entityId: id,
    metadata: { consultation_id: transcript.consultation_id },
    context: ctx.context,
  });
  return {
    transcript: transcriptRow(transcript),
    versions: rows.map((row) => transcriptVersionRow(row, { includeContent: true })),
  };
}

async function createTranscript(ctx) {
  const { body } = ctx;
  const v = new Validator();
  const consultationId = v.uuid(body.consultation_id, "consultation_id", { required: true });
  const content = v.text(body.content, "content", { required: true, min: 1, max: 200000, label: "Transcript content" });
  const language = v.text(body.language, "language", { max: 16, label: "Language" });
  const contentFormat = v.oneOf(body.content_format || "plain_text", "content_format", ["plain_text", "json"], {
    required: false, label: "Content format",
  });
  v.done();

  return withTransaction(async (client) => {
    // Serialize a manual start with delivery of a first machine draft. A late
    // callback must observe any doctor-authored transcript before inserting.
    const consultation = await accessService.assertConsultationAccess(client, ctx, consultationId, { forUpdate: true });
    const created = await client.query(
      `INSERT INTO transcripts (consultation_id, source, language, created_by_user_id)
       VALUES ($1, 'manual', $2, $3) RETURNING *`,
      [consultationId, language || "en", ctx.actorId]
    );
    const transcript = created.rows[0];
    const version = await client.query(
      `INSERT INTO transcript_versions
         (transcript_id, version_number, content, content_format,
          is_doctor_edited, edited_by_user_id, content_hash)
       VALUES ($1, 1, $2, $3, TRUE, $4, $5) RETURNING *`,
      [transcript.id, content, contentFormat || "plain_text", ctx.actorId, sha256(content)]
    );
    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "transcript.version_created",
      eventCategory: "clinical_access",
      entityType: "transcript_version",
      entityId: version.rows[0].id,
      patientUserId: consultation.patient_user_id,
      after: { transcript_id: transcript.id, version_number: 1, source: "manual" },
      metadata: {},
      context: ctx.context,
    });
    const { rows } = await client.query(`SELECT * FROM transcripts WHERE id = $1`, [transcript.id]);
    return { transcript: transcriptRow(rows[0]), version: transcriptVersionRow(version.rows[0], { includeContent: true }) };
  });
}

async function createTranscriptVersion(ctx) {
  const transcriptId = assertUuid(ctx.params.id, "Transcript");
  const v = new Validator();
  const content = v.text(ctx.body.content, "content", { required: true, min: 1, max: 200000, label: "Transcript content" });
  const contentFormat = v.oneOf(ctx.body.content_format || ctx.body.contentFormat || "plain_text", "content_format", ["plain_text", "json"], {
    required: false, label: "Content format",
  });
  v.done();

  return withTransaction(async (client) => {
    const transcript = await accessService.assertTranscriptAccess(client, ctx, transcriptId, { forUpdate: true });
    const max = await client.query(
      `SELECT COALESCE(MAX(version_number), 0) + 1 AS next FROM transcript_versions WHERE transcript_id = $1`,
      [transcriptId]
    );
    const versionNumber = Number(max.rows[0].next);
    const { rows } = await client.query(
      `INSERT INTO transcript_versions
         (transcript_id, version_number, content, content_format,
          is_doctor_edited, edited_by_user_id, content_hash)
       VALUES ($1, $2, $3, $4, TRUE, $5, $6) RETURNING *`,
      [transcriptId, versionNumber, content, contentFormat || "plain_text", ctx.actorId, sha256(content)]
    );
    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "transcript.version_created",
      eventCategory: "clinical_access",
      entityType: "transcript_version",
      entityId: rows[0].id,
      patientUserId: transcript.patient_user_id,
      after: { transcript_id: transcriptId, version_number: versionNumber, is_doctor_edited: true },
      metadata: {},
      context: ctx.context,
    });
    return { version: transcriptVersionRow(rows[0], { includeContent: true }) };
  });
}

async function reviewTranscriptVersion(ctx) {
  const versionId = assertUuid(ctx.params.id, "Transcript version");
  const v = new Validator();
  const decision = v.oneOf(ctx.body.decision, "decision", ["approved", "rejected"], { label: "Decision" });
  const note = v.text(ctx.body.note, "note", { max: 1000, label: "Review note" });
  v.done();

  return withTransaction(async (client) => {
    const current = await accessService.assertTranscriptVersionAccess(client, ctx, versionId, { forReview: true });
    if (current.review_decision) {
      throw httpError(409, "version_conflict", "This version has already been reviewed. Create a new version instead.");
    }
    const { rows } = await client.query(
      `UPDATE transcript_versions
          SET review_decision = $1, reviewed_by_user_id = $2, reviewed_at = now(), review_note = $3
        WHERE id = $4 RETURNING *`,
      [decision, ctx.actorId, note, versionId]
    );
    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "transcript.reviewed",
      eventCategory: "approval",
      entityType: "transcript_version",
      entityId: versionId,
      patientUserId: current.patient_user_id,
      before: { review_decision: null },
      after: { review_decision: decision },
      metadata: { transcript_id: current.transcript_id, version_number: current.version_number },
      context: ctx.context,
    });
    if (decision === "approved") await reportDispatch.enqueueApproval(client, versionId);
    return { version: transcriptVersionRow(rows[0]) };
  });
}

async function getPatientTranscript(ctx) {
  const id = assertUuid(ctx.params.id, "Transcript");
  const { rows } = await pool.query(
    `SELECT t.*, c.patient_user_id
       FROM transcripts t
       JOIN consultations c ON c.id = t.consultation_id
      WHERE t.id = $1 AND c.patient_user_id = $2 AND t.status = 'approved'`,
    [id, ctx.actorId]
  );
  if (rows.length === 0) throw httpError(404, "not_found", "Transcript not found.");
  const { rows: versions } = await pool.query(
    `SELECT * FROM transcript_versions
      WHERE transcript_id = $1 AND review_decision = 'approved'
      ORDER BY version_number DESC LIMIT 1`,
    [id]
  );
  if (versions.length === 0) throw httpError(404, "not_found", "Transcript not found.");
  return {
    transcript: transcriptRow(rows[0]),
    approvedVersion: transcriptVersionRow(versions[0], { includeContent: true }),
  };
}

/* --------------------------------- reports -------------------------------- */

// Called with the verified execution and locked consultation. Keep Report 3
// reserved without inventing a version. Each fresh generation appends drafts.
async function saveAgentDrafts(client, { consultation, transcriptVersionId, executionId, contentByType }) {
  const reports = [];
  for (const type of REPORT_TYPES) {
    await client.query(
      `INSERT INTO medical_reports (consultation_id, patient_user_id, doctor_user_id, report_type)
       VALUES ($1, $2, $3, $4) ON CONFLICT (consultation_id, report_type) DO NOTHING`,
      [consultation.id, consultation.patient_user_id, consultation.doctor_user_id, type]);
    const content = contentByType[type];
    if (!content) continue;
    const { rows: [report] } = await client.query(
      `SELECT id FROM medical_reports WHERE consultation_id = $1 AND report_type = $2
         AND patient_user_id = $3 AND doctor_user_id = $4 FOR UPDATE`,
      [consultation.id, type, consultation.patient_user_id, consultation.doctor_user_id]);
    if (!report) throw httpError(409, "report_conflict", "Report ownership does not match this consultation.");
    const json = JSON.stringify(content);
    const { rows: [version] } = await client.query(
      `INSERT INTO report_versions (report_id, version_number, content, content_schema_version,
          source_transcript_version_id, generated_by_execution_id, content_hash)
       SELECT $1, COALESCE(MAX(version_number), 0) + 1, $2::jsonb, $6, $3, $4, $5
         FROM report_versions WHERE report_id = $1 RETURNING id`,
      [report.id, json, transcriptVersionId, executionId, sha256(json), type === REPORT_1 ? SUMMARY_VERSION : "v1"]);
    reports.push({ id: report.id, reportType: type, versionId: version.id });
  }
  return reports;
}

async function listConsultationReports(ctx) {
  const consultationId = assertUuid(ctx.params.id, "Consultation");
  const consultation = await accessService.assertConsultationAccess(pool, ctx, consultationId);
  const { rows } = await pool.query(
    `SELECT * FROM medical_reports
      WHERE consultation_id = $1 AND patient_user_id = $2 AND doctor_user_id = $3
      ORDER BY report_type`,
    [consultationId, consultation.patient_user_id, consultation.doctor_user_id]
  );
  const reports = [];
  for (const row of rows) {
    const { rows: versions } = await pool.query(
      `SELECT id, version_number, review_decision, reviewed_at, created_at
         FROM report_versions WHERE report_id = $1 ORDER BY version_number`,
      [row.id]
    );
    reports.push({ ...reportRow(row), versions });
  }
  return { reports };
}

async function getReport(ctx) {
  const reportId = assertUuid(ctx.params.id, "Report");
  const report = await accessService.assertReportAccess(pool, ctx, reportId);
  const { rows } = await pool.query(
    `SELECT * FROM report_versions WHERE report_id = $1 ORDER BY version_number`,
    [reportId]
  );
  await auditService.recordClinicalAccess(pool, {
    actorUserId: ctx.actorId,
    patientUserId: report.patient_user_id,
    entityType: "medical_report",
    entityId: reportId,
    metadata: { report_type: report.report_type },
    context: ctx.context,
  });
  return {
    report: reportRow(report),
    versions: rows.map((row) => reportVersionRow(row, { includeContent: true, reportType: report.report_type })),
  };
}

async function getReportVersion(ctx) {
  const reportId = assertUuid(ctx.params.id, "Report");
  const versionId = assertUuid(ctx.params.versionId, "Report version");
  const version = await accessService.assertReportVersionAccess(pool, ctx, versionId);
  if (version.report_id !== reportId) {
    throw httpError(404, "not_found", "Report version not found.");
  }
  return { version: reportVersionRow(version, { includeContent: true }) };
}

// Agent-generated drafts and manual edits must use the same approved source
// from this report's encounter. Authorization for another chart is irrelevant.
async function assertApprovedTranscriptVersion(client, versionId, consultationId, patientId) {
  const { rows } = await client.query(
    `SELECT tv.review_decision, t.consultation_id, c.patient_user_id, c.status AS visit_status
       FROM transcript_versions tv
       JOIN transcripts t ON t.id = tv.transcript_id
       JOIN consultations c ON c.id = t.consultation_id
      WHERE tv.id = $1 FOR SHARE OF tv, t, c`,
    [versionId]
  );
  const source = rows[0];
  if (!source || source.consultation_id !== consultationId || source.patient_user_id !== patientId) {
    throw httpError(404, "not_found", "Transcript version not found.");
  }
  if (source.visit_status === "cancelled") throw httpError(409, "consultation_cancelled", "The consultation was cancelled.");
  if (source.review_decision !== "approved") {
    throw httpError(409, "transcript_not_approved", "A doctor-approved transcript version is required.");
  }
}

async function createReportVersion(ctx) {
  const reportId = assertUuid(ctx.params.id, "Report");
  const v = new Validator();
  const content = v.jsonObject(ctx.body.content, "content", { required: true, label: "Report content" });
  const transcriptVersionId = v.uuid(ctx.body.source_transcript_version_id, "source_transcript_version_id", { required: true });
  const renderedText = v.text(ctx.body.rendered_text, "rendered_text", { max: 100000, label: "Rendered text" });
  const schemaVersion = v.text(ctx.body.content_schema_version || "v1", "content_schema_version", { max: 20 });
  v.done();

  return withTransaction(async (client) => {
    const report = await accessService.assertReportAccess(client, ctx, reportId, { forUpdate: true });
    await assertApprovedTranscriptVersion(client, transcriptVersionId, report.consultation_id, report.patient_user_id);
    const max = await client.query(
      `SELECT COALESCE(MAX(version_number), 0) + 1 AS next FROM report_versions WHERE report_id = $1`,
      [reportId]
    );
    let storedContent = content;
    let storedSchema = schemaVersion;
    let storedText = renderedText;
    if (report.report_type === REPORT_1) {
      const summary = summaryContent(content, renderedText, schemaVersion);
      requireSummary(summary, 422);
      storedContent = { sections: summary.sections };
      storedSchema = SUMMARY_VERSION;
      // Rendering is derived from the one stored representation.
      storedText = null;
    } else if (report.report_type === REPORT_2 && schemaVersion === "v1" && PROFILE_SECTIONS.some(([key]) => Object.hasOwn(content, key))) {
      const allowed = new Set([...PROFILE_SECTIONS.map(([key]) => key), "consultation_date", "full_report_text"]);
      if (Object.keys(content).some(key => !allowed.has(key))) throw httpError(422, "invalid_report_content", "Unsupported structured profile field.");
      const profile = profileDraftContent(content);
      if (!profile) throw httpError(422, "invalid_report_content", "Provide valid structured profile fields.");
      storedContent = profile;
      storedText = profile.full_report_text;
    }
    const canonical = JSON.stringify(storedContent);
    const { rows } = await client.query(
      `INSERT INTO report_versions
         (report_id, version_number, content, content_schema_version,
          source_transcript_version_id, edited_by_user_id, rendered_text, content_hash)
       VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8) RETURNING *`,
      [
        reportId, Number(max.rows[0].next), canonical, storedSchema || "v1",
        transcriptVersionId, ctx.actorId, storedText, sha256(canonical),
      ]
    );
    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "report.version_created",
      eventCategory: "clinical_access",
      entityType: "report_version",
      entityId: rows[0].id,
      patientUserId: report.patient_user_id,
      after: { report_id: reportId, version_number: Number(max.rows[0].next) },
      metadata: { source_transcript_version_id: transcriptVersionId },
      context: ctx.context,
    });
    return { version: reportVersionRow(rows[0], { includeContent: true, reportType: report.report_type }) };
  });
}

async function reviewReportVersion(ctx) {
  const versionId = assertUuid(ctx.params.id, "Report version");
  const v = new Validator();
  const decision = v.oneOf(ctx.body.decision, "decision", ["approved", "rejected"], { label: "Decision" });
  const note = v.text(ctx.body.note, "note", { max: 1000, label: "Review note" });
  v.done();

  return withTransaction(async (client) => {
    const current = await accessService.assertReportVersionAccess(client, ctx, versionId, { forReview: true });
    if (current.review_decision) {
      throw httpError(409, "version_conflict", "This version has already been reviewed. Create a new version instead.");
    }
    if (decision === "approved" && current.report_type === REPORT_1) {
      requireSummary(reportPresentation(current), 409);
    }
    const { rows } = await client.query(
      `UPDATE report_versions
          SET review_decision = $1, reviewed_by_user_id = $2, reviewed_at = now(), review_note = $3
        WHERE id = $4 RETURNING *`,
      [decision, ctx.actorId, note, versionId]
    );
    let generation;
    if (decision === "approved" && current.report_type === REPORT_2) {
      await assertApprovedTranscriptVersion(client, current.source_transcript_version_id, current.consultation_id, current.patient_user_id);
      generation = await generateProfileProposals(client, current, ctx.actorId);
    }
    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "report.reviewed",
      eventCategory: "approval",
      entityType: "report_version",
      entityId: versionId,
      patientUserId: current.patient_user_id,
      before: { review_decision: null },
      after: { review_decision: decision },
      metadata: { report_id: current.report_id, version_number: current.version_number, ...generation },
      context: ctx.context,
    });
    return { version: reportVersionRow(rows[0], { reportType: current.report_type }), ...generation };
  });
}

async function publishReport(ctx) {
  const reportId = assertUuid(ctx.params.id, "Report");
  const v = new Validator();
  const requestedVersionId = v.uuid(ctx.body.version_id, "version_id");
  v.done();

  return withTransaction(async (client) => {
    const report = await accessService.assertReportAccess(client, ctx, reportId, { forUpdate: true, forRelease: true });
    if (report.report_type !== "report_1_patient_summary") {
      throw httpError(409, "publication_not_allowed", "Only Report 1 (patient summary) can be published to the patient portal.");
    }
    if (report.publication_state === "published") {
      throw httpError(409, "status_unchanged", "This report is already published.");
    }

    const { rows: [version] } = requestedVersionId
      ? await client.query("SELECT * FROM report_versions WHERE id = $1 AND report_id = $2", [requestedVersionId, reportId])
      : await client.query(
        `SELECT *, COUNT(*) FILTER (WHERE review_decision = 'approved') OVER ()::int AS approved_count
           FROM report_versions WHERE report_id = $1
          ORDER BY version_number DESC LIMIT 1`, [reportId]);
    if (requestedVersionId && !version) {
      throw httpError(404, "not_found", "Report version not found for this report.");
    }
    if (!requestedVersionId && version?.approved_count > 0 &&
        (version.approved_count !== 1 || version.review_decision !== "approved")) {
      throw httpError(409, "report_version_required", "Select the exact doctor-approved report version to publish.");
    }
    if (version?.review_decision !== "approved") {
      throw httpError(409, "report_not_approved", "Publishing requires a doctor-approved version of this report.");
    }
    requireSummary(reportPresentation(version, REPORT_1), 409);
    const versionId = version.id;

    const { rows } = await client.query(
      `UPDATE medical_reports
          SET publication_state = 'published', published_version_id = $1,
              published_at = clock_timestamp(), published_by_user_id = $2
        WHERE id = $3 RETURNING *`,
      [versionId, ctx.actorId, reportId]
    );
    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "report.published",
      eventCategory: "approval",
      entityType: "medical_report",
      entityId: reportId,
      patientUserId: report.patient_user_id,
      before: { publication_state: report.publication_state },
      after: { publication_state: "published" },
      metadata: { recipient_user_id: report.patient_user_id, published_version_id: versionId },
      context: ctx.context,
    });
    await client.query(
      `INSERT INTO notifications
         (recipient_user_id, category, channel, title, body,
          related_entity_type, related_entity_id, status, created_at)
       SELECT $1, 'report_ready', 'in_app', $2, $3, 'medical_report', id, 'sent', published_at
         FROM medical_reports WHERE id = $4`,
      [
        report.patient_user_id,
        "A new report is available",
        "Your doctor approved and released a patient summary. Open Reports to read it.",
        reportId,
      ]
    );
    return { report: reportRow(rows[0]) };
  });
}

async function withdrawReport(ctx) {
  const reportId = assertUuid(ctx.params.id, "Report");
  const v = new Validator();
  const reason = v.text(ctx.body.reason, "reason", { max: 500, label: "Reason" });
  v.done();

  return withTransaction(async (client) => {
    const report = await accessService.assertReportAccess(client, ctx, reportId, { forUpdate: true, forRelease: true });
    if (report.publication_state !== "published") {
      throw httpError(409, "invalid_status_transition", "Only a published report can be withdrawn.");
    }
    const { rows } = await client.query(
      `UPDATE medical_reports SET publication_state = 'withdrawn' WHERE id = $1 RETURNING *`,
      [reportId]
    );
    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "report.withdrawn",
      eventCategory: "approval",
      entityType: "medical_report",
      entityId: reportId,
      patientUserId: report.patient_user_id,
      before: { publication_state: "published" },
      after: { publication_state: "withdrawn" },
      metadata: { reason: reason || null, recipient_user_id: report.patient_user_id,
        published_version_id: report.published_version_id },
      context: ctx.context,
    });
    return { report: reportRow(rows[0]) };
  });
}

async function listPatientReports({ actorId }) {
  const rows = await loadPublishedReports(pool, actorId);
  return { reports: rows.map((row) => serializeReport({ ...row, title: "Patient summary report" })) };
}

async function getPatientReport({ actorId, params }) {
  const id = assertUuid(params.id, "Report");
  const [row] = await loadPublishedReports(pool, actorId, { reportId: id, includeContent: true });
  if (!row) throw httpError(404, "not_found", "Report not found.");
  return { report: serializeReport({ ...row, title: "Patient summary report" }, { includeContent: true }) };
}

module.exports = {
  assertApprovedTranscriptVersion,
  REPORT_TYPES,
  saveAgentDrafts,
  listConsultationTranscripts,
  getTranscript,
  createTranscript,
  createTranscriptVersion,
  reviewTranscriptVersion,
  getPatientTranscript,
  listConsultationReports,
  getReport,
  getReportVersion,
  createReportVersion,
  reviewReportVersion,
  publishReport,
  withdrawReport,
  listPatientReports,
  getPatientReport,
};
