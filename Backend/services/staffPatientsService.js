/**
 * Receptionist patient administration — register, edit, resend invite.
 *
 * Registration creates an INVITE-BASED account, never a password account: the
 * receptionist never chooses a patient's password, and the patient claims the
 * account themselves through the existing one-time activation link.
 *
 * Invariants:
 *  - the plaintext activation token is NEVER returned in an HTTP response and
 *    never logged; only its SHA-256 hash is stored;
 *  - a `previewUrl` is NEVER surfaced to the receptionist — a link in a response
 *    means the real transport did not run;
 *  - every mutation writes its audit row in the same transaction, so the audit
 *    trail and the data can never disagree;
 *  - staff can never change a CLAIMED patient's email, because that address is
 *    their login identity and a staff-initiated change would bypass the
 *    existing email_change_requests verification flow.
 */
const pool = require("../config/db");
const { httpError } = require("../utils/httpError");
const { Validator } = require("../utils/validators");
const { withTransaction, iso, assertUuid } = require("../utils/dbHelpers");
const auditService = require("./auditService");
const invitationService = require("./invitationService");
const emailService = require("./emailService");

const GENDERS = ["female", "male", "non_binary", "prefer_not_to_say"];

/**
 * The UI sends human labels ("Female", "Prefer not to say"). Accept both the
 * canonical value and the label so the wizard does not have to translate.
 */
const GENDER_ALIASES = {
  female: "female",
  male: "male",
  non_binary: "non_binary",
  "non-binary": "non_binary",
  prefer_not_to_say: "prefer_not_to_say",
  "prefer not to say": "prefer_not_to_say",
};

function normalizeGender(value, validator) {
  if (value === undefined || value === null || value === "") return null;
  const key = String(value).trim().toLowerCase().replace(/\s+/g, " ");
  const mapped = GENDER_ALIASES[key] || GENDER_ALIASES[key.replace(/[\s-]+/g, "_")];
  if (!mapped) {
    validator.fail("gender", `Gender must be one of: ${GENDERS.join(", ")}.`);
    return null;
  }
  return mapped;
}

/** Front-desk URL the patient uses to set their password and claim the account. */
function activationUrl(token) {
  const base = (process.env.APP_URL || "http://localhost:3000").replace(/\/+$/, "");
  return `${base}/activate?token=${encodeURIComponent(token)}`;
}

/** profile_completed_at is set only when the required demographic set is present. */
function isProfileComplete({ fullName, dateOfBirth, phone, gender }) {
  return Boolean(fullName && dateOfBirth && phone && gender);
}

/**
 * Send the activation email AFTER the transaction commits.
 *
 * A mail failure must never roll back a registration the receptionist has
 * already been told succeeded. The account simply stays pending_activation and
 * POST /patients/:id/invitations resends.
 */
async function deliverInvite({ to, name, token, expiresAt }) {
  if (!emailService.isMailConfigured()) {
    return { sent: false, reason: "mail_not_configured" };
  }
  try {
    const result = await emailService.sendActivationEmail({
      to,
      name,
      activationUrl: activationUrl(token),
      expiresInHours: Math.round((new Date(expiresAt).getTime() - Date.now()) / 3600000),
    });
    // A previewUrl means the dev fallback ran and nobody was emailed.
    if (!result.delivered) return { sent: false, reason: "mail_not_configured" };
    return { sent: true, reason: null };
  } catch (err) {
    // Logged, never thrown: the response shape must not reveal provider state.
    console.error(`[staff] activation email failed for ${to}: ${err.message}`);
    return { sent: false, reason: "delivery_failed" };
  }
}

/**
 * Register a patient at the front desk.
 *
 * One transaction: user (pending_activation, no password) + patient role +
 * demographics + invitation + notification + audit. The email is sent only
 * after commit.
 */
async function registerPatient(ctx) {
  const { body, actorId, context } = ctx;
  const v = new Validator();
  const fullName = v.text(body.full_name, "full_name", { required: true, min: 2, max: 150, label: "Full name" });
  const email = v.email(body.email, "email", { required: true });
  const dateOfBirth = v.date(body.date_of_birth, "date_of_birth");
  const gender = normalizeGender(body.gender, v);
  const phone = v.phone(body.phone, "phone");
  const address = v.text(body.address, "address", { max: 255, label: "Address" });
  v.done();

  const result = await withTransaction(async (client) => {
    // This is an AUTHENTICATED staff endpoint, so telling the receptionist the
    // address is taken is correct and is not an enumeration oracle.
    const duplicate = await client.query(
      `SELECT 1 FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [email]
    );
    if (duplicate.rowCount > 0) {
      throw httpError(409, "email_already_registered", "That email address is already registered.");
    }

    const inserted = await client.query(
      `INSERT INTO users (full_name, email, password_hash, status, created_by)
       VALUES ($1, $2, NULL, 'pending_activation', $3)
       RETURNING id, created_at`,
      [fullName, email, actorId]
    );
    const userId = inserted.rows[0].id;

    await client.query(
      `INSERT INTO user_roles (user_id, role_id)
       SELECT $1, id FROM roles WHERE name = 'patient'`,
      [userId]
    );

    const completed = isProfileComplete({ fullName, dateOfBirth, phone, gender });
    const profile = await client.query(
      `INSERT INTO patient_profiles
         (user_id, date_of_birth, phone, gender, address, profile_completed_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING patient_code`,
      [userId, dateOfBirth, phone, gender, address, completed ? new Date() : null]
    );

    const invitation = await invitationService.createInvitation(client, {
      userId,
      purpose: "invite",
      createdBy: actorId,
    });

    // Intent is recorded as a pending email notification; the token is not.
    await client.query(
      `INSERT INTO notifications
         (recipient_user_id, category, channel, title, body,
          related_entity_type, related_entity_id, status)
       VALUES ($1, 'account', 'email', $2, $3, 'user', $1, 'pending')`,
      [
        userId,
        "Activate your Medora account",
        "The front desk created a patient account for you. Check your email for the activation link.",
      ]
    );

    await auditService.recordMutation(client, {
      actorUserId: actorId,
      eventType: "patient.registered_by_staff",
      eventCategory: "provisioning",
      entityType: "user",
      entityId: userId,
      patientUserId: userId,
      after: { status: "pending_activation", profileCompleted: completed },
      metadata: { created_by_staff: true },
      context,
    });

    await auditService.recordMutation(client, {
      actorUserId: actorId,
      eventType: "user.invitation_issued",
      eventCategory: "provisioning",
      entityType: "user",
      entityId: userId,
      patientUserId: userId,
      metadata: { purpose: "invite", delivery: "email" },
      context,
    });

    return {
      userId,
      patientCode: profile.rows[0].patient_code,
      createdAt: inserted.rows[0].created_at,
      completed,
      token: invitation.token,
      expiresAt: invitation.expiresAt,
    };
  });

  const delivery = await deliverInvite({
    to: email,
    name: fullName,
    token: result.token,
    expiresAt: result.expiresAt,
  });

  return {
    patient: {
      id: result.userId,
      patientCode: result.patientCode,
      fullName,
      email,
      accountStatus: "pending_activation",
      statusLabel: "Pending Activation",
      dateOfBirth,
      gender,
      phone,
      address,
      profileCompletedAt: result.completed ? iso(new Date()) : null,
      registeredAt: iso(result.createdAt),
    },
    // Honest delivery state. No token, no token_hash, no previewUrl — ever.
    invitation: {
      sent: delivery.sent,
      reason: delivery.reason,
      expiresAt: iso(result.expiresAt),
    },
  };
}

/** Only these fields may be edited by staff. Anything else is rejected. */
const EDITABLE_FIELDS = ["full_name", "date_of_birth", "gender", "phone", "address"];

async function updatePatient(ctx) {
  const { body, params, actorId, context } = ctx;
  const id = assertUuid(params.id, "Patient");

  const unknown = Object.keys(body).filter((key) => !EDITABLE_FIELDS.includes(key) && key !== "email");
  if (unknown.length > 0) {
    throw httpError(400, "validation_error", `Unknown field(s): ${unknown.join(", ")}.`, [
      { field: unknown[0], message: "This field cannot be edited by staff." },
    ]);
  }

  const v = new Validator();
  const fullName = body.full_name === undefined
    ? undefined
    : v.text(body.full_name, "full_name", { required: true, min: 2, max: 150, label: "Full name" });
  const dateOfBirth = body.date_of_birth === undefined
    ? undefined
    : v.date(body.date_of_birth, "date_of_birth");
  const gender = body.gender === undefined ? undefined : normalizeGender(body.gender, v);
  const phone = body.phone === undefined ? undefined : v.phone(body.phone, "phone");
  const address = body.address === undefined
    ? undefined
    : v.text(body.address, "address", { max: 255, label: "Address" });
  const email = body.email === undefined ? undefined : v.email(body.email, "email", { required: true });
  v.done();

  if ([fullName, dateOfBirth, gender, phone, address, email].every((value) => value === undefined)) {
    throw httpError(400, "validation_error", "Provide at least one field to update.");
  }

  return withTransaction(async (client) => {
    const current = await client.query(
      `SELECT u.id, u.full_name, u.email, u.status, u.created_at,
              p.patient_code, p.date_of_birth, p.phone, p.gender, p.address,
              p.profile_completed_at
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r       ON r.id = ur.role_id AND r.name = 'patient'
         LEFT JOIN patient_profiles p ON p.user_id = u.id
        WHERE u.id = $1
        FOR UPDATE OF u`,
      [id]
    );
    if (current.rowCount === 0) throw httpError(404, "not_found", "Patient not found.");
    const before = current.rows[0];

    // A claimed account's email is that patient's login identity. Changing it
    // here would bypass the verified email_change_requests flow.
    if (email !== undefined && before.status !== "pending_activation") {
      throw httpError(
        409,
        "email_change_requires_patient",
        "This patient has already claimed their account. They must change their own email from their settings."
      );
    }

    if (email !== undefined && email.toLowerCase() !== String(before.email).toLowerCase()) {
      const taken = await client.query(
        `SELECT 1 FROM users WHERE LOWER(email) = LOWER($1) AND id <> $2 LIMIT 1`,
        [email, id]
      );
      if (taken.rowCount > 0) {
        throw httpError(409, "email_already_registered", "That email address is already registered.");
      }
    }

    const nextFullName = fullName === undefined ? before.full_name : fullName;
    const nextDob = dateOfBirth === undefined ? before.date_of_birth : dateOfBirth;
    const nextPhone = phone === undefined ? before.phone : phone;
    const nextGender = gender === undefined ? before.gender : gender;
    const nextAddress = address === undefined ? before.address : address;
    const nextEmail = email === undefined ? before.email : email;

    if (fullName !== undefined || email !== undefined) {
      await client.query(
        `UPDATE users SET full_name = $1, email = $2 WHERE id = $3`,
        [nextFullName, nextEmail, id]
      );
    }

    const completed = isProfileComplete({
      fullName: nextFullName,
      dateOfBirth: nextDob,
      phone: nextPhone,
      gender: nextGender,
    });

    // A single UPDATE plus a before/after audit row. No version column is added
    // to patient_profiles: it would force changes to the patient-facing profile
    // flow for no real benefit, and contention at one front desk is negligible.
    const updated = await client.query(
      `UPDATE patient_profiles
          SET date_of_birth = $1, phone = $2, gender = $3, address = $4,
              profile_completed_at = CASE
                WHEN $5::boolean THEN COALESCE(profile_completed_at, now())
                ELSE NULL
              END
        WHERE user_id = $6
        RETURNING patient_code, date_of_birth, phone, gender, address, profile_completed_at`,
      [nextDob, nextPhone, nextGender, nextAddress, completed, id]
    );

    await auditService.recordMutation(client, {
      actorUserId: actorId,
      eventType: "patient.demographics_updated",
      eventCategory: "configuration",
      entityType: "user",
      entityId: id,
      patientUserId: id,
      before: {
        full_name: before.full_name,
        email: before.email,
        date_of_birth: before.date_of_birth,
        phone: before.phone,
        gender: before.gender,
        address: before.address,
      },
      after: {
        full_name: nextFullName,
        email: nextEmail,
        date_of_birth: nextDob,
        phone: nextPhone,
        gender: nextGender,
        address: nextAddress,
      },
      context,
    });

    const row = updated.rows[0] || {};
    return {
      patient: {
        id,
        patientCode: row.patient_code || before.patient_code || null,
        fullName: nextFullName,
        email: nextEmail,
        accountStatus: before.status,
        dateOfBirth: row.date_of_birth ? String(row.date_of_birth).slice(0, 10) : null,
        phone: row.phone || null,
        gender: row.gender || null,
        address: row.address || null,
        profileCompletedAt: iso(row.profile_completed_at),
        registeredAt: iso(before.created_at),
      },
    };
  });
}

/**
 * Reissue the activation invite.
 *
 * Only meaningful while the account is still pending_activation; revoking the
 * previous live token is handled by invitationService.createInvitation.
 */
async function resendInvitation(ctx) {
  const { params, actorId, context } = ctx;
  const id = assertUuid(params.id, "Patient");

  const result = await withTransaction(async (client) => {
    const current = await client.query(
      `SELECT u.id, u.full_name, u.email, u.status
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r       ON r.id = ur.role_id AND r.name = 'patient'
        WHERE u.id = $1`,
      [id]
    );
    if (current.rowCount === 0) throw httpError(404, "not_found", "Patient not found.");
    const patient = current.rows[0];

    if (patient.status !== "pending_activation") {
      throw httpError(
        409,
        "invitation_not_applicable",
        "This account has already been activated, so no invitation is needed."
      );
    }

    const invitation = await invitationService.createInvitation(client, {
      userId: id,
      purpose: "invite",
      createdBy: actorId,
    });

    await auditService.recordMutation(client, {
      actorUserId: actorId,
      eventType: "user.invitation_issued",
      eventCategory: "provisioning",
      entityType: "user",
      entityId: id,
      patientUserId: id,
      metadata: { purpose: "invite", delivery: "email", resent: true },
      context,
    });

    return {
      email: patient.email,
      fullName: patient.full_name,
      token: invitation.token,
      expiresAt: invitation.expiresAt,
    };
  });

  const delivery = await deliverInvite({
    to: result.email,
    name: result.fullName,
    token: result.token,
    expiresAt: result.expiresAt,
  });

  return {
    invitation: {
      sent: delivery.sent,
      reason: delivery.reason,
      expiresAt: iso(result.expiresAt),
    },
  };
}

module.exports = {
  registerPatient,
  updatePatient,
  resendInvitation,
  normalizeGender,
  GENDERS,
  EDITABLE_FIELDS,
};
