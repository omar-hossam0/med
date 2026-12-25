#!/usr/bin/env node
/**
 * Seeds a verified synthetic patient in a disposable test database for the
 * Playwright suite. Refuses to run against anything but a test database.
 *
 *   MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_ux node Backend/scripts/e2e-setup.js
 *
 * Credentials are synthetic and printed so the test runner can sign in.
 */
const pool = require("../config/db");
const authService = require("../services/authService");

const EMAIL = process.env.E2E_PATIENT_EMAIL || "e2e.patient@medora.test";
const PASSWORD = process.env.E2E_PATIENT_PASSWORD || "E2ePatient!2345";

// A second, brand-new patient with no appointments, documents or care team —
// used for the empty-state checks and for cross-patient isolation tests.
const NEW_EMAIL = process.env.E2E_NEW_PATIENT_EMAIL || "e2e.newpatient@medora.test";
const NEW_PASSWORD = process.env.E2E_NEW_PATIENT_PASSWORD || "E2ePatient!2345";

// Fixed synthetic patient id: the doctor browser suites link directly to this
// patient's chart and Medical AI context, so a fresh CI database must use the
// same id as an already-seeded developer database.
const PATIENT_A_ID = "aa3a1077-ec22-4e33-a870-13d368d808a3";

async function ensurePatient({ id, email, password, fullName, dateOfBirth, phone, gender }) {
  const existing = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
  let userId;
  if (existing.rowCount > 0) {
    userId = existing.rows[0].id;
  } else if (id) {
    // Direct insert with a fixed id (same shape as e2e-handoff-seed.js).
    const hash = await authService.hashPassword(password);
    await pool.query(
      `INSERT INTO users (id, full_name, email, password_hash, status, email_verified_at)
       VALUES ($1, $2, $3, $4, 'active', now())`,
      [id, fullName, email, hash],
    );
    await pool.query(
      `INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = 'patient'
       ON CONFLICT DO NOTHING`,
      [id],
    );
    await pool.query(
      `INSERT INTO patient_profiles (user_id, date_of_birth, phone, gender)
       VALUES ($1, $2, $3, $4) ON CONFLICT (user_id) DO NOTHING`,
      [id, dateOfBirth, phone, gender],
    );
    userId = id;
  } else {
    const result = await authService.registerPatient({
      fullName,
      email,
      password,
      dateOfBirth,
      phone,
      gender,
    });
    userId = result.user?.id || result.userId || result.id;
  }
  await pool.query("UPDATE users SET email_verified_at = COALESCE(email_verified_at, now()) WHERE email = $1", [email]);
  return userId;
}

async function main() {
  if (!pool.isTestDatabase) {
    throw new Error("Refusing to seed: target is not a disposable test database.");
  }
  const userId = await ensurePatient({
    id: PATIENT_A_ID,
    email: EMAIL,
    password: PASSWORD,
    fullName: "E2E Patient",
    dateOfBirth: "1990-01-01",
    phone: "+201000000000",
    gender: "female",
  });
  const newUserId = await ensurePatient({
    email: NEW_EMAIL,
    password: NEW_PASSWORD,
    fullName: "E2E New Patient",
    dateOfBirth: "1990-01-01",
    phone: "+201000000000",
    gender: "female",
  });
  console.log(JSON.stringify({
    email: EMAIL, password: PASSWORD, userId,
    newPatientEmail: NEW_EMAIL, newPatientPassword: NEW_PASSWORD, newUserId,
  }));
}

main()
  .then(() => pool.end())
  .catch(async (error) => {
    console.error(error.message);
    await pool.end().catch(() => {});
    process.exit(1);
  });
