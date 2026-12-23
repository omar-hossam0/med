# UX Task 05 — OCR document review, correction and processing visibility

| Planning field | Details |
| --- | --- |
| Status | Implemented within approved scope; verification below |
| Priority | High |
| Owners | Patient/doctor frontend + backend document owner + OCR/RAG owners |
| Dependencies | Existing private upload, consent, OCR, indexing and file authorization |
| Used by | [Task 06](06-medical-rag-reliability.md), [Task 07](07-end-to-end-verification.md) |

## 1. Objective and baseline

Make a patient-uploaded document readable, traceable and recoverable throughout upload, OCR, indexing and clinician review. Improve extraction verification while preserving the original document, machine extraction and correction history. The doctor must be able to compare the original with extracted text and correct uncertain content, while patient-facing progress remains easy to understand.

Prior live tests showed a long Processing document state, low-quality multilingual Tesseract output, and difficulty finding uploaded documents in the doctor's chart. The authorized synthetic Gemini Vision upload later returned HTTP 202, extracted a fictional blood-pressure string, reached `rag_indexed` and was visible to the assigned doctor. Initial upload returned HTTP 400 and succeeded after retry. That is evidence that the pipeline can work with a fixture; it does not establish clinical extraction accuracy. Omar improved document status/read/original-file navigation and the patient workspace. Current source includes patient/doctor list/detail/file/retry routes and per-file OCR fields (`ocr_raw_text`, `ocr_lines`) in `patient_document_versions`. The existing local demo policy restricts Gemini transfer to approved synthetic scope and consent. Maintain it unless the owner explicitly changes it.

## 2. User journey and state presentation

| Current stored state | Patient message | Authorized doctor action |
| --- | --- | --- |
| uploaded / ocr_pending | Uploaded, waiting to be read | View original and status |
| ocr_running | Reading document | View original, wait or refresh |
| ocr_succeeded | Text extracted | Compare original and machine-read output |
| ocr_failed | Reading failed, retry when allowed | Inspect safe reason, retry approved process |
| rag_pending | Preparing for Medical AI | Inspect extracted text, indexing pending |
| rag_indexed | Ready for Medical AI | View evidence, open source, review/correct |
| rag_failed | Search preparation incomplete | Retry indexing; original/text remain available when authorized |
| deleted | Deleted | Unavailable via list/detail/file/evidence |

Use separate indicators for OCR technical success, RAG indexing and clinical review. A document can be searchable while machine-read text remains unreviewed. Proposed review states for correction work are unreviewed, reviewed and corrected, with pending indexing for changes. A successful upload is not a verified clinical fact. Do not invent progress percentages or an estimated finish time without measured data.

## 3. Backend modifications

### 3.1 Upload, progress and recovery

- Reuse `POST /api/patient/documents` multipart upload, `GET /api/patient/documents`, `.../:id`, `.../:id/file`, `POST .../:id/retry`, doctor list/detail/file/retry equivalents in `patientDocumentsRoutes.js` and `doctorDocumentsRoutes.js`. Keep MIME magic-byte validation, size limits, private storage, current ownership/care access and consent checks. Original file read must enforce current authorization and deletion; return safe disposition/no-store headers.
- Extend patient/doctor DTOs only if needed for the current job phase, safe error code/message, attempts, last update and retry eligibility. Keep raw OCR and clinical review text confined to authorized clinical reads under the established visibility policy. Patient reads expose status, permitted file metadata and original file. Staff receives no document text or clinical details. Do not expose provider secrets, internal storage keys or private exception data.
- In `documentJobRunner`, ensure OCR and RAG states survive restart, reconcile stuck processing with existing timeout/backoff, and retry only a failed stage. Preserve original file and existing extracted text when RAG alone fails. Retrying must never re-upload or create duplicate vector identities. Recheck consent and entitlement before external processing; distinguish invalid file, missing consent, transient provider and indexing failures.
- Verify prior missing-column issue is covered by migration 029 in the actual target DB, using migration history and physical column read. RAG revocation/retry must remain durable through outages. Use existing patient-document deletion and access revocation handling; older vectors must be removed or blocked from retrieval, including during reindex. Do not reset collections or rewrite migration history.
- Add generic patient notification on significant terminal milestones if agreed (ready or action required). Deduplicate retries and include only document ID and ordinary status. Link to the exact authorized document detail via Task 03's navigation resolver.

### 3.2 OCR extraction quality and review data

- Inspect `Medora-ocr-service/app/services/{ocr_engine,preprocessor,text_cleaner,classifier,date_extractor}.py`, schema/contract and `Backend/services/ocrClient.js`. Evaluate clean printed English/Arabic, mixed RTL/LTR, low-resolution scan, rotation, multi-page PDF and illegible examples with synthetic known ground truth. Retain original text/line ordering and page provenance. Use provider confidence or coverage when genuinely present; represent unknown quality explicitly and flag inconsistent fields for manual review. Never create fake confidence.
- Keep document type and date supplied by a user separate from machine-detected metadata and any clinician-confirmed metadata. Preserve units, dosage/date strings and exact source passages; do not infer missing clinical content. Review output against original and show extraction/provider label. A change in OCR engine must honor scope, approved Gemini-only demonstration configuration and consent, using local fallback when existing policy allows. Provider failure must remain visible; do not silently transfer to an unapproved service.
- Correction requires a durable, attributable revision record separate from the original immutable file identity and raw machine extraction. Proposed approach: a new versioned review/correction representation keyed to document version, reviewer, timestamp, previous revision, corrected text/lines, optional verified type/date and reason. Before implementation, inspect existing version tables/triggers and obtain owner agreement on representation and review rules. Never overwrite raw OCR to represent corrected text or silently reinterpret prior approved medical facts.
- Design additive doctor-only endpoints scoped to current document/version (proposed `GET /api/doctor/documents/:id/ocr-reviews`, `POST .../:id/ocr-reviews`). Include expected document/version/review revision to prevent stale edits, validate text/metadata and care access, support a new reviewed/corrected revision and immutable history. Audit reviewer identity and version IDs without logging raw text. Return safe status and conflict errors. These paths are proposals until contract approval.

### 3.3 Corrected evidence handoff to RAG

Define with Task 06 which effective text revision is indexable and how its source is represented. Recommended: keep existing behavior for machine-extracted text (visibly unreviewed), and use doctor-reviewed corrected text after a successful explicit correction and controlled reindex. If the team requires a review-before-indexing gate, decide it as a separate policy change. Track the precise indexed revision/manifest state, preserve original file linkage and prevent stale in-flight OCR or indexing responses from replacing newer corrections. During reindex/revocation, exclude unavailable or outdated evidence from new answers until the correct revision is verifiably active. If the deployed RAG contract cannot replace a source safely, mark reindex as blocked and coordinate contract changes with the RAG owner. Do not silently mix old and corrected versions. Retain old authorized citation history with truthful stale/superseded labels under the approved access policy.

## 4. Frontend modifications

- Patient `UploadDocument.tsx`: show accepted format/size, upload progress only when the transport measures it, independent consent prompt when required, and clear accepted-versus-processing message with a direct link to that document. Preserve selection on retryable upload failure when safe and avoid double-submit. `UploadedDocumentsList.tsx` and record module: show understandable separate OCR/indexing stage, last update, eligible Retry action, terminal result and original file. Poll only while pending and visible, refresh on focus; do not restart upload to check status.
- Doctor `/doctor/patients/[patientId]` Medical Records/Documents section in `FullPatientProfile.tsx`: display patient-uploaded documents visibly separated from other attachments. Show status, engine, reported quality, document type/date and processing reason. Provide `Open original`, `Read text`, and `Review / Correct` actions based on real server capabilities and access. Preserve existing legacy deep links and patient workspace navigation.
- Build an accessible comparison dialog or existing panel extension: authorized file preview on one side, OCR text and ordered lines with source/page context on the other. On mobile stack both panes with a clear switch. Support Arabic/English mixed direction, text zoom/copy where permitted, preview errors and safe fallback to opening original. Use standard file rendering and shared overlays; avoid exposing raw URL/storage keys.
- Add review/correction editor once backend contract approved. Display raw text and previous/current correction, reviewed by/time and mutation status. Show explicit Save as new correction/confirm reviewed; preserve draft on error and warn on unsaved discard. RAG evidence shows pending reindex until server confirms current revision. Unreviewed OCR remains visually distinguished from verified facts. Never turn extracted medication/diagnosis text into an approved patient record automatically.

## 5. Implementation sequence

1. Reproduce patient upload/status and doctor file/text access with synthetic multilingual ground-truth files. Record current OCR quality, processing durations/failure codes and indexing state.
2. Fix status projection, bounded polling, failure recovery and direct file navigation first. Test existing Gemini consent policy and local engine fallback.
3. Agree review representation, mutation API, authorization and evidence replacement policy with owner. If new schema is required, design a forward numbered migration and tests, obtain approval before creating/applying it, preserve older file and OCR data.
4. Implement correction history and reindex handoff with transactional concurrency checks and audit, then wire comparison/review UI to the accepted contract.
5. Verify end-to-end from patient upload through doctor correction, indexing/evidence and deletion/revocation, including failure/restart. Update Section 4 of `MEDORA_USER_TESTING_GUIDE.md`.

## 6. Verification criteria

| ID | Scenario | Required result |
| --- | --- | --- |
| O01 | Clean synthetic PNG/PDF, Arabic/mixed language fixture | Exact known critical tokens/units/dates and ordered lines reviewed against ground truth; record extraction limitations |
| O02 | Oversized/wrong-type/empty file or missing external consent | Clear refusal, no unauthorized provider call, no fake accepted state |
| O03 | Upload then navigate/reload; OCR/RAG workers restart | Durable status and same document ID; bounded progress/recovery |
| O04 | OCR or RAG timeout/failure and retry | Accurate failed stage, preserves original and successful stage, no duplicate vector or upload |
| O05 | Doctor opens original + extracted text | Correct authorized patient and version; unauthorized doctor/patient/role denied |
| O06 | Doctor edits and saves correction, another doctor edits stale revision | Raw extraction preserved, one attributable revision, stale update rejected or explicit conflict handling |
| O07 | Correction reindex success/failure and concurrent old job | Effective evidence points to current approved revision; old response cannot overwrite newer data |
| O08 | Delete/revoke access with RAG temporarily down; recover | Original/detail hidden where required, vector revocation retried until verified; no stale answer disclosure |
| O09 | Notification deep link and refresh | Opens exact owned document, no private details in notice |
| O10 | Mobile/light/dark/keyboard/file error and RTL/LTR document rendering | Readable and honest UI; accessible actions, no horizontal overflow |

Run `npm --prefix Backend run test:ocr`, `test:documents`, `test:rag-documents`, `test:storage`, relevant `documentVisibility`, `documentEnvelope`, `recordAccess` and offline tests. Run OCR service contract tests (`Medora-ocr-service/tests/test_contract.py`) with stub provider and synthetic inputs. Add targeted correction and reindex regressions, plus doctor/patient browser journey using an approved disposable DB and isolated RAG collection. Live provider verification uses a known fictional fixture with explicit scope/consent. Compare extracted text to ground truth, not HTTP success alone. Follow [Task 07](07-end-to-end-verification.md).

## 7. Owner decisions and starting files

Approve correction storage/revision/clinical sign-off semantics and RAG behavior before schema or retrieval changes. Confirm whether ready/failure notifications are desired and which synthetic OCR provider/model may be used. Keep clinical use and real-document transfer restrictions as established. Uncertain extraction and medical interpretation require clinician review; this task does not define a new clinical fact-ingestion policy.

- `Backend/routes/{patientDocumentsRoutes,doctorDocumentsRoutes}.js`, `Backend/controllers/documentController.js`, `Backend/services/{documentService,documentJobRunner,storageService,ocrClient,medicalRagService,ragDocumentIdentity}.js`.
- `database/migrations/023_patient_documents.sql`, `024_rag_deletion_sync.sql`, `028_document_ocr_consent.sql`, `029_rag_delete_retry_backoff.sql`, `Medora-ocr-service/app/`.
- `src/lib/api/{patient,doctor}.ts`, `src/components/patient/medical-records/{UploadDocument,UploadedDocumentsList,MedicalRecordsModule}.tsx`, `src/components/doctor/patients/FullPatientProfile.tsx`.
- [OCR visibility](../backend-tasks/02-ocr-visibility.md), [Original files](../backend-tasks/12-original-files.md), [OCR consent](../backend-tasks/15-ocr-consent.md), [OCR recovery](../backend-tasks/16-ocr-recovery.md), [RAG evidence](../backend-tasks/22-rag-evidence.md).

## 8. Implementation and verification — 2026-12-23

### Approved decisions and database

- Migration 031 adds the append-only `patient_document_ocr_reviews` table. It links each review revision to the immutable original file version, source OCR execution (where available), a hash of the original extraction, previous review, authenticated reviewer, creation time, effective reviewed text and ordered lines, optional confirmed type/date, and correction reason. Existing OCR data is preserved. A stale expected revision returns HTTP 409; direct UPDATE and DELETE are refused by the database trigger.
- The user explicitly deferred correction reindexing to Task 06. A correction requiring replacement is saved normally, but new RAG questions and summaries for that patient are blocked with `rag_correction_pending`. The worker cannot re-ingest the old machine text on manual retry; historical citations to corrected documents are marked as historical evidence. Task 06 must implement the confirmed revision-index mapping and resume retrieval only when the corrected evidence is active (or safely excluded). The existing stable logical document identity remains in effect. No RAG production contract was changed in this task.
- Significant patient notifications use the existing `system` category and `patient_document` entity type. Ready or action-required milestones are deduplicated by document and milestone. The message contains no clinical text. Existing patient access to their own machine-read output is preserved; the clinician review text/history is doctor-only.
- Migration 031 was applied only to `medora_test_ux02`. The second migration run applied zero migrations and matched checksums. Migration 029 and its physical `rag_delete_last_attempt_at` column were verified. The development database `medora_db` was not migrated in this task. Apply migration 031 there before starting the changed backend for normal testing, with the owner's database authorization.

### Implemented workflow

- The patient upload prevents duplicate clicks, shows the accepted response and opens the exact document in Medical Records. Visible polling and focus refresh track the same document. OCR, indexing and clinician review have separate progress indicators. Retry uses the same stored file and preserves completed extraction.
- The doctor chart supports original-file preview and a side-by-side machine-text comparison in the shared accessible overlay. Review and correction use the real authorized endpoints `GET/POST /api/doctor/documents/:id/ocr-reviews`, including review history, exact version and stale-update protection. The corrected content never overwrites `patient_document_versions.ocr_raw_text` or `ocr_lines`.
- Every OCR claim has a bounded recovery window derived from the client timeout/retry budget. The worker rechecks the exact version, attempt, claim timestamp, current document status and deletion before transferring bytes and before saving a result. Index claims and callbacks validate the current state; failed indexing preserves the original file and extraction. Vector deletion retry remains durable with the migration 029 backoff.
- Reliable digital PDF pages retain direct text extraction. Mixed PDF pages with empty text or Arabic presentation-form visual glyphs fall back to local Tesseract. The OCR service sends optional `X-OCR-Page-Lines` numeric counts (no change to its JSON body), and backend validation stores them with the extraction execution metadata. The comparison displays page numbers for ordered lines where available. Historical page counts remain unknown when the service never supplied them. Confidence is shown as unreported.

### Verification results

| Check | Result |
| --- | --- |
| TypeScript compilation and Git whitespace check | Passed |
| Offline backend tests | 239 passed |
| OCR client and consent tests | 16 passed |
| Documents + doctor workspace, retained isolated PostgreSQL | 37 passed (21 documents including concurrent correction, immutable history, paused RAG, late OCR response, failure-only retry/notification and vector deletion outage recovery; 16 doctor workspace) |
| RAG lifecycle client tests | 7 passed |
| OCR Python contract tests | 26 passed |
| Local ground truth | English PNG 6/6, mixed Arabic/English PNG 8/8, rotated 6/6, faint 6/6, two-page PDF 7/7 after the Arabic fallback fix; blank image refused with `OcrEmptyTextError`. These are selected critical tokens across each file, not an overall accuracy claim. The Arabic PDF page recovered its reading order and pressure token, but Tesseract rendered the hemoglobin unit on that page as `9/01` instead of `g/dL`; the English page contained the correct unit, so document-wide token matching alone did not expose the error. The doctor must compare each page. In the mixed image, Tesseract also substituted `Su` for part of the Arabic glucose label, even though the selected values and units matched. The live Gemini output preserved the complete label. Numeric date runs in the displayed text are isolated left-to-right to avoid visually reversing the stored ISO date. Page provenance for this PDF was `[6, 4]` ordered lines. |
| Live Gemini | Actual approved synthetic mixed-language image processed through Medora with explicit consent. 8/8 selected critical tokens, with original line order, date and units. A transient provider 503 occurred before successful retry. |
| Browser workflow — Gemini and Tesseract | Both passed through actual upload, exact document deep link and refresh, OCR, indexed status, review/immutable correction, other-doctor denial, RAG correction block, deletion, unavailable original and confirmed vector removal. |
| Isolated RAG lifecycle | Actual local Qdrant collection and SQLite manifest, real ingestion/status/delete routes, deterministic synthetic embedding vectors. Actual dense-model warmup was slow and was stopped; semantic answer-quality validation belongs to Task 06. No production collection/manifest writes were made. |
| Notification deep link | Passed in the patient dashboard; opened the exact document and marked the notice read. |
| Primary control contrast | Eight rendered measurements of upload, refresh status, confirm reviewed and save correction in both themes; minimum 4.75:1 (AA threshold 4.5:1). |
| Dual-theme layout | 56 viewport measurements per successful browser run (upload, status, comparison, correction; seven widths and both themes). No horizontal overflow. |

Evidence is retained in `.test-artifacts/ux-ocr-quality/` and `.test-artifacts/ux-ocr-browser/`. The browser test uses synthetic patients, a private storage directory, local isolated vector storage and manifest, and an approved external OCR route only for the explicit fictional Gemini patient. The test database was retained. Immutable review and audit history prevented some existing fixture cleanup from deleting test rows; this is expected and remains confined to the approved test database.

Updated [user testing guide Section 4](../../MEDORA_USER_TESTING_GUIDE.md#4-ocr-and-medical-rag-in-one-visit). Reproducible checks are in `scripts/prepare-ocr-quality-fixtures.cjs`, `scripts/verify-ocr-quality.py`, `scripts/verify-ocr-review.cjs`, and `scripts/run-isolated-ocr-rag.py`. Set `MEDORA_RUN_DB_TESTS=1` and `MEDORA_TEST_DB_NAME=medora_test_ux02` for the browser and database tests. The browser script accepts `--local` for Tesseract without external transfer.
