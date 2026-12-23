# UX Task 01 — Persistent AI scheduling and appointment confirmation

| Planning field | Details |
| --- | --- |
| Status | Implemented and verified locally, 2026-12-22 |
| Priority | Critical, first implementation task |
| Owners | Backend + frontend + scheduling integration |
| Dependencies | Existing scheduling, access and appointment queue services |
| Consumers | [Task 02](02-receptionist-workspace.md), [Task 03](03-patient-appointment-tracking.md), [Task 07](07-end-to-end-verification.md) |
| Baseline | Repository commit `67f79c5`, Omar's Doctor UX report and the reported live reception failure |

## 1. Objective and reproduced design gap

A patient submits a flexible appointment request; reception generates a recommendation, the assigned doctor reviews it and reception confirms the approved slot. Every authorized participant must be able to return later, including after a reload, sign-out, shift change or service restart. A completed AI run and a clinical decision are durable records.

Source inspection confirms the current recovery gap. `AiSchedulingPanel.tsx` stores `run` and `rows` in component state, clears them when generating or changing context, and can refresh only a known run ID. `GET /api/staff/ai-scheduling/runs/:id` exists. There is no staff run-list endpoint. `appointment_scheduling_runs` and `appointment_scheduling_results` already persist generated recommendations and review decisions. Generating again currently selects requested appointments with no time and does not exclude requests already covered by an active recommendation. The generic reception action also offers Confirm Appointment for an unscheduled request. Confirmation then fails because no slot exists.

The existing confirmation transaction verifies clinical approval, current appointment version, proposal state, expiry and slot availability, creates the consultation and emits a patient notification. Retain that path. The current `canConfirm` serializer does not account for every confirmation guard (including expiry, source version and current appointment state). Doctor decisions also need to reject expired or stale proposals. The current expiry update within a transaction that subsequently throws can roll back, so expiry must have an accurate effective state on reads and durable lifecycle reconciliation.

## 2. User journey and status contract

| Stage | Doctor interface | Reception interface | Patient-facing progress (Task 03) |
| --- | --- | --- | --- |
| Flexible request saved | No recommendation yet | Generate proposal / schedule manually | Request received |
| Generation outstanding | Pending generation if relevant | Generating; return later | Scheduling in progress |
| Active recommendation pending review | Review, open assigned case | Awaiting doctor review | Awaiting review |
| Approved, current and bookable | Decision recorded | Ready to Confirm | Final confirmation pending |
| Rejected | Review history | Needs alternative / new review | Scheduling in progress |
| No slot / escalation | Clinical review and escalation instructions | Needs attention / manual coordination | Scheduling assistance needed |
| Expired, superseded or invalidated | History and reason | Generate replacement or manual scheduling | Scheduling in progress |
| Confirmed | Assigned schedule | View appointment, check in when permitted | Booked date and time |

Keep `appointments.status`, `review_status`, `proposal_status` and `status_code` distinct. An approved AI proposal is eligible for confirmation only while it belongs to the same current request, contains a valid slot and has not expired. The proposal lifetime is currently 24 hours. Do not extend it on reopening or assume that approval reserves a slot. Doctor review remains mandatory for AI recommendations. Manual booking follows the existing staff booking policy.

## 3. Backend changes

### 3.1 Discover and recover saved work

- Add authorized `GET /api/staff/ai-scheduling/runs` with validated pagination and filters for doctor, consultation type, date window, run status and actionable work. Return deterministic ordering, counts, stable run identifiers and the operational metadata required to resume. Keep the existing `GET .../runs/:id` route.
- Add an operational proposal list or equivalent paginated projection for filters `awaiting_review`, `ready_to_confirm`, `needs_attention`, `confirmed`, `history`; support an appointment-ID filter so pending request details resolve their existing proposal. Proposed endpoint `GET /api/staff/ai-scheduling/proposals`. Define query and response types with frontend before editing. Existing staff dashboard permissions and facility scope apply, including authorized shift handover. Never authorize by a run UUID alone.
- Return only operational fields: proposal/run/appointment IDs, patient display name, assigned doctor, requested and proposed interval, clinic timezone, effective review/proposal state, expiry, action eligibility and stable reason codes. Keep case descriptions, AI reasoning, risk flags and clinical review notes within authorized clinician views. Return `Cache-Control: private, no-store` for sensitive reads.
- Provide status counts from the same predicates as list rows; a run containing mixed states must appear in the relevant filtered views without counting its appointments twice.

### 3.2 Make generation and transitions recoverable

- Inspect `createRun`, `fetchEligible`, and indexes in migration 022. Use an existing durable run before calling the provider where possible, recording `pending`, completion or failure. Preserve the existing POST response for callers that expect completed results; if generation becomes asynchronous, agree the additive pending response/polling contract and implement recovery with a bounded timeout or worker lease. Interrupted runs must be visible and safely recoverable rather than pending indefinitely.
- Prevent concurrent regeneration of a still-current active recommendation. Coordinate reservations/claims for eligible requests under database locks, revalidate eligibility and source versions before committing results, and maintain a single actionable recommendation per appointment and source version. Avoid holding long PostgreSQL transactions while waiting for the external provider. Explicit replacement must invalidate or supersede the prior proposal and require a new review; preserve history. Keep approved, active proposals out of automatic re-generation.
- On every read and review/confirmation mutation, evaluate run completion, expiry, current appointment status/version, assigned doctor, slot data and proposal state. Return meaningful states even if cleanup has not yet run. Persist expiration/invalidation with a transaction that commits; refuse expired or stale approvals/confirmations. Reconcile older duplicate proposals deterministically with an agreed policy, retaining all review/audit history.
- Reuse `confirmProposal`, `lockAppointment`, `assertSlotFree`, transition and consultation helpers. On slot conflicts or a changed version show recovery actions; no silent booking of a different slot. Concurrent confirmation must create exactly one appointment transition, consultation, audit event and patient notice. A lost confirmation response should resolve to the saved booked state on reload.
- Retain provider validation and explicit no-slot/escalation outcomes. No fake proposal on error. Manual scheduling must remain usable when AI is disabled, rate-limited or unavailable.

### 3.3 Handoff notifications and audit

Use `notificationService` / existing scheduling notification writer to issue one doctor notice for new reviewable proposals, and one operational reception notice after each review decision. Choose affected active authorized reception recipients with the owner (shared queue works even if original requester is unavailable). Persist decisions, notifications and audit evidence atomically where possible. Use stable entity IDs and generic text; no clinical narratives in reception notices. Link to exact proposal/run or filtered queue. Existing patient booking notification remains authoritative. Duplicate decisions and retries must not duplicate notices.

## 4. Frontend changes

- In `/receptionist/appointments`, introduce an AI Scheduling Requests section or URL-backed tab (`tab=ai-scheduling` proposed). Integrate with the current Pending Requests row action and AI Smart Scheduling panel. Keep the generator for new work and list saved proposals independently of the generator state.
- Show status chips, expiry, filters, counts, doctor, patient identity, requested time, proposed time and the correct actions. A deep link with a proposal/run ID must load from the server on mount and after refresh. No browser-storage clinical payload; a route identifier is a navigation hint only. Restore filters where convenient and handle missing/deleted IDs gracefully.
- Reception row details: choose/manual schedule for a flexible request with no proposal; view existing proposal; show approval-dependent confirmation only when eligible. Provide a versioned confirmation dialog with patient, doctor, exact local date/time and status. After a conflict refresh the row and offer the appropriate next action. Keep last good list during background refresh.
- Doctor: extend `SchedulingReviewPanel.tsx` with durable pending and history filters, expiration and stale markers, refresh/polling, contextual notification link and actionable review counts in the dashboard (Task 04 can incorporate those counts). Preserve clinical review evidence and role restrictions. A rejected/expired decision shows its next action rather than leaving a dead end.
- Use visible-only bounded polling via `useVisibleInterval`, refresh on focus or post-mutation, stop overlapping requests and ignore stale results when filters change. Display loading, empty, degraded and retry states. Polling is a convenience; the database is the authority.

## 5. Data and migration plan

Reuse migration 022 tables, current indexes and existing `notifications`. No schema change is presumed for listing and recovery of completed runs. If a unique actionable-proposal constraint, idempotency/lease field, notification correlation or stronger query index is needed, document the invariant, inspect existing duplicates using read-only queries, propose the next numbered migration and obtain approval before creating/applying it. Preserve booked/approved history and applied migration checksums. Do not reset or replay the database.

## 6. Implementation sequence

1. Reproduce the lost-reference path with a fictional flexible request; capture API and UI behavior and read-only database evidence.
2. Define lifecycle/recovery and DTOs, including no-slot reason codes and historical-run behavior. Resolve the owner decisions below.
3. Implement and test staff list/detail recovery, effective status and approval gates. Add claim/reconciliation and duplicate protections for generation.
4. Add transactional notifications and navigation links with audience-specific payloads.
5. Connect the saved-work queue and pending row actions; connect the doctor review list and automatic refresh.
6. Exercise the full three-role journey using separate sessions. Verify each reload, retry, race and day-boundary case; document results and API contracts for Tasks 02 and 03.

## 7. Acceptance and regression checks

| ID | Scenario | Expected result |
| --- | --- | --- |
| S01 | Generate, leave page before review, return after reload/sign-out | Same proposal and run IDs, pending review, no additional AI generation |
| S02 | Doctor approves while reception is away | Ready to Confirm appears for authorized staff after return; same proposal ID |
| S03 | Another authorized staff member resumes work | Existing approved proposal appears; exact slot can be confirmed |
| S04 | Close browser during generation or lose response | Durable pending/completed/failed work recoverable; retry does not duplicate active proposal |
| S05 | Two simultaneous generate/confirm calls | One actionable proposal per request version; one confirmed booking and patient notice |
| S06 | Doctor rejects, no slot available, or escalation returned | Explicit needs-attention state with appropriate alternative; no invalid Confirm |
| S07 | Expiry, request reschedule/cancel, or newly occupied slot | No approval/confirmation of obsolete proposal; durable reason and recovery |
| S08 | Patient selected explicit slot | Normal confirmation works and request is excluded from AI generation |
| S09 | Unauthorized role, unrelated doctor or guessed IDs | Denied server-side; staff payload excludes clinical assessment |
| S10 | AI service timeout/offline | Existing saved proposals still browseable; generation failure visible; manual booking works |
| S11 | Confirm then refresh patient/doctor/reception views | Same confirmed slot and consultation appear; history and audit link the exact proposal |
| S12 | Clinic-local time, pagination and theme/keyboard/mobile | Correct date/time, accurate counts, accessible responsive controls, no overflow |

Extend `Backend/tests/aiScheduling.test.js`, `scheduling.test.js`, `appointmentQueue.test.js` and `reception.test.js` as appropriate and add a targeted three-role Playwright journey. Run `npm --prefix Backend run test:ai-scheduling`, `test:reception`, relevant offline tests, TypeScript/lint, and browser regression. Use a separately authorized disposable PostgreSQL database and synthetic test records with `MEDORA_RUN_DB_TESTS=1` and `MEDORA_TEST_DB_NAME` matching the guard; confirm current target before mutations. Live provider run with approved synthetic input is an additional demonstration check. Record skipped external failures explicitly. Follow [Task 07](07-end-to-end-verification.md) for shared verification.

## 8. Owner decisions confirmed

- Notify the original requesting receptionist when the doctor decides, and show the decision to other authorized receptionists through the shared queue. New reviewable recommendations notify the assigned doctor.
- Reuse valid active proposals, require explicit replacement and fresh review, and preserve all history. The effective projection prioritizes existing approved proposals over pending or rejected duplicates and orders ties by newest creation time and ID. Old duplicates remain historical, reconciled on relevant scheduling mutations.
- Keep generation synchronous with durable recovery. A pending run is recorded before the provider call, with a six-minute recovery deadline (longer than the maximum provider-client timeout). A later call recovers an abandoned run as failed and late output cannot commit to the abandoned run. No separate worker or migration needed for this initial implementation.
- Test authorization granted for a disposable local database with synthetic fixtures and cleanup after the tests.

## 9. Starting files and handoff

- `Backend/services/aiSchedulingService.js`, `schedulingService.js`, `staffSchedulingService.js`, `notificationService.js`, `Backend/controllers/aiSchedulingController.js`, `Backend/routes/staffRoutes.js`, `doctorRoutes.js`, `Backend/integrations/schedulerClient.js`.
- `database/migrations/022_ai_scheduling.sql`, `007_scheduling_core.sql`, `020_reception_operations.sql`.
- `src/components/receptionist/appointments/{AiSchedulingPanel,AppointmentsModule,DetailsView}.tsx`, `src/lib/api/staff.ts`, `src/components/doctor/schedule/SchedulingReviewPanel.tsx`, `src/lib/api/doctor.ts`.
- Related specifications: [backend scheduling review](../backend-tasks/20-scheduler-review.md), [appointment queue](../backend-tasks/06-appointment-queue.md), [Omar's report](../MEDORA_DOCTOR_DASHBOARD_UX_ENHANCEMENT_REPORT.md). Deliver implemented endpoint contracts, tested screenshots, migration status and actual verification results to subsequent task owners.

## 10. Implemented contract and verification handoff

### API changes

| Method and path | Contract |
| --- | --- |
| `GET /api/staff/ai-scheduling/runs` | `doctor_id`, `consultation_type`, `from`, `to`, `status`, `queue_status`, `limit`, `offset`. Returns `{ runs, pagination }`; pending/failed/completed history can be reopened. |
| `GET /api/staff/ai-scheduling/proposals` | `doctor_id`, `appointment_id`, `run_id`, `proposal_id`, `consultation_type`, `from`, `to`, `status`, `limit`, `offset`. Returns `{ proposals, counts, pagination }` and the stable queue statuses specified above. Pagination limits 1–100, default 25. |
| `GET /api/staff/ai-scheduling/runs/:id` | Existing run/detail endpoint; now includes effective status, doctor identity/name, timezone, expiry and result metadata. |
| `POST /api/staff/ai-scheduling/runs` | Existing request and completed-run response. Optional `replace_proposal_id` targets a specific replaceable current request. A concurrent generation for the same doctor returns the persisted pending run, and a completed empty run reports no new eligible work. |
| `POST /api/doctor/ai-scheduling/reviews/:id/decision` | Existing doctor decision path, now excludes inactive/expired/stale/superseded proposals and notifies original authorized receptionist on successful decision. |
| `POST /api/staff/ai-scheduling/proposals/:id/confirm` | Existing versioned transaction. Rechecks the exact appointment and slot. A new slot conflict invalidates the recommendation, enabling permitted replacement rather than changing the appointment silently. |

Operational proposal reads include `runId`, `appointmentId`, `doctorId`, `doctorName`, `patientName`, proposed interval, `appointmentVersion`, `appointmentStatus`, `timezone`, `expiresAt`, `proposalStatus`, `reviewStatus`, `queueStatus`, `actionReasonCode`, `canReview`, `canConfirm`, `canReplace`, `bookedAppointmentId`, and existing operational scheduling fields. Doctor reads add clinical assessment and review provenance. The staff route stays gated by authentication, reception/staff role and `appointments.manage`. Assigned-doctor review checks current care access; scheduling reads use private/no-store headers.

### Frontend handoff

The new route is `/receptionist/appointments?tab=ai-scheduling` with optional `proposal`, `appointment`, or `run` query identifier. The ordinary appointments workspace links to it and unscheduled flexible requests show **View AI Proposal**, with **Schedule manually** on appointment details. The queue lists saved work, includes status and doctor filters, paginated runs/proposals, bounded visible refresh, explicit replacement, and versioned confirmation. The doctor notification opens `/doctor/appointments?review=<proposalId>`. Reception decision notification opens the exact saved proposal. Patient receives the ordinary booking confirmation notification. Patient intermediate-progress projection remains Task 03. The guide's Section 3.4 has been updated accordingly. The 360px patient and reception account-menu overflow was corrected using the existing compact mobile account menu options; desktop appearance is preserved.

### Actual verification (isolated synthetic database)

- Canonical migration runner built a disposable database through 030, applying all 29 present numbered migrations with matching checksums. No new SQL migration was necessary. Development preflight and final read showed migration 030, seven scheduling runs and 12 proposals. The two preexisting duplicate active groups in development are visible through the consistent projection and are eligible for reconciliation on relevant future scheduling mutations. No development record was modified in the tests.
- `npm --prefix Backend run test:offline` — 238/238 passed. Updated the offline review SQL mock to reflect the new scoped projection, retaining its original ownership and denied-care assertions.
- `npm --prefix Backend run test:ai-scheduling` — 33/33 passed, including new list route authorization assertions.
- `npm --prefix Backend run test:reception` — 35/35 passed. Appointment queue, scheduling and new persistent-scheduling DB suites — 19/19 passed together; the extended standalone `npm --prefix Backend run test:persistent-scheduling` also passed, including cancelled requests and fixed-slot booking. Its test uses a disposable database with deterministic provider output and retains synthetic fixtures until that database is removed.
- `npx tsc --noEmit` and `npx next lint --dir src` — passed. The missing Playwright dependency from the checked-in package manifest was installed locally to run browser verification. No package dependency/lock change was needed (only a new test command was added).
- `node scripts/verify-persistent-scheduling.cjs` — real patient request endpoint in a patient browser session, reception generates via UI, original reception closes session, doctor opens their notification and approves, a separate receptionist session reloads and confirms, patient opens resulting appointment. One provider generation throughout this fixture journey. Tested keyboard filter open/Escape, seven widths in both themes on reception saved queue, doctor schedule/review, patient appointment and scheduling generator (56 viewport/theme checks, no page horizontal overflow). Browser used Edge with real isolated Express/Next and a deterministic scheduler stub. Screenshots and measurement JSON are in `.test-artifacts/ux-scheduling-browser/` (ignored).
- Live scheduler service test on a separate temporary port, using existing approved provider configuration and a single fictional routine-follow-up request — completed with a real proposal for 2026-12-25 at 07:00 UTC (09:00 Cairo), doctor approval HTTP 200 and staff confirmation HTTP 200. No real patient payload was sent during the new tests.
- Final browser rerun after improving primary-action contrast passed all 56 viewport/theme checks again, plus ten contrast measurements across both themes. Generate Schedule, Approve recommendation, Confirm proposal, confirmation dialog action and the proposal status filter each met the 4.5:1 threshold (measured range 4.75:1–17.85:1). The controls reuse existing semantic theme tokens. Measurement evidence is in `.test-artifacts/ux-scheduling-browser/contrast.json`.
- Disposable databases `medora_test_uxsched_dd9c151c` and `medora_test_uxsched_final_62a7` removed after verification. Idle pgAdmin connections to the disposable databases were closed to allow removal. Test servers and temporary scheduler stopped. Normal Medora service ports remained closed as previously requested.

The scoped recovery and integration criteria were exercised. Full all-module browser regression, deployment/Docker runtime, comprehensive quantitative contrast audit and broader performance/load testing are part of the later [Task 07](07-end-to-end-verification.md). Screenshots were visually checked in both themes; the viewport sweep measures overflow and the targeted contrast measurements cover the controls listed above. Other individual control states have not received a quantitative contrast audit. Patient intermediate tracker and expanded receptionist dashboard remain their respective follow-up task scopes.
