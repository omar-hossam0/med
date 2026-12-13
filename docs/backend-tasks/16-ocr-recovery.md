[Backend task index](README.md)  /  Phase 3 · Documents and OCR

# T16 · Recover interrupted OCR and surface weak extraction

Recover safely from worker crashes, duplicate delivery and poor extraction while preserving the uploaded original.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + OCR |
| Inputs | [T15](15-ocr-consent.md) |
| Used by | [T21](21-rag-completion.md), [T29](29-integration-tests.md) |
| Guide coverage | B10 F7 F8 |

## Current behavior

The worker claims `ocr_pending` with row locking and commits `ocr_running` before extraction. It validates checksums and retries transient failures. A crash can strand running work, and successful extraction has no agreed quality signal.

## Scope and decisions

Recovery is required for reliable operation. A new quality flag and its threshold remain optional decisions under B10. Keep OCR completion separate from clinical review and indexing.

## Implementation checklist

- [ ] Trace file storage, queue activation, claim, provider execution, persistence, deletion and indexing. Identify windows where a crash leaves an uploaded or running row without a live worker.
- [ ] Define a bounded claim lifetime and ownership check using the current version and attempt. Reclaim only demonstrably stale jobs. Prevent an old worker from overwriting a newer result. Coordinate a migration if existing fields cannot represent the claim safely.
- [ ] Verify checksum, deletion state and engine consent before processing and at the result boundary. Keep network calls outside the claim transaction. Distinguish transient outages from missing files, invalid content and permanent failures.
- [ ] Cap retries, expose safe error codes and keep OCR and RAG retries independent. Make manual retry concurrency-safe. A failed storage write requires a fresh upload.
- [ ] Evaluate weak extraction on synthetic Arabic, English, mixed-script and blank fixtures. Agree a quality threshold and clinician review process before introducing a new persisted status or treating uncertain output as trusted evidence.

## Acceptance checks

- [ ] Two workers competing for one document produce one current result. After a simulated crash, stale work recovers and an obsolete completion is ignored.
- [ ] Deletion or consent withdrawal during processing prevents subsequent use. Permanent faults stop retrying. A transient fault respects the configured backoff and limit.
- [ ] Blank or degraded fixtures do not imply clinical verification. A failed RAG retry leaves the successful OCR version unchanged.

## Completion evidence

Attach a failure and retry matrix with attempt counts, sanitized terminal states and a restart trace. If recovery is uncertain, pause automatic retries for affected jobs and preserve the original.

## Repository starting points

- `Backend/services/documentJobRunner.js`
- `Backend/services/documentService.js`
- `Backend/services/ocrClient.js`
- `Backend/server.js`
- `Backend/utils/documentSerializers.js`
- `Medora-ocr-service/app/main.py`
- `Backend/tests/ocrClient.test.js`
- `Backend/tests/documents.test.js`
- `Medora-ocr-service/tests/test_contract.py`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
