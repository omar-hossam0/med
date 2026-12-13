[Backend task index](README.md)  /  Phase 3 · Documents and OCR

# T15 · Record and enforce consent for Gemini processing

Allow external OCR only when the correct patient authorization is recorded for the specific transfer.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + OCR + product |
| Inputs | [T02](02-ocr-visibility.md), [T05](05-database-safety.md) |
| Used by | [T16](16-ocr-recovery.md), [T29](29-integration-tests.md) |
| Guide coverage | B7 D2 F4 |

## Current behavior

The December decision permits Gemini with explicit acknowledgement. Current patient OCR selects Tesseract. The backend reads the engine from configuration during processing and neither upload path currently records transfer consent.

## Scope and decisions

Do not switch the patient engine in shared environments based on this document. The notice and authority for clinician uploads need explicit decisions. Coordinate schema numbers at implementation time.

## Implementation checklist

- [ ] Agree the exact notice, recipient, purpose, version, withdrawal handling and evidence required when a clinician uploads on behalf of a patient. Document the local-only path and the behavior when acknowledgement is declined.
- [ ] Design a queryable consent record tied to the patient and document version, including the actor, scope, intended engine, notice version and server timestamp. Evaluate the guide’s two-column proposal against retries, replacement versions and revocation.
- [ ] Apply [T05](05-database-safety.md) for any new persistence. Validate the proposed multipart acknowledgement `consent=gemini_transfer` before storage when Gemini is required. Write consent evidence and a minimal audit event with the upload metadata.
- [ ] Pin the authorized engine to the work. Recheck before each external call, including retries and queued legacy uploads. Decline unauthorized transfers when configuration changes after upload. Do not infer consent from a clinician’s role.
- [ ] Provide the UI with the appropriate acknowledgement requirement and safe error code. Retain original file access and explain unavailable processing without exposing provider responses.

## Acceptance checks

- [ ] Gemini without valid evidence produces `400 consent_required` for a new upload and zero outbound requests. Tesseract uploads still work locally.
- [ ] Valid consent stores the correct version and actor. A revoked, unrelated or obsolete record cannot authorize a retry or a different file.
- [ ] Changing configuration between upload and execution cannot silently transfer existing documents. A failed audit or evidence transaction leaves no externally runnable job.

## Completion evidence

Deliver a consent decision table, approved schema proposal if needed and tests with a fake outbound recorder. Disable the external engine during any consent uncertainty without deleting prior evidence.

## Repository starting points

- `Backend/config/ocr.js`
- `Backend/services/documentService.js`
- `Backend/services/documentJobRunner.js`
- `Backend/services/ocrClient.js`
- `Medora-ocr-service/app/config.py`
- `Medora-ocr-service/app/services/ocr_engine.py`
- `database/migrations/022_patient_documents.sql`
- `Backend/tests/documents.test.js`
- `Medora-ocr-service/tests/test_contract.py`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
