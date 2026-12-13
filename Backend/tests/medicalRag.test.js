/**
 * Medical RAG gateway tests — no PostgreSQL and no live RAG service required.
 *
 * Three layers are covered:
 *   1. `integrations/ragClient` against a fake `fetch` (headers, retries,
 *      response validation, error classification, secret redaction);
 *   2. `services/ragDocumentIdentity` (namespace round-trip and the reserved
 *      `report:` namespace);
 *   3. the real Express stack (middleware → routes → controllers → services)
 *      with a fake pool and fake sessions, proving that every rejected
 *      authorization path returns BEFORE the upstream RAG is called.
 *
 * Run with `npm run test:unit` (this file is also part of `npm test`).
 */
const { describe, it, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");

const pool = require("../config/db");
const authService = require("../services/authService");
const ragClient = require("../integrations/ragClient");
const { createRagClient, RagServiceError } = require("../integrations/ragClient");
const identity = require("../services/ragDocumentIdentity");
const medicalRagService = require("../services/medicalRagService");

const PATIENT_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_PATIENT_ID = "99999999-9999-4999-8999-999999999999";
const DOCTOR_ID = "22222222-2222-4222-8222-222222222222";
const PATIENT_USER_ID = "33333333-3333-4333-8333-333333333333";
const CONVERSATION_ID = "55555555-5555-4555-8555-555555555555";

/* ================================================================== */
/* 1. HTTP client                                                     */
/* ================================================================== */

function jsonResponse(status, body, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    text: async () => (typeof body === "string" ? body : JSON.stringify(body)),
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
  baseUrl: "http://rag.internal:8000",
  apiKey: "service-key-value",
  timeoutMs: 5_000,
  healthTimeoutMs: 1_000,
  ingestRetries: 0,
  readRetries: 1,
  retryBaseDelayMs: 1,
};

describe("RAG HTTP client", () => {
  it("posts to the documented path with the service key and correlation id", async () => {
    const seen = [];
    const client = createRagClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async (url, init) => {
        seen.push({ url, init });
        return jsonResponse(200, { answer: "ok", sources: [] });
      },
    });

    const result = await client.askQuestion(
      { patient_id: PATIENT_ID, doctor_query: "latest creatinine?" },
      { requestId: "req-abc-123" }
    );

    assert.equal(seen.length, 1);
    assert.equal(seen[0].url, "http://rag.internal:8000/rag/ask");
    assert.equal(seen[0].init.method, "POST");
    assert.equal(seen[0].init.headers["X-API-Key"], "service-key-value");
    assert.equal(seen[0].init.headers["X-Request-ID"], "req-abc-123");
    assert.equal(seen[0].init.headers["Content-Type"], "application/json");
    assert.deepEqual(JSON.parse(seen[0].init.body), {
      patient_id: PATIENT_ID,
      doctor_query: "latest creatinine?",
    });
    assert.equal(result.answer, "ok");
  });

  it("normalises a valid answer and its sources", async () => {
    const client = createRagClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () =>
        jsonResponse(200, {
          answer: "Creatinine is 1.8 mg/dL.",
          sources: [
            {
              document_id: "doc:lab-001",
              doc_type: "lab_result",
              doc_date: "2026-11-20",
              reference_snippet: "Creatinine: 1.8 mg/dL",
            },
          ],
        }),
    });

    const result = await client.askQuestion({ patient_id: PATIENT_ID, doctor_query: "q" });
    assert.equal(result.sources.length, 1);
    assert.equal(result.sources[0].documentId, "doc:lab-001");
    assert.equal(result.sources[0].docDate, "2026-11-20");
  });

  it("drops an unparseable document date instead of inventing one", async () => {
    const client = createRagClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () =>
        jsonResponse(200, {
          answer: "a",
          sources: [
            { document_id: "doc:x", doc_type: "lab_result", doc_date: "not-a-date", reference_snippet: "s" },
          ],
        }),
    });
    const result = await client.askQuestion({ patient_id: PATIENT_ID, doctor_query: "q" });
    assert.equal(result.sources[0].docDate, null);
  });

  it("rejects a response that is missing required fields", async () => {
    const client = createRagClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => jsonResponse(200, { answer: "a" }),
    });
    await assert.rejects(
      () => client.askQuestion({ patient_id: PATIENT_ID, doctor_query: "q" }),
      (err) => err instanceof RagServiceError && err.code === "rag_bad_response"
    );
  });

  it("rejects malformed JSON", async () => {
    const client = createRagClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => jsonResponse(200, "{not json"),
    });
    await assert.rejects(
      () => client.askQuestion({ patient_id: PATIENT_ID, doctor_query: "q" }),
      (err) => err.code === "rag_bad_response"
    );
  });

  it("maps an upstream 401 to a non-retryable service-credential error", async () => {
    let calls = 0;
    const client = createRagClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse(401, { error: { code: "unauthorized", message: "no key" } });
      },
    });
    await assert.rejects(
      () => client.askQuestion({ patient_id: PATIENT_ID, doctor_query: "q" }),
      (err) => err.code === "rag_unauthorized" && err.transient === false
    );
    assert.equal(calls, 1, "a 401 must never be retried");
  });

  it("honours Retry-After on 429 and stops after the bounded retry", async () => {
    let calls = 0;
    const client = createRagClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse(429, { error: { code: "rate_limited", message: "slow down" } }, { "retry-after": "1" });
      },
    });
    await assert.rejects(
      () => client.askQuestion({ patient_id: PATIENT_ID, doctor_query: "q" }),
      (err) => err.code === "rag_busy" && err.retryAfterSeconds === 1
    );
    assert.equal(calls, 2, "one retry after the initial 429");
  });

  it("does not retry a model mismatch", async () => {
    let calls = 0;
    const client = createRagClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse(503, { error: { code: "model_mismatch", message: "reindex" } });
      },
    });
    await assert.rejects(
      () => client.askQuestion({ patient_id: PATIENT_ID, doctor_query: "q" }),
      (err) => err.code === "rag_model_mismatch"
    );
    assert.equal(calls, 1);
  });

  it("retries a 503 dependency failure once, then gives up", async () => {
    let calls = 0;
    const client = createRagClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse(503, { error: { code: "dependency_unavailable", message: "qdrant" } });
      },
    });
    await assert.rejects(
      () => client.askQuestion({ patient_id: PATIENT_ID, doctor_query: "q" }),
      (err) => err.code === "rag_unavailable"
    );
    assert.equal(calls, 2);
  });

  it("normalises a network failure without leaking the URL or key", async () => {
    const logger = silentLogger();
    const client = createRagClient({
      config: CLIENT_CONFIG,
      logger,
      fetchImpl: async () => {
        throw Object.assign(new Error("connect ECONNREFUSED"), { name: "TypeError" });
      },
    });
    await assert.rejects(
      () => client.askQuestion({ patient_id: PATIENT_ID, doctor_query: "secret question" }),
      (err) => {
        assert.equal(err.code, "rag_unavailable");
        assert.equal(JSON.stringify(err.message).includes("service-key-value"), false);
        assert.equal(JSON.stringify(err.message).includes("secret question"), false);
        return true;
      }
    );
    const logText = logger.lines.join("\n");
    assert.equal(logText.includes("service-key-value"), false, "the key must never be logged");
    assert.equal(logText.includes("secret question"), false, "the question must never be logged");
  });

  it("reports a timeout when the request is aborted", async () => {
    const client = createRagClient({
      config: { ...CLIENT_CONFIG, readRetries: 0, timeoutMs: 30 },
      logger: silentLogger(),
      fetchImpl: (url, init) =>
        new Promise((resolve, reject) => {
          init.signal.addEventListener("abort", () => {
            reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
          });
        }),
    });
    await assert.rejects(
      () => client.askQuestion({ patient_id: PATIENT_ID, doctor_query: "q" }),
      (err) => err.code === "rag_timeout"
    );
  });

  it("never retries ingestion by default", async () => {
    let calls = 0;
    const client = createRagClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse(503, { error: { code: "dependency_unavailable", message: "qdrant" } });
      },
    });
    await assert.rejects(
      () => client.ingestDocument({ patient_id: PATIENT_ID, document_id: "doc:x" }),
      (err) => err.code === "rag_unavailable"
    );
    assert.equal(calls, 1, "a timed-out or failed ingest must not be replayed blindly");
  });

  it("accepts only the documented 202 ingestion body", async () => {
    const client = createRagClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => jsonResponse(202, { document_id: "doc:x", status: "processing" }),
    });
    const result = await client.ingestDocument({ patient_id: PATIENT_ID, document_id: "doc:x" });
    assert.deepEqual(result, { documentId: "doc:x", status: "processing" });

    const liar = createRagClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => jsonResponse(202, { document_id: "doc:x", status: "indexed" }),
    });
    await assert.rejects(
      () => liar.ingestDocument({ patient_id: PATIENT_ID, document_id: "doc:x" }),
      (err) => err.code === "rag_bad_response"
    );
  });

  it("fails closed when the service is not configured", async () => {
    const client = createRagClient({
      config: { ...CLIENT_CONFIG, baseUrl: "", apiKey: "" },
      logger: silentLogger(),
      fetchImpl: async () => jsonResponse(200, {}),
    });
    await assert.rejects(
      () => client.askQuestion({ patient_id: PATIENT_ID, doctor_query: "q" }),
      (err) => err.code === "rag_not_configured"
    );
  });

  it("validates the patient-summary envelope", async () => {
    const client = createRagClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () =>
        jsonResponse(200, {
          status: "no_records",
          message: "No indexed documents.",
          sections: [],
          sources: [],
        }),
    });
    const result = await client.getPatientSummary({ patient_id: PATIENT_ID });
    assert.equal(result.status, "no_records");

    const invalid = createRagClient({
      config: CLIENT_CONFIG,
      logger: silentLogger(),
      fetchImpl: async () => jsonResponse(200, { status: "ready", message: "", sections: [], sources: [] }),
    });
    await assert.rejects(
      () => invalid.getPatientSummary({ patient_id: PATIENT_ID }),
      (err) => err.code === "rag_bad_response"
    );
  });
});

/* ================================================================== */
/* 2. Document identity                                               */
/* ================================================================== */

describe("RAG document identity", () => {
  it("round-trips an approved report id", () => {
    const id = identity.reportDocumentId(PATIENT_ID);
    assert.equal(id, `report:${PATIENT_ID}`);
    assert.deepEqual(identity.parseDocumentId(id), { namespace: "report", id: PATIENT_ID });
  });

  it("round-trips an uploaded document id", () => {
    const id = identity.uploadDocumentId("lab-001");
    assert.equal(id, "doc:lab-001");
    assert.deepEqual(identity.parseDocumentId(id), { namespace: "doc", id: "lab-001" });
  });

  it("refuses an id with no recognised namespace", () => {
    assert.equal(identity.parseDocumentId("lab-001"), null);
    assert.equal(identity.parseDocumentId("other:lab-001"), null);
    assert.equal(identity.parseDocumentId(""), null);
    assert.equal(identity.parseDocumentId("x".repeat(200)), null);
  });

  it("reserves the report namespace for the approved-report path", () => {
    assert.equal(identity.isAcceptableIngestDocumentId("report:abc"), false);
    assert.equal(identity.isAcceptableIngestDocumentId("doc:abc"), true);
    assert.equal(identity.isAcceptableIngestDocumentId(""), false);
  });
});

/* ================================================================== */
/* 3. Express authorization                                           */
/* ================================================================== */

// `server` is required INSIDE `before()`: middleware/auth.js destructures
// `getSessionByToken` at module load, so the fake session store must be in
// place before the Express app is first required.
let app;

const originalQuery = pool.query;
const originalConnect = pool.connect;
const originalGetSession = authService.getSessionByToken;
const originalAsk = ragClient.askQuestion;
const originalSummary = ragClient.getPatientSummary;
const originalIngest = ragClient.ingestDocument;
const originalToken = process.env.AGENT_SERVICE_TOKEN;
const originalSynthetic = process.env.RAG_ALLOW_SYNTHETIC_REPORTS;

const sessions = new Map();
let server;
let baseUrl;
let upstreamCalls;
let careAccessGranted;
let patientExists;
let conversationRows;
let capturedQueries;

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
  capturedQueries.push(sql);

  if (sql.includes("r.name = 'patient'")) {
    return { rows: patientExists ? [{ patient_id: PATIENT_ID }] : [], rowCount: patientExists ? 1 : 0 };
  }
  if (sql.includes("AS granted")) {
    return { rows: [{ granted: careAccessGranted }], rowCount: 1 };
  }
  if (sql.includes("SELECT DISTINCT patient_user_id")) {
    return { rows: conversationRows, rowCount: conversationRows.length };
  }
  if (sql.includes("FROM rag_queries") && sql.includes("ORDER BY created_at ASC")) {
    return { rows: [], rowCount: 0 };
  }
  if (sql.includes("INSERT INTO rag_queries")) {
    return { rows: [{ id: CONVERSATION_ID, created_at: new Date() }], rowCount: 1 };
  }
  return { rows: [], rowCount: 0 };
}

describe("Medical RAG routes — authorization", () => {
  let doctor;
  let patientUser;

  before(async () => {
    process.env.AGENT_SERVICE_TOKEN = "medical-rag-test-token";

    doctor = mint(DOCTOR_ID, ["doctor"], ["appointments.view_own", "transcripts.approve"]);
    patientUser = mint(PATIENT_USER_ID, ["patient"], ["appointments.create"]);

    authService.getSessionByToken = async (token) => sessions.get(token) || null;

    pool.query = fakeQuery;
    pool.connect = async () => ({
      query: fakeQuery,
      release: () => {},
    });

    ragClient.askQuestion = async () => {
      upstreamCalls.ask += 1;
      return {
        answer: "The latest documented creatinine is 1.8 mg/dL.",
        sources: [
          {
            documentId: "doc:integration-test-lab-a-002",
            docType: "lab_result",
            docDate: "2026-11-20",
            referenceSnippet: "Creatinine: 1.8 mg/dL",
          },
        ],
        attempts: 1,
        durationMs: 120,
      };
    };
    ragClient.getPatientSummary = async () => {
      upstreamCalls.summary += 1;
      return {
        status: "ok",
        message: "Clinical summary generated from verified records.",
        sections: [],
        sources: [],
        attempts: 1,
        durationMs: 90,
      };
    };
    ragClient.ingestDocument = async () => {
      upstreamCalls.ingest += 1;
      return { documentId: "doc:x", status: "processing" };
    };

    app = require("../server");
    // Requiring the app re-runs dotenv, which re-populates this flag from
    // Backend/.env. Clear it AFTER the require so the "development only"
    // assertion tests the code path, not the developer's local file.
    delete process.env.RAG_ALLOW_SYNTHETIC_REPORTS;

    await new Promise((resolve) => {
      server = app.listen(0, resolve);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
  });

  beforeEach(() => {
    upstreamCalls = { ask: 0, summary: 0, ingest: 0 };
    careAccessGranted = false;
    patientExists = false;
    conversationRows = [];
    capturedQueries = [];
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    pool.query = originalQuery;
    pool.connect = originalConnect;
    authService.getSessionByToken = originalGetSession;
    ragClient.askQuestion = originalAsk;
    ragClient.getPatientSummary = originalSummary;
    ragClient.ingestDocument = originalIngest;
    if (originalToken === undefined) delete process.env.AGENT_SERVICE_TOKEN;
    else process.env.AGENT_SERVICE_TOKEN = originalToken;
    if (originalSynthetic === undefined) delete process.env.RAG_ALLOW_SYNTHETIC_REPORTS;
    else process.env.RAG_ALLOW_SYNTHETIC_REPORTS = originalSynthetic;
  });

  async function api(path, { method = "GET", body, session, csrf = true, token } = {}) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (session) headers.Cookie = session.cookie;
    if (csrf && method !== "GET" && session) headers["x-csrf-token"] = session.csrf;
    if (token) headers["x-service-token"] = token;
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: response.status, body: await response.json().catch(() => null) };
  }

  const ASK = `/api/doctor/patients/${PATIENT_ID}/rag/ask`;
  const SUMMARY = `/api/doctor/patients/${PATIENT_ID}/rag/summary`;

  it("401 for an anonymous caller", async () => {
    assert.equal((await api(ASK, { method: "POST", body: { question: "q" } })).status, 401);
    assert.equal((await api(SUMMARY, { method: "POST", body: {} })).status, 401);
    assert.equal(upstreamCalls.ask + upstreamCalls.summary, 0);
  });

  it("403 for a non-doctor session", async () => {
    const result = await api(ASK, { method: "POST", body: { question: "q" }, session: patientUser });
    assert.equal(result.status, 403);
    assert.equal(upstreamCalls.ask, 0, "a patient must never reach the Medical RAG");
  });

  it("403 when the doctor has no care relationship, and the RAG is never called", async () => {
    careAccessGranted = false;
    const result = await api(ASK, { method: "POST", body: { question: "latest creatinine?" }, session: doctor });
    assert.equal(result.status, 403);
    assert.equal(result.body.code, "clinical_access_denied");
    assert.equal(upstreamCalls.ask, 0);
  });

  it("403 on the summary path too", async () => {
    careAccessGranted = false;
    const result = await api(SUMMARY, { method: "POST", body: {}, session: doctor });
    assert.equal(result.status, 403);
    assert.equal(upstreamCalls.summary, 0);
  });

  it("404 for a patient id that is not a UUID", async () => {
    const result = await api("/api/doctor/patients/not-a-uuid/rag/ask", {
      method: "POST",
      body: { question: "q" },
      session: doctor,
    });
    assert.equal(result.status, 404);
    assert.equal(upstreamCalls.ask, 0);
  });

  it("400 for an empty question", async () => {
    careAccessGranted = true;
    const result = await api(ASK, { method: "POST", body: { question: "   " }, session: doctor });
    assert.equal(result.status, 400);
    assert.equal(result.body.code, "validation_error");
    assert.equal(upstreamCalls.ask, 0);
  });

  it("400 for an unsupported document type filter", async () => {
    careAccessGranted = true;
    const result = await api(ASK, {
      method: "POST",
      body: { question: "q", optional_filters: { doc_type: "xray" } },
      session: doctor,
    });
    assert.equal(result.status, 400);
    assert.equal(upstreamCalls.ask, 0);
  });

  it("403 without a CSRF token", async () => {
    careAccessGranted = true;
    const result = await api(ASK, { method: "POST", body: { question: "q" }, session: doctor, csrf: false });
    assert.equal(result.status, 403);
    assert.equal(upstreamCalls.ask, 0);
  });

  it("answers an authorized doctor and records the exchange", async () => {
    careAccessGranted = true;
    const result = await api(ASK, { method: "POST", body: { question: "latest creatinine?" }, session: doctor });

    assert.equal(result.status, 200);
    assert.equal(result.body.success, true);
    assert.equal(result.body.answerStatus, "answered");
    assert.equal(result.body.answer, "The latest documented creatinine is 1.8 mg/dL.");
    assert.equal(result.body.sources.length, 1);
    assert.equal(result.body.sources[0].documentId, "doc:integration-test-lab-a-002");
    assert.equal(result.body.sources[0].resolution.resolvable, false);
    // The id is now resolved against patient_document_versions. This fixture id
    // is not a UUID, so it can never name a row: the honest answer is "not
    // found", not "this namespace is never resolvable".
    assert.equal(result.body.sources[0].resolution.reason, "not_found");
    assert.equal(result.body.conversationId.length, 36);
    assert.equal(upstreamCalls.ask, 1);

    assert.ok(capturedQueries.some((sql) => sql.includes("INSERT INTO rag_queries")));
    assert.ok(capturedQueries.some((sql) => sql.includes("INSERT INTO rag_citations")));
    assert.ok(capturedQueries.some((sql) => sql.includes("INSERT INTO audit_logs")));
  });

  it("404 when the conversation belongs to another patient", async () => {
    careAccessGranted = true;
    conversationRows = [{ patient_user_id: OTHER_PATIENT_ID }];
    const result = await api(ASK, {
      method: "POST",
      body: { question: "q", conversation_id: CONVERSATION_ID },
      session: doctor,
    });
    assert.equal(result.status, 404);
    assert.equal(upstreamCalls.ask, 0, "history from another patient must not be forwarded");
  });

  it("surfaces a temporarily unavailable RAG as 503, never as a mock answer", async () => {
    careAccessGranted = true;
    ragClient.askQuestion = async () => {
      throw new RagServiceError({ code: "rag_unavailable", message: "down", transient: true });
    };
    try {
      const result = await api(ASK, { method: "POST", body: { question: "q" }, session: doctor });
      assert.equal(result.status, 503);
      assert.equal(result.body.code, "rag_unavailable");
      assert.equal(result.body.answer, undefined, "a failed call must never return an answer");
    } finally {
      ragClient.askQuestion = async () => {
        upstreamCalls.ask += 1;
        return {
          answer: "The latest documented creatinine is 1.8 mg/dL.",
          sources: [
            {
              documentId: "doc:integration-test-lab-a-002",
              docType: "lab_result",
              docDate: "2026-11-20",
              referenceSnippet: "Creatinine: 1.8 mg/dL",
            },
          ],
          attempts: 1,
          durationMs: 120,
        };
      };
    }
  });

  it("requires the service token for internal ingestion", async () => {
    const anonymous = await api("/api/internal/agents/rag/documents", {
      method: "POST",
      body: { patient_id: PATIENT_ID },
    });
    assert.equal(anonymous.status, 401);

    const browserSession = await api("/api/internal/agents/rag/documents", {
      method: "POST",
      body: { patient_id: PATIENT_ID },
      session: doctor,
    });
    assert.equal(browserSession.status, 403);
    assert.equal(upstreamCalls.ingest, 0);
  });

  it("refuses raw synthetic report content unless development mode enables it", async () => {
    const result = await api("/api/internal/agents/rag/documents", {
      method: "POST",
      token: "medical-rag-test-token",
      body: {
        patient_id: PATIENT_ID,
        document_id: "doc:synthetic-1",
        uploaded_at: "2026-12-07T12:00:00Z",
        user_selected_type: "session_report",
        session_report_data: { chief_complaint: "Synthetic follow-up" },
      },
    });
    assert.equal(result.status, 403);
    assert.equal(result.body.code, "synthetic_reports_disabled");
    assert.equal(upstreamCalls.ingest, 0);
  });

  it("rejects a caller-supplied report: document id", async () => {
    process.env.RAG_ALLOW_SYNTHETIC_REPORTS = "1";
    patientExists = true;
    try {
      const result = await api("/api/internal/agents/rag/documents", {
        method: "POST",
        token: "medical-rag-test-token",
        body: {
          patient_id: PATIENT_ID,
          document_id: `report:${CONVERSATION_ID}`,
          uploaded_at: "2026-12-07T12:00:00Z",
          user_selected_type: "session_report",
          session_report_data: { chief_complaint: "Synthetic follow-up" },
        },
      });
      assert.equal(result.status, 400);
      assert.equal(upstreamCalls.ingest, 0);
    } finally {
      delete process.env.RAG_ALLOW_SYNTHETIC_REPORTS;
    }
  });
});

/* ================================================================== */
/* 4. Citation resolution                                             */
/* ================================================================== */

describe("Citation resolution", () => {
  const REPORT_ID = "66666666-6666-4666-8666-666666666666";
  const DOCUMENT_ID = "88888888-8888-4888-8888-888888888888";
  const VERSION_ID = "99999999-9999-4999-8999-999999999999";
  const CONSULTATION_ID = "77777777-7777-4777-8777-777777777777";

  function executorReturning(rows) {
    return { query: async () => ({ rows, rowCount: rows.length }) };
  }

  /**
   * resolveSources reads patient_documents and patient_document_versions with
   * two separate queries, so a single canned row set cannot model both. This
   * fake answers each by table.
   */
  function uploadExecutor({ byDocument = [], byVersion = [] } = {}) {
    return {
      query: async (sql) => {
        // Match the projection, not a table name: the logical-document query
        // contains a correlated subquery over patient_document_versions too.
        const rows = sql.includes("SELECT d.id AS document_id")
          ? byDocument
          : sql.includes("SELECT v.id AS version_id")
            ? byVersion
            : [];
        return { rows, rowCount: rows.length };
      },
    };
  }

  function sourceFor(documentId) {
    return {
      documentId,
      docType: "session_report",
      docDate: "2026-12-01",
      referenceSnippet: "Synthetic excerpt",
    };
  }

  it("links an approved report citation to its consultation", async () => {
    const executor = executorReturning([
      {
        id: REPORT_ID,
        patient_user_id: PATIENT_ID,
        consultation_id: CONSULTATION_ID,
        report_type: "report_3_medical_report",
        status: "approved",
        publication_state: "published",
      },
    ]);
    const [resolved] = await medicalRagService.resolveSources(executor, PATIENT_ID, [
      sourceFor(`report:${REPORT_ID}`),
    ]);
    assert.equal(resolved.resolution.resolvable, true);
    assert.equal(resolved.resolution.consultationId, CONSULTATION_ID);
    assert.equal(resolved.resolution.openPath, `/doctor/consultation/${CONSULTATION_ID}`);
  });

  it("flags a report that no longer exists", async () => {
    const [resolved] = await medicalRagService.resolveSources(executorReturning([]), PATIENT_ID, [
      sourceFor(`report:${REPORT_ID}`),
    ]);
    assert.equal(resolved.resolution.resolvable, false);
    assert.equal(resolved.resolution.reason, "not_found");
  });

  it("flags a report that belongs to another patient", async () => {
    const executor = executorReturning([
      {
        id: REPORT_ID,
        patient_user_id: OTHER_PATIENT_ID,
        consultation_id: CONSULTATION_ID,
        report_type: "report_3_medical_report",
        status: "approved",
        publication_state: "published",
      },
    ]);
    const [resolved] = await medicalRagService.resolveSources(executor, PATIENT_ID, [
      sourceFor(`report:${REPORT_ID}`),
    ]);
    assert.equal(resolved.resolution.resolvable, false);
    assert.equal(resolved.resolution.reason, "patient_mismatch");
  });

  it("never offers a link for a document id that has no row", async () => {
    const [resolved] = await medicalRagService.resolveSources(executorReturning([]), PATIENT_ID, [
      sourceFor(`doc:${VERSION_ID}`),
    ]);
    assert.equal(resolved.resolution.resolvable, false);
    assert.equal(resolved.resolution.reason, "not_found");
  });

  it("links a cited uploaded document to its pinned version", async () => {
    const executor = executorReturning([
      {
        version_id: VERSION_ID,
        document_id: DOCUMENT_ID,
        patient_user_id: PATIENT_ID,
        deleted_at: null,
        user_selected_type: "lab_result",
        title: "External lab",
      },
    ]);
    const [resolved] = await medicalRagService.resolveSources(executor, PATIENT_ID, [
      sourceFor(`doc:${VERSION_ID}`),
    ]);
    assert.equal(resolved.resolution.resolvable, true);
    assert.equal(resolved.resolution.kind, "patient_document");
    assert.equal(resolved.resolution.documentId, DOCUMENT_ID);
    // Pinned: the link names the version that was indexed, not "whatever is
    // current now".
    assert.equal(
      resolved.resolution.openPath,
      `/api/doctor/documents/${DOCUMENT_ID}/file?version=${VERSION_ID}`
    );
  });

  it("refuses a link when the document belongs to another patient", async () => {
    const executor = executorReturning([
      {
        version_id: VERSION_ID,
        document_id: DOCUMENT_ID,
        patient_user_id: OTHER_PATIENT_ID,
        deleted_at: null,
        user_selected_type: "lab_result",
        title: null,
      },
    ]);
    const [resolved] = await medicalRagService.resolveSources(executor, PATIENT_ID, [
      sourceFor(`doc:${VERSION_ID}`),
    ]);
    assert.equal(resolved.resolution.resolvable, false);
    assert.equal(resolved.resolution.reason, "patient_mismatch");
  });

  it("links a stable document id to the current version while it is indexed", async () => {
    const executor = uploadExecutor({
      byDocument: [
        {
          document_id: DOCUMENT_ID,
          patient_user_id: PATIENT_ID,
          deleted_at: null,
          user_selected_type: "lab_result",
          title: "External lab",
          status: "rag_indexed",
          current_version_id: VERSION_ID,
          version_id: VERSION_ID,
        },
      ],
      byVersion: [],
    });
    const [resolved] = await medicalRagService.resolveSources(executor, PATIENT_ID, [
      sourceFor(`doc:${DOCUMENT_ID}`),
    ]);
    assert.equal(resolved.resolution.resolvable, true);
    assert.equal(resolved.resolution.kind, "patient_document");
    assert.equal(resolved.resolution.versionId, VERSION_ID);
    assert.equal(resolved.resolution.superseded, false);
  });

  it("refuses a stable id when the index may not match the current file", async () => {
    // rag_pending: the RAG may still hold the previous version, so the exact
    // cited version cannot be established.
    const executor = uploadExecutor({
      byDocument: [
        {
          document_id: DOCUMENT_ID,
          patient_user_id: PATIENT_ID,
          deleted_at: null,
          user_selected_type: "lab_result",
          title: null,
          status: "rag_pending",
          current_version_id: VERSION_ID,
          version_id: VERSION_ID,
        },
      ],
      byVersion: [],
    });
    const [resolved] = await medicalRagService.resolveSources(executor, PATIENT_ID, [
      sourceFor(`doc:${DOCUMENT_ID}`),
    ]);
    assert.equal(resolved.resolution.resolvable, false);
    assert.equal(resolved.resolution.reason, "version_ambiguous");
  });

  it("keeps a legacy version id resolvable and marks it superseded", async () => {
    const NEW_VERSION = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    const executor = uploadExecutor({
      byDocument: [],
      byVersion: [
        {
          version_id: VERSION_ID,
          document_id: DOCUMENT_ID,
          patient_user_id: PATIENT_ID,
          deleted_at: null,
          user_selected_type: "lab_result",
          title: null,
          status: "rag_indexed",
          current_version_id: NEW_VERSION,
        },
      ],
    });
    const [resolved] = await medicalRagService.resolveSources(executor, PATIENT_ID, [
      sourceFor(`doc:${VERSION_ID}`),
    ]);
    assert.equal(resolved.resolution.resolvable, true);
    assert.equal(resolved.resolution.versionId, VERSION_ID);
    assert.equal(resolved.resolution.superseded, true);
  });

  it("refuses a link when the patient revoked the document", async () => {
    const executor = executorReturning([
      {
        version_id: VERSION_ID,
        document_id: DOCUMENT_ID,
        patient_user_id: PATIENT_ID,
        deleted_at: new Date(),
        user_selected_type: "lab_result",
        title: null,
      },
    ]);
    const [resolved] = await medicalRagService.resolveSources(executor, PATIENT_ID, [
      sourceFor(`doc:${VERSION_ID}`),
    ]);
    assert.equal(resolved.resolution.resolvable, false);
    assert.equal(resolved.resolution.reason, "revoked");
  });
});

/* ================================================================== */
/* 5. Error mapping                                                   */
/* ================================================================== */

describe("Medical RAG error mapping", () => {
  const { toHttpError } = medicalRagService._internal;

  it("keeps a busy upstream as a retryable 503 with Retry-After", () => {
    const err = new RagServiceError({
      code: "rag_busy",
      message: "busy",
      retryAfterSeconds: 7,
      transient: true,
    });
    const mapped = toHttpError(err);
    assert.equal(mapped.statusCode, 503);
    assert.equal(mapped.code, "rag_busy");
  });

  it("never maps an upstream 401 to a 401 for the doctor", () => {
    const err = new RagServiceError({ code: "rag_unauthorized", message: "bad key" });
    assert.equal(toHttpError(err).statusCode, 502);
  });

  it("maps a model mismatch to 503 without inviting a retry", () => {
    const err = new RagServiceError({ code: "rag_model_mismatch", message: "reindex" });
    assert.equal(toHttpError(err).statusCode, 503);
  });

  it("maps an oversized document to 413", () => {
    const err = new RagServiceError({ code: "rag_document_too_large", message: "big" });
    assert.equal(toHttpError(err).statusCode, 413);
  });
});
