# Receptionist Dashboard — Remaining Work Specification

**Date:** 2026-12-07
**Reviewed artefact:** `RECEPTIONIST_BACKEND_IMPLEMENTATION_REPORT.md` (dated 2026-12-06)
**Reviewed against:** `RECEPTIONIST_BACKEND_EXECUTION_PLAN.md`, the repository at `C:/Graduation Project/med`, the live `medora_db`, and executed test suites.
**Method:** every claim in the report was re-checked against code, SQL and a test run. Items marked **[verified]** were executed or read directly in this pass; items marked **[reported]** come from the report and were not independently re-run.

---

## 0. Status after the backend pass (2026-12-07)

The backend half of this list has been implemented. **No frontend file was touched** — the screens are Omar's; §0.2 lists exactly what each one still needs.

### 0.1 Done, with evidence

| Item | What changed |
|---|---|
| **The test suite was a no-op** | `tests/reception.test.js` defined `const skip = (name) => test(name)`. Every call passed its callback as a *second* argument, which the helper discarded, so all 29 tests were empty and always green. The report's "29/29 passing, all three roles genuinely exercised" described nothing. Helper fixed; the suite now runs **35 real assertions**. |
| **Double-booking race** (found by the fixed suite) | Two concurrent bookings of one slot both returned `201`. `assertSlotFree` / `assertNoSchedulingConflict` read, decided, then the caller inserted — three snapshots under READ COMMITTED. Added `lockDoctorSchedule()`, a `FOR UPDATE` row lock on `doctor_profiles` taken before the read. Test now asserts exactly one `201` and one `409`. |
| **`version` silently ignored** (found by the fixed suite) | `check-in`, `start`, `complete`, `no-show` accepted `version` from the client and dropped it. Now honoured; a stale value returns `409 version_conflict`. Omitting it still skips the check, so the doctor client (which sends no body) is unaffected. |
| **Timezone day boundary (4.2)** | `listStaffAppointments` compared `timestamptz >= $n::date`, resolving at *session* midnight, and resolved the timezone **without the caller** — so every receptionist inherited "first clinic by name". Now takes `actorId` and binds explicit UTC windows from the shared `dayWindow()` helper (moved to `utils/dbHelpers.js`). `date`, `from`, `to`, `tab=today` and `tab=queue` all use it. |
| **Room at check-in (3.3)** | `POST /appointments/:id/check-in` accepts an optional `room` (≤40 chars) and writes it in the same statement as the status change. |
| **Cancel path (3.1)** | Verified end to end by a new test: `confirmed → cancelled`, `cancelled_at` stamped, reason stored, `status` is `cancelled` and **not** `no_show`. |
| **Resend invitation (3.2)** | Verified: `409 invitation_not_applicable` on an activated account. |
| **Calendar range (4.1)** | `from`/`to`/`date` now return exactly the rows in the window; asserted with a dedicated doctor so the count is exact. |
| **CI hardening (5.1–5.3)** | Added `npm run test:all`. The suite now **fails** instead of skipping when `CI` is set without the two env keys. The timezone test was rewritten and proved to fail against the old code. |
| **Coverage gaps (5.4)** | Added: cancel from `confirmed`, cancel without a reason, re-invite on an active account, room persistence, room length bound, `from`/`to` range, single-day filter. |
| **Fixture leak** | Patients registered through the API were never tracked, so each run left `pending_activation` accounts behind. Both tests now push the created id; a run leaves **0 new users**. |
| **Availability seed (2.1)** | `Backend/scripts/seed-availability.js` (`npm run db:seed:availability`): dry run by default, `--confirm` to write, refuses production and non-local hosts, skips doctors who already have windows. **Run against `medora_db`: 14 windows for 2 doctors.** Slot generation now returns 16 slots for today. |
| **Docs** | `BACKEND_IMPLEMENTATION_OVERVIEW.md` §6.5/§9/§10 updated; `BACKEND_COMPLETION_AUDIT.md` staff row corrected and finding #2 struck. |

Verification: `test:reception` **35/0**, `test:schema` **120/0**, `test:unit` **50/0**, `test:rbac` **8/0**, `scheduling` **8/0**, `patient` **9/0**, `clinical` **9/0**, `doctorWorkspace` **14/0**, `db:validate` **[OK]**.

### 0.2 Still open — and all of it is frontend

| Item | What the screen still needs | Backend |
|---|---|---|
| **Doctor availability page (2.1)** | A `/doctor/schedule` page plus `getAvailability`/`createAvailability`/`updateAvailability`/`createTimeOff`/`cancelTimeOff` in `src/lib/api/doctor.ts`. The endpoints are complete and audited; nothing calls them. | ready |
| **Cancel button (3.1)** | A dialog in `DetailsView.tsx` sending `{ version, cancellation_reason, notes }`. `staffApi.cancel` already exists. | ready |
| **Resend invitation (3.2)** | A control on `PatientDetails.tsx` shown when `accountStatus === "pending_activation"`. The register wizard already tells the user to use it. | ready |
| **Room field (3.3)** | A Room input in the check-in dialog; send `room` in the `checkIn` body. | ready |
| **Notification bell (3.4)** | Fetch `GET /api/notifications/unread-count`, badge, list, mark read. `notifyStaff()` already writes these rows. | ready |
| **Topbar search (3.5)** | Wire it, or narrow the placeholder. `listPatients({q})`, `listDoctors({search})`, `listAppointments({patient})` cover it. | ready |
| **Calendar range (4.1)** | Send `from`/`to` from the visible week/month instead of `limit: 200` with no range. | ready |

### 0.3 Deliberately not done

- **No demo appointments in `medora_db`.** You authorised availability only, so all behavioural verification ran on `medora_test`. The live dashboard still shows empty appointment panels until real bookings exist.
- **`pendingRequests` stays global (4.3).** It is a backlog figure next to day-scoped cards; scoping it would change the number the label promises. Left as a product decision.
- **`docs/dashboards/receptionist-dashboard-integration.md` untouched.** It still describes `/workspace` as the only page — it is frontend documentation, so it belongs with the frontend work.
- **`medora_test` retains 27 pre-existing fixture users** from earlier runs. `db:purge:fixtures --apply` aborts on a `report_versions` trigger (`published_version_id <NULL> does not exist`), which is a separate pre-existing defect in that script.

---

## 0.4 Original analysis (unchanged)

---

## 0. Verdict

The report is **substantially accurate about what it built**, and unusually honest about its own loose ends (§7). The backend is real: 27 mounted routes, 4 new services, migration `020` applied, 120/0 schema tests, 29/29 reception tests, `tsc` clean.

But the report's headline — *"Scope delivered: All phases … and frontend wiring (Phase 6)"* — is **not yet true**. Phase 6 delivered roughly 85% of the wiring. Three capabilities that the plan explicitly required are **absent from every screen** (cancel, resend invitation, room), one required surface was **silently dropped and never mentioned** (the notification bell), and the single most important user journey — booking an appointment — is **structurally impossible to complete** because no doctor availability exists and no UI can create it.

Nothing here contradicts the report's test numbers. The gap is between *"the endpoint works"* and *"the receptionist can do the job"*.

---

## 1. What is genuinely complete [verified]

| Area | Evidence |
|---|---|
| Migration `020` | `medora_db` at 20 migrations / 51 base tables; `medora_test` at 20 / 51 with `visit_type`, `room`, `waiting_at` present |
| Route surface | 27 routes mounted in `Backend/routes/staffRoutes.js`; all 26 endpoints from plan §6 present |
| Services | `staffService.js` (462), `staffPatientsService.js` (455), `staffSchedulingService.js` (504), `staffFollowUpService.js` (172), `doctorDirectory.js` (109) |
| Preview data removed | 3 files deleted; no `src/lib/receptionist/*preview*`; zero imports of `lib/mock` in the receptionist tree |
| Schema tests | `npm run test:schema` → **120 passed, 0 failed** |
| Offline + unit | `npm run test:offline` → **58/0**; `npm run test:unit` → **50/0** |
| Reception suite | `MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test npm run test:reception` → **29/0** |
| DBML drift | `npm run db:validate` → **[OK]**, 51 tables, 142 refs, 896 checks |
| Type safety | `npx tsc --noEmit` → **exit 0** |
| Pagination | Real server paging with `hasMore` + prev/next on both Appointments and Patients |
| Settings | `medora_reception_view` is written **and** read (`AppointmentsModule.tsx:104`) — the default-view setting genuinely works |
| No clinical leak | `staffService.js` joins only `users`/`patient_profiles`/`appointments`/`audit_logs`; test 29 asserts key absence recursively |

---

## 2. P0 — Blockers: the dashboard cannot do its job

### 2.1 No doctor availability exists, and nothing in the product can create it [verified]

This is the largest remaining item and it is **understated** in report §7 and §9.1, which frame it as "still needs seeding".

**Facts:**

- `medora_db.doctor_availability` = **0 rows**. `medora_db.appointments` = **0 rows**.
- The only writer is `POST /api/doctor/availability` (`Backend/routes/doctorRoutes.js:24`), gated to the **doctor** role.
- `src/lib/api/doctor.ts` exports **no availability function at all** (function list ends at `listConversations`, `getConversation`). The endpoints exist; no client can call them.
- `src/app/doctor/` has **no schedule or availability route** (`appointments`, `consultation`, `dashboard`, `medical-ai`, `patients`, `waiting-queue` only).
- The admin surface is **read-only**: `AvailabilityGrid` (`src/components/admin/doctors-staff/details/parts.tsx:297`) renders the windows and, when empty, the literal text *"No availability set for this member yet."* There is no editor.
- No seeder creates availability. `Backend/scripts/seed-demo-workforce.js` provisions users only; `seed-reception-demo.js` was deleted per your decision.

**Consequence:** `GET /api/staff/availability/slots` correctly returns `[]`. Step 3 of `BookingWizard` is permanently empty. **No appointment can be created from any screen, by any role** — the receptionist wizard and the patient booking flow are both dead-ended. Every other screen then stays empty too, because there is nothing to list.

**Remaining work — pick one, in this order of preference:**

| Option | Work | Trade-off |
|---|---|---|
| **A (recommended, real fix)** | Build a doctor-side availability editor: `src/app/doctor/schedule/page.tsx` + availability functions in `src/lib/api/doctor.ts` (`getAvailability`, `createAvailability`, `updateAvailability`, `createTimeOff`, `cancelTimeOff`). The endpoints, validation and audit already exist; this is UI only. | Larger, but unblocks the whole product, not just reception. This is finding #1 of the backend audit. |
| **B (fastest to demo)** | Reinstate an opt-in `Backend/scripts/seed-availability.js --confirm` that writes weekly windows for the existing demo doctors via the same service, refusing without `--confirm`. | Gives a working demo in an hour, but a real clinic still cannot configure hours. |
| **C** | Add an admin write path (edit availability from `MemberDetails`). | Third place to maintain the same rules; only worth it if admins really own rosters. |

**Acceptance:** a doctor's weekly windows can be created from the product; `GET /api/staff/availability/slots` returns non-empty for that doctor and date; the receptionist wizard completes a booking end to end.

### 2.2 Zero appointments means nothing has been proven against real data [verified]

The 29 reception tests run against `medora_test` with fixtures that are rolled back. `medora_db` holds **0 appointments, 0 notes, 0 follow-ups**. No screen has ever rendered a real row outside a transaction.

**Remaining work:** after 2.1, book ~10 appointments across today / +1 / −2 days covering `confirmed`, `checked_in`, `waiting`, `in_progress`, `completed`, `no_show`; then walk all eight routes in light and dark mode and confirm the Overview's four queue buckets sum to today's live visits. This is the manual smoke that plan §14.3 required and the report does not claim to have done.

---

## 3. P1 — Plan scope that exists in the API but not on screen

These are not "nice to have": each was named in plan §12 and each leaves a receptionist unable to complete a normal front-desk task.

### 3.1 Cancel has no UI — the only way to cancel is to lie [verified]

- Backend: `POST /api/staff/appointments/:id/cancel` (`staffRoutes.js:47`), `cancelAppointment` (`staffSchedulingService.js:497`), `CANCEL_ALLOWED_FROM = [requested, pending_confirmation, confirmed]`.
- Client: `staffApi.cancel` exists (`src/lib/api/staff.ts:385`).
- **Call sites: 0.** `DetailsView.tsx` wires confirm (253), check-in (266), no-show (297), reschedule (283), wait (109), start (114), complete (119), add-note (311) — **and not cancel**.
- Report §6 lists the wired actions and omits cancel without comment.

**Why it matters:** a patient phones to cancel. The receptionist's only available action on a `confirmed` row is **No-show**, which writes `no_show` instead of `cancelled`. The dashboard keeps separate `noShowsToday` and `cancelledToday` counters (`staffService.js:143-148`), so the clinic's own reporting becomes wrong, and the patient's record says they failed to attend when they actually cancelled in advance.

**Remaining work:** add a `cancel` dialog to `DetailsView` with a `CANCEL_REASONS` select + optional note, sending `{ version, cancellation_reason, notes }`; surface `409 version_conflict` by reloading. Mirror the existing `no-show` dialog shape so the UI stays consistent.

**Acceptance:** a `confirmed` appointment can be cancelled from the UI; the row reads `cancelled`; `cancelled_at` / `cancelled_by_user_id` / `cancellation_reason` are set; `noShowsToday` does not increment.

### 3.2 "Resend invitation" is promised by the UI and does not exist [verified]

- Backend: `POST /api/staff/patients/:id/invitations` (`staffRoutes.js:33`), `resendInvitation` (`staffPatientsService.js:383`), covered by tests.
- Client: `staffApi.resendInvitation` (`staff.ts:300`).
- **Call sites: 0.** `PatientDetails.tsx` (332 lines) has Edit, Book, tabs and a reload — no resend control.
- Meanwhile `RegisterPatientWizard.tsx:58-60` shows, verbatim:
  - *"Mail is not configured on this server, so no activation email was sent. Use 'Resend invitation' on the patient record once mail is available."*
  - *"The account was created but the activation email could not be delivered. Use 'Resend invitation' on the patient record."*

**Why it matters:** the product instructs the receptionist to use an action that was never built. A patient registered during a mail outage is stranded in `pending_activation` with no in-workspace recovery. The only alternative is an admin with `staff_accounts.invite` (`adminRoutes.js:60`) — a staff-account permission being used to rescue a patient — or direct SQL.

**Remaining work:** add a "Resend invitation" action on `PatientDetails`, visible only when `accountStatus === "pending_activation"`, calling `staffApi.resendInvitation(id)` and reporting `invitation.sent` / `invitation.reason` with the same honest copy the wizard already uses. Handle `409 invitation_not_applicable` by refreshing.

**Acceptance:** a pending-activation patient can be re-invited from the record; success and failure both show truthful state; no `previewUrl` or token ever reaches the UI.

### 3.3 `appointments.room` can never be populated [verified]

- Column added by `020`; serialized at `patientSerializers.js:150`; accepted by staff create (`staffSchedulingService.js:89`) and reschedule (`:227`).
- The booking wizard sends `patient_id`, `doctor_id`, `consultation_type`, `visit_type`, `scheduled_start_at`, `scheduled_end_at`, `reason` — **no `room`** (`BookingWizard.tsx:202-210`).
- Check-in does not accept a room: `grep -n room Backend/services/schedulingService.js` returns **nothing**, despite plan §6.3 saying check-in "accepts optional `room`".
- The only place room appears is a display line: `DetailsView.tsx:182` → `appointment.room ?? "—"`.

**Why it matters:** plan decision #1 promised *"the approved UI keeps every field it shows today"*. The approved design showed "Room 2" on every row; the live UI will show "—" on every row, forever. A front-desk system that cannot record which room a patient was sent to is missing an operational field, not a cosmetic one.

**Remaining work:** choose one write point — (a) a Room input in the booking wizard step 4, (b) a Room field in the check-in dialog plus `room` support in `schedulingService.staffCheckIn`, or (c) both. Then confirm the value survives reload and appears in `DetailsView` and the queue.

**Acceptance:** a room entered at check-in (or booking) persists and renders on the appointment detail.

### 3.4 The notification bell was dropped from Phase 6 and never reported [verified]

- Plan §12: *"`ReceptionistTopbar.tsx` | Bell wired to `/api/notifications` + unread count."*
- `src/components/receptionist/ReceptionistTopbar.tsx:100-102` still renders: *"No notifications yet. Front-desk alerts will appear here once they are wired up."*
- `ReceptionistTopbar.tsx` is **absent from `git status`** — it was never touched by this work.
- The backend is ready: `/api/notifications` is `requireAuth` only (`notificationRoutes.js`), so a receptionist session already has access to `GET /`, `GET /unread-count`, `PATCH /:id/read`.

**Why it matters:** `notifyStaff()` fires on patient-side requests, reschedules and cancellations (plan §10). The bell is the only channel that surfaces those to the desk. It is currently a dead control whose copy admits it is dead — and the report's §7 lists three other "coming soon" actions but not this one.

**Remaining work:** add `notifications` functions to `src/lib/api/staff.ts` (or a shared client), fetch unread count on mount and after each mutation, render a badge, list items in the existing `Popover`, and mark-read on click.

**Acceptance:** a patient-side booking request produces a badge on the receptionist bell within one refresh; opening an item marks it read and decrements the count.

### 3.5 The topbar search box does nothing [verified]

`ReceptionistTopbar.tsx:53-61` binds `value={query}` and `onChange`, plus a ⌘K focus shortcut. There is **no submit handler, no results panel, no navigation**. The placeholder promises *"Search for patients, doctors, or appointments…"* and the file's own comment claims it "deliberately searches patients, doctors and appointments".

**Remaining work:** either wire it (debounced `staffApi.listPatients({ q })` + `listAppointments({ patient })` into a results popover, navigating to the record) or remove the promise from the placeholder and comment. Leaving an inert search field in the primary chrome is worse than having none.

---

## 4. P2 — Correctness defects in what was delivered

### 4.1 The calendar is a 200-row slice, not a date range [verified]

`AppointmentsModule.tsx:420`:

```ts
const all = useAppointments({ limit: 200 });   // no from / to, no tab
```

`listStaffAppointments` defaults to `tab = "all"` and orders **descending**:

```sql
ORDER BY COALESCE(a.scheduled_start_at, a.requested_start_at) DESC NULLS LAST
LIMIT $9 OFFSET $10        -- Backend/services/schedulingService.js:855
```

So the calendar receives the **200 latest-starting** appointments in the database and then filters them client-side by week.

**Consequences:**
- Browsing **backwards** (last week, last month) renders an empty grid, because the newest 200 are all in the future once the clinic has more than 200 bookings.
- Forward navigation silently truncates at row 200.
- The backend already accepts `from` / `to` for exactly this purpose (`schedulingService.js:786-787`, applied at `:825-828`) and the frontend **never sends them**.

Report §6 claims *"The calendar reads a separate unfiltered slice so navigating to another week shows real rows."* That is true only near the top of a descending list; it is not true for the past, and it degrades silently as data grows.

**Remaining work:** compute the visible week/month window in the clinic timezone and call `useAppointments({ from, to, limit: 200 })` (or a dedicated `useCalendar` hook), refetching when `anchor`/`range` change. `pagination()` caps `limit` at 200, so page with `offset` while `hasMore` rather than asking for more. Remove the client-side week filter or keep it only as a safety net.

**Acceptance:** navigating to last week shows last week's appointments; a week with more than 200 bookings renders all of them.

### 4.2 The `today`/`queue` tabs still resolve "today" in the database session timezone [verified]

`staffService.getDashboard` was correctly fixed to use `dayWindow()` in the clinic timezone. `listStaffAppointments` was not:

```sql
today: COALESCE(...) >= ($8::date)
       AND COALESCE(...) < ($8::date + interval '1 day')   -- schedulingService.js:836-837
queue: same predicates                                     -- :844-846
```

`$8` is a **date string**; comparing `timestamptz >= date` casts the date to midnight in the **session** `TimeZone`. That is the precise defect the report says it fixed.

It is currently invisible because the session and every clinic happen to agree:

```
session TimeZone : Africa/Cairo
clinic timezones : Children's Clinic / Main Hospital / West Clinic → all Africa/Cairo
```

The moment a location in another timezone is added, or the database is moved to a host defaulting to UTC, the Today and Queue tabs shift by the offset while the Overview does not.

**Related inconsistency in the same function:** `listStaffAppointments` calls `resolveStaffTimezone()` with **no argument** (`:833`), so it falls back to "first active clinic by name". `getDashboard` passes `actorId` (`staffService.js:71-73`), so it uses the **staff member's own location**. The code comment claims the helper is *"Shared with schedulingService so the Overview and the appointments list can never disagree about which day 'today' is"* — but they are called with different arguments, so they can.

**Remaining work:** pass `actorId` through `listStaffAppointments` (it is already available from the route context) and replace the `$8::date` comparisons with explicit UTC bounds computed by the same `dayWindow()` helper, bound as `timestamptz` parameters. Same for the `date`, `from` and `to` filters.

**Acceptance:** a test that sets a clinic timezone different from the session timezone and asserts a 23:30-local appointment lands in the correct tab. (See 5.2 — the existing test does not do this.)

### 4.3 Minor: the four Overview stat cards mix scopes

`todayTotal`, `checkedIn`, `waiting`, `inConsultation`, `completedToday`, `noShowsToday`, `cancelledToday` are all day-scoped, but `pendingRequests` is **global** (`staffService.js:127-128`, no date predicate). A card labelled "Pending Requests" sitting beside "Today's Total" invites the reading that both are today. Defensible as a backlog figure — but it should be labelled "Pending Requests (all)" or scoped, deliberately.

---

## 5. P3 — Test and CI hardening

### 5.1 The new suite is not in the default test command [verified]

`Backend/package.json`:

```json
"test": "node --test tests/auth.test.js … tests/doctorWorkspace.test.js"
```

`tests/reception.test.js` is **absent**. The 29 tests only run via `npm run test:reception`, which is not part of `npm test`, `test:db` or `test:new`.

### 5.2 Without two env vars the suite is green while testing nothing [verified]

```
$ npm run test:reception
# tests 29  # pass 0  # fail 0  # skipped 29   → exit 0
```

A CI job that forgets `MEDORA_RUN_DB_TESTS=1` and `MEDORA_TEST_DB_NAME` reports success. Report §9.4 acknowledges the skip but not that it exits **0**, which is what makes it dangerous.

**Remaining work:** add `test:reception` to the `test` script (or a `test:all`), and make the suite **fail** rather than skip when `CI=true` and the env vars are missing. Better still, have it create and migrate its own disposable database so it cannot silently detach.

### 5.3 The timezone test does not test the timezone [verified]

`tests/reception.test.js:709-721`, named *"an appointment at 23:30 clinic-local is counted on the correct local day"*, asserts only:

```js
assert.equal(res.body.dashboard.timezone, timezone);
assert.match(res.body.dashboard.today, /^\d{4}-\d{2}-\d{2}$/);
```

It never creates a 23:30 appointment and never asserts a bucket count. The report cites this as coverage of *"clinic-timezone day resolution"*; it is coverage of a string format.

**Remaining work:** insert an appointment at 23:30 clinic-local (and one at 00:30 the next day), with the session timezone deliberately set to UTC, then assert the dashboard bucket and the `tab=today` list both include only the correct one.

### 5.4 Missing negative coverage for the endpoints added last

The suite covers registration, booking, wait, cancel-from-waiting and reschedule-from-waiting. It does **not** assert: cancel from `confirmed` succeeds and writes `cancelled`; `POST /patients/:id/invitations` returns `409 invitation_not_applicable` on an active account; `PATCH /patients/:id` rejects an unknown field (the service has the allowlist, the test list does not name it); the calendar's `from`/`to` range filters.

---

## 6. Documentation drift

| File | Problem | Action |
|---|---|---|
| `docs/dashboards/receptionist-dashboard-integration.md` | Describes a world that no longer exists: *"the only existing page, `src/app/workspace/page.tsx`"*, *"`src/lib/api/staff.ts` does not exist"*, *"13 staff endpoints"*, *"no operational frontend pages exist yet"*. There are now 8 routes, a 27-method client and 27 endpoints. | Rewrite or delete. It is actively misleading to anyone reading the docs folder. |
| `BACKEND_COMPLETION_AUDIT.md` (untracked) | Still scores the receptionist surface at **13 endpoints / 21%** and states that `medora_test` is *"four migrations behind"* and *"all 9 database-backed test suites are unrunnable"*. I verified `medora_test` is at **20 migrations / 51 tables**, identical to `medora_db`, and the suite runs 29/0. | Re-score §6 and strike finding #2, or mark the file superseded by the implementation report. |
| `database/migrations/020_reception_operations.sql` | Stale comment naming the deleted `scripts/seed-reception-demo.js` (report §7, acknowledged). | Leave `020` alone — editing an applied migration breaks its checksum. Correct it in the next migration's header comment or in the data dictionary. |
| `RECEPTIONIST_BACKEND_IMPLEMENTATION_REPORT.md` §7 | *"Three sidebar/topbar actions still show a 'coming soon' notice (Contact Support, and two navigation placeholders)."* There are **two**: `Contact Support` (`ReceptionistSidebar.tsx:183`) and `Doctor calendar` (`OverviewSections.tsx:479`). All six sidebar items have `href`s, so there are no navigation placeholders. | Correct the count; add the bell as the third genuinely-unwired control. |

---

## 7. Housekeeping and open decisions

| # | Item | Status / action |
|---|---|---|
| 1 | `medora_test` exists on the server | Acknowledged in report §7. Decide: keep for CI (recommended once 5.1/5.2 are fixed) or `DROP DATABASE medora_test`. Nothing points at it unless both env vars are set. |
| 2 | `MAIL_PROVIDER=smtp` must stay set | Already true; the Resend key is still in `Backend/.env` and wins when the variable is unset. Worth a comment in `.env.example` so it is not lost on the next clone. |
| 3 | Three Delivery Status Notifications in the sender mailbox | Harmless artifacts from `@medora.example` addresses. No action. |
| 4 | Doctor photos | No storage exists; initials fallback is correct. Remains a separate storage decision (plan §18.2). |
| 5 | Unused client methods | `staffApi.schedule` (PATCH `/schedule`) and `staffApi.updateInternalNotes` have **0 call sites**. Both are deliberately-kept legacy paths — document that, or remove them so the client matches the screens. |
| 6 | `next lint` / `next build` | Report claims clean. Not re-run in this pass (the sandbox holds `.next/trace` during dev). Worth one clean `npm run build` before submission. |

---

## 8. Corrections to specific report claims

| Report claim | Reality |
|---|---|
| §5 *"Phase 6 — frontend wiring (complete)"* | Cancel, resend invitation and room are unwired; the bell was never started. |
| §6 *"Details view wires confirm, check-in, wait, start, complete, no-show, reschedule and append-only notes"* | Accurate as written — but the omission of **cancel** is the story, and plan §12 required it. |
| §6 *"The calendar reads a separate unfiltered slice so navigating to another week shows real rows"* | Only forward, and only within the newest 200 rows (4.1). |
| §4 *"All four buckets now share one clinic-day window"* | True of the dashboard's four queue buckets. The list's `today`/`queue` tabs use a session-timezone `date` cast (4.2). |
| §5 *"clinic-timezone day resolution"* covered by tests | The test asserts a string format only (5.3). |
| §3 *"16 endpoints added (27 mounted on `/api/staff`)"* | 27 mounted minus the 13 that existed = **14** added. Minor arithmetic slip. |
| §7 *"three … coming soon"* | Two (6.4). |

---

## 9. Suggested order

1. **Doctor availability** (2.1, option A or B) — nothing else can be tested until slots exist.
2. **Cancel** (3.1) — the only wrong-data bug in the set; every cancelled appointment is currently recorded as a no-show.
3. **Resend invitation** (3.2) — the UI currently instructs users to click something that is not there.
4. **Calendar range** (4.1) + **timezone bounds** (4.2) — both are silent-wrongness bugs that get worse with data.
5. **Bell** (3.4) and **search** (3.5) — the two dead controls in the primary chrome.
6. **Room** (3.3) — schema and serializer already support it; pick a write point.
7. **CI hardening** (5.1–5.3) — before the next round of changes, not after.
8. **Documentation** (§6) and **smoke test** (2.2).

### Definition of done for the remaining work

1. A doctor's availability can be created from the product, and a receptionist completes a booking end to end against `medora_db`.
2. Cancel, resend invitation and room are each reachable from a screen and persist correctly.
3. The bell shows a real unread count; the search field either works or stops promising.
4. The calendar is date-range scoped and correct for past weeks.
5. `tab=today` and `tab=queue` are correct when the clinic timezone differs from the database session timezone, and a test proves it.
6. `npm test` includes the reception suite; a missing env var fails in CI instead of skipping to green.
7. No document in the repo still describes the receptionist workspace as preview-only.
