[Backend task index](README.md)  /  Phase 5 · Clinical evidence and follow-up

# T21 · Confirm indexing of a specific document version

Move a document to indexed only after the Python service confirms that the correct patient and version have been processed.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + Medical RAG |
| Inputs | [T16](16-ocr-recovery.md) |
| Used by | [T22](22-rag-evidence.md) |
| Guide coverage | B9 F7 |

## Current behavior

The worker posts OCR output using `doc:<version-id>`. Python returns 202 and maintains an internal manifest. Express leaves the row pending, then marks it unconfirmed after the timeout. No positive transition to `rag_indexed` was found. The handover found no local RAG URL or shared key.

## Scope and decisions

An upstream status contract is proposed work. Preserve access to the original and clinician OCR when indexing is unavailable. No production backfill or provider activation is authorized here.

## Implementation checklist

- [ ] Document `RAG_BASE_URL`, service key, timeouts, retry policy and Python-only provider configuration. Verify the service health route separately from end-to-end readiness. Internal Express health also requires the agent token.
- [ ] Agree a protected status lookup or authenticated completion callback based on the existing Python manifest. Bind the response to patient, opaque version identity and ingestion attempt. Return processing, indexed or failed with a safe code. Do not open Python’s SQLite database from Express.
- [ ] Keep 202 mapped to `rag_pending`. Reconcile only the same active version of a non-deleted document. Reject stale confirmations and repeated callbacks idempotently. Audit actual success and failure with safe identifiers.
- [ ] Handle network uncertainty by querying status before resubmitting. Distinguish no configuration, service failure, upstream processing and timeout. Reconcile existing `ocr_succeeded` rows only through an authorized retry or backfill.
- [ ] Use a synthetic collection to verify ingestion, confirmed status and a search with a matching citation. Coordinate the deletion controls in [T22](22-rag-evidence.md) before enabling patient evidence.

## Acceptance checks

- [ ] A 202 followed by processing remains pending. A matching confirmed version becomes indexed exactly once. A failed version remains retryable according to policy.
- [ ] An old callback after replacement, deletion or a newer attempt cannot resurrect an obsolete document. A mismatched patient result is withheld and recorded safely.
- [ ] A synthetic query cites the expected version. The UI never claims searchable status for unconfigured or unconfirmed processing.

## Completion evidence

Deliver request and response examples, a reconciliation trace and retry tests. If the status channel is unavailable, show unconfirmed state and avoid silently claiming completion.

## Repository starting points

- `Backend/services/documentJobRunner.js`
- `Backend/services/ragDocumentIdentity.js`
- `Backend/integrations/ragClient.js`
- `Backend/config/ragConfig.js`
- `Backend/utils/documentSerializers.js`
- `midecalRag/app/api/routes.py`
- `midecalRag/app/db/manifest.py`
- `midecalRag/app/services/ingest_pipeline.py`
- `Backend/tests/medicalRag.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
