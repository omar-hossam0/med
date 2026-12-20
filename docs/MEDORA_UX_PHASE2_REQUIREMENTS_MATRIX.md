# Medora — UX Phase 2 Requirements Matrix

Legend: **IMPLEMENTED** (new in Phase 2) · **ALREADY IMPLEMENTED AND VERIFIED** (verified in source and, where noted, by automated tests) · **BLOCKED** (external/environment) · **NOT APPLICABLE** · **NOT COMPLETED** (not addressed in this pass).

Evidence abbreviations: **TSC** `npx tsc --noEmit` · **LINT** `npx next lint` · **BUILD** `next build` · **OFF** `npm run test:offline` (238) · **DB** `npm run test:db` on fresh `medora_test_ux` (131/129 pass/2 skip) · **PW** Playwright 6 passed.

---

## 1. Previously open issues

| Requirement | Previous status | Final status | Implementation evidence | Test evidence | Remaining blocker |
|---|---|---|---|---|---|
| UX-003 Hide unimplemented sidebar items | Open | **IMPLEMENTED** | `PatientSidebar.tsx` — `PRIMARY_NAV` has only Home, Appointments, My Doctors, Medical Records | **PW**: sidebar has no Messages/Billing, real links visible | — |
| UX-004 Document deep link `?tab=documents&document=<id>` | Open | **IMPLEMENTED** | `UploadedDocumentsList.tsx` — resolve via `patientApi.getDocument`, highlight + scroll, pinned card when off-page, missing/error notice, `popstate`, ownership server-side | **PW**: unknown uuid → "That document isn't available" + "Show all documents" clears URL | Off-page pinned card & found-highlight not browser-tested (no real doc for the synthetic patient) |
| TST-001 Playwright setup | Open | **IMPLEMENTED** | `playwright.config.ts`, `e2e/auth.setup.ts`, `e2e/phase2-ux.spec.ts`, `Backend/scripts/e2e-setup.js`, npm `e2e` scripts | **PW**: 6 passed | Only patient navigation flows covered; no per-role sessions yet (only patient synthetic account seeded) |
| TST-002 DB harness | Open | **IMPLEMENTED** | `Backend/package.json` `--test-concurrency=1`; `docs/MEDORA_TEST_HARNESS.md` explains 28 vs 29 migrations and 131=129+2 | **DB**: 131 tests, 129 pass, 2 skipped, 0 fail on fresh DB | Suite needs a fresh test DB per run (documented) |

## 2. Patient UX (§4)

| Requirement | Previous status | Final status | Evidence | Test evidence | Remaining blocker |
|---|---|---|---|---|---|
| 4.1 Dashboard prioritises next appointment, request status, actions, recent reports/documents, notifications | Not assessed | **ALREADY IMPLEMENTED AND VERIFIED** (source + browser render) | `src/components/patient/DashboardPanels.tsx`, `DashboardLowerPanels.tsx`, `RecentMedicalRecords.tsx`; real `patientApi.getDashboard()` | **PW**: dashboard renders "Your Next Appointment", "Recent Appointments", "Follow-up Plan", "Quick Actions" for a new patient (empty states) | Not re-designed; no usability study |
| 4.1 Primary actions (Book, Find a Doctor, Upload, View Records) | Not assessed | **ALREADY IMPLEMENTED AND VERIFIED** | Quick Actions links in dashboard; "Find a Doctor" CTA on My Doctors empty state | **PW** dashboard snapshot shows `/patient/appointments?view=book`, `/patient/medical-records` links | — |
| 4.2 Booking wizard 5 stages | Not assessed | **ALREADY IMPLEMENTED AND VERIFIED** (source; API by tests) | `src/components/patient/appointments/BookingView.tsx` (doctor → visit info → time/flexible → review → submit; proposal note at line ~451) | **DB** `scheduling.test.js`, `appointmentQueue.test.js` pass | Browser walkthrough not executed |
| 4.2 Requested vs confirmed explained | Not assessed | **ALREADY IMPLEMENTED** | status labels in booking + appointments list (`statusLabel` in `adapters.ts`) | source only | — |
| 4.3 Appointment management (upcoming, pending, cancel, reschedule, history) | Not assessed | **ALREADY IMPLEMENTED AND VERIFIED** (API) | `patient/appointments` module + `patientApi` cancel/reschedule | **DB** scheduling/appointmentQueue tests | Browser walkthrough not executed |
| 4.4 Unified Medical Records workspace, legacy redirects preserved | Verified in Phase 1 | **ALREADY IMPLEMENTED AND VERIFIED** | `/patient/prescriptions` → redirect `?tab=prescriptions`; `/patient/lab-results` → `?tab=lab-results` | **BUILD** (44 routes), source | — |
| 4.4 "All Records" view evaluation | Open idea | **NOT COMPLETED** | Not evaluated/implemented in this pass | — | Product decision + design |
| 4.5 Upload flow (type before file, size/MIME, consent, 202 ≠ indexed, polling) | Not assessed | **ALREADY IMPLEMENTED AND VERIFIED** (source + tests) | `UploadDocument.tsx`, `UploadedDocumentsList.tsx` bounded polling, `STATUS_LABEL` mapping | **OFF** ocrClient/documentEnvelope tests; **DB** documents tests | Live OCR not exercised (no Docker) |
| 4.6 Profile & settings | Not assessed | **ALREADY IMPLEMENTED** (source) | `src/components/patient/profile`, `settings` | not exercised in this pass | Browser walkthrough not executed |

## 3. Doctor UX (§5)

| Requirement | Final status | Evidence | Test evidence | Remaining blocker |
|---|---|---|---|---|
| 5.1 Dashboard prioritises today's appointments, waiting, reviews | **ALREADY IMPLEMENTED** | `doctor/dashboard` + `doctorDashboardService.js` | **DB** `doctorWorkspace.test.js` | Browser walkthrough not executed |
| 5.2 Patient directory policy + empty state + navigation | **ALREADY IMPLEMENTED AND VERIFIED** | `doctorPatientsService.js` derives patients from appointments/consultations; `DoctorPatients.tsx` empty state | **DB** doctorWorkspace tests | — |
| 5.2 Contextual patient workspace + Medical AI shortcut | Verified Phase 1 | `FullPatientProfile.tsx` → `/doctor/medical-ai?patient=<id>` | source | Browser walkthrough not executed |
| 5.3 Medical AI states (no patient, no docs, processing, error, citations) | **ALREADY IMPLEMENTED** (source) | `MedicalAIWorkspace.tsx`, `PatientContextBar.tsx`, `EvidencePanel.tsx`, `?patient=` handling | **OFF** medicalRag contract tests | Live RAG answers not executed |
| 5.4 Consultation 4 stages presentation | **ALREADY IMPLEMENTED** (source) | `src/components/doctor/consultation/*` stage components; consent + transcript + report approval preserved | **DB** `clinical.test.js` pass | Browser walkthrough not executed |
| 5.5 Consultation persistence / resume | **ALREADY IMPLEMENTED** (source) | state restored from backend on load (`/doctor/consultation/[id]`) | **DB** clinical tests | Browser refresh scenario not executed |
| 5.6 Agent One unavailable / pending / retry states | **BLOCKED** (live) / **ALREADY IMPLEMENTED** (UI states) | UI error/unavailable states present in consultation components | **DB** transcriptionDb tests pass (1 skipped live Whisper) | `REMOTE_STT_URL` not configured; report provider missing |

## 4. Receptionist UX (§6)

| Requirement | Final status | Evidence | Test evidence | Remaining blocker |
|---|---|---|---|---|
| 6.1 Overview with real counts + filtered links | **ALREADY IMPLEMENTED** (source) | `receptionist/overview` module + staff API | **DB** scheduling/admin tests | Browser walkthrough not executed |
| 6.2 Appointment list/detail filters, search, actions | **ALREADY IMPLEMENTED** (source) | `receptionist/appointments/*` | **DB** `appointmentQueue.test.js` (10/10) | Browser walkthrough not executed |
| 6.3 Pending vs flexible vs proposed vs confirmed | **ALREADY IMPLEMENTED** (source) | status model in `staffSchedulingService.js` / `schedulingService.js` | **DB** scheduling tests | — |
| 6.4 AI scheduling panel + manual fallback | **BLOCKED** (live provider) | panel exists in appointment management; manual booking independent | scheduler blocked: Groq rejects key (401) | Valid `GROQ_API_KEY` |
| 6.5 Waiting queue consistency | **ALREADY IMPLEMENTED AND VERIFIED** (API) | `receptionist/waiting-queue`, queue transitions in scheduling service | **DB** `appointmentQueue.test.js` | Browser walkthrough not executed |
| 6.6 Patient management (search, register, edit) | **ALREADY IMPLEMENTED** (source) | `receptionist/patients/*` | **DB** `patient.test.js` | Browser walkthrough not executed |

## 5. Admin UX (§7)

| Requirement | Final status | Evidence | Test evidence | Remaining blocker |
|---|---|---|---|---|
| 7.1 Account provisioning / invitation states | **ALREADY IMPLEMENTED** (source) | `admin/users/new`, invitation flow (`user_invitations`, `/activate`) | **DB** `admin.test.js` | Browser walkthrough not executed |
| 7.2 Doctor scheduling readiness indicators | **NOT COMPLETED** | Not added in this pass | — | — |
| 7.3 Directories & departments UX | **ALREADY IMPLEMENTED** (source) | `admin/departments`, `admin/doctors-staff`, `admin/users` | **DB** `adminExtensions.test.js` | Browser walkthrough not executed |
| 7.4 AI Monitoring capability states | **ALREADY IMPLEMENTED** (source) | `admin/ai-monitoring` reads real service health | **OFF** unit tests | Live service states not re-verified (Docker down) |

## 6. Global UX (§8), cross-role sync (§9), blockers (§10)

| Requirement | Final status | Evidence | Test evidence | Remaining blocker |
|---|---|---|---|---|
| Navigation: no dead primary items, active states, Back/Forward | **IMPLEMENTED** (UX-003) | `PatientSidebar.tsx`; tab state in URL (`?tab=mine`, `?document=`) | **PW** Back/Forward tab check; sidebar check | Other roles' sidebars not audited in this pass |
| Forms: labels, validation, duplicate-submit, feedback | **ALREADY IMPLEMENTED** (source) | existing form components + `RouteGuard`/auth forms | **OFF** tests | Not re-verified in browser |
| Loading / empty / error / success states | **ALREADY IMPLEMENTED** (source); new deep-link states **IMPLEMENTED** | `UploadedDocumentsList.tsx`; `states.tsx` | **PW** missing-doc notice | — |
| Responsive design at 360/390/768/1024/1280/1440 | **PARTIAL — NOT COMPLETED** | 390 px login verified in **PW**; other breakpoints not swept | **PW** login mobile overflow = 0 | Full responsive sweep not executed |
| Themes (light/dark) | **NOT COMPLETED** | — | not swept | Dark-mode sweep not executed |
| Accessibility (keyboard, labels, ARIA) | **PARTIAL** | new tabs use `role="tablist"`/`aria-selected`; existing `sr-only` labels | **PW** login by label; no automated a11y scan | No axe/a11y scan run |
| Arabic / RTL | **ALREADY IMPLEMENTED** (existing `/ar` route) | `src/app/ar` | not exercised | — |
| Cross-role sync: request → confirm → check-in → queue → consultation → publish → document → OCR/RAG | **ALREADY IMPLEMENTED AND VERIFIED** (API-level) | backend state transitions in `schedulingService.js`, `staffSchedulingService.js`, `documentJobRunner.js` | **DB** scheduling/appointmentQueue/clinical/document tests | Browser cross-role journey not executed |
| §10 external blockers (Docker, Groq, STT, report provider) | **BLOCKED** | see final report | — | Docker daemon; valid `GROQ_API_KEY`; `REMOTE_STT_URL`; `REPORT_PROVIDER_*` |

## 7. Testing & reports (§12–§13)

| Requirement | Final status | Evidence |
|---|---|---|
| TypeScript, ESLint, production build | **IMPLEMENTED AND VERIFIED** | **TSC** 0 · **LINT** clean · **BUILD** exit 0 |
| Backend offline + DB tests on isolated DB | **IMPLEMENTED AND VERIFIED** | **OFF** 238/238 · **DB** 131 tests, 129 pass, 2 skipped, 0 fail |
| Python service tests | **NOT COMPLETED** | Not executed in this pass (venvs exist; no code change on Python side) |
| Playwright browser tests | **IMPLEMENTED AND VERIFIED** | **PW** 6 passed; screenshots in `docs/ux-evidence/phase2/` |
| Docker operation | **BLOCKED** | Docker Desktop daemon unavailable (`com.docker.service` stopped; `Start-Service` access denied) |
| Four Phase 2 reports | **IMPLEMENTED** | `docs/MEDORA_UX_PHASE2_*.md` |
