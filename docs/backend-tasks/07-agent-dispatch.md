[Backend task index](README.md)  /  Phase 2 · Consultations and reports

# T07 · Dispatch and recover versioned agent work

Connect authorized source versions to a real worker with observable progress, safe retries and no automatic clinical approval.

| Planning field | Details |
| --- | --- |
| Status | Backend verified 2026-12-13 · Live provider disabled |
| Proposed responsibility | Backend + AI |
| Inputs | [T03](03-record-access.md) |
| Used by | [T08](08-recording-transcription.md), [T10](10-agent-1.md), [T23](23-reference-library.md), [T27](27-operations.md) |
| Guide coverage | B0 |

## Current behavior

Express queues eligible approved transcripts in PostgreSQL. A separately configured Node worker polls for report work and returns draft content through a claim-bound internal callback. Dispatch is disabled by default.

## Scope and decisions

The report worker reuses the service-token boundary and existing execution table. No new migration, inbound worker port or automatic clinical approval is required.

## Implementation checklist

- [x] Specify the direction of each call. Express records eligible work at approval, a worker obtains a narrowly scoped input and returns output to the existing service contract. Decide whether existing execution rows can reliably support claims or an approved schema extension is needed.
- [x] Define a logical job key from operation, exact source version and generation intent. Bind it to the input hash, execution ID and attempt. Distinguish duplicate delivery, explicit regeneration and a retry of failed work.
- [x] Claim work briefly, commit before network calls and recover expired claims. Validate the actor, source, current consent and state before transfer and again before accepting a result. Do not insert a second execution for the same attempt on callback.
- [x] Record queued, running and terminal states with timestamps, sanitized error codes, provider and prompt versions. Bound timeouts and retries. Reject missing or placeholder secrets and keep provider credentials outside the browser.
- [x] Provide a deterministic synthetic worker for testing and an actual configured worker path. Expose safe status in the consultation snapshot, including disabled, failed and retryable outcomes.

## Acceptance checks

- [x] Unset token gives 503 and a wrong token is denied. Valid credentials still cannot consume a rejected or unrelated source.
- [x] An approved event survives a worker restart. Two workers competing for one attempt produce one accepted outcome. A late result after cancellation cannot grant approval.
- [x] Provider timeout leaves manual workflow intact. A retry links to the original execution. Logs contain no source narrative or tokens.

## Completion evidence

### Direction of calls

```text
Approving doctor → Express review route → PostgreSQL
  one transaction saves the review, audit event and eligible queued execution

Node worker → Express POST /api/internal/agents/reports/claim → PostgreSQL
  lock one attempt, recheck eligibility, commit, return scoped input

Node worker → configured report provider → Node worker
  send transcript input and model settings, receive draft content

Node worker → Express POST /api/internal/agents/reports → PostgreSQL
  lock the same attempt, recheck source and lease, save drafts or record failure

Authorized doctor → GET /api/doctor/consultations/:id/workflow
  read reportGeneration and review drafts separately
```

### Approval and ownership

- `POST /api/doctor/transcript-versions/:id/review` keeps the existing authenticated, CSRF-protected review path. An approval queues work only with a current grant of `ai_assisted_documentation` for that consultation and patient. A missing grant leaves the approval intact. A later grant does not dispatch old material automatically.
- At enqueue, claim and result, the backend checks the exact version and latest approval in the consultation, a non-cancelled encounter, matching parties, live consent, and an active doctor with `transcripts.approve`. The approving doctor must be assigned or have a current explicit care grant. Ineligible jobs are cancelled on the next claim or result check. The service token alone cannot select an arbitrary source.
- `POST /api/doctor/transcript-versions/:id/regenerate` takes `{"generation_id":"<fresh UUID>"}` from that approving doctor with session, CSRF and the same approval permission. It returns 202 with `queued` and `duplicate` booleans. Repeat the same UUID on network retries. A fresh UUID deliberately requests a new generation, including after late consent or a terminal failure.
- The logical key combines `agent_1_report_generation`, the version UUID and `initial` or the generation UUID. The SHA-256 input hash covers schema, operation, intent, consultation, source version, content, format and language. Migration 008 already makes the agent, key and attempt unique. Attempt 1 has no predecessor. A retry keeps the key and hash, increments the attempt and links to the previous execution through `retry_of_execution_id`.
- Only rows marked `metadata.dispatch = report-dispatch-v1` participate. Other agent families and old execution history stay outside this queue. Server timestamps and audit events record transitions without transcript text, model output or credentials.

### Worker configuration and pause

1. Keep `AGENT_DISPATCH_ENABLED=false` until a trusted provider is configured. Configure the API and worker with the same generated `AGENT_SERVICE_TOKEN`. Use at least 32 random bytes. The service rejects blanks, common placeholders and strings shorter than 16 characters.
2. The worker takes `AGENT_API_URL` ending in `/api/internal/agents/reports`, `REPORT_PROVIDER_URL`, a distinct worker-only `REPORT_PROVIDER_TOKEN`, `REPORT_PROVIDER`, `REPORT_MODEL`, `REPORT_MODEL_VERSION` and `REPORT_PROMPT_VERSION`. Use HTTPS outside loopback. Redirects, credentials in URLs, query strings and fragments are refused. No new listening port is needed.
3. Enable the flag on the API and worker, restart the API to load configuration, then run `npm --prefix Backend run worker:reports`. Append `-- --once` for a single poll. The provider must implement the HTTP contract below. No vendor credentials were installed or used in verification.
4. Stop polling to drain in-flight work before a planned pause. To block new claims and callbacks, disable the flag on the API and reload it. Eligible approvals still queue. After restart, unexpired claims remain exclusive. Polling retires expired claims and queues a linked attempt if the limit allows. A subsequent poll claims the retry. No database reset or replay of the clinical approval is needed.

### Request and result contracts

Both internal calls require `x-service-token` and JSON. They accept no browser session as a substitute. The previous unclaimed report submission contract has been retired.

| Call | Request | Result |
| --- | --- | --- |
| Worker claims | `POST /api/internal/agents/reports/claim` with `model_provider`, `model_name`, `model_version`, `prompt_version` | 200 with `job: null` when idle or recovering an expired row. Paused responses also set `disabled: true`. A live job contains a receipt and `input`. |
| Provider generates | POST to the configured provider with a separate bearer token, input hash as `idempotency-key`, four model labels, `schema`, `intent`, `content`, `format`, `language` | JSON containing `reports` with exactly two nonempty draft objects named `report_1_patient_summary` and `report_2_structured_profile`. The provider receives no service token, claim, consultation ID or database version ID. |
| Worker delivers | `POST /api/internal/agents/reports` with the unchanged receipt plus either `reports` or `error_code`. Omit `input`. | 200 with `execution.status` and either saved report/version IDs or `retryQueued`. A handled failure is recorded as `failed`. Check execution status even when HTTP succeeds. |
| Doctor checks | `GET /api/doctor/consultations/:id/workflow` | `reportGeneration` gives `disabled`, `status`, `attempt`, `sourceVersionId`, `retryable`, `errorCode`, `queuedAt`, `startedAt`, `completedAt`. Disabled indicates the API switch or missing service credential. It does not measure worker health. |

The receipt contains `execution_id`, `attempt_number`, `idempotency_key`, `input_hash`, `source_transcript_version_id`, `consultation_id` and the one-time `claim_token`. Store only its digest while running. `FOR UPDATE SKIP LOCKED` keeps workers from sharing an attempt. Each callback locks and updates that row. A fresh generation appends unreviewed versions to the same report identities. The third identity has no generated version. Success here describes transport and draft persistence. [T09](09-report-contracts.md), [T10](10-agent-1.md) and [T26](26-report-3-decision.md) cover clinical schemas, generation quality and the third report.

### Errors and recovery

| Condition | Outcome |
| --- | --- |
| Missing or placeholder configured token | 503 `service_auth_failed`. No transfer. |
| Missing or wrong credential | 401, or 403 for a browser session. |
| Invalid model labels or excessive polling | 400 or 429. Correct the configuration or slow polling. |
| Result arrives while paused | 503 `dispatch_paused`. The claim remains outstanding. |
| Missing, mismatched, expired, stale or already consumed receipt | 409 `claim_conflict` for an absent or conflicting claim. A malformed execution UUID returns 404. No duplicate execution or draft. |
| Consent revoked, consultation cancelled, authority lost or source superseded | Cancel the attempt with `source_ineligible`. No new drafts or approvals. |
| Provider timeout, unavailable provider or lost worker | `provider_timeout`, `provider_unavailable` or `lease_expired`. At most three attempts per logical job. The queued retry exposes the preceding failure code. |
| Missing, malformed or unsupported draft envelope | Terminal `invalid_output`. Provider error text is discarded. |

A poll waits 10 seconds after each iteration. API calls time out after 5 seconds and provider calls after 20 seconds. A lease lasts 60 seconds. The worker bounds response size and the API caps the draft envelope at 80,000 bytes. A crash after sending provider input can repeat provider work. The provider should honor the idempotency key. Only one result per claimed attempt can commit locally.

### Verification on 2026-12-13

- `npm --prefix Backend run test:offline` passed 201 tests. The new tests use a deterministic local HTTP provider. They cover invalid credentials, log redaction, generation identity, envelope checks, transport isolation, success, timeout, unavailable service and malformed output.
- A fresh disposable PostgreSQL cluster with migrations 001–024 and synthetic data passed 7 dispatch, 10 clinical and 16 doctor-workspace tests. Run the dispatch database suite separately after the clinical suite so the two workers cannot race for unrelated fixtures. Both require the [T05](05-database-safety.md) disposable test guard.
- Restart test in `Backend/tests/reportDispatchDb.test.js` approved work while paused, resumed polling, exited the first process after claim, aged its lease in the fixture, then used fresh worker processes for recovery and delivery. The retry retained the hash and linked to the expired execution. Exactly two unreviewed draft versions were saved.
- Competing workers received one claim. Parallel result deliveries returned one 200 and one 409. Invalid receipts, rejected versions, absence or revocation of consent, reviewer suspension, cancellation, malformed output, explicit regeneration and the three-attempt limit were checked. Timeout left the approved source unchanged.
- A Windows startup stall was resolved by separating the PostgreSQL process output. A test-provider URL error was corrected and all affected suites rerun. All temporary clusters were removed. The development schema was checked read-only with 940 checks and migration 024 still pending. No external model call, clinical quality evaluation or frontend change was included.

### Backend files

- `services/reportDispatch.js`, `clinicalReviewService.js`, `agentService.js`, `consultationWorkflowService.js` and `adminAiMonitoringService.js` handle execution lifecycle, draft persistence and progress.
- `routes/internalAgentRoutes.js`, `routes/doctorRoutes.js`, the corresponding controllers, `middleware/serviceAuth.js` and `middleware/errorHandler.js` expose and protect the contract.
- `scripts/report-worker.js`, `.env.example` and `package.json` define worker configuration and commands. Tests live in `tests/reportDispatch.test.js`, `tests/reportDispatchDb.test.js` and `tests/clinical.test.js`.

## Repository starting points

- `Backend/routes/internalAgentRoutes.js`
- `Backend/middleware/serviceAuth.js`
- `Backend/controllers/internalAgentController.js`
- `Backend/services/agentService.js`
- `Backend/services/clinicalReviewService.js`
- `Backend/services/consultationWorkflowService.js`
- `database/migrations/008_consultations_transcripts.sql`
- `database/migrations/009_agent_reports.sql`
- `Backend/.env.example`
- `Backend/tests/unit.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
