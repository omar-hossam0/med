/**
 * AI Scheduling orchestration.
 *
 *   Receptionist -> Express (this module) -> Python Scheduler -> Groq
 *                              |
 *                              +-> existing slot generator + booking transaction
 *
 * Division of responsibility:
 *   - Python classifies urgency and orders the supplied slots. It has no
 *     database and never books anything.
 *   - Express owns authorisation, the eligible-request pool, the AUTHORITATIVE
 *     slot list (reusing `schedulingService.generateSlots`), response
 *     validation, persistence, clinical review and the booking transaction.
 *   - PostgreSQL remains the source of truth; an AI recommendation is never an
 *     appointment.
 *
 * Three state machines are kept separate and never collapsed:
 *   run.status, result.status_code, result.review_status, result.proposal_status,
 *   and the appointment's own status.
 */
const crypto = require("crypto");
const pool = require("../config/db");
const schedulerConfig = require("../config/schedulerConfig");
const schedulerClient = require("../integrations/schedulerClient");
const { SchedulerError, NO_SLOT_STATUSES } = schedulerClient;
const schedulingService = require("./schedulingService");
const accessService = require("./accessService");
const auditService = require("./auditService");
const { Validator } = require("../utils/validators");
const { httpError } = require("../utils/httpError");
const { assertUuid, iso, withTransaction, localDateIn } = require("../utils/dbHelpers");
const { serializeAppointment } = require("../utils/patientSerializers");

const ENGINE = "scheduler_agent";
const PROVIDER_MODEL = "openai/gpt-oss-120b";
/** A recommendation is a snapshot; after this it must be regenerated. */
const PROPOSAL_TTL_HOURS = 24;
const MAX_WINDOW_DAYS = 14;
const CASE_MAX_CHARS = 1000;

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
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

function toHttpError(err) {
  if (!(err instanceof SchedulerError)) return err;
  switch (err.code) {
    case "scheduler_not_configured":
    case "scheduler_unavailable":
      return httpError(503, err.code, "The AI scheduling service is temporarily unavailable. Manual booking is unaffected.");
    case "scheduler_timeout":
      return httpError(504, err.code, "The AI scheduling service did not respond in time. Manual booking is unaffected.");
    case "scheduler_rate_limited":
      return httpError(503, err.code, "The AI scheduling service is busy. Please retry in a moment.");
    case "scheduler_unauthorized":
      return httpError(502, err.code, "The AI scheduling service is misconfigured. An administrator has been notified.");
    case "scheduler_provider_error":
      return httpError(502, err.code, "The triage provider could not classify the requests. Nothing was booked.");
    case "scheduler_invalid_request":
      return httpError(502, err.code, "The AI scheduling service rejected the request. This is an integration defect.");
    case "scheduler_invalid_response":
      return httpError(502, err.code, "The AI scheduling service returned an unusable result. Nothing was booked.");
    default:
      return httpError(503, "scheduler_unavailable", "The AI scheduling service is temporarily unavailable.");
  }
}

function localDateOnly(value) {
  if (typeof value !== "string") return null;
  return value.slice(0, 10);
}

function addDays(dateString, days) {
  const [year, month, day] = dateString.split("-").map(Number);
  const next = new Date(Date.UTC(year, month - 1, day + days));
  return next.toISOString().slice(0, 10);
}

function daysBetween(from, to) {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/* ------------------------------------------------------------------ */
/* Eligible requests                                                  */
/* ------------------------------------------------------------------ */

/**
 * The eligible pool: an appointment that is still a REQUEST, has no chosen
 * time, and carries a patient narrative the scheduler can classify.
 *
 * `patient_notes` is the narrative the patient actually typed ("describe your
 * symptoms"). `reason` is the short reason/visit-type label. The narrative is
 * preferred, but a historical request with only a reason stays eligible.
 *
 * A request that already has `requested_start_at` is a patient-selected slot
 * and stays in the manual confirmation workflow — AI must never silently
 * replace a time the patient chose.
 */
async function fetchEligible(executor, { doctorId, clinicLocationId, consultationType, limit }) {
  const { rows } = await executor.query(
    `SELECT a.id, a.patient_user_id, a.version, a.requested_at, a.reason, a.patient_notes,
            a.clinic_location_id, a.consultation_type, u.full_name AS patient_name
       FROM appointments a
       JOIN users u ON u.id = a.patient_user_id
      WHERE a.doctor_user_id = $1
        AND a.status = 'requested'
        AND a.scheduled_start_at IS NULL
        AND a.requested_start_at IS NULL
        AND a.consultation_type = $2
        AND ($3::uuid IS NULL OR a.clinic_location_id IS NOT DISTINCT FROM $3)
        AND btrim(COALESCE(NULLIF(a.patient_notes, ''), a.reason, '')) <> ''
        AND u.status = 'active'
      ORDER BY a.requested_at ASC
      LIMIT $4`,
    [doctorId, consultationType, clinicLocationId, limit]
  );
  return rows;
}

/** Authoritative slot list for a date window, built by the existing generator. */
async function buildSlots({ doctorId, consultationType, from, to }) {
  const doctor = await schedulingService.doctorContext(pool, doctorId);
  const timezone = doctor.timezone || schedulingService.DEFAULT_TIMEZONE;
  const startDate = localDateIn(timezone);
  const first = from < startDate ? startDate : from;

  const slots = [];
  const seen = new Set();
  const last = to;
  for (let date = first; date <= last; date = addDays(date, 1)) {
    const generated = await schedulingService.generateSlots(pool, {
      doctorId,
      date,
      consultationType,
    });
    for (const slot of generated.slots) {
      if (!slot.available) continue;
      const key = slot.startsAt.toISOString();
      if (seen.has(key)) continue;
      seen.add(key);
      slots.push({ startsAt: slot.startsAt, endsAt: slot.endsAt });
      if (slots.length >= schedulerConfig.maxSlots) break;
    }
    if (slots.length >= schedulerConfig.maxSlots) break;
  }
  slots.sort((a, b) => a.startsAt - b.startsAt);
  return { slots, timezone };
}

/* ------------------------------------------------------------------ */
/* Serializers                                                        */
/* ------------------------------------------------------------------ */

/** Receptionist view: operational only. No clinical text, no AI reasoning. */
function serializeOperationalRow(row) {
  return {
    id: row.id,
    appointmentId: row.appointment_id,
    patientName: row.patient_name || null,
    requestedAt: iso(row.requested_at),
    suggestedAppointmentAt: iso(row.suggested_start_at),
    suggestedAppointmentEndAt: iso(row.suggested_end_at),
    schedulingStatus: row.status_code,
    reviewStatus: row.review_status,
    proposalStatus: row.proposal_status,
    needsHumanReview: row.needs_human_review,
    canConfirm:
      row.review_status === "approved" &&
      row.proposal_status === "active" &&
      !NO_SLOT_STATUSES.has(row.status_code) &&
      row.suggested_start_at !== null,
  };
}

/** Clinician view: the case text and the AI assessment, clearly labelled. */
function serializeReviewRow(row) {
  return {
    ...serializeOperationalRow(row),
    urgencyLevel: row.urgency_level,
    aiReason: row.reason,
    redFlags: Array.isArray(row.red_flags) ? row.red_flags : [],
    score: row.score === null ? null : Number(row.score),
    maxSafeWaitHours: row.max_safe_wait_hours,
    latestSafeSlot: iso(row.latest_safe_slot),
    caseDescription: row.case_description || null,
    sourceAppointmentVersion: row.source_appointment_version,
    reviewedByUserId: row.reviewed_by_user_id,
    reviewedAt: iso(row.reviewed_at),
    reviewNote: row.review_note,
    bookedAppointmentId: row.booked_appointment_id,
    runId: row.run_id,
    generatedAt: iso(row.generated_at),
    expiresAt: iso(row.expires_at),
    model: row.provider_model,
  };
}

/* ------------------------------------------------------------------ */
/* Staff: eligible requests                                           */
/* ------------------------------------------------------------------ */

async function listEligible(ctx) {
  const v = new Validator();
  const doctorId = v.uuid(ctx.query.doctor_id, "doctor_id", { required: true });
  const clinicLocationId = v.uuid(ctx.query.clinic_location_id, "clinic_location_id");
  const consultationType = v.oneOf(ctx.query.consultation_type, "consultation_type", ["in_person", "online"], {
    required: true,
    label: "Consultation type",
  });
  const from = v.isoDate(ctx.query.from, "from", { required: true, label: "From date" });
  const to = v.isoDate(ctx.query.to, "to", { required: true, label: "To date" });
  v.done();

  if (to < from) throw httpError(400, "validation_error", "The end date must not precede the start date.");
  if (daysBetween(from, to) > MAX_WINDOW_DAYS) {
    throw httpError(400, "validation_error", `The date range may not exceed ${MAX_WINDOW_DAYS} days.`);
  }

  const eligible = await fetchEligible(pool, {
    doctorId,
    clinicLocationId,
    consultationType,
    limit: schedulerConfig.maxBatch,
  });
  const { slots } = await buildSlots({ doctorId, consultationType, from, to });

  return {
    eligibleRequests: eligible.map((row) => ({
      appointmentId: row.id,
      patientName: row.patient_name,
      requestedAt: iso(row.requested_at),
      status: "requested",
      version: row.version,
    })),
    eligibleCount: eligible.length,
    availableSlotCount: slots.length,
    scheduler: schedulerConfig.describe(),
  };
}

/* ------------------------------------------------------------------ */
/* Staff: create a run                                                */
/* ------------------------------------------------------------------ */

async function createRun(ctx) {
  const v = new Validator();
  const doctorId = v.uuid(ctx.body.doctor_id, "doctor_id", { required: true });
  const clinicLocationId = v.uuid(ctx.body.clinic_location_id, "clinic_location_id");
  const consultationType = v.oneOf(ctx.body.consultation_type, "consultation_type", ["in_person", "online"], {
    required: true,
    label: "Consultation type",
  });
  const from = v.isoDate(ctx.body.from, "from", { required: true, label: "From date" });
  const to = v.isoDate(ctx.body.to, "to", { required: true, label: "To date" });
  v.done();

  if (to < from) throw httpError(400, "validation_error", "The end date must not precede the start date.");
  if (daysBetween(from, to) > MAX_WINDOW_DAYS) {
    throw httpError(400, "validation_error", `The date range may not exceed ${MAX_WINDOW_DAYS} days.`);
  }

  if (!schedulerConfig.enabled) {
    throw httpError(503, "scheduler_disabled", "AI scheduling is disabled on this server.");
  }
  if (!schedulerConfig.isConfigured()) {
    throw httpError(503, "scheduler_not_configured", "AI scheduling is not configured on this server.");
  }
  // The clinical-governance gate. Deliberately separate from the feature flag.
  if (!schedulerConfig.allowRealPatients) {
    throw httpError(
      403,
      "scheduler_real_patients_disabled",
      "AI scheduling of real patient cases is not approved yet. Use the manual booking workflow."
    );
  }

  const requestId = requestIdOf(ctx);
  const eligible = await fetchEligible(pool, {
    doctorId,
    clinicLocationId,
    consultationType,
    limit: schedulerConfig.maxBatch,
  });
  const { slots, timezone } = await buildSlots({ doctorId, consultationType, from, to });

  const runId = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + PROPOSAL_TTL_HOURS * 3600_000);

  if (eligible.length === 0) {
    // Honest empty result: no provider call, no fabricated rows.
    await pool.query(
      `INSERT INTO appointment_scheduling_runs
         (id, doctor_user_id, clinic_location_id, consultation_type, window_from, window_to,
          requested_by_user_id, status, engine, provider_model, request_id,
          eligible_count, slot_count, generated_at, expires_at, completed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'completed',$8,$9,$10,0,$11,$12,$13,$12)`,
      [
        runId, doctorId, clinicLocationId, consultationType, from, to,
        ctx.actorId, ENGINE, PROVIDER_MODEL, requestId, slots.length, now, expiresAt,
      ]
    );
    return {
      run: {
        id: runId,
        status: "completed",
        eligibleCount: 0,
        slotCount: slots.length,
        proposalCount: 0,
        reviewRequiredCount: 0,
        waitingListCount: 0,
        generatedAt: iso(now),
        expiresAt: iso(expiresAt),
        timezone,
      },
      results: [],
      message: "No requests are currently eligible for AI scheduling.",
    };
  }

  if (slots.length === 0) {
    // Still triage: a waiting-list outcome is a real result and keeps the
    // clinical review / escalation flags available.
  }

  // Pseudonymous names: the provider only reads `case`, and the echoed name is
  // never displayed. Real names stay in PostgreSQL. The patient's own symptom
  // narrative is the case; the short `reason` is only a fallback for historical
  // requests created before the narrative field was captured.
  const payload = {
    patients: eligible.map((row, index) => ({
      id: row.id,
      name: `Patient ${index + 1}`,
      case: String(row.patient_notes || row.reason || "").slice(0, CASE_MAX_CHARS),
      filldate: new Date(row.requested_at).toISOString(),
    })),
    freedate: slots.map((slot) => slot.startsAt.toISOString()),
    now: now.toISOString(),
  };

  let response;
  try {
    response = await schedulerClient.generateSchedule(payload, { requestId });
  } catch (err) {
    await recordRunFailure(ctx, { runId, doctorId, consultationType, from, to, clinicLocationId, requestId, code: err.code || "unknown", eligibleCount: eligible.length, slotCount: slots.length, now, expiresAt });
    throw toHttpError(err);
  }

  /* ------------------------- validate the mapping ------------------------- */
  const eligibleById = new Map(eligible.map((row) => [row.id, row]));
  const slotByIso = new Map(slots.map((slot) => [slot.startsAt.toISOString(), slot]));

  const seen = new Set();
  for (const row of response.rows) {
    if (!eligibleById.has(row.patientId)) {
      throw httpError(502, "scheduler_invalid_response", "The scheduling service returned an unknown request identifier. Nothing was booked.");
    }
    if (seen.has(row.patientId)) {
      throw httpError(502, "scheduler_invalid_response", "The scheduling service returned a duplicate request identifier. Nothing was booked.");
    }
    seen.add(row.patientId);
    if (row.appointment) {
      if (!slotByIso.has(row.appointment.toISOString())) {
        throw httpError(502, "scheduler_invalid_response", "The scheduling service proposed a time that was not offered. Nothing was booked.");
      }
      if (row.appointment.getTime() < now.getTime()) {
        throw httpError(502, "scheduler_invalid_response", "The scheduling service proposed a time in the past. Nothing was booked.");
      }
    }
  }
  const missing = eligible.filter((row) => !seen.has(row.id));
  if (missing.length > 0) {
    throw httpError(502, "scheduler_invalid_response", "The scheduling service did not classify every eligible request. Nothing was booked.");
  }

  /* --------------------- recheck the source snapshot ---------------------- */
  const ids = eligible.map((row) => row.id);
  const { rows: current } = await pool.query(
    `SELECT id, status, version FROM appointments WHERE id = ANY($1::uuid[])`,
    [ids]
  );
  const currentById = new Map(current.map((row) => [row.id, row]));

  const prepared = response.rows.map((row) => {
    const source = eligibleById.get(row.patientId);
    const live = currentById.get(row.patientId);
    const stale = !live || live.status !== "requested" || live.version !== source.version;
    const slot = row.appointment ? slotByIso.get(row.appointment.toISOString()) : null;
    return {
      row,
      source,
      stale,
      suggestedStart: slot ? slot.startsAt : null,
      suggestedEnd: slot ? slot.endsAt : null,
    };
  });

  /* ----------------------------- persist -------------------------------- */
  const persisted = await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO appointment_scheduling_runs
         (id, doctor_user_id, clinic_location_id, consultation_type, window_from, window_to,
          requested_by_user_id, status, engine, provider_model, request_id,
          eligible_count, slot_count, generated_at, expires_at, completed_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'completed',$8,$9,$10,$11,$12,$13,$14,$13)`,
      [
        runId, doctorId, clinicLocationId, consultationType, from, to,
        ctx.actorId, ENGINE, PROVIDER_MODEL, requestId,
        eligible.length, slots.length, response.generatedAt, expiresAt,
      ]
    );

    for (const item of prepared) {
      const { row, source, stale, suggestedStart, suggestedEnd } = item;
      await client.query(
        `INSERT INTO appointment_scheduling_results
           (run_id, appointment_id, source_appointment_version, urgency_level, reason,
            red_flags, score, max_safe_wait_hours, latest_safe_slot, needs_human_review,
            suggested_start_at, suggested_end_at, status_code, review_status, proposal_status)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,'pending',$14)`,
        [
          runId,
          row.patientId,
          source.version,
          row.level,
          row.reason ? String(row.reason).slice(0, 1000) : null,
          JSON.stringify(row.redFlags),
          row.score,
          row.maxSafeWaitHours,
          row.latestSafeSlot,
          row.needsHumanReview,
          suggestedStart,
          suggestedEnd,
          row.statusCode,
          stale ? "invalidated" : "active",
        ]
      );
    }

    await auditService.record(client, {
      actorUserId: ctx.actorId,
      actorType: "user",
      eventType: "scheduling.run_completed",
      eventCategory: "system",
      entityType: "appointment_scheduling_run",
      entityId: runId,
      requestId,
      ip: ctx.context?.ip ?? null,
      userAgent: ctx.context?.userAgent ?? null,
      metadata: {
        engine: ENGINE,
        model: PROVIDER_MODEL,
        eligible_count: eligible.length,
        slot_count: slots.length,
        proposal_count: prepared.filter((p) => !p.stale && p.suggestedStart).length,
        review_required: prepared.filter((p) => p.row.needsHumanReview).length,
        waiting_list: prepared.filter((p) => p.row.statusCode === "waiting_list").length,
        escalation: prepared.filter((p) => p.row.statusCode === "emergency_escalation").length,
        stale: prepared.filter((p) => p.stale).length,
      },
    });

    return prepared.length;
  });

  const results = await listRunRows(runId);

  return {
    run: {
      id: runId,
      status: "completed",
      doctorId,
      clinicLocationId: clinicLocationId || null,
      consultationType,
      windowFrom: from,
      windowTo: to,
      eligibleCount: eligible.length,
      slotCount: slots.length,
      proposalCount: results.filter((r) => r.suggestedAppointmentAt).length,
      reviewRequiredCount: results.filter((r) => r.needsHumanReview).length,
      waitingListCount: results.filter((r) => r.schedulingStatus === "waiting_list").length,
      escalationCount: results.filter((r) => r.schedulingStatus === "emergency_escalation").length,
      invalidatedCount: results.filter((r) => r.proposalStatus === "invalidated").length,
      generatedAt: iso(response.generatedAt),
      expiresAt: iso(expiresAt),
      timezone,
    },
    results,
    persistedRows: persisted,
  };
}

async function recordRunFailure(ctx, info) {
  try {
    await pool.query(
      `INSERT INTO appointment_scheduling_runs
         (id, doctor_user_id, clinic_location_id, consultation_type, window_from, window_to,
          requested_by_user_id, status, engine, provider_model, request_id,
          eligible_count, slot_count, generated_at, expires_at, completed_at, error_code)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'failed',$8,$9,$10,$11,$12,NULL,$13,$14,$15)`,
      [
        info.runId, info.doctorId, info.clinicLocationId, info.consultationType,
        info.from, info.to, ctx.actorId, ENGINE, PROVIDER_MODEL, info.requestId,
        info.eligibleCount, info.slotCount, info.expiresAt, info.now, info.code,
      ]
    );
    await auditService.record(pool, {
      actorUserId: ctx.actorId,
      actorType: "user",
      eventType: "scheduling.run_failed",
      eventCategory: "system",
      entityType: "appointment_scheduling_run",
      entityId: info.runId,
      outcome: "failure",
      requestId: info.requestId,
      metadata: { engine: ENGINE, error_code: info.code },
    });
  } catch (err) {
    console.error("[aiScheduling] could not record run failure:", err.message);
  }
}

/* ------------------------------------------------------------------ */
/* Reads                                                              */
/* ------------------------------------------------------------------ */

const RUN_ROW_SELECT = `
  SELECT r.*, a.requested_at, a.version AS appointment_version, a.reason AS case_description,
         a.status AS appointment_status, u.full_name AS patient_name, run.provider_model,
         run.generated_at, run.expires_at
    FROM appointment_scheduling_results r
    JOIN appointments a ON a.id = r.appointment_id
    JOIN users u ON u.id = a.patient_user_id
    JOIN appointment_scheduling_runs run ON run.id = r.run_id
      AND run.doctor_user_id = a.doctor_user_id
`;

async function listRunRows(runId) {
  const { rows } = await pool.query(
    `${RUN_ROW_SELECT} WHERE r.run_id = $1 ORDER BY r.urgency_level ASC, r.suggested_start_at ASC NULLS LAST, a.requested_at ASC`,
    [runId]
  );
  return rows.map(serializeOperationalRow);
}

async function getRun(ctx) {
  const runId = assertUuid(ctx.params.id, "Scheduling run");
  const { rows } = await pool.query(`SELECT * FROM appointment_scheduling_runs WHERE id = $1`, [runId]);
  if (rows.length === 0) throw httpError(404, "not_found", "Scheduling run not found.");
  const run = rows[0];
  const results = await listRunRows(runId);
  return {
    run: {
      id: run.id,
      status: run.status,
      doctorId: run.doctor_user_id,
      clinicLocationId: run.clinic_location_id,
      consultationType: run.consultation_type,
      windowFrom: localDateOnly(run.window_from),
      windowTo: localDateOnly(run.window_to),
      eligibleCount: run.eligible_count,
      slotCount: run.slot_count,
      generatedAt: iso(run.generated_at),
      expiresAt: iso(run.expires_at),
      errorCode: run.error_code,
      model: run.provider_model,
    },
    results,
  };
}

/* ------------------------------------------------------------------ */
/* Doctor review                                                      */
/* ------------------------------------------------------------------ */

const REVIEW_SELECT = `
  SELECT r.*, a.requested_at, a.version AS appointment_version, a.reason AS case_description,
         a.status AS appointment_status, a.patient_user_id, u.full_name AS patient_name,
         run.provider_model, run.generated_at, run.expires_at, run.doctor_user_id
    FROM appointment_scheduling_results r
    JOIN appointments a ON a.id = r.appointment_id
    JOIN users u ON u.id = a.patient_user_id
    JOIN appointment_scheduling_runs run ON run.id = r.run_id
      AND run.doctor_user_id = a.doctor_user_id
`;

/**
 * Review queue for ONE doctor: only runs that doctor owns.
 *
 * Apply the detail route's care check before ordering and limiting the queue.
 */
async function listReviews(ctx) {
  const status = ctx.query.status ? String(ctx.query.status) : "pending";
  const allowed = new Set(["pending", "approved", "rejected", "all"]);
  if (!allowed.has(status)) throw httpError(400, "validation_error", "status must be pending, approved, rejected or all.");

  const { rows } = await pool.query(
    `${REVIEW_SELECT}
      WHERE run.doctor_user_id = $1
        AND ($2::text = 'all' OR r.review_status = $2)
        AND ${accessService.careAccessSql("a.patient_user_id", "$1", "$3")}
      ORDER BY r.urgency_level ASC, a.requested_at ASC
      LIMIT 100`,
    [ctx.actorId, status, accessService.LIVE_APPOINTMENT_STATUSES]
  );
  return { reviews: rows.map(serializeReviewRow), count: rows.length };
}

async function loadReview(executor, id, { forUpdate = false } = {}) {
  const { rows } = await executor.query(
    `${REVIEW_SELECT} WHERE r.id = $1${forUpdate ? " FOR UPDATE OF r, a" : ""}`, [id]
  );
  if (rows.length === 0) throw httpError(404, "not_found", "Scheduling review not found.");
  return rows[0];
}

async function getReview(ctx) {
  const id = assertUuid(ctx.params.id, "Scheduling review");
  const row = await loadReview(pool, id);
  if (row.doctor_user_id !== ctx.actorId) {
    // Not this doctor's run: do not confirm existence beyond the 404 above.
    throw httpError(404, "not_found", "Scheduling review not found.");
  }
  await accessService.assertCareAccess(pool, ctx, row.patient_user_id);
  return { review: serializeReviewRow(row) };
}

async function decideReview(ctx) {
  const id = assertUuid(ctx.params.id, "Scheduling review");
  const v = new Validator();
  const decision = v.oneOf(ctx.body.decision, "decision", ["approved", "rejected"], { label: "Decision" });
  const note = v.text(ctx.body.note, "note", { max: 1000, label: "Note" });
  v.done();

  return withTransaction(async (client) => {
    const row = await loadReview(client, id, { forUpdate: true });
    if (row.doctor_user_id !== ctx.actorId) {
      throw httpError(404, "not_found", "Scheduling review not found.");
    }
    await accessService.assertCareAccess(client, ctx, row.patient_user_id);
    if (row.review_status !== "pending") {
      throw httpError(409, "review_already_decided", "This recommendation already has a review decision.");
    }
    if (row.proposal_status !== "active") {
      throw httpError(409, "proposal_not_actionable", "This recommendation is no longer active.");
    }
    await client.query(
      `UPDATE appointment_scheduling_results
          SET review_status = $1, reviewed_by_user_id = $2, reviewed_at = now(),
              review_note = $3, updated_at = now()
        WHERE id = $4`,
      [decision, ctx.actorId, note, id]
    );

    await auditService.record(client, {
      actorUserId: ctx.actorId,
      actorType: "user",
      eventType: decision === "approved" ? "scheduling.review_approved" : "scheduling.review_rejected",
      eventCategory: "approval",
      entityType: "appointment_scheduling_result",
      entityId: id,
      patientUserId: row.patient_user_id,
      requestId: requestIdOf(ctx),
      ip: ctx.context?.ip ?? null,
      userAgent: ctx.context?.userAgent ?? null,
      metadata: { run_id: row.run_id, urgency_level: row.urgency_level, has_note: Boolean(note) },
    });

    const updated = await loadReview(client, id);
    return { review: serializeReviewRow(updated) };
  });
}

/* ------------------------------------------------------------------ */
/* Staff: confirm a proposal                                          */
/* ------------------------------------------------------------------ */

/**
 * Confirm one approved recommendation by running the EXISTING booking
 * transaction. No second booking path is introduced: the same primitives that
 * `staffSchedule` + `staffConfirm` use are composed inside one transaction, so
 * the slot check, the version check, the status transitions, the consultation
 * creation and the notification all commit or roll back together.
 */
async function confirmProposal(ctx) {
  const id = assertUuid(ctx.params.id, "Scheduling proposal");
  const v = new Validator();
  const version = v.integer(ctx.body.version, "version", { min: 1, max: 1_000_000, label: "Version" });
  if (version === null) v.fail("version", "Version is required.");
  v.done();

  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT r.*, run.status AS run_status, run.expires_at, run.doctor_user_id,
              run.consultation_type, run.clinic_location_id
         FROM appointment_scheduling_results r
         JOIN appointment_scheduling_runs run ON run.id = r.run_id
        WHERE r.id = $1
        FOR UPDATE OF r`,
      [id]
    );
    if (rows.length === 0) throw httpError(404, "not_found", "Scheduling proposal not found.");
    const result = rows[0];

    if (result.run_status !== "completed") {
      throw httpError(409, "proposal_not_actionable", "This scheduling run did not complete.");
    }
    if (result.proposal_status !== "active") {
      throw httpError(409, "proposal_not_actionable", "This proposal is no longer active.");
    }
    if (result.review_status !== "approved") {
      throw httpError(409, "review_required", "A clinician must approve this recommendation before it can be booked.");
    }
    if (NO_SLOT_STATUSES.has(result.status_code) || !result.suggested_start_at) {
      throw httpError(409, "proposal_not_bookable", "This outcome has no appointment slot to confirm.");
    }
    if (result.expires_at && new Date(result.expires_at).getTime() <= Date.now()) {
      await client.query(
        `UPDATE appointment_scheduling_results SET proposal_status = 'expired', updated_at = now() WHERE id = $1`,
        [id]
      );
      throw httpError(409, "proposal_expired", "This proposal has expired. Generate a new schedule.");
    }

    const appointment = await schedulingService.lockAppointment(client, result.appointment_id);
    if (appointment.doctor_user_id !== result.doctor_user_id) {
      throw httpError(409, "stale_proposal", "The request changed after this schedule was generated. Generate a new schedule.");
    }
    if (appointment.status !== "requested") {
      throw httpError(409, "invalid_appointment_transition", "This appointment is no longer a pending request.");
    }
    if (Number(version) !== Number(appointment.version)) {
      throw httpError(409, "version_conflict", "This appointment was changed by someone else. Reload and try again.");
    }
    if (Number(appointment.version) !== Number(result.source_appointment_version)) {
      throw httpError(409, "stale_proposal", "The request changed after this schedule was generated. Generate a new schedule.");
    }

    const start = result.suggested_start_at;
    const end = result.suggested_end_at;

    // Authoritative availability re-check under the doctor lock.
    await schedulingService.assertSlotFree(client, {
      doctorId: appointment.doctor_user_id,
      startAt: start,
      endAt: end,
      consultationType: appointment.consultation_type,
      excludeAppointmentId: appointment.id,
    });

    const scheduled = await schedulingService.applyTransition(client, ctx, appointment.id, {
      allowedFrom: ["requested"],
      status: "pending_confirmation",
      version,
      changeSource: "staff",
      changeReason: "AI scheduling proposal accepted by staff",
      patch: {
        scheduled_start_at: start,
        scheduled_end_at: end,
        ...(result.clinic_location_id ? { clinic_location_id: result.clinic_location_id } : {}),
      },
    });

    const confirmed = await schedulingService.applyTransition(client, ctx, appointment.id, {
      allowedFrom: ["pending_confirmation"],
      status: "confirmed",
      version: scheduled.version,
      changeSource: "staff",
      changeReason: "Appointment confirmed by staff",
      patch: { confirmed_at: new Date(), confirmed_by_user_id: ctx.actorId },
    });

    await schedulingService.ensureConsultation(client, confirmed);
    await schedulingService.markFollowUpScheduled(client, appointment.id);
    await schedulingService.notify(client, confirmed.patient_user_id, {
      category: "appointment",
      title: "Appointment confirmed",
      body: "Your appointment has been confirmed. You can view the details in your appointments list.",
      entityType: "appointment",
      entityId: appointment.id,
    });

    await client.query(
      `UPDATE appointment_scheduling_results
          SET proposal_status = 'booked', booked_appointment_id = $1, updated_at = now()
        WHERE id = $2`,
      [appointment.id, id]
    );

    await auditService.record(client, {
      actorUserId: ctx.actorId,
      actorType: "user",
      eventType: "scheduling.booking_confirmed",
      eventCategory: "appointment",
      entityType: "appointment_scheduling_result",
      entityId: id,
      patientUserId: confirmed.patient_user_id,
      requestId: requestIdOf(ctx),
      ip: ctx.context?.ip ?? null,
      userAgent: ctx.context?.userAgent ?? null,
      metadata: { run_id: result.run_id, appointment_id: appointment.id },
    });

    return {
      appointment: serializeAppointment(
        await schedulingService.fetchAppointment(client, appointment.id),
        { includeInternal: true }
      ),
      proposal: {
        id,
        appointmentId: appointment.id,
        proposalStatus: "booked",
        reviewStatus: "approved",
      },
    };
  });
}

/* ------------------------------------------------------------------ */
/* Readiness                                                          */
/* ------------------------------------------------------------------ */

async function readiness() {
  const described = schedulerConfig.describe();
  if (!described.configured) {
    return { ...described, reachable: false, status: null, providerVerified: false };
  }
  try {
    const ready = await schedulerClient.readiness();
    return {
      ...described,
      reachable: true,
      status: ready.status || null,
      model: ready.model || null,
      serviceKeyConfigured: ready.service_key_configured === true,
      lastProviderSuccessAt: ready.last_provider_success_at || null,
      providerVerified: Boolean(ready.last_provider_success_at),
    };
  } catch (err) {
    return { ...described, reachable: false, status: null, providerVerified: false, errorCode: err.code || "scheduler_unavailable" };
  }
}

module.exports = {
  ENGINE,
  listEligible,
  createRun,
  getRun,
  listReviews,
  getReview,
  decideReview,
  confirmProposal,
  readiness,
  // exported for unit tests
  _internal: { toHttpError, serializeOperationalRow, serializeReviewRow, fetchEligible, buildSlots },
};
