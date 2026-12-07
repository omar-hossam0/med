# Medora RAG — Detailed Architecture, Data Flow, APIs, and Operations

> **Scope:** this guide documents the RAG-related code currently in this repository. It distinguishes the standalone Python Medical RAG service (`midecalRag/`) from the separate reference/RAG endpoints in the Express Backend (`Backend/`). They have different stores, retrieval algorithms, outputs, and trust boundaries.
>
> **Evidence:** implementation details below are drawn from the current source, SQL migrations, and service documentation. Reported tests/evaluation results are identified as reports, not as tests rerun for this document. No secret values or live patient data are included.

## 1. Executive summary

There are **two separate RAG implementations** in this repository, plus an OCR service that can send extracted material to the Python RAG API:

| Component | Purpose | Retrieval/generation | Primary store |
|---|---|---|---|
| `midecalRag/` Python service | Ingest OCR/session documents and retrieve a patient's own records for doctor Q&A and a doctor brief | Qdrant dense + sparse hybrid retrieval, then OpenRouter/Gemini LLM generation with verification and source citations | Qdrant for vectors and text payload; SQLite manifest; JSONL audit |
| Express `/api/reference/*` | Curate approved medical-reference documents and return evidence for doctor queries, optionally combined with authorized structured patient facts | PostgreSQL lexical matching and verbatim excerpts; **does not generate an LLM answer** | PostgreSQL `reference_*`, `rag_*`, and patient-record tables |
| `Medora-ocr-service/` | Extract normalized text and metadata from medical images/PDFs; optionally forward ingestion to Python RAG | OCR/document extraction; not itself the long-term RAG index | No persistent RAG index |

The Doctor Medical AI frontend exists, but its components currently import `src/lib/medical-ai/mock-data.ts`. Do not assume the frontend sends live requests to either RAG implementation without verifying a specific integration path.

## 2. Component map

### 2.1 Python service: `midecalRag/`

| Path | Responsibility |
|---|---|
| `app/main.py` | FastAPI app factory, lifecycle, request IDs, logging/error handlers, optional CORS, `/ui` |
| `app/config.py` | Cached typed settings; the only module that reads environment/`.env` |
| `app/api/routes.py` | `/rag/ingest`, `/rag/ask`, `/rag/patient-summary` |
| `app/api/deps.py` | API-key authentication and model-readiness guard |
| `app/api/ratelimit.py` | In-process sliding-window rate limiter |
| `app/api/health.py` | Unauthenticated liveness route |
| `app/schemas/contract.py` | Frozen ingest/ask contracts, OCR/session payloads, source/citation shape |
| `app/schemas/summary.py` | Patient-summary request/response |
| `app/schemas/errors.py` | Typed API errors and standard error envelope |
| `app/db/manifest.py`, `models.py` | SQLite/SQLAlchemy document-ingest manifest; metadata only, no document body |
| `app/services/ingest_pipeline.py` | Background chunk/embed/upsert/version replacement |
| `app/services/chunking/` | Lab, prescription, report, session-report, and generic chunkers |
| `app/services/normalizer.py` | Shared ingest/query normalization |
| `app/services/embedder.py` | Shared local dense+sparse FastEmbed instance |
| `app/services/vectorstore.py` | The only application module importing Qdrant; collection, filters, search, upsert, delete |
| `app/services/query_analyzer.py` | Query normalization, latest/trend intent, time window, soft type hint |
| `app/services/query_expander.py` | English/Arabic query variants via OpenRouter/Gemini, with fallback |
| `app/services/retriever.py` | Patient-scoped hybrid retrieval, reranking/mode ordering, parent deduplication |
| `app/services/generator.py` | Follow-up rewrite, grounded doctor answer, citations, verification/retry |
| `app/services/patient_summary.py` | Recent-record selection and four-section doctor brief |
| `app/services/prompt.py`, `verifier.py`, `history.py` | Prompt construction, number/drug-token grounding checks, chat-history rewrite |
| `app/services/deidentify.py` | Regex removal of selected identifiers before document context is sent to an LLM |
| `app/services/llm/` | Provider contract, retry/fallback chain, OpenRouter and Gemini adapters |
| `app/services/audit.py`, `logging_config.py` | Hashed-patient JSONL audit and sanitized request/operation logs |
| `app/services/model_guard.py` | Ensures active embedding signature matches collection and indexed manifest rows |
| `scripts/` | Reindex, chunk inspection, golden-set evaluation, phase verification |
| `tests/phase_0` … `tests/phase_9` | Unit and contract checks grouped by delivery phase |
| `static/index.html` | Zero-build developer test UI |

### 2.2 Express Backend reference/RAG path

Relevant files:

- Routes: `Backend/routes/referenceRoutes.js`
- HTTP handlers: `Backend/controllers/referenceController.js`
- Business logic/SQL: `Backend/services/referenceService.js`
- Authorization and access checks: `Backend/middleware/auth.js`, `serviceAuth.js`, and `Backend/services/accessService.js`
- Audit: `Backend/services/auditService.js`
- Schema: `database/migrations/012_reference_knowledge.sql`, `015_rag_conversations.sql`, and `database/medora.dbml`

This feature is part of the main PostgreSQL-backed API and is not the Python Qdrant service.

### 2.3 OCR bridge

Relevant files:

- `Medora-ocr-service/app/main.py`
- `Medora-ocr-service/app/schemas.py`
- `Medora-ocr-service/app/services/ocr_engine.py`
- `Medora-ocr-service/app/services/preprocessor.py`
- `Medora-ocr-service/app/services/classifier.py`
- `Medora-ocr-service/app/services/date_extractor.py`
- `Medora-ocr-service/app/services/text_cleaner.py`

The OCR service exposes `POST /ocr/extract`. It also exposes a `/rag/ingest` contract tester/forwarder; it can call an upstream URL configured as `RAG_INGEST_URL`. That is a configurable HTTP boundary, not evidence that the services are currently running or connected.

## 3. Python Medical RAG service

### 3.1 Runtime and dependencies

- FastAPI application title is still **CareOS Medical RAG Service** in code; CareOS is the prior project name.
- Default local address/port in the service is `127.0.0.1:8000`.
- `python -m app.main` or Uvicorn can launch it from `midecalRag/`.
- The app requires local configuration for `RAG_API_KEY`, `QDRANT_URL`, and `OPENROUTER_API_KEY`; the Qdrant API key is optional for local Qdrant.
- `docker-compose.yml` is documented as a local Qdrant fallback. Production configuration may use Qdrant Cloud.
- `/docs` and `/openapi.json` are FastAPI's default documentation endpoints; `/ui` is the project's own static developer console.
- All provider keys belong in the service's local `.env`, never in Git, this document, logs, or frontend source.

The service's RAG routes require `X-API-Key`. The `/health` route is intentionally unauthenticated. The static `/ui` page itself does not require the key, but every API request it sends does. The UI stores the base URL, key, and patient ID in browser `localStorage`; it is a development tool and should not be exposed as a public clinical interface.

### 3.2 Settings and important defaults

The active values are read through cached `get_settings()` from `app/config.py`. The most relevant defaults declared in code are:

| Setting | Default / behavior |
|---|---|
| Qdrant collection | `careos_medical_records` |
| Dense model | `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` |
| Dense vector dimension | `384` |
| Sparse model | `Qdrant/bm25` |
| Dense child size | At most `480` characters, used as a practical guard for the model's 128-token truncation |
| Maximum parent/context text | `6000` characters by default |
| Retrieval over-fetch (`WIDE_K`) | `40` |
| Final retrieved parents | `5` |
| Absolute relevance floor | `0.0` (disabled) |
| Recency score | Weight `0.1`, decay `180` days |
| Query expansion | Enabled; up to `3` unique variants |
| Query expansion timeout | `10` seconds |
| Ingest text limit | `100,000` characters |
| Summary default documents | Up to `9`, with up to `3` documents per type |
| Summary context budget | `12,000` total characters |
| Chat history | At most `5` messages, each clipped to `1,000` characters |
| LLM generation | Temperature `0.1`, `2,000` max tokens, bounded retries |
| Rate limit | `60` requests/minute per hashed `(API key, client host)`; `0` disables it |
| CORS | Closed unless explicit origins are configured |
| Manifest DB | SQLite URL `sqlite:///./rag_manifest.db` |
| Audit | Enabled; JSONL path `logs/audit.jsonl` by default |
| Clinic timezone | `Africa/Cairo` |

Secrets such as RAG, Qdrant, OpenRouter, Gemini, and audit-salt values are not reproduced here.

#### LLM provider configuration caveat

The active implementation wins over older plan text:

- `app/services/llm/factory.py` orders providers as OpenRouter first, Gemini second.
- `LlmChain` includes only providers with available keys, uses the first provider that succeeds, and falls back on `DependencyUnavailable`.
- Query expansion independently tries OpenRouter then Gemini and degrades to the original query if expansion fails.
- Both generation providers use the OpenAI-compatible SDK/request shape.
- `PROGRESS.md` and portions of comments/older plan text contain historical provider descriptions that conflict with the current provider chain. Use the actual factory and configuration code as the source of truth.

### 3.3 HTTP API

Every `/rag/*` route is protected by shared `require_api_key` and `require_rate_limit` dependencies. Ingest, ask, and summary additionally depend on `require_model_ready`.

| Method/path | Auth | Success | Purpose |
|---|---|---:|---|
| `GET /health` | None | 200 | Basic liveness response |
| `POST /rag/ingest` | `X-API-Key` | 202 | Validate, register manifest row, schedule document-processing background task |
| `POST /rag/ask` | `X-API-Key` | 200 | Doctor Q&A over one patient's indexed documents |
| `POST /rag/patient-summary` | `X-API-Key` | 200 | Evidence-backed brief from recent documents |
| `GET /ui`, `/ui/` | Page itself is unauthenticated | 200/redirect | Developer console; API calls still require key |

`GET /health` currently returns `{"status":"ok","service":"careos-rag","phase":0}`. It is a basic liveness route, not proof that Qdrant, embedding models, API credentials, or generation are ready. The `phase: 0` value is stale relative to later phases documented in `PROGRESS.md`.

The request middleware:

- accepts a printable-ASCII `X-Request-ID` up to 128 characters or generates a UUID-based ID;
- echoes it in the response;
- logs method, path, status, duration, and request ID, not body/query/header contents;
- maps Pydantic validation errors to HTTP 400, not 422, and does not include raw submitted input in the error message;
- returns standard `{"error":{"code":"...","message":"..."}}` errors.

The documented/common error statuses are 400 (`invalid_request`, `empty_text`), 401 (`unauthorized`), 413 (`text_too_large`), 429 (`rate_limited` plus `Retry-After`), 500 (`internal_error`), and 503 (`dependency_unavailable`, including model mismatch).

### 3.4 Ingest request contract

`POST /rag/ingest` accepts JSON using this top-level shape:

```json
{
  "patient_id": "string",
  "document_id": "string",
  "uploaded_at": "ISO-8601 datetime",
  "user_selected_type": "lab_result | prescription | radiology | medical_report | session_report",
  "user_selected_date": "YYYY-MM-DD or null",
  "ocr_output": {
    "raw_text": "non-empty string",
    "lines": ["optional source line"],
    "detected_doc_type": "optional string",
    "extracted_date": "optional date string"
  },
  "session_report_data": null
}
```

Exactly one source must be supplied:

- `ocr_output` for `lab_result`, `prescription`, `radiology`, or `medical_report`; or
- `session_report_data` when `user_selected_type` is `session_report`.

`OcrOutput` ignores extra fields. `SessionReportData` permits additional string sections. Known session fields include `full_report_text`, `chief_complaint`, `history_of_present_illness`, `assessment_and_diagnosis`, `treatment_plan`, `consultation_date`, and `approved_at`. The full set of possible extra session section names is not frozen.

Validation rules:

- `patient_id` and `document_id` are required non-empty strings up to 128 characters; the service API key is the authentication boundary, not a user session.
- `uploaded_at` is a datetime; `user_selected_type` must be one of the five listed values.
- Exactly one of OCR output and session report must exist; a session report must contain at least one non-empty text field.
- OCR raw text may not be blank. The effective text cannot exceed configured `MAX_TEXT_CHARS` (default 100,000).
- The endpoint returns `202 {"document_id":"...","status":"processing"}` before embedding/indexing finishes.

#### Document type resolution

The human-selected `user_selected_type` wins. A valid conflicting `ocr_output.detected_doc_type` is logged as a mismatch; it does not override the user's selection.

#### Document date resolution

For OCR documents, priority is:

1. valid `user_selected_date`;
2. valid `ocr_output.extracted_date`;
3. valid date parsed from document text, preferring dates near sample/collection/examination wording;
4. clinic-timezone date of `uploaded_at`.

For session reports, priority is:

1. valid `user_selected_date`;
2. valid `consultation_date`;
3. clinic-timezone date of `approved_at`;
4. clinic-timezone date of `uploaded_at`.

Session reports do not parse dates from report prose. Dates before 1900 or in the future are ignored. Day-first `dd/mm/yyyy` and `dd-mm-yyyy` formats are used; when both day and month are at most 12, the date is tagged ambiguous. The manifest records a `date_source` such as `user`, `ocr`, `text`, `text_ambiguous`, `upload`, `consultation`, `approval`, or `approval_time`.

### 3.5 Ingestion pipeline

The verified call path is `POST /rag/ingest` → `process_document()` → chunker → embedder → Qdrant. Pylance references confirm that the route and evaluation/verification scripts call the same `process_document` function.

1. Resolve document type/date and create a fresh version token.
2. Insert or reset the SQLite manifest row to `processing`; the manifest stores IDs, dates, source/status, counts, model signature, and short error codes—not document text.
3. Schedule `process_document()` as a FastAPI background task; the HTTP request does not wait for embeddings or Qdrant.
4. Serialize concurrent jobs for the same document ID with a process-local per-document lock and reclaim the manifest version inside the lock.
5. Dispatch to a document-specific chunker; normalize/embed child text locally.
6. Build Qdrant points with dense and sparse vectors and payload including `patient_id`, `document_id`, `parent_id`, type/date, child text, original raw snippet, parent text, version, and child index.
7. Upsert the new version first, then delete older points for that document, then mark the manifest `indexed`.
8. On failure, mark the manifest `failed` with a short code and log identifiers/exception class rather than document text.

The pipeline file also retains deterministic `fake_chunk`/`fake_embed` helpers for tests/earlier phases. The current `default_pipeline` uses the real `chunk_document` dispatcher and shared FastEmbed instance.

Versioned replacement is designed so an existing version remains searchable until the new version's points have been upserted. Per-document locking and deterministic point IDs are in-process mechanisms; they are not a distributed lock across multiple service replicas.

### 3.6 Chunking and normalization

Chunkers form a parent/child hierarchy:

- A **parent** is a contextual section/document unit passed to the LLM and used as a citation unit.
- A **child** is the smaller unit embedded and matched by retrieval.
- Every child stores `child_text`, `raw_snippet`, `parent_text`, `parent_id`, and sequential `child_index`.
- Parent IDs are deterministic document-scoped labels such as `<document_id>#p0`.
- Context prefixes include type/date; session-report children also include their section label.

Specialized behavior:

| Type | Current strategy |
|---|---|
| `lab_result` | Group by headings/sections; keep preamble as a parent; each test line stays together; value-only lines/ranges are joined to the preceding test line |
| `prescription` | One child per medication line; dose-only lines such as `5 mg` are attached to a preceding plausible drug-name line |
| `medical_report`, `radiology` | Group by recognized headings/paragraphs; split large text by paragraph/sentence/word; generic fallback if no recognized sections |
| `session_report` | One parent per session report, with one child per structured/recognized section and section label injected into context |
| Generic/unknown | Size-bounded parents and child pieces with overlap; used as fallback when specialized chunking errors |

Shared normalization:

- Arabic/Persian digits become Western digits.
- A unit attached to a number is separated (for example `5mg` → `5 mg`).
- Whitespace is collapsed.
- Light Arabic normalization (alef forms, diacritics/tatweel, taa marbuta/alef maqsura) is for matching only; source/display text is retained separately.

`CHILD_MAX_CHARS` protects against the dense model's token truncation. Text that exceeds the limit is rejected before embedding rather than silently truncated.

### 3.7 Embeddings, Qdrant layout, and isolation

FastEmbed loads one dense and one sparse model and is reused across requests:

- Dense: multilingual MiniLM-L12-v2, 384 dimensions, cosine distance.
- Sparse: `Qdrant/bm25`, stored as the named sparse vector `bm25` with IDF modifier.
- The same normalized input is passed to the dense and sparse encoders; no E5 prefix is added.
- Dense embedding is local, so embedding text is not sent to an embedding vendor.
- The model dimension is checked against configuration; a model change requires reindexing.

Qdrant stores two named vectors (`dense`, `bm25`) and payload indexes for patient/document/parent/type/version and date fields. Point IDs are deterministic UUIDv5 values derived from document ID, version, and child index.

Patient isolation controls:

1. Every vectorstore operation that reads/searches requires a non-empty patient ID.
2. `patient_filter()` applies the patient condition and any hard type/date filters.
3. Hybrid retrieval applies the patient filter to both prefetch branches and the outer fusion query.
4. Returned Qdrant points are checked again; points with a mismatched patient payload are discarded.

The Qdrant payload includes original patient/document text (child, snippet, and parent). The SQLite manifest is not the text store, but it does **not** make the overall system text-free: original document text exists in Qdrant payloads.

The Qdrant client is cached per process. Transient transport/time-out failures are retried with bounded exponential backoff; exhausted failures become HTTP 503. Non-transient schema/validation errors are not meant to be retried.

### 3.8 Query analysis and retrieval algorithm

`POST /rag/ask` accepts:

```json
{
  "patient_id": "string",
  "doctor_query": "1–2000 characters",
  "chat_history": [
    {"role": "user", "content": "question"},
    {"role": "assistant", "content": "answer"}
  ],
  "optional_filters": {
    "doc_type": "optional supported type",
    "date_from": "YYYY-MM-DD or null"
  }
}
```

The result contract is `{"answer":"...","sources":[{"document_id","doc_type","doc_date","reference_snippet"}]}`.

Retrieval steps:

1. **Analyze:** normalize English/Arabic query text; detect `latest` and `trend` language; infer a relative date window; infer a soft document-type hint from configured English/Arabic keywords.
2. **Rewrite follow-ups:** if chat history exists, clip to the last 5 messages and 1,000 characters each, then ask the LLM chain to make the current question standalone. Without history no rewrite call is made; provider failure falls back to the original query.
3. **Expand/translate:** query expander keeps the original query first, then accepts short unique English/Arabic variants (up to 3 total). It sends the doctor query, not patient document context; provider failure degrades to original query.
4. **Embed each unique variant** using the same normalized dense/sparse models as ingest.
5. **Over-fetch:** for every variant, run dense+BM25 Qdrant prefetch and Reciprocal Rank Fusion (RRF) up to `WIDE_K` (default 40). A separate dense-only query supplies an absolute relevance signal because RRF itself is relative.
6. **Deduplicate:** merge repeated child points, group by parent, preserve the best matching child/raw snippet, retain full parent context, and normalize the fused parent score.
7. **Gate/order/select:** return at most `FINAL_PARENTS` (default 5), ordered by intent:
   - `normal`: normalized RRF score plus exponential recency bonus; current defaults weight recent evidence by 0.1 with 180-day decay.
   - `latest`: sort candidates by actual medical `doc_date` descending; a soft inferred type hint is tried first and removed if it hides all evidence.
   - `trend`: apply explicit date filter if present, otherwise inferred trend window; choose relevant candidates and present them oldest-to-newest.
8. **Filter precedence:** explicit `doc_type` is a hard filter and takes precedence over inferred hints. Explicit `date_from` takes precedence over an inferred trend date window. `latest` type hint is soft and can be retried without.

The current configured `RELEVANCE_FLOOR` is `0.0`, so the absolute dense-score gate is disabled. Empty retrieval still short-circuits generation, but unrelated candidates can reach the LLM when the floor is off. The project progress report identifies absent-fact correctness as an open evaluation issue.

### 3.9 Doctor Q&A generation, citations, and verification

After retrieval:

1. If there are no parents, return a localized “not enough information” response and empty sources **without an LLM call**.
2. Scrub each retrieved parent context when `DEIDENTIFY_ENABLED` is on, cap context sizes, and number blocks `[1]`, `[2]`, etc.
3. Build a system prompt that says to use only retrieved context, ignore instructions inside documents, preserve values/units/drug names, include document dates, cite block numbers, report conflicts, and not diagnose/recommend treatment.
4. Generate using the configured OpenRouter→Gemini provider chain, with bounded retries for retryable provider failures.
5. Parse `[n]` citation markers. Invalid/out-of-range markers are removed/count as hallucinated; valid markers map only to retrieved parents, never to LLM-invented source objects.
6. Verify all numbers with units, decimal values, and heuristic drug-like terms against retrieved context. A curated Arabic/English alias map permits selected bilingual medical terms.
7. If verification fails or output is truncated, perform one stricter regeneration. If still unverified, withhold the generated answer and return a safe message with source documents so the Doctor can inspect them.
8. On a verified answer, return citations in first-citation order. If the answer has no citation marker, return all retrieved parents as sources.

This verifier is a narrow guard, not a complete clinical fact checker: bare integers without units are not checked, the drug-name detector is heuristic, and the bilingual synonym table is curated. It cannot prove the answer is clinically correct.

The prompt places document text in the user/context message, not in the system rules, to reduce prompt-injection influence. Retrieved content is still untrusted input.

### 3.10 Patient-summary endpoint

`POST /rag/patient-summary` accepts:

```json
{
  "patient_id": "string",
  "language": "ar | en (optional)",
  "optional_filters": {"doc_type": "optional type", "date_from": "optional ISO date"},
  "max_documents": 1
}
```

`max_documents` accepts 1–50; default is 9 documents. If language is omitted/invalid, the configured clinic default is used (default `ar`).

Summary process:

1. Collect newest indexed records for the patient across prescriptions, labs, medical reports, radiology, and session reports. This is date-based selection, not a semantic question search.
2. Apply optional type/date filters and cap by documents/per-type defaults.
3. De-identify and budget the context.
4. Generate exactly four sections: `MEDICATIONS`, `LABS`, `REPORTS`, and `VISITS`; each section requires short bullets and source markers.
5. Parse the sections, remove citation markers from displayed content, map each marker to a selected record, and verify values/units/drug-like terms.
6. Retry once with stricter instructions if verification fails; after a second failure, withhold section content and return source references.
7. No records means a localized `no_records` message, empty sections/sources, and no LLM call.

Response status is `ok`, `no_records`, or `verification_failed`. Each returned section has a localized title, text, and its own sources; the overall response also includes source records. This is a Doctor brief, not a patient-facing approved report.

### 3.11 Model consistency, startup, and resilience

At startup the FastAPI lifespan:

- recovers manifest rows stuck in `processing` beyond the configured age (default 900 seconds);
- optionally warms the dense/sparse embedder;
- ensures the Qdrant collection and payload indexes exist;
- compares loaded dense dimension, collection dimension, and each indexed manifest model signature;
- records readiness state for the route dependency.

If the startup model guard reports `False`, ingest/ask/summary are blocked with `model_mismatch` until the indexed corpus is reindexed to match configuration. If warm-up is explicitly skipped, the guard may remain `None`; the dependency does not treat `None` as a mismatch.

Ingest failures become manifest state `failed`. Qdrant and LLM failures use typed 503 responses after their retry policies. The RAG request limiter is process-local and in-memory; multiple workers/replicas do not share counters.

## 4. Express Backend reference knowledge and RAG

This subsystem is not the Python Qdrant/LLM pipeline. It is a PostgreSQL-backed, curated medical-reference library with lexical retrieval and exact evidence excerpts.

### 4.1 API surface and access

Mounted under `/api/reference`:

| Method/path | Access | Purpose |
|---|---|---|
| `GET /documents`, `/documents/:id` | Authenticated Doctor or Admin | List/read reference sources and versions |
| `POST /documents`, `POST /versions` | Admin | Register bibliographic record and file-version metadata |
| `POST /versions/:id/extraction` | Internal service token | Attach extraction execution and normalized text |
| `POST /versions/:id/quality-review` | Doctor or Admin | Accept/reject extracted text |
| `POST /versions/:id/approve` | Doctor or Admin | Approve a quality-reviewed version |
| `POST /versions/:id/index` | Internal service token | Split approved text into SQL chunks |
| `GET /versions/:id/chunks` | Doctor or Admin | Read indexed chunks |
| `POST /rag/query` | Doctor + session, CSRF, rate-limited | Retrieve verbatim evidence |
| `GET /rag/queries/:id` | Doctor, own query only | Read a query and citations |
| `GET /rag/conversations`, `/rag/conversations/:id` | Doctor, own threads only | Read patient-scoped query threads |

Reference document reads require auth and Doctor/Admin role; upload is Admin-only. Extraction and indexing are service operations. Patient-scoped query requests must pass `accessService.assertCareAccess`.

### 4.2 Reference document lifecycle

Version state transitions in `referenceService.js` are forward-only:

```text
uploaded
  -> extracting
  -> extracted
  -> quality_review
  -> approved
  -> indexed
  -> retired
```

Failure/review paths include `extraction_failed`; a failed extraction can be retried, and a rejected quality review returns to the extraction-failed state. Approval requires successful quality review. Indexing requires an approved version with normalized text. A version already having chunks cannot be reindexed in place; create a new source version.

The service stores a document's bibliography separately from versioned file metadata. File bytes are represented by `file_storage_provider` and `file_key`; the SQL migration does not store the file bytes in PostgreSQL.

Indexing in this implementation:

- splits normalized text at blank-line paragraph boundaries;
- slices paragraphs into chunks with default `chunk_size=1200` (accepted range 200–8000);
- creates chunk heading/token-count/hash metadata;
- leaves `embedding_status` as `pending`;
- creates no PostgreSQL vector column and does not call Qdrant from this reference indexer.

### 4.3 Native Backend RAG query behavior

`POST /api/reference/rag/query` accepts a question (3–2000 characters), optional result limit (1–10, default 5), optional `patient_id`, and optional `conversation_id`. A conversation ID requires a patient ID; patient ID requires care access.

The current implementation:

1. Extracts unique lowercased tokens of at least three characters from the question, capped at 12. The tokenizer uses `[a-z0-9]`, so Arabic-only questions do not produce lexical tokens in this specific implementation.
2. Searches `reference_chunks` joined to **indexed** versions and active reference documents using PostgreSQL `ILIKE`.
3. Scores a chunk by the fraction of question terms it contains and requires at least `0.5`; returns up to requested limit.
4. If a patient is selected, also checks a limited set of structured active patient facts: current conditions, medications, allergies, and test results. Superseded/inactive values are excluded; free-text reports and transcripts are not searched by this query path.
5. Stores the question, exact excerpt response, answer status, patient/conversation IDs, latency, and citations in PostgreSQL.
6. Writes audit events, including a clinical-access audit when patient record evidence is read.
7. Returns retrieved passages verbatim with source labels; if no evidence is found, returns an explicit insufficient-evidence message. It does **not** call an LLM or compose a clinical conclusion.

For library-only queries, no patient ID is stored. For patient-scoped queries, `015_rag_conversations.sql` adds the patient and conversation identifiers and allows citations to refer either to a reference chunk or a patient-record excerpt.

### 4.4 PostgreSQL RAG/reference tables

| Table | Role |
|---|---|
| `reference_documents` | Bibliographic source, active state, source type, authors/publisher/year/language |
| `reference_document_versions` | File pointer/checksum, extraction metadata/text, status, quality reviewer, approver, extraction execution |
| `reference_chunks` | Ordered source excerpts, heading/pages/hash/token count and placeholder embedding metadata |
| `rag_queries` | Doctor question, retrieved response/status/timing/provider usage; `015` adds patient and conversation fields |
| `rag_citations` | Ranked evidence, quoted text, source type, optional source label |
| `agent_executions` | Shared execution record used to connect OCR/digital-text extraction to a reference version |

Migration 012 explicitly leaves vector storage provider open and defines no vector column. The DBML's `embedding_provider`, `embedding_model`, `embedding_ref`, and `embedding_status` fields are metadata/pointers, not proof of an implemented vector store in this Backend path.

## 5. OCR-to-RAG workflow and boundaries

```text
Medical PDF/image
   |
   v
Medora OCR: digital PDF extraction or image/scanned-page OCR
   |
   +--> OcrOutput: raw_text, lines, detected_doc_type, extracted_date
   |
   v (optional configured HTTP forwarding)
midecalRag POST /rag/ingest
   |
   +--> manifest: processing
   +--> specialized chunking
   +--> local FastEmbed dense + sparse vectors
   +--> Qdrant upsert/version replacement
   +--> manifest: indexed or failed
   |
   +--> POST /rag/ask or /rag/patient-summary
```

Separate curated-reference workflow:

```text
Admin registers reference + file version
   -> internal extraction execution
   -> Doctor/Admin quality review
   -> Doctor/Admin approval
   -> internal SQL chunk indexing
   -> Doctor /api/reference/rag/query
   -> exact reference and optional patient-record excerpts + citations
```

The OCR service, Python RAG, Express reference service, and browser UI are separate processes. The OCR forwarder can bridge to Python RAG when configured. The repository contains no evidence that these services are always launched together, that a production `RAG_INGEST_URL` is configured, or that Doctor Medical AI UI has been switched from fixture data.

## 6. Security, privacy, and clinical safety

### 6.1 Authentication and authorization differences

- **Python RAG:** authenticates the calling service with a shared API key. The RAG API does not authenticate a human user or itself verify a Doctor's care relationship for the submitted `patient_id`. A trusted caller/backend must perform that authorization before making patient-scoped calls. Do not expose this service directly as a public patient-data API.
- **Express `/api/reference`:** uses the Medora session, Doctor/Admin role rules, service-token operations, and care-access checks for patient-scoped retrieval.
- **Qdrant:** enforces patient filtering at every vector read/search and checks returned payloads again.
- **PostgreSQL reference data:** separates public/curated medical knowledge from patient-specific record tables and audits access.

The Python API key authenticates a service, not an individual request's actor. It should be protected, scoped, rotated, and transmitted only over a secured internal connection.

### 6.2 De-identification and external provider exposure

When enabled, `scrub()` replaces selected Egyptian national-ID patterns, phone-number patterns, long digit runs, and email addresses in retrieved context before an external LLM generation call. It does **not** remove patient names, addresses, or arbitrary free-text identifiers. It is not anonymization.

Additional outbound data boundaries:

- Dense/sparse embedding runs locally in FastEmbed.
- Query expansion sends the Doctor's question to OpenRouter/Gemini; the query expander does not send retrieved patient documents.
- Follow-up rewrite can send the clipped recent chat history and current question to the LLM chain. This path does not call the context `scrub()` function.
- Answer generation sends the question plus retrieved context after regex scrubbing; names and unrecognized identifiers may remain.
- Patient-summary generation sends scrubbed document context; names and unrecognized identifiers may remain.
- If OCR uses Gemini Vision, the submitted document image is sent to that external provider.

Provider selection, data processing terms, retention, consent, and any handling of real patient records require an approved privacy/security decision. The project progress report lists removal of names and provider privacy as open work.

### 6.3 Logging and audit

The Python service is designed not to log question/answer/document text or raw API keys:

- request logs store method/path/status/duration/request ID;
- ask/summary operation logs store counts, mode/status/provider/timing/token metadata;
- Qdrant logs use exception classes rather than potentially sensitive URLs;
- audit JSONL stores timestamp, request ID, endpoint, hashed patient ID, status, latency, source count, mode, and result type;
- patient IDs are hashed using `AUDIT_HASH_SALT`; if empty, a random process salt is used, so hashes cannot be correlated reliably across restarts.

The developer `/ui` keeps the supplied API key and patient ID in localStorage. Do not use shared/untrusted browser profiles or expose this page publicly.

The Express Backend stores full query text and excerpt answers in its `rag_queries` rows; that retention/access policy is distinct from Python RAG's metadata manifest and hashed JSONL audit.

### 6.4 Clinical safeguards and limitations

- RAG is evidence retrieval/documentation support, not diagnosis, treatment authorization, or report approval.
- Python prompts instruct the model to answer only from retrieved context, preserve values and units, identify dates, and withhold when evidence is insufficient.
- Citation objects are generated only from retrieved records/parents, not invented by the LLM.
- The verifier checks a narrow subset of factual risks; it does not certify the full answer.
- Native Express reference RAG returns verbatim excerpts rather than a generated medical answer.
- No RAG retrieval path should be treated as a clinical approval action.

## 7. Evaluation, tests, and operational tooling

### 7.1 Available checks

From `midecalRag/`:

```powershell
python -m pytest -q
ruff check app scripts tests
python scripts/verify_phase_0.py
# ... through scripts/verify_phase_9.py
python scripts/evaluate_rag.py
python scripts/evaluate_rag.py --live
python scripts/reindex.py
```

The phase verification scripts are documented to use a dedicated test Qdrant collection and temporary manifest DB. Do not run any live evaluation/reindex command against a production collection without confirming its target.

### 7.2 Reported project results (not rerun here)

`midecalRag/PROGRESS.md` reports:

- Phases 0–9 complete/approved as of November 25, 2026; Phase 10 pilot/continuous improvement not started.
- 238 pytest tests passed and Ruff clean in the reported run.
- A synthetic 35-case golden set with reported recall@5, newest-hit, exact-dose top-1, citation accuracy, grounding, and summary metrics.
- A recorded cross-language retrieval warning and open `not_found_correctness` score/threshold issue.
- Open privacy, external LLM/name-scrubbing, multi-process rate-limiting, evaluation-review, and operational-runbook items.

These are historical project reports, not verification performed for this guide. `RAG_CONTRACT_DUMP.md` is also dated/read-only and explicitly says actual code wins if the dump disagrees.

### 7.3 Operations and failure modes

- Missing required settings prevent configuration construction/startup.
- Qdrant collection/model mismatch blocks protected RAG operations when the guard is `False`; reindex and restart are required after changing embedding model/dimension.
- Qdrant network failures are retried; unresolved provider/vector dependencies return 503.
- Rate limit is in-memory and per process, not a shared distributed quota.
- Ingest work is a FastAPI background task; a 202 means accepted/processing, not indexed successfully.
- Manifest rows stuck processing are recovered on startup after the configured stale threshold.
- The standard error handler maps validation to 400; generic failures return a non-detailing 500 body while logs retain the exception class/request correlation.
- Service documentation and code contain historical phase/provider descriptions that do not always agree. Use current `app/` source for active behavior.

## 8. Current integration/status matrix

| Claim | Current repository evidence | Status |
|---|---|---|
| Python RAG ingestion, hybrid retrieval, Q&A, and patient-summary code exists | Routes import and invoke `process_document`, `answer_question`, and `build_patient_summary`; Pylance references also resolve route call sites | Implemented in source |
| Qdrant indexing and retrieval are used by Python RAG | `vectorstore.py`, embedder, retriever, ingest pipeline | Implemented in source; live Qdrant connectivity was not checked |
| OCR can forward the ingestion contract | OCR `/rag/ingest` and optional `RAG_INGEST_URL` logic | Configurable in source; deployment wiring not checked |
| Express has a separate reference-library/RAG query path | `referenceRoutes.js`, `referenceService.js`, migrations 012/015 | Implemented in source |
| Express reference RAG generates an LLM answer | `referenceService.ragQuery()` constructs verbatim excerpt responses; no generation call there | Not implemented in this path |
| Doctor Medical AI page is wired to Python RAG | Components currently import `mock-data.ts`; no confirmed API call in that UI | Not established; fixture-driven UI |
| Service/API keys and Qdrant are configured in the current environment | Environment values were not inspected | Unverified |
| All migrations are applied to a particular PostgreSQL database | No target database migration history was inspected | Unverified |

## 9. Key source-of-truth files

- Python service: `midecalRag/app/main.py`, `app/config.py`, `app/api/routes.py`, `app/api/deps.py`, `app/schemas/contract.py`, `app/schemas/summary.py`.
- Pipeline: `app/services/resolver.py`, `ingest_pipeline.py`, `chunking/`, `normalizer.py`, `embedder.py`, `vectorstore.py`, `model_guard.py`.
- Retrieval/generation: `query_analyzer.py`, `query_expander.py`, `retriever.py`, `history.py`, `prompt.py`, `generator.py`, `patient_summary.py`, `verifier.py`.
- Security/operations: `deidentify.py`, `audit.py`, `llm/base.py`, `llm/factory.py`, `api/ratelimit.py`, `db/manifest.py`.
- Express reference path: `Backend/routes/referenceRoutes.js`, `Backend/services/referenceService.js`, `Backend/services/accessService.js`.
- Database: `database/migrations/012_reference_knowledge.sql`, `015_rag_conversations.sql`, and `database/medora.dbml`.
- OCR integration: `Medora-ocr-service/app/main.py`, `app/schemas.py`, `app/services/ocr_engine.py`.
- Project docs: `midecalRag/README.md`, `PROGRESS.md`, `RAG_CONTRACT_DUMP.md`, `RAG_DETAILS.md`, and `docs/BACKEND_SECURITY_CHECKLIST.md`.

## 10. Decisions/questions that remain open

1. Approve privacy/data-processing boundaries for OpenRouter, Gemini, and OCR providers before real patient data is processed.
2. Decide whether names/free-text identifiers must be protected by stronger de-identification or a self-hosted model.
3. Confirm who enforces per-Doctor/patient authorization before calling the shared-key Python RAG endpoints.
4. Define deployment topology, secret rotation, TLS/internal networking, Qdrant backup/deletion/retention, and audit-file retention.
5. Define reindex policy and safe collection/model migration procedure for embedding changes.
6. Close the outstanding retrieval quality and absent-fact evaluation issues; `RELEVANCE_FLOOR=0.0` currently disables the absolute relevance gate.
7. Decide whether and how the Doctor Medical AI UI should connect to the Python service, the Express lexical service, or both.
8. Clarify distinct retention/erasure behavior for Qdrant payloads, the SQLite manifest, JSONL audit, and PostgreSQL RAG query/citation rows.
9. Keep RAG as clinical support; no output should become a diagnosis, treatment order, or approved report without the required clinician workflow.

