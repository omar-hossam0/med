# MEDORA — OCR Integration & Unified Medical Records Report

**Scope:** finish the OCR integration that connects `Medora-ocr-service` to the Medora backend,
database, storage and Medical RAG — and consolidate the Patient Dashboard's *Medical Records*,
*Prescriptions* and *Lab Results* pages into one workspace with a single, type-first upload.

- Date: 2026-12-09
- Database: `medora_v1` (dev) · `medora_test` (disposable, created for DB tests) · head **023**
- Backend: Express 5 / CommonJS / PostgreSQL · Frontend: Next.js 14.2.15
- OCR: FastAPI + pdfplumber + pypdfium2 + Tesseract (+ optional Gemini) · RAG: FastAPI + Qdrant

Vocabulary: **Implemented and tested** · **Live verified** · **Blocked** · **Not executed**.

---

## A. Initial audit

### A.1 What already existed (and was reused, not rebuilt)

The OCR *backend* was already written by a previous pass and is substantial:

| Area | Files |
| --- | --- |
| Config | `Backend/config/ocr.js` |
| HTTP client | `Backend/services/ocrClient.js` (354 lines) |
| Orchestration | `Backend/services/documentService.js` (454) |
| Worker | `Backend/services/documentJobRunner.js` (606) |
| Storage | `Backend/services/storageService.js` (289) |
| Upload parsing | `Backend/middleware/upload.js` (multer, memory storage) |
| Routes | `routes/patientDocumentsRoutes.js`, `routes/doctorDocumentsRoutes.js` |
| Controller | `controllers/documentController.js` |
| Serializer | `utils/documentSerializers.js` |
| Tests | `tests/ocrClient.test.js`, `tests/documents.test.js`, `tests/documentEnvelope.test.js`, `tests/storageService.test.js` |
| Live check | `scripts/verify-ocr-integration.js` |

The OCR Python service (`Medora-ocr-service/`) was complete: 22 passing contract tests, honest
`/health` reporting, service-key auth, bounded uploads.

### A.2 What was broken — three real blockers, all fixed

1. **Two migrations shared version `022`.**
   `022_ai_scheduling.sql` (applied) and `022_patient_documents.sql` (never applied) both existed.
   The runner refused to start at all:
   `[Migration Error] Duplicate migration version 022`.
   → Renamed the unapplied file to **`023_patient_documents.sql`**, updated its header, applied it.
   Editing an unapplied migration's *filename* is safe: it has no checksum history.

2. **The backend could not boot without OCR configuration.**
   `config/ocr.js` threw `OcrConfigError` at module load, and `server.js` reaches it through the
   document routes. With no `OCR_*` variables, **the entire API failed to start** — appointment
   booking, the patient portal, everything.
   → The module now loads without throwing (`loadOcrConfigSafe`); `loadOcrConfig()` still throws for
   tests that assert validation. `ocrClient.extract()` fails **closed** per call with
   `ocr_not_configured`.

3. **`multer` was declared but not installed** after the merge → `npm install` in `Backend/`.

### A.3 DBML was mangled by the merge

`database/medora.dbml` kept the `Ref:` lines and `TableGroup` entries for
`patient_documents`, `patient_document_versions`, `appointment_scheduling_runs` and
`appointment_scheduling_results` — but **all four table definitions were missing**, so
`db:validate` failed with "Ref points at unknown table".

→ Restored all four blocks, bumped `EXPECTED_TABLE_COUNT` 53 → **55**.
`npm --prefix Backend run db:validate` now reports **55 DBML / 55 live, 940 checks, `[OK]`**.

### A.4 What was genuinely missing

- No unified Medical Records workspace; three sidebar entries and three pages.
- The upload screen was a **prototype**: it kept the file in React state and said
  *"Files are not sent to a server in this prototype."* It had no `document_type`-first step and
  used categories (`Medical Report | Lab Result | Imaging | Prescription | Other`) that do not match
  the backend enum.
- The Documents tab rendered **fixture documents** (`seedDocuments`).
- `?tab=` was written to the URL but never read back, so a redirect could not land on a section.
- No patient API client for documents at all.

---

## B. OCR model preservation

| Item | Before | After |
| --- | --- | --- |
| Engines | pdfplumber (digital PDF), pypdfium2 + Tesseract (scanned/image), Gemini Vision (opt-in) | **unchanged** |
| Model identifiers | `TESSERACT_LANGS=ara+eng`, `GEMINI_MODEL=gemini-3.5-flash-lite` | **unchanged** |
| Endpoint | `POST /ocr/extract` (multipart + optional `engine`) | **unchanged** |
| Response contract | `raw_text`, `lines`, `detected_doc_type`, `extracted_date` | **unchanged** |
| Headers | `X-OCR-Engine`, `X-OCR-Pages` | **unchanged** |
| Text limit | 100 000 chars | **unchanged** |
| Classifier / date extractor / text cleaner | — | **unchanged** |
| RAG chunking / embeddings | — | **unchanged** |

**No Python OCR code was modified in this task.** The only backend-side change is the fail-closed
config load described in A.2, which changes *when* a misconfiguration is reported, not what the
extraction does.

---

## C. Standalone OCR verification

| Item | Result |
| --- | --- |
| Python | 3.13.14, isolated `.venv` in `Medora-ocr-service/` |
| Port | **8001** (8000 = RAG, 8002 = Scheduler) |
| Dependencies | installed from the pinned `requirements.txt` |
| `pytest` | **22 passed, 2 skipped** |
| `GET /health` | `{"status":"ok", "version":"1.1.0", "default_engine":"tesseract", "tesseract_langs":[], "tesseract_langs_missing":["ara","eng"], "tesseract_degraded":true, "api_key_required":true, "gemini_configured":false}` |
| Service auth | 401 with no key, 401 with a wrong key |
| **Digital PDF extraction** | **200 in 99 ms**, engine `pdfplumber_digital`, 1 page, `raw_text` 136 chars, 5 ordered lines, `detected_doc_type=lab_result`, `extracted_date=2026-10-15` (normalised from `15/10/2026`) |

Row alignment is preserved — a line came back intact as
`Creatinine 1.8 mg/dL (0.6 - 1.2)`, i.e. name, value, unit and reference range stay together.

### Blocked in this environment

| Capability | Status | Reason |
| --- | --- | --- |
| Tesseract OCR (images, scanned PDFs) | **Blocked** | `tesseract` is not installed; no `ara`/`eng` packs. The service reports this itself rather than pretending. |
| Arabic OCR | **Blocked** | same |
| Gemini Vision | **Blocked** | no `GEMINI_API_KEY`; support remains in code and is never auto-selected |

The 2 skipped pytest cases are the Tesseract-dependent ones. This is why the end-to-end check uses
a **digital** PDF: it exercises the real pipeline without the missing binary.

---

## D. Database and storage

- Previous head: **022** (`022_ai_scheduling.sql`).
- New migration: **`023_patient_documents.sql`** (additive; no `BEGIN/COMMIT`; every FK is
  `ON DELETE RESTRICT` so a cited document is retired, never deleted out from under a citation).

### Tables

| Table | Purpose |
| --- | --- |
| `patient_documents` | one logical document: `patient_user_id`, `uploaded_by_user_id`, `user_selected_type` (CHECK: the four external types only), `user_selected_date`, `title`, `status`, `current_version_id`, `ocr_attempts`, `rag_attempts`, `rag_requested_at`, `rag_error_*`, `deleted_at` |
| `patient_document_versions` | immutable file version: storage provider/key, SHA-256, MIME, size, page count, `ocr_raw_text`, `ocr_lines` (jsonb), `ocr_detected_doc_type`, `ocr_extracted_date`, `ocr_engine`, `ocr_execution_id` |

Key constraints: `UNIQUE (document_id, version_number)`; `UNIQUE (document_id, id)` backing a
**composite FK** so `current_version_id` cannot point at another document's version;
`(status = 'deleted') = (deleted_at IS NOT NULL)`; a trigger that refuses edits to the file pointer,
checksum, MIME, size or version number.

`agent_executions` gained `patient_document_version_id` and a `patient_document_ocr` agent code that
is patient-scoped and consultation-free — the existing extraction codes required a reference
document version and forbade a patient, so a patient upload satisfied neither family. No fake
consultation and no fake reference document is created.

### Storage

`services/storageService.js`, provider **`local`** (default), swappable behind one interface
(`put/get/delete/exists`). Keys are server-generated from (patient, document, version); the client
never supplies a path. Files are **not** under `public/`. Production can switch provider without
touching the document service.

### Verification

```
npm --prefix Backend run db:migrate  → Applied 023, skipped 22. Database: medora_v1
npm --prefix Backend run db:validate → [OK] 55/55 tables, 940 checks
```

---

## E. Backend integration

```
Patient browser
  │ multipart: file + user_selected_type [+ user_selected_date] [+ title]
  ▼
POST /api/patient/documents     requireRole(patient) → CSRF → documentUploadLimiter → multer
  ▼
documentService.createDocument  patient id from the SESSION (never the body)
  ├─ validate type / date / magic bytes / size
  ├─ storageService.put            (SHA-256 recorded)
  ├─ INSERT document + version     (status = ocr_pending)
  └─ 202 Accepted
  ▼
documentJobRunner (PostgreSQL-backed, atomic claim)
  ├─ ocrClient.extract  → POST /ocr/extract (X-API-Key, X-Request-ID)
  ├─ persist raw_text + ordered lines + detected type + extracted date + engine
  └─ rag ingestion via the EXISTING ragClient → POST /rag/ingest  → 202
```

- **No transaction is held across OCR or RAG.** The worker claims, releases, then calls out.
- Upload returns **202** and the document is `ocr_pending` — never "processed".
- The document id is `doc:<uuid>` through the existing `ragDocumentIdentity` helper, stable across
  reprocessing.
- `user_selected_type` is authoritative; the OCR guess is stored separately and a disagreement is
  surfaced as `ocr.typeMismatch`.

### API (implemented, mounted)

| Method | Route | Guard |
| --- | --- | --- |
| POST | `/api/patient/documents` | patient + CSRF + upload limiter |
| GET | `/api/patient/documents` | patient |
| GET | `/api/patient/documents/:id` | patient (own only) |
| DELETE | `/api/patient/documents/:id` | patient + CSRF (soft delete) |
| POST | `/api/patient/documents/:id/retry` | patient + CSRF |
| GET | `/api/doctor/patients/:id/documents` | doctor + `assertCareAccess` |
| POST | `/api/doctor/patients/:id/documents` | doctor + `assertCareAccess` + upload |
| GET | `/api/doctor/documents/:id` | doctor + `assertCareAccess` |
| POST | `/api/doctor/documents/:id/retry` | doctor + `assertCareAccess` |

There is deliberately **no staff or admin document route**: the permission matrix forbids Staff from
full clinical data and Admin from clinical involvement.

**Not implemented:** original-file download. `storageService.get` exists but no route exposes the
bytes, so the UI offers no download link rather than a broken one (see L).

---

## F. Unified Medical Records frontend

### Navigation

| Before | After |
| --- | --- |
| Dashboard · Appointments · My Doctors · **Medical Records** · **Prescriptions** · **Lab Results** · Messages … | Dashboard · Appointments · My Doctors · **Medical Records** · Messages … |

Only the two duplicate entries were removed; nothing else in the sidebar changed.

### Routes

| Route | Behaviour |
| --- | --- |
| `/patient/medical-records` | canonical workspace (unchanged path) |
| `/patient/prescriptions` | **redirects** → `/patient/medical-records?tab=prescriptions` |
| `/patient/lab-results` | **redirects** → `/patient/medical-records?tab=lab-results` |
| `/patient/prescriptions/[id]`, `/patient/lab-results/[id]` | unchanged detail pages |

`MedicalRecordsModule` now **reads** `?tab=` after hydration (it previously only wrote it), so a
redirect lands on the intended section. Reading it in the initial state was avoided to prevent a
hydration mismatch.

### Sections

The workspace already had `overview · visits · prescriptions · lab-results · imaging · reports ·
documents`. Prescriptions and Lab Results were **not rewritten** — the existing experiences are
reached through those tabs, so every feature (active/historical medications, dosage, doctor
attribution, test orders, values, units, reference ranges, trends, charts, detail views) is
preserved.

### Centralised upload — the explicit UX change

One action, "Upload Medical Document", and the flow is now **type first**:

1. **Document type** — four cards: Lab Result · Prescription · Radiology Report · Medical Report.
   Nothing is preselected. `session_report` is not offered.
2. **File** — the dropzone and "Choose file" are **disabled until a type is chosen**.
3. **Document date** — optional, **blank by default**, clearable, cannot be in the future.
4. **Title** — optional, prefilled from the filename.
5. **Submit** — real `multipart/form-data` to `/api/patient/documents`; the button is disabled while
   in flight.

After acceptance the screen says *"Document uploaded … queued for reading"* with a
**"Processing document"** badge and a *View in Medical Records* action. It never claims the document
was processed or indexed.

The old prototype affordances were removed with the mock: the "simulate failure" checkbox, the
in-memory document, and the "not stored on the Medora server" notice.

### Documents tab is now real

`DocumentsView` (fixtures) is replaced by `UploadedDocumentsList`, which reads
`GET /api/patient/documents` and shows the **actual pipeline state**:

| Backend status | Label shown |
| --- | --- |
| `uploaded` | Uploaded |
| `ocr_pending` / `ocr_running` | Processing document |
| `ocr_succeeded` | Document read |
| `ocr_failed` | Unable to read document |
| `rag_pending` | Preparing document |
| `rag_indexed` | Ready |
| `rag_failed` | Processing incomplete |
| `upload_failed` | Upload failed |

Polling is 5 s, only while a row is in flight, and stops on unmount. Retry and remove are offered
only when the backend says `canRetry` / the document is live. The tab badge count comes from the real
list.

---

## G. RAG integration

The existing integration was **reused, not rebuilt**: the worker calls the same
`integrations/ragClient.js` / `medicalRagService` path with the documented envelope
(`patient_id`, `document_id=doc:<uuid>`, `uploaded_at`, `user_selected_type`,
`user_selected_date` as `null` when absent, `ocr_output{raw_text,lines,detected_doc_type,extracted_date}`).

- The browser never submits trusted `ocr_output`; the payload is built from the **persisted**
  document version.
- Type precedence: the user's choice wins; the OCR guess is kept for provenance.
- Date precedence is unchanged (user date → OCR date → text extraction → upload date in
  `Africa/Cairo`).
- `202` is recorded as **accepted**, not indexed.

### The one upstream gap (blocked, reported)

`midecalRag` exposes only `/health`, `/rag/ingest`, `/rag/ask`, `/rag/patient-summary`. There is
**no ingestion-status endpoint**, so Express cannot learn whether Qdrant finished. The document
therefore remains **`rag_pending`** after a successful acceptance.

This is reported, not hidden: the live verification prints
`[BLOCKED] RAG indexing terminal state — midecalRag exposes no status endpoint; the document stays
rag_pending by design`. Writing `rag_indexed` would be a fabrication; polling forever would be a lie
about progress.

Deletion/revocation synchronization is likewise unavailable upstream. The application soft-deletes
immediately (visibility is enforced at the API), but the vector remains until the RAG service gains a
delete endpoint. **This is a production blocker for real patient data**, and is stated as such.

---

## H. Clinical workflow compatibility

- OCR text **never** becomes a `patient_medications` row, a `test_results` value, a diagnosis, or an
  approved report. The document service writes only `patient_documents` / `patient_document_versions`
  / `agent_executions`.
- `user_selected_type` is required and constrained to the four external types; `session_report` is
  rejected by the service *and* by a DB CHECK.
- Existing prescriptions, lab orders/results, medical history, approved reports and their detail
  routes are untouched — they are reached through the same components as before.
- Doctor access uses `accessService.assertCareAccess`; a denial is audited. No fake care
  relationship is created anywhere.
- Review policy: **unresolved**. The project has no approved rule requiring clinician review before
  RAG ingestion of a patient document. The integration therefore keeps uploaded documents clearly
  distinct from approved facts and does not invent a review gate. Reported as a pending decision.

---

## I. Test results

| Command | Result |
| --- | --- |
| `Medora-ocr-service: pytest -q` | **22 passed, 2 skipped** (Tesseract-dependent) |
| `npm --prefix Backend run test:offline` | **153 passed, 0 failed** |
| `npm --prefix Backend run test:documents` (isolated `medora_test`) | **16 passed, 0 failed** |
| `npm --prefix Backend run test:storage` | **12 passed** |
| `npm --prefix Backend run db:validate` | `[OK]` 55/55, 940 checks |
| `node Backend/scripts/verify-ocr-integration.js` (live) | **18 passed, 0 failed, 1 blocked** |
| `npx tsc --noEmit` | clean |
| `npx next lint --dir src` | no warnings or errors |
| `NEXT_DIST_DIR=.next-build npx next build` | **success** — 39/39 pages; `/patient/prescriptions` and `/patient/lab-results` build as 153 B redirects, `/patient/medical-records` 31.1 kB |

Live pipeline evidence (real OCR service, real PostgreSQL, real worker, real RAG call):

```
[PASS] upload returns 202 Accepted — HTTP 202
[PASS] document starts in ocr_pending — ocr_pending
       ocr_extracted  engineUsed=pdfplumber_digital pages=1 rawTextLength=218 lineCount=7
       rag_accepted   attempt=1
[BLOCKED] RAG indexing terminal state
[PASS] OCR produced text / ordered lines
[PASS] document type detected — lab_result
[PASS] extracted date normalised to ISO — 2026-10-15
[PASS] the user's date is what was stored
[PASS] run recorded in agent_executions / no consultation / points at the version
[PASS] stored bytes match the recorded checksum
[PASS] no clinical content in audit_logs
```

---

## J. Security

| Control | State |
| --- | --- |
| OCR service auth | `X-API-Key` vs `CAREOS_API_KEY`, constant-time; 401 verified live |
| Backend → OCR | internal only; the browser never learns the URL or key |
| Browser upload | session cookie + CSRF (`verifyCsrf` before multipart parsing) |
| Patient identity | derived from the session; a body-supplied id is ignored |
| Cross-patient access | every read/retry/delete is scoped by `patient_user_id`; 404 for a foreign id |
| Doctor access | `assertCareAccess` per call; denial audited |
| Staff/Admin | no document route at all |
| Storage | private local provider, server-generated keys, no `public/`, no path from the client |
| Logging | requestId, documentId, stage, engine, pages, duration, text **length** — never bytes, text or lines |
| Audit | `agent_executions` + `audit_logs`; the live check asserts no clinical content in `audit_logs` |
| Real-patient gating | Tesseract is the default engine; Gemini is never auto-selected and is unconfigured |

Not claimed: regulatory compliance. Provider-processing approval for real documents remains an open
decision.

---

## K. Files changed

**Created**

```
src/components/patient/medical-records/UploadedDocumentsList.tsx
database/migrations/023_patient_documents.sql   (renamed from 022_patient_documents.sql)
```

**Modified**

```
Backend/config/ocr.js                     fail-closed load instead of throwing at import
Backend/services/ocrClient.js             assertConfigured() + ocr_not_configured message
Backend/scripts/verify-ocr-integration.js distinguishes [BLOCKED] from [FAIL]
Backend/scripts/validate-dbml.js          expected table count 53 -> 55
Backend/package.json                      re-registered aiScheduling + OCR suites in test:offline
database/medora.dbml                      restored 4 missing table blocks
src/lib/api/admin.ts                      requestForm() — multipart without a forced JSON Content-Type
src/lib/api/patient.ts                    document types + upload/list/get/delete/retry
src/lib/api/doctor.ts                     doctor document list/get types
src/components/patient/PatientSidebar.tsx two entries removed
src/app/patient/prescriptions/page.tsx    redirect
src/app/patient/lab-results/page.tsx      redirect
src/components/patient/medical-records/MedicalRecordsModule.tsx   ?tab= read, real documents tab
src/components/patient/medical-records/UploadDocument.tsx         type-first, real upload
next.config.mjs                           distDir override so a build never fights `next dev`
```

**Untouched:** the entire `Medora-ocr-service/` Python source, `midecalRag/`, the Scheduler
integration, `medicalRagService.js`, `ragClient.js`, and every clinical table and approval workflow.

---

## L. Remaining blockers

**Implemented and verified**

- OCR service: auth, contract, digital-PDF extraction, honest `/health`.
- Backend: upload → storage → PostgreSQL → OCR → RAG acceptance, with checksum, audit and
  `agent_executions` provenance.
- Frontend: one sidebar entry, redirects, `?tab=` deep links, type-first upload, real document list.

**Implemented but not verified in a browser**

- The upload dialog and the documents list compile, type-check, lint, and the production build
  succeeds. No authenticated click-through was performed, so treat them as *built, not
  browser-verified*.

**Blocked by the environment**

- Tesseract / Arabic OCR / scanned PDFs — no Tesseract binary or language packs.
- Gemini Vision — no API key.

**Blocked by upstream contracts**

- RAG ingestion status → documents stop at `rag_pending`.
- RAG deletion/revocation → the vector cannot be removed when a document is deleted.

**Not implemented (out of this pass)**

- Original-file download route (`storageService.get` exists; no HTTP route).
- Doctor-facing uploaded-documents UI: the routes and API client exist, but the doctor patient chart
  is still fed by `@/lib/mock/doctorPatients`, so wiring a real call there would fail on mock ids.
  The section was attempted and **reverted** rather than shipped broken.
- Patient-facing "proposed appointment" toggle (carried over from the Scheduler task).

**Unresolved clinical policy**

- Whether a patient-uploaded document requires clinician review before RAG ingestion.
- Retention/deletion policy for original files and extracted text.

**Not executed**

- Browser walkthrough, Tesseract/Gemini live tests, DB-backed `test:db`/`test:reception` suites
  (they write fixtures into the dev database).

---

## M. Build note

`npx next build` failed with
`[safe-delete][SAFE_DELETE_BULK_CONFIRM_REQUIRED] … D:\med\.next\server\app\signup.html`
because a **`next dev` server is running on port 3000** (PID 15996) and holds `.next` open; the
sandbox's safe-delete guard then refuses the bulk cleanup.

I did **not** kill the running dev server. Instead `next.config.mjs` gained
`distDir: process.env.NEXT_DIST_DIR || ".next"`, so a build can target `.next-build` and never fight
a running dev server. Default behaviour is unchanged when the variable is unset.
