# Medora — Completion Status Report

**Baseline date:** 2026-12-11

**Revisions:** 2026-12-12 recorded the original stack run and scheduling assessment. 2026-12-14 adds the synthetic release demonstration and current evidence below. Sections 1–8 preserve the earlier assessment.

**Scope:** whole repository (frontend, backend, database, three Python AI services)  
**Method:** follow one synthetic visit through real API calls, run adjacent suites in isolated databases, and verify the doctor publish interaction in the browser.

---

## 0. Demonstration results · 2026-12-14

**The synthetic clinical workflow reached patient release and withdrawal with live Colab.** A verified patient registered, completed their profile and booked an available slot. Reception confirmed the booking and checked the patient into the queue. The assigned doctor started the visit, recorded consent, uploaded the pinned synthetic WAV, obtained a Whisper draft and approved a corrected transcript. The live Agent 1 worker produced two linked drafts. The doctor approved and explicitly released Report 1. The patient read the exact released version, and withdrawal removed the patient-facing report, visit link and generic alert. The immutable reviewed version and its audit trail remained. The full trace is in [the workflow guide](WORKFLOW_CURRENT_AND_TARGET.md).

| Verification | Result | Scope |
| --- | --- | --- |
| Single-case clinical API demonstration | 2 passing runs | One run with deterministic Colab responses and one with live Whisper and Agent 1. Both used real Express, PostgreSQL, the internal report worker and the report release endpoints. |
| PostgreSQL-backed endpoint suites | 175 distinct passing cases | Booking/queue 10, scheduling 8, reception 35, clinical 11, patient 9, doctor workspace 16, report dispatch 10, transcription 17, report release 1, document lifecycle 16, Admin 23, Admin extensions 10 and reference OCR/RAG 9. Focused live checks passed for the pinned Whisper fixture and Agent 1 generation from the separately approved manual fixture. |
| Offline backend and focused checks | 238 backend offline, 8 auth, 33 scheduler gateway and 7 RAG document client cases passed | Scheduler and patient-document RAG client checks use fixture upstream responses. Document lifecycle checks use a loopback OCR service fixture. Reference coverage includes quality approval, indexing, citations and an insufficient-evidence response. |
| Frontend | TypeScript passed, 10 report adapter cases passed, 14 browser theme/width combinations checked | The actual doctor review panel used fixture API responses in the browser. The publish action sent the selected version, published state survived reload, and minimum enabled-button contrast was 4.75:1. |
| Database migrations and canonical DBML | 27 migration checksums matched. The DBML validator passed with 56 matching tables, 147 references and 9 table groups. | The demonstration wrote only to disposable clusters. |
| Legacy schema suite | 24 assertions passed, then 5 failures stopped the suite before workflow fixtures | The suite expects the previous 55-table inventory and older migration list. It reports the extra `user_avatars` table and a migration inventory mismatch. This suite is unresolved. |

### Current limits and owners' decisions

- The demonstration's provider inputs were the repository's pinned fictional WAV and fixed fictional transcript. The notebook and tunnel are temporary. The registration path used a local email verification preview. External email delivery and real patient data transfer were outside the run.
- Report 1 is releasable after doctor approval. Report 2 is private and its Agent 2 evidence and conflict contract awaits owner review. Report 3 remains reserved. Automated Agent 2 organization and Agent 3 follow-up confirmation were not exercised in the same visit.
- The browser used fixture responses for publish verification. A full browser journey against real APIs, including browser microphone upload and API-driven progress, still needs a separate run. The appointment, consultation and patient withdrawal checks in this report used real HTTP APIs.
- The document and scheduler checks used local fixtures. Live Gemini OCR, patient-document RAG ingestion/deletion and a live scheduler remain unverified here. The known migration 011 lab-order provenance defect limits the release suite to disclosure of a pre-seeded laboratory fixture.

---

## 1. Historical executive summary · 2026-12-11 and 2026-12-12

| Area            | State                                                                                                          |
| --------------- | -------------------------------------------------------------------------------------------------------------- |
| Database        | 55 tables, 23 migrations, DBML matches PostgreSQL exactly                                                      |
| Backend API     | 11 routers, 177 route handlers, all mounted                                                                    |
| Frontend        | 44 pages; 32 components call a real API client                                                                 |
| AI services     | 3 (OCR, Medical RAG, Appointment Scheduler)                                                                    |
| Automated tests | ~464 passing across 6 suites                                                                                   |
| **Overall**     | **The clinical core is built. The remaining gaps are integration and configuration, not missing foundations.** |

The single largest functional gap is **patient document handling in the UI**: the backend pipeline is complete and live-verified, but the frontend still runs a demo upload and seeds the documents list from mock data.

The second is **triage input quality**: the Dates Agent is implemented and tested, but it is fed a short dropdown reason rather than the patient's own description, and it is switched off by default (§3.3). Measured against its own design document it is **~70% implemented** — ~95% of the engine, but only ~25% of the patient-facing intake.

On 2026-12-12 the six open product questions were settled (§8). Two of them change the plan materially: **Gemini is now permitted for patient documents**, which resolves the Arabic quality ceiling documented in §2.4; and **AI scheduling is in scope**, so the scheduler must be enabled and verified rather than left dormant.

The 2026-12-12 run (§5.1) reached transcript approval and stopped at report generation. The 2026-12-14 run in §0 supersedes that finding for the synthetic clinical release path.

---

## 2. What is implemented

### 2.1 Database

55 physical tables across 9 modules, 23 applied migrations.

| Module          | Notable tables                                                                                                              |
| --------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Identity & auth | `users`, `roles`, `permissions`, `sessions`, `mfa_credentials`, `email_verification_tokens`                                 |
| Profiles        | `patient_profiles`, `doctor_profiles`, `staff_profiles`, `specialties`, `departments`                                       |
| Scheduling      | `appointments`, `doctor_availability`, `doctor_time_off`, `appointment_notes`, `appointment_proposals`                      |
| Consultations   | `consultations`, `consultation_consents`, `consultation_recordings`, `transcripts`, `transcript_versions`                   |
| AI & reports    | `agent_executions`, `medical_reports`, `report_versions`, `record_update_proposals`, `follow_ups`                           |
| Medical records | `medical_conditions`, `patient_medications`, `patient_allergies`, `medical_history_entries`, `test_orders`, `test_results`  |
| OCR & RAG       | `patient_documents`, `patient_document_versions`, `reference_documents`, `reference_chunks`, `rag_queries`, `rag_citations` |
| AI scheduling   | `appointment_scheduling_runs`, `appointment_scheduling_results`                                                             |
| Operations      | `notifications`, `audit_logs`, `schema_migrations`                                                                          |

Integrity work that is genuinely done: append-only audit trail, immutability triggers on transcript/report versions and on document file identity, provenance gates that refuse Agent-2 facts without an approved proposal, single-admin enforcement, and a composite foreign key preventing a document from adopting another document's version.

### 2.2 Backend API

| Router                   | Handlers | Mount                    |
| ------------------------ | -------- | ------------------------ |
| `doctorRoutes`           | 51       | `/api/doctor`            |
| `staffRoutes`            | 32       | `/api/staff`             |
| `patientRoutes`          | 25       | `/api/patient`           |
| `referenceRoutes`        | 13       | `/api/reference`         |
| `authRoutes`             | 13       | `/api/auth`              |
| `adminExtensionRoutes`   | 13       | `/api/admin`             |
| `adminRoutes`            | 11       | `/api/admin`             |
| `internalAgentRoutes`    | 7        | `/api/internal/agents`   |
| `patientDocumentsRoutes` | 5        | `/api/patient/documents` |
| `doctorDocumentsRoutes`  | 4        | `/api/doctor`            |
| `notificationRoutes`     | 3        | `/api/notifications`     |

Authorization is enforced server-side: role gates plus record-specific checks (`accessService.assertCareAccess`), constant-time service-token comparison, CSRF on mutations, and rate limiting per surface.

### 2.3 AI agent surface

Internal service endpoints, authenticated by shared token:

- `POST /api/internal/agents/transcription`
- `POST /api/internal/agents/reports` (Agent 1)
- `POST /api/internal/agents/profile-organization` (Agent 2)
- `POST /api/internal/agents/follow-up-scheduling` (Agent 3)
- `POST /api/internal/agents/extraction`
- `POST /api/internal/agents/rag/documents`, `GET .../rag/health`

The human-in-the-loop rule is enforced in the database, not just the UI: a doctor must approve a transcript version before Agent 1 may consume it, and an Agent-2 fact cannot be written without an approved proposal.

### 2.4 OCR pipeline (this workstream)

Complete and live-verified end to end.

| Layer                 | Status                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------- |
| OCR service hardening | API key mandatory, CORS allowlist, rate limit, JSON logs, magic-byte validation, 50-page cap, port 8001 |
| Backend client        | Typed error taxonomy, retries only retryable codes, no clinical content in logs                         |
| Storage               | Server-generated keys, SHA-256 on write, atomic writes, idempotent delete                               |
| Orchestration         | `FOR UPDATE SKIP LOCKED` queue, 3-attempt backoff, checksum re-verified before OCR                      |
| Schema                | Migration 022, two tables, new `patient_document_ocr` agent code                                        |
| RAG handoff           | Reuses the existing client; `202` treated as accepted, not indexed                                      |

Live verification: **19/19 checks** against the real service, including byte-identical text through the API path and no clinical content in `audit_logs`.

**Engine policy (changed 2026-12-12).** Patient documents were previously restricted to Tesseract by decision D6. Measured against a real Arabic prescription, Tesseract could not read the decorative calligraphic face under any of 12 tested configurations (best result: 4 of 12 key tokens), while Gemini recovered the drug names, the dosages and the date `2024-11-24` correctly. **Decision 2** therefore moves patient documents to Gemini; the compliance consequences are recorded in §8.

---

## 3. What is partially complete

### 3.1 Frontend integration — the main gap

Most screens are real. **32 components call an API client**, and `src/lib/mock/*` is mostly a shared *types and formatters* module rather than live data — a misleading name, but not a functional problem.

| Screen                                                                           | Reality                                        |
| -------------------------------------------------------------------------------- | ---------------------------------------------- |
| Patient dashboard, appointments, lab results, prescriptions, my doctors, profile | **API-backed**                                 |
| Receptionist appointments, patients, waiting queue, overview, profile            | **API-backed**                                 |
| Doctor schedule, patients, consultation workspace, availability, Medical AI      | **API-backed**                                 |
| Admin users, departments, AI monitoring                                          | **API-backed**                                 |
| **Patient medical records → Documents**                                          | **Mock-seeded** (`documents as seedDocuments`) |
| **Patient medical records → Upload Document**                                    | **Demo only** — `setTimeout`, no request       |

So exactly one module remains demo: the documents tab.

### 3.2 Medical RAG

Implemented and tested (41 offline tests, live synthetic run recorded), but **not configured on this machine**: `RAG_BASE_URL` is absent from `Backend/.env`. Documents therefore stop at `ocr_succeeded` with `rag.status = "not_configured"`. No Qdrant indexing has been exercised here.

### 3.3 AI triage and appointment scheduling (the "Dates Agent")

The design document `Dates-Agent-Overview-and-Integration.md` describes a patient-facing intake form (name, phone, free-text case description) triaged by an AI into a severity level 1–5 plus a maximum safe wait, followed by deterministic slot assignment.

**What exists in the repository** is a working, more conservative version of that idea:

| Component | Location |
|---|---|
| Triage + assignment service | `scheduler_api.py` — LangGraph graph, Groq-hosted model, deterministic assignment |
| Gateway | `Backend/integrations/schedulerClient.js` + `Backend/services/aiSchedulingService.js` |
| Persistence | `appointment_scheduling_runs`, `appointment_scheduling_results` (migration 023) |
| Staff surface | `POST /api/staff/ai-scheduling/runs`, `GET .../runs/:id`, `GET .../eligible-requests`, `POST .../proposals/:id/confirm` |
| Doctor surface | `GET /api/doctor/ai-scheduling/reviews`, `POST .../reviews/:id/decision` |
| UI | `AiSchedulingPanel.tsx` (receptionist), `SchedulingReviewPanel.tsx` (doctor) |
| Tests | `aiScheduling.test.js` — 33 |

**Spec compliance, item by item:**

| Spec requirement | Status | Evidence |
|---|---|---|
| Severity 1–5 with a maximum safe wait | ✅ | `urgency_level: Literal[1..5]`, `max_safe_wait_hours` bounded 0–720 and clamped to the level |
| AI interprets, code decides | ✅ | `score_patients` / `assign_slots` are deterministic Python; the model only classifies |
| Unclear or overdue → human review | ✅ | `needs_human_review`, `review_required`, `emergency_escalation`; doctor decision endpoints |
| Backend sets the booking time | ✅ | Uses `appointments.requested_at`, never a client clock |
| No phone number to the agent | ✅ | Payload carries only `id`, `name`, `case`, `filldate` |
| Dates as ISO 8601 with a time zone | ✅ | `.toISOString()` outbound; `to_utc()` normalises inbound. Note it **coerces** a naive datetime to UTC rather than rejecting it, so a timezone-less input is assumed UTC instead of failing |
| Agent receives datetimes as objects | ✅ | Pydantic `datetime` fields |
| Snake_case + ISO in the response | ✅ | `ScheduleRow`: `rank`, `patient_id`, `level`, `booked_at`, `appointment`, `status` |
| Patient form must not wait for the agent | ✅ | Booking never calls the agent; the run is a separate staff action with a loading state |
| Agent failure surfaces as 503 with a clear message | ✅ | `scheduler_timeout`, `scheduler_provider_error` mapped to operational copy in the panel |
| Level and reason are doctor-only | ✅ | No patient-facing screen renders `level` |
| `GROQ_API_KEY` only in the backend `.env` | ⚠️ | Read from env, but **not documented in `.env.example`** |
| Validate in both places | ⚠️ | Pydantic validates; the backend requires a non-empty reason and truncates to a maximum, but there is **no 10-character minimum** |
| **Patient intake form (name, phone, case 10–2000)** | ❌ | **No anonymous intake exists.** Patients are registered accounts; triage runs over `appointments` with `status='requested'` |
| **Case description in the patient's own words** | ❌ | `appointments.reason` is a **dropdown value, `varchar(255)`**. `patient_notes` (`varchar(1000)`) exists but is **not** included in the eligible query or sent to the agent |
| **Emergency warning above the form (call 123)** | ❌ | Not present on any patient screen |
| **Four endpoints** (`/api/patients`, `/api/slots`, `/api/schedule/run`, `/api/schedule`) | ⚠️ | Deliberately different: **one stateless `POST /schedule`**; the backend owns persistence and supplies patients and slots per request. Slots are generated from the doctor's availability rules and existing bookings (`schedulingService.generateSlots`), not posted to a `POST /api/slots` |

**Three deviations worth naming:**

1. **The agent is fed a reason code, not a narrative.** This is the most consequential gap. The spec's whole premise is that the model reads a description in the patient's words; here it receives a short dropdown value such as "Fever". Severity classification will be markedly weaker than the design assumes, and `patient_notes` — the closest thing to a narrative — is already stored but unused.
2. **There is no anonymous intake.** A person cannot submit a case without a patient account and a booking request. That is defensible for a clinical platform, but it means the spec's "form → API → database" path does not exist as drawn.
3. **The safety notice is missing.** The spec calls for a permanent emergency message above the form and, ideally, an immediate level-1 response on submit. Neither exists.

**Where the implementation is stronger than the spec:** patient names are **pseudonymised** before leaving the backend (`Patient 1`, `Patient 2`); the provider only ever sees the case text. Real names stay in PostgreSQL. The spec only required dropping the phone number.

**Deployment state:** `SCHEDULER_ENABLED` defaults to `false`, no `SCHEDULER_*` variable is documented in `.env.example`, and none is set in `.env`. The feature is therefore built, tested and switched off — and the service has not been exercised end to end in this environment.

**Decision 4 (2026-12-12) places AI scheduling in the deliverable**, so this dormant state is now a defect to close rather than an acceptable default. Two follow-ups follow directly: document the `SCHEDULER_*` and `GROQ_API_KEY` variables, and run the service live once to confirm the 33 tests reflect reality.

#### Coverage assessment

Percentages below are a judgement, not a measurement. The weighting reflects how load-bearing each part of the design document is.

**Overall: approximately 70%, very unevenly distributed.**

| Slice | Coverage |
|---|---|
| Triage and assignment engine | ~95% |
| Backend integration and persistence | ~85% |
| Doctor-facing review UI | ~100% |
| **Patient-facing intake** | **~25%** |
| Safety requirements | ~40% |
| Deployment readiness | ~30% |

The engine is essentially complete. The missing third lives on the **patient side of the flow**, not in the algorithm.

| Spec section | Coverage | Missing |
|---|---|---|
| §1 Severity 1–5, max wait, code decides, human review | 100% | — |
| §2 Form → API → DB → agent → schedule | 60% | No intake form; patients are pre-registered accounts |
| §3 Form fields (`name`, `phone`, `case` 10–2000), server-set `filldate` | 45% | No free-text case; triage gets a `varchar(255)` dropdown reason |
| §4 Four endpoints and response shape | 55% | `/api/patients` and `/api/slots` do not exist; one stateless `POST /schedule` instead |
| §5 Four integration rules | 85% | No 10-character minimum; naive datetimes coerced rather than rejected |
| §6 Backend code example | 60% | Concept implemented, contract deliberately different |
| §7 Frontend submit example | 40% | No standalone form; the booking form uses different fields |
| §8 Display rules | 70% | Doctor column fully done; patient column partial; no emergency copy |
| §9 Pre-delivery checklist | 60% | 6 of 10 met, 2 partial, 2 not met |

**Pre-delivery checklist detail:** met — server-set booking time, ISO dates with timezone, form does not wait for the agent, agent sees only the case (plus pseudonymised names), 503 on agent failure, CORS configured. Partial — validation in both places (no minimum length), `GROQ_API_KEY` in `.env` only but undocumented. Not met — JSON field names (`name`/`phone`/`case` vs `reason`/`notes`), and the emergency message above the form.

**What the missing ~30% actually consists of.** Three of the four items are cheap:

1. **Send `patient_notes` to the agent** instead of only `reason`. The column already exists and the booking form already captures it — one line in the eligible query and the payload, no schema change. This alone lifts §3 and §5 substantially.
2. **Add the emergency notice** to the booking form. Frontend copy only.
3. **Document `SCHEDULER_*` and `GROQ_API_KEY`** in `.env.example` and enable `SCHEDULER_ENABLED`. Configuration only.
4. **The anonymous intake form** would be the genuinely expensive item — a new unauthenticated surface with its own abuse and privacy questions. **Decision 5 rules it out**; the existing booking-request path is the home for triage, so this is no longer part of the missing 30%.

**Bottom line.** If the question is *"does the AI triage and scheduling work as designed?"* — yes, and the doctor-facing side exceeds the spec (urgency, AI reason, red flags, safe wait and a suggested slot are all shown). If the question is *"can a patient describe their symptoms and be triaged?"* — no. That path does not exist; patients book with a dropdown reason and triage runs afterwards as a staff action. Closing items 1–3 would move the figure from ~70% to ~85% with no architectural work.

### 3.4 Prescriptions

The patient prescriptions page is API-backed, but **there is no `prescriptions` table**. Prescriptions are derived from `patient_medications`, which is only written through an approved Agent-2 `patient_medication` proposal. There is no "doctor writes a prescription" form.

**Decision 3 (2026-12-12) postpones the document-to-medication step.** An uploaded prescription therefore remains text attached to a document; it is not expected to appear on this page for now. The gap is deferred, not forgotten.

---

## 4. What is not implemented

| #  | Gap                                                                                    | Impact                                                                       |
| -- | -------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| 1  | **Frontend document API client** — no functions for `/api/patient/documents`           | Documents tab cannot leave demo state                                        |
| 2  | **No file download/stream endpoint** — `getSignedUrl` returns `null` for local storage | Stored originals cannot be previewed or downloaded                           |
| 3  | **`request()` forces `Content-Type: application/json`**                                | Multipart upload would break; needs a multipart variant                      |
| 4  | **Category mismatch** — UI has "Other"; backend accepts only 4 types                   | A user choice has no server representation                                   |
| 5  | **No OCR display in the UI**                                                           | `ocrText`, `detectedType`, `extractedDate` are returned but rendered nowhere |
| 6  | **No document → structured prescription step**                                         | An uploaded prescription never becomes a medication record                   |
| 7  | **RAG has no delete endpoint**                                                         | Document deletion erases the object but not the vectors                      |
| 8  | **No confidence signal in the OCR contract**                                           | A badly garbled result is indistinguishable from a good one                  |
| 9  | **Report 3** (separate medical report)                                                 | Purpose, recipient and storage remain unresolved per AGENTS.md               |
| 10 | **`documents: 0` hardcoded** in the medical-record feed                                | Dashboard counters understate reality                                        |
| 11 | **No patient free-text case description** — triage reads `appointments.reason` (a `varchar(255)` dropdown); `patient_notes` is stored but never sent to the agent | Severity classification is far weaker than the Dates Agent design assumes |
| 12 | **No emergency warning** above the booking form (call 123 / go to A&E)                  | A level-1 patient may wait for a staff-triggered run instead of seeking help |
| 13 | **`SCHEDULER_*` and `GROQ_API_KEY` undocumented** in `.env.example`; `SCHEDULER_ENABLED` defaults to `false` | The scheduler cannot be enabled from the documented setup alone              |
| 14 | **No agent service exists** — the Agent 1/2/3 contracts have no implementation and `AGENT_SERVICE_TOKEN` is unset | **The single largest blocker.** A consultation reaches an approved transcript and stops. No reports, no record updates, no follow-up proposals |
| 15 | **Login is rate-limited to 15 minutes** after repeated attempts | Correct security, but it makes manual QA impractical; needs a development override |

The decisions in §8 change the status of four of these: **#6 is postponed**, while **#11, #12 and #13 are now committed work** rather than open questions.

**Gap #14 deserves emphasis.** The gaps above it are local and fixable in hours. #14 blocks an entire chain — report generation, doctor review, publishing, the patient's Reports page and Agent 2's record proposals all sit behind one service that does not exist. It is the reason the live run in §5.1 stops at step four of seven.

---

## 5. Verification evidence

All commands were executed in this pass unless marked otherwise.

| Suite                        | Result                                |
| ---------------------------- | ------------------------------------- |
| `npm test` (Backend)         | **224 / 224**                         |
| `npm run test:documents`     | **16 / 16**                           |
| `npm run test:schema`        | **132 / 132**                         |
| `npm run test:reception`     | **35 / 35**                           |
| `npm run test:ai-scheduling` | **33 / 33**                           |
| OCR service `pytest`         | **24 / 24**                           |
| `npm run db:validate`        | **55 / 55 tables, DBML ≡ PostgreSQL** |
| `tsc --noEmit`               | clean                                 |
| Live OCR end-to-end          | **19 / 19**                           |

**Not re-verified in this pass:** email delivery (Resend/SMTP), Firebase Google sign-in, RAG against a live Qdrant, and the AI scheduler against a running `scheduler_api.py`.

### 5.1 Live end-to-end verification (2026-12-12)

Run against the real stack — Express on `:5000`, OCR service on `:8001`, `medora_db` — using the four seeded accounts. Tests were driven at the **API layer the UI calls**, not through a browser.

| Area | Result |
|---|---|
| Authentication (admin, doctor, receptionist, patient) | 4/4 |
| RBAC — 7 cross-role negatives + 3 anonymous | 10/10, all 403/401 |
| Admin surface (dashboard, AI monitoring ×6, users, departments) | 11/11 |
| Patient reads (12 endpoints) | 12/12 |
| Receptionist (7 endpoints + parameter validation) | 7/7 |
| Doctor (8 endpoints + 5 clinical reads) | 13/13 |
| **Booking → confirm → check-in → start → complete** | **14/14** |
| **Consultation: start → 3 consents → transcript → version → approve** | **13/13** |
| **Document upload → OCR** | **7/8** |
| Doctor document access + role isolation | 4/4 |

**State transitions confirmed in the database, not just the API:**

```
appointments  : requested → confirmed → checked_in → in_progress → completed
consultations : scheduled → in_progress → completed
transcripts   : draft → approved
patient_documents : ocr_pending → ocr_succeeded
```

**The two genuine failures** were both predicted gaps, now confirmed live:

1. `GET /api/patient/documents/:id` returns `ocrText` to the patient — **decision D1 is violated** (B1).
2. `GET /api/patient/documents/:id/file` returns **404** — no file endpoint (B2).

**Where the chain stops:** with an approved transcript, `medical_reports` contains **0 rows** and `POST /api/internal/agents/reports` answers **503**. Nothing downstream of step 5 is reachable.

**Scheduler configuration as the receptionist sees it:** `{enabled:false, configured:false, baseUrlPresent:false, apiKeyPresent:false, reachable:false}`.

**Operational finding:** repeated logins trigger a 15-minute lockout (`429`, `retry-after: 751`). Correct behaviour, but it blocks manual QA; a development override is advisable.

**Test data created in `medora_db`:** appointment `35af7199…` (completed), consultation `70b1cf4f…` (completed), transcript `7119b6f2…` (approved) with three granted consents, and document `6fe0de93…` (`ocr_succeeded`).

---

## 6. Defects found and fixed during this analysis

The merge commit `3182589` had silently broken three things; all are repaired and re-verified.

1. **Duplicate migration 022** — `022_ai_scheduling.sql` and `022_patient_documents.sql`. The migration runner refused to start. The unapplied scheduling migration was renumbered to **023** (renaming the applied one would break checksum history).
2. **`medora.dbml` lost four table definitions** — both features' `Table {}` blocks were dropped while their `TableGroup`s and `Ref`s survived, leaving dangling references. Restored from the originating commits (127 lines added, 0 removed).
3. **`package.json` lost the OCR test wiring** — `npm test` had silently dropped three suites (191 tests instead of 224). Restored.

---

## 7. Next steps, in order

Ordered by impact and by the decisions in §8. Item 1 is ordered first because the live run proved it is the only thing blocking an entire chain.

1. **Build the agent service** — implement the Agent 1/2/3 contracts behind `/api/internal/agents/*`, set `AGENT_SERVICE_TOKEN`, and produce the three report drafts from an approved transcript. Nothing downstream of step 5 works until this exists. *Gap #14.*
2. **Document and enable the scheduler** — add `SCHEDULER_*` and `GROQ_API_KEY` to `.env.example`, create `.venv-scheduler`, set `SCHEDULER_ENABLED=true`, start the service with uvicorn, and run one real pass. *Decision 4.*
3. **Send the narrative to the triage agent** — include `patient_notes` in the eligible query and payload instead of only `appointments.reason`. No schema change; the column already exists. *Decision 5.*
4. **Add the emergency notice and the synchronous level-1 path** — permanent copy above the booking form, plus a bounded triage call inside `POST /api/patient/appointments` that returns an emergency message on submit and fails open. *Decision 6.*
5. **Gate OCR text by role** — `getOwnDocument()` currently returns it to patients, contradicting D1 (confirmed live). *Decision 1.*
6. **Add a file-streaming endpoint** — without it, a stored document cannot be shown (confirmed 404 live).
7. **Wire the documents tab** — multipart client, list/detail calls, status polling. Removes the last demo module.
8. **Render the OCR block for clinicians only** — status, detected type, extracted date and text in the doctor's Documents tab; the patient sees the file and its status.
9. **Move patient documents to Gemini** — set `OCR_PATIENT_ENGINE=gemini`, record the third-party transfer, and add a consent acknowledgement at upload. *Decision 2.*
10. **Configure RAG** and confirm indexing against a real collection.
11. **Add a quality gate** so a weak extraction surfaces as "needs review" rather than silent success.
12. **Resolve the "Other" category** — drop it from the UI or add a fifth document type.
13. **Relax the login rate limit in development** so QA does not lock itself out for 15 minutes.

**Deferred:** the document-to-medication stage (*Decision 3*) and the anonymous intake form (*Decision 5* — not needed; the booking path is the home for triage).

---


## 8. Decisions taken (2026-12-12)

All six questions that were open in the previous revision are now settled. Recorded here so they are not re-litigated.

| # | Question | Decision | What it changes |
|---|---|---|---|
| 1 | Should patients see raw OCR text? | **No, by default.** | The Arabic extraction can be confidently wrong, and AGENTS.md requires doctor-approved clinical information only. OCR text is clinician-only; the patient sees the file and its status. |
| 2 | Is Gemini allowed for patient documents? | **Yes.** | It is the only engine that reads the decorative Arabic prescription font. This **reverses decision D6** and means images leave the infrastructure for Google — see the consequences below. |
| 3 | Does an uploaded prescription become a medication record? | **Postponed.** | No extraction-to-medication stage is built or planned for now. Documents remain text attached to a file. |
| 4 | Is AI scheduling part of the deliverable? | **Yes.** | The scheduler must be enabled, documented and verified rather than left dormant. |
| 5 | Does Medora need the anonymous intake form? | **No.** | The existing booking-request path is the right home for triage; only the narrative field needs adding. No new unauthenticated surface. |
| 6 | Should a level-1 result interrupt the patient immediately? | **Yes.** | Requires a triage pass inside the booking request, returning an emergency message on submit. This is the one place the "the form must not wait" rule bends. |

**Consequences worth stating explicitly:**

- **Decision 2 makes the Arabic quality ceiling surmountable.** Tesseract cannot read that prescription face at any setting; Gemini read it correctly in testing, including the date. The cost is a third-party transfer of patient images, which now needs to be written into the privacy documentation and acknowledged by the patient at upload.
- **Decisions 1 and 2 combine sensibly.** Gemini produces the text, but the patient never sees it raw — a clinician does. That keeps the human-in-the-loop guarantee intact even though the engine changed.
- **Decision 6 introduces a synchronous dependency on the scheduler at booking time.** It must be bounded by a short timeout and must **fail open**: if the agent is slow or down, the booking still succeeds and the patient sees generic emergency advice. A booking that hangs on an AI call would be worse than no triage.
- **Decision 4 turns a dormant feature into a defect.** `SCHEDULER_ENABLED=false` and undocumented `SCHEDULER_*` variables are no longer acceptable defaults.
- **Decisions 3 and 5 remove two items from scope**, which is why §7 is shorter than the gap list in §4 might suggest.

---

*This report reflects the repository at commit `3182589` plus the four uncommitted repair files (`package.json`, `validate-dbml.js`, `schema-v2.test.js`, `medora.dbml`, and the 022→023 rename).*

*§3.3 was verified on 2026-12-12 by reading `scheduler_api.py`, `aiSchedulingService.js`, `schedulerClient.js`, the scheduling routes, `AiSchedulingPanel.tsx`, `SchedulingReviewPanel.tsx` and `BookingView.tsx`, and comparing each requirement in `Dates-Agent-Overview-and-Integration.md` against them. Nothing in that section is inferred from the design document itself.*

*§8 records the six decisions taken by the project owner on 2026-12-12. §7 is ordered by those decisions and supersedes the recommendation list in the previous revision.*
