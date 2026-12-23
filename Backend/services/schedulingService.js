/**
 * Appointment scheduling, slot generation and status transitions.
 *
 * Rules enforced here:
 *  - slots are derived from doctor_availability minus time-off, live
 *    appointments and live proposals, with a one-hour lead time;
 *  - every booking re-validates the slot inside the transaction (race safety);
 *  - every status change writes appointment.status_changed to audit_logs in
 *    the same transaction, so v_appointment_status_timeline is complete;
 *  - patient mutations use optimistic concurrency (version);
 *  - internal_notes never leaves staff responses.
 */
const pool = require("../config/db");
const { createHash } = require("node:crypto");
const auditService = require("./auditService");
const triageService = require("./triageService");
const { Validator, UUID_REGEX } = require("../utils/validators");
const { httpError } = require("../utils/httpError");
const {
  assertUuid,
  iso,
  dateOnly,
  pagination,
  page,
  optionalText,
  withTransaction,
  mapDbError,
  zonedTimeToUtc,
  localDateIn,
  dayWindow,
} = require("../utils/dbHelpers");
const {
  serializeAppointment,
  serializeTimelineEntry,
  serializeSlot,
  toDbConsultationType,
} = require("../utils/patientSerializers");
const { assertAppointmentAccess, assertVisitTransition } = require("./accessService");

const DEFAULT_TIMEZONE = "Africa/Cairo";
const CANCEL_REASONS = [
  "Schedule conflict",
  "Feeling better",
  "Found another provider",
  "Financial reasons",
  "Other",
];
const APPOINTMENT_SELECT = `
  SELECT a.*, s.name AS specialty,
         u.full_name AS doctor_full_name, p.full_name AS patient_full_name,
         cl.name AS location_name, cl.address_line1, cl.city, cl.timezone
    FROM appointments a
    JOIN specialties s ON s.id = a.specialty_id
    JOIN users u       ON u.id = a.doctor_user_id
    JOIN users p       ON p.id = a.patient_user_id
    LEFT JOIN clinic_locations cl ON cl.id = a.clinic_location_id
`;

const BLOCKING_STATUSES = ["cancelled", "no_show", "rescheduled"];
const LIVE_PROPOSAL_STATUSES = ["proposed", "selected"];

function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && aEnd > bStart;
}

/**
 * The clinic's IANA timezone.
 *
 * "Today" must resolve in the CLINIC's day, never the database session's.
 * date_trunc('day', now()) silently uses whatever timezone the PostgreSQL
 * session happens to have, so an appointment at 23:30 clinic-local can be
 * counted on the wrong day. Resolution order: the actor's primary location,
 * then the first active location, then the documented default.
 */
async function resolveStaffTimezone(actorId = null) {
  const { rows } = await pool.query(
    `SELECT COALESCE(
              (SELECT cl.timezone FROM staff_profiles sp
                 JOIN clinic_locations cl ON cl.id = sp.primary_location_id
                WHERE sp.user_id = $1),
              (SELECT timezone FROM clinic_locations
                WHERE is_active ORDER BY name LIMIT 1),
              $2
            ) AS timezone`,
    [actorId, DEFAULT_TIMEZONE]
  );
  return rows[0].timezone || DEFAULT_TIMEZONE;
}

async function doctorContext(executor, doctorId) {
  const { rows } = await executor.query(
    `SELECT u.id, u.status, dp.verification_status, dp.specialty_id,
            dp.primary_location_id, cl.timezone
       FROM users u
       JOIN doctor_profiles dp ON dp.user_id = u.id
       LEFT JOIN clinic_locations cl ON cl.id = dp.primary_location_id
      WHERE u.id = $1`,
    [doctorId]
  );
  if (rows.length === 0) throw httpError(404, "not_found", "Doctor not found.");
  return rows[0];
}

/**
 * Blocking intervals for one doctor inside [start, end): time off, live
 * appointments and live proposals. Shared by slot generation and by the
 * confirmation re-check so both always agree on what "occupied" means.
 */
async function blockingIntervals(executor, {
  doctorId,
  start,
  end,
  excludeAppointmentId = null,
  excludeProposalId = null,
}) {
  const [timeOff, appointments, proposals] = await Promise.all([
    executor.query(
      `SELECT starts_at, ends_at FROM doctor_time_off
        WHERE doctor_user_id = $1 AND starts_at < $3 AND ends_at > $2`,
      [doctorId, start, end]
    ),
    executor.query(
      `SELECT COALESCE(scheduled_start_at, requested_start_at) AS starts_at,
              COALESCE(scheduled_end_at, requested_end_at) AS ends_at
         FROM appointments
        WHERE doctor_user_id = $1
          AND status <> ALL($2::varchar[])
          AND id IS DISTINCT FROM $3::uuid
          AND COALESCE(scheduled_start_at, requested_start_at) < $5
          AND COALESCE(scheduled_end_at, requested_end_at) > $4`,
      [doctorId, BLOCKING_STATUSES, excludeAppointmentId, start, end]
    ),
    executor.query(
      `SELECT proposed_start_at AS starts_at, proposed_end_at AS ends_at
         FROM appointment_proposals
        WHERE doctor_user_id = $1
          AND status = ANY($2::varchar[])
          AND id IS DISTINCT FROM $3::uuid
          AND proposed_start_at < $5
          AND proposed_end_at > $4`,
      [doctorId, LIVE_PROPOSAL_STATUSES, excludeProposalId, start, end]
    ),
  ]);

  return [...timeOff.rows, ...appointments.rows, ...proposals.rows]
    .map((row) => ({
      start: new Date(row.starts_at).getTime(),
      end: new Date(row.ends_at).getTime(),
    }))
    .filter((range) => Number.isFinite(range.start) && Number.isFinite(range.end));
}

/**
 * Serialise concurrent writes for one doctor's calendar.
 *
 * Every booking path follows the same shape: read the doctor's existing rows,
 * decide the slot is free, then INSERT. Under READ COMMITTED those are three
 * separate snapshots, so two transactions can both read "no conflict" before
 * either writes — and both bookings succeed. That is a real double-booking, not
 * a theoretical one: it was reproduced by the reception suite before this lock
 * existed.
 *
 * Taking a row lock on the doctor's profile before the read makes the decision
 * serial: the second transaction blocks until the first commits, then re-reads
 * with a fresh snapshot and correctly sees the conflict. The lock is held to
 * commit by the enclosing transaction, so nothing has to be released by hand.
 *
 * Lock order is appointment row → doctor row everywhere, so this cannot
 * deadlock against reschedule/confirm, which lock the appointment first.
 */
async function lockDoctorSchedule(executor, doctorId) {
  const { rowCount } = await executor.query(
    `SELECT 1 FROM doctor_profiles WHERE user_id = $1 FOR UPDATE`,
    [doctorId]
  );
  if (rowCount === 0) throw httpError(404, "not_found", "Doctor not found.");
}

/**
 * Confirmation-time guard.
 *
 * Slot lists are advisory: between the patient's request and the staff
 * confirmation the doctor may have been deactivated, gone on leave or been
 * given another appointment. Confirming therefore re-checks the *interval*
 * itself rather than trusting the earlier availability result. The one-hour
 * lead time is intentionally not applied here — staff may confirm an
 * appointment that is starting shortly.
 */
async function assertNoSchedulingConflict(executor, options) {
  return assertSlotFree(executor, { ...options, allowShortNotice: true });
}

/**
 * Authoritative slot list. `executor` may be a transaction client so that a
 * booking re-checks availability under the same snapshot that performs the
 * insert. `exclude*` lets a reschedule/booking ignore the row it replaces.
 */
async function generateSlots(executor, {
  doctorId,
  allowShortNotice = false,
  date,
  consultationType,
  excludeAppointmentId = null,
  excludeProposalId = null,
}) {
  const doctor = await doctorContext(executor, doctorId);
  const timezone = doctor.timezone || DEFAULT_TIMEZONE;

  if (date < localDateIn(timezone)) {
    throw httpError(400, "validation_error", "The selected date is in the past.");
  }

  const [year, month, day] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
  const { start: dayStart, end: dayEnd } = dayWindow(date, timezone);
  const leadTime = Date.now() + (allowShortNotice ? 0 : 60 * 60 * 1000);

  const [windows, blocked] = await Promise.all([
    executor.query(
      `SELECT da.*, cl.timezone AS window_timezone
         FROM doctor_availability da
         JOIN clinic_locations cl ON cl.id = da.clinic_location_id
        WHERE da.doctor_user_id = $1
          AND da.weekday = $2
          AND da.is_active AND cl.is_active
          AND da.effective_from <= $3::date
          AND (da.effective_to IS NULL OR da.effective_to >= $3::date)
          AND (da.consultation_type = $4 OR da.consultation_type = 'both')
        ORDER BY da.start_time`,
      [doctorId, weekday, date, consultationType]
    ),
    blockingIntervals(executor, {
      doctorId,
      start: dayStart,
      end: dayEnd,
      excludeAppointmentId,
      excludeProposalId,
    }),
  ]);

  const slots = [];
  const seen = new Set();

  for (const window of windows.rows) {
    const windowTz = window.window_timezone || timezone;
    const [sh, sm] = String(window.start_time).slice(0, 5).split(":").map(Number);
    const [eh, em] = String(window.end_time).slice(0, 5).split(":").map(Number);
    const step = Number(window.slot_minutes) || 30;
    let cursor = zonedTimeToUtc(year, month, day, sh, sm, windowTz);
    const windowEnd = zonedTimeToUtc(year, month, day, eh, em, windowTz);

    while (cursor < windowEnd) {
      const end = new Date(Math.min(cursor.getTime() + step * 60000, windowEnd.getTime()));
      const key = `${cursor.getTime()}:${end.getTime()}`;
      if (!seen.has(key)) {
        seen.add(key);
        const startMs = cursor.getTime();
        const endMs = end.getTime();
        slots.push({
          startsAt: cursor,
          endsAt: end,
          time: formatLocalHour(cursor, windowTz),
          startMs,
          endMs,
          available:
            doctor.status === 'active' && doctor.verification_status === 'verified' &&
            startMs >= leadTime &&
            !blocked.some((range) => overlaps(startMs, endMs, range.start, range.end)),
        });
      }
      cursor = end;
    }
  }

  slots.sort((a, b) => a.startMs - b.startMs);
  return {
    slots: slots.map(({ startsAt, endsAt, time, available }) => ({ startsAt, endsAt, time, available })),
    timezone,
    doctor,
  };
}

function formatLocalHour(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, hour12: false, hour: "2-digit", minute: "2-digit",
  }).format(date);
  return parts.slice(0, 5);
}

async function getSlots({ query }) {
  const v = new Validator();
  const doctorId = v.uuid(query.doctor_id, "doctor_id", { required: true });
  const date = v.isoDate(query.date, "date", { required: true, label: "Date" });
  const consultationType = v.oneOf(query.consultation_type, "consultation_type", ["in_person", "online"], {
    label: "Consultation type",
  });
  v.done();

  const result = await generateSlots(pool, { doctorId, date, consultationType });
  return {
    date,
    consultation_type: consultationType,
    timezone: result.timezone,
    slots: result.slots.map(serializeSlot),
  };
}

/**
 * Re-check a requested slot inside the caller's transaction. A slot is valid
 * only if it appears in the freshly generated, available slot list.
 */
async function assertSlotFree(executor, {
  doctorId,
  allowShortNotice = false,
  startAt,
  endAt,
  consultationType,
  excludeAppointmentId = null,
  excludeProposalId = null,
}) {
  const start = new Date(startAt);
  const end = new Date(endAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw httpError(400, "validation_error", "A valid start and end time are required.");
  }

  // Serialise the check-then-insert sequence for this doctor. Without it two
  // concurrent bookings of one slot both pass the check and both insert.
  await lockDoctorSchedule(executor, doctorId);

  const doctor = await doctorContext(executor, doctorId);
  const timezone = doctor.timezone || DEFAULT_TIMEZONE;
  const date = localDateIn(timezone, start);
  const generated = await generateSlots(executor, {
    doctorId, date, consultationType, excludeAppointmentId, excludeProposalId, allowShortNotice,
  });

  const match = generated.slots.find(
    (slot) => slot.startsAt.getTime() === start.getTime() && slot.endsAt.getTime() === end.getTime()
  );
  if (!match || !match.available) {
    throw httpError(409, "slot_taken", "The selected slot is no longer available.");
  }
  return { date, timezone };
}

async function fetchAppointment(executor, id) {
  const { rows } = await executor.query(`${APPOINTMENT_SELECT} WHERE a.id = $1`, [id]);
  return rows[0] || null;
}

async function lockAppointment(executor, id) {
  const { rows } = await executor.query(`SELECT * FROM appointments WHERE id = $1 FOR UPDATE`, [id]);
  if (rows.length === 0) throw httpError(404, "not_found", "Appointment not found.");
  return rows[0];
}

async function notify(client, recipientUserId, { category, title, body, entityType, entityId }) {
  await client.query(
    `INSERT INTO notifications
       (recipient_user_id, category, channel, title, body,
        related_entity_type, related_entity_id, status)
     VALUES ($1, $2, 'in_app', $3, $4, $5, $6, 'sent')`,
    [recipientUserId, category, title, body, entityType, entityId]
  );
}

async function notifyStaff(client, { title, body, entityId, entityType = "appointment" }) {
  const { rows } = await client.query(
    `SELECT u.id FROM users u
      JOIN user_roles ur ON ur.user_id = u.id
      JOIN roles r       ON r.id = ur.role_id AND r.name = 'receptionist'
     WHERE u.status = 'active'`
  );
  for (const row of rows) {
    await notify(client, row.id, { category: "appointment", title, body, entityType, entityId });
  }
}

/** Write the appointment.created event plus the first timeline entry. */
async function recordCreation(client, ctx, appointmentId, patientUserId, changeSource, requestFingerprint = null) {
  await auditService.recordMutation(client, {
    actorUserId: ctx.actorId,
    eventType: "appointment.created",
    eventCategory: "appointment",
    entityType: "appointment",
    entityId: appointmentId,
    patientUserId,
    after: { status: "requested", version: 1 },
    metadata: { change_source: changeSource, ...(requestFingerprint ? { request_fingerprint: requestFingerprint } : {}) },
    context: ctx.context,
  });
  await auditService.recordAppointmentTransition(client, {
    actorUserId: ctx.actorId,
    appointmentId,
    patientUserId,
    fromStatus: null,
    toStatus: "requested",
    changeSource,
    changeReason: "Appointment requested",
    ip: ctx.context?.ip,
    userAgent: ctx.context?.userAgent,
  });
}

async function ensureCareRelationship(client, { patientUserId, doctorUserId, appointmentId, grantedBy }) {
  await client.query(
    `INSERT INTO care_relationships
       (patient_user_id, doctor_user_id, source, source_appointment_id, granted_by_user_id, status)
     VALUES ($1, $2, 'appointment', $3, $4, 'active')
     ON CONFLICT (patient_user_id, doctor_user_id) WHERE status = 'active' DO NOTHING`,
    [patientUserId, doctorUserId, appointmentId, grantedBy]
  );
}

/**
 * Generic status transition: loads and locks the row, asserts the allowed
 * source state and optional version, applies an allowlisted patch, writes the
 * timeline audit row, and returns the refreshed appointment.
 */
async function applyTransition(client, ctx, id, {
  allowedFrom,
  status,
  patch = {},
  version = null,
  changeReason = null,
  changeSource = "staff",
}) {
  const current = await lockAppointment(client, id);
  if (status === "in_progress" || status === "completed") {
    // Authorize before disclosing the locked row's state or version.
    changeSource = await assertVisitTransition(ctx, current, "appointment");
  }
  if (!allowedFrom.includes(current.status)) {
    throw httpError(409, "invalid_appointment_transition", `An appointment in status ${current.status} cannot move to ${status}.`);
  }
  if (current.status === status) {
    throw httpError(409, "status_unchanged", "The appointment is already in the requested status.");
  }
  if (version !== null && Number(version) !== Number(current.version)) {
    throw httpError(409, "version_conflict", "This appointment was changed by someone else. Reload and try again.");
  }

  const columns = Object.keys(patch);
  const values = columns.map((column) => patch[column]);
  const sets = columns.map((column, index) => `${column} = $${index + 1}`);
  sets.push(`status = $${values.length + 1}`);
  values.push(status);
  sets.push("version = version + 1");
  values.push(id);
  const idIndex = values.length;
  let sql = `UPDATE appointments SET ${sets.join(", ")} WHERE id = $${idIndex}`;
  if (version !== null) {
    values.push(version);
    sql += ` AND version = $${values.length}`;
  }
  sql += " RETURNING *";
  const updated = await client.query(sql, values);
  if (updated.rowCount === 0) {
    throw httpError(409, "version_conflict", "This appointment was changed by someone else. Reload and try again.");
  }

  await auditService.recordAppointmentTransition(client, {
    actorUserId: ctx.actorId,
    appointmentId: id,
    patientUserId: current.patient_user_id,
    fromStatus: current.status,
    toStatus: status,
    changeSource,
    changeReason,
    ip: ctx.context?.ip,
    userAgent: ctx.context?.userAgent,
  });

  if (["cancelled", "rescheduled", "no_show"].includes(status)) {
    await closeUnusedEncounter(client, ctx, updated.rows[0]);
  }
  return updated.rows[0];
}

/* --------------------------------- patient -------------------------------- */

/**
 * Appointment tabs are coarse buckets over the persisted status. Filtering and
 * paging happen in SQL so a patient with a long history never causes an
 * unbounded read.
 */
const PATIENT_TABS = {
  upcoming: ["requested", "pending_confirmation", "confirmed", "checked_in", "waiting", "in_progress"],
  completed: ["completed"],
  cancelled: ["cancelled", "no_show", "rescheduled"],
};

function tabStatuses(tab) {
  if (!tab) return null;
  const key = String(tab).trim().toLowerCase();
  return PATIENT_TABS[key] || null;
}

async function patientTrackedAppointments(rows, patientId) {
  const ids = rows.map(row => row.id);
  if (!ids.length) return [];
  const [proposalProgress, links] = await Promise.all([
    require("./aiSchedulingService").patientProgress(patientId, rows.filter(row => !row.requested_start_at && !row.scheduled_start_at && row.status === "requested").map(row => row.id)),
    pool.query(`SELECT a.id, a.rescheduled_from_appointment_id,
      (SELECT n.id FROM appointments n WHERE n.rescheduled_from_appointment_id=a.id AND n.patient_user_id=$1 ORDER BY n.created_at DESC,n.id DESC LIMIT 1) AS replacement_id,
      (SELECT c.id FROM consultations c WHERE c.appointment_id=a.id AND c.patient_user_id=$1 AND c.status='completed' LIMIT 1) AS visit_id
      FROM appointments a WHERE a.patient_user_id=$1 AND a.id=ANY($2::uuid[])`, [patientId, ids]),
  ]);
  const byId = new Map(links.rows.map(row => [row.id, row]));
  return rows.map(row => {
    const appointment = serializeAppointment(row);
    const progress = proposalProgress.get(row.id);
    const flexible = !row.requested_start_at;
    const stage = membershipStage(row, progress);
    const link = byId.get(row.id);
    return {
      ...appointment, timezone: row.timezone || DEFAULT_TIMEZONE, flexible,
      startsAt: flexible && appointment.pendingConfirmation ? null : appointment.startsAt,
      endsAt: flexible && appointment.pendingConfirmation ? null : appointment.endsAt,
      schedulingProgress: { stage, updatedAt: progress?.updatedAt ?? new Date(row.updated_at ?? row.created_at).toISOString() },
      rescheduledFromId: link?.rescheduled_from_appointment_id ?? null,
      replacementId: link?.replacement_id ?? null,
      relatedVisitId: link?.visit_id ?? null,
    };
  });
}

function membershipStage(row, progress) {
  if (row.status === "requested") return progress?.stage ?? (row.requested_start_at ? "awaiting_confirmation" : "request_received");
  if (row.status === "pending_confirmation") return "awaiting_confirmation";
  if (["confirmed", "checked_in", "waiting", "in_progress", "completed"].includes(row.status)) return "confirmed";
  return "closed";
}

function patientTimeline(rows, patientId) {
  return rows.map(row => ({ ...serializeTimelineEntry(row), changedByUserId: null,
    reason: row.changed_by_user_id === patientId && row.change_source === "patient" ? row.reason : null }));
}

async function listPatientAppointments({ query, actorId }) {
  const { limit, offset } = pagination(query, { defaultLimit: 50 });
  const status = optionalText(query.status, 30);
  const statuses = status ? null : tabStatuses(query.tab);

  const where = `a.patient_user_id = $1
        AND ($2::text IS NULL OR a.status = $2)
        AND ($3::varchar[] IS NULL OR a.status = ANY($3::varchar[]))`;

  const [rows, totals] = await Promise.all([
    pool.query(
      `${APPOINTMENT_SELECT}
        WHERE ${where}
        ORDER BY COALESCE(a.scheduled_start_at, a.requested_start_at) DESC NULLS LAST, a.created_at DESC
        LIMIT $4 OFFSET $5`,
      [actorId, status, statuses, limit, offset]
    ),
    pool.query(
      `SELECT count(*)::int AS total FROM appointments a WHERE ${where}`,
      [actorId, status, statuses]
    ),
  ]);

  const total = totals.rows[0].total;
  return {
    appointments: await patientTrackedAppointments(rows.rows, actorId),
    pagination: {
      total,
      limit,
      offset,
      returned: rows.rowCount,
      hasMore: offset + rows.rowCount < total,
    },
  };
}

async function getPatientAppointment(ctx) {
  const { params, actorId } = ctx;
  const id = assertUuid(params.id, "Appointment");
  const appointment = await fetchAppointment(pool, id);
  if (!appointment || appointment.patient_user_id !== actorId) {
    throw httpError(404, "not_found", "Appointment not found.");
  }
  const { rows } = await pool.query(
    `SELECT id, from_status, to_status, reason, changed_by_user_id, change_source, changed_at
       FROM v_appointment_status_timeline WHERE appointment_id = $1 ORDER BY changed_at`,
    [id]
  );
  const [tracked] = await patientTrackedAppointments([appointment], actorId);
  const timeline = patientTimeline(rows, actorId);
  return { appointment: { ...tracked, timeline }, timeline };
}

async function getAppointmentTimeline(ctx) {
  const { params, actorId } = ctx;
  const id = assertUuid(params.id, "Appointment");
  const appointment = await fetchAppointment(pool, id);
  if (!appointment || appointment.patient_user_id !== actorId) {
    throw httpError(404, "not_found", "Appointment not found.");
  }
  const { rows } = await pool.query(
    `SELECT id, from_status, to_status, reason, changed_by_user_id, change_source, changed_at
       FROM v_appointment_status_timeline WHERE appointment_id = $1 ORDER BY changed_at`,
    [id]
  );
  return { timeline: patientTimeline(rows, actorId) };
}

async function createAppointment(ctx) {
  const { body } = ctx;
  const v = new Validator();
  const clientRequestId = v.uuid(body.client_request_id, "client_request_id")?.toLowerCase() ?? null;
  const doctorId = v.uuid(body.doctor_id, "doctor_id", { required: true });
  // The specialty is a property of the doctor, not a patient choice. It is
  // accepted only so an older client that already sends it keeps working, and
  // it must agree with the doctor's profile — otherwise the appointment would
  // be stored under the wrong specialty.
  const suppliedSpecialtyId = v.uuid(body.specialty_id, "specialty_id");
  const locationId = v.uuid(body.clinic_location_id, "clinic_location_id");
  const consultationType = v.oneOf(body.consultation_type, "consultation_type", ["in_person", "online"], { label: "Consultation type" });
  // A FLEXIBLE request deliberately carries no chosen time: the patient is
  // asking to be given a time rather than picking one. It is the only kind of
  // request the AI scheduler may consider, and it is opt-in — omitting
  // `flexible` keeps the previous "a slot is required" contract.
  const flexible = v.boolean(body.flexible ?? false, "flexible");
  const requestedStart = v.datetime(body.requested_start_at, "requested_start_at", { required: !flexible });
  const requestedEnd = v.datetime(body.requested_end_at, "requested_end_at", { required: !flexible });
  const reason = v.text(body.reason, "reason", { max: 500, label: "Reason" });
  const patientNotes = v.text(body.patient_notes, "patient_notes", { max: 1000, label: "Notes" });
  v.done();

  if (flexible && (requestedStart || requestedEnd)) {
    throw httpError(400, "validation_error", "A flexible request must not include a selected time.");
  }
  if (!flexible && new Date(requestedEnd) <= new Date(requestedStart)) {
    throw httpError(400, "validation_error", "The end time must be after the start time.");
  }
  if (flexible && !reason && !patientNotes) {
    // The scheduler classifies the patient's own description; without one there
    // is nothing to classify and the request would be silently ineligible.
    throw httpError(400, "validation_error", "Please describe your symptoms so a time can be proposed.");
  }

  const requestFingerprint = clientRequestId ? createHash("sha256").update(JSON.stringify([
    clientRequestId, ctx.actorId, doctorId, suppliedSpecialtyId, locationId, consultationType,
    flexible, requestedStart ? new Date(requestedStart).toISOString() : null,
    requestedEnd ? new Date(requestedEnd).toISOString() : null, reason, patientNotes,
  ])).digest("hex") : null;

  const booked = await withTransaction(async (client) => {
    if (clientRequestId) {
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('patient-booking:' || $1::text, 0))", [clientRequestId]);
      const existing = await fetchAppointment(client, clientRequestId);
      if (existing) {
        const match = existing.patient_user_id === ctx.actorId && await client.query(
          `SELECT 1 FROM audit_logs WHERE entity_id=$1 AND actor_user_id=$2 AND event_type='appointment.created'
           AND metadata->>'request_fingerprint'=$3`, [clientRequestId, ctx.actorId, requestFingerprint]);
        if (!match || !match.rowCount) throw httpError(409, "request_id_conflict", "This request ID is already in use. Start a new booking if you intend a different request.");
        return { appointment: serializeAppointment(existing), replayed: true };
      }
    }
    const doctor = await doctorContext(client, doctorId);
    if (doctor.status !== "active" || doctor.verification_status !== "verified") {
      throw httpError(400, "validation_error", "The selected doctor is not available for booking.");
    }
    if (!doctor.specialty_id) {
      throw httpError(409, "dependency_conflict", "The selected doctor has no specialty configured.");
    }
    if (suppliedSpecialtyId && suppliedSpecialtyId !== doctor.specialty_id) {
      throw httpError(400, "validation_error", "The selected specialty does not match the doctor's specialty.");
    }
    const specialtyId = doctor.specialty_id;

    const specialty = await client.query(`SELECT id FROM specialties WHERE id = $1 AND is_active`, [specialtyId]);
    if (specialty.rowCount === 0) throw httpError(400, "unknown_specialty", "The selected specialty does not exist.");

    // Fall back to the doctor's primary clinic so a patient never has to know
    // the location identifier.
    const resolvedLocationId = locationId || doctor.primary_location_id || null;
    if (resolvedLocationId) {
      const location = await client.query(`SELECT id FROM clinic_locations WHERE id = $1 AND is_active`, [resolvedLocationId]);
      if (location.rowCount === 0) throw httpError(400, "unknown_location", "The selected clinic location does not exist.");
    }

    if (!flexible) {
      await assertSlotFree(client, { doctorId, startAt: requestedStart, endAt: requestedEnd, consultationType });
    }

    const inserted = await client.query(
      `INSERT INTO appointments
         (patient_user_id, doctor_user_id, specialty_id, clinic_location_id,
          consultation_type, status, requested_start_at, requested_end_at,
          reason, patient_notes, booked_by_user_id, version, id)
       VALUES ($1, $2, $3, $4, $5, 'requested', $6, $7, $8, $9, $1, 1, COALESCE($10::uuid,gen_random_uuid()))
       RETURNING id`,
      [ctx.actorId, doctorId, specialtyId, resolvedLocationId, consultationType, requestedStart, requestedEnd, reason, patientNotes, clientRequestId]
    );
    const id = inserted.rows[0].id;

    await ensureCareRelationship(client, {
      patientUserId: ctx.actorId, doctorUserId: doctorId, appointmentId: id, grantedBy: ctx.actorId,
    });
    await recordCreation(client, ctx, id, ctx.actorId, "patient", requestFingerprint);
    await notifyStaff(client, {
      title: "New appointment request",
      body: flexible
        ? "A patient asked for a suggested appointment time. Use AI Smart Scheduling or assign a slot manually."
        : "A patient requested an appointment. Review the requested slot and confirm it.",
      entityId: id,
    });

    return { appointment: serializeAppointment(await fetchAppointment(client, id)) };
  });

  // The request is committed at this point. Triage is a bounded, best-effort
  // AFTER-COMMIT step: a slow or unavailable provider must never roll back a
  // valid appointment request, and its absence is not a medical all-clear.
  const persisted = await fetchAppointment(pool, booked.appointment.id);
  if (persisted) [booked.appointment] = await patientTrackedAppointments([persisted], ctx.actorId);
  if (booked.replayed && booked.appointment.rawStatus !== "requested") return booked;
  const triage = await triageService.triageOne({
    caseText: patientNotes || reason,
    requestId: ctx.requestId,
  });
  return triage.emergency ? { ...booked, emergency: triage.emergency } : booked;
}

async function rescheduleAppointment(ctx) {
  const { body, params } = ctx;
  const id = assertUuid(params.id, "Appointment");
  const v = new Validator();
  const version = v.integer(body.version, "version", { min: 1, max: 1000000, label: "Version" });
  const requestedStart = v.datetime(body.requested_start_at, "requested_start_at", { required: true });
  const requestedEnd = v.datetime(body.requested_end_at, "requested_end_at", { required: true });
  const reason = v.text(body.reason, "reason", { max: 500, label: "Reason" });
  v.done();
  if (version === null) throw httpError(400, "validation_error", "version is required for a reschedule.");
  if (new Date(requestedEnd) <= new Date(requestedStart)) {
    throw httpError(400, "validation_error", "The end time must be after the start time.");
  }

  return withTransaction(async (client) => {
    const current = await lockAppointment(client, id);
    if (current.patient_user_id !== ctx.actorId) throw httpError(404, "not_found", "Appointment not found.");
    const allowed = ["requested", "pending_confirmation", "confirmed", "checked_in"];
    if (!allowed.includes(current.status)) {
      throw httpError(409, "invalid_appointment_transition", "This appointment can no longer be rescheduled.");
    }
    if (Number(version) !== Number(current.version)) {
      throw httpError(409, "version_conflict", "This appointment was changed by someone else. Reload and try again.");
    }

    await assertSlotFree(client, {
      doctorId: current.doctor_user_id,
      startAt: requestedStart,
      endAt: requestedEnd,
      consultationType: current.consultation_type,
      excludeAppointmentId: id,
    });

    // The superseded appointment keeps its history; the replacement is a new
    // row linked by rescheduled_from_appointment_id.
    await applyTransition(client, ctx, id, {
      allowedFrom: allowed, status: "rescheduled", version, changeSource: "patient",
      changeReason: reason || "Patient requested a new slot",
    });

    const inserted = await client.query(
      `INSERT INTO appointments
         (patient_user_id, doctor_user_id, specialty_id, clinic_location_id,
          consultation_type, status, requested_start_at, requested_end_at,
          reason, patient_notes, booked_by_user_id, rescheduled_from_appointment_id, version)
       VALUES ($1, $2, $3, $4, $5, 'requested', $6, $7, $8, $9, $1, $10, 1)
       RETURNING id`,
      [
        current.patient_user_id, current.doctor_user_id, current.specialty_id,
        current.clinic_location_id, current.consultation_type,
        requestedStart, requestedEnd, reason || current.reason,
        current.patient_notes, id,
      ]
    );
    const newId = inserted.rows[0].id;
    await ensureCareRelationship(client, {
      patientUserId: current.patient_user_id, doctorUserId: current.doctor_user_id,
      appointmentId: newId, grantedBy: ctx.actorId,
    });
    await recordCreation(client, ctx, newId, current.patient_user_id, "patient");
    await notifyStaff(client, {
      title: "Appointment rescheduled",
      body: "A patient proposed a new slot. Review and confirm the replacement appointment.",
      entityId: newId,
    });

    return { appointment: serializeAppointment(await fetchAppointment(client, newId)), supersededAppointmentId: id };
  });
}

async function cancelAppointment(ctx) {
  const { body, params } = ctx;
  const id = assertUuid(params.id, "Appointment");
  const v = new Validator();
  const version = v.integer(body.version, "version", { min: 1, max: 1000000, label: "Version" });
  const cancellationReason = v.oneOf(body.cancellation_reason, "cancellation_reason", CANCEL_REASONS, {
    label: "Cancellation reason",
  });
  const notes = v.text(body.notes, "notes", { max: 500, label: "Notes" });
  v.done();
  if (version === null) throw httpError(400, "validation_error", "version is required to cancel an appointment.");

  return withTransaction(async (client) => {
    const current = await lockAppointment(client, id);
    if (current.patient_user_id !== ctx.actorId) throw httpError(404, "not_found", "Appointment not found.");
    const allowed = ["requested", "pending_confirmation", "confirmed"];
    if (!allowed.includes(current.status)) {
      throw httpError(409, "invalid_appointment_transition", "This appointment can no longer be cancelled by the patient.");
    }
    const updated = await applyTransition(client, ctx, id, {
      allowedFrom: allowed,
      status: "cancelled",
      version,
      changeSource: "patient",
      changeReason: notes ? `${cancellationReason}: ${notes}` : cancellationReason,
      patch: {
        cancelled_at: new Date(),
        cancelled_by_user_id: ctx.actorId,
        cancellation_reason: cancellationReason,
      },
    });
    await notifyStaff(client, {
      title: "Appointment cancelled",
      body: "A patient cancelled an appointment.",
      entityId: id,
    });
    return { appointment: serializeAppointment({ ...updated, ...(await fetchAppointment(client, id)) }) };
  });
}

/* --------------------------------- doctor --------------------------------- */

function optionalIsoDate(value) {
  if (!value) return null;
  const v = new Validator();
  const parsed = v.isoDate(value, "date", { label: "Date" });
  v.done();
  return parsed;
}

async function listDoctorAppointments({ query, actorId }) {
  const { limit, offset } = pagination(query, { defaultLimit: 50 });
  const date = optionalIsoDate(query.date);
  const status = optionalText(query.status, 30);
  const { rows } = await pool.query(
    `${APPOINTMENT_SELECT}
      WHERE a.doctor_user_id = $1
        AND ($2::text IS NULL OR a.status = $2)
        AND ($3::text IS NULL
             OR COALESCE(a.scheduled_start_at, a.requested_start_at) >= ($3::date)
             AND COALESCE(a.scheduled_start_at, a.requested_start_at) < ($3::date + interval '1 day'))
      ORDER BY COALESCE(a.scheduled_start_at, a.requested_start_at) ASC NULLS LAST`,
    [actorId, status, date]
  );
  const paged = page(rows, { limit, offset });
  return {
    appointments: paged.rows.map((row) => serializeAppointment(row, { includePatient: true })),
    pagination: paged.pagination,
  };
}

/* ---------------------------------- staff --------------------------------- */

/**
 * Staff appointment list.
 *
 * Filtering AND paging happen in SQL. The previous implementation fetched every
 * matching row and then sliced it in JavaScript, which is an unbounded read that
 * grows with the clinic's history.
 *
 * `counts` returns the six tab totals computed with the SAME non-tab predicates
 * as the rows, so a tab badge can never disagree with the list it labels.
 */
async function listStaffAppointments({ query, actorId }) {
  const { limit, offset } = pagination(query, { defaultLimit: 25 });
  const date = optionalIsoDate(query.date);
  const from = optionalIsoDate(query.from);
  const to = optionalIsoDate(query.to);
  const status = optionalText(query.status, 30);
  const doctorId = typeof query.doctor_id === "string" && UUID_REGEX.test(query.doctor_id) ? query.doctor_id : null;
  const patient = optionalText(query.patient, 120);
  const visitType = optionalText(query.visit_type, 20);
  const tab = optionalText(query.tab, 20);
  const requestMode = optionalText(query.request_mode, 20);

  const v = new Validator();
  if (requestMode) v.oneOf(requestMode, "request_mode", ["fixed", "flexible"], { required: false, label: "Request mode" });
  if (tab) {
    v.oneOf(tab, "tab", ["all", "today", "upcoming", "pending", "queue", "follow_ups"], {
      required: false,
      label: "Tab",
    });
  }
  if (visitType) {
    v.oneOf(visitType, "visit_type", ["general_checkup", "consultation", "follow_up"], {
      required: false,
      label: "Visit type",
    });
  }
  v.done();

  // "Today" is the CLINIC's day, resolved for the caller's own location — the
  // same helper the Overview uses, so the two screens cannot disagree about
  // which day it is.
  const timezone = await resolveStaffTimezone(actorId);
  const today = localDateIn(timezone);
  const todayWindow = dayWindow(today, timezone);

  // Every day-scoped filter is bound as an explicit UTC half-open window. A
  // `timestamptz >= $n::date` comparison would resolve at SESSION midnight and
  // silently shift the day whenever the session and the clinic differ.
  const dateWindow = date ? dayWindow(date, timezone) : null;
  const fromWindow = from ? dayWindow(from, timezone).start : null;
  const toWindow = to ? dayWindow(to, timezone).end : null;

  // $9/$10 (the clinic's today) are supplied for EVERY tab, but the `all`,
  // `upcoming`, `pending` and `follow_ups` predicates never reference them.
  // PostgreSQL cannot infer the type of a parameter that appears nowhere in the
  // statement, so these two always-true casts exist purely to type them and
  // keep the parameter list one shape for all six tabs.
  const baseWhere = `
        ($1::text IS NULL OR a.status = $1)
        AND ($2::uuid IS NULL OR a.doctor_user_id = $2)
        AND ($3::text IS NULL OR p.full_name ILIKE '%' || $3 || '%'
             OR EXISTS (SELECT 1 FROM users doctor WHERE doctor.id = a.doctor_user_id
                        AND doctor.full_name ILIKE '%' || $3 || '%')
             OR ('MDR-' || left(replace(a.id::text, '-', ''), 8)) ILIKE '%' || $3 || '%')
        AND ($4::timestamptz IS NULL
             OR (COALESCE(a.scheduled_start_at, a.requested_start_at) >= $4
                 AND COALESCE(a.scheduled_start_at, a.requested_start_at) < $5))
        AND ($6::text IS NULL OR a.visit_type = $6)
        AND ($7::timestamptz IS NULL
             OR COALESCE(a.scheduled_start_at, a.requested_start_at) >= $7)
        AND ($8::timestamptz IS NULL
             OR COALESCE(a.scheduled_start_at, a.requested_start_at) < $8)
        AND ($9::timestamptz IS NOT NULL)
        AND ($10::timestamptz IS NOT NULL)
        AND ($11::text IS NULL OR (a.status IN ('requested','pending_confirmation') AND
          (($11 = 'fixed' AND COALESCE(a.scheduled_start_at, a.requested_start_at) IS NOT NULL)
           OR ($11 = 'flexible' AND COALESCE(a.scheduled_start_at, a.requested_start_at) IS NULL))))`;

  const tabWhere = {
    all: "TRUE",
    today: `COALESCE(a.scheduled_start_at, a.requested_start_at) >= $9
            AND COALESCE(a.scheduled_start_at, a.requested_start_at) < $10`,
    upcoming: `a.status IN ('requested','pending_confirmation','confirmed','checked_in','waiting','in_progress')
               AND COALESCE(a.scheduled_start_at, a.requested_start_at) >= now()`,
    pending: `a.status IN ('requested','pending_confirmation')`,
    queue: `a.status IN ('checked_in','waiting','in_progress')
            AND COALESCE(a.scheduled_start_at, a.requested_start_at) >= $9
            AND COALESCE(a.scheduled_start_at, a.requested_start_at) < $10`,
    follow_ups: `EXISTS (SELECT 1 FROM appointment_proposals ap
                          WHERE ap.booked_appointment_id = a.id)`,
  }[tab || "all"];

  const baseParams = [
    status,
    doctorId,
    patient,
    dateWindow ? dateWindow.start : null,
    dateWindow ? dateWindow.end : null,
    visitType,
    fromWindow,
    toWindow,
    todayWindow.start,
    todayWindow.end,
    requestMode,
  ];

  const [rows, total, counts] = await Promise.all([
    pool.query(
      `${APPOINTMENT_SELECT}
        WHERE ${baseWhere}
          AND ${tabWhere}
        ORDER BY COALESCE(a.scheduled_start_at, a.requested_start_at) DESC NULLS LAST
        LIMIT $12 OFFSET $13`,
      [...baseParams, limit, offset]
    ),
    pool.query(
      `SELECT count(*)::int AS total
         FROM appointments a
         JOIN users p ON p.id = a.patient_user_id
        WHERE ${baseWhere}
          AND ${tabWhere}`,
      baseParams
    ),
    pool.query(
      `SELECT
         count(*)::int AS all_count,
         count(*) FILTER (
           WHERE COALESCE(a.scheduled_start_at, a.requested_start_at) >= $9
             AND COALESCE(a.scheduled_start_at, a.requested_start_at) < $10
         )::int AS today_count,
         count(*) FILTER (
           WHERE a.status IN ('requested','pending_confirmation','confirmed','checked_in','waiting','in_progress')
             AND COALESCE(a.scheduled_start_at, a.requested_start_at) >= now()
         )::int AS upcoming_count,
         count(*) FILTER (WHERE a.status IN ('requested','pending_confirmation'))::int AS pending_count,
         count(*) FILTER (
           WHERE a.status IN ('checked_in','waiting','in_progress')
             AND COALESCE(a.scheduled_start_at, a.requested_start_at) >= $9
             AND COALESCE(a.scheduled_start_at, a.requested_start_at) < $10
         )::int AS queue_count,
         count(*) FILTER (
           WHERE EXISTS (SELECT 1 FROM appointment_proposals ap
                          WHERE ap.booked_appointment_id = a.id)
         )::int AS follow_ups_count
       FROM appointments a
       JOIN users p ON p.id = a.patient_user_id
      WHERE ${baseWhere}`,
      baseParams
    ),
  ]);

  const totalCount = total.rows[0].total;
  const c = counts.rows[0];
  return {
    appointments: rows.rows.map((row) =>
      serializeAppointment(row, { includeInternal: true, includePatient: true })
    ),
    pagination: {
      total: totalCount,
      limit,
      offset,
      returned: rows.rowCount,
      hasMore: offset + rows.rowCount < totalCount,
    },
    counts: {
      all: c.all_count,
      today: c.today_count,
      upcoming: c.upcoming_count,
      pending: c.pending_count,
      queue: c.queue_count,
      followUps: c.follow_ups_count,
    },
    timezone,
    today,
  };
}

async function getStaffAppointment({ params, actorId }) {
  const id = assertUuid(params.id, "Appointment");
  const appointment = await fetchAppointment(pool, id);
  if (!appointment) throw httpError(404, "not_found", "Appointment not found.");
  const { rows } = await pool.query(
    `SELECT id, from_status, to_status, reason, changed_by_user_id, change_source, changed_at
       FROM v_appointment_status_timeline WHERE appointment_id = $1 ORDER BY changed_at`,
    [id]
  );
  return {
    appointment: serializeAppointment(appointment, { includeInternal: true, includePatient: true }),
    timezone: await resolveStaffTimezone(actorId),
    timeline: rows.map(serializeTimelineEntry),
  };
}

async function staffSchedule(ctx) {
  const { body, params } = ctx;
  const id = assertUuid(params.id, "Appointment");
  const v = new Validator();
  const start = v.datetime(body.scheduled_start_at, "scheduled_start_at", { required: true });
  const end = v.datetime(body.scheduled_end_at, "scheduled_end_at", { required: true });
  const locationId = v.uuid(body.clinic_location_id, "clinic_location_id");
  const version = v.integer(body.version, "version", { min: 1, max: 1000000, label: "Version" });
  v.done();
  if (new Date(end) <= new Date(start)) throw httpError(400, "validation_error", "The end time must be after the start time.");

  return withTransaction(async (client) => {
    const current = await lockAppointment(client, id);
    await assertSlotFree(client, {
      doctorId: current.doctor_user_id,
      startAt: start,
      endAt: end,
      consultationType: current.consultation_type,
      excludeAppointmentId: id,
    });
    await applyTransition(client, ctx, id, {
      allowedFrom: ["requested"],
      status: "pending_confirmation",
      version,
      changeSource: "staff",
      changeReason: "Staff assigned a confirmed slot",
      patch: {
        scheduled_start_at: start,
        scheduled_end_at: end,
        ...(locationId ? { clinic_location_id: locationId } : {}),
      },
    });
    return { appointment: serializeAppointment(await fetchAppointment(client, id), { includeInternal: true }) };
  });
}

/** Create the clinical encounter when a booking is actually confirmed. */
async function ensureConsultation(client, appointment) {
  await client.query(
    `INSERT INTO consultations (appointment_id, patient_user_id, doctor_user_id, status)
     VALUES ($1, $2, $3, 'scheduled')
     ON CONFLICT (appointment_id) DO NOTHING`,
    [appointment.id, appointment.patient_user_id, appointment.doctor_user_id]
  );
}

/** A follow-up reaches 'scheduled' only once its appointment is confirmed. */
async function markFollowUpScheduled(client, appointmentId) {
  await client.query(
    `UPDATE follow_ups
        SET status = 'scheduled', updated_at = now()
      WHERE id IN (
        SELECT ap.follow_up_id FROM appointment_proposals ap
         WHERE ap.booked_appointment_id = $1 AND ap.follow_up_id IS NOT NULL
      ) AND status IN ('accepted', 'scheduling')`,
    [appointmentId]
  );
}

async function staffConfirm(ctx) {
  const { body, params } = ctx;
  const id = assertUuid(params.id, "Appointment");
  const v = new Validator();
  const version = v.integer(body.version, "version", { min: 1, max: 1000000, label: "Version" });
  v.done();

  return withTransaction(async (client) => {
    const current = await lockAppointment(client, id);
    const start = current.scheduled_start_at || current.requested_start_at;
    const end = current.scheduled_end_at || current.requested_end_at;
    if (!start || !end) {
      throw httpError(409, "invalid_appointment_transition", "A slot must be scheduled before confirmation.");
    }

    // Re-validate the interval immediately before the transition. The slot
    // list the patient saw is advisory: the doctor may have gone on leave,
    // been deactivated, or been given another appointment in the meantime.
    await assertNoSchedulingConflict(client, {
      doctorId: current.doctor_user_id,
      consultationType: current.consultation_type,
      startAt: start,
      endAt: end,
      excludeAppointmentId: id,
    });

    const updated = await applyTransition(client, ctx, id, {
      allowedFrom: ["requested", "pending_confirmation"],
      status: "confirmed",
      version,
      changeSource: "staff",
      changeReason: "Appointment confirmed by staff",
      patch: {
        scheduled_start_at: start,
        scheduled_end_at: end,
        confirmed_at: new Date(),
        confirmed_by_user_id: ctx.actorId,
      },
    });

    await ensureConsultation(client, updated);
    await markFollowUpScheduled(client, id);
    await notify(client, updated.patient_user_id, {
      category: "appointment",
      title: "Appointment confirmed",
      body: "Your appointment has been confirmed. You can view the details in your appointments list.",
      entityType: "appointment",
      entityId: id,
    });

    return { appointment: serializeAppointment(await fetchAppointment(client, id), { includeInternal: true }) };
  });
}

/**
 * Check a patient in, optionally recording the room they were sent to.
 *
 * `room` is optional: a front desk may check someone in before a room is free.
 * When supplied it is written in the same statement as the transition, so the
 * room and the status can never disagree.
 */
async function staffCheckIn(ctx) {
  const v = new Validator();
  const version = v.integer(ctx.body.version, "version", { min: 1, max: 1000000, label: "Version" });
  const room = v.text(ctx.body.room, "room", { max: 40, label: "Room" });
  v.done();

  return withTransaction(async (client) => {
    const id = assertUuid(ctx.params.id, "Appointment");
    await applyTransition(client, ctx, id, {
      allowedFrom: ["confirmed"], status: "checked_in", version, changeSource: "staff",
      changeReason: room ? `Patient checked in — ${room}` : "Patient checked in",
      patch: room ? { checked_in_at: new Date(), room } : { checked_in_at: new Date() },
    });
    return { appointment: serializeAppointment(await fetchAppointment(client, id), { includeInternal: true }) };
  });
}

// Both route families lock the appointment before its single encounter.
// A retry may repair an older split start without replaying either event.
async function lockEncounter(client, appointment) {
  const { rows: [encounter] } = await client.query(
    "SELECT * FROM consultations WHERE appointment_id = $1 FOR UPDATE", [appointment.id]
  );
  if (encounter && (encounter.patient_user_id !== appointment.patient_user_id ||
      encounter.doctor_user_id !== appointment.doctor_user_id)) {
    throw httpError(409, "visit_conflict", "The appointment and consultation do not match.");
  }
  return encounter;
}

async function moveEncounter(client, ctx, encounter, status) {
  const event = { in_progress: "started", completed: "completed", cancelled: "cancelled" }[status];
  const stamp = status === "in_progress" ? ", started_at = clock_timestamp()"
    : status === "completed" ? ", ended_at = clock_timestamp()" : "";
  const { rows } = await client.query(
    `UPDATE consultations SET status = $1${stamp} WHERE id = $2 RETURNING *`,
    [status, encounter.id]
  );
  await auditService.recordMutation(client, {
    actorUserId: ctx.actorId, eventType: "consultation." + event, eventCategory: "clinical_access",
    entityType: "consultation", entityId: encounter.id, patientUserId: encounter.patient_user_id,
    before: { status: encounter.status }, after: { status },
    metadata: { appointment_id: encounter.appointment_id }, context: ctx.context,
  });
  return rows[0];
}

async function closeUnusedEncounter(client, ctx, appointment) {
  const encounter = await lockEncounter(client, appointment);
  if (!encounter || encounter.status === "cancelled") return;
  if (encounter.status !== "scheduled" || encounter.started_at) {
    throw httpError(409, "visit_conflict", "A started consultation cannot be cancelled by changing the booking.");
  }
  await moveEncounter(client, ctx, encounter, "cancelled");
}

async function transitionVisit(ctx, status, { byConsultation = false } = {}) {
  const id = assertUuid(ctx.params.id, byConsultation ? "Consultation" : "Appointment");
  const v = new Validator();
  const version = v.integer(ctx.body?.version, "version", { min: 1, max: 1000000, label: "Version" });
  v.done();
  const starting = status === "in_progress";
  return withTransaction(async (client) => {
    let appointmentId = id;
    if (byConsultation) {
      // Resolve the parent without taking the child lock out of order.
      const { rows: [row] } = await client.query("SELECT * FROM consultations WHERE id = $1", [id]);
      if (!row) throw httpError(404, "not_found", "Consultation not found.");
      await assertVisitTransition(ctx, row, "consultation");
      appointmentId = row.appointment_id;
    }

    const current = await lockAppointment(client, appointmentId);
    await assertVisitTransition(ctx, current, "appointment");
    if (version !== null && version !== Number(current.version)) {
      throw httpError(409, "version_conflict", "This appointment was changed by someone else. Reload and try again.");
    }
    const allowed = starting ? ["checked_in", "waiting"] : ["in_progress"];
    if (current.status !== status && !allowed.includes(current.status)) {
      throw httpError(409, "invalid_appointment_transition", "This visit cannot advance from its current status.");
    }

    let encounter = await lockEncounter(client, current);
    if (!encounter && starting && !byConsultation) {
      await ensureConsultation(client, current);
      encounter = await lockEncounter(client, current);
    }
    if (!encounter || (byConsultation && encounter.id !== id) || encounter.status === "cancelled" ||
        (starting && encounter.status === "completed") || (!starting && encounter.status === "scheduled")) {
      throw httpError(409, "visit_conflict", "Refresh the visit and resolve its consultation status before continuing.");
    }
    if (ctx.user.roles.includes("doctor")) {
      await assertVisitTransition(ctx, encounter, "consultation");
    }
    if (current.status !== status) {
      await applyTransition(client, ctx, appointmentId, {
        allowedFrom: allowed, status, version,
        changeReason: starting ? "Consultation started" : "Consultation completed",
        patch: starting ? {} : { completed_at: new Date() },
      });
    }
    if (encounter.status !== status) {
      encounter = await moveEncounter(client, ctx, encounter, status);
    }
    if (byConsultation) return encounter;
    return { appointment: serializeAppointment(await fetchAppointment(client, appointmentId), {
      includeInternal: !ctx.user.roles.includes("doctor"),
    }) };
  });
}

function staffStart(ctx) {
  return transitionVisit(ctx, "in_progress");
}

function staffComplete(ctx) {
  return transitionVisit(ctx, "completed");
}

async function staffNoShow(ctx) {
  const v = new Validator();
  const version = v.integer(ctx.body.version, "version", { min: 1, max: 1000000, label: "Version" });
  v.done();
  return withTransaction(async (client) => {
    const id = assertUuid(ctx.params.id, "Appointment");
    await applyTransition(client, ctx, id, {
      // 'waiting' added by migration 020: a patient who leaves the waiting area
      // without being seen did not attend.
      allowedFrom: ["confirmed", "checked_in", "waiting"], status: "no_show", version,
      changeSource: "staff", changeReason: "Patient did not attend",
    });
    return { appointment: serializeAppointment(await fetchAppointment(client, id), { includeInternal: true }) };
  });
}

async function staffNotes(ctx) {
  const { body, params } = ctx;
  const id = assertUuid(params.id, "Appointment");
  const v = new Validator();
  const notes = v.text(body.internal_notes, "internal_notes", { max: 4000, label: "Internal notes" });
  const version = v.integer(body.version, "version", { min: 1, max: 1000000, label: "Version" });
  v.done();
  if (version === null) throw httpError(400, "validation_error", "version is required.");

  return withTransaction(async (client) => {
    const current = await lockAppointment(client, id);
    const updated = await client.query(
      `UPDATE appointments
          SET internal_notes = $1, version = version + 1
        WHERE id = $2 AND version = $3 RETURNING *`,
      [notes, id, version]
    );
    if (updated.rowCount === 0) throw httpError(409, "version_conflict", "This appointment was changed by someone else.");
    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "appointment.notes_updated",
      eventCategory: "appointment",
      entityType: "appointment",
      entityId: id,
      patientUserId: current.patient_user_id,
      metadata: { updated: true },
      context: ctx.context,
    });
    return { appointment: serializeAppointment(await fetchAppointment(client, id), { includeInternal: true }) };
  });
}

module.exports = {
  CANCEL_REASONS,
  APPOINTMENT_SELECT,
  DEFAULT_TIMEZONE,
  BLOCKING_STATUSES,
  PATIENT_TABS,
  tabStatuses,
  resolveStaffTimezone,
  generateSlots,
  assertSlotFree,
  lockDoctorSchedule,
  assertNoSchedulingConflict,
  blockingIntervals,
  doctorContext,
  fetchAppointment,
  lockAppointment,
  notify,
  notifyStaff,
  ensureCareRelationship,
  ensureConsultation,
  markFollowUpScheduled,
  recordCreation,
  applyTransition,
  getSlots,
  listPatientAppointments,
  getPatientAppointment,
  getAppointmentTimeline,
  createAppointment,
  rescheduleAppointment,
  cancelAppointment,
  listDoctorAppointments,
  listStaffAppointments,
  getStaffAppointment,
  staffSchedule,
  staffConfirm,
  staffCheckIn,
  staffStart,
  transitionVisit,
  staffComplete,
  staffNoShow,
  staffNotes,
  assertAppointmentAccess,
  mapDbError,
  iso,
  dateOnly,
};
