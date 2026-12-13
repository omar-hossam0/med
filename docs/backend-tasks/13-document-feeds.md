[Backend task index](README.md)  /  Phase 3 · Documents and OCR

# T13 · Connect document lists, counts and portal clients

Use persisted uploads consistently across patient records, doctor documents, counts and refresh behavior.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + frontend |
| Inputs | [T02](02-ocr-visibility.md) |
| Used by | [T29](29-integration-tests.md) |
| Guide coverage | B6 F1 F2 F3 F4 F7 F9 F12 F13 |

## Current behavior

The patient interface seeds files and simulates submission. The shared JSON helper forces a JSON content type. The doctor adapter maps medical reports into documents, and the backend chart supplies an empty documents collection. Both feed and client can force counts to zero.

## Scope and decisions

Use [T12](12-original-files.md) for stored previews. Agree whether the combined timeline includes document entries or only a count and dedicated tab. An empty result, an access denial and a retrieval failure need distinct presentations.

## Implementation checklist

- [ ] Count non-deleted patient documents by session owner for `stats.documents`. Use the same visibility predicate as the list, including a documented treatment of failed uploads. Count rows independently of page size and version count.
- [ ] Align pagination and sorting across patient and doctor lists. Move large result sets to database pagination where practical. Avoid loading full OCR bodies for every list row just to expose `hasText`.
- [ ] Document and type the existing upload, list, detail, retry and patient-delete envelopes. Preserve `202` for queued work, retry outcomes, separate OCR and RAG states and the deletion result flags. Coordinate [T14](14-upload-contract.md) for limits and [T15](15-ocr-consent.md) for consent.
- [ ] Give the frontend a multipart request method using session credentials, CSRF and the browser-generated boundary. Replace seeding and simulated delay with API reads and writes. Load the doctor’s dedicated `/patients/:id/documents` resource separately from reports.
- [ ] Refresh transient states about every five seconds while visible. Stop after terminal status or unmount and refresh on return. Invalidate the count after upload or deletion. Optional deep links must recheck access.

## Acceptance checks

- [ ] Create two synthetic uploads, paginate, delete one and refresh. The count reflects visible documents only, including on an empty page.
- [ ] A 202 response shows processing. OCR completion without RAG shows a readable file with indexing unavailable. Retry and failure messages survive reload.
- [ ] Doctor documents show the authorized uploads without duplicating report rows. A denied doctor receives an error. Patient views contain no raw OCR or simulated success.

## Completion evidence

Deliver typed API examples, list/count parity tests and a frontend handoff covering loading, empty, denied and retry states. If a client is unavailable, report API verification separately from portal verification.

## Repository starting points

- `Backend/services/patientClinicalService.js`
- `Backend/services/documentService.js`
- `Backend/utils/documentSerializers.js`
- `Backend/services/medicalRecordService.js`
- `src/lib/api/admin.ts`
- `src/lib/api/patient.ts`
- `src/lib/api/doctor.ts`
- `src/lib/doctor/adapters.ts`
- `src/components/patient/medical-records/MedicalRecordsModule.tsx`
- `src/components/doctor/patients/FullPatientProfile.tsx`
- `Backend/tests/documents.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
