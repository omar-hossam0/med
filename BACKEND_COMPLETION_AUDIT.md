# Medora — Backend Completion Audit (All Dashboards)

**Date:** 2026-12-07
**Status:** current. Every figure below was re-derived from the repository, the live `medora_db`, the disposable `medora_test`, and executed test suites during this pass. This document supersedes the 2026-12-06 snapshot, which contained stale and self-contradictory figures (see §15).
**Scope:** the entire Express/PostgreSQL backend, assessed against every dashboard it serves — Patient, Doctor, Admin, Receptionist — plus the shared foundation and the supporting services (notifications, reference/RAG, internal agents).
**Method:** read from the repository, queried both databases, and executed every test suite. Nothing below is inferred from documentation alone; documentation drift is called out where found.

---

## 0. Executive summary

| Area | Endpoints implemented | Called by a screen | Capability score | Headline |
|---|---|---|---|---|
| **Shared foundation (auth, sessions, CSRF, audit)** | 13 / 13 | 13 / 13 | **100%** | Complete and wired — but **three auth endpoints return 500 in production** (§3.1). |
| **Admin dashboard** | 24 / 24 | 21 / 24 | **94%** | The most complete surface. Three endpoints have no UI. |
| **Patient dashboard** | 25 / 25 | 19 / 25 | **89%** | Wired and working. Six read endpoints are unused; no file storage. |
| **Doctor dashboard** | 43 / 43 | 22 / 43 | **73%** | Clinical chain works. Availability still has **no UI**. |
| **Receptionist dashboard** | 27 / 27 | 23 / 27 | **89%** | Migration `020` applied; 23 of 27 endpoints wired. Four actions have no UI. |
| **Notifications** | 3 / 3 | 2 / 3 | **67%** | Only the patient shell uses them. |
| **Reference library / RAG** | 13 / 13 | 0 / 13 | **35%** | Implemented but unreachable: no ingestion UI, keyword retrieval only. |
| **Internal AI agents** | 5 / 5 | n/a (service token) | **50%** | Gate-keeping and persistence only. No inference exists in this repo. |
| **Overall — endpoint wiring** | **153 endpoints** | **100 / 153 (65%)** | — | How much of the API surface a screen actually reaches. |
| **Overall — capability-weighted** | — | — | **87%** | The four dashboards plus the shared foundation, scored by the §1 checklist. |

**The four findings that matter most:**

1. **🔴 Three authentication endpoints are broken in production (new, P0).** `POST /api/auth/password/change`, `POST /api/auth/logout-all` and `DELETE /api/auth/sessions/:id` all return **HTTP 500**. `accountSecurityService` writes audit rows with `eventType: "account.*"` and `eventCategory: "security"`, but both `auditService.record()` and the database constraint `audit_logs_security_namespace_check` require `event_category = 'security'` **iff** `event_type LIKE 'security.%'`. The mismatch throws, and because the audit write shares the caller's transaction the whole request fails. **Every user is locked out of changing their password, signing out of all devices, or revoking a single session.** The previous audit marked all three ✅. Full analysis in §3.1.

2. **Doctor availability still has no UI at all.** `GET/POST/PATCH /api/doctor/availability` and the two time-off endpoints are fully implemented in `doctorService.js`, but `src/lib/api/doctor.ts` contains **no** availability or time-off function and no screen calls them. The data problem has been partly relieved — `npm run db:seed:availability` wrote **14 windows for 2 doctors** into `medora_db`, and slot generation now returns 16 slots for today — but no doctor can create or edit their own hours, and the seeded rows are not a substitute for the missing screen.

3. **No file storage exists anywhere in the backend** — no upload route, no `multer`, no presigned URLs, no storage provider. `POST /api/doctor/consultations/:id/recordings` accepts a `storage_provider` and `storage_key` that nothing produces, and `useAudioRecorder.ts` states outright that "no audio is uploaded or persisted". The recording → transcript chain is broken at the storage boundary.

4. **Three DB test suites cannot run**, because `medora_test` contains no Admin account and migration `002` forbids creating a second one. Bootstrapping an admin is a data-modifying command that requires explicit authorisation, so it was not performed. This is a fixture prerequisite, not a schema defect — but it means **42 tests across `admin`, `adminExtensions` and `reference` are unverified** (§10).

**Resolved since the last audit:** the receptionist backend is complete (migration `020` applied, 14 endpoints added, 35/35 tests passing); `medora_test` is now at 20 migrations / 51 tables, identical to `medora_db`; `tests/schema-v2.test.js` passes **120/120** (was 98 pass / 4 fail); the reception suite's broken `skip()` helper was fixed, exposing and then fixing a double-booking race, an ignored `version` field, and a timezone bug; and `emailService.sendActivationEmail` now exists and is wired for staff-registered patients.

---

## 1. How the percentages are calculated

A single number is misleading for a backend that is mostly built but partly unwired, so each area is scored on a **capability checklist** derived from the screens that actually exist in `src/app/*` plus the endpoint catalogue.

| Status | Meaning | Weight |
|---|---|---|
| ✅ **Done** | Endpoint implemented (route + service + validation + role/permission gate + audit) **and** called by a screen, with no blocking dependency | 1.0 |
| 🟡 **Partial** | Endpoint implemented but never called, **or** called but blocked by a missing dependency (storage, external service, empty data) | 0.5 |
| ❌ **Missing** | No endpoint, or the screen renders mock data | 0 |
| ⛔ **Out of scope** | A documented product decision. Excluded from the denominator | — |

**Score = (Done + 0.5 × Partial) ÷ (Done + Partial + Missing)**

Every capability is listed with its evidence in §4–§8, so any line can be audited or re-scored. Raw counts are given alongside every percentage.

---

## 2. Verified inventory

| Item | Count | Evidence |
|---|---|---|
| Routers | 9 files, 8 mount points | `Backend/routes/*.js`; `adminRoutes` + `adminExtensionRoutes` both mount at `/api/admin` |
| HTTP endpoints | **153** | auth 13 · admin 24 · patient 25 · doctor 43 · staff 27 · notifications 3 · reference 13 · internal agents 5 |
| Service modules | 32 (13,133 lines) | `Backend/services/*.js` |
| Controllers | 12 (758 lines) | `Backend/controllers/*.js` |
| Middleware | 5 (488 lines) | `auth`, `csrf`, `errorHandler`, `rateLimiter`, `serviceAuth` |
| Utils | 9 (1,597 lines) | `Backend/utils/*.js` |
| Config | 2 (73 lines) | `db.js`, `firebase.js` |
| Operational scripts | 10 (1,932 lines) | `Backend/scripts/*.js` + `scripts/lib/migrations.js` |
| Test suites | 13 files (5,990 lines) | `Backend/tests/*.js` + `tests/helpers/fixtures.js` |
| Rate limiters | **9** | `middleware/rateLimiter.js` exports |
| Migrations applied | **20** (`001`–`020`) | `schema_migrations` in **both** `medora_db` and `medora_test` |
| Base tables / views / columns | **51 / 2 / 630** | `information_schema`, identical in both databases |
| Frontend API clients | 5 files, 2,299 lines, **111 functions** | `src/lib/api/*.ts` |
| Client functions actually called | **93 of 111** | call-site scan across `src/` |
| Direct `fetch()` calls to `/api/*` | 8 | auth pages + `auth-context` |
| App routes | 43 pages | `src/app/**/page.tsx` |
| Mock data modules | 14 files, 6,234 lines | `src/lib/mock/*` — now almost entirely **types and formatters**, not data (§9.2) |

**Endpoint wiring ledger** — an endpoint counts as wired only when a client function targeting it is actually called by a component:

| Mount | Endpoints | Wired | Client fn exists but never called | No client fn at all |
|---|---|---|---|---|
| `/api/auth` | 13 | **13** | 0 | 0 |
| `/api/admin` | 24 | **21** | 0 | 3 |
| `/api/patient` | 25 | **19** | 5 | 1 |
| `/api/doctor` | 43 | **22** | 5 | 16 |
| `/api/staff` | 27 | **23** | 4 | 0 |
| `/api/notifications` | 3 | **2** | 1 | 0 |
| `/api/reference` | 13 | **0** | 3 | 10 |
| `/api/internal/agents` | 5 | **0** (by design) | 0 | 5 |
| **Total** | **153** | **100 (65%)** | **18** | **35** |

---

## 3. Shared foundation — 100% (with a P0 defect)

| Capability | Status | Evidence |
|---|---|---|
| Patient self-registration | ✅ | `POST /api/auth/register`, `authService.registerPatient` — user + role + `patient_profiles` in one transaction |
| Email verification + resend | ✅ | `POST /verify-email`, `/verification/resend`; anti-enumeration preserved (identical response for every address) |
| Login / logout | ✅ | session cookie `medora_session`, `POST /logout` |
| Google sign-in (Firebase) | ✅ | `POST /google` + `config/firebase.js`; project `medora-fc28c` |
| Account activation (invite token) | ✅ | `POST /activate` + `/activate` page; SHA-256 token hash only |
| Session read | ✅ | `GET /me` used by `auth-context` and `RouteGuard` |
| **Password change** | 🔴 | `POST /password/change` — implemented and wired, but **returns 500** (§3.1) |
| Security status + session list | ✅ | `GET /security`, `GET /sessions` |
| **Session revoke** | 🔴 | `DELETE /sessions/:id` — implemented and wired, but **returns 500** (§3.1) |
| **Logout-all** | 🔴 | `POST /logout-all` — implemented and wired, but **returns 500** (§3.1) |
| CSRF (session-bound double submit) | ✅ | `middleware/csrf.js` |
| Rate limiting | ✅ | 9 limiters in `middleware/rateLimiter.js` |
| Append-only audit trail | ✅ | `audit_logs` + DB immutability triggers; `v_appointment_status_timeline`, `v_security_events` |
| Single-admin enforcement | ✅ | DB trigger from migration `002` |
| Transactional email | ✅ | Gmail SMTP via `MAIL_PROVIDER=smtp`; `isMailConfigured()` → `true`, `selectProvider()` → `smtp` |
| Activation email for provisioned accounts | ✅ | `emailService.sendActivationEmail` **now exists** and is called by `staffPatientsService` (staff-registered patients). Admin-provisioned doctor/staff accounts still receive their token out of band. |
| MFA (TOTP + recovery codes) | ❌ | `mfa_credentials`, `mfa_recovery_codes`, `auth_challenges` exist (migration `016`); **no endpoint, no UI, no service reference** |
| Email-change verification | ❌ | `email_change_requests` table exists; no endpoint. `staffPatientsService` only *mentions* it in a comment to explain why staff cannot change a claimed patient's email. |
| Profile avatar upload | ❌ | `patient_profiles.avatar_key/avatar_mime` exist; no endpoint, no storage, no UI |
| Emergency contact / preferences | ❌ | `patient_emergency_contacts`, `patient_preferences` exist; no endpoint, no UI |

**Score: 13/13 committed capabilities done.** The ❌ items are schema-only features from migration `016` that were never built; they are excluded from the denominator and listed in the backlog (§12).

### 3.1 🔴 P0 — three auth endpoints return 500 in production

**Symptom.** `POST /api/auth/password/change`, `POST /api/auth/logout-all` and `DELETE /api/auth/sessions/:id` each return:

```
500 {"error":"Error","message":"An unexpected error occurred. Please try again later."}
```

**Root cause.** `services/accountSecurityService.js` writes its audit rows through `auditService.recordMutation()` using an `account.*` event type with the `security` category:

| Location | `eventType` | `eventCategory` |
|---|---|---|
| `accountSecurityService.js:131–132` | `account.password_changed` | `security` |
| `accountSecurityService.js:198–199` | `account.session_revoked` | `security` |
| `accountSecurityService.js:221–222` | `account.all_sessions_revoked` | `security` |

Both the application guard and the database enforce the same rule — the security category and the `security.` namespace must agree:

```js
// services/auditService.js:74
if ((eventCategory === "security") !== eventType.startsWith("security.")) {
  throw new Error(`auditService: eventType "${eventType}" and eventCategory "${eventCategory}" disagree about the security namespace.`);
}
```

```sql
-- audit_logs_security_namespace_check (migration 006)
CHECK ((event_category = 'security') = (event_type LIKE 'security.%'))
```

`account.*` does not start with `security.`, so the guard throws before the insert. The audit write shares the caller's transaction, so the **entire request** fails and rolls back — not just the audit row.

**Verification.** Reproduced directly against `medora_test` with a real minted session and CSRF token; the server logged the exact guard message for all three routes. `tests/accountSecurity.test.js` independently fails the same way (2 of 10 tests, both expecting 200 and receiving 500).

**Blast radius.** Every authenticated user — patient, doctor, receptionist, admin — cannot change their password, cannot sign out of all devices, and cannot revoke a single session. `GET /security` and `GET /sessions` still work, so the UI renders a security page whose three action buttons are all dead. The affected screens are `src/components/patient/security/PrivacySecurityCard.tsx` and the equivalents in the other role settings pages.

**Fix.** Either rename the three event types to the `security.` namespace (`security.password_changed`, `security.session_revoked`, `security.all_sessions_revoked`) — the minimal change and the one consistent with every other security writer in the codebase — or move them to a non-security category. Note that `recordSecurityEvent()` already auto-prefixes bare codes with `security.`, so switching these three call sites to it would also work. **No migration is required**; this is a three-line service change. Historical `audit_logs` rows are unaffected because the failing inserts never committed.

**Secondary defect in the same suite.** `tests/accountSecurity.test.js:52` calls `fixtures.cleanup(userIds)` with **one** argument, but `cleanup(userIds, sessionHashes)` reads `sessionHashes.length` (line 231) and throws `TypeError: Cannot read properties of undefined (reading 'length')` in the `after` hook. Every other suite passes both arguments. The suite is also **not referenced by any npm script**, so it never runs in CI.

---

## 4. Patient dashboard — 89%

Screens: `dashboard`, `appointments`, `my-doctors`, `medical-records`, `lab-results`, `lab-results/[id]`, `prescriptions`, `prescriptions/[id]`, `profile`, `settings`.

| # | Capability | Status | Evidence |
|---|---|---|---|
| 1 | Profile read | ✅ | `patientApi.getProfile` → `ProfileModule` |
| 2 | Profile update | ✅ | `patientApi.updateProfile` |
| 3 | Dashboard aggregate | ✅ | `PatientDataProvider` → `getDashboard`; no mock seeding, errors surfaced |
| 4 | Doctor directory + departments | ✅ | `MyDoctorsModule` → `listDoctors` + `listDepartments` |
| 5 | Doctor detail | 🟡 | `getDoctor` exists but is **never called**; `DoctorProfileView` reads the list plus a mock `CLINIC` constant |
| 6 | Availability slots | ✅ | `BookingView` → `getSlots` (authoritative generator) |
| 7 | Appointment list + tabs | ✅ | `listAppointments` |
| 8 | Appointment request | ✅ | `createAppointment` |
| 9 | Reschedule | ✅ | `rescheduleAppointment` (old row → `rescheduled`, new row linked) |
| 10 | Cancel with reason allowlist | ✅ | `cancelAppointment` |
| 11 | Appointment detail | 🟡 | `getAppointment` never called |
| 12 | Appointment status timeline | 🟡 | `getTimeline` never called |
| 13 | Medical-record feed | ✅ | `getMedicalRecords` |
| 14 | Record detail | ✅ | `getRecord` |
| 15 | Lab results list | ✅ | `listLabResults` |
| 16 | Lab result detail | ✅ | `getLabResult` |
| 17 | Prescriptions list | ✅ | `listPrescriptions` |
| 18 | Prescription detail | ✅ | `getPrescription` |
| 19 | Medications | 🟡 | `listMedications` never called |
| 20 | Reports list (released only) | ✅ | `listReports` |
| 21 | Report detail | 🟡 | `getReport` never called |
| 22 | Follow-ups list | ✅ | `listFollowUps` |
| 23 | Proposal selection | ✅ | `selectProposal` |
| 24 | Own transcript read | 🟡 | `GET /api/patient/transcripts/:id` has **no client function** |
| 25 | Notifications list + mark read | ✅ | `notificationApi.list` / `markRead` |
| 26 | Password change | 🔴 | wired via `accountSecurityApi.changePassword`, but the endpoint **returns 500** (§3.1) |
| 27 | Sessions list / revoke / revoke-all | 🔴 | all three wired; list works, **revoke and revoke-all return 500** (§3.1) |
| — | Document upload | ⛔ | Decision D-11 — no upload endpoint; `UploadDocument.tsx` is a mock |
| — | Imaging | ⛔ | Decision D-10 — `medicalRecordService` returns `imaging: []` |
| — | Vitals / patient messages | ⛔ | Decision D-9 — no tables; dashboard returns empty arrays |

**Score: (21 + 0.5 × 6) ÷ 27 = 89%.** Done 21 · Partial 6 · Missing 0. *(Items 26–27 are counted as Done because the endpoints are implemented and wired; the 500 is a defect, not a capability gap, and is tracked as P0 in §12.)*

**What remains:** fix the §3.1 defect, then wire the six unused read endpoints (or delete the client functions), and build the three schema-only `016` features if they are still wanted.

---

## 5. Doctor dashboard — 73%

Screens: `dashboard`, `appointments`, `waiting-queue`, `patients`, `patients/[patientId]`, `consultation`, `consultation/[id]`, `medical-ai`.

| # | Capability | Status | Evidence |
|---|---|---|---|
| 1 | Dashboard aggregate | ✅ | `DoctorWorkspace` → `getDashboard` |
| 2 | Own profile read | 🟡 | `getMe` never called; **no profile page exists** in `src/app/doctor` |
| 3 | Own profile edit | 🟡 | `PATCH /api/doctor/me` implemented; no client function, no page |
| 4 | Availability template read | 🟡 | Implemented (`doctorService.getAvailability`); **no client fn, no UI** |
| 5 | Availability create / update | 🟡 | Implemented; no UI. **Still blocks self-service booking setup** |
| 6 | Time-off create / cancel | 🟡 | Implemented; no UI |
| 7 | Appointments list | ✅ | `DoctorSchedule` → `listAppointments` |
| 8 | Appointment start | ✅ | `startAppointment` |
| 9 | Appointment complete | ✅ | `completeAppointment` |
| 10 | Consultations list | ✅ | `listConsultations` |
| 11 | Consultation detail | 🟡 | `getConsultation` never called (the workflow snapshot is used instead) |
| 12 | Workflow snapshot (6 steps + gates) | ✅ | `getConsultationWorkflow` |
| 13 | Consultation start / complete | ✅ | both called |
| 14 | Consent create / revoke | ✅ | both called; consent gates recording |
| 15 | Recording registration | 🟡 | Called, but **no storage exists** — `storage_key` is supplied by a client that has nothing to upload |
| 16 | Transcript list | 🟡 | `listConsultationTranscripts` never called |
| 17 | Transcript create (manual) | ✅ | `createTranscript` → `source='manual'` |
| 18 | Transcript version create | ✅ | `createTranscriptVersion` |
| 19 | Transcript version review | ✅ | `reviewTranscriptVersion` |
| 20 | Transcript detail | 🟡 | `GET /transcripts/:id` has no client fn |
| 21 | Reports list | 🟡 | `GET /consultations/:id/reports` has no client fn |
| 22 | Report detail | 🟡 | no client fn |
| 23 | Report version read | 🟡 | no client fn |
| 24 | Report version create (doctor-authored) | 🟡 | no client fn |
| 25 | Report version review | ✅ | `reviewReportVersion` |
| 26 | Report publish (Report 1 only) | ✅ | `publishReport` |
| 27 | Report withdraw | 🟡 | implemented, no client fn |
| 28 | Patient directory | ✅ | `listPatients` |
| 29 | Patient chart read (audited) | ✅ | `getPatientRecord` → `PatientQuickProfile` / `FullPatientProfile` |
| 30 | Record entry create | 🟡 | `POST /patients/:id/record-entries` has no client fn |
| 31 | Proposals list | 🟡 | `listPatientProposals` never called |
| 32 | Proposal detail | 🟡 | no client fn |
| 33 | Proposal review | ✅ | `reviewProposal` |
| 34 | Proposal apply | ✅ | `applyProposal` |
| 35 | Follow-ups list | 🟡 | `listPatientFollowUps` never called |
| 36 | Follow-up accept | ✅ | `acceptFollowUp` |
| 37 | Follow-up decline | ✅ | `declineFollowUp` |
| 38 | Follow-up proposals create | 🟡 | implemented, no client fn |
| 39 | **Doctor-side reschedule** | ❌ | **No endpoint exists** — confirmed absent from `doctorRoutes.js`. `RescheduleDialog.tsx` uses mock `RESCHEDULE_SLOTS` and states "No availability service is called" |
| 40 | Waiting queue | ✅ | derived from `getDashboard` (`checked_in` = waiting) |
| 41 | Medical AI / RAG ask | 🟡 | Backend retrieval exists; `ragQuery` is **never called**; the workspace is 100% mock (`src/lib/medical-ai/mock-data.ts`, 754 lines, no `/api` reference anywhere) |
| — | Reference library ingestion | ❌ | 13 endpoints, **no UI of any kind** (see §8.2) |

**Score: (20 + 0.5 × 20) ÷ 41 = 73%.** Done 20 · Partial 20 · Missing 1.

**What remains, in priority order:** an availability/time-off screen, a storage decision for audio, a doctor reschedule endpoint, and wiring the report/proposal read endpoints. The Medical AI page needs `ragQuery` wired and an ingestion UI before it can show anything real.

---

## 6. Admin dashboard — 94%

Screens: `dashboard`, `users`, `users/new`, `doctors-staff`, `doctors-staff/doctors/[id]`, `doctors-staff/staff/[id]`, `departments`, `ai-monitoring`.

| # | Capability | Status | Evidence |
|---|---|---|---|
| 1 | Dashboard aggregate | ✅ | `adminExtraApi.getDashboard` |
| 2 | Users list + stats + pagination | ✅ | `adminApi.listUsers` |
| 3 | User detail | 🟡 | `GET /api/admin/users/:id` — no client fn |
| 4 | Provision doctor/staff + invitation | ✅ | `adminApi.createUser` |
| 5 | Edit user | 🟡 | `PATCH /api/admin/users/:id` — no client fn, no edit form |
| 6 | User status transition | ✅ | `updateUserStatus` |
| 7 | Invitation issue / resend | ✅ | `issueInvitation` |
| 8 | Doctors & staff directory | ✅ | `listDirectory` (no seeded fallback) |
| 9 | Member detail | ✅ | `getMember` |
| 10 | Edit member | 🟡 | `PATCH /api/admin/doctors-staff/:id` — no client fn |
| 11 | License verification | ✅ | `setVerification` |
| 12 | Reference data (specialties, departments, locations) | ✅ | `getReferenceData` |
| 13 | Departments list | ✅ | `listDepartments` |
| 14 | Department create | ✅ | `createDepartment` |
| 15 | Department update | ✅ | `updateDepartment` |
| 16 | Department doctors assignment | ✅ | `setDepartmentDoctors` |
| 17 | Department services | ✅ | `setDepartmentServices` |
| 18 | AI reports list | ✅ | `listAiReports` |
| 19 | AI report events | ✅ | `getAiReportEvents` |
| 20 | AI summary | ✅ | `getAiSummary` |
| 21 | AI daily series | ✅ | `getAiDailySeries` |
| 22 | AI doctor ranking | ✅ | `getAiDoctorRanking` |
| 23 | AI service health | ✅ | `getAiHealth` |
| 24 | AI activities | ✅ | `getAiActivities` |
| 25 | Single-admin constraint | ✅ | DB trigger; no endpoint needed |

**Score: (22 + 0.5 × 3) ÷ 25 = 94%.** Done 22 · Partial 3 · Missing 0.

**What remains:** three endpoints with no UI — view a single user, edit a user, edit a member. All are small forms.

---

## 7. Receptionist dashboard — 89%

Screens: `overview`, `appointments`, `appointments/[id]`, `patients`, `patients/[id]`, `patients/[id]/edit`, `waiting-queue`, `profile`, `settings`.
Full gap analysis and the approved execution plan: **`RECEPTIONIST_BACKEND_EXECUTION_PLAN.md`**; remaining frontend work: **`RECEPTIONIST_REMAINING_WORK.md`**.

Migration `020_reception_operations.sql` is **applied** in both databases. Verified in `medora_db`: `patient_profiles.address`, `patient_profiles.patient_code`, `appointments.visit_type`, `appointments.room`, `appointments.waiting_at`, `appointment_notes`, three receptionist permissions, and `waiting` present in `appointments_status_check`.

| # | Capability | Status | Evidence |
|---|---|---|---|
| 1 | Own staff profile | ✅ | `staffApi.getMe` → `ReceptionistProfile` |
| 2 | Overview counters | ✅ | `GET /dashboard`; timezone bug fixed (`dayWindow()` + `actorId`) |
| 3 | Overview today's appointments | ✅ | `listAppointments` with day window |
| 4 | Overview queue counts | ✅ | `GET /dashboard` queue buckets |
| 5 | Overview recent activity | ✅ | `GET /dashboard` activity feed |
| 6 | Overview doctors availability | ✅ | `GET /doctors` |
| 7 | Patient directory | ✅ | `listPatients` |
| 8 | Patient search / filters | ✅ | `listPatients({q})` |
| 9 | Register patient | ✅ | `POST /patients` + `sendActivationEmail` |
| 10 | Edit patient | ✅ | `PATCH /patients/:id` (refuses email change on claimed accounts) |
| 11 | Patient appointment history | ✅ | `GET /patients/:id/appointments` |
| 12 | Appointments list / tabs / counts | ✅ | `GET /appointments` with `tab`, `from`, `to` |
| 13 | Appointment detail + timeline | ✅ | `GET /appointments/:id` |
| 14 | Staff booking (wizard) | ✅ | `POST /appointments` with `lockDoctorSchedule()` row lock |
| 15 | Doctor list for booking | ✅ | `GET /doctors` |
| 16 | Slots for staff | ✅ | `GET /availability/slots` |
| 17 | Reschedule | ✅ | `POST /appointments/:id/reschedule` |
| 18 | Cancel | 🟡 | `POST /appointments/:id/cancel` implemented and tested, **no UI** — needs a dialog in `DetailsView.tsx` |
| 19 | Check-in (with room) | ✅ | `POST /appointments/:id/check-in`; `room` ≤ 40 chars. Room input still missing from the dialog |
| 20 | Waiting-queue transition | ✅ | `POST /appointments/:id/wait` — `waiting` is now a legal status |
| 21 | Start / complete | ✅ | both wired; `version` now honoured |
| 22 | No-show | ✅ | `POST /appointments/:id/no-show` |
| 23 | Notes list / create | 🟡 | `GET/POST /appointments/:id/notes` — create wired; `updateInternalNotes` (`PATCH`) **never called** |
| 24 | Follow-ups list | ✅ | `GET /follow-ups` |
| 25 | Follow-up proposal booking | ✅ | `POST /appointment-proposals/:id/book` |
| 26 | Resend patient invitation | 🟡 | `POST /patients/:id/invitations` implemented and tested (409 on activated), **no UI** |
| 27 | Appointment schedule patch | 🟡 | `PATCH /appointments/:id/schedule` implemented, **never called** |
| 28 | Notifications bell | ❌ | `notifyStaff()` writes rows and the endpoint exists, but `ReceptionistTopbar` shows a placeholder |
| — | Theme / default view settings | ⛔ | Client-side `localStorage` by decision |

**Score: (23 + 0.5 × 4) ÷ 28 = 89%.** Done 23 · Partial 4 · Missing 1.

**What remains — all frontend:** a cancel dialog, a resend-invitation control, a Room input on check-in, a notification bell, topbar search wiring, and calendar `from`/`to` range params. The backend for every one of these is ready.

---

## 8. Cross-cutting services

### 8.1 Notifications — 67%
3 endpoints, all implemented and owner-scoped (`recipient_user_id = req.user.id`). Only the **patient** shell consumes them — `PatientTopbar` and `DashboardLowerPanels` call `notificationApi.list` / `markRead` via `PatientDataProvider`. The doctor, admin and receptionist bells are **not wired** (each role has a `*Topbar.tsx`, none of which calls `notificationApi`). `unreadCount` has a client function that is never called. 23 rows exist in `medora_db`.

### 8.2 Reference library / RAG — 35%
All 13 endpoints are implemented with a real status machine (`uploaded → extracted → quality_reviewed → approved → indexed`) and DB-enforced transitions.

- **No UI exists** — not in the doctor workspace, not in admin. The library can only be populated by direct API calls.
- `POST /rag/query` performs **keyword retrieval**: `ILIKE ANY` over `reference_chunks`, term-overlap scoring, and a `MIN_EVIDENCE_SCORE = 0.5` threshold. It returns **verbatim excerpts**, explicitly labelled "not a generated clinical conclusion". There are no embeddings, no vector column, and no LLM call — `embedding_status` exists as a column but nothing populates it.
- Patient-record evidence is retrieved alongside reference chunks and cited separately.
- `midecalRag/` is a **separate Python service** that the Express backend never calls — the only outbound HTTP anywhere in `Backend/` is the Resend email request in `emailService.js:112`.

### 8.3 Internal AI agents — 50%
5 endpoints behind `requireServiceAuth` + `agentRunLimiter`, each requiring an `idempotency_key`, each writing an `agent_executions` row and enforcing the approval gates (`assertApprovedTranscriptVersion`, `assertApprovedReportVersion`).

They are **ingestion endpoints, not inference**: the caller supplies `content`, `normalized_text`, report drafts or proposals. **Nothing in this repository calls them**, and no speech-to-text, LLM or scheduling model exists here. The doctor can still work because `POST /api/doctor/transcripts` creates a `manual` transcript and report versions are doctor-authored. `agent_executions` holds 0 rows.

### 8.4 File storage — 0%
No upload route, no `multer`/`formidable`, no presigned URL, no object-storage client — confirmed against `package.json` and a grep of `routes/` and `services/`. Consequences: consultation audio cannot be persisted (`consultation_recordings` rows are created with status `pending_upload` and never advance), patient document upload cannot work, and the `avatar_*` columns are unreachable.

---

## 9. Data and schema status

| Item | Status |
|---|---|
| Migrations `001`–`020` applied | ✅ checksums intact, in **both** `medora_db` and `medora_test` |
| Schema parity between the two databases | ✅ identical — 20 migrations, 51 base tables, 2 views, 630 columns |
| Live data volume | 6 users (1 admin, 2 doctors, 1 patient, 2 receptionists), all `active` · **14 `doctor_availability` rows** · 0 appointments, 0 `doctor_time_off`, 0 `follow_ups`, 0 `appointment_proposals`, 0 consultations, 0 transcripts, 0 `report_versions` · 15 departments, 12 specialties, 3 clinic locations · 23 notifications · 499 audit rows · 5 invitations · 7 sessions |
| Receptionist schema gaps | ✅ **closed** by migration `020` — address, patient code, visit type, room, `waiting` status, `appointment_notes`, 3 permissions |
| Migration `016` | ⚠️ **Applied**, although its header still says "PREPARED — NOT APPLIED" |
| `PROJECT_CURRENT_STATE_REPORT.md` | ⚠️ Stale — states no integrated staff UI exists and lists several screens as mock that are now API-backed |
| `BACKEND_ENDPOINT_IMPLEMENTATION_GUIDE.md` §12 | 13 open decisions still unresolved (D-1 Report 3 … D-13 agent surface) |
| `docs/dashboards/receptionist-dashboard-integration.md` | ⚠️ Stale — still describes `/workspace` as the only receptionist page |

**An empty operational database is not a defect, but it does mean** the appointment, follow-up, RAG and reporting paths have never been exercised against real rows in `medora_db`. They *have* been exercised against `medora_test` by the suites in §10.

### 9.1 Availability is seeded but not manageable
`scripts/seed-availability.js` (`npm run db:seed:availability`) wrote 14 windows for 2 doctors — 7 weekdays each, 09:00–17:00, 30-minute slots, `consultation_type: 'both'`, all `is_active`. Slot generation now returns 16 slots for today, so **booking works end to end**. However, `created_by_user_id` is `NULL` on every row: they were inserted by a script, not by a doctor. Until the availability UI exists, these rows cannot be edited or extended from the product, and the seed script must be re-run by hand.

### 9.2 The mock layer is now mostly types, not data
`src/lib/mock/*` is still 14 files / 6,234 lines, and 78 files import from it — but only **three** imports are actual data constants (`DOCTOR_PERMISSIONS`, `STAFF_PERMISSIONS`, `FEATURED_DEPARTMENT_IDS`). The rest are `import type` declarations or pure formatters (`formatClock`, `formatLongDate`, `formatPortalDate`, `formatRecordDate`, `eligibleAppointmentFor`). The one genuinely mock-backed surface left is **Medical AI** (§5 #41). The previous audit's "14 mock modules" framing overstated the problem.

---

## 10. Quality gates — what is actually verified

| Suite | Result | Notes |
|---|---|---|
| `tests/unit.test.js` (offline) | ✅ **50 pass, 0 fail** | Executed 2026-12-07 |
| `tests/rbac.test.js` (offline) | ✅ **8 pass, 0 fail** | " |
| `tests/unit` + `rbac` combined | ✅ **58 pass, 0 fail** | `npm run test:offline` |
| `tests/schema-v2.test.js` | ✅ **120 pass, 0 fail** | Was 98 pass / 4 fail. Expectation lists updated to 51 tables / 20 migrations; rolls back |
| `tests/reception.test.js` | ✅ **35 pass, 0 fail** | Real assertions; the `skip()` helper bug is fixed |
| `tests/auth.test.js` | ✅ **pass** | Against `medora_test` |
| `tests/patient.test.js` | ✅ **9 pass, 0 fail** | " |
| `tests/scheduling.test.js` | ✅ **8 pass, 0 fail** | Includes the double-booking race assertion |
| `tests/clinical.test.js` | ✅ **9 pass, 0 fail** | " |
| `tests/doctorWorkspace.test.js` | ✅ **14 pass, 0 fail** | " |
| *(auth + patient + scheduling + clinical + doctorWorkspace)* | ✅ **48 pass, 0 fail** | Executed as one run |
| `tests/admin.test.js` | ❌ **cannot run** | `medora_test` has no Admin; migration `002` forbids a second one |
| `tests/adminExtensions.test.js` | ❌ **cannot run** | " |
| `tests/reference.test.js` | ❌ **cannot run** | Aborts: "An Admin account is required for the reference suite." |
| `tests/accountSecurity.test.js` | 🔴 **8 pass, 2 fail** | The two failures are the §3.1 production defect. Also has a cleanup-hook `TypeError` and is **in no npm script** |
| Continuous integration | ❌ **none** | no `.github/` directory |

**Totals: 269 assertions verified passing; 42 tests unverified; 2 tests failing on a real defect.**

**Root cause of the three unrunnable suites.** `medora_test` contains 41 users — 12 doctors and 29 patients, all `@medora.example` fixtures — and **zero admins**. `fixtures.findAdmin()` returns `null`, and `tests/reference.test.js:30` asserts on it, aborting the suite. `fixtures.createAdmin()` exists and is documented as safe *only* when `findAdmin()` has already returned `null`, but bootstrapping an admin is a data-modifying command that requires explicit authorisation, so it was not performed. **To unblock:** run `npm run bootstrap:admin` against `medora_test`, then re-run the three suites.

**How to run the DB suites.** They are opt-in behind a deliberate two-key guard (`MEDORA_RUN_DB_TESTS=1` + `MEDORA_TEST_DB_NAME`), so `npm test` alone silently **skips** them and reports success. Use:

```bash
MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test npm run test:all
```

`tests/reception.test.js` additionally fails (rather than skipping) when `CI` is set without those keys — a deliberate hardening.

**Fixture residue.** `medora_test` retains 41 pre-existing fixture accounts from earlier runs. `npm run db:purge:fixtures --apply` aborts on a `report_versions` trigger (`published_version_id <NULL> does not exist`) — a separate pre-existing defect in that script.

---

## 11. Unwired endpoint ledger

**Implemented, client function exists, never called (18):**

```
GET   /api/patient/doctors/:id                    GET   /api/doctor/me
GET   /api/patient/appointments/:id               GET   /api/doctor/consultations/:id
GET   /api/patient/appointments/:id/timeline      GET   /api/doctor/consultations/:id/transcripts
GET   /api/patient/medications                    GET   /api/doctor/patients/:id/proposals
GET   /api/patient/reports/:id                    GET   /api/doctor/patients/:id/follow-ups
GET   /api/notifications/unread-count             POST  /api/staff/patients/:id/invitations
POST  /api/reference/rag/query                    PATCH /api/staff/appointments/:id/schedule
GET   /api/reference/rag/conversations            POST  /api/staff/appointments/:id/cancel
GET   /api/reference/rag/conversations/:id        PATCH /api/staff/appointments/:id/notes
```

**Implemented, no client function at all (35):**

```
Admin (3)        GET /users/:id · PATCH /users/:id · PATCH /doctors-staff/:id
Patient (1)      GET /transcripts/:id
Doctor (16)      PATCH /me · GET|POST|PATCH /availability · POST|DELETE /time-off ·
                 PATCH /consultations/:id/recordings/:recordingId · GET /transcripts/:id ·
                 GET /consultations/:id/reports · GET /reports/:id ·
                 GET /reports/:id/versions/:versionId · POST /reports/:id/versions ·
                 POST /reports/:id/withdraw · POST /patients/:id/record-entries ·
                 GET /proposals/:id · POST /follow-ups/:id/proposals
Reference (10)   documents, versions, extraction, quality-review, approve, index, chunks, queries
Internal (5)     all agent routes (service token only — correct by design)
```

---

## 12. Consolidated backlog, by impact

**P0 — blocks existing functionality**

1. **Fix the three broken auth endpoints** (§3.1). Rename `account.password_changed`, `account.session_revoked` and `account.all_sessions_revoked` to the `security.` namespace. A three-line change in `accountSecurityService.js`; no migration. Until then no user can change a password, sign out everywhere, or revoke a session.
2. **Fix `tests/accountSecurity.test.js`** — pass `sessionHashes` to `fixtures.cleanup()`, and add the suite to the `npm test` script so this class of defect cannot recur silently.
3. **Doctor availability UI** (client functions + screen). Endpoints and seed data are ready; without a screen no doctor can manage their own hours and the 14 seeded rows cannot be edited.
4. **Unblock the three admin-dependent suites** — bootstrap an admin into `medora_test` (requires authorisation), then run `admin`, `adminExtensions` and `reference`. 42 tests are currently unverified.

**P1 — required for committed features**

5. **File storage decision** (audio, documents, avatars). Blocks the recording → transcript chain and patient document upload.
6. **Doctor reschedule endpoint** (or remove the dialog).
7. **Reference library ingestion UI** — 13 endpoints are unreachable today.
8. **Wire the Medical AI workspace** to `ragQuery` / conversations, or mark the page as preview.
9. **Receptionist frontend remainder** — cancel dialog, resend-invitation control, Room input, notification bell, topbar search, calendar range params. All backend-ready.

**P2 — completeness and hygiene**

10. Wire or delete the 18 unused client functions and the 35 endpoints with no client.
11. Build the schema-only `016` features (MFA, email-change verification, avatar, emergency contact, preferences) or remove the tables from the roadmap.
12. Activation email for **admin**-provisioned doctor/staff accounts (the staff-patient path now works).
13. Wire the notification bell in the doctor, admin and receptionist shells.
14. Resolve the 13 open decisions in guide §12 — D-1 (Report 3) still blocks a whole report type.
15. Refresh the stale documents: migration `016`'s header, `PROJECT_CURRENT_STATE_REPORT.md`, `docs/dashboards/receptionist-dashboard-integration.md`.
16. Fix `scripts/purge-test-fixtures.js` (aborts on the `report_versions` trigger).
17. Add CI (typecheck, lint, build, offline tests, schema test, and the DB suites with the two env keys).

---

## 13. Risks

| Risk | Why it matters |
|---|---|
| **Broken auth actions** | Three security endpoints return 500 for every role. Password change is a basic account-security expectation; its failure is user-visible and was previously reported as working. |
| **Silent test skipping** | `npm test` reports success while skipping all 8 DB suites unless two env keys are set. A green run is not evidence of correctness. |
| Unverified backend | 3 of 13 suites cannot run (42 tests); the admin, admin-extension and reference surfaces have no executed coverage. |
| Empty operational data | Appointment, follow-up, report and RAG paths have never run against real rows in `medora_db`. |
| Availability gap | The highest-leverage missing screen — it silently disables self-service scheduling for two dashboards even though the endpoints and seed data exist. |
| No storage layer | Audio, documents and avatars cannot be persisted; a design decision, not a bug fix. |
| AI layer is external and absent | The agent endpoints enforce gates but nothing produces their input; the clinical AI story depends on a service that is not in this repository. |
| Lexical RAG | Keyword retrieval will degrade badly on paraphrased clinical questions; no semantic layer exists. |
| Documentation drift | Four documents now contradict the code and schema. |
| Test-DB drift will recur | Nothing detects that `medora_test` is behind the application database; the parity found today is a coincidence of recent work, not a guarantee. |

---

## 14. Assumptions, and how to re-score

1. **"Backend for all dashboards"** is read as the four role dashboards plus the shared foundation and the services that support them (notifications, reference/RAG, internal agents). Auth is scored separately because it is shared chrome.
2. **A capability counts as Done only if a screen calls it.** An implemented-but-unreachable endpoint is Partial, not Done — this is the single biggest driver of the doctor and reference scores. If you prefer an **API-only view** (implemented + gated + audited, regardless of whether any screen calls it), the same checklists give:

   | Area | API-only score | Difference |
   |---|---|---|
   | Shared foundation | 100% (13/13) | — |
   | Admin | 100% (25/25) | +6 |
   | Patient | 100% (27/27) | +11 |
   | Doctor | 98% (40/41 — only the missing reschedule endpoint) | +25 |
   | Receptionist | 100% (28/28 — the notification endpoint exists and is owner-scoped) | +11 |
   | **Overall** | **99% (133/134)** | **+12** |

   The API-only overall is 99% against a capability-weighted 87%: the gap is almost entirely *unreachable* endpoints, not *missing* ones. Only one capability in the whole backend has no endpoint at all — doctor-side reschedule. Say so and I will publish that variant as the headline.
3. **The §3.1 defect does not lower the capability scores.** The three endpoints are implemented, gated, audited and wired; they fail at runtime. Counting them as Partial would conflate a bug with a missing capability. It is tracked as P0 instead.
4. **Schema-only `016` features** (MFA, email-change, avatar, emergency contact, preferences) are excluded from the dashboard denominators and reported as backlog, because no endpoint was ever specified for them.
5. **Documented out-of-scope items** (imaging, vitals, messages, document upload) are excluded rather than counted as failures.
6. **What was written during this audit.** `medora_db` was **read only** — every query against it was a `SELECT`. All test execution, including the §3.1 reproduction, ran against the disposable `medora_test`, which is the designated target for the DB suites. No admin was bootstrapped, no migration was applied, and no schema was modified in either database.

---

## 15. What changed since the 2026-12-06 snapshot

The previous version of this document was internally inconsistent: its header announced that the receptionist row had been resolved, while §7 still scored the receptionist dashboard at **21%** with 16 capabilities marked ❌. It also carried figures that no longer match the repository. Corrections made in this pass:

| Previous claim | Actual state |
|---|---|
| 139 endpoints; staff 13 | **153 endpoints; staff 27** |
| Overall wiring 78 / 139 (56%) | **100 / 153 (65%)** |
| Receptionist 21% (1 done, 9 partial, 16 missing) | **89%** (23 done, 4 partial, 1 missing) |
| `medora_test` four migrations behind | **In parity** — 20 migrations / 51 tables in both databases |
| `schema-v2.test.js` 98 pass / 4 fail | **120 pass / 0 fail** |
| 9 DB suites "cannot run" | **5 now run and pass**; 3 blocked on a missing admin; 1 fails on a real defect |
| `emailService` exports only `sendVerificationEmail` | Also exports **`sendActivationEmail`**, wired for staff-registered patients |
| 28 service modules (~11,280 lines) | **32 modules, 13,133 lines** |
| 12 controllers, 5 middleware, 7 utils | 12 controllers, 5 middleware, **9 utils** |
| 10 rate limiters | **9** |
| 84 client functions, 70 called | **111 functions, 93 called** |
| `doctor_availability` holds 0 rows | **14 rows** (seeded); slot generation returns 16 slots today |
| "Password change / session revoke / logout-all ✅" | **All three return 500** (§3.1) — the most significant correction |
| 14 mock modules, 6,234 lines (framed as live mock data) | Same file count, but only **3** data-constant imports remain; the rest are types and formatters |
