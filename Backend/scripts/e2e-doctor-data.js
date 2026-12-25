#!/usr/bin/env node
/**
 * Seeds synthetic Doctor-workspace fixtures in a DISPOSABLE test database.
 *
 * Everything here is synthetic and idempotent. It never touches a non-test
 * database (pool.isTestDatabase guard) and never deletes rows outside the
 * fixed `e2e00000-…-0000000002xx` id range owned by this script.
 *
 *   Doctor A (e2e.doctor@medora.test)
 *     - completed appointment today          (Patient A, earlier)
 *     - waiting appointment today            (Patient A, checked in → waiting queue)
 *     - in-progress appointment + encounter  (Patient B, consents granted → active card)
 *     - in-progress appointment + encounter  (Patient C, approved transcript + draft
 *                                             report awaiting review)
 *     - future confirmed appointment         (Patient A, owned by e2e-patient-data.js)
 *   Doctor B (e2e.doctor2@medora.test)
 *     - waiting appointment today            (Patient C, own patient only)
 *
 *   MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_ux \
 *     node Backend/scripts/e2e-doctor-data.js
 */
const crypto = require("node:crypto");
const pool = require("../config/db");

const DOCTOR_A_EMAIL = "e2e.doctor@medora.test";
const DOCTOR_B_EMAIL = "e2e.doctor2@medora.test";
const PATIENT_A_EMAIL = "e2e.patient@medora.test";
const PATIENT_B_EMAIL = "e2e.newpatient@medora.test";
const PATIENT_C_EMAIL = "e2e.patientc@medora.test";
// Dedicated patient for the active consultation. e2e.newpatient is deliberately
// kept empty — the existing Patient-task suite uses it as the "brand new" user.
const PATIENT_D_EMAIL = "e2e.patientd@medora.test";
const PATIENT_D_ID = "e2e00000-0000-4000-8000-0000000000d5";
const PASSWORD = "E2ePatient!2345";

const APPT_DONE = "e2e00000-0000-4000-8000-000000000201";
const APPT_WAITING = "e2e00000-0000-4000-8000-000000000202";
const APPT_ACTIVE = "e2e00000-0000-4000-8000-000000000203";
const APPT_REVIEW = "e2e00000-0000-4000-8000-000000000204";
const APPT_DOCTOR_B = "e2e00000-0000-4000-8000-000000000205";
const APPT_CONFIRM = "e2e00000-0000-4000-8000-000000000206";

const CONSULT_DONE = "e2e00000-0000-4000-8000-000000000211";
const CONSULT_ACTIVE = "e2e00000-0000-4000-8000-000000000212";
const CONSULT_REVIEW = "e2e00000-0000-4000-8000-000000000213";

const REVIEW_TRANSCRIPT = "e2e00000-0000-4000-8000-000000000221";
const REVIEW_TRANSCRIPT_V = "e2e00000-0000-4000-8000-000000000222";
const REVIEW_REPORT = "e2e00000-0000-4000-8000-000000000223";
const REVIEW_REPORT_V = "e2e00000-0000-4000-8000-000000000224";

const CONSENT_1 = "e2e00000-0000-4000-8000-000000000231";
const CONSENT_2 = "e2e00000-0000-4000-8000-000000000232";
const CONSENT_3 = "e2e00000-0000-4000-8000-000000000233";
const CONSENT_4 = "e2e00000-0000-4000-8000-000000000234";
const CONSENT_5 = "e2e00000-0000-4000-8000-000000000235";
const CONSENT_6 = "e2e00000-0000-4000-8000-000000000236";

const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");

async function userId(email) {
  const { rows } = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
  if (rows.length === 0) throw new Error(`Missing synthetic user ${email}. Run e2e-setup.js first.`);
  return rows[0].id;
}

async function care(patientId, doctorId, appointmentId) {
  const existing = await pool.query(
    "SELECT id FROM care_relationships WHERE patient_user_id = $1 AND doctor_user_id = $2",
    [patientId, doctorId],
  );
  if (existing.rowCount > 0) return;
  await pool.query(
    `INSERT INTO care_relationships
       (patient_user_id, doctor_user_id, source, source_appointment_id, granted_by_user_id, status)
     VALUES ($1, $2, 'appointment', $3, $2, 'active')`,
    [patientId, doctorId, appointmentId],
  );
}

async function upsertAppointment({ id, patientId, doctorId, specialtyId, locationId, status, startSql, minutes, reason, visitType }) {
  if (!["confirmed", "waiting", "in_progress", "completed"].includes(status)) throw new Error("Unexpected status");
  const checks = {
    confirmed: "checked_in_at = NULL, waiting_at = NULL, completed_at = NULL",
    waiting: "checked_in_at = now() - interval '12 minutes', waiting_at = now() - interval '10 minutes'",
    in_progress: "checked_in_at = now() - interval '20 minutes', waiting_at = now() - interval '18 minutes'",
    completed: "completed_at = now() - interval '30 minutes'",
  }[status];

  await pool.query(
    `INSERT INTO appointments
       (id, patient_user_id, doctor_user_id, specialty_id, clinic_location_id, consultation_type,
        status, scheduled_start_at, scheduled_end_at, requested_at, reason, booked_by_user_id,
        confirmed_by_user_id, confirmed_at, completed_at, version, visit_type)
     VALUES ($1, $2, $3, $4, $5, 'in_person', '${status}', ${startSql}, ${startSql} + ($6 || ' minutes')::interval,
             now(), $7, $2, $3, now(),
             ${status === "completed" ? "now() - interval '30 minutes'" : "NULL"}, 1, $8)
     ON CONFLICT (id) DO UPDATE SET
       patient_user_id = EXCLUDED.patient_user_id, doctor_user_id = EXCLUDED.doctor_user_id,
       status = EXCLUDED.status, scheduled_start_at = EXCLUDED.scheduled_start_at,
       scheduled_end_at = EXCLUDED.scheduled_end_at, reason = EXCLUDED.reason,
       version = 1, cancelled_at = NULL, cancelled_by_user_id = NULL,
       completed_at = ${status === "completed" ? "now() - interval '30 minutes'" : "NULL"}`,
    [id, patientId, doctorId, specialtyId, locationId, minutes, reason, visitType],
  );
  await pool.query(`UPDATE appointments SET ${checks} WHERE id = $1`, [id]);
}

async function upsertConsultation({ id, appointmentId, patientId, doctorId, status }) {
  if (!["in_progress", "completed"].includes(status)) throw new Error("Unexpected consultation status");
  const ended = status === "completed" ? "now() - interval '2 minutes'" : "NULL";
  const reset = status === "completed"
    ? "started_at = now() - interval '55 minutes', ended_at = now() - interval '30 minutes'"
    : "started_at = now() - interval '8 minutes', ended_at = NULL";
  await pool.query(
    `INSERT INTO consultations (id, appointment_id, patient_user_id, doctor_user_id, status, started_at, ended_at)
     VALUES ($1, $2, $3, $4, '${status}', now() - interval '8 minutes', ${ended})
     ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status,
       patient_user_id = EXCLUDED.patient_user_id, doctor_user_id = EXCLUDED.doctor_user_id,
       ${reset}`,
    [id, appointmentId, patientId, doctorId],
  );
}

async function main() {
  if (!pool.isTestDatabase) throw new Error("Refusing to seed: target is not a disposable test database.");

  const doctorA = await userId(DOCTOR_A_EMAIL);
  const doctorB = await userId(DOCTOR_B_EMAIL);
  const patientA = await userId(PATIENT_A_EMAIL);
  const patientB = await userId(PATIENT_B_EMAIL);
  const patientC = await userId(PATIENT_C_EMAIL);

  await pool.query(
    `INSERT INTO users (id, full_name, email, password_hash, status, email_verified_at)
     VALUES ($1, 'E2E Fourth Patient', $2, $3, 'active', now())
     ON CONFLICT (id) DO UPDATE SET full_name = EXCLUDED.full_name, status = 'active',
       email_verified_at = COALESCE(users.email_verified_at, now())`,
    [PATIENT_D_ID, PATIENT_D_EMAIL, await require("../services/authService").hashPassword(PASSWORD)],
  );
  await pool.query(
    `INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = 'patient'
     ON CONFLICT DO NOTHING`,
    [PATIENT_D_ID],
  );
  await pool.query(
    `INSERT INTO patient_profiles (user_id, date_of_birth, phone, gender)
     VALUES ($1, '1990-04-04', '+201000000004', 'female') ON CONFLICT (user_id) DO NOTHING`,
    [PATIENT_D_ID],
  );
  const patientD = PATIENT_D_ID;

  const spec = await pool.query(
    `SELECT dp.specialty_id FROM doctor_profiles dp WHERE dp.user_id = $1`, [doctorA]);
  const specialtyId = spec.rows[0]?.specialty_id
    ?? (await pool.query("SELECT id FROM specialties ORDER BY name LIMIT 1")).rows[0].id;
  const loc = await pool.query("SELECT id FROM clinic_locations ORDER BY name LIMIT 1");
  const locationId = loc.rows[0].id;

  // ---- appointments (relative to "now" so they always land on today) ----------
  await upsertAppointment({
    id: APPT_DONE, patientId: patientA, doctorId: doctorA, specialtyId, locationId,
    status: "completed", startSql: "now() - interval '55 minutes'", minutes: 25,
    reason: "Synthetic morning follow-up", visitType: "follow_up",
  });
  await upsertAppointment({
    id: APPT_WAITING, patientId: patientA, doctorId: doctorA, specialtyId, locationId,
    status: "waiting", startSql: "now() - interval '15 minutes'", minutes: 30,
    reason: "Synthetic blood-pressure review", visitType: "follow_up",
  });
  await upsertAppointment({
    id: APPT_ACTIVE, patientId: patientD, doctorId: doctorA, specialtyId, locationId,
    status: "in_progress", startSql: "now() - interval '8 minutes'", minutes: 30,
    reason: "Synthetic active consultation", visitType: "consultation",
  });
  await upsertAppointment({
    id: APPT_REVIEW, patientId: patientC, doctorId: doctorA, specialtyId, locationId,
    status: "in_progress", startSql: "now() - interval '40 minutes'", minutes: 30,
    reason: "Synthetic report-review visit", visitType: "consultation",
  });
  await upsertAppointment({
    id: APPT_DOCTOR_B, patientId: patientC, doctorId: doctorB, specialtyId, locationId,
    status: "waiting", startSql: "now() - interval '10 minutes'", minutes: 30,
    reason: "Synthetic second-doctor visit", visitType: "consultation",
  });
  // The check-in journey starts from a clean confirmed appointment: drop any
  // consent/consultation left by a previous run so the transition is valid.
  await pool.query(
    `DELETE FROM consultation_consents WHERE consultation_id IN
       (SELECT id FROM consultations WHERE appointment_id = $1)`,
    [APPT_CONFIRM],
  );
  await pool.query(
    `DELETE FROM consultations c WHERE c.appointment_id = $1
       AND NOT EXISTS (SELECT 1 FROM transcripts t WHERE t.consultation_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM medical_reports r WHERE r.consultation_id = c.id)`,
    [APPT_CONFIRM],
  );
  await pool.query(
    `DELETE FROM consultation_consents WHERE consultation_id IN
       (SELECT id FROM consultations WHERE appointment_id = $1)`,
    [APPT_CONFIRM],
  );

  // Confirmed, not yet checked in: the receptionist check-in journey starts here.
  await upsertAppointment({
    id: APPT_CONFIRM, patientId: patientA, doctorId: doctorA, specialtyId, locationId,
    status: "confirmed", startSql: "now() + interval '50 minutes'", minutes: 30,
    reason: "Synthetic check-in journey visit", visitType: "consultation",
  });

  // ---- encounters ---------------------------------------------------------------
  await upsertConsultation({ id: CONSULT_DONE, appointmentId: APPT_DONE, patientId: patientA, doctorId: doctorA, status: "completed" });
  await upsertConsultation({ id: CONSULT_ACTIVE, appointmentId: APPT_ACTIVE, patientId: patientD, doctorId: doctorA, status: "in_progress" });
  await upsertConsultation({ id: CONSULT_REVIEW, appointmentId: APPT_REVIEW, patientId: patientC, doctorId: doctorA, status: "in_progress" });

  // ---- consent on the active encounter (so it resumes at Recording) ------------
  await pool.query(
    `INSERT INTO consultation_consents
       (id, consultation_id, patient_user_id, consent_type, status, method, recorded_by_user_id, granted_at)
     VALUES ($1, $2, $3, 'audio_recording', 'granted', 'in_person_verbal', $4, now() - interval '6 minutes'),
            ($5, $2, $3, 'transcription', 'granted', 'in_person_verbal', $4, now() - interval '6 minutes'),
            ($6, $2, $3, 'ai_assisted_documentation', 'granted', 'in_person_verbal', $4, now() - interval '6 minutes')
     ON CONFLICT (consultation_id, consent_type) DO NOTHING`,
    [CONSENT_1, CONSULT_ACTIVE, patientD, doctorA, CONSENT_2, CONSENT_6],
  );

  // Consent for the report-review encounter, so its stage is the report review.
  await pool.query(
    `INSERT INTO consultation_consents
       (id, consultation_id, patient_user_id, consent_type, status, method, recorded_by_user_id, granted_at)
     VALUES ($1, $2, $3, 'audio_recording', 'granted', 'in_person_verbal', $4, now() - interval '38 minutes'),
            ($5, $2, $3, 'transcription', 'granted', 'in_person_verbal', $4, now() - interval '38 minutes'),
            ($6, $2, $3, 'ai_assisted_documentation', 'granted', 'in_person_verbal', $4, now() - interval '38 minutes')
     ON CONFLICT (consultation_id, consent_type) DO NOTHING`,
    [CONSENT_3, CONSULT_REVIEW, patientC, doctorA, CONSENT_4, CONSENT_5],
  );

  // ---- approved transcript + draft report awaiting review (Patient C) ----------
  const transcriptText =
    "Doctor: Your blood pressure readings look stable this week.\nPatient: I have had no headaches since the dose change.";
  await pool.query(
    `INSERT INTO transcripts (id, consultation_id, source, language, status, created_by_user_id)
     VALUES ($1, $2, 'manual', 'en', 'approved', $3)
     ON CONFLICT (id) DO NOTHING`,
    [REVIEW_TRANSCRIPT, CONSULT_REVIEW, doctorA],
  );
  await pool.query(
    `INSERT INTO transcript_versions (id, transcript_id, version_number, content, content_format,
       is_doctor_edited, content_hash, review_decision, reviewed_by_user_id, reviewed_at)
     VALUES ($1, $2, 1, $3, 'plain_text', false, $4, 'approved', $5, now() - interval '3 minutes')
     ON CONFLICT (id) DO NOTHING`,
    [REVIEW_TRANSCRIPT_V, REVIEW_TRANSCRIPT, transcriptText, sha256(transcriptText), doctorA],
  );
  await pool.query(
    `INSERT INTO medical_reports (id, consultation_id, patient_user_id, doctor_user_id, report_type, status, publication_state)
     VALUES ($1, $2, $3, $4, 'report_1_patient_summary', 'draft', 'unpublished')
     ON CONFLICT (id) DO NOTHING`,
    [REVIEW_REPORT, CONSULT_REVIEW, patientC, doctorA],
  );
  const reportSections = [
    { heading: "Summary", body: "Blood pressure readings are stable. No headaches since the dose change." },
    { heading: "Next steps", body: "Continue the current medication and review again in four weeks." },
  ];
  const reportText = reportSections.map((s) => `${s.heading}\n${s.body}`).join("\n\n");
  await pool.query(
    `INSERT INTO report_versions (id, report_id, version_number, content, content_schema_version,
       source_transcript_version_id, rendered_text, content_hash)
     VALUES ($1, $2, 1, $3::jsonb, 'v1', $4, $5, $6)
     ON CONFLICT (id) DO NOTHING`,
    [REVIEW_REPORT_V, REVIEW_REPORT, JSON.stringify({ schemaVersion: "v1", sections: reportSections }),
     REVIEW_TRANSCRIPT_V, reportText, sha256(reportText)],
  );

  // ---- care relationships so the charts are legitimately accessible ------------
  // e2e.newpatient is intentionally left with no care relationship: the Patient
  // task suite uses it as the brand-new empty-state fixture.
  await pool.query(
    "DELETE FROM care_relationships WHERE patient_user_id = $1 AND doctor_user_id = $2",
    [patientB, doctorA],
  );
  await care(patientA, doctorA, APPT_WAITING);
  await care(patientC, doctorA, APPT_REVIEW);
  await care(patientC, doctorB, APPT_DOCTOR_B);
  await care(patientA, doctorA, APPT_CONFIRM);

  console.log(JSON.stringify({
    doctorA, doctorB, patientA, patientB, patientC, patientD,
    appointments: { done: APPT_DONE, waiting: APPT_WAITING, active: APPT_ACTIVE, review: APPT_REVIEW, doctorB: APPT_DOCTOR_B, confirm: APPT_CONFIRM },
    consultations: { done: CONSULT_DONE, active: CONSULT_ACTIVE, review: CONSULT_REVIEW },
  }));
}

main()
  .then(() => pool.end())
  .catch(async (error) => {
    console.error(error.message);
    await pool.end().catch(() => {});
    process.exit(1);
  });
