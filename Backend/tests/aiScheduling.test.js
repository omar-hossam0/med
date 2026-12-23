/**
 * AI Scheduling gateway tests — no PostgreSQL and no live Scheduler required.
 *
 * Covers the HTTP client (headers, retries, response validation, error
 * classification, secret redaction), the error mapping, and the route-level
 * authorization/gating that must happen BEFORE any upstream call.
 *
 * Run with `npm run test:ai-scheduling`.
 */
const { describe, it, before, after, beforeEach, mock } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");

// The gateway snapshots its configuration on import. Keep this test process
// independent of both developer files and inherited scheduler credentials.
mock.method(require("dotenv"), "config", () => ({ parsed: {} }));
delete process.env.GROQ_API_KEY;
process.env.SCHEDULER_ENABLED = "true";
process.env.SCHEDULER_BASE_URL = "http://127.0.0.1:1";
process.env.SCHEDULER_API_KEY = crypto.randomBytes(32).toString("hex");
process.env.SCHEDULER_ALLOW_REAL_PATIENTS = "false";
// Express imports the OCR routes at startup even for scheduling-only tests.
process.env.OCR_SERVICE_URL = "http://127.0.0.1:1";
process.env.OCR_SERVICE_API_KEY = crypto.randomBytes(32).toString("hex");

const pool = require("../config/db");
const authService = require("../services/authService");
const schedulerClient = require("../integrations/schedulerClient");
const { createSchedulerClient, SchedulerError } = require("../integrations/schedulerClient");
const aiSchedulingService = require("../services/aiSchedulingService");

const DOCTOR_ID = "22222222-2222-4222-8222-222222222222";
const PATIENT_ID = "11111111-1111-4111-8111-111111111111";
const STAFF_ID = "33333333-3333-4333-8333-333333333333";

/* ================================================================== */
/* 1. HTTP client                                                     */
/* ================================================================== */

function jsonResponse(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
    json: async () => (typeof body === "string" ? JSON.parse(body) : body),
  };
}

function silentLogger() {
  const lines = [];
  return {
    lines,
    warn: (message) => lines.push(String(message)),
    error: (message) => lines.push(String(message)),
  };
}

const CLIENT_CONFIG = {
  baseUrl: "http://scheduler.internal:8002",
  apiKey: "service-key-value",
  timeoutMs: 5_000,
  healthTimeoutMs: 1_000,
  readRetries: 1,
  retryBaseDelayMs: 1,
  maxBatch: 25,
  maxSlots: 200,
};

const SLOT_A = "2026-12-08T09:00:00.000Z";
const SLOT_B = "2026-12-08T09:30:00.000Z";

function validRow(overrides = {}) {
  return {
    rank: 1,
    patient_id: "appointment-1",
    patient: "Patient 1",
    level: 3,
    booked_at: "2026-12-07T18:00:00.000Z",
    appointment: SLOT_A,
    status: "OK",
    status_code: "proposed",
    reason: "Synthetic reason.",
    red_flags: [],
    score: 65,
    max_safe_wait_hours: 48,
    latest_safe_slot: "2026-12-09T18:00:00.000Z",
    needs_human_review: false,
    ...overrides,
  };
}

function validBody(rows = [validRow()]) {
  return { generated_at: "2026-12-07T20:00:00.000Z", schedule: rows };
}

describe("Scheduler HTTP client", () => {
  it("posts the batch with the service key and correlation id", async () => {
    const seen = [];
    const client = createSchedulerClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async (url, init) => {
        seen.push({ url, init });
        return jsonResponse(200, validBody());
      },
    });

    const result = await client.generateSchedule(
      { patients: [{ id: "a", name: "Patient 1", case: "x" }], freedate: [SLOT_A] },
      { requestId: "req-1" }
    );

    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, "http://scheduler.internal:8002/schedule");
    assert.equal(seen[0].init.method, "POST");
    assert.equal(seen[0].init.headers["X-API-Key"], "service-key-value");
    assert.equal(seen[0].init.headers["X-Request-ID"], "req-1");
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].statusCode, "proposed");
    assert.equal(result.rows[0].appointment.toISOString(), SLOT_A);
  });

  it("blocks readiness and generation before sending a request without a service key", async () => {
    let calls = 0;
    const client = createSchedulerClient({
      config: { ...CLIENT_CONFIG, apiKey: "" },
      logger: silentLogger(),
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse(200, validBody());
      },
    });
    await assert.rejects(() => client.readiness(), { code: "scheduler_not_configured" });
    await assert.rejects(
      () => client.generateSchedule({ patients: [] }),
      (err) => err.code === "scheduler_not_configured"
    );
    assert.equal(calls, 0);
  });

  it("maps an upstream 401 to a non-retryable credential error", async () => {
    let calls = 0;
    const client = createSchedulerClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse(401, { error: { code: "unauthorized_service", message: "no key" } });
      },
    });
    await assert.rejects(
      () => client.generateSchedule({}),
      (err) => err.code === "scheduler_unauthorized" && err.transient === false
    );
    assert.equal(calls, 1, "a 401 must never be retried");
  });

  it("retries a 503 once, then gives up", async () => {
    let calls = 0;
    const client = createSchedulerClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse(503, { error: { code: "scheduler_unavailable", message: "down" } });
      },
    });
    await assert.rejects(() => client.generateSchedule({}), (err) => err.code === "scheduler_unavailable");
    assert.equal(calls, 2);
  });

  it("honours Retry-After on 429", async () => {
    let calls = 0;
    const client = createSchedulerClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse(429, { error: { code: "provider_rate_limited", message: "slow" } }, { "retry-after": "1" });
      },
    });
    await assert.rejects(
      () => client.generateSchedule({}),
      (err) => err.code === "scheduler_rate_limited" && err.retryAfterSeconds === 1
    );
    assert.equal(calls, 2);
  });

  it("reports a provider failure without retrying", async () => {
    let calls = 0;
    const client = createSchedulerClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse(502, { error: { code: "provider_error", message: "groq failed" } });
      },
    });
    await assert.rejects(
      () => client.generateSchedule({}),
      (err) => err.code === "scheduler_provider_error" && err.transient === false
    );
    assert.equal(calls, 1);
  });

  it("rejects malformed JSON", async () => {
    const client = createSchedulerClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => jsonResponse(200, "{not json"),
    });
    await assert.rejects(
      () => client.generateSchedule({}),
      (err) => err.code === "scheduler_invalid_response"
    );
  });

  it("normalises a network failure and never leaks the key or the case text", async () => {
    const logger = silentLogger();
    const client = createSchedulerClient({
      config: CLIENT_CONFIG,
      logger,
      fetchImpl: async () => {
        throw Object.assign(new Error("connect ECONNREFUSED"), { name: "TypeError" });
      },
    });
    await assert.rejects(
      () => client.generateSchedule({ patients: [{ case: "confidential symptom text" }] }),
      (err) => {
        assert.equal(err.code, "scheduler_unavailable");
        assert.equal(JSON.stringify(err.message).includes("service-key-value"), false);
        assert.equal(JSON.stringify(err.message).includes("confidential symptom text"), false);
        return true;
      }
    );
    const logText = logger.lines.join("\n");
    assert.equal(logText.includes("service-key-value"), false);
    assert.equal(logText.includes("confidential symptom text"), false);
  });

  it("reports a timeout when the request is aborted", async () => {
    const client = createSchedulerClient({
      config: { ...CLIENT_CONFIG, readRetries: 0, timeoutMs: 30 },
      logger: silentLogger(),
      fetchImpl: (url, init) =>
        new Promise((resolve, reject) => {
          init.signal.addEventListener("abort", () =>
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }))
          );
        }),
    });
    await assert.rejects(() => client.generateSchedule({}), (err) => err.code === "scheduler_timeout");
  });
});

/* ================================================================== */
/* 2. Response validation                                             */
/* ================================================================== */

describe("Scheduler response validation", () => {
  async function generate(body) {
    const client = createSchedulerClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => jsonResponse(200, body),
    });
    return client.generateSchedule({});
  }

  it("rejects an unknown status code", async () => {
    await assert.rejects(
      () => generate(validBody([validRow({ status_code: "booked" })])),
      (err) => err.code === "scheduler_invalid_response"
    );
  });

  it("rejects an out-of-range urgency level", async () => {
    await assert.rejects(
      () => generate(validBody([validRow({ level: 9 })])),
      (err) => err.code === "scheduler_invalid_response"
    );
  });

  it("rejects an emergency row that carries an appointment", async () => {
    await assert.rejects(
      () => generate(validBody([validRow({ status_code: "emergency_escalation", appointment: SLOT_A })])),
      (err) => err.code === "scheduler_invalid_response"
    );
  });

  it("rejects a waiting-list row that carries an appointment", async () => {
    await assert.rejects(
      () => generate(validBody([validRow({ status_code: "waiting_list", appointment: SLOT_A })])),
      (err) => err.code === "scheduler_invalid_response"
    );
  });

  it("rejects a slot proposal with no appointment", async () => {
    await assert.rejects(
      () => generate(validBody([validRow({ appointment: null })])),
      (err) => err.code === "scheduler_invalid_response"
    );
  });

  it("rejects duplicate appointment times", async () => {
    await assert.rejects(
      () =>
        generate(
          validBody([
            validRow({ rank: 1, patient_id: "a", appointment: SLOT_A }),
            validRow({ rank: 2, patient_id: "b", appointment: SLOT_A }),
          ])
        ),
      (err) => err.code === "scheduler_invalid_response"
    );
  });

  it("rejects duplicate patient identifiers", async () => {
    await assert.rejects(
      () =>
        generate(
          validBody([
            validRow({ rank: 1, patient_id: "a", appointment: SLOT_A }),
            validRow({ rank: 2, patient_id: "a", appointment: SLOT_B }),
          ])
        ),
      (err) => err.code === "scheduler_invalid_response"
    );
  });

  it("rejects a missing needs_human_review flag", async () => {
    await assert.rejects(
      () => generate(validBody([validRow({ needs_human_review: undefined })])),
      (err) => err.code === "scheduler_invalid_response"
    );
  });

  it("accepts a waiting-list row with no appointment", async () => {
    const result = await generate(validBody([validRow({ status_code: "waiting_list", appointment: null })]));
    assert.equal(result.rows[0].appointment, null);
    assert.equal(result.rows[0].statusCode, "waiting_list");
  });
});

/* ================================================================== */
/* 3. Error mapping                                                   */
/* ================================================================== */

describe("Scheduler error mapping", () => {
  const { toHttpError } = aiSchedulingService._internal;

  it("maps unavailability to 503", () => {
    assert.equal(toHttpError(new SchedulerError({ code: "scheduler_unavailable", message: "x" })).statusCode, 503);
  });
  it("maps a timeout to 504", () => {
    assert.equal(toHttpError(new SchedulerError({ code: "scheduler_timeout", message: "x" })).statusCode, 504);
  });
  it("never maps an upstream 401 to a 401 for the receptionist", () => {
    assert.equal(toHttpError(new SchedulerError({ code: "scheduler_unauthorized", message: "x" })).statusCode, 502);
  });
  it("maps a provider failure to 502", () => {
    assert.equal(toHttpError(new SchedulerError({ code: "scheduler_provider_error", message: "x" })).statusCode, 502);
  });
});

/* ================================================================== */
/* 4. Route authorization and gating                                  */
/* ================================================================== */

let app;
const originalQuery = pool.query;
const originalConnect = pool.connect;
const originalGetSession = authService.getSessionByToken;
const originalGenerate = schedulerClient.generateSchedule;

const sessions = new Map();
let server;
let baseUrl;
let upstreamCalls;

function mint(userId, roles, permissions) {
  const token = crypto.randomBytes(32).toString("hex");
  const random = crypto.randomBytes(24).toString("hex");
  const signature = crypto.createHmac("sha256", token).update(random).digest("hex");
  const csrf = `${random}.${signature}`;
  sessions.set(token, {
    session: { id: "44444444-4444-4444-8444-444444444444", expires_at: new Date(Date.now() + 3_600_000) },
    user: {
      id: userId,
      full_name: "Test User",
      email: `test-${userId.slice(0, 4)}@medora.example`,
      status: "active",
      roles,
      permissions,
    },
  });
  return { cookie: `medora_session=${token}; medora_csrf=${csrf}`, csrf };
}

async function fakeQuery(sql) {
  if (sql.includes("FROM care_relationships") || sql.includes("AS granted")) {
    return { rows: [{ granted: false }], rowCount: 1 };
  }
  return { rows: [], rowCount: 0 };
}

describe("AI scheduling routes — authorization and gating", () => {
  let staff;
  let doctor;

  before(async () => {
    staff = mint(STAFF_ID, ["receptionist"], ["appointments.manage"]);
    doctor = mint(DOCTOR_ID, ["doctor"], ["appointments.view_own"]);

    authService.getSessionByToken = async (token) => sessions.get(token) || null;
    pool.query = fakeQuery;
    pool.connect = async () => ({ query: fakeQuery, release: () => {} });
    schedulerClient.generateSchedule = async () => {
      upstreamCalls += 1;
      return { generatedAt: new Date(), rows: [] };
    };

    app = require("../server");
    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(() => {
    upstreamCalls = 0;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    pool.query = originalQuery;
    pool.connect = originalConnect;
    authService.getSessionByToken = originalGetSession;
    schedulerClient.generateSchedule = originalGenerate;
  });

  async function api(path, { method = "GET", body, session, csrf = true } = {}) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (session) headers.Cookie = session.cookie;
    if (csrf && method !== "GET" && session) headers["x-csrf-token"] = session.csrf;
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  }

  const RUN_BODY = {
    doctor_id: DOCTOR_ID,
    consultation_type: "in_person",
    from: "2026-12-08",
    to: "2026-12-09",
  };

  it("401 for an anonymous caller", async () => {
    assert.equal((await api("/api/staff/ai-scheduling/eligible-requests")).status, 401);
    assert.equal((await api("/api/staff/ai-scheduling/runs")).status, 401);
    assert.equal((await api("/api/staff/ai-scheduling/proposals")).status, 401);
    assert.equal((await api("/api/staff/ai-scheduling/runs", { method: "POST", body: RUN_BODY })).status, 401);
    assert.equal(upstreamCalls, 0);
  });

  it("403 for a doctor on the staff scheduling routes", async () => {
    const result = await api("/api/staff/ai-scheduling/runs", { method: "POST", body: RUN_BODY, session: doctor });
    assert.equal(result.status, 403);
    assert.equal((await api("/api/staff/ai-scheduling/runs", { session: doctor })).status, 403);
    assert.equal((await api("/api/staff/ai-scheduling/proposals", { session: doctor })).status, 403);
    assert.equal(upstreamCalls, 0);
  });

  it("403 for staff without appointments.manage", async () => {
    const limited = mint("55555555-5555-4555-8555-555555555555", ["receptionist"], []);
    const result = await api("/api/staff/ai-scheduling/runs", { method: "POST", body: RUN_BODY, session: limited });
    assert.equal(result.status, 403);
    assert.equal((await api("/api/staff/ai-scheduling/proposals", { session: limited })).status, 403);
    assert.equal(upstreamCalls, 0);
  });

  it("403 without a CSRF token", async () => {
    const result = await api("/api/staff/ai-scheduling/runs", {
      method: "POST",
      body: RUN_BODY,
      session: staff,
      csrf: false,
    });
    assert.equal(result.status, 403);
    assert.equal(upstreamCalls, 0);
  });

  it("400 for an invalid date window", async () => {
    const result = await api("/api/staff/ai-scheduling/runs", {
      method: "POST",
      body: { ...RUN_BODY, to: "2026-12-01" },
      session: staff,
    });
    assert.equal(result.status, 400);
    assert.equal(upstreamCalls, 0);
  });

  it("400 for a window longer than the allowed range", async () => {
    const result = await api("/api/staff/ai-scheduling/runs", {
      method: "POST",
      body: { ...RUN_BODY, to: "2027-02-01" },
      session: staff,
    });
    assert.equal(result.status, 400);
    assert.equal(upstreamCalls, 0);
  });

  it("refuses to schedule real patients until the governance gate is opened", async () => {
    const result = await api("/api/staff/ai-scheduling/runs", { method: "POST", body: RUN_BODY, session: staff });
    assert.equal(result.status, 403);
    assert.equal(result.body.code, "scheduler_real_patients_disabled");
    assert.equal(upstreamCalls, 0, "the provider must not be called while the gate is closed");
  });

  it("404 for an unknown scheduling run id", async () => {
    const result = await api("/api/staff/ai-scheduling/runs/11111111-1111-4111-8111-111111111111", {
      session: staff,
    });
    assert.equal(result.status, 404);
  });

  it("403 for a doctor on the staff confirm route", async () => {
    const result = await api(
      "/api/staff/ai-scheduling/proposals/11111111-1111-4111-8111-111111111111/confirm",
      { method: "POST", body: { version: 1 }, session: doctor }
    );
    assert.equal(result.status, 403);
  });

  it("401 for an anonymous doctor review request", async () => {
    assert.equal((await api("/api/doctor/ai-scheduling/reviews")).status, 401);
  });

  it("403 for a receptionist on the doctor review routes", async () => {
    const result = await api("/api/doctor/ai-scheduling/reviews", { session: staff });
    assert.equal(result.status, 403);
  });
});
