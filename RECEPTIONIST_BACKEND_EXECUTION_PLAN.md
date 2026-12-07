# Medora — Receptionist Dashboard Backend: Execution Plan

**Status:** proposed, awaiting approval to begin Phase 1
**Date:** 2026-12-06
**Scope owner:** backend + receptionist frontend integration
**Repository:** `C:/Graduation Project/med`

---

## 1. Purpose and approved scope

This plan takes the Receptionist workspace from **100% synthetic preview data** to a **fully database-backed operational dashboard**: every number, row, filter, wizard and action reads from and writes to PostgreSQL through authenticated, authorised, audited endpoints.

Four decisions were taken before writing this plan:

| # | Decision | Consequence |
|---|---|---|
| 1 | **Approve migration `020`** for the missing columns/tables | The approved UI keeps every field it shows today. Requires `medora.dbml`, the schema test and the data dictionary to be updated in the same change. |
| 2 | **Receptionist registration creates an invite-based account** | `users.status = 'pending_activation'`, no password, one-time activation link emailed through the existing `user_invitations` + Gmail SMTP path. The patient sets their own password on `/activate`. |
| 3 | **Backend + frontend wiring** | Endpoints, services, migration, tests **and** replacement of `src/lib/receptionist/*-preview-data.ts` with real API calls. No JSX/layout redesign. |
| 4 | **Opt-in seed script, not run automatically** | A script creates doctor availability and demo appointments on request. It is never executed against `medora_db` without explicit authorisation. |

**Explicitly out of scope:** clinical data of any kind (diagnoses, medications, transcripts, reports, lab results), Report 3, Agent 1/2/3 changes, OCR/RAG, doctor or admin surfaces, and any redesign of the approved receptionist UI.

---

## 2. Verified baseline

Everything below was read from the repository and the live database on 2026-12-06. Nothing here is inferred from documentation alone.

### 2.1 Frontend — the dashboard is entirely synthetic

| Item | Verified state |
|---|---|
| Routes | `src/app/receptionist/`: `overview`, `appointments`, `appointments/[id]`, `patients`, `patients/[id]`, `patients/[id]/edit`, `waiting-queue`, `profile`, `settings` |
| Components | `src/components/receptionist/` — 14 files, ~4,400 lines |
| Data sources | `src/lib/receptionist/appointments-preview-data.ts` (175), `overview-preview-data.ts` (99), `patients-preview-data.ts` (178). All three are marked *"SYNTHETIC preview data … never written to PostgreSQL"* |
| Real API usage | **One call only**: `ReceptionistProfile.tsx` → `staffApi.getMe()` |
| API client | `src/lib/api/staff.ts` — 29 lines, exposes `getMe` and nothing else |
| Shell | `RouteGuard allow={["receptionist"]}`; topbar bell exists but renders *"No notifications yet … once they are wired up"* |
| Booking wizard | `confirm()` is `window.setTimeout(..., 550)` — no request is sent |
| Register wizard | `confirm()` pushes into the in-memory `RECEPTIONIST_PATIENTS` array |
| Edit dialog | Updates parent React state only |
| Self-documented trap | `overview-preview-data.ts` warns that `checkedIn` / `waiting` / `inConsultation` / `completed` **overlap in the design preview** and that the real API *"must define them as mutually exclusive buckets or the dashboard will double-count"* |

### 2.2 Backend — a real but partial `/api/staff` surface exists

`Backend/routes/staffRoutes.js` mounts 13 routes. Gate for all of them:

```js
const staff = [requireAuth, requireRole("receptionist", "staff"), requirePermission("appointments.manage")];
const staffOrDoctor = [requireAuth, requireRole("receptionist", "staff", "doctor")];
const mutate = [clinicalMutationLimiter, verifyCsrf];
```

| Implemented today | Service |
|---|---|
| `GET /me`, `GET /dashboard`, `GET /patients/:id` | `staffService.js` (99 lines) |
| `GET /appointments`, `GET /appointments/:id` | `schedulingService.js` (1,026 lines) |
| `PATCH /appointments/:id/schedule`, `PATCH /appointments/:id/notes` | `schedulingService.js` |
| `POST /appointments/:id/confirm`, `/check-in`, `/start`, `/complete`, `/no-show` | `schedulingService.js` |
| `POST /appointment-proposals/:id/book` | `followUpService.js` |

**Missing entirely:** patient directory, patient registration, patient edit, patient appointment history, staff-created booking, staff reschedule, staff cancel, waiting-queue transition, notes list/create, doctor directory for staff, slots for staff, follow-up list for staff, overview activity, doctors-availability panel, tab counts.

### 2.3 Database — schema is rich, scheduling data is empty

Verified against the live `medora_db` (PostgreSQL 18.6):

- **19 migrations applied** (`001`–`019`), **50 base tables**, 2 read-model views.
- `appointments.status` CHECK allows exactly 9 values: `requested, pending_confirmation, confirmed, checked_in, in_progress, completed, cancelled, no_show, rescheduled`. **There is no `waiting` state.**
- `appointments` has **no `visit_type`** and **no `room`** column. `consultation_type` is `in_person | online` — a different concept from the UI's *General Checkup / Consultation / Follow-up*.
- Notes are a **single** `internal_notes TEXT` column; the UI shows a multi-author, timestamped note list.
- `patient_profiles` has **no address** and **no patient display code**. (`avatar_*` columns from `016` are present; `016` is applied despite its "PREPARED — NOT APPLIED" header comment.)
- `follow_ups` requires **both** `consultation_id` and `source_report_version_id` (NOT NULL), so follow-up rows can only originate from the real doctor → Agent 1 → approval chain.
- **Data volume:** 0 appointments, 0 `doctor_availability`, 0 `follow_ups`, 0 `appointment_proposals`. 2 doctors, 1 patient, 2 receptionists, 1 admin. 3 clinic locations, 12 specialties. 467 audit rows.
- Role `receptionist` holds exactly **one** permission: `appointments.manage`.

### 2.4 Test baseline — one suite is already failing

`npm run test:schema` currently reports **98 passed, 4 failed**:

```
physical base table count — expected 43, got 50
table inventory — unexpected: auth_challenges, email_change_requests,
  email_verification_tokens, mfa_credentials, mfa_recovery_codes,
  patient_emergency_contacts, patient_preferences
applied migration count — expected 15, got 19
migration versions — expected 001..015, got 001..019
```

These are stale expectations from before migrations `016`–`019`. This plan fixes them as part of Phase 1 rather than leaving a red suite behind.

`Backend/tests/unit.test.js` asserts the **exact staff route inventory** (`/me`, `/dashboard`, `/appointments`, `/appointments/:id/schedule`, `/confirm`, `/check-in`, `/start`, `/complete`, `/no-show`, `/notes`, `/appointment-proposals/:id/book`) and the serializer behaviour that `internalNotes` is absent from patient payloads. New routes must be added there, not break it.

### 2.5 Conventions that must be preserved

| Convention | Source |
|---|---|
| **snake_case in → camelCase out** | `BACKEND_ENDPOINT_IMPLEMENTATION_GUIDE.md` §2.5; `utils/serializers.js` |
| Controllers are thin; services never touch `res` | `utils/controllerHelpers.js` `handler()` |
| Every appointment transition writes `appointment.status_changed` to `audit_logs` in the same transaction | Migration 006 + `applyTransition()` |
| Audit `event_type` must match `^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$`; `event_category` ∈ `{appointment, security, clinical_access, approval, provisioning, configuration, system}` | `auditService.js` + migration 006 CHECKs |
| Only `appointment.status_changed` rows may carry `to_status` | `audit_logs_appointment_transition_check` |
| Optimistic concurrency via `appointments.version`; `409 version_conflict` on mismatch | `applyTransition()` |
| Slot re-validation inside the transaction; `23505` → `409 slot_taken` | `assertSlotFree()`, `blockingIntervals()` |
| Never edit applied migrations `001`–`019`; the runner enforces SHA-256 checksums | `scripts/lib/migrations.js` |
| Parameterised SQL only; no client-supplied table/column names | Guide §3.12 |
| Staff never receive clinical content | Guide §3.3, §8 |

---

## 3. Gap analysis

| UI requirement | Current state | Action |
|---|---|---|
| Patient list, search (name/phone/ID), gender + status filters | No endpoint | **New** `GET /api/staff/patients` |
| Patient display ID `P-10284` | Derived `PT-XXXXXX` from UUID in two places | **New column** `patient_profiles.patient_code` |
| Patient address | No column | **New column** `patient_profiles.address` |
| Register patient at the front desk | Patients self-register only | **New** `POST /api/staff/patients` (invite-based) |
| Edit patient information | No endpoint | **New** `PATCH /api/staff/patients/:id` |
| Patient appointment history (4 filters) | No endpoint | **New** `GET /api/staff/patients/:id/appointments` |
| Visit type (General Checkup / Consultation / Follow-up) | No column | **New column** `appointments.visit_type` |
| Room | No column | **New column** `appointments.room` |
| "Waiting" queue state | Not a legal status | **Extend** status CHECK with `waiting` + `waiting_at` |
| Multi-author notes with timestamps | One `internal_notes` text field | **New table** `appointment_notes` (append-only) |
| Booking wizard (patient → doctor → slot → confirm) | Simulated with `setTimeout` | **New** `POST /api/staff/appointments` + `GET /api/staff/doctors` + `GET /api/staff/availability/slots` |
| Reschedule dialog | Simulated | **New** `POST /api/staff/appointments/:id/reschedule` |
| Cancel | No staff path | **New** `POST /api/staff/appointments/:id/cancel` |
| Tab counts (All / Today / Upcoming / Follow-ups / Pending / Queue) | Computed from the mock array | **Extend** `GET /api/staff/appointments` with SQL `counts` |
| Overview: 4 stats, today's list, queue, activity, doctors availability | Mock constants | **Rewrite** `GET /api/staff/dashboard` as one aggregate payload |
| Follow-ups tab with 5 stages | No staff read path | **New** `GET /api/staff/follow-ups` |
| Topbar bell | Placeholder text | Wire to existing `/api/notifications` |
| Settings: theme + default view | `localStorage` | **Stays client-side.** No backend endpoint is invented for it. |

### Defects found in existing staff code (fixed in this plan)

1. **`getDashboard()` uses `date_trunc('day', now())`** — "today" resolves in the *database session* timezone, not the clinic's. `doctorDashboardService.js` already solves this with a `dayWindow(today, timeZone)` helper; staff must do the same.
2. **`getDashboard()` returns raw snake_case keys** (`today_total`, `awaiting_confirmation`) — a violation of the camelCase contract. Nothing consumes it yet, so it is safe to fix.
3. **`listStaffAppointments()` fetches every matching row, then pages in JavaScript** (`page(rows, { limit, offset })`) — an unbounded read. Filtering and paging must move into SQL.
4. **`getDashboard()` counters are not mutually exclusive** (`checked_in` and `in_progress` are counted globally, not per day) — the exact double-counting the preview file warns about.
5. **`doctorDashboardService.js` computes "waiting" as `status === 'checked_in'`** — this must include the new `waiting` status or the doctor overview silently under-counts.

---

## 4. Target design

```
HTTP  →  routes/staffRoutes.js        gate: requireAuth + requireRole + requirePermission + CSRF
      →  controllers/staffController.js   handler(serviceFn, status)   — no SQL
      →  services/staff*.js               all SQL, transactions, audit, notifications
      →  utils/serializers.js             snake_case rows → camelCase UI shapes
```

Rules for every new endpoint:

1. Re-check role, permission **and** record scope server-side. The frontend is never an authorisation boundary.
2. Mutations run inside `withTransaction()`; the audit row commits or rolls back with the change.
3. Validate with the existing `Validator` (`utils/validators.js`); reject unknown body fields by using an explicit allowlist.
4. Never return clinical columns. Add an automated test asserting their absence from every staff payload.
5. Return the existing error envelope (`{ error, message, code, errors }`) with stable codes: `validation_error`, `not_found`, `version_conflict`, `slot_taken`, `invalid_appointment_transition`, `proposal_expired`, `dependency_conflict`.

---

## 5. Data model — migration `020_reception_operations.sql`

Additive only. **No applied migration is edited.** The runner wraps the file and its `schema_migrations` row in one transaction; do not add `BEGIN`/`COMMIT`.

### 5.1 `patient_profiles`

```sql
ALTER TABLE patient_profiles
    ADD COLUMN address      VARCHAR(255) NULL,
    ADD COLUMN patient_code VARCHAR(20)  NULL;

CREATE SEQUENCE patient_code_seq START WITH 10285 INCREMENT BY 1;

ALTER TABLE patient_profiles
    ALTER COLUMN patient_code
        SET DEFAULT ('P-' || lpad(nextval('patient_code_seq')::text, 5, '0'));
```

- `address` maps 1:1 to the UI's single Address field (e.g. "Cairo, Egypt"). A structured `address_line1 / city / country_code` split would force a UI change and is deliberately deferred.
- Backfill existing rows in `created_at` order, then `setval('patient_code_seq', max)` so the sequence cannot collide, then `SET NOT NULL` and add `uq_patient_profiles_patient_code UNIQUE`.
- Add a small `BEFORE UPDATE` trigger making `patient_code` **immutable** — identity is never re-issued, matching the UI's "Read-only" Patient ID field.

### 5.2 `appointments`

```sql
ALTER TABLE appointments
    ADD COLUMN visit_type  VARCHAR(20) NULL DEFAULT 'consultation',
    ADD COLUMN room        VARCHAR(40) NULL,
    ADD COLUMN waiting_at  TIMESTAMPTZ NULL;

ALTER TABLE appointments
    ADD CONSTRAINT appointments_visit_type_check
        CHECK (visit_type IN ('general_checkup', 'consultation', 'follow_up'));
```

Status extension — **three** constraints must change, not one:

```sql
ALTER TABLE appointments
    DROP CONSTRAINT appointments_status_check,
    ADD  CONSTRAINT appointments_status_check CHECK (status IN (
        'requested','pending_confirmation','confirmed','checked_in','waiting',
        'in_progress','completed','cancelled','no_show','rescheduled')) NOT VALID;

-- 'waiting' implies a real, confirmed slot — extend both status-aware checks.
ALTER TABLE appointments
    DROP CONSTRAINT appointments_confirmed_slot_check,
    ADD  CONSTRAINT appointments_confirmed_slot_check CHECK (
        status NOT IN ('confirmed','checked_in','waiting','in_progress','completed')
        OR (scheduled_start_at IS NOT NULL AND scheduled_end_at IS NOT NULL)) NOT VALID;

ALTER TABLE appointments
    DROP CONSTRAINT appointments_confirmed_at_check,
    ADD  CONSTRAINT appointments_confirmed_at_check CHECK (
        status NOT IN ('confirmed','checked_in','waiting','in_progress','completed')
        OR confirmed_at IS NOT NULL) NOT VALID;

ALTER TABLE appointments VALIDATE CONSTRAINT appointments_status_check;
ALTER TABLE appointments VALIDATE CONSTRAINT appointments_confirmed_slot_check;
ALTER TABLE appointments VALIDATE CONSTRAINT appointments_confirmed_at_check;
```

`NOT VALID` + `VALIDATE` matters: **other developers run separate database instances that may already hold appointments.** Validating separately avoids a long `ACCESS EXCLUSIVE` lock and fails loudly instead of silently corrupting.

`visit_type` keeps `DEFAULT 'consultation'` so the existing patient booking flow (`createAppointment`) keeps working without sending the field.

### 5.3 `appointment_notes`

```sql
CREATE TABLE appointment_notes (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_id UUID NOT NULL REFERENCES appointments (id) ON DELETE RESTRICT,
    author_user_id UUID NOT NULL REFERENCES users (id)        ON DELETE RESTRICT,
    body           TEXT NOT NULL,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),

    CONSTRAINT appointment_notes_body_check
        CHECK (char_length(btrim(body)) BETWEEN 3 AND 2000)
);

CREATE INDEX idx_appointment_notes_appointment
    ON appointment_notes (appointment_id, created_at DESC);
```

Append-only, mirroring the `audit_logs` immutability trigger from migration 006: a `BEFORE UPDATE OR DELETE` trigger that raises. Notes are operational front-desk records; they are never clinical documentation and never edited.

`appointments.internal_notes` is **kept untouched** — the existing `PATCH /notes` endpoint and the unit test that asserts `internalNotes` stay valid. The new table backs the UI's note list.

### 5.4 Permissions

`permissions` / `role_permissions` are seeded in migration `001`, which is applied and must not be edited. The new codes are therefore seeded here:

```sql
INSERT INTO permissions (code, description) VALUES
    ('patients.view_directory',       'List and search patient administrative records'),
    ('patients.register',             'Register a patient at the front desk'),
    ('patients.update_demographics',  'Edit patient administrative details')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
  FROM roles r JOIN permissions p
    ON p.code IN ('patients.view_directory','patients.register','patients.update_demographics')
 WHERE r.name = 'receptionist'
ON CONFLICT DO NOTHING;
```

Appointment operations keep `appointments.manage` — no new appointment permissions, to avoid permission sprawl (guide §12 D-5).

### 5.5 Documentation and test updates that ship with `020`

| Artefact | Change |
|---|---|
| `database/medora.dbml` | Add `patient_profiles.address`, `patient_profiles.patient_code`, `appointments.visit_type`, `appointments.room`, `appointments.waiting_at`, the `appointment_notes` table and its two FKs |
| `database/SCHEMA_DATA_DICTIONARY.md` | Document the new columns, the `waiting` status, and the append-only rule |
| `Backend/tests/schema-v2.test.js` | Table count 50 → **51**; migration list → `001..020`; add `appointment_notes` to `EXPECTED_TABLES`; **fix the 4 pre-existing failures**; add workflow assertions (see §15) |
| `README.md` | Endpoint table |

### 5.6 What `020` must not do

No `DROP TABLE`, no column renames, no data deletion, no change to any constraint other than the three status CHECKs listed above, and no seed of demo data (that is the opt-in script in §14).

---

## 6. Endpoint catalogue

Gate shorthand: **R** = `requireAuth + requireRole("receptionist","staff")`; **M** = `clinicalMutationLimiter + verifyCsrf`.

### 6.1 Overview and profile

| Method | Path | Gate | Status | Notes |
|---|---|---|---|---|
| `GET` | `/api/staff/me` | R + `appointments.manage` | exists | Unchanged |
| `GET` | `/api/staff/dashboard` | R + `appointments.manage` | **rewrite** | Single aggregate for the whole Overview page, mirroring `GET /api/doctor/dashboard` |

`GET /dashboard` response (camelCase, one round trip so every panel is computed at the same instant):

```jsonc
{
  "success": true,
  "dashboard": {
    "todayTotal": 0, "pendingRequests": 0, "checkedIn": 0, "waiting": 0,
    "inConsultation": 0, "completedToday": 0, "noShowsToday": 0, "cancelledToday": 0
  },
  "todayAppointments": [ /* today's rows, ordered by start */ ],
  "queue": { "checkedIn": 0, "waiting": 0, "inConsultation": 0, "completed": 0 },
  "recentActivity": [ { "id", "kind", "text", "meta", "occurredAt" } ],
  "doctors": [ { "id", "name", "specialty", "photoUrl", "status" } ]
}
```

- Day window computed in the **clinic timezone** (`clinic_locations.timezone`, default `Africa/Cairo`) using the `dayWindow()` pattern.
- `recentActivity` reads `audit_logs` where `event_type LIKE 'appointment.%'`, ordered by `occurred_at DESC`, limit 10. Only fields we write are exposed — never `before_state` / `after_state` / `metadata` blobs.
- `doctors[].status` is derived, never stored: `in_progress` appointment right now → `"in_consultation"`, otherwise `"available"`.
- `photoUrl` is `null` — no doctor photo column exists. The UI falls back to initials rather than inventing a path.

### 6.2 Patients

| Method | Path | Gate | Status |
|---|---|---|---|
| `GET` | `/api/staff/patients` | R + `patients.view_directory` | **new** |
| `POST` | `/api/staff/patients` | R + `patients.register` + M | **new** (201) |
| `GET` | `/api/staff/patients/:id` | R + `patients.view_directory` | extend |
| `PATCH` | `/api/staff/patients/:id` | R + `patients.update_demographics` + M | **new** |
| `GET` | `/api/staff/patients/:id/appointments` | R + `patients.view_directory` | **new** |
| `POST` | `/api/staff/patients/:id/invitations` | R + `patients.register` + M | **new** |

- **List query:** `q` (name, phone, `patient_code`, email), `gender`, `status`, `category` (`all|active|inactive`), `limit`, `offset`. Returns `{ patients, pagination, counts: { all, active, inactive } }`. Search and paging happen in SQL.
- **Status mapping:** `users.status` → UI `Active` / `Inactive` / `Pending Activation` (`active` → Active; `pending_activation` → Pending Activation; `suspended`/`disabled` → Inactive).
- **Detail** adds `address`, `patientCode`, `registeredAt`, `profileCompletedAt`. Still demographics only — no clinical join anywhere in the query.
- **History query:** `tab` (`all|upcoming|completed|cancelled`), reusing the `PATIENT_TABS` bucket helper.
- **PATCH body allowlist:** `full_name`, `date_of_birth`, `gender`, `phone`, `address`, and `email` **only while the account is `pending_activation`**. Once a patient has claimed the account, `email` is their login identity and a staff-initiated change would bypass the existing `email_change_requests` verification flow — the endpoint returns `409 email_change_requires_patient` and the UI points the receptionist to the patient's own settings. Writes `patient.demographics_updated` (`configuration`) with `before`/`after`.
- **No `version` column is added to `patient_profiles`** — it would force changes to the patient-facing profile flow for no real benefit. The single-statement `UPDATE` plus before/after audit is accepted; contention at one front desk is negligible. Documented, not hidden.

### 6.3 Appointments

| Method | Path | Gate | Status |
|---|---|---|---|
| `GET` | `/api/staff/appointments` | R + `appointments.manage` | **extend** |
| `POST` | `/api/staff/appointments` | R + `appointments.manage` + M | **new** (201) |
| `GET` | `/api/staff/appointments/:id` | R + `appointments.manage` | extend |
| `PATCH` | `/api/staff/appointments/:id/schedule` | R + `appointments.manage` + M | exists |
| `POST` | `/api/staff/appointments/:id/confirm` | R + `appointments.manage` + M | exists |
| `POST` | `/api/staff/appointments/:id/check-in` | R + `appointments.manage` + M | exists (accepts optional `room`) |
| `POST` | `/api/staff/appointments/:id/wait` | R + `appointments.manage` + M | **new** |
| `POST` | `/api/staff/appointments/:id/start` | R or doctor + M | exists (`allowedFrom` += `waiting`) |
| `POST` | `/api/staff/appointments/:id/complete` | R or doctor + M | exists |
| `POST` | `/api/staff/appointments/:id/no-show` | R + `appointments.manage` + M | exists (`allowedFrom` += `waiting`) |
| `POST` | `/api/staff/appointments/:id/reschedule` | R + `appointments.manage` + M | **new** |
| `POST` | `/api/staff/appointments/:id/cancel` | R + `appointments.manage` + M | **new** |
| `PATCH` | `/api/staff/appointments/:id/notes` | R + `appointments.manage` + M | exists (legacy single field, kept) |
| `GET` | `/api/staff/appointments/:id/notes` | R + `appointments.manage` | **new** |
| `POST` | `/api/staff/appointments/:id/notes` | R + `appointments.manage` + M | **new** (201) |

**`GET /appointments` extension.** Query: `tab` (`all|today|upcoming|pending|queue`), `date`, `from`, `to` (calendar month view), `status`, `doctor_id`, `patient`, `visit_type`, `limit`, `offset`. Response gains `counts` for the six tabs, computed in SQL with the same predicates as the rows. Filtering **and** paging move into SQL — the current JS-side `page()` is removed.

**`POST /appointments` (staff books for a patient).** Body: `patient_id`, `doctor_id`, `clinic_location_id?`, `consultation_type`, `visit_type`, `scheduled_start_at`, `scheduled_end_at`, `reason?`, `room?`. In one transaction: validate the patient has the `patient` role and the doctor is `active` + `verified` → `assertSlotFree()` → insert with `status='confirmed'`, `confirmed_at`, `confirmed_by_user_id`, `booked_by_user_id` = staff → `ensureCareRelationship()` → `ensureConsultation()` → audit `appointment.created` + `appointment.status_changed` (`change_source='staff'`) → notify the patient.

> **Why staff bookings are created `confirmed`:** the receptionist *is* the confirming authority, so a second confirmation step would be theatre. Patient self-service requests still land as `requested` and still require staff confirmation — guide §12 D-3 is unchanged.

**`POST /:id/reschedule`.** Reuses the patient implementation's semantics so the audit chain stays consistent: the current row becomes `rescheduled` (history preserved), a **new** row is inserted with `rescheduled_from_appointment_id` and `status='confirmed'`, `ensureCareRelationship` + `ensureConsultation` run for the new row, both transitions are audited, and the patient is notified. Requires `version`. Allowed from `requested | pending_confirmation | confirmed | checked_in`.

**`POST /:id/cancel`.** Requires `version` and `cancellation_reason` from the existing `CANCEL_REASONS` allowlist plus optional `notes`; sets `cancelled_at`, `cancelled_by_user_id`, `cancellation_reason`; audits; notifies the patient. Allowed from `requested | pending_confirmation | confirmed`. **Not** allowed from `checked_in` / `waiting` / `in_progress` — a patient who is already in the building is a no-show or a completed visit, not a cancellation.

### 6.4 Doctors and availability

| Method | Path | Gate | Status |
|---|---|---|---|
| `GET` | `/api/staff/doctors` | R + `appointments.manage` | **new** |
| `GET` | `/api/staff/availability/slots` | R + `appointments.manage` | **new** |

- `GET /doctors` returns bookable doctors only (`users.status='active'` **and** `doctor_profiles.verification_status='verified'` — guide §12 D-8) with specialty, department, location, timezone, weekly windows and `supportsInPerson` / `supportsOnline`. The query is **extracted from `patientService.listDoctors` into a shared module** and imported by both services — the SQL is not copied.
- `GET /availability/slots` mounts the existing role-agnostic `schedulingService.getSlots({ query })`. Identical generator, so the receptionist and the patient can never see different availability for the same doctor and date.

### 6.5 Follow-ups

| Method | Path | Gate | Status |
|---|---|---|---|
| `GET` | `/api/staff/follow-ups` | R + `appointments.manage` | **new** |
| `POST` | `/api/staff/appointment-proposals/:id/book` | R + `appointments.manage` + M | exists |

Stage mapping — persisted state to UI stage, no invented states:

| UI stage | Persisted condition |
|---|---|
| Recommended | `follow_ups.status = 'recommended'` |
| Awaiting Selection | `accepted` / `scheduling` with a `proposed` proposal |
| Ready to Book | a `selected` proposal exists (the patient chose a slot) |
| Booked | `follow_ups.status = 'scheduled'` |
| Completed | `follow_ups.status = 'completed'` |

`declined`, `cancelled` and expired proposals are returned with their real state, not hidden. **This tab will legitimately be empty until the clinical chain produces follow-ups** — that is honest, not a bug. No staff-created proposal endpoint is added: the UI has no action for it.

### 6.6 Notifications

No new endpoints. The existing `/api/notifications`, `/unread-count` and `/:id/read` are reused for the topbar bell.

---

## 7. Service-layer changes

| File | Change |
|---|---|
| `Backend/routes/staffRoutes.js` | Mount the 15 new routes with the gates in §6; keep every existing path byte-identical |
| `Backend/controllers/staffController.js` | Add `handler(...)` entries only — no SQL |
| `Backend/services/staffService.js` | Rewrite `getDashboard`; add patient directory, patient detail, patient history |
| `Backend/services/staffPatientsService.js` | **New** — register, edit, resend invitation |
| `Backend/services/staffSchedulingService.js` | **New** — staff create / reschedule / cancel / wait / notes, composed from `schedulingService` primitives (`assertSlotFree`, `applyTransition`, `fetchAppointment`, `ensureCareRelationship`, `ensureConsultation`, `notify`, `markFollowUpScheduled`) |
| `Backend/services/staffFollowUpService.js` | **New** — read model for §6.5 |
| `Backend/services/schedulingService.js` | Add `waiting` to `PATIENT_TABS.upcoming` and to the `allowedFrom` lists of `staffStart` / `staffNoShow`; move `listStaffAppointments` filtering + paging into SQL and add `counts`; export the primitives the new service needs |
| `Backend/services/doctorDirectory.js` | **New** — shared doctor query extracted from `patientService.listDoctors`, imported by patient and staff services |
| `Backend/services/emailService.js` | Add `sendActivationEmail({ to, name, activationUrl, expiresInHours })` alongside `sendVerificationEmail`, using the same provider selection and the same honest-failure behaviour |
| `Backend/utils/patientSerializers.js` | `waiting` in `UI_APPOINTMENT_STATUS` + `APPOINTMENT_STATUS_LABEL`; `serializeAppointment` gains `visitType`, `room`, `checkedInAt`, `waitingAt`, `waitMinutes`; `internalNotes` stays staff-only |
| `Backend/utils/doctorWorkspace.js` | `waiting` in `DOCTOR_APPOINTMENT_STATUS` (→ `Waiting`) and `LIVE_STATUSES` |
| `Backend/services/doctorDashboardService.js` | "waiting" count must include `waiting` as well as `checked_in` |

> `schedulingService.js` is already 1,026 lines. Staff-facing operations go into a **composing** service rather than growing that file, so the shared primitives keep one owner.

---

## 8. Appointment status machine with `waiting`

```
requested ──schedule──▶ pending_confirmation ──confirm──▶ confirmed
    │                          │                            │
    │                          └────────── cancel ──────────┤
    │                                                       ▼
    └────────────────── cancel ──────────────▶ cancelled   checked_in
                                                            │
                                                   wait      ▼
                                                         waiting
                                                            │
                                    start (staff or doctor) ▼
                                                       in_progress
                                                            │
                                                         complete
                                                            ▼
                                                        completed

confirmed / checked_in / waiting ──no-show──▶ no_show
requested / pending_confirmation / confirmed / checked_in ──reschedule──▶ (new row, old row = rescheduled)
```

Invariants preserved: transitions are forward-only; every transition goes through `applyTransition()` and therefore writes `appointment.status_changed`; `BLOCKING_STATUSES` is unchanged, so a `waiting` appointment still occupies its slot.

**Mutually exclusive queue buckets** (the fix for the double-counting the preview file warns about):

| Bucket | Definition |
|---|---|
| Checked In | `status = 'checked_in'` today |
| Waiting | `status = 'waiting'` today |
| In Consultation | `status = 'in_progress'` today |
| Completed | `status = 'completed'` and `completed_at` today |

Each appointment is in exactly one bucket, so the four numbers always sum to today's live visits.

---

## 9. Receptionist patient registration

`POST /api/staff/patients` — one transaction:

1. Validate `full_name` (2–150), `email`, `date_of_birth` (not in the future, > 1900-01-01), `gender` (`female|male|non_binary|prefer_not_to_say`, accepting the UI's aliases), `phone`, `address?`.
2. Reject a duplicate email with `409 email_already_registered`. This is an authenticated staff endpoint, so telling the receptionist the address is taken is correct and not an enumeration oracle.
3. `INSERT INTO users (full_name, email, password_hash = NULL, status = 'pending_activation', created_by = staff)`.
4. `INSERT INTO user_roles` with the `patient` role.
5. `INSERT INTO patient_profiles` with the demographics and `profile_completed_at` when name + DOB + phone + gender are all present.
6. `invitationService.createInvitation(client, { userId, purpose: 'invite', createdBy: staff })` — only the SHA-256 hash is stored.
7. `INSERT INTO notifications` (`category='account'`, `channel='email'`, `status='pending'`).
8. `auditService.record(client, { eventType: 'patient.registered_by_staff', eventCategory: 'provisioning', ... })`.
9. Commit, **then** send the activation email.

Delivery rules:

- The activation URL is `${APP_URL}/activate?token=…`. The token is **never** returned in the HTTP response and never logged.
- If `emailService.isMailConfigured()` is false or the send fails, the endpoint returns `201` with `invitation: { sent: false, reason }` and the account stays `pending_activation`; `POST /patients/:id/invitations` resends. A `previewUrl` is never surfaced to the receptionist — a link in a response means the real transport did not run.
- `MAIL_PROVIDER=smtp` must stay set in `Backend/.env`. With the Resend key still present and `MAIL_PROVIDER` unset, Resend silently wins and reverts to owner-only delivery.

`POST /patients/:id/invitations` reissues the invite (revoking the previous live token) only when `status = 'pending_activation'`, otherwise `409 invitation_not_applicable`.

---

## 10. Audit and notification catalogue

| Event | `event_type` | `event_category` | Written by |
|---|---|---|---|
| Staff books an appointment | `appointment.created` | `appointment` | `POST /appointments` |
| Any status transition | `appointment.status_changed` | `appointment` | `applyTransition()` |
| Note added | `appointment.note_added` | `appointment` | `POST /appointments/:id/notes` |
| Patient registered by staff | `patient.registered_by_staff` | `provisioning` | `POST /patients` |
| Demographics edited | `patient.demographics_updated` | `configuration` | `PATCH /patients/:id` |
| Activation invite issued | `user.invitation_issued` | `provisioning` | register + resend |

No new `event_category` is required — all six fit the existing CHECK list. Only `appointment.status_changed` rows carry `to_status`, which satisfies `audit_logs_appointment_transition_check`.

Notifications: patient notified on staff booking, reschedule and cancellation; staff notified on patient-side requests, reschedules and cancellations (existing `notifyStaff()`). Never put tokens or clinical text in a notification body.

---

## 11. Authorization matrix additions

| Endpoint family | anon | patient | doctor | receptionist | admin |
|---|---|---|---|---|---|
| `/api/staff/*` (existing) | 401 | 403 | 403 (except `/start`, `/complete`) | 200 | 403 |
| `/api/staff/patients*` | 401 | 403 | 403 | 200 with `patients.*` | 403 |
| `/api/staff/doctors`, `/availability/slots` | 401 | 403 | 403 | 200 | 403 |
| `/api/staff/follow-ups` | 401 | 403 | 403 | 200 | 403 |

Record-level rules: a staff request may never read clinical tables; `GET /patients/:id` must confirm the target holds the `patient` role (already enforced in `staffService.getPatient`) or return `404`.

---

## 12. Frontend wiring

Principles: **no JSX or layout redesign**, preserve the approved screenshots, dark mode and shared chrome; replace data sources only.

| File | Change |
|---|---|
| `src/lib/api/staff.ts` | Full typed client: every endpoint in §6, reusing `request()` from `src/lib/api/admin.ts` (session cookie + `x-csrf-token` echo + `ApiError`) |
| `src/lib/receptionist/types.ts` | **New** — UI types lifted out of the preview files (`ReceptionistPatient`, appointment row, status unions) so components keep their current prop shapes |
| `src/lib/receptionist/adapters.ts` | **New** — API → UI mapping (status labels, `P-10284` code, age from DOB, `waitMinutes`) |
| `src/lib/receptionist/useReceptionResource.ts` | **New** — small loading/error/refetch hook, reusing the pattern in `src/lib/patient/useResource.ts` |
| `AppointmentsModule.tsx` | Tabs + counts + filters + list + calendar from `GET /appointments`; debounced search; server paging |
| `BookingWizard.tsx` | Step 1 `GET /patients`, step 2 `GET /doctors`, step 3 `GET /availability/slots`, submit `POST /appointments`; `409 slot_taken` returns to step 3 keeping patient and doctor (the UI already has this state) |
| `DetailsView.tsx` | `GET /appointments/:id` + notes; Confirm / Check In / Wait / Start / Complete / No-show / Reschedule / Cancel wired with `version`; `409 version_conflict` reloads and explains |
| `PatientsDirectory.tsx` | `GET /patients` with server-side search and filters |
| `RegisterPatientWizard.tsx` | `POST /patients`; success screen shows the real `patientCode`; honest failure state when the invite could not be sent |
| `PatientDetails.tsx`, `EditPatientDialog.tsx` | `GET /patients/:id`, `GET /patients/:id/appointments`, `PATCH /patients/:id` |
| `OverviewSections.tsx` | One `GET /dashboard` payload drives stats, today's table, queue, activity and doctors |
| `ReceptionistTopbar.tsx` | Bell wired to `/api/notifications` + unread count |
| `src/lib/receptionist/*-preview-data.ts` | **Deleted** once each consumer is migrated; `addPreviewPatient` and friends go with them |

Every screen needs three honest states: loading skeleton, error with retry, and empty. The current "Preview only — no record was saved" disclaimers are removed only after the corresponding write is verified against the database.

---

## 13. Seed script (opt-in)

`Backend/scripts/seed-reception-demo.js`, run only as `node scripts/seed-reception-demo.js --confirm`:

- Refuses to run without `--confirm`; prints what it would create and exits otherwise.
- Uses `@medora.example` addresses only, so `npm run db:purge:fixtures` can remove everything.
- Creates: weekly `doctor_availability` windows for the existing demo doctors; a few demo patients (`pending_activation`, no password, **no email sent** unless `--send-invites`); appointments spread across today / +1 / +2 / −2 days covering `requested`, `confirmed`, `checked_in`, `waiting`, `in_progress`, `completed`, `no_show`; a couple of `appointment_notes`.
- Idempotent: skips rows that already exist and prints a summary.
- Never touches non-demo rows, never runs `DROP`/`TRUNCATE`, never modifies an applied migration.

**It is not executed against `medora_db` as part of this work without a separate explicit instruction.**

---

## 14. Testing strategy

### 14.1 `Backend/tests/reception.test.js` (new, DB-backed, opt-in)

Follows `tests/scheduling.test.js`: real Express app on `app.listen(0)`, `fetch`, minted sessions with hashed tokens and signed CSRF cookies, `@medora.example` fixtures, cleanup in `after`. Guarded by `MEDORA_RUN_DB_TESTS=1` + `MEDORA_TEST_DB_NAME`.

Negative paths first:

| Assertion | Expected |
|---|---|
| patient / doctor / admin calls any `/api/staff/*` | 403 |
| anonymous call | 401 |
| mutation without CSRF header | 403 |
| receptionist registers a duplicate email | 409 `email_already_registered` |
| registration response body | contains **no** `token`, `token_hash` or `previewUrl` |
| `PATCH /patients/:id` with `email` on an `active` account | 409 `email_change_requires_patient` |
| staff books a slot already taken | 409 `slot_taken` |
| two concurrent bookings for the same slot | exactly one 201, one 409 |
| transition with a stale `version` | 409 `version_conflict` |
| `checked_in → in_progress` directly | 409 `invalid_appointment_transition` |
| cancel from `waiting` | 409 |
| `UPDATE` / `DELETE` on `appointment_notes` | refused by trigger |
| every staff payload | contains no key matching `diagnosis|medication|transcript|report|lab|allergy` |
| patient payload | contains no `internalNotes` |
| dashboard buckets | sum equals today's live visits (no double counting) |
| appointment at 23:30 clinic-local | counted on the correct local day |

Positive paths: registration creates user + role + profile + invitation + notification + audit; staff booking creates a `confirmed` appointment with care relationship, consultation, audit rows and a patient notification; reschedule leaves the old row `rescheduled` and links the new one; notes append and appear in `GET`; slots match the patient-side generator for the same doctor and date.

### 14.2 Existing suites

- `tests/unit.test.js` — extend the staff route inventory with the new paths; add serializer cases for `waiting`, `visitType`, `room`.
- `tests/schema-v2.test.js` — 51 tables, migrations `001..020`, `appointment_notes` in the inventory, new workflow assertions (waiting accepted; `waiting` without a slot refused; note body length; `patient_code` unique and immutable). **Also repairs the 4 pre-existing failures.**
- `tests/scheduling.test.js`, `tests/rbac.test.js`, `tests/doctorWorkspace.test.js` — must stay green; the doctor "waiting" count change is covered here.

### 14.3 Frontend

`npx tsc --noEmit`, `npm run lint`, `npm run build` from the repository root. Manual smoke of all eight receptionist routes in light and dark mode, with a real receptionist session.

---

## 15. Phased execution

Each phase ends at a gate. No phase starts before the previous gate is green.

| Phase | Work | Gate |
|---|---|---|
| **0 — Pre-flight** | Capture the current test baseline; confirm `020` is approved; confirm no other developer is mid-migration | Baseline recorded; plan approved |
| **1 — Schema** | `020_reception_operations.sql`; `medora.dbml`; data dictionary; schema-test expectations | `npm run db:migrate` clean; `npm run test:schema` green (including the 4 repaired assertions) |
| **2 — Shared primitives** | Status maps (`waiting`), serializer extensions, shared doctor query, `staffSchedulingService` skeleton | `npm run test:unit` green; no behaviour change visible yet |
| **3 — Read endpoints** | Dashboard rewrite; patients list/detail/history; appointments list (SQL paging + counts) and detail; doctors; slots; follow-ups; notes list | `tests/reception.test.js` read suite green; existing suites green |
| **4 — Write endpoints** | Register / edit / resend invite; staff create / reschedule / cancel / wait; notes create | Write + concurrency + negative suite green |
| **5 — Activation email** | `sendActivationEmail`; wire into registration and resend | Real delivery verified to an external address; no token in any response |
| **6 — Frontend wiring** | API client, adapters, hook, then module by module: overview → patients → appointments → details → booking wizard → topbar bell | `tsc`, `lint`, `build` green; all eight routes render real data |
| **7 — Seed script** | Opt-in script; dry-run output reviewed | Dry run only; nothing written to `medora_db` |
| **8 — Verification and handoff** | Full suites; manual smoke; README endpoint table; §6.5 of `BACKEND_IMPLEMENTATION_OVERVIEW.md`; implementation report | Everything in §16 satisfied |

---

## 16. Definition of done

1. Every endpoint in §6 exists behind the stated gate and is covered by at least one positive and one negative test.
2. No receptionist screen reads `*-preview-data.ts`; the three preview files are deleted.
3. Every mutation writes its audit row in the same transaction; every appointment transition is visible in `v_appointment_status_timeline`.
4. No staff response contains clinical data, and no response anywhere contains a token, `token_hash`, `password_hash` or `previewUrl`.
5. Dashboard buckets are mutually exclusive and computed in the clinic timezone.
6. `npm test`, `npm run test:schema`, `npm run test:unit` (Backend) and `tsc --noEmit`, `lint`, `build` (root) all pass — reported honestly, including anything left failing.
7. `database/medora.dbml`, the data dictionary, `README.md` and `BACKEND_IMPLEMENTATION_OVERVIEW.md` reflect the new schema and endpoints.
8. No applied migration `001`–`019` was edited; no `.env`, secret, token or real patient data was committed; no destructive SQL was run against `medora_db`.

---

## 17. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Adding `waiting` regresses the doctor workspace | Centralise the status maps; extend `doctorDashboardService`'s waiting count in the same commit; keep `doctorWorkspace.test.js` green |
| Another developer's database already holds appointments that violate the new CHECKs | `NOT VALID` + explicit `VALIDATE`; backfill `visit_type` via `DEFAULT` before validating |
| Migration checksum drift | Never touch `001`–`019`; `020` is a new file only |
| `patient_code` sequence collision after backfill | Backfill in `created_at` order, then `setval` to the maximum before `SET NOT NULL` |
| Double booking under concurrency | `assertSlotFree()` inside the transaction; `version` on every transition; concurrent-booking test |
| Activation email never arrives | `MAIL_PROVIDER=smtp` must stay set; honest `invitation.sent: false`; resend endpoint; verify delivery to an external address in Phase 5 |
| Staff endpoint leaks clinical data | No clinical join in any staff query; automated key-absence assertion in the test suite |
| Unbounded list reads | All list endpoints filter and page in SQL |
| Frontend drift from the approved design | Adapters preserve existing component prop shapes; no JSX/layout edits; visual check in both themes |
| Scope creep into clinical workflows | Follow-ups stay read-only for staff; no staff proposal creation; Report 3 and agents untouched |

---

## 18. Decisions taken, and what still needs a human answer

**Taken in this plan (with rationale inline):**

- Staff-created bookings are `confirmed` immediately; patient requests still require staff confirmation.
- `visit_type` defaults to `consultation`; the patient booking flow is unchanged.
- Staff cannot change a claimed patient's email (`409 email_change_requires_patient`).
- `patient_code` (`P-10284`) is a stored column for staff surfaces; the existing derived `PT-XXXXXX` reference stays where it already is, so no doctor or patient serializer changes.
- No `version` column on `patient_profiles`.
- Receptionist settings (theme, default view) stay in `localStorage`; no endpoint is invented for them.
- No staff-created follow-up proposal endpoint.
- `room` is free text; no rooms table.

**Needs a decision before the relevant phase:**

1. **Cancel from `checked_in` / `waiting`** — recommended: not allowed (use no-show or complete). Confirm in Phase 4.
2. **Doctor photo** — no column exists, so the Overview doctors card falls back to initials. If photos are wanted, that is a separate storage decision.
3. **Whether the seed script should ever be run against `medora_db`** — recommended: only on explicit instruction.

---

## 19. Rollback

- **Application code:** revert the branch; the API falls back to the pre-change behaviour, and the frontend returns to preview data only if the preview files are restored from Git.
- **Migration `020`:** write a commented `DOWN` section in the file (drop `appointment_notes`, drop the three new `appointments` columns, restore the three original CHECK definitions, drop the `patient_profiles` columns and `patient_code_seq`, delete the three seeded permissions). Apply it **only** on a database where the new endpoints are no longer running, and only with explicit authorisation.
- **Demo data:** `npm run db:purge:fixtures` removes everything the seed script creates.
