[Backend task index](README.md)  /  Phase 1 · Security and data integrity

# T04 · Verify signup, invitations and session revocation

Protect the existing account lifecycle across all four roles and preserve the single-admin policy.

| Planning field | Details |
| --- | --- |
| Status | Verified on 2026-12-12 in disposable PostgreSQL · Migration 024 pending on development |
| Proposed responsibility | Backend + QA |
| Inputs | No task prerequisite |
| Used by | [T28](28-login-limits.md), [T29](29-integration-tests.md) |
| Guide coverage | Identity |

## Current behavior

Public signup, Google sign-in and email verification issue patient access only. Password login and session management are shared by all four roles. The application checks account status, revocation and expiry on authenticated requests. The existing administrator provisions workforce accounts.

## Scope and decisions

The approved database change adds a partial unique index for the existing admin role. It leaves identity tables, roles and migrations 001–023 unchanged. No administrator bootstrap, new role, MFA, live provider sign-in or outbound mail was used.

## Implementation checklist

- [x] Map public signup, email verification and resend, verified Google sign-in, administrative invitations and activation. Document which path may create an account or link an existing one.
- [x] Exercise the registration transaction with a simulated profile failure and duplicate email. Confirm the server alone assigns the patient role and creates only one profile.
- [x] Check activation expiration, replay, disabled users, reissue and verification failures using fake mail and identity providers. Use isolated test inboxes only for an approved live check.
- [x] Test expired and revoked sessions, logout, logout-all, password change and administrative disablement. Compare behavior with the documented current-session policy.
- [x] Check that logs, error payloads and session lists exclude token material, passwords and private provider details. Preserve cookie and CSRF behavior across the Next rewrite.

## Acceptance checks

- [x] Public registration cannot create a doctor, receptionist or admin. A failed profile insert leaves no orphan user or role.
- [x] Expired or consumed links cannot activate another session. Unverified provider identities cannot gain privileged access.
- [x] A revoked session fails its next authenticated read. The current session after password change follows the documented policy. Concurrent admin creation cannot bypass the database rule in an authorized isolated test.

## Completion evidence

### Account creation and sign-in

| API | Can create or link an account? | Verified behavior |
| --- | --- | --- |
| `POST /api/auth/register` | Creates a patient only | Returns 201 with verification required and no session. The server assigns the role. A duplicate email returns 409. A simulated profile failure rolled back the user and role together. |
| `POST /api/auth/login` | Neither | Accepts an active, verified account with the correct password. Wrong credentials return 401. Pending email verification returns 403 with `email_not_verified`. |
| `POST /api/auth/google` | Creates a patient or links an existing active patient | Firebase verifies the token and revocation status. The email must be verified by Google. Lookup uses Firebase UID first, then email. A conflicting UID returns 409. Mixed, missing and workforce roles fail. Pending Medora verification still returns 202 on repeat attempts. |
| `POST /api/auth/verification/resend` | Neither | Replaces previous links for eligible patients. Missing accounts and provider failures share the generic 200 response. A local preview is available only in nonproduction without a configured mail provider. |
| `POST /api/auth/verify-email` | Verifies an existing patient | One valid 24-hour link signs in once. Two simultaneous submissions produced one 200 and one 400. A changed email, additional role, disabled account, expired link or replay yields no session. |
| `POST /api/admin/users` | Provisions a pending doctor or staff account | Requires admin role, creation permission and CSRF. The response supplies an activation link to the authorized administrator. No public workforce or admin registration. |
| `POST /api/admin/users/:id/invitations` | Neither | A fresh invitation or password reset revokes previous live links for that purpose. The new credential is handed to the authorized administrator. |
| `POST /api/staff/patients` and `POST /api/staff/patients/:id/invitations` | The first creates a pending patient. The second reissues an invitation. | Existing reception route mapping reviewed. A simulated mail failure on reissue returned only delivery status and expiry. |
| `POST /api/auth/activate` | Activates an existing account or resets its password | An invite lasts 7 days and a reset lasts 24 hours. Neither signs in automatically. Reset invalidates existing sessions. Invalid, expired, used, revoked and disabled-account cases fail. |

### Role verification matrix

| Role | Confirmed behavior |
| --- | --- |
| Patient | One profile per account, mandatory email verification, Google linking, no admin access. A password change keeps the caller signed in and revokes the other device. Another user's session ID returns 404. |
| Doctor | Admin provisioned the pending doctor. Reissued and expired invitations, successful activation, replay denial, reset, disablement, reactivation and logout-all behaved as expected. Google access was denied in the offline role checks. |
| Receptionist | The API role `staff` maps to `receptionist`. The same invitation, reset and session tests passed. Staff could not issue administrative reset links. A simulated activation mail error exposed no invitation. |
| Admin | Password sign-in succeeded. Admin-only provisioning, access checks and account status updates passed. A second simultaneous assignment failed under migration 024. Google sign-in was refused. |

### Session and privacy checks

- `GET /api/auth/me` returns 401 on the next read after expiration or revocation. `GET /api/auth/sessions` lists only the caller's live sessions and marks the current device. It omits tokens and hashes.
- `POST /api/auth/logout` ends the current session and clears both cookies. `DELETE /api/auth/sessions/:id` revokes a single owned session. `POST /api/auth/logout-all` ends every session, including the caller.
- `POST /api/auth/password/change` follows the [current-session policy](../PATIENT_ACCOUNT_SECURITY.md). The three security mutations now use the required `security.*` audit names. The old names produced HTTP 500 and rolled back each transaction.
- `PATCH /api/admin/users/:id/status` with `inactive` invalidates sessions, invitations and verification links in one transaction. Restoring `active` does not restore old cookies.
- The test used the [Next rewrite](../../next.config.mjs) and installed Next HTTP proxy on isolated loopback ports. It checked production cookie flags, readable CSRF, HttpOnly session, missing CSRF rejection and successful signed logout. The offline suite also rejected a CSRF signature from another session.
- Synthetic markers checked malformed JSON, unexpected errors, provider failures, development preview logs, session lists and selected audit metadata. Development preview links grant access. Keep development previews isolated from real accounts.

### Single-admin enforcement and rollout

The existing development database was inspected read-only. Its 23 migration checksums matched disk before the new migration. Only the primary key and count-based trigger protected role assignments. On a blank disposable PostgreSQL 18 cluster with 001–023, two overlapping transactions both committed an admin assignment.

[Migration 024](../../database/migrations/024_single_admin_concurrency.sql) resolves the database-specific seeded admin UUID and builds a unique index restricted to that role. With 001–024, the second transaction waited for the first and then failed with SQLSTATE `23505`. Exactly one admin remained. The original trigger remains in place for sequential assignments.

**Deployment remains pending.** No change was applied to `medora_db`. Before applying 024 through the normal reviewed migration process, confirm there is exactly one seeded admin role and at most one existing assignment. The migration fails if either requirement is violated. It never removes assignments. If a future migration replaces the role UUID, rebuild the index for the replacement.

### Reproduction and limits

| Check | Result |
| --- | --- |
| `npm --prefix Backend run test:offline` | 178 passed across 15 suites, including 17 [identity regressions](../../Backend/tests/identitySessions.test.js) |
| [Isolated identity integration](../../Backend/tests/identityDatabase.test.js) | 9 passed with real PostgreSQL, Express and Next proxy code, fake Firebase and in-memory mail |
| `auth.test.js`, `accountSecurity.test.js`, `admin.test.js` | 8, 10 and 23 passed respectively on the disposable cluster |
| `Backend/tests/schema-v2.test.js` and `Backend/scripts/validate-dbml.js` | 133 schema and workflow checks passed. DBML validation passed. |

The isolated integration test creates synthetic admin fixtures and requires a fresh migrated database with zero users. It ignores dotenv. Set `MEDORA_RUN_DB_TESTS=1`, use `DB_HOST=127.0.0.1` and a private test port from 49152 upward, and keep `DB_NAME` separate from the test target as required by T05. Set `MEDORA_TEST_DB_NAME` to a value matching `medora_t04_` followed by 12 lowercase hexadecimal characters. Provide the disposable connection credentials only to the test process. Run `node --test Backend/tests/identityDatabase.test.js` first. The other database suites require independent isolation and write authorization. The test clusters used for this task were stopped and removed.

Untested external dependencies include live Firebase and Google popup sign-in, SMTP and Resend inbox delivery. No browser UI, public TLS endpoint or live deployment was exercised.

## Repository starting points

- `Backend/routes/authRoutes.js`
- `Backend/services/authService.js`
- `Backend/services/accountSecurityService.js`
- `Backend/services/emailVerificationService.js`
- `Backend/services/invitationService.js`
- `Backend/services/adminUsersService.js`
- `Backend/tests/auth.test.js`
- `Backend/tests/accountSecurity.test.js`
- `Backend/tests/admin.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
