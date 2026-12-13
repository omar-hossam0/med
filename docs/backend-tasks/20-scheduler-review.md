[Backend task index](README.md)  /  Phase 4 · AI scheduling

# T20 · Verify clinician review and conflict-safe confirmation

Demonstrate that a real scheduling run produces correctly scoped recommendations and only a reviewed, still-valid proposal can change an appointment.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + AI + frontend |
| Inputs | [T06](06-appointment-queue.md), [T18](18-flexible-requests.md) |
| Used by | [T29](29-integration-tests.md) |
| Guide coverage | B3 D4 |

## Current behavior

Python assigns suggested slots without persistence. Express stores runs and results in migration 023. Every result begins pending review. Waiting-list and emergency rows carry no bookable time. Confirmation uses the original appointment version and a fresh slot check.

## Scope and decisions

Use the existing staff run and confirmation routes and doctor reviews. Keep this workflow separate from Agent 3’s appointment proposals. No result may reserve or confirm a time by model output alone.

## Implementation checklist

- [ ] Verify receptionist eligibility and run creation for one doctor, consultation type, optional clinic and date window. Generate unique future slots using the clinic timezone and existing availability rules. Return an honest empty result when appropriate.
- [ ] Validate exactly one result per opaque request and unique ranks. Reject unknown, duplicate, missing or unoffered assignments. Preserve each status code including moved-up, overdue, waiting-list and emergency outcomes. Store the source appointment version.
- [ ] Separate staff operational fields from clinician-only reasoning. Ensure only the assigned doctor with current care access can read and decide reviews. Guard concurrent review decisions with an atomic pending-state check.
- [ ] Require an approved active unexpired result with a real slot. Recheck appointment version, current status, schedule, location and conflicts in a transaction. Complete both appointment transitions, consultation creation, result linkage, audit and notification together.
- [ ] Refresh run and review panels after decisions. Test stale results, expiry, rejected suggestions, manual changes and duplicate confirmations. Verify expiry records actually persist when a request ends in a conflict.

## Acceptance checks

- [ ] Two reviewers racing on the same result cannot both finalize it. A different doctor cannot read the row. Staff payloads omit case narrative, AI reasoning and red flags.
- [ ] A valid approved suggestion confirms exactly one appointment and consultation. Two confirmations or a concurrent manual booking leave one winner and no duplicate notification.
- [ ] Waiting-list, emergency, expired, changed, rejected and already booked outcomes cannot be confirmed. Failed provider calls leave existing appointments unchanged.

## Completion evidence

Deliver an isolated synthetic walkthrough from eligible request to review and staff confirmation, including a stale-version case. Distinguish gateway stubs, local Python and provider-run results.

## Repository starting points

- `Backend/services/aiSchedulingService.js`
- `Backend/integrations/schedulerClient.js`
- `Backend/routes/staffRoutes.js`
- `Backend/routes/doctorRoutes.js`
- `database/migrations/023_ai_scheduling.sql`
- `scheduler_api.py`
- `src/components/receptionist/appointments/AiSchedulingPanel.tsx`
- `src/components/doctor/schedule/SchedulingReviewPanel.tsx`
- `Backend/tests/aiScheduling.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
