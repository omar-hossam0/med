# MEDORA — TASK 01: Patient Requirements Matrix

Statuses: **IMPLEMENTED** (new in Task 01) · **ALREADY IMPLEMENTED AND VERIFIED** · **BLOCKED** · **NOT APPLICABLE** · **NOT COMPLETED**.
Evidence: **TSC**, **LINT**, **BUILD**, **OFF** (238), **DB** (129 pass / 2 skip / 0 fail), **PW** (14 passed).

---

## §6 Authentication & first-time experience

| Requirement | Route | Status | Evidence | Test evidence | Remaining issue |
|---|---|---|---|---|---|
| Clear labels, required fields, validation, password toggle, submit progress, duplicate-submit prevention | `/login`, `/signup` | ALREADY IMPLEMENTED AND VERIFIED | `LoginPage.tsx`, `SignUpPage.tsx` (`#login-email`, `#login-password`, "Sign In" disabled while submitting) | PW-01, PW-02; OFF auth tests | Register + validation errors not driven in browser |
| Verification status / expired link recovery | `/verify-email` | ALREADY IMPLEMENTED | `VerifyEmailView.tsx` | OFF auth tests | Not driven in browser |
| Rate-limit message | `/login` | ALREADY IMPLEMENTED AND VERIFIED | observed live: "Too many login attempts. Please wait 15 minutes…" | observed during iteration | — |
| Role redirect / no protected flash / expired session | `/patient/*` | ALREADY IMPLEMENTED AND VERIFIED | `RouteGuard.tsx`, `auth-context.tsx` | PW-03 (anonymous redirect) | Expired-session browser test not written |
| Welcome state with next actions | `/patient/dashboard` | **IMPLEMENTED** | Quick Actions now = Book / Find a Doctor / Upload / Records | T01-01, T01-02 | — |

## §7 Dashboard

| Requirement | Status | Evidence | Test evidence | Remaining issue |
|---|---|---|---|---|
| Primary actions: Book, Find a Doctor, Upload (direct), Records | **IMPLEMENTED** | `patientService.js` `QUICK_ACTIONS`, `DashboardPanels.tsx` `QUICK_HREFS` | T01-01 (all four navigate; upload → `?tab=upload`) | — |
| Information hierarchy (upcoming appt, pending, proposals, notifications, reports, documents) | ALREADY IMPLEMENTED | `DashboardStats.tsx`, `DashboardPanels.tsx`, `DashboardLowerPanels.tsx` (real `getDashboard()`) | T01-01 (seeded appointment visible) | Not re-designed |
| New patient empty state | ALREADY IMPLEMENTED AND VERIFIED | empty cards + Quick Actions | T01-02 (`dashboard-empty.png`) | — |
| Existing patient state | ALREADY IMPLEMENTED AND VERIFIED | seeded confirmed appointment shown with doctor name | T01-01 (`dashboard-populated.png`) | Refresh-after-change not browser-tested (PAT-DASH-07) |

## §8 Doctor discovery & My Doctors

| Requirement | Status | Evidence | Test evidence | Remaining issue |
|---|---|---|---|---|
| Two-tab Find a Doctor / My Doctors preserved | ALREADY IMPLEMENTED AND VERIFIED | `MyDoctorsModule.tsx`, `MyCareTeam.tsx` | PW-05, T01-04 | — |
| Directory shows authoritative fields; search; empty recovery; reset | ALREADY IMPLEMENTED AND VERIFIED | `DoctorDirectory.tsx`, `DoctorCard.tsx`, backend `doctorDirectory.js` (bookable = active + verified) | T01-03 | Specialty/department filters not exercised in browser |
| Booking action on cards; doctor carried into booking | ALREADY IMPLEMENTED AND VERIFIED | `DoctorProfileView` → `/patient/appointments?view=book&doctor=` | T01-05 | — |
| My Doctors = care team only; empty state explains | ALREADY IMPLEMENTED AND VERIFIED | `MyCareTeam.tsx` reads `dashboard.careTeam` | PW-05, T01-04 | — |

## §9 Booking

| Requirement | Status | Evidence | Test evidence | Remaining issue |
|---|---|---|---|---|
| Stages (doctor → visit info → time/flexible → review → submit) with progress | ALREADY IMPLEMENTED | `BookingView.tsx` (`STEP_ITEMS`, `StepIndicator`) | T01-06 | Slot-based path not driven in browser |
| Doctor preselected from Find a Doctor | ALREADY IMPLEMENTED AND VERIFIED | `AppointmentsModule.tsx` reads `?doctor=` | T01-05 | — |
| Reason/symptoms/narrative contract, urgent guidance | ALREADY IMPLEMENTED | `BookingView.tsx` (step 2) | DB scheduling tests | — |
| Availability from backend, flexible request semantics, review summary, edit back | ALREADY IMPLEMENTED | `BookingView.tsx`, `patientApi.getSlots` | T01-06 (flexible); DB tests | Slot conflict/unavailable path not browser-tested |
| Accurate submit wording ("request", not "confirmed") | **IMPLEMENTED** | `BookingView.tsx` button **Confirm Appointment → Submit Request** | T01-06 (success copy "waiting for the clinic to confirm") | — |
| Manual booking independent of AI scheduler | ALREADY IMPLEMENTED | booking flow never calls scheduler for availability | T01-06 with scheduler unconfigured | — |

## §10 Appointment management

| Requirement | Status | Evidence | Test evidence | Remaining issue |
|---|---|---|---|---|
| Lists (upcoming/pending/history), status labels, actions (cancel/reschedule/proposal) | ALREADY IMPLEMENTED | `AppointmentsModule.tsx`, `AppointmentsList.tsx`, `AppointmentDetailsView.tsx`, `CancelModal`, `RescheduleModal` | DB `scheduling.test.js`, `appointmentQueue.test.js` | Browser flows not executed |
| State sync after operations / receptionist confirm visible | ALREADY IMPLEMENTED | refetch after mutations; DB tests cover staff→patient transitions | DB appointmentQueue 10/10 | Not browser-tested cross-role (PAT-DASH-07) |

## §11 Unified Medical Records

| Requirement | Status | Evidence | Test evidence | Remaining issue |
|---|---|---|---|---|
| Unified workspace, one Upload action, categories | ALREADY IMPLEMENTED | `MedicalRecordsModule.tsx`, `MedicalRecordsChrome.tsx` | T01-08 (upload tab) | — |
| "All Records" view evaluation | NOT COMPLETED | — | — | Not implemented; existing category tabs kept |
| Record presentation distinguishes origin (uploaded vs doctor-published) | ALREADY IMPLEMENTED | `UploadedDocumentsList.tsx` note + `RecordList.tsx` sources | source only | Not browser-tested |
| Search/filters | ALREADY IMPLEMENTED | `RecordListControls.tsx` | not exercised | — |
| Document deep link preserved | ALREADY IMPLEMENTED AND VERIFIED | `UploadedDocumentsList.tsx` `?document=` | PW-06 | Found-row highlight not browser-tested (no stored doc) |
| Legacy redirects + detail pages preserved | ALREADY IMPLEMENTED AND VERIFIED | redirect pages; detail routes untouched | T01-07 | — |

## §12–13 Document upload & processing

| Requirement | Status | Evidence | Test evidence | Remaining issue |
|---|---|---|---|---|
| Type → file → date → consent → upload → track; 4 external types; no `session_report` | ALREADY IMPLEMENTED | `UploadDocument.tsx` (`locked = !type`) | T01-08 | — |
| File picker only after type | ALREADY IMPLEMENTED AND VERIFIED | `locked = !type` disables input, drop, button; text "Choose a document type first" | T01-08 | — |
| Formats / size (20 MB) / consent not preselected / duplicate prevention | ALREADY IMPLEMENTED | `UploadDocument.tsx` | source | Not browser-tested |
| 202 ≠ indexed; status labels; bounded polling; retry; delete confirmation | ALREADY IMPLEMENTED | `UploadedDocumentsList.tsx` (`STATUS_LABEL`, `PENDING` polling, `canRetry`) | source | Live OCR/RAG **BLOCKED** (Docker down) |
| OCR/RAG contracts unchanged | ALREADY IMPLEMENTED | no changes to OCR/RAG clients or backend services | OFF OCR/RAG contract tests | Live services not exercised |

## §14–16 Details, notifications, profile/settings

| Requirement | Status | Evidence | Test evidence | Remaining issue |
|---|---|---|---|---|
| Prescription / lab detail views, return navigation | ALREADY IMPLEMENTED | `prescriptions/[id]`, `lab-results/[id]` | BUILD | Not browser-tested |
| Notifications (read/unread, destinations) | ALREADY IMPLEMENTED | dashboard notifications from real data | OFF/DB tests | Not browser-tested |
| Profile & settings forms, save feedback | ALREADY IMPLEMENTED | `patient/profile`, `patient/settings` components | BUILD | Not browser-tested (PAT-PROF-*) |

## §17–19 Navigation, responsive, states

| Requirement | Status | Evidence | Test evidence | Remaining issue |
|---|---|---|---|---|
| Nav = Home / Appointments / My Doctors / Medical Records + Profile/Settings; no placeholders | ALREADY IMPLEMENTED AND VERIFIED | `PatientSidebar.tsx` | PW-04 | — |
| Loading / empty / error / success states | ALREADY IMPLEMENTED | shared states + component states | T01-02, PW-05/06 | Network-failure state not browser-tested |
| Responsive 360/390/768/1024/1280/1440 | PARTIAL — NOT COMPLETED | 390 px login verified | PW-02 | Full sweep not executed |
| Dark theme | NOT COMPLETED | — | — | Not swept |
| Accessibility (keyboard, focus, labels) | PARTIAL | tabs use ARIA roles; labels present | PW-01 (label-based login) | No a11y scan / keyboard test |

## §20–23 Testing & regression

| Requirement | Status | Evidence |
|---|---|---|
| Playwright framework reused; disposable DBs; 2 patients + doctor seeded | IMPLEMENTED | `e2e-setup.js`, `e2e-patient-data.js`, `medora_test_ux`, `medora_test_db` |
| New Patient browser tests | IMPLEMENTED | `e2e/task01-patient.spec.ts` (8 tests) — all PASS |
| Static checks + build + backend suites | IMPLEMENTED AND VERIFIED | TSC 0 · LINT clean · BUILD 0 · OFF 238/238 · DB 129/129 (+2 skip) |
| Docker verification | BLOCKED | Docker daemon unavailable |
| Live OCR / RAG / scheduler | BLOCKED | Docker down; Groq key rejected; no STT/report provider |

---

# Completion update — later pass (2026-12-20)

Closed in the continuation pass (all verified in Chromium; see `MEDORA_TASK01_FINAL_TEST_REPORT.md`):

| Requirement | Route | Final status | Evidence | Test evidence |
|---|---|---|---|---|
| Normal slot-based booking | `/patient/appointments` | **ALREADY IMPLEMENTED AND VERIFIED** | `C-BOOK-01`, `booking-review.png` | PASS |
| Booking input preservation on back | `/patient/appointments` | **ALREADY IMPLEMENTED AND VERIFIED** | `C-BOOK-01` | PASS |
| Required-field validation (visit details) | `/patient/appointments` | **ALREADY IMPLEMENTED AND VERIFIED** | `C-BOOK-02` | PASS |
| Cancellation (with required reason) | `/patient/appointments` | **IMPLEMENTED** (reason now required, matching backend) + verified | `CancelModal.tsx`, `C-CANCEL`, `appointment-cancelled.png` | PASS |
| Rescheduling (real availability) | `/patient/appointments` | **ALREADY IMPLEMENTED AND VERIFIED** + deep-link race fix | `AppointmentsModule.tsx`, `C-RESCHED`, `appointment-rescheduled.png` | PASS |
| Appointment list doctor/specialty/clinic | `/patient/appointments` | **IMPLEMENTED** (was "Unknown doctor") + verified | `AppointmentsList.tsx` | PASS |
| Profile view/save/persist | `/patient/profile` | **ALREADY IMPLEMENTED AND VERIFIED** | `C-PROF`, `profile-saved.png` | PASS |
| Medical Records empty state + category tabs | `/patient/medical-records` | **ALREADY IMPLEMENTED AND VERIFIED** | `C-MR`, `medical-records-empty.png` | PASS |
| Responsive sweep 360–1440 px (6 pages) | all patient pages | **ALREADY IMPLEMENTED AND VERIFIED** | `C-RESPONSIVE`, `mobile-dashboard-390.png` | PASS |
| Dark theme | dashboard | **ALREADY IMPLEMENTED AND VERIFIED** | `C-DARK`, `dashboard-dark.png` | PASS |
| Network failure state | `/patient/dashboard` | **ALREADY IMPLEMENTED AND VERIFIED** | `C-NETFAIL`, `dashboard-network-error.png` | PASS |

Still NOT COMPLETED / NOT EXECUTED in a browser (honest): registration + validation errors, expired
session, receptionist→patient confirm/reschedule sync, slot-conflict/duplicate submit, proposal
state, populated Medical Records with structured records + search, upload validation / actual upload /
retry / original-file access, published-report visibility, account-security actions, keyboard/a11y
audit, mobile booking & upload layouts, Back/Forward.
Still BLOCKED: live OCR/RAG (Docker daemon down), AI scheduler (Groq key rejected), transcription and
report provider (unconfigured).
