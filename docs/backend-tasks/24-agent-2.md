[Backend task index](README.md)  /  Phase 5 · Clinical evidence and follow-up

# T24 · Propose and apply auditable record changes

Generate structured proposals from approved Report 2 and require a separate doctor decision before any longitudinal fact changes.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + AI |
| Inputs | [T10](10-agent-1.md) |
| Used by | [T29](29-integration-tests.md) |
| Guide coverage | B0 D3 |

## Current behavior

`profileOrganization` accepts proposals from a service. `medicalRecordService` supports review, application, manual entries and superseding corrections. The prescription view groups medication rows. Production of trustworthy proposals is still missing.

## Scope and decisions

Use `POST /api/internal/agents/profile-organization` for accepted worker results, then existing doctor proposal review and apply routes. Consent and doctor approval remain authoritative. Document-to-medication extraction is deferred.

## Implementation checklist

- [ ] Dispatch only for an approved `report_2_structured_profile` version. Bind patient, consultation, exact report version and execution to each proposal. Restrict model output to the supported target entities and field allowlists.
- [ ] Validate proposed create, update, correction, resolution or discontinuation against the target entity. Distinguish a new fact, a duplicate and a contradiction. Preserve uncertainty and conflict evidence for the reviewer. Avoid guessing absent values.
- [ ] Require a same-patient current target for changes, verify any referenced order before accepting a result and retain the existing refusal for unsupported order corrections. Keep demographic profile updates outside this workflow.
- [ ] Review and apply in separate authorized actions. At application lock and recheck the proposal and affected record. On concurrent conflict, require renewed review. Insert the new fact with provenance and link superseded history transactionally.
- [ ] Verify current chart and prescription projections show the correct active facts. Retain manual doctor entries and separate test orders from measured results. Do not create facts automatically from uploaded prescriptions.

## Acceptance checks

- [ ] Rejected, draft, wrong-type or cross-patient report sources cannot create proposals. Replaying a successful job cannot duplicate a proposal set.
- [ ] Approval alone writes no medical fact. Applying twice or racing two corrections yields one current fact with a traceable prior record.
- [ ] A request for a test creates no result. An unrelated order cannot be linked. A prescription upload leaves medication rows unchanged.

## Completion evidence

Provide a synthetic trace from report version to proposal, reviewer, application and resulting fact. If a conflict appears, keep prior information available and route the proposal for review.

## Repository starting points

- `Backend/services/agentService.js`
- `Backend/services/medicalRecordService.js`
- `Backend/services/clinicalReviewService.js`
- `Backend/services/patientClinicalService.js`
- `database/migrations/009_agent_reports.sql`
- `database/migrations/011_medical_records.sql`
- `src/components/doctor/consultation/RecordUpdatesStep.tsx`
- `Backend/tests/clinical.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
