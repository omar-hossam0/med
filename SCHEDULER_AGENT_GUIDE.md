# Scheduler Triage Agent — Detailed Technical Guide

> The prototype description below dates from commit `cc8ed2b`. For the current credentials and startup steps, see [section 14](#14-running-the-standalone-api). The current service authenticates Express on both `/ready` and `/schedule`.

## 1. Scope and source of truth

This document describes the standalone FastAPI application in [`scheduler_api.py`](./scheduler_api.py), added in commit `cc8ed2b` (`Add files via upload`, 2026-12-07). It is a request-time appointment-priority and slot-assignment prototype.

It is **not** the Python Medical RAG service, the OCR service, nor the existing PostgreSQL-backed Medora booking workflow. The similarly named [`Dates-agent.ipynb`](./Dates-agent.ipynb) is a notebook prototype of the same general triage-and-slot idea; the deployed HTTP API described here is the `scheduler_api.py` file.

The guide distinguishes:

- **Implemented:** behavior directly present in the current Python source.
- **Not established:** runtime deployment, successful provider calls, and integration with Medora are not proven by source alone.
- **Handled outside Python:** persistence, booking confirmation, doctor-calendar validation, user authorization and human approval workflows.

No `.env` values or API-key values are reproduced here.

## 2. Executive overview

The API accepts a batch of patients, each with a free-text case description and optional booking timestamp, plus a list of free appointment timestamps. A Groq-hosted language model classifies each case into one of five urgency levels and returns red flags, a maximum safe wait estimate, a short reason, and a human-review flag. Deterministic Python code then orders patients and assigns the supplied slots.

```text
POST /schedule
      |
      +-- normalize request datetimes to UTC
      |
      +-- LangGraph: score_patients
      |       +-- batch LLM triage for each case
      |       +-- compute waiting-time score and latest-safe-slot timestamp
      |
      +-- LangGraph: assign_slots
      |       +-- place level-1 cases at `now`
      |       +-- assign remaining cases to supplied slots
      |       +-- mark human-review / late / waiting-list statuses
      |
      +-- return JSON schedule (no database write)
```

In short:

- The **LLM classifies symptoms/urgency**; it does not select a specific doctor's availability or make a diagnosis by design of the prompt.
- The **Python algorithm assigns times** from the exact list supplied by the caller.
- The API returns a proposed ordering only. It does not create, confirm, reserve, or persist appointments.

## 3. Source layout and responsibilities

The application is a single module:

| Source area | Responsibility |
|---|---|
| [`scheduler_api.py` configuration](./scheduler_api.py) | Imports, `.env.scheduler` loading, required Groq key, model client |
| [`scheduler_api.py` lines 26–64](./scheduler_api.py#L26) | Structured triage result and prompt |
| [`scheduler_api.py` lines 67–101](./scheduler_api.py#L67) | Shared workflow state and LLM classification/waiting score |
| [`scheduler_api.py` lines 104–160](./scheduler_api.py#L104) | Deterministic emergency placement, slot assignment, response-row construction |
| [`scheduler_api.py` lines 163–169](./scheduler_api.py#L163) | LangGraph construction and compilation |
| [`scheduler_api.py` lines 172–214](./scheduler_api.py#L172) | Pydantic HTTP request and response models |
| [`scheduler_api.py` lines 217–260](./scheduler_api.py#L217) | FastAPI app, CORS, UTC normalization, health and scheduling routes |

The current API pins its dependencies in [scheduler_requirements.txt](./scheduler_requirements.txt).

## 4. Runtime, model, and graph

### 4.1 Startup and model configuration

At module import:

1. Python loads `.env.scheduler` beside `scheduler_api.py`. Existing process variables take precedence.
2. The module reads `GROQ_API_KEY`.
3. If the key is missing or empty, it raises `RuntimeError` and the API process will not start.
4. It constructs `ChatOpenAI` using the OpenAI-compatible Groq endpoint, model name `openai/gpt-oss-120b`, and the key.
5. `with_structured_output(TriageResult)` requests the triage fields in a Pydantic-compatible shape.

The model name and endpoint are fixed in the service. Startup fails if the service key equals the provider key. Without a service key, the protected routes return HTTP 503.

### 4.2 LangGraph workflow

The compiled graph is linear:

```text
START -> score_patients -> assign_slots -> END
```

The graph state is a `TypedDict` with optional fields (`total=False`): `now`, `patients`, `freedate`, `scored`, and `schedule`. The `priority` key appears in the notebook's older state type but is not part of the API module's `SchedulerState`.

The HTTP handler invokes this graph synchronously. The route is declared with plain `def`, rather than `async def`, so FastAPI can run the blocking model/graph operation in its synchronous endpoint thread pool.

## 5. Triage model contract and prompt

### 5.1 Structured output

[`TriageResult`](./scheduler_api.py#L26) requires:

| Field | Type | Meaning |
|---|---|---|
| `urgency_level` | `Literal[1, 2, 3, 4, 5]` | Five-level urgency classification |
| `red_flags` | `list[str]` | Danger signs the model found in the case text |
| `max_safe_wait_hours` | `int` | Model-estimated maximum wait |
| `reason` | `str` | One short sentence for the classification |
| `needs_human_review` | `bool` | Whether the text is vague, incomplete, or contradictory |

Pydantic constrains `urgency_level` to 1–5 and enforces the declared field types, but this file does not add numeric bounds or cross-field validators for `max_safe_wait_hours`. For example, it does not enforce that a level-1 response has zero wait or that level 2 is at most four hours.

### 5.2 Prompt-defined urgency levels

The system prompt describes:

| Level | Prompt meaning | Prompt's maximum wait guidance |
|---:|---|---|
| 1 | Critical, potentially life-threatening | 0 hours |
| 2 | Emergent, may deteriorate quickly | At most 4 hours |
| 3 | Urgent, care today or tomorrow | At most 48 hours |
| 4 | Semi-urgent, stable but should be seen within days | At most 168 hours |
| 5 | Routine follow-up/checkup/refill or stable chronic care | At most 720 hours |

The prompt asks the model to understand Arabic, English, or mixed-language cases; use only the case text; prefer the more urgent level when uncertain; return red flags; and mark vague/incomplete/contradictory input for human review. It explicitly says the assistant is not to diagnose or give medical advice.

These are **prompt instructions**, not independently enforced clinical rules. The result remains model output and must not be treated as a validated clinical assessment.

## 6. Input contract: `POST /schedule`

The route is declared at [`scheduler_api.py` line 241](./scheduler_api.py#L241). Its body is validated by `ScheduleRequest` and nested `PatientIn` models.

### 6.1 Request fields

```json
{
  "patients": [
    {
      "id": "patient-demo-1",
      "name": "Demo Patient",
      "case": "Routine follow-up; no new symptoms.",
      "filldate": "2026-12-07T18:00:00Z"
    }
  ],
  "freedate": [
    "2026-12-08T09:00:00Z",
    "2026-12-08T09:30:00Z"
  ],
  "now": "2026-12-07T20:00:00Z"
}
```

| Field | Required | Validation and behavior |
|---|---|---|
| `patients` | Yes | Must contain at least one `PatientIn` |
| `patients[].id` | Yes | Integer or string |
| `patients[].name` | Yes | String; no non-empty constraint is declared |
| `patients[].case` | Yes | String with minimum length 1; whitespace-only text is not explicitly rejected |
| `patients[].filldate` | No | Optional datetime; missing value defaults to the request's `now` |
| `freedate` | Yes | List of datetimes; no minimum length or uniqueness constraint is declared |
| `now` | No | Optional datetime; defaults to current UTC time |

`ScheduleRequest` includes an OpenAPI example with dummy records. That example is illustrative only; it is not seeded or loaded as real data.

### 6.2 Date and timezone handling

The `to_utc()` helper:

- interprets a naive datetime as UTC by attaching UTC timezone information;
- converts a timezone-aware datetime to UTC.

The handler normalizes `now`, every supplied `filldate`, and every `freedate` value before calling the graph. The generated response timestamp is that normalized `now`.

The API does not accept a clinic timezone or timezone preference. All response datetimes are based on the normalized UTC values. Callers must send correct offsets and should not rely on the server's local timezone.

## 7. Patient scoring stage

The [`score_patients()` function](./scheduler_api.py#L77) runs batch classification:

```python
triages = (Priority_PROMPT | triage_llm).batch(
    [{"case": p["case"]} for p in patients]
)
```

For each patient, it computes:

```text
waited_hours = max((now - filldate).hours, 0)
ratio        = waited_hours / max(max_safe_wait_hours, 1)
aging        = min(ratio * 15, 19)
base_score   = {1: 100, 2: 80, 3: 60, 4: 40, 5: 20}[urgency_level]
score        = 1000 if urgency_level == 1 else base_score + aging
latest_safe_slot = filldate + max_safe_wait_hours
```

The returned internal `scored` record carries the original patient fields plus:

- `level`
- `score`
- `reason`
- `red_flags`
- `needs_human_review`
- `latest_safe_slot`

**Important:** although the score is calculated and stored in graph state, `assign_slots()` never reads `score`. The slot-selection order is determined by urgency level, booking time, and `latest_safe_slot`; the aging score has no effect on the final order in this implementation.

If the model returns `max_safe_wait_hours <= 0`, `max(..., 1)` prevents division by zero for the ratio, but the latest-safe timestamp still uses the model's original value. Unexpected negative values are not rejected by the schema.

## 8. Slot assignment stage

The deterministic rules are implemented by [`assign_slots()`](./scheduler_api.py#L104).

### 8.1 Preparation

- The provided free-slot list is sorted chronologically.
- All scored patients begin as pending.
- Each output row receives a sequential rank as it is appended.
- The interval `gap` is the difference between the first two sorted slots, or one hour if fewer than two slots are provided.

### 8.2 Level-1 cases

All level-1 cases are sorted by `filldate` and appended first with:

- `appointment = now`
- `status = "IMMEDIATE - Emergency"`

These rows do not consume entries in `freedate`. This is a label and timestamp in the returned schedule; the API does not contact emergency services, create an appointment, or route a clinician alert.

### 8.3 Assignment for each available slot

For each sorted slot, while there are pending patients:

1. **Find at-risk patients.** A patient is considered at risk when:

   ```text
   latest_safe_slot < current_slot + gap
   ```

2. **If anyone is at risk**, choose the one with the smallest `(urgency level, latest_safe_slot)` tuple: more urgent level first, then the earliest deadline. The provisional status is `"Moved up: safe waiting time is almost over"`.
3. **Otherwise**, find the smallest urgency level among pending cases. For levels 1–2, only that exact level is eligible (`tolerance = 0`). For levels 3–5, the code allows patients at the worst level or one level less urgent (`tolerance = 1`). Among eligible cases, it selects the oldest `filldate`. The provisional status is `"OK"`.
4. Remove the selected patient from pending and associate the current slot.
5. If the slot is later than that patient's `latest_safe_slot`, override status with `"After the safe time - Human review needed"`. Otherwise, if the model set `needs_human_review`, use `"Human review needed"`.

The comparison for lateness is strict (`slot > latest_safe_slot`); a slot exactly equal to the computed deadline is not labeled late by this condition.

### 8.4 Waiting list

After all slots are considered, remaining patients are ordered by `(urgency level, filldate)` and returned with:

- `appointment = null`
- `status = "Waiting list"`

The returned list is a recommendation snapshot only. It has no durable queue and no automatic later notification or rescheduling behavior.

## 9. Output contract

The response model is `ScheduleResponse`:

```json
{
  "generated_at": "2026-12-07T20:00:00Z",
  "schedule": [
    {
      "rank": 1,
      "patient_id": "patient-demo-1",
      "patient": "Demo Patient",
      "level": 5,
      "booked_at": "2026-12-07T18:00:00Z",
      "appointment": "2026-12-08T09:00:00Z",
      "status": "OK",
      "reason": "Routine follow-up with no new symptoms.",
      "red_flags": []
    }
  ]
}
```

The example is illustrative; the actual `level`, reason, red flags, and ordering depend on the LLM result and submitted inputs.

| Response field | Source |
|---|---|
| `generated_at` | Normalized request `now`, or server current UTC time |
| `rank` | One-based output-row order |
| `patient_id`, `patient` | Request ID and name |
| `level`, `reason`, `red_flags` | Structured LLM triage output |
| `booked_at` | Normalized `filldate`; omitted input is replaced by `now` |
| `appointment` | `now` for level 1, a supplied free slot, or `null` for waiting-list entries |
| `status` | Deterministic rule selected by the Python workflow |

The response does **not** expose the internal score, maximum safe wait, computed deadline, or `needs_human_review` boolean as separate fields. Human-review flags are represented only indirectly through the status string, except that the critical level-1 branch always emits its emergency status.

## 10. Other endpoint and HTTP behavior

### `GET /health`

Returns `{"status":"ok","service":"medora-scheduler"}` for liveness. It does not check provider credentials or reachability.

### `GET /ready` and service authentication

Readiness reports configuration and the last successful provider call. Both protected routes require the shared `X-API-Key`. A missing server-side key returns 503. A missing or incorrect caller key returns 401.

### `POST /schedule`

- Uses the `ScheduleRequest` Pydantic body and returns the `ScheduleResponse` model.
- Reports provider timeouts as 504, rate limits as 429 and provider failures as 502. Raw provider exceptions stay out of the response.

### CORS

Cross-origin access is off by default. `SCHEDULER_CORS_ORIGINS` can allow specific development origins. The web app should use Express and never receive the shared key.

FastAPI's standard OpenAPI/Swagger routes are supplied by the framework defaults; they are not customized in this file.

## 11. Data handling, privacy, and safety boundaries

The scheduling request carries patient identifiers, names, and free-text case descriptions. For each request, case descriptions are included in the prompt sent through `ChatOpenAI` to the configured Groq-compatible provider. This file does not:

- de-identify or minimize names or clinical text;
- record consent or provider disclosure;
- encrypt request bodies at this application layer;
- persist a copy of the input or output in a database;
- authorize the underlying human user;
- verify that the caller may access each patient's case;
- add a dedicated rate limiter;
- define provider privacy or retention policy.

The API is therefore not safe to expose as a public or production clinical endpoint as currently written. Restrict network access and review provider privacy, credentials, data retention, authentication, authorization, logging, and clinical governance before any real patient information is submitted.

The system prompt is a safeguard instruction, not a medical-device validation layer. Model output may be incomplete, inconsistent with the prompt's suggested wait limits, or clinically wrong. `needs_human_review` does not enforce a separate approval step. The service must not autonomously confirm, cancel, or alter a real appointment.

## 12. Edge cases and implementation limitations

These observations follow from the current source; they are not recommendations silently applied to it.

### Request validation and slot-list behavior

- `freedate` can be empty. In that case, level-1 cases still receive `now`; other cases become waiting-list rows.
- Duplicate free-slot timestamps are not removed. Two different patients could be assigned duplicate slots if the input contains duplicates.
- Past free-slot timestamps are not rejected.
- The API does not validate that free slots are within a doctor's availability, have correct duration, avoid time off, or do not overlap appointments.
- It does not reject duplicate patient IDs, blank names, or whitespace-only case descriptions.
- It does not ensure every slot has a meaningful gap. The at-risk calculation uses only the first sorted interval as a single constant `gap` for every subsequent slot.
- If supplied slots are irregularly spaced, the first gap may not represent the next slot's actual interval.
- Multiple level-1 cases all receive the same appointment time (`now`); no capacity check exists for emergency cases.

### Triage and prioritization

- `max_safe_wait_hours` has no lower/upper bound or consistency validator.
- The triage model call is a single batch operation; one error can fail the whole schedule request.
- `score`/aging is computed but unused in assignment.
- At-risk selection prioritizes lower numeric urgency level before deadline, so an at-risk level-2 case can be selected before a level-3 case even if its deadline is later.
- For non-at-risk level 3–5 candidates, the one-level tolerance can permit an older lower-urgency case to be selected ahead of another case one level more urgent.
- No independent safety rule checks that listed `red_flags` actually exist in the source case, or that a red flag must result in the required urgency level.
- The prompt says red flags should never result in a level less urgent than 3, but the application code does not enforce that relationship.
- The output truncates some decision context: no explicit “model certainty” or max-safe-wait value is returned for staff to inspect.

### API operations

- The Groq key is required at import time, so without the key even `/health` is unavailable because the module cannot finish importing.
- Express authenticates to Python with a separate service key. User permissions and record access remain the responsibility of Express.
- The service has no durable state, retry queue, audit trail, idempotency key, or appointment booking transaction.
- The [offline tests](./scheduler_tests/test_scheduler.py) cover service authentication and sanitized provider failures.

## 13. Relationship to the existing Medora appointment workflows

The Python scheduler recommends slots. Medora's Express gateway controls access, selects eligible requests and authoritative slots, stores the recommendations, and books through the existing appointment transaction after clinical review and staff confirmation.

| Capability | `scheduler_api.py` | Existing Medora Backend |
|---|---|---|
| Input | Caller-supplied patients, case text, and free slots | Users, doctors, clinic locations, availability, appointments, proposals |
| Priority | LLM classifies case text into levels 1–5 | Express selects eligible requests and sends case text with pseudonymous labels when authorized |
| Slot validation | Sorts caller-provided datetimes only | Checks doctor availability, time off, live appointments/proposals, timezone, and conflicts |
| Persistence | None | PostgreSQL transactions and audit history |
| Booking | Returns a suggested schedule | Staff/patient workflows create requests, select proposals, and staff confirms/books |
| Identity/access | Shared service key | Session authentication, role checks, record-level care access |

The Backend also has an internal endpoint `/api/internal/agents/follow-up-scheduling` for **Agent 3**, but that workflow is different: it accepts a doctor's follow-up recommendation and proposed slots linked to an approved report, creates persisted `follow_ups`/`appointment_proposals`, and relies on separate patient selection and staff booking. It is not a caller of this `scheduler_api.py` service.

The Express scheduler client calls `/ready` and `/schedule`. Reception opens **Appointments → Pending Requests → AI Smart Scheduling** to generate proposals. The assigned doctor reviews them in **My Schedule → AI Scheduling Reviews**, and reception confirms eligible approved proposals from the original scheduling panel.

For the authoritative existing booking rules, see [`Backend/services/schedulingService.js`](./Backend/services/schedulingService.js), [`Backend/services/followUpService.js`](./Backend/services/followUpService.js), and [`Backend/services/agentService.js`](./Backend/services/agentService.js).

## 14. Running the standalone API

The source imports these direct libraries:

- `fastapi`
- `python-dotenv`
- `langchain-core`
- `langchain-openai`
- `langgraph`
- `pydantic`

From the repository root, create a separate Python environment if needed.

```powershell
python -m venv .venv-scheduler
./.venv-scheduler/Scripts/python.exe -m pip install -r scheduler_requirements.txt
```

For offline verification, use a separate terminal with dummy credentials. The tests replace inference with fixtures. Close that terminal before starting the live service because process settings take precedence over `.env.scheduler`.

```powershell
$env:GROQ_API_KEY = "scheduler-test-provider"
$env:SCHEDULER_API_KEY = "scheduler-test-service"
./.venv-scheduler/Scripts/python.exe -m pytest scheduler_tests -q
```

For local service startup, use these settings.

1. If `.env.scheduler` is missing, copy [the blank scheduler example](./.env.scheduler.example) to that filename. Put a valid `GROQ_API_KEY` there only. Keep it out of the web app and Express. The notebook also expects to run from the repository root.
2. Set `SCHEDULER_API_KEY` to a separate random secret in both `.env.scheduler` and `Backend/.env`. Preserve existing settings. Use [the Express example](./Backend/.env.example) for the loopback URL and disabled defaults.
3. Set `SCHEDULER_BASE_URL=http://127.0.0.1:8002` and `SCHEDULER_ENABLED=true` in `Backend/.env` for gateway readiness. This workstation also explicitly sets `SCHEDULER_ALLOW_REAL_PATIENTS=true` in that file. With both switches enabled, eligible booking reasons and symptom notes can be sent to Groq by AI scheduling and booking triage. Use the disposable database and fictional cases for demonstrations.
4. Restart Python after changing the provider key. Restart Python and Express after changing the shared key. Start the scheduler separately from OCR on port 8001 and RAG on port 8000.

```powershell
./.venv-scheduler/Scripts/python.exe -m uvicorn scheduler_api:app --host 127.0.0.1 --port 8002
```

`GET /health` checks liveness. `GET /ready` checks configuration without contacting Groq. Express supplies the shared key in `X-API-Key` for `GET /ready` and `POST /schedule`. Only the latter can submit cases to the provider. Keep the service on loopback.

## 15. Verification status

On 14 December 2026, the local Python service started on loopback port 8002. The public health check returned 200. Protected readiness accepted the rotated shared key and rejected the previous key with 401.

The deterministic suites passed 35 Python scheduler cases and 33 Express gateway cases. Separately, the live verifier passed all 20 checks against the isolated synthetic Medora database and Groq. It stored recommendations, refused confirmation before doctor review, booked the approved slot through reception, and refused duplicate, stale, and escalation confirmations. The live check exercises the software workflow with fictional cases. See the [Medora user testing guide](MEDORA_USER_TESTING_GUIDE.md) for the browser walkthrough.

## 16. Notebook relationship

[`Dates-agent.ipynb`](./Dates-agent.ipynb) contains an earlier interactive prototype with a similar urgency prompt, scoring calculation, and slot-assignment algorithm. The notebook runs the graph directly with in-memory sample records and uses Pandas for display. It does not define the FastAPI request/response models or expose `/schedule`.

The API should be treated as the HTTP wrapper/current implementation for this repository task. The notebook and API are not guaranteed to remain behaviorally identical; source code in `scheduler_api.py` is the reference for the API contract and response shape.

## 17. Repository security note

Commit `cc8ed2b` included a provider credential in the root `.env`. Treat it as exposed. The provider owner must revoke it and review usage. Removing the file from tracking leaves earlier copies in Git history. Coordinate history cleanup with repository maintainers.

The tracked scheduler example also contained a provider key and a shared service key. Both example values are now blank. Groq rejected that provider key, and the running scheduler rejected the previous shared key after rotation. Earlier Git revisions still contain the original values.

