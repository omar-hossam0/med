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

async function ensurePatient({ email, password, fullName }) {
  const existing = await pool.query("SELECT id FROM users WHERE email = $1", [email]);
  let userId;
  if (existing.rowCount > 0) {
    userId = existing.rows[0].id;
  } else {
    const result = await authService.registerPatient({
      fullName,
      email,
      password,
      dateOfBirth: "1990-01-01",
      phone: "+201000000000",
      gender: "female",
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
  const userId = await ensurePatient({ email: EMAIL, password: PASSWORD, fullName: "E2E Patient" });
  const newUserId = await ensurePatient({ email: NEW_EMAIL, password: NEW_PASSWORD, fullName: "E2E New Patient" });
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
