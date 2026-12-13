[Backend task index](README.md)  /  Phase 2 · Consultations and reports

# T11 · Review, publish and withdraw the patient summary

Release only the exact doctor-approved patient summary and keep every version, approval, publication and withdrawal traceable.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + frontend |
| Inputs | [T10](10-agent-1.md) |
| Used by | [T29](29-integration-tests.md) |
| Guide coverage | B0 |

## Current behavior

The backend already separates review, publication and withdrawal. Triggers check the published version belongs to Report 1 and has approval. Existing clinical tests can pass with empty scaffolding and do not prove body visibility.

## Scope and decisions

Only `report_1_patient_summary` may reach the patient reports portal. Reports 2 and 3 remain excluded. Service credentials cannot review, approve or publish.

## Implementation checklist

- [ ] Validate meaningful content before review and again before publication. Use doctor role, existing review permission, record access and parent-version checks. Support rejection with an auditable decision and a separately authored correction.
- [ ] Bind the publish action to the reviewed version ID. Define safe behavior for older clients omitting it, especially when a newer draft exists. Prevent duplicate publication and competing decisions under the same lock.
- [ ] Check `/api/patient/reports`, its detail route, medical-record feed and related visit links for consistent ownership, publication and approval filters. Return the published body even if a newer unapproved draft exists.
- [ ] Write the publication event and generic notification together. On withdrawal remove portal access and handle cached links and search evidence according to the agreed disclosure policy. Keep historical versions and decisions.
- [ ] Verify delivery through the real doctor and patient adapters, including state after refresh and a rejected or withdrawn summary.

## Acceptance checks

- [ ] A draft, rejected version, empty placeholder and version belonging to another report are refused. An approved but unpublished summary is absent from every patient read.
- [ ] Publishing version A exposes exactly A to its patient. Adding draft B does not change the visible body. Another patient cannot retrieve A.
- [ ] Duplicate publish requests emit one notification. Withdrawal removes the summary from lists, direct reads and visit links without deleting its approval history.

## Completion evidence

Attach a synthetic report lifecycle with version identifiers, response outcomes and audit event names. Use explicit withdrawal for a release error. Never erase clinical history.

## Repository starting points

- `Backend/services/clinicalReviewService.js`
- `Backend/services/patientClinicalService.js`
- `Backend/routes/doctorRoutes.js`
- `Backend/routes/patientRoutes.js`
- `Backend/services/notificationService.js`
- `database/migrations/009_agent_reports.sql`
- `Backend/tests/clinical.test.js`
- `src/components/doctor/consultation/ReportReviewPanel.tsx`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
