# MEDORA — TASK 01: Patient Test Report

Date: 2026-12-20 (UTC+2) · Revision: `861a7fe` + Phase 1 + Phase 2 + Task 01 working-tree changes
Host: Windows 11 · Node v22.23.4 · PostgreSQL 18.6 · Next.js 14.2.15 · Playwright (Chromium, headless)

---

## 1. Environment

| Item | Value |
|---|---|
| Browser-test database | `medora_test_ux` — disposable, recreated for this run (28 migrations, synthetic admin, `e2e.patient@medora.test`, `e2e.newpatient@medora.test`, `e2e.doctor@medora.test`) |
| Backend DB-test database | `medora_test_db` — separate disposable DB recreated per run (28 migrations + synthetic admin) |
| Application DB | `medora_v1` — **not touched** by any test |
| Dev stack | `DB_NAME=medora_test_ux AUTH_DEV_RATE_LIMIT=true NEXT_DIST_DIR=.next-dev5 npm run dev` |
| Browser | Chromium via Playwright; base URL `http://127.0.0.1:3000` |
| Docker | **unavailable** (daemon not running) — no Docker checks; local dev stack used as documented in `MEDORA_TEST_HARNESS.md` |

---

## 2. Commands executed

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `npx tsc --noEmit` | 0 | pass |
| 2 | `npx next lint --dir src` | 0 | ✔ No ESLint warnings or errors |
| 3 | `NEXT_DIST_DIR=.next-t01-build npx next build` | 0 | compiled, 44 pages |
| 4 | `cd Backend && npm run test:offline` | 0 | **238 tests · 238 pass · 0 fail** |
| 5 | recreate `medora_test_db` → `db:migrate` → bootstrap admin → `npm run test:db` | 0 | **131 tests · 129 pass · 2 skipped · 0 fail** (104/104, 9/10, 16/17) |
| 6 | seed `medora_test_ux` → `e2e-setup.js` + `e2e-patient-data.js` | 0 | 2 patients, 1 doctor, 1 appointment, 1 care relationship |
| 7 | `npx playwright test --reporter=line` | 0 | **14 passed · 0 failed · 41.8 s** (1 setup + 5 Phase 2 + 8 Task 01) |

The 2 skipped DB tests are the opt-in live-provider tests (`live Colab…`, `live Whisper…`).

---

## 3. Browser tests — results

| Test ID | Scenario | Expected | Actual | Evidence | Result |
|---|---|---|---|---|---|
| PW-01 | setup: sign in as synthetic patient | lands on `/patient/dashboard` | pass | `e2e/auth.setup.ts` | **PASS** |
| PW-02 | `/login` at 390 px | no horizontal overflow | overflow 0 | `phase2/login-mobile-390.png` | **PASS** |
| PW-03 | anonymous `/patient/dashboard` | redirect to `/login` | redirected | — | **PASS** |
| PW-04 | sidebar destinations | 4 real links, no Messages/Billing | as expected | `phase2/patient-dashboard.png` | **PASS** |
| PW-05 | My Doctors empty state (new patient) | tabs, `?tab=mine`, empty card, back to directory | as expected | `phase2/my-doctors-empty.png` | **PASS** |
| PW-06 | document deep link unknown id | graceful notice, dismiss clears URL | as expected | `phase2/document-deeplink-missing.png` | **PASS** |
| T01-01 | PAT-DASH-02/03/04/05/06 — populated dashboard shows seeded appointment; 4 primary actions visible; each navigates to its workflow | appointment + 4 links; upload → `?tab=upload`; find doctor → `/patient/my-doctors`; book → `?view=book`; records → `/patient/medical-records` | as expected | `task01/dashboard-populated.png` | **PASS** |
| T01-02 | PAT-DASH-01 — brand-new patient dashboard | same 4 actions, honest empty states, no other patient's data | as expected (no doctor name) | `task01/dashboard-empty.png` | **PASS** |
| T01-03 | PAT-DOC-01/02/03 — directory lists doctor, search narrows, empty search recovers | doctor visible; no-match hides it + empty text; clearing restores | as expected | — | **PASS** |
| T01-04 | PAT-DOC-05 — My Doctors shows authorized care team | seeded doctor listed | as expected | `task01/my-doctors-populated.png` | **PASS** |
| T01-05 | PAT-DOC-06 — selected doctor carried into booking | profile → Book → `/patient/appointments?view=book&doctor=…` | as expected | — | **PASS** |
| T01-06 | PAT-BOOK-02/07 — flexible request | step 1 flexible → step 2 reason + symptoms → submit → "request submitted, waiting for the clinic" | as expected | `task01/booking-request-submitted.png` | **PASS** |
| T01-07 | PAT-MR-06/07 — legacy redirects | `/patient/prescriptions` → `?tab=prescriptions`; `/patient/lab-results` → `?tab=lab-results` | as expected | — | **PASS** |
| T01-08 | PAT-MR-11 — upload type first | Choose file disabled + "Choose a document type first"; enabled after picking a type | as expected | `task01/upload-step.png` | **PASS** |

### Not executed / blocked (no PASS claimed)

| Scenario group | Status | Reason |
|---|---|---|
| PAT-AUTH-01/02 (register + validation errors), PAT-AUTH-05 (expired session) | NOT EXECUTED | No spec yet; registration is covered by backend auth tests |
| PAT-BOOK-01 (slot-based booking), 03–06, 08–12 | NOT EXECUTED / partially | Only the flexible request path was driven in the browser; slot booking, cancel/reschedule, proposals and duplicate-submit are covered by backend DB tests |
| PAT-MR-01…05, 08–10, 12–21 (upload live OCR, retry, file access, report visibility) | NOT EXECUTED / BLOCKED | Requires OCR/RAG containers or second-patient document fixtures; live OCR/RAG blocked (Docker down) |
| PAT-PROF-01…05 | NOT EXECUTED | No spec yet |
| PAT-UX-04/06/08…13 (loading/network/mobile/dark/keyboard) | NOT EXECUTED | Only 390 px login overflow checked; no dark/a11y sweep |

---

## 4. Evidence

Screenshots (synthetic data only): `docs/ux-evidence/task01/`
`dashboard-populated.png` · `dashboard-empty.png` · `my-doctors-populated.png` ·
`booking-request-submitted.png` · `upload-step.png`

Phase 2 evidence remains in `docs/ux-evidence/phase2/`.

Traces: retained only on failure; the final run had no failures. Failed-attempt traces from the
iteration are under the git-ignored `run-*/` folders.

---

## 5. Regressions

- One regression was introduced and fixed during the pass: the new `pool.on("error")` call broke
  `databaseSafety.test.js` (its minimal `pg.Pool` test double has no `.on`) → guarded with
  `typeof pool.on === "function"`; offline suite back to 238/238.
- The Phase 2 care-team empty-state test conflicted with the newly seeded care relationship → it now
  uses the second (empty) synthetic patient.
