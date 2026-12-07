/**
 * Shared bookable-doctor query.
 *
 * Extracted from patientService.listDoctors so the patient booking flow and the
 * receptionist booking wizard read the SAME SQL. If these two ever diverged, a
 * receptionist could see a doctor the patient cannot book, or the reverse.
 * The rule is deliberately one definition, imported twice — never copied.
 *
 * "Bookable" means users.status = 'active' AND doctor_profiles.verification_status
 * = 'verified' (guide §12 D-8). A doctor who is pending verification or
 * suspended is never offered as a booking target by any role.
 */
const { optionalText } = require("../utils/dbHelpers");
const { toDbConsultationType } = require("../utils/patientSerializers");

const DOCTOR_SELECT = `
  SELECT u.id, u.full_name, u.status,
         dp.professional_title, dp.bio, dp.years_of_experience, dp.verification_status,
         s.name AS specialty, s.slug AS specialty_slug,
         d.name AS department_name, d.slug AS department_slug,
         cl.name AS location_name, cl.address_line1, cl.city, cl.timezone
    FROM users u
    JOIN user_roles ur   ON ur.user_id = u.id
    JOIN roles r         ON r.id = ur.role_id AND r.name = 'doctor'
    JOIN doctor_profiles dp ON dp.user_id = u.id
    JOIN specialties s   ON s.id = dp.specialty_id
    LEFT JOIN departments d       ON d.specialty_id = s.id
    LEFT JOIN clinic_locations cl ON cl.id = dp.primary_location_id
`;

/**
 * Weekly availability windows for a set of doctors, grouped by doctor id.
 * `executor` may be a pool or a transaction client.
 */
async function availabilityFor(executor, doctorIds) {
  if (!doctorIds.length) return new Map();
  const { rows } = await executor.query(
    `SELECT doctor_user_id, weekday, start_time, end_time, consultation_type, slot_minutes
       FROM doctor_availability
      WHERE doctor_user_id = ANY($1::uuid[])
        AND is_active
        AND effective_from <= CURRENT_DATE
        AND (effective_to IS NULL OR effective_to >= CURRENT_DATE)
      ORDER BY weekday, start_time`,
    [doctorIds]
  );
  const grouped = new Map();
  for (const row of rows) {
    if (!grouped.has(row.doctor_user_id)) grouped.set(row.doctor_user_id, []);
    grouped.get(row.doctor_user_id).push(row);
  }
  return grouped;
}

/**
 * Bookable doctors, filtered in SQL.
 *
 * Every filter is optional and every value is a bound parameter; no column or
 * table name is ever taken from the caller.
 */
async function queryBookableDoctors(executor, {
  search = null,
  specialty = null,
  department = null,
  location = null,
  consultationType = null,
} = {}) {
  const type = toDbConsultationType(consultationType) || consultationType || null;

  const { rows } = await executor.query(
    `${DOCTOR_SELECT}
      WHERE u.status = 'active'
        AND dp.verification_status = 'verified'
        AND ($1::text IS NULL
             OR u.full_name ILIKE '%' || $1 || '%'
             OR s.name ILIKE '%' || $1 || '%'
             OR COALESCE(d.name, '') ILIKE '%' || $1 || '%')
        AND ($2::text IS NULL OR s.name = $2 OR s.slug = $2)
        AND ($3::text IS NULL OR d.name = $3 OR d.slug = $3)
        AND ($4::text IS NULL OR cl.name = $4)
        AND ($5::text IS NULL OR EXISTS (
              SELECT 1 FROM doctor_availability da
               WHERE da.doctor_user_id = u.id
                 AND da.is_active
                 AND (da.consultation_type = $5 OR da.consultation_type = 'both')
            ))
      ORDER BY u.full_name`,
    [search, specialty, department, location, type]
  );
  return rows;
}

/** Normalise a raw request query into queryBookableDoctors options. */
function doctorFiltersFromQuery(query = {}) {
  return {
    search: optionalText(query.search, 120),
    specialty: optionalText(query.specialty, 100),
    department: optionalText(query.department, 100),
    location: optionalText(query.location, 150),
    consultationType: query.consultation_type,
  };
}

module.exports = {
  DOCTOR_SELECT,
  availabilityFor,
  queryBookableDoctors,
  doctorFiltersFromQuery,
};
