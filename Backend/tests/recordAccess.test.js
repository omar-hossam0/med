/** Offline HTTP checks with real middleware, services and transaction boundaries.
 * The session store and PostgreSQL are replaced. No application data is used. */
const { test, before, beforeEach, after, mock } = require("node:test");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const assert = require("node:assert/strict");

mock.method(require("dotenv"), "config", () => ({ parsed: {} }));
process.env.AGENT_SERVICE_TOKEN = randomUUID();
process.env.OCR_SERVICE_URL = "http://127.0.0.1:1";
process.env.OCR_SERVICE_API_KEY = randomUUID();
process.env.DISABLE_DOCUMENT_JOB_RUNNER = "1";
const pool = require("../config/db");
const { generateCsrfToken } = require("../middleware/csrf");
const sessions = new Map();
function actor(role, permissions, id = randomUUID()) {
  const token = randomUUID();
  const csrf = generateCsrfToken(token);
  sessions.set(token, { session: { id: randomUUID() }, user: { id, roles: [role], permissions } });
  return { id, cookie: `medora_session=${token}; medora_csrf=${csrf}`, csrf };
}

const doctorPermissions = ["appointments.view_own", "consultations.view_authorized", "transcripts.review",
  "transcripts.approve", "reports.approve"];
const doctor = actor("doctor", doctorPermissions);
const secondDoctor = actor("doctor", doctorPermissions);
const staff = actor("receptionist", ["appointments.manage"]);
const admin = actor("admin", ["users.manage", "roles.manage"]);
const patient = actor("patient", ["appointments.view_own", "reports.view_own"]);
const secondPatient = actor("patient", ["appointments.view_own", "reports.view_own"]);
const appointmentId = randomUUID();
const secondId = randomUUID();
const consultationId = randomUUID();
const reportId = randomUUID();
const versionId = randomUUID();
const marker = "private-fixture-only";
let appointments, writes, denials, transactions, consultation, care, activeGrant, review, source;
const rows = (...records) => ({ rows: records, rowCount: records.length });

beforeEach(() => {
  writes = [];
  denials = [];
  transactions = [];
  appointments = [
    { id: appointmentId, doctor_user_id: doctor.id, patient_user_id: patient.id },
    { id: secondId, doctor_user_id: secondDoctor.id, patient_user_id: secondPatient.id },
  ].map((a) => ({ ...a, status: "waiting", version: 1, internal_notes: marker }));
  consultation = { ...appointments[0], id: consultationId, appointment_id: appointmentId, status: "scheduled" };
  care = false;
  activeGrant = false;
  review = { id: versionId, doctor_user_id: doctor.id, patient_user_id: patient.id,
    review_status: "pending", proposal_status: "active", case_description: marker,
    appointment_doctor_id: doctor.id, appointment_status: "requested", appointment_version: 1,
    source_appointment_version: 1, run_status: "completed", effective_status: "active", queue_status: "awaiting_review" };
  source = { id: versionId, consultation_id: consultationId, patient_user_id: patient.id, review_decision: "approved" };
});

// Pool queries represent independent connections, including the security log.
async function query(sql, args = [], inTransaction = false) {
  const statement = sql.trim().replace(/\s+/g, " ");
  if (["BEGIN", "COMMIT", "ROLLBACK"].includes(statement)) {
    transactions.push(statement);
    return rows();
  }
  if (statement.startsWith("INSERT INTO audit_logs") && !inTransaction) {
    if (args[0] === "security.clinical_access_denied") denials.push(args);
    return rows();
  }
  if (/^(UPDATE|INSERT|DELETE)/.test(statement)) {
    writes.push(statement.split(" ").slice(0, 3).join(" "));
    if (statement.startsWith("UPDATE appointments SET")) {
      const item = appointments.find((a) => args.includes(a.id));
      item.status = args.find((v) => ["in_progress", "completed"].includes(v));
      item.version++;
      return rows(item);
    }
    if (statement.startsWith("UPDATE consultations SET status")) {
      consultation.status = args[0];
      return rows({ ...consultation });
    }
    return rows({ id: versionId });
  }
  if (statement.includes("FROM appointment_scheduling_results r")) {
    if (statement.includes("LIMIT 100")) {
      assert.match(statement, /WHERE c.doctor_user_id = \$1/);
      assert.match(statement, /c.appointment_doctor_id = \$1/);
      assert.match(statement, /FROM care_relationships/);
      return args[0] === review.doctor_user_id && care ? rows(review) : rows();
    }
    if (inTransaction) assert.match(statement, /FOR UPDATE OF r, a/);
    return rows(review);
  }
  if (statement.includes("FROM care_relationships")) {
    if (statement.includes("FOR SHARE")) return activeGrant ? rows({ id: versionId }) : rows();
    return rows({ granted: activeGrant || (care && statement.includes("FROM appointments")) });
  }
  if (statement.includes("AS patients_at_month_start")) {
    return rows({ patients: 2, patients_at_month_start: 2, doctors: 2, doctors_at_month_start: 2,
      today_appointments: 1, yesterday_appointments: 1, reports: 0, reports_this_week: 0,
      reports_last_week: 0, pending: 0 });
  }
  if (statement.includes("AS doctor_name") && statement.includes("FROM appointments")) {
    return rows({ ...appointments[0], patient_name: marker, reason: marker, doctor_name: "Fixture" });
  }
  if (statement.includes("AS successes") && statement.includes("AS failures")) {
    return rows({ successes: 0, failures: 0, pending: 0, total: 0 });
  }
  if (statement.includes("AS total FROM reference_documents")) return rows({ total: 0 });
  if (statement.includes("FROM appointments WHERE id = $1")) {
    assert.match(statement, /FOR UPDATE/);
    return rows(...appointments.filter((a) => a.id === args[0]).map((a) => ({ ...a })));
  }
  if (statement.includes("FROM appointments a") && statement.includes("WHERE a.id = $1")) {
    return rows(appointments.find((a) => a.id === args[0]));
  }
  if (statement.includes("FROM consultations WHERE appointment_id") && statement.includes("FOR UPDATE")) {
    return consultation.appointment_id === args[0] ? rows({ ...consultation }) : rows();
  }
  if (statement.includes("FROM consultations WHERE appointment_id")) return rows();
  if (statement.includes("FROM consultation_consents WHERE id") ||
      statement.includes("FROM consultation_recordings WHERE id")) {
    assert.match(statement, /id = \$1 AND consultation_id = \$2/);
    assert.deepEqual(args, [versionId, consultationId]);
    return rows();
  }
  if (statement.includes("FROM patient_allergies")) return rows({ allergen: marker });
  if (statement.includes("FROM consultations WHERE id = $1 AND patient_user_id = $2")) {
    return args[0] === consultation.id && args[1] === consultation.patient_user_id ? rows(consultation) : rows();
  }
  if (statement.includes("FROM consultations WHERE id") || statement.includes("FROM consultations c")) {
    return rows(consultation);
  }
  if (statement.includes("FROM transcript_versions tv")) return rows({ ...source, doctor_user_id: doctor.id });
  if (statement.includes("FROM medical_reports WHERE id")) {
    return rows({ id: reportId, doctor_user_id: doctor.id, patient_user_id: patient.id, consultation_id: consultationId });
  }
  if (statement.includes("FROM report_versions rv")) {
    return rows({ id: versionId, report_id: reportId, doctor_user_id: doctor.id, patient_user_id: patient.id });
  }
  if (statement.includes("MAX(version_number)")) return rows({ next: 2 });
  if (statement.includes("FROM record_update_proposals")) return rows({ id: versionId, patient_user_id: patient.id });
  return rows();
}

let server, origin;
before(async () => {
  mock.method(pool, "query", (sql, args) => query(sql, args));
  mock.method(pool, "connect", async () => ({ query: (sql, args) => query(sql, args, true), release() {} }));
  mock.method(require("../services/authService"), "getSessionByToken", async (token) => sessions.get(token));
  server = require("../server").listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  mock.restoreAll();
});

async function call(who, path, expected, body, csrf = true, method = body ? "POST" : "GET") {
  const headers = { Cookie: who.cookie, "Content-Type": "application/json" };
  if (csrf) headers["x-csrf-token"] = who.csrf;
  const result = await fetch(origin + "/api/" + path, {
    method, headers, body: JSON.stringify(body),
  });
  const data = await result.json();
  assert.equal(result.status, expected, path.split("/").at(-1) + " HTTP " + result.status);
  if (expected >= 400) assert.equal(JSON.stringify(data).includes(marker), false);
  return data;
}

for (const family of ["doctor", "staff"]) {
  for (const action of ["start", "complete"]) {
    const url = `${family}/appointments/${appointmentId}/${action}`;
    test(`${family} ${action}: care access cannot substitute for the locked appointment's assignment`, async () => {
      care = true;
      if (action === "complete") appointments[0].status = "in_progress";
      const original = structuredClone(appointments);
      const denied = await call(secondDoctor, url, 403, { version: 1, note: marker, doctor_id: doctor.id });
      assert.equal(denied.code, "clinical_access_denied");
      assert.deepEqual(appointments, original);
      assert.deepEqual(writes, []);
      assert.deepEqual(transactions, ["BEGIN", "ROLLBACK"]);
      assert.equal(denials.length, 1);
      assert.equal(denials[0][0], "security.clinical_access_denied");
      assert.equal(denials[0][2], secondDoctor.id);
      assert.equal(JSON.parse(denials[0].at(-1)).entity_id, appointmentId);
      assert.equal(JSON.stringify(denials).includes(marker), false);
    });
    test(`${family} ${action}: assigned doctor advances only the chosen visit and receives no staff notes`, async () => {
      if (action === "complete") appointments[0].status = consultation.status = "in_progress";
      const data = await call(doctor, url, 200, { version: 1 });
      assert.equal(Object.hasOwn(data.appointment, "internalNotes"), false);
      assert.equal(appointments[0].status, action === "start" ? "in_progress" : "completed");
      assert.equal(appointments[0].version, 2);
      assert.equal(appointments[1].version, 1);
      assert.deepEqual(transactions, ["BEGIN", "COMMIT"]);
    });
  }
}

test("permitted reception staff can start and complete the second visit", async () => {
  consultation = { ...appointments[1], appointment_id: secondId, id: consultationId, status: "scheduled" };
  const base = "staff/appointments/" + secondId;
  await call(staff, base + "/start", 200, { version: 1 });
  await call(staff, base + "/complete", 200, { version: 2 });
  assert.equal(appointments[1].status, "completed");
  assert.equal(appointments[1].version, 3);
  assert.equal(appointments[0].version, 1);
});

test("missing permissions, stale versions, wrong roles and missing CSRF cannot advance a visit", async () => {
  const url = "staff/appointments/" + appointmentId;
  for (const who of [admin, patient, actor("receptionist", []), actor("doctor", [], doctor.id)]) {
    await call(who, url + "/start", 403, { version: 1 });
  }
  await call(doctor, url + "/start", 403, {}, false);
  await call(doctor, url + "/start", 409, { version: 2 });
  for (const action of ["confirm", "check-in", "wait", "no-show"]) {
    await call(doctor, url + "/" + action, 403, {});
  }
  assert.deepEqual(writes, []);
});

test("a consulting colleague cannot start or finish the assigned encounter", async () => {
  care = true;
  const base = "doctor/consultations/" + consultationId;
  await call(secondDoctor, base + "/start", 403, {});
  consultation.status = "in_progress";
  await call(secondDoctor, base + "/complete", 403, {});
  assert.deepEqual(writes, []);
});

test("the assigned doctor may start the consultation with the seeded permission", async () => {
  await call(doctor, "doctor/consultations/" + consultationId + "/start", 200, {});
  assert.ok(writes.some((sql) => sql.startsWith("UPDATE consultations")));
  assert.equal(appointments[0].status, "in_progress");
  assert.equal(consultation.status, "in_progress");
  const count = writes.length;
  await call(doctor, "doctor/consultations/" + consultationId + "/start", 200, {});
  assert.equal(writes.length, count);
});

test("encounter start cannot skip check-in or reopen a closed booking", async () => {
  for (const status of ["requested", "confirmed", "cancelled", "rescheduled", "no_show", "completed"]) {
    appointments[0].status = status;
    await call(doctor, "doctor/consultations/" + consultationId + "/start", 409, {});
  }
  assert.deepEqual(writes, []);
});

test("retry after a split start only updates the scheduled encounter once", async () => {
  appointments[0].status = "in_progress";
  const url = "doctor/appointments/" + appointmentId + "/start";
  await call(doctor, url, 200, {});
  await call(doctor, url, 200, {});
  assert.equal(consultation.status, "in_progress");
  assert.equal(appointments[0].version, 1);
  assert.deepEqual(writes, ["UPDATE consultations SET", "INSERT INTO audit_logs"]);
});

test("an assigned cancelled encounter does not itself disclose the current chart", async () => {
  consultation.status = "cancelled";
  for (const suffix of ["", "/workflow"]) {
    const url = "doctor/consultations/" + consultationId + suffix;
    care = false;
    const closed = await call(doctor, url, 200);
    assert.deepEqual(closed.consultation.activeAllergies, []);
    care = true;
    const granted = await call(doctor, url, 200);
    assert.equal(granted.consultation.activeAllergies.length, 1);
  }
});

test("admin dashboard exposes operational counts and masks patient information", async () => {
  const data = await call(admin, "admin/dashboard", 200);
  assert.ok(data.kpis.length);
  assert.equal(data.recentAppointments.length, 1);
  assert.equal(JSON.stringify(data).includes(marker), false);
  await call(admin, "doctor/consultations/" + consultationId, 403);
  await call(admin, "doctor/documents/" + versionId, 403);
});

test("nested consent, recording and test-order references must match their parent", async () => {
  const base = "doctor/consultations/" + consultationId;
  await call(doctor, base + "/consents/" + versionId + "/revoke", 404, {});
  await call(doctor, base + "/recordings/" + versionId, 404, { status: "uploaded" }, true, "PATCH");
  care = true;
  await call(doctor, "doctor/patients/" + secondPatient.id + "/record-entries", 404, {
    entity_type: "test_order", fields: { test_name: "Fixture", consultation_id: consultationId },
  });
  assert.deepEqual(writes, []);
});

for (const kind of ["transcript", "report"]) {
  test(`${kind} approval requires assignment or a current explicit grant even with broader chart access`, async () => {
    const url = "doctor/" + kind + "-versions/" + versionId + "/review";
    source.review_decision = null;
    care = true;
    await call(secondDoctor, url, 403, { decision: "approved", note: marker });
    assert.deepEqual(writes, []);
    assert.equal(denials.length, 1);
    assert.equal(JSON.stringify(denials).includes(marker), false);
    activeGrant = true;
    await call(secondDoctor, url, 200, { decision: "approved" });
    assert.ok(writes.some((sql) => sql.startsWith("UPDATE " + kind + "_versions")));
  });
}

test("clinical reads, decisions and publication require their seeded permissions", async () => {
  const limited = actor("doctor", [], doctor.id);
  await call(limited, "doctor/consultations", 403);
  await call(limited, "doctor/consultations/" + consultationId, 403);
  await call(limited, "doctor/transcripts/" + versionId, 403);
  await call(limited, "doctor/reports/" + reportId + "/publish", 403, {});
  await call(limited, "doctor/reports/" + reportId + "/withdraw", 403, {});
  await call(actor("patient", [], patient.id), "patient/reports/" + reportId, 403);
  await call(actor("patient", [], patient.id), "patient/medical-records/report/" + reportId, 403);
  await call(actor("patient", [], patient.id), "patient/appointments/" + appointmentId, 403);
  for (const who of [admin, staff, limited]) {
    for (const kind of ["transcript", "report"]) {
      await call(who, "doctor/" + kind + "-versions/" + versionId + "/review", 403, { decision: "approved" });
    }
  }
  await call(admin, "doctor/patients/" + patient.id + "/record", 403);
  await call(doctor, "internal/agents/reports", 403, {});
  assert.deepEqual(writes, []);
});

test("report versions cannot be read or created through an unrelated parent", async () => {
  await call(doctor, "doctor/reports/" + randomUUID() + "/versions/" + versionId, 404);
  const url = "doctor/reports/" + reportId + "/versions";
  const payload = { source_transcript_version_id: versionId, content: { fixture: true } };
  source.consultation_id = randomUUID();
  await call(doctor, url, 404, payload);
  source.consultation_id = consultationId;
  source.patient_user_id = secondPatient.id;
  await call(doctor, url, 404, payload);
  source.patient_user_id = patient.id;
  source.review_decision = null;
  await call(doctor, url, 409, payload);
  assert.deepEqual(writes, []);
  source.review_decision = "approved";
  await call(doctor, url, 201, payload);
});

test("no care access blocks proposal lists, detail and mutation", async () => {
  await call(secondDoctor, "doctor/patients/" + patient.id + "/proposals", 403);
  const base = "doctor/proposals/" + versionId;
  await call(secondDoctor, base, 403);
  await call(secondDoctor, base + "/apply", 403, {});
  assert.deepEqual(writes, []);
});

test("scheduling reviews require run ownership and care on every path", async () => {
  const base = "doctor/ai-scheduling/reviews";
  const detail = base + "/" + versionId;
  const denied = await call(doctor, base, 200);
  assert.deepEqual(denied.reviews, []);
  await call(doctor, detail, 403);
  await call(doctor, detail + "/decision", 403, { decision: "approved", note: marker });
  await call(secondDoctor, detail, 404);
  await call(secondDoctor, detail + "/decision", 404, { decision: "approved" });
  assert.deepEqual(writes, []);
  care = true;
  assert.equal((await call(doctor, base, 200)).reviews.length, 1);
  assert.equal((await call(secondDoctor, base, 200)).reviews.length, 0);
  await call(doctor, detail, 200);
});
