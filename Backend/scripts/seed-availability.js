#!/usr/bin/env node

/**
 * Medora — opt-in doctor-availability seed
 *
 * Slot generation reads `doctor_availability`. With that table empty the
 * booking wizard correctly returns no slots, which means neither the patient
 * flow nor the receptionist flow can be demonstrated. This script writes a
 * baseline week so slots exist.
 *
 * It is deliberately hard to run by accident:
 *
 *   • does nothing without --confirm
 *   • refuses to run when NODE_ENV=production
 *   • refuses a non-local database host unless --allow-remote is passed
 *   • prints the exact target host/database before writing
 *   • skips any doctor who already has an active window, so re-running is safe
 *
 * It writes availability ONLY. It creates no appointments, no patients and no
 * accounts — those are the doctor's real schedule and the clinic's real work.
 *
 * Why raw SQL rather than doctorService: those endpoints are hard-scoped to the
 * authenticated doctor (`WHERE doctor_user_id = $actorId`), so an operator
 * cannot create another doctor's hours through them by design. A seed run has
 * no doctor session, so `created_by_user_id` is left NULL to say plainly that
 * this was not a doctor action.
 *
 * Usage:
 *   node scripts/seed-availability.js                 # dry run, prints the plan
 *   node scripts/seed-availability.js --confirm       # writes
 */

const pool = require("../config/db");

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1", "[::1]"];

/**
 * The baseline week: every day, 09:00–17:00, 30-minute slots, in person or
 * online. Seven days is deliberate — a seeded clinic that is closed on the day
 * someone opens the wizard looks exactly like the bug this script exists to
 * fix. A real doctor narrows this through POST /api/doctor/availability.
 */
const BASELINE = {
  weekdays: [0, 1, 2, 3, 4, 5, 6],
  startTime: "09:00",
  endTime: "17:00",
  slotMinutes: 30,
  consultationType: "both",
};

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const argv = process.argv.slice(2);
const confirmed = argv.includes("--confirm");
const allowRemote = argv.includes("--allow-remote");

function abort(message) {
  console.error(`\n[seed-availability] ${message}\n`);
  process.exit(1);
}

async function main() {
  const host = process.env.DB_HOST || "localhost";
  const port = process.env.DB_PORT || "5432";
  const database = process.env.DB_NAME || "medora_db";

  console.log("\nMedora — doctor availability seed");
  console.log(`Target : ${host}:${port}/${database}`);
  console.log(`Mode   : ${confirmed ? "WRITE" : "dry run (no changes)"}`);

  if (process.env.NODE_ENV === "production") {
    abort("Refusing to run with NODE_ENV=production.");
  }
  if (!LOCAL_HOSTS.includes(host) && !allowRemote) {
    abort(`Refusing to write to a non-local host (${host}). Pass --allow-remote if that is intended.`);
  }

  // Only doctors who can actually be booked: active account, verified profile,
  // and a specialty (a booking without one is refused at creation time).
  const { rows: doctors } = await pool.query(
    `SELECT u.id, u.full_name, dp.primary_location_id, s.name AS specialty
       FROM users u
       JOIN user_roles ur ON ur.user_id = u.id
       JOIN roles r       ON r.id = ur.role_id AND r.name = 'doctor'
       JOIN doctor_profiles dp ON dp.user_id = u.id
       JOIN specialties s      ON s.id = dp.specialty_id
      WHERE u.status = 'active'
        AND dp.verification_status = 'verified'
      ORDER BY u.full_name`
  );

  if (doctors.length === 0) {
    abort("No active, verified doctors found. Seed the workforce first (npm run db:seed:demo).");
  }

  const { rows: locations } = await pool.query(
    `SELECT id, name, timezone FROM clinic_locations WHERE is_active ORDER BY name`
  );
  if (locations.length === 0) {
    abort("No active clinic location exists; availability cannot be attached to one.");
  }
  const fallbackLocation = locations[0];

  const plan = [];
  for (const doctor of doctors) {
    const locationId = doctor.primary_location_id || fallbackLocation.id;
    const { rows: existing } = await pool.query(
      `SELECT count(*)::int AS n FROM doctor_availability
        WHERE doctor_user_id = $1 AND is_active`,
      [doctor.id]
    );
    plan.push({
      doctor,
      locationId,
      locationName:
        locations.find((row) => row.id === locationId)?.name || fallbackLocation.name,
      existingWindows: existing[0].n,
    });
  }

  console.log("\nPlan:");
  for (const item of plan) {
    const state = item.existingWindows > 0
      ? `skip — already has ${item.existingWindows} active window(s)`
      : `add ${BASELINE.weekdays.length} window(s) at ${item.locationName}`;
    console.log(`  ${item.doctor.full_name.padEnd(28)} ${item.doctor.specialty.padEnd(18)} ${state}`);
  }

  const pending = plan.filter((item) => item.existingWindows === 0);
  const totalWindows = pending.length * BASELINE.weekdays.length;
  console.log(
    `\n${pending.length} doctor(s) need availability; ${totalWindows} window(s) to insert.`
  );

  if (!confirmed) {
    console.log("\nDry run — nothing written. Re-run with --confirm to apply.\n");
    return;
  }
  if (pending.length === 0) {
    console.log("\nNothing to do.\n");
    return;
  }

  let inserted = 0;
  for (const item of pending) {
    for (const weekday of BASELINE.weekdays) {
      const { rowCount } = await pool.query(
        `INSERT INTO doctor_availability
           (doctor_user_id, clinic_location_id, weekday, start_time, end_time,
            slot_minutes, consultation_type, effective_from, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_DATE, true)
         ON CONFLICT DO NOTHING`,
        [
          item.doctor.id,
          item.locationId,
          weekday,
          BASELINE.startTime,
          BASELINE.endTime,
          BASELINE.slotMinutes,
          BASELINE.consultationType,
        ]
      );
      inserted += rowCount;
    }
  }

  console.log(`\nInserted ${inserted} availability window(s).`);
  console.log(
    `Baseline: ${WEEKDAY_LABELS.join(", ")} ${BASELINE.startTime}–${BASELINE.endTime}, ` +
      `${BASELINE.slotMinutes}-minute slots, ${BASELINE.consultationType}.`
  );
  console.log("Slot generation should now return times for these doctors.\n");
}

main()
  .catch((err) => {
    console.error(`\n[seed-availability] failed: ${err.message}\n`);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
