const crypto = require("crypto");
const argon2 = require("argon2");
const pool = require("../config/db");
const { Validator } = require("../utils/validators");

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// A delivered session is presented within seconds (the app calls /api/auth/me
// immediately after signing in), so this grace period only ever catches rows
// whose token never reached a client.
const SESSION_ORPHAN_GRACE = "24 hours";
// At most one activity write per session per interval, so a busy session does
// not turn every authenticated request into an UPDATE.
const SESSION_ACTIVITY_WRITE_INTERVAL_MS = 5 * 60 * 1000;
// Housekeeping is cheap but not free; once an hour per process is plenty.
const SESSION_PRUNE_INTERVAL_MS = 60 * 60 * 1000;

/**
 * Hash password securely using Argon2id.
 */
async function hashPassword(password) {
  return argon2.hash(password, {
    type: argon2.argon2id,
    memoryCost: 65536, // 64 MB
    timeCost: 3,
    parallelism: 1,
  });
}

/**
 * Verify password against an Argon2id hash.
 */
async function verifyPassword(hash, password) {
  try {
    return await argon2.verify(hash, password);
  } catch (err) {
    return false;
  }
}

/**
 * Generate a cryptographically secure opaque session token.
 */
function generateSessionToken() {
  return crypto.randomBytes(32).toString("hex");
}

/**
 * Compute SHA-256 hash of the session token for PostgreSQL storage.
 */
function hashSessionToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

/**
 * Patient Self-Registration.
 * Assigns 'patient' role automatically in a PostgreSQL transaction.
 *
 * `dateOfBirth`, `phone` and `gender` are optional. They exist in
 * `patient_profiles`, and the Sign Up form already collects them, so the
 * endpoint accepts and persists them instead of silently dropping the data.
 * Anything the client does not send stays NULL and can be completed later via
 * PATCH /api/patient/profile.
 */
async function registerPatient({
  fullName,
  email,
  password,
  dateOfBirth,
  phone,
  gender,
}) {
  // 1. Validation
  if (!fullName || typeof fullName !== "string" || fullName.trim().length < 2) {
    const error = new Error("Full name must be at least 2 characters long.");
    error.statusCode = 400;
    throw error;
  }

  if (fullName.trim().length > 150) {
    const error = new Error("Full name must not exceed 150 characters.");
    error.statusCode = 400;
    throw error;
  }

  if (!email || typeof email !== "string" || !EMAIL_REGEX.test(email.trim())) {
    const error = new Error("A valid email address is required.");
    error.statusCode = 400;
    throw error;
  }

  if (!password || typeof password !== "string") {
    const error = new Error("Password is required.");
    error.statusCode = 400;
    throw error;
  }

  if (password.length < 8) {
    const error = new Error("Password must be at least 8 characters long.");
    error.statusCode = 400;
    throw error;
  }

  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password) || !/\d/.test(password)) {
    const error = new Error(
      "Password must include at least one uppercase letter, one lowercase letter, and one number."
    );
    error.statusCode = 400;
    throw error;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const trimmedName = fullName.trim();

  // Optional demographics. Both vocabularies are accepted because the Sign Up
  // form uses UI labels ("other", "undisclosed") while the database check
  // constraint uses clinical values.
  const GENDER_ALIASES = {
    female: "female",
    male: "male",
    other: "non_binary",
    non_binary: "non_binary",
    undisclosed: "prefer_not_to_say",
    prefer_not_to_say: "prefer_not_to_say",
  };
  const v = new Validator();
  const dob = v.date(dateOfBirth, "date_of_birth");
  const phoneNumber = v.phone(phone, "phone");
  const rawGender = v.text(gender, "gender", { max: 30, label: "Gender" });
  const genderValue = rawGender === null ? null : GENDER_ALIASES[rawGender.toLowerCase()];
  if (rawGender !== null && !genderValue) {
    v.fail("gender", "Gender must be one of: female, male, other, prefer_not_to_say.");
  }
  v.done();
  const profileComplete = Boolean(dob && phoneNumber && genderValue);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // Check for duplicate email
    const duplicateCheck = await client.query(
      "SELECT id FROM users WHERE LOWER(email) = LOWER($1)",
      [normalizedEmail]
    );

    if (duplicateCheck.rows.length > 0) {
      const error = new Error("An account with this email address already exists.");
      error.statusCode = 409;
      throw error;
    }

    // Lookup patient role ID
    const roleRes = await client.query(
      "SELECT id FROM roles WHERE name = 'patient'"
    );

    if (roleRes.rows.length === 0) {
      const error = new Error(
        "Patient role is not configured. Please ensure database migrations have been executed."
      );
      error.statusCode = 500;
      throw error;
    }

    const patientRoleId = roleRes.rows[0].id;
    const passwordHash = await hashPassword(password);

    // Insert user (status is active for self-registered patient MVP)
    const userInsertRes = await client.query(
      `INSERT INTO users (full_name, email, password_hash, status, created_by, email_verified_at)
       VALUES ($1, $2, $3, 'active', NULL, NULL)
       RETURNING id, full_name, email, status, created_at`,
      [trimmedName, normalizedEmail, passwordHash]
    );

    const newUser = userInsertRes.rows[0];

    // Assign 'patient' role
    await client.query(
      `INSERT INTO user_roles (user_id, role_id)
       VALUES ($1, $2)`,
      [newUser.id, patientRoleId]
    );

    // Create the profile in the same transaction (migration 003) so the
    // account, the role and the profile always exist together. Demographic
    // values supplied at sign-up are persisted here; anything omitted stays
    // NULL and is completed later via My Profile.
    await client.query(
      `INSERT INTO patient_profiles
         (user_id, date_of_birth, phone, gender, profile_completed_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [newUser.id, dob, phoneNumber, genderValue, profileComplete ? new Date() : null]
    );

    await client.query("COMMIT");

    return {
      id: newUser.id,
      full_name: newUser.full_name,
      email: newUser.email,
      status: newUser.status,
      roles: ["patient"],
      created_at: newUser.created_at,
      profile: {
        date_of_birth: dob,
        phone: phoneNumber,
        gender: genderValue,
        completed: profileComplete,
      },
    };
  } catch (err) {
    await client.query("ROLLBACK");
    // Handle unique violation if race condition occurs
    if (err.code === "23505") {
      const conflictError = new Error(
        "An account with this email address already exists."
      );
      conflictError.statusCode = 409;
      throw conflictError;
    }
    // undefined_table: the code is newer than the database schema. Surface an
    // actionable message instead of a generic 500 so the fix is obvious.
    if (err.code === "42P01") {
      const schemaError = new Error(
        "Database schema is out of date: patient_profiles is missing. Run `npm run db:migrate` in Backend/."
      );
      schemaError.statusCode = 500;
      throw schemaError;
    }
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Common Login for all roles (Patient, Admin, and future Doctor/Staff).
 */
async function authenticateUser({ email, password }) {
  if (!email || !password || typeof email !== "string" || typeof password !== "string") {
    const error = new Error("Email and password are required.");
    error.statusCode = 400;
    throw error;
  }

  const normalizedEmail = email.trim().toLowerCase();

  // Query user by email
  const userRes = await pool.query(
    `SELECT id, full_name, email, password_hash, status, created_at, email_verified_at
     FROM users
     WHERE LOWER(email) = LOWER($1)`,
    [normalizedEmail]
  );

  if (userRes.rows.length === 0) {
    const error = new Error("Invalid email or password.");
    error.statusCode = 401;
    throw error;
  }

  const user = userRes.rows[0];

  // If user has no password set (e.g. pending doctor/staff activation)
  if (!user.password_hash) {
    const error = new Error("Invalid email or password.");
    error.statusCode = 401;
    throw error;
  }

  // Verify Argon2id password hash
  const isValid = await verifyPassword(user.password_hash, password);
  if (!isValid) {
    const error = new Error("Invalid email or password.");
    error.statusCode = 401;
    throw error;
  }

  // Check account status
  if (user.status !== "active") {
    let msg = "Account is not active.";
    if (user.status === "pending_activation") {
      msg = "Your account is pending activation. Please contact administration.";
    } else if (user.status === "suspended") {
      msg = "Your account has been suspended. Please contact clinic administration.";
    } else if (user.status === "disabled") {
      msg = "Your account has been disabled.";
    }
    const error = new Error(msg);
    error.statusCode = 403;
    throw error;
  }

  if (!user.email_verified_at) {
    const error = new Error(
      "Please verify your email address before signing in."
    );
    error.statusCode = 403;
    error.code = "email_not_verified";
    throw error;
  }

  // Load user roles
  const rolesRes = await pool.query(
    `SELECT r.name
     FROM roles r
     JOIN user_roles ur ON r.id = ur.role_id
     WHERE ur.user_id = $1
     ORDER BY r.name`,
    [user.id]
  );
  const roles = rolesRes.rows.map((r) => r.name);

  // Load user permissions
  const permissionsRes = await pool.query(
    `SELECT DISTINCT p.code
     FROM permissions p
     JOIN role_permissions rp ON p.id = rp.permission_id
     JOIN user_roles ur ON rp.role_id = ur.role_id
     WHERE ur.user_id = $1
     ORDER BY p.code`,
    [user.id]
  );
  const permissions = permissionsRes.rows.map((r) => r.code);

  // Create PostgreSQL session
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await pool.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [user.id, tokenHash, expiresAt]
  );

  let profileComplete = null;
  if (roles.includes("patient")) {
    const profileRes = await pool.query(
      `SELECT date_of_birth, phone, gender, profile_completed_at
       FROM patient_profiles
       WHERE user_id = $1`,
      [user.id]
    );
    const profile = profileRes.rows[0];
    profileComplete = Boolean(
      profile?.profile_completed_at ||
        (profile?.date_of_birth && profile?.phone && profile?.gender)
    );
  }

  return {
    token,
    expiresAt,
    profileComplete,
    user: {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      status: user.status,
      roles,
      permissions,
      created_at: user.created_at,
    },
  };
}

/**
 * Retrieve user and active session by opaque session token.
 */
async function getSessionByToken(token) {
  if (!token || typeof token !== "string") {
    return null;
  }

  const tokenHash = hashSessionToken(token);

  const sessionRes = await pool.query(
    `SELECT 
       s.id AS session_id,
       s.user_id,
       s.expires_at,
       s.revoked_at,
       s.last_used_at,
       u.full_name,
       u.email,
       u.status,
       u.created_at
     FROM sessions s
     JOIN users u ON s.user_id = u.id
     WHERE s.token_hash = $1`,
    [tokenHash]
  );
  if (sessionRes.rows.length === 0) {
    return null;
  }

  const row = sessionRes.rows[0];

  // Check revocation
  if (row.revoked_at !== null) {
    return null;
  }

  // Check expiration
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    return null;
  }

  // Check account status
  if (row.status !== "active") {
    return null;
  }

  // Proof of delivery: this token reached a real client and was presented.
  // Fire-and-forget and throttled — recording activity must never add latency
  // to an authenticated request.
  const lastUsedAt = row.last_used_at ? new Date(row.last_used_at).getTime() : 0;
  if (Date.now() - lastUsedAt > SESSION_ACTIVITY_WRITE_INTERVAL_MS) {
    pool
      .query("UPDATE sessions SET last_used_at = now() WHERE id = $1", [row.session_id])
      .catch(() => {});
  }

  // Load user roles
  const rolesRes = await pool.query(
    `SELECT r.name
     FROM roles r
     JOIN user_roles ur ON r.id = ur.role_id
     WHERE ur.user_id = $1
     ORDER BY r.name`,
    [row.user_id]
  );
  const roles = rolesRes.rows.map((r) => r.name);

  // Load user permissions
  const permissionsRes = await pool.query(
    `SELECT DISTINCT p.code
     FROM permissions p
     JOIN role_permissions rp ON p.id = rp.permission_id
     JOIN user_roles ur ON rp.role_id = ur.role_id
     WHERE ur.user_id = $1
     ORDER BY p.code`,
    [row.user_id]
  );
  const permissions = permissionsRes.rows.map((r) => r.code);

  return {
    session: {
      id: row.session_id,
      expires_at: row.expires_at,
    },
    user: {
      id: row.user_id,
      full_name: row.full_name,
      email: row.email,
      status: row.status,
      roles,
      permissions,
      created_at: row.created_at,
    },
  };
}

/**
 * Revoke an active session in PostgreSQL.
 */
async function revokeSession(token) {
  if (!token || typeof token !== "string") {
    return false;
  }

  const tokenHash = hashSessionToken(token);

  const res = await pool.query(
    `UPDATE sessions
     SET revoked_at = NOW()
     WHERE token_hash = $1 AND revoked_at IS NULL
     RETURNING id`,
    [tokenHash]
  );

  return res.rows.length > 0;
}

/**
 * Delete sessions that can never be presented again:
 *
 *   • expired rows, and
 *   • rows that were minted for a response which never reached a client —
 *     no `last_used_at` after the grace period, so no browser holds the token.
 *
 * A delivered session is used within seconds of being issued, which is what
 * makes the second case safe to treat as garbage.
 */
async function pruneSessions() {
  const res = await pool.query(
    `DELETE FROM sessions
      WHERE expires_at <= now()
         OR (last_used_at IS NULL AND created_at < now() - $1::interval)`,
    [SESSION_ORPHAN_GRACE]
  );
  return res.rowCount;
}

let lastPruneAt = 0;

/**
 * Throttled entry point for opportunistic housekeeping (sign-in, boot).
 * Returns the number of rows removed, or 0 when the window has not elapsed.
 */
async function pruneSessionsIfDue() {
  const now = Date.now();
  if (now - lastPruneAt < SESSION_PRUNE_INTERVAL_MS) {
    return 0;
  }
  lastPruneAt = now;
  return pruneSessions();
}


/**
 * Create a PostgreSQL session and return the public user payload.
 * Shared by password login and Firebase Google login so both paths issue
 * exactly the same HttpOnly session + CSRF contract.
 */
async function loadUserAccess(userId) {
  const rolesRes = await pool.query(
    `SELECT r.name
     FROM roles r
     JOIN user_roles ur ON r.id = ur.role_id
     WHERE ur.user_id = $1
     ORDER BY r.name`,
    [userId]
  );
  const roles = rolesRes.rows.map((r) => r.name);

  const permissionsRes = await pool.query(
    `SELECT DISTINCT p.code
     FROM permissions p
     JOIN role_permissions rp ON p.id = rp.permission_id
     JOIN user_roles ur ON rp.role_id = ur.role_id
     WHERE ur.user_id = $1
     ORDER BY p.code`,
    [userId]
  );
  const permissions = permissionsRes.rows.map((r) => r.code);

  return { roles, permissions };
}

async function createSessionForUser(user) {
  const { roles, permissions } = await loadUserAccess(user.id);

  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  await pool.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES ($1, $2, $3)`,
    [user.id, tokenHash, expiresAt]
  );

  // Every caller needs to know whether to send the patient to profile
  // completion or straight to the dashboard, so compute it here rather than
  // letting each entry point duplicate the rule.
  let profileComplete = null;
  if (roles.includes("patient")) {
    const profileRes = await pool.query(
      `SELECT date_of_birth, phone, gender, profile_completed_at
       FROM patient_profiles
       WHERE user_id = $1`,
      [user.id]
    );
    const profile = profileRes.rows[0];
    profileComplete = Boolean(
      profile?.profile_completed_at ||
        (profile?.date_of_birth && profile?.phone && profile?.gender)
    );
  }

  // Opportunistic housekeeping: cheap, indexed, throttled per process.
  pruneSessionsIfDue().catch(() => {});

  return {
    token,
    expiresAt,
    profileComplete,
    user: {
      id: user.id,
      full_name: user.full_name,
      email: user.email,
      status: user.status,
      roles,
      permissions,
      created_at: user.created_at,
    },
  };
}

/**
 * Google sign-in through Firebase Authentication.
 *
 * Firebase is only the identity provider. The account, role, patient profile
 * and session all live in PostgreSQL. Only patient accounts may use Google;
 * staff/doctor/admin accounts must keep using their provisioned password.
 */
async function authenticateWithFirebase({ uid, email, fullName, emailVerified }) {
  if (!uid || typeof uid !== "string") {
    const error = new Error("Firebase user id is required.");
    error.statusCode = 400;
    throw error;
  }
  if (!email || typeof email !== "string") {
    const error = new Error("A verified email address is required.");
    error.statusCode = 400;
    throw error;
  }
  if (!emailVerified) {
    const error = new Error("Google email is not verified.");
    error.statusCode = 401;
    throw error;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const safeName =
    (typeof fullName === "string" && fullName.trim().slice(0, 150)) ||
    normalizedEmail.split("@")[0];

  const client = await pool.connect();
  let userId;
  let isNewUser = false;

  try {
    await client.query("BEGIN");

    // 1) Already linked Firebase account.
    let userRes = await client.query(
      `SELECT id, full_name, email, status, created_at, firebase_uid, email_verified_at
       FROM users
       WHERE firebase_uid = $1
       FOR UPDATE`,
      [uid]
    );

    let existing = userRes.rows[0] ?? null;

    // 2) Existing password account with the same verified email.
    if (!existing) {
      userRes = await client.query(
        `SELECT id, full_name, email, status, created_at, firebase_uid, email_verified_at
         FROM users
         WHERE LOWER(email) = LOWER($1)
         FOR UPDATE`,
        [normalizedEmail]
      );
      existing = userRes.rows[0] ?? null;
    }

    if (existing) {
      if (existing.firebase_uid && existing.firebase_uid !== uid) {
        const error = new Error(
          "This email is already linked to a different Google account."
        );
        error.statusCode = 409;
        throw error;
      }

      const rolesRes = await client.query(
        `SELECT r.name
         FROM roles r
         JOIN user_roles ur ON r.id = ur.role_id
         WHERE ur.user_id = $1`,
        [existing.id]
      );
      const roles = rolesRes.rows.map((r) => r.name);

      if (roles.length !== 1 || roles[0] !== "patient") {
        const error = new Error(
          "Google sign-in is available for patient accounts only. Please use your staff password."
        );
        error.statusCode = 403;
        throw error;
      }

      if (existing.status !== "active") {
        const error = new Error("This account is not active.");
        error.statusCode = 403;
        throw error;
      }

      // A verified Google claim identifies the account. Only the Medora
      // verification link may complete a pending email verification.
      await client.query(
        `UPDATE users
         SET firebase_uid = $1,
             auth_provider = 'google',
             updated_at = now()
         WHERE id = $2`,
        [uid, existing.id]
      );

      await client.query(
        `INSERT INTO patient_profiles (user_id)
         VALUES ($1)
         ON CONFLICT (user_id) DO NOTHING`,
        [existing.id]
      );

      userId = existing.id;
    } else {
      const roleRes = await client.query(
        "SELECT id FROM roles WHERE name = 'patient'"
      );
      if (roleRes.rows.length === 0) {
        const error = new Error("Patient role is not configured.");
        error.statusCode = 500;
        throw error;
      }

      const inserted = await client.query(
        `INSERT INTO users
           (full_name, email, password_hash, status, email_verified_at,
            firebase_uid, auth_provider)
         VALUES ($1, $2, NULL, 'active', NULL, $3, 'google')
         RETURNING id`,
        [safeName, normalizedEmail, uid]
      );

      userId = inserted.rows[0].id;
      isNewUser = true;

      await client.query(
        `INSERT INTO user_roles (user_id, role_id)
         VALUES ($1, $2)`,
        [userId, roleRes.rows[0].id]
      );

      await client.query(
        `INSERT INTO patient_profiles (user_id)
         VALUES ($1)`,
        [userId]
      );
    }

    const finalRes = await client.query(
      `SELECT id, full_name, email, status, created_at, email_verified_at
       FROM users
       WHERE id = $1`,
      [userId]
    );

    const profileRes = await client.query(
      `SELECT date_of_birth, phone, gender, profile_completed_at
       FROM patient_profiles
       WHERE user_id = $1`,
      [userId]
    );

    await client.query("COMMIT");

    const user = finalRes.rows[0];
    const profile = profileRes.rows[0];
    const profileComplete = Boolean(
      profile?.profile_completed_at ||
        (profile?.date_of_birth && profile?.phone && profile?.gender)
    );

    if (!user.email_verified_at) {
      const access = await loadUserAccess(user.id);
      return {
        verificationRequired: true,
        user: {
          id: user.id,
          full_name: user.full_name,
          email: user.email,
          status: user.status,
          roles: access.roles,
          permissions: access.permissions,
          created_at: user.created_at,
        },
        profileComplete,
        isNewUser,
      };
    }

    const session = await createSessionForUser(user);

    return { ...session, profileComplete, isNewUser };
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    if (err && err.code === "23505") {
      const conflict = new Error(
        "This email or Google account is already linked to another user."
      );
      conflict.statusCode = 409;
      throw conflict;
    }
    throw err;
  } finally {
    client.release();
  }
}

module.exports = {
  hashPassword,
  verifyPassword,
  generateSessionToken,
  hashSessionToken,
  registerPatient,
  authenticateUser,
  authenticateWithFirebase,
  createSessionForUser,
  loadUserAccess,
  getSessionByToken,
  revokeSession,
  pruneSessions,
  pruneSessionsIfDue,
  SESSION_TTL_MS,
};
