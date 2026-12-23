/**
 * Follow-up recommendations and Agent 3 slot proposals (Phase 7).
 *
 * A recommendation is NOT a proposed slot, and a proposed slot is NOT a booking.
 * Only `appointments` with status='confirmed' created by staff booking counts.
 */
const pool = require("../config/db");
const auditService = require("./auditService");
const accessService = require("./accessService");
const { Validator } = require("../utils/validators");
const { httpError } = require("../utils/httpError");
const { assertUuid, iso, withTransaction } = require("../utils/dbHelpers");
const { serializeFollowUp, serializeAppointmentProposal } = require("../utils/clinicalSerializers");
const { assertSlotFree, ensureCareRelationship, ensureConsultation, markFollowUpScheduled, fetchAppointment, notifyStaff } = require("./schedulingService");
const { serializeAppointment } = require("../utils/patientSerializers");

async function loadFollowUp(executor, ctx, id, { forUpdate = false } = {}) {
  const { rows } = await executor.query(
    `SELECT * FROM follow_ups WHERE id = $1${forUpdate ? " FOR UPDATE" : ""}`,
    [id]
  );
  if (rows.length === 0) throw httpError(404, "not_found", "Follow-up not found.");
  const followUp = rows[0];
  await accessService.assertCareAccess(executor, ctx, followUp.patient_user_id);
  return followUp;
}

async function listDoctorFollowUps(ctx) {
  const patientId = assertUuid(ctx.params.id, "Patient");
  await accessService.assertCareAccess(pool, ctx, patientId);
  const { rows } = await pool.query(
    `SELECT * FROM follow_ups
      WHERE patient_user_id = $1 AND ($2::text IS NULL OR status = $2)
      ORDER BY created_at DESC`,
    [patientId, ctx.query.status || null]
  );
  return { followUps: rows.map(serializeFollowUp) };
}

async function changeFollowUpStatus(ctx, { from, to, eventType }) {
  const id = assertUuid(ctx.params.id, "Follow-up");
  const v = new Validator();
  const note = v.text(ctx.body.note, "note", { max: 500, label: "Note" });
  v.done();

  return withTransaction(async (client) => {
    const followUp = await loadFollowUp(client, ctx, id, { forUpdate: true });
    if (followUp.status !== from) {
      throw httpError(409, "invalid_status_transition", `Only a ${from} recommendation can move to ${to}.`);
    }
    const { rows } = await client.query(
      `UPDATE follow_ups SET status = $1, updated_at = now() WHERE id = $2 RETURNING *`,
      [to, id]
    );
    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType,
      eventCategory: "approval",
      entityType: "follow_up",
      entityId: id,
      patientUserId: followUp.patient_user_id,
      before: { status: from },
      after: { status: to },
      metadata: { note: note || null },
      context: ctx.context,
    });
    return { followUp: serializeFollowUp(rows[0]) };
  });
}

function acceptFollowUp(ctx) {
  return changeFollowUpStatus(ctx, { from: "recommended", to: "accepted", eventType: "follow_up.accepted" });
}

function declineFollowUp(ctx) {
  return changeFollowUpStatus(ctx, { from: "recommended", to: "declined", eventType: "follow_up.declined" });
}

async function createProposals(ctx) {
  const id = assertUuid(ctx.params.id, "Follow-up");
  const v = new Validator();
  const slots = v.array(ctx.body.slots, "slots", { required: true, max: 20 });
  v.done();

  return withTransaction(async (client) => {
    const followUp = await loadFollowUp(client, ctx, id, { forUpdate: true });
    if (!["recommended", "accepted", "scheduling"].includes(followUp.status)) {
      throw httpError(409, "invalid_status_transition", "Proposals cannot be created for this follow-up status.");
    }

    const proposalIds = [];
    for (const slot of slots) {
      if (!slot || typeof slot !== "object" || Array.isArray(slot)) {
        throw httpError(400, "validation_error", "Each slot must be a JSON object.");
      }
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
        doctorId: followUp.doctor_user_id,
        startAt: start,
        endAt: end,
        consultationType,
      });

      const { rows } = await client.query(
        `INSERT INTO appointment_proposals
           (patient_user_id, doctor_user_id, follow_up_id, clinic_location_id,
            consultation_type, proposed_start_at, proposed_end_at, status,
            created_by_user_id, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'proposed', $8, $9)
         RETURNING id`,
        [
          followUp.patient_user_id, followUp.doctor_user_id, id, locationId,
          consultationType, start, end, ctx.actorId, expiresAt,
        ]
      );
      proposalIds.push(rows[0].id);
    }

    await client.query(
      `UPDATE follow_ups SET status = 'scheduling', updated_at = now() WHERE id = $1`,
      [id]
    );
    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "proposal.created",
      eventCategory: "appointment",
      entityType: "follow_up",
      entityId: id,
      patientUserId: followUp.patient_user_id,
      after: { proposal_count: proposalIds.length, status: "scheduling" },
      metadata: { proposal_ids: proposalIds },
      context: ctx.context,
    });

    // A proposal is only useful if the patient knows it exists. Without this
    // notification the patient had to poll GET /api/patient/follow-ups.
    await client.query(
      `INSERT INTO notifications
         (recipient_user_id, category, channel, title, body,
          related_entity_type, related_entity_id, status)
       VALUES ($1, 'appointment', 'in_app', $2, $3, 'follow_up', $4, 'sent')`,
      [
        followUp.patient_user_id,
        "Follow-up slots proposed",
        `Your doctor proposed ${proposalIds.length} follow-up appointment slot${proposalIds.length === 1 ? "" : "s"}. Review and choose one in Follow-ups.`,
        id,
      ]
    );

    return { proposalIds, followUpId: id };
  });
}

async function listPatientFollowUps({ actorId }) {
  const [followUps, proposals] = await Promise.all([
    pool.query(
      `SELECT * FROM follow_ups WHERE patient_user_id = $1 ORDER BY created_at DESC`,
      [actorId]
    ),
    pool.query(
      `SELECT ap.*, COALESCE(cl.timezone, 'Africa/Cairo') AS timezone,
        CASE WHEN ap.status IN ('proposed','selected') AND (ap.expires_at <= now() OR ap.proposed_start_at <= now()) THEN 'expired' ELSE ap.status END AS effective_status
        FROM appointment_proposals ap LEFT JOIN doctor_profiles dp ON dp.user_id=ap.doctor_user_id
        LEFT JOIN clinic_locations cl ON cl.id=COALESCE(ap.clinic_location_id,dp.primary_location_id)
        WHERE ap.patient_user_id = $1 AND ap.status IN ('proposed', 'selected', 'booked', 'expired', 'cancelled', 'declined')
        ORDER BY ap.proposed_start_at`,
      [actorId]
    ),
  ]);
  return {
    followUps: followUps.rows.map(serializeFollowUp),
    proposals: proposals.rows.map(serializeAppointmentProposal),
  };
}

async function assertOpenFollowUp(client, proposal) {
  if (!proposal.follow_up_id) return;
  const { rows } = await client.query("SELECT * FROM follow_ups WHERE id=$1 FOR UPDATE", [proposal.follow_up_id]);
  const followUp = rows[0];
  if (!followUp || followUp.patient_user_id !== proposal.patient_user_id || !["accepted", "scheduling"].includes(followUp.status)) {
    throw httpError(409, "follow_up_unavailable", "This follow-up is no longer available for booking.");
  }
  const existing = await client.query(`SELECT 1 FROM appointment_proposals WHERE follow_up_id=$1 AND id<>$2
    AND (status='booked' OR (status='selected' AND proposed_start_at > now() AND (expires_at IS NULL OR expires_at > now())))`, [followUp.id, proposal.id]);
  if (existing.rowCount) throw httpError(409, "follow_up_already_selected", "A time has already been selected for this follow-up.");
}

async function selectProposal(ctx) {
  const id = assertUuid(ctx.params.id, "Proposal");
  return withTransaction(async (client) => {
    const current = await client.query(
      `SELECT * FROM appointment_proposals WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (current.rowCount === 0 || current.rows[0].patient_user_id !== ctx.actorId) {
      throw httpError(404, "not_found", "Proposal not found.");
    }
    const proposal = current.rows[0];
    if (proposal.status === "booked") return { proposal: serializeAppointmentProposal(proposal) };
    if ((proposal.status === "proposed" || proposal.status === "selected") &&
        (new Date(proposal.proposed_start_at) <= new Date() || (proposal.expires_at && new Date(proposal.expires_at) <= new Date()))) {
      throw httpError(409, "proposal_expired", "This proposal has expired.");
    }
    if (proposal.status === "selected") return { proposal: serializeAppointmentProposal(proposal) };
    if (proposal.status !== "proposed") {
      throw httpError(409, "invalid_status_transition", "Only a proposed slot can be selected.");
    }
    await assertOpenFollowUp(client, proposal);
    await assertSlotFree(client, { doctorId: proposal.doctor_user_id, startAt: proposal.proposed_start_at,
      endAt: proposal.proposed_end_at, consultationType: proposal.consultation_type, excludeProposalId: proposal.id });
    const { rows } = await client.query(
      `UPDATE appointment_proposals SET status = 'selected', updated_at = now()
        WHERE id = $1 RETURNING *`,
      [id]
    );
    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "proposal.selected",
      eventCategory: "appointment",
      entityType: "appointment_proposal",
      entityId: id,
      patientUserId: proposal.patient_user_id,
      before: { status: "proposed" },
      after: { status: "selected" },
      metadata: { follow_up_id: proposal.follow_up_id },
      context: ctx.context,
    });

    // Selection is not a booking: staff still has to convert it. Tell the
    // front desk so the request does not sit unnoticed.
    await notifyStaff(client, {
      title: "Follow-up slot selected",
      body: "A patient selected a proposed follow-up slot. Book it to confirm the appointment.",
      entityId: id,
      entityType: "appointment_proposal",
    });

    return { proposal: serializeAppointmentProposal(rows[0]) };
  });
}

async function bookProposal(ctx) {
  const id = assertUuid(ctx.params.id, "Proposal");
  const v = new Validator();
  const notes = v.text(ctx.body.notes, "notes", { max: 500, label: "Notes" });
  v.done();

  return withTransaction(async (client) => {
    const current = await client.query(
      `SELECT * FROM appointment_proposals WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (current.rowCount === 0) throw httpError(404, "not_found", "Proposal not found.");
    const proposal = current.rows[0];
    if (proposal.status === "booked") return { proposal: serializeAppointmentProposal(proposal), appointment: serializeAppointment(await fetchAppointment(client, proposal.booked_appointment_id)) };
    if (proposal.status !== "selected") {
      throw httpError(409, "invalid_status_transition", "Only a selected proposal can be booked.");
    }
    if (proposal.expires_at && new Date(proposal.expires_at) <= new Date()) {
      throw httpError(409, "proposal_expired", "This proposal has expired.");
    }
    await assertOpenFollowUp(client, proposal);

    const doctor = await client.query(
      `SELECT specialty_id FROM doctor_profiles WHERE user_id = $1`,
      [proposal.doctor_user_id]
    );
    if (doctor.rowCount === 0) {
      throw httpError(409, "dependency_conflict", "The proposed doctor has no specialty configured.");
    }

    // Booking re-checks the exact slot; the proposal itself is excluded so it
    // does not block its own conversion into an appointment.
    await assertSlotFree(client, {
      doctorId: proposal.doctor_user_id,
      startAt: proposal.proposed_start_at,
      endAt: proposal.proposed_end_at,
      consultationType: proposal.consultation_type,
      excludeProposalId: id,
    });

    const inserted = await client.query(
      `INSERT INTO appointments
         (patient_user_id, doctor_user_id, specialty_id, clinic_location_id,
          consultation_type, status, requested_start_at, requested_end_at,
          scheduled_start_at, scheduled_end_at, confirmed_at, confirmed_by_user_id,
          booked_by_user_id, version)
       VALUES ($1, $2, $3, $4, $5, 'confirmed', $6, $7, $6, $7, now(), $8, $8, 1)
       RETURNING id`,
      [
        proposal.patient_user_id, proposal.doctor_user_id, doctor.rows[0].specialty_id,
        proposal.clinic_location_id, proposal.consultation_type,
        proposal.proposed_start_at, proposal.proposed_end_at, ctx.actorId,
      ]
    );
    const appointmentId = inserted.rows[0].id;

    const { rows } = await client.query(
      `UPDATE appointment_proposals
          SET status = 'booked', booked_appointment_id = $1, updated_at = now()
        WHERE id = $2 RETURNING *`,
      [appointmentId, id]
    );

    await ensureCareRelationship(client, {
      patientUserId: proposal.patient_user_id,
      doctorUserId: proposal.doctor_user_id,
      appointmentId,
      grantedBy: ctx.actorId,
    });

    const appointmentRow = await fetchAppointment(client, appointmentId);
    await ensureConsultation(client, appointmentRow);
    await markFollowUpScheduled(client, appointmentId);

    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "appointment.created",
      eventCategory: "appointment",
      entityType: "appointment",
      entityId: appointmentId,
      patientUserId: proposal.patient_user_id,
      after: { status: "confirmed", version: 1, source: "appointment_proposal" },
      metadata: { proposal_id: id },
      context: ctx.context,
    });
    await auditService.recordAppointmentTransition(client, {
      actorUserId: ctx.actorId,
      appointmentId,
      patientUserId: proposal.patient_user_id,
      fromStatus: null,
      toStatus: "confirmed",
      changeSource: "staff",
      changeReason: notes || "Staff booked a selected proposal",
      ip: ctx.context?.ip,
      userAgent: ctx.context?.userAgent,
    });
    await client.query(
      `INSERT INTO notifications
         (recipient_user_id, category, channel, title, body,
          related_entity_type, related_entity_id, status)
       VALUES ($1, 'appointment', 'in_app', $2, $3, 'appointment', $4, 'sent')`,
      [proposal.patient_user_id, "Appointment booked", "Your selected follow-up slot has been confirmed.", appointmentId]
    );

    return {
      proposal: serializeAppointmentProposal(rows[0]),
      appointment: serializeAppointment(appointmentRow),
    };
  });
}

module.exports = {
  listDoctorFollowUps,
  acceptFollowUp,
  declineFollowUp,
  createProposals,
  listPatientFollowUps,
  selectProposal,
  bookProposal,
  iso,
};
