# UX Task 07 — Cross-role synchronization and end-to-end release verification

| Planning field | Details |
| --- | --- |
| Status | Proposed, implementation pending |
| Priority | Critical, final integration gate |
| Owners | Backend + frontend + AI service owners, shared acceptance review |
| Depends on | [01](01-persistent-ai-scheduling.md), [02](02-receptionist-workspace.md), [03](03-patient-appointment-tracking.md), [04](04-consultation-agent1-reports.md), [05](05-ocr-document-review.md), [06](06-medical-rag-reliability.md) |
| Outcome | A reproducible practical demonstration and an evidence-backed readiness report |

## 1. Purpose and baseline

Verify that Medora supports a continuous real-user journey across patient, reception and doctor portals, including interruptions, background AI processing, notifications and recovery. Ensure integration changes work from the normal application entry points and preserve existing data, role policies and Omar's UI improvements.

Omar's report documents successful internal frontend suites (doctor 12 and 9, patient 24), backend offline 238, documents 17, report-release 1 and doctor-workspace 16, using disposable databases. Those are historical reported results, not new evidence. Live external AI and Docker execution were deferred and four prior provider-dependent clinical DB checks remained blocked. Previous real-user tests produced scheduling recommendations, OCR with indexed text and RAG answers with citations, and exposed usability/latency/evidence problems. The current tasks address those gaps. Re-run affected flows against the code actually installed and record any unresolved defect.

## 2. Shared integration requirements

### 2.1 Source of truth and synchronization

- All critical workflow entities, versions, statuses, approvals and confirmations come from server persistence. The browser may keep user-scoped draft/navigation context, but no unsaved in-memory ID is necessary to rediscover completed work. Existing records survive navigation, reload, browser restart and service restart.
- Use common status meanings across roles: flexible request, AI review, ready to confirm, booked, check-in, waiting, in progress, completed, report pending/released/withdrawn and OCR/index readiness. Use the Task 01–06 DTOs and entity IDs rather than building independent inconsistent frontends. Preserve existing fixed-slot bookings, manual transcript and authorized report/file paths. Confirm other unrelated workflows still work.
- Put bounded visible-only refresh in role-specific hooks using the shared `useVisibleInterval` pattern. Refresh on focus and after mutations, stop duplicate requests, back off on failures/429, preserve last good snapshot and avoid overwriting in-progress forms. Fetch current record state on opening a detail or notification. Respect clinical-read and login rate limits; test normal usage with reused sessions and independently test limit handling. If polling cannot meet agreed latency with configured limits, discuss SSE/WebSocket changes with owner before adding infrastructure.
- Notifications must open exact authorized entity IDs, reflect durable events and read state across tabs/sessions, and avoid duplicates. Ensure clinical payloads are never exposed to reception or other patients. Use consistent permission checks for direct routes and all deep links. Audit actor, source version and decision using existing history.
- Render error, loading, empty, busy, insufficient-evidence, partial and success states distinctly. Preserve recoverable input; a retry must not duplicate bookings, records, reports, notifications or successful RAG questions. Do not use a delay or simulated output to imply completion. Compare date-only values and clinic timezone consistently across portals.

### 2.2 Accessibility, language and shared design

Follow `AGENTS.md` and Omar's current design. Use existing theme tokens in `src/app/globals.css`, `tailwind.config.ts`, `SelectField`, shared menus/account components and dialogs. Verify light and Emerald Night dark modes, at widths 1920, 1440, 1280, 1024, 768, 390 and 360 pixels. Inspect actual controls, focus management/keyboard/Escape, error/disabled/hover/selected states, text contrast (WCAG AA), no horizontal overflow and reduced motion. Keep existing branding. Check Arabic/English mixed-direction clinical document text without reordering content. Full Arabic UI localization affects all role routes/formatting/translations and requires owner approval and an explicit translation plan; if approved, verify RTL navigation, date/number locales and all controls. Do not treat language support as completed without that validation.

## 3. Test environment and setup

1. Inspect `git status`, branch, latest remote ref when needed, task implementation reports, package scripts, migration files and actual applied DB history. Record commit, service versions, test data scope and target database. Confirm all planned source/contract changes reviewed; never replay applied migrations or guess that a colleague's database matches local.
2. Obtain explicit authorization for disposable database writes, any new migration, Admin bootstrap and cleanup. Use a clean, guarded `medora_test_*` database with synthetic fixtures and test-specific ports/config; verify actual target before running migrations/fixtures. Set `MEDORA_RUN_DB_TESTS=1` and `MEDORA_TEST_DB_NAME` to that authorized disposable DB. Use `Backend/config/testTarget.js`, `testDb.js` and the existing migration runner. Schema verification should compare current repository checksums and actual objects; if the old schema suite's expected table/version list is stale, correct its test expectation based on real migrations before interpreting failures. No resets or data-modifying fixture scripts against configured `medora_db`. Back up before an authorized shared DB migration, run a second migration command to prove no pending work, and verify catalog/invariants. Do not modify applied SQL or migration history.
3. Reuse existing e2e setup scripts (e.g. `e2e-setup.js`, `e2e-patient-data.js`, `e2e-handoff-seed.js`, `e2e-doctor-data.js`, `e2e-final-doctor-data.js`) only after verifying guards/target and fixtures. Create fictional doctor, patient, receptionist plus a second unrelated doctor/patient; create authorized Admin only if needed. Keep passwords in the test process environment, not docs, screenshots or Git. Use separate browser contexts/profiles for each role; avoid overlapping test suites with shared in-memory limits and mutable fixtures.
4. Run local services using the existing `start-medora.cjs` or explicit commands discovered from `MEDORA_USER_TESTING_GUIDE.md`, with an authorized test database configuration. Launcher may default to the normal DB; confirm test target before use. Expected normal localhost services are frontend 3000, Express 5000, RAG 8000, OCR 8001, scheduler 8002; use isolated ports if needed and validate the actual proxy/base URLs. Start report worker only with approved provider. Keep private `.env` files ignored. Colab tunnel changes per runtime and is optional unless running the live Agent 1 check; probe health and capability without exposing keys. Use the approved fictional audio/transcript and scope only. Do not bypass transfer/consent restrictions for testing.
5. For Python and cloud AI tests, prefer stubbed and deterministic checks first, then authorized live synthetic input. Configure a separate test Qdrant collection and SQLite manifest for DB-integrated tests, or otherwise use a specifically authorized synthetic demo namespace. Verify collection/manifest target before writes/deletion. Never reset a shared collection or index private records as fixtures. Document provider availability and exact scope without logging private data. Health/readiness is preliminary evidence only.

## 4. End-to-end scenario matrix

| ID | Practical scenario | Pass criteria |
| --- | --- | --- |
| E01 | Patient sign-in/profile → find doctor → fixed-slot request → reception confirms | One request, correct slot/doctor/timezone, patient sees confirmation and exact notice link |
| E02 | Flexible request → generate schedule → reception closes page → doctor reviews → different authorized reception user returns and confirms | Durable run/proposal IDs, approval survives restart/reload, one booked slot and consultation, consistent progress across roles |
| E03 | Flexible scheduling rejection, expiry, no slot, provider failure and changed slot | Recoverable accurate state, no lost approved work or duplicate proposal; manual scheduling operates under policy |
| E04 | Two staff/doctor sessions race booking or confirmation | Single permitted transition, no overlap or duplicate patient alert, conflict can recover |
| E05 | Reception checks in and moves to waiting while doctor page is open | Actual wait timestamps, task counts and queue update within agreed interval; correct patient's chart opens |
| E06 | Start consultation, leave/reload, resume, edit transcript | One consultation and exact server stage, version/draft recovery, save failures retain permissible input |
| E07 | Consent choices, approved synthetic audio upload and Whisper / allowed manual transcript | Proper consent gates, actual draft and source identity; refusal for unapproved input or revoked consent; no simulated clinical output |
| E08 | Agent 1 job queued/running during navigation/restart; successful or incomplete/failed result | Persistent actual progress, two valid drafts together linked to exact approved transcript, no fabricated Report 3, retry without duplicate run |
| E09 | Doctor compares and corrects report, approves/publishes, patient opens existing notification in Medical Records | Exact released version and source, patient prior release absence, version correction preserved, one notice, related visit accessible where authorized |
| E10 | Withdraw released summary, follow-up decision and finish consultation | Patient direct/list links lose withdrawn access, audit preserved, appointment and encounter completion consistent, only approved release visible |
| E11 | Patient uploads fictional PDF/image, closes/reopens, doctor verifies original and OCR | Real accepted upload and OCR engine/reason, actual text matches known elements, safe source access and indexing progress |
| E12 | Doctor correction of OCR and indexing retry, stale concurrent edit and deletion/revocation | Immutable raw extraction, audit/version chain, correct revision indexed, old/revoked vectors excluded even during failure |
| E13 | Patient-specific RAG question/filter against competing documents; retry and refresh | Single question, grounded answer and matching source markers/excerpts/links, date/document constraints, history restored |
| E14 | RAG primary 429, fallback, total timeout and both providers unavailable | Bounded recoverable behavior and reason; no fabricated evidence; chart available |
| E15 | Cross-patient/role negative access, dropped network, revoked consent/access mid-flight | No unauthorized content/approval/mutation, no stale display, safe retry status |
| E16 | Doc/reception/patient notification delivery, deep links and read state across routes | Exact target and one durable notice/event; unusable link shows truthful unavailable state |
| E17 | All affected pages at required widths and themes; keyboard, file preview/direction and contrast | Visual evidence and accessibility criteria in §2.2 passed; no hidden controls or overflows |
| E18 | Regression visit, registration, identity and Admin management | Existing account/permission boundaries, ordinary patient and staff operations and doctor workflow remain usable |

Exercise all API operations reached by the journeys, including authorization, validation, retry and status reads. Capture method, path (redacted IDs when needed), role, expected and observed HTTP result, safe correlation ID and database persistence evidence. A provider failure blocks only its dependent scenario; continue independent tests and document the blocker, whether fallback/manual path worked, and the retest required. Do not treat blocked scenarios as passes.

## 5. Test commands and code changes

Inspect current scripts/config before execution. Commands below are a proposed verification sequence for the finished tasks, with database suites explicitly gated by the disposable target authorization in §3. Use the local Python interpreter for the relevant venv. Adjust config/ports to the actual authorized test instance.

```powershell
# Static and offline checks from repository root
npx tsc --noEmit
npx next lint --dir src
npm --prefix Backend run test:offline
npm --prefix Backend run test:ai-scheduling
npm --prefix Backend run test:medical-rag
npm --prefix Backend run test:ocr
npm --prefix Backend run test:rag-documents
npm --prefix Backend run test:storage
node --test scripts/report-adapters.test.cjs

# Only after confirmed disposable DB setup, env and migration history
npm --prefix Backend run test:reception
npm --prefix Backend run test:documents
npm --prefix Backend run test:report-release
npm --prefix Backend run test:db

# Existing UI suites on the isolated application and fixtures
npx playwright test --reporter=line
npx playwright test -c playwright.doctor.config.ts --reporter=line
```

- Review the suite-specific DB flags for each script, including standalone tests; fixtures must fail closed when target mismatches. Add focused backend concurrency/recovery tests, one receptionist/cross-role Playwright suite and deterministic Python provider contract cases covering new behaviors not already covered. If all seven tasks add separate tests, reuse shared fixtures/helpers, avoid duplicate suites. Run doctor tests in their dedicated config and patient tests under existing config, ensuring the new receptionist/cross-role specs are selected by their own config or explicit path.
- Verify relevant Python service tests (`Medora-ocr-service/tests/test_contract.py`, `midecalRag/tests/phase_*`, `scheduler_tests/`) with stubbed first, live only approved. Provider failures are recorded by scenario, including rate-limit/time budget and fallback. Verify `npm run build` as appropriate, and use `scripts/verify-frontend.mjs` and `scripts/audit-theme.mjs` on a test server with safe evidence output. Their mocked auth is appropriate for layout checks only; real browser journeys must use real sessions.
- Docker if part of presentation deployment: inspect existing `compose.yaml`, `docker-compose.dev.yml`, Dockerfiles and `.dockerignore`, validate resolved Compose config with example env (avoid printing secrets), verify Next standalone build, then actually build and run affected containers in an authorized isolated environment and repeat smoke plus one end-to-end journey. If daemon unavailable, report runtime verification deferred. Do not change deployment architecture or production config just to pass a test.
- Fix shared frontend/backend contract mismatches, state mapping, rate/backoff/notification/link integration and regression defects found within scope. New business policy or schema decisions go back to their owner before implementation. Keep all source changes minimal and compatible with colleagues' work; review current Git state before editing or publishing. No commit/push without agreed publication scope.

## 6. Evidence and completion package

For every scenario, record date/time, commit, migration target and history, expected vs actual behavior, role, safe fixture IDs, request correlation/status, screenshots, provider state and database read-only confirmation as applicable. Keep session dumps, keys, clinical narratives and private documents out of tracked files, test trace uploads and logs. Use ignored local evidence paths (e.g. `.test-artifacts/ux-integration/`) and sanitized screenshots in handoff documents if needed. Track findings with severity and root cause, owner, affected flow, recovery and retest status.

Update the existing project documentation to reflect verified results: `MEDORA_USER_TESTING_GUIDE.md` (current routes/controls, local launch and practical role walkthrough), `WORKFLOW_CURRENT_AND_TARGET.md`, `FRONTEND_COMPLETION_GUIDE.md`, `BACKEND_COMPLETION_GUIDE.md`, and `PROJECT_COMPLETION_STATUS_2026-12-11.md` where in scope. Keep historical reports as historical. Record the new task completion status and any pending owner decisions, API additions, migrations applied or outstanding, test commands, failures and what still needs live verification. Do not store passwords, actual API keys or temporary tunnel credentials in docs.

## 7. Final acceptance gate

- [ ] All Tasks 01–06 requirements have implemented, verified or explicitly owner-deferred status. No open critical blocker in the agreed initial presentation workflow.
- [ ] Three real role sessions complete the flexible scheduling journey after interruption, including correct doctor review and staff final confirmation.
- [ ] Fixed-slot/manual alternatives, queue, consultation, two-report approval/release and patient delivery work end-to-end as scoped.
- [ ] OCR and Medical RAG outputs verified against known synthetic ground truth; OCR provenance, correction and source evidence are traceable; denied access tests pass.
- [ ] Transient failure, restart, retry, concurrency, unauthorized access and stale/deleted source scenarios yield correct consistent state. No abandoned pending work or duplicate confirmed booking/release.
- [ ] All affected API contracts, migration checksums, lint, TypeScript, relevant build and regression test results are recorded accurately. Both themes, seven viewport widths and keyboard interactions meet requirements.
- [ ] Live provider failures, Report 3 unresolved specification, any unimplemented approved scope or unavailable Docker verification are explicitly documented. Internal pass is distinct from real provider verification. No real-world clinical deployment claim based on academic synthetic tests.
- [ ] Temporary processes and authorized test fixtures are cleaned up as agreed; intended demonstration services are left in the user-requested state. No shared database, vector collection or colleague source data removed.

## 8. Decisions and references

Before executing this task, confirm the presentation environment (local VS Code versus Docker), disposable test DB/collection authorization, live provider scope and accounts/fixtures. Confirm the final target refresh latency for shared status changes, who owns release review and whether full Arabic UI localization is included. No permission to apply migrations, bootstrap accounts, alter shared data, transfer arbitrary clinical data or publish changes is granted by this planning file.

- [Omar's enhancement report](../MEDORA_DOCTOR_DASHBOARD_UX_ENHANCEMENT_REPORT.md), [Doctor test report](../../Data%20dump%20files/docs/MEDORA_TASK02_DOCTOR_TEST_REPORT.md), [Patient test report](../../Data%20dump%20files/docs/MEDORA_TASK01_PATIENT_TEST_REPORT.md), [Backend integration tests](../backend-tasks/29-integration-tests.md), [Release runbook](../backend-tasks/30-release-runbook.md), [Local practical testing guide](../../MEDORA_USER_TESTING_GUIDE.md), [Repository instructions](../../AGENTS.md).
