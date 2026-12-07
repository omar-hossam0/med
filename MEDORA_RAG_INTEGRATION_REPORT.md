# MEDORA — Medical RAG Integration Report

**Scope:** connect the existing Python Medical RAG microservice (`midecalRag/`) to the
existing Express backend and the existing Doctor Medical AI frontend, without
rebuilding any of them.

**Status:** implemented and verified end to end against a **live** RAG instance using
**synthetic data only**, on an **isolated** Qdrant collection and manifest. Not
production-ready — the remaining blockers are listed in section K and none of them are
hidden behind a fallback.

- Date: 2026-12-07
- Backend: Express 5 / CommonJS / PostgreSQL (`medora_v1` locally)
- Frontend: Next.js 14.2.15 App Router
- RAG: FastAPI + Qdrant + FastEmbed + OpenRouter (Gemini fallback)

---

## A. Executive summary

The Medical AI page previously rendered fixture answers from
`src/lib/medical-ai/mock-data.ts`. It now renders answers produced by the Python RAG
service, reached only through the Express gateway:

```
Doctor browser
   │  POST /api/doctor/patients/:id/rag/ask        (session cookie + CSRF)
   ▼
Express gateway  ── requireAuth → requireRole("doctor") → rate limit → CSRF
   │                 → accessService.assertCareAccess(patient)
   │                 → conversation ownership → payload validation
   ▼  POST /rag/ask        (X-API-Key + X-Request-ID, bounded timeout/retries)
Python Medical RAG  ──→ Qdrant (patient-filtered hybrid retrieval) → LLM
   │
   ▼  { answer, sources[] }
Express gateway  ── response-shape validation → citation resolution against PostgreSQL
   │                 → rag_queries + rag_citations + audit (one transaction)
   ▼
Doctor browser  ── answer + evidence list + resolvable original record
```

Delivered:

1. A reusable, dependency-free HTTP client for the RAG (`integrations/ragClient.js`).
2. A reusable ingestion service usable by the future OCR pipeline and the future
   deterministic approved-report workflow (`POST /api/internal/agents/rag/documents`).
3. Doctor-scoped ask / summary / conversation-history endpoints with record-level
   authorization.
4. Persistence of generated answers and their citations in the existing
   `rag_queries` / `rag_citations` tables, distinguished from the older lexical
   reference retrieval by a new `engine` column.
5. A frontend that uses only real API data, with honest loading, empty, insufficient,
   busy, forbidden and unavailable states.

**The existing `POST /api/reference/rag/query` subsystem is untouched.** It still returns
verbatim excerpts and is still stored with `engine = 'reference_lexical'`.

---

## B. Repository audit findings

### B.1 What already existed and was reused

| Concern | Existing implementation | Reused as |
| --- | --- | --- |
| Session auth | `middleware/auth.js` (`medora_session` cookie) | unchanged |
| Role gate | `requireRole("doctor")` on the whole doctor router | unchanged |
| Record-level auth | `services/accessService.js` → `assertCareAccess(executor, ctx, patientUserId)` | called before every RAG request |
| CSRF | `middleware/csrf.js` (session-bound double submit) | unchanged, applied to the new POSTs |
| Rate limiting | `middleware/rateLimiter.js` | one new limiter added |
| Error envelope | `utils/httpError.js` + `middleware/errorHandler.js` (`{error, message, code, errors}`) | unchanged |
| Controller shape | `utils/controllerHelpers.js` → `handler()` returning `{success:true, ...}` | unchanged |
| Validation | `utils/validators.js` → `Validator` | unchanged |
| Transactions | `utils/dbHelpers.js` → `withTransaction` | used for persistence + audit |
| Audit | `services/auditService.js` (`record`, `recordClinicalAccess`, `recordSecurityDenial`) | reused |
| Service auth | `middleware/serviceAuth.js` (`x-service-token`) | internal ingestion |
| Patient directory | `services/doctorPatientsService.js` (`GET /api/doctor/patients`) | feeds the picker |
| Answer storage | `rag_queries` / `rag_citations` (migrations 012, 015) | extended by 021 |

### B.2 Conflicts and gaps found (documentation vs code)

1. **`LLM_PROVIDER` is not consumed.** `app/services/llm/factory.py` always builds
   `LlmChain([OpenRouterProvider(), GeminiProvider()])`. The variable is read into
   `Settings` and never used for selection. It is a label, not a switch.
2. **`/health` is liveness only.** It returns `{"status":"ok","service":"careos-rag","phase":0}`.
   `phase: 0` is historical and says nothing about completeness. A 200 does not prove
   Qdrant, the models or the providers work.
3. **No ingestion-status endpoint.** `manifest.get_document()` exists in Python but is not
   exposed over HTTP. `202 Accepted` is therefore the only honest state the backend can
   report.
4. **No deletion endpoints.** `delete_document()` / `delete_patient()` exist as internal
   vectorstore methods with no route. Express must not reach into Qdrant to compensate.
5. **Citation markers are stripped.** `generator.extract_citations()` removes `[n]` from
   the answer and returns `sources` in first-citation order. The answer therefore contains
   no markers, and `[n] → sources[n-1]` is not a guaranteed mapping.
6. **De-identification is partial and not applied everywhere.** `generator.py` scrubs only
   the retrieved context before generation. `history.py` (follow-up rewriting) and query
   expansion send the raw question and recent chat history to the external provider.
7. **`DB_URL` default is `sqlite:///./rag_manifest.db`,** while `.env` sets
   `careos_manifest.db`. The path is relative to the process working directory, so the
   service must be started from `midecalRag/`.
8. **The local database was two migrations behind the code.** `sessions.last_used_at`
   (migration 019) was missing, so `getSessionByToken()` failed for every request. 019 and
   020 were applied before verification (see section G.3).

---

## C. Environment verification

No secret value is reproduced here. Only presence and behaviour.

| Dependency | Result | Evidence |
| --- | --- | --- |
| Python runtime | **Verified** | 3.13.14, `.venv` created in `midecalRag/` |
| Python packages | **Verified** | `pip install -r requirements.txt` succeeded |
| `RAG_API_KEY` | **Verified** | present; enforced (bad key → 401) |
| `QDRANT_URL` / `QDRANT_API_KEY` | **Verified** | Qdrant Cloud reachable, collection exists |
| `COLLECTION_NAME` | **Verified** | `careos_medical_records` present; test collection created separately |
| Dense model / dimension | **Verified** | `paraphrase-multilingual-MiniLM-L12-v2`, 384 dims, `model_guard_ok` |
| Sparse model | **Verified** | `Qdrant/bm25` downloaded and loaded |
| `DB_URL` (SQLite manifest) | **Verified** | `careos_manifest.db` writable; test manifest used for the live run |
| `OPENROUTER_API_KEY` / model | **Verified** | generation succeeded in all live ask/summary calls |
| `GEMINI_API_KEY` | **Present, not exercised** | fallback is only used when OpenRouter fails; it did not fail |
| `LLM_PROVIDER` | **Present but inert** | not read by the provider factory (B.2.1) |
| `CLINIC_TIMEZONE` | **Verified** | `Africa/Cairo` |
| `CORS_ALLOWED_ORIGINS` | **Verified** | empty → CORS disabled (correct for an internal service) |
| `AUDIT_HASH_SALT` | **Absent** | per-process random salt; audit hashes differ across restarts |
| `AGENT_SERVICE_TOKEN` (Express) | **Was missing, now set** | generated locally so internal ingestion can authenticate |
| `RAG_BASE_URL` / `RAG_API_KEY` (Express) | **Added** | appended to `Backend/.env`; documented in `Backend/.env.example` |

`.gitignore` already covers `.env` and `.env.*` (with `!.env.example`), so no secret is
tracked.

---

## D. Implemented architecture

```
                       ┌──────────────────────────────┐
  /doctor/medical-ai   │  MedicalAIWorkspace (client) │
                       │  patients ← /api/doctor/patients
                       │  ask      ← .../rag/ask
                       │  summary  ← .../rag/summary
                       └──────────────┬───────────────┘
                                      │ credentials: "include" + x-csrf-token
                       ┌──────────────▼───────────────┐
                       │        Express gateway       │
                       │  medicalRagRoutes (on doctor)│
                       │  medicalRagService           │
                       │   • assertCareAccess         │
                       │   • conversation ownership   │
                       │   • payload + response rules │
                       │   • citation resolution      │
                       │   • persistence + audit      │
                       └──────────────┬───────────────┘
                                      │ X-API-Key, X-Request-ID, JSON
                       ┌──────────────▼───────────────┐
                       │      ragClient (HTTP)        │
                       │  timeout budget, bounded     │
                       │  retries, shape validation   │
                       └──────────────┬───────────────┘
                                      │
                       ┌──────────────▼───────────────┐
                       │     Python Medical RAG       │
                       │  retrieval → generation →    │
                       │  verification → sources      │
                       └───────┬──────────────┬───────┘
                               │              │
                        Qdrant Cloud    SQLite manifest
```

Invariants enforced in code:

- PostgreSQL is the source of truth; Qdrant is a derived index.
- Express never reads the manifest and never calls Qdrant.
- The browser never learns `RAG_API_KEY`, the RAG base URL or any retrieval tunable.
- No upstream call happens before `assertCareAccess` returns.
- A `patient_mismatch` citation withholds the entire answer (502), because the generated
  text may already contain that patient's content.
- `202 Accepted` is never displayed as "indexed".

---

## E. File changes

### Created

| File | Why |
| --- | --- |
| `Backend/config/ragConfig.js` | The only reader of `RAG_*`; `isConfigured()` makes the feature fail closed. |
| `Backend/integrations/ragClient.js` | Single HTTP client: paths, key, correlation id, time budget, bounded retries, response-shape validation, error normalisation. |
| `Backend/services/ragDocumentIdentity.js` | Namespaced document ids (`report:` / `doc:`) and the reserved-namespace rule. |
| `Backend/services/medicalRagService.js` | Authorization, payload building, citation resolution, persistence, audit, ingestion. |
| `Backend/controllers/medicalRagController.js` | Thin `handler()` wrapper, consistent with every other controller. |
| `Backend/tests/medicalRag.test.js` | 41 offline tests: client, identity, route authorization, citation resolution, error mapping. |
| `Backend/scripts/verify-rag-integration.js` | Live synthetic verification against an isolated RAG instance. |
| `database/migrations/021_medical_rag_integration.sql` | Additive schema for generated-answer storage. |
| `src/lib/medical-ai/format.ts` | Pure formatting helpers that replaced the mock module. |

### Modified

| File | Change |
| --- | --- |
| `Backend/routes/doctorRoutes.js` | Four routes on the existing doctor router; a dedicated `medicalAi` middleware stack. |
| `Backend/routes/internalAgentRoutes.js` | `POST /rag/documents`, `GET /rag/health` behind `requireServiceAuth`. |
| `Backend/middleware/rateLimiter.js` | `medicalRagLimiter` (12/min) below the upstream shared 60/min ceiling. |
| `Backend/package.json` | `test:medical-rag`; the suite added to `test`, `test:new`, `test:offline`. |
| `Backend/.env.example` | Placeholders for `RAG_BASE_URL`, `RAG_API_KEY`, timeouts, `RAG_ALLOW_SYNTHETIC_REPORTS`. |
| `database/medora.dbml` | `rag_queries.engine`/`request_id`; `rag_citations.source_document_id`/`source_doc_type`/`source_doc_date`; corrected `answer_status` length. |
| `src/lib/api/doctor.ts` | `medicalRagAsk`, `medicalRagSummary`, `listMedicalRagConversations`, `getMedicalRagConversation` + response types. |
| `src/lib/medical-ai/types.ts` | Camel-case `MedicalSource` with an explicit `resolution` union; operational state union. |
| `src/components/doctor/medical-ai/MedicalAIWorkspace.tsx` | Rewritten data layer: real directory, real ask, real summary, real history, stale-response guards. |
| `src/components/doctor/medical-ai/PatientSelectionDialog.tsx` | Takes the authorised directory as props; loading/error/retry. |
| `src/components/doctor/medical-ai/EvidencePanel.tsx` | Camel-case fields; "open the original record" only when resolvable. |
| `src/components/doctor/medical-ai/MedicalAIChat.tsx` | `[n]` no longer clickable (see F.5); explicit no-evidence note. |
| `src/components/doctor/medical-ai/PatientSummaryView.tsx` | Real error state; "demo fixture" disclaimer removed. |
| `src/components/doctor/medical-ai/ConversationSidebar.tsx` | Import moved to `format.ts`. |

### Removed

| File | Why |
| --- | --- |
| `src/lib/medical-ai/mock-data.ts` | 754 lines of fixture patients, conversations, answers and summaries. Nothing in `src/` imports it any more; there is no silent mock fallback left. |

### Environment (untracked, local only)

`Backend/.env` gained `RAG_BASE_URL`, `RAG_API_KEY` (copied from `midecalRag/.env`),
`RAG_REQUEST_TIMEOUT_MS`, `RAG_ALLOW_SYNTHETIC_REPORTS=1` and a generated
`AGENT_SERVICE_TOKEN`.

---

## F. API contracts

All responses use the repository envelope `{ success: true, ... }`; errors use
`{ error, message, code, errors? }`.

### F.1 `POST /api/doctor/patients/:id/rag/ask`

Auth: session cookie, role `doctor`, CSRF, 12/min.
Authorization: `assertCareAccess` for `:id`.

```json
{ "question": "What is the latest documented creatinine level?",
  "conversation_id": "uuid|null",
  "optional_filters": { "doc_type": "lab_result", "date_from": "2026-01-01" } }
```

```json
{ "success": true,
  "queryId": "…", "conversationId": "…", "patientId": "…",
  "question": "…",
  "answer": "The latest documented creatinine is 1.8 mg/dL.",
  "answerStatus": "answered",
  "sources": [ { "documentId": "doc:synthetic-lab-a-2026-11-20",
                 "docType": "lab_result", "docDate": "2026-11-20",
                 "referenceSnippet": "Creatinine: 1.8 mg/dL",
                 "resolution": { "resolvable": false, "reason": "no_local_record" } } ],
  "requestId": "…", "createdAt": "2026-12-07T19:24:01.000Z" }
```

`answerStatus` is `answered` when at least one source came back, otherwise
`insufficient_evidence` (the service's own fixed message, stored as such).

### F.2 `POST /api/doctor/patients/:id/rag/summary`

```json
{ "language": "en|ar", "max_documents": 1..50, "optional_filters": { … } }
```

Returns `{ status: ok|no_records|verification_failed, message, sections[], sources[] }`.
HTTP 200 is not success: `no_records` and `verification_failed` are business states the UI
renders differently. A summary is audited but **not** written to `rag_queries` — it is a
brief, not a conversation turn.

### F.3 `GET /api/doctor/patients/:id/rag/conversations` and `GET /api/doctor/rag/conversations/:id`

Owner-scoped and re-authorised on every call. `engine = 'medical_rag'` only, so a reference
thread can never be read through this route.

### F.4 `POST /api/internal/agents/rag/documents` (service token only)

```json
{ "patient_id": "uuid",
  "document_id": "doc:…",            // required unless report_id is used
  "report_id": "uuid",               // approved clinical report; derives report:<uuid>
  "uploaded_at": "2026-12-07T12:00:00Z",
  "user_selected_type": "lab_result|prescription|radiology|medical_report|session_report",
  "user_selected_date": "YYYY-MM-DD|null",
  "ocr_output": { "raw_text": "…", "lines": [], "detected_doc_type": "…", "extracted_date": "…" } }
```

Exactly one of `ocr_output` / `report_id` / `session_report_data`.
`report_id` reads the **doctor-approved** version from PostgreSQL and builds the payload
itself — a caller cannot supply clinical text for an approved report.
`session_report_data` is accepted only when `RAG_ALLOW_SYNTHETIC_REPORTS=1` **and** the
document id is outside the `report:` namespace.

Returns `202 { success: true, documentId, status: "processing" }`.

### F.5 Upstream mapping and the citation gap

| Express | RAG | Notes |
| --- | --- | --- |
| `question` | `doctor_query` | 1–2000 chars |
| `conversation_id` | — | backend-owned; history is loaded from PostgreSQL |
| `optional_filters.doc_type` | `optional_filters.doc_type` | enum only |
| `optional_filters.date_from` | `optional_filters.date_from` | `YYYY-MM-DD` |
| `sources[].document_id` | `sources[].document_id` | namespaced, resolved before display |

**Known gap:** the RAG strips `[n]` markers from `answer` and orders `sources` by first
citation. `[n] → sources[n-1]` is therefore not a contract. The UI renders `[n]` as plain
text and presents a numbered **evidence list** instead of inline citation links. Making
inline citations clickable would require an upstream contract that returns explicit
indices.

---

## G. Database changes

### G.1 Reused tables

`rag_queries`, `rag_citations`, `medical_reports`, `users`, `user_roles`, `roles`,
`care_relationships`, `audit_logs`, `sessions`.

### G.2 New migration — `021_medical_rag_integration.sql` (additive)

| Column | Type | Purpose |
| --- | --- | --- |
| `rag_queries.engine` | `varchar(32) NOT NULL DEFAULT 'reference_lexical'` | separates the lexical reference path from `medical_rag`; existing rows keep their true meaning |
| `rag_queries.request_id` | `varchar(128)` | joins a stored answer to the upstream request log |
| `rag_citations.source_document_id` | `varchar(128)` | the RAG document id, kept verbatim |
| `rag_citations.source_doc_type` | `varchar(32)` | contract document type |
| `rag_citations.source_doc_date` | `date` | resolved date, `NULL` when unresolvable |

Constraints: `rag_queries_engine_check` (`reference_lexical` | `medical_rag`); the citation
CHECK was **widened**, not replaced —
`reference → chunk_id NOT NULL`, `patient_record → source_label NOT NULL`,
`patient_document → source_document_id NOT NULL`. Indexes:
`idx_rag_citations_source_document` (partial) and
`idx_rag_queries_engine_conversation` (partial).

No existing migration was edited. `relevance_score` is left `NULL` for RAG citations: the
service returns no score and one is never invented.

### G.3 Migrations applied to the local database

| Migration | Action |
| --- | --- |
| 019 `session_activity` | **Applied** — required by the current `authService` (`sessions.last_used_at`); without it every authenticated request failed |
| 020 `reception_operations` | **Applied** — additive only; brought the DB in line with the shipped receptionist feature |
| 021 `medical_rag_integration` | **Applied** — additive only |

`npm --prefix Backend run db:validate` now reports **51 DBML tables / 51 live tables,
896 checks, `[OK]`**. Before this work it reported 5 mismatches.

### G.4 Data lifecycle decisions

- Deleting a `rag_queries` row cascades its citations (existing FK) and leaves `audit_logs`
  intact — the audit trail is the record of access, not the answer text.
- Conversation "deletion" in the UI removes the thread from the current view only. There is
  no delete endpoint, and none was invented.
- Deleting a patient from PostgreSQL does **not** remove their vectors from Qdrant. This is
  a production blocker, not a hidden behaviour (section K).

---

## H. Frontend integration

- **Patient list** — `GET /api/doctor/patients` (limit 200). No hardcoded ids. The deep link
  `?patient=` is honoured only when the id is in the authorised directory.
- **Ask** — real `POST .../rag/ask`. Assistant messages are created only from a successful
  response; a failure produces an error banner with a retry, never a fabricated answer.
- **Summary** — real `POST .../rag/summary`, with `ok` / `no_records` / `verification_failed`
  rendered distinctly, plus an explicit error state with retry.
- **Evidence** — the service's `referenceSnippet`, document type and date. An "open the
  original clinical record" link appears **only** when the backend resolved the document to
  a report this doctor may open (`resolution.openPath`); otherwise the panel says no
  original record is linked.
- **History** — persisted threads are listed and hydrated on selection; a brand-new local
  conversation is replaced by its server id on the first answer.
- **Patient switching** — `activePatientRef` + a request token discard any response that
  arrives after the patient changed, so one patient's answer can never land in another's
  thread. Conversations, evidence and summaries are cleared on switch.
- **States implemented** — loading, empty (no patients / no messages), insufficient
  evidence, rate-limited, forbidden, service unavailable, timeout, network error,
  unauthorized.
- **No mock fallback.** `mock-data.ts` is deleted; no component imports fixture content.

The visual design, layout, typography, icons and both themes are unchanged; only the data
layer and the states were replaced.

---

## I. Test report

### Executed in this environment

| Command | Result |
| --- | --- |
| `npm --prefix Backend run test:medical-rag` | **41/41 pass** |
| `npm --prefix Backend run test:offline` (unit + rbac + medicalRag) | **95/95 pass** |
| `npx tsc --noEmit` | **clean** |
| `npx next lint --dir src` | **no warnings or errors** |
| `npx next build` | **success** (`/doctor/medical-ai` 19.4 kB) |
| `npm --prefix Backend run db:validate` | **`[OK]`**, 51 tables, 896 checks |
| `midecalRag: python -m pytest -q` | **238 passed** |
| `node Backend/scripts/verify-rag-integration.js` (live, isolated collection) | **22/22 checks pass** |
| Downtime scenario (RAG pointed at a closed port) | **503 `rag_unavailable`**, rest of the doctor workspace 200, failure audited, no query row written |

### Live synthetic scenario results

| Check | Result |
| --- | --- |
| 5 synthetic documents ingested → 202 | pass |
| All 5 reached `indexed` in the isolated manifest | pass |
| "Latest creatinine" → returns 1.8 mg/dL with 2 sources | pass |
| Trend question surfaces 1.5 **and** 1.8 | pass |
| Medication question → Amlodipine 5 mg | pass |
| Patient B's answer contains 0.9 and **not** 1.8 | pass |
| Patient A's answer never contains patient B's value | pass |
| Doctor without care access → 403, no upstream call, no row written | pass |
| Summary (en) → `status: ok`, no cross-patient leakage | pass |
| Summary (ar) → 200 `status: ok` | pass |
| `doc:` citations carry no fabricated original-record link | pass |
| Stored thread readable by its owner | pass |
| Unknown `report_id` → 404 | pass |
| Cleanup removed every synthetic query row | pass |

### Not executed / blocked

| Item | Why |
| --- | --- |
| `report:<uuid>` ingestion against a real approved report | the dev database contains no approved report; only the 404 path was exercised live. The mapping logic is covered by unit tests. |
| Gemini fallback | OpenRouter never failed, so the fallback never ran |
| Frontend browser walkthrough | no authenticated browser session was driven; the UI was validated by `tsc`, lint, build and the API contract it consumes |
| DB-backed backend suites (`npm run test:db`) | they write fixtures into the development database; the offline suites plus the live synthetic run cover the same paths without that side effect |
| Real patient data | out of scope by policy |

---

## J. Manual testing guide

**1. Start the RAG service** (from `midecalRag/`, so the relative manifest path resolves):

```powershell
cd midecalRag
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

First start downloads the embedding models (~80 s). Wait for
`model_guard_ok` and `Application startup complete`.

**2. Start the backend and frontend:**

```powershell
npm --prefix Backend run dev     # http://localhost:5000
npm run dev                      # http://localhost:3000
```

**3. Verify configuration:** `GET http://localhost:5000/api/internal/agents/rag/health`
with `x-service-token: $AGENT_SERVICE_TOKEN`. Expect `configured: true, reachable: true`
and the note that readiness is not verified.

**4. Ingest synthetic documents** (service token required):

```powershell
$body = @{
  patient_id = "<a patient UUID you have care access to>"
  document_id = "doc:synthetic-lab-001"
  uploaded_at = "2026-12-07T12:00:00Z"
  user_selected_type = "lab_result"
  user_selected_date = "2026-11-20"
  ocr_output = @{
    raw_text = "Synthetic Laboratory Report`nCreatinine: 1.8 mg/dL"
    lines = @("Synthetic Laboratory Report", "Creatinine: 1.8 mg/dL")
    detected_doc_type = "lab_result"
    extracted_date = "2026-11-20"
  }
} | ConvertTo-Json -Depth 5

Invoke-RestMethod -Method Post -Uri http://localhost:5000/api/internal/agents/rag/documents `
  -Headers @{ "x-service-token" = $env:AGENT_SERVICE_TOKEN } `
  -ContentType "application/json" -Body $body
```

Expect `202` and `status: processing`. **This does not mean indexed.**

**5–9.** Sign in as a doctor, open `/doctor/medical-ai`, select an authorised patient, ask
"what is the latest documented creatinine level?", and generate a patient summary. Evidence
appears in the right-hand panel; each entry expands to the retrieved excerpt.

**10.** Inspect a citation: with a `doc:` document the panel states that no original record
is linked. With a `report:` document ingested from an approved report, the panel offers
"open the original clinical record", which navigates to the consultation workspace.

**11. Unauthorised access:** pick a patient the doctor has no relationship with. The request
must return `403 clinical_access_denied` and the UI must show the authorisation message —
not a network error, and not an empty answer.

**12. RAG downtime:** stop the Python service and ask again. Expect "The Medical AI service
is temporarily unavailable. Your patient records are unaffected." The rest of the doctor
workspace keeps working.

---

## K. Remaining upstream gaps

**Implemented and verified:** gateway client, authorization, ask, summary, conversation
history, internal ingestion (OCR-shaped and approved-report-shaped), citation resolution,
persistence, audit, bounded retries, graceful degradation, frontend integration.

**Existing upstream limitations (not fixed, not hidden):**

1. **Ingestion status** — no HTTP endpoint; `processing` is reported as-is and never
   auto-promoted to `indexed`.
2. **Deletion / revocation** — no HTTP endpoints. Deleting a patient in PostgreSQL leaves
   their vectors in Qdrant, so a revoked document can still influence an answer. **This is
   the primary production blocker.**
3. **Readiness** — `/health` proves liveness only.
4. **Idempotency** — per-document replacement exists; the lock is process-local, so there is
   no distributed guarantee. `ragClient` therefore never retries ingestion by default.
5. **Durability** — FastAPI `BackgroundTasks` is not a durable queue; a restart can
   interrupt indexing (stale rows are recovered to `failed` at startup).
6. **Privacy** — retrieved context is regex-scrubbed, but the question and recent chat
   history are sent to the external provider unscrubbed, and Qdrant payloads hold original
   text. Requires a recorded owner/legal decision before real patient data.
7. **Citation indices** — see F.5.
8. **Rate limiting** — 60/min, process-local, keyed by the shared service key, so one doctor
   can affect others. The Express limiter (12/min per client) bounds the common case only.
9. **Evaluation quality** — cross-language retrieval and absent-fact correctness remain
   open evaluation concerns; the relevance floor is deliberately `0.0`.

**Production-readiness blockers:** deletion/revocation, the privacy decision, secret
rotation (the shared keys have been handled in plaintext locally), and the absence of a
readiness probe.

---

## L. Future OCR and Agent 1 integration points

Both future workflows call **one** existing function — no new ingestion path is needed.

```
OCR service ──► ocr_output ──┐
                             ├─► POST /api/internal/agents/rag/documents ─► ragClient.ingestDocument
approved report ──► report_id┘
```

- **OCR:** call the internal route with `ocr_output`, the authorised `patient_id`, a stable
  `document_id`, `uploaded_at`, the user-selected type and optional date. The route already
  validates shape, size and mutual exclusion, and never forwards raw file bytes.
- **Agent 1 / deterministic backend:** call it with `report_id`. The backend reads the
  **doctor-approved** `report_versions` row, maps
  `chief_complaint / history_of_present_illness / assessment_and_diagnosis / treatment_plan`
  plus `rendered_text` into `session_report_data`, and derives `document_id = report:<uuid>`.
  An unapproved or missing report is refused (`409 report_not_approved` / `404`).
  The caller cannot supply clinical text for an approved report.

When a patient-document table is added, only `ragDocumentIdentity.parseDocumentId` and
`resolveSources` need to learn the new mapping; the namespace is already reserved.
