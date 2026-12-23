/**
 * Doctor overview aggregate — GET /api/doctor/dashboard.
 *
 * The overview page needs today's schedule, four counters, a status split,
 * pending tasks and a short recent-patient list. Serving that as one payload
 * keeps the page to a single round trip and guarantees every panel is computed
 * from the same instant.
 *
 * Scope notes:
 *   - Only this doctor's own rows are read; there is no cross-doctor query.
 *   - Counters are derived from persisted state. Nothing is seeded or padded.
 *   - Patient identity is limited to what the schedule needs to render a row
 *     (name, age, gender, display reference). Clinical detail stays behind
 *     /patients/:id/record, which writes a clinical-access audit event.
 */

const pool = require("../config/db");
const access = require("./accessService");
const { httpError } = require("../utils/httpError");
const { iso, localDateIn, dayWindow } = require("../utils/dbHelpers");
const {
  LIVE_STATUSES,
  toDoctorAppointmentStatus,
  patientReference,
  ageFromDateOfBirth,
  clockInZone,
  minutesBetween,
  statusSplit,
} = require("../utils/doctorWorkspace");

const PENDING_REPORT_STATUSES = ["draft", "in_review"];
const OPEN_FOLLOW_UP_STATUSES = ["recommended", "accepted", "scheduling", "scheduled"];
const CLOSED_APPOINTMENT_STATUSES = ["cancelled", "no_show"];
const FOLLOW_UP_WINDOW_DAYS = 7;

async function getDoctorContext(doctorId) {
  const { rows } = await pool.query(
    `SELECT u.id, u.full_name, u.status,
            s.name AS specialty,
            d.name AS department,
            cl.name AS location,
            cl.timezone
       FROM users u
       JOIN doctor_profiles dp ON dp.user_id = u.id
       LEFT JOIN specialties s      ON s.id = dp.specialty_id
       LEFT JOIN departments d      ON d.id = dp.department_id
       LEFT JOIN clinic_locations cl ON cl.id = dp.primary_location_id
      WHERE u.id = $1`,
    [doctorId]
  );
  if (rows.length === 0) throw httpError(404, "not_found", "Doctor profile not found.");
  return rows[0];
}

function serializeTodayAppointment(row, timeZone) {
  const start = row.scheduled_start_at || row.requested_start_at;
  const end = row.scheduled_end_at || row.requested_end_at;
  return {
    id: row.id,
    reference: `MDR-${String(row.id).replace(/-/g, "").slice(0, 8).toUpperCase()}`,
    patientId: row.patient_user_id,
    patientName: row.patient_full_name,
    patientReference: patientReference(row.patient_user_id),
    age: ageFromDateOfBirth(row.date_of_birth),
    gender: row.gender || null,
    time: clockInZone(start, timeZone),
    startsAt: iso(start),
    endsAt: iso(end),
    durationMinutes: minutesBetween(start, end),
    reason: row.reason || null,
    location: row.location_name || null,
    status: toDoctorAppointmentStatus(row.status),
    rawStatus: row.status,
    consultationId: row.consultation_id || null,
    // Additive: real check-in timestamps so the queue can show how long the
    // patient has actually been waiting instead of guessing from the slot time.
    checkedInAt: iso(row.checked_in_at),
    waitingAt: iso(row.waiting_at),
  };
}

async function getDashboard({ actorId, user }) {
  const doctor = await getDoctorContext(actorId);
  const timezone = doctor.timezone || "Africa/Cairo";
  const now = new Date();
  const today = localDateIn(timezone, now);
  const window = dayWindow(today, timezone);

  const [appointments, pendingReports, followUps, recentPatients, clinicalTasks] = await Promise.all([
    pool.query(
      `SELECT a.id, a.patient_user_id, a.status, a.reason,
              a.scheduled_start_at, a.scheduled_end_at,
              a.requested_start_at, a.requested_end_at,
              a.checked_in_at, a.waiting_at,
              p.full_name AS patient_full_name,
              pr.date_of_birth, pr.gender,
              cl.name AS location_name,
              c.id AS consultation_id
         FROM appointments a
         JOIN users p ON p.id = a.patient_user_id
         LEFT JOIN patient_profiles pr  ON pr.user_id = a.patient_user_id
         LEFT JOIN clinic_locations cl  ON cl.id = a.clinic_location_id
         LEFT JOIN LATERAL (
           SELECT id FROM consultations
            WHERE appointment_id = a.id AND status <> 'cancelled'
              AND patient_user_id = a.patient_user_id AND doctor_user_id = a.doctor_user_id
              AND $5::boolean
            ORDER BY created_at DESC
            LIMIT 1
         ) c ON true
        WHERE a.doctor_user_id = $1 AND $4::boolean AND a.status <> 'rescheduled'
          AND COALESCE(a.scheduled_start_at, a.requested_start_at) >= $2
          AND COALESCE(a.scheduled_start_at, a.requested_start_at) <  $3
        ORDER BY COALESCE(a.scheduled_start_at, a.requested_start_at) ASC`,
      [actorId, window.start, window.end, user?.permissions?.includes("appointments.view_own"),
        user?.permissions?.includes("consultations.view_authorized")]
    ),
    pool.query(
      `SELECT count(*)::int AS total
         FROM medical_reports
        WHERE doctor_user_id = $1 AND status = ANY($2::varchar[])
          AND report_type IN ('report_1_patient_summary', 'report_2_structured_profile')`,
      [actorId, PENDING_REPORT_STATUSES]
    ),
    pool.query(
      `SELECT count(*)::int AS total
         FROM follow_ups
        WHERE doctor_user_id = $1
          AND status = ANY($2::varchar[])
          AND due_on IS NOT NULL
          AND due_on <= ($3::date + ($4 || ' days')::interval)`,
      [actorId, OPEN_FOLLOW_UP_STATUSES, today, FOLLOW_UP_WINDOW_DAYS]
    ),
    pool.query(
      `WITH seen AS (
         SELECT a.patient_user_id AS patient_id,
                max(COALESCE(a.scheduled_start_at, a.requested_start_at)) AS last_seen_at
           FROM appointments a
          WHERE a.doctor_user_id = $1 AND a.status = 'completed'
          GROUP BY 1
       )
       SELECT s.patient_id, s.last_seen_at, u.full_name
         FROM seen s
         JOIN users u ON u.id = s.patient_id
        ORDER BY s.last_seen_at DESC
        LIMIT 5`,
      [actorId]
    ),
    pool.query(
      `WITH visits AS (
         SELECT c.id,c.appointment_id,c.patient_user_id,c.doctor_user_id,c.started_at
           FROM consultations c WHERE c.doctor_user_id=$1 AND c.status IN ('in_progress','completed')
       ), tasks AS (
         SELECT 'transcripts' AS key,v.appointment_id,v.started_at FROM visits v WHERE EXISTS (
           SELECT 1 FROM transcripts t JOIN transcript_versions tv ON tv.transcript_id=t.id
            WHERE t.consultation_id=v.id AND tv.review_decision IS NULL
              AND tv.version_number=(SELECT max(x.version_number) FROM transcript_versions x WHERE x.transcript_id=t.id))
         UNION ALL
         SELECT 'publish',v.appointment_id,v.started_at FROM visits v WHERE EXISTS (
           SELECT 1 FROM medical_reports r JOIN report_versions rv ON rv.report_id=r.id
            WHERE r.consultation_id=v.id AND r.doctor_user_id=$1 AND r.patient_user_id=v.patient_user_id
              AND r.report_type='report_1_patient_summary' AND r.publication_state<>'published' AND rv.review_decision='approved')
         UNION ALL
         SELECT 'record-updates',v.appointment_id,v.started_at FROM visits v WHERE EXISTS (
           SELECT 1 FROM record_update_proposals p JOIN report_versions rv ON rv.id=p.source_report_version_id
           JOIN medical_reports r ON r.id=rv.report_id
            WHERE r.consultation_id=v.id AND p.patient_user_id=v.patient_user_id AND r.patient_user_id=v.patient_user_id
              AND r.doctor_user_id=$1 AND p.status IN ('proposed','approved'))
           AND ${access.careAccessSql("v.patient_user_id", "$1", "$2")}
         UNION ALL
         SELECT 'followup-decisions',v.appointment_id,v.started_at FROM visits v WHERE EXISTS (
           SELECT 1 FROM follow_ups f WHERE f.consultation_id=v.id AND f.patient_user_id=v.patient_user_id AND f.status='recommended')
           AND ${access.careAccessSql("v.patient_user_id", "$1", "$2")}
         UNION ALL
         SELECT 'reports',v.appointment_id,v.started_at FROM visits v WHERE EXISTS (
           SELECT 1 FROM medical_reports r JOIN report_versions rv ON rv.report_id=r.id
            WHERE r.consultation_id=v.id AND r.doctor_user_id=$1 AND r.patient_user_id=v.patient_user_id
              AND r.report_type IN ('report_1_patient_summary','report_2_structured_profile') AND rv.review_decision IS NULL
              AND rv.version_number=(SELECT max(x.version_number) FROM report_versions x WHERE x.report_id=r.id))
       ) SELECT key,count(*)::int AS count,(array_agg(appointment_id ORDER BY started_at DESC NULLS LAST,appointment_id))[1] AS appointment_id
           FROM tasks GROUP BY key`, [actorId, access.LIVE_APPOINTMENT_STATUSES])
  ]);

  const rows = appointments.rows;
  const scheduled = rows.filter((row) => !CLOSED_APPOINTMENT_STATUSES.includes(row.status));
  // Migration 020 added 'waiting' (checked in, sitting in the waiting area).
  // Counting only 'checked_in' would silently under-count the doctor's day.
  const waiting = rows.filter((row) => row.status === "checked_in" || row.status === "waiting").length;
  const serialized = rows.map((row) => serializeTodayAppointment(row, timezone));

  const next = serialized.find(
    (appointment) =>
      LIVE_STATUSES.includes(appointment.rawStatus) &&
      appointment.startsAt &&
      new Date(appointment.startsAt) >= now
  ) || null;

  const counts = {
    todaysAppointments: scheduled.length,
    waitingPatients: waiting,
    pendingReports: pendingReports.rows[0].total,
    followUps: followUps.rows[0].total,
  };

  return {
    doctor: {
      id: doctor.id,
      fullName: doctor.full_name,
      specialty: doctor.specialty || null,
      department: doctor.department || null,
      location: doctor.location || null,
      timezone,
    },
    today,
    generatedAt: iso(now),
    counts,
    todayAppointments: serialized,
    statusSplit: statusSplit(rows.map((row) => row.status)),
    clinicalAttention: clinicalTasks.rows.map(row => ({ key: row.key, count: row.count, appointmentId: row.appointment_id })),
    pendingTasks: [
      { key: "reports", label: "Reports awaiting approval", count: counts.pendingReports, tone: "amber" },
      { key: "followups", label: "Follow-ups due this week", count: counts.followUps, tone: "mint" },
      { key: "waiting", label: "Patients waiting", count: counts.waitingPatients, tone: "blue" },
    ],
    nextAppointment: next,
    recentPatients: recentPatients.rows.map((row) => ({
      id: row.patient_id,
      name: row.full_name,
      reference: patientReference(row.patient_id),
      lastVisit: iso(row.last_seen_at),
    })),
  };
}

module.exports = {
  getDashboard,
  dayWindow,
  serializeTodayAppointment,
};
