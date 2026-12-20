# Medora — UX Phase 2 Test Report

Date: 2026-12-20 (UTC+2) · Revision: `861a7fe` + Phase 1 + Phase 2 working-tree changes
Host: Windows 11 · Node v22.23.4 · PostgreSQL 18.6 · Next.js 14.2.15 · Playwright 1.x (Chromium, headless)

---

## 1. Environment

| Item | Value |
|---|---|
| Test database | `medora_test_ux` — disposable, recreated for this run (28 migrations, synthetic admin `admin@medora.test`) |
| Application database | `medora_v1` — **not touched** (verified via `pg_stat_activity`: only `medora_test_ux` had connections during the browser run) |
| Dev stack | `DB_NAME=medora_test_ux AUTH_DEV_RATE_LIMIT=true NEXT_DIST_DIR=.next-dev2 npm run dev` (backend :5000, frontend :3000, rag :8000, ocr :8001) |
| Browser | Chromium via Playwright (`npx playwright install chromium`, exit 0) |
| Docker | **unavailable** — daemon not running; `com.docker.service` stopped; `Start-Service` access denied; GUI launch exits |
| Synthetic account | `e2e.patient@medora.test` (verified, created by `Backend/scripts/e2e-setup.js`) |

---

## 2. Commands, exit codes, totals

| # | Command | Exit | Result |
|---|---|---|---|
| 1 | `npx tsc --noEmit` | 0 | pass |
| 2 | `npx next lint --dir src` | 0 | ✔ No ESLint warnings or errors |
| 3 | `NEXT_DIST_DIR=.next-p2-build npx next build` | 0 | compiled, 44 pages prerendered |
| 4 | `cd Backend && npm run test:offline` | 0 | **238 tests · 238 pass · 0 fail** |
| 5 | recreate `medora_test_ux` → `DB_NAME=medora_test_ux npm run db:migrate` | 0 | Applied 28, skipped 0, checksums matched |
| 6 | `MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_ux ADMIN_… node scripts/bootstrap-admin.js` | 0 | synthetic admin created |
| 7 | `MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_ux npm run test:db` | 0 | 3 runners: **104/104**, **10 (9 pass, 1 skipped)**, **17 (16 pass, 1 skipped)** → **131 tests · 129 pass · 2 skipped · 0 fail** |
| 8 | `MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_ux node scripts/e2e-setup.js` | 0 | synthetic patient seeded |
| 9 | `npx playwright test` | 0 | **6 passed (1 setup + 5 specs), 0 failed, 19.4 s** |

### Notes on totals

- **131 vs 129**: the two skipped tests are the opt-in live-provider tests
  (`live Colab generates both linked drafts…`, `live Whisper creates one authorized synthetic draft`).
  They are `# SKIP` without live provider configuration — not failures.
- **28 vs 29 migrations**: 28 `.sql` files exist (025 has no file, recorded in `EXTERNALLY_APPLIED.json`);
  the host `medora_v1` records 29 rows because it includes the externally applied 025.
- **Dirty-DB run**: re-running `test:db` against a *reused* test database produced 4 failures in
  `clinical.test.js` (leftover fixtures). A freshly recreated DB passes 129/129. Documented in
  `MEDORA_TEST_HARNESS.md` as "recreate the disposable DB per run".
- **Parallel interference**: before adding `--test-concurrency=1`, one `appointmentQueue.test.js`
  test failed (409) only when files ran in parallel; it passes 10/10 alone and in the serial run.

---

## 3. Browser tests (Playwright)

Report: `docs/ux-evidence/phase2/playwright-report.json` · Screenshots: `docs/ux-evidence/phase2/*.png`
(no trace files: traces are kept only on failure, and the final run had none).

| Test | Scenario | Expected | Actual | Evidence | Status |
|---|---|---|---|---|---|
| PW-01 (setup) | Sign in as synthetic patient | Lands on `/patient/dashboard`, sidebar visible | Passed | `auth.setup.ts` | **PASS** |
| PW-02 | `/login` at 390×844 | Form visible, no horizontal overflow | Overflow 0 px, inputs + Sign In visible | `login-mobile-390.png` | **PASS** |
| PW-03 | Anonymous visit to `/patient/dashboard` | Redirect to `/login` | Redirected, login form visible (empty browser context) | — | **PASS** |
| PW-04 | Signed-in sidebar | Home/Appointments/My Doctors/Medical Records visible; no Messages/Billing | As expected | `patient-dashboard.png` | **PASS** |
| PW-05 | `/patient/my-doctors` → My Doctors tab | Tabs present, `?tab=mine`, "You don't have a doctor yet", back to directory works | As expected | `my-doctors-empty.png` | **PASS** |
| PW-06 | `/patient/medical-records?tab=documents&document=<unknown uuid>` | Graceful "That document isn't available" notice; dismiss clears `?document=` | As expected | `document-deeplink-missing.png` | **PASS** |

First attempts failed and were corrected during the pass (recorded for transparency):

1. deep-link notice was hidden behind the "No documents yet" early return → moved into a shared
   `focusNotice` rendered in every branch (app fix);
2. login rate limiter (10/15 min) triggered by repeated logins → single sign-in via the `setup`
   project + `AUTH_DEV_RATE_LIMIT=true` for the local run;
3. anonymous test inherited the project `storageState` → explicit empty
   `{ cookies: [], origins: [] }` context;
4. Playwright could not delete the previous artifacts dir (sandbox) → unique per-run `outputDir`.

---

## 4. What was NOT executed (and why)

| Area | Status | Blocker |
|---|---|---|
| Doctor / receptionist / admin browser journeys | NOT EXECUTED | Only the patient synthetic account is seeded; no Playwright specs for those roles yet |
| Appointment booking, consultation, document upload in browser | NOT EXECUTED | No specs yet; API-level behaviour covered by backend DB tests |
| Live OCR / RAG / Agent One / Scheduler inference | BLOCKED | Docker daemon down; invalid Groq key; no `REMOTE_STT_URL`; no report provider |
| Python service test suites | NOT EXECUTED | Not run in this pass (no Python code changed) |
| Docker build/start/restart/persistence | BLOCKED | Docker Desktop daemon unavailable |
| Responsive sweep at 360/768/1024/1440, dark theme, a11y scan | NOT EXECUTED | Only 390 px login checked |

---

## 5. Regressions

None: after the Phase 2 changes, tsc, lint, build, offline (238) and DB (129 pass / 0 fail) suites all
pass, and the 6 browser checks pass.
