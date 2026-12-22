#!/usr/bin/env node
/**
 * Seeds the synthetic fixtures used by the final Doctor UX checks in a
 * DISPOSABLE test database only.
 *
 * Adds, without touching the Task 02 fixtures:
 *   - one COMPLETED appointment/consultation for Patient A with an approved
 *     transcript and no reports, so the report-generation failure/retry state
 *     can be exercised without creating new clinical rows;
 *   - one draft Structured Clinical Profile (report 2) on the existing
 *     report-review consultation, so the report review error state can be
 *     exercised on an unreviewed version.
 *
 * Idempotent: fixed synthetic ids, ON CONFLICT DO NOTHING.
 *
 *   MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_ux \
 *     node Backend/scripts/e2e-final-doctor-data.js
 */
const crypto = require("node:crypto");
const pool = require("../config/db");

const DOCTOR_A_EMAIL = "e2e.doctor@medora.test";
const PATIENT_A_EMAIL = "e2e.patient@medora.test";
const PATIENT_C_EMAIL = "e2e.patientc@medora.test";

const APPT_FINAL_GEN = "e2e00000-0000-4000-8000-000000000207";
const CONSULT_FINAL_GEN = "e2e00000-0000-4000-8000-000000000217";
const FINAL_TRANSCRIPT = "e2e00000-0000-4000-8000-000000000227";
const FINAL_TRANSCRIPT_V = "e2e00000-0000-4000-8000-000000000228";

const CONSENT_A = "e2e00000-0000-4000-8000-000000000237";
const CONSENT_B = "e2e00000-0000-4000-8000-000000000238";
const CONSENT_C = "e2e00000-0000-4000-8000-000000000239";

const REVIEW_TRANSCRIPT_V = "e2e00000-0000-4000-8000-000000000222";
const REVIEW_CONSULT = "e2e00000-0000-4000-8000-000000000213";
const DRAFT_REPORT_2 = "e2e00000-0000-4000-8000-000000000225";
const DRAFT_REPORT_2_V = "e2e00000-0000-4000-8000-000000000226";

const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");

async function userId(email) {
  const { rows } = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
  if (rows.length === 0) throw new Error(`Missing synthetic user ${email}. Run e2e-setup.js first.`);
  return rows[0].id;
}

async function main() {
  if (!pool.isTestDatabase) {
    throw new Error("Refusing to seed: target is not a disposable test database.");
  }

  const doctorA = await userId(DOCTOR_A_EMAIL);
  const patientA = await userId(PATIENT_A_EMAIL);
  const patientC = await userId(PATIENT_C_EMAIL);

  const spec = await pool.query(
    "SELECT specialty_id FROM doctor_profiles WHERE user_id = $1",
    [doctorA],
  );
  const specialtyId =
    spec.rows[0]?.specialty_id ??
    (await pool.query("SELECT id FROM specialties ORDER BY name LIMIT 1")).rows[0].id;
  const locationId = (
    await pool.query("SELECT id FROM clinic_locations ORDER BY name LIMIT 1")
  ).rows[0].id;

  // ---- completed visit with an approved transcript and no reports ------------
  await pool.query(
    `INSERT INTO appointments
       (id, patient_user_id, doctor_user_id, specialty_id, clinic_location_id, consultation_type,
        status, scheduled_start_at, scheduled_end_at, requested_at, reason, booked_by_user_id,
        confirmed_by_user_id, confirmed_at, checked_in_at, waiting_at, completed_at, version, visit_type)
     VALUES ($1, $2, $3, $4, $5, 'in_person', 'completed',
             now() - interval '110 minutes', now() - interval '80 minutes',
             now() - interval '2 hours', 'Synthetic final report-generation check', $2, $3, now() - interval '2 hours',
             now() - interval '105 minutes', now() - interval '100 minutes', now() - interval '70 minutes', 1, 'consultation')
     ON CONFLICT (id) DO UPDATE SET
       patient_user_id = EXCLUDED.patient_user_id, doctor_user_id = EXCLUDED.doctor_user_id,
       status = 'completed', version = 1, cancelled_at = NULL, cancelled_by_user_id = NULL,
       completed_at = now() - interval '70 minutes',
       checked_in_at = now() - interval '105 minutes', waiting_at = now() - interval '100 minutes'`,
    [APPT_FINAL_GEN, patientA, doctorA, specialtyId, locationId],
  );

  await pool.query(
    `INSERT INTO consultations (id, appointment_id, patient_user_id, doctor_user_id, status, started_at, ended_at)
     VALUES ($1, $2, $3, $4, 'completed', now() - interval '100 minutes', now() - interval '70 minutes')
     ON CONFLICT (id) DO UPDATE SET status = 'completed',
       patient_user_id = EXCLUDED.patient_user_id, doctor_user_id = EXCLUDED.doctor_user_id,
       started_at = now() - interval '100 minutes', ended_at = now() - interval '70 minutes'`,
    [CONSULT_FINAL_GEN, APPT_FINAL_GEN, patientA, doctorA],
  );

  await pool.query(
    `INSERT INTO consultation_consents
       (id, consultation_id, patient_user_id, consent_type, status, method, recorded_by_user_id, granted_at)
     VALUES ($1, $2, $3, 'audio_recording', 'granted', 'in_person_verbal', $4, now() - interval '100 minutes'),
            ($5, $2, $3, 'transcription', 'granted', 'in_person_verbal', $4, now() - interval '100 minutes'),
            ($6, $2, $3, 'ai_assisted_documentation', 'granted', 'in_person_verbal', $4, now() - interval '100 minutes')
     ON CONFLICT (consultation_id, consent_type) DO NOTHING`,
    [CONSENT_A, CONSULT_FINAL_GEN, patientA, doctorA, CONSENT_B, CONSENT_C],
  );

  const finalTranscriptText =
    "Doctor: Your synthetic results are stable.\nPatient: No new symptoms since the last visit.";
  await pool.query(
    `INSERT INTO transcripts (id, consultation_id, source, language, status, created_by_user_id)
     VALUES ($1, $2, 'manual', 'en', 'approved', $3)
     ON CONFLICT (id) DO NOTHING`,
    [FINAL_TRANSCRIPT, CONSULT_FINAL_GEN, doctorA],
  );
  await pool.query(
    `INSERT INTO transcript_versions (id, transcript_id, version_number, content, content_format,
       is_doctor_edited, content_hash, review_decision, reviewed_by_user_id, reviewed_at)
     VALUES ($1, $2, 1, $3, 'plain_text', false, $4, 'approved', $5, now() - interval '80 minutes')
     ON CONFLICT (id) DO NOTHING`,
    [FINAL_TRANSCRIPT_V, FINAL_TRANSCRIPT, finalTranscriptText, sha256(finalTranscriptText), doctorA],
  );

  // A completed visit must not keep stale reports from a previous run.
  await pool.query("DELETE FROM medical_reports WHERE consultation_id = $1", [CONSULT_FINAL_GEN]);

  // ---- draft Structured Clinical Profile on the review consultation ---------
  const reportSections = [
    { title: "Conditions", content: "Hypertension — stable on current medication." },
    { title: "Medications", content: "Continue the current dose; review in four weeks." },
  ];
  const reportText = reportSections
    .map((section) => `${section.title}\n${section.content}`)
    .join("\n\n");
  await pool.query(
    `INSERT INTO medical_reports
       (id, consultation_id, patient_user_id, doctor_user_id, report_type, status, publication_state)
     VALUES ($1, $2, $3, $4, 'report_2_structured_profile', 'draft', 'unpublished')
     ON CONFLICT (id) DO NOTHING`,
    [DRAFT_REPORT_2, REVIEW_CONSULT, patientC, doctorA],
  );
  await pool.query(
    `INSERT INTO report_versions (id, report_id, version_number, content, content_schema_version,
       source_transcript_version_id, rendered_text, content_hash)
     VALUES ($1, $2, 1, $3::jsonb, 'v1', $4, $5, $6)
     ON CONFLICT (id) DO NOTHING`,
    [
      DRAFT_REPORT_2_V,
      DRAFT_REPORT_2,
      JSON.stringify({ schemaVersion: "v1", sections: reportSections }),
      REVIEW_TRANSCRIPT_V,
      reportText,
      sha256(reportText),
    ],
  );

  console.log(
    JSON.stringify({
      doctorA,
      patientA,
      patientC,
      finalGeneration: { appointment: APPT_FINAL_GEN, consultation: CONSULT_FINAL_GEN },
      draftReport2: { report: DRAFT_REPORT_2, version: DRAFT_REPORT_2_V },
    }),
  );
}

main()
  .then(() => pool.end())
  .catch(async (error) => {
    console.error(error.message);
    await pool.end().catch(() => {});
    process.exit(1);
  });
