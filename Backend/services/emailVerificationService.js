const crypto = require("crypto");
const pool = require("../config/db");
const { sendVerificationEmail } = require("./emailService");

const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function appUrl() {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
}

function hashToken(raw) {
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function invalidTokenError() {
  const error = new Error(
    "This verification link is invalid or has expired. Request a new one."
  );
  error.statusCode = 400;
  error.code = "invalid_verification_token";
  return error;
}

/**
 * Create a fresh single-use token and send the verification email.
 * Any previous live token for the same user is invalidated first.
 */
async function issueVerification({ userId, email, fullName }) {
  const rawToken = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + TOKEN_TTL_MS);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `UPDATE email_verification_tokens
       SET consumed_at = now()
       WHERE user_id = $1 AND consumed_at IS NULL`,
      [userId]
    );
    await client.query(
      `INSERT INTO email_verification_tokens
         (user_id, email, token_hash, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [userId, email, tokenHash, expiresAt]
    );
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }

  const verificationUrl = `${appUrl()}/verify-email?token=${encodeURIComponent(rawToken)}`;
  const delivery = await sendVerificationEmail({
    to: email,
    name: fullName,
    verificationUrl,
  });

  return {
    verificationUrl,
    delivered: delivery.delivered,
    previewUrl: delivery.previewUrl,
  };
}

/**
 * Consume a token and mark the account email as verified.
 * The token is single-use and expires after 24 hours.
 */
async function verifyEmailToken(rawToken) {
  if (!rawToken || typeof rawToken !== "string" || !/^[a-f0-9]{64}$/i.test(rawToken)) {
    throw invalidTokenError();
  }

  const tokenHash = hashToken(rawToken);
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const tokenRes = await client.query(
      `SELECT id, user_id, email, expires_at, consumed_at
       FROM email_verification_tokens
       WHERE token_hash = $1
       FOR UPDATE`,
      [tokenHash]
    );

    if (tokenRes.rows.length === 0) {
      throw invalidTokenError();
    }

    const token = tokenRes.rows[0];

    if (token.consumed_at || new Date(token.expires_at).getTime() <= Date.now()) {
      throw invalidTokenError();
    }

    const userRes = await client.query(
      `UPDATE users
       SET email_verified_at = now(),
           updated_at = now()
       WHERE id = $1
         AND status = 'active' AND email_verified_at IS NULL
         AND LOWER(email) = LOWER($2)
         AND (SELECT array_agg(r.name::text) FROM user_roles ur
              JOIN roles r ON r.id = ur.role_id
              WHERE ur.user_id = users.id) = ARRAY['patient']
       RETURNING id, full_name, email, status, created_at`,
      [token.user_id, token.email]
    );
    if (!userRes.rows.length) throw invalidTokenError();

    await client.query(
      `UPDATE email_verification_tokens
       SET consumed_at = now()
       WHERE id = $1`,
      [token.id]
    );

    await client.query("COMMIT");

    const user = userRes.rows[0];
    return { email: user.email, user };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Re-send a verification link. Always returns a generic response so the
 * endpoint cannot be used to enumerate registered emails.
 */
async function resendVerification(email) {
  if (!email || typeof email !== "string") {
    return { requested: true };
  }

  const normalizedEmail = email.trim().toLowerCase();

  const userRes = await pool.query(
    `SELECT u.id, u.full_name, u.email, u.email_verified_at
     FROM users u
     JOIN user_roles ur ON ur.user_id = u.id
     JOIN roles r ON r.id = ur.role_id
     WHERE LOWER(u.email) = LOWER($1) AND u.status = 'active'
     GROUP BY u.id
     HAVING array_agg(r.name::text) = ARRAY['patient']`,
    [normalizedEmail]
  );

  if (userRes.rows.length === 0 || userRes.rows[0].email_verified_at) {
    return { requested: true };
  }

  const user = userRes.rows[0];

  // The response shape must never depend on whether delivery succeeded. A
  // provider failure — unverified sending domain, exhausted quota, outage —
  // would otherwise turn this endpoint into an account-enumeration oracle:
  // 500 for a real unverified account, 200 for an address nobody registered.
  // Answer exactly as we do for an unknown email and record the failure
  // server-side, where operators can see it.
  try {
    const delivery = await issueVerification({
      userId: user.id,
      email: user.email,
      fullName: user.full_name,
    });

    return {
      requested: true,
      delivered: delivery.delivered,
      previewUrl: delivery.previewUrl,
    };
  } catch {
    console.error("[email] Verification email could not be resent.");
    return { requested: true, delivered: false };
  }
}

module.exports = {
  issueVerification,
  verifyEmailToken,
  resendVerification,
};
