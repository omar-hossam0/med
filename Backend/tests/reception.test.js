/**
 * Medora — Receptionist workspace endpoint suite (database-backed, opt-in).
 *
 * Follows tests/scheduling.test.js: a real Express app on app.listen(0), fetch,
 * minted sessions with hashed tokens and signed CSRF cookies, @medora.example
 * fixtures, cleanup in `after`.
 *
 * Guarded by MEDORA_RUN_DB_TESTS=1 + MEDORA_TEST_DB_NAME. It also requires
 * migration 020 to be applied, so it skips cleanly rather than failing loudly
 * on a database that has not been migrated yet.
 *
 * Negative paths are asserted FIRST: an endpoint that leaks data or accepts an
 * illegal transition is a defect regardless of how well the happy path works.
 */

const test = require("node:test");
const assert = require("node:assert/strict");
const pool = require("../config/db");
const fixtures = require("./helpers/fixtures");
const { localDateIn, zonedTimeToUtc } = require("../utils/dbHelpers");

const {
  DB_ENABLED,
  startServer,
  mintSession,
  api,
  referenceIds,
  createPatient,
  createDoctor,
  createStaff,
  findAdmin,
  createAdmin,
  cleanup,
} = fixtures;

/** Clinical keys that must never appear in any staff payload. */
const CLINICAL_KEY_PATTERN = /diagnosis|medication|transcript|report|lab_result|allergy/i;

/** Recursively assert no clinical key and no secret leaked into a payload. */
function assertNoClinicalLeak(payload, label) {
  const seen = new Set();
  const walk = (node, path) => {
    if (node === null || typeof node !== "object") return;
    if (seen.has(node)) return;
    seen.add(node);
    for (const [key, value] of Object.entries(node)) {
      const here = `${path}.${key}`;
      assert.ok(
        !CLINICAL_KEY_PATTERN.test(key),
        `${label}: clinical key "${key}" leaked at ${here}`
      );
      assert.ok(
        !/^(token|token_hash|password_hash|previewUrl)$/.test(key),
        `${label}: secret key "${key}" leaked at ${here}`
      );
      walk(value, here);
    }
  };
  walk(payload, label);
}

let server;
let baseUrl;
let ref;
let staffSession;
let patientSession;
let doctorSession;
let adminSession;
let staff;
let doctor;
let patient;
const userIds = [];
const sessionHashes = [];
/** Clinic locations created by a test; removed after the fixtures are gone. */
const extraLocationIds = [];

/** A slot far enough ahead that the one-hour lead time never rejects it. */
function futureSlot(daysAhead, hour) {
  const start = new Date();
  start.setUTCDate(start.getUTCDate() + daysAhead);
  start.setUTCHours(hour, 0, 0, 0);
  const end = new Date(start.getTime() + 30 * 60000);
  return { start: start.toISOString(), end: end.toISOString() };
}

/** Give a doctor a wide availability window so slots exist on any weekday. */
async function giveAvailability(doctorId, locationId) {
  for (let weekday = 0; weekday <= 6; weekday += 1) {
    await pool.query(
      `INSERT INTO doctor_availability
         (doctor_user_id, clinic_location_id, weekday, start_time, end_time,
          slot_minutes, consultation_type)
       VALUES ($1, $2, $3, TIME '00:00', TIME '23:30', 30, 'both')
       ON CONFLICT DO NOTHING`,
      [doctorId, locationId, weekday]
    );
  }
}

test.before(async () => {
  if (!DB_ENABLED) return;
  ({ server, baseUrl } = await startServer());
  ref = await referenceIds();

  staff = await createStaff("reception", userIds, {
    departmentId: ref.departmentId,
    locationId: ref.locationId,
  });
  doctor = await createDoctor("reception", userIds, {
    specialtyId: ref.specialtyId,
    locationId: ref.locationId,
  });
  patient = await createPatient("reception", userIds);
  // A disposable database has no admin. Without one, the admin-authorization
  // assertion below would be skipped and would look like passing coverage.
  let adminId = await findAdmin();
  if (!adminId) {
    const created = await createAdmin("reception", userIds);
    adminId = created.id;
  }

  await giveAvailability(doctor.id, ref.locationId);

  staffSession = await mintSession(staff.id, sessionHashes);
  patientSession = await mintSession(patient.id, sessionHashes);
  doctorSession = await mintSession(doctor.id, sessionHashes);
  if (adminId) adminSession = await mintSession(adminId, sessionHashes);
});

test.after(async () => {
  if (!DB_ENABLED) return;
  await cleanup(userIds, sessionHashes);
  // After cleanup(): staff_profiles reference the location with ON DELETE
  // RESTRICT, so the profile must be gone before the clinic can be removed.
  for (const id of extraLocationIds) {
    await pool.query(`DELETE FROM clinic_locations WHERE id = $1`, [id]);
  }
  if (server) await new Promise((resolve) => server.close(resolve));
  await pool.end();
});

/**
 * Register a test, or a skipped one when the two-key DB guard is absent.
 *
 * The callback MUST be forwarded. A one-argument helper (`(name) => test(name)`)
 * silently drops every function passed as the second argument, which registers
 * an empty test that always passes — the suite reports green while asserting
 * nothing. That is exactly what happened here before, so the arity is
 * deliberate and must not be "simplified" back.
 */
const skip = (name, fn) => (DB_ENABLED ? test(name, fn) : test.skip(name, fn));

/**
 * A skipped suite is not a passing suite.
 *
 * Without the two-key guard every test below is skipped and the run still exits
 * 0, so a CI job that forgets the environment reports success while asserting
 * nothing. In CI the absence of the guard is a configuration error, not a
 * reason to proceed quietly.
 */
if (process.env.CI && !DB_ENABLED) {
  throw new Error(
    "This suite needs MEDORA_RUN_DB_TESTS=1 and MEDORA_TEST_DB_NAME in CI. " +
      "Refusing to report a green run that skipped every test."
  );
}

/* ------------------------------ authorization ----------------------------- */

skip("anonymous calls to /api/staff/* are refused with 401", async () => {
  for (const path of ["/api/staff/dashboard", "/api/staff/patients", "/api/staff/appointments"]) {
    const res = await api(baseUrl, path);
    assert.equal(res.status, 401, `${path} should be 401`);
  }
});

skip("a patient, a doctor and an admin are refused every /api/staff/* read", async () => {
  // Fail loudly if a role is missing: a skipped role is untested authorization
  // masquerading as a passing test.
  for (const [label, session] of [
    ["patient", patientSession],
    ["doctor", doctorSession],
    ["admin", adminSession],
  ]) {
    assert.ok(session, `the ${label} fixture session must exist`);
    for (const path of [
      "/api/staff/dashboard",
      "/api/staff/patients",
      "/api/staff/appointments",
      "/api/staff/doctors",
      "/api/staff/follow-ups",
    ]) {
      const res = await api(baseUrl, path, { session });
      assert.equal(res.status, 403, `${label} on ${path} should be 403, got ${res.status}`);
    }
  }
});

skip("a mutation without the CSRF header is refused with 403", async () => {
  const res = await api(baseUrl, "/api/staff/patients", {
    method: "POST",
    session: staffSession,
    csrf: false,
    body: { full_name: "No CSRF", email: fixtures.unique("nocsrf") },
  });
  assert.equal(res.status, 403);
});

/* -------------------------------- patients -------------------------------- */

skip("the receptionist can list patients and the payload carries no clinical data", async () => {
  const res = await api(baseUrl, "/api/staff/patients?limit=10", { session: staffSession });
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body.patients));
  assert.ok(res.body.pagination);
  assert.ok(res.body.counts);
  assert.equal(typeof res.body.counts.all, "number");
  assertNoClinicalLeak(res.body, "GET /patients");
});

skip("patient search and paging happen in SQL and return a bounded page", async () => {
  const res = await api(baseUrl, "/api/staff/patients?q=Fixture&limit=1&offset=0", {
    session: staffSession,
  });
  assert.equal(res.status, 200);
  assert.ok(res.body.patients.length <= 1, "limit must be honoured in SQL");
  assert.equal(res.body.pagination.limit, 1);
  assert.equal(res.body.pagination.offset, 0);
});

skip("registering a duplicate email is refused with 409 email_already_registered", async () => {
  const email = fixtures.unique("dupe");
  const first = await api(baseUrl, "/api/staff/patients", {
    method: "POST",
    session: staffSession,
    body: {
      full_name: "First Registration",
      email,
      date_of_birth: "1990-01-01",
      gender: "female",
      phone: "+201000000001",
    },
  });
  assert.equal(first.status, 201);
  // Track the account the API created. Fixtures only know about users they
  // built themselves, so an endpoint-created patient is otherwise invisible to
  // cleanup() and survives the run as a stray pending_activation account.
  userIds.push(first.body.patient.id);

  const second = await api(baseUrl, "/api/staff/patients", {
    method: "POST",
    session: staffSession,
    body: { full_name: "Second Registration", email },
  });
  assert.equal(second.status, 409);
  assert.equal(second.body.code, "email_already_registered");
});

skip("registration creates a pending account and never returns a token", async () => {
  const email = fixtures.unique("register");
  const res = await api(baseUrl, "/api/staff/patients", {
    method: "POST",
    session: staffSession,
    body: {
      full_name: "Registered By Staff",
      email,
      date_of_birth: "1988-06-15",
      gender: "Male",
      phone: "+201000000002",
      address: "Cairo, Egypt",
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.patient.accountStatus, "pending_activation");
  assert.match(res.body.patient.patientCode, /^P-\d{5,}$/);
  assert.ok(res.body.invitation);
  assert.equal(typeof res.body.invitation.sent, "boolean");
  assertNoClinicalLeak(res.body, "POST /patients");
  // The response must never carry a token, token hash or a preview URL.
  const raw = JSON.stringify(res.body);
  assert.ok(!/token_hash|password_hash|previewUrl/.test(raw), "no secret may appear in the body");

  const created = await pool.query(
    `SELECT u.id, u.status, u.password_hash, p.patient_code
       FROM users u JOIN patient_profiles p ON p.user_id = u.id
      WHERE LOWER(u.email) = LOWER($1)`,
    [email]
  );
  assert.equal(created.rows[0].status, "pending_activation");
  assert.equal(created.rows[0].password_hash, null, "no password may be set by staff");

  userIds.push(created.rows[0].id);
});

skip("registration rejects a future date of birth and an unknown gender", async () => {
  const res = await api(baseUrl, "/api/staff/patients", {
    method: "POST",
    session: staffSession,
    body: {
      full_name: "Bad Input",
      email: fixtures.unique("badinput"),
      date_of_birth: "2999-01-01",
      gender: "not-a-gender",
    },
  });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, "validation_error");
});

skip("staff cannot change a claimed patient's email", async () => {
  const res = await api(baseUrl, `/api/staff/patients/${patient.id}`, {
    method: "PATCH",
    session: staffSession,
    body: { email: fixtures.unique("hijack") },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.code, "email_change_requires_patient");
});

skip("staff can edit demographics and the change is audited", async () => {
  const res = await api(baseUrl, `/api/staff/patients/${patient.id}`, {
    method: "PATCH",
    session: staffSession,
    body: { phone: "+201000000999", address: "Giza, Egypt" },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.patient.phone, "+201000000999");
  assert.equal(res.body.patient.address, "Giza, Egypt");

  const audit = await pool.query(
    `SELECT 1 FROM audit_logs
      WHERE event_type = 'patient.demographics_updated' AND entity_id = $1`,
    [patient.id]
  );
  assert.ok(audit.rowCount >= 1, "the demographics edit must be audited");
});

skip("PATCH /patients/:id rejects an unknown field", async () => {
  const res = await api(baseUrl, `/api/staff/patients/${patient.id}`, {
    method: "PATCH",
    session: staffSession,
    body: { password_hash: "injected" },
  });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, "validation_error");
});

skip("GET /patients/:id on a non-patient account is a 404", async () => {
  const res = await api(baseUrl, `/api/staff/patients/${doctor.id}`, { session: staffSession });
  assert.equal(res.status, 404);
});

/* ------------------------------ appointments ------------------------------ */

skip("the receptionist can book a confirmed appointment for a patient", async () => {
  const slot = futureSlot(3, 10);
  const res = await api(baseUrl, "/api/staff/appointments", {
    method: "POST",
    session: staffSession,
    body: {
      patient_id: patient.id,
      doctor_id: doctor.id,
      consultation_type: "in_person",
      visit_type: "follow_up",
      scheduled_start_at: slot.start,
      scheduled_end_at: slot.end,
      reason: "Follow-up review",
      room: "Room 2",
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.appointment.rawStatus, "confirmed");
  assert.equal(res.body.appointment.visitType, "follow_up");
  assert.equal(res.body.appointment.room, "Room 2");
  assertNoClinicalLeak(res.body, "POST /appointments");

  const detail = await api(baseUrl, `/api/staff/appointments/${res.body.appointment.id}`, { session: staffSession });
  assert.equal(detail.status, 200);
  assert.equal(detail.body.appointment.patientId, patient.id);
  assert.ok(detail.body.appointment.patientName);
  assert.equal(typeof detail.body.timezone, "string");
  assertNoClinicalLeak(detail.body, "GET /appointments/:id");

  const created = await pool.query(
    `SELECT confirmed_at, confirmed_by_user_id, booked_by_user_id
       FROM appointments WHERE id = $1`,
    [res.body.appointment.id]
  );
  assert.ok(created.rows[0].confirmed_at, "a staff booking is confirmed immediately");
  assert.equal(created.rows[0].booked_by_user_id, staff.id);

  const notified = await pool.query(
    `SELECT 1 FROM notifications WHERE related_entity_id = $1 AND recipient_user_id = $2`,
    [res.body.appointment.id, patient.id]
  );
  assert.ok(notified.rowCount >= 1, "the patient must be notified of a staff booking");
});

skip("booking a slot that is already taken is refused with 409 slot_taken", async () => {
  const slot = futureSlot(4, 11);
  const first = await api(baseUrl, "/api/staff/appointments", {
    method: "POST",
    session: staffSession,
    body: {
      patient_id: patient.id,
      doctor_id: doctor.id,
      consultation_type: "in_person",
      scheduled_start_at: slot.start,
      scheduled_end_at: slot.end,
    },
  });
  assert.equal(first.status, 201);

  const second = await api(baseUrl, "/api/staff/appointments", {
    method: "POST",
    session: staffSession,
    body: {
      patient_id: patient.id,
      doctor_id: doctor.id,
      consultation_type: "in_person",
      scheduled_start_at: slot.start,
      scheduled_end_at: slot.end,
    },
  });
  assert.equal(second.status, 409);
  assert.equal(second.body.code, "slot_taken");
});

skip("two concurrent bookings for the same slot produce exactly one 201", async () => {
  const slot = futureSlot(5, 14);
  const body = {
    patient_id: patient.id,
    doctor_id: doctor.id,
    consultation_type: "in_person",
    scheduled_start_at: slot.start,
    scheduled_end_at: slot.end,
  };
  const [a, b] = await Promise.all([
    api(baseUrl, "/api/staff/appointments", { method: "POST", session: staffSession, body }),
    api(baseUrl, "/api/staff/appointments", { method: "POST", session: staffSession, body }),
  ]);
  const statuses = [a.status, b.status].sort();
  assert.deepEqual(statuses, [201, 409], `expected one 201 and one 409, got ${statuses}`);
});

skip("the appointment list is paged in SQL and carries the six tab counts", async () => {
  const res = await api(baseUrl, "/api/staff/appointments?limit=2", { session: staffSession });
  assert.equal(res.status, 200);
  assert.ok(res.body.appointments.length <= 2);
  for (const key of ["all", "today", "upcoming", "pending", "queue", "followUps"]) {
    assert.equal(typeof res.body.counts[key], "number", `counts.${key} must be a number`);
  }
  assertNoClinicalLeak(res.body, "GET /appointments");
});

skip("dashboard request-mode totals match filtered staff appointment reads", async () => {
  const [dashboard, fixed, flexible, invalid] = await Promise.all([
    api(baseUrl, "/api/staff/dashboard", { session: staffSession }),
    api(baseUrl, "/api/staff/appointments?tab=pending&request_mode=fixed&limit=1", { session: staffSession }),
    api(baseUrl, "/api/staff/appointments?tab=pending&request_mode=flexible&limit=1", { session: staffSession }),
    api(baseUrl, "/api/staff/appointments?request_mode=invalid", { session: staffSession }),
  ]);
  assert.equal(dashboard.status, 200);
  assert.equal(fixed.status, 200);
  assert.equal(flexible.status, 200);
  assert.equal(invalid.status, 400);
  const counts = dashboard.body.dashboard;
  assert.equal(counts.fixedRequests, fixed.body.pagination.total);
  assert.equal(counts.flexibleRequests, flexible.body.pagination.total);
  assert.equal(counts.pendingRequests, counts.fixedRequests + counts.flexibleRequests);
});

skip("a stale version is refused with 409 version_conflict", async () => {
  const slot = futureSlot(6, 9);
  const created = await api(baseUrl, "/api/staff/appointments", {
    method: "POST",
    session: staffSession,
    body: {
      patient_id: patient.id,
      doctor_id: doctor.id,
      consultation_type: "in_person",
      scheduled_start_at: slot.start,
      scheduled_end_at: slot.end,
    },
  });
  assert.equal(created.status, 201);
  const id = created.body.appointment.id;

  const stale = await api(baseUrl, `/api/staff/appointments/${id}/check-in`, {
    method: "POST",
    session: staffSession,
    body: { version: 9999 },
  });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.code, "version_conflict");
});

skip("checked_in cannot jump straight to in_progress", async () => {
  const slot = futureSlot(7, 9);
  const created = await api(baseUrl, "/api/staff/appointments", {
    method: "POST",
    session: staffSession,
    body: {
      patient_id: patient.id,
      doctor_id: doctor.id,
      consultation_type: "in_person",
      scheduled_start_at: slot.start,
      scheduled_end_at: slot.end,
    },
  });
  assert.equal(created.status, 201);
  const id = created.body.appointment.id;

  const direct = await api(baseUrl, `/api/staff/appointments/${id}/start`, {
    method: "POST",
    session: staffSession,
    body: {},
  });
  assert.equal(direct.status, 409);
  assert.equal(direct.body.code, "invalid_appointment_transition");
});

skip("the wait transition sets waiting_at and the status", async () => {
  const slot = futureSlot(8, 9);
  const created = await api(baseUrl, "/api/staff/appointments", {
    method: "POST",
    session: staffSession,
    body: {
      patient_id: patient.id,
      doctor_id: doctor.id,
      consultation_type: "in_person",
      scheduled_start_at: slot.start,
      scheduled_end_at: slot.end,
    },
  });
  assert.equal(created.status, 201);
  const id = created.body.appointment.id;
  let version = created.body.appointment.version;

  const checkedIn = await api(baseUrl, `/api/staff/appointments/${id}/check-in`, {
    method: "POST",
    session: staffSession,
    body: { version },
  });
  assert.equal(checkedIn.status, 200);
  version = checkedIn.body.appointment.version;

  const waiting = await api(baseUrl, `/api/staff/appointments/${id}/wait`, {
    method: "POST",
    session: staffSession,
    body: { version },
  });
  assert.equal(waiting.status, 200);
  assert.equal(waiting.body.appointment.rawStatus, "waiting");
  assert.ok(waiting.body.appointment.waitingAt, "waiting_at must be stamped");
});

skip("cancelling from waiting is refused", async () => {
  const slot = futureSlot(9, 9);
  const created = await api(baseUrl, "/api/staff/appointments", {
    method: "POST",
    session: staffSession,
    body: {
      patient_id: patient.id,
      doctor_id: doctor.id,
      consultation_type: "in_person",
      scheduled_start_at: slot.start,
      scheduled_end_at: slot.end,
    },
  });
  assert.equal(created.status, 201);
  const id = created.body.appointment.id;
  let version = created.body.appointment.version;

  const checkedIn = await api(baseUrl, `/api/staff/appointments/${id}/check-in`, {
    method: "POST", session: staffSession, body: { version },
  });
  version = checkedIn.body.appointment.version;
  const waiting = await api(baseUrl, `/api/staff/appointments/${id}/wait`, {
    method: "POST", session: staffSession, body: { version },
  });
  version = waiting.body.appointment.version;

  const cancel = await api(baseUrl, `/api/staff/appointments/${id}/cancel`, {
    method: "POST",
    session: staffSession,
    body: { version, cancellation_reason: "Schedule conflict" },
  });
  assert.equal(cancel.status, 409, "a patient already in the building cannot be cancelled");
});

skip("a reschedule leaves the old row rescheduled and links the new one", async () => {
  const slot = futureSlot(10, 9);
  const created = await api(baseUrl, "/api/staff/appointments", {
    method: "POST",
    session: staffSession,
    body: {
      patient_id: patient.id,
      doctor_id: doctor.id,
      consultation_type: "in_person",
      scheduled_start_at: slot.start,
      scheduled_end_at: slot.end,
    },
  });
  assert.equal(created.status, 201);
  const oldId = created.body.appointment.id;

  const next = futureSlot(11, 9);
  const res = await api(baseUrl, `/api/staff/appointments/${oldId}/reschedule`, {
    method: "POST",
    session: staffSession,
    body: {
      version: created.body.appointment.version,
      scheduled_start_at: next.start,
      scheduled_end_at: next.end,
      reason: "Patient asked for a later time",
    },
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.equal(res.body.supersededAppointmentId, oldId);

  const old = await pool.query(`SELECT status FROM appointments WHERE id = $1`, [oldId]);
  assert.equal(old.rows[0].status, "rescheduled");

  const link = await pool.query(
    `SELECT rescheduled_from_appointment_id, status FROM appointments WHERE id = $1`,
    [res.body.appointment.id]
  );
  assert.equal(link.rows[0].rescheduled_from_appointment_id, oldId);
  assert.equal(link.rows[0].status, "confirmed");
});

/* ---------------------------------- notes --------------------------------- */

skip("notes append, appear in the list, and cannot be edited or deleted", async () => {
  const slot = futureSlot(12, 9);
  const created = await api(baseUrl, "/api/staff/appointments", {
    method: "POST",
    session: staffSession,
    body: {
      patient_id: patient.id,
      doctor_id: doctor.id,
      consultation_type: "in_person",
      scheduled_start_at: slot.start,
      scheduled_end_at: slot.end,
    },
  });
  assert.equal(created.status, 201);
  const id = created.body.appointment.id;

  const note = await api(baseUrl, `/api/staff/appointments/${id}/notes`, {
    method: "POST",
    session: staffSession,
    body: { body: "Patient arrived early and was offered water." },
  });
  assert.equal(note.status, 201);
  assert.ok(note.body.note.id);

  const list = await api(baseUrl, `/api/staff/appointments/${id}/notes`, { session: staffSession });
  assert.equal(list.status, 200);
  assert.equal(list.body.notes.length, 1);
  assert.equal(list.body.notes[0].body, "Patient arrived early and was offered water.");

  // The database itself must refuse an edit and a delete.
  await assert.rejects(
    () => pool.query(`UPDATE appointment_notes SET body = 'tampered' WHERE id = $1`, [note.body.note.id]),
    /append-only/
  );
  await assert.rejects(
    () => pool.query(`DELETE FROM appointment_notes WHERE id = $1`, [note.body.note.id]),
    /append-only/
  );
});

skip("a note body outside 3-2000 characters is refused", async () => {
  const slot = futureSlot(13, 9);
  const created = await api(baseUrl, "/api/staff/appointments", {
    method: "POST",
    session: staffSession,
    body: {
      patient_id: patient.id,
      doctor_id: doctor.id,
      consultation_type: "in_person",
      scheduled_start_at: slot.start,
      scheduled_end_at: slot.end,
    },
  });
  const id = created.body.appointment.id;

  const tooShort = await api(baseUrl, `/api/staff/appointments/${id}/notes`, {
    method: "POST", session: staffSession, body: { body: "ab" },
  });
  assert.equal(tooShort.status, 400);

  const tooLong = await api(baseUrl, `/api/staff/appointments/${id}/notes`, {
    method: "POST", session: staffSession, body: { body: "x".repeat(2001) },
  });
  assert.equal(tooLong.status, 400);
});

/* --------------------- doctors, slots, follow-ups, overview ---------------- */

skip("GET /doctors returns only bookable doctors", async () => {
  const res = await api(baseUrl, "/api/staff/doctors", { session: staffSession });
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body.doctors));
  for (const doc of res.body.doctors) {
    assert.equal(doc.verified, true, "only verified doctors may be bookable");
  }
});

skip("staff slots match the patient-side generator for the same doctor and date", async () => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + 2);
  const isoDate = date.toISOString().slice(0, 10);

  const staffSlots = await api(
    baseUrl,
    `/api/staff/availability/slots?doctor_id=${doctor.id}&date=${isoDate}&consultation_type=in_person`,
    { session: staffSession }
  );
  const patientSlots = await api(
    baseUrl,
    `/api/patient/availability/slots?doctor_id=${doctor.id}&date=${isoDate}&consultation_type=in_person`,
    { session: patientSession }
  );

  assert.equal(staffSlots.status, 200);
  assert.equal(patientSlots.status, 200);
  assert.deepEqual(
    staffSlots.body.slots,
    patientSlots.body.slots,
    "the receptionist and the patient must never see different availability"
  );
});

skip("GET /follow-ups returns a well-formed read model even when empty", async () => {
  const res = await api(baseUrl, "/api/staff/follow-ups", { session: staffSession });
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body.followUps));
  for (const key of ["recommended", "awaitingSelection", "readyToBook", "booked", "completed"]) {
    assert.equal(typeof res.body.counts[key], "number");
  }
  assertNoClinicalLeak(res.body, "GET /follow-ups");
});

skip("the dashboard buckets are mutually exclusive and sum to today's live visits", async () => {
  const res = await api(baseUrl, "/api/staff/dashboard", { session: staffSession });
  assert.equal(res.status, 200);
  assert.ok(res.body.dashboard);
  assert.ok(Array.isArray(res.body.todayAppointments));
  assert.ok(Array.isArray(res.body.recentActivity));
  assert.ok(Array.isArray(res.body.doctors));
  assertNoClinicalLeak(res.body, "GET /dashboard");

  const q = res.body.queue;
  const bucketSum = q.checkedIn + q.waiting + q.inConsultation + q.completed;

  // Recompute from the database with the same predicates the service uses.
  const { rows } = await pool.query(
    `SELECT count(*)::int AS n FROM appointments
      WHERE status IN ('checked_in','waiting','in_progress','completed')
        AND COALESCE(scheduled_start_at, requested_start_at) >= date_trunc('day', now())
        AND COALESCE(scheduled_start_at, requested_start_at) <  date_trunc('day', now()) + interval '1 day'`
  );
  assert.equal(bucketSum, rows[0].n, "the four buckets must sum to today's live visits");
});

/**
 * An appointment just after midnight in a clinic timezone far from the
 * session's. The session runs in the clinic of `ref`, so the same instant falls
 * on the PREVIOUS calendar day there — which is exactly the boundary a
 * `timestamptz >= $n::date` comparison gets wrong, because the date is cast at
 * session midnight rather than the clinic's.
 *
 * The location name sorts first alphabetically on purpose: the list used to
 * resolve the timezone without the caller, so it picked "the first active
 * clinic" and every receptionist inherited it.
 */
skip("a 00:30 appointment is counted on the clinic's day, not the session's", async () => {
  const clinicTimezone = "Asia/Tokyo";
  const { rows: created } = await pool.query(
    `INSERT INTO clinic_locations (name, address_line1, city, timezone, is_active)
     VALUES ($1, '1 Fixture St', 'Tokyo', $2, true) RETURNING id`,
    [`AAA Fixture Tokyo ${Date.now()}`, clinicTimezone]
  );
  const locationId = created[0].id;
  extraLocationIds.push(locationId);

  const tokyoStaff = await createStaff("tokyo", userIds, {
    departmentId: ref.departmentId,
    locationId,
  });
  const tokyoSession = await mintSession(tokyoStaff.id, sessionHashes);

  const clinicToday = localDateIn(clinicTimezone);
  const [year, month, day] = clinicToday.split("-").map(Number);
  const start = zonedTimeToUtc(year, month, day, 0, 30, clinicTimezone);
  const end = new Date(start.getTime() + 30 * 60000);

  const { rows: appt } = await pool.query(
    `INSERT INTO appointments
       (patient_user_id, doctor_user_id, specialty_id, clinic_location_id,
        consultation_type, visit_type, status, booked_by_user_id,
        requested_start_at, requested_end_at, scheduled_start_at, scheduled_end_at,
        confirmed_at, confirmed_by_user_id, version)
     VALUES ($1, $2, $3, $4, 'in_person', 'consultation', 'confirmed', $7,
             $5, $6, $5, $6, now(), $7, 1)
     RETURNING id`,
    [patient.id, doctor.id, ref.specialtyId, locationId, start, end, tokyoStaff.id]
  );
  const appointmentId = appt[0].id;

  const tokyoList = await api(baseUrl, "/api/staff/appointments?tab=today&limit=200", {
    session: tokyoSession,
  });
  assert.equal(tokyoList.status, 200);
  assert.equal(tokyoList.body.timezone, clinicTimezone, "the list must use the caller's clinic");
  assert.equal(tokyoList.body.today, clinicToday);
  assert.ok(
    tokyoList.body.appointments.some((row) => row.id === appointmentId),
    "an appointment at 00:30 clinic-local belongs to the clinic's day"
  );
  assert.ok(tokyoList.body.counts.today >= 1, "the Today tab count must include it");

  // The other receptionist keeps their own clinic's day, even though the Tokyo
  // location sorts first by name.
  const baseList = await api(baseUrl, "/api/staff/appointments?tab=today&limit=200", {
    session: staffSession,
  });
  assert.equal(baseList.status, 200);
  assert.equal(
    baseList.body.timezone,
    ref.timezone,
    "each receptionist must resolve their own location, not the first clinic"
  );
});

/* ------------------------- cancel, invite, room, range -------------------- */

skip("a confirmed appointment can be cancelled and is not recorded as a no-show", async () => {
  const slot = futureSlot(14, 9);
  const created = await api(baseUrl, "/api/staff/appointments", {
    method: "POST",
    session: staffSession,
    body: {
      patient_id: patient.id,
      doctor_id: doctor.id,
      consultation_type: "in_person",
      scheduled_start_at: slot.start,
      scheduled_end_at: slot.end,
    },
  });
  assert.equal(created.status, 201);
  const id = created.body.appointment.id;

  const cancelled = await api(baseUrl, `/api/staff/appointments/${id}/cancel`, {
    method: "POST",
    session: staffSession,
    body: {
      version: created.body.appointment.version,
      cancellation_reason: "Schedule conflict",
      notes: "Patient called ahead.",
    },
  });
  assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
  assert.equal(cancelled.body.appointment.rawStatus, "cancelled");

  // The distinction matters: the dashboard reports cancellations and no-shows
  // as separate numbers, so a cancel that lands in no_show corrupts both.
  const { rows } = await pool.query(
    `SELECT status, cancelled_at, cancellation_reason FROM appointments WHERE id = $1`,
    [id]
  );
  assert.equal(rows[0].status, "cancelled");
  assert.ok(rows[0].cancelled_at, "cancelled_at must be stamped");
  assert.equal(rows[0].cancellation_reason, "Schedule conflict");
});

skip("cancelling without a reason is refused", async () => {
  const slot = futureSlot(15, 9);
  const created = await api(baseUrl, "/api/staff/appointments", {
    method: "POST",
    session: staffSession,
    body: {
      patient_id: patient.id,
      doctor_id: doctor.id,
      consultation_type: "in_person",
      scheduled_start_at: slot.start,
      scheduled_end_at: slot.end,
    },
  });
  const res = await api(baseUrl, `/api/staff/appointments/${created.body.appointment.id}/cancel`, {
    method: "POST",
    session: staffSession,
    body: { version: created.body.appointment.version },
  });
  assert.equal(res.status, 400);
  assert.equal(res.body.code, "validation_error");
});

skip("re-inviting an already-activated patient is refused with 409", async () => {
  const res = await api(baseUrl, `/api/staff/patients/${patient.id}/invitations`, {
    method: "POST",
    session: staffSession,
    body: {},
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.code, "invitation_not_applicable");
});

skip("check-in records the room when one is given, and omits it otherwise", async () => {
  const slot = futureSlot(16, 9);
  const created = await api(baseUrl, "/api/staff/appointments", {
    method: "POST",
    session: staffSession,
    body: {
      patient_id: patient.id,
      doctor_id: doctor.id,
      consultation_type: "in_person",
      scheduled_start_at: slot.start,
      scheduled_end_at: slot.end,
    },
  });
  const id = created.body.appointment.id;
  assert.equal(created.body.appointment.room, null, "no room is invented at booking");

  const checkedIn = await api(baseUrl, `/api/staff/appointments/${id}/check-in`, {
    method: "POST",
    session: staffSession,
    body: { version: created.body.appointment.version, room: "Room 2" },
  });
  assert.equal(checkedIn.status, 200, JSON.stringify(checkedIn.body));
  assert.equal(checkedIn.body.appointment.room, "Room 2");

  const reloaded = await api(baseUrl, `/api/staff/appointments/${id}`, { session: staffSession });
  assert.equal(reloaded.body.appointment.room, "Room 2", "the room must persist");
});

skip("check-in rejects a room longer than the column allows", async () => {
  const slot = futureSlot(17, 9);
  const created = await api(baseUrl, "/api/staff/appointments", {
    method: "POST",
    session: staffSession,
    body: {
      patient_id: patient.id,
      doctor_id: doctor.id,
      consultation_type: "in_person",
      scheduled_start_at: slot.start,
      scheduled_end_at: slot.end,
    },
  });
  const res = await api(baseUrl, `/api/staff/appointments/${created.body.appointment.id}/check-in`, {
    method: "POST",
    session: staffSession,
    body: { room: "R".repeat(41) },
  });
  assert.equal(res.status, 400);
});

skip("the from/to range filter returns only appointments inside the range", async () => {
  // A dedicated doctor keeps the assertion exact: every row in the range
  // belongs to this test.
  const rangeDoctor = await createDoctor("range", userIds, {
    specialtyId: ref.specialtyId,
    locationId: ref.locationId,
  });
  await giveAvailability(rangeDoctor.id, ref.locationId);

  const inside = futureSlot(18, 9);
  const outside = futureSlot(20, 9);
  for (const slot of [inside, outside]) {
    const res = await api(baseUrl, "/api/staff/appointments", {
      method: "POST",
      session: staffSession,
      body: {
        patient_id: patient.id,
        doctor_id: rangeDoctor.id,
        consultation_type: "in_person",
        scheduled_start_at: slot.start,
        scheduled_end_at: slot.end,
      },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
  }

  const day = inside.start.slice(0, 10);
  const ranged = await api(
    baseUrl,
    `/api/staff/appointments?doctor_id=${rangeDoctor.id}&from=${day}&to=${day}&limit=50`,
    { session: staffSession }
  );
  assert.equal(ranged.status, 200);
  assert.equal(ranged.body.appointments.length, 1, "only the in-range appointment may return");
  assert.equal(ranged.body.pagination.total, 1);

  // The single-day filter shares the same bounds and must agree with from/to.
  const singleDay = await api(
    baseUrl,
    `/api/staff/appointments?doctor_id=${rangeDoctor.id}&date=${day}&limit=50`,
    { session: staffSession }
  );
  assert.equal(singleDay.status, 200);
  assert.equal(singleDay.body.appointments.length, 1);
});

skip("every staff payload is free of clinical keys and secrets", async () => {
  const paths = [
    "/api/staff/dashboard",
    "/api/staff/patients",
    "/api/staff/appointments",
    "/api/staff/doctors",
    "/api/staff/follow-ups",
  ];
  for (const path of paths) {
    const res = await api(baseUrl, path, { session: staffSession });
    assert.equal(res.status, 200, `${path} should be 200`);
    assertNoClinicalLeak(res.body, path);
  }
});
