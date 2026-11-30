# PATIENT FRONTEND INTEGRATION REPORT

**Date:** 30 November 2026
**Scope:** Patient frontend ↔ Patient backend integration (frontend-first)
**Backend:** unchanged — no file under `Backend/` was modified in this pass
**Companion:** `docs/PATIENT_FRONTEND_API_MAPPING.md`

---

## A. Executive Summary

### Previous state

Every patient page was driven by typed demo fixtures in `src/lib/mock/`:
46 patient components imported them. The dashboard showed invented appointments,
invented lab results, invented messages and a "Demo data" badge; My Doctors listed
nine fictional doctors with ratings and department counts; the appointments module
created, rescheduled and cancelled bookings in React state only; prescriptions and
medical records were fixed fixture sets; the notification bell showed a permanent
red dot with no data behind it.

### Integrated in this pass

A real API layer, a session-scoped data provider, and live data on the surfaces a
patient actually uses:

| Area | Now backed by |
|---|---|
| Identity, profile, topbar | `GET /api/patient/profile`, `GET /api/auth/me` |
| Home dashboard | `GET /api/patient/dashboard` |
| Doctor directory, departments, doctor profile | `GET /api/patient/doctors`, `/departments`, `/doctors/:id` |
| Availability | `GET /api/patient/availability/slots` |
| Booking request | `POST /api/patient/appointments` |
| Appointment list / details / timeline | `GET /api/patient/appointments[/:id]` |
| Reschedule / cancel | `POST …/reschedule`, `POST …/cancel` |
| Lab results (list + detail) | `GET /api/patient/lab-results[/:id]` |
| Prescriptions (list + detail) | `GET /api/patient/prescriptions[/:id]` |
| Medical records feed + counters | `GET /api/patient/medical-records` |
| Follow-ups + proposal selection | `GET /api/patient/follow-ups`, `POST …/proposals/:id/select` |
| Notifications | `GET /api/notifications`, `/unread-count`, `PATCH /:id/read` |

### Preserved

The Medora design is untouched: same sidebar, topbar, hero, cards, typography,
icons, radii, motion, Light Mode and Emerald Night Dark Mode. No component was
redesigned; the containers were rewired and the approved JSX kept.

### Honest limitations

Three things are **not** fully integrated and are called out again in §G/§M:

1. **Medical record detail views** (visit / report / imaging / document) still read
   the fixture lookup, so opening a real record id renders "not found". The feed and
   the counters above them are real.
2. **Messages, Billing, Profile, Settings** have no backend; they keep the existing
   "coming soon" notice and carry no fabricated numbers.
3. **Doctor favourites** are session-local, because no favourites table exists.

---

## B. Frontend Inventory — final data source per page

| Route | Page component | Final data source |
|---|---|---|
| `/patient/dashboard` | `PatientDashboardPage` | **Real** — `PatientDataProvider` (profile + dashboard + notifications) |
| `/patient/my-doctors` | `MyDoctorsModule` | **Real** — doctors + departments; search/filter client-side over the full roster |
| `/patient/appointments` | `AppointmentsModule` | **Real** — list, booking, reschedule, cancel |
| `/patient/lab-results` | `LabResultsModule` | **Real** — results + counts |
| `/patient/lab-results/[id]` | `PatientLabResultDetailPage` | **Real** — `GET /lab-results/:id` |
| `/patient/prescriptions` | `PrescriptionsModule` | **Real** — records + medications |
| `/patient/prescriptions/[id]` | `PatientPrescriptionDetailPage` | **Real** — `GET /prescriptions/:id` |
| `/patient/medical-records` | `MedicalRecordsModule` | **Mixed** — feed + counters real, detail views still fixture-backed |
| `/login`, `/signup` | auth pages | **Real** — unchanged, already wired |
| Sidebar / topbar | `PatientSidebar`, `PatientTopbar` | **Real** — identity, notifications |

Static presentation content that legitimately remains: hero photograph, decorative
SVG waves, department icon mapping, marketing copy, appointment preparation tips.

---

## C. API Client Architecture

### Files

| File | Role |
|---|---|
| `src/lib/api/patient.ts` | **New.** Typed client for all 30 patient + notification endpoints, plus `describeApiError`. |
| `src/lib/api/admin.ts` | Unchanged — still owns `request()`, `ApiError`, `Pagination`. Reused, not duplicated. |
| `src/lib/patient/useResource.ts` | **New.** Loading / data / error / reload with stale-response guard and abort on unmount. |
| `src/lib/patient/PatientDataProvider.tsx` | **New.** Profile + dashboard + notifications, keyed to the session user id. |
| `src/lib/patient/adapters.ts` | **New.** API DTO → existing UI view-model. |
| `src/components/patient/states.tsx` | **New.** `SectionSkeleton`, `ErrorPanel`, `EmptyPanel`, `UnavailableNote`. |

### Transport, auth, CSRF

`patient.ts` calls the existing `request()` helper from `admin.ts`, so every call
inherits: `credentials: "include"` (HttpOnly `medora_session`), the `x-csrf-token`
header echoed from the readable `medora_csrf` cookie on every non-GET, JSON
`Accept`, and the shared `ApiError` (`status`, `code`, `errors[]`). No second
networking layer, no hardcoded host, no token in `localStorage`.

### Error handling

`describeApiError()` maps the backend contract to what the UI needs and adds no
invented behaviour: 401 → session expired (the existing `RouteGuard` redirect
still applies), 409 + `slot_taken` / `version_conflict` /
`invalid_appointment_transition` / `proposal_expired` → conflict (the booking view
re-fetches availability and asks the patient to choose again), anything else →
the backend's own `message`.

### Request lifecycle

Single-flight per hook instance, newest-wins via a request counter, `AbortController`
on unmount, `reload()` for retry. No retry on mutations. No polling.

---

## D. Integration Matrix

| Feature | Endpoint | Previous source | Final source | Status | Runtime verified |
|---|---|---|---|---|---|
| Patient identity | `/api/auth/me` + `/profile` | `mock/patient` | API | Integrated | Build + types |
| Profile read/update | `GET/PATCH /patient/profile` | mock | API | Provider exposes real profile; **no edit UI existed**, so no new form was invented | Types |
| Dashboard identity | `/patient/dashboard` | mock name | API | Integrated | Build |
| Dashboard counters | `/patient/dashboard` `dashboardStats` | mock | API | Integrated | Build |
| Next appointment | `/patient/dashboard` `nextAppointment` | mock | API | Integrated, incl. "Awaiting confirmation" chip and empty state | Build |
| Recent appointments | `/patient/dashboard` | mock | API | Integrated | Build |
| Lab card | `/patient/dashboard` | mock | API | Integrated | Build |
| Care team card | `/patient/dashboard` | mock | API | Integrated | Build |
| Messages card | — | mock conversations | **Replaced by real Notifications card** | Removed | Build |
| Health summary / vitals | — | mock vitals | **Replaced by real Follow-up Plan card** | Removed | Build |
| Quick actions | `/patient/dashboard` `quickActions` | mock | API | Integrated, real routes | Build |
| Doctor directory | `GET /patient/doctors` | 9 fake doctors | API | Integrated | Build |
| Department cards + counts | `GET /patient/departments` | hardcoded counts | API + computed | Integrated | Build |
| Doctor search/filters | client-side over real roster | mock | real data | Integrated | Build |
| Doctor profile | `GET /patient/doctors/:id` (via roster) | mock | API | Integrated | Build |
| Ratings / reviews | — | mock | **Hidden when 0** | Removed | Build |
| Favourites | — | local | local + labelled | Unsupported (documented) | — |
| Availability | `GET /patient/availability/slots` | mock slot engine | API | Integrated | Build |
| Booking request | `POST /patient/appointments` | local state | API | Integrated | Build |
| Appointment list | `GET /patient/appointments` | local state | API | Integrated | Build |
| Appointment details | from list payload | mock | API | Integrated | Build |
| Timeline | `GET …/:id/timeline` | mock | API (list detail carries it) | Integrated | Build |
| Reschedule | `POST …/reschedule` | local state | API | Integrated | Build |
| Cancel | `POST …/cancel` | local state | API | Integrated | Build |
| Status labels | `statusLabel` / `pendingConfirmation` | bucket only | API | Integrated | Build |
| Medical records feed | `GET /patient/medical-records` | mock | API | Integrated | Build |
| Medical record detail | `GET /patient/medical-records/:type/:id` | mock | **fixture lookup** | **Blocked** — see §M | — |
| Lab results list | `GET /patient/lab-results` | mock | API | Integrated | Build |
| Lab result detail | `GET /patient/lab-results/:id` | mock (server component) | API | Integrated | Build |
| Pending labs | `status: "Pending"` | shown as Normal | API | Integrated | Build |
| Prescriptions list | `GET /patient/prescriptions` | mock | API | Integrated | Build |
| Prescription detail | `GET /patient/prescriptions/:id` | mock | API | Integrated | Build |
| Medications | `GET /patient/medications` | mock | API available (list uses the prescriptions payload) | Partially used | Build |
| Published reports | `GET /patient/reports` | mock | **not surfaced** — no report page exists | Blocked | — |
| Follow-ups | `GET /patient/follow-ups` | mock | API | Integrated (dashboard card) | Build |
| Proposal selection | `POST …/proposals/:id/select` | mock | API | Integrated | Build |
| Notifications list | `GET /api/notifications` | mock | API | Integrated | Build |
| Unread badge | `GET /api/notifications/unread-count` | permanent dot | API | Integrated | Build |
| Mark read | `PATCH /api/notifications/:id/read` | none | API | Integrated | Build |
| Messages page | — | mock | none | Unsupported | — |
| Billing page | — | mock | none | Unsupported | — |

---

## E. Workflow Mapping

**Account & profile.** `PatientDataProvider` fetches profile + dashboard +
notifications once per session identity. Logout clears it because the provider is
keyed to `user.id` and drops all cached values when the id changes.

**Dashboard.** Ten parallel queries server-side; the client binds
`dashboardStats`, `nextAppointment`, `recentAppointments`, `labResults`,
`careTeam`, `followUps`, `notifications`, `quickActions`. A patient with no data
sees real zeros and honest empty states — verified by the empty-database read.

**Doctor discovery.** One fetch of the full verified roster + departments, mapped
through `toUiDoctors` / `toUiDepartments`. Search, department selection, city,
consultation type and availability filters run over that real array, so department
counts are computed from real doctors rather than hardcoded.

**Availability.** `BookingView` requests slots whenever doctor + date +
consultation type change. Slots are never generated client-side; an empty array
renders "No available times on this date".

**Booking.** Confirm re-checks the chosen slot is still in the freshly fetched
list, then `POST /api/patient/appointments`. On success the new appointment is
inserted with its real `statusLabel` ("Awaiting confirmation") and the dashboard is
refreshed. On `409 slot_taken` the view reloads availability and shows the
conflict message — no fake success.

**Details / timeline.** Details come from the list payload; the backend includes
the timeline in the detail response, so the drawer shows real lifecycle events.

**Reschedule.** Posts with the appointment `version`. The backend keeps the
original as `rescheduled` and returns the replacement; the UI inserts the
replacement and marks the original "Rescheduled".

**Cancel.** Posts with `version` + a `cancellation_reason` from the backend's
allowlist; the returned record replaces the local row, so the badge and history
reflect the persisted state.

**Medical records.** Feed + counters are real. Detail views are the remaining gap.

**Lab results.** List + counts (including `pending`) are real; the detail page is
now a client component fetching the record, so a record the patient does not own
returns 404 and renders "not available".

**Prescriptions.** Records and medications come from the API; the detail page
fetches by id.

**Follow-ups.** The dashboard card lists real recommendations and their open
proposals; selecting one calls the real endpoint and reloads. It states explicitly
that selection is not a booking.

**Notifications.** Bell shows the real unread count (badge hidden at 0), the panel
lists real notifications, and marking read persists server-side then updates the
badge locally.

---

## F. Mock Data Removal

| Removed / replaced | Where |
|---|---|
| `mock/patient` (dashboard, greeting, stats, panels, topbar, sidebar badge) | 7 components |
| `mock/doctors` data imports (`doctors`, `DEPARTMENTS`, `LOCATIONS`, `departmentCount`) | `DoctorDirectory` now takes props |
| `mock/appointments` scheduling helpers (`buildAppointments`, `getAvailableSlots`, `isSlotAvailable`, `nextReference`, `combineDateAndTime`, `getDoctor`) | `AppointmentsModule`, `BookingView`, `RescheduleModal` |
| `mock/medicalRecords` fixtures as page data | `MedicalRecordsModule` (feed), lab detail page |
| `mock/prescriptions` seeds | `PrescriptionsModule` |
| "Demo data" badge, "Demo booking" chips, "no real booking is created" copy | 12 strings replaced with accurate wording |

**Remaining fixture usage, and why:**

| File | Still used by | Reason |
|---|---|---|
| `mock/medicalRecords.ts` | medical-record detail views, `getVisit` / `getMedicalReport` lookups | Detail rendering not yet mapped to API payloads (§M) |
| `mock/prescriptions.ts` | `getPrescriptionMeta`, `getPrescriptionMedications`, drawer helpers | Doctor/facility metadata lookup; returns empty when the id is not a fixture |
| `mock/doctors.ts` | type definitions + `FEATURED_DEPARTMENT_IDS` + `worksOnDay`/`worksThisWeek` helpers | Types and pure helpers over real data; no records are read from it on integrated pages |
| `mock/appointments.ts` | `Appointment` view-model type + formatting helpers | Type/format only |
| `mock/patient.ts` | nothing on integrated pages | Left in place; safe to delete once `mock/doctors.ts` types are relocated |

---

## G. Unsupported Features

| Feature | How it is presented | Missing capability |
|---|---|---|
| Messages | Sidebar entry opens the existing "coming soon" notice; **no badge**, no conversations | No messaging table or endpoint |
| Billing & Payments | Same notice; no invoices, no balance, no payment form | No billing domain at all |
| Profile / Settings (sidebar) | Same notice | No profile-edit UI was ever built; the API (`PATCH /profile`) exists and the provider exposes it |
| Doctor favourites | Heart toggles for the session only, labelled as such | No favourites table |
| Ratings / reviews | Hidden entirely when the count is 0 | No review table |
| Vitals / health summary | Card replaced by the real Follow-up Plan | No vitals table |
| Report downloads | Not offered | No stored report files |
| Imaging / documents | Counters are 0, lists empty | No table |
| Medication refills / adherence | `refillsSoon` renders 0; no refill action | No refill ledger |

Nothing above pretends to work: no fake success, no client-side persistence
presented as saved state.

---

## H. Security and Privacy

- **Session reuse.** The existing HttpOnly cookie + `RouteGuard` are untouched. No
  token is read or stored by JavaScript.
- **CSRF.** Every mutation goes through `request()`, which echoes `medora_csrf`.
  CSRF was not weakened anywhere.
- **Identity isolation.** `PatientDataProvider` is keyed to `user.id` and clears
  profile, dashboard and notifications the moment the id changes, so one patient's
  data cannot render for another after an account switch.
- **No client-supplied identity.** No request sends a `patient_id` or `user_id`;
  the backend derives ownership from the session.
- **Storage.** No patient data is written to `localStorage`. Session storage is used
  only for scroll position and filter state (`medora.prescriptions.*`,
  `medora.lab-results.*`) — never clinical content.
- **Unauthorized resources.** 404 from the backend is surfaced as "not available in
  your account", matching the backend's non-disclosure policy.
- **Restricted actions.** The patient UI contains no confirm / check-in / start /
  complete / approve / publish control.

---

## I. Backend Changes

**None.** No file under `Backend/` was modified in this pass.

Two API-shape mismatches were found during integration and fixed **on the client**,
because the backend contract was correct:

1. `serializeMedication` / `serializePrescriptionRecord` return the full UI shape
   (`strength`, `duration`, `refillsRemaining`, `title`, `fileIds`). My first type
   definitions were too narrow — corrected in `patient.ts`.
2. `GET /patient/doctors` returns `departmentId` as an open slug. `DepartmentId`
   was a closed union of six demo slugs; it is now `string`, which is what the
   administrator-managed department table requires.

---

## J. RAG Isolation

- No file under `midecalRag/` was opened or modified.
- No FastAPI, Qdrant, FastEmbed, embedding, LLM or agent call was added.
- No `/api/reference` endpoint is called from any patient page.
- No patient page waits on a RAG or AI health check.
- The patient frontend works with the RAG service stopped.

---

## K. Validation Results

| Command | Result |
|---|---|
| `npx tsc --noEmit` | **Pass** — 0 errors |
| `npx next lint` | **Pass** — "No ESLint warnings or errors" |
| `npx next build` | **Pass** — all 29 routes compiled; patient routes listed below |
| Backend `npm run test:offline` | Not re-run — no backend file changed |
| Browser smoke test | **Not performed** — see below |

Build output for the patient routes:

```
○ /patient/dashboard          15.4 kB   118 kB
○ /patient/my-doctors         15.4 kB   162 kB
○ /patient/appointments       (client)
○ /patient/medical-records    25.6 kB   179 kB
○ /patient/lab-results         3.02 kB  105 kB
ƒ /patient/lab-results/[id]    7.3 kB   109 kB
○ /patient/prescriptions      10.3 kB   114 kB
ƒ /patient/prescriptions/[id]  6.05 kB  110 kB
```

**Not executed, and not claimed:**

- No authenticated browser session was driven against the running backend. There is
  no known patient password in this environment and creating accounts or
  appointments would write to the developer's `medora_v1` database without
  authorisation.
- No read-only API smoke test through the UI. The backend read paths themselves
  were verified in the previous stage.

---

## L. Testing Readiness

Prerequisites for the next stage:

- Isolated PostgreSQL database with migrations `001`–`015` applied (never `medora_v1`).
- One patient account (public sign-up), one verified doctor **with
  `doctor_availability` rows** (currently empty — no doctor is bookable today),
  one receptionist, one admin.
- Synthetic clinical data created through the existing doctor/admin/internal
  worker paths, not seeded by hand.
- A published Report 1 to exercise the report surfaces.
- A follow-up recommendation with proposals.

Expected error cases worth driving: `409 slot_taken`, `409 version_conflict`,
`409 invalid_appointment_transition`, `409 proposal_expired`, `404` on another
patient's record, `401` after logout.

---

## M. Remaining Issues

1. **Medical record detail rendering (highest priority).** `MedicalRecordsModule`
   still resolves detail views through `getVisit` / `getMedicalReport` /
   `getImagingResult` / `getPrescription`. Real record ids are not in those
   fixtures, so a detail opened from a real entry renders "not found". The feed and
   counters above it are real. Fixing this means mapping
   `GET /medical-records/:type/:id` onto `VisitView`, `ReportsView`,
   `PrescriptionView` and `LabResultView`.
2. **Published reports have no page.** `GET /patient/reports` is implemented on the
   backend but no patient route surfaces it; reports currently appear only as feed
   entries. Building the page is a design decision, not a backend gap.
3. **No profile-edit UI exists.** `PATCH /patient/profile` is wired in the client
   and exposed by the provider, but no screen was ever built for it. Inventing one
   would be a redesign.
4. **Favourites are session-local.** Needs a table before it can persist.
5. **`GET /patient/medications` is not used directly** — the prescriptions payload
   already carries medications, so a second call would duplicate data.
6. **No browser verification.** Types, lint and build pass; runtime rendering
   against a live session is unverified.
7. **`doctor_availability` is empty in `medora_v1`**, so every doctor legitimately
   returns zero slots. That is data, not a defect — but it means the booking flow
   cannot be exercised until availability is seeded.
