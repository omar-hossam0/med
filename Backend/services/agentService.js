/**
 * Internal AI agent execution workflows (Phase 5/6/7/11).
 *
 * These are service workflows, not human roles. They are reachable only through
 * /api/internal/agents/* behind x-service-token, are idempotent by
 * (agent_code, idempotency_key, attempt_number), and rely on the database
 * triggers as the final approval gate. Report callbacks must finish a live
 * claim and never register another attempt.
 */
const pool = require("../config/db");
const auditService = require("./auditService");
const { Validator } = require("../utils/validators");
const { httpError } = require("../utils/httpError");
const { assertUuid, sha256, withTransaction, isPlainObject } = require("../utils/dbHelpers");
const reportDispatch = require("./reportDispatch");
const { saveAgentDrafts } = require("./clinicalReviewService");
const { assertSlotFree } = require("./schedulingService");

const { insertExecution } = require("./executionRegistration");

function validateEnvelope(body) {
  const v = new Validator();
  const idempotencyKey = v.text(body.idempotency_key, "idempotency_key", {
    required: true, min: 8, max: 150, label: "Idempotency key",
  });
  const attemptNumber = v.integer(body.attempt_number || 1, "attempt_number", {
    min: 1, max: 1000, label: "Attempt number",
  });
  const retryOfExecutionId = v.uuid(body.retry_of_execution_id, "retry_of_execution_id");
  const modelProvider = v.text(body.model_provider, "model_provider", { max: 80 });
  const modelName = v.text(body.model_name, "model_name", { max: 120 });
  const modelVersion = v.text(body.model_version, "model_version", { max: 80 });
  const promptVersion = v.text(body.prompt_version, "prompt_version", { max: 50 });
  v.done();
  return {
    idempotencyKey,
    attemptNumber: attemptNumber || 1,
    retryOfExecutionId,
    modelProvider,
    modelName,
    modelVersion,
    promptVersion,
  };
}

async function loadConsultation(client, consultationId) {
  const { rows } = await client.query(`SELECT * FROM consultations WHERE id = $1`, [consultationId]);
  if (rows.length === 0) throw httpError(404, "not_found", "Consultation not found.");
  return rows[0];
}

async function assertApprovedReportVersion(client, versionId) {
  const { rows } = await client.query(
    `SELECT rv.id, rv.review_decision, mr.report_type, mr.consultation_id,
            mr.patient_user_id, mr.doctor_user_id
       FROM report_versions rv
       JOIN medical_reports mr ON mr.id = rv.report_id
      WHERE rv.id = $1`,
    [versionId]
  );
  if (rows.length === 0) throw httpError(404, "not_found", "Report version not found.");
  if (rows[0].review_decision !== "approved") {
    throw httpError(409, "report_not_approved", "This agent requires a doctor-approved report version.");
  }
  return rows[0];
}

/* --------------------------- speech-to-text ------------------------------- */

// No free-form transcript submissions or worker-supplied storage keys.
const transcription = require("./transcriptionService").complete;

/* ------------------------------ Agent 1 ----------------------------------- */

function reports(ctx) {
  return reportDispatch.complete(ctx, saveAgentDrafts);
}

// Keep a clear response for obsolete workers. Only the approval transaction
// may derive proposals from a structured profile.
async function profileOrganization() {
  throw httpError(410, "profile_callback_retired", "Medora generates proposals when the doctor approves Report 2.");
}

/* ------------------------------ Agent 3 ----------------------------------- */

async function followUpScheduling({ body }) {
  const envelope = validateEnvelope(body);
  const v = new Validator();
  const consultationId = v.uuid(body.consultation_id, "consultation_id", { required: true });
  const sourceReportVersionId = v.uuid(body.source_report_version_id, "source_report_version_id", { required: true });
  const recommendation = v.text(body.recommendation, "recommendation", {
    required: true, min: 3, max: 2000, label: "Recommendation",
  });
  const intervalDays = v.integer(body.recommended_interval_days, "recommended_interval_days", {
    min: 1, max: 3650, label: "Recommended interval",
  });
  const dueOn = v.isoDate(body.due_on, "due_on");
  const slots = v.array(body.proposed_slots, "proposed_slots", { max: 20 });
  v.done();

  return withTransaction(async (client) => {
    const consultation = await loadConsultation(client, consultationId);
    const reportVersion = await assertApprovedReportVersion(client, sourceReportVersionId);
    if (reportVersion.consultation_id !== consultationId) {
      throw httpError(409, "dependency_conflict", "The report version belongs to another consultation.");
    }

    const execution = await insertExecution(client, envelope, {
      agentCode: "agent_3_follow_up_scheduling",
      status: "succeeded",
      patientUserId: consultation.patient_user_id,
      consultationId,
      sourceReportVersionId,
      input: { consultation_id: consultationId, source_report_version_id: sourceReportVersionId },
      outputHash: sha256(JSON.stringify({ recommendation, slots: slots || [] })),
      startedAt: new Date(),
      completedAt: new Date(),
      metadata: { slot_count: slots?.length || 0 },
    });

    const followUp = await client.query(
      `INSERT INTO follow_ups
         (patient_user_id, doctor_user_id, consultation_id, source_report_version_id,
          recommendation, recommended_interval_days, due_on, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'recommended')
       RETURNING id`,
      [
        consultation.patient_user_id, consultation.doctor_user_id, consultationId,
        sourceReportVersionId, recommendation, intervalDays, dueOn,
      ]
    );
    const followUpId = followUp.rows[0].id;

    const proposalIds = [];
    for (const slot of slots || []) {
      if (!isPlainObject(slot)) throw httpError(400, "validation_error", "Each proposed slot must be an object.");
      const sv = new Validator();
      const start = sv.datetime(slot.proposed_start_at, "proposed_start_at", { required: true });
      const end = sv.datetime(slot.proposed_end_at, "proposed_end_at", { required: true });
      const consultationType = sv.oneOf(slot.consultation_type, "consultation_type", ["in_person", "online"]);
      const expiresAt = sv.datetime(slot.expires_at, "expires_at", { required: true });
      const locationId = sv.uuid(slot.clinic_location_id, "clinic_location_id");
      sv.done();

      if (new Date(expiresAt) <= new Date()) {
        throw httpError(400, "validation_error", "A proposal expiration must be in the future.");
      }
      await assertSlotFree(client, {
        doctorId: consultation.doctor_user_id,
        startAt: start,
        endAt: end,
        consultationType,
      });

      const { rows } = await client.query(
        `INSERT INTO appointment_proposals
           (patient_user_id, doctor_user_id, follow_up_id, clinic_location_id,
            consultation_type, proposed_start_at, proposed_end_at, status,
            created_by_agent_execution_id, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'proposed', $8, $9)
         RETURNING id`,
        [
          consultation.patient_user_id, consultation.doctor_user_id, followUpId,
          locationId, consultationType, start, end, execution.id, expiresAt,
        ]
      );
      proposalIds.push(rows[0].id);
    }

    await auditService.record(client, {
      actorType: "service",
      eventType: "follow_up.recommended",
      eventCategory: "system",
      entityType: "follow_up",
      entityId: followUpId,
      patientUserId: consultation.patient_user_id,
      metadata: { proposal_count: proposalIds.length },
    });

    return {
      execution: { id: execution.id, status: execution.status, agentCode: execution.agent_code },
      followUpId,
      proposalIds,
    };
  });
}

/* ---------------------------- OCR extraction ------------------------------ */

async function extraction({ body }) {
  const envelope = validateEnvelope(body);
  const v = new Validator();
  const documentVersionId = v.uuid(body.reference_document_version_id, "reference_document_version_id", { required: true });
  const agentCode = v.oneOf(body.agent_code || "ocr_extraction", "agent_code", ["ocr_extraction", "digital_text_extraction"]);
  const engine = v.text(body.engine, "engine", { required: true, max: 80 });
  const engineVersion = v.text(body.engine_version, "engine_version", { max: 50 });
  v.done();

  return withTransaction(async (client) => {
    const version = await client.query(
      `SELECT id, status, extraction_method FROM reference_document_versions WHERE id = $1 FOR UPDATE`,
      [documentVersionId]
    );
    if (version.rowCount === 0) throw httpError(404, "not_found", "Reference document version not found.");
    const allowed = ["uploaded", "extraction_failed"];
    if (!allowed.includes(version.rows[0].status)) {
      throw httpError(409, "invalid_status_transition", "Extraction can only start from uploaded or extraction_failed.");
    }

    const execution = await insertExecution(client, envelope, {
      agentCode,
      status: "running",
      referenceDocumentVersionId: documentVersionId,
      engine,
      engineVersion,
      input: { reference_document_version_id: documentVersionId, engine },
      startedAt: new Date(),
      metadata: { extraction_method: version.rows[0].extraction_method },
    });

    await client.query(
      `UPDATE reference_document_versions
          SET status = 'extracting', extraction_execution_id = $1
        WHERE id = $2`,
      [execution.id, documentVersionId]
    );

    return {
      execution: { id: execution.id, status: execution.status, agentCode },
      documentVersionId,
    };
  });
}

module.exports = {
  validateEnvelope,
  insertExecution,
  transcription,
  reports,
  profileOrganization,
  followUpScheduling,
  extraction,
  assertApprovedReportVersion,
};
