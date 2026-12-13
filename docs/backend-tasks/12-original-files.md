[Backend task index](README.md)  /  Phase 3 · Documents and OCR

# T12 · Serve authenticated original document bytes

Allow the patient owner and an authorized clinician to preview or download the exact stored version after a refresh.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend |
| Inputs | [T02](02-ocr-visibility.md), [T03](03-record-access.md) |
| Used by | [T29](29-integration-tests.md) |
| Guide coverage | B2 F10 |

## Current behavior

Storage uses server-generated keys and checksums. The local provider returns bytes through `get` and no signed URL. Document detail routes are JSON only. The generic controller helper always serializes JSON.

## Scope and decisions

The original file is independent of the extracted text. File access must follow deletion and authorization rules even while OCR is pending or unavailable. Coordinate clinician preview with the document tab.

## Implementation checklist

- [ ] Add proposed `GET /api/patient/documents/:id/file` and `GET /api/doctor/documents/:id/file` under the existing role middleware and clinical read limiter. Use a binary response controller, keeping SQL and access decisions in services.
- [ ] Select a non-deleted row and its own current version. Scope patient lookup to the session owner. Require current care access for doctors before touching storage. Refuse missing or unavailable versions.
- [ ] Fetch bytes via the stored provider and key. Check the stored size and SHA-256 before sending a body. With the bounded local buffer, verify first and send only verified bytes. Normalize missing objects and record integrity incidents without exposing internal paths.
- [ ] Set the stored validated MIME, byte count, `Content-Disposition` using a generated ID and safe extension, `Cache-Control: private, no-store` and `X-Content-Type-Options: nosniff`. Keep raw storage identifiers out of URLs, headers and errors.
- [ ] Audit authorized disclosure and denied access using safe metadata. Supply a same-origin URL builder for both clients and a download fallback for unsupported inline formats.

## Acceptance checks

- [ ] Owner and care-authorized doctor receive byte-identical synthetic PDF and image content with correct headers, including after a new browser session.
- [ ] Other patient, deleted row and missing object return 404. Unrelated doctor and wrong roles are denied before bytes are sent.
- [ ] A corrupted object returns a safe failure with no partial content. Browser and proxy do not cache the private response. No storage key is disclosed.

## Completion evidence

Attach a synthetic byte comparison, redacted headers and authorization tests. If integrity verification fails, withhold the object and retain the metadata view for investigation.

## Repository starting points

- `Backend/routes/patientDocumentsRoutes.js`
- `Backend/routes/doctorDocumentsRoutes.js`
- `Backend/controllers/documentController.js`
- `Backend/services/documentService.js`
- `Backend/services/storageService.js`
- `Backend/utils/controllerHelpers.js`
- `Backend/tests/documents.test.js`
- `Backend/tests/storageService.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
