/**
 * Patient account security.
 *
 * Covers only what the existing schema can genuinely support today:
 *
 *   - password change          → `users.password_hash` + `sessions`
 *   - session listing          → `sessions`
 *   - session revocation       → `sessions.revoked_at`
 *   - sign out of all devices  → `sessions.revoked_at`
 *   - security status          → `users` + `sessions`
 *
 * Everything else in the Settings/Privacy surfaces (MFA, email change, avatar,
 * emergency contact, notification preferences) needs schema that does not
 * exist yet. Those are reported as unavailable rather than simulated — see
 * `docs/PATIENT_ACCOUNT_SECURITY.md` and migration `016` (prepared, not applied).
 *
 * Rules enforced here:
 *  - the actor always comes from the authenticated session, never the body;
 *  - the current password is verified before any password change;
 *  - the new password follows the same policy as registration;
 *  - every mutation writes an audit event in the same transaction;
 *  - no token, hash or secret is ever returned or logged.
 */
const pool = require("../config/db");
const auditService = require("./auditService");
const authService = require("./authService");
const { Validator } = require("../utils/validators");
const { httpError } = require("../utils/httpError");
const { assertUuid, iso, withTransaction } = require("../utils/dbHelpers");

/** Same rules as `registerPatient` so an account cannot weaken itself. */
function validateNewPassword(v, value, field = "new_password") {
  const password = v.text(value, field, { required: true, max: 200, label: "New password" });
  if (password === null) return null;

  if (password.length < 8) {
    v.fail(field, "Password must be at least 8 characters long.");
    return null;
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    v.fail(field, "Password must include at least one uppercase letter, one lowercase letter, and one number.");
    return null;
  }
  return password;
}

/* ------------------------------------------------------------------ */
/* Security status                                                     */
/* ------------------------------------------------------------------ */

async function getSecurityStatus({ actorId }) {
  const { rows } = await pool.query(
    `SELECT u.email, u.email_verified_at, (u.password_hash IS NOT NULL) AS has_password,
            (SELECT count(*) FROM sessions s
              WHERE s.user_id = u.id AND s.revoked_at IS NULL AND s.expires_at > now())::int
              AS active_sessions
       FROM users u
      WHERE u.id = $1`,
    [actorId]
  );
  if (rows.length === 0) throw httpError(404, "not_found", "Account not found.");

  const row = rows[0];

  return {
    security: {
      email: row.email,
      emailVerified: Boolean(row.email_verified_at),
      emailVerifiedAt: iso(row.email_verified_at),
      hasPassword: row.has_password,
      activeSessions: row.active_sessions,
      // Reported truthfully: there is no MFA implementation and no schema for it.
      mfa: { available: false, enabled: false },
      // No email provider is configured, so email change cannot be completed.
      emailChange: { available: false },
      passwordChange: { available: Boolean(row.has_password) },
    },
  };
}

/* ------------------------------------------------------------------ */
/* Password                                                            */
/* ------------------------------------------------------------------ */

async function changePassword(ctx) {
  const v = new Validator();
  const currentPassword = v.text(ctx.body.current_password, "current_password", {
    required: true,
    max: 200,
    label: "Current password",
  });
  const newPassword = validateNewPassword(v, ctx.body.new_password);
  v.done();

  if (currentPassword === newPassword) {
    throw httpError(400, "validation_error", "The new password must be different from the current one.");
  }

  const result = await withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT id, password_hash FROM users WHERE id = $1 FOR UPDATE`,
      [ctx.actorId]
    );
    if (rows.length === 0) throw httpError(404, "not_found", "Account not found.");
    if (!rows[0].password_hash) {
      throw httpError(409, "password_not_set", "This account has no password yet. Use your invitation link to set one.");
    }

    const matches = await authService.verifyPassword(rows[0].password_hash, currentPassword);
    if (!matches) {
      throw httpError(400, "invalid_current_password", "Your current password is incorrect.");
    }

    const passwordHash = await authService.hashPassword(newPassword);
    await client.query(
      `UPDATE users SET password_hash = $1, updated_at = now() WHERE id = $2`,
      [passwordHash, ctx.actorId]
    );

    // The session that performed the change stays valid; every other device is
    // signed out. Documented policy — see docs/PATIENT_ACCOUNT_SECURITY.md.
    const revoked = await client.query(
      `UPDATE sessions SET revoked_at = now()
        WHERE user_id = $1 AND revoked_at IS NULL AND id <> $2
        RETURNING id`,
      [ctx.actorId, ctx.sessionId]
    );

    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "security.password_changed",
      eventCategory: "security",
      entityType: "user",
      entityId: ctx.actorId,
      patientUserId: ctx.actorId,
      metadata: { revoked_other_sessions: revoked.rowCount },
      context: ctx.context,
    });

    return { revokedOtherSessions: revoked.rowCount };
  });

  return { message: "Password updated.", ...result };
}

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */

/**
 * The `sessions` table stores only id, user, token hash and timestamps. Device
 * name, browser, IP and location are NOT recorded, so they are not returned —
 * a fabricated "Chrome on macOS" row would be worse than no row at all.
 */
async function listSessions({ actorId, sessionId }) {
  const { rows } = await pool.query(
    `SELECT id, created_at, expires_at
       FROM sessions
      WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC`,
    [actorId]
  );

  return {
    sessions: rows.map((row) => ({
      id: row.id,
      current: row.id === sessionId,
      createdAt: iso(row.created_at),
      expiresAt: iso(row.expires_at),
      // Explicitly null rather than invented.
      device: null,
      lastActiveAt: null,
    })),
  };
}

async function revokeSession(ctx) {
  const id = assertUuid(ctx.params.id, "Session");

  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `SELECT id, user_id FROM sessions WHERE id = $1`,
      [id]
    );
    // 404 for another user's session as well: ownership is not disclosed.
    if (rows.length === 0 || rows[0].user_id !== ctx.actorId) {
      throw httpError(404, "not_found", "Session not found.");
    }

    const revoked = await client.query(
      `UPDATE sessions SET revoked_at = now()
        WHERE id = $1 AND revoked_at IS NULL RETURNING id`,
      [id]
    );

    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "security.session_revoked",
      eventCategory: "security",
      entityType: "session",
      entityId: id,
      patientUserId: ctx.actorId,
      metadata: { current_session: id === ctx.sessionId, already_revoked: revoked.rowCount === 0 },
      context: ctx.context,
    });

    return { id, wasCurrent: id === ctx.sessionId, revoked: revoked.rowCount > 0 };
  });
}

async function revokeAllSessions(ctx) {
  return withTransaction(async (client) => {
    const revoked = await client.query(
      `UPDATE sessions SET revoked_at = now()
        WHERE user_id = $1 AND revoked_at IS NULL RETURNING id`,
      [ctx.actorId]
    );

    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "security.all_sessions_revoked",
      eventCategory: "security",
      entityType: "user",
      entityId: ctx.actorId,
      patientUserId: ctx.actorId,
      metadata: { revoked_sessions: revoked.rowCount },
      context: ctx.context,
    });

    return { revoked: revoked.rowCount };
  });
}

module.exports = {
  getSecurityStatus,
  changePassword,
  listSessions,
  revokeSession,
  revokeAllSessions,
};
