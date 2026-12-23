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
// Exceeds the maximum configured upstream budget (five minutes), leaving
// time for persistence. A late result cannot complete an abandoned claim.
const RUN_LEASE_MINUTES = 6;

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
async function fetchEligible(executor, { doctorId, clinicLocationId, consultationType, limit, replacementAppointmentId = null }) {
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
        AND (($5::uuid IS NOT NULL AND a.id = $5) OR ($5::uuid IS NULL AND NOT EXISTS (
          SELECT 1 FROM appointment_scheduling_results prior
          WHERE prior.appointment_id = a.id AND prior.source_appointment_version = a.version
        )))
      ORDER BY a.requested_at ASC
      LIMIT $4`,
    [doctorId, consultationType, clinicLocationId, limit, replacementAppointmentId]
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
  const proposalStatus = effectiveProposalStatus(row);
  const canReview = proposalStatus === "active" && row.review_status === "pending";
  const canConfirm = proposalStatus === "active" && row.review_status === "approved" &&
    !NO_SLOT_STATUSES.has(row.status_code) && Boolean(row.suggested_start_at && row.suggested_end_at);
  const queueStatus = row.queue_status || (proposalStatus === "booked" ? "confirmed" : canReview ? "awaiting_review" :
    canConfirm ? "ready_to_confirm" : proposalStatus === "active" || ["expired", "invalidated"].includes(proposalStatus)
      ? "needs_attention" : "history");
  const actionReasonCode = proposalStatus !== "active" ? proposalStatus :
    row.review_status === "rejected" ? "review_rejected" : NO_SLOT_STATUSES.has(row.status_code) ? row.status_code :
    canReview ? "review_required" : canConfirm ? "ready_to_confirm" : "proposal_not_actionable";
  return {
    id: row.id,
    runId: row.run_id,
    appointmentId: row.appointment_id,
    patientName: row.patient_name || null,
    doctorId: row.doctor_user_id,
    doctorName: row.doctor_name || null,
    consultationType: row.consultation_type,
    appointmentVersion: row.appointment_version,
    appointmentStatus: row.appointment_status,
    expiresAt: iso(row.expires_at),
    timezone: row.timezone || schedulingService.DEFAULT_TIMEZONE,
    bookedAppointmentId: row.booked_appointment_id || null,
    requestedAt: iso(row.requested_at),
    suggestedAppointmentAt: iso(row.suggested_start_at),
    suggestedAppointmentEndAt: iso(row.suggested_end_at),
    schedulingStatus: row.status_code,
    reviewStatus: row.review_status,
    proposalStatus,
    needsHumanReview: row.needs_human_review,
    canReview,
    canConfirm,
    queueStatus,
    actionReasonCode,
    canReplace: row.can_replace === true,
  };
}

function effectiveProposalStatus(row, now = Date.now()) {
  if (row.effective_status) return row.effective_status;
  if (row.proposal_status !== "active") return row.proposal_status;
  if (row.expires_at && new Date(row.expires_at).getTime() <= now) return "expired";
  if (row.run_status !== "completed" || row.appointment_status !== "requested" ||
      Number(row.appointment_version) !== Number(row.source_appointment_version) ||
      row.appointment_doctor_id !== row.doctor_user_id ||
      row.appointment_scheduled_at || row.appointment_requested_at ||
      (row.suggested_start_at && new Date(row.suggested_start_at).getTime() <= now)) return "invalidated";
  return "active";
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
  const replaceId = v.uuid(ctx.body.replace_proposal_id, "replace_proposal_id");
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
  const { slots, timezone } = await buildSlots({ doctorId, consultationType, from, to });

  const runId = crypto.randomUUID();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + PROPOSAL_TTL_HOURS * 3600_000);

  const claim = await withTransaction(async (client) => {
    await lockGeneration(client, doctorId);
    await reconcileDoctor(client, doctorId);
    const { rows: pending } = await client.query(`SELECT id FROM appointment_scheduling_runs
      WHERE doctor_user_id = $1 AND status = 'pending' ORDER BY created_at DESC LIMIT 1`, [doctorId]);
    if (pending.length) return { existingId: pending[0].id };

    let replacementAppointmentId = null;
    if (replaceId) {
      const { rows } = await client.query(`${PROPOSAL_CTE} SELECT * FROM classified WHERE id = $1`, [replaceId]);
      const previous = rows[0];
      if (!previous || previous.doctor_user_id !== doctorId || previous.consultation_type !== consultationType) {
        throw httpError(404, "not_found", "Scheduling proposal not found for this doctor and visit type.");
      }
      if (previous.queue_status !== "needs_attention" || !previous.can_replace) {
        throw httpError(409, "proposal_not_actionable", "A current recommendation already exists or the request has changed. Refresh the saved work.");
      }
      replacementAppointmentId = previous.appointment_id;
    }
    const eligible = await fetchEligible(client, { doctorId, clinicLocationId, consultationType,
      limit: schedulerConfig.maxBatch, replacementAppointmentId });
    if (replaceId && eligible.length === 0) throw httpError(409, "stale_proposal", "This request is no longer eligible for replacement.");
    if (eligible.length === 0) {
      await client.query(`INSERT INTO appointment_scheduling_runs
        (id, doctor_user_id, clinic_location_id, consultation_type, window_from, window_to,
         requested_by_user_id, status, engine, provider_model, request_id, eligible_count, slot_count, generated_at, completed_at)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'completed',$8,$9,$10,0,$11,now(),now())`,
        [runId, doctorId, clinicLocationId, consultationType, from, to, ctx.actorId, ENGINE, PROVIDER_MODEL, requestId, slots.length]);
      return { eligible };
    }
    await client.query(`INSERT INTO appointment_scheduling_runs
      (id, doctor_user_id, clinic_location_id, consultation_type, window_from, window_to,
       requested_by_user_id, status, engine, provider_model, request_id, eligible_count, slot_count)
      VALUES ($1,$2,$3,$4,$5,$6,$7,'pending',$8,$9,$10,$11,$12)`,
      [runId, doctorId, clinicLocationId, consultationType, from, to, ctx.actorId, ENGINE,
        PROVIDER_MODEL, requestId, eligible.length, slots.length]);
    return { eligible, replacementAppointmentId };
  });
  if (claim.existingId) return { ...(await getRun({ params: { id: claim.existingId } })), message: "A scheduling run is already processing for this doctor. Open saved runs to follow its progress." };
  const { eligible } = claim;
  if (eligible.length === 0) return { ...(await getRun({ params: { id: runId } })),
    message: "No new requests are eligible. Existing recommendations are available in saved scheduling work." };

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

  try {
    const response = await schedulerClient.generateSchedule(payload, { requestId });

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
    const persisted = await withTransaction(async (client) => {
      await lockGeneration(client, doctorId);
      const completed = await client.query(`UPDATE appointment_scheduling_runs SET status = 'completed',
        generated_at = $2, expires_at = $3, completed_at = now() WHERE id = $1 AND status = 'pending'
        AND created_at > now() - make_interval(mins => $4) RETURNING id`,
        [runId, response.generatedAt, expiresAt, RUN_LEASE_MINUTES]);
      if (!completed.rowCount) throw httpError(409, "scheduler_run_abandoned", "This generation expired. Reload saved work and retry.");
      const { rows: current } = await client.query(
        `SELECT id, status, version, doctor_user_id, requested_start_at, scheduled_start_at FROM appointments WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`,
        [ids]
      );
      const currentById = new Map(current.map((row) => [row.id, row]));

      const prepared = response.rows.map((row) => {
        const source = eligibleById.get(row.patientId);
        const live = currentById.get(row.patientId);
        const stale = !live || live.status !== "requested" || live.version !== source.version ||
          live.doctor_user_id !== doctorId || live.requested_start_at || live.scheduled_start_at;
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
      for (const item of prepared) {
        const { row, source, stale, suggestedStart, suggestedEnd } = item;
        if (!stale && claim.replacementAppointmentId) {
          await client.query(`UPDATE appointment_scheduling_results SET proposal_status = 'superseded', updated_at = now()
            WHERE appointment_id = $1 AND source_appointment_version = $2 AND proposal_status = 'active'`, [row.patientId, source.version]);
        }
        const inserted = await client.query(
          `INSERT INTO appointment_scheduling_results
             (run_id, appointment_id, source_appointment_version, urgency_level, reason,
              red_flags, score, max_safe_wait_hours, latest_safe_slot, needs_human_review,
              suggested_start_at, suggested_end_at, status_code, review_status, proposal_status)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,'pending',$14) RETURNING id`,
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
        if (!stale) await schedulingService.notify(client, doctorId, {
          category: "appointment", title: "AI scheduling review requested",
          body: "A scheduling recommendation requires your review.", entityType: "appointment_scheduling_result", entityId: inserted.rows[0].id,
        });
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
        reviewRequiredCount: results.filter((r) => r.canReview).length,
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
  } catch (err) {
    await recordRunFailure(ctx, { runId, requestId, code: err.code || "unknown" });
    throw toHttpError(err);
  }
}

async function recordRunFailure(ctx, info) {
  try {
    await withTransaction(async (client) => {
      const failure = await client.query(`UPDATE appointment_scheduling_runs SET status='failed', completed_at=now(), error_code=$2
        WHERE id=$1 AND status='pending' RETURNING id`, [info.runId, String(info.code).slice(0, 80)]);
      if (!failure.rowCount) return;
      await auditService.record(client, {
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
    });
  } catch (err) {
    console.error("[aiScheduling] could not record run failure:", err.message);
  }
}

/* ------------------------------------------------------------------ */
/* Reads                                                              */
/* ------------------------------------------------------------------ */

const RUN_ROW_SELECT = `
  SELECT r.*, a.requested_at, a.version AS appointment_version, COALESCE(NULLIF(a.patient_notes,''),a.reason) AS case_description,
         a.status AS appointment_status, a.doctor_user_id AS appointment_doctor_id,
         a.scheduled_start_at AS appointment_scheduled_at, a.requested_start_at AS appointment_requested_at,
         a.patient_user_id, u.full_name AS patient_name, run.provider_model,
         run.status AS run_status, run.generated_at, run.expires_at, run.doctor_user_id,
         run.consultation_type, run.requested_by_user_id, d.full_name AS doctor_name,
         cl.timezone
    FROM appointment_scheduling_results r
    JOIN appointments a ON a.id = r.appointment_id
    JOIN users u ON u.id = a.patient_user_id
    JOIN appointment_scheduling_runs run ON run.id = r.run_id
    JOIN users d ON d.id = run.doctor_user_id
    LEFT JOIN doctor_profiles dp ON dp.user_id = run.doctor_user_id
    LEFT JOIN clinic_locations cl ON cl.id = COALESCE(run.clinic_location_id, dp.primary_location_id)
`;

// Rank only current actionable proposals. Older duplicates are preserved in
// history; approved decisions take precedence over pending/rejected duplicates.
// The same projection powers all list views and the mutation reconciliation.
function proposalCte(scope = "") { return `WITH snapshot AS (${RUN_ROW_SELECT} ${scope}), effective AS (
  SELECT *, CASE
    WHEN proposal_status <> 'active' THEN proposal_status
    WHEN expires_at <= now() THEN 'expired'
    WHEN run_status <> 'completed' OR appointment_status <> 'requested'
      OR appointment_version <> source_appointment_version
      OR appointment_doctor_id IS DISTINCT FROM doctor_user_id
      OR appointment_scheduled_at IS NOT NULL OR appointment_requested_at IS NOT NULL
      OR suggested_start_at <= now() THEN 'invalidated'
    ELSE 'active' END AS initial_status
  FROM snapshot
), ranked AS (
  SELECT *, row_number() OVER (PARTITION BY appointment_id, source_appointment_version ORDER BY
    (initial_status = 'active') DESC,
    CASE WHEN initial_status = 'active' THEN CASE review_status WHEN 'approved' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END ELSE 3 END,
    (initial_status <> 'superseded') DESC,
    created_at DESC, id DESC) AS priority
  FROM effective
), resolved AS (
  SELECT *, CASE WHEN initial_status = 'active' AND priority > 1 THEN 'superseded' ELSE initial_status END AS effective_status
  FROM ranked
), classified AS (
  SELECT *, (priority = 1 AND appointment_status = 'requested' AND appointment_version = source_appointment_version
    AND appointment_doctor_id = doctor_user_id AND appointment_scheduled_at IS NULL AND appointment_requested_at IS NULL
    AND (effective_status IN ('expired','invalidated') OR (effective_status = 'active' AND
      (review_status = 'rejected' OR (review_status = 'approved' AND suggested_start_at IS NULL))))) AS can_replace,
    CASE WHEN effective_status = 'booked' THEN 'confirmed'
      WHEN effective_status = 'active' AND review_status = 'pending' THEN 'awaiting_review'
      WHEN effective_status = 'active' AND review_status = 'approved' AND suggested_start_at IS NOT NULL THEN 'ready_to_confirm'
      WHEN priority = 1 AND appointment_status = 'requested' AND appointment_version = source_appointment_version
        AND appointment_doctor_id = doctor_user_id AND appointment_scheduled_at IS NULL AND appointment_requested_at IS NULL
        AND effective_status IN ('active','expired','invalidated') THEN 'needs_attention'
      ELSE 'history' END AS queue_status
  FROM resolved
)`; }
const PROPOSAL_CTE = proposalCte();

/** Patient tracking only receives operational stage and timestamp for owned rows. */
async function patientProgress(patientId, appointmentIds) {
  if (!appointmentIds.length) return new Map();
  const { rows } = await pool.query(`${proposalCte("WHERE a.patient_user_id=$1 AND a.id=ANY($2::uuid[])")}
    SELECT appointment_id, queue_status, CASE WHEN effective_status='expired' THEN GREATEST(updated_at, expires_at) ELSE updated_at END AS updated_at FROM classified
    WHERE priority=1 AND source_appointment_version=appointment_version
      AND queue_status IN ('awaiting_review','ready_to_confirm','needs_attention')`, [patientId, appointmentIds]);
  return new Map(rows.map(row => [row.appointment_id, {
    stage: row.queue_status === "ready_to_confirm" ? "awaiting_confirmation" : row.queue_status === "needs_attention" ? "needs_scheduling" : "awaiting_review",
    updatedAt: new Date(row.updated_at).toISOString(),
  }]));
}

async function lockGeneration(client, doctorId) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('medora-scheduling:' || $1::text, 0))", [doctorId]);
}

async function reconcileDoctor(client, doctorId) {
  await client.query(`UPDATE appointment_scheduling_runs SET status='failed', error_code='scheduler_run_abandoned', completed_at=now()
    WHERE doctor_user_id=$1 AND status='pending' AND created_at <= now() - make_interval(mins => $2)`, [doctorId, RUN_LEASE_MINUTES]);
  await client.query(`${PROPOSAL_CTE} UPDATE appointment_scheduling_results r SET proposal_status=c.effective_status, updated_at=now()
    FROM classified c WHERE r.id=c.id AND c.doctor_user_id=$1 AND r.proposal_status='active' AND c.effective_status <> 'active'`, [doctorId]);
}

async function reconcileForProposal(id) {
  await withTransaction(async (client) => {
    const { rows } = await client.query(`SELECT run.doctor_user_id FROM appointment_scheduling_results r
      JOIN appointment_scheduling_runs run ON run.id=r.run_id WHERE r.id=$1`, [id]);
    if (!rows.length) return;
    await lockGeneration(client, rows[0].doctor_user_id);
    await reconcileDoctor(client, rows[0].doctor_user_id);
  });
}

async function listRunRows(runId) {
  const { rows } = await pool.query(
    `${PROPOSAL_CTE} SELECT * FROM classified WHERE run_id = $1 ORDER BY urgency_level ASC, suggested_start_at ASC NULLS LAST, requested_at ASC`,
    [runId]
  );
  return rows.map(serializeOperationalRow);
}

async function getRun(ctx) {
  const runId = assertUuid(ctx.params.id, "Scheduling run");
  const { rows } = await pool.query(`SELECT run.*, d.full_name AS doctor_name, cl.timezone
    FROM appointment_scheduling_runs run JOIN users d ON d.id=run.doctor_user_id
    LEFT JOIN doctor_profiles dp ON dp.user_id=run.doctor_user_id
    LEFT JOIN clinic_locations cl ON cl.id=COALESCE(run.clinic_location_id,dp.primary_location_id)
    WHERE run.id=$1`, [runId]);
  if (rows.length === 0) throw httpError(404, "not_found", "Scheduling run not found.");
  const run = rows[0];
  const results = await listRunRows(runId);
  return {
    run: serializeRun(run, results),
    results,
  };
}

function serializeRun(run, results = null) {
  const abandoned = run.status === "pending" && new Date(run.created_at).getTime() <= Date.now() - RUN_LEASE_MINUTES * 60_000;
  return {
      id: run.id,
      status: abandoned ? "failed" : run.status,
      doctorId: run.doctor_user_id,
      clinicLocationId: run.clinic_location_id,
      consultationType: run.consultation_type,
      windowFrom: localDateOnly(run.window_from),
      windowTo: localDateOnly(run.window_to),
      eligibleCount: run.eligible_count,
      slotCount: run.slot_count,
      generatedAt: iso(run.generated_at),
      expiresAt: iso(run.expires_at),
      errorCode: abandoned ? "scheduler_run_abandoned" : run.error_code,
      model: run.provider_model,
      createdAt: iso(run.created_at),
      doctorName: run.doctor_name || null,
      timezone: run.timezone || schedulingService.DEFAULT_TIMEZONE,
      ...(results ? {
        proposalCount: results.filter((r) => r.suggestedAppointmentAt).length,
        reviewRequiredCount: results.filter((r) => r.canReview).length,
        waitingListCount: results.filter((r) => r.schedulingStatus === "waiting_list").length,
        escalationCount: results.filter((r) => r.schedulingStatus === "emergency_escalation").length,
      } : {}),
  };
}

const QUEUE_STATUSES = ["awaiting_review", "ready_to_confirm", "needs_attention", "confirmed", "history"];

function listFilters(query, { runs = false } = {}) {
  const v = new Validator();
  const doctorId = v.uuid(query.doctor_id, "doctor_id");
  const appointmentId = v.uuid(query.appointment_id, "appointment_id");
  const runId = v.uuid(query.run_id, "run_id");
  const proposalId = v.uuid(query.proposal_id, "proposal_id");
  const type = v.oneOf(query.consultation_type, "consultation_type", ["in_person", "online"], { required: false });
  const from = v.isoDate(query.from, "from");
  const to = v.isoDate(query.to, "to");
  const status = v.oneOf(query.status, "status", runs ? ["pending", "completed", "failed", "superseded"] : QUEUE_STATUSES, { required: false });
  const limit = v.integer(query.limit, "limit", { min: 1, max: 100 }) ?? 25;
  const offset = v.integer(query.offset, "offset", { min: 0, max: 1000000 }) ?? 0;
  if (from && to && to < from) v.fail("to", "The end date must not precede the start date.");
  v.done();
  return { doctorId, appointmentId, runId, proposalId, type, from, to, status, limit, offset };
}

async function listProposals(ctx) {
  const f = listFilters(ctx.query);
  const { rows: [result] } = await pool.query(`${PROPOSAL_CTE}, scoped AS (
    SELECT c.* FROM classified c JOIN appointment_scheduling_runs run ON run.id=c.run_id
    WHERE ($1::uuid IS NULL OR c.doctor_user_id = $1)
      AND ($2::uuid IS NULL OR c.appointment_id = $2)
      AND ($3::uuid IS NULL OR c.run_id = $3)
      AND ($4::uuid IS NULL OR c.id = $4)
      AND ($5::text IS NULL OR c.consultation_type = $5)
      AND ($6::date IS NULL OR run.window_to >= $6)
      AND ($7::date IS NULL OR run.window_from <= $7)
  ), filtered AS (SELECT * FROM scoped WHERE $8::text IS NULL OR queue_status=$8),
  paged AS (SELECT * FROM filtered ORDER BY created_at DESC, id DESC LIMIT $9 OFFSET $10)
  SELECT (SELECT count(*) FROM filtered) AS total,
    (SELECT jsonb_object_agg(queue_status,n) FROM (SELECT queue_status,count(DISTINCT appointment_id) AS n FROM scoped GROUP BY queue_status) counts) AS counts,
    (SELECT COALESCE(jsonb_agg(to_jsonb(paged) ORDER BY created_at DESC,id DESC),'[]'::jsonb) FROM paged) AS proposals`,
    [f.doctorId, f.appointmentId, f.runId, f.proposalId, f.type, f.from, f.to, f.status, f.limit, f.offset]);
  const total = Number(result.total);
  return { proposals: result.proposals.map(serializeOperationalRow),
    counts: { ...Object.fromEntries(QUEUE_STATUSES.map((status) => [status, 0])), ...result.counts },
    pagination: { total, limit: f.limit, offset: f.offset, hasMore: f.offset + f.limit < total } };
}

async function listRuns(ctx) {
  const f = listFilters(ctx.query, { runs: true });
  const v = new Validator();
  const queueStatus = v.oneOf(ctx.query.queue_status, "queue_status", QUEUE_STATUSES, { required: false });
  v.done();
  const params = [f.doctorId, f.type, f.from, f.to, f.status, queueStatus];
  const where = `WHERE ($1::uuid IS NULL OR run.doctor_user_id = $1)
    AND ($2::text IS NULL OR run.consultation_type = $2)
    AND ($3::date IS NULL OR run.window_to >= $3)
    AND ($4::date IS NULL OR run.window_from <= $4)
    AND ($5::text IS NULL OR CASE WHEN run.status='pending' AND run.created_at <= now() - interval '6 minutes' THEN 'failed' ELSE run.status END = $5)
    AND ($6::text IS NULL OR EXISTS (SELECT 1 FROM classified c WHERE c.run_id=run.id AND c.queue_status=$6))`;
  const { rows } = await pool.query(`${PROPOSAL_CTE} SELECT run.*, d.full_name AS doctor_name,
    count(*) OVER() AS total_count FROM appointment_scheduling_runs run
    JOIN users d ON d.id = run.doctor_user_id ${where}
    ORDER BY run.created_at DESC, run.id DESC LIMIT $7 OFFSET $8`, [...params, f.limit, f.offset]);
  const total = rows.length ? Number(rows[0].total_count) : Number((await pool.query(
    `${PROPOSAL_CTE} SELECT count(*) AS total FROM appointment_scheduling_runs run ${where}`, params)).rows[0].total);
  return {
    runs: rows.map((row) => serializeRun(row)),
    pagination: { total, limit: f.limit, offset: f.offset, hasMore: f.offset + f.limit < total },
  };
}

/* ------------------------------------------------------------------ */
/* Doctor review                                                      */
/* ------------------------------------------------------------------ */

const REVIEW_SELECT = RUN_ROW_SELECT;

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
    `${PROPOSAL_CTE} SELECT c.* FROM classified c
      WHERE c.doctor_user_id = $1
        AND c.appointment_doctor_id = $1
        AND ($2::text = 'all' OR c.review_status = $2)
        AND ($2::text <> 'pending' OR c.queue_status = 'awaiting_review')
        AND ${accessService.careAccessSql("c.patient_user_id", "$1", "$3")}
      ORDER BY c.urgency_level ASC, c.requested_at ASC, c.id ASC
      LIMIT 100`,
    [ctx.actorId, status, accessService.LIVE_APPOINTMENT_STATUSES]
  );
  const reviews = rows.map(serializeReviewRow).filter((row) => status !== "pending" || row.canReview);
  return { reviews, count: reviews.length };
}

async function loadReview(executor, id, { forUpdate = false } = {}) {
  const { rows } = await executor.query(
    forUpdate ? `${REVIEW_SELECT} WHERE r.id = $1 FOR UPDATE OF r, a` : `${PROPOSAL_CTE} SELECT * FROM classified WHERE id = $1`, [id]
  );
  if (rows.length === 0) throw httpError(404, "not_found", "Scheduling review not found.");
  return rows[0];
}

async function getReview(ctx) {
  const id = assertUuid(ctx.params.id, "Scheduling review");
  const row = await loadReview(pool, id);
  if (row.doctor_user_id !== ctx.actorId || row.appointment_doctor_id !== ctx.actorId) {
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

  await getReview(ctx);
  await reconcileForProposal(id);
  return withTransaction(async (client) => {
    const row = await loadReview(client, id, { forUpdate: true });
    if (row.doctor_user_id !== ctx.actorId || row.appointment_doctor_id !== ctx.actorId) {
      throw httpError(404, "not_found", "Scheduling review not found.");
    }
    await accessService.assertCareAccess(client, ctx, row.patient_user_id);
    if (row.review_status !== "pending") {
      throw httpError(409, "review_already_decided", "This recommendation already has a review decision.");
    }
    if (effectiveProposalStatus(row) !== "active") {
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

    if (row.requested_by_user_id) {
      const recipient = await client.query(`SELECT 1 FROM users u JOIN user_roles ur ON ur.user_id=u.id
        JOIN roles r ON r.id=ur.role_id JOIN role_permissions rp ON rp.role_id=r.id
        JOIN permissions p ON p.id=rp.permission_id WHERE u.id=$1 AND u.status='active'
        AND r.name IN ('receptionist','staff') AND p.code='appointments.manage' LIMIT 1`, [row.requested_by_user_id]);
      if (recipient.rowCount) await schedulingService.notify(client, row.requested_by_user_id, {
        category: "appointment", title: "Scheduling recommendation reviewed",
        body: decision === "approved" ? "The doctor approved a scheduling recommendation. Open saved scheduling work to review the next action." : "The doctor rejected a scheduling recommendation. Open saved scheduling work to arrange an alternative.",
        entityType: "appointment_scheduling_result", entityId: id,
      });
    }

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

  await reconcileForProposal(id);
  try {
    return await withTransaction(async (client) => {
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
      if (result.proposal_status === "expired") throw httpError(409, "proposal_expired", "This proposal has expired. Generate a new schedule.");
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
      if (appointment.requested_start_at || appointment.scheduled_start_at) {
        throw httpError(409, "stale_proposal", "The request already has a selected time.");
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
  } catch (err) {
    if (err.code === "slot_taken") {
      await pool.query(`UPDATE appointment_scheduling_results SET proposal_status='invalidated',updated_at=now()
        WHERE id=$1 AND proposal_status='active' AND review_status='approved'`, [id]);
    } else if (err.code === "proposal_expired" || err.code === "stale_proposal") {
      await reconcileForProposal(id);
    }
    throw err;
  }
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
  listRuns,
  listProposals,
  patientProgress,
  getRun,
  listReviews,
  getReview,
  decideReview,
  confirmProposal,
  readiness,
  // exported for unit tests
  _internal: { toHttpError, serializeOperationalRow, serializeReviewRow, fetchEligible, buildSlots },
};
