[Backend task index](README.md)  /  Phase 1 · Security and data integrity

# T02 · Remove raw OCR from patient responses

Give patients the original file metadata and processing status while reserving unreviewed extracted text for clinicians with care access.

| Planning field | Details |
| --- | --- |
| Status | Implemented · Offline HTTP and read-only PostgreSQL checks passed |
| Proposed responsibility | Backend |
| Inputs | No task prerequisite |
| Used by | [T12](12-original-files.md), [T13](13-document-feeds.md), [T15](15-ocr-consent.md) |
| Guide coverage | B1 F8 F9 D1 |

## Current behavior

At baseline `65b15d9` both detail routes returned raw OCR. Patient detail now shares the metadata query used for uploads and retries. The query checks ownership and excludes soft-deleted records. PostgreSQL computes a boolean for `ocr.hasText` without returning extracted text to the patient service. Only doctor detail opts into raw fields, and the service checks care access before serializing them.

## Scope and decisions

`GET /api/patient/documents/:id` and `GET /api/doctor/documents/:id` retain their existing envelopes. No migration is expected. Leave stored OCR available to authorized downstream services.

## Implementation checklist

- [x] Test default omission with null, empty and populated OCR. Move extraction assertions to the authorized doctor path and test the internal indexing payload separately.
- [x] Preserve the text-presence flag, detected type, extracted date, mismatch flags, status and safe errors. Only recognized engine names and application-owned error codes and messages reach the client.
- [x] Check list, upload, retry, feed and error responses for private fixture values and storage metadata. Remove text previews from the live verification script. It checks stored text length and line count instead.
- [x] Exercise both controllers with the same synthetic document and assert the serialized keys, including nested OCR, version and indexing metadata.
- [x] Supply separate patient and doctor detail types and typed requests. Provide the doctor label for the later UI integration. No demo upload or screen was replaced.

## Acceptance checks

- [x] Owner detail returns 200 with neither `ocrText` nor `ocrLines` as own properties during processing, success and failure.
- [x] A doctor with care access receives ordered lines and text. An unrelated doctor receives 403. A second patient receives 404 for the same ID.
- [x] Lists, uploads and retries omit raw content. Both roles receive 404 for deleted records. A deletion during retry also returns 404. The private fixture marker stays out of patient responses.

## Completion evidence

### Controller comparison on 12 December 2026

Both HTTP 200 envelopes retain `success` and `document`. These are the observed keys on the same synthetic record before and after the change.

| Response | Baseline document keys | Current document keys |
| --- | --- | --- |
| Patient detail | Metadata plus `ocrText` and `ocrLines` | Metadata only |
| Authorized doctor detail | Metadata plus `ocrText` and `ocrLines` | Metadata plus `ocrText` and `ocrLines` |

| Object | Keys |
| --- | --- |
| Metadata | `id`, `patientUserId`, `uploadedByUserId`, `type`, `typeLabel`, `date`, `title`, `status`, `version`, `ocr`, `rag`, `createdAt`, `updatedAt` |
| `ocr` | `engine`, `pages`, `detectedType`, `detectedTypeLabel`, `extractedDate`, `typeMismatch`, `dateMismatch`, `hasText`, `errorCode`, `errorMessage`, `attempts` |
| `version` when present | `id`, `number`, `mimeType`, `sizeBytes`, `pageCount` |
| `rag` | `status`, `attempts`, `errorCode`, `errorMessage`, `requestedAt` |

### Frontend handoff

- `patientApi.getDocument(id)` uses `GET /api/patient/documents/:id` and returns [PatientDocument](../../src/lib/api/patient.ts). Use `status` for progress. For example, an `ocr_succeeded` fixture can report `ocr.hasText = true` and `rag.status = "not_configured"` without exposing extracted content.
- `doctorApi.getDocument(id)` uses `GET /api/doctor/documents/:id` and returns [DoctorDocumentDetail](../../src/lib/api/doctor.ts). It adds nullable `ocrText` and an `ocrLines` array. Use `DOCUMENT_OCR_LABEL` (“Machine-read text · Unreviewed”) and the engine when displaying it. The current demo has no OCR display. Screen and upload integration remain in [T13](13-document-feeds.md).
- Missing, deleted or non-owned patient detail returns 404 `not_found`. A doctor without care access receives 403 `clinical_access_denied`. Upload and retry keep HTTP 202. A failed upload requires a new upload and returns 409 `upload_must_be_repeated` on retry.

### Verification and limits

- Before implementation, two focused tests failed on patient detail and diagnostic disclosure. After implementation, all seven [visibility tests](../../Backend/tests/documentVisibility.test.js) passed. They exercise the Express routes with synthetic sessions and mocked database, storage and worker calls.
- `npm --prefix Backend run test:offline` passed 140 tests, including visibility and the internal indexing envelope. TypeScript passed with `tsc --noEmit --incremental false`. A separate type check confirmed both response signatures.
- All 23 local migration checksums matched the files. The actual document SELECT queries and care check ran in a read-only PostgreSQL transaction using synthetic rows. No patient records were read or written. No schema changes were needed.
- The database-writing integration suite and live OCR script were updated but not run. They require an explicitly authorized disposable database. The medical record feed currently has no uploaded-document entries. Its eventual integration belongs to T13.

## Repository starting points

- `Backend/services/documentService.js`
- `Backend/utils/documentSerializers.js`
- `Backend/utils/documentErrors.js`
- `Backend/services/ocrClient.js`
- `Backend/scripts/verify-ocr-integration.js`
- `Backend/routes/patientDocumentsRoutes.js`
- `Backend/routes/doctorDocumentsRoutes.js`
- `Backend/tests/documents.test.js`
- `Backend/tests/documentEnvelope.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
