/**
 * Pure unit tests — no PostgreSQL required.
 *
 * Covers the shared foundation added for the endpoint work: validators,
 * serializers, error mapping, slot generation, service authentication and the
 * operational-data sanitization rules. Run with `npm run test:unit`.
 */
const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");

const { Validator } = require("../utils/validators");
const { httpError } = require("../utils/httpError");
const {
  mapDbError, sha256, pagination, page, zonedTimeToUtc, localDateIn, dayWindow, dateOnly, iso,
} = require("../utils/dbHelpers");
const {
  serializeAppointment, serializeDoctor, serializeSlot, appointmentReference, serializeDashboardAppointment,
  toUiAppointmentStatus, toDbConsultationType, serializePatientProfile,
} = require("../utils/patientSerializers");
const {
  labStatusFromFlag, medicalRecordEntry, serializeMedication, serializeLabObservation,
} = require("../utils/clinicalSerializers");
const { generateSlots } = require("../services/schedulingService");
const { hasCareAccess } = require("../services/accessService");
const { safeEqual, requireServiceAuth } = require("../middleware/serviceAuth");
const {
  sanitize, summarize, rangeBounds, ACTIVITY_TITLES,
} = require("../services/adminAiMonitoringService");
const {
  maskPatient, percentChange, formatDuration, dailySeries,
} = require("../services/adminDashboardService");
const { slugify } = require("../services/adminDepartmentsService");
const {
  displayTime, displayDate, displayDateTime,
} = require("../utils/displayTime");
const {
  patientReference, ageFromDateOfBirth, conditionGroupOf,
  toDoctorAppointmentStatus, clockInZone, minutesBetween, statusSplit,
} = require("../utils/doctorWorkspace");

describe("Patient dashboard appointment timing", () => {
  it("uses clinic-local day and hides an unconfirmed flexible time", () => {
    const start = new Date("2026-12-22T23:30:00.000Z");
    const row = { id: crypto.randomUUID(), status: "confirmed", scheduled_start_at: start, timezone: "Africa/Cairo" };
    const confirmed = serializeDashboardAppointment(row);
    assert.equal(confirmed.date, "2026-12-23");
    assert.equal(confirmed.time, "01:30");
    const pending = serializeDashboardAppointment({ ...row, status: "pending_confirmation", requested_start_at: null });
    assert.equal(pending.startsAt, null);
    assert.equal(pending.date, "Flexible request");
    assert.equal(pending.time, "Time being arranged");
  });
});

describe("Validator extensions", () => {
  it("accepts and normalizes ISO datetimes", () => {
    const v = new Validator();
    assert.equal(v.datetime("2026-11-20T10:30:00Z", "at"), "2026-11-20T10:30:00.000Z");
    assert.equal(v.datetime("2026-11-20T10:30", "at"), "2026-11-20T10:30:00.000Z");
    assert.equal(v.hasErrors, false);
  });

  it("rejects a malformed datetime", () => {
    const v = new Validator();
    v.datetime("not-a-date", "at");
    assert.throws(() => v.done(), (err) => err.statusCode === 400 && err.code === "validation_error");
  });

  it("accepts future calendar dates but rejects impossible ones", () => {
    const v = new Validator();
    assert.equal(v.isoDate("2030-01-05", "date"), "2030-01-05");
    assert.equal(v.hasErrors, false);
    const bad = new Validator();
    bad.isoDate("2030-02-30", "date");
    assert.equal(bad.hasErrors, true);
  });

  it("validates time, weekday, JSON objects and SHA-256 hashes", () => {
    const v = new Validator();
    assert.equal(v.timeOfDay("09:30", "start"), "09:30:00");
    assert.equal(v.weekday(0, "weekday"), 0);
    assert.deepEqual(v.jsonObject({ a: 1 }, "payload"), { a: 1 });
    const hash = crypto.createHash("sha256").update("x").digest("hex");
    assert.equal(v.hexHash(hash, "hash"), hash);
    assert.equal(v.hasErrors, false);
  });

  it("rejects arrays as JSON objects, bad weekdays and bad hashes", () => {
    const v = new Validator();
    v.jsonObject([1, 2], "payload");
    v.weekday(9, "weekday");
    v.hexHash("nope", "hash");
    assert.equal(v.errors.length, 3);
  });

  it("accepts true/false in boolean and string form", () => {
    const v = new Validator();
    assert.equal(v.boolean("true", "flag"), true);
    assert.equal(v.boolean(false, "flag"), false);
    assert.equal(v.hasErrors, false);
  });
});

describe("dbHelpers", () => {
  it("maps PostgreSQL constraint failures to stable API codes", () => {
    assert.equal(mapDbError({ code: "23505", constraint: "uq_appointment_proposals_live_slot" }).code, "slot_taken");
    assert.equal(mapDbError({ code: "23505", constraint: "uq_agent_executions_idempotency" }).code, "agent_execution_conflict");
    assert.equal(mapDbError({ code: "23001" }).code, "version_conflict");
    assert.equal(mapDbError({ code: "42501" }).code, "clinical_access_denied");
    assert.equal(
      mapDbError({ code: "23514", message: "agent_executions/agent_1: transcript version X has not been reviewed by a doctor" }).code,
      "transcript_not_approved"
    );
    assert.equal(
      mapDbError({ code: "23514", message: "agent_executions/agent_2: report version X has not been reviewed by a doctor" }).code,
      "report_not_approved"
    );
    assert.equal(
      mapDbError({ code: "23505", constraint: "departments_name_key" }).code,
      "department_exists"
    );
    assert.equal(
      mapDbError({ code: "23505", constraint: "departments_slug_key" }).code,
      "department_exists"
    );
    assert.equal(
      mapDbError({ code: "23505", constraint: "uq_department_services_name" }).code,
      "department_service_exists"
    );
    assert.equal(mapDbError({ code: "23505", constraint: "unrelated_key" }).code, "conflict");
  });

  it("preserves deliberate HttpErrors unchanged", () => {
    const err = httpError(409, "consent_required", "Consent missing");
    assert.equal(mapDbError(err), err);
  });

  it("produces deterministic hashes and bounded pagination", () => {
    assert.equal(sha256("abc"), crypto.createHash("sha256").update("abc").digest("hex"));
    assert.deepEqual(pagination({ limit: "9999", offset: "-4" }), { limit: 200, offset: 0 });
    const result = page([1, 2, 3, 4], { limit: 2, offset: 1 });
    assert.deepEqual(result.rows, [2, 3]);
    assert.equal(result.pagination.hasMore, true);
  });

  it("converts Cairo wall-clock time to the correct UTC instant", () => {
    // Africa/Cairo is UTC+2 in winter; 09:00 local = 07:00 UTC.
    const utc = zonedTimeToUtc(2026, 11, 20, 9, 0, "Africa/Cairo");
    assert.equal(utc.toISOString(), "2026-11-20T07:00:00.000Z");
    assert.match(localDateIn("Africa/Cairo", new Date("2026-11-20T22:30:00Z")), /^\d{4}-\d{2}-\d{2}$/);
  });

  it("normalizes pg DATE and TIMESTAMPTZ values", () => {
    assert.equal(dateOnly("2026-11-20T10:00:00Z"), "2026-11-20");
    assert.equal(iso(new Date("2026-11-20T10:00:00Z")), "2026-11-20T10:00:00.000Z");
    assert.equal(iso(null), null);
  });
});

describe("Patient serializers", () => {
  it("maps the nine database statuses into the three UI buckets", () => {
    assert.equal(toUiAppointmentStatus("requested"), "Upcoming");
    assert.equal(toUiAppointmentStatus("in_progress"), "Upcoming");
    assert.equal(toUiAppointmentStatus("completed"), "Completed");
    assert.equal(toUiAppointmentStatus("cancelled"), "Cancelled");
    assert.equal(toUiAppointmentStatus("no_show"), "Cancelled");
    assert.equal(toDbConsultationType("In-Person"), "in_person");
    assert.equal(toDbConsultationType("Online"), "online");
  });

  it("maps the waiting status added by migration 020", () => {
    // 'waiting' is a live visit, so it belongs to the Upcoming bucket and must
    // carry its own precise label rather than being read as "Checked in".
    assert.equal(toUiAppointmentStatus("waiting"), "Upcoming");
    const row = {
      id: "11111111-1111-4111-8111-111111111111",
      doctor_user_id: "22222222-2222-4222-8222-222222222222",
      consultation_type: "in_person",
      status: "waiting",
      scheduled_start_at: "2026-11-20T09:00:00Z",
      scheduled_end_at: "2026-11-20T09:30:00Z",
      version: 3,
    };
    const shape = serializeAppointment(row);
    assert.equal(shape.status, "Upcoming");
    assert.equal(shape.rawStatus, "waiting");
    assert.equal(shape.statusLabel, "Waiting");
    // waiting sits after confirmation, so it must count as confirmed.
    assert.equal(shape.confirmed, true);
    assert.equal(shape.pendingConfirmation, false);
  });

  it("exposes visitType, room and waitMinutes from migration 020", () => {
    const row = {
      id: "11111111-1111-4111-8111-111111111111",
      doctor_user_id: "22222222-2222-4222-8222-222222222222",
      consultation_type: "in_person",
      visit_type: "follow_up",
      room: "Room 3",
      status: "waiting",
      scheduled_start_at: "2026-11-20T09:00:00Z",
      scheduled_end_at: "2026-11-20T09:30:00Z",
      waiting_at: new Date(Date.now() - 12 * 60000).toISOString(),
      version: 2,
    };
    const shape = serializeAppointment(row);
    assert.equal(shape.visitType, "follow_up");
    assert.equal(shape.visitTypeLabel, "Follow-up");
    assert.equal(shape.room, "Room 3");
    assert.equal(typeof shape.waitingAt, "string");
    // 12 minutes ago, so the wait counter must be 12 (or 11 across a tick).
    assert.ok(shape.waitMinutes >= 11 && shape.waitMinutes <= 13, `got ${shape.waitMinutes}`);
  });

  it("returns a null waitMinutes unless the appointment is actually waiting", () => {
    const base = {
      id: "11111111-1111-4111-8111-111111111111",
      doctor_user_id: "22222222-2222-4222-8222-222222222222",
      consultation_type: "in_person",
      scheduled_start_at: "2026-11-20T09:00:00Z",
      scheduled_end_at: "2026-11-20T09:30:00Z",
      version: 1,
    };
    assert.equal(
      serializeAppointment({ ...base, status: "confirmed", waiting_at: null }).waitMinutes,
      null
    );
    // A stale waiting_at on a non-waiting row must not produce a bogus counter.
    assert.equal(
      serializeAppointment({
        ...base,
        status: "in_progress",
        waiting_at: new Date(Date.now() - 30 * 60000).toISOString(),
      }).waitMinutes,
      null
    );
  });

  it("returns honest nulls for the migration 020 fields when absent", () => {
    const shape = serializeAppointment({
      id: "11111111-1111-4111-8111-111111111111",
      doctor_user_id: "22222222-2222-4222-8222-222222222222",
      consultation_type: "online",
      status: "confirmed",
      version: 1,
    });
    assert.equal(shape.visitType, null);
    assert.equal(shape.visitTypeLabel, null);
    assert.equal(shape.room, null);
    assert.equal(shape.checkedInAt, null);
    assert.equal(shape.waitingAt, null);
    assert.equal(shape.waitMinutes, null);
  });

  it("never exposes internal_notes in a patient response", () => {
    const row = {
      id: "11111111-1111-4111-8111-111111111111",
      doctor_user_id: "22222222-2222-4222-8222-222222222222",
      consultation_type: "in_person",
      status: "confirmed",
      scheduled_start_at: "2026-11-20T09:00:00Z",
      scheduled_end_at: "2026-11-20T09:30:00Z",
      internal_notes: "STAFF ONLY",
      version: 1,
    };
    const patientShape = serializeAppointment(row);
    assert.equal(patientShape.internalNotes, undefined);
    assert.equal(patientShape.durationMinutes, 30);
    assert.equal(patientShape.consultationType, "In-Person");
    assert.equal(patientShape.status, "Upcoming");
    assert.match(appointmentReference(row.id), /^MDR-[0-9A-F]{8}$/);
    const staffShape = serializeAppointment(row, { includeInternal: true });
    assert.equal(staffShape.internalNotes, "STAFF ONLY");
  });

  it("returns honest empties for doctor fields with no table", () => {
    const doctor = serializeDoctor({
      id: "33333333-3333-4333-8333-333333333333",
      full_name: "Dr. Test",
      professional_title: "Consultant",
      specialty: "Cardiology",
      verification_status: "verified",
      years_of_experience: 12,
    }, []);
    assert.equal(doctor.verified, true);
    assert.equal(doctor.photoUrl, null);
    assert.deepEqual(doctor.patientReviews, []);
    assert.deepEqual(doctor.languages, []);
    assert.deepEqual(doctor.services, []);
    assert.deepEqual(doctor.weekly, {});
    assert.equal(doctor.supportsInPerson, false);
    assert.equal(doctor.supportsOnline, false);
  });

  it("builds doctor weekly windows and consultation support flags", () => {
    const doctor = serializeDoctor({ id: "x", full_name: "Dr. A" }, [
      { weekday: 1, start_time: "09:00:00", end_time: "12:00:00", consultation_type: "both" },
    ]);
    assert.deepEqual(doctor.weekly[1], [{ start: "09:00", end: "12:00" }]);
    assert.equal(doctor.supportsInPerson, true);
    assert.equal(doctor.supportsOnline, true);
  });

  it("serializes slots without leaking internal fields", () => {
    const slot = serializeSlot({
      startsAt: new Date("2026-11-20T09:00:00Z"),
      endsAt: new Date("2026-11-20T09:30:00Z"),
      time: "11:00",
      available: true,
    });
    assert.deepEqual(Object.keys(slot).sort(), ["available", "endsAt", "startsAt", "time"]);
    assert.equal(slot.available, true);
  });

  it("returns a stable empty profile shape for legacy accounts", () => {
    const profile = serializePatientProfile(null, { id: "p1", full_name: "Test Patient", email: "t@example.test" });
    assert.equal(profile.completed, false);
    assert.equal(profile.profile_completed_at, null);
    assert.equal(profile.id, "p1");
  });
});

describe("Clinical serializers", () => {
  it("maps abnormal flags and never leaks preliminary-only values", () => {
    assert.equal(labStatusFromFlag("high"), "Abnormal");
    assert.equal(labStatusFromFlag("critical_low"), "Abnormal");
    assert.equal(labStatusFromFlag("normal"), "Normal");
    assert.equal(labStatusFromFlag(null), "Normal");
    const observation = serializeLabObservation({
      analyte_name: "Hb", value_numeric: "13.2", unit: "g/dL",
      reference_range: "12-16", abnormal_flag: "normal",
    });
    assert.equal(observation.status, "Normal");
    assert.equal(observation.value, "13.2");
  });

  it("builds record-feed keys and lowercased search text", () => {
    const entry = medicalRecordEntry({
      type: "visit", id: "v1", title: "Cardiology Visit",
      subtitle: "Follow up", facility: "Main Clinic", date: "2026-11-20", status: "Completed",
    });
    assert.equal(entry.key, "visit:v1");
    assert.equal(entry.searchText, "cardiology visit follow up main clinic");
  });

  it("does not invent refills or administration times", () => {
    const medication = serializeMedication({
      id: "m1", medication_name: "Aspirin", status: "active", source_type: "doctor_entered",
    }, "rx-1");
    assert.equal(medication.refillsRemaining, 0);
    assert.deepEqual(medication.times, []);
    assert.equal(medication.status, "Active");
  });
});

describe("Clinic day boundaries", () => {
  for (const [date, hours] of [["2026-04-24", 23], ["2026-10-29", 25], ["2026-12-31", 24]]) {
    it(`covers exactly the ${hours} local hours of ${date} in Cairo`, () => {
      const zone = "Africa/Cairo";
      const { start, end } = dayWindow(date, zone);
      assert.equal((end - start) / 3600000, hours);
      assert.notEqual(localDateIn(zone, new Date(start.getTime() - 1)), date);
      assert.equal(localDateIn(zone, start), date);
      assert.equal(localDateIn(zone, new Date(end.getTime() - 1)), date);
      assert.notEqual(localDateIn(zone, end), date);
    });
  }
});

describe("Slot generation (fake executor)", () => {
  /** Minimal executor that returns canned rows based on query fragments. */
  function fakeExecutor({ windows, timeOff = [], appointments = [], proposals = [] }) {
    return {
      async query(sql) {
        if (sql.includes("JOIN doctor_profiles dp") && sql.includes("FROM users u")) {
          return { rows: [{ id: "d1", status: "active", verification_status: "verified", timezone: "Africa/Cairo" }], rowCount: 1 };
        }
        if (sql.includes("FROM doctor_availability")) return { rows: windows };
        if (sql.includes("FROM doctor_time_off")) return { rows: timeOff };
        if (sql.includes("FROM appointment_proposals")) return { rows: proposals };
        if (sql.includes("FROM appointments")) return { rows: appointments };
        return { rows: [] };
      },
    };
  }

  const future = new Date(Date.now() + 3 * 86400000);
  const date = localDateIn("Africa/Cairo", future);
  const [year, month, day] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(year, month - 1, day, 12)).getUTCDay();
  const slotFor = (hour, minute) => {
    const start = zonedTimeToUtc(year, month, day, hour, minute, "Africa/Cairo");
    return { start, end: new Date(start.getTime() + 30 * 60000) };
  };

  it("generates slots from an availability window", async () => {
    const result = await generateSlots(fakeExecutor({
      windows: [{ weekday, start_time: "09:00:00", end_time: "10:00:00", slot_minutes: 30, consultation_type: "both", window_timezone: "Africa/Cairo" }],
    }), { doctorId: "d1", date, consultationType: "in_person" });
    assert.equal(result.slots.length, 2);
    assert.equal(result.slots.every((slot) => slot.available), true);
    assert.match(result.slots[0].time, /^\d{2}:\d{2}$/);
  });

  it("subtracts time-off, booked appointments and live proposals", async () => {
    const first = slotFor(9, 0);
    const second = slotFor(9, 30);
    const result = await generateSlots(fakeExecutor({
      windows: [{ weekday, start_time: "09:00:00", end_time: "10:00:00", slot_minutes: 30, consultation_type: "both", window_timezone: "Africa/Cairo" }],
      appointments: [{ starts_at: first.start, ends_at: first.end }],
      proposals: [{ starts_at: second.start, ends_at: second.end }],
    }), { doctorId: "d1", date, consultationType: "in_person" });
    assert.equal(result.slots.filter((slot) => slot.available).length, 0);
  });

  it("subtracts a doctor time-off range overlapping the slot", async () => {
    const first = slotFor(9, 0);
    const result = await generateSlots(fakeExecutor({
      windows: [{ weekday, start_time: "09:00:00", end_time: "10:00:00", slot_minutes: 30, consultation_type: "in_person", window_timezone: "Africa/Cairo" }],
      timeOff: [{ starts_at: new Date(first.start.getTime() - 60000), ends_at: first.end }],
    }), { doctorId: "d1", date, consultationType: "in_person" });
    assert.equal(result.slots[0].available, false);
    assert.equal(result.slots[1].available, true);
  });

  it("rejects a date in the past", async () => {
    await assert.rejects(
      () => generateSlots(fakeExecutor({ windows: [] }), { doctorId: "d1", date: "2000-01-01", consultationType: "online" }),
      (err) => err.statusCode === 400
    );
  });
});

describe("Access control helpers", () => {
  it("hasCareAccess uses a parameterized EXISTS query with an expiry check", async () => {
    let captured = "";
    const executor = {
      async query(sql, params) {
        captured = sql;
        assert.equal(params[0], "patient-1");
        assert.equal(params[1], "doctor-1");
        return { rows: [{ granted: true }] };
      },
    };
    assert.equal(await hasCareAccess(executor, "doctor-1", "patient-1"), true);
    assert.match(captured, /care_relationships/);
    assert.match(captured, /expires_at > now\(\)/);
    assert.match(captured, /appointments/);
    assert.match(captured, /consultations/);
  });
});

describe("Service authentication", () => {
  it("compares tokens in constant time and rejects empty/mismatched values", () => {
    assert.equal(safeEqual("secret", "secret"), true);
    assert.equal(safeEqual("secret", "different"), false);
    assert.equal(safeEqual("", ""), false);
  });

  it("fails closed when AGENT_SERVICE_TOKEN is unset", () => {
    const previous = process.env.AGENT_SERVICE_TOKEN;
    delete process.env.AGENT_SERVICE_TOKEN;
    let captured;
    requireServiceAuth({ get: () => undefined, cookies: {} }, {}, (err) => { captured = err; });
    assert.equal(captured.statusCode, 503);
    assert.equal(captured.code, "service_auth_failed");
    if (previous !== undefined) process.env.AGENT_SERVICE_TOKEN = previous;
  });

  it("returns 403 for a browser session and 401 for an anonymous caller", () => {
    const previous = process.env.AGENT_SERVICE_TOKEN;
    process.env.AGENT_SERVICE_TOKEN = "test-service-token";
    let missing;
    requireServiceAuth({ get: () => undefined, cookies: {} }, {}, (err) => { missing = err; });
    assert.equal(missing.statusCode, 401);
    let browser;
    requireServiceAuth({ get: () => undefined, cookies: { medora_session: "abc" } }, {}, (err) => { browser = err; });
    assert.equal(browser.statusCode, 403);
    let called = false;
    requireServiceAuth({ get: (name) => name === "x-service-token" ? "test-service-token" : undefined, cookies: {} }, {}, (err) => {
      called = err === undefined;
    });
    assert.equal(called, true);
    if (previous === undefined) delete process.env.AGENT_SERVICE_TOKEN;
    else process.env.AGENT_SERVICE_TOKEN = previous;
  });
});

describe("Operational data sanitization", () => {
  it("AI monitoring rows never contain clinical or patient fields", () => {
    const row = sanitize({
      id: "job-1", consultation_id: "consult-1", status: "succeeded",
      doctor_id: "doc-1", doctor_name: "Dr. Test", specialty: "Cardiology",
      department: "Cardiology", created_at: "2026-11-20T10:00:00Z",
      started_at: "2026-11-20T10:00:00Z", completed_at: "2026-11-20T10:00:05Z",
      processing_seconds: "5", workflow_status: "approved",
      content: "CLINICAL NARRATIVE", patient_user_id: "patient-1",
      patient_name: "Real Patient",
    });
    const serialized = JSON.stringify(row);
    for (const forbidden of ["CLINICAL NARRATIVE", "patient_user_id", "patient-1", "Real Patient", "content"]) {
      assert.equal(serialized.includes(forbidden), false, `leaked ${forbidden}`);
    }
    assert.equal(row.processingStatus, "success");
    assert.equal(row.processingSeconds, 5);
  });

  it("summarize derives counts rather than hardcoding them", () => {
    const summary = summarize([
      { workflowStatus: "approved", processingStatus: "success", processingSeconds: 10 },
      { workflowStatus: "draft", processingStatus: "failed", processingSeconds: null },
      { workflowStatus: "awaiting_review", processingStatus: "queued", processingSeconds: null },
    ]);
    assert.equal(summary.total, 3);
    assert.equal(summary.approved, 1);
    assert.equal(summary.successRate, 50);
    assert.equal(summary.averageSeconds, 10);
  });

  it("admin dashboard masks patient names", () => {
    assert.match(maskPatient("12345678-abcd-0000-0000-000000000000"), /^Patient [0-9A-F]{4}$/);
  });

  it("admin dashboard computes honest period changes", () => {
    assert.deepEqual(percentChange(10, 8, "vs last week"), {
      value: "25%", direction: "up", label: "vs last week",
    });
    assert.deepEqual(percentChange(8, 10, "vs last week"), {
      value: "20%", direction: "down", label: "vs last week",
    });
    assert.deepEqual(percentChange(5, 5, "vs yesterday"), {
      value: "0%", direction: "up", label: "vs yesterday",
    });
    assert.deepEqual(percentChange(3, 0, "vs yesterday"), {
      value: "New", direction: "up", label: "vs yesterday",
    });
    // No honest comparison exists when both periods are zero.
    assert.equal(percentChange(0, 0, "vs yesterday"), null);
  });

  it("admin dashboard formats uptime without inventing precision", () => {
    assert.equal(formatDuration(0), "0m");
    assert.equal(formatDuration(59), "0m");
    assert.equal(formatDuration(3600), "1h 0m");
    assert.equal(formatDuration(90061), "1d 1h");
  });

  it("admin dashboard aligns a daily series to complete UTC days", () => {
    const start = new Date("2026-11-20T00:00:00Z");
    assert.deepEqual(
      dailySeries(
        [
          { day: "2026-11-20", total: 2 },
          { day: "2026-11-22T00:00:00Z", total: 5 },
        ],
        start,
        4,
        "total"
      ),
      [2, 0, 5, 0]
    );
  });

  it("AI monitoring ranges end at the next UTC midnight", () => {
    const { start, end, days } = rangeBounds({ range: "7d" });
    assert.equal(days, 7);
    assert.equal(end.getUTCHours(), 0);
    assert.equal(end.getUTCMinutes(), 0);
    assert.equal(end.getUTCSeconds(), 0);
    assert.equal(end.getTime() - start.getTime(), 7 * 86400000);
  });

  it("AI monitoring reports unknown success when no run completed", () => {
    const summary = summarize([
      { workflowStatus: "draft", processingStatus: "queued", processingSeconds: null },
    ]);
    assert.equal(summary.successRate, null);
    assert.equal(summary.averageSeconds, 0);
  });

  it("department slugs are stable and URL-safe", () => {
    assert.equal(slugify("  Cardiology & Heart  "), "cardiology-heart");
    assert.equal(slugify("!!!"), "");
  });

  it("admin timestamps carry a display label and stay UTC-aligned", () => {
    const now = new Date("2026-11-28T21:00:00Z");
    assert.equal(displayTime("2026-11-28T09:00:00Z"), "09:00 AM");
    assert.equal(displayDate("2026-11-27T14:22:00Z"), "Nov 27, 2026");
    assert.equal(displayDateTime("2026-11-28T10:24:00Z", now), "Today, 10:24 AM");
    assert.equal(displayDateTime("2026-11-27T23:30:00Z", now), "Yesterday, 11:30 PM");
    assert.equal(displayDateTime("2026-11-25T09:10:00Z", now), "Nov 25, 09:10 AM");
    // Absent values render as an empty label instead of "Invalid Date".
    assert.equal(displayTime(null), "");
    assert.equal(displayDate(undefined), "");
    assert.equal(displayDateTime("not-a-date", now), "");
  });

  it("doctor workspace helpers derive display values without inventing data", () => {
    // Display reference is derived from the UUID and carries no clinical meaning.
    assert.equal(patientReference("7f3a9c12-0000-4000-8000-000000000000"), "PT-7F3A9C");
    assert.equal(patientReference(null), null);

    // Age is exact on the birthday and one day before it.
    const at = new Date("2026-11-29T12:00:00Z");
    assert.equal(ageFromDateOfBirth("1990-11-29", at), 36);
    assert.equal(ageFromDateOfBirth("1990-11-30", at), 35);
    assert.equal(ageFromDateOfBirth(null, at), null);
    assert.equal(ageFromDateOfBirth("not-a-date", at), null);

    // Unknown conditions fall into "Other" rather than disappearing.
    assert.equal(conditionGroupOf("Essential hypertension"), "Hypertension");
    assert.equal(conditionGroupOf("Type 2 diabetes mellitus"), "Diabetes");
    assert.equal(conditionGroupOf("Coronary artery disease"), "Heart Disease");
    assert.equal(conditionGroupOf("Migraine"), "Other");
    assert.equal(conditionGroupOf(null), null);

    // checked_in is the only persisted "arrived" state; Arrived is never invented.
    assert.equal(toDoctorAppointmentStatus("checked_in"), "Waiting");
    assert.equal(toDoctorAppointmentStatus("in_progress"), "In Progress");
    assert.equal(toDoctorAppointmentStatus("confirmed"), "Upcoming");
    assert.equal(toDoctorAppointmentStatus("no_show"), "Cancelled");

    // Clinic clock is rendered in the doctor's timezone.
    assert.equal(clockInZone("2026-11-29T08:00:00Z", "Africa/Cairo"), "10:00");
    assert.equal(minutesBetween("2026-11-29T10:00:00Z", "2026-11-29T10:30:00Z"), 30);
    assert.equal(minutesBetween(null, null), 30);

    const split = statusSplit(["checked_in", "checked_in", "completed", "cancelled"]);
    assert.deepEqual(
      split.map((row) => [row.status, row.count]),
      [["Completed", 1], ["Waiting", 2], ["Cancelled", 1]]
    );
    assert.equal(split.reduce((total, row) => total + row.count, 0), 4);
    assert.deepEqual(statusSplit([]), []);
  });

  it("operational activity copy never contains clinical vocabulary", () => {
    const serialized = JSON.stringify(ACTIVITY_TITLES);
    for (const forbidden of ["transcript", "diagnosis", "content", "patient_name"]) {
      assert.equal(serialized.includes(forbidden), false, `activity copy leaked ${forbidden}`);
    }
    // Raw event types are internal names and must not be echoed to the UI.
    for (const meta of Object.values(ACTIVITY_TITLES)) {
      assert.equal(meta.detail.includes("event_type"), false);
      assert.equal(typeof meta.detail, "string");
      assert.ok(meta.detail.length > 0);
    }
  });
});

describe("Route inventory", () => {
  const routers = {
    patient: require("../routes/patientRoutes"),
    doctor: require("../routes/doctorRoutes"),
    staff: require("../routes/staffRoutes"),
    notifications: require("../routes/notificationRoutes"),
    reference: require("../routes/referenceRoutes"),
    adminExtensions: require("../routes/adminExtensionRoutes"),
    internalAgents: require("../routes/internalAgentRoutes"),
  };

  function paths(router) {
    return router.stack.filter((layer) => layer.route).map((layer) => layer.route.path);
  }

  it("patient router exposes profile, doctors, dashboard and clinical reads", () => {
    const p = paths(routers.patient);
    for (const expected of ["/profile", "/doctors", "/dashboard", "/appointments", "/availability/slots", "/medical-records", "/lab-results", "/prescriptions", "/medications", "/reports", "/follow-ups"]) {
      assert.ok(p.includes(expected), `missing ${expected}`);
    }
  });

  it("doctor router exposes consultations, transcripts, reports and proposals", () => {
    const p = paths(routers.doctor);
    for (const expected of ["/dashboard", "/patients", "/me", "/availability", "/consultations", "/consultations/:id/consents", "/transcripts/:id/versions", "/transcript-versions/:id/review", "/consultations/:id/reports", "/report-versions/:id/review", "/reports/:id/publish", "/patients/:id/record", "/proposals/:id/apply", "/follow-ups/:id/proposals"]) {
      assert.ok(p.includes(expected), `missing ${expected}`);
    }
  });

  it("staff router exposes scheduling operations and booking handoff", () => {
    const p = paths(routers.staff);
    for (const expected of ["/me", "/dashboard", "/appointments", "/appointments/:id/schedule", "/appointments/:id/confirm", "/appointments/:id/check-in", "/appointments/:id/start", "/appointments/:id/complete", "/appointments/:id/no-show", "/appointments/:id/notes", "/appointment-proposals/:id/book"]) {
      assert.ok(p.includes(expected), `missing ${expected}`);
    }
  });

  it("staff router exposes the reception-operations surface added for migration 020", () => {
    const p = paths(routers.staff);
    for (const expected of [
      // Patient directory and administration
      "/patients",
      "/patients/:id",
      "/patients/:id/appointments",
      "/patients/:id/invitations",
      // Staff-side booking and lifecycle
      "/appointments/:id/wait",
      "/appointments/:id/reschedule",
      "/appointments/:id/cancel",
      // Multi-author front-desk notes
      "/appointments/:id/notes",
      // Booking wizard inputs
      "/doctors",
      "/availability/slots",
      // Follow-up read model
      "/follow-ups",
    ]) {
      assert.ok(p.includes(expected), `missing ${expected}`);
    }
  });

  it("staff router keeps the patient-detail route ahead of nothing that shadows it", () => {
    // /patients is a static segment and must never be captured by /patients/:id.
    const p = paths(routers.staff);
    assert.ok(p.includes("/patients"));
    assert.ok(p.includes("/patients/:id"));
  });

  it("admin, reference and internal agent routers expose their catalogues", () => {
    const admin = paths(routers.adminExtensions);
    for (const expected of ["/dashboard", "/ai/reports", "/ai/summary", "/ai/daily-series", "/ai/doctors/ranking", "/ai/health", "/ai/activities", "/ai/reports/:id/events", "/departments", "/departments/:id/doctors", "/departments/:id/services"]) {
      assert.ok(admin.includes(expected), `missing ${expected}`);
    }
    const reference = paths(routers.reference);
    for (const expected of ["/documents", "/documents/:id", "/versions", "/versions/:id/extraction", "/versions/:id/quality-review", "/versions/:id/approve", "/versions/:id/index", "/versions/:id/chunks", "/rag/query", "/rag/queries/:id", "/rag/conversations", "/rag/conversations/:id"]) {
      assert.ok(reference.includes(expected), `missing ${expected}`);
    }
    const agents = paths(routers.internalAgents);
    for (const expected of ["/transcription", "/reports", "/profile-organization", "/follow-up-scheduling", "/extraction"]) {
      assert.ok(agents.includes(expected), `missing ${expected}`);
    }
  });
});
