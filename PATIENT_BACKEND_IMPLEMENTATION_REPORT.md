# MEDORA — Patient Backend Implementation Report

**Date:** 30 November 2026
**Scope:** Patient module only — `Backend/` (+ the Sign Up request payload)
**Environment inspected:** `medora_v1` on `localhost:5432` (reachable; 45 tables, 2 views,
15 applied migrations)
**Companion document:** `docs/PATIENT_API_HANDOFF.md` (canonical API contract)

---

## A. Executive Summary

### What already existed

The Patient module was **not** a greenfield. Before this task the repository already contained:

- all 25 `/api/patient/*` routes and the 3 `/api/notifications/*` routes, mounted in
  `server.js` under `requireAuth` + `requireRole("patient")`;
- a controller layer (`patientController`) delegating to six services;
- `schedulingService` (slot generation, booking, reschedule, cancel, staff transitions),
  `patientService` (profile, directory, dashboard), `patientClinicalService` (records, labs,
  prescriptions, medications), `clinicalReviewService` (reports, transcripts),
  `followUpService` (recommendations, proposals);
- patient-safe serializers, an audit service, a notification service, RBAC with the three patient
  permissions seeded (`appointments.create`, `appointments.view_own`, `reports.view_own`);
- 15 applied migrations and 52 passing offline tests.

So the work was **completion and correction**, not construction.

### What was incomplete or wrong (8 defects, all now fixed)

| # | Defect | Consequence before the fix |
|---|---|---|
| 1 | `staffConfirm` never re-validated the interval | A doctor going on leave after a request, or a conflicting appointment, could still be confirmed — overlapping confirmed bookings were possible |
| 2 | Dashboard "next appointment" searched a **descending** slice | It showed the *furthest* future appointment, not the nearest |
| 3 | `listPatientAppointments` read every row then paged in JS | Unbounded read; `limit`/`offset` did not reach SQL |
| 4 | Every appointment status was flattened to `Upcoming` | A pending request was indistinguishable from a confirmed booking in the response |
| 5 | A lab order with no result was serialised as `status: "Normal"` | Fabricated a clinical finding — an ordered test looked like a normal result |
| 6 | `createAppointment` required a client-supplied `specialty_id` | A patient could store an appointment under the wrong specialty; the value was never checked against the doctor |
| 7 | Follow-up proposals were never notified | A patient had no signal that proposals existed; staff had no signal that one was selected |
| 8 | Registration dropped `date_of_birth` / `phone` / `gender` | The Sign Up form collected them; the schema stored them; the endpoint discarded them |

Plus one alignment fix: `listPatientReports` returned published reports without proving the
published version was still doctor-approved.

### What was preserved

Every existing route path, HTTP method, response envelope, error code, RBAC gate, CSRF rule,
rate limiter, transaction boundary, audit event, status vocabulary and clinical approval rule.
No table, column, migration or permission was added or changed. Doctor, staff and admin behaviour
is untouched except that staff confirmation is now stricter (it can reject a stale request).

---

## B. Initial Inventory

Status legend: **OK** = worked and needed no change · **Fixed** = existed but was wrong ·
**Completed** = existed but missed required behaviour.

| Endpoint | State | Controller | Service | DB dependencies | Issue found |
|---|---|---|---|---|---|
| `POST /api/auth/register` | Completed | `authController.register` | `authService.registerPatient` | `users`, `user_roles`, `roles`, `patient_profiles` | Optional demographics rejected/dropped |
| `POST /api/auth/login` | OK | `authController.login` | `authService.authenticateUser` | `users`, `sessions` | — |
| `GET /api/auth/me` | OK | `authController.me` | `authService` | `sessions` | — |
| `POST /api/auth/logout` | OK | `authController.logout` | `authService` | `sessions` | — |
| `GET /api/patient/profile` | OK | `getProfile` | `patientService.getProfile` | `patient_profiles`, `users` | — |
| `PATCH /api/patient/profile` | OK | `updateProfile` | `patientService.updateProfile` | `patient_profiles` | Allowlist correct; audit written |
| `GET /api/patient/dashboard` | Fixed | `getDashboard` | `patientService.getDashboard` | appointments, consultations, reports, medications, test_*, notifications, follow_ups, proposals | Wrong "next appointment"; counters capped; no notifications/follow-up sections |
| `GET /api/patient/doctors` | OK | `listDoctors` | `patientService.listDoctors` | `users`, `user_roles`, `doctor_profiles`, `specialties`, `departments`, `clinic_locations`, `doctor_availability` | — |
| `GET /api/patient/doctors/:id` | OK | `getDoctor` | same | same | — |
| `GET /api/patient/departments` | OK | `listDepartments` | `patientService.listDepartments` | `departments` | — |
| `GET /api/patient/availability/slots` | OK | `getSlots` | `schedulingService.generateSlots` | `doctor_availability`, `doctor_time_off`, `appointments`, `appointment_proposals` | — |
| `POST /api/patient/appointments` | Fixed | `createAppointment` | `schedulingService.createAppointment` | `appointments`, `care_relationships`, `notifications`, `audit_logs` | Required client `specialty_id`; no location default |
| `GET /api/patient/appointments` | Fixed | `listAppointments` | `schedulingService.listPatientAppointments` | `appointments` | Unbounded read + JS paging |
| `GET /api/patient/appointments/:id` | OK | `getAppointment` | `getPatientAppointment` | `appointments`, `v_appointment_status_timeline` | — |
| `GET /api/patient/appointments/:id/timeline` | OK | `getAppointmentTimeline` | `getAppointmentTimeline` | view | — |
| `POST /api/patient/appointments/:id/reschedule` | OK | `rescheduleAppointment` | `rescheduleAppointment` | `appointments`, `audit_logs` | — |
| `POST /api/patient/appointments/:id/cancel` | OK | `cancelAppointment` | `cancelAppointment` | `appointments`, `audit_logs` | — |
| `GET /api/patient/medical-records` | OK | `getMedicalRecordFeed` | `patientClinicalService` | `consultations`, `patient_medications`, `test_orders`, `test_results`, `medical_reports` | Lab entries inherited defect 5 |
| `GET /api/patient/medical-records/:type/:id` | OK | `getRecordDetail` | same | same | Allowlist present, no SQL injection |
| `GET /api/patient/lab-results` | Fixed | `listLabResults` | same | `test_orders`, `test_results` | Pending orders reported as "Normal"; counts had no pending bucket |
| `GET /api/patient/lab-results/:id` | Fixed | `getLabResult` | same | same + `medical_reports` | Attached an unrelated published report |
| `GET /api/patient/prescriptions` | OK | `listPrescriptions` | same | `patient_medications` | — |
| `GET /api/patient/prescriptions/:id` | OK | `getPrescription` | same | same | — |
| `GET /api/patient/medications` | OK | `getMedications` | same | same | — |
| `GET /api/patient/reports` | Fixed | `listReports` | `clinicalReviewService.listPatientReports` | `medical_reports`, `report_versions` | Did not require an approved published version |
| `GET /api/patient/reports/:id` | OK | `getReport` | `getPatientReport` | same | Correct publication + approval filter |
| `GET /api/patient/transcripts/:id` | OK | `getTranscript` | `getPatientTranscript` | `transcripts`, `transcript_versions` | Requires approved transcript + approved version |
| `GET /api/patient/follow-ups` | OK | `listFollowUps` | `followUpService.listPatientFollowUps` | `follow_ups`, `appointment_proposals` | — |
| `POST /api/patient/appointment-proposals/:id/select` | Completed | `selectProposal` | `followUpService.selectProposal` | `appointment_proposals` | No staff notification |
| `GET /api/notifications` | OK | `notificationController.list` | `notificationService` | `notifications` | — |
| `GET /api/notifications/unread-count` | OK | `unreadCount` | same | same | — |
| `PATCH /api/notifications/:id/read` | OK | `markRead` | same | same | — |

Cross-role dependencies verified (not patient-callable):
`POST /api/staff/appointments/:id/confirm` (**Fixed** — see §C.1),
`…/check-in`, `…/start`, `…/complete`, `…/no-show`, `PATCH …/schedule`,
`POST /api/staff/appointment-proposals/:id/book` (**OK** — already re-checks the slot, prevents
duplicates through the `selected` state and the unique `booked_appointment_id` index).

---

## C. Implementation Changes

### C.1 Staff confirmation now re-validates the interval

**Previous behaviour.** `staffConfirm` locked the appointment row, then transitioned it. The
docstring claimed "every booking re-validates the slot inside the transaction", but only
`createAppointment`, `reschedule`, `staffSchedule` and `bookProposal` actually did.

**Gap.** Between a patient's request and a receptionist's confirmation the doctor may have been
deactivated, added time off, or been given another appointment. Confirming blindly could produce an
overlapping confirmed booking.

**Implemented.** Two new primitives in `schedulingService`:

- `blockingIntervals()` — the single source of truth for "what occupies this doctor's time":
  time off + appointments not in `cancelled | no_show | rescheduled` + proposals in
  `proposed | selected`. Slot generation now uses it too, so generation and confirmation can never
  disagree.
- `assertNoSchedulingConflict()` — validates the doctor is still `active` + `verified`, then
  rejects any overlap. It deliberately does **not** apply the one-hour lead time (staff may confirm
  an appointment starting shortly) and does **not** require the interval to sit inside a current
  availability window (availability may legitimately change after an agreement was made).

`staffConfirm` calls it after `lockAppointment` and before `applyTransition`.

**Affected files:** `services/schedulingService.js`.
**Result:** a stale or conflicting confirmation returns `409 slot_taken` or
`409 dependency_conflict`; the appointment stays in its previous state.

### C.2 Dashboard aggregation corrected

**Previous behaviour.** 6 parallel queries, then JS filtering over a 20-row DESC slice.

**Gaps.** (a) `upcoming.find(row => start >= now)` over DESC order returned the *furthest* future
appointment as "next". (b) `dashboardStats` used `medicalRecords.length` and `labResults.length`,
both capped at 5. (c) "Upcoming Appointments" counted pending requests. (d) No notification or
follow-up data existed at all.

**Implemented.**
- A dedicated `ORDER BY … ASC LIMIT 1` query for `nextAppointment`, with `status` and
  `pendingConfirmation` added to the object.
- One `DASHBOARD_COUNTS_SQL` statement with nine explicitly filtered `count(*)` sub-selects.
- New `notifications { unreadCount, recent[] }` from the real `notifications` table (it previously
  reported `unreadMessageCount: 0`, which was about messages, not notifications).
- New `followUps { count, pendingProposals, items[] }`.
- New `counts {}` block so the client can distinguish pending requests from confirmed bookings.
- `dashboardStats.appointments` now counts **confirmed** upcoming only
  (`confirmed | checked_in | in_progress`); pending requests are exposed separately.

**Affected files:** `services/patientService.js`.
**Result:** every counter is defined by an explicit status filter; a new patient gets honest zeros.

### C.3 Patient appointment list moved into SQL

**Previous behaviour.** `SELECT` all of the patient's appointments, filter by `tab` in JS, slice.
`limit`/`offset` never reached the database.

**Implemented.** `PATIENT_TABS` maps the tab names to status arrays; the same predicate is used by
a `count(*)` and by the paged `SELECT … LIMIT $4 OFFSET $5`. The `pagination` object is now derived
from the real total.

**Affected files:** `services/schedulingService.js`.

### C.4 Appointment status is no longer flattened

**Previous behaviour.** `serializeAppointment` mapped six different DB statuses onto `"Upcoming"`.
`rawStatus` existed, but the primary `status` field hid the workflow.

**Implemented (additive — `status` is unchanged for existing tab logic):**

- `statusLabel` — `Awaiting confirmation | Confirmed | Checked in | In progress | Completed |
  Cancelled | Did not attend | Rescheduled`.
- `pendingConfirmation` — true only for `requested | pending_confirmation`.
- `confirmed` — true for `confirmed | checked_in | in_progress | completed`.

**Affected files:** `utils/patientSerializers.js`.

### C.5 A pending lab order is no longer "Normal"

**Previous behaviour.** `serializeLabResult` computed `abnormal ? "Abnormal" : "Normal"`. An order
with zero final analytes therefore rendered as a **normal result**.

**Implemented.** `status: "Pending"` and `resultState: "ordered"` when no final analyte exists;
`reportedAt: null`. The medical-record feed entry for labs uses the same rule ("Awaiting result").
`listLabResults` gained a `pending` count and accepts `?status=Pending`.

**Affected files:** `utils/clinicalSerializers.js`, `services/patientClinicalService.js`.

### C.6 Appointment specialty and location derived from the doctor

**Previous behaviour.** `specialty_id` was a required client field, stored verbatim.

**Gap.** A patient could book Dr. A (Cardiology) with `specialty_id` = Neurology. The row would
then be wrong for every downstream report and dashboard join.

**Implemented.** The specialty comes from `doctor_profiles.specialty_id`; a supplied
`specialty_id` must match or the request is rejected with `400`. `clinic_location_id` defaults to
`doctor_profiles.primary_location_id`. `doctorContext` now selects both columns.

**Affected files:** `services/schedulingService.js`.

### C.7 Follow-up notifications

**Previous behaviour.** `createProposals` inserted proposals silently; `selectProposal` changed
state silently. A patient had to poll `/follow-ups` to discover a proposal, and the front desk had
no idea a slot had been chosen.

**Implemented.** Proposal creation notifies the patient (`related_entity_type = 'follow_up'`);
selection notifies every active receptionist (`related_entity_type = 'appointment_proposal'`).
`notifyStaff` gained an optional `entityType` (default `"appointment"`, so existing callers are
unchanged).

**Affected files:** `services/followUpService.js`, `services/schedulingService.js`.

### C.8 Registration accepts the demographics it already collects

**Previous behaviour.** `POST /api/auth/register` read only `full_name`, `email`, `password` and
inserted an empty `patient_profiles` row. The Sign Up form collects phone, date of birth and gender
and simply dropped them.

**Implemented.** Optional `date_of_birth`, `phone`, `gender` are validated with the existing
`Validator`, normalised (`other → non_binary`, `undisclosed → prefer_not_to_say`) and written into
the same transaction as the user, the role assignment and the profile row.
`profile_completed_at` is set when all three are present. The response gains
`user.profile { date_of_birth, phone, gender, completed }` (additive).
`SignUpPage` now sends the values it already has.

**Affected files:** `services/authService.js`, `controllers/authController.js`,
`src/components/auth/SignUpPage.tsx`.
**Not changed:** role assignment stays server-side; unknown body keys are still ignored, so the
existing "role escalation is rejected" test still passes.

### C.9 Report list requires an approved published version

`listPatientReports` filtered on `publication_state='published'` only, while `getPatientReport`
also required `rv.review_decision='approved'`. The list could therefore advertise a report whose
detail endpoint refused it. The list now joins `report_versions` and applies the same predicate.

**Affected files:** `services/clinicalReviewService.js`.

---

## D. Endpoint Completion Matrix

`RV` = runtime verification in this pass (see §I). `—` = not exercised against the database.

| Method | Endpoint | Previous state | Changes | State | RV |
|---|---|---|---|---|---|
| POST | `/api/auth/register` | existed, dropped demographics | optional demographics + transactional profile write | Completed | code + rolled-back INSERT probe |
| POST | `/api/auth/login` | existing | none | Retained | offline tests |
| GET | `/api/auth/me` | existing | none | Retained | offline tests |
| POST | `/api/auth/logout` | existing | none | Retained | offline tests |
| GET | `/api/patient/profile` | existing | none | Retained | **read-only live call OK** |
| PATCH | `/api/patient/profile` | existing | none | Retained | — |
| GET | `/api/patient/dashboard` | wrong next appointment, capped counters | rewritten aggregation | Corrected | **read-only live call OK** |
| GET | `/api/patient/doctors` | existing | none | Retained | **read-only live call OK** |
| GET | `/api/patient/doctors/:id` | existing | none | Retained | **read-only live call OK** |
| GET | `/api/patient/departments` | existing | none | Retained | **read-only live call OK** |
| GET | `/api/patient/availability/slots` | existing | shares `blockingIntervals` | Retained | **read-only live call OK** |
| POST | `/api/patient/appointments` | client-supplied specialty | derived specialty + location default | Corrected | code + rolled-back INSERT probe |
| GET | `/api/patient/appointments` | JS paging | SQL filtering + paging | Corrected | **read-only live call OK** |
| GET | `/api/patient/appointments/:id` | existing | richer status fields | Retained | — |
| GET | `/api/patient/appointments/:id/timeline` | existing | none | Retained | — |
| POST | `/api/patient/appointments/:id/reschedule` | existing | none | Retained | — |
| POST | `/api/patient/appointments/:id/cancel` | existing | none | Retained | — |
| GET | `/api/patient/medical-records` | existing | pending-lab label | Corrected | **read-only live call OK** |
| GET | `/api/patient/medical-records/:type/:id` | existing | none | Retained | — |
| GET | `/api/patient/lab-results` | pending → "Normal" | `Pending` + `resultState` + count | Corrected | **read-only live call OK** |
| GET | `/api/patient/lab-results/:id` | unrelated report link | same-consultation link | Corrected | — |
| GET | `/api/patient/prescriptions` | existing | none | Retained | **read-only live call OK** |
| GET | `/api/patient/prescriptions/:id` | existing | none | Retained | — |
| GET | `/api/patient/medications` | existing | none | Retained | **read-only live call OK** |
| GET | `/api/patient/reports` | no approval check | approved-version join | Corrected | **read-only live call OK** |
| GET | `/api/patient/reports/:id` | existing | none | Retained | — |
| GET | `/api/patient/transcripts/:id` | existing | none (policy unchanged) | Retained | — |
| GET | `/api/patient/follow-ups` | existing | none | Retained | **read-only live call OK** |
| POST | `/api/patient/appointment-proposals/:id/select` | no staff signal | notifies staff | Completed | — |
| GET | `/api/notifications` | existing | none | Retained | — |
| GET | `/api/notifications/unread-count` | existing | none | Retained | — |
| PATCH | `/api/notifications/:id/read` | existing | none | Retained | — |
| POST | `/api/staff/appointments/:id/confirm` | no interval re-check | `assertNoSchedulingConflict` | Corrected | **live call: 4/4 guard cases correct** |
| POST | `/api/staff/appointment-proposals/:id/book` | existing | none | Retained | — |
| POST | `/api/doctor/follow-ups/:id/proposals` | no patient signal | notifies patient | Completed | — |

---

## E. Patient Workflow Mapping

| # | Stage | Backend path |
|---|---|---|
| 1 | Registration | `POST /api/auth/register` → `users` + `user_roles(patient)` + `patient_profiles` in one transaction |
| 2 | Authentication | `POST /api/auth/login` (Argon2id, session cookie, CSRF cookie, rate limited) |
| 3 | Profile | `GET/PATCH /api/patient/profile`, allowlist of 3 fields |
| 4 | Doctor discovery | `GET /api/patient/doctors` (active + verified only), `/doctors/:id`, `/departments` |
| 5 | Availability | `GET /api/patient/availability/slots` — windows − time off − blocking appointments − live proposals − 1 h lead time |
| 6 | Appointment request | `POST /api/patient/appointments` → `status='requested'`, re-validated in transaction, receptionists notified |
| 7 | Confirmation | `POST /api/staff/appointments/:id/confirm` → interval re-checked, `confirmed`, consultation created, patient notified |
| 8 | Rescheduling | `POST …/:id/reschedule` → original kept as `rescheduled`, replacement linked via `rescheduled_from_appointment_id` |
| 9 | Cancellation | `POST …/:id/cancel` → `cancelled` + reason/timestamp, interval released |
| 10 | Consultation visibility | appointment `statusLabel` / `rawStatus`; completed visits surface in medical records |
| 11 | Medical records | `GET /api/patient/medical-records` (+ `/:type/:id`) |
| 12 | Laboratory results | `GET /api/patient/lab-results` (+ `/:id`); preliminary and superseded excluded; pending ≠ normal |
| 13 | Medications | `GET /api/patient/medications` |
| 14 | Prescriptions | `GET /api/patient/prescriptions` (+ `/:id`), derived from `patient_medications` |
| 15 | Published reports | `GET /api/patient/reports` (+ `/:id`), Report 1 + approved + published only |
| 16 | Follow-ups | `GET /api/patient/follow-ups` (recommendations and proposals kept distinct) |
| 17 | Proposal selection | `POST /api/patient/appointment-proposals/:id/select` → `selected` (not a booking) |
| 18 | Follow-up booking | `POST /api/staff/appointment-proposals/:id/book` → `confirmed` appointment, follow-up `scheduled` |
| 19 | Notifications | `GET /api/notifications`, `/unread-count`, `PATCH /:id/read` |
| 20 | Dashboard | `GET /api/patient/dashboard` — 10 parallel queries, 9 filtered counters |

Every stage works with the RAG service offline; nothing in the path calls FastAPI, Qdrant or an LLM.

---

## F. Permission Matrix (as implemented)

| Layer | Mechanism | Where |
|---|---|---|
| Authentication | `requireAuth` — `medora_session` cookie or Bearer, session hash lookup | `middleware/auth.js` |
| Role | `router.use(requireRole("patient"))` on the whole patient router | `routes/patientRoutes.js:12` |
| Permission | `appointments.view_own` on `GET /appointments`; `appointments.create` on `POST /appointments`; `reports.view_own` on `GET /reports` | same file |
| CSRF | `verifyCsrf` on every patient mutation (`PATCH /profile`, all `POST`) | `middleware/csrf.js` |
| Rate limit | `clinicalReadLimiter` / `clinicalMutationLimiter` | `middleware/rateLimiter.js` |
| Ownership | `patient_user_id = req.user.id` in the SQL itself; `actorId` never comes from the body | every service |
| Cross-role | staff confirmation needs `receptionist|staff` **and** `appointments.manage`; doctor endpoints need care access | `routes/staffRoutes.js`, `accessService` |

Ownership is enforced inside queries or with an explicit `!== actorId → 404` check — never by
filtering after retrieval, and never by trusting a client-supplied id.

Seeded patient permissions (verified in `role_permissions`):
`appointments.create`, `appointments.view_own`, `reports.view_own`. No new permission was created.

Unauthorized resources return **404**, not 403, so the existence of another patient's record is
not disclosed.

---

## G. Database Findings

| Item | Finding |
|---|---|
| Connectivity | `medora_v1` reachable on `localhost:5432` (read-only inspection used) |
| `schema_migrations` | 15 rows, versions `001`–`015`, all applied 2026-10-31 → 2026-11-29 |
| Tables | 45 + 2 views (`v_appointment_status_timeline`, `v_security_events`) |
| Live data | 4 users, 1 patient profile, 0 appointments, 0 consultations, 0 reports, 0 follow-ups, 4 notifications, **0 `doctor_availability` rows** |
| Constraints confirmed | `appointments_status_check` (9 values), `appointment_proposals_status_check` (6), `follow_ups_status_check` (7), `medical_reports_publication_state_check` (3), `patient_profiles_gender_check` (4 values) |
| Concurrency guards found | `uq_appointment_proposals_live_slot` (partial unique on doctor + start for live proposals), `appointment_proposals_booked_appointment_id_key`, `appointments.version`, `SELECT … FOR UPDATE` on every transition |
| Indexes relevant to the patient paths | `idx_appointments_patient_status_start`, `idx_notifications_recipient_status`, `idx_appointment_proposals_patient_status`, `idx_test_orders_patient_status` |
| Transaction behaviour | `withTransaction` wraps registration, profile update, appointment create/reschedule/cancel, confirm, reschedule chain, proposal select/book |
| Inconsistencies found | (1) `schema-v2.test.js` still expects 14 migrations — migration `015` (RAG) is out of scope; (2) `doctor_availability` is empty, so no doctor is currently bookable |
| New migration required? | **No.** Every change fits the existing schema. |

---

## H. RAG Isolation Statement

- **RAG files inspected:** none were opened or modified. `midecalRag/` was not entered.
  `services/referenceService.js`, `routes/referenceRoutes.js` and migration
  `015_rag_conversations.sql` were left untouched.
- No new RAG dependency was introduced: no patient endpoint calls `/api/reference`, FastAPI,
  Qdrant, FastEmbed or any LLM.
- No Express↔FastAPI integration was added.
- No RAG ingestion is triggered by any patient mutation.
- No AI model integration was added; Agent 1/2/3 were not implemented or modified.
- Patient account creation, appointments, clinical records, reports, follow-ups, notifications and
  the dashboard all work with the RAG service stopped.

**Unavoidable existing dependency:** none found. `internalAgentRoutes` exists but is service-token
only and is not on any patient path.

---

## I. Validation Performed

| Command | Result |
|---|---|
| `node --check` on all 9 modified backend files | **pass** |
| Module load of the 10 patient modules/routers | **pass** — all require cleanly |
| `npm run test:offline` (`unit` + `rbac`) | **52 / 52 pass**, 10 suites |
| `node tests/schema-v2.test.js` | **98 / 100 pass** — the 2 failures are the known pre-existing migration-count assertion (expects 14, database has 15 because of RAG migration `015`). Not caused by this work, not fixed here (RAG is out of scope) |
| Read-only live calls against `medora_v1` | `getProfile`, `getDashboard`, `listPatientAppointments` (with and without `tab`), `listDoctors`, `getDoctor`, `listDepartments`, `getSlots`, `getMedicalRecordFeed`, `listLabResults`, `listPrescriptions`, `getMedications`, `listPatientReports`, `listPatientFollowUps` — **all returned clean payloads** |
| Conflict guard, live | free interval → ok; reversed range → `400`; inactive doctor → `409 dependency_conflict`; unknown doctor → `404` — **4/4 correct** |
| Serializer unit checks | 9 appointment statuses → correct bucket + label + booleans; lab with 0 analytes → `Pending`/`ordered`; lab with 1 analyte → `Normal`/`resulted` |
| INSERT shape validation (`scripts/probe-patient-writes.js`) | `patient_profiles`, `appointments`, `notifications` inserts executed inside `SAVEPOINT`s and **rolled back**; `appointments` count after rollback = 0 |

**Not executed, deliberately:**

- `npm run test:db` and `npm test` — they write fixtures into the developer's active database.
  Explicit permission was not given.
- No HTTP-level session test (no known patient password; would require a login round-trip against
  the live database).
- No end-to-end write workflow (create → confirm → reschedule → cancel) against `medora_v1`,
  because `doctor_availability` is empty and writing is not authorised in this pass.

---

## J. Remaining Blockers and Unresolved Decisions

1. **No doctor availability rows exist.** `doctor_availability` is empty in `medora_v1`, so every
   doctor returns `slots: []` and no appointment can be requested. This is data, not code — the
   testing stage needs availability seeded through the existing doctor/admin endpoints.
2. **Transcript disclosure policy is unresolved.** `GET /api/patient/transcripts/:id` returns
   doctor-approved transcripts only. Whether patients should see transcripts at all has not been
   decided; the rule was preserved, not invented.
3. **Report 3** purpose, recipient and storage remain undefined. It is never exposed.
4. **`schema-v2.test.js` inventory is stale** (expects 14 migrations). Fixing it means touching the
   RAG migration inventory, which this task forbids.
5. **`medical_reports.status` vs `publication_state`.** Both exist; publication is the patient gate.
   A report could be `status='approved'` while `publication_state='unpublished'` — correctly hidden.
   No action needed, but worth a note for future reporting work.
6. **Frontend patient pages still use mock data.** `src/lib/api/patient.ts` does not exist yet;
   wiring it is the next stage (`docs/PATIENT_API_HANDOFF.md` is written for that purpose).
7. **Rescheduling a `checked_in` appointment** is permitted by the current state model. No policy
   decision has been taken to forbid it; left as-is rather than inventing a rule.
8. **Pending requests reserve their interval.** A `requested` appointment blocks availability.
   That is the existing policy and was preserved.

---

## K. Testing-Stage Readiness

**Ready to test end-to-end**

Registration (with and without demographics) · login/session/logout · profile read + allowlisted
update · doctor and department discovery · slot generation · appointment request · staff
confirmation (including the new conflict rejection) · appointment list/detail/timeline ·
reschedule · cancel · medical record feed · lab results (including pending vs resulted) ·
prescriptions and medications · report publication visibility · follow-up recommendation →
proposal → selection → staff booking · notifications · dashboard aggregation.

**Synthetic data required**

| Data | Created through |
|---|---|
| Patient account | `POST /api/auth/register` (the only public write) |
| Doctor + staff accounts | existing admin provisioning (`/api/admin/users`, invitations) |
| Doctor profile verified + specialty | admin doctors & staff surface |
| `doctor_availability` windows | existing doctor availability endpoints (needed before any slot exists) |
| `doctor_time_off` | existing doctor availability surface |
| Consultation + transcript + report versions | doctor workspace / internal agent worker-result endpoints (service token) |
| `test_orders` / `test_results` | internal worker-result path |
| `follow_ups` + `appointment_proposals` | `POST /api/doctor/follow-ups/:id/proposals` |
| `patient_medications` | doctor record-update path |

**Accounts needed:** 1 patient, 1 verified doctor with availability, 1 receptionist, 1 admin.

**Environment prerequisites**

- PostgreSQL with all 15 migrations applied; `doctor_availability` seeded.
- `Backend/.env` populated (`DB_*`); `MEDORA_RUN_DB_TESTS=1` + `MEDORA_TEST_DB_NAME` for the
  DB-backed suite so it targets a disposable database, never `medora_v1`.
- Backend on `:5000`; RAG service **not** required.

**Commands**

```
cd Backend
npm run test:offline     # 52 tests, no database
npm run test:db          # requires a disposable database
npm run test:schema      # 98/100 — 2 known migration-count failures
```

---

## Appendix — Changed files

| File | Reason | Module |
|---|---|---|
| `Backend/services/schedulingService.js` | `blockingIntervals`, `assertNoSchedulingConflict`, confirmation re-check, SQL paging, derived specialty/location, `notifyStaff` entityType | scheduling (shared) |
| `Backend/services/patientService.js` | dashboard aggregation rewrite (next appointment, counters, notifications, follow-ups) | patient dashboard |
| `Backend/services/patientClinicalService.js` | pending lab status, pending counts, same-consultation report link | clinical portal |
| `Backend/services/clinicalReviewService.js` | report list requires approved published version | reports |
| `Backend/services/followUpService.js` | patient + staff notifications for proposals | follow-ups |
| `Backend/services/authService.js` | optional demographics on registration, transactional profile write | auth |
| `Backend/controllers/authController.js` | pass the new optional fields | auth |
| `Backend/utils/patientSerializers.js` | `statusLabel`, `pendingConfirmation`, `confirmed` | serialization |
| `Backend/utils/clinicalSerializers.js` | lab `Pending` / `resultState` | serialization |
| `src/components/auth/SignUpPage.tsx` | send the demographics the form already collects | auth UI (3-line payload change) |
| `docs/FRONTEND_API_HANDOFF.md` | patient summary aligned + pointer to the canonical doc | documentation |
| `docs/PATIENT_API_HANDOFF.md` | **new** — canonical patient contract | documentation |
| `Backend/scripts/probe-patient-writes.js` | **new** — rolled-back INSERT shape probe (dev utility) | tooling |

**Shared-dependency note.** `schedulingService` is used by doctor and staff routes as well. The
only behavioural change on those paths is that `staffConfirm` can now reject a stale request, and
`blockingIntervals` is a refactor of SQL that already ran there. Doctor and staff response shapes
are unchanged.

**Working tree.** Pre-existing unrelated modifications (the frontend bug-fix pass and
`PROJECT_CURRENT_STATE_REPORT.md`) were left untouched. Nothing was committed, staged, reset or
discarded.
