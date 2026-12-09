# Medora — OCR Integration Action Plan

**Scope:** backend integration of the Optical Character Recognition system end to end —
upload → OCR extraction → validation → storage → RAG handoff — inside `Backend/`, against
the existing `Medora-ocr-service/`.

**Author role:** backend developer. **Date:** 2026-12-07.
**Status:** plan only. No code has been written; no database has been modified.

**Evidence base.** Every statement about existing behaviour cites `path:line` and was
verified by reading the file. Statements about what does *not* exist were verified by
search, not assumed. Where I am proposing something, it is labelled **[PROPOSED]**;
where a choice must be made by the team, it is labelled **[DECISION]**.

---

## 0. Definition of done

The OCR system is "fully integrated" when all of the following are true and demonstrated:

1. A patient or doctor can upload a medical document through `Backend/`, and the original
   file is durably stored with a checksum.
2. `Backend/` calls `Medora-ocr-service` `POST /ocr/extract`, receives a contract-valid
   `OcrOutput`, and stores it.
3. The **human-in-the-loop rule** holds: the user's `user_selected_type` and
   `user_selected_date` always win over the model's `detected_doc_type` /
   `extracted_date`; a disagreement is recorded, never silently applied.
4. `Backend/` forwards the merged envelope to `midecalRag` `POST /rag/ingest` and treats
   **`202 Accepted` as acceptance, not success** — it reconciles to a terminal state.
5. Failures are retryable, idempotent, and visible to the user as a real state — never as
   an empty list.
6. Authorization is enforced server-side on every read and write; a patient can never
   reach another patient's document.
7. No clinical content appears in application logs or in `audit_logs.before/after/metadata`.
8. The OCR service is not reachable unauthenticated from the internet.

**Explicit non-goals.** No frontend work (owned separately — see §11). No change to
`midecalRag` internals. No change to Report 2 / session-report ingestion beyond what §7.6
requires. No automatic diagnosis, treatment authorisation, or report approval — `AGENTS.md`
§5 forbids it and this plan does not attempt it.

---

## 1. Verified current state

### 1.1 What exists and works

**`Medora-ocr-service/` is a complete, working FastAPI service.** It is not a stub.

| Endpoint | Auth | Behaviour |
|---|---|---|
| `GET /health` | public | `{status, service, version, default_engine, gemini_configured, tesseract_langs, api_key_required, rag_ingest_url_configured}` (`app/main.py:96-107`) |
| `POST /ocr/extract` | `X-API-Key` | multipart `file` + optional `engine` form field → `200` + `OcrOutput`; response headers `X-OCR-Engine`, `X-OCR-Pages` (`app/main.py:110-170`) |
| `POST /rag/ingest` | `X-API-Key` | `IngestRequest` validator; forwards only if `RAG_INGEST_URL` is set (`app/main.py:173-246`) |
| `GET /` | public | serves `static/index.html` — a browser test UI (`app/main.py:91-93`) |

Extraction pipeline (`app/services/ocr_engine.py:276-369`):

```
detect PDF (magic bytes %PDF- | .pdf extension | content-type)      _is_pdf:268
  ├─ digital PDF  → pdfplumber.extract_text(layout=False), per page  _extract_digital_pdf_lines:242
  │                 engine_used = "pdfplumber_digital"                (skipped if engine=gemini)
  └─ scanned PDF  → pypdfium2 render at PDF_RENDER_DPI (220)          _render_pdf_to_images:256
                    → per page: Gemini Vision OR Tesseract
image            → PIL open → Gemini Vision OR Tesseract
then:  detect_document_type(raw)  →  extract_document_date(raw, lines)
       clean_and_organize_lines(lines, doc_type)  →  raw_text = "\n".join(cleaned)
       enforce 1 ≤ len(raw_text) ≤ 100_000
```

Quality details worth preserving, because they are the reason the service is usable:

* **Tesseract line reconstruction** (`ocr_engine.py:106-161`) uses
  `image_to_data` and buckets tokens by `(block_num, par_num, line_num)`, sorting each
  bucket by `left`. This is exactly the horizontal row-grouping the RAG contract demands
  ("group words sharing the same horizontal Y-axis level into a single left-to-right
  line"). Tokens with `conf < 15` are dropped; if that empties the result it falls back to
  `image_to_string`.
* **Language resolution** (`ocr_engine.py:95-103`) intersects the requested
  `TESSERACT_LANGS` (`ara+eng`) with what is actually installed, then falls back to `eng`,
  then to any available language. It degrades instead of failing.
* **Noise filtering** (`text_cleaner.py`) strips Egyptian clinic administrative clutter —
  booking phones, WhatsApp, hotlines, working hours, addresses, landmarks, URLs, page
  counters — while `_CLINICAL_KEEP_RE` protects any line carrying a clinical signal
  (`rx`, `mg/dl`, `diagnosis`, `الاسم`, `التشخيص`, …). If filtering would remove
  everything, it returns the **unfiltered** lines, so `raw_text` can never become empty
  through cleaning alone.
* **Date extraction** (`date_extractor.py`) normalises Arabic-Indic and Persian digits,
  handles ISO / Egyptian day-first / named-month forms in Arabic and English, prefers lines
  labelled as report/collection/visit date, and skips DOB lines. Year range is clamped to
  1950–2099.
* **Classifier** (`classifier.py`) is a weighted bilingual keyword scorer over the four
  types, returning `None` below a score of 3 rather than guessing.
* **Docker image** (`Dockerfile`) installs `tesseract-ocr`, `tesseract-ocr-ara`,
  `tesseract-ocr-eng`, `libgl1`, `libglib2.0-0` on `python:3.11-slim`.
* **Contract tests** exist: `tests/test_contract.py` (256 lines) covers health, the
  classifier across all four types plus `None` in both languages, date extraction, the
  cleaner, and live OCR against synthetic rendered images.

### 1.2 What does not exist — the actual work

Each of these was searched for and confirmed absent.

| Gap | Evidence | Consequence |
|---|---|---|
| **No patient medical-document table** | Full table inventory across migrations 001–020 and `medora.dbml` (51 tables) contains no patient document entity. `reference_documents` is knowledge-base-only and carries **no `patient_id` by design** (`012_reference_knowledge.sql:16-19`) | There is nowhere to store an uploaded patient document or its OCR output |
| **No multipart parsing in `Backend/`** | `server.js:64-66` registers only `cookieParser`, `express.json()`, `express.urlencoded()`. No `multer`, `busboy`, or `formidable` in `Backend/package.json` | A file cannot be uploaded at all |
| **No object storage** | No S3/AWS/MinIO/Cloudinary/Azure/supabase-storage reference anywhere in `Backend/`. `storage_provider` / `storage_key` are **client-supplied free text** (`consultationService.js:307`, `referenceService.js:119`) — the backend never touches the bytes | The original file has no durable home; `storage_key` is currently an unverifiable string |
| **No OCR client** | The only outbound HTTP in the entire backend is `emailService.js:112` → `fetch("https://api.resend.com/emails")` | `Backend/` cannot call the OCR service |
| **No RAG client** | Same search; no `rag/ingest`, `rag/ask`, `X-API-Key`, or `:8000` reference in `Backend/` | `Backend/` cannot call `midecalRag` |
| **`express.json()` has no size limit set** | `server.js:65` — default is 100 kb | Irrelevant for multipart, but a trap if anyone tries to base64 a file into JSON |
| **No job/queue mechanism** | No BullMQ, no `pg-boss`, no cron, no worker file. `agent_executions` is a *record*, not a runner | Long OCR work has nowhere to run asynchronously |

### 1.3 Three findings that change the plan

**F1 — `agent_executions` cannot record a patient-document OCR run. This is a hard
database constraint, not a preference.**

The extraction family is defined by four CHECK constraints
(`008_consultations_transcripts.sql:308-322`):

```sql
CONSTRAINT agent_executions_extraction_source_check
    CHECK ((agent_code IN ('ocr_extraction','digital_text_extraction'))
           = (reference_document_version_id IS NOT NULL)),
CONSTRAINT agent_executions_extraction_engine_check
    CHECK (agent_code NOT IN ('ocr_extraction','digital_text_extraction')
           OR engine IS NOT NULL),
CONSTRAINT agent_executions_extraction_no_patient_check
    CHECK (agent_code NOT IN ('ocr_extraction','digital_text_extraction')
           OR patient_user_id IS NULL),          -- ← forbids a patient
CONSTRAINT agent_executions_extraction_no_consultation_check
    CHECK (agent_code NOT IN ('ocr_extraction','digital_text_extraction')
           OR consultation_id IS NULL),
-- and the clinical family:
CONSTRAINT agent_executions_consultation_required_check
    CHECK (agent_code IN ('ocr_extraction','digital_text_extraction')
           OR consultation_id IS NOT NULL);      -- ← demands a consultation
```

A patient uploading a lab result has a **patient** but **no consultation**. It therefore
satisfies neither family: it cannot use `ocr_extraction` (patient must be NULL), and it
cannot use any clinical code (consultation must be NOT NULL). **The existing envelope
cannot represent the primary OCR use case.** See §5.2 for the two ways out.

**F2 — the OCR service's `/rag/ingest` cannot carry a session report.**
`schemas.py:86-89` types `user_selected_type` as `AllowedDocType`, a `Literal` of exactly
four values — `lab_result`, `prescription`, `radiology`, `medical_report`. There is **no
`session_report`**. Worse, `_validate_payload_exclusivity` (`schemas.py:115-123`) only
enforces "exactly one of `ocr_output` / `session_report_data`", so a request with
`session_report_data` **and** a four-value `user_selected_type` passes the OCR validator
and is then rejected downstream by the real RAG service. **Report 2 must go to
`midecalRag` directly, never through the OCR service.** The OCR service's `/rag/ingest` is
a contract *tester*; `Backend/` must not use it as a production hop.

**F3 — `extracted_date` can leave the OCR service as a non-ISO string.**
`ocr_engine.py:233-238`: for the Gemini path,
`extracted_date = extract_document_date(date_str) or date_str`. If
`extract_document_date` returns `None`, the **raw model string is passed through
unvalidated**. `OcrOutput.extracted_date` (`schemas.py:63-66`) has no format validator. The
RAG resolver tolerates `dd/mm/yyyy` and `dd-mm-yyyy`, but any other garbage becomes a
`doc_date` candidate. `Backend/` must normalise before forwarding — never trust it.

### 1.4 Security defects in the OCR service as shipped

These are not style issues; they must be fixed before the service holds real patient data.

| # | Defect | Location | Impact |
|---|---|---|---|
| **S1** | `CAREOS_API_KEY` is **optional**. `_check_api_key` returns `None` — i.e. allows the request — whenever `settings.api_key` is empty (`main.py:84-88`) | `main.py:84-88` | With the shipped `.env.example` (`CAREOS_API_KEY=`), **`POST /ocr/extract` is completely unauthenticated**. Anyone who can reach the port can OCR arbitrary documents |
| **S2** | `CORSMiddleware` is `allow_origins=["*"]` **with** `allow_credentials=True` (`main.py:42-48`) | `main.py:42-48` | A wildcard origin with credentials is rejected by browsers, but the combination signals the intent is wrong and will break the moment a specific origin is added |
| **S3** | A browser test UI is served publicly at `GET /` (`main.py:91-93`), and `/static` is mounted unconditionally (`main.py:249-250`) | `main.py:91-93, 249-250` | An unauthenticated page that uploads documents. Must be disabled outside local development |
| **S4** | No rate limiting anywhere | whole app | OCR is CPU-bound (Tesseract) or credit-billed (Gemini). Trivially abused for resource exhaustion or cost |
| **S5** | No request correlation ID, no structured logging | whole app | A failure cannot be traced across `Backend/` → OCR → RAG |
| **S6** | `requirements.txt` uses `>=` with no lockfile | `requirements.txt` | Non-reproducible builds; a minor bump can change OCR behaviour |
| **S7** | Gemini Vision receives the **raw patient document image** (`ocr_engine.py:164-239`) | `ocr_engine.py:197-211` | **PHI leaves the system to a third party.** This is a compliance decision, not a technical one — see §2 D6 |
| **S8** | Errors return `str(exc)` to the client (`main.py:72`, `main.py:223-226`) | `main.py:72` | Internal paths, library versions and upstream response bodies leak to the caller |
| **S9** | The whole file is read into memory before the size check (`main.py:124-126`) | `main.py:124` | A 20 MB cap is enforced *after* the bytes are already resident; concurrent uploads multiply memory |

---

## 2. Blocking decisions

These must be answered before P1 starts. Each has a recommendation so the work is not
stalled, but D1, D2 and D6 are genuinely consequential.

### D1 — Where do the original files live? **[DECISION — blocking]**

There is no storage layer. Options:

| Option | Pros | Cons |
|---|---|---|
| **A. S3-compatible object storage** (AWS S3 / MinIO / Cloudflare R2) — *recommended* | Durable, presigned URLs, works across the two developers' machines, matches the existing `storage_provider` + `storage_key` columns | Needs credentials and a bucket; adds an SDK |
| B. Local disk under `Backend/storage/` | Zero dependencies; good for local dev | Not durable, not shared, cannot be used behind a load balancer, and a path-traversal bug becomes a file-disclosure bug |
| C. PostgreSQL `bytea` | Single system of record, transactional | Bloats the DB, no streaming, poor for 20 MB files |

**Recommendation: A**, with a `storageService` interface and a local-disk implementation
behind the same interface for development and tests. **Do not ship B to production.**

### D2 — Synchronous or asynchronous OCR? **[DECISION — blocking]**

Measured worst cases from the code: Tesseract on a multi-page scanned PDF renders at
220 DPI and OCRs page by page (`ocr_engine.py:312-326`); Gemini has a **45 s timeout per
page** (`ocr_engine.py:214`). A 6-page scanned PDF through Gemini is ~4.5 minutes. An
HTTP request cannot hold that.

**Recommendation: asynchronous.** Upload returns `202` with a document id and a
`processing` status; a worker performs OCR; the client polls or the UI refreshes. This
also matches the RAG service, which is already asynchronous (`202` + `BackgroundTasks`).

**Consequence:** a job runner is required (§5.4). This is the largest single piece of new
infrastructure in the plan.

### D3 — How is a patient-document OCR run recorded? **[DECISION]**

Given F1, two options — detailed in §5.2. **Recommendation: Option A** (extend
`agent_executions` with a new `agent_code` via migration 021), because it reuses the
existing idempotency key, attempt number, retry linkage, model/prompt provenance,
input/output hashes and error fields rather than reimplementing them.

### D4 — Who calls the RAG service? **[DECISION]**

**Recommendation: `Backend/` calls `midecalRag` directly.** The RAG integration guide
states the platform runs on a single-source-of-truth principle so the main database and
Qdrant never diverge, and the Backend is the orchestrator that mints `patient_id` and
`document_id`. The OCR service's `/rag/ingest` must not be a production hop (F2).

### D5 — Retention and deletion of originals **[DECISION]**

`AGENTS.md` §6 requires preserving clinical history and approval data rather than
blanket CASCADE, and the RAG guide requires the Backend to notify RAG on deletion so the
stores stay in sync. **Recommendation:** soft-delete the document row
(`status='deleted'`, `deleted_at`), keep the audit trail, delete the object and the Qdrant
points asynchronously, and record both. Never hard-delete a row that has been cited.

### D6 — Is Gemini Vision permitted for patient documents? **[DECISION — compliance]**

`OCR_ENGINE=auto` selects Gemini **whenever `GEMINI_API_KEY` is set**
(`ocr_engine.py:291-293`). That sends a patient's medical document to Google.

**Recommendation:** default to `tesseract` for patient documents; enable Gemini only for
the **reference knowledge base** (staff/admin-uploaded, non-patient material), or only
under an explicit per-upload consent flag. This must be a team/compliance decision, not a
default inherited from `.env.example`.

### D7 — Which upload surfaces exist? **[DECISION]**

The References show patients and doctors uploading. **Recommendation:** both —
`POST /api/patient/documents` (own documents only) and
`POST /api/doctor/patients/:id/documents` (requires care access). Staff and Admin get
**no** upload path, matching the permission matrix (Staff cannot access full clinical
data; Admin has no clinical involvement).

---

## 3. Target architecture

```
┌──────────────┐   multipart    ┌───────────────────────────────────────────────┐
│  Next.js UI  │ ─────────────► │                  Backend/                      │
│  (Omar)      │                │                                                │
└──────────────┘                │  routes/patientDocumentsRoutes.js              │
                                │  routes/doctorDocumentsRoutes.js               │
                                │        │                                       │
                                │        ▼                                       │
                                │  services/documentService.js   (orchestrator)  │
                                │    ├─ storageService.js       → object store   │
                                │    ├─ ocrClient.js            → OCR service    │
                                │    ├─ ragClient.js            → midecalRag     │
                                │    └─ documentJobRunner.js    (async worker)   │
                                │        │                                       │
                                │        ▼                                       │
                                │  PostgreSQL: patient_documents                 │
                                │              patient_document_versions         │
                                │              agent_executions (new code)       │
                                │              audit_logs                        │
                                └───────┬───────────────────────────┬───────────┘
                                        │ X-API-Key                 │ X-API-Key
                                        ▼                           ▼
                        ┌───────────────────────────┐   ┌───────────────────────┐
                        │  Medora-ocr-service       │   │  midecalRag           │
                        │  POST /ocr/extract        │   │  POST /rag/ingest     │
                        │  → OcrOutput              │   │  → 202 processing     │
                        └───────────────────────────┘   └───────────────────────┘
```

**Trust boundary.** The browser never talks to the OCR service or the RAG service. Both
are reachable only from `Backend/`, authenticated with `X-API-Key`. `Backend/` is the only
component that mints `patient_id` / `document_id` and the only component that authorises
access. This is required by the RAG audit's G13: `patient_id` ownership is **never
verified** by the RAG service, so `Backend/`'s authorisation is the *only* control.

---

## 4. Phase plan

Phases are ordered by dependency. P0 blocks everything. P1 and P2 are independent of each
other and can run in parallel. Sizes are S / M / L, not hours.

| Phase | Title | Size | Depends on |
|---|---|---|---|
| **P0** | Decisions and environment | S | — |
| **P1** | Harden the OCR service | M | P0 |
| **P2** | Backend OCR client | M | P0 |
| **P3** | Data model — migration 021 | M | P0, D3 |
| **P4** | Storage layer | M | D1 |
| **P5** | Upload API + orchestration | L | P2, P3, P4 |
| **P6** | RAG handoff + reconciliation | M | P5 |
| **P7** | Verification, observability, rollout | M | P6 |

---

### P0 — Decisions and environment

**Tasks**

1. Record answers to D1–D7. Write them into `AGENTS.md` or a decisions file — an
   unrecorded decision will be re-litigated.
2. Provision the object-storage bucket (if D1=A) and obtain credentials.
3. Decide the OCR service's deployment target: host/port, and whether it runs in Docker
   (recommended — the `Dockerfile` already installs Tesseract with `ara`+`eng`).
4. Generate two secrets: `CAREOS_API_KEY` (Backend → OCR) and `RAG_API_KEY`
   (Backend → RAG). **Never commit them.**
5. Confirm Tesseract availability in the target environment:
   `tesseract --list-langs` must include `ara` and `eng`. The OCR service degrades to
   `eng` silently if `ara` is missing (`ocr_engine.py:95-103`) — that would silently
   destroy Arabic OCR quality.
6. Confirm the RAG service's required env (`RAG_API_KEY`, `QDRANT_URL`,
   `OPENROUTER_API_KEY`) — it refuses to start without all three.

**Acceptance:** a written decisions record; secrets in `Backend/.env` and
`Medora-ocr-service/.env`; `curl /health` on both services returns 200.

> **Trap from project history:** `Backend/.env` is untracked and **has silently reverted
> once**. Verify `OCR_SERVICE_URL` / `CAREOS_API_KEY` are present before trusting any
> OCR result. And nodemon's `*.*` watch glob skips dotfiles — editing `Backend/.env` does
> **not** restart the API. `touch Backend/server.js`.

---

### P1 — Harden the OCR service

No `Backend/` changes. The goal is that the service is safe to hold patient data.

**Tasks**

| # | Task | File | Detail |
|---|---|---|---|
| 1.1 | Make `CAREOS_API_KEY` **mandatory** | `app/config.py`, `app/main.py` | Fail startup when empty. Fixes **S1**. Remove the "optional" branch in `_check_api_key` |
| 1.2 | Fix CORS | `app/main.py:42-48` | Replace `allow_origins=["*"]` with an explicit allowlist from env; drop `allow_credentials` unless a browser is genuinely a client (it is not — the Backend is). Fixes **S2** |
| 1.3 | Disable the test UI outside dev | `app/main.py:91-93, 249-250` | Gate `GET /` and the `/static` mount behind `APP_ENV=development`. Fixes **S3** |
| 1.4 | Add rate limiting | new `app/api/ratelimit.py` or `slowapi` | Per-key sliding window; OCR is expensive. Fixes **S4** |
| 1.5 | Add `X-Request-ID` + structured logging | new `app/logging_config.py` | Echo a sanitised request id; log method/path/status/duration only — **never document text**. Mirrors `midecalRag`'s approach. Fixes **S5** |
| 1.6 | Validate `extracted_date` to ISO | `app/schemas.py` | Add a field validator: accept `YYYY-MM-DD`, `dd/mm/yyyy`, `dd-mm-yyyy`; normalise to ISO; **else `None`**. Fixes **F3** |
| 1.7 | Stop leaking exception text | `app/main.py:72, 223-226` | Log the detail server-side; return a generic message. Fixes **S8** |
| 1.8 | Stream the upload to a size check | `app/main.py:124-126` | Read in chunks and abort past `MAX_UPLOAD_MB` before buffering everything. Fixes **S9** |
| 1.9 | Enforce a MIME + magic-byte allowlist | `app/main.py` / `ocr_engine.py` | PNG, JPEG, WEBP, TIFF, PDF. Reject on magic bytes, not on the client-supplied `content_type` |
| 1.10 | Add a page-count cap | `ocr_engine.py:256-265` | A 500-page PDF at 220 DPI will exhaust memory. Cap pages (e.g. 50) and reject with a clear error |
| 1.11 | Make the Gemini engine opt-in per request | `ocr_engine.py:291-293` | Do not let `auto` silently select Gemini for patient documents. Implements **D6** |
| 1.12 | Pin dependencies | `requirements.txt` | Pin exact versions; add a lockfile. Fixes **S6** |
| 1.13 | Document multi-page type/date behaviour | `ocr_engine.py:319-326` | `gemini_type`/`gemini_date` take the **first non-null across pages**. That is a real semantic choice; document it and add a test |
| 1.14 | Extend tests | `tests/test_contract.py` | Auth required; bad key → 401; oversized → 413; bad MIME → 400; `extracted_date` normalisation; multi-page; engine selection honours D6 |

**Acceptance**

* With `CAREOS_API_KEY` unset the service **refuses to start**.
* `curl -X POST /ocr/extract` without the header → `401`; with a wrong key → `401`.
* `GET /` returns 404 in production mode.
* A 25 MB upload → `413` without the process spiking.
* A document whose only date is `15/10/2026` yields `extracted_date == "2026-10-15"`.
* `pytest` passes, including the new cases.

**Do not** change the `OcrOutput` field names or the `lines` semantics. They are a frozen
cross-team contract.

---

### P2 — Backend OCR client

A typed, testable client. No database, no routes yet.

**New files**

```
Backend/config/ocr.js                     # env + fail-fast validation
Backend/services/ocrClient.js             # the client
Backend/tests/ocrClient.test.js           # unit tests against a stub server
```

**`config/ocr.js`** — read and validate:

```
OCR_SERVICE_URL        required, e.g. http://127.0.0.1:8001
OCR_SERVICE_API_KEY    required
OCR_TIMEOUT_MS         default 120000
OCR_MAX_BYTES          default 20 * 1024 * 1024   (must match OCR MAX_UPLOAD_MB)
OCR_MAX_RETRIES        default 2
```

Fail fast at module load if `OCR_SERVICE_URL` or `OCR_SERVICE_API_KEY` is missing. Follow
the existing pattern: `serviceAuth.js` fails closed when `AGENT_SERVICE_TOKEN` is unset.

> **Port note.** `midecalRag` binds `127.0.0.1:8000` (`RAG_ARCHITECTURE_AUDIT.md` §1.2)
> and the OCR `Dockerfile` exposes `8000`. **They collide.** Give the OCR service a
> distinct port (8001) and make both URLs explicit env vars — never hardcode.

**`services/ocrClient.js`** — contract:

```js
/**
 * @param {object} args
 * @param {Buffer} args.fileBytes
 * @param {string} args.filename
 * @param {string} args.mimeType
 * @param {'auto'|'tesseract'|'gemini'} [args.engine]
 * @param {string} args.requestId        // propagated as X-Request-ID
 * @returns {Promise<{ output: OcrOutput, engineUsed: string, pages: number }>}
 * @throws {OcrError}  with .code and .retryable
 */
async function extract({ fileBytes, filename, mimeType, engine, requestId });
```

Implementation notes:

* Use Node's global `fetch` + `FormData` + `Blob` (Node 18+; Express 5.3 already requires
  it). **Do not add `axios` or `form-data`** — `emailService.js:112` already uses global
  `fetch`, so this stays consistent.
* `AbortSignal.timeout(OCR_TIMEOUT_MS)` for the timeout.
* Send `X-API-Key` and `X-Request-ID`.
* **Never log `raw_text`, `lines`, or the file bytes.** Log `documentId`, `requestId`,
  `engineUsed`, `pages`, `durationMs`, `rawTextLength`.
* Parse `X-OCR-Engine` and `X-OCR-Pages` response headers.
* Validate the response shape before returning — do not let a malformed upstream body
  become a downstream crash.

**Error taxonomy** — map the service's codes to typed, retryable errors:

| Upstream | `OcrError.code` | Retryable | User-facing meaning |
|---|---|---|---|
| `400 empty_text` | `ocr_empty_text` | no | "We couldn't read any text from this file." |
| `400 invalid_request` | `ocr_invalid_document` | no | "This file type isn't supported, or the file is damaged." |
| `401 unauthorized` | `ocr_unauthorized` | no | Configuration error — alert, do not retry |
| `413 text_too_large` | `ocr_too_large` | no | "This document is too large." |
| `429` | `ocr_rate_limited` | **yes** | Back off, honour `Retry-After` |
| `5xx` | `ocr_upstream_error` | **yes** | Transient |
| timeout / network | `ocr_unreachable` | **yes** | Transient |
| malformed body | `ocr_bad_response` | **yes** | Transient |

Retry **only** the retryable rows, with exponential backoff and jitter. A `400` must never
be retried — it will fail identically and waste CPU.

**Acceptance:** unit tests against a stub HTTP server cover every row of the taxonomy,
plus timeout, plus "no clinical content in logs".

---

### P3 — Data model (migration 021)

**This is the phase that needs approval.** `AGENTS.md` §6: migrations 001/002/003 must not
be edited; new schema changes require new numbered migrations **after approval**. All new
work is additive.

#### 5.2 The `agent_executions` problem (D3)

**Option A — extend `agent_executions` (recommended).** Add one `agent_code` and adjust
exactly two CHECKs:

```sql
-- 1. widen the code vocabulary (additive)
ALTER TABLE agent_executions
  DROP CONSTRAINT agent_executions_agent_code_check,
  ADD CONSTRAINT agent_executions_agent_code_check
    CHECK (agent_code IN (
      'speech_to_text',
      'agent_1_report_generation',
      'agent_2_profile_organization',
      'agent_3_follow_up_scheduling',
      'ocr_extraction',
      'digital_text_extraction',
      'patient_document_ocr'          -- NEW
    ));

-- 2. the new code is patient-scoped and has no consultation
ALTER TABLE agent_executions
  DROP CONSTRAINT agent_executions_consultation_required_check,
  ADD CONSTRAINT agent_executions_consultation_required_check
    CHECK (agent_code IN ('ocr_extraction','digital_text_extraction','patient_document_ocr')
           OR consultation_id IS NOT NULL);
```

Verify the other three extraction CHECKs are unaffected: the new code is **not** in
`('ocr_extraction','digital_text_extraction')`, so `extraction_source_check` (which is an
`IN (...) = (col IS NOT NULL)` equivalence) does not constrain it,
`extraction_no_patient_check` does not forbid a patient, and
`extraction_no_consultation_check` does not forbid a null consultation. Then add a
nullable FK so the run points at its document:

```sql
ALTER TABLE agent_executions
  ADD COLUMN patient_document_version_id UUID NULL
    REFERENCES patient_document_versions (id) ON DELETE RESTRICT;

ALTER TABLE agent_executions
  ADD CONSTRAINT agent_executions_patient_document_source_check
    CHECK ((agent_code = 'patient_document_ocr') = (patient_document_version_id IS NOT NULL));
```

This reuses idempotency (`(agent_code, idempotency_key, attempt_number)` unique),
`attempt_number`, `retry_of_execution_id`, `model_provider` / `model_name` /
`model_version` / `prompt_version`, `input_hash` / `output_hash`, `error_code` /
`error_message` — all already present.

**Option B — a dedicated `patient_document_ocr_runs` table.** Cleaner separation, no
touching a shared envelope, but re-implements idempotency, retry linkage and provenance.

**Recommendation: A.** Option B's only advantage is not widening a CHECK, which is a
routine additive migration.

#### 5.3 Proposed tables **[PROPOSED]**

```sql
-- One logical document, owned by a patient.
CREATE TABLE patient_documents (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    patient_user_id    UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    uploaded_by_user_id UUID NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    user_selected_type VARCHAR(20) NOT NULL
        CHECK (user_selected_type IN ('lab_result','prescription','radiology','medical_report')),
    user_selected_date DATE NULL,
    title              VARCHAR(300) NULL,
    status             VARCHAR(20) NOT NULL DEFAULT 'uploaded'
        CHECK (status IN ('uploaded','ocr_pending','ocr_running','ocr_succeeded',
                          'ocr_failed','rag_pending','rag_indexed','rag_failed','deleted')),
    current_version_id UUID NULL,          -- FK added after versions table
    deleted_at         TIMESTAMPTZ NULL,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_patient_documents_current
    ON patient_documents (id) WHERE current_version_id IS NOT NULL;

-- Immutable file version + its OCR result.
CREATE TABLE patient_document_versions (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    document_id           UUID NOT NULL REFERENCES patient_documents (id) ON DELETE RESTRICT,
    version_number        INTEGER NOT NULL CHECK (version_number > 0),
    file_storage_provider VARCHAR(50) NOT NULL,
    file_key              TEXT NOT NULL,
    file_checksum_sha256  CHAR(64) NOT NULL CHECK (file_checksum_sha256 ~ '^[0-9a-f]{64}$'),
    mime_type             VARCHAR(100) NOT NULL,
    file_size_bytes       BIGINT NOT NULL CHECK (file_size_bytes > 0),
    page_count            INTEGER NULL,

    -- OCR output, exactly the contract fields
    ocr_raw_text          TEXT NULL,
    ocr_lines             JSONB NULL,          -- array of strings
    ocr_detected_doc_type VARCHAR(20) NULL
        CHECK (ocr_detected_doc_type IS NULL
               OR ocr_detected_doc_type IN ('lab_result','prescription','radiology','medical_report')),
    ocr_extracted_date    DATE NULL,
    ocr_engine            VARCHAR(40) NULL,
    ocr_execution_id      UUID NULL REFERENCES agent_executions (id) ON DELETE RESTRICT,
    ocr_error_code        VARCHAR(80) NULL,
    ocr_error_message     TEXT NULL,

    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (document_id, version_number)
);
```

Design notes:

* **`user_selected_type` is `NOT NULL` and has no `session_report`.** The RAG contract
  makes `session_report` Backend-only; a browser must never be able to select it.
* **`ocr_detected_doc_type` and `ocr_extracted_date` are stored separately from
  `user_selected_type` / `user_selected_date`.** This is what makes the human-in-the-loop
  rule auditable: both the model's guess and the user's decision are retained, and a
  disagreement is visible rather than lost.
* **`ON DELETE RESTRICT` everywhere.** `AGENTS.md` §6: preserve clinical history; no
  blanket CASCADE.
* **`ocr_raw_text` is clinical content.** It must never be copied into
  `audit_logs.before/after/metadata` or application logs.

**Also required**

1. Bump `EXPECTED_TABLE_COUNT` in `Backend/scripts/validate-dbml.js:34` from **51** to
   **53**. It is hardcoded and `npm run db:validate` will fail otherwise.
2. Add both tables to `database/medora.dbml` in the right `TableGroup` — `db:validate`
   checks the DBML table set equals the live set, and every table belongs to exactly one
   group.
3. Extend `Backend/tests/schema-v2.test.js` (it runs in one rolled-back transaction
   against the real DB) with: both tables exist; the `user_selected_type` CHECK rejects
   `session_report`; the new `agent_code` is accepted; the two adjusted CHECKs still
   reject their old violations.
4. **No `BEGIN`/`COMMIT` in the migration file** — the runner owns the transaction
   (`scripts/migrate.js`). Include a header comment in the style of migrations 011/020
   explaining what the file must not do.

**Acceptance:** `npm run db:migrate` applies cleanly; `npm run db:validate` passes;
`npm run test:schema` passes with the new assertions.

---

### P4 — Storage layer

**New files**

```
Backend/services/storageService.js
Backend/tests/storageService.test.js
```

Interface:

```js
async function put({ buffer, mimeType, keyHint })  // → { provider, key, checksumSha256, sizeBytes }
async function get({ provider, key })               // → Buffer
async function getSignedUrl({ provider, key, ttlSeconds })
async function remove({ provider, key })            // idempotent
```

Requirements:

* **Checksum computed on write**, stored in `file_checksum_sha256`. This is the only way
  to prove the bytes the OCR service saw are the bytes that were stored.
* **Server-generated keys** — never accept a path from the client. Use
  `patients/<patientId>/documents/<documentId>/v<version>` so a traversal attempt is
  structurally impossible.
* **MIME + magic-byte validation on write.** Reject anything not PNG / JPEG / WEBP / TIFF
  / PDF. Do not trust `Content-Type`.
* **Size cap** matching the OCR service's `MAX_UPLOAD_MB`.
* **Provider abstraction** so local disk can back development and tests while S3 backs
  production (D1).
* `remove` is idempotent — a retry must not fail because the object is already gone.

**Acceptance:** round-trip test (put → get → checksum matches); rejects a `.exe` renamed
to `.pdf`; rejects an oversized buffer; `remove` twice succeeds.

---

### P5 — Upload API and orchestration

**New files**

```
Backend/routes/patientDocumentsRoutes.js
Backend/routes/doctorDocumentsRoutes.js
Backend/controllers/documentController.js
Backend/services/documentService.js
Backend/services/documentJobRunner.js
Backend/utils/documentSerializers.js
Backend/tests/documents.test.js
```

**Endpoints**

| Method | Path | Role | Purpose |
|---|---|---|---|
| `POST` | `/api/patient/documents` | patient | Upload own document (multipart) |
| `GET` | `/api/patient/documents` | patient | List own documents |
| `GET` | `/api/patient/documents/:id` | patient | Detail + OCR status + OCR text |
| `DELETE` | `/api/patient/documents/:id` | patient | Soft-delete own document |
| `POST` | `/api/doctor/patients/:id/documents` | doctor | Upload for a patient under care |
| `GET` | `/api/doctor/patients/:id/documents` | doctor | List a patient's documents |
| `GET` | `/api/doctor/documents/:id` | doctor | Detail (requires care access) |

**No staff or admin upload path** (D7). The permission matrix forbids Staff from full
clinical data and Admin from clinical involvement.

**Request (multipart/form-data)**

| Field | Required | Validation |
|---|---|---|
| `file` | yes | ≤ `OCR_MAX_BYTES`; MIME + magic bytes |
| `user_selected_type` | **yes** | one of the 4 types — **never `session_report`** |
| `user_selected_date` | no | strict `YYYY-MM-DD`; must not be in the future |
| `title` | no | ≤ 300 chars |

`user_selected_type` is **mandatory**. The RAG contract's human-in-the-loop principle is
that the user's confirmed choice is the basis of storage; making it optional would let the
model's guess become the record.

**Upload flow (synchronous part — must be fast)**

```
1. requireAuth + requireRole + verifyCsrf + rate limiter (new documentUploadLimiter)
2. Validate fields and file (size, MIME, magic bytes)
3. Assert authorization:
     patient → assertPatientOwnership(ctx, patientUserId)
     doctor  → accessService.assertCareAccess(pool, ctx, patientUserId)
4. withTransaction:
     INSERT patient_documents (status 'uploaded')
     INSERT patient_document_versions (version 1, storage fields)
     UPDATE patient_documents SET current_version_id
     auditService.recordMutation(... 'document.uploaded', category 'clinical_access')
5. storageService.put(...)        ← outside the transaction: object I/O must not hold a DB lock
6. Enqueue the OCR job
7. 202 { document: { id, status: 'ocr_pending' } }
```

Step 5 outside the transaction is deliberate. Holding a database transaction across a
network write to object storage is how connection pools die. If the upload succeeds and
the transaction has already committed, the row exists with a `file_key` that resolves —
which is the recoverable ordering. If storage fails, mark the document
`upload_failed` and let the user retry.

**OCR job (asynchronous — D2)**

```
documentJobRunner:
  claim a document in 'ocr_pending'  (SELECT ... FOR UPDATE SKIP LOCKED)
  → status 'ocr_running'
  → storageService.get(file_key)
  → verify checksum matches file_checksum_sha256   ← refuse to OCR bytes that changed
  → ocrClient.extract({ fileBytes, filename, mimeType, requestId })
  → validate OcrOutput shape
  → normalise extracted_date to ISO or null         ← F3
  → withTransaction:
       UPDATE patient_document_versions SET ocr_* fields, ocr_execution_id
       UPDATE patient_documents SET status 'ocr_succeeded'
       INSERT agent_executions (agent_code 'patient_document_ocr', status 'succeeded',
                               engine = X-OCR-Engine, input_hash, output_hash,
                               idempotency_key, attempt_number, patient_document_version_id)
       auditService.recordMutation('document.ocr_completed')
  → on failure: status 'ocr_failed', error_code, error_message, agent_executions status 'failed'
  → enqueue the RAG job (P6)
```

Use `SELECT ... FOR UPDATE SKIP LOCKED` so two workers cannot claim the same document and
a stuck row does not block the queue.

**Retry policy:** `ocr_unreachable`, `ocr_upstream_error`, `ocr_rate_limited`,
`ocr_bad_response` → retry with exponential backoff, max 3 attempts, recording
`attempt_number` and `retry_of_execution_id`. Terminal codes (`ocr_empty_text`,
`ocr_invalid_document`, `ocr_too_large`) → no retry, surface to the user.

**Idempotency:** derive `idempotency_key` from
`(patient_document_version_id, file_checksum_sha256)`. The unique index on
`(agent_code, idempotency_key, attempt_number)` makes a duplicate run a `409`, not a
duplicate row. A re-upload of the same bytes to the same document creates **version 2**,
never a second version 1.

**Acceptance**

* Upload a PNG as a patient → `202`, document appears with `ocr_pending`, then
  `ocr_succeeded` with non-empty `ocr_raw_text` and `ocr_lines`.
* Upload with `user_selected_type=session_report` → `400`.
* Upload as patient B for patient A's document id → `403`/`404`, and a denial is audited
  via `accessService.denyAndAudit`.
* Upload a 25 MB file → `413` before any storage write.
* Kill the worker mid-OCR → the document stays `ocr_running` and is recoverable; no
  duplicate `agent_executions` row on restart.
* Application logs contain no `raw_text`.

---

### P6 — RAG handoff and reconciliation

**New files**

```
Backend/config/rag.js
Backend/services/ragClient.js
Backend/tests/ragClient.test.js
```

**Envelope** — exactly the RAG contract, with the human-in-the-loop rule applied:

```json
{
  "patient_id": "<patient_user_id>",
  "document_id": "<stable per document+version>",
  "uploaded_at": "<ISO-8601 UTC>",
  "user_selected_type": "<the USER's choice — never the model's>",
  "user_selected_date": "<the USER's date, or null>",
  "ocr_output": {
    "raw_text": "...",
    "lines": ["..."],
    "detected_doc_type": "<model guess, may differ>",
    "extracted_date": "<ISO or null>"
  }
}
```

Rules:

* **`document_id` must be stable per document version.** Re-ingesting the same id
  replaces the old version in Qdrant (`RAG_ARCHITECTURE_AUDIT.md` §6.2) — a new id per
  retry would leave orphaned duplicates.
* **`user_selected_type` / `user_selected_date` win.** If they differ from
  `detected_doc_type` / `extracted_date`, record the disagreement in
  `agent_executions.metadata` and in the audit row — the RAG contract says a mismatch is
  **logged, not rejected**.
* `user_selected_date` must be strict `YYYY-MM-DD` or `null` — the RAG validator rejects
  anything else with `400 invalid_request`.
* `ocr_output.raw_text` must be non-empty and ≤ 100 000 chars, or the RAG service returns
  `400 empty_text` / `413 text_too_large`.

**`202` is not success.** The RAG audit's G4 documents that `/rag/ingest` returns `202`
and then fails in the background when `EMBED_WARMUP_ON_STARTUP=false`, because
`ensure_collection` never runs. `Backend/` must therefore:

1. Treat `202` as *accepted*, and move the document to `rag_pending` — **not**
   `rag_indexed`.
2. Reconcile to a terminal state. Since the RAG service exposes no status endpoint
   (`RAG_ARCHITECTURE_AUDIT.md` §2 lists only `/health`, `/rag/ingest`, `/rag/ask`,
   `/rag/patient-summary`), the options are:
   * **(a)** add a status endpoint to `midecalRag` — cleanest, but changes the RAG service;
   * **(b)** a Backend-side timeout: if a document is still `rag_pending` after N minutes,
     mark `rag_failed` and surface it.
   **Recommendation: (a)** if the RAG team will accept it; **(b)** as the interim, because
   a silent success is worse than an honest "we're not sure".
3. Retry `rag_failed` (audit G11: nothing re-queues a failed document — the Backend must
   own retry).

**Deletion sync.** Audit G1: `delete_document` / `delete_patient` exist in
`vectorstore.py` but are **unreachable over HTTP**. The RAG integration guide requires
the Backend to notify RAG on deletion. This is **blocking for patient erasure** — add a
`DELETE /rag/documents/{document_id}` endpoint to `midecalRag`, or patient deletion
cannot keep the two stores consistent. Track as a dependency on the RAG team.

**Report 2 / session reports (F2).** Route these to `midecalRag` **directly**, never
through the OCR service. This is out of the OCR scope but must not be conflated: the OCR
service's `IngestRequest` cannot express `session_report` at all.

**Acceptance:** a successful ingest reaches `rag_indexed` only after reconciliation; a
forced upstream failure reaches `rag_failed` and is retryable; deleting a document removes
its Qdrant points.

---

### P7 — Verification, observability, rollout

**Tests**

| Suite | Command | Covers |
|---|---|---|
| OCR client unit | `node --test tests/ocrClient.test.js` | error taxonomy, timeout, retry, no-PII logging |
| Storage unit | `node --test tests/storageService.test.js` | round-trip, MIME/magic-byte rejection, size cap |
| RAG client unit | `node --test tests/ragClient.test.js` | envelope shape, 202 handling, retry |
| Documents integration | `node --test tests/documents.test.js` | upload, authorization, status machine, idempotency |
| Schema | `npm run test:schema` | new tables, CHECKs, adjusted `agent_executions` constraints |
| DBML | `npm run db:validate` | table count 53, DBML ≡ live |
| OCR service | `pytest -v` in `Medora-ocr-service/` | auth, limits, date normalisation, engine selection |

> **Trap from project history:** `npm test` alone reports green while **skipping** all
> DB-backed suites — they need `MEDORA_RUN_DB_TESTS=1` **and**
> `MEDORA_TEST_DB_NAME=<disposable db>`. Use `npm run test:all`. And a suite reporting
> ~0.02 ms per test is not running anything — a previous version of `reception.test.js`
> registered empty tests that always passed. Verify the new suites actually assert.

**Observability**

* Propagate one `X-Request-ID` from the browser through `Backend/` → OCR → RAG.
* Log per stage: `documentId`, `requestId`, `stage`, `status`, `durationMs`,
  `engineUsed`, `pages`, `rawTextLength`. **Never** `raw_text`, `lines`, or file bytes.
* `agent_executions` is the durable record; application logs are the operational one.
* Add an admin-visible count of documents by status so a stuck queue is visible.

**Rollout**

1. Apply migration 021 to a disposable DB; run `test:schema` and `db:validate`.
2. Deploy the hardened OCR service; verify auth is enforced.
3. Deploy the Backend with the new routes; run the integration suite.
4. Enable for **doctors only** first — a smaller blast radius and a faster feedback loop
   on OCR quality.
5. Review OCR quality on ~20 real documents across all four types, Arabic and English,
   including a scanned PDF and a handwritten prescription. **Check `lines` ordering on a
   lab table specifically** — that is the field the RAG retrieval quality depends on, and
   the failure mode is silent.
6. Enable for patients.
7. Only then consider removing any legacy path.

**Rollback:** feature-flag the upload routes. Migration 021 is additive, so rolling the
application back leaves the tables in place harmlessly. **Do not** drop them.

---

## 5. Risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | **PHI sent to Gemini Vision** by default when `GEMINI_API_KEY` is set | High | Compliance breach | D6 + task 1.11; default `tesseract` for patient documents |
| R2 | **OCR service unauthenticated** in the shipped config | High | Anyone can OCR arbitrary documents; resource exhaustion | Task 1.1 — mandatory key, fail at startup |
| R3 | **`agent_executions` cannot represent a patient-document run** (F1) | Certain | Blocks the design | §5.2 Option A, migration 021 |
| R4 | **No file storage exists** | Certain | Uploads cannot be durable | D1 + P4 |
| R5 | **Synchronous OCR blows the request timeout** on multi-page scans | High | 502s, duplicate uploads | D2 + async job runner |
| R6 | **`202` treated as success** → documents silently missing from RAG | Medium | Doctors see incomplete records | P6 reconciliation; never map 202 → indexed |
| R7 | **No RAG delete endpoint** (G1) | Certain | Patient erasure impossible | Dependency on the RAG team; block erasure until available |
| R8 | **`extracted_date` garbage passthrough** (F3) | Medium | Wrong `doc_date` → wrong "latest" retrieval | Task 1.6 + Backend-side normalisation |
| R9 | **Lab-table `lines` ordering wrong** | Medium | Retrieval returns clinically unusable chunks | Explicit quality review in rollout step 5; the RAG guide calls this out as the #1 integrity requirement |
| R10 | **`Backend/.env` reverts silently** | Known | OCR client fails closed; confusing 503s | Fail-fast config with a clear message; verify env before trusting a result |
| R11 | **nodemon does not restart on `.env` change** | Known | Config changes appear ignored | `touch Backend/server.js` |
| R12 | **OCR + RAG on the same port 8000** | Certain | One silently fails to bind | Explicit env URLs; OCR on 8001 |
| R13 | **Two npm trees** — a dep added to root does nothing for `Backend/` | Known | Runtime `MODULE_NOT_FOUND` | Add deps to `Backend/package.json`; restart `next dev` / the API after installing (webpack caches "Module not found" for the process lifetime) |
| R14 | **Migration 021 needs approval** | Certain | Blocks P3 | Submit the DDL with this plan before coding |
| R15 | **Clinical content in logs or audit rows** | Medium | Privacy breach | Explicit rule in `ocrClient`, `ragClient`, `documentService`; grep the diff for `raw_text` in log/audit calls |

---

## 6. What I need from you

To start P1 and P2 (which are independent of the database), I need:

1. **D1** — storage decision, and credentials if S3.
2. **D6** — is Gemini Vision permitted for patient documents?
3. Confirmation that the OCR service may be **hardened** (P1) — it is currently
   unauthenticated by default and serves a public test UI, and both must change before it
   holds patient data.
4. **D7** — confirm patient + doctor upload surfaces, and no staff/admin path.

To start P3, I additionally need:

5. **D3** — approval of §5.2 Option A (extend `agent_executions`) over Option B.
6. Approval to **create migration 021** with the tables in §5.3, and to bump
   `EXPECTED_TABLE_COUNT` to 53.

P4–P7 follow from those.

---

## 7. Appendix — verified facts quick reference

| Fact | Source |
|---|---|
| OCR `POST /ocr/extract` returns `OcrOutput` + `X-OCR-Engine`, `X-OCR-Pages` | `Medora-ocr-service/app/main.py:110-170` |
| `CAREOS_API_KEY` empty ⇒ `/ocr/extract` unauthenticated | `app/main.py:84-88` |
| CORS is `*` with credentials | `app/main.py:42-48` |
| Public test UI at `GET /` | `app/main.py:91-93` |
| `user_selected_type` allows only 4 types, **no `session_report`** | `app/schemas.py:17-29, 86-89` |
| `extracted_date` can pass through unvalidated | `app/services/ocr_engine.py:233-238` |
| Gemini timeout 45 s **per page** | `app/services/ocr_engine.py:214` |
| `auto` picks Gemini whenever the key is set | `app/services/ocr_engine.py:291-293` |
| Tesseract buckets by `(block,par,line)`, sorts by `left`, drops `conf<15` | `app/services/ocr_engine.py:131-155` |
| Cleaner falls back to unfiltered lines | `app/services/text_cleaner.py:92` |
| Classifier returns `None` below score 3 | `app/services/classifier.py:60-63` |
| `agent_executions` forbids a patient on extraction codes and demands a consultation on clinical codes | `008_consultations_transcripts.sql:308-334` |
| `Backend/` has no multipart parser | `Backend/server.js:64-66` |
| Only outbound HTTP in `Backend/` is Resend | `Backend/services/emailService.js:112` |
| No object storage anywhere in `Backend/` | search for s3/aws/minio/cloudinary/azure/supabase — no hits |
| `EXPECTED_TABLE_COUNT = 51` is hardcoded | `Backend/scripts/validate-dbml.js:34` |
| Migrations must not contain `BEGIN`/`COMMIT` | `Backend/scripts/migrate.js` header |
| `audit_logs` event type must be `domain.thing`, category ∈ 7 values, `security` iff `security.*` | `Backend/services/auditService.js:20-47`; `006_audit_logs_unification.sql:99-112` |
| Never put clinical content in audit `before`/`after`/`metadata` | `Backend/services/auditService.js:14-15` |
| RAG returns `202` then may fail silently (G4) | `References/RAG_ARCHITECTURE_AUDIT.md` §8 |
| RAG has no delete endpoint (G1) | `References/RAG_ARCHITECTURE_AUDIT.md` §6.1, §8 |
| RAG `patient_id` is never verified (G13) | `References/RAG_ARCHITECTURE_AUDIT.md` §8 |
| RAG binds `127.0.0.1:8000`; OCR Dockerfile exposes `8000` | `RAG_ARCHITECTURE_AUDIT.md` §1.2; `Medora-ocr-service/Dockerfile` |
