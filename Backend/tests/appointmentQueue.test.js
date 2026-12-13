/** Real HTTP, PostgreSQL row locks and audit trails. Disposable targets only. */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const pool = require("../config/db");
const fixtures = require("./helpers/fixtures");
const audit = require("../services/auditService");
const { dayWindow, localDateIn, zonedTimeToUtc } = require("../utils/dbHelpers");

describe("Booking, doctor queue and visit consistency", { skip: !fixtures.DB_ENABLED }, () => {
  let server, url, doctor, other, patient, refs, staffSession, doctorSession, patientSession, date;
  const users = [], hashes = [];
  const api = (path, session, body, method = body ? "POST" : "GET") =>
    fixtures.api(url, "/api/" + path, { session, body, method });
  const reception = (id, action, body = {}) => api("staff/appointments/" + id + "/" + action, staffSession, body);
  const start = (id, body = {}) => api("doctor/appointments/" + id + "/start", doctorSession, body);
  const encounter = (id, action) => api("doctor/consultations/" + id + "/" + action, doctorSession, {});
  const dashboard = () => api("doctor/dashboard", doctorSession);
  const slots = () => api("patient/availability/slots?doctor_id=" + doctor.id +
    "&date=" + date + "&consultation_type=in_person", patientSession);

  function interval(hour, prefix = "scheduled") {
    const [y, m, d] = date.split("-").map(Number);
    const at = zonedTimeToUtc(y, m, d, hour, 0, refs.timezone);
    return { [prefix + "_start_at"]: at.toISOString(),
      [prefix + "_end_at"]: new Date(at.getTime() + 1800000).toISOString() };
  }
  const request = (fields) => api("patient/appointments", patientSession, {
    doctor_id: doctor.id, consultation_type: "in_person", reason: "Fixture visit", ...fields,
  });
  async function book(hour) {
    const response = await api("staff/appointments", staffSession, {
      doctor_id: doctor.id, patient_id: patient.id, consultation_type: "in_person", ...interval(hour),
    });
    assert.equal(response.status, 201);
    return response.body.appointment.id;
  }
  async function snapshot(id) {
    const { rows } = await pool.query(
      `SELECT a.status, a.version, c.id AS encounter, c.status AS clinical, c.started_at, c.ended_at,
              (SELECT count(*)::int FROM notifications WHERE related_entity_id = a.id) AS notifications,
              (SELECT count(*)::int FROM audit_logs WHERE entity_id = c.id AND event_type = 'consultation.started') AS starts,
              (SELECT count(*)::int FROM v_appointment_status_timeline
                WHERE appointment_id = a.id AND to_status = 'in_progress') AS transitions
         FROM appointments a LEFT JOIN consultations c ON c.appointment_id = a.id
        WHERE a.id = $1`, [id]);
    assert.equal(rows.length, 1);
    return rows[0];
  }

  before(async () => {
    refs = await fixtures.referenceIds();
    doctor = await fixtures.createDoctor("queue", users, refs);
    other = await fixtures.createDoctor("other-queue", users, refs);
    patient = await fixtures.createPatient("queue", users);
    const staff = await fixtures.createStaff("queue", users, refs);
    staffSession = await fixtures.mintSession(staff.id, hashes);
    doctorSession = await fixtures.mintSession(doctor.id, hashes);
    patientSession = await fixtures.mintSession(patient.id, hashes);
    date = localDateIn(refs.timezone, new Date(Date.now() + 5 * 86400000));
    await pool.query(
      `INSERT INTO doctor_availability
        (doctor_user_id, clinic_location_id, weekday, start_time, end_time, slot_minutes, consultation_type)
       VALUES ($1,$2,extract(dow FROM $3::date),'08:00','20:00',30,'both')`,
      [doctor.id, refs.locationId, date]);
    ({ server, baseUrl: url } = await fixtures.startServer());
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    try { await fixtures.cleanup(users, hashes); } finally { await pool.end(); }
  });

  it("only one patient request wins a slot and a fresh read keeps it unavailable", async () => {
    const times = interval(8, "requested");
    const results = await Promise.all([request(times), request(times)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    const id = results.find((r) => r.status === 201).body.appointment.id;
    assert.equal((await snapshot(id)).clinical, null);
    const refreshed = await slots();
    assert.equal(refreshed.status, 200);
    assert.equal(refreshed.body.slots.find((s) => s.startsAt === times.requested_start_at).available, false);
    const [first, second] = await Promise.all([reception(id, "confirm"), reception(id, "confirm")]);
    assert.deepEqual([first.status, second.status].sort(), [200, 409]);
    assert.equal((await snapshot(id)).clinical, "scheduled");
    const notice = await pool.query("SELECT id FROM notifications WHERE related_entity_id=$1 AND recipient_user_id=$2",
      [id, patient.id]);
    assert.equal(notice.rowCount, 1);
  });

  it("flexible requests require a staff slot and reject time off added before confirmation", async () => {
    const result = await request({ flexible: true });
    assert.equal(result.status, 201);
    const id = result.body.appointment.id;
    assert.equal((await reception(id, "confirm")).status, 409);
    const time = interval(9);
    const scheduled = await api("staff/appointments/" + id + "/schedule", staffSession,
      { ...time, version: 1 }, "PATCH");
    assert.equal(scheduled.status, 200);
    await pool.query("INSERT INTO doctor_time_off(doctor_user_id, starts_at, ends_at) VALUES ($1,$2,$3)",
      [doctor.id, time.scheduled_start_at, time.scheduled_end_at]);
    assert.equal((await reception(id, "confirm", { version: 2 })).status, 409);
    const saved = await snapshot(id);
    assert.equal(saved.status, "pending_confirmation");
    assert.equal(saved.clinical, null);
  });

  for (const wait of [false, true]) {
    it("concurrent start after " + (wait ? "waiting" : "check-in") + " advances both rows only once", async () => {
      const id = await book(wait ? 11 : 10);
      const original = await snapshot(id);
      assert.equal((await encounter(original.encounter, "start")).status, 409);
      assert.equal((await reception(id, "check-in")).status, 200);
      if (wait) assert.equal((await reception(id, "wait")).status, 200);
      const before = await snapshot(id);
      const concurrent = await Promise.all([start(id, { version: before.version }), start(id, { version: before.version })]);
      assert.deepEqual(concurrent.map((r) => r.status).sort(), [200, 409]);
      assert.equal((await encounter(original.encounter, "start")).status, 200);
      const saved = await snapshot(id);
      assert.equal(saved.version, before.version + 1);
      assert.equal(saved.status, "in_progress");
      assert.equal(saved.clinical, "in_progress");
      assert.ok(saved.started_at && saved.encounter === original.encounter);
      assert.equal(saved.starts, 1);
      assert.equal(saved.transitions, 1);
      assert.equal(saved.notifications, before.notifications);
      assert.equal((await encounter(original.encounter, "complete")).status, 200);
      const done = await snapshot(id);
      assert.equal(done.status, "completed");
      assert.equal(done.clinical, "completed");
      assert.ok(done.ended_at);
    });
  }

  it("failed encounter audit rolls back the entire start and a retry succeeds", async (t) => {
    const id = await book(12);
    await reception(id, "check-in");
    const initial = await snapshot(id);
    const original = audit.recordMutation;
    const failure = t.mock.method(audit, "recordMutation", (client, entry) => {
      if (entry.eventType === "consultation.started") throw new Error("Synthetic rollback");
      return original(client, entry);
    });
    try { assert.equal((await start(id)).status, 500); } finally { failure.mock.restore(); }
    assert.deepEqual(await snapshot(id), initial);
    assert.equal((await start(id)).status, 200);
    assert.equal((await snapshot(id)).starts, 1);
  });

  it("legacy partial start resumes without another appointment transition or notification", async () => {
    const id = await book(13);
    await reception(id, "check-in");
    await pool.query("UPDATE appointments SET status='in_progress', version=version+1 WHERE id=$1", [id]);
    const before = await snapshot(id);
    assert.equal(before.clinical, "scheduled");
    const results = await Promise.all([start(id), encounter(before.encounter, "start")]);
    assert.ok(results.every((r) => r.status === 200));
    const after = await snapshot(id);
    assert.equal(after.clinical, "in_progress");
    assert.equal(after.starts, 1);
    for (const key of ["version", "transitions", "notifications", "encounter"]) {
      assert.ok(after[key] === before[key], "unexpected change to " + key);
    }
  });

  it("rescheduling closes only the superseded encounter and preserves the booking link", async () => {
    const id = await book(14);
    const next = await reception(id, "reschedule", { version: 1, ...interval(15) });
    assert.equal(next.status, 201);
    const replacement = next.body.appointment.id;
    const old = await snapshot(id);
    assert.equal(old.status, "rescheduled");
    assert.equal(old.clinical, "cancelled");
    assert.equal((await encounter(old.encounter, "start")).status, 409);
    assert.equal((await snapshot(replacement)).clinical, "scheduled");
    const link = await pool.query("SELECT id FROM appointments WHERE id=$1 AND rescheduled_from_appointment_id=$2",
      [replacement, id]);
    assert.equal(link.rowCount, 1);
    const fresh = await slots();
    const available = (hour) => fresh.body.slots.find((s) => s.startsAt === interval(hour).scheduled_start_at).available;
    assert.equal(available(14), true);
    assert.equal(available(15), false);
    const cancelled = await api("patient/appointments/" + replacement + "/cancel", patientSession,
      { version: 1, cancellation_reason: "Other" });
    assert.equal(cancelled.status, 200);
    assert.equal((await snapshot(replacement)).clinical, "cancelled");
  });

  it("patient rescheduling preserves the original on conflict and requires a new confirmation", async () => {
    const id = await book(17);
    await book(18);
    const change = (hour) => api("patient/appointments/" + id + "/reschedule", patientSession,
      { version: 1, ...interval(hour, "requested") });
    const initial = await snapshot(id);
    assert.equal((await change(18)).status, 409);
    assert.deepEqual(await snapshot(id), initial);
    const result = await change(19);
    assert.equal(result.status, 200);
    const next = result.body.appointment.id;
    const old = await snapshot(id);
    assert.equal(old.status, "rescheduled");
    assert.equal(old.clinical, "cancelled");
    const saved = await snapshot(next);
    assert.equal(saved.status, "requested");
    assert.equal(saved.clinical, null);
    const link = await pool.query("SELECT id FROM appointments WHERE id=$1 AND rescheduled_from_appointment_id=$2",
      [next, id]);
    assert.equal(link.rowCount, 1);
    assert.equal((await reception(next, "confirm")).status, 200);
    assert.equal((await snapshot(next)).clinical, "scheduled");
  });

  it("a no-show from waiting closes the scheduled consultation", async () => {
    const id = await book(16);
    await reception(id, "check-in");
    await reception(id, "wait");
    assert.equal((await reception(id, "no-show")).status, 200);
    const closed = await snapshot(id);
    assert.equal(closed.status, "no_show");
    assert.equal(closed.clinical, "cancelled");
    assert.equal((await start(id)).status, 409);
  });

  it("dashboard uses the assigned doctor and half-open clinic day and omits superseded rows", async () => {
    const today = localDateIn(refs.timezone);
    const { start, end } = dayWindow(today, refs.timezone);
    async function insert(doctorId, status, time) {
      const result = await pool.query(
        `INSERT INTO appointments (patient_user_id, doctor_user_id, specialty_id, consultation_type, status,
           scheduled_start_at, scheduled_end_at, confirmed_at, booked_by_user_id)
         VALUES ($1,$2,$3,'in_person',$4,$5,$6,now(),$2) RETURNING id`,
        [patient.id, doctorId, refs.specialtyId, status, time, new Date(time.getTime() + 1800000)]);
      return result.rows[0].id;
    }
    const first = await insert(doctor.id, "checked_in", start);
    const last = await insert(doctor.id, "waiting", new Date(end.getTime() - 1800000));
    await insert(doctor.id, "confirmed", end);
    await insert(doctor.id, "confirmed", new Date(start.getTime() - 1800000));
    await insert(doctor.id, "rescheduled", new Date(start.getTime() + 3600000));
    await insert(other.id, "waiting", start);
    const response = await dashboard();
    assert.equal(response.status, 200);
    assert.equal(response.body.today, today);
    const queue = response.body.todayAppointments;
    assert.equal(queue.length, 2);
    assert.ok(queue[0].id === first && queue[1].id === last);
    assert.deepEqual(queue.map((item) => item.status), ["Waiting", "Waiting"]);
    assert.equal(response.body.counts.waitingPatients, 2);
    assert.equal(response.body.counts.todaysAppointments, 2);
  });
});
