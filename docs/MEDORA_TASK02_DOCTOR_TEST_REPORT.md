# MEDORA — TASK 02: Doctor UX Test Report

Date: 2026-12-22 · Environment: Windows 11 · Node v22.23.4 · PostgreSQL 18.6 · Next.js 14.2.15 · Chromium via Playwright 1.66.

## 1. Test environment

- App: `NEXT_DIST_DIR=.next-t02-dev npx next dev -p 3000` (kept the user's `.next` untouched).
- Backend: `cd Backend && DB_NAME=medora_test_ux PORT=5000 node server.js`.
- Database: disposable `medora_test_ux` only. Fixture scripts: `e2e-setup.js`, `e2e-patient-data.js`, `e2e-handoff-seed.js`, `e2e-doctor-data.js`. The existing `medora_v1` was never used.
- Doctor config: `playwright.doctor.config.ts` (dedicated doctor auth setup and 11 acceptance tests).
- Patient regression config: the existing `playwright.config.ts` with doctor specs excluded.

## 2. Exact commands and results

| # | Command | Result |
|---|---|---|
| 1 | `npx tsc --noEmit` | pass (exit 0, no diagnostics) |
| 2 | `npx next lint --dir src` | ✔ No ESLint warnings or errors |
| 3 | `NEXT_DIST_DIR=.next-t02-build npx next build` | pass (production build; build-added tsconfig lines removed afterwards) |
| 4 | `cd Backend && npm run test:offline` | **238 tests · 238 pass · 0 fail** |
| 5 | `MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_t02 npm run test:db` (fresh DB) | **104 tests · 100 pass · 4 fail** (clinical approval chain; see §5) |
| 6 | `MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_ux node scripts/e2e-doctor-data.js` | pass (synthetic doctor fixtures) |
| 7 | `npx playwright test -c playwright.doctor.config.ts --reporter=line` | **12 passed · 0 failed** (1 setup + 11 doctor tests) |
| 8 | `npx playwright test --reporter=line` (patient regression) | **24 passed · 0 failed** (1 setup + 23 patient tests) |
| 9 | `node scripts/t02-capture.mjs before` / `after` | 30 screenshots each; all 30 "after" pages report 0 px overflow |
| 10 | `docker info` | fails — daemon unavailable (external limitation) |

Backend and frontend were restarted between suites to reset the in-memory login/clinical-read rate limiters (test-environment constraint only; no backend limiter configuration was changed).

## 3. Doctor browser suite — 11 tests

| Test | Covered scenarios | Result |
|---|---|---|
| DASH | DASH-02/03/04/06/07 — active consultation, next patient, counters, shortcuts, requires attention | PASS |
| NAV | NAV-01/02/03/04 — grouped links, nested active state, patient→AI→back, forward | PASS |
| APT | APT-01/04/05/06/08 — tabs, search/no-results recovery, honest appointment actions | PASS |
| PAT | PAT-02/03/04/06/07/08/09/10/11/12/13 — directory, chart tabs, legacy deep links, labs, documents, refresh, patient switch | PASS |
| AI | AI-03/04/15/19 — contextual patient, invalid patient, evidence readiness, no-indexed state, unavailable service + Retry, back link | PASS |
| CON | CON-02/03/04/05/07, REC-01/07, STT-05 — four phases, persisted step, refusal of fake transcription, patient links, version history | PASS |
| REP | REP-05/17 — report names, unavailable Report 3 | PASS |
| AVL | AVL-01/04 — weekly schedule, validation, unsaved-change guard | PASS |
| UX | UX-07/08/09/10/11/12/14/15 — five viewports × nine pages, dark mode, Escape closes dialog | PASS |
| SEC | APT-10, PAT-05, QUE-04 — Doctor B cannot open Patient A's chart or see their queue | PASS |
| JOURNEY | QUE-02/03/05/07, CON-01, REC-01, REP-07/10, FIN-01/04/06/07/08 — reception check-in → queue → start → consent → approve/publish → complete → sync | PASS |

Setup test: doctor sign-in (PASS). Total doctor tests executed: 12. Failed: 0.

## 4. Acceptance matrix coverage

Exhaustive status table is in `MEDORA_TASK02_DOCTOR_REQUIREMENTS_MATRIX.md`. Summary of scenarios not executed as browser tests:

- NOT EXECUTED: live OCR upload/read (no uploaded-document fixture), live STT (synthetic transfer disabled), live report-generation worker (no provider), Docker rebuild (daemon unavailable), receptionist UI journey (Task 03 scope; check-in was executed through the real staff API).
- BLOCKED: RAG live answer (service unavailable; the honest error path was verified), report-provider-dependent clinical DB tests (§5).
- NOT APPLICABLE: RTL/localization changes (no RTL work in this task); new notification backend (explicitly forbidden).

## 5. Defects found, corrections and retests

| Defect | Type | Correction | Retest |
|---|---|---|---|
| Dashboard quick view rendered an empty sheet for real patients | Internal | Use workspace patient snapshot | DASH test PASS |
| Start-consultation dialog could never start for a real patient | Internal | Use real checked-in appointment | PAT + JOURNEY PASS |
| Doctor appointment dialog offered fake receptionist mutations | Internal | Removed, reception ownership explained | APT PASS |
| `record.tests` vs API `testResults`; consultation `reason`/`startsAt` vs `appointmentReason`/`startedAt` | Internal | Adapter/type helpers fixed | PAT PASS (labs visible) |
| Fake "Transcribing audio…" for declined consent | Internal | Explicit "not consented" state | CON PASS |
| Endless "Preparing this consultation…" on workflow failure | Internal | Error notice + Retry | Source + error-path inspected |
| 117 px / 20 px / 33 px mobile overflow | Internal | Grid/waveform fixes | UX PASS (0 px) |
| Rate-limit exhaustion during parallel captures | Test environment | Restart backend between suites; bounded workflow loads; guarded strict-mode fetches | Final suites PASS |
| Doctor fixtures polluted the "brand-new patient" fixture | Test environment | Dedicated Patient D for doctor fixtures; patient B left empty | Patient suite 24/24 PASS |
| 4 clinical DB tests fail on a fresh DB | External provider | No application change; report provider unavailable | Still failing; documented as BLOCKED |

## 6. Regression results

- Patient UX: 24/24 browser tests pass after all changes; no patient-side frontend file was modified.
- Backend: offline suite 238/238 pass. DB suite 100/104 pass; the 4 failures are in `tests/clinical.test.js` and depend on report generation producing drafts. They reproduce on a freshly created database (`medora_test_t02`) and are unrelated to the additive dashboard fields.
- API contract: no endpoint/request/response field removed or renamed; the only response addition is `checkedInAt`/`waitingAt` on the dashboard payload.
- Data: no migration, reset, seed into `medora_v1`, or historical record edit.

## 7. Evidence

- Before: `docs/ux-evidence/task02/before/*.png` (30 screenshots).
- After: `docs/ux-evidence/task02/after/*.png` (30 screenshots), including `dashboard-populated.png`, `consultation-transcript.png`, `consultation-reports.png`, `consultation-completed.png`, `dashboard-dark-verify.png`, `medical-ai-invalid-patient.png`.
- Playwright JSON report: `docs/ux-evidence/task02/playwright-doctor-report.json` when the default config reporter is used; line-reporter output was used for the final runs.
- No real patient data, credentials, cookies or tokens are stored in the evidence directory.
