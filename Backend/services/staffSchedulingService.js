/**
 * Receptionist scheduling operations.
 *
 * A COMPOSING service, not a fork. schedulingService.js is already ~1,050 lines
 * and owns the primitives (assertSlotFree, applyTransition, fetchAppointment,
 * ensureCareRelationship, ensureConsultation, notify, markFollowUpScheduled);
 * this file composes them into staff-facing workflows so the shared primitives
 * keep exactly one owner and the two can never drift.
 *
 * Why staff bookings are created 'confirmed': the receptionist IS the
 * confirming authority, so a second confirmation step would be theatre.
 * Patient self-service requests still land as 'requested' and still require
 * staff confirmation — that flow is unchanged.
 */
const pool = require("../config/db");
const { httpError } = require("../utils/httpError");
const { Validator } = require("../utils/validators");
const { withTransaction, assertUuid, iso } = require("../utils/dbHelpers");
const auditService = require("./auditService");
const schedulingService = require("./schedulingService");
const { VISIT_TYPES, serializeAppointment } = require("../utils/patientSerializers");
const { queryBookableDoctors, availabilityFor, doctorFiltersFromQuery } = require("./doctorDirectory");
const { serializeDoctor } = require("../utils/patientSerializers");

const {
  CANCEL_REASONS,
  APPOINTMENT_SELECT,
  assertSlotFree,
  doctorContext,
  fetchAppointment,
  lockAppointment,
  applyTransition,
  notify,
  ensureCareRelationship,
  ensureConsultation,
} = schedulingService;

/** Reschedule is allowed from any pre-consultation state. */
const RESCHEDULE_ALLOWED_FROM = ["requested", "pending_confirmation", "confirmed", "checked_in"];

/**
 * Cancel is deliberately NOT allowed from checked_in / waiting / in_progress.
 * A patient who is already in the building is a no-show or a completed visit,
 * never a cancellation (plan §18.1, confirmed decision).
 */
const CANCEL_ALLOWED_FROM = ["requested", "pending_confirmation", "confirmed"];

function serializeStaff(row) {
  return serializeAppointment(row, { includeInternal: true, includePatient: true });
}

/** Confirm the target really holds the patient role before booking for them. */
async function assertPatientRole(client, patientId) {
  const { rows } = await client.query(
    `SELECT u.id, u.status FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN roles r       ON r.id = ur.role_id AND r.name = 'patient'
      WHERE u.id = $1`,
    [patientId]
  );
  if (rows.length === 0) throw httpError(404, "not_found", "Patient not found.");
  return rows[0];
}

/**
 * Staff books an appointment for a patient.
 *
 * One transaction: validate patient + doctor → assertSlotFree → insert as
 * 'confirmed' with confirmed_at/confirmed_by_user_id → care relationship →
 * consultation → audit (created + first transition) → notify the patient.
 */
async function createAppointment(ctx) {
  const { body, actorId, context } = ctx;
  const v = new Validator();
  const patientId = v.uuid(body.patient_id, "patient_id", { required: true });
  const doctorId = v.uuid(body.doctor_id, "doctor_id", { required: true });
  const locationId = v.uuid(body.clinic_location_id, "clinic_location_id");
  const consultationType = v.oneOf(body.consultation_type, "consultation_type", ["in_person", "online"], {
    required: true,
    label: "Consultation type",
  });
  const visitType = v.oneOf(body.visit_type, "visit_type", VISIT_TYPES, {
    required: false,
    label: "Visit type",
  }) || "consultation";
  const start = v.datetime(body.scheduled_start_at, "scheduled_start_at", { required: true });
  const end = v.datetime(body.scheduled_end_at, "scheduled_end_at", { required: true });
  const reason = v.text(body.reason, "reason", { max: 500, label: "Reason" });
  const room = v.text(body.room, "room", { max: 40, label: "Room" });
  v.done();

  if (new Date(end) <= new Date(start)) {
    throw httpError(400, "validation_error", "The end time must be after the start time.");
  }

  return withTransaction(async (client) => {
    await assertPatientRole(client, patientId);

    const doctor = await doctorContext(client, doctorId);
    if (doctor.status !== "active" || doctor.verification_status !== "verified") {
      throw httpError(409, "dependency_conflict", "The selected doctor is not available for booking.");
    }
    if (!doctor.specialty_id) {
      throw httpError(409, "dependency_conflict", "The selected doctor has no specialty configured.");
    }

    const specialty = await client.query(
      `SELECT id FROM specialties WHERE id = $1 AND is_active`, [doctor.specialty_id]
    );
    if (specialty.rowCount === 0) {
      throw httpError(409, "dependency_conflict", "The doctor's specialty is no longer active.");
    }

    const resolvedLocationId = locationId || doctor.primary_location_id || null;
    if (resolvedLocationId) {
      const location = await client.query(
        `SELECT id FROM clinic_locations WHERE id = $1 AND is_active`, [resolvedLocationId]
      );
      if (location.rowCount === 0) {
        throw httpError(409, "dependency_conflict", "The selected clinic location does not exist.");
      }
    }

    // Re-validated inside the transaction, so two receptionists booking the same
    // slot concurrently cannot both win.
    await assertSlotFree(client, { doctorId, startAt: start, endAt: end, consultationType });

    const inserted = await client.query(
      `INSERT INTO appointments
         (patient_user_id, doctor_user_id, specialty_id, clinic_location_id,
          consultation_type, visit_type, status, room,
          requested_start_at, requested_end_at, scheduled_start_at, scheduled_end_at,
          reason, booked_by_user_id, confirmed_by_user_id, confirmed_at, version)
       VALUES ($1,$2,$3,$4,$5,$6,'confirmed',$7,$8,$9,$8,$9,$10,$11,$11, now(), 1)
       RETURNING id`,
      [
        patientId, doctorId, doctor.specialty_id, resolvedLocationId,
        consultationType, visitType, room, start, end, reason, actorId,
      ]
    );
    const id = inserted.rows[0].id;

    await ensureCareRelationship(client, {
      patientUserId: patientId, doctorUserId: doctorId, appointmentId: id, grantedBy: actorId,
    });
    await ensureConsultation(client, {
      id, patient_user_id: patientId, doctor_user_id: doctorId,
    });

    await auditService.recordMutation(client, {
      actorUserId: actorId,
      eventType: "appointment.created",
      eventCategory: "appointment",
      entityType: "appointment",
      entityId: id,
      patientUserId: patientId,
      after: { status: "confirmed", version: 1, visit_type: visitType },
      metadata: { change_source: "staff" },
      context,
    });
    await auditService.recordAppointmentTransition(client, {
      actorUserId: actorId,
      appointmentId: id,
      patientUserId: patientId,
      fromStatus: null,
      toStatus: "confirmed",
      changeSource: "staff",
      changeReason: "Booked by staff at the front desk",
      ip: context?.ip,
      userAgent: context?.userAgent,
    });

    await notify(client, patientId, {
      category: "appointment",
      title: "Appointment booked",
      body: "The front desk booked an appointment for you. You can view the details in your appointments list.",
      entityType: "appointment",
      entityId: id,
    });

    return { appointment: serializeStaff(await fetchAppointment(client, id)) };
  });
}

/**
 * Move a checked-in patient into the waiting area.
 *
 * 'waiting' is a live visit and still occupies its slot — BLOCKING_STATUSES is
 * unchanged — so this is a pure status transition with a timestamp.
 */
async function waitAppointment(ctx) {
  const { params, body, actorId, context } = ctx;
  const id = assertUuid(params.id, "Appointment");
  const v = new Validator();
  const version = v.integer(body.version, "version", { min: 1, max: 1000000, label: "Version" });
  v.done();

  return withTransaction(async (client) => {
    await applyTransition(client, ctx, id, {
      allowedFrom: ["checked_in"],
      status: "waiting",
      version,
      changeSource: "staff",
      changeReason: "Patient moved to the waiting area",
      patch: { waiting_at: new Date() },
    });
    return { appointment: serializeStaff(await fetchAppointment(client, id)) };
  });
}

/**
 * Staff reschedule.
 *
 * Mirrors the patient implementation's semantics so the audit chain stays
 * consistent: the current row becomes 'rescheduled' (history preserved) and a
 * NEW row is inserted, linked by rescheduled_from_appointment_id, already
 * confirmed because staff are the confirming authority.
 */
async function rescheduleAppointment(ctx) {
  const { body, params, actorId, context } = ctx;
  const id = assertUuid(params.id, "Appointment");
  const v = new Validator();
  const version = v.integer(body.version, "version", { min: 1, max: 1000000, label: "Version" });
  const start = v.datetime(body.scheduled_start_at, "scheduled_start_at", { required: true });
  const end = v.datetime(body.scheduled_end_at, "scheduled_end_at", { required: true });
  const reason = v.text(body.reason, "reason", { max: 500, label: "Reason" });
  const room = v.text(body.room, "room", { max: 40, label: "Room" });
  v.done();

  if (version === null) throw httpError(400, "validation_error", "version is required for a reschedule.");
  if (new Date(end) <= new Date(start)) {
    throw httpError(400, "validation_error", "The end time must be after the start time.");
  }

  return withTransaction(async (client) => {
    const current = await lockAppointment(client, id);
    if (!RESCHEDULE_ALLOWED_FROM.includes(current.status)) {
      throw httpError(409, "invalid_appointment_transition", "This appointment can no longer be rescheduled.");
    }
    if (Number(version) !== Number(current.version)) {
      throw httpError(409, "version_conflict", "This appointment was changed by someone else. Reload and try again.");
    }

    await assertSlotFree(client, {
      doctorId: current.doctor_user_id,
      startAt: start,
      endAt: end,
      consultationType: current.consultation_type,
      excludeAppointmentId: id,
    });

    const updated = await client.query(
      `UPDATE appointments SET status = 'rescheduled', version = version + 1
        WHERE id = $1 AND version = $2 RETURNING *`,
      [id, version]
    );
    if (updated.rowCount === 0) {
      throw httpError(409, "version_conflict", "This appointment was changed by someone else.");
    }
    await auditService.recordAppointmentTransition(client, {
      actorUserId: actorId,
      appointmentId: id,
      patientUserId: current.patient_user_id,
      fromStatus: current.status,
      toStatus: "rescheduled",
      changeSource: "staff",
      changeReason: reason || "Rescheduled by staff",
      ip: context?.ip,
      userAgent: context?.userAgent,
    });

    const inserted = await client.query(
      `INSERT INTO appointments
         (patient_user_id, doctor_user_id, specialty_id, clinic_location_id,
          consultation_type, visit_type, status, room,
          requested_start_at, requested_end_at, scheduled_start_at, scheduled_end_at,
          reason, patient_notes, booked_by_user_id, confirmed_by_user_id, confirmed_at,
          rescheduled_from_appointment_id, version)
       VALUES ($1,$2,$3,$4,$5,$6,'confirmed',$7,$8,$9,$8,$9,$10,$11,$12,$12, now(), $13, 1)
       RETURNING id`,
      [
        current.patient_user_id, current.doctor_user_id, current.specialty_id,
        current.clinic_location_id, current.consultation_type,
        current.visit_type || "consultation",
        room || current.room || null,
        start, end,
        reason || current.reason, current.patient_notes, actorId, id,
      ]
    );
    const newId = inserted.rows[0].id;

    await ensureCareRelationship(client, {
      patientUserId: current.patient_user_id,
      doctorUserId: current.doctor_user_id,
      appointmentId: newId,
      grantedBy: actorId,
    });
    await ensureConsultation(client, {
      id: newId,
      patient_user_id: current.patient_user_id,
      doctor_user_id: current.doctor_user_id,
    });

    await auditService.recordMutation(client, {
      actorUserId: actorId,
      eventType: "appointment.created",
      eventCategory: "appointment",
      entityType: "appointment",
      entityId: newId,
      patientUserId: current.patient_user_id,
      after: { status: "confirmed", version: 1, rescheduled_from: id },
      metadata: { change_source: "staff", reschedule: true },
      context,
    });
    await auditService.recordAppointmentTransition(client, {
      actorUserId: actorId,
      appointmentId: newId,
      patientUserId: current.patient_user_id,
      fromStatus: null,
      toStatus: "confirmed",
      changeSource: "staff",
      changeReason: reason || "Replacement appointment created by staff",
      ip: context?.ip,
      userAgent: context?.userAgent,
    });

    await notify(client, current.patient_user_id, {
      category: "appointment",
      title: "Appointment rescheduled",
      body: "The front desk moved your appointment to a new time. You can view the details in your appointments list.",
      entityType: "appointment",
      entityId: newId,
    });

    return {
      appointment: serializeStaff(await fetchAppointment(client, newId)),
      supersededAppointmentId: id,
    };
  });
}

/**
 * Staff cancel.
 *
 * Requires a version and a reason from the shared CANCEL_REASONS allowlist so
 * the staff and patient cancellation vocabularies cannot diverge.
 */
async function cancelAppointment(ctx) {
  const { body, params, actorId, context } = ctx;
  const id = assertUuid(params.id, "Appointment");
  const v = new Validator();
  const version = v.integer(body.version, "version", { min: 1, max: 1000000, label: "Version" });
  const cancellationReason = v.oneOf(body.cancellation_reason, "cancellation_reason", CANCEL_REASONS, {
    required: true,
    label: "Cancellation reason",
  });
  const notes = v.text(body.notes, "notes", { max: 500, label: "Notes" });
  v.done();

  if (version === null) throw httpError(400, "validation_error", "version is required to cancel an appointment.");

  return withTransaction(async (client) => {
    const current = await lockAppointment(client, id);
    if (!CANCEL_ALLOWED_FROM.includes(current.status)) {
      throw httpError(
        409,
        "invalid_appointment_transition",
        current.status === "checked_in" || current.status === "waiting" || current.status === "in_progress"
          ? "The patient is already in the building. Mark the visit as a no-show or complete it instead of cancelling."
          : "This appointment can no longer be cancelled."
      );
    }

    await applyTransition(client, ctx, id, {
      allowedFrom: CANCEL_ALLOWED_FROM,
      status: "cancelled",
      version,
      changeSource: "staff",
      changeReason: notes ? `${cancellationReason}: ${notes}` : cancellationReason,
      patch: {
        cancelled_at: new Date(),
        cancelled_by_user_id: actorId,
        cancellation_reason: cancellationReason,
      },
    });

    await notify(client, current.patient_user_id, {
      category: "appointment",
      title: "Appointment cancelled",
      body: "The front desk cancelled your appointment. Contact the clinic if this is unexpected.",
      entityType: "appointment",
      entityId: id,
    });

    return { appointment: serializeStaff(await fetchAppointment(client, id)) };
  });
}

/* --------------------------------- notes ---------------------------------- */

/** Note list for one appointment, newest first, with the author's display name. */
async function listNotes({ params }) {
  const id = assertUuid(params.id, "Appointment");
  const exists = await pool.query(`SELECT 1 FROM appointments WHERE id = $1`, [id]);
  if (exists.rowCount === 0) throw httpError(404, "not_found", "Appointment not found.");

  const { rows } = await pool.query(
    `SELECT n.id, n.appointment_id, n.author_user_id, n.body, n.created_at,
            u.full_name AS author_name
       FROM appointment_notes n
       JOIN users u ON u.id = n.author_user_id
      WHERE n.appointment_id = $1
      ORDER BY n.created_at DESC`,
    [id]
  );

  return {
    notes: rows.map((row) => ({
      id: row.id,
      appointmentId: row.appointment_id,
      authorId: row.author_user_id,
      authorName: row.author_name,
      body: row.body,
      createdAt: iso(row.created_at),
    })),
  };
}

/**
 * Append a front-desk note.
 *
 * Append-only by design and enforced by trg_appointment_notes_append_only:
 * a note that can be silently rewritten is not an operational record.
 */
async function createNote(ctx) {
  const { body, params, actorId, context } = ctx;
  const id = assertUuid(params.id, "Appointment");
  const v = new Validator();
  const noteBody = v.text(body.body, "body", { required: true, min: 3, max: 2000, label: "Note" });
  v.done();

  return withTransaction(async (client) => {
    const current = await client.query(
      `SELECT id, patient_user_id FROM appointments WHERE id = $1 FOR UPDATE`, [id]
    );
    if (current.rowCount === 0) throw httpError(404, "not_found", "Appointment not found.");

    const inserted = await client.query(
      `INSERT INTO appointment_notes (appointment_id, author_user_id, body)
       VALUES ($1, $2, $3)
       RETURNING id, appointment_id, author_user_id, body, created_at`,
      [id, actorId, noteBody]
    );

    await auditService.recordMutation(client, {
      actorUserId: actorId,
      eventType: "appointment.note_added",
      eventCategory: "appointment",
      entityType: "appointment",
      entityId: id,
      patientUserId: current.rows[0].patient_user_id,
      // The note body is deliberately NOT copied into the audit row: operational
      // text belongs in appointment_notes, and audit rows are not a document store.
      metadata: { note_id: inserted.rows[0].id },
      context,
    });

    const author = await client.query(`SELECT full_name FROM users WHERE id = $1`, [actorId]);
    const row = inserted.rows[0];
    return {
      note: {
        id: row.id,
        appointmentId: row.appointment_id,
        authorId: row.author_user_id,
        authorName: author.rows[0]?.full_name || null,
        body: row.body,
        createdAt: iso(row.created_at),
      },
    };
  });
}

/** Bookable doctors for the booking wizard — the shared patient-side query. */
async function listDoctors({ query }) {
  const rows = await queryBookableDoctors(pool, doctorFiltersFromQuery(query));
  const availability = await availabilityFor(pool, rows.map((row) => row.id));
  return {
    doctors: rows.map((row) => serializeDoctor(row, availability.get(row.id) || [])),
    total: rows.length,
  };
}

module.exports = {
  createAppointment,
  waitAppointment,
  rescheduleAppointment,
  cancelAppointment,
  listNotes,
  createNote,
  listDoctors,
  RESCHEDULE_ALLOWED_FROM,
  CANCEL_ALLOWED_FROM,
  APPOINTMENT_SELECT,
};
