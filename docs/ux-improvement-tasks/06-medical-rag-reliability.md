# UX Task 06 — Medical RAG reliability, query recovery and evidence quality

| Planning field | Details |
| --- | --- |
| Status | Implemented and locally verified; migration 032 applied to the local main database after owner approval |
| Priority | High |
| Owners | Medical AI frontend + Express gateway + RAG service owner |
| Depends on | [Task 05](05-ocr-document-review.md) indexed revision and evidence contract |
| Used by | [Task 07](07-end-to-end-verification.md) |

## 1. Objective and baseline

Make the Medical AI assistant reliable during normal doctor usage, provide understandable failures and recoverable questions, support precise source filtering, and ensure answers are supported by accessible evidence from the selected patient.

In earlier live testing, an initial RAG request showed “The request could not be completed.” The retry displayed a duplicated user question and an answer. RAG logs showed repeated OpenRouter HTTP 429, multiple nested retries, then a successful Gemini fallback. Some successful runs took approximately 18–32 seconds and a prior run approximately 48 seconds; backend logs also recorded request timeouts. The backend default time budget is 60 seconds. These observations establish provider reliability and response-delivery risks, but do not conclusively identify the exact HTTP status of the screenshot's failed browser request without correlation evidence. The successful answer included `120/80` from a newly indexed synthetic report and referenced older follow-up text with markers `[2, 4, 5]` while the interface showed one source. That is a citation/display consistency defect to reproduce, distinct from the provider failures.

Omar added patient-context links, readiness, suggested questions and patient-keyed composer drafts. The current `MedicalAIWorkspace.tsx` still calls `send(lastQuestion.current)` on Retry, appending a user message again. `doctorApi.medicalRagAsk` already supports `docType` and `dateFrom` filters. Python `OptionalFilters` defines `doc_type` and `date_from`; document-ID and upper-date filtering require coordinated contract changes. Preserve record access checks, conversation ownership, evidence resolution and current revocation rules.

## 2. Expected user flow

1. Doctor enters from the selected patient's chart or chooses an authorized patient. The workspace identifies that patient and displays document readiness (indexed, processing, failed/blocked) and an Open record link.
2. Doctor asks a question, optionally restricting to one document, category or date window. Suggested questions fill the editor for review. UI communicates the currently selected evidence scope.
3. While working, display a single pending question and bounded processing feedback. Doctor can leave independently or switch patients. Any response is associated with the original patient, conversation and request.
4. On success, display an answer with matching, clickable evidence markers and original excerpts. Insufficient evidence must be distinguished from service failure. On failure, preserve the question and filters and offer a single meaningful Retry. A recovered answer replaces the existing failed/pending question state.
5. A doctor can revisit their conversation after refresh or navigation, without losing saved results. If authorization or source visibility changed, enforce current access again and display truthful unavailable evidence or withhold unsafe content under policy.

## 3. Backend and Python service modifications

### 3.1 Latency and provider availability

- Instrument the actual browser→Express→Python→Qdrant/LLM chain with existing correlation IDs, operation/stage timings, safe error categories, provider/fallback outcome, attempt count and response status. Logs should contain identifiers and timings, never clinical narrative, raw prompts, source text, keys or tokens. Reproduce first request and retry using a known synthetic question and capture the HTTP status as delivered to the browser.
- Inspect `Backend/config/ragConfig.js`, `Backend/integrations/ragClient.js`, `Backend/services/medicalRagService.js`, Next API proxy config, and `midecalRag/app/services/llm/` plus query expansion, history rewrite and verification. Set an end-to-end request budget that covers all stages and aligns with proxy/browser deadlines. Prefer bounded provider attempts and fallback within the remaining time budget. Do not solve the problem solely by extending every timeout.
- Avoid multiplicative SDK + application retries (OpenRouter currently returns repeated 429s). Respect Retry-After and transient versus permanent failures; apply a bounded per-request provider cooldown or service-level circuit breaker with recovery probe when provider remains rate-limited. Allow configured approved fallback promptly when primary unavailable, including query expansion and answer generation. Limit concurrent work to protect service capacity. Never treat fallback as available without configuration; retain explicit unavailable state when all approved providers fail.
- Keep provider selection configurable and owned by RAG. Verify actual existing `LLM_PROVIDER` and Gemini fallback behavior before modifying. Avoid switching providers or using other keys without owner approval. For initial presentation recommend keeping approved fallback behavior and a short retry budget; choose Gemini primary only after owner confirms the synthetic demo/provider scope. No real patient data in new provider probes.
- Map timeout, rate limit/busy, invalid contract, unavailable service, missing configuration, index mismatch, insufficient evidence and authorization to stable error codes and appropriate HTTP status with safe message and correlation ID. Preserve current API error envelope and `Retry-After` where applicable; ensure Next proxy and browser do not replace useful JSON with a generic error. Return honest answer only after evidence validation and persist it under exact patient/thread/request.

### 3.2 Query retry and history consistency

- Extend the existing ask contract (`POST /api/doctor/patients/:id/rag/ask`) with a client request identifier or equivalent idempotency mechanism if necessary. Define reuse rules scoped to doctor, patient, conversation, question and filters. A lost response must be recoverable through authorized history/status before retrying; an intentional new question receives a new ID. A retry after failed/expired work may start a fresh attempt linked to the same logical question, without duplicate successful answers or charges from parallel retries.
- Reuse `rag_queries`, `rag_citations` and existing conversation history/ownership logic. Inspect whether existing `request_id`, status and constraints suffice for correlation and idempotency. If new durable request uniqueness, pending-state lease, attempt history or filter persistence is needed, propose and obtain approval for a numbered migration. Never edit history/migrations or claim an application-level dedupe alone is race-safe. Preserve current historical query API behavior for old clients.
- Recheck care access and selected-patient ownership on conversation list/detail, query persistence, retry, and evidence opening. Handle logout, revocation and source removal while generation is running. Prevent a late provider response from appearing on a different patient's workspace. Keep clinical evidence private/no-store. Do not cache clinical questions or answers in browser storage.

### 3.3 Retrieval filters and citations

- Support current category + lower date bound consistently in UI/gateway/Python/Qdrant. Proposed additions are `documentId` and `dateTo` externally and matching internal `document_id`, `date_to`, only after coordinated API/schema validation. Express validates format and authorization, including patient ownership, current indexed revision and permitted document/report types; Python and vector query enforce a hard patient scope plus validated filters on all retrieval/query-expansion/fallback paths. No silently widening a single-document query to older records. Keep filters on retries and summaries where supported. Confirm whether selected source permits report versions as well as patient-uploaded files.
- Reproduce the `[2, 4, 5]` versus one-source inconsistency. Inspect `generator.py`, `verifier.py`, response/source mapping, `ragClient` validation and `medicalRagService` citation resolution, then define one canonical citation mapping for answer markers and ordered sources (e.g. `[1]` references returned `sources[0]`). Validate every reference against retrieved evidence, remove or reject unresolved claims under an agreed regeneration/insufficient-evidence policy, and re-map indices consistently after deduplication. Never present fabricated references or unlabeled older facts as evidence for the selected document.
- Store citation provenance with exact source ID, permitted revision, document type/date and actual source excerpt. Task 05 establishes corrected OCR revision and replacement behavior; ensure retrieval uses only currently permitted indexed versions and existing deletion/revocation protection, including failure to remove old vectors. Revalidate before response persistence and source resolution. For existing saved answers with unavailable sources apply current withholding/visibility policy and show a clear source-unavailable label where the answer may still be shown. Keep patient records and reference-library corpus separation.
- For unsupported medical claims, absent data or conflicting sources, return explicit insufficient/context-limited evidence or cite each source and distinguish dates. Do not fabricate advice/diagnosis or auto-approve facts. Doctor remains responsible for reviewing underlying evidence.

## 4. Frontend modifications

- `MedicalAIWorkspace.tsx` and `MedicalAIChat.tsx`: create a logical pending question with request ID, conversation, patient, filter scope and attempt status. Retry that same message after resolving possible saved response; keep the visible question once. Handle loading/error/insufficient/answered separately; show actionable provider and timeout message, Retry-After when provided and correlation ID for support. No generic error if server code is available. Guard in-flight duplicates and keyboard submission. Restore saved history after navigating to the same patient; stale responses must not alter the active patient.
- Extend `src/lib/api/doctor.ts`, `src/lib/medical-ai/types.ts` for agreed query ID/state, optional filter fields and source index mapping. Preserve legacy optional fields. Expose filter controls in existing workspace using the shared Select component and authorized indexed-document list; clearly show selected source, category and date range. Provide Reset, validation and a well-defined no-evidence result. Keep typed/question/filter state isolated by patient; no one patient's input follows another.
- `EvidencePanel.tsx` and answer card: render consistent ordered source markers, labels and excerpts. Clicking `[n]` focuses the corresponding evidence row and opens the original file or report through authorized route. Show source date, OCR review status and unavailable/stale reason when relevant. No dangling markers or duplicate unsupported source list. Ensure Patient Summary view uses equivalent evidence semantics and errors.
- Use honest stage feedback (e.g., searching/generating only when available from actual state), cancellation/navigation without falsely promising cancellation of server work, and bounded visible reads; service availability banner offers Retry, patient chart remains accessible. Preserve Omar's patient-keyed chat/context bar, suggested questions and layout.

## 5. Implementation sequence

1. Capture actual first-request error and complete latency trace using approved synthetic patient/question. Reproduce duplicate messages and citation count mismatch against source fixtures. Establish baseline performance and provider policy.
2. Fix provider retry/fallback and error mapping with offline deterministic tests for rate limits, timeouts, fallback unavailable and deadline. Add correlation/observability without clinical logs.
3. Define idempotency/recovery, filter and citation contracts with RAG owner. Extend gateway, service schema and vector filters together; migrate only if necessary and approved. Verify access, source revocation and provenance.
4. Connect frontend logical-message retry, filter UI and clickable citation mapping, and ensure history/navigation context stays isolated. Check all patient-summary paths.
5. Run controlled live RAG demonstration on fictional records with one clearly identified source and multiple competing dated records. Record actual outputs, measured latencies and fallback behavior, then update testing guide Section 4.3.

## 6. Verification criteria

| ID | Scenario | Required result |
| --- | --- | --- |
| M01 | Primary provider returns deterministic 429, fallback succeeds | Bounded attempts and response within agreed end-to-end budget; clear fallback telemetry |
| M02 | All providers fail/timeout | Accurate retryable error with ID, no fabricated answer; patient chart remains usable |
| M03 | Lost ask response after DB persistence and manual Retry | One visible question and one successful answer for the logical request; reload recovers existing history |
| M04 | Switch patients while query pending or retry from another session | No cross-patient draft, answer, evidence or history leakage; authorization enforced |
| M05 | Ask about synthetic 120/80 and interval in a selected report plus competing older report | Claims match exact chosen indexed document; insufficient evidence if interval absent; no silently broadened scope |
| M06 | Category/date-from/date-to filter and empty result | Hard filters respected in every retrieval pass; clear insufficient evidence |
| M07 | Model returns unsupported marker or duplicate sources | Validated/renumbered citations correspond exactly to returned and resolvable sources; ungrounded claims withheld or regenerated |
| M08 | Source corrected/deleted, permission revoked, old vector still present | No disallowed evidence in new answers; history/source resolution follows current access policy |
| M09 | Patient summary and conversation history after refresh | Same authorized conversation, source ordering and scope, truthful missing evidence |
| M10 | Light/dark/mobile/keyboard and source navigation | Single question and intelligible response/retry UI, cited source opens correctly |

Run `npm --prefix Backend run test:medical-rag`, `test:rag-documents`, relevant `recordAccess`, `documentVisibility` and offline tests. Run Python unit/contract tests in `midecalRag/tests/phase_*`, stubbing LLMs and using isolated or mocked vector storage; avoid tests that mutate a shared Qdrant collection. Add focused deterministic 429/fallback/citation/filter/idempotency cases and browser test with interrupted request; then run one approved live synthetic workflow with actual Qdrant and configured LLM. Verify facts and source links, record timing distribution and agreed budget rather than asserting all provider responses are fast. See [Task 07](07-end-to-end-verification.md).

## 7. Owner decisions and starting files

Confirm approved provider selection/fallback, total user-facing latency budget and whether persistent ask execution is needed versus client correlation plus history recovery. Agree `document_id`, `date_to` and exact citation/source-revision contract with RAG owner before implementing. Confirm handling of previously answered queries after corrected/deleted evidence (current access and revocation rules are mandatory). No automatic disclosure of clinical data to a new provider or shared test collection.

- `Backend/config/ragConfig.js`, `Backend/integrations/ragClient.js`, `Backend/services/{medicalRagService,ragDocumentIdentity,documentJobRunner}.js`, `Backend/controllers/medicalRagController.js`, `Backend/routes/doctorRoutes.js`.
- `midecalRag/app/schemas/contract.py`, `app/api/routes.py`, `app/services/{retriever,vectorstore,generator,verifier,history,query_expander,patient_summary}.py`, `app/services/llm/`, `app/config.py`, `app/db/manifest.py`.
- `src/components/doctor/medical-ai/{MedicalAIWorkspace,MedicalAIChat,EvidencePanel,PatientSummaryView,PatientContextBar}.tsx`, `src/lib/medical-ai/types.ts`, `src/lib/api/doctor.ts`.
- [RAG completion](../backend-tasks/21-rag-completion.md), [RAG evidence](../backend-tasks/22-rag-evidence.md), [Omar's UX report](../MEDORA_DOCTOR_DASHBOARD_UX_ENHANCEMENT_REPORT.md).


## 8. Implementation and verification handoff

Owner decisions confirmed on 23 December 2026: Gemini primary, OpenRouter fallback, durable logical requests, document and date filtering, withholding unsafe historical answers and isolated synthetic testing. Provider order is uniform for authorized patient accounts. Local `midecalRag/.env` and the tracked example use `LLM_PROVIDER=gemini`; application defaults match. No clinical records were used for new external provider probes.

- Migration 032 creates `medical_rag_requests` with a unique logical ID, request ownership and scope, attempt token and lease, and atomic link to the persisted query. It also creates mutable OCR index receipts independently of immutable reviews and adds exact index-version provenance to citations. Applied to retained `medora_test_ux02`; second run matched historical checksums and applied zero migrations.
- Gemini is used first by generation and query expansion. The SDK's nested retries are disabled, rate-limited generation providers enter a short cooldown, and request capacity and a 45-second processing budget constrain Python query work. New identified asks disable gateway retries; explicit Retry recovers the logical request.
- Filters are validated by Express and passed to Qdrant's hybrid, dense and summary searches. Corrected OCR data is indexed under the review's exact version, and a receipt is confirmed only when that version is indexed. Until confirmation, the patient's RAG remains blocked. A review correction does not mutate the raw OCR or review history. Approved report ingestion supplies the report version identity; old report vectors without verifiable version provenance require reindexing.
- Citation groups are normalized to first-use ordered sources, unsupported markers cause regeneration or withholding, and gateway evidence checks reject stale or out-of-scope sources. Browser retries retain the question and scope, and successful history can be reopened with authorized source links.

### Executed checks

| Check | Result |
| --- | --- |
| Backend offline suite | 239/239 passed |
| RAG document lifecycle suite | 7/7 passed |
| Retained database request recovery | Passed; two concurrent calls produced one successful persisted query, retry recovered the exact query, changed question and unauthorized actor rejected |
| Retained database document suite | 21/21 passed, including exact correction receipt and stale source refusal |
| Doctor workspace + durable query recovery | 17/17 passed |
| Real browser with retained DB and deterministic RAG answer | Response deliberately lost after persistence, Retry recovered one answer and one visible question, exact filter forwarded, source marker opened the evidence panel, authorized PDF bytes matched, refresh recovered history, 14 viewport/theme overflow checks passed |
| Python phases 0, 2–9 | 228 passed |
| TypeScript | Passed |
| Next lint | Passed with three pre-existing consultation/OCR component warnings |
| Live provider probe | Gemini `gemini-2.5-flash`, 3.10 s, expected fictional 120/80 present |
| Live isolated Qdrant + embeddings + Gemini retrieval | Both fictional reports indexed; selected document question answered in 3.35 s with 120/80, explicit absence of follow-up interval, one source and no 14-day value from competing older report. Final live rerun used document plus date bounds, 4.50 s, and patient summary succeeded in 9.42 s with only the selected source. |

The live workflow used a separate local Qdrant instance and SQLite manifest, not the shared cloud collection. The isolated PostgreSQL test database and synthetic immutable clinical records are retained. Browser evidence under `.test-artifacts/ux-rag-recovery/`; scripts `scripts/verify-medical-rag-recovery.cjs` and `Backend/tests/medicalRagRecoveryDb.test.js` use the retained database guard. The full cross-module and deployment regression is Task 07. Exhaustive contrast, delayed-provider saturation, cloud collection deployment and comprehensive cross-role regression remain unverified. After owner approval, migration 032 was applied to `medora_db`, the repeat run applied zero migrations and matched all 31 existing migration checksums, and the new request, receipt and citation provenance columns were read back successfully. Other developers must apply the new migration on their own local targets.
