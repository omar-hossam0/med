[Backend task index](README.md)  /  Phase 5 · Clinical evidence and follow-up

# T26 · Define the boundary for the third report

Resolve the product and clinical questions about Report 3 without assigning it an unsupported meaning or recipient.

| Planning field | Details |
| --- | --- |
| Status | Planned · Decision |
| Proposed responsibility | Product + clinical reviewers + backend |
| Inputs | No task prerequisite |
| Used by | [T30](30-release-runbook.md) |
| Guide coverage | B0 |

## Current behavior

The database and application reserve `report_3_medical_report`. The workspace disables its review action and the publication rules restrict the patient portal to Report 1. The six documents do not establish an approved purpose, audience or destination.

## Scope and decisions

This is a decision task. Its completion evidence is an approved specification or an explicit documented deferral. Deferral cannot count as successful generation of all three substantive reports. Work on Reports 1 and 2 continues.

## Implementation checklist

- [ ] Prepare a decision record describing the existing reserved type, disabled UI and publication restriction. Distinguish the database identity from a decision about the report’s final storage or use.
- [ ] Request a named product and clinical decision owner. Capture the purpose, permitted source inputs, mandatory content, intended reader, approval rights and whether any disclosure is intended.
- [ ] Record the authorization, consent, retention, revision, withdrawal, export and indexing rules. Decide whether creation is mandatory for each consultation and how incomplete generation affects overall status.
- [ ] Until approval, preserve any existing history and keep Report 3 unavailable for publication, indexing, follow-up generation or downstream disclosure by default. Never generate fictional sections to satisfy a numeric target.
- [ ] Once a specification is approved, create a separately reviewed implementation change covering the worker schema, clinician workflow, database implications and tests. Reconcile the three-report acceptance criterion with [T10](10-agent-1.md).

## Acceptance checks

- [ ] Patient reports and the medical-record feed never return Report 3. Existing publication guards reject it. No new AI or admin route grants disclosure.
- [ ] The decision record identifies owner, date, scope and unresolved items. Any deferred release clearly states which behavior is unavailable.
- [ ] An approved specification maps to concrete access and lifecycle tests before its implementation begins.

## Completion evidence

Retain the signed-off decision or scope exception with the release notes. Pending approval, preserve the restriction and report the open dependency. Do not change a migration to implement a guess.

## Repository starting points

- `AGENTS.md`
- `WORKFLOW_CURRENT_AND_TARGET.md`
- `Backend/services/clinicalReviewService.js`
- `Backend/services/agentService.js`
- `database/migrations/009_agent_reports.sql`
- `src/components/doctor/consultation/ReportsStep.tsx`
- `Backend/tests/clinical.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
