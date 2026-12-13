# Patient account security

**Status:** partially operational. This file documents what is implemented, what is
prepared, and what is blocked — so nothing here is claimed beyond what actually runs.

---

## 1. What is operational today

### `GET /api/auth/security`

Session required. Returns only the caller's own state.

```json
{
  "success": true,
  "security": {
    "email": "omar@gmail.com",
    "emailVerified": false,
    "emailVerifiedAt": null,
    "hasPassword": true,
    "activeSessions": 2,
    "mfa": { "available": false, "enabled": false },
    "emailChange": { "available": false },
    "passwordChange": { "available": true }
  }
}
```

`mfa.available` and `emailChange.available` are `false` because neither capability exists
yet. They are reported, not hidden, so the UI can disable the control honestly.

### `POST /api/auth/password/change`

```json
{ "current_password": "…", "new_password": "…" }
```

| Step | Behaviour |
|---|---|
| Auth | `requireAuth` + `securityActionLimiter` (15 / 15 min) + `verifyCsrf` |
| Current password | Verified with Argon2id; wrong → `400 invalid_current_password` |
| Policy | ≥8 chars, upper + lower + digit, must differ from the current one |
| Storage | New Argon2id hash; `users.updated_at` bumped |
| Sessions | The calling session survives, **every other session is revoked** |
| Audit | `security.password_changed` with `revoked_other_sessions` |
| Response | `{ message, revokedOtherSessions }` — never a hash |

### `GET /api/auth/sessions`

```json
{ "success": true, "sessions": [
  { "id": "…", "current": true, "createdAt": "…", "expiresAt": "…",
    "device": null, "lastActiveAt": null }
]}
```

The API leaves `device` and `lastActiveAt` null. Migration 019 added a throttled
internal `last_used_at` timestamp. Session lists omit the token and hash.

### `DELETE /api/auth/sessions/:id`

Revokes one of the caller's own sessions. Another user's session id returns **404** —
ownership is not disclosed. Revoking the current session is allowed; the client then follows
the normal logout flow.
The audit event is `security.session_revoked`.

### `POST /api/auth/logout-all`

Revokes every active session for the caller, including the current one. The client calls
`logout()` afterwards to clear state and redirect.
The audit event is `security.all_sessions_revoked`.

---

## 2. Session policy

| Question | Answer |
|---|---|
| How long is a session? | 7 days (`SESSION_TTL_MS`), unchanged |
| Does a password change end other sessions? | **Yes** — all except the caller's |
| Does it end the caller's session? | No, deliberately, to avoid a surprise sign-out mid-task |
| What happens after an administrator disables an account? | All sessions, outstanding verification links and invitations are invalidated. Re-enabling requires a fresh sign-in. |
| Can a patient revoke another patient's session? | No — 404 |
| Can a patient see another patient's sessions? | No — query is scoped to `user_id = session user` |

---

## 3. Prepared, not applied

`database/migrations/016_patient_account.sql` adds:

| Object | Purpose |
|---|---|
| `patient_profiles.avatar_key / avatar_mime / avatar_updated_at` | avatar reference only — bytes live outside PostgreSQL |
| `patient_emergency_contacts` | one primary contact per patient |
| `patient_preferences` | `notification_prefs` + `display_prefs` as JSONB |
| `email_change_requests` | token hash, expiry, single use |
| `mfa_credentials` | encrypted TOTP secret; `confirmed_at IS NULL` = not enabled |
| `mfa_recovery_codes` | hashed, single use |
| `auth_challenges` | short-lived MFA login challenge (never a session) |

Validated by running the file inside `BEGIN … ROLLBACK`: all objects created, then confirmed
absent. It has **not** been applied to `medora_v1`.

---

## 4. Required configuration before enabling the blocked features

| Variable | Used by | Notes |
|---|---|---|
| `MEDORA_MFA_ENCRYPTION_KEY` | TOTP secret encryption | 32-byte base64; never committed |
| `MEDORA_AVATAR_DIR` | avatar storage | outside the web root, served through an authorized route |
| `MEDORA_EMAIL_PROVIDER` / credentials | email-change verification | no provider is configured today |

Do not enable `mfa.available` or `emailChange.available` until the matching configuration is
present; the UI reads those flags.

---

## 5. Deliberate exclusions

- **No self-service name change.** Account identity is clinic-managed in this project; the
  field stays read-only rather than bypassing that policy.
- **No password-reset-by-email.** The existing invitation/activation flow remains the only
  reset path.
- **No SMS MFA.** Authenticator-app TOTP only, if it is approved.
- **No account deletion / clinical-data export.** Both need a retention and disclosure
  policy that does not exist.
- **No session device metadata.** Not stored, therefore not shown.
