# MEDORA — TASK 01: Patient UX Report

Date: 2026-12-20 · Base: `861a7fe` + Phase 1 + Phase 2 + this pass.

**Acknowledgement (scope confirmed before implementation):** this task is restricted to the Patient
role and patient authentication; previously completed UX work is preserved; existing backend
functionality is reused; OCR/RAG integrations are untouched; existing application data is not
modified or deleted; implementation was followed by real verification and this report confirms each
requirement.

---

## 1. Executive summary

The Patient area was already functionally complete; this pass focused on the places where a
first-time patient still had to guess or click more than necessary:

1. **Dashboard primary actions** now match what a patient actually does: *Book Appointment*,
   *Find a Doctor*, *Upload Medical Document*, *View Medical Records*. The old shortcuts
   (*View Prescriptions*, *View Lab Results*) pointed at legacy redirect routes and duplicated the
   Medical Records tabs; they were replaced. **Upload** opens the upload step directly
   (`/patient/medical-records?tab=upload`).
2. **Booking submit button** said **"Confirm Appointment"** although the action only submits a
   *request* that the clinic must confirm. Renamed to **"Submit Request"** so the button matches the
   success message ("Your request was submitted and is waiting for the clinic to confirm it").
3. **Backend crash on an idle DB connection reset** (`ECONNRESET` on a pooled pg client killed the
   Node process — observed live while running the app). Added a pool `error` listener so the pool
   replaces the client instead of crashing; this keeps the patient app available.
4. **Browser test data & coverage**: a synthetic verified doctor with weekly availability, a confirmed
   appointment, an active care relationship and a second brand-new patient were seeded into the
   disposable test database; 8 new Playwright checks cover the dashboard actions, populated and empty
   states, doctor search, care team, doctor-carried-into-booking, legacy redirects, the upload
   type-first rule and the flexible booking request.

Verified numbers: production build exit 0; offline backend tests 238/238; DB-backed backend tests
131 tests → 129 pass, 2 skipped (live provider), 0 fail; Playwright **14 passed / 0 failed**.

---

## 2. Original Patient experience issues (found in this pass)

| ID | Issue | Evidence | Severity |
|---|---|---|---|
| P1-01 | Dashboard had no *Find a Doctor* or *Upload Medical Document* action; quick actions pointed to legacy `/patient/prescriptions` and `/patient/lab-results` redirects | `Backend/services/patientService.js` `QUICK_ACTIONS` (before), `DashboardPanels.tsx` `QUICK_HREFS` | High (primary actions) |
| P1-02 | Booking's final button said "Confirm Appointment" while the flow only creates a request | `BookingView.tsx` line ~805 vs. `BookingSuccessModal.tsx` copy | Medium (misleading feedback) |
| P1-03 | Backend crashed with `ECONNRESET` when an idle PostgreSQL client was reset (unhandled `pool` error event) | dev log `Error: read ECONNRESET … pg-pool/index.js:62` → `[nodemon] app crashed` | High (availability) |
| P1-04 | No browser coverage for populated dashboard / populated care team / booking request / legacy redirects / upload gating | `e2e/` before this pass | Medium (verification gap) |

---

## 3. Improvements actually implemented

### 3.1 Dashboard primary actions (patient dashboard)

- Backend `QUICK_ACTIONS` (returned in `GET /api/patient/dashboard` → `quickActions`):

  | key | label | destination |
  |---|---|---|
  | `book` | Book Appointment | `/patient/appointments?view=book` |
  | `find_doctor` | Find a Doctor | `/patient/my-doctors` |
  | `upload` | Upload Medical Document | `/patient/medical-records?tab=upload` |
  | `records` | View Medical Records | `/patient/medical-records` |

- Frontend `DashboardPanels.tsx`: added `stethoscope` / `upload` icons and the new hrefs; kept
  fallbacks for legacy keys so an older payload still renders.
- `src/lib/mock/patient.ts` `QuickIcon` union and fallback list kept in sync.
- No new endpoint, no schema change; the response shape is unchanged.

### 3.2 Booking button wording

`BookingView.tsx` step 3 primary button: **Confirm Appointment → Submit Request**.
The review panel already stated "This submits an appointment request. The clinic confirms it…" and the
success modal already said the request is waiting for the clinic; only the button disagreed.

### 3.3 Backend resilience

`Backend/config/db.js`: `pool.on("error", …)` (guarded with `typeof pool.on === "function"` so the
minimal `pg.Pool` test doubles in `databaseSafety.test.js` keep working). A reset idle client is now
logged and replaced instead of terminating the process.

### 3.4 Test data and coverage

- `Backend/scripts/e2e-setup.js` now also creates a **brand-new patient** (`e2e.newpatient@medora.test`)
  with no appointments, documents or care team.
- `Backend/scripts/e2e-patient-data.js` (new) seeds, in a test database only: a verified bookable
  doctor (`e2e.doctor@medora.test`, weekly 09:00–12:00 availability), one confirmed future appointment
  for the seeded patient, and an active `care_relationships` row.
- `e2e/task01-patient.spec.ts` (new): 8 browser tests (see test report).
- `e2e/phase2-ux.spec.ts`: the care-team empty-state test now uses the new patient so it no longer
  conflicts with the populated seeded patient.

---

## 4. Page-by-page status

| Route | Status in this task | Notes |
|---|---|---|
| `/login`, `/signup`, `/verify-email` | Verified unchanged | Labels, password toggle, submit-disabled state and rate-limit message confirmed in source and (login) in browser |
| `/patient/dashboard` | **Improved** | 4 primary actions; populated and empty states captured |
| `/patient/appointments` | **Improved (button label)** | Booking wizard verified end-to-end for a flexible request; lists/details unchanged |
| `/patient/my-doctors` | Verified | Two tabs preserved; search + empty recovery; care team populated & empty states; doctor carried into booking |
| `/patient/medical-records` | Verified | Deep link, legacy tabs and upload type-first rule preserved; no regression |
| `/patient/prescriptions`, `/patient/lab-results` | Verified | Still redirect into the Medical Records tabs |
| `/patient/prescriptions/[id]`, `/patient/lab-results/[id]` | Not changed | Detail views untouched |
| `/patient/profile`, `/patient/settings` | Not changed | No regression (build + navigation) |

---

## 5. Files changed

| File | Type | Change |
|---|---|---|
| `Backend/services/patientService.js` | modified | `QUICK_ACTIONS` → 4 primary actions |
| `Backend/config/db.js` | modified | pool `error` listener (crash fix) |
| `src/components/patient/DashboardPanels.tsx` | modified | new icons + hrefs for quick actions |
| `src/lib/mock/patient.ts` | modified | `QuickIcon` union + fallback list synced |
| `src/components/patient/appointments/BookingView.tsx` | modified | "Confirm Appointment" → "Submit Request" |
| `Backend/scripts/e2e-setup.js` | modified | second (empty) synthetic patient |
| `Backend/scripts/e2e-patient-data.js` | new | doctor + availability + appointment + care relationship seed (test DB only) |
| `e2e/task01-patient.spec.ts` | new | 8 patient browser tests |
| `e2e/phase2-ux.spec.ts` | modified | empty-state test uses the new patient |
| `docs/ux-evidence/task01/*` | new | 5 screenshots |

**API changes:** none (response shape unchanged; `quickActions` values changed).
**Database changes:** none (no migration).
**OCR / RAG:** untouched.
**Authorization:** untouched (all reads go through the existing authorised endpoints).

---

## 6. Before / after (what a patient does)

| Task | Before | After |
|---|---|---|
| Find a doctor from home | Home → My Doctors → tab Find a Doctor | Home → **Find a Doctor** (1 click) |
| Upload a document from home | Home → Medical Records → Upload tab (or no shortcut) | Home → **Upload Medical Document** (opens the upload step) |
| Book from home | Home → Book Appointment | same |
| Submit a booking | Button said "Confirm Appointment" → success said "request submitted" (contradiction) | Button says **Submit Request** → success says request submitted |
| Backend after a DB connection reset | process crashed, app down until restart | logged, pool reconnects |

---

## 7. Remaining limitations

- Browser coverage is still partial: appointment cancel/reschedule, proposal responses, profile save,
  document upload end-to-end (live OCR/RAG), notifications and dark theme were **not** exercised in a
  browser in this pass.
- Live OCR/RAG and the AI scheduler could not be exercised (Docker daemon unavailable; Groq key
  rejected; no STT / report provider).
- The Phase 2 report's open items (admin readiness indicators, "All Records" view evaluation,
  responsive sweep beyond 390 px, a11y scan) remain open; they are outside the Patient-only scope of
  this task except the responsive/a11y parts, which were not swept.
