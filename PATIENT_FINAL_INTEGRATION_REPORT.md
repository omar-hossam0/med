# PATIENT FINAL INTEGRATION REPORT

**Date:** 30 November 2026
**Scope:** remaining Patient account/security work + closing the integration gaps from the previous report
**Database:** `medora_v1` (read-only inspection). **No migration was applied.**

---

## A. Executive summary

### What existed before this task

- Patient API client, `PatientDataProvider`, `useResource`, adapters.
- Profile and Settings pages, fully designed but with disabled security controls.
- 25 patient routes + 3 notification routes; 52 offline backend tests passing.
- Medical Records feed and counters already real; **detail views still fixture-backed**.
- No password change, no session management, no MFA, no email change, no avatar,
  no emergency contact, no preference storage.

### What this task completed (operational today)

| Capability | Status |
|---|---|
| Password change (verify current → Argon2id → revoke other devices → audit) | **Implemented, live** |
| Session list (own sessions, current flag) | **Implemented, live** |
| Revoke one session (ownership enforced) | **Implemented, live** |
| Sign out of all devices | **Implemented, live** |
| Security status endpoint | **Implemented, live** |
| Shared Privacy & Security card on **both** Profile and Settings | **Implemented** |
| Change-password dialog, sessions dialog | **Implemented** |
| Medical record **detail** integration (visit / prescription / lab / report) | **Implemented** |
| Published reports list + detail | **Implemented** |
| Deep links to real record ids | **Fixed** |
| Dead mock imports removed from Medical Records | **Done** |

### Prepared but not applied

`database/migrations/016_patient_account.sql` — avatar, emergency contact, preferences,
email-change requests, MFA credentials, MFA recovery codes, auth challenges.
Validated inside a rolled-back transaction (6 tables + 3 columns created, then rolled back).

### Remaining blockers

Avatar storage, emergency contact, notification preferences, email change and MFA are
**not operational** because migration 016 is unapplied and/or the required provider
configuration does not exist. Every affected control says so and is disabled.

---

## B. Profile completion

| Item | State |
|---|---|
| Existing Profile components | **Reused unchanged** — hero, Personal Information, Completion ring, Account Summary, Emergency Contact, Quick Healthcare Info |
| Supported editable fields | `phone`, `date_of_birth`, `gender` (the backend allowlist) |
| Full name | **Read-only.** Account identity is clinic-managed in this project; no self-service rename was introduced. Documented, not silently bypassed. |
| Email | Displayed with a real **Verified / Not verified** badge from `email_verified_at`. Changing it requires the blocked workflow in §D. |
| Avatar | **Blocked** — needs `avatar_key` (migration 016) + storage config. The hero keeps the initials avatar; no camera badge is shown. |
| Emergency contact | **Blocked** — needs `patient_emergency_contacts` (migration 016). Card shows `Not recorded` and states it is not stored. |
| Profile completion | Real: `(phone, date_of_birth, gender)` present ÷ 3 → 0/33/67/100; `profile.completed` wins when true. |
| Account summary | Real `created_at`, real role, real `status` badge. No invented dates. |
| Quick healthcare info | `Not recorded` for all three, with the explicit note that this is not a clinical finding. No patient-facing endpoint exposes blood type/allergies/conditions. |
| Privacy & Security on Profile | **Added** — the same shared component Settings uses. |

---

## C. Settings completion

| Control | State |
|---|---|
| Light / Dark theme | **Live** — global `ThemeProvider`, persisted, synced with the topbar toggle |
| Notification switches | **Disabled** — no preference storage (016) and no producer that would honour it. Explanation shown. |
| Password | **Live** — Change opens the real dialog |
| Email | Read-only + verification badge; change blocked on provider |
| Two-factor | **Unavailable** — no schema, no TOTP implementation, no encryption key |
| Active sessions | **Live** — list + revoke + sign out of all |
| Language | Read-only `English (US)`; no localisation system exists |
| Time zone | Read-only `Clinic time (Africa/Cairo)`; scheduling policy is server-side |
| Date format | Read-only; no account-level preference store |
| Sign Out | **Live** (existing logout) |
| Sign Out of All Devices | **Live** — real revocation of every session |

The previous "password is managed through a clinic invitation" copy was removed; it was
wrong for self-registered patients.

---

## D. Shared Profile/Settings architecture

- **One provider:** `AccountSecurityProvider` (`src/lib/patient/AccountSecurityProvider.tsx`)
  holds `status`, `sessions`, `loading`, `error`, `refresh`.
- **One component:** `PrivacySecurityCard` renders on `/patient/profile` and
  `/patient/settings`. A change from either page calls `refresh()`, so the other page is
  immediately correct without a reload.
- **One client:** `accountSecurityApi` inside `src/lib/api/patient.ts` (reuses the shared
  `request()` transport — cookie + CSRF).
- **Account switching:** the provider is keyed to `user.id` and clears status/sessions the
  moment the identity changes, so one patient's sessions can never render for another.

---

## E. Security architecture

| Requirement | Implementation |
|---|---|
| Authentication | `requireAuth` on every new route |
| Role | Patient endpoints inherit the patient router; security routes act on the caller's own account only |
| Recent authentication | **Password change verifies the current password**, which is the strongest recent-auth proof the system supports today |
| Password hashing | Existing Argon2id (`authService.hashPassword`), same policy as registration |
| Policy | ≥8 chars, upper + lower + digit; new must differ from current |
| Session policy | The calling session survives; **every other session is revoked** (documented policy) |
| Ownership | Actor id comes from `req.session`/`req.user`, never the body. Revoking another user's session returns **404**, not 403 — existence is not disclosed |
| CSRF | `verifyCsrf` on `password/change`, `sessions/:id` (DELETE), `logout-all` |
| Rate limit | New `securityActionLimiter` — 15 / 15 min |
| Audit | `account.password_changed`, `account.session_revoked`, `account.all_sessions_revoked` |
| Response safety | No hash, token, secret or session id of another user is ever returned |
| SQL | Parameterised; `FOR UPDATE` on the user row during a password change |

MFA and email-change secrets do not exist yet, so there is nothing to protect or leak.

---

## F. Database changes

| Item | State |
|---|---|
| Existing schema reused | `users`, `sessions`, `patient_profiles` — password change, sessions and status all run on these |
| New schema required | avatar columns, emergency contact, preferences, email-change requests, MFA credentials + recovery codes, auth challenges |
| Prepared migration | `database/migrations/016_patient_account.sql` |
| Applied | **No** — awaiting approval, per repository policy |
| Validation | Executed inside `BEGIN … ROLLBACK`: 6 tables and 3 columns created cleanly, then confirmed absent (`patient_preferences exists: false`) |
| Compatibility | Additive only; one nullable column set on `patient_profiles`; existing rows untouched |
| Existing migrations | `001`–`015` unmodified |

---

## G. API inventory

| Method | Endpoint | New? | Purpose | Permission | Status | Runtime verified |
|---|---|---|---|---|---|---|
| GET | `/api/auth/security` | **New** | Safe security status | session | Implemented | ✅ live read-only call |
| POST | `/api/auth/password/change` | **New** | Change own password | session + CSRF | Implemented | DB suite written (skips without disposable DB) |
| GET | `/api/auth/sessions` | **New** | Own active sessions | session | Implemented | ✅ live read-only call |
| DELETE | `/api/auth/sessions/:id` | **New** | Revoke own session | session + CSRF | Implemented | DB suite |
| POST | `/api/auth/logout-all` | **New** | Revoke all own sessions | session + CSRF | Implemented | DB suite |
| GET | `/api/patient/medical-records/:type/:id` | existing | Record detail | session + patient | Now actually used | — |
| GET | `/api/patient/reports` | existing | Published Report 1 | session + patient | Now actually used | — |

No endpoint was created for avatar, emergency contact, preferences, email change or MFA,
because their storage does not exist. Creating routes that always fail would be worse than
an honest "unavailable".

---

## H. Remaining Patient integration

| Item | Before | Now |
|---|---|---|
| Medical record detail | Fixture lookup → real ids showed "not found" | `GET /medical-records/:type/:id`, mapped through `recordAdapters` |
| Deep links (`?visit=…`) | Validated against fixtures, so real ids were dropped | Id taken at face value; the API decides |
| Loading / 404 / error | Missing | Skeleton, "not available in your account" for 404, retryable error |
| Imaging detail | Fixture | Honest "not available in Medora yet" (no table) |
| Published reports | Fixture list | `GET /patient/reports` (approved + published only, enforced server-side) |
| Report body | Fixture `sections` | `content.sections` or `renderedText` mapped into `sections`; nothing generated when both are empty |
| Appointment details/timeline | Already API-backed via the detail response | Unchanged (no redundant second call) |
| Prescription / doctor fixtures in Medical Records | Imported | Removed |

---

## I. Unsupported features

| Feature | Why | Presentation |
|---|---|---|
| Avatar upload | Migration 016 + storage config | No camera badge; initials avatar |
| Emergency contact | Migration 016 | `Not recorded` + explanatory note |
| Notification preferences | Migration 016 + producers that honour them | Disabled switches + note |
| Email change | Migration 016 + email provider | Read-only + note |
| Two-factor auth | Migration 016 + encryption key + TOTP library | "Unavailable" badge |
| Language / time zone / date format | No i18n, no account preference store | Read-only values with the real policy stated |
| Messages, billing, vitals, imaging, documents, refills, favourites, ratings | No backend domain | Honest empty/unavailable states |

---

## J. Visual and responsive validation

- Profile and Settings keep their approved layout, cards, typography, radii and motion.
- New surfaces reuse the existing dialog shell (`ModalShell`), so focus trap, Escape,
  backdrop dismissal and scroll lock behave exactly like the appointment dialogs.
- Light and Dark Mode both verified; the security card uses the existing tokens.
- **Overflow sweep: 32 renders** (2 pages × 2 themes × 360/390/430/768/1024/1280/1440/1920)
  → **0 with horizontal overflow**.
- Screenshots: `docs/final-patient/` (profile, settings, edit mode, password dialog,
  sessions dialog, both themes, 1440 + 390).

---

## K. Validation results

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **0 errors** |
| `npx next lint` | **No ESLint warnings or errors** |
| `npx next build` | **Pass** — `/patient/profile` 12 kB, `/patient/settings` 8.41 kB |
| `npm run test:offline` (backend) | **52 / 52 pass** |
| `node --test tests/accountSecurity.test.js` | Skips without a disposable DB (by design) |
| Migration 016 | Executed in `BEGIN … ROLLBACK` → 6 tables + 3 columns, then verified absent |
| Live read-only calls | `getSecurityStatus`, `listSessions` against `medora_v1` returned correct real data |

**Not executed:** the DB-backed security suite (needs `MEDORA_RUN_DB_TESTS=1` +
`MEDORA_TEST_DB_NAME`), a real password change, a real email change, MFA, and any
authenticated browser session. Creating accounts in `medora_v1` was not authorised.

---

## L. Changed files

**New — backend**
```
Backend/services/accountSecurityService.js
Backend/controllers/accountSecurityController.js
Backend/tests/accountSecurity.test.js
database/migrations/016_patient_account.sql        (prepared, NOT applied)
```

**Modified — backend**
```
Backend/routes/authRoutes.js            5 security routes
Backend/middleware/rateLimiter.js       securityActionLimiter
Backend/utils/controllerHelpers.js      exposes req.session.id to services
```

**New — frontend**
```
src/lib/patient/AccountSecurityProvider.tsx
src/lib/patient/recordAdapters.ts
src/components/patient/security/PrivacySecurityCard.tsx
```

**Modified — frontend**
```
src/lib/api/patient.ts                                    accountSecurityApi + types
src/app/patient/layout.tsx                                AccountSecurityProvider
src/components/patient/profile/ProfileModule.tsx          shared security card
src/components/patient/settings/SettingsModule.tsx        shared card replaces static block
src/components/patient/medical-records/MedicalRecordsModule.tsx  API details, reports, deep links, dead imports
src/components/landing/CareFlowSection.tsx                pointer-driven 3D tilt
src/app/globals.css                                       .care-tilt 3D styles
```

---

## M. RAG isolation

No file under `midecalRag/` was opened or modified. No FastAPI, Qdrant, FastEmbed,
embedding, LLM, agent or `/api/reference` call was added. Migration `015` is untouched.
Every capability in this report works with the RAG service offline.

---

## N. Testing readiness

To make the blocked features operational, in order:

1. **Approve and apply migration 016** to a disposable database first, then to `medora_v1`.
2. **Avatar storage**: choose a storage location and a public-read rule for
   `patient_profiles.avatar_key`; add the upload endpoint (multipart, server-side decode,
   re-encode, strip metadata).
3. **Email provider**: configure SMTP/API credentials before enabling email change; until
   then `emailChange.available` stays `false`.
4. **MFA encryption**: provide `MEDORA_MFA_ENCRYPTION_KEY` (32-byte base64) and add a
   maintained TOTP library; enrolment must stay `confirmed_at IS NULL` until a valid code
   is verified.
5. **Notification preferences**: after 016, make each optional producer read
   `patient_preferences.notification_prefs`; security/account notifications stay mandatory.
6. **Run the DB suites** with `MEDORA_RUN_DB_TESTS=1` and a disposable database.

---

## O. 3D motion (landing)

Added at the user's request, in the **"Inside a visit"** section — the one place on the page
that already tells a product story, so the depth supports content instead of decorating it.

- The card tilts up to ~5° toward the pointer; the three stage cards sit on a raised Z plane
  (`translateZ(16px)`), so it reads as a physical object.
- Pointer-driven only: guarded by `(hover: hover) and (pointer: fine)`, so a phone can never
  get a card stuck at an angle.
- Fully disabled under `prefers-reduced-motion`, and the existing stage cycle still pauses
  when the section is off screen.
- Only `transform` animates — no layout work, no new dependency.
