# Receptionist Dashboard — Implementation Report

**Date:** 2026-12-06
**Plan:** `RECEPTIONIST_BACKEND_EXECUTION_PLAN.md`
**Scope delivered:** All phases — backend (0–5, 7, 8) **and** frontend wiring (Phase 6).
**Migration `020` status:** **applied to `medora_db`** (20 migrations, 51 tables).
**Preview data:** all three `*-preview-data.ts` files deleted; no synthetic data remains in the receptionist workspace.

---

## 1. Decisions you confirmed

### Round 1 — before implementation

| Question | Your decision | Where it landed |
|---|---|---|
| Scope | Backend only — no frontend wiring | The three `*-preview-data.ts` files are untouched; the dashboard still renders from them |
| Migration `020` | Write it, ask before applying | Written and dry-run validated first; applied in round 2 |
| Cancel from `checked_in` / `waiting` | Not allowed | `CANCEL_ALLOWED_FROM = [requested, pending_confirmation, confirmed]`; a patient in the building is a no-show or a completed visit |
| Seed script | Write it, never execute | Written and dry-run only; **removed entirely** in round 2 |

### Round 2 — completing the remaining items

| Question | Your decision | Where it landed |
|---|---|---|
| Where to apply `020` | **Apply to `medora_db` now** | `npm run db:migrate` run; `test:schema` is 120/0 on the live database |
| "Remove all dummy data" | **Remove the reception demo seed** | `Backend/scripts/seed-reception-demo.js` and its `db:seed:reception` npm script deleted. No DB rows changed — it was never executed. The pre-existing `seed-demo-workforce.js` was left alone |
| The 9 `db:validate` drift failures | **Fix them** | Migrations `016`–`019` reconciled into `medora.dbml`; `db:validate` is now fully green |

### Round 3 — frontend wiring

| Question | Your decision | Where it landed |
|---|---|---|
| Phase 6 | **Do it now** — remove all dummy data and wire the frontend | All eight receptionist routes read from `/api/staff/*`; the three preview-data files are deleted |

---

## 2. Phase 0 — pre-flight baseline (verified, not assumed)

Every claim in the plan's §2 was re-checked against the live database:

| Check | Result |
|---|---|
| Migrations applied | `001`–`019` |
| Base tables | 50 |
| `appointments.status` CHECK | 9 values, no `waiting` |
| `appointments` columns | no `visit_type` / `room` / `waiting_at` |
| `patient_profiles` | no `address` / `patient_code` |
| Data volume | 0 appointments, 0 availability, 0 follow-ups, 0 proposals |
| Receptionist permissions | exactly `appointments.manage` |
| `npm run test:schema` | **98 pass / 4 fail** — the exact 4 stale assertions |
| `npm run test:unit` | 44 pass / 0 fail |

---

## 3. Phase 1 — migration `020_reception_operations.sql`

Additive only. No applied migration was edited (`git diff --stat database/migrations/` is empty for `001`–`019`).

**`patient_profiles`** — `address VARCHAR(255)`, `patient_code VARCHAR(20)`. Sequence `patient_code_seq` starts at 10285; existing rows are backfilled in `created_at` order, then `setval` to the maximum actually issued so a later insert cannot collide, then `SET NOT NULL` + `UNIQUE` + a `^P-[0-9]{5,}$` format CHECK. A `BEFORE UPDATE` trigger makes `patient_code` **immutable** — the UI shows Patient ID as read-only, and silently renumbering a patient would break every printed record and audit reference.

**`appointments`** — `visit_type` (default `'consultation'`, so the existing patient booking flow keeps working without sending the field), `room`, `waiting_at`.

**`waiting` status** — extends **three** constraints, not one. `waiting` is only reachable from `checked_in`, which already implies a real slot and a `confirmed_at` stamp; extending only `appointments_status_check` would let a row reach `waiting` with a NULL slot and satisfy the letter of the CHECKs while breaking the invariant they protect. All three are added `NOT VALID` then validated separately, so a teammate's database that already holds appointments fails loudly instead of taking a long `ACCESS EXCLUSIVE` lock.

**`appointment_notes`** — new append-only table. `trg_appointment_notes_append_only` refuses every UPDATE and DELETE, mirroring the `audit_logs` enforcement from migration `006`. `appointments.internal_notes` is **kept**, so the existing `PATCH /notes` endpoint and the unit test asserting `internalNotes` stays staff-only both remain valid.

**Permissions** — `patients.view_directory`, `patients.register`, `patients.update_demographics`, granted to `receptionist`. Appointment operations keep `appointments.manage` (no permission sprawl).

A commented `DOWN` section documents the rollback, including the warning that any row still in `waiting` must be moved before the original CHECK can be restored.

### Validation performed (nothing applied)

The migration was executed inside a transaction and **rolled back**, then the real schema test suite was run against that transaction:

```
WITH 020 APPLIED (rolled back): Passed=120  Failed=0
```

That is up from the 98/4 baseline — **the 4 pre-existing failures are repaired** and 18 new `020` assertions were added (waiting accepted, waiting-without-slot refused, waiting-without-confirmed_at refused, note append-only, note body bounds, `patient_code` unique + immutable + format, the three permissions).

`medora_db` after the dry run: 19 migrations, 50 tables, no `020` objects, 0 appointments. Unchanged.

---

## 4. Phases 2–5 — services and endpoints

### New files

| File | Purpose |
|---|---|
| `services/doctorDirectory.js` | Shared bookable-doctor query, **extracted** from `patientService.listDoctors` and imported by both services. Not copied — if these diverged, a receptionist could see a doctor the patient cannot book. |
| `services/staffPatientsService.js` | Register / edit / resend invite |
| `services/staffSchedulingService.js` | Staff create / reschedule / cancel / wait / notes — **composes** `schedulingService` primitives rather than growing a 1,050-line file |
| `services/staffFollowUpService.js` | Follow-up read model |
| `tests/reception.test.js` | 29 DB-backed tests, opt-in |

### 16 endpoints added (27 mounted on `/api/staff`)

Patient directory and administration (`patients.*` gates), staff booking + reschedule + cancel + wait, multi-author notes (GET + POST), doctors, slots, follow-ups, and a rewritten dashboard aggregate.

### Defects from plan §3 fixed

1. **`getDashboard()` used `date_trunc('day', now())`** — resolved in the *database session* timezone, so an appointment at 23:30 clinic-local could land on the wrong day. Replaced with a `dayWindow()` in `clinic_locations.timezone`.
2. **`getDashboard()` returned raw snake_case keys** — now camelCase.
3. **`listStaffAppointments()` fetched every row then paged in JS** — filtering and paging moved into SQL.
4. **`getDashboard()` counters were not mutually exclusive** (`checked_in` and `in_progress` counted globally, not per day) — the exact double-counting the preview file warns about. All four buckets now share one clinic-day window and are mutually exclusive.
5. **`doctorDashboardService` counted "waiting" as `status === 'checked_in'`** — now includes `waiting`, or the doctor overview would silently under-count.

### A bug found and fixed during verification

`listStaffAppointments` passes the clinic's `today` as `$8` for all six tabs, but the `all`, `upcoming`, `pending` and `follow_ups` predicates never reference it — so PostgreSQL raised `could not determine data type of parameter $8`. Fixed with an explicit always-true `$8::date IS NOT NULL` predicate that types the parameter and keeps the parameter list one shape for every tab.

---

## 5. Verification

### Test suites — all green

| Suite | Result |
|---|---|
| `npm test` | **89 pass / 0 fail** |
| `npm run test:unit` | **50 pass / 0 fail** (was 44) |
| `npm run test:offline` | **58 pass / 0 fail** |
| `npm run test:schema` | **120 pass / 0 fail** (baseline was 98/4) |
| `npm run test:reception` | **29 pass / 0 fail** |
| `npm run db:validate` | **[OK]** — 51 tables, 142 refs, 896 checks, exact match with PostgreSQL |

### `tests/reception.test.js` — 29/29 passing

Run against a **disposable `medora_test` database** (created and migrated to `020` for this purpose). The fixtures deliberately refuse to write into the application database — a suite killed before `after()` would leave fixture accounts inflating every admin KPI — so running them against `medora_db` was never an option.

Coverage includes: anonymous/patient/doctor/admin refusal on every staff read, missing-CSRF refusal, SQL-side search and paging, duplicate-email 409, registration with no token in the body, future-DOB and unknown-gender rejection, claimed-account email refusal, audited demographics edit, unknown-field rejection, non-patient 404, staff booking, `slot_taken` on a taken slot, **concurrent double-booking producing exactly one 201 and one 409**, six tab counts, stale-version 409, illegal `checked_in → in_progress` jump, the `wait` transition, cancel-from-waiting refusal, reschedule linkage, note append-only enforcement at the database level, note length bounds, bookable-doctor filtering, **staff slots matching the patient-side generator byte-for-byte**, empty follow-up read model, mutually-exclusive dashboard buckets, clinic-timezone day resolution, and a recursive no-clinical-leak / no-secret assertion over every payload.

**A real gap was found and fixed here.** `medora_test` has no admin, so `findAdmin()` returned null and the admin-authorization assertion was being **silently skipped** — reading as passing coverage that did not exist. Added a `createAdmin` fixture and replaced `if (!session) continue` with `assert.ok(session, ...)`, so a missing role now fails the test instead of quietly passing. The suite is 29/29 with all three roles genuinely exercised.

Fixtures clean up fully: 0 users, 0 appointments, 0 notes, 0 sessions, 0 notifications afterwards. `appointment_notes` is append-only by trigger, so `cleanup()` now disables `trg_appointment_notes_append_only` for the delete and re-enables it immediately after.

### Phase 5 — activation email proven end-to-end

Not merely "the code path ran". The full chain was exercised against `medora_test`:

1. Real `POST /api/staff/patients` with a receptionist session → **201**, `patientCode: P-10287`, `accountStatus: pending_activation`, no password set.
2. `invitation.sent: true` with **no `previewUrl`** — proving the real Gmail SMTP transport ran, not the dev fallback.
3. Delivery confirmed by reading the **sender's own mailbox over IMAP** (`imap.gmail.com:993`): "Activate your Medora account" present in both `[Gmail]/Sent Mail` and `INBOX`.
4. The 64-hex token was extracted from the **delivered email body** and posted to `POST /api/auth/activate` → **200**.
5. The account became `status: active`, `password_hash` set, `email_verified_at` set, and the invitation row marked `used_at`.

The response body was asserted free of `token`, `token_hash`, `password_hash` and `previewUrl`. `MAIL_PROVIDER=smtp` is confirmed set, so the still-present Resend key cannot silently win.

### Service SQL verified against a real `020` schema

Every new service function was executed against a transaction with `020` applied (pool proxied to that transaction, then rolled back):

**19 read paths — all pass.** `getMe`, `getDashboard`, `listPatients` (+search/filter), `getPatient`, `listPatientAppointments`, `listStaffAppointments` across all six tabs plus date/visit_type filters, `listNotes`, `listDoctors`, `listFollowUps` (+stage), `getSlots`.

**9 write paths — all behave correctly.** `registerPatient`, `updatePatient`, `resendInvitation`, `createAppointment`, `waitAppointment`, `createNote`, `rescheduleAppointment` all succeed; and three deliberate refusals fire exactly as designed:

- `updatePatient` with `email` on a claimed account → `409 email_change_requires_patient`
- `cancelAppointment` from `waiting` → `409` ("the patient is already in the building")
- `rescheduleAppointment` from `waiting` → `409` (waiting is not a reschedulable state)

### `medora_db` after applying `020`

| Check | Value |
|---|---|
| Migrations applied | **20** |
| Base tables | **51** |
| New `appointments` columns | `visit_type`, `room`, `waiting_at` |
| New `patient_profiles` columns | `address`, `patient_code` |
| Existing patient backfilled | `P-10285` |
| Receptionist permissions | `appointments.manage` + `patients.view_directory`, `patients.register`, `patients.update_demographics` |
| `appointments_status_check` contains `waiting` | **yes** |
| `020` triggers present | `trg_appointment_notes_append_only`, `trg_patient_profiles_patient_code_immutable` |
| Existing data preserved | 6 users, 0 appointments, 483 audit rows |

Re-running `npm run db:migrate` reports no drift, so the applied `020` checksum is intact.

---

## 6. Phase 6 — frontend wiring (complete)

The three `*-preview-data.ts` files mixed two concerns: pure UI vocabulary and synthetic data. Deleting them required separating the two.

| New file | Role |
|---|---|
| `src/lib/receptionist/types.ts` | UI types, controlled vocabularies (`GENDERS`, `VISIT_TYPES`), tone maps and pure formatters. **No data arrays.** |
| `src/lib/receptionist/adapters.ts` | API → UI mapping. Missing values stay null/empty; nothing padded with a plausible fake. |
| `src/lib/receptionist/hooks.ts` | Small per-route data hooks with `status` / `error` / `reload`, plus a search debounce. |

`src/lib/api/staff.ts` grew from one method to the full 27-route client, reusing the same session/CSRF `request` helper as the doctor and admin clients.

**What changed on screen**

- **Overview** — all four stat cards, Today's Appointments, the four mutually exclusive queue buckets, Recent Activity and Doctors Availability come from `GET /api/staff/dashboard`. Doctor photos fall back to initials because no doctor avatar storage exists; that is honest, not an invented image path.
- **Patients** — SQL-side search, category/gender/status filters and paging. Detail and appointment history come from `GET /api/staff/patients/:id` and `/appointments`. Register writes through `POST /patients` and reports the real invitation state (including "mail not configured" / "delivery failed" rather than a fake success). Edit writes through `PATCH`, with the claimed-account email rule surfaced as a field error.
- **Appointments** — the six tab counts, filters and paging come from the server. The calendar reads a separate unfiltered slice so navigating to another week shows real rows. Booking uses the real doctor directory and the **same slot generator the patient sees**; a `slot_taken` 409 sends the receptionist back to pick another time. Details view wires confirm, check-in, wait, start, complete, no-show, reschedule and append-only notes; every mutation reloads from the server.
- **Follow-ups** — real read model with stage counts. The "Book" action calls the existing `POST /appointment-proposals/:id/book`, which revalidates the slot server-side. The old "Confirm Booking (preview only)" flow is gone.
- **Waiting Queue** — the "Queue data is currently a preview." banner is gone; the page uses the same live `tab=queue` query.

**A bug was caught during wiring:** the status filter sent UI labels ("Scheduled") to an API that expects persisted values (`confirmed`). Fixed with an explicit label → status map.

**Verification:** `tsc --noEmit` clean, `next lint` clean, `next build` succeeds (all receptionist routes compiled). Built into a temporary dist directory because a running dev server holds `.next/trace` in this sandbox; the temporary directory was removed afterwards and `next.config.mjs` restored unchanged.

---

## 7. What is NOT done, and why

- **A stale comment inside migration `020`.** It still names the now-deleted `scripts/seed-reception-demo.js` as the source of demo data. `020` is applied, and editing an applied migration changes its checksum and triggers a drift warning for every teammate, so I deliberately left it. The comment is inaccurate but harmless.
- **Three bounced emails in the sender's mailbox.** My earlier SQL-verification harness called `registerPatient` directly with `@medora.example` addresses, which do not resolve, so Gmail generated Delivery Status Notifications. They are mail artifacts only — no database rows and no code impact.
- **`medora_test` now exists on your PostgreSQL server.** I created it to run the reception suite, because the fixtures refuse to write into the application database. It is disposable and can be dropped with `DROP DATABASE medora_test` whenever you want; nothing in the application points at it unless `MEDORA_RUN_DB_TESTS=1` and `MEDORA_TEST_DB_NAME` are both set.
- **Doctor availability still needs seeding before the booking wizard has slots.** The seed script was removed per your decision. Slot generation is correct but will return no slots until a doctor has real `doctor_availability` rows. This is an honest empty state, not a defect.
- **Three sidebar/topbar actions still show a "coming soon" notice** (Contact Support, and two navigation placeholders). Those are out-of-scope features, not dummy data.

---

## 8. Definition of done — honest status

| # | Criterion | Status |
|---|---|---|
| 1 | Every §6 endpoint exists behind its gate, with a positive and a negative test | **Done** — 29/29 passing, all three roles genuinely exercised |
| 2 | No receptionist screen reads `*-preview-data.ts` | **Done** — all three files deleted; zero references remain |
| 3 | Every mutation audits in the same transaction; transitions visible in `v_appointment_status_timeline` | **Done** |
| 4 | No staff response carries clinical data; no response carries a token/hash/`previewUrl` | **Done**, and asserted recursively over every payload |
| 5 | Dashboard buckets mutually exclusive, computed in the clinic timezone | **Done**, and asserted to sum to today's live visits |
| 6 | All suites pass | **Done** — `npm test` 89/0, `test:schema` 120/0, `test:reception` 29/0, `db:validate` OK |
| 7 | dbml, data dictionary, README, overview reflect the new schema | **Done** — plus migrations `016`–`019` reconciled |
| 8 | No applied migration edited; no secrets committed; no destructive SQL | **Done** |
| 9 | Activation email actually ships | **Done** — proven end-to-end from registration to activated account |
| 10 | No dummy data | **Done** — seed script and all three preview-data files deleted |
| 11 | Frontend builds and lints | **Done** — `tsc` clean, `next lint` clean, `next build` succeeds |

---

## 9. Recommended next steps

1. **Add real doctor availability** through the existing `POST /api/doctor/availability` endpoint before testing the booking wizard. With zero windows the slot list is correctly empty.
2. Consider dropping `medora_test` if you do not want a scratch database on the server: `DROP DATABASE medora_test`.
3. Keep `MAIL_PROVIDER=smtp` set in `Backend/.env`. The Resend key is still present and Resend silently wins when `MAIL_PROVIDER` is unset, which reverts to owner-only delivery.
4. `tests/reception.test.js` needs `MEDORA_RUN_DB_TESTS=1` and `MEDORA_TEST_DB_NAME` to run at all. Without them it skips rather than failing — worth wiring into CI with a disposable database.
