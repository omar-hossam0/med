/**
 * Account-security invariants (DB-backed).
 *
 * Focused coverage for the rules that must not regress:
 *   - authentication is required for every security endpoint;
 *   - CSRF is required on every security mutation;
 *   - the current password is verified before a change;
 *   - the new password follows the registration policy;
 *   - a successful change invalidates the old password and every other session,
 *     while the session that performed it stays valid;
 *   - a patient can never touch another patient's sessions;
 *   - sign-out-of-all revokes every session, including the caller's.
 *
 * Runs only against a disposable database (same two-key guard as the other DB
 * suites), so it can never write to the application database.
 */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const pool = require("../config/db");
const fixtures = require("./helpers/fixtures");

const { DB_ENABLED } = fixtures;

describe("Account security (DB)", { skip: !DB_ENABLED }, () => {
  let server;
  let baseUrl;
  const userIds = [];
  const sessionHashes = [];

  let patientA;
  let patientB;
  let sessionA; // the session that performs the change
  let sessionA2; // a second device for the same patient
  let sessionB; // another patient entirely

  const NEW_PASSWORD = "ChangedPassword456";

  before(async () => {
    ({ server, baseUrl } = await fixtures.startServer());
    patientA = await fixtures.createPatient("sec-a", userIds);
    patientB = await fixtures.createPatient("sec-b", userIds);
    // The password-login assertion below requires a verified fixture.
    await pool.query("UPDATE users SET email_verified_at = now() WHERE id = $1", [patientA.id]);
    sessionA = await fixtures.mintSession(patientA.id, sessionHashes);
    sessionA2 = await fixtures.mintSession(patientA.id, sessionHashes);
    sessionB = await fixtures.mintSession(patientB.id, sessionHashes);
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await fixtures.cleanup(userIds, sessionHashes);
    await pool.end();
  });

  it("requires authentication", async () => {
    const status = await fixtures.api(baseUrl, "/api/auth/security");
    assert.equal(status.status, 401);
    const sessions = await fixtures.api(baseUrl, "/api/auth/sessions");
    assert.equal(sessions.status, 401);
  });

  it("reports the real security state without inventing MFA", async () => {
    const res = await fixtures.api(baseUrl, "/api/auth/security", { session: sessionA });
    assert.equal(res.status, 200);
    assert.equal(res.body.security.hasPassword, true);
    assert.equal(res.body.security.mfa.available, false);
    assert.equal(res.body.security.mfa.enabled, false);
    assert.ok(res.body.security.activeSessions >= 2, "both fixture sessions are active");
    assert.equal(JSON.stringify(res.body).includes("password_hash"), false);
    assert.equal(JSON.stringify(res.body).includes(sessionA.token), false);
  });

  it("lists only the caller's own sessions and marks the current one", async () => {
    const res = await fixtures.api(baseUrl, "/api/auth/sessions", { session: sessionA });
    assert.equal(res.status, 200);

    const ids = res.body.sessions.map((row) => row.id);
    assert.equal(ids.length, 2, "the two sessions belonging to patient A");
    assert.equal(res.body.sessions.filter((row) => row.current).length, 1);
    // Device metadata is not stored, so it must not be fabricated.
    for (const row of res.body.sessions) {
      assert.equal(row.device, null);
      assert.equal(row.lastActiveAt, null);
      assert.equal("token" in row, false);
      assert.equal("tokenHash" in row, false);
    }
  });

  it("rejects a security mutation without a CSRF token", async () => {
    const res = await fixtures.api(baseUrl, "/api/auth/password/change", {
      method: "POST",
      session: sessionA,
      csrf: false,
      body: { current_password: fixtures.PASSWORD, new_password: NEW_PASSWORD },
    });
    assert.equal(res.status, 403);
  });

  it("rejects an incorrect current password and leaves the hash untouched", async () => {
    const before = await pool.query(`SELECT password_hash FROM users WHERE id = $1`, [patientA.id]);

    const res = await fixtures.api(baseUrl, "/api/auth/password/change", {
      method: "POST",
      session: sessionA,
      body: { current_password: "NotThePassword123", new_password: NEW_PASSWORD },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, "invalid_current_password");

    const after = await pool.query(`SELECT password_hash FROM users WHERE id = $1`, [patientA.id]);
    assert.equal(after.rows[0].password_hash, before.rows[0].password_hash);
  });

  it("enforces the registration password policy", async () => {
    const res = await fixtures.api(baseUrl, "/api/auth/password/change", {
      method: "POST",
      session: sessionA,
      body: { current_password: fixtures.PASSWORD, new_password: "short" },
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, "validation_error");
  });

  it("refuses to reuse the current password", async () => {
    const res = await fixtures.api(baseUrl, "/api/auth/password/change", {
      method: "POST",
      session: sessionA,
      body: { current_password: fixtures.PASSWORD, new_password: fixtures.PASSWORD },
    });
    assert.equal(res.status, 400);
  });

  it("changes the password, revokes other devices and keeps the caller signed in", async () => {
    const res = await fixtures.api(baseUrl, "/api/auth/password/change", {
      method: "POST",
      session: sessionA,
      body: { current_password: fixtures.PASSWORD, new_password: NEW_PASSWORD },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.revokedOtherSessions, 1, "the second device is revoked");

    // The other device is signed out.
    const other = await fixtures.api(baseUrl, "/api/auth/me", { session: sessionA2 });
    assert.equal(other.status, 401);

    // The caller keeps working.
    const current = await fixtures.api(baseUrl, "/api/auth/me", { session: sessionA });
    assert.equal(current.status, 200);

    // The old password no longer authenticates; the new one does.
    const oldLogin = await fixtures.api(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: patientA.email, password: fixtures.PASSWORD },
    });
    assert.equal(oldLogin.status, 401);

    const newLogin = await fixtures.api(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: patientA.email, password: NEW_PASSWORD },
    });
    assert.equal(newLogin.status, 200);
  });

  it("never lets a patient revoke another patient's session", async () => {
    const victim = await fixtures.api(baseUrl, "/api/auth/sessions", { session: sessionB });
    const victimSessionId = victim.body.sessions[0].id;

    const res = await fixtures.api(baseUrl, `/api/auth/sessions/${victimSessionId}`, {
      method: "DELETE",
      session: sessionA,
    });
    assert.equal(res.status, 404);

    // The victim's session is still usable.
    const still = await fixtures.api(baseUrl, "/api/auth/me", { session: sessionB });
    assert.equal(still.status, 200);
  });

  it("signs out of all devices, including the caller", async () => {
    const res = await fixtures.api(baseUrl, "/api/auth/logout-all", {
      method: "POST",
      session: sessionA,
    });
    assert.equal(res.status, 200);
    assert.ok(res.body.revoked >= 1);

    const after = await fixtures.api(baseUrl, "/api/auth/me", { session: sessionA });
    assert.equal(after.status, 401);

    const list = await fixtures.api(baseUrl, "/api/auth/sessions", { session: sessionA });
    assert.equal(list.status, 401);
  });
});
