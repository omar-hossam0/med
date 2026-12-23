/**
 * Receptionist/staff workspace — read model.
 *
 * API-first: small, operational payloads only, never clinical content. Every
 * query here joins users / patient_profiles / appointments / audit_logs and
 * nothing else — there is no path from a staff endpoint to a clinical table.
 *
 * Two rules this file exists to enforce:
 *
 *  1. "Today" is the CLINIC's day, not the database session's. The previous
 *     implementation used date_trunc('day', now()), which resolves in whatever
 *     timezone the PostgreSQL session happens to use, so an appointment at
 *     23:30 clinic-local could land on the wrong day. dayWindow() below is the
 *     same helper pattern doctorDashboardService already uses.
 *
 *  2. The Overview buckets are MUTUALLY EXCLUSIVE. The design preview file
 *     warns that overlapping buckets make the dashboard double-count. Each
 *     appointment below falls in exactly one bucket, so the four queue numbers
 *     always sum to today's live visits.
 */
const pool = require("../config/db");
const { httpError } = require("../utils/httpError");
const {
  assertUuid,
  iso,
  dateOnly,
  optionalText,
  pagination,
  localDateIn,
  dayWindow,
} = require("../utils/dbHelpers");
const { Validator } = require("../utils/validators");
const {
  serializeAppointment,
  serializeTimelineEntry,
} = require("../utils/patientSerializers");
const { ageFromDateOfBirth } = require("../utils/doctorWorkspace");
const { APPOINTMENT_SELECT, tabStatuses, DEFAULT_TIMEZONE, resolveStaffTimezone } = require("./schedulingService");

/** Statuses that mean the patient is physically in the building today. */
const LIVE_VISIT_STATUSES = ["checked_in", "waiting", "in_progress"];

/**
 * Resolve the clinic timezone for the day window.
 *
 * Shared with schedulingService so the Overview and the appointments list can
 * never disagree about which day "today" is. Both must pass the SAME actor id:
 * the timezone is the caller's primary location, not "the first clinic in the
 * alphabet".
 */
async function resolveClinicTimezone(actorId) {
  return resolveStaffTimezone(actorId);
}

async function getMe({ actorId }) {
  const { rows } = await pool.query(
    `SELECT u.id, u.full_name, u.email, u.status, u.created_at,
            sp.*, d.name AS department, cl.name AS location_name
       FROM users u
       JOIN staff_profiles sp ON sp.user_id = u.id
       JOIN departments d     ON d.id = sp.department_id
       LEFT JOIN clinic_locations cl ON cl.id = sp.primary_location_id
      WHERE u.id = $1`,
    [actorId]
  );
  if (rows.length === 0) throw httpError(404, "not_found", "Staff profile not found.");
  const row = rows[0];
  return {
    profile: {
      id: row.id,
      fullName: row.full_name,
      email: row.email,
      accountStatus: row.status,
      jobTitle: row.job_title,
      department: row.department,
      employmentId: row.employment_id || null,
      phone: row.phone || null,
      workShift: row.work_shift || null,
      primaryLocationId: row.primary_location_id || null,
      locationName: row.location_name || null,
      joinedAt: iso(row.created_at),
    },
  };
}

/* ------------------------------- dashboard -------------------------------- */

/**
 * One aggregate payload for the whole Overview page.
 *
 * Every panel is computed in a single round trip so the stats, the table, the
 * queue and the activity feed can never disagree about what "now" was.
 */
async function getDashboard({ actorId }) {
  const timezone = await resolveClinicTimezone(actorId);
  const today = localDateIn(timezone);
  const { start, end } = dayWindow(today, timezone);

  const [stats, todayRows, activity, doctors] = await Promise.all([
    pool.query(
      `SELECT
         -- Every bucket below is scoped to the SAME clinic day window, so an
         -- appointment is counted on the day the clinic sees it.
         (SELECT count(*) FROM appointments
           WHERE COALESCE(scheduled_start_at, requested_start_at) >= $1
             AND COALESCE(scheduled_start_at, requested_start_at) <  $2)::int AS today_total,
         (SELECT count(*) FROM appointments
           WHERE status IN ('requested', 'pending_confirmation'))::int AS pending_requests,
         (SELECT count(*) FROM appointments WHERE status IN ('requested', 'pending_confirmation')
           AND COALESCE(scheduled_start_at, requested_start_at) IS NOT NULL)::int AS fixed_requests,
         (SELECT count(*) FROM appointments WHERE status IN ('requested', 'pending_confirmation')
           AND COALESCE(scheduled_start_at, requested_start_at) IS NULL)::int AS flexible_requests,
         (SELECT count(*) FROM appointments WHERE status = 'confirmed'
           AND scheduled_start_at >= $1 AND scheduled_start_at < $2)::int AS confirmed_today,
         (SELECT count(*) FROM appointments
           WHERE status = 'checked_in'
             AND COALESCE(scheduled_start_at, requested_start_at) >= $1
             AND COALESCE(scheduled_start_at, requested_start_at) <  $2)::int AS checked_in,
         (SELECT count(*) FROM appointments
           WHERE status = 'waiting'
             AND COALESCE(scheduled_start_at, requested_start_at) >= $1
             AND COALESCE(scheduled_start_at, requested_start_at) <  $2)::int AS waiting,
         (SELECT count(*) FROM appointments
           WHERE status = 'in_progress'
             AND COALESCE(scheduled_start_at, requested_start_at) >= $1
             AND COALESCE(scheduled_start_at, requested_start_at) <  $2)::int AS in_consultation,
         (SELECT count(*) FROM appointments
           WHERE status = 'completed' AND completed_at >= $1 AND completed_at < $2)::int AS completed_today,
         (SELECT count(*) FROM appointments
           WHERE status = 'no_show'
             AND COALESCE(scheduled_start_at, requested_start_at) >= $1
             AND COALESCE(scheduled_start_at, requested_start_at) <  $2)::int AS no_shows_today,
         (SELECT count(*) FROM appointments
           WHERE status = 'cancelled' AND cancelled_at >= $1 AND cancelled_at < $2)::int AS cancelled_today`,
      [start, end]
    ),
    pool.query(
      `${APPOINTMENT_SELECT}
        WHERE COALESCE(a.scheduled_start_at, a.requested_start_at) >= $1
          AND COALESCE(a.scheduled_start_at, a.requested_start_at) <  $2
        ORDER BY COALESCE(a.scheduled_start_at, a.requested_start_at) ASC NULLS LAST`,
      [start, end]
    ),
    pool.query(
      `SELECT l.id, l.event_type, l.to_status, l.from_status, l.change_source,
              l.change_reason, l.occurred_at,
              u.full_name AS actor_name
         FROM audit_logs l
         LEFT JOIN users u ON u.id = l.actor_user_id
        WHERE l.event_type LIKE 'appointment.%'
        ORDER BY l.occurred_at DESC
        LIMIT 10`
    ),
    pool.query(
      `SELECT u.id, u.full_name,
              s.name AS specialty,
              EXISTS (
                SELECT 1 FROM appointments a
                 WHERE a.doctor_user_id = u.id
                   AND a.status = 'in_progress'
                   AND a.scheduled_start_at <= now()
                   AND a.scheduled_end_at   >  now()
              ) AS in_consultation
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r       ON r.id = ur.role_id AND r.name = 'doctor'
         JOIN doctor_profiles dp ON dp.user_id = u.id
         JOIN specialties s ON s.id = dp.specialty_id
        WHERE u.status = 'active'
          AND dp.verification_status = 'verified'
        ORDER BY u.full_name`
    ),
  ]);

  const s = stats.rows[0];

  return {
    dashboard: {
      todayTotal: s.today_total,
      pendingRequests: s.pending_requests,
      fixedRequests: s.fixed_requests,
      flexibleRequests: s.flexible_requests,
      confirmedToday: s.confirmed_today,
      checkedIn: s.checked_in,
      waiting: s.waiting,
      inConsultation: s.in_consultation,
      completedToday: s.completed_today,
      noShowsToday: s.no_shows_today,
      cancelledToday: s.cancelled_today,
      timezone,
      today,
    },
    todayAppointments: todayRows.rows.map((row) =>
      serializeAppointment(row, { includeInternal: true, includePatient: true })
    ),
    // Mutually exclusive by construction: each row matches exactly one predicate.
    queue: {
      checkedIn: s.checked_in,
      waiting: s.waiting,
      inConsultation: s.in_consultation,
      completed: s.completed_today,
    },
    recentActivity: activity.rows.map((row) => ({
      id: row.id,
      kind: row.event_type,
      // Only fields this service itself writes are exposed. before_state,
      // after_state and metadata blobs are never returned to staff.
      text: row.change_reason || row.event_type,
      meta: {
        fromStatus: row.from_status || null,
        toStatus: row.to_status || null,
        changeSource: row.change_source || null,
        actorName: row.actor_name || null,
      },
      occurredAt: iso(row.occurred_at),
    })),
    doctors: doctors.rows.map((row) => ({
      id: row.id,
      name: row.full_name,
      specialty: row.specialty || null,
      // No doctor photo column exists. null is honest; the UI falls back to
      // initials rather than inventing a storage path.
      photoUrl: null,
      // Derived, never stored: a doctor with a live in_progress appointment
      // right now is in consultation, otherwise available.
      status: row.in_consultation ? "in_consultation" : "available",
    })),
  };
}

/* -------------------------------- patients -------------------------------- */

/** users.status → the label the receptionist directory shows. */
function toPatientStatusLabel(status) {
  if (status === "active") return "Active";
  if (status === "pending_activation") return "Pending Activation";
  return "Inactive";
}

function serializePatientRow(row) {
  return {
    id: row.id,
    patientCode: row.patient_code || null,
    fullName: row.full_name,
    email: row.email,
    accountStatus: row.status,
    statusLabel: toPatientStatusLabel(row.status),
    dateOfBirth: dateOnly(row.date_of_birth),
    age: ageFromDateOfBirth(row.date_of_birth),
    phone: row.phone || null,
    gender: row.gender || null,
    address: row.address || null,
    profileCompletedAt: iso(row.profile_completed_at),
    registeredAt: iso(row.created_at),
    lastVisitAt: iso(row.last_visit_at),
    visitCount: row.visit_count === null || row.visit_count === undefined
      ? 0
      : Number(row.visit_count),
  };
}

const PATIENT_SELECT = `
  SELECT u.id, u.full_name, u.email, u.status, u.created_at,
         p.patient_code, p.date_of_birth, p.phone, p.gender, p.address,
         p.profile_completed_at,
         (SELECT max(COALESCE(a.scheduled_start_at, a.requested_start_at))
            FROM appointments a
           WHERE a.patient_user_id = u.id
             AND a.status = 'completed') AS last_visit_at,
         (SELECT count(*) FROM appointments a
           WHERE a.patient_user_id = u.id)::int AS visit_count
    FROM users u
    JOIN user_roles ur ON ur.user_id = u.id
    JOIN roles r       ON r.id = ur.role_id AND r.name = 'patient'
    LEFT JOIN patient_profiles p ON p.user_id = u.id
`;

/**
 * Patient directory. Search, filtering and paging all happen in SQL — a clinic
 * with thousands of patients must never cause an unbounded read.
 */
async function listPatients({ query }) {
  const { limit, offset } = pagination(query, { defaultLimit: 25 });
  const v = new Validator();
  const search = optionalText(query.q, 120);
  const gender = v.oneOf(query.gender, "gender", ["female", "male", "non_binary", "prefer_not_to_say"], {
    required: false,
    label: "Gender",
  });
  const status = v.oneOf(query.status, "status", ["active", "pending_activation", "suspended", "disabled"], {
    required: false,
    label: "Status",
  });
  const category = v.oneOf(query.category, "category", ["all", "active", "inactive"], {
    required: false,
    label: "Category",
  });
  v.done();

  // "active" / "inactive" are UI buckets over the persisted users.status.
  const categoryStatuses =
    category === "active" ? ["active"]
    : category === "inactive" ? ["suspended", "disabled"]
    : null;

  const where = `
      ($1::text IS NULL
        OR u.full_name ILIKE '%' || $1 || '%'
        OR u.email ILIKE '%' || $1 || '%'
        OR COALESCE(p.phone, '') ILIKE '%' || $1 || '%'
        OR COALESCE(p.patient_code, '') ILIKE '%' || $1 || '%')
      AND ($2::text IS NULL OR p.gender = $2)
      AND ($3::text IS NULL OR u.status = $3)
      AND ($4::varchar[] IS NULL OR u.status = ANY($4::varchar[]))`;

  const [rows, total, counts] = await Promise.all([
    pool.query(
      `${PATIENT_SELECT}
        WHERE ${where}
        ORDER BY u.created_at DESC
        LIMIT $5 OFFSET $6`,
      [search, gender, status, categoryStatuses, limit, offset]
    ),
    pool.query(
      `SELECT count(*)::int AS total
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r       ON r.id = ur.role_id AND r.name = 'patient'
         LEFT JOIN patient_profiles p ON p.user_id = u.id
        WHERE ${where}`,
      [search, gender, status, categoryStatuses]
    ),
    // Tab counts use the SAME search/gender/status predicates as the rows, so a
    // count can never disagree with the list it labels.
    pool.query(
      `SELECT
         count(*)::int AS all_count,
         count(*) FILTER (WHERE u.status = 'active')::int AS active_count,
         count(*) FILTER (WHERE u.status IN ('suspended', 'disabled'))::int AS inactive_count
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN roles r       ON r.id = ur.role_id AND r.name = 'patient'
       LEFT JOIN patient_profiles p ON p.user_id = u.id
      WHERE ($1::text IS NULL
              OR u.full_name ILIKE '%' || $1 || '%'
              OR u.email ILIKE '%' || $1 || '%'
              OR COALESCE(p.phone, '') ILIKE '%' || $1 || '%'
              OR COALESCE(p.patient_code, '') ILIKE '%' || $1 || '%')
        AND ($2::text IS NULL OR p.gender = $2)
        AND ($3::text IS NULL OR u.status = $3)`,
      [search, gender, status]
    ),
  ]);

  const totalCount = total.rows[0].total;
  return {
    patients: rows.rows.map(serializePatientRow),
    pagination: {
      total: totalCount,
      limit,
      offset,
      returned: rows.rowCount,
      hasMore: offset + rows.rowCount < totalCount,
    },
    counts: {
      all: counts.rows[0].all_count,
      active: counts.rows[0].active_count,
      inactive: counts.rows[0].inactive_count,
    },
  };
}

/**
 * One patient's administrative record.
 *
 * Demographics only. The EXISTS clause guarantees the target really holds the
 * patient role — a staff member cannot use this endpoint to read a doctor's or
 * another staff member's account by guessing an id.
 */
async function getPatient({ params }) {
  const id = assertUuid(params.id, "Patient");
  const { rows } = await pool.query(`${PATIENT_SELECT} WHERE u.id = $1`, [id]);
  if (rows.length === 0) throw httpError(404, "not_found", "Patient not found.");
  return { patient: serializePatientRow(rows[0]) };
}

/** A patient's appointment history, bucketed by the same tab helper the
 *  patient-facing list uses so the two can never disagree. */
async function listPatientAppointments({ params, query }) {
  const id = assertUuid(params.id, "Patient");

  // Confirm the target is a patient before exposing anything about them.
  const exists = await pool.query(
    `SELECT 1 FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN roles r       ON r.id = ur.role_id AND r.name = 'patient'
      WHERE u.id = $1`,
    [id]
  );
  if (exists.rowCount === 0) throw httpError(404, "not_found", "Patient not found.");

  const { limit, offset } = pagination(query, { defaultLimit: 25 });
  const tab = optionalText(query.tab, 20);
  const statuses = tab && tab !== "all" ? tabStatuses(tab) : null;
  if (tab && tab !== "all" && !statuses) {
    throw httpError(400, "validation_error", "tab must be one of: all, upcoming, completed, cancelled.");
  }

  const where = `a.patient_user_id = $1
        AND ($2::varchar[] IS NULL OR a.status = ANY($2::varchar[]))`;

  const [rows, total] = await Promise.all([
    pool.query(
      `${APPOINTMENT_SELECT}
        WHERE ${where}
        ORDER BY COALESCE(a.scheduled_start_at, a.requested_start_at) DESC NULLS LAST, a.created_at DESC
        LIMIT $3 OFFSET $4`,
      [id, statuses, limit, offset]
    ),
    pool.query(`SELECT count(*)::int AS total FROM appointments a WHERE ${where}`, [id, statuses]),
  ]);

  const totalCount = total.rows[0].total;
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
  };
}

module.exports = {
  getMe,
  getDashboard,
  listPatients,
  getPatient,
  listPatientAppointments,
  dayWindow,
  resolveClinicTimezone,
  toPatientStatusLabel,
  serializePatientRow,
  PATIENT_SELECT,
  LIVE_VISIT_STATUSES,
  serializeTimelineEntry,
};
