#!/usr/bin/env node
/**
 * Seeds the Patient → Doctor handoff fixtures in a DISPOSABLE test database:
 *   - synthetic receptionist (e2e.staff@medora.test) with staff profile
 *   - synthetic Doctor B (e2e.doctor2@medora.test, verified, no availability)
 *   - for Patient A (e2e.patient@medora.test), all created via the real schema:
 *       completed visit (appointment + consultation)
 *       prescription group (2 patient_medications)
 *       lab result (test_orders + 2 final test_results)
 *       published patient summary report (medical_reports + report_versions, approved)
 *       draft unpublished report (must NOT be visible to the patient)
 *       appointment proposal (proposed, future, created by Doctor A)
 *
 * Refuses to run against anything but a test database.
 *
 *   MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_ux node Backend/scripts/e2e-handoff-seed.js
 */
const crypto = require("crypto");
const pool = require("../config/db");
const authService = require("../services/authService");

const PATIENT_EMAIL = "e2e.patient@medora.test";
const DOCTOR_A_ID = "e2e00000-0000-4000-8000-000000000001";
const DOCTOR_B_ID = "e2e00000-0000-4000-8000-0000000000b2";
const STAFF_ID = "e2e00000-0000-4000-8000-0000000000a1";
const PASSWORD = "E2ePatient!2345";

const VISIT_APPT = "e2e00000-0000-4000-8000-000000000010";
const VISIT_CONSULT = "e2e00000-0000-4000-8000-000000000011";
const VISIT_APPT_2 = "e2e00000-0000-4000-8000-000000000014";
const VISIT_CONSULT_2 = "e2e00000-0000-4000-8000-000000000015";
const TRANSCRIPT = "e2e00000-0000-4000-8000-000000000012";
const TRANSCRIPT_V = "e2e00000-0000-4000-8000-000000000013";
const PUB_REPORT = "e2e00000-0000-4000-8000-000000000040";
const PUB_REPORT_V = "e2e00000-0000-4000-8000-000000000041";
const DRAFT_REPORT = "e2e00000-0000-4000-8000-000000000050";
const DRAFT_REPORT_V = "e2e00000-0000-4000-8000-000000000051";
const MED_1 = "e2e00000-0000-4000-8000-000000000020";
const MED_2 = "e2e00000-0000-4000-8000-000000000021";
const LAB_ORDER = "e2e00000-0000-4000-8000-000000000030";
const LAB_R1 = "e2e00000-0000-4000-8000-000000000031";
const LAB_R2 = "e2e00000-0000-4000-8000-000000000032";
const PROPOSAL = "e2e00000-0000-4000-8000-000000000060";
const PATIENT_C_ID = "e2e00000-0000-4000-8000-0000000000c3";
const GHOST_DOCTOR_ID = "e2e00000-0000-4000-8000-0000000000d4";
const GHOST_APPT = "e2e00000-0000-4000-8000-000000000070";

const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");

async function ensureUser({ id, email, fullName, role, password }) {
  const hash = await authService.hashPassword(password);
  await pool.query(
    `INSERT INTO users (id, full_name, email, password_hash, status, email_verified_at)
     VALUES ($1, $2, $3, $4, 'active', now())
     ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, status = 'active',
       email_verified_at = COALESCE(users.email_verified_at, now())`,
    [id, fullName, email, hash],
  );
  await pool.query(
    `INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = $2
     ON CONFLICT DO NOTHING`,
    [id, role],
  );
}

async function main() {
  if (!pool.isTestDatabase) throw new Error("Refusing to seed: target is not a disposable test database.");

  const patient = await pool.query("SELECT id FROM users WHERE email = $1", [PATIENT_EMAIL]);
  if (patient.rowCount === 0) throw new Error("Run e2e-setup.js first (synthetic patient missing).");
  const patientId = patient.rows[0].id;

  const spec = await pool.query("SELECT id FROM specialties ORDER BY name OFFSET 1 LIMIT 1");
  const spec2 = await pool.query("SELECT id FROM specialties ORDER BY name LIMIT 1");
  const dept = await pool.query("SELECT id FROM departments ORDER BY name OFFSET 1 LIMIT 1");
  const loc = await pool.query("SELECT id FROM clinic_locations ORDER BY name LIMIT 1");
  const specialtyId = spec2.rows[0].id;
  const locationId = loc.rows[0]?.id ?? null;
  const departmentId = dept.rows[0]?.id ?? null;

  // ---- receptionist + Doctor B ------------------------------------------------
  await ensureUser({ id: STAFF_ID, email: "e2e.staff@medora.test", fullName: "E2E Receptionist", role: "receptionist", password: PASSWORD });
  await pool.query(
    `INSERT INTO staff_profiles (user_id, department_id, job_title, employment_id)
     VALUES ($1, $2, 'Receptionist', 'E2E-EMP-001')
     ON CONFLICT (user_id) DO UPDATE SET job_title = EXCLUDED.job_title`,
    [STAFF_ID, departmentId],
  );

  await ensureUser({ id: DOCTOR_B_ID, email: "e2e.doctor2@medora.test", fullName: "Dr. E2E Second", role: "doctor", password: PASSWORD });
  await pool.query(
    `INSERT INTO doctor_profiles (user_id, specialty_id, license_number, professional_title, bio,
       years_of_experience, primary_location_id, verification_status, license_verified_at)
     VALUES ($1, $2, 'E2E-LIC-0002', 'Specialist', 'Second synthetic doctor (no availability).',
       5, $3, 'verified', now())
     ON CONFLICT (user_id) DO UPDATE SET verification_status = 'verified',
       license_verified_at = COALESCE(doctor_profiles.license_verified_at, now())`,
    [DOCTOR_B_ID, spec.rows[0].id, locationId],
  );
  await pool.query("DELETE FROM doctor_availability WHERE doctor_user_id = $1", [DOCTOR_B_ID]);

  // ---- Patient C (fresh: no appointments, documents or care relationships) -----
  await ensureUser({ id: PATIENT_C_ID, email: "e2e.patientc@medora.test", fullName: "E2E Patient C", role: "patient", password: PASSWORD });
  await pool.query(
    `INSERT INTO patient_profiles (user_id, date_of_birth, phone, gender)
     VALUES ($1, '1991-02-02', '+201000000003', 'male') ON CONFLICT (user_id) DO NOTHING`,
    [PATIENT_C_ID],
  );

  // ---- retired doctor (no doctor profile, not in the bookable directory) -------
  await ensureUser({ id: GHOST_DOCTOR_ID, email: "e2e.ghost@medora.test", fullName: "Dr. Retired Ghost", role: "doctor", password: PASSWORD });
  await pool.query("DELETE FROM doctor_availability WHERE doctor_user_id = $1", [GHOST_DOCTOR_ID]);

  // ---- wipe previous fixture rows (idempotent) ---------------------------------
  await pool.query("DELETE FROM appointment_proposals WHERE id = $1", [PROPOSAL]);
  await pool.query("DELETE FROM test_results WHERE test_order_id = $1", [LAB_ORDER]);
  await pool.query("DELETE FROM test_orders WHERE id = $1", [LAB_ORDER]);
  await pool.query("DELETE FROM patient_medications WHERE id = ANY($1::uuid[])", [[MED_1, MED_2]]);
  // report_versions is append-only and a published report cannot be unpublished,
  // so the report fixtures are upserted (never deleted).
  await pool.query("DELETE FROM test_orders WHERE consultation_id = $1", [VISIT_CONSULT]);

  // ---- completed visit ----------------------------------------------------------
  const visitStart = new Date(Date.now() - 5 * 24 * 3600 * 1000);
  visitStart.setUTCHours(9, 0, 0, 0);
  const visitEnd = new Date(visitStart.getTime() + 30 * 60000);
  await pool.query(
    `INSERT INTO appointments (id, patient_user_id, doctor_user_id, specialty_id, clinic_location_id,
       consultation_type, status, scheduled_start_at, scheduled_end_at, requested_at, reason,
       booked_by_user_id, confirmed_by_user_id, confirmed_at, completed_at, version, visit_type)
     VALUES ($1, $2, $3, $4, $5, 'in_person', 'completed', $6, $7, $6, 'Synthetic follow-up visit',
       $2, $3, $6, $7, 1, 'follow_up') ON CONFLICT (id) DO NOTHING`,
    [VISIT_APPT, patientId, DOCTOR_A_ID, specialtyId, locationId, visitStart, visitEnd],
  );
  await pool.query(
    `INSERT INTO consultations (id, appointment_id, patient_user_id, doctor_user_id, status, started_at, ended_at)
     VALUES ($1, $2, $3, $4, 'completed', $5, $6) ON CONFLICT (id) DO NOTHING`,
    [VISIT_CONSULT, VISIT_APPT, patientId, DOCTOR_A_ID, visitStart, visitEnd],
  );

  // second completed visit (the draft report needs its own consultation: a
  // report type is unique per consultation)
  const visit2Start = new Date(visitStart.getTime() - 7 * 24 * 3600 * 1000);
  const visit2End = new Date(visit2Start.getTime() + 30 * 60000);
  await pool.query(
    `INSERT INTO appointments (id, patient_user_id, doctor_user_id, specialty_id, clinic_location_id,
       consultation_type, status, scheduled_start_at, scheduled_end_at, requested_at, reason,
       booked_by_user_id, confirmed_by_user_id, confirmed_at, completed_at, version, visit_type)
     VALUES ($1, $2, $3, $4, $5, 'in_person', 'completed', $6, $7, $6, 'Synthetic earlier visit',
       $2, $3, $6, $7, 1, 'consultation') ON CONFLICT (id) DO NOTHING`,
    [VISIT_APPT_2, patientId, DOCTOR_A_ID, specialtyId, locationId, visit2Start, visit2End],
  );
  await pool.query(
    `INSERT INTO consultations (id, appointment_id, patient_user_id, doctor_user_id, status, started_at, ended_at)
     VALUES ($1, $2, $3, $4, 'completed', $5, $6) ON CONFLICT (id) DO NOTHING`,
    [VISIT_CONSULT_2, VISIT_APPT_2, patientId, DOCTOR_A_ID, visit2Start, visit2End],
  );

  // ---- transcript + report versions --------------------------------------------
  const transcriptText = "Synthetic consultation transcript for handoff testing. Patient reports improved headaches.";
  await pool.query(
    `INSERT INTO transcripts (id, consultation_id, source, language, status, created_by_user_id)
     VALUES ($1, $2, 'manual', 'en', 'approved', $3) ON CONFLICT (id) DO NOTHING`,
    [TRANSCRIPT, VISIT_CONSULT, DOCTOR_A_ID],
  );
  await pool.query(
    `INSERT INTO transcript_versions (id, transcript_id, version_number, content, content_format,
       is_doctor_edited, content_hash, review_decision, reviewed_by_user_id, reviewed_at)
     VALUES ($1, $2, 1, $3, 'plain_text', false, $4, 'approved', $5, now()) ON CONFLICT (id) DO NOTHING`,
    [TRANSCRIPT_V, TRANSCRIPT, transcriptText, sha256(transcriptText), DOCTOR_A_ID],
  );

  const reportSections = [
    { heading: "Visit Summary", body: "Synthetic follow-up consultation. Symptoms improved since the last visit." },
    { heading: "Instructions", body: "Continue current medication and return if symptoms worsen." },
  ];
  const reportContent = { schemaVersion: "v1", sections: reportSections };
  const reportText = reportSections.map((s) => `${s.heading}\n${s.body}`).join("\n\n");
  const reportHash = sha256(reportText);

  // published report (idempotent: once published it stays published)
  await pool.query(
    `INSERT INTO medical_reports (id, consultation_id, patient_user_id, doctor_user_id, report_type, status, publication_state)
     VALUES ($1, $2, $3, $4, 'report_1_patient_summary', 'released', 'unpublished') ON CONFLICT (id) DO NOTHING`,
    [PUB_REPORT, VISIT_CONSULT, patientId, DOCTOR_A_ID],
  );
  await pool.query(
    `INSERT INTO report_versions (id, report_id, version_number, content, content_schema_version,
       source_transcript_version_id, rendered_text, content_hash, review_decision, reviewed_by_user_id, reviewed_at)
     VALUES ($1, $2, 1, $3::jsonb, 'v1', $4, $5, $6, 'approved', $7, now()) ON CONFLICT (id) DO NOTHING`,
    [PUB_REPORT_V, PUB_REPORT, JSON.stringify(reportContent), TRANSCRIPT_V, reportText, reportHash, DOCTOR_A_ID],
  );
  await pool.query(
    `UPDATE medical_reports SET publication_state = 'published', published_version_id = $2,
       published_at = COALESCE(published_at, now()), published_by_user_id = COALESCE(published_by_user_id, $3)
     WHERE id = $1 AND publication_state <> 'published'`,
    [PUB_REPORT, PUB_REPORT_V, DOCTOR_A_ID],
  );

  // draft (unpublished) report — must not reach the patient
  await pool.query(
    `INSERT INTO medical_reports (id, consultation_id, patient_user_id, doctor_user_id, report_type, status, publication_state)
     VALUES ($1, $2, $3, $4, 'report_1_patient_summary', 'draft', 'unpublished') ON CONFLICT (id) DO NOTHING`,
    [DRAFT_REPORT, VISIT_CONSULT_2, patientId, DOCTOR_A_ID],
  );
  await pool.query(
    `INSERT INTO report_versions (id, report_id, version_number, content, content_schema_version,
       source_transcript_version_id, rendered_text, content_hash)
     VALUES ($1, $2, 1, $3::jsonb, 'v1', $4, $5, $6) ON CONFLICT (id) DO NOTHING`,
    [DRAFT_REPORT_V, DRAFT_REPORT, JSON.stringify({ schemaVersion: "v1", sections: [{ heading: "Draft", body: "Unpublished draft — must not be visible to the patient." }] }), TRANSCRIPT_V, "Draft report", sha256("draft")],
  );

  // ---- prescription (2 medications) ---------------------------------------------
  const recordedAt = new Date(Date.now() - 4 * 24 * 3600 * 1000);
  await pool.query(
    `INSERT INTO patient_medications (id, patient_user_id, medication_name, dosage, frequency, route,
       status, prescriber_user_id, source_type, created_by_user_id, recorded_at)
     VALUES ($1, $3, 'Metformin', '500 mg', 'Twice daily', 'Oral', 'active', $4, 'doctor_entered', $4, $5),
            ($2, $3, 'Atorvastatin', '20 mg', 'Once daily at night', 'Oral', 'active', $4, 'doctor_entered', $4, $5)`,
    [MED_1, MED_2, patientId, DOCTOR_A_ID, recordedAt],
  );

  // ---- lab result ---------------------------------------------------------------
  const orderedAt = new Date(Date.now() - 3 * 24 * 3600 * 1000);
  const completedAt = new Date(Date.now() - 2 * 24 * 3600 * 1000);
  await pool.query(
    `INSERT INTO test_orders (id, patient_user_id, ordered_by_doctor_user_id, consultation_id,
       test_name, priority, status, ordered_at, completed_at)
     VALUES ($1, $2, $3, $4, 'Complete Blood Count', 'routine', 'resulted', $5, $6)`,
    [LAB_ORDER, patientId, DOCTOR_A_ID, VISIT_CONSULT, orderedAt, completedAt],
  );
  await pool.query(
    `INSERT INTO test_results (id, test_order_id, analyte_name, value_text, value_numeric, unit,
       reference_range, abnormal_flag, result_status, resulted_at, resulted_by_user_id, source_type)
     VALUES ($1, $3, 'Hemoglobin', '13.5', 13.5, 'g/dL', '12.0-16.0', 'normal', 'final', $4, $5, 'doctor_entered'),
            ($2, $3, 'White Blood Cells', '11.2', 11.2, '10^3/uL', '4.0-10.0', 'high', 'final', $4, $5, 'doctor_entered')`,
    [LAB_R1, LAB_R2, LAB_ORDER, completedAt, DOCTOR_A_ID],
  );

  // ---- historical appointment with a doctor no longer in the directory ---------
  const ghostStart = new Date(Date.now() - 120 * 24 * 3600 * 1000);
  ghostStart.setUTCHours(9, 0, 0, 0);
  const ghostEnd = new Date(ghostStart.getTime() + 30 * 60000);
  await pool.query(
    `INSERT INTO appointments (id, patient_user_id, doctor_user_id, specialty_id, clinic_location_id,
       consultation_type, status, scheduled_start_at, scheduled_end_at, requested_at, reason,
       booked_by_user_id, confirmed_by_user_id, confirmed_at, completed_at, version, visit_type)
     VALUES ($1, $2, $3, $4, $5, 'in_person', 'completed', $6, $7, $6, 'Historical visit with a retired doctor',
       $2, $3, $6, $7, 1, 'consultation') ON CONFLICT (id) DO NOTHING`,
    [GHOST_APPT, patientId, GHOST_DOCTOR_ID, specialtyId, locationId, ghostStart, ghostEnd],
  );

  // ---- appointment proposal (fixture, not live AI) ------------------------------
  const proposedStart = new Date(Date.now() + 4 * 24 * 3600 * 1000);
  proposedStart.setUTCHours(10, 0, 0, 0);
  const proposedEnd = new Date(proposedStart.getTime() + 30 * 60000);
  await pool.query(
    `INSERT INTO appointment_proposals (id, patient_user_id, doctor_user_id, clinic_location_id,
       consultation_type, proposed_start_at, proposed_end_at, status, created_by_user_id)
     VALUES ($1, $2, $3, $4, 'in_person', $5, $6, 'proposed', $3)`,
    [PROPOSAL, patientId, DOCTOR_A_ID, locationId, proposedStart, proposedEnd],
  );

  console.log(JSON.stringify({
    patientId, doctorA: DOCTOR_A_ID, doctorB: DOCTOR_B_ID, staff: STAFF_ID,
    visitAppointment: VISIT_APPT, consultation: VISIT_CONSULT,
    publishedReport: PUB_REPORT, draftReport: DRAFT_REPORT,
    labOrder: LAB_ORDER, proposal: PROPOSAL,
  }));
}

main()
  .then(() => pool.end())
  .catch(async (error) => {
    console.error(error.message);
    await pool.end().catch(() => {});
    process.exit(1);
  });
