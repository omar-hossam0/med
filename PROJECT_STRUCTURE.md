# Medora — New Complete Project Structure

**Document purpose:** define the target repository structure for Medora after the
workflow in `References/` is adopted in full, with **Agent 2 removed as a separate
service** and replaced by an **equivalent capability implemented inside `Backend/`**.

**Date:** 2026-12-07
**Basis:** every claim below is traced to one of

* the nine workflow diagrams in `References/` (WhatsApp images, 2026-12-07),
* the five integration contracts in `References/` (2 English, 3 Arabic PDFs),
* `References/RAG_ARCHITECTURE_AUDIT.md` (line-cited audit of the RAG service),
* direct inspection of `Backend/`, `Medora-ocr-service/`, `midecalRag/`, `database/`, `src/`.

Sections marked **[EXISTING]** describe code that is already in the repository.
Sections marked **[NEW]** describe what must be built. Sections marked
**[DECISION]** are choices this document makes and that the team must ratify.

---

## 1. What the References actually define

The nine diagrams are not nine separate workflows — they are nine views of **one**
workflow. Read together they describe a five-stage clinical pipeline with three
AI agents and one knowledge system.

### 1.1 The canonical pipeline

| # | Stage | Diagram source | Owner |
|---|---|---|---|
| 1 | Appointment Management | "Appointment Management (Agent 3)" | Receptionist / Patient, assisted by Agent 3 |
| 2 | Consultation & Recording | "Consultation Recording & Transcript Approval" | Doctor |
| 3 | AI Report Generation | "AI Agents and Report Generation" | Agent 1 |
| 4 | Profile Update | "Patient Profile Update (Agent 2)" | **Agent 2 → being replaced** |
| 5 | Report Delivery & Follow-up | "Complete System Overview" | Platform + Agent 3 |

The "Complete System Overview" diagram states the invariant that governs all five
stages: **outputs are produced only after doctor approval**, and the three
reports have three different destinations.

### 1.2 The three reports and their destinations

This is the single most important structural rule in the References, and it is
repeated in four separate diagrams.

| Report | Content | Destination | Patient-visible? |
|---|---|---|---|
| **Report 1** — Patient-Friendly | Summary, diagnosis in simple terms, treatment/medications, required tests, next appointment date, follow-up instructions | Delivered to the patient through the platform | **Yes**, only after doctor approval |
| **Report 2** — Structured Patient Profile | Extracted medical facts, medications with dose and duration, tests and results, medical history updates, follow-up details, structured format for automatic processing | **Agent 2 → patient profile** | **No** |
| **Report 3** — Separate Medical Report | Detailed medical report, technical terminology, full consultation details, relevant test results | Stored or delivered per intended purpose (referral, specialist review, research) | **No** |

Two constraints are stated explicitly:

* **Report 2 is the *only* report sent to the RAG service** as a `session_report`,
  with a stable `document_id` per session. Report 1 must **not** be sent, "so the
  same information is not duplicated in search results"
  (`عقد_تكامل_وكيل_توليد_التقارير_الطبية_Agent_1_Report_2_مع_CareOS.pdf`, §1).
* Report 3's purpose, recipient and storage destination are **unresolved by
  design** — the diagrams say "depends on project design" / "per project design".
  `AGENTS.md` §4.8 forbids inventing them. This document therefore leaves Report 3
  as storage-only with no delivery channel.

### 1.3 The approval chain (non-negotiable)

```
Consultation audio (consent required)
  → Speech-to-text → DRAFT transcript
    → Doctor reviews / edits / corrects
      → Doctor APPROVES a transcript version
        → Agent 1 consumes ONLY the approved version
          → 3 report DRAFTS
            → Doctor reviews all three, edits, approves
              → Report 1 released to patient
              → Report 2 → profile update (formerly Agent 2)
              → Report 3 → stored / delivered
```

Rules stated in the diagrams, quoted in substance:

* "Draft transcripts are never used for final reports."
* "Only the doctor-approved transcript is used for AI report generation."
* "All reports are drafts until reviewed and approved by the doctor."
* "The doctor remains responsible for the medical content and final approval."
* Recording requires patient consent; audio is stored securely and **separately**
  from the transcript; audio is **not** used directly for reports.

### 1.4 The role and permission matrix

From "User Roles and Access Permissions" — this is the authorization contract the
new structure must enforce server-side.

| Data / feature | Patient | Doctor | Staff | Admin |
|---|---|---|---|---|
| Book / manage appointments | ✅ | ✅ (view/manage own) | ✅ (create/reschedule/cancel) | ✅ (overview) |
| View patient profile (basic) | ✅ own | ✅ | ✅ | ✅ if required |
| View patient profile (full) | ❌ | ✅ | ❌ | ❌ |
| Audio recordings & transcripts | ❌ | ✅ | ❌ | ❌ |
| **Report 1** (patient-friendly) | ✅ own | ✅ | ✅ view if needed | ✅ |
| **Report 2** (structured profile) | ❌ | ✅ | ❌ | ❌ |
| **Report 3** (separate medical) | ❌ | ✅ | ❌ | ❌ |
| Medical knowledge base (RAG) | ❌ | ✅ | ❌ | ✅ manage |
| User management & settings | ❌ | ❌ | ❌ | ✅ |
| System logs & audit trails | ❌ | ❌ (unless permitted) | ❌ | ✅ |

Additional prohibitions: Admin has **no** access to audio recordings (unless
permitted) and **no** direct involvement in clinical decisions; Staff cannot
access full clinical data, audio, transcripts, the knowledge base, or system
settings; a Doctor cannot see other doctors' personal accounts.

### 1.5 The Medical Knowledge System (OCR & RAG) — separate by design

"Medical Knowledge System (OCR & RAG)" plus both RAG PDFs define a system that is
**architecturally separate from patient profiles**:

* It contains **medical reference information only** — clinical guidelines and
  general medical references, **not** patient-specific data.
* It is maintained by Staff/Admin with authorized medical documents.
* Answers must include source references; when evidence is insufficient the
  system must say so **instead of inventing an answer**.
* OCR extracts text only — "it does not make diagnoses or treatment decisions."

Its internal pipeline: upload → determine type → (digital text extraction **or**
OCR) → clean/format/split → quality check → add to knowledge base; then question →
retrieve relevant passages → check evidence sufficiency → generate answer with
sources → display with citations.

**Note the two distinct RAG consumers.** The overview diagram shows the knowledge
base serving "Doctor / User Medical Question" (reference RAG), *and* the RAG
contracts describe a **patient-scoped** RAG (`patient_id` partition in Qdrant,
`/rag/ask`, `/rag/patient-summary`) that answers from **the patient's own
records**. These are two authorization domains and must not be merged.

---

## 2. Agent 2: what is being removed, and what replaces it

### 2.1 What Agent 2 does today, per the References

"Patient Profile Update (Agent 2)" defines a five-step capability:

1. **Input** — approved Report 2 only.
2. **Information Extraction** — extract and classify information from Report 2
   "using AI (with structure and rules)". Extracted elements: diagnoses/symptoms,
   medications, tests and results, procedures, follow-up details, other relevant
   clinical information.
3. **Classification & Mapping** — map to profile sections (basic information,
   medical history, medications, tests and results, allergies, follow-up and
   appointments); **standardize terms** (consistent medical terminology;
   normalize dose, dates, units); **categorize** each item as *new information*,
   *update to existing information*, or *information to be reviewed due to
   conflicts*.
4. **Check for Conflicts** — compare against existing records. If no conflict →
   add or update. If conflict → **flag for doctor review**: do not overwrite, keep
   both values, highlight the conflict.
5. **Update Patient Profile** — add new information, update consistent
   information, **keep previous history**, add pending items if conflicts,
   maintain approval status.

Its stated rules, which must survive the replacement intact:

* Existing information is **never silently overwritten**.
* Conflicting information is **flagged for doctor review**.
* The profile **keeps a history** of previous information.
* All updates come from the **doctor-approved Report 2**.
* Only **relevant** medical information is added.
* Changes follow the platform's data structure and permissions.

Profile sections it writes: basic information (only if mentioned), consultation
history, medical history, medications (current and past), tests and results,
approved allergies (if mentioned), follow-up and next appointments, other
relevant clinical information.

### 2.2 What exists in the repository today

`Backend/services/agentService.js:254-319` (`profileOrganization`) is the current
Agent 2 integration point. Critically, it is **not an implementation** — it is a
**passive sink**:

* It requires `source_report_version_id`, asserts it is an **approved
  `report_2_structured_profile`** version (`agentService.js:147-149`), then
  **accepts a pre-computed `proposals[]` array from the caller** and writes it to
  `record_update_proposals`.
* The module header states the reason plainly (`agentService.js:7-9`):
  *"No LLM provider is configured in this repository: model output is accepted
  from the caller (a worker) or recorded as honest draft scaffolding, never
  invented as clinical fact."*
* `Backend/package.json` confirms it — dependencies are `argon2`,
  `cookie-parser`, `cors`, `dotenv`, `express`, `express-rate-limit`,
  `firebase-admin`, `nodemailer`, `pg`. **There is no LLM SDK and no HTTP client
  for any model provider.**

So today there is **no Agent 2 service in this repository at all**. There is an
HTTP intake endpoint (`POST /api/internal/agents/profile-organization`) waiting
for an external worker that does not exist in the repo, and there is no
orchestration that ever calls it.

The downstream half **does** exist and is well built:

* `record_update_proposals` (migration 009) — target entity type, proposal type,
  `proposed_changes` JSONB, `rationale`, `conflict_detected`, `conflict_details`,
  status `proposed → approved/rejected → applied/superseded`, with a CHECK that
  nothing leaves `proposed` without a reviewer.
* `medicalRecordService.applyProposal` (`medicalRecordService.js:187-278`) —
  applies an **approved** proposal, writes the clinical fact with
  `source_type = 'agent_2_derived'`, and links the prior row via
  `superseded_by_id` rather than updating in place.
* `enforce_medical_record_provenance()` (migration 011) — a database trigger that
  **refuses** an `agent_2_derived` row without an approved proposal, refuses a
  proposal targeting another entity type or another patient, and refuses a cited
  report version that is not doctor-approved.
* `RecordUpdatesStep.tsx` — the doctor-facing review screen, whose own comment
  states the rule: *"Proposals are suggestions. Approving a proposal and applying
  it are two server transitions."*

### 2.3 The replacement **[DECISION]**

**Remove Agent 2 as a distinct service. Implement the same capability as a
backend-internal module: `Backend/services/profileOrganization/`.**

Rationale:

* Agent 2's contract with the rest of the system is already entirely
  backend-internal — it reads an approved Report 2 version from PostgreSQL and
  writes proposals to PostgreSQL. It has no patient-facing surface, no separate
  datastore, and no independent deployment requirement.
* Keeping it external means shipping patient clinical content to a second service
  over a service token, then re-validating it on arrival — for a transformation
  that is a pure function of one database row.
* The safety properties that matter (never overwrite, flag conflicts, keep
  history, doctor approves) are enforced by **PostgreSQL triggers and CHECK
  constraints**, not by the agent's location. They survive the move unchanged.

**What does NOT change:**

* `record_update_proposals` remains the unit of change.
* The doctor still reviews and approves every proposal.
* `applyProposal` still writes only approved proposals.
* The provenance trigger still gates every derived fact.
* Report 2 remains the only input.

**What DOES change:**

| Aspect | Before | After |
|---|---|---|
| Where extraction runs | External worker (absent from repo) | `Backend/services/profileOrganization/` |
| Trigger | External worker calls `POST /api/internal/agents/profile-organization` | Backend triggers it itself when a Report 2 version is approved |
| Model output | Accepted from caller, unvalidated | Produced in-process, schema-validated, and **recorded with model/prompt provenance** |
| `agent_code` | `agent_2_profile_organization` | Keep the code for audit continuity **[DECISION — see §6.1]** |
| Failure mode | Silent — nobody calls the endpoint | Explicit job state, retryable, visible to the doctor |

**Naming.** The capability keeps the name *profile organization* because that is
what it does; only the *agent* framing is dropped. `AGENTS.md` §4 already states
"AI agents are internal service workflows, not additional human Roles" — this
change completes that intent for Agent 2.

**Agents 1 and 3 are unaffected.** Agent 1 (report generation from an approved
transcript) and Agent 3 (follow-up scheduling) remain external service workflows
reached through `/api/internal/agents/*`, because both produce content that
originates outside the database. This document does not move them.

---

## 3. Repository layout

```
med/
├── AGENTS.md                          # durable agent instructions (existing)
├── README.md
├── package.json                       # Next.js frontend deps          [EXISTING]
├── next.config.mjs
├── tailwind.config.ts
├── tsconfig.json
├── .env.example                       # NEXT_PUBLIC_FIREBASE_* only
├── .env.local                         # public Firebase web config
│
├── src/                               # Next.js App Router frontend   [EXISTING]
├── public/
├── scripts/                           # verify-frontend.mjs etc.       [EXISTING]
│
├── Backend/                           # Express orchestrator           [EXISTING + NEW]
├── Medora-ocr-service/                # FastAPI OCR microservice       [EXISTING]
├── midecalRag/                        # FastAPI + Qdrant RAG service   [EXISTING]
│
├── database/
│   ├── medora.dbml                    # canonical ERD                  [EXISTING]
│   └── migrations/                    # 001–020 applied, 021+ new      [EXISTING + NEW]
│
├── References/                        # workflow source of truth       [EXISTING]
└── docs/
```

### 3.1 `src/` — frontend **[EXISTING]**

Next.js 14.2.15 App Router, React 18, TypeScript, Tailwind 3.4. Dark Mode is one
global system (`data-theme` on `<html>`, `ThemeProvider`, CSS variables in
`globals.css`). Do not add a second theme provider or token system.

```
src/
├── app/                               # 29 routes, 4 role areas + auth
│   ├── page.tsx                       # landing
│   ├── ar/page.tsx                    # Arabic landing
│   ├── login/  signup/  activate/  verify-email/
│   ├── workspace/
│   ├── patient/                       # dashboard, appointments, profile,
│   │                                  # settings, medical-records, lab-results,
│   │                                  # prescriptions, my-doctors
│   ├── doctor/                        # dashboard, appointments, waiting-queue,
│   │                                  # patients/, consultation/, consultation/[id]/,
│   │                                  # medical-ai/
│   ├── receptionist/                  # overview, appointments/, patients/,
│   │                                  # waiting-queue, profile, settings
│   └── admin/                         # dashboard, users/, doctors-staff/,
│                                      # departments, ai-monitoring
├── components/
│   ├── layout/  theme/  ui/  motion/  transitions/
│   ├── auth/  landing/  ar/
│   ├── patient/  doctor/  receptionist/  admin/
│   └── doctor/consultation/           # the six-step workspace
│       ├── ConsultationShell.tsx  ConsultationWorkflowProvider.tsx
│       ├── ConsentStep.tsx  RecordingStep.tsx  TranscriptStep.tsx
│       ├── ReportsStep.tsx  RecordUpdatesStep.tsx  FollowUpStep.tsx
│       └── CompletedStep.tsx
├── lib/
│   ├── api/                           # admin, adminExtra, doctor, patient, staff
│   ├── consultation/                  # model.ts, selectors.ts, server.ts
│   ├── medical-ai/                    # types.ts, mock-data.ts
│   ├── audio/  doctor/  patient/  receptionist/  admin/
│   ├── firebase/  mock/
│   └── cn.ts
├── data/                              # department palette, status dots
└── assets/hq/
```

Two frontend facts that constrain the new structure:

* `src/lib/medical-ai/` is **mock-only** — `mock-data.ts` supplies patients,
  conversations and sources, and the components import from it. `types.ts` states
  *"no request is made from the browser"*. Wiring the Medical AI workspace to the
  real RAG service is **[NEW]** work and must go through `Backend/`, never
  browser → RAG directly.
* `RecordUpdatesStep.tsx` already renders Agent 2's output (proposals by category:
  condition, medication, allergy, history, test order). The replacement must keep
  this shape, or the screen breaks.

### 3.2 `Backend/` — Express orchestrator **[EXISTING + NEW]**

Express 5.3, CommonJS, `pg`, PostgreSQL 18. Two independent npm trees (root for
Next, `Backend/` for Express) with separate lockfiles — a dependency added to one
does nothing for the other.

```
Backend/
├── server.js                          # mounts /api/*; errorHandler last
├── package.json                      # + LLM SDK, + HTTP client  [NEW deps]
├── .env                               # untracked; has silently reverted before
│
├── config/
│   ├── db.js                          # pg pool
│   ├── firebase.js                    # firebase-admin
│   └── llm.js                         # provider config            [NEW]
│
├── middleware/
│   ├── auth.js  csrf.js  errorHandler.js  rateLimiter.js
│   └── serviceAuth.js                 # x-service-token, constant-time
│
├── controllers/                       # thin HTTP layer, one per route file
│   ├── authController.js  accountSecurityController.js
│   ├── patientController.js  doctorController.js  staffController.js
│   ├── adminUsersController.js  adminDirectoryController.js
│   ├── adminExtensionController.js  adminReferenceController.js
│   ├── referenceController.js  notificationController.js
│   ├── internalAgentController.js
│   └── profileOrganizationController.js                          [NEW]
│
├── routes/
│   ├── authRoutes.js  patientRoutes.js  doctorRoutes.js  staffRoutes.js
│   ├── adminRoutes.js  adminExtensionRoutes.js
│   ├── referenceRoutes.js  notificationRoutes.js
│   ├── internalAgentRoutes.js         # /api/internal/agents/*
│   └── profileOrganizationRoutes.js                                [NEW]
│
├── services/
│   ├── authService.js  accountSecurityService.js  invitationService.js
│   ├── emailService.js  emailVerificationService.js
│   ├── auditService.js  accessService.js  notificationService.js
│   ├── patientService.js  patientClinicalService.js
│   ├── doctorService.js  doctorDashboardService.js  doctorPatientsService.js
│   ├── staffService.js  staffPatientsService.js  staffSchedulingService.js
│   ├── staffFollowUpService.js  schedulingService.js
│   ├── consultationService.js  consultationWorkflowService.js
│   ├── clinicalReviewService.js       # transcripts + report versions
│   ├── medicalRecordService.js        # proposals + clinical facts + chart
│   ├── followUpService.js
│   ├── referenceService.js            # knowledge base + lexical RAG
│   ├── admin*.js                      # users, directory, departments, AI monitoring
│   ├── agentService.js                # Agent 1 / Agent 3 / STT / extraction intake
│   ├── documentService.js             # patient medical documents       [NEW]
│   ├── ragClient.js                   # HTTP client → midecalRag       [NEW]
│   ├── ocrClient.js                   # HTTP client → Medora-ocr-service [NEW]
│   └── profileOrganization/           # THE AGENT 2 REPLACEMENT         [NEW]
│       ├── index.js                   # public entry: organizeFromReport2()
│       ├── report2Reader.js           # load + validate approved Report 2
│       ├── extractor.js               # LLM extraction → candidate facts
│       ├── normalizer.js              # terminology, dose, unit, date
│       ├── classifier.js              # map to profile sections
│       ├── conflictDetector.js        # compare against existing record
│       ├── proposalWriter.js          # write record_update_proposals
│       ├── prompts/                   # versioned prompt files
│       └── schemas.js                 # strict output validation
│
├── utils/
│   ├── validators.js  httpError.js  dbHelpers.js  controllerHelpers.js
│   ├── serializers.js  clinicalSerializers.js  patientSerializers.js
│   ├── displayTime.js  doctorWorkspace.js
│   └── profileOrganizationSerializers.js                           [NEW]
│
├── scripts/                           # migrate, bootstrap-admin, seeds, probes
└── tests/                             # auth, rbac, clinical, doctorWorkspace,
                                       # patient, admin, reception, reference,
                                       # scheduling, schema-v2, unit
                                       # + profileOrganization.test.js  [NEW]
```

**`Backend/` is the only system of record.** Per the RAG integration guide, the
platform runs on a *single source of truth* principle so that the main database
and Qdrant never diverge: the Backend owns CRUD, mints `patient_id` and
`document_id`, receives OCR output and Agent 1 reports, and forwards to the RAG
service. `midecalRag` and `Medora-ocr-service` receive data **from the Backend
only** and never from the browser.

### 3.3 `Medora-ocr-service/` — OCR **[EXISTING]**

FastAPI, `X-API-Key` auth, Tesseract (`ara+eng`) with optional Gemini Vision.

```
Medora-ocr-service/
├── app/
│   ├── main.py                        # /health, /ocr/extract, /rag/ingest
│   ├── config.py  schemas.py
│   └── services/
│       ├── ocr_engine.py  preprocessor.py  text_cleaner.py
│       ├── classifier.py              # detected_doc_type
│       └── date_extractor.py          # extracted_date
├── static/  tests/  Dockerfile  run.py  requirements.txt
```

Its `/rag/ingest` is a **contract validator and optional forwarder** (forwards
only when `RAG_INGEST_URL` is set). Its `OcrOutput` implements the OCR contract:
`raw_text` (mandatory, non-empty, ≤100 000 chars), `lines[]` (row-aligned, the
field RAG depends on for table order), `detected_doc_type`, `extracted_date`.

The OCR contract's "human in the loop" rule: the model may *guess* type and date,
but the user's confirmed `user_selected_type` / `user_selected_date` wins on
conflict; a disagreement is logged, not rejected.

### 3.4 `midecalRag/` — RAG **[EXISTING]**

FastAPI + Qdrant, `X-API-Key` on every `/rag/*` route, plus a public `/health`
and a static `/ui`. Audited line-by-line in
`References/RAG_ARCHITECTURE_AUDIT.md`.

```
midecalRag/
├── app/
│   ├── main.py  config.py  logging_config.py
│   ├── api/       routes.py, deps.py, ratelimit.py, health.py
│   ├── db/        models.py (Document manifest), manifest.py
│   ├── schemas/   contract.py, summary.py, errors.py
│   └── services/
│       ├── ingest_pipeline.py  chunking/  embedder.py
│       ├── vectorstore.py  retriever.py  resolver.py
│       ├── generator.py  prompt.py  verifier.py  patient_summary.py
│       ├── query_analyzer.py  query_expander.py  history.py
│       ├── deidentify.py  audit.py  model_guard.py  normalizer.py
│       └── llm/     base.py, factory.py, openrouter.py, gemini.py
├── scripts/  tests/  eval/  docs/  static/  data/
└── docker-compose.yml  pyproject.toml  requirements.txt
```

Endpoints: `GET /health`, `POST /rag/ingest` (202 + background work),
`POST /rag/ask` (200 + `sources[]`), `POST /rag/patient-summary` (200 + 4
sections). Collection `careos_medical_records`, dense 384-dim
`paraphrase-multilingual-MiniLM-L12-v2` + BM25 sparse, RRF fusion, mandatory
`patient_id` filter on every operation.

**The audit's 13 gaps (G1–G13) are inputs to this plan**, not background noise.
The ones that shape the new structure:

* **G1 — no deletion API.** `delete_document` / `delete_patient` exist in
  `vectorstore.py` but are unreachable over HTTP. The RAG integration guide
  *requires* the Backend to notify RAG when records are deleted so the two stores
  stay in sync. A delete endpoint is therefore **[NEW]** and blocking for
  patient erasure.
* **G4 — ingest can return 202 and then fail silently** when
  `EMBED_WARMUP_ON_STARTUP=false`, because `ensure_collection` never runs. The
  Backend must not treat 202 as success; it needs a status poll or a callback.
* **G11 — nothing re-queues a `failed` document.** The Backend must own retry.
* **G7 — re-ingest writes the new version before deleting the old one**, so a
  failed delete leaves both versions searchable while the manifest still says
  `indexed`. The Backend needs a reconciliation sweep.
* **G13 — `patient_id` ownership is never verified.** Deliberate (the Backend is
  the gateway), which makes the Backend's authorization the *only* control. This
  raises the bar on `accessService`, not lowers it.

### 3.5 `database/` — schema **[EXISTING + NEW]**

`medora.dbml` is the canonical ERD: **51 tables**, grouped by module. Migrations
`001`–`020` are applied and must **not** be edited. New changes require new
numbered migrations **after approval**.

Modules and their tables:

| Module | Tables |
|---|---|
| Identity & access (001, 002, 005, 017, 018, 019) | `users`, `roles`, `user_roles`, `permissions`, `role_permissions`, `sessions`, `auth_challenges`, `mfa_credentials`, `mfa_recovery_codes`, `security_events`, `user_invitations`, `email_verification_tokens`, `email_change_requests` |
| Profiles (003, 016) | `patient_profiles`, `doctor_profiles`, `staff_profiles`, `specialties`, `patient_emergency_contacts`, `patient_preferences` |
| Admin & org (004, 014) | `departments`, `department_services`, `clinic_locations` |
| Scheduling (007, 020) | `appointments`, `appointment_notes`, `doctor_availability`, `doctor_time_off`, `care_relationships` |
| Consultation (008) | `consultations`, `consultation_consents`, `consultation_recordings`, `transcripts`, `transcript_versions`, `agent_executions` |
| Reports & proposals (009) | `medical_reports`, `report_versions`, `record_update_proposals` |
| Follow-ups (010) | `follow_ups`, `appointment_proposals` |
| **Longitudinal record (011)** | `medical_conditions`, `patient_medications`, `patient_allergies`, `medical_history_entries`, `test_orders`, `test_results` |
| Reference knowledge (012, 015) | `reference_documents`, `reference_document_versions`, `reference_chunks`, `rag_queries`, `rag_citations` |
| Audit (006, 013) | `audit_logs` |
| Notifications | `notifications` |

**The longitudinal record's provenance contract** (migration 011) is the backbone
of the Agent 2 replacement and must not be weakened:

```
source_type               patient_reported | doctor_entered | agent_2_derived | imported
source_report_version_id  the approved report that originated the fact
source_proposal_id        the approved proposal, when applicable
superseded_by_id          correction chain; prior rows are retained
```

Six separate fact tables, kept separate on purpose — "a condition is not a
medication, an allergy is not a history entry, and an ordered test is not a
result."

---

## 4. The Agent 2 replacement in detail **[NEW]**

### 4.1 Module boundary

`Backend/services/profileOrganization/` is a **pure backend module**. It has no
HTTP surface of its own for patients, no datastore, and no dependency on
`midecalRag` or `Medora-ocr-service`. Its only inputs are PostgreSQL rows; its
only outputs are `record_update_proposals` rows plus an `agent_executions` row.

### 4.2 Pipeline

```
approved Report 2 version
        │
        ▼
 report2Reader.js      load report_versions row; assert review_decision='approved'
        │              and report_type='report_2_structured_profile';
        │              assert the consultation and patient match
        ▼
 extractor.js          LLM extraction → candidate facts, one per atomic item
        │              (diagnosis, medication, test order, test result, allergy,
        │              history entry, follow-up). Strict schema; unknown → reject.
        ▼
 normalizer.js         standardize terminology; normalize dose ("Amlodipine 5mg"
        │              → name "Amlodipine", dosage "5 mg"), units, dates,
        │              frequencies. Reject unparseable values rather than guess.
        ▼
 classifier.js         map each candidate to a profile section + target entity type
        │              (medical_condition | patient_medication | patient_allergy |
        │              medical_history_entry | test_order | test_result)
        ▼
 conflictDetector.js   compare against the patient's existing facts.
        │              No conflict  → proposal_type 'create' or 'update'
        │              Conflict     → proposal_type 'correct'/'resolve'/'discontinue'
        │                             with conflict_detected=true and
        │                             conflict_details holding BOTH values
        ▼
 proposalWriter.js     INSERT record_update_proposals (status 'proposed')
                       INSERT agent_executions (status, model, prompt version,
                       input_hash, output_hash)
                       auditService.record(...)
```

Nothing in this pipeline writes a clinical fact. The only path to
`medical_conditions` / `patient_medications` / … remains
`medicalRecordService.applyProposal`, after a doctor approves.

### 4.3 Invariants the module must uphold

These are the Reference rules, restated as testable properties:

1. **Approved input only.** Refuse any Report 2 version whose `review_decision`
   is not `approved`. The database trigger `assert_report_version_approved`
   enforces this independently; the module must not rely on the trigger alone.
2. **Never overwrite.** A conflicting fact becomes a proposal with
   `conflict_detected = true` and `conflict_details` containing the existing
   value, the proposed value, and the field in dispute. Both values are kept.
3. **Keep history.** Corrections never `UPDATE` a clinical row. `applyProposal`
   inserts a new row and links the old one via `superseded_by_id`.
4. **Provenance on every fact.** `source_type='agent_2_derived'`,
   `source_report_version_id`, `source_proposal_id` — all three, always.
5. **Relevance filter.** Only clinically relevant extracted items become
   proposals. Small talk, scheduling chatter and administrative content are
   dropped, and the drop is counted in the execution metadata.
6. **No invented clinical content.** If the model returns a fact that is not
   grounded in the Report 2 text, discard it. The existing
   `clinicalReviewService.draftContent` precedent — *"no clinical statements are
   invented"* — is the standard.
7. **Idempotency.** Re-running on the same Report 2 version must not duplicate
   proposals. `agent_executions` is unique on
   `(agent_code, idempotency_key, attempt_number)`; the module derives its key
   from `(source_report_version_id, content_hash)`.

### 4.4 Trigger and orchestration

`profileOrganization` runs when a doctor **approves a Report 2 version** —
`POST /api/doctor/report-versions/:id/review` with `decision: "approved"` and
`report_type = 'report_2_structured_profile'`.

**[DECISION]** Run it **asynchronously after the response**, not inside the
review transaction. An LLM call inside a database transaction would hold locks
across a network round trip and could roll back the doctor's approval because a
model timed out. The approval must be durable first; derivation is a follow-up
job.

Consequences to build:

* A job record with states `queued → running → succeeded | failed`, retryable
  with backoff, visible in the doctor's workspace.
* The workspace must show "derivation pending / failed" rather than an empty
  proposals list, so a failure is never mistaken for "nothing to review".
* `agent_executions` already carries `status`, `error_code`, `error_message`,
  `attempt_number`, `retry_of_execution_id` — use them, do not add a parallel
  mechanism.

### 4.5 Human-readable mapping to the Reference profile sections

| Reference profile section | Target table | Notes |
|---|---|---|
| Basic information (only if mentioned) | `patient_profiles` | **Not** a proposal target today. Demographic profile is not the medical record (`AGENTS.md` §4.7). Needs an explicit decision — see §6.2. |
| Consultation history | `consultations` | Already recorded by the consultation itself; no proposal needed |
| Medical history | `medical_history_entries` | ✅ proposal target |
| Medications (current and past) | `patient_medications` | ✅ proposal target |
| Tests and results | `test_orders`, `test_results` | ✅ proposal targets |
| Approved allergies (if mentioned) | `patient_allergies` | ✅ proposal target |
| Follow-up and next appointments | `follow_ups` | Agent 3's domain, not Agent 2's — see §6.3 |
| Other relevant clinical information | `medical_conditions` / `medical_history_entries` | ✅ proposal targets |

Five of the six `PROPOSAL_TARGETS` in `agentService.js:19-22` cover the
Reference sections; "basic information" and "follow-up" do not map to a proposal
target, and that gap must be closed deliberately rather than silently.

### 4.6 What the doctor sees

`RecordUpdatesStep.tsx` already groups proposals by category (condition,
medication, allergy, history, test order) and shows approve/apply as two separate
transitions. The replacement must preserve:

* the category grouping,
* the two-step approve → apply,
* conflict visibility (the Reference requires the conflict to be **highlighted**,
  with both values shown).

**[NEW]** A conflict badge showing existing vs proposed value, since the current
screen has no dedicated conflict presentation.

---

## 5. End-to-end flows in the new structure

### 5.1 Consultation → reports → profile

```
Doctor (src/app/doctor/consultation/[id])
  │
  ├─ 1. Consent        POST /api/doctor/consultations/:id/consents
  │                    audio_recording consent must be 'granted'
  ├─ 2. Record         POST /api/doctor/consultations/:id/recordings
  │                    status pending_upload → uploaded → processing → available
  ├─ 3. Transcribe     POST /api/internal/agents/transcription   (service token)
  │                    → transcripts + transcript_versions (draft)
  ├─ 4. Review         POST /api/doctor/transcript-versions/:id/review
  │                    requires transcripts.approve; decision 'approved'
  ├─ 5. Generate       POST /api/internal/agents/reports          (Agent 1)
  │                    asserts approved transcript version
  │                    → medical_reports ×3 + report_versions (drafts)
  ├─ 6. Review reports POST /api/doctor/report-versions/:id/review
  │                    requires reports.approve
  │                    │
  │                    ├─ Report 1 approved → publishReport → patient portal
  │                    ├─ Report 2 approved → ★ profileOrganization job  [NEW]
  │                    │                        → record_update_proposals
  │                    │                        → RAG ingest as session_report [NEW]
  │                    └─ Report 3 approved → stored; delivery unresolved
  │
  ├─ 7. Review updates GET  /api/doctor/patients/:id/proposals
  │                    POST /api/doctor/proposals/:id/review   (approve/reject)
  │                    POST /api/doctor/proposals/:id/apply    (write fact)
  │
  └─ 8. Follow-up      POST /api/internal/agents/follow-up-scheduling (Agent 3)
                       → follow_ups + appointment_proposals
                       → patient selects a slot
```

`GET /api/doctor/consultations/:id/workflow` returns the whole snapshot — consent,
recording, transcript, reports, proposals, follow-ups, and the derived gates —
so the six-step stepper cannot disagree with itself.

### 5.2 Patient document → OCR → patient-scoped RAG **[NEW]**

This flow is fully specified in the References but **does not exist in the
repository**. There is no patient medical-document table, no upload endpoint, and
no Backend → OCR or Backend → RAG client.

```
Patient/Doctor uploads a lab result, prescription, radiology or medical report
  │
  ▼
Backend  POST /api/patient/documents (or /api/doctor/patients/:id/documents)  [NEW]
  │       validates user_selected_type ∈ {lab_result, prescription,
  │       radiology, medical_report}; user_selected_date optional YYYY-MM-DD
  │       mints document_id; stores the original file; status 'uploaded'
  ▼
Backend → Medora-ocr-service  POST /ocr/extract  (X-API-Key)                  [NEW]
  │       returns OcrOutput { raw_text, lines[], detected_doc_type, extracted_date }
  ▼
Backend  merges: patient_id + document_id + uploaded_at + user_selected_type
  │       + user_selected_date + ocr_output
  │       user_selected_* WINS over detected_* on conflict (logged, not rejected)
  ▼
Backend → midecalRag  POST /rag/ingest  (X-API-Key)                           [NEW]
  │       202 { document_id, status: "processing" }  ← NOT success, only acceptance
  ▼
Backend  polls / reconciles manifest status; retries on 'failed' (G4, G11)     [NEW]
  ▼
Qdrant  child chunks searchable under patient_id partition
```

The four user-selectable types are exactly `lab_result`, `prescription`,
`radiology`, `medical_report`. `session_report` is **Backend-only** and must
never be accepted from a browser.

### 5.3 Report 2 → RAG as a session report **[NEW]**

Per the Agent 1 contract, only Report 2 goes to the RAG service:

```
Report 2 approved
  → Backend builds session_report_data from the approved version:
      chief_complaint, history_of_present_illness,
      assessment_and_diagnosis, treatment_plan,
      full_report_text (optional), consultation_date, approved_at
  → POST /rag/ingest  user_selected_type = "session_report"
      ocr_output MUST be null (sending both → 400 invalid_request)
      document_id STABLE per session (re-ingest replaces, does not duplicate)
  → 202; background chunking into Parent (full context) + Children (per line)
```

Contract rules that must be honoured:

* `treatment_plan` writes **one item per line** — each drug+dose and each
  recommendation on its own `\n`, because `chunk_session` turns every line into
  an independent Child. This is the single biggest retrieval-quality lever.
* `full_report_text`, when sent, must be an exact concatenation of the structured
  fields, or the service logs `session_sections_mismatch`.
* Drug names, diagnoses and doses in English with the number separated from the
  unit (`Amlodipine 5 mg`) to strengthen the hybrid Dense + BM25 search.
* At least one non-empty text field, else `400 empty_text`.
* Total text ≤ 100 000 chars, else `413 text_too_large`.

Note the **two contracts disagree on required fields.** The Session Report Agent
contract makes all six fields mandatory (`chief_complaint`,
`history_of_present_illness`, `assessment_and_diagnosis`, `treatment_plan`,
`consultation_date`, `approved_at`); the Agent 1 Report 2 contract makes the first
four "essential (recommended)" and the last two optional. The **implemented
service** accepts one non-empty field (`RAG_ARCHITECTURE_AUDIT.md` §2.2, model
validator). **[DECISION]** Produce all six — it satisfies both documents and the
stricter reading.

### 5.4 Reference knowledge base (staff/admin) **[EXISTING]**

```
Admin    POST /api/reference/documents      → reference_documents
Admin    POST /api/reference/versions       → reference_document_versions (uploaded)
Service  POST /api/reference/versions/:id/extraction  (service token)
           → agent_executions (ocr_extraction | digital_text_extraction)
           → status extracting → extracted
Doctor   POST /api/reference/versions/:id/quality-review
Doctor   POST /api/reference/versions/:id/approve
Service  POST /api/reference/versions/:id/index   → reference_chunks (indexed)
Doctor   POST /api/reference/rag/query             → rag_queries + rag_citations
```

Status transitions are forward-only (`referenceService.js:21-28`) and indexing
requires an approved version. `reference_chunks` has **no vector column** —
retrieval is lexical over approved chunks and returns verbatim evidence with
citations. It never invents a clinical answer.

**[DECISION]** Keep this lexical reference RAG as the **knowledge-base** path, and
use `midecalRag` for the **patient-record** path. They are different
authorization domains and different data. Merging them would violate the
References' separation rule and `AGENTS.md` §5.

---

## 6. Open decisions this document forces

### 6.1 `agent_code` naming after Agent 2's removal **[DECISION]**

`agent_executions.agent_code` has a CHECK constraint listing
`agent_2_profile_organization` (migration 008), and `agent_executions_agent_2_input_check`
requires `source_report_version_id` for that code. Migration 011's
`source_type` CHECK lists `agent_2_derived`, and `applyProposal` hardcodes it.

Three options:

| Option | Effect | Cost |
|---|---|---|
| **A — keep the codes** (recommended) | No schema change; audit history stays continuous; the name is a legacy identifier, not a deployment claim | Zero. Requires a comment explaining the name is historical |
| B — add a new code, keep the old | e.g. `profile_organization` alongside `agent_2_profile_organization` | Migration 021; two codes to reason about; must decide which one new rows use |
| C — rename | Rewrite the CHECKs and the trigger | Touches applied migrations' semantics; highest risk; breaks existing audit rows |

**Recommendation: A.** The constraint's *purpose* — "this execution consumed an
approved report version" — is unchanged; only the label is legacy. Add a
`COMMENT ON` noting that `agent_2_profile_organization` now denotes the
backend-internal profile organization module.

### 6.2 Basic information from Report 2 **[DECISION]**

The Reference profile sections include "Basic information (only if mentioned)",
but `patient_profiles` is **not** a `record_update_proposals` target, and
`AGENTS.md` §4.7 states demographic `patient_profiles` is not the entire medical
record. Two honest options:

* **A — do not derive demographics automatically.** A doctor edits
  `patient_profiles` explicitly. Report 2 mentions of demographics are ignored.
  *(Recommended — demographics are identity data, not clinical inference.)*
* **B — add `patient_profiles` as a seventh proposal target.** Requires a
  migration extending `record_update_proposals_target_check`, a new
  `ENTITY_MAP` entry in `medicalRecordService.js`, and a decision on whether
  `patient_profiles` gets the same provenance columns (it currently has none).

### 6.3 Follow-up details **[DECISION]**

Report 2 contains "follow-up details", and the Reference profile has a
"Follow-up and next appointments" section — but `follow_ups` belongs to Agent 3
(`agentService.followUpScheduling`), which requires a `consultation_id` and a
`source_report_version_id`.

**Recommendation:** profile organization does **not** write `follow_ups`. It
records follow-up *intent* as a `medical_history_entry` proposal where clinically
relevant, and Agent 3 owns scheduling. This keeps the Reference's own
distinction — *recommendation ≠ proposed slot ≠ confirmed booking* — intact.

### 6.4 Report 3's destination **[UNRESOLVED — do not invent]**

Both the References and `AGENTS.md` §4.8 leave Report 3's purpose, recipient and
storage unresolved. This structure stores it (`medical_reports` with
`report_type='report_3_medical_report'`, `publication_state='unpublished'`,
enforced by `medical_reports_publication_type_check`) and provides **no delivery
channel**. Deciding it is a team action, not an implementation detail.

### 6.5 LLM provider for in-backend extraction **[DECISION]**

`Backend/` has no LLM SDK. `midecalRag` uses OpenRouter
(`google/gemma-4-31b-it:free`) with a Gemini fallback; `Medora-ocr-service` uses
Tesseract with optional Gemini Vision.

**Recommendation:** add **one** provider-agnostic client in
`Backend/config/llm.js` + `Backend/services/profileOrganization/extractor.js`,
defaulting to the same OpenRouter model the RAG service already uses, so the
project has a single model bill and a single prompt surface. Record
`model_provider`, `model_name`, `model_version`, `prompt_version`,
`input_hash`, `output_hash` on every `agent_executions` row — the columns
already exist for exactly this.

---

## 7. Migration path

Ordered so each step is independently verifiable. Steps 1–3 are prerequisites for
everything else.

| # | Step | Type | Blocks |
|---|---|---|---|
| 1 | Ratify §6 decisions (agent_code, basic info, follow-up, LLM provider) | Decision | everything |
| 2 | Build `Backend/services/profileOrganization/` with a **deterministic extractor** first (no LLM), so the pipeline is testable end to end | New | 3, 4 |
| 3 | Add the job runner + state, triggered on Report 2 approval | New | 4 |
| 4 | Swap in the LLM extractor behind the same interface; validate output strictly | New | — |
| 5 | Add `ragClient.js` + `ocrClient.js`; patient document table + upload endpoints (migration 021) | New | 6 |
| 6 | Wire Report 2 → `/rag/ingest` as `session_report`; add status reconciliation and retry | New | 7 |
| 7 | Add the RAG delete endpoint (G1) and a Backend-driven sync sweep (G7) | New | 8 |
| 8 | Replace `src/lib/medical-ai/mock-data.ts` with real API calls through `Backend/` | Change | — |
| 9 | Add conflict presentation to `RecordUpdatesStep.tsx` | Change | — |
| 10 | Remove `POST /api/internal/agents/profile-organization` once step 4 is live | Removal | — |

**Step 10 is the actual "removal of Agent 2."** Until then the intake endpoint
and the internal module coexist; keeping both during the transition means a
rollback is a routing change, not a data migration.

---

## 8. Structural risks

| Risk | Why it matters | Mitigation |
|---|---|---|
| **Patient documents have no table** | The entire upload → OCR → patient-RAG flow in the References has nowhere to live; `reference_documents` is knowledge-base-only and carries no `patient_id` by design | Migration 021 creating a patient-scoped document module, kept separate from `reference_*` |
| **Backend never calls the RAG or OCR service** | Today `midecalRag` and `Medora-ocr-service` are unreachable from `Backend/`; the only outbound HTTP in the whole backend is `emailService` → Resend. The integration described in all five PDFs is unwritten | `ragClient.js` + `ocrClient.js` with timeouts, retries, and circuit breaking |
| **`202 Accepted` is not success** | G4: ingest can accept and then fail in the background with no client-visible signal | Poll or callback; never mark a document indexed on 202 alone |
| **No RAG deletion path** | G1: the integration guide requires deletion sync; patient erasure is impossible today | Blocking for any erasure workflow |
| **`patient_id` is trusted at the RAG boundary** | G13: the Backend is the only authorization control on patient-scoped retrieval | Treat `accessService.assertCareAccess` as security-critical; never pass an unverified `patient_id` |
| **LLM extraction could invent facts** | The current design's honesty is *structural* — no model in the repo, so nothing can be invented. Adding a model removes that guarantee | Strict schema validation; grounding check against Report 2 text; provenance columns; doctor approval before any write |
| **Two npm trees** | A dependency added to root does nothing for `Backend/` | Add LLM/HTTP deps to `Backend/package.json` explicitly |
| **`Backend/.env` has silently reverted before** | A missing key disables internal agent routes (`serviceAuth` fails closed) | Verify config before trusting any agent result |
| **Applied migrations are immutable** | `agent_2_*` identifiers are in CHECK constraints in 008/009/011 | Option A in §6.1 — no schema change |
| **Rate limiting is per process** (G9) | Horizontal scaling of the RAG service multiplies the effective limit | Keep the Backend as the single caller so its own limiter is the real control |

---

## 9. Summary of the change

**Removed:** Agent 2 as a separate service, and with it the assumption that an
external worker computes profile updates and pushes them into
`POST /api/internal/agents/profile-organization`.

**Added:** `Backend/services/profileOrganization/` — a backend-internal module
that reads an approved Report 2 version, extracts candidate clinical facts,
normalizes and classifies them, detects conflicts against the existing record,
and writes `record_update_proposals`. Plus the job runner that triggers it on
Report 2 approval, and `ragClient.js` / `ocrClient.js` / `documentService.js`
for the flows the References specify but the repository never implemented.

**Unchanged:** the three-report model and its destinations; the doctor-approval
chain; the proposal → approve → apply two-step; the six-table longitudinal record
with its provenance trigger; the separation of the reference knowledge base from
patient records; Agents 1 and 3 as external service workflows; the role and
permission matrix.

**Net effect:** the workflow the References describe becomes implementable inside
this repository, and the safety properties that were previously guaranteed by
"there is no model here" are replaced by explicit, testable ones — schema
validation, grounding, provenance, conflict flagging, and mandatory doctor
approval.
