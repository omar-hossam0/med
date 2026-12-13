[Backend task index](README.md)  /  Phase 6 · Release preparation

# T29 · Prove end-to-end workflows with synthetic fixtures

Replace historical pass counts with reproducible evidence for every workflow in the chosen release.

| Planning field | Details |
| --- | --- |
| Status | Planned · Verify |
| Proposed responsibility | Backend + QA + frontend + AI |
| Inputs | [T04](04-identity-sessions.md), [T05](05-database-safety.md), [T06](06-appointment-queue.md), [T08](08-recording-transcription.md), [T11](11-report-release.md), [T12](12-original-files.md), [T13](13-document-feeds.md), [T14](14-upload-contract.md), [T15](15-ocr-consent.md), [T16](16-ocr-recovery.md), [T19](19-booking-triage.md), [T20](20-scheduler-review.md), [T22](22-rag-evidence.md), [T23](23-reference-library.md), [T24](24-agent-2.md), [T25](25-agent-3.md), [T27](27-operations.md) |
| Used by | [T30](30-release-runbook.md) |
| Guide coverage | Verification |

## Current behavior

The earlier handover verified 132 offline backend checks, 24 OCR tests and TypeScript. AI scheduling passed 32/33 by default and 33/33 with isolated configuration. Several database and provider paths were never rerun. The package’s `test:all` omits some separate suites.

## Scope and decisions

Inputs listed above are for final sign-off. Test design and partial runs can begin earlier. Include optional tasks only when adopted. A disabled feature or skipped database suite cannot be counted as a passing integration.

## Implementation checklist

- [ ] Begin fixture and contract design during earlier tasks. Build a repeatable inventory for Node unit, route, database, schema, Python and browser checks. Record runtime versions and distinguish passed, failed, skipped, blocked and unavailable.
- [ ] Use two synthetic patients, assigned and unrelated doctors, staff with different permissions, an admin and a service identity. Keep database, file store, search collection, provider stubs and test mail isolated. Check the approved database target before any writing suite.
- [ ] Exercise a timed appointment through confirmation, queue, consent, transcript revision, approval, agent processing, publication, patient read and withdrawal. Prove Report 2 proposal review and application, then a distinct follow-up selection and booking.
- [ ] Exercise flexible scheduling, urgent feedback, outage fallback, conflicting slots and duplicate callbacks. Upload and recover a synthetic document, check patient and doctor visibility, original bytes, consent, indexing, citation and deletion. Test reference ingestion separately.
- [ ] Run independent clients concurrently for stale versions and repeated operations. Compare API output with expected persisted states and audit events. Run TypeScript and coordinated browser checks for affected screens, including both themes and required widths.

## Acceptance checks

- [ ] Every in-scope patient, doctor, staff, admin and service path has a successful case and an authorization denial. Failures leave no unintended booking, disclosure or clinical change.
- [ ] The suite is repeatable on the same isolated fixture plan. No test reads an application credential or sends clinical data externally. Stubbed and approved live synthetic evidence have separate totals.
- [ ] A change in the report schema, consent enforcement, critical gate or scheduling defaults causes a targeted test to fail. Every required exception has an explicit owner and disposition.

## Completion evidence

Deliver a matrix with task, command, environment, fixture type, result, evidence and open blockers. Use the index for suite names and authorization boundaries. Do not count a previous report as a current run.

## Repository starting points

- `Backend/package.json`
- `Backend/tests/helpers/fixtures.js`
- `Backend/tests/schema-v2.test.js`
- `Backend/tests/accountSecurity.test.js`
- `Backend/tests/clinical.test.js`
- `Backend/tests/documents.test.js`
- `Backend/tests/reception.test.js`
- `Backend/tests/aiScheduling.test.js`
- `Medora-ocr-service/tests/test_contract.py`
- `scheduler_tests/test_scheduler.py`
- `midecalRag/tests/conftest.py`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
