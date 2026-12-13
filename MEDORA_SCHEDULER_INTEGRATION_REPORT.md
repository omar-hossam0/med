# MEDORA — AI Scheduling Agent Integration Report

**Scope:** integrate the standalone Python Scheduler Agent (`scheduler_api.py`) into the
existing Medora appointment workflow — Express gateway, PostgreSQL persistence, clinical
review, and the receptionist Pending surface — without replacing the existing scheduling or
booking system.

- Date: 2026-12-07
- Scheduler: FastAPI + LangGraph + Groq `openai/gpt-oss-120b`
- Backend: Express 5 / CommonJS / PostgreSQL (`medora_v1` locally)
- Frontend: Next.js 14.2.15 App Router
- Database head: **migration 022** (53 tables)

Status vocabulary used throughout:

| Term | Meaning |
| --- | --- |
| **Implemented and tested** | code exists, automated tests pass |
| **Live integrated** | exercised end to end against the real service and the real provider |
| **Browser verified** | an authenticated browser walkthrough was performed — **NOT done** |
| **Blocked / not implemented** | explicitly listed in section Q |

---

## A. Executive summary

The Scheduler Agent was a standalone prototype: no authentication, wildcard CORS, unbounded
inputs, a fake appointment time for emergency cases, and no connection to Medora. It is now
an internal service behind an authorised Express gateway, with its recommendations persisted,
clinically reviewed and booked through Medora's **existing** race-safe booking transaction.

What changed, in one line each:

- **Scheduler hardened** — service key, validation, provider timeout/retries, sanitised errors,
  emergency separation, review/score/wait metadata, machine-readable status codes, `/ready`.
- **Schema extended additively** — `appointment_scheduling_runs` + `appointment_scheduling_results`
  (migration 022). `appointment_proposals` and `agent_executions` were deliberately **not** reused.
- **Gateway built** — `schedulerConfig` → `schedulerClient` → `aiSchedulingService`, with
  eligibility, authoritative slots, response validation, persistence, review and confirmation.
- **Receptionist UI** — "AI Smart Scheduling" inside Appointments → Pending.
- **Doctor UI** — "AI Scheduling Reviews" panel on the doctor appointments page.
- **Flexible requests** — the backend now accepts a slotless, patient-described request; without
  it the AI pool could never be populated (the existing flow requires a chosen slot).

Verified live: **20/20** end-to-end checks, including a real Groq classification, a real
clinical approval, a real confirmed appointment, and refusal of stale/duplicate/escalation
confirmations.

**The single remaining functional gap** is the patient-facing "request a suggested time" control
(section Q). The backend capability exists and is verified; only the UI toggle is missing, so in
practice the receptionist panel currently shows an empty pool unless requests are created by
another path.

---

## B. Initial audit findings

### B.1 Original Python source (before changes)

| Aspect | State found |
| --- | --- |
| Auth | none — any caller could post `/schedule` |
| CORS | `allow_origins=["*"]`, all methods/headers |
| Input validation | `patients` ≥ 1; `case` min length 1; nothing else |
| Duplicates | duplicate patient ids and duplicate slots accepted |
| Past slots | accepted and returned as appointments |
| Emergency | `appointment = now`, `status = "IMMEDIATE - Emergency"` — a fabricated booking time |
| Response metadata | `score`, `max_safe_wait_hours`, `latest_safe_slot`, `needs_human_review` computed but **not returned** |
| Errors | `502 detail=f"Scheduling agent failed: {e}"` — raw exception text |
| Provider | no explicit timeout; library defaults |
| Health | `{"status":"ok"}` — liveness only |
| Score | computed, **never read** by `assign_slots` |
| Slot gap | `gap` derived once from the first two slots, then reused for every later slot |

### B.2 Existing Medora appointment workflow

- `appointments.status` ∈ `requested | pending_confirmation | confirmed | checked_in | waiting | in_progress | completed | cancelled | no_show | rescheduled`.
- `requested_start_at` / `scheduled_start_at` are **nullable**, but the patient booking service
  required `requested_start_at`, so in practice **no slotless request could exist**.
- `appointments.reason` (≤500) is the patient-supplied visit reason — the only clinical text an
  AI may legitimately classify.
- `appointments.requested_at` is the authoritative submission timestamp → maps to `filldate`.
- `appointments.version` is the optimistic-concurrency token used by every booking transition.
- Slot generation lives in `schedulingService.generateSlots` (doctor availability windows ×
  time-off × live appointments × live proposals, in the clinic timezone).
- Booking primitives: `assertSlotFree` (locks the doctor row, regenerates slots, 409
  `slot_taken`), `applyTransition` (version check, 409 `version_conflict`), `ensureConsultation`,
  `notify`.

### B.3 Tables considered and rejected

| Table | Why not reused |
| --- | --- |
| `appointment_proposals` | `proposed_start_at` is NOT NULL and the status vocabulary is patient-selection oriented. A `waiting_list` or `emergency_escalation` outcome has **no** slot; storing one would require inventing a timestamp — the exact unsafe behaviour being removed. |
| `agent_executions` | scoped to ONE patient plus a consultation/report, with a fixed `agent_code` CHECK. A batch spans many patients and has no consultation. Filling `consultation_id` would mean creating a fake clinical encounter. |

### B.4 Security finding (pre-existing)

**The root `.env` is tracked by git** and contains a live `GROQ_API_KEY`. It was committed in
`cc8ed2b` (`Add files via upload`). History was **not** rewritten. See section N.

---

## C. Original standalone testing

Environment: Python **3.13.14**, isolated venv at `.venv-scheduler` (separate from
`midecalRag/` and `Medora-ocr-service/`). Dependencies were installed unpinned first, then
frozen into `scheduler_requirements.txt`:

```
fastapi 0.165.2 · uvicorn 0.56.0 · pydantic 2.14.4 · python-dotenv 1.2.4
langchain-core 1.9.2 · langchain-openai 1.8.8 · langgraph 1.2.25 · openai 3.66.0
pytest 9.2.0 · httpx 0.29.0
```

Startup: `./.venv-scheduler/Scripts/python.exe -m uvicorn scheduler_api:app --host 127.0.0.1 --port 8002`
(port 8000 is Medical RAG, 8001 was the isolated RAG test instance).

Baseline results against the **original** file:

| Check | Result |
| --- | --- |
| Import + LangGraph compile | OK (`CompiledStateGraph`) |
| `GET /health` | `{"status":"ok"}` |
| `GET /openapi.json` | `Hospital Appointment Scheduler`, paths `/health`, `/schedule` |
| Live Groq, English routine | 200 in 734 ms → level 5, slot assigned |
| Live Groq, Arabic urgent | 200 in 650 ms → level 2, "After the safe time" |
| Live Groq, mixed AR/EN | 200 in 650 ms → level 3 |
| Live Groq, 3 patients | 200 in 1045 ms → L2 slot 1, L3 slot 2, L5 waiting list |
| Emergency case | 200 → `appointment = "now"`, status "IMMEDIATE - Emergency" ← **unsafe** |
| Duplicate slots | 200 → two patients assigned the **same** slot |
| Duplicate patient ids | 200 → accepted |
| Past slot (2020) | 200 → returned as an appointment |
| Blank case | 200 → accepted, classified |

---

## D. Scheduler improvements (`scheduler_api.py`)

Preserved: FastAPI, LangGraph, the provider, the model, the endpoint, the request fields, the
ordering policy, and the human-readable `status` strings.

| # | Change | Detail |
| --- | --- | --- |
| 1 | **Service authentication** | `X-API-Key` via `secrets.compare_digest` on `/schedule` and `/ready`. **Fails closed**: an unset `SCHEDULER_API_KEY` returns 503 rather than opening the route. The provider key is never used as the service secret. |
| 2 | **CORS** | wildcard removed; CORS is added only when `SCHEDULER_CORS_ORIGINS` is set. |
| 3 | **Provider bounds** | `ChatOpenAI(timeout=SCHEDULER_PROVIDER_TIMEOUT_SECONDS, max_retries=2)`, default 45 s. |
| 4 | **Request validation** | non-empty batch (≤ `SCHEDULER_MAX_BATCH`=25), unique ids, unique slots, slots ≤ `SCHEDULER_MAX_SLOTS`=200, non-blank name/case, case ≤2000 chars, slots not in the past. |
| 5 | **Triage bounds** | `max_safe_wait_hours` constrained to 0–720; red flags ≤20×200 chars; reason ≤500. A wait estimate contradicting the level bound is **clamped and forced into human review** (`_enforce_wait_bounds`). |
| 6 | **Emergency separation** | level 1 → `appointment = null`, `status_code = "emergency_escalation"`, `needs_human_review = true`, and it **does not consume a slot**. |
| 7 | **Response metadata** | `status_code`, `score`, `max_safe_wait_hours`, `latest_safe_slot`, `needs_human_review` now returned. |
| 8 | **Status codes** | `proposed · moved_up · review_required · after_estimated_wait · waiting_list · emergency_escalation`, distinct from the appointment lifecycle. |
| 9 | **Irregular-slot fix** | the at-risk test now compares against the **next actual slot** (last interval reused for the final slot) instead of a single constant `gap`. Documented and covered by tests. |
| 10 | **Errors** | `{error:{code,message}}` with `invalid_request · unauthorized_service · provider_error · provider_rate_limited · provider_timeout · invalid_model_output · scheduler_unavailable · internal_error`. Provider exception text is never echoed. |
| 11 | **Prompt-injection guard** | the case is wrapped in `<<< >>>` and the system prompt states the case is data, never instructions. |
| 12 | **`/ready`** | authenticated; reports configuration, model, limits and `last_provider_success_at`. Never calls Groq. `/health` stays liveness-only. |

**Score behaviour, stated plainly:** `score` is computed and persisted as diagnostic metadata.
`assign_slots` **does not use it**. The ordering policy is unchanged: level-1 first, then per slot
either the most at-risk patient (by level, then deadline) or the oldest booking among the
least-urgent eligible levels (one level of tolerance for 3–5).

**Remaining algorithm limitations (unchanged, by design):** at-risk selection prioritises the
numeric level before the deadline, so a level-2 case can precede a level-3 case with an earlier
deadline; the one-level tolerance can let an older level-4 case precede a level-3 case; nothing
verifies that reported red flags actually appear in the source text; multiple level-1 cases all
escalate with no capacity check. These are policy questions, not defects this task was
authorised to redesign.

---

## E. Database changes

Target database: **`medora_v1`** (the project's local development database; verified via
`schema_migrations` before touching it).

### E.1 New migration — `database/migrations/022_ai_scheduling.sql` (additive only)

**`appointment_scheduling_runs`** — one batch: `doctor_user_id`, `clinic_location_id`,
`consultation_type`, `window_from/to`, `requested_by_user_id`, `status`
(`pending|completed|failed|superseded`), `engine`, `provider_model`, `request_id`,
`eligible_count`, `slot_count`, `generated_at`, `expires_at`, `created_at`, `completed_at`,
`error_code`.

**`appointment_scheduling_results`** — one row per request: `run_id` (CASCADE), `appointment_id`
(CASCADE), `source_appointment_version`, `urgency_level` (1–5), `reason`, `red_flags` (jsonb),
`score`, `max_safe_wait_hours` (0–720), `latest_safe_slot`, `needs_human_review`,
`suggested_start_at/end_at`, `status_code`, `review_status`, `reviewed_by_user_id`,
`reviewed_at`, `review_note`, `proposal_status`, `booked_appointment_id` (UNIQUE).

Key constraints:

- `UNIQUE (run_id, appointment_id)` — one result per request per run.
- **`scheduling_results_slot_shape_check`** — only a real slot may carry times; `waiting_list`
  and `emergency_escalation` must have `NULL` times. This makes an invented appointment time
  impossible at the storage layer.
- `scheduling_results_review_pair_check` / `_reviewed_at_check` — review provenance exists
  together or not at all.
- `scheduling_results_booked_check` — `proposal_status='booked'` iff `booked_appointment_id`
  is set.

Indexes: run retrieval, per-appointment history, pending review (partial), active proposals
(partial).

### E.2 Execution and validation

```
npm --prefix Backend run db:migrate   → Applied 022, skipped 21. Database: medora_v1
npm --prefix Backend run db:validate  → [OK] 53 DBML tables / 53 live tables, 908 checks
```

`database/medora.dbml` was updated with both tables and added to the `Scheduling` table group;
`EXPECTED_TABLE_COUNT` in `scripts/validate-dbml.js` was bumped 51 → 53. No previously applied
migration was edited. Existing appointment and follow-up data was untouched (0 rows existed).

---

## F. Backend architecture

```
Receptionist browser
   │ session cookie + x-csrf-token
   ▼
POST /api/staff/ai-scheduling/runs        (requireRole receptionist|staff + appointments.manage)
   ▼
aiSchedulingService.createRun
   ├─ fetchEligible(pool)              ← appointments: requested, no chosen time, has a reason
   ├─ buildSlots → schedulingService.generateSlots   ← THE authoritative slot source
   ├─ schedulerClient.generateSchedule  ← X-API-Key, X-Request-ID, time budget, retries
   │      ▼
   │   Python /schedule → LangGraph → Groq
   ├─ validate: unknown/duplicate ids, invented times, no-slot statuses, past times
   ├─ recheck: appointment still `requested` and version unchanged → else `invalidated`
   └─ persist run + results + audit (one short transaction, AFTER the HTTP call)
   ▼
Doctor review (GET/POST /api/doctor/ai-scheduling/reviews…)
   ▼
POST /api/staff/ai-scheduling/proposals/:id/confirm
   └─ ONE transaction, reusing: lockAppointment → assertSlotFree → applyTransition
      (requested→pending_confirmation→confirmed) → ensureConsultation →
      markFollowUpScheduled → notify → result.proposal_status='booked'
```

Files:

| File | Role |
| --- | --- |
| `Backend/config/schedulerConfig.js` | env, `isConfigured`, `isAvailable`, two separate gates |
| `Backend/integrations/schedulerClient.js` | HTTP client + response validation + error normalisation |
| `Backend/services/aiSchedulingService.js` | eligibility, slots, validation, persistence, review, confirmation |
| `Backend/controllers/aiSchedulingController.js` | thin `handler()` wrapper |
| `Backend/routes/staffRoutes.js` / `doctorRoutes.js` | 4 + 3 routes |
| `Backend/tests/aiScheduling.test.js` | 33 offline tests |
| `Backend/scripts/verify-ai-scheduling.js` | live end-to-end verification |

**No database transaction is held across the provider call.** The RAG/booking transaction is
opened only after the recommendation has been validated.

---

## G. Final API contracts

### G.1 Express

| Method | Route | Role | Permission | CSRF |
| --- | --- | --- | --- | --- |
| GET | `/api/staff/ai-scheduling/eligible-requests` | receptionist, staff | `appointments.manage` | — |
| POST | `/api/staff/ai-scheduling/runs` | receptionist, staff | `appointments.manage` | yes |
| GET | `/api/staff/ai-scheduling/runs/:id` | receptionist, staff | `appointments.manage` | — |
| POST | `/api/staff/ai-scheduling/proposals/:id/confirm` | receptionist, staff | `appointments.manage` | yes |
| GET | `/api/staff/ai-scheduling/health` | receptionist, staff | `appointments.manage` | — |
| GET | `/api/doctor/ai-scheduling/reviews` | doctor | run ownership | — |
| GET | `/api/doctor/ai-scheduling/reviews/:id` | doctor | run ownership + care access | — |
| POST | `/api/doctor/ai-scheduling/reviews/:id/decision` | doctor | run ownership + care access | yes |

No new permission was invented for clinical review: a doctor role **plus ownership of the run**
plus `assertCareAccess` is the narrowest correct rule, and it avoids widening the permission
catalogue.

**Generate request**

```json
{ "doctor_id": "uuid", "clinic_location_id": "uuid|null",
  "consultation_type": "in_person", "from": "2026-12-08", "to": "2026-12-12" }
```

**Generate response (201)** — operational fields only:

```json
{ "success": true,
  "run": { "id": "uuid", "status": "completed", "eligibleCount": 4, "slotCount": 24,
           "proposalCount": 3, "reviewRequiredCount": 1, "waitingListCount": 0,
           "escalationCount": 1, "invalidatedCount": 0,
           "generatedAt": "…", "expiresAt": "…", "timezone": "Africa/Cairo" },
  "results": [ { "id": "uuid", "appointmentId": "uuid", "patientName": "…",
                 "requestedAt": "…", "suggestedAppointmentAt": "…",
                 "schedulingStatus": "proposed", "reviewStatus": "pending",
                 "proposalStatus": "active", "needsHumanReview": false,
                 "canConfirm": false } ] }
```

**Error codes** (stable): `scheduler_disabled` 503, `scheduler_not_configured` 503,
`scheduler_real_patients_disabled` 403, `scheduler_unavailable` 503, `scheduler_timeout` 504,
`scheduler_rate_limited` 503, `scheduler_unauthorized` 502, `scheduler_provider_error` 502,
`scheduler_invalid_response` 502, `review_required` 409, `proposal_not_actionable` 409,
`proposal_not_bookable` 409, `proposal_expired` 409, `stale_proposal` 409,
`version_conflict` 409, `slot_taken` 409.

### G.2 Python (extended, backwards compatible)

`POST /schedule` keeps `patients[] {id,name,case,filldate?}` and `freedate[]`, adds
`status_code`, `score`, `max_safe_wait_hours`, `latest_safe_slot`, `needs_human_review` to each
row, and now requires `X-API-Key`. `GET /ready` added.

---

## H. Frontend integration

| Surface | Location | Behaviour |
| --- | --- | --- |
| AI Smart Scheduling | `Receptionist → Appointments → Pending` (tab-row action) | Opens `AiSchedulingPanel`: doctor, consultation type, date range, live eligible/slot counts, Generate, results table, per-row Confirm |
| Results table | same panel | Patient · Requested · Suggested appointment · Scheduling status · Proposal status · Action |
| Clinical review | `Doctor → My Schedule` (top card) | `SchedulingReviewPanel`: expandable, urgency label, AI reason, red flags, estimated wait, suggested slot, Approve/Reject + note |

Preserved: existing Pending list, manual confirmation, filters, booking wizard, calendar,
cancellation/rescheduling, notifications. No new top-level navigation, no new theme, no new
component library — the panel reuses `Modal`, `PrimaryBtn`, `GhostBtn`, `TONE` from the
receptionist UI kit and the existing Tailwind tokens.

Privacy split, enforced by serializers on the server:

- **Receptionist** never receives `reason`, `redFlags`, `score`, `maxSafeWaitHours` or
  `urgencyLevel`. Verified live: the response body contains no case text.
- **Doctor** receives them, labelled as AI decision support.

Confirmation controls are disabled for: pending/rejected review, expired/superseded/invalidated
proposal, escalation, waiting-list, missing slot, changed request. The **backend** re-checks all
of these; the disabled button is not the control.

**Not browser-verified** — see section Q.

---

## I. Existing workflow compatibility

| Workflow | Status | Evidence |
| --- | --- | --- |
| Manual patient booking (slot required) | **preserved** | `createAppointment` unchanged unless `flexible` is passed |
| Manual receptionist booking | **preserved** | no route or service touched |
| Doctor availability | **respected** | slots come from `generateSlots`; a deactivated window yields no slot |
| Doctor time off | **respected** | `blockingIntervals` excludes time-off ranges |
| Appointment cancellation | **preserved** | a cancelled request fails the `status='requested'` check at confirm |
| Appointment rescheduling | **preserved** | version guard unchanged |
| Version conflicts | **preserved** | 409 `version_conflict`; stale AI proposal → 409 `stale_proposal` |
| Slot conflicts | **preserved** | 409 `slot_taken` from `assertSlotFree` |
| Appointment calendar | **preserved** | confirmed bookings are ordinary appointment rows |
| Waiting queue | **preserved** | AI `waiting_list` never touches `appointments.status='waiting'` |
| Doctor consultation | **preserved** | `ensureConsultation` creates the normal encounter |
| Notifications | **reused** | the same `notify` call as manual confirmation |
| Existing follow-ups / Agent 3 | **untouched** | `POST /api/internal/agents/follow-up-scheduling` and `appointment_proposals` unchanged |
| Medical RAG | **untouched** | separate client, config and routes |
| OCR | **untouched** | — |

---

## J. Automated test results

| Command | Result |
| --- | --- |
| `./.venv-scheduler/Scripts/python.exe -m pytest scheduler_tests -q` | **32 passed** |
| `npm --prefix Backend run test:ai-scheduling` | **33 passed** |
| `npm --prefix Backend run test:offline` (unit + rbac + medicalRag + aiScheduling) | **132 passed** |
| `npx tsc --noEmit` | clean |
| `npx next lint --dir src` | no warnings or errors |
| `npx next build` | success |
| `npm --prefix Backend run db:validate` | `[OK]` 53/53 tables, 908 checks |
| `node Backend/scripts/verify-ai-scheduling.js` | **20/20** live checks |

Python coverage (LLM mocked, algorithm real): rank sequencing, more patients than slots, more
slots than patients, no slots, single slot, equal urgency, adjacent-level tolerance, no
tolerance for levels 1–2, at-risk move-up, slot exactly at deadline, slot after deadline,
irregular spacing, emergency separation, review flag on every path, metadata, wait clamping,
negative wait rejection, UTC normalisation, duplicate ids, duplicate slots, past slots, blank
case, empty slot list, provider failure sanitisation, timeout, auth, readiness.

Backend coverage: client success/401/429/503/502/malformed JSON/network/timeout/unconfigured,
response validation (unknown status, bad level, escalation with a slot, waiting list with a
slot, missing slot, duplicate times, duplicate ids, missing review flag), error mapping, and
route authorisation (401 anonymous, 403 wrong role, 403 missing permission, 403 missing CSRF,
400 invalid window, 403 governance gate, 404 unknown run, 403 doctor on staff routes).

**Not executed:** the DB-backed backend suites (`test:db`, `test:reception`) — they write
fixtures into the development database. **No pre-existing failures were observed** in the
suites that were run.

---

## K. Live provider verification

| Item | Result |
| --- | --- |
| Provider | Groq, OpenAI-compatible endpoint |
| Model | `openai/gpt-oss-120b` (unchanged) |
| Synthetic batches | English, Arabic, mixed AR/EN, 1 patient, 3 patients, 4 patients incl. emergency |
| Structured output | accepted by `TriageResult` in every call |
| Observed latency | 650–1050 ms for 1–3 cases; **1301–1406 ms** for a 4-case batch through the full gateway |
| Errors encountered | none from the provider |
| Credential | the supplied `GROQ_API_KEY` works; no replacement requested |

Software tests only — no claim of medical accuracy is made or implied.

---

## L. Live end-to-end verification

`node Backend/scripts/verify-ai-scheduling.js` — 20/20:

1. Doctor availability fixtures for the target window ✔
2. Four synthetic appointment requests (routine, urgent, routine, **emergency**) ✔
3. Scheduler reachable, `providerVerified: true` ✔
4. Eligible pool = 4, 24 slots, **no clinical text in the receptionist payload** ✔
5. Run completed and persisted (HTTP 201, 1406 ms) ✔
6. One result per request ✔
7. No clinical reasoning in the receptionist rows ✔
8. Three slots proposed (the emergency correctly got none) ✔
9. Doctor review queue lists all 4 ✔
10. A reviewable proposal exists ✔
11. Confirm before review → **409 `review_required`** ✔
12. Clinician approves ✔
13. Approved proposal books through the existing transaction → `rawStatus = confirmed` ✔
14. Appointment row confirmed with the proposed slot ✔
15. Consultation created ✔
16. Proposal lifecycle → `booked` with `booked_appointment_id` ✔
17. Repeated confirmation → **409 `proposal_not_actionable`**, no duplicate ✔
18. Emergency escalation cannot be confirmed → **409** ✔
19. Proposal generated from an older request version → **409 `stale_proposal`** ✔
20. Cleanup removed every synthetic row ✔

Also verified separately: a **flexible** request is created with `status=requested`,
`slot=null`, appears in the eligible pool, and is rejected without a reason
(`validation_error`).

**Not performed live:** the browser walkthrough (steps 7–19 of the spec's Scenario A were
executed through the HTTP API with real sessions, not through the UI); Scenario C (slot taken by
a competing manual booking) and Scenario G (Scheduler stopped) were **not** re-run for the
scheduler — the equivalent degradation path is covered by unit tests and by the RAG precedent.

---

## M. Frontend quality results

| Check | Result |
| --- | --- |
| TypeScript (`tsc --noEmit`) | clean |
| Lint (`next lint`) | clean |
| Production build | success |
| Route registration | `/receptionist/appointments` and `/doctor/appointments` unchanged, both compile |
| Secrets in client bundle | none — grepped `.next/static` for `SCHEDULER_API_KEY`, `127.0.0.1:8002`, `GROQ_API_KEY` |
| Browser walkthrough | **not performed** |

---

## N. Security verification

| Control | State |
| --- | --- |
| Service authentication | `X-API-Key`, constant-time, fails closed; 401 verified live |
| Browser → Express | existing session cookie; no new auth system |
| Role gates | `receptionist|staff` + `appointments.manage`; `doctor` for reviews |
| Record-level access | `assertCareAccess` on review detail and decision |
| CSRF | required on every mutation; 403 verified |
| Clinical data restriction | separate serializers; verified no case text in receptionist responses |
| Credential handling | Groq key stays in the Python process; `SCHEDULER_API_KEY` only in `Backend/.env` (untracked) and the Python process env |
| Input validation | both sides; the backend builds the payload, never the browser |
| Response validation | shape, ids, slot membership, past times, duplicate slots, no-slot statuses |
| Race safety | existing doctor-row lock + `assertSlotFree` + version checks |
| Real-patient gating | `SCHEDULER_ALLOW_REAL_PATIENTS` (default false), separate from `SCHEDULER_ENABLED` |

**Outstanding:** the root `.env` with a live `GROQ_API_KEY` is tracked by git. Recommended
(requires the owner's approval): rotate the key at Groq, then `git rm --cached .env` and commit;
history rewriting was **not** performed.

---

## O. Files changed

**Created**

```
scheduler_requirements.txt
scheduler_tests/conftest.py
scheduler_tests/test_scheduler.py
Backend/config/schedulerConfig.js
Backend/integrations/schedulerClient.js
Backend/services/aiSchedulingService.js
Backend/controllers/aiSchedulingController.js
Backend/tests/aiScheduling.test.js
Backend/scripts/verify-ai-scheduling.js
database/migrations/022_ai_scheduling.sql
src/components/receptionist/appointments/AiSchedulingPanel.tsx
src/components/doctor/schedule/SchedulingReviewPanel.tsx
```

**Modified**

```
scheduler_api.py                              hardened (section D)
Backend/routes/staffRoutes.js                 4 AI scheduling routes
Backend/routes/doctorRoutes.js                3 review routes
Backend/services/schedulingService.js         opt-in `flexible` requests
Backend/scripts/validate-dbml.js              expected table count 51 → 53
Backend/tests/medicalRag.test.js              env-ordering fix (see below)
Backend/package.json                          test:ai-scheduling + suite registration
database/medora.dbml                          2 tables + Scheduling group
src/lib/api/staff.ts                          AI scheduling types + methods
src/lib/api/doctor.ts                         review types + methods
src/lib/api/patient.ts                        `flexible` on the create payload
src/components/receptionist/appointments/AppointmentsModule.tsx   Pending action
src/app/doctor/appointments/page.tsx          review panel mount
```

**One pre-existing test was fixed:** `medicalRag.test.js` cleared
`RAG_ALLOW_SYNTHETIC_REPORTS` *before* `require("../server")`, and requiring the app re-runs
dotenv, which re-populated the flag from `Backend/.env`. The clear now happens after the
require. This is a test-harness ordering bug, not a product change.

**Untouched:** `Backend/services/medicalRagService.js`, `Backend/integrations/ragClient.js`,
`midecalRag/**`, `Medora-ocr-service/**`, `Backend/services/agentService.js`,
`Backend/services/followUpService.js`, `appointment_proposals`, `agent_executions`.

---

## P. Environment and startup

The credential findings above refer to the original integration run. For current setup, see the [scheduler startup guide](SCHEDULER_AGENT_GUIDE.md#14-running-the-standalone-api). Keep `GROQ_API_KEY` in the ignored `.env.scheduler` and set a separate shared `SCHEDULER_API_KEY` there and in `Backend/.env`. The Express defaults are shown below.

```
SCHEDULER_ENABLED=false
SCHEDULER_BASE_URL=http://127.0.0.1:8002
SCHEDULER_API_KEY=
SCHEDULER_REQUEST_TIMEOUT_MS=60000
SCHEDULER_ALLOW_REAL_PATIENTS=false
```

**1. Start the scheduler from the repository root.**

```powershell
./.venv-scheduler/Scripts/python.exe -m uvicorn scheduler_api:app --host 127.0.0.1 --port 8002
```

**2. Backend + frontend.** The root `npm run dev` already starts **both** Express (:5000) and
Next (:3000) — do not start them twice. If starting separately:
`npm --prefix Backend run dev` and `npm run dev`.

**3. Verify wiring:** `GET /api/staff/ai-scheduling/health` with a receptionist session →
`reachable: true`, `providerVerified` true after the first successful batch.

Ports in use: 3000 Next · 5000 Express · 8000 Medical RAG · 8002 Scheduler · 8001 was a
temporary isolated RAG instance (stopped).

---

## Q. Remaining limitations

**1. Patient-facing flexible request UI — NOT implemented (the one functional gap).**
The backend accepts `POST /api/patient/appointments` with `flexible: true`, no
`requested_start_at`, and a `reason`; it stores a `requested` appointment with no slot and the
row appears in the AI pool (verified live). The patient UI still forces slot selection, so in
the running application the eligible pool is empty unless requests are created another way.
Remaining work: add a "Request a suggested time" option beside the existing booking CTA in
`src/components/patient/appointments/AppointmentsList.tsx`, posting
`{doctor_id, consultation_type, flexible: true, reason}`; and show the patient-facing states
(Request submitted → Awaiting scheduling → Appointment proposed → Awaiting confirmation →
Confirmed). The existing 3-step wizard was deliberately not restructured.

**2. No browser walkthrough.** The UI compiles, lints and builds, and every endpoint it calls is
verified, but no authenticated click-through was performed. Treat the UI as
"implemented, not browser-verified".

**3. Real-patient operation is gated off.** `SCHEDULER_ALLOW_REAL_PATIENTS` defaults to false and
must stay false until clinical governance, provider-processing approval, data-minimisation
policy, retention and the emergency escalation policy are approved. A feature flag alone cannot
open it.

**4. Emergency escalation is a software state, not a clinical pathway.** The system records
`emergency_escalation`, blocks booking and tells the clinician to follow local policy. It does
**not** contact emergency services and no alerting workflow exists.

**5. Clinical validation.** The urgency levels and wait estimates are prompt instructions, not
validated protocols. Nothing verifies that a reported red flag appears in the source text, or
that red flags force level ≥3.

**6. Provider privacy.** The full patient-supplied reason is sent to Groq. There is no
de-identification step. Names are replaced by `Patient N` in the payload, but the case text is
free-form clinical content.

**7. Scenarios not re-run live:** slot taken by a competing manual booking, Scheduler stopped
mid-run, and regeneration/supersede of a partially stale batch. The guards exist
(`slot_taken`, `stale_proposal`, `invalidated`) and are unit-tested, but the live conflict
scenarios were not executed.

**8. `pg` deprecation warning** appears during confirmation (`client.query()` while another query
is in flight). It is a warning, not a failure; it originates in the existing notification/audit
helpers composed inside one transaction and should be traced before `pg@9`.

**9. Production readiness:** no readiness probe for the provider beyond `last_provider_success_at`,
no rate limiting on the Python side, no durable job queue (generation is synchronous), and the
committed `.env` credential must be rotated.
