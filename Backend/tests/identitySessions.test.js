/** Identity regressions with real Express routes, CSRF, Argon2 and audit validation.
 * No .env, database socket, external identity provider or email transport. */
const { test, mock, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID, randomBytes } = require("node:crypto");
const { once } = require("node:events");

mock.method(require("dotenv"), "config", () => ({ parsed: {} }));
Object.assign(process.env, {
  NODE_ENV: "test", OCR_SERVICE_URL: "http://127.0.0.1:1", OCR_SERVICE_API_KEY: randomUUID(),
  MAIL_PROVIDER: "", MAIL_FROM: "", SMTP_HOST: "", RESEND_API_KEY: "", DISABLE_DOCUMENT_JOB_RUNNER: "1",
});
const pool = require("../config/db");
const auth = require("../services/authService");
const mail = require("../services/emailService");
const previewVerification = mail.sendVerificationEmail;
const { hashToken } = require("../services/invitationService");
const password = () => randomUUID() + "Ab1";
const marker = randomUUID();
let verifyProvider, sendMail, query;
mock.method(require("../config/firebase"), "getFirebaseAuth", () => ({
  verifyIdToken: (...args) => verifyProvider(...args),
}));
mock.method(mail, "sendVerificationEmail", (args) => sendMail(args));
const app = require("../server");
const { generateCsrfToken } = require("../middleware/csrf");
const { loginRateLimiter, verificationLimiter } = require("../middleware/rateLimiter");
const rows = (...data) => ({ rowCount: data.length, rows: data });
let server, base, logs, commands, audit, user, session, current, other, initialPassword, initialHash;
const compact = (sql) => sql.replace(/\s+/g, " ").trim();
const run = async (sql, args = []) => {
  sql = compact(sql);
  commands.push(sql);
  if (["BEGIN", "COMMIT", "ROLLBACK"].includes(sql)) return rows();
  if (sql.startsWith("INSERT INTO audit_logs")) {
    audit.push(args);
    return rows();
  }
  return query(sql, args);
};
mock.method(pool, "query", run);
mock.method(pool, "connect", async () => ({ query: run, release() {} }));
for (const name of ["warn", "error", "log"]) {
  mock.method(console, name, (...args) => logs.push(args.join(" ")));
}

before(async () => {
  initialPassword = password();
  initialHash = await auth.hashPassword(initialPassword);
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  mock.restoreAll();
});
beforeEach(() => {
  logs = [];
  audit = [];
  commands = [];
  for (const limiter of [loginRateLimiter, verificationLimiter]) limiter.resetKey("127.0.0.1");
  user = { id: randomUUID(), full_name: "Test Patient", email: randomUUID() + "@example.invalid",
    status: "active", created_at: new Date(), password_hash: initialHash, email_verified_at: null };
  session = randomUUID();
  current = { session_id: randomUUID(), user_id: user.id, expires_at: new Date(Date.now() + 60000),
    revoked_at: null, last_used_at: new Date() };
  other = { ...current, session_id: randomUUID() };
  sendMail = async () => ({ delivered: true });
  verifyProvider = async () => { throw new Error(marker); };
  query = () => { throw new Error("Unexpected query"); };
});

async function request(path, { body, token, csrf, method = body ? "POST" : "GET" } = {}) {
  const headers = { "content-type": "application/json" };
  if (token) {
    const signature = csrf || generateCsrfToken(token);
    headers.cookie = "medora_session=" + token + "; medora_csrf=" + signature;
    if (csrf !== false) headers["x-csrf-token"] = signature;
  }
  const res = await fetch(base + "/api/" + path, { method, headers, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json(), cookies: res.headers.getSetCookie() };
}
const post = (path, body) => request("auth/" + path, { body });
const me = (token) => request("auth/me", { token });
const noLeaks = (value, ...secrets) => {
  const data = JSON.stringify(value);
  for (const secret of [marker, initialHash, initialPassword, ...secrets]) {
    assert.ok(!data.includes(secret), "private value was exposed");
  }
};

test("signup ignores privileged roles and creates one patient profile before sending email", async () => {
  const patientRole = randomUUID();
  let profiles = 0, assigned, created, mailed = 0;
  query = (sql, args) => {
    if (sql.startsWith("SELECT id FROM users")) return created ? rows(user) : rows();
    if (sql === "SELECT id FROM roles WHERE name = 'patient'") return rows({ id: patientRole });
    if (sql.startsWith("INSERT INTO users")) {
      created = args;
      return rows(user);
    }
    if (sql.startsWith("INSERT INTO user_roles")) assigned = args;
    if (sql.startsWith("INSERT INTO patient_profiles")) profiles++;
    return rows();
  };
  sendMail = async () => { mailed++; throw new Error(marker); };
  const body = { ...user, email: user.email.toUpperCase(), password: initialPassword,
    role: "admin", roles: ["admin", "doctor", "receptionist"], status: "disabled" };
  const result = await post("register", body);
  assert.equal(result.status, 201);
  assert.deepEqual(result.body.user.roles, ["patient"]);
  assert.deepEqual(assigned, [user.id, patientRole]);
  assert.equal(created[1], user.email);
  assert.ok(await auth.verifyPassword(created[2], initialPassword));
  assert.equal(result.body.verificationSent, false);
  assert.equal(result.cookies.length, 0);
  assert.equal((await post("register", body)).status, 409);
  assert.equal(profiles, 1);
  assert.equal(mailed, 1);
  noLeaks([logs, result.body]);
});

test("profile failure rolls back user and role, including a competing unique insert", async () => {
  for (const duplicate of [false, true]) {
    commands = [];
    const pending = [];
    query = (sql) => {
      if (sql.startsWith("SELECT id FROM users")) return rows();
      if (sql.startsWith("SELECT id FROM roles")) return rows({ id: randomUUID() });
      if (sql.startsWith("INSERT INTO users")) {
        if (duplicate) throw Object.assign(new Error(marker), { code: "23505" });
        pending.push("user");
        return rows(user);
      }
      if (sql.startsWith("INSERT INTO user_roles")) pending.push("role");
      if (sql.startsWith("INSERT INTO patient_profiles")) throw new Error("Synthetic profile failure");
      return rows();
    };
    const res = await post("register", { full_name: user.full_name, email: user.email, password: initialPassword });
    assert.equal(res.status, duplicate ? 409 : 500);
    assert.deepEqual(pending, duplicate ? [] : ["user", "role"]);
    assert.deepEqual(commands.filter((s) => /^(BEGIN|COMMIT|ROLLBACK)$/.test(s)), ["BEGIN", "ROLLBACK"]);
    noLeaks(res.body);
  }
});

test("development mail previews never print verification or activation links", async () => {
  const url = "http://localhost/?token=" + marker;
  const input = { to: user.email, name: user.full_name, verificationUrl: url, activationUrl: url };
  assert.ok((await previewVerification(input)).previewUrl === url);
  assert.ok((await mail.sendActivationEmail(input)).previewUrl === url);
  noLeaks(logs, user.email);
});

test("invalid JSON never echoes submitted credential fragments", async () => {
  const res = await fetch(base + "/api/auth/login", {
    method: "POST", headers: { "content-type": "application/json" },
    body: '{"password":x' + marker + '}',
  });
  assert.equal(res.status, 400);
  noLeaks([await res.json(), logs], marker.slice(0, 6));
});

test("unexpected identity errors keep query strings and driver details private", async () => {
  query = () => { throw Object.assign(new Error(marker), { name: marker, code: marker, errors: [marker] }); };
  const res = await post("login?token=" + marker, { email: user.email, password: initialPassword });
  assert.equal(res.status, 500);
  noLeaks([res.body, logs]);
});

test("a receptionist gets delivery status only if the invitation provider fails", async (t) => {
  const staff = require("../services/staffPatientsService");
  t.mock.method(mail, "isMailConfigured", () => true);
  let link;
  t.mock.method(mail, "sendActivationEmail", async ({ activationUrl }) => {
    link = activationUrl;
    throw new Error(marker + activationUrl);
  });
  query = (sql) => sql.includes("FROM users") ? rows({ ...user, status: "pending_activation" }) : rows();
  const result = await staff.resendInvitation({ params: { id: user.id }, actorId: randomUUID(), context: {} });
  assert.equal(result.invitation.reason, "delivery_failed");
  assert.ok(link);
  noLeaks([result, logs, audit], user.email, new URL(link).searchParams.get("token"));
});

test("resend gives the same response for unknown addresses and provider failures", async () => {
  query = () => rows();
  const missing = await post("verification/resend", { email: user.email });
  let calls = 0;
  query = (sql) => sql.startsWith("SELECT u.id") ? rows(user) : rows();
  sendMail = async () => { calls++; throw new Error(marker); };
  const failed = await post("verification/resend", { email: user.email });
  assert.equal(calls, 1);
  assert.equal(missing.status, 200);
  assert.deepEqual(failed, missing);
  noLeaks([logs, failed.body], user.email);
});

test("Google rejects provider failures, unverified claims, non-Google and privileged identities", async () => {
  const idToken = randomUUID();
  const claims = { uid: randomUUID(), email: user.email, email_verified: true, firebase: { sign_in_provider: "google.com" } };
  for (const override of [null, { email_verified: false }, { firebase: { sign_in_provider: "password" } }]) {
    verifyProvider = async (value, checkRevoked) => {
      if (value !== idToken || !checkRevoked || !override) throw new Error(marker);
      return { ...claims, ...override };
    };
    const res = await post("google", { idToken });
    assert.equal(res.status, 401);
    assert.equal(res.cookies.length, 0);
    noLeaks([logs, res.body], idToken);
  }
  assert.equal(commands.length, 0);
  verifyProvider = async () => claims;
  for (const roles of [["admin"], ["receptionist"], ["doctor"], ["patient", "doctor"], []]) {
    query = (sql) => {
      if (sql.includes("WHERE firebase_uid")) return rows();
      if (sql.includes("FROM users")) return rows(user);
      if (sql.includes("FROM roles")) return rows(...roles.map((name) => ({ name })));
      throw new Error("Non-patient access");
    };
    assert.equal((await post("google", { idToken })).status, 403);
    assert.equal(commands.at(-1), "ROLLBACK");
  }
});

test("linking and repeat Google login keep the Medora verification gate until verified", async () => {
  const idToken = randomUUID(), uid = randomUUID();
  verifyProvider = async (value, revoked) => {
    if (value !== idToken || !revoked) throw new Error(marker);
    return { uid, email: user.email, email_verified: true, firebase: { sign_in_provider: "google.com" } };
  };
  query = (sql) => {
    if (sql.includes("WHERE firebase_uid")) return user.firebase_uid ? rows(user) : rows();
    if (sql.startsWith("SELECT") && sql.includes("FROM users")) return rows(user);
    if (sql.startsWith("UPDATE users")) {
      user.firebase_uid = uid;
      if (sql.includes("email_verified_at =")) user.email_verified_at = new Date();
    }
    if (sql.includes("FROM roles")) return rows({ name: "patient" });
    return rows();
  };
  sendMail = async () => { throw new Error(marker); };
  for (let i = 0; i < 2; i++) {
    const result = await post("google", { idToken });
    assert.equal(result.status, 202);
    assert.equal(result.cookies.length, 0);
    assert.equal(result.body.verificationRequired, true);
    assert.ok(user.firebase_uid === uid);
  }
  assert.ok(!commands.some((s) => s.startsWith("INSERT INTO sessions")));
  user.email_verified_at = new Date();
  const signed = await post("google", { idToken });
  assert.equal(signed.status, 200);
  assert.equal(signed.cookies.length, 2);
  noLeaks([logs, signed.body], uid, idToken);
});

test("verification rejects expired, consumed, stale-address and inactive links before creating sessions", async () => {
  const token = randomBytes(32).toString("hex");
  const record = { id: randomUUID(), user_id: user.id, email: user.email, expires_at: new Date(Date.now() + 60000) };
  for (const change of [{ consumed_at: new Date() }, { expires_at: new Date(0) },
    { status: "disabled" }, { status: "suspended" }, { status: "pending_activation" }, { email: "changed@example.invalid" }]) {
    const target = { ...user, ...change };
    query = (sql, args) => {
      if (sql.includes("FROM email_verification_tokens")) return rows({ ...record, ...change, email: user.email });
      if (sql.startsWith("UPDATE users")) {
        if (sql.includes("status = 'active'") && target.status !== "active") return rows();
        if (sql.includes("LOWER(email)") && args[1] !== target.email) return rows();
        return rows(target);
      }
      return rows();
    };
    const res = await post("verify-email", { token });
    assert.equal(res.status, 400);
    assert.equal(res.body.code, "invalid_verification_token");
    assert.equal(res.cookies.length, 0);
    noLeaks(res.body, token);
  }
  assert.ok(!commands.some((s) => s.startsWith("INSERT INTO sessions")));
});

test("activation rejects expired, used, revoked and disabled invitations without changing credentials", async () => {
  const token = randomBytes(32).toString("hex");
  for (const [change, code] of [
    [{ expires_at: new Date(0) }, "token_expired"], [{ used_at: new Date() }, "token_invalid"],
    [{ revoked_at: new Date() }, "token_invalid"], [{ status: "disabled" }, "invitation_not_applicable"],
  ]) {
    query = (sql, args) => {
      if (sql.includes("FROM user_invitations") && args[0] === hashToken(token)) {
        return rows({ status: "pending_activation", purpose: "invite", expires_at: new Date(Date.now() + 60000), ...change });
      }
      throw new Error("Unexpected write");
    };
    const res = await post("activate", { token, password: initialPassword });
    assert.equal(res.body.code, code);
    assert.equal(res.cookies.length, 0);
    assert.equal(commands.at(-1), "ROLLBACK");
    noLeaks([logs, res.body], token);
  }
});

// Keep the store small. The actual SQL predicates are checked separately in PostgreSQL.
function sessionStore(role = "patient") {
  const second = randomUUID();
  const sessions = new Map([[auth.hashSessionToken(session), current], [auth.hashSessionToken(second), other]]);
  const list = () => [...sessions.values()];
  query = (sql, args) => {
    if (sql.includes("FROM sessions s")) {
      const row = sessions.get(args[0]);
      return row ? rows({ ...user, ...row }) : rows();
    }
    if (sql.includes("FROM roles")) return rows({ name: role });
    if (sql.includes("FROM permissions")) return rows({ code: "staff_accounts.disable" });
    if (sql.includes("FROM sessions WHERE id")) {
      const match = list().find((s) => s.session_id === args[0]);
      return match ? rows({ id: match.session_id, user_id: match.user_id }) : rows();
    }
    if (sql.includes("FROM sessions WHERE user_id")) {
      return rows(...list().filter((s) => s.user_id === args[0] && !s.revoked_at && s.expires_at > Date.now())
        .map((s) => ({ ...s, id: s.session_id, token_hash: marker, created_at: new Date() })));
    }
    if (sql.startsWith("UPDATE sessions")) {
      const changed = list().filter((s) => {
        if (s.revoked_at) return false;
        if (sql.includes("WHERE token_hash")) return sessions.get(args[0]) === s;
        if (sql.includes("WHERE id =")) return s.session_id === args[0];
        return s.user_id === args[0] && (!sql.includes("id <>") || s.session_id !== args[1]);
      });
      for (const s of changed) s.revoked_at = new Date();
      return rows(...changed);
    }
    if (sql.startsWith("SELECT id, password_hash")) return rows(user);
    if (sql.startsWith("UPDATE users SET password_hash")) { user.password_hash = args[0]; return rows(); }
    throw new Error("Unexpected session query");
  };
  return second;
}

test("expired and revoked sessions and inactive accounts fail their next authenticated read", async () => {
  sessionStore();
  for (const change of [{ expires_at: new Date(0) }, { revoked_at: new Date() }, { status: "disabled" }]) {
    const before = { ...current };
    Object.assign(current, change);
    assert.equal((await me(session)).status, 401);
    current = before;
    sessionStore();
  }
});

test("listing strips hashes and marks only the current device, revocation respects ownership", async () => {
  const second = sessionStore();
  const list = await request("auth/sessions", { token: session });
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.sessions.map((s) => s.current), [true, false]);
  noLeaks(list.body, session, second, auth.hashSessionToken(session));
  const revoke = () => request("auth/sessions/" + other.session_id, { token: session, method: "DELETE" });
  other.user_id = randomUUID();
  assert.equal((await revoke()).status, 404);
  assert.equal((await me(second)).status, 200);
  other.user_id = user.id;
  assert.equal((await revoke()).status, 200);
  assert.equal((await me(second)).status, 401);
  assert.equal((await me(session)).status, 200);
  assert.equal(audit[0][2], "security.session_revoked");
});

test("logout checks CSRF and clears both cookies, ending only the caller's session", async () => {
  const second = sessionStore();
  const logout = (csrf) => request("auth/logout", { method: "POST", token: session, csrf });
  assert.equal((await logout(false)).status, 403);
  assert.equal((await logout(generateCsrfToken(second))).status, 403);
  assert.equal((await me(session)).status, 200);
  const signedOut = await logout();
  assert.equal(signedOut.status, 200);
  assert.ok(signedOut.cookies.some((c) => c.startsWith("medora_session=;") && c.includes("HttpOnly")));
  assert.ok(signedOut.cookies.some((c) => c.startsWith("medora_csrf=;") && !c.includes("HttpOnly")));
  assert.equal((await me(session)).status, 401);
  assert.equal((await me(second)).status, 200);
});

test("password change verifies the old password and signs out every other device", async () => {
  const second = sessionStore();
  const next = password();
  const change = (value) => request("auth/password/change", { token: session,
    body: { current_password: value, new_password: next } });
  assert.equal((await change(password())).body.code, "invalid_current_password");
  assert.equal((await me(second)).status, 200);
  const result = await change(initialPassword);
  assert.equal(result.status, 200);
  assert.equal(result.body.revokedOtherSessions, 1);
  assert.ok(await auth.verifyPassword(user.password_hash, next));
  assert.equal((await me(session)).status, 200);
  assert.equal((await me(second)).status, 401);
  assert.equal(audit[0][2], "security.password_changed");
  noLeaks([audit, result.body, logs], next, session, second);
});

test("logout-all commits its audit event and rejects both cookies on reuse", async () => {
  for (const role of ["patient", "doctor", "receptionist", "admin"]) {
    current.revoked_at = other.revoked_at = null;
    const second = sessionStore(role);
    const result = await request("auth/logout-all", { token: session, method: "POST" });
    assert.equal(result.status, 200);
    assert.equal(result.body.revoked, 2);
    assert.equal((await me(session)).status, 401);
    assert.equal((await me(second)).status, 401);
    assert.equal(audit.at(-1)[2], "security.all_sessions_revoked");
  }
});

test("admin disablement revokes existing sessions and links even after reactivation", async () => {
  const target = { ...user, primary_role: "patient", roles: ["patient"] };
  const admin = randomUUID();
  current.user_id = admin;
  const patientSession = sessionStore("admin");
  const readSession = query;
  query = (sql, args) => {
    if (sql.includes("AS primary_role")) return rows(target);
    if (sql.startsWith("UPDATE users SET status")) { target.status = args[0]; return rows(); }
    if (sql.startsWith("UPDATE user_invitations") || sql.startsWith("UPDATE email_verification_tokens")) return rows();
    return readSession(sql, args);
  };
  const status = (value) => request("admin/users/" + user.id + "/status",
    { token: session, method: "PATCH", body: { status: value, reason: "Synthetic test" } });
  assert.equal((await status("inactive")).status, 200);
  assert.equal((await status("active")).status, 200);
  assert.equal((await me(patientSession)).status, 401);
  assert.equal((await me(session)).status, 200);
  for (const table of ["user_invitations", "email_verification_tokens", "sessions"]) {
    assert.ok(commands.some((s) => s.startsWith("UPDATE " + table)));
  }
});
