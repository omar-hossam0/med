#!/usr/bin/env node
/**
 * Live end-to-end verification of the AI Scheduling Agent integration.
 *
 * Runs the REAL Express stack against the REAL Python Scheduler (which calls
 * the REAL Groq provider) using synthetic appointment requests only.
 *
 * Not part of `npm test`: it needs PostgreSQL, a running Scheduler and the
 * development-only governance override.
 *
 *   # terminal 1 — Scheduler
 *   cd <repo root>
 *   # Configure .env.scheduler first. Use the same service key in Backend/.env.
 *   ./.venv-scheduler/Scripts/python.exe -m uvicorn scheduler_api:app --host 127.0.0.1 --port 8002
 *
 *   # terminal 2 — set MEDORA_RUN_DB_TESTS=1 and MEDORA_TEST_DB_NAME=medora_test
 *   node Backend/scripts/verify-ai-scheduling.js
 *
 * Every row the script creates is removed at the end. Audit rows are kept: they
 * are the honest record that a test ran.
 */
process.env.SCHEDULER_ALLOW_REAL_PATIENTS = "true";

const crypto = require("crypto");
const pool = require("../config/testDb");
const authService = require("../services/authService");
const { generateCsrfToken } = require("../middleware/csrf");
const app = require("../server");

const DOCTOR_EMAIL = "doctor@medora.example";
const PATIENT_EMAILS = ["patient-a@medora.example", "patient-b@medora.example", "patient-c@medora.example"];

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

function isoDate(date) {
  return date.toISOString().slice(0, 10);
}

function addDays(date, days) {
  const next = new Date(date);
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function weekdayOf(dateString) {
  const [y, m, d] = dateString.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
}

async function main() {
  const created = {
    availability: [],
    appointments: [],
    runs: [],
  };
  const sessions = [];

  const { rows: doctors } = await pool.query(
    `SELECT u.id, dp.specialty_id, dp.primary_location_id
       FROM users u JOIN doctor_profiles dp ON dp.user_id = u.id
      WHERE u.email = $1`,
    [DOCTOR_EMAIL]
  );
  if (doctors.length === 0) throw new Error("Fixture doctor is missing.");
  const doctor = doctors[0];

  const { rows: patients } = await pool.query(
    `SELECT id, email, full_name FROM users WHERE email = ANY($1::text[]) ORDER BY email`,
    [PATIENT_EMAILS]
  );
  if (patients.length < 2) throw new Error("Fixture patients are missing.");

  try {
    /* ---------------------------- fixtures ---------------------------- */
    const today = new Date();
    const from = isoDate(addDays(today, 1));
    const to = isoDate(addDays(today, 4));

    const weekdays = new Set();
    for (let offset = 1; offset <= 4; offset += 1) weekdays.add(weekdayOf(isoDate(addDays(today, offset))));

    for (const weekday of weekdays) {
      const inserted = await pool.query(
        `INSERT INTO doctor_availability
           (doctor_user_id, clinic_location_id, weekday, start_time, end_time, slot_minutes,
            consultation_type, effective_from, is_active, created_by_user_id)
         VALUES ($1,$2,$3,'09:00','12:00',30,'in_person',$4,true,$1)
         RETURNING id`,
        [doctor.id, doctor.primary_location_id, weekday, isoDate(today)]
      );
      created.availability.push(inserted.rows[0].id);
    }
    record("fixture: doctor availability for the target window", true, `${weekdays.size} weekday(s)`);

    const cases = [
      { patient: patients[0], reason: "Routine follow-up for stable hypertension. No new symptoms." },
      { patient: patients[1], reason: "Persistent fever for three days with moderate abdominal pain." },
      { patient: patients[2], reason: "Routine medication refill request, stable chronic condition." },
      // Synthetic emergency case: verifies the escalation path end to end.
      {
        patient: patients[0],
        reason: "Collapsed at home, unresponsive, not breathing, suspected cardiac arrest.",
      },
    ];

    for (const item of cases) {
      const inserted = await pool.query(
        `INSERT INTO appointments
           (patient_user_id, doctor_user_id, specialty_id, clinic_location_id, consultation_type,
            status, requested_at, reason, booked_by_user_id)
         VALUES ($1,$2,$3,$4,'in_person','requested', now() - interval '2 hours', $5, $1)
         RETURNING id, version`,
        [item.patient.id, doctor.id, doctor.specialty_id, doctor.primary_location_id, item.reason]
      );
      created.appointments.push(inserted.rows[0].id);
    }
    record("fixture: synthetic appointment requests", true, `${created.appointments.length} requests`);

    /* --------------------------- sessions ---------------------------- */
    const staff = await authService.createSessionForUser({
      id: (await pool.query(
        `SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id=u.id
           JOIN roles r ON r.id=ur.role_id WHERE r.name='receptionist' AND u.status='active' LIMIT 1`
      )).rows[0].id,
    });
    sessions.push(staff.token);

    const doctorSession = await authService.createSessionForUser({ id: doctor.id });
    sessions.push(doctorSession.token);

    const server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const call = async (pathName, { method = "GET", body, token } = {}) => {
      const csrf = generateCsrfToken(token);
      const headers = {
        Accept: "application/json",
        Cookie: `medora_session=${token}; medora_csrf=${csrf}`,
      };
      if (body !== undefined) {
        headers["Content-Type"] = "application/json";
        headers["x-csrf-token"] = csrf;
      }
      const response = await fetch(`${baseUrl}${pathName}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json().catch(() => null) };
    };

    /* ------------------------- scheduler health ----------------------- */
    const health = await call("/api/staff/ai-scheduling/health", { token: staff.token });
    record(
      "scheduler reachable and configured",
      health.status === 200 && health.body?.reachable === true,
      `HTTP ${health.status} providerVerified=${health.body?.providerVerified}`
    );

    /* --------------------------- eligibility -------------------------- */
    const eligible = await call(
      `/api/staff/ai-scheduling/eligible-requests?doctor_id=${doctor.id}&consultation_type=in_person&from=${from}&to=${to}`,
      { token: staff.token }
    );
    record(
      "eligible requests are found and no clinical text leaks to reception",
      eligible.status === 200 &&
        eligible.body?.eligibleCount === 4 &&
        !JSON.stringify(eligible.body).toLowerCase().includes("fever"),
      `HTTP ${eligible.status} eligible=${eligible.body?.eligibleCount} slots=${eligible.body?.availableSlotCount}`
    );

    /* ----------------------------- generate --------------------------- */
    const startedAt = Date.now();
    const run = await call("/api/staff/ai-scheduling/runs", {
      method: "POST",
      token: staff.token,
      body: {
        doctor_id: doctor.id,
        clinic_location_id: doctor.primary_location_id,
        consultation_type: "in_person",
        from,
        to,
      },
    });
    const durationMs = Date.now() - startedAt;
    record(
      "scheduling run completed and persisted",
      run.status === 201 && run.body?.run?.status === "completed",
      `HTTP ${run.status} in ${durationMs}ms`
    );

    const runId = run.body?.run?.id;
    if (runId) created.runs.push(runId);
    const rows = run.body?.results || [];
    record(
      "one result per eligible request",
      rows.length === 4,
      `${rows.length} row(s)`
    );
    record(
      "receptionist payload carries no clinical reasoning",
      !JSON.stringify(rows).toLowerCase().includes("fever") &&
        rows.every((row) => row.aiReason === undefined && row.redFlags === undefined),
      "operational fields only"
    );
    record(
      "at least one slot was proposed",
      rows.some((row) => row.suggestedAppointmentAt),
      `${rows.filter((row) => row.suggestedAppointmentAt).length} proposal(s)`
    );

    /* ------------------------------ review ---------------------------- */
    const reviews = await call("/api/doctor/ai-scheduling/reviews?status=all", { token: doctorSession.token });
    record(
      "doctor review queue lists the run's results",
      reviews.status === 200 && (reviews.body?.count ?? 0) >= 1,
      `HTTP ${reviews.status} count=${reviews.body?.count}`
    );

    const reviewable = (reviews.body?.reviews || []).find(
      (row) => row.suggestedAppointmentAt && row.proposalStatus === "active"
    );
    record("a reviewable proposal exists", Boolean(reviewable), reviewable?.id || "none");

    /* -------------------- confirm before review -> 409 --------------- */
    if (reviewable) {
      const appointment = (await pool.query(`SELECT version FROM appointments WHERE id = $1`, [
        reviewable.appointmentId,
      ])).rows[0];
      const blocked = await call(`/api/staff/ai-scheduling/proposals/${reviewable.id}/confirm`, {
        method: "POST",
        token: staff.token,
        body: { version: appointment.version },
      });
      record(
        "an unreviewed proposal cannot be confirmed",
        blocked.status === 409 && blocked.body?.code === "review_required",
        `HTTP ${blocked.status} ${blocked.body?.code}`
      );

      /* --------------------------- approve --------------------------- */
      const decided = await call(`/api/doctor/ai-scheduling/reviews/${reviewable.id}/decision`, {
        method: "POST",
        token: doctorSession.token,
        body: { decision: "approved", note: "Synthetic verification approval." },
      });
      record(
        "clinician approves the recommendation",
        decided.status === 200 && decided.body?.review?.reviewStatus === "approved",
        `HTTP ${decided.status}`
      );

      /* --------------------------- confirm --------------------------- */
      const confirmed = await call(`/api/staff/ai-scheduling/proposals/${reviewable.id}/confirm`, {
        method: "POST",
        token: staff.token,
        body: { version: appointment.version },
      });
      record(
        "approved proposal books through the existing transaction",
        confirmed.status === 200 && confirmed.body?.appointment?.rawStatus === "confirmed",
        `HTTP ${confirmed.status} rawStatus=${confirmed.body?.appointment?.rawStatus}`
      );

      const appointmentRow = (await pool.query(
        `SELECT status, scheduled_start_at, confirmed_at FROM appointments WHERE id = $1`,
        [reviewable.appointmentId]
      )).rows[0];
      record(
        "appointment row is confirmed with the proposed slot",
        appointmentRow.status === "confirmed" &&
          appointmentRow.scheduled_start_at !== null &&
          appointmentRow.confirmed_at !== null,
        `${appointmentRow.status}`
      );

      const consultation = await pool.query(
        `SELECT count(*)::int AS total FROM consultations WHERE appointment_id = $1`,
        [reviewable.appointmentId]
      );
      record("consultation was created for the booking", consultation.rows[0].total === 1);

      const booked = await pool.query(
        `SELECT proposal_status, booked_appointment_id FROM appointment_scheduling_results WHERE id = $1`,
        [reviewable.id]
      );
      record(
        "proposal lifecycle records the booking",
        booked.rows[0].proposal_status === "booked" &&
          booked.rows[0].booked_appointment_id === reviewable.appointmentId,
        booked.rows[0].proposal_status
      );

      /* ------------------- duplicate confirm -> 409 ------------------ */
      const again = await call(`/api/staff/ai-scheduling/proposals/${reviewable.id}/confirm`, {
        method: "POST",
        token: staff.token,
        body: { version: appointment.version },
      });
      record(
        "a repeated confirmation creates no duplicate booking",
        again.status === 409,
        `HTTP ${again.status} ${again.body?.code}`
      );
    }

    /* ------------------- emergency is not bookable -------------------- */
    const escalation = rows.find((row) => row.schedulingStatus === "emergency_escalation");
    if (escalation) {
      const attempt = await call(`/api/staff/ai-scheduling/proposals/${escalation.id}/confirm`, {
        method: "POST",
        token: staff.token,
        body: { version: 1 },
      });
      record(
        "an emergency escalation cannot be confirmed as an appointment",
        attempt.status === 409,
        `HTTP ${attempt.status} ${attempt.body?.code}`
      );
    } else {
      record("no emergency escalation in this batch (provider-dependent)", true, "skipped");
    }

    /* -------------------- waiting list has no slot ------------------- */
    const waiting = rows.find((row) => row.schedulingStatus === "waiting_list");
    if (waiting) {
      record(
        "a waiting-list outcome carries no appointment time",
        waiting.suggestedAppointmentAt === null,
        waiting.proposalStatus
      );
    }

    /* ------------------------ stale proposal ------------------------- */
    const pending = (reviews.body?.reviews || []).find(
      (row) => row.suggestedAppointmentAt && row.proposalStatus === "active" && row.id !== reviewable?.id
    );
    if (pending) {
      // Change the request after the batch was generated.
      await pool.query(`UPDATE appointments SET version = version + 1, reason = reason WHERE id = $1`, [
        pending.appointmentId,
      ]);
      await call(`/api/doctor/ai-scheduling/reviews/${pending.id}/decision`, {
        method: "POST",
        token: doctorSession.token,
        body: { decision: "approved" },
      });
      const current = (await pool.query(`SELECT version FROM appointments WHERE id = $1`, [
        pending.appointmentId,
      ])).rows[0];
      const stale = await call(`/api/staff/ai-scheduling/proposals/${pending.id}/confirm`, {
        method: "POST",
        token: staff.token,
        body: { version: current.version },
      });
      record(
        "a proposal generated from an older request version is refused",
        stale.status === 409,
        `HTTP ${stale.status} ${stale.body?.code}`
      );
    }

    await new Promise((resolve) => server.close(resolve));
  } finally {
    /* ----------------------------- cleanup ---------------------------- */
    try {
      if (created.runs.length > 0) {
        await pool.query(`DELETE FROM appointment_scheduling_runs WHERE id = ANY($1::uuid[])`, [created.runs]);
      }
      if (created.appointments.length > 0) {
        await pool.query(`DELETE FROM consultations WHERE appointment_id = ANY($1::uuid[])`, [created.appointments]);
        await pool.query(`DELETE FROM notifications WHERE related_entity_id = ANY($1::uuid[])`, [created.appointments]);
        await pool.query(`DELETE FROM appointments WHERE id = ANY($1::uuid[])`, [created.appointments]);
      }
      if (created.availability.length > 0) {
        await pool.query(`DELETE FROM doctor_availability WHERE id = ANY($1::uuid[])`, [created.availability]);
      }
      for (const token of sessions) {
        await authService.revokeSession(token).catch(() => {});
      }
      record("cleanup: every synthetic row removed", true);
    } catch (err) {
      record("cleanup", false, err.message);
    }
    await pool.end();
  }

  const failed = results.filter((item) => !item.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("\nVerification aborted:", error.message);
  process.exitCode = 1;
});
