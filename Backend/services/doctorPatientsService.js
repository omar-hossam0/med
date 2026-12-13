/**
 * Doctor patient directory — GET /api/doctor/patients.
 *
 * Only list patients with a visit on this doctor's panel who still pass the
 * chart access check. A no-show alone cannot grant access.
 *
 * The list returns one row per patient with the columns the table renders.
 * Full clinical detail stays behind /patients/:id/record, which audits the read.
 */

const pool = require("../config/db");
const { careAccessSql, LIVE_APPOINTMENT_STATUSES } = require("./accessService");
const { iso, dateOnly, pagination, optionalText } = require("../utils/dbHelpers");
const { patientReference, ageFromDateOfBirth, conditionGroupOf } = require("../utils/doctorWorkspace");

const OPEN_FOLLOW_UP_STATUSES = ["recommended", "accepted", "scheduling", "scheduled"];
const NEW_PATIENT_DAYS = 30;
const SEEN_THIS_WEEK_DAYS = 7;

/** Patients with at least one live appointment or consultation with this doctor. */
const PANEL_CTE = `
  WITH events AS (
    SELECT a.patient_user_id AS patient_id,
           COALESCE(a.scheduled_start_at, a.requested_start_at) AS at
      FROM appointments a
     WHERE a.doctor_user_id = $1 AND a.status <> 'cancelled'
    UNION ALL
    SELECT c.patient_user_id, c.created_at
      FROM consultations c
     WHERE c.doctor_user_id = $1 AND c.status <> 'cancelled'
  ),
  per_patient AS (
    SELECT patient_id,
           min(at) AS first_visit,
           max(at) AS last_visit,
           count(*)::int AS visits
      FROM events
     WHERE at IS NOT NULL
       AND ${careAccessSql("events.patient_id", "$1", "$2")}
     GROUP BY 1
  )
`;

function serializePatient(row) {
  const primaryCondition = row.primary_condition || null;
  return {
    id: row.patient_id,
    reference: patientReference(row.patient_id),
    name: row.full_name,
    email: row.email,
    phone: row.phone || null,
    age: ageFromDateOfBirth(row.date_of_birth),
    gender: row.gender || null,
    primaryCondition,
    conditionGroup: conditionGroupOf(primaryCondition),
    /** Department of the most recent appointment with this doctor, if any. */
    lastDepartment: row.last_department || null,
    firstVisit: iso(row.first_visit),
    lastVisit: iso(row.last_visit),
    nextFollowUp: dateOnly(row.next_follow_up),
    visits: row.visits,
  };
}

async function listPatients({ actorId, query }) {
  const { limit, offset } = pagination(query, { defaultLimit: 25 });
  const search = optionalText(query.q, 120);

  const [list, stats, conditionNames] = await Promise.all([
    pool.query(
      `${PANEL_CTE}
       SELECT pp.patient_id, pp.first_visit, pp.last_visit, pp.visits,
              u.full_name, u.email, u.status,
              pr.date_of_birth, pr.gender, pr.phone
         FROM per_patient pp
         JOIN users u ON u.id = pp.patient_id
         LEFT JOIN patient_profiles pr ON pr.user_id = pp.patient_id
        WHERE ($3::text IS NULL
               OR u.full_name ILIKE '%' || $3 || '%'
               OR u.email     ILIKE '%' || $3 || '%')
        ORDER BY pp.last_visit DESC
        LIMIT $4 OFFSET $5`,
      [actorId, LIVE_APPOINTMENT_STATUSES, search, limit, offset]
    ),
    pool.query(
      `${PANEL_CTE}
       SELECT
         (SELECT count(*) FROM per_patient)::int AS total,
         (SELECT count(*) FROM per_patient
           WHERE last_visit >= now() - ($3 || ' days')::interval)::int AS seen_this_week,
         (SELECT count(*) FROM per_patient
           WHERE first_visit >= now() - ($4 || ' days')::interval)::int AS new_patients,
         (SELECT count(DISTINCT f.patient_user_id) FROM follow_ups f
           WHERE f.doctor_user_id = $1
             AND f.status = ANY($5::varchar[])
             AND f.patient_user_id IN (SELECT patient_id FROM per_patient))::int AS follow_ups`,
      [actorId, LIVE_APPOINTMENT_STATUSES, SEEN_THIS_WEEK_DAYS, NEW_PATIENT_DAYS, OPEN_FOLLOW_UP_STATUSES]
    ),
    pool.query(
      `${PANEL_CTE}
       SELECT DISTINCT mc.condition_name
         FROM medical_conditions mc
        WHERE mc.patient_user_id IN (SELECT patient_id FROM per_patient)
          AND mc.superseded_by_id IS NULL
          AND mc.clinical_status = 'active'`,
      [actorId, LIVE_APPOINTMENT_STATUSES]
    ),
  ]);

  const ids = list.rows.map((row) => row.patient_id);
  let conditions = { rows: [] };
  let followUps = { rows: [] };
  let departments = { rows: [] };
  if (ids.length > 0) {
    [conditions, followUps, departments] = await Promise.all([
      pool.query(
        `SELECT DISTINCT ON (patient_user_id)
                patient_user_id, condition_name, recorded_at
           FROM medical_conditions
          WHERE patient_user_id = ANY($1::uuid[])
            AND superseded_by_id IS NULL
            AND clinical_status = 'active'
          ORDER BY patient_user_id, recorded_at DESC`,
        [ids]
      ),
      pool.query(
        `SELECT patient_user_id, min(due_on) AS next_follow_up
           FROM follow_ups
          WHERE patient_user_id = ANY($1::uuid[])
            AND doctor_user_id = $2
            AND status = ANY($3::varchar[])
            AND due_on IS NOT NULL
          GROUP BY 1`,
        [ids, actorId, OPEN_FOLLOW_UP_STATUSES]
      ),
      // The directory is doctor-scoped, so the department comes from this
      // doctor's most recent appointment with the patient rather than from a
      // patient-wide attribute that does not exist in the schema.
      pool.query(
        `SELECT DISTINCT ON (a.patient_user_id)
                a.patient_user_id, d.name AS department
           FROM appointments a
           LEFT JOIN specialties s ON s.id = a.specialty_id
           LEFT JOIN departments d ON d.specialty_id = s.id
          WHERE a.patient_user_id = ANY($1::uuid[])
            AND a.doctor_user_id = $2
            AND a.status <> 'cancelled'
          ORDER BY a.patient_user_id,
                   COALESCE(a.scheduled_start_at, a.requested_start_at) DESC NULLS LAST`,
        [ids, actorId]
      ),
    ]);
  }

  const conditionByPatient = new Map(
    conditions.rows.map((row) => [row.patient_user_id, row.condition_name])
  );
  const followUpByPatient = new Map(
    followUps.rows.map((row) => [row.patient_user_id, row.next_follow_up])
  );
  const departmentByPatient = new Map(
    departments.rows
      .filter((row) => row.department)
      .map((row) => [row.patient_user_id, row.department])
  );

  const patients = list.rows.map((row) =>
    serializePatient({
      ...row,
      primary_condition: conditionByPatient.get(row.patient_id) || null,
      next_follow_up: followUpByPatient.get(row.patient_id) || null,
      last_department: departmentByPatient.get(row.patient_id) || null,
    })
  );

  const groups = new Set();
  for (const row of conditionNames.rows) {
    const group = conditionGroupOf(row.condition_name);
    if (group) groups.add(group);
  }

  const totals = stats.rows[0] || { total: 0, seen_this_week: 0, new_patients: 0, follow_ups: 0 };

  return {
    patients,
    stats: {
      total: totals.total,
      seenThisWeek: totals.seen_this_week,
      followUps: totals.follow_ups,
      newPatients: totals.new_patients,
    },
    filters: { conditions: Array.from(groups).sort() },
    pagination: {
      total: totals.total,
      limit,
      offset,
      returned: patients.length,
      hasMore: offset + patients.length < totals.total,
    },
  };
}

module.exports = {
  listPatients,
  serializePatient,
  PANEL_CTE,
};
