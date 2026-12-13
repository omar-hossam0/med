/**
 * Run only on an empty, disposable, migrated loopback cluster. The caller owns
 * the cluster and must discard it afterwards. Fixtures include an admin race.
 * No .env files, live transports, administrator bootstrap or application data.
 */
const { describe, it, before, beforeEach, after, mock } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomUUID } = require("node:crypto");
const { createServer } = require("node:http");
const { parse } = require("node:url");
const { setTimeout: delay } = require("node:timers/promises");

const enabled = process.env.MEDORA_RUN_DB_TESTS === "1" &&
  process.env.DB_HOST === "127.0.0.1" && Number(process.env.DB_PORT) >= 49152 &&
  /^medora_t04_[a-f0-9]{12}$/.test(process.env.MEDORA_TEST_DB_NAME || "") &&
  process.env.DB_NAME !== process.env.MEDORA_TEST_DB_NAME;

describe("Identity on disposable PostgreSQL", { skip: !enabled }, () => {
  let pool, auth, backend, proxy, base, admin, adminId, provider;
  const inbox = new Map();
  const password = () => randomUUID() + "Xy4";
  const email = () => randomUUID() + "@example.invalid";
  const adminPassword = password();
  const adminEmail = email();
  const post = (route, body, session) => api(route, body, session, "POST");
  const login = (email, password) => post("auth/login", { email, password });
  const me = (session) => api("auth/me", undefined, session);
  const verify = (token) => post("auth/verify-email", { token });

  async function api(route, body, session, method = "GET") {
    const headers = { "Content-Type": "application/json" };
    if (session) {
      headers.cookie = session.cookie;
      if (session.csrf) headers["x-csrf-token"] = session.csrf;
    }
    const response = await fetch(base + "/api/" + route, { method, headers, body: JSON.stringify(body) });
    const json = await response.json();
    const cookies = response.headers.getSetCookie();
    const cookie = cookies.map((c) => c.split(";")[0]).join("; ");
    return { status: response.status, body: json, cookies, cookie, csrf: json.csrfToken };
  }

  before(async () => {
    mock.method(require("dotenv"), "config", () => ({ parsed: {} }));
    process.env.NODE_ENV = "production";
    process.env.DISABLE_DOCUMENT_JOB_RUNNER = "1";
    process.env.OCR_SERVICE_URL = "http://127.0.0.1:1";
    process.env.OCR_SERVICE_API_KEY = randomUUID();
    pool = require("../config/testDb");
    const check = await pool.query("SELECT current_database() AS db, (SELECT count(*) FROM users)::int AS n");
    assert.ok(check.rows[0].db === process.env.MEDORA_TEST_DB_NAME && check.rows[0].n === 0,
      "Refusing to write outside an empty disposable database");
    auth = require("../services/authService");
    mock.method(require("../config/firebase"), "getFirebaseAuth", () => ({
      verifyIdToken: async (value, checkRevoked) => {
        if (!provider || value !== provider.token || !checkRevoked) throw new Error("Invalid test identity");
        return provider;
      },
    }));
    mock.method(require("../services/emailService"), "sendVerificationEmail", async ({ to, verificationUrl }) => {
      inbox.set(to, new URL(verificationUrl).searchParams.get("token"));
      return { delivered: true };
    });
    backend = require("../server").listen(0, "127.0.0.1");
    await once(backend, "listening");

    // Exercise the project's API mapping and the installed Next HTTP proxy.
    // Only the target port/host changes, to isolate this test from a running app.
    const config = (await import("../../next.config.mjs")).default;
    const route = (await config.rewrites()).find((r) => r.source === "/api/:path*");
    assert.equal(route.destination, "http://localhost:5000/api/:path*");
    const { proxyRequest } = require("next/dist/server/lib/router-utils/proxy-request");
    const destination = route.destination.replace("localhost:5000", "127.0.0.1:" + backend.address().port);
    proxy = createServer((req, res) => {
      const target = destination.replace(":path*", req.url.slice("/api/".length));
      proxyRequest(req, res, parse(target, true)).catch(() => res.destroy());
    });
    proxy.listen(0, "127.0.0.1");
    await once(proxy, "listening");
    base = "http://127.0.0.1:" + proxy.address().port;
  });

  after(async () => {
    for (const server of [proxy, backend]) {
      if (server) await new Promise((resolve) => server.close(resolve));
    }
    if (pool) await pool.end();
    mock.restoreAll();
  });

  beforeEach(() => {
    // Cases share one loopback IP. Keep normal middleware enabled within each case.
    const { loginRateLimiter, verificationLimiter } = require("../middleware/rateLimiter");
    loginRateLimiter.resetKey("127.0.0.1");
    verificationLimiter.resetKey("127.0.0.1");
  });

  it("serializes two simultaneous first-admin assignments and rejects the second", async () => {
    const { rows } = await pool.query(
      "INSERT INTO users(full_name,email,password_hash,email_verified_at) VALUES ('Admin A',$1,$2,now()),('Admin B',$3,NULL,now()) RETURNING id",
      [adminEmail, await auth.hashPassword(adminPassword), email()]);
    adminId = rows[0].id;
    const grant = "INSERT INTO user_roles(user_id,role_id) SELECT $1,id FROM roles WHERE name = 'admin'";
    const first = await pool.connect();
    const second = await pool.connect();
    try {
      await first.query("BEGIN");
      await second.query("BEGIN");
      await second.query("SET LOCAL lock_timeout = '5s'");
      await first.query(grant, [adminId]);
      let done = false;
      const conflict = second.query(grant, [rows[1].id]).then(() => null, (e) => e).finally(() => { done = true; });
      // Establish overlap from the actual blocking relationship, independent of CPU speed.
      let blocked = false;
      for (let n = 0; n < 100 && !done && !blocked; n++) {
        const probe = await first.query("SELECT pg_backend_pid() = ANY(pg_blocking_pids($1)) AS blocked", [second.processID]);
        blocked = probe.rows[0].blocked;
        if (!blocked) await delay(10);
      }
      await first.query("COMMIT");
      const err = await conflict;
      assert.ok(blocked);
      assert.equal(err?.code, "23505");
      assert.equal(err?.constraint, "uq_user_roles_single_admin");
      await second.query("ROLLBACK");
      assert.equal((await first.query("SELECT * FROM user_roles WHERE role_id = (SELECT id FROM roles WHERE name='admin')")).rowCount, 1);
    } finally {
      first.release(true);
      second.release(true);
    }
    admin = await login(adminEmail, adminPassword);
    assert.equal(admin.status, 200);
    assert.deepEqual(admin.body.user.roles, ["admin"]);
  });

  it("rolls back the real user and role if the profile insert fails", async (t) => {
    const address = email();
    const connect = pool.connect.bind(pool);
    // Inject a failure only at the profile statement, after both prior inserts.
    const hook = t.mock.method(pool, "connect", async () => {
      const client = await connect();
      return {
        query(sql, args) {
          if (sql.includes("INSERT INTO patient_profiles")) return client.query("SELECT 1/0");
          return client.query(sql, args);
        },
        release: () => client.release(),
      };
    });
    try {
      await assert.rejects(auth.registerPatient({ fullName: "Fixture", email: address, password: password() }), { code: "22012" });
    } finally {
      hook.mock.restore();
    }
    assert.equal((await pool.query("SELECT id FROM users WHERE email=$1", [address])).rowCount, 0);
    assert.equal((await pool.query("SELECT user_id FROM user_roles WHERE user_id <> $1", [adminId])).rowCount, 0);
  });

  it("resend replaces the old link, an expired link fails and simultaneous verification signs in once", async () => {
    const address = email();
    const body = { full_name: "Fixture Patient", email: address, password: password(), role: "admin", roles: ["doctor","receptionist"] };
    const registration = await post("auth/register", body);
    assert.equal(registration.status, 201);
    assert.equal(registration.cookies.length, 0);
    assert.equal((await post("auth/register", body)).status, 409);
    assert.equal((await login(address, body.password)).body.code, "email_not_verified");
    const id = registration.body.user.id;
    const profile = await pool.query("SELECT r.name FROM patient_profiles p JOIN user_roles u ON p.user_id=u.user_id JOIN roles r ON r.id=u.role_id WHERE p.user_id=$1", [id]);
    assert.deepEqual(profile.rows, [{ name: "patient" }]);
    const stale = inbox.get(address);
    await post("auth/verification/resend", { email: address });
    assert.equal((await verify(stale)).status, 400);
    await pool.query("UPDATE email_verification_tokens SET created_at=now()-interval '2 days',expires_at=now()-interval '1 day' WHERE user_id=$1 AND consumed_at IS NULL", [id]);
    assert.equal((await verify(inbox.get(address))).status, 400);
    await post("auth/verification/resend", { email: address });
    const results = await Promise.all([verify(inbox.get(address)), verify(inbox.get(address))]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200,400]);
    const signed = results.find((r) => r.status === 200);
    assert.equal(results.find((r) => r.status === 400).cookies.length, 0);
    assert.equal((await pool.query("SELECT id FROM sessions WHERE user_id=$1", [id])).rowCount, 1);
    assert.ok(signed.cookies.some((c) => c.startsWith("medora_session=") && c.includes("HttpOnly")));
    assert.ok(signed.cookies.some((c) => c.startsWith("medora_csrf=") && !c.includes("HttpOnly")));
    assert.ok(signed.cookies.every((c) => c.includes("SameSite=Strict") && c.includes("Secure") && c.includes("Path=/")));
    assert.equal((await me(signed)).status, 200);
    assert.equal((await post("admin/users", {}, signed)).status, 403);
    assert.equal((await post("auth/logout", {}, { ...signed, csrf: null })).status, 403);
    assert.equal((await post("auth/logout", {}, signed)).status, 200);
    assert.equal((await me(signed)).status, 401);
  });

  it("Google creates only a patient, requires Medora verification and keeps one linked profile", async () => {
    const address = email();
    provider = { token: randomUUID(), uid: randomUUID(), email: address, email_verified: true,
      firebase: { sign_in_provider: "google.com" } };
    const google = () => post("auth/google", { idToken: provider.token });
    for (let i = 0; i < 2; i++) {
      const result = await google();
      assert.equal(result.status, 202);
      assert.equal(result.cookies.length, 0);
    }
    assert.equal((await verify(inbox.get(address))).status, 200);
    const signed = await google();
    assert.equal(signed.status, 200);
    assert.deepEqual(signed.body.user.roles, ["patient"]);
    const profiles = await pool.query("SELECT p.user_id FROM patient_profiles p JOIN users u ON p.user_id=u.id WHERE u.firebase_uid=$1", [provider.uid]);
    assert.equal(profiles.rowCount, 1);
    provider.uid = randomUUID();
    assert.equal((await google()).status, 409);
    provider.email = adminEmail;
    assert.equal((await google()).status, 403);
  });

  it("stale email, additional role and disabled status prevent verification and sign-in", async () => {
    for (const change of ["address", "role", "disabled"]) {
      const address = email();
      const registered = await post("auth/register", { full_name: "Fixture", email: address, password: password() });
      assert.equal(registered.status, 201);
      const id = registered.body.user.id;
      const token = inbox.get(address);
      if (change === "address") {
        await pool.query("UPDATE users SET email=$2 WHERE id=$1", [id, email()]);
      } else if (change === "role") {
        await pool.query("INSERT INTO user_roles(user_id, role_id) SELECT $1, id FROM roles WHERE name='doctor'", [id]);
      } else {
        const changed = await api("admin/users/" + id + "/status", { status: "inactive", reason: "Fixture" }, admin, "PATCH");
        assert.equal(changed.status, 200);
      }
      const rejected = await verify(token);
      assert.equal(rejected.status, 400);
      assert.equal(rejected.cookies.length, 0);
      assert.equal((await pool.query("SELECT id FROM sessions WHERE user_id=$1", [id])).rowCount, 0);
      assert.equal((await pool.query("SELECT email_verified_at FROM users WHERE id=$1", [id])).rows[0].email_verified_at, null);
      inbox.delete(address);
      assert.equal((await post("auth/verification/resend", { email: address })).status, 200);
      assert.equal(inbox.has(address), false);
    }
  });

  it("linking a password patient to Google preserves the verification gate, account and profile", async () => {
    const address = email(), pass = password();
    const registered = await post("auth/register", { full_name: "Fixture", email: address, password: pass });
    assert.equal(registered.status, 201);
    provider = { token: randomUUID(), uid: randomUUID(), email: address, email_verified: true,
      firebase: { sign_in_provider: "google.com" } };
    const linked = await post("auth/google", { idToken: provider.token });
    assert.equal(linked.status, 202);
    assert.equal(linked.cookies.length, 0);
    assert.equal((await login(address, pass)).status, 403);
    assert.equal((await verify(inbox.get(address))).status, 200);
    for (const result of [await login(address, pass), await post("auth/google", { idToken: provider.token })]) {
      assert.equal(result.status, 200);
      assert.ok(result.body.user.id === registered.body.user.id);
    }
    const profiles = await pool.query("SELECT user_id FROM patient_profiles WHERE user_id=$1", [registered.body.user.id]);
    assert.equal(profiles.rowCount, 1);
  });

  for (const role of ["doctor", "staff"]) {
    it(role + " invitation expires, reissue revokes the old token, activation and reset are single-use", async () => {
      const address = email(), pass = password(), replacement = password();
      const provisioned = await post("admin/users", {
        full_name: "Fixture Member", email: address, role,
        doctor: { specialty: "Cardiology", license_number: randomUUID() },
        staff: { department: "Administration", job_title: "Receptionist", employment_id: randomUUID() },
      }, admin);
      assert.equal(provisioned.status, 201);
      const id = provisioned.body.user.id;
      const invitations = "admin/users/" + id + "/invitations";
      const issue = async (purpose) => {
        const result = await post(invitations, { purpose }, admin);
        assert.equal(result.status, 201);
        return result.body.invitation.activation_token;
      };
      const activate = (token, value = pass) => post("auth/activate", { token, password: value });
      assert.equal((await login(address, pass)).status, 401);
      const original = provisioned.body.invitation.activation_token;
      await pool.query("UPDATE user_invitations SET created_at=now()-interval '8 days',expires_at=now()-interval '1 day' WHERE user_id=$1", [id]);
      assert.equal((await activate(original)).body.code, "token_expired");
      const old = await issue("invite");
      const current = await issue("invite");
      assert.equal((await activate(old)).body.code, "token_invalid");
      const result = await activate(current);
      assert.equal(result.status, 200);
      assert.equal(result.cookies.length, 0);
      assert.equal((await activate(current)).body.code, "token_invalid");
      const signed = await login(address, pass);
      assert.equal(signed.status, 200);
      assert.deepEqual(signed.body.user.roles, [role === "staff" ? "receptionist" : role]);
      assert.equal((await post(invitations, { purpose: "password_reset" }, signed)).status, 403);
      const reset = await issue("password_reset");
      assert.equal((await activate(reset, replacement)).status, 200);
      assert.equal((await activate(reset, replacement)).status, 400);
      assert.equal((await me(signed)).status, 401);
      const next = await login(address, replacement);
      assert.equal(next.status, 200);
      const change = (status) => api("admin/users/" + id + "/status", { status, reason: "Lifecycle fixture" }, admin, "PATCH");
      const last = await issue("password_reset");
      assert.equal((await change("inactive")).status, 200);
      assert.equal((await activate(last)).status, 400);
      assert.equal((await me(next)).status, 401);
      assert.equal((await change("active")).status, 200);
      assert.equal((await me(next)).status, 401);
      const fresh = await login(address, replacement);
      assert.equal((await me(fresh)).status, 200);
      assert.equal((await post("auth/logout-all", {}, fresh)).status, 200);
      assert.equal((await me(fresh)).status, 401);
    });
  }

  it("one device can revoke a second and expired sessions stay out of lists", async () => {
    const other = await login(adminEmail, adminPassword);
    assert.equal(other.status, 200);
    const list = await api("auth/sessions", undefined, admin);
    assert.equal(list.body.sessions.length, 2);
    const second = list.body.sessions.find((s) => !s.current);
    assert.equal((await api("auth/sessions/" + second.id, undefined, admin, "DELETE")).status, 200);
    assert.equal((await me(other)).status, 401);
    assert.equal((await me(admin)).status, 200);
    await pool.query("UPDATE sessions SET created_at=now()-interval '8 days', expires_at=now()-interval '1 day' WHERE user_id=$1", [adminId]);
    assert.equal((await me(admin)).status, 401);
    const fresh = await login(adminEmail, adminPassword);
    assert.equal((await api("auth/sessions", undefined, fresh)).body.sessions.length, 1);
  });
});
