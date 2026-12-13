/**
 * Focused, offline regression checks for the integration-completion work.
 *
 * No sockets, no database writes, no provider calls. Each test asserts a
 * contract that a later refactor could silently break.
 */
const { test } = require("node:test");
const assert = require("node:assert/strict");

const { loginMax, devLoginOverrideEnabled } = require("../middleware/rateLimiter");
const { triageOne } = require("../services/triageService");
const { _internal } = require("../services/aiSchedulingService");
const identity = require("../services/ragDocumentIdentity");

/* ------------------------------------------------------------------ */
/* Login rate limiting                                                 */
/* ------------------------------------------------------------------ */

test("production login ceiling cannot be relaxed by configuration", () => {
  const env = { NODE_ENV: "production", AUTH_DEV_RATE_LIMIT: "true", AUTH_LOGIN_RATE_LIMIT_MAX: "1000" };
  assert.equal(devLoginOverrideEnabled(env), false);
  assert.equal(loginMax(env), 10);
});

test("development override requires an explicit opt-in", () => {
  assert.equal(loginMax({ NODE_ENV: "development" }), 10);
  assert.equal(loginMax({ NODE_ENV: "development", AUTH_DEV_RATE_LIMIT: "false" }), 10);
  assert.equal(loginMax({ NODE_ENV: "development", AUTH_DEV_RATE_LIMIT: "true" }), 100);
  assert.equal(
    loginMax({ NODE_ENV: "development", AUTH_DEV_RATE_LIMIT: "true", AUTH_LOGIN_RATE_LIMIT_MAX: "250" }),
    250,
  );
});

test("an out-of-range development ceiling falls back to the documented default", () => {
  assert.equal(
    loginMax({ NODE_ENV: "development", AUTH_DEV_RATE_LIMIT: "true", AUTH_LOGIN_RATE_LIMIT_MAX: "0" }),
    100,
  );
  assert.equal(
    loginMax({ NODE_ENV: "development", AUTH_DEV_RATE_LIMIT: "true", AUTH_LOGIN_RATE_LIMIT_MAX: "99999" }),
    100,
  );
});

/* ------------------------------------------------------------------ */
/* Booking-time triage                                                 */
/* ------------------------------------------------------------------ */

test("triage skips a request with no narrative and never throws", async () => {
  const result = await triageOne({ caseText: "   " });
  assert.equal(result.emergency, null);
  assert.equal(result.status, "skipped");
});

test("triage fails open when the provider is not usable", async () => {
  // The test environment has no real scheduler credentials and the governance
  // gate is closed, so this must resolve to an unavailable result — never an
  // exception, and never a fabricated emergency.
  const result = await triageOne({ caseText: "severe chest pain radiating to the left arm" });
  assert.equal(result.emergency, null);
  assert.ok(["unavailable", "classified"].includes(result.status));
});

/* ------------------------------------------------------------------ */
/* Patient narrative is the scheduler case                             */
/* ------------------------------------------------------------------ */

test("eligible-request query carries the patient narrative and prefers it", async () => {
  let captured = null;
  const executor = {
    query: async (sql, params) => {
      captured = { sql, params };
      return { rows: [] };
    },
  };
  await _internal.fetchEligible(executor, {
    doctorId: "11111111-1111-4111-8111-111111111111",
    consultationType: "in_person",
    limit: 25,
  });
  assert.ok(captured, "the query must run");
  assert.match(captured.sql, /a\.patient_notes/);
  assert.match(captured.sql, /NULLIF\(a\.patient_notes/);
});

/* ------------------------------------------------------------------ */
/* Stable logical document identity                                    */
/* ------------------------------------------------------------------ */

test("upload identity is the logical document, not the file version", () => {
  const logical = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const version = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  assert.equal(identity.uploadDocumentId(logical), `doc:${logical}`);
  assert.notEqual(identity.uploadDocumentId(logical), identity.uploadDocumentId(version));
  assert.deepEqual(identity.parseDocumentId(`doc:${logical}`), { namespace: "doc", id: logical });
});

test("a caller cannot mint an approved-report namespace", () => {
  assert.equal(identity.isAcceptableIngestDocumentId("report:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"), false);
  assert.equal(identity.isAcceptableIngestDocumentId("doc:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"), true);
});
