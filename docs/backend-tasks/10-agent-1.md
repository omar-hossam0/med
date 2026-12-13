[Backend task index](README.md)  /  Phase 2 · Consultations and reports

# T10 · Generate report drafts from an approved transcript

Generate reviewable drafts from a specific approved transcript. Show which versions succeeded and which still need work.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + AI |
| Inputs | [T07](07-agent-dispatch.md), [T09](09-report-contracts.md) |
| Used by | [T11](11-report-release.md), [T24](24-agent-2.md), [T25](25-agent-3.md) |
| Guide coverage | B0 |

## Current behavior

`POST /api/internal/agents/reports` accepts caller output. `createReportScaffolding` currently fills missing types with `generated: false` and empty sections while the execution can show success. A conflict on the consultation and type skips the existing report entirely.

## Scope and decisions

Require `consultation_id`, `source_transcript_version_id` and an idempotency identity. Accept only expected `reports` keys. A full three-draft acceptance test depends on an approved Report 3 specification. Report 1 and 2 work can proceed separately.

## Implementation checklist

- [ ] Trigger the [T07](07-agent-dispatch.md) dispatch path after an authorized approval. Resolve the transcript, consultation and patient server-side. Require the precise approved version and applicable active consent. Never select an arbitrary latest draft.
- [ ] Send the approved input to the worker with a schema version and generation intent. Validate each returned type against [T09](09-report-contracts.md). Preserve source links and identify missing or malformed output explicitly.
- [ ] Retain the three report identities required by the workflow. Follow [T26](26-report-3-decision.md) for the unresolved third type. Do not fabricate a clinical third report or count a reserved slot as a successful three-report run.
- [ ] Persist each permitted initial draft and its first version with the source transcript version, execution ID and hash. For deliberate regeneration, lock the report and append a new unapproved version. A duplicate delivery changes nothing.
- [ ] Update the workflow snapshot to describe real job status. Separate waiting, failed, incomplete and ready states. Align UI copy with observed status. Provide controlled retry after a recoverable failure.

## Acceptance checks

- [ ] An unapproved version yields `409 transcript_not_approved`. A version from another consultation is refused before worker dispatch.
- [ ] A valid result creates one linked version per approved type. Missing content is visibly incomplete and cannot be approved as an empty draft.
- [ ] Concurrent duplicate callbacks do not duplicate reports. Approved older versions and publications survive deliberate regeneration. The AI cannot set a review decision.

## Completion evidence

Demonstrate an approved manual transcript through real worker output and a replay using synthetic content. Record limitations per report type. Keep partial delivery distinct from full acceptance.

## Repository starting points

- `Backend/services/agentService.js`
- `Backend/services/clinicalReviewService.js`
- `Backend/services/consultationWorkflowService.js`
- `Backend/routes/internalAgentRoutes.js`
- `database/migrations/009_agent_reports.sql`
- `Backend/tests/clinical.test.js`
- `src/components/doctor/consultation/ReportsStep.tsx`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
