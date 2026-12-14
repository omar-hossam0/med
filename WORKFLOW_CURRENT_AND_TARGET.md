# Medora — Workflows: Current and Intended

**Updated 2026-12-14.** The demonstration below is the current evidence for the clinical release path. Part 1 preserves the 2026-12-12 observations against `medora_db`. Part 2 preserves the target design and should be read with the current delivery scope in this update.

## Demonstrated workflow · 2026-12-14

Each run followed one fictional patient and appointment through real Express HTTP routes and a fresh PostgreSQL 18 database with all 27 repository migrations. The scenario passed with both a deterministic Colab fixture and the live temporary Colab service. Staff, assigned doctor and comparison users were synthetic fixtures. Patient signup, email verification, sign-in and logout went through the real API using the local verification preview.

| Step | What was exercised | Verified outcome |
| --- | --- | --- |
| 1. Patient registration | Submit public registration with an attempted doctor role, verify the local link, sign in, complete demographics | Login before verification returned 403, token reuse returned 400, and the verified account could complete the patient profile. Doctor access returned 403. |
| 2. Booking and reception | Doctor creates an availability window. The patient selects an available slot. Reception confirms the request, checks the patient in and moves the visit to waiting. | The first request returned 201. The duplicate returned 409 and a fresh slot read showed it unavailable. The assigned doctor started the same appointment and consultation. |
| 3. Recording and speech | Request recording metadata, add recording consent, upload the pinned WAV, request transcription, add separate transcription consent | The requests without the corresponding grants returned 403 and made no provider call. The unassigned doctor also received 403 on the workflow. Live Whisper `large-v3-turbo` created one draft transcript, and the backend reported that the uploaded bytes were deleted. |
| 4. Agent 1 | Record AI documentation consent, save the fixed fictional correction, approve its exact transcript version, then run the report worker | The worker was idle before approval. It then made one report request, saved Report 1 (`v2`) and Report 2 (`v1`) together as unapproved drafts, and was idle again. Both drafts had hashes and shared the same execution and exact transcript source. |
| 5. Doctor release and visit completion | Attempt publish before review, approve Report 1, check patient visibility, explicitly publish its version, try duplicate publish, complete the consultation | The unapproved and duplicate releases returned 409. Approval alone left patient detail at 404. Completion settled both consultation and appointment as `completed`. |
| 6. Patient delivery | Read the report, its listing, the visit link and notifications with the patient session | The patient received the exact released version with `private, no-store` and one generic alert. Another patient and the intended patient attempting to read Report 2 received 404. |
| 7. Withdrawal | Withdraw the release, check patient visibility and audit history, then sign out | Detail returned 404, the listing was empty, and the visit link and alert disappeared. The reviewed version and release/withdrawal audit entries remained. The signed-out session received 401. |

The browser verification separately opened the actual doctor report review panel with fixture API responses across seven widths in both themes. Publish submitted the selected version and the released state survived reload. The browser microphone upload workflow and a single browser session spanning the backend journey still need verification. Withdrawal was exercised through the doctor API.

The live path transfers only the pinned synthetic WAV and the fixed fictional transcript selected by the doctor. The tunnel is temporary. Report 2 remains a private draft, its Agent 2 evidence and conflict contract awaits owner review, and Report 3 remains reserved. Automated Agent 2 chart organization, Agent 3 follow-up confirmation, live mail, patient-document Gemini OCR and patient-document RAG ingestion require separate checks. The adjacent workflow test results are in [the status report](PROJECT_COMPLETION_STATUS_2026-12-11.md).

Historical legend for Part 1: ✅ worked in the baseline · ⚠️ worked with a caveat · ❌ absent or unreachable in that run

---

# Part 1 — Baseline observed on 2026-12-12

## 1.1 Runtime topology

| Process | Port | State | Role |
|---|---|---|---|
| Next.js frontend | 3000 | ✅ | Serves 44 pages; rewrites `/api/*` → `:5000` |
| Express backend | 5000 | ✅ | 11 routers, 177 handlers, document worker |
| PostgreSQL | 5432 | ✅ | 55 tables, 23 migrations |
| OCR service (Python) | 8001 | ✅ | Tesseract + Gemini configured; Arabic pack loaded |
| Medical RAG (Python) | — | ❌ not started | `RAG_BASE_URL` absent from `.env` |
| Scheduler (Python) | — | ❌ not started | `SCHEDULER_ENABLED=false`, no venv, no Groq key |
| Agent service (external) | — | ❌ does not exist | Agent 1/2/3 are internal contracts with no implementation |

Runtime: Windows, Node 22, PostgreSQL 18, three Python services each with their own environment.

## 1.2 Actors

| Actor | Account | Can do today |
|---|---|---|
| Patient | self-registered | Book, cancel, reschedule, view own records, upload documents |
| Receptionist | admin-provisioned | Manage the day's appointments, register patients, queue |
| Doctor | admin-provisioned | See own schedule and patients, run a consultation to an approved transcript |
| Admin | single, bootstrapped | Users, departments, AI monitoring — **no clinical access** |
| AI agents | service token | Contracts exist; nothing calls them |

## 1.3 Patient journey — as-is

```
Sign up → verify email → complete profile
   ↓
Browse doctors → pick a slot → POST /api/patient/appointments
   ↓  (reason: dropdown · patient_notes: free text, stored)
Appointment created (status: requested) + consultation auto-created (scheduled)
   ↓
Reception confirms → checks in → doctor starts → doctor completes
   ↓
Patient sees the appointment move to "Completed"
```

✅ Verified end to end: `requested → confirmed → checked_in → in_progress → completed`.

⚠️ The patient never sees a triage or "under review" state — only the bucket (`Upcoming` / `Completed`).

## 1.4 Receptionist journey — as-is

```
Dashboard → today's appointments → confirm / check in / wait / start / complete
          → reschedule / cancel → append-only notes
          → patient search, register, edit
```

✅ All read and operational paths work. ⚠️ **AI Smart Scheduling is visible but inert** — the panel opens, the health endpoint reports `enabled:false, configured:false`, and any run returns `503 scheduler_disabled`.

## 1.5 Doctor journey — as-is

```
Dashboard → schedule → patient profile → start appointment
   ↓
Consultation: start → grant consents (audio, transcription, AI documentation)
   ↓
Transcript created → corrected version → doctor approves
   ↓
❌ STOP — Agent 1 has no implementation
```

✅ Verified: consultation `scheduled → in_progress → completed`, transcript `draft → approved`.
❌ **0 reports are ever created.** `medical_reports` is empty because the only writer is `createReportScaffolding()`, which the internal agent endpoint calls — and that endpoint returns `503` (no `AGENT_SERVICE_TOKEN`, no service).

**Consequence:** the doctor cannot review a report, cannot publish one, and the patient's Reports page stays empty. Everything after "approved transcript" is unreachable.

## 1.6 Documents and OCR — as-is

```
[Patient UI] Upload Document screen
   ↓  ❌ demo: setTimeout, no request (the UI never reaches the API)
   
[API path, reachable directly]
POST /api/patient/documents → 202 → ocr_pending
   ↓  worker claims (SKIP LOCKED)
OCR service → text + detected type + ISO date
   ↓
ocr_succeeded  → ❌ RAG not configured → stops here
   ↓
✅ doctor can list and read the document (including OCR text)
✅ receptionist is refused (403)
❌ no file endpoint — the stored original cannot be displayed
❌ the patient detail response exposes OCR text (violates decision D1)
```

✅ Verified: upload → `ocr_succeeded`, `lab_result` detected, date normalised to `2026-12-10`.

## 1.7 AI scheduling — as-is

```
Staff panel → "Run AI scheduling"
   ↓
GET /api/staff/ai-scheduling/health → enabled:false, configured:false
   ↓
POST /api/staff/ai-scheduling/runs → 503 scheduler_disabled
```

❌ The triage engine, the deterministic assignment, the doctor review queue and the proposal confirmation are all **implemented and unit-tested (33 tests) but unreachable at runtime**.

## 1.8 Admin journey — as-is

```
Login → dashboard (KPIs, trends) → users → departments → AI monitoring
```

✅ All read paths work; user status and invitations available.
✅ Admin is correctly **blocked** from patient clinical records (403).

## 1.9 State machines — actual

| Entity | States reachable today |
|---|---|
| Appointment | `requested → confirmed → checked_in → in_progress → completed` (+ `cancelled`, `no_show`) |
| Consultation | `scheduled → in_progress → completed` |
| Transcript | `draft → approved` |
| Document | `uploaded → ocr_pending → ocr_succeeded` · `ocr_failed` on error · **never** `rag_*` |

## 1.10 Where the 2026-12-12 baseline stopped

| # | Break point | Effect |
|---|---|---|
| 1 | Agent service absent in that run | Superseded for the synthetic demo by the report worker, Colab adapter and verified Report 1 release above. |
| 2 | Scheduler disabled | No AI triage, no urgency ranking |
| 3 | RAG not configured | Document text never becomes searchable evidence |
| 4 | Documents UI is a demo | A patient cannot actually upload through the product |
| 5 | No file endpoint | Uploaded files cannot be viewed |
| 6 | Patient receives OCR text | Clinical text shown without the D1 safeguard |

---

# Part 2 — Intended system (to-be)

## 2.1 Target topology

| Process | Port | Change |
|---|---|---|
| Next.js | 3000 | Documents module wired; emergency notice; triage states |
| Express | 5000 | + file streaming, role-gated OCR text, level-1 triage, narrative to agent |
| PostgreSQL | 5432 | + consent columns (migration 024) |
| OCR service | 8001 | Gemini as the patient-document engine |
| Medical RAG | 8000 | Configured and indexing |
| Scheduler | 8002 | Enabled, documented, verified |
| Agent service | 8003 | **New** — implements the Agent 1/2/3 contracts |

## 2.2 Patient journey — to-be

```
Sign up → verify → profile
   ↓
Book: reason + free-text narrative + emergency notice always visible
   ↓
POST /api/patient/appointments
   ├─ appointment + consultation created
   └─ bounded triage call (≤4 s, fails open)
        └─ level 1 → response carries `emergency` → urgent panel shown immediately
   ↓
Reception confirms → doctor starts
   ↓
Patient sees: "we're checking your request" → "confirmed" → "completed"
   ↓
Approved Report 1 appears in the patient's Reports page (doctor-approved only)
```

## 2.3 Consultation and reporting — to-be

```
Doctor starts → consents (audio, transcription, AI documentation)
   ↓
Recording → speech-to-text → draft transcript
   ↓
Doctor edits → new version → APPROVES
   ↓
Agent 1 (service token) consumes the approved transcript version
   ↓  creates 3 report drafts + versions, linked to the transcript version
Doctor reviews each → approves / rejects
   ↓
Publish Report 1 → patient-visible
   ↓
Agent 2 proposes record updates (medications, conditions, allergies)
   ↓  doctor applies or rejects; provenance preserved
   ↓
Agent 3 proposes follow-up + slots → reception confirms → new appointment
```

Invariants that must hold: the AI never approves; an unapproved version can never be consumed; every applied fact cites its proposal.

## 2.4 Documents and OCR — to-be

```
Patient uploads (real multipart) with consent acknowledgement for Gemini
   ↓  202 → ocr_pending → UI polls, shows "Processing"
OCR (Gemini) → text, type, date
   ↓
ocr_succeeded → RAG ingest → rag_indexed
   ↓
Patient sees: file, status, detected type, date  — NOT the text (D1)
Doctor sees: the same, plus the extracted text, labelled machine-read
Either can preview/download the original via the file endpoint
   ↓
Text becomes citable evidence in Medical AI
```

## 2.5 AI triage and scheduling — to-be

```
Receptionist opens Smart Scheduling → picks doctor, type, window
   ↓
Eligible pool = requests with no chosen time and a narrative
   ↓
POST /schedule (stateless) → severity 1–5, safe wait, status per patient
   ↓  persisted as run + results
Doctor reviews flagged rows (urgency, reason, red flags, safe wait, suggested slot)
   ↓
Confirm a proposal → appointment scheduled
   ↓
Patient sees the confirmed time
```

Emergency rows bypass the queue and appear at the top of the doctor's review list; a level-1 result also reaches the patient immediately at booking time.

## 2.6 Admin — to-be

Unchanged in shape, but AI monitoring becomes meaningful: agent runs, report approvals, scheduling runs and OCR outcomes all have real rows to report on.

## 2.7 State machines — target

| Entity | Target states |
|---|---|
| Appointment | `requested → confirmed → checked_in → in_progress → completed` + `emergency_escalation` flag |
| Consultation | `scheduled → in_progress → completed` |
| Transcript | `draft → approved / rejected` |
| Document | `uploaded → ocr_pending → ocr_running → ocr_succeeded → rag_pending → rag_indexed` (+ `ocr_failed`, `rag_failed`, retry) |
| Report | `draft → approved → published` (+ `withdrawn`) |
| Scheduling run | `completed` with per-patient `scheduled / review_required / waiting_list / emergency_escalation` |

## 2.8 What has to change to get there

| Break point (Part 1) | Fix | Guide |
|---|---|---|
| 1 Agent service absent | Build the service; set `AGENT_SERVICE_TOKEN` | B3-adjacent, new |
| 2 Scheduler disabled | Document env, create venv, enable | B3 |
| 3 RAG not configured | Set `RAG_BASE_URL`, start service | B9 |
| 4 Documents UI is a demo | Multipart client + real upload | F1, F2, F4 |
| 5 No file endpoint | Stream with auth + checksum | B2, F10 |
| 6 Patient sees OCR text | Gate `includeText` by role | B1, F8 |
| — Narrative not sent to triage | Add `patient_notes` to the payload | B4 |
| — No emergency handling | Notice + bounded triage + urgent panel | B5, F11 |
| — Gemini consent missing | Consent column + upload acknowledgement | B7, F4 |

---

# Part 3 — Side-by-side

| Capability | Current | Intended |
|---|---|---|
| Sign-up, login, roles | ✅ | ✅ |
| Booking + reception operations | ✅ | ✅ |
| Consultation to approved transcript | ✅ | ✅ |
| Report generation and release | ❌ | ✅ via Agent service |
| Medical record updates with provenance | ❌ (no agent) | ✅ via Agent 2 |
| Patient document upload | ⚠️ API only | ✅ via UI |
| OCR extraction | ✅ | ✅ with Gemini |
| OCR text visible to patient | ❌ (exposed — unsafe) | ✅ withheld |
| Document preview/download | ❌ | ✅ |
| RAG indexing and citations | ❌ | ✅ |
| AI triage and scheduling | ⚠️ built, disabled | ✅ enabled |
| Emergency escalation at booking | ❌ | ✅ |
| Admin oversight | ✅ | ✅ |

**One-line summary:** the current system is a working clinical shell — patients, reception, doctors and admin all operate, and a consultation runs to an approved transcript. It stops exactly where the AI services should begin. The intended system closes those three seams: the agent service, the scheduler, and the RAG index — plus the document UI that exposes the OCR work already built.
