#!/usr/bin/env node
/**
 * Seeds synthetic Patient-task data in a disposable test database:
 *  - a bookable synthetic doctor (active, verified profile, weekly availability)
 *  - one confirmed future appointment for the synthetic patient
 *  - an active care relationship (so "My Doctors" is populated)
 *
 * Refuses to run against anything but a test database.
 *
 *   MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_ux node Backend/scripts/e2e-patient-data.js
 */
const pool = require("../config/db");
const authService = require("../services/authService");

const PATIENT_EMAIL = process.env.E2E_PATIENT_EMAIL || "e2e.patient@medora.test";
const DOCTOR_EMAIL = process.env.E2E_DOCTOR_EMAIL || "e2e.doctor@medora.test";
const DOCTOR_ID = "e2e00000-0000-4000-8000-000000000001";
const APPOINTMENT_ID = "e2e00000-0000-4000-8000-000000000002";
const PASSWORD = process.env.E2E_PATIENT_PASSWORD || "E2ePatient!2345";

async function main() {
  if (!pool.isTestDatabase) throw new Error("Refusing to seed: target is not a disposable test database.");

  const patient = await pool.query("SELECT id FROM users WHERE email = $1", [PATIENT_EMAIL]);
  if (patient.rowCount === 0) throw new Error("Run e2e-setup.js first (synthetic patient missing).");
  const patientId = patient.rows[0].id;

  // ---- doctor user + role + verified profile -------------------------------
  const hash = await authService.hashPassword(PASSWORD);
  await pool.query(
    `INSERT INTO users (id, full_name, email, password_hash, status, email_verified_at)
     VALUES ($1, 'Dr. E2E Doctor', $2, $3, 'active', now())
     ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, status = 'active',
       email_verified_at = COALESCE(users.email_verified_at, now())`,
    [DOCTOR_ID, DOCTOR_EMAIL, hash],
  );
  await pool.query(
    `INSERT INTO user_roles (user_id, role_id)
     SELECT $1, id FROM roles WHERE name = 'doctor' ON CONFLICT DO NOTHING`,
    [DOCTOR_ID],
  );

  const specialty = await pool.query("SELECT id FROM specialties ORDER BY name LIMIT 1");
  const location = await pool.query("SELECT id FROM clinic_locations ORDER BY name LIMIT 1");
  const specialtyId = specialty.rows[0]?.id ?? null;
  const locationId = location.rows[0]?.id ?? null;
  if (!specialtyId) throw new Error("No specialties seeded in this database.");

  await pool.query(
    `INSERT INTO doctor_profiles (user_id, specialty_id, license_number, professional_title, bio,
       years_of_experience, primary_location_id, verification_status, license_verified_at)
     VALUES ($1, $2, 'E2E-LIC-0001', 'Consultant', 'Synthetic doctor seeded for browser tests.',
       8, $3, 'verified', now())
     ON CONFLICT (user_id) DO UPDATE SET verification_status = 'verified',
       license_verified_at = COALESCE(doctor_profiles.license_verified_at, now()),
       specialty_id = EXCLUDED.specialty_id`,
    [DOCTOR_ID, specialtyId, locationId],
  );

  // ---- weekly availability (every weekday 09:00–12:00, 30 min slots) --------
  await pool.query("DELETE FROM doctor_availability WHERE doctor_user_id = $1", [DOCTOR_ID]);
  for (let weekday = 0; weekday <= 6; weekday += 1) {
    await pool.query(
      `INSERT INTO doctor_availability
         (doctor_user_id, clinic_location_id, weekday, start_time, end_time, slot_minutes,
          consultation_type, effective_from, is_active)
       VALUES ($1, $2, $3, '09:00', '12:00', 30, 'both', CURRENT_DATE, true)`,
      [DOCTOR_ID, locationId, weekday],
    );
  }

  // ---- confirmed future appointment -----------------------------------------
  const start = new Date();
  start.setUTCDate(start.getUTCDate() + 2);
  start.setUTCHours(10, 0, 0, 0);
  const end = new Date(start.getTime() + 30 * 60 * 1000);

  // Reset any previous run: replacements created by a reschedule are removed and
  // the seeded row goes back to a confirmed, version-1 appointment.
  await pool.query("DELETE FROM appointments WHERE rescheduled_from_appointment_id = $1", [APPOINTMENT_ID]);
  await pool.query(
    `INSERT INTO appointments
       (id, patient_user_id, doctor_user_id, specialty_id, clinic_location_id, consultation_type,
        status, scheduled_start_at, scheduled_end_at, requested_at, reason, booked_by_user_id,
        confirmed_by_user_id, confirmed_at, version, visit_type)
     VALUES ($1, $2, $3, $4, $5, 'in_person', 'confirmed', $6, $7, now(),
             'Synthetic follow-up visit', $2, $3, now(), 1, 'consultation')
     ON CONFLICT (id) DO UPDATE SET scheduled_start_at = EXCLUDED.scheduled_start_at,
       scheduled_end_at = EXCLUDED.scheduled_end_at, status = 'confirmed', version = 1,
       rescheduled_from_appointment_id = NULL, cancelled_at = NULL, cancelled_by_user_id = NULL`,
    [APPOINTMENT_ID, patientId, DOCTOR_ID, specialtyId, locationId, start, end],
  );

  // ---- active care relationship ---------------------------------------------
  const existing = await pool.query(
    "SELECT id FROM care_relationships WHERE patient_user_id = $1 AND doctor_user_id = $2",
    [patientId, DOCTOR_ID],
  );
  if (existing.rowCount === 0) {
    await pool.query(
      `INSERT INTO care_relationships
         (patient_user_id, doctor_user_id, source, source_appointment_id, granted_by_user_id, status)
       VALUES ($1, $2, 'appointment', $3, $2, 'active')`,
      [patientId, DOCTOR_ID, APPOINTMENT_ID],
    );
  }

  console.log(JSON.stringify({ patientId, doctorId: DOCTOR_ID, appointmentId: APPOINTMENT_ID, doctorEmail: DOCTOR_EMAIL }));
}

main()
  .then(() => pool.end())
  .catch(async (error) => {
    console.error(error.message);
    await pool.end().catch(() => {});
    process.exit(1);
  });
