[Backend task index](README.md)  /  Phase 2 · Consultations and reports

# T11 · Review, publish and withdraw the patient summary

Release only the exact doctor-approved patient summary and keep every version, approval, publication and withdrawal traceable.

| Planning field | Details |
| --- | --- |
| Status | Implemented and verified locally |
| Proposed responsibility | Backend + frontend |
| Inputs | [T10](10-agent-1.md) |
| Used by | [T29](29-integration-tests.md) |
| Guide coverage | B0 |

## Current behavior

The backend separates review, publication and withdrawal. Database triggers require an approved version of the same report. The release endpoint additionally checks the normalized Report 1 body, and the patient portal reads the published version rather than the latest draft.

## Scope and decisions

Only `report_1_patient_summary` may reach the patient reports portal. Reports 2 and 3 remain excluded. Service credentials cannot review, approve or publish.

### Exact-version release

The doctor screen sends the visible version ID to `POST /api/doctor/reports/:id/publish` as `{ "version_id": "<uuid>" }`. Publication and withdrawal require the assigned doctor or a doctor with an explicit, active care grant, along with the existing `reports.approve` permission. The server holds the report lock through the change, audit and notification. For a grant-based action it also locks the active grant through the transaction.

An older client may omit `version_id` only when exactly one version is approved and that version is also the newest. An ambiguous request returns 409 `report_version_required`. A draft or rejected version returns 409 `report_not_approved`, and a version from another report returns 404. An already published report returns 409 `status_unchanged` and creates no second alert.

### Patient delivery and withdrawal

The reports list and detail, medical-record feed and detail, dashboard, and visit and lab report links share the ownership, publication state, and approval checks. Each detail displays the content of the stored `publishedVersionId`. Report and notification reads use `Cache-Control: private, no-store` so refreshes and repeat requests apply current authorization.

`POST /api/doctor/reports/:id/withdraw` removes the report from these patient responses. Old direct links return 404. The visible `report_ready` alert belongs to the current release: withdrawal hides it, and a later publication creates a fresh alert while retaining the previous row and its read history. A response already open on a patient's screen cannot be recalled. Clinician search evidence and remote RAG handling remain with [Task 22](22-rag-evidence.md).

The lifecycle audit uses `report.reviewed`, `report.published`, and `report.withdrawn`. Publication and withdrawal record the version ID. The notification contains a generic availability message.

## Implementation checklist

- [x] Require meaningful approved content, enforce record access and preserve separate rejection and correction history.
- [x] Bind publication to the displayed version and restrict the older-client fallback.
- [x] Share the published-version checks across the patient report, dashboard, record, visit and lab surfaces.
- [x] Write publication and notification together. Withdraw patient visibility while preserving approved versions, notice rows and audit history.
- [x] Verify the doctor publish action, patient adapters and disposable release lifecycle.

## Acceptance checks

- [x] A draft, rejected version, empty placeholder and version belonging to another report are refused. An approved but unpublished summary is absent from patient reads.
- [x] Publishing version A exposes exactly A to its patient. Adding draft B does not change the visible body. Another patient cannot retrieve A.
- [x] Duplicate publish requests emit one notification. Withdrawal removes the summary from lists, direct reads and related links while retaining approval history.

## Completion evidence

Run `npm --prefix Backend run test:report-release` with the repository's disposable database flags. The synthetic fixture checks release A while a newer draft B exists, rejection and separate correction, narrow fallback, concurrent duplicate publication, cross-patient access, grant revocation, and withdrawal from patient surfaces. It checks the exact publication version IDs and the corresponding audit events.

| Fixture version | Verified result | Audit evidence |
| --- | --- | --- |
| A, version 1 | Approval alone leaves patient detail at 404. The publication race returns 200 and 409, creates one alert, and pins both patient detail APIs to A. | `report.reviewed`, then one `report.published` with A's ID |
| B, version 2 | The newer draft leaves A's body visible. After withdrawal, a request omitting the version ID returns 409. An explicit request for rejected B also returns 409. | `report.withdrawn` with A's ID and `report.reviewed` for B's rejection |
| C, version 3 | The separately authored correction is approved and published by a doctor with an active grant. Only C's alert is visible. After grant revocation the other doctor is refused, and the assigned doctor's withdrawal restores 404, including a conditional request using A's ETag. | `report.reviewed`, `report.published`, and `report.withdrawn` linked to C |

Verification passed with 238 offline backend tests, 10 frontend adapter tests, and 46 tests across five disposable PostgreSQL suites. The optional live Colab report test was skipped. TypeScript passed. A headless browser loaded the actual doctor review panel against synthetic API responses at all seven widths in both themes. The publish action sent the displayed version ID, the published state survived reload, and the enabled button's minimum contrast was 4.75:1. The disposable PostgreSQL cluster and temporary dev server were stopped.

Migration 011's existing lab-order provenance trigger reads a field that `test_orders` lacks. The disposable suite suspends that trigger only while inserting one synthetic lab order, then restores it before calling any API. The release test verifies link behavior and does not verify lab-order creation. No migration source changes are needed for the release workflow.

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
