[Backend task index](README.md)  /  Phase 3 · Documents and OCR

# T14 · Align upload types, sizes and metadata corrections

Resolve unsupported upload choices and make field validation consistent from the browser to storage and OCR.

| Planning field | Details |
| --- | --- |
| Status | Planned · Decision |
| Proposed responsibility | Backend + frontend + product |
| Inputs | No task prerequisite |
| Used by | [T29](29-integration-tests.md) |
| Guide coverage | B8 F4 F5 F6 F8 |

## Current behavior

The UI offers Other and limits selection to 10 MiB and three formats. The server defaults to 20 MiB, recognizes PDF, JPEG, PNG, WebP and TIFF, and accepts four selected categories. There is no current document metadata edit route.

## Scope and decisions

The category decision can be resolved without a migration by keeping the four supported choices. An editable mismatch prompt requires a persistence contract. Loading or extracting a prescription must never create a medication entry.

## Implementation checklist

- [ ] Publish the four existing values `lab_result`, `prescription`, `radiology` and `medical_report`. Map Imaging report to `radiology`. Keep `session_report` reserved for controlled backend ingestion.
- [ ] Recommend omitting Other until product owners approve a fifth type. If approved, coordinate a new constraint migration, model schemas, labels, filters, retrieval routing and backward compatibility. Do not silently recategorize a file.
- [ ] Align byte and page budgets across Multer, storage, OCR, proxy and UI. Document any deliberately smaller client subset. Test a multipart request at and around the agreed size boundary.
- [ ] Validate exactly one `file`, `user_selected_type`, optional valid non-future `user_selected_date` and trimmed title up to 300 characters. Preserve content-signature checks and distinct errors for MIME mismatch, unsupported content and oversized requests.
- [ ] Keep detected and user-selected values separate. Decide whether mismatch prompts are informational or editable. If editing is approved, define an authorized, audited metadata update with concurrency checks and reindex policy.

## Acceptance checks

- [ ] All offered types round-trip through upload and list filters. Other and `session_report` cannot be submitted through the four-type contract.
- [ ] A renamed executable, wrong declared MIME, future or invalid date, duplicate file and over-limit file each give a safe, actionable error.
- [ ] A disagreement preserves both values. Only a supported, persisted edit is shown as saved. No clinical records are created by this action.

## Completion evidence

Record the product decision and a single frontend/backend contract table with allowed values, units and errors. If undecided, retain existing validation and avoid unsupported choices.

## Repository starting points

- `Backend/middleware/upload.js`
- `Backend/services/documentService.js`
- `Backend/services/storageService.js`
- `Backend/config/ocr.js`
- `database/migrations/022_patient_documents.sql`
- `src/components/patient/medical-records/UploadDocument.tsx`
- `src/components/patient/medical-records/DocumentsView.tsx`
- `midecalRag/app/schemas/contract.py`
- `Backend/tests/documents.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
