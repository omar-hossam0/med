# Medora backend task index

**30 task files · 6 phases · Planning baseline 12 December 2026 · Git `65b15d9`**

This is the backend work plan for Medora. Each task has its own file with current behavior, an implementation checklist, acceptance checks, proposed responsibility, dependencies, repository paths and completion evidence. All tasks start as planned. No application change or operational action is implied by a checked-in plan.

## Where to start

1. **Contain the immediate exposure.** [T01](01-credential-containment.md) requires the credential owner. The handover found a nonempty scheduler credential in a tracked environment file. Treat it as exposed. No credential value belongs in the plan or the evidence.
2. **Fix patient visibility first.** [T02](02-ocr-visibility.md) is the first independent backend change. The regression test should show that the owner receives no raw OCR fields while a care-authorized doctor retains access. Start [T03](03-record-access.md) and [T05](05-database-safety.md) alongside it.
3. **Prove a complete clinical result.** Agree the report content contract in [T09](09-report-contracts.md) while designing dispatch in [T07](07-agent-dispatch.md). Use an approved manual transcript to demonstrate [T10](10-agent-1.md) → [T11](11-report-release.md). Verify the same released summary through doctor and patient adapters. Audio delivery in [T08](08-recording-transcription.md) can progress separately.
4. **Open decisions early.** [T14](14-upload-contract.md) resolves upload categories. [T26](26-report-3-decision.md) protects the unspecified third report. Address both before their dependent release claims. Decisions about external processing, escalation ownership and evidence retention are listed below.

Numbers are stable references. Phases group related work and do not require every lower number to finish first. **Inputs** identify work needed to complete the task. Design, fixtures and independent offline tests can start earlier. Every database-writing test and schema proposal is also subject to [T05](05-database-safety.md).

**Urgent** covers confirmed exposure. **High** identifies implementation or hardening work. **Verify** covers an existing path or a release check. **Decision** requires a recorded product or clinical outcome. **Optional** can be omitted with no loss of the agreed core workflow. Responsibility labels suggest collaborators and do not assign people.

## Task register

### Phase 1 · Security and data integrity

| Task | Focus | Inputs | Guide items |
| --- | --- | --- | --- |
| [T01 · Retire the tracked scheduler credential](01-credential-containment.md) | Urgent | Independent | Security |
| [T02 · Remove raw OCR from patient responses](02-ocr-visibility.md) | Urgent | Independent | B1 F8 F9 D1 |
| [T03 · Enforce record access and role boundaries](03-record-access.md) | High | Independent | Authorization |
| [T04 · Verify signup, invitations and session revocation](04-identity-sessions.md) | Verify | Independent | Identity |
| [T05 · Check schema history and isolate database tests](05-database-safety.md) | High | Independent | Database |

### Phase 2 · Consultations and reports

| Task | Focus | Inputs | Guide items |
| --- | --- | --- | --- |
| [T06 · Keep booking, waiting and encounter states consistent](06-appointment-queue.md) | High | [T03](03-record-access.md) | Queue |
| [T07 · Dispatch and recover versioned agent work](07-agent-dispatch.md) | High | [T03](03-record-access.md) | B0 |
| [T08 · Connect consented recording to draft transcription](08-recording-transcription.md) | High | [T07](07-agent-dispatch.md) | B0 |
| [T09 · Unify doctor and patient report content](09-report-contracts.md) | High | Independent | B0 |
| [T10 · Generate report drafts from an approved transcript](10-agent-1.md) | High | [T07](07-agent-dispatch.md), [T09](09-report-contracts.md) | B0 |
| [T11 · Review, publish and withdraw the patient summary](11-report-release.md) | High | [T10](10-agent-1.md) | B0 |

### Phase 3 · Documents and OCR

| Task | Focus | Inputs | Guide items |
| --- | --- | --- | --- |
| [T12 · Serve authenticated original document bytes](12-original-files.md) | High | [T02](02-ocr-visibility.md), [T03](03-record-access.md) | B2 F10 |
| [T13 · Connect document lists, counts and portal clients](13-document-feeds.md) | High | [T02](02-ocr-visibility.md) | B6 F1 F2 F3 F4 F7 F9 F12 F13 |
| [T14 · Align upload types, sizes and metadata corrections](14-upload-contract.md) | Decision | Independent | B8 F4 F5 F6 F8 |
| [T15 · Record and enforce consent for Gemini processing](15-ocr-consent.md) | High | [T02](02-ocr-visibility.md), [T05](05-database-safety.md) | B7 D2 F4 |
| [T16 · Recover interrupted OCR and surface weak extraction](16-ocr-recovery.md) | High | [T15](15-ocr-consent.md) | B10 F7 F8 |

### Phase 4 · AI scheduling

| Task | Focus | Inputs | Guide items |
| --- | --- | --- | --- |
| [T17 · Make scheduler configuration and tests reproducible](17-scheduler-setup.md) | High | Independent | B3 D4 |
| [T18 · Accept flexible requests and minimize triage input](18-flexible-requests.md) | High | [T17](17-scheduler-setup.md) | B4 D5 F11 F13 |
| [T19 · Return urgent booking feedback within a time limit](19-booking-triage.md) | High | [T18](18-flexible-requests.md) | B5 D6 F11 |
| [T20 · Verify clinician review and conflict-safe confirmation](20-scheduler-review.md) | High | [T06](06-appointment-queue.md), [T18](18-flexible-requests.md) | B3 D4 |

### Phase 5 · Clinical evidence and follow-up

| Task | Focus | Inputs | Guide items |
| --- | --- | --- | --- |
| [T21 · Confirm indexing of a specific document version](21-rag-completion.md) | High | [T16](16-ocr-recovery.md) | B9 F7 |
| [T22 · Verify citations and remove deleted evidence](22-rag-evidence.md) | High | [T21](21-rag-completion.md) | B9 F9 F10 |
| [T23 · Complete reference extraction and cited retrieval](23-reference-library.md) | Verify | [T07](07-agent-dispatch.md) | B0 |
| [T24 · Propose and apply auditable record changes](24-agent-2.md) | High | [T10](10-agent-1.md) | B0 D3 |
| [T25 · Turn authorized follow-up proposals into bookings](25-agent-3.md) | High | [T06](06-appointment-queue.md), [T10](10-agent-1.md) | B0 |
| [T26 · Define the boundary for the third report](26-report-3-decision.md) | Decision | Independent | B0 |

### Phase 6 · Release preparation

| Task | Focus | Inputs | Guide items |
| --- | --- | --- | --- |
| [T27 · Monitor AI work and protect operational data](27-operations.md) | High | [T07](07-agent-dispatch.md) | Operations |
| [T28 · Isolate any development login rate override](28-login-limits.md) | Optional | [T04](04-identity-sessions.md) | B11 |
| [T29 · Prove end-to-end workflows with synthetic fixtures](29-integration-tests.md) | Verify | See task for sign-off inputs | Verification |
| [T30 · Prepare deployment, recovery and handover](30-release-runbook.md) | Verify | [T01](01-credential-containment.md), [T26](26-report-3-decision.md), [T29](29-integration-tests.md) | Release |

## Workflow checkpoints

| Demonstration | Evidence needed |
| --- | --- |
| Reception to consultation | [T03](03-record-access.md), [T04](04-identity-sessions.md), [T06](06-appointment-queue.md) show a scoped appointment, check-in, optional waiting, recoverable start and one consultation. Calling a waiting patient remains a local screen action. |
| Patient report | [T07](07-agent-dispatch.md), [T09](09-report-contracts.md), [T10](10-agent-1.md), [T11](11-report-release.md) prove generation from an approved version, meaningful review, publication, correct patient visibility and withdrawal. [T08](08-recording-transcription.md) adds actual speech input. [T26](26-report-3-decision.md) controls claims about all three reports. |
| Patient uploads | [T02](02-ocr-visibility.md), [T12](12-original-files.md), [T13](13-document-feeds.md), [T14](14-upload-contract.md), [T15](15-ocr-consent.md), [T16](16-ocr-recovery.md) prove protected upload, consent, processing, recovery, list and count accuracy, clinician-only text and verified original bytes. |
| Scheduling | [T17](17-scheduler-setup.md), [T18](18-flexible-requests.md), [T19](19-booking-triage.md), [T20](20-scheduler-review.md) distinguish flexible requests, immediate feedback and staff-confirmed suggestions. A patient-selected time stays outside the batch. |
| Medical AI | [T21](21-rag-completion.md), [T22](22-rag-evidence.md), [T23](23-reference-library.md) prove confirmed indexing, citation ownership, deletion and separate retrieval of approved references. |
| Clinical continuity | [T24](24-agent-2.md), [T25](25-agent-3.md) preserve the chain from approved evidence to a reviewed chart update or a patient-selected, staff-booked follow-up. |
| Release | [T27](27-operations.md), [T29](29-integration-tests.md), [T30](30-release-runbook.md) require monitoring, explicit test results and a recovery procedure. [T28](28-login-limits.md) is an optional development improvement. |

## Decision register

The December completion guides use D1–D6. Older documents reuse similar labels for different questions. Use the meanings below for this plan.

| Recorded direction | Backend response |
| --- | --- |
| D1 · Raw OCR is clinician-only | [T02](02-ocr-visibility.md) removes both raw fields from patient payloads. Original file access is handled in [T12](12-original-files.md). |
| D2 · Gemini may process patient files with acknowledged transfer | [T15](15-ocr-consent.md) records authority and limits each transfer. Keep local processing until the applicable consent controls exist. |
| D3 · Converting prescription uploads into medications is deferred | [T24](24-agent-2.md) handles approved structured-report proposals. No automatic OCR-to-medication task is scheduled. |
| D4 · Smart Scheduling is included | [T17](17-scheduler-setup.md), [T20](20-scheduler-review.md) cover configuration, clinical review and confirmation. Preserve the separate real-patient control. |
| D5 · Use authenticated booking | [T18](18-flexible-requests.md) reuses appointment notes and adds a flexible choice. Anonymous intake is excluded. |
| D6 · Return immediate level-1 feedback | [T19](19-booking-triage.md) proposes a bounded post-commit check. Booking survives an AI outage. |

| Still open | Proposed decision owner | Work that can continue |
| --- | --- | --- |
| Care access after a visit or revocation | Clinical and product owners with backend | [T03](03-record-access.md) can verify current checks and document the policy gap. |
| Audio transfer, retention and worker hosting | Clinical, infrastructure and AI owners | [T07](07-agent-dispatch.md), [T08](08-recording-transcription.md) can use synthetic inputs. Manual transcripts remain available. |
| Third report purpose, audience, destination and review | Product and clinical owners | [T26](26-report-3-decision.md) records approval or explicit deferral. Reports 1 and 2 can proceed. |
| Other category, editable mismatches and weak OCR thresholds | Product, frontend and OCR owners | [T14](14-upload-contract.md), [T16](16-ocr-recovery.md) retain the current four values and distinguish processing from review. |
| Authority for clinician uploads, revocation and reprocessing | Product and privacy owners | [T15](15-ocr-consent.md) can test local-only processing and simulated external calls. |
| Urgent message wording and clinician acknowledgement | Clinical and front-desk owners | [T19](19-booking-triage.md) can use a stub to test timing and failure behavior. |
| Deleted evidence, old conversations and report withdrawal | Clinical and privacy owners | [T22](22-rag-evidence.md) can test isolation and exclusion with disposable evidence. |
| Follow-up visibility and competing offers | Clinical, product and reception owners | [T25](25-agent-3.md) can prove slot validation and keep unreviewed advice private. |

## Verification rules

- Re-read `AGENTS.md`, check Git status and inspect current code and applied migrations before implementation. Paths in each file are relative to the Medora repository root. A previous local check matched migrations 001–023 and 55 base tables. Recheck the target instance independently.
- Keep the existing Express routes, controllers, services, middleware and shared PostgreSQL pool. Use parameterized queries, server-side validation, record-specific authorization, least privilege and CSRF for session mutations. Never use an AI service as a human role.
- Preserve immutable version content, audit decisions and provenance. Keep reference sources, patient files, clinical recordings and longitudinal records separate. Clinical approval stays with the doctor.
- Changes to the data model require explicit review and a new approved migration. Keep `database/medora.dbml` canonical. These documents authorize no migrations, resets, seeds, credential actions, external messages or release operations.
- Use synthetic fixtures and process-local dummy credentials. Keep identifiers, clinical text, keys and request bodies out of shared logs, screenshots and evidence. Distinguish a fake client, local service and approved external synthetic run.
- For each frontend dependency, hand over the exact endpoint, versioned payload, error codes, status behavior and example fixture. Coordinate UI changes with the frontend owner. Verify both global themes and widths 1920, 1440, 1280, 1024, 768, 390 and 360 px when a UI change is included.

### Test selection

The following are future verification entry points. No test in this table is reported as executed by writing the task files.

| Purpose | From repository root | Guard |
| --- | --- | --- |
| Offline backend | `npm --prefix Backend run test:offline` | Run independently of the application database. This excludes the AI scheduling suite. |
| Scheduling gateway | `npm --prefix Backend run test:ai-scheduling` | Use task 17 to isolate configuration before imports. Record failures under defaults. |
| DBML and metadata | `npm --prefix Backend run db:validate` | Confirm target first. Check version checksums separately. This does not establish trigger equivalence. |
| API and database integration | `npm --prefix Backend run test:all` | Only with explicit authorization for an isolated database. Inspect auth and admin setup separately. The script includes reception and documents. |
| Account security and schema | `node --test Backend/tests/accountSecurity.test.js` and `npm --prefix Backend run test:schema` | Both involve writes. Schema rollback still exercises a real database. Verify target and authorization for each. |
| Python OCR | `python -m pytest -q tests/test_contract.py` from `Medora-ocr-service` | Use its isolated interpreter and test configuration. |
| Python scheduler | `python -m pytest -q scheduler_tests` | Use the pinned scheduler environment, dummy credentials and stubbed inference. |
| Medical RAG | Select relevant suites under `midecalRag/tests` | Use isolated manifests and collections. Review each suite’s provider requirements. |
| Client compatibility | `npx tsc --noEmit --incremental false` with local dependencies | Supplement type checks with real adapters, browser state and the agreed workflow tests. |

### Closing a task

Mark only verified checks complete. Record the revision, responsible person, changed files, migration decision, actual test commands, pass/fail/skip counts, remaining risks, handoff and recovery steps in the task or its linked review. Distinguish partial completion from a completed workflow. A deferred decision should name the missing capability in the release notes.

## Source record

The task register maps every B0–B11 and F1–F13 item to backend ownership or a frontend handoff. F13 remains optional. The six source files remain unchanged at the project root.

- `WORKFLOW_CURRENT_AND_TARGET.md` describes current and intended journeys.
- `BACKEND_COMPLETION_GUIDE.md` defines the B items and the December decisions.
- `FRONTEND_COMPLETION_GUIDE.md` defines the F items and cross-team dependencies.
- `PROJECT_COMPLETION_STATUS_2026-12-11.md` records earlier test and live-run observations.
- `SCHEDULER_AGENT_GUIDE.md` describes the earlier scheduler. Use `scheduler_api.py` and `Data dump files/MEDORA_SCHEDULER_INTEGRATION_REPORT.md` for the later implementation.
- `Data dump files/WAITING_QUEUE_IMPLEMENTATION_REPORT.md` describes the queue screen and the limits of its original verification.
