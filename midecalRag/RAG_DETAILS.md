# Medical RAG Service Guide

> **Documented status:** This guide describes the implementation currently present in `midecalRag`, not a future proposal. The latest implementation status recorded in [PROGRESS.md](./PROGRESS.md) is dated 2026-11-25. If sources conflict, prefer the current code and then the progress log over the original plan.

## 1. Service overview

**Medical RAG** is an internal microservice built with Python and FastAPI. It accepts medical-document text after OCR or doctor-session reports, indexes that content in Qdrant, and retrieves evidence belonging only to the requested patient to generate a doctor-facing answer or a brief overview of the patient's file.

The service:

- Is not the application's identity or authorization system. It checks the service API key; the Backend is responsible for authenticating the end user and verifying that the doctor is authorized to access the specified `patient_id`.
- Is not a diagnostic or treatment-recommendation tool. Answers and summaries are constrained to the patient's documents and do not constitute clinical approval.
- Keeps the general medical-reference knowledge base separate from patient-specific records. The implementation in this folder indexes patient records only; there is no separate implemented OCR/RAG workflow here for general medical references.
- Does not store document text in the manifest database, but does store the text required for retrieval in Qdrant point payloads.

CareOS in some service files is the former project name; the current project is Medora.

## 2. Current status and recorded verification

According to the progress log, Phases 0–9 are complete and approved, while Phase 10 (pilot and continuous improvement) has not started. The 2026-11-25 record reports:

- `pytest`: 238 tests passed; `ruff` clean.
- Verification scripts `scripts/verify_phase_0.py` through `scripts/verify_phase_9.py` passed. Phase 4 records a known cross-language Arabic/English retrieval-quality warning.
- The evaluation set contains 35 synthetic cases, not real clinical cases.
- After Phase 9 changes: `recall@5 = 100%`, `newest-hit = 100%`, `exact-dose top-1 = 100%`, citation accuracy and grounding verification were each `100%` in the recorded run, and there were zero isolation leaks.
- Recorded latency on the evaluation set after Qdrant connection reuse: p50 ≈ 264 ms and p95 ≈ 1058 ms. These are development-environment measurements, not production guarantees.

These are results from the project log, not tests rerun while preparing this file. See [PROGRESS.md](./PROGRESS.md) for phase-by-phase details and historical measurements, and [app/services/evaluation.py](./app/services/evaluation.py) for metric definitions.

## 3. Architecture and data flow

### 3.1 Document ingestion

1. The Backend sends OCR output or a Session Agent report to `POST /rag/ingest`.
2. FastAPI checks `X-API-Key` and request limits, and accepts **exactly one** source: `ocr_output` or `session_report_data`.
3. The user's selected document type is authoritative; the OCR-detected type does not override it.
4. The service resolves the document date using a priority that depends on the document type and the clinic time zone.
5. It records the manifest status as `processing`, creates a new document version, and returns `202` without waiting for indexing.
6. A background task chunks the text into type-appropriate parents and children, normalizes it, and generates dense and sparse embeddings.
7. It creates Qdrant points with deterministic IDs, writes the new version first, deletes older versions of the document, and marks the manifest `indexed` after success.
8. On failure, the manifest is marked `failed` with a short error code. The design keeps the previous version searchable if indexing the new version fails. On service startup, stale `processing` rows are marked failed after `RECOVERY_STALE_SECONDS`.

Therefore, `202` means **accepted for processing**; it does not mean the document is searchable yet. There are currently no public document-status or document-delete endpoints; adding them remains a separate decision.

### 3.2 Doctor question (Ask)

1. Authenticate the service key and apply rate limiting, then check embedding-model compatibility with the index.
2. If the doctor supplies chat history, the service attempts to rewrite a follow-up into a standalone question. Without history, no extra rewrite call is made.
3. Analyze the question for “latest” or “trend/change” intent, a possible time window, and a document-type hint.
4. Expand or translate the question into additional search variants when query expansion is enabled and a provider is available. If expansion fails, use the original question.
5. Run hybrid dense + BM25 retrieval using RRF with over-fetch, then a separate dense search for an absolute relevance signal, and group matching children into parents.
6. Order results according to the detected intent and cap them at `FINAL_PARENTS`.
7. If there are no results, return a localized “not enough information” message **without calling the LLM**.
8. Otherwise, redact certain identifiers from the context, send numbered context blocks to the LLM, and verify numbers, units, and likely drug names in the answer.
9. Resolve citations only against numbered context blocks. Invalid citations are removed, and the model cannot create a new source.
10. If verification fails, make one stricter generation attempt. If that also fails, withhold the answer and return the sources for the doctor to review.

### 3.3 Patient summary

This endpoint was added at the owner's request and was not part of the original Phase 7 plan. It collects the most recent documents across all five document types, subject to per-type and total document caps, then creates a de-identified, size-bounded context. It asks the model to produce four fixed sections:

1. `MEDICATIONS`
2. `LABS`
3. `REPORTS`
4. `VISITS`

The service parses the headings, links each section's sources to retrieved records, and verifies the content. If there are no documents, it returns `no_records` without calling the LLM. If verification still fails after one retry, it returns `verification_failed` with empty sections and the available document sources. The service generates the status `message`; the model does not.

## 4. Storage and indexing

### Qdrant

- Default collection: `careos_medical_records`.
- Dense vector named `dense`: `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2`, dimension 384, cosine distance.
- Sparse vector named `bm25`: `Qdrant/bm25` with the IDF modifier.
- Each child is a separate point with a deterministic UUID v5 ID derived from `document_id`, `version`, and `child_index`.
- Core payload keys: `patient_id`, `document_id`, `parent_id`, `doc_type`, `doc_date`, `child_text`, `raw_snippet`, and `parent_text`, plus `version` and `child_index`.
- Payload indexes cover patient, document, parent, type, and version identifiers, plus the document date.
- A `patient_id` filter is mandatory for search operations. It is applied to every hybrid prefetch branch and the outer query, with an additional patient-ID check during result aggregation.
- The Qdrant client is reused within each process to avoid creating new TLS connections for every search.

### Manifest database

The default is SQLite (`rag_manifest.db`) through SQLAlchemy. The `documents` table stores operational metadata only: document and patient IDs, status, version, child count, type and date, date source, upload time, ingestion source, embedding-model signature, failure code, and last update. It does not store document text. The database can be changed through `DB_URL`.

## 5. Document types and chunking

Document types accepted by the contract:

- `lab_result`
- `prescription`
- `radiology`
- `medical_report`
- `session_report`

Current chunking in `app/services/chunking/`:

- **Lab results:** a preamble parent followed by a parent for each recognized panel/heading; one child per test line, with handling for some wrapped value-only lines.
- **Prescriptions:** one child per medication line; in limited cases, a short dose-only line is joined to the preceding drug name.
- **Medical reports and radiology:** split by headings and paragraphs when detected; otherwise use the generic chunker.
- **Session reports:** one parent for the report, with children for structured sections such as chief complaint, history, diagnosis, and treatment plan. Additional text fields can also become sections.
- **Generic or fallback:** bounded-size generic chunking. If a specialized chunker fails, the service attempts the generic chunker.

Each child contains normalized text with a context prefix identifying its type and date. For example:

```text
[lab_result | 2026-10-15] Creatinine: 1.8 mg/dL
[session_report | 2026-10-15 | Section: Diagnosis] ...
```

Normalization converts Arabic/Persian digits to Western digits, separates units attached to numbers, and collapses whitespace. `raw_snippet` preserves the original excerpt for citations.

### Document type and date resolution

- The user-selected document type is authoritative; an OCR-detected mismatch is logged for monitoring without logging document text.
- For OCR documents: user-selected date → OCR-extracted date → date parsed from the text (preferring sample/examination dates) → upload date in the clinic time zone.
- For session reports: user-selected date → `consultation_date` → `approved_at` converted to the clinic time zone → upload date.
- Session reports do not parse dates from the report body.
- Future dates and dates before 1900 are rejected as sources. Text dates in `dd/mm/yyyy` format are interpreted as day/month/year. If both day and month are ≤12, the source is marked `text_ambiguous`.
- The default clinic time zone is `Africa/Cairo`; naive timestamps are assumed to be UTC before conversion.

### Default size limits

| Setting | Value |
|---|---:|
| Ingest text, `MAX_TEXT_CHARS` | 100,000 |
| Child text including context prefix, `CHILD_MAX_CHARS` | 480 |
| Parent text, `PARENT_MAX_CHARS` | 6,000 |
| Summary context, `SUMMARY_MAX_CHARS` | 12,000 |
| `doctor_query` | 2,000 characters |
| `patient_id` and `document_id` | 128 characters |
| Chat history | Last 5 messages, up to 1,000 characters per message |
| Initial search width, `WIDE_K` | 40 |
| Final parent cap, `FINAL_PARENTS` | 5 |
| Summary documents | 3 per type, 9 total by default |
| Maximum `max_documents` request value | 50 |

The 480-character limit exists because MiniLM truncates inputs at approximately 128 tokens. The embedder rejects an oversized child rather than allowing silent truncation.

## 6. API

All routes are internal to the service. `/health` is public; every `/rag/*` route requires `X-API-Key` and is rate-limited. `X-Request-ID` is optional in the request and is always returned in the response. Errors use this envelope:

```json
{"error":{"code":"...","message":"..."}}
```

Validation errors return `400`, not `422`, and do not include raw input values in the error message.

### `GET /health`

Requires neither authentication nor a rate-limit quota. Returns the service status. A successful health response alone does not prove that Qdrant or the LLM is available.

### `POST /rag/ingest`

Requires the service key. Returns `202 Accepted`:

```json
{"document_id":"doc-123","status":"processing"}
```

Basic OCR request:

```json
{
  "patient_id": "patient-123",
  "document_id": "doc-123",
  "uploaded_at": "2026-11-25T10:00:00Z",
  "user_selected_type": "lab_result",
  "user_selected_date": null,
  "ocr_output": {
    "raw_text": "Creatinine: 1.8 mg/dL",
    "lines": ["Creatinine: 1.8 mg/dL"],
    "detected_doc_type": "lab_result",
    "extracted_date": "2026-11-20"
  },
  "session_report_data": null
}
```

For a session report, send `user_selected_type: "session_report"` and `session_report_data` instead of `ocr_output`. Exactly one source must be present. Known structured fields are `full_report_text`, `chief_complaint`, `history_of_present_illness`, `assessment_and_diagnosis`, `treatment_plan`, `consultation_date`, and `approved_at`. Additional text fields are accepted and may be used as sections. `uploaded_at` is required; `patient_id` and `document_id` are required.

### `POST /rag/ask`

Request:

```json
{
  "patient_id": "patient-123",
  "doctor_query": "What is the latest creatinine result?",
  "chat_history": [
    {"role": "user", "content": "Tell me about the renal test"},
    {"role": "assistant", "content": "I found a lab result."}
  ],
  "optional_filters": {
    "doc_type": "lab_result",
    "date_from": "2026-01-01"
  }
}
```

`chat_history` is optional; accepted roles are `user` and `assistant`. Filters are optional; any supplied `doc_type` and `date_from` are hard filters. The Backend is responsible for converting UI options into an ISO date such as `date_from`.

`200` response:

```json
{
  "answer": "The latest creatinine was 1.8 mg/dL in the lab result dated 2026-11-20.",
  "sources": [
    {
      "document_id": "doc-123",
      "doc_type": "lab_result",
      "doc_date": "2026-11-20",
      "reference_snippet": "Creatinine: 1.8 mg/dL"
    }
  ]
}
```

### `POST /rag/patient-summary`

Request:

```json
{
  "patient_id": "patient-123",
  "language": "ar",
  "max_documents": 9,
  "optional_filters": {
    "doc_type": null,
    "date_from": null
  }
}
```

`language` must be `ar` or `en`. If omitted, the service uses `CLINIC_DEFAULT_LANGUAGE` (default `ar`). Response shape:

```json
{
  "status": "ok",
  "message": "Brief generated from 3 documents. Check the sources to confirm.",
  "sections": [
    {
      "key": "medications",
      "title": "Current medications",
      "content": "Amlodipine 5 mg ...",
      "sources": []
    }
  ],
  "sources": []
}
```

`status` values: `ok`, `no_records`, `verification_failed`. The four section keys are `medications`, `labs`, `reports`, and `visits`. Each source contains `document_id`, `doc_type`, `doc_date`, and `reference_snippet`.

### Known error codes

| HTTP | `code` | Meaning |
|---:|---|---|
| 400 | `invalid_request` | Invalid body or fields, or missing `patient_id` |
| 400 | `empty_text` | Empty OCR text or session report |
| 401 | `unauthorized` | Missing or invalid API key |
| 413 | `text_too_large` | `MAX_TEXT_CHARS` exceeded |
| 429 | `rate_limited` | Rate limit exceeded; `Retry-After` is returned |
| 500 | `internal_error` | Unexpected internal error |
| 503 | `dependency_unavailable` | Qdrant or an LLM provider remains unavailable after retries |
| 503 | `model_mismatch` | Embedding configuration differs from the collection or indexed documents; reindexing is required |

An older helper can create `501 not_implemented`, but no current route uses it.

## 7. Retrieval and generation logic

### Query analysis and ordering

- **Normal:** orders by the fused `parent_score` plus an exponentially decaying recency bonus; the final presentation order preserves that score.
- **Latest:** after relevance gating, orders by `doc_date` newest-first. It may first try a document-type hint; if that hides all results, it retries without the hint.
- **Trend:** uses an inferred time window when available, ranks candidates by relevance, then presents them oldest-first to make changes easier to compare.
- `upload_date` is not used in place of the medical document date for ordering.
- Explicit filters take precedence over inferred time windows. An inferred window narrows results only in trend mode.
- Results are grouped by `parent_id`: the best child excerpt is used as the citation, while the full parent text is retained as context for the doctor and LLM.

### Multilingual search

Query expansion/translation is optional. It is enabled by default with at most 3 variants, using OpenRouter and then Gemini as a fallback for this step. If expansion fails, the original query is used. Patient documents are not sent to the expansion service; only the doctor's question is sent. The embedding model runs locally.

### Clinical verification limits

- System instructions are kept separate from document text; documents are placed in the user message as data, not instructions.
- Instructions prohibit guessing and adding medical knowledge, require dates, and prohibit diagnosis or treatment recommendations.
- The verifier checks numbers with units, decimals, and some likely drug names; it tolerates a limited set of equivalent numeric formats.
- A limited list of Arabic/English clinical aliases supports matching some test and medication names across languages. It is not a complete medical dictionary.
- Bare integers are not always checked because they may be list numbering; drug-name detection is a heuristic, not a pharmacopoeia.
- A citation marker from the model cannot create a source. Every `Source` is built from a retrieved record, and invalid markers are removed.
- If verification fails on the second attempt, the unverified text is withheld while the sources remain available for direct review.

## 8. Security, privacy, and operations

### Backend responsibilities

The service trusts the supplied `patient_id` and does not know the end user's identity or permissions. Before any ingest, ask, or summary call, the Backend must:

1. Authenticate the user and verify their role and authorization for **this specific patient**.
2. Prevent browser/mobile clients from calling the service directly and never expose `RAG_API_KEY` to a client.
3. Send documents after OCR with stable `patient_id` and `document_id` values for retries.
4. Never assume that `202` means indexing is complete.
5. Display answers with their sources, and never present `no_records` or `not_found` as a clinical conclusion.

See [docs/BACKEND_SECURITY_CHECKLIST.md](./docs/BACKEND_SECURITY_CHECKLIST.md) for the detailed integration checklist.

### Protections implemented by the service

- Service-key comparison uses `secrets.compare_digest`.
- Patient isolation is enforced in Qdrant filters, including each hybrid-search branch and the outer query.
- CORS is closed by default and opens only for origins configured in `CORS_ALLOWED_ORIGINS`.
- An in-memory sliding-window rate limiter uses a hash of the API key plus the client host; authentication happens before quota is consumed. `RATE_LIMIT_PER_MINUTE=0` disables it.
- The JSONL audit log does not store the question, answer, document text, raw patient ID, or API key. Its fields include timestamp, `request_id`, endpoint, salted patient hash, HTTP status, latency, source count, mode, and result type.
- Set a stable, secret `AUDIT_HASH_SALT` in deployment. If empty, a random salt is generated per process, so hashes will not match across restarts.
- Operational logging is designed to use counts, statuses, provider names, and exception classes rather than clinical text.
- Retries for transient Qdrant and LLM errors are bounded; provider `Retry-After` is respected up to a cap.
- `model_guard` compares the dense dimension and manifest model signatures with the active configuration. A mismatch blocks the HTTP ingest, ask, and summary routes until reindexing and restart.
- `/ui` is a static developer page and is not itself authenticated; API calls it makes still require the key. Do not expose it publicly. The README notes that the development UI stores the key in browser `localStorage`; never put it in source code.

### Critical privacy limitation

With `DEIDENTIFY_ENABLED=true`, the service removes patterns matching national-ID numbers, phone numbers, and email addresses before sending context to an external LLM. **This is not full anonymization**: names, addresses, and free-text identifiers may remain. Clinical text also leaves the service environment when an external provider is called. The owner and legal advisor must resolve the privacy decision before real patient data is used. Do not use real patient records in tests.

### Scaling limits

Rate limiting is local to one process; multiple processes/instances do not share quota state. The current implementation has no answer cache. Do not make the service public just because CORS can be enabled; it is designed as an internal service.

## 9. Setup, running, and tests

Pinned dependencies in [requirements.txt](./requirements.txt) include FastAPI, Uvicorn, Pydantic Settings, the Qdrant client, FastEmbed, SQLAlchemy, the OpenAI SDK, pytest, and ruff. Python 3.14.6 was used in the implementation record; the project's formal Python support policy remains unresolved.

Set up a Windows environment from PowerShell:

```powershell
cd midecalRag
python -m venv env
.\env\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

Fill in secrets and values in `.env` locally; do not print or commit them. The current Settings require `RAG_API_KEY`, `QDRANT_URL`, and `OPENROUTER_API_KEY` to initialize. The Gemini key is optional in the settings, but is used as a fallback when available. See [`.env.example`](./.env.example) for variable names and template values only.

Run the service:

```powershell
python -m app.main
```

Or:

```powershell
uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

The default address is `http://127.0.0.1:8000`; the developer UI is at `http://127.0.0.1:8000/ui`. The first run may download large FastEmbed models; `EMBED_WARMUP_ON_STARTUP=false` helps run tests without model warm-up. For local development, start Qdrant with `docker compose up -d`, set `QDRANT_URL=http://localhost:6333`, and leave `QDRANT_API_KEY` empty. Do not use a test collection against real patient data.

Test and lint commands documented in the README:

```powershell
.\env\Scripts\python.exe -m pytest -q
.\env\Scripts\ruff.exe check app scripts tests
```

Phase verification scripts (some connect to Qdrant):

```powershell
.\env\Scripts\python.exe scripts\verify_phase_0.py
# Continue through:
.\env\Scripts\python.exe scripts\verify_phase_9.py
```

Evaluation:

```powershell
.\env\Scripts\python.exe scripts\evaluate_rag.py
.\env\Scripts\python.exe scripts\evaluate_rag.py --live
```

The standard evaluation uses real retrieval with a scripted LLM to avoid external-provider quota; `--live` calls the real provider. Reports are written to `eval/reports/`. According to the README and tests, live verification scripts use a dedicated test collection and a temporary manifest database; do not run them against production patient data.

## 10. Important settings

All environment access is centralized in [app/config.py](./app/config.py); variable names and safe template values are in [`.env.example`](./.env.example). Key settings include:

| Area | Main settings |
|---|---|
| Qdrant connection | `QDRANT_URL`, `QDRANT_API_KEY`, `COLLECTION_NAME`, `QDRANT_TIMEOUT_SECONDS`, `QDRANT_RETRY_ATTEMPTS` |
| Embeddings | `DENSE_MODEL`, `SPARSE_MODEL`, `DENSE_DIM`, `EMBED_BATCH_SIZE`, `EMBED_WARMUP_ON_STARTUP` |
| Database | `DB_URL` |
| LLM | `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OPENROUTER_BASE_URL`, `GEMINI_API_KEY`, `GEMINI_FALLBACK_MODEL`, `LLM_TIMEOUT_SECONDS`, `LLM_MAX_TOKENS`, `LLM_RETRY_ATTEMPTS` |
| Retrieval | `WIDE_K`, `FINAL_PARENTS`, `RELEVANCE_FLOOR`, `RECENCY_WEIGHT`, `RECENCY_DECAY_DAYS`, latest/trend keywords |
| Query expansion | `QUERY_EXPANSION_ENABLED`, `QUERY_EXPANSION_MAX_VARIANTS`, `QUERY_EXPANSION_TIMEOUT_SECONDS` |
| Summary | `CLINIC_DEFAULT_LANGUAGE`, `SUMMARY_DOCS_PER_TYPE`, `SUMMARY_MAX_DOCUMENTS`, `SUMMARY_MAX_CHARS` |
| Privacy and limits | `MAX_TEXT_CHARS`, `CHILD_MAX_CHARS`, `PARENT_MAX_CHARS`, `DEIDENTIFY_ENABLED`, `RECOVERY_STALE_SECONDS` |
| Security | `CORS_ALLOWED_ORIGINS`, `RATE_LIMIT_PER_MINUTE`, `AUDIT_ENABLED`, `AUDIT_LOG_PATH`, `AUDIT_HASH_SALT` |
| Time zone and logging | `CLINIC_TIMEZONE` (default `Africa/Cairo`), `LOG_LEVEL` |

The `RELEVANCE_FLOOR=0.0` decision is intentional: it disables the relevance gate. Evaluation on 35 cases found overlapping relevant and irrelevant score distributions; raising the threshold removes valid documents without sufficient improvement. The recommended path is a better embedding model or a reranker, not an arbitrary threshold.

## 11. Evaluation and known limitations

`data/eval/golden_dataset.json` is synthetic: 35 cases, 7 patients, and 19 documents according to the progress log. It covers latest, trend, exact-dose queries, conflicts, Arabic/English, filters, isolation, and patient summaries. Results before and after Phase 9 fixes are in `PROGRESS.md`. Key fixes include:

- Removing date re-sorting from normal mode so a newer prescription with a different dose does not outrank an exact-dose match.
- Adding a limited set of Arabic/English clinical aliases to the verifier.
- Reusing the Qdrant client, reducing recorded latency without changing quality in the comparison run.

The following items remain open or limited according to the latest progress log:

1. **Privacy decision O1:** whether clinical data may be sent to an external LLM provider or the service must move to self-hosting, subject to owner and legal review. The scrubber does not remove names.
2. **Absent-information accuracy:** `not_found_correctness` was recorded at 40% on the golden set. Irrelevant parents may reach the LLM; the prompt's refusal instruction is the primary guard.
3. **Medical review of the evaluation set:** cases are synthetic; the set needs expansion and medical review (the plan calls for 50–100 reviewed cases).
4. **Remaining ablations:** compare dense-only, BM25-only, and hybrid search; recency on/off; context prefix; BM25 settings; and a reranker experiment if approved.
5. **Cross-language Arabic quality:** a known warning is that an Arabic question may retrieve English text poorly (previously recorded at rank 5 of 6). Improving the verifier does not fix retrieval quality itself.
6. **Real OCR chunking review:** manual review of 20 documents is pending until realistic, non-sensitive OCR samples are available.
7. **Multi-instance deployment:** there is no shared rate limiter across processes.
8. **Operational runbooks:** reindexing, key rotation, and LLM outage handling still need documentation.
9. **Phase 10:** the post-delivery pilot and improvements have not started.

These are improvement items and decisions; they do not change the fact that the progress log marks Phases 0–9 complete within the approved scope.

## 12. Documentation discrepancies and source of truth

There is a documented inconsistency to be aware of when relying on provider descriptions:

- [README.md](./README.md) and some older comments in `app/config.py` describe OpenRouter as the only provider and say Gemini is not used for answer generation.
- However, [app/services/llm/factory.py](./app/services/llm/factory.py) builds a chain with OpenRouter followed by Gemini, and the newer descriptions in [app/services/llm/base.py](./app/services/llm/base.py) and [app/config.py](./app/config.py) describe Gemini as a generation fallback as well as a query-expansion fallback.
- Despite the fallback chain, `Settings` still requires `OPENROUTER_API_KEY` during initialization; do not assume that configuring only Gemini is enough to start the service.

This guide follows the code and the latest `PROGRESS.md` record, and notes that the README/older comments need to be reconciled. Never include API keys or `.env` values in shared documentation.

## 13. File map

| Path | Purpose |
|---|---|
| [app/main.py](./app/main.py) | FastAPI app, lifespan, recovery, model guard, middleware, errors, `/ui`, and CORS |
| [app/config.py](./app/config.py) | Settings and environment configuration |
| [app/api/routes.py](./app/api/routes.py) | Ingest, ask, and patient-summary routes |
| [app/api/deps.py](./app/api/deps.py) | Service API key and model-readiness checks |
| [app/api/ratelimit.py](./app/api/ratelimit.py) | Rate limiter |
| [app/schemas/contract.py](./app/schemas/contract.py) | Ingest/ask contract and sources |
| [app/schemas/summary.py](./app/schemas/summary.py) | Patient-summary contract |
| [app/schemas/errors.py](./app/schemas/errors.py) | API errors and response envelope |
| [app/db/models.py](./app/db/models.py) and [app/db/manifest.py](./app/db/manifest.py) | Document metadata and indexing status |
| [app/services/ingest_pipeline.py](./app/services/ingest_pipeline.py) | Ingestion and document-version lifecycle |
| [app/services/chunking/](./app/services/chunking/) | Chunkers and parent/child structures |
| [app/services/embedder.py](./app/services/embedder.py) | FastEmbed dense + sparse embeddings |
| [app/services/vectorstore.py](./app/services/vectorstore.py) | The only Qdrant integration module |
| [app/services/resolver.py](./app/services/resolver.py) | Document type/date resolution |
| [app/services/retriever.py](./app/services/retriever.py) | Query analysis, hybrid search, aggregation, and ordering |
| [app/services/generator.py](./app/services/generator.py) | Answer generation, citations, and verification |
| [app/services/patient_summary.py](./app/services/patient_summary.py) | Record collection and doctor brief generation |
| [app/services/prompt.py](./app/services/prompt.py) | Answer and summary instructions |
| [app/services/verifier.py](./app/services/verifier.py) and [app/services/deidentify.py](./app/services/deidentify.py) | Grounding checks and limited identifier redaction |
| [app/services/llm/](./app/services/llm/) | Provider interface, retries, and fallback chain |
| [app/services/audit.py](./app/services/audit.py) | JSONL audit log |
| [app/services/model_guard.py](./app/services/model_guard.py) and [app/services/reindexer.py](./app/services/reindexer.py) | Model mismatch detection and reindexing |
| [scripts/](./scripts/) and [tests/](./tests/) | Phase verification, evaluation, and tests |
| [static/index.html](./static/index.html) | Developer UI for manually exercising the three workflows |
| [RAG_CONTRACT_DUMP.md](./RAG_CONTRACT_DUMP.md) | Detailed contract extracted from the code |
| [RAG_PROJECT_PLAN (1).md](./RAG_PROJECT_PLAN%20(1).md) | Original project plan; some sections predate the current implementation |

