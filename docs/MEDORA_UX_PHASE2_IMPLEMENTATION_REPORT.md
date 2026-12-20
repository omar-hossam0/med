# Medora — UX Phase 2 Implementation Report

Date: 2026-12-20 · Base: `861a7fe` + Phase 1 changes (`MyCareTeam` tabs) + this pass.

Phase 2 closed the three open items from the Phase 1 audit (UX-003, UX-004, TST-001, TST-002),
introduced a real browser-test suite (Playwright) and verified the changes in Chromium.
The wider UX programme was re-checked against the code; items already implemented are listed in
`MEDORA_UX_PHASE2_REQUIREMENTS_MATRIX.md` and were not rewritten.

---

## 1. Changes by area

### 1.1 Patient — sidebar (UX-003)

| | |
|---|---|
| Before | Primary nav showed **Messages** and **Billing & Payments** as dead "coming soon" buttons (no route, no backend). |
| After | Both entries removed from `PRIMARY_NAV`. The nav now contains only real destinations: Home, Appointments, My Doctors, Medical Records (+ account: Profile, Settings). `NavRow` still renders href-less items honestly if one is ever added. |
| File | `src/components/patient/PatientSidebar.tsx` |

### 1.2 Patient — medical document deep links (UX-004)

`/patient/medical-records?tab=documents&document=<id>` is now supported in `UploadedDocumentsList`:

- reads `?document=` on mount and on `popstate` (Back/Forward restore it);
- resolves the id through the existing authorised `GET /api/patient/documents/:id`
  (ownership enforced server-side — no new endpoint);
- **found in the loaded list** → the row is highlighted (ring) and scrolled into view;
- **found but not on the loaded page** (e.g. older than the 50-row window) → a pinned
  "Opened from a link" card shows title, status, **Text** and **Open** actions;
- **404 / foreign document** → "That document isn't available…" notice with **Show all documents**
  (the id is removed from the URL); rendered in every branch, including the empty state;
- other errors → "The linked document could not be loaded." with the same recovery;
- OCR text is still only fetched on demand (`include=text`) — nothing private is exposed.

File: `src/components/patient/medical-records/UploadedDocumentsList.tsx`

### 1.3 Testing — Playwright (TST-001)

| File | Purpose |
|---|---|
| `playwright.config.ts` | Chromium project, base URL from `PLAYWRIGHT_BASE_URL` (default `http://127.0.0.1:3000`), trace/screenshot on failure, JSON report, unique artifacts dir per run, `setup` project that signs in once and saves the session (avoids the login rate limiter). |
| `e2e/auth.setup.ts` | Signs in as the synthetic patient and writes `storageState`. |
| `e2e/phase2-ux.spec.ts` | 5 browser checks (see test report). |
| `Backend/scripts/e2e-setup.js` | Seeds a verified synthetic patient in a disposable test database; refuses non-test databases. |
| `package.json` | `devDependencies.@playwright/test`, scripts `e2e`, `e2e:install`. |
| `.gitignore` | ignores `.auth/` (session cookie), `run-*/`, `artifacts/`. |

### 1.4 Testing — database harness (TST-002)

- `Backend/package.json`: `test`, `test:db`, `test:new` now run `node --test --test-concurrency=1`
  so files no longer interleave against the shared test database.
- Documented reproducible setup in `docs/MEDORA_TEST_HARNESS.md`: create disposable DB → migrate →
  bootstrap admin → run; explains the **28 files vs 29 recorded migrations** (version 025 has no
  file and is listed in `EXTERNALLY_APPLIED.json`) and the **131 = 129 pass + 2 skipped** arithmetic
  (the two skips are the live Colab / live Whisper tests).
- Verified on a freshly recreated `medora_test_ux`: 131 tests, 129 pass, 2 skipped, 0 fail.
  Re-running the suite on a *dirty* test DB produced 4 failures — the harness now documents that the
  DB must be recreated per run.

---

## 2. Files changed

| File | Type | Why |
|---|---|---|
| `src/components/patient/PatientSidebar.tsx` | modified | UX-003 remove placeholder entries |
| `src/components/patient/medical-records/UploadedDocumentsList.tsx` | modified | UX-004 deep link + missing/error/empty states |
| `Backend/package.json` | modified | TST-002 serial DB tests |
| `package.json`, `package-lock.json` | modified | Playwright dependency + `e2e` scripts |
| `playwright.config.ts`, `e2e/auth.setup.ts`, `e2e/phase2-ux.spec.ts` | new | TST-001 |
| `Backend/scripts/e2e-setup.js` | new | synthetic patient seed (test DB only) |
| `docs/MEDORA_TEST_HARNESS.md` | new | reproducible test setup |
| `docs/ux-evidence/phase2/*` | new | screenshots, JSON report, summaries |
| `.gitignore` | modified | ignore auth state + transient run artefacts |

No backend business logic, API contract, database schema, AI model or authorization rule was changed.

---

## 3. Before / after

| Area | Before | After |
|---|---|---|
| Patient sidebar | 6 primary items incl. 2 dead placeholders | 4 real destinations |
| Document link | `?document=<id>` ignored; page showed the plain list | opens/highlights the document, pinned card if off-page, clear "not available" notice for missing/foreign ids, URL cleaned on dismiss |
| Browser tests | none | Playwright: 6 checks (1 setup + 5 specs), screenshots + JSON report |
| DB test harness | parallel files interfered; admin bootstrap undocumented | serial execution in npm scripts; reproducible setup doc; 129 pass / 2 skipped / 0 fail on a fresh DB |

---

## 4. Remaining limitations

- Browser coverage is limited to the patient navigation flows above; doctor / receptionist / admin
  journeys and the appointment/consultation workflows are not covered by browser specs yet.
- No live AI provider could be exercised (invalid Groq key, no report provider, no `REMOTE_STT_URL`).
- Docker Desktop remained unavailable in this environment; runtime checks were done with the local
  dev stack against the disposable test database.
