/**
 * Read-only-ish probe: validates the INSERT statements introduced by the
 * patient-backend completion pass inside a transaction that is always rolled
 * back. Nothing is persisted.
 *
 * Usage: node scripts/probe-patient-writes.js
 */
const pool = require("../config/testDb");

const DOCTOR = process.env.PROBE_DOCTOR_ID;
const PATIENT = process.env.PROBE_PATIENT_ID;
// The profile probe targets a user that has no patient_profiles row yet.
const PROFILE_USER = process.env.PROBE_PROFILE_USER_ID || DOCTOR;

async function main() {
  if (!DOCTOR || !PATIENT) {
    console.error("Set PROBE_DOCTOR_ID and PROBE_PATIENT_ID");
    process.exit(2);
  }
  const client = await pool.connect();
  let failures = 0;
  try {
    await client.query("BEGIN");

    // Each probe runs in its own SAVEPOINT so a failure cannot abort the
    // rest of the transaction.
    const probe = async (label, fn) => {
      await client.query("SAVEPOINT probe");
      try {
        await fn();
      } catch (err) {
        failures += 1;
        console.log(`FAIL ${label}:`, err.code, err.message);
      } finally {
        await client.query("ROLLBACK TO SAVEPOINT probe");
      }
    };

    // A) registration → patient_profiles with demographics
    await probe("patient_profiles insert", async () => {
      const res = await client.query(
        `INSERT INTO patient_profiles
           (user_id, date_of_birth, phone, gender, profile_completed_at)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING user_id, gender`,
        [PROFILE_USER, "1990-05-04", "+20 100 000 0000", "male", new Date()]
      );
      console.log("OK   patient_profiles insert:", JSON.stringify(res.rows[0]));
    });

    // B) appointment request insert (same column list as createAppointment)
    await probe("appointments insert", async () => {
      const sp = await client.query("SELECT id FROM specialties LIMIT 1");
      const res = await client.query(
        `INSERT INTO appointments
           (patient_user_id, doctor_user_id, specialty_id, clinic_location_id,
            consultation_type, status, requested_start_at, requested_end_at,
            reason, patient_notes, booked_by_user_id, version)
         VALUES ($1, $2, $3, $4, $5, 'requested', $6, $7, $8, $9, $1, 1)
         RETURNING id, status, version`,
        [
          PATIENT, DOCTOR, sp.rows[0].id, null, "in_person",
          "2026-12-02T09:00:00Z", "2026-12-02T09:30:00Z", "rollback probe", null,
        ]
      );
      console.log("OK   appointments insert:", JSON.stringify(res.rows[0]));
    });

    // C) notification insert used by follow_up proposal.created
    await probe("notifications insert", async () => {
      const res = await client.query(
        `INSERT INTO notifications
           (recipient_user_id, category, channel, title, body,
            related_entity_type, related_entity_id, status)
         VALUES ($1, 'appointment', 'in_app', $2, $3, 'follow_up', $4, 'sent')
         RETURNING id`,
        [PATIENT, "probe title", "probe body", "00000000-0000-4000-8000-0000000000bb"]
      );
      console.log("OK   notifications insert:", res.rowCount);
    });
  } finally {
    await client.query("ROLLBACK");
    const after = await client.query("SELECT count(*)::int AS c FROM appointments");
    console.log("after ROLLBACK appointments =", after.rows[0].c);
    client.release();
    await pool.end();
  }
  process.exit(failures === 0 ? 0 : 1);
}

main().catch(async (err) => {
  console.error("probe crashed:", err.message);
  process.exit(1);
});
