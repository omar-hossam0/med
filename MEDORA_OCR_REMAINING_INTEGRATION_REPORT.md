# MEDORA — OCR Remaining Integration Gaps

Focused completion report for the four outstanding gaps. The OCR pipeline itself was **not**
rebuilt: no OCR model, engine, classifier, date extractor, cleaner, embedding model, chunking or
ranking behaviour was changed.

- Date: 2026-12-09
- Database head: **024** (55 tables, `db:validate` `[OK]`)
- Verification level: **compile-time and static only**. Comprehensive runtime testing is deferred
  by the project owner until accounts and application data exist (section H/I).

Status vocabulary: **Implemented** · **Statically verified** · **Compile-time verified** ·
**Not runtime verified** · **Deferred** · **Blocked**.

---

## A. Current repository audit

### A.1 What already existed (reused, not rebuilt)

| Area | Finding |
| --- | --- |
| RAG ingestion | `POST /rag/ingest` → manifest `create_processing` → background `process_document` → `mark_indexed` / `mark_failed`. Manifest row exists **before** the 202 is returned. |
| RAG manifest | `app/db/manifest.py` already had `get_document`, `mark_indexed`, `mark_failed`, `recover_stuck`; `Document` already stores `status`, `version`, `error_code`, `updated_at`. |
| Vector store | `vectorstore.delete_document()` and `delete_patient()` already existed. |
| Backend worker | `documentJobRunner.reconcileRag()` existed, but it only **timed out** `rag_pending` into `rag_failed` because no status endpoint existed. |
| Backend client | `integrations/ragClient.js` had a shared `send()` with timeout/retry/validation. |
| Document service | upload, list, get, soft delete, retry, storage, checksum, audit, `agent_executions` provenance. |
| Doctor chart | `GET /api/doctor/patients/:id/record` returns the **real** chart (demographics, conditions, medications, allergies, history, orders, results, reports) with `assertCareAccess` + audit. `doctorApi.getPatientRecord` already consumes it. |

### A.2 The four gaps, as they actually were

1. **No way to learn whether indexing finished.** `/rag/ingest` answered 202 and nothing else
   existed, so every document ended `rag_failed / rag_index_unconfirmed` after a ten-minute timeout.
2. **No way to revoke vectors.** `DELETE /api/patient/documents/:id` soft-deleted the row and removed
   the object, but the Qdrant points stayed — a deleted document could still be retrieved.
3. **No way to open the original file**, and `doc:` citations always resolved to
   `no_local_record`.
4. **The doctor profile had no document section.** The report's "mock patient data" blocker was
   **stale**: the chart already fetched real data; only the document section was missing.

### A.3 Files inspected before changing anything

`midecalRag/app/{api/routes.py, api/deps.py, db/models.py, db/manifest.py, services/ingest_pipeline.py, services/vectorstore.py}`,
`Backend/{integrations/ragClient.js, config/ragConfig.js, services/documentJobRunner.js, services/documentService.js, services/medicalRagService.js, services/ragDocumentIdentity.js, services/storageService.js, controllers/documentController.js, routes/patientDocumentsRoutes.js, routes/doctorDocumentsRoutes.js}`,
`src/{lib/api/doctor.ts, lib/api/patient.ts, lib/medical-ai/types.ts, components/patient/medical-records/*, components/doctor/patients/*, components/doctor/medical-ai/EvidencePanel.tsx}`.

---

## B. RAG indexing status

### B.1 Endpoint (new, additive)

```
GET /rag/documents/{document_id}/status?patient_id={patient_id}
X-API-Key: <rag service key>
```

```json
{
  "patient_id": "uuid",
  "document_id": "doc:<version-uuid>",
  "status": "indexed",
  "version": "abc123",
  "error_code": null,
  "child_count": 7,
  "updated_at": "2026-12-09T10:00:00Z"
}
```

- Registered on the existing router, so it inherits **`require_api_key`** and the rate limiter
  (verified: `router-level deps: ['require_api_key', 'require_rate_limit']`).
- **Patient-scoped**: a document that exists for another patient answers **404**, identical to an
  unknown id, so the endpoint cannot be used to probe for ids.
- Returns **no clinical content** — status, version, error code, child count and a timestamp only.
- `updated_at` is read from the manifest, never synthesised.

### B.2 Status mapping

| Manifest | Returned |
| --- | --- |
| `processing` | `processing` |
| `indexed` | `indexed` |
| `failed` | `failed` + `error_code` |
| `deleted` | `deleted` |
| row absent / other patient | HTTP 404 |

### B.3 Backend client

`ragClient.getDocumentStatus({ patientId, documentId })`. `send()` gained a `method` option so
GET/DELETE reuse the **same** timeout, retry, validation and logging path; it is still the only RAG
client. A 404 is returned as `{ status: "not_found" }` rather than thrown, because "not there" is a
state the worker must reason about. Status reads are **never retried** — the worker owns the cadence.

### B.4 Reconciliation (`documentJobRunner.reconcileRag`)

The timeout-only rule was replaced. Every tick, up to 25 `rag_pending` rows are polled:

| RAG answer | Action |
| --- | --- |
| `processing` | leave pending |
| `indexed`, newer than our request | `rag_indexed`, errors cleared |
| `indexed`, **older** than our request | ignore — belongs to a previous attempt |
| `failed` | `markRagFailed(rag_<code>)`, terminal |
| `deleted` | mirror locally as deleted |
| `not_found` | pending until the grace period, then `rag_failed / rag_index_not_found` (retryable) |
| unreachable | pending; the timeout fallback still applies |

### B.5 Stale-result protection

Two independent guards, neither requiring new columns:

1. **Time**: `updated_at` from the manifest is compared with `rag_requested_at`; a success older than
   the request is discarded (`RAG_STATUS_SKEW_MS` = 120 s of clock tolerance).
2. **Identity**: the RAG document id is derived from the **document version**
   (`doc:<version-id>`), so a re-upload indexes under a *different* id. A status for v1 can never
   mark v2 indexed.

### B.6 Frontend

Unchanged. `UploadedDocumentsList` already renders `rag_indexed` as **Ready** and polls while a row
is in flight, so reconciliation needs no UI work.

---

## C. RAG deletion synchronization

### C.1 Endpoint (new, additive)

```
DELETE /rag/documents/{document_id}?patient_id={patient_id}
X-API-Key: <rag service key>
```

```json
{ "patient_id": "uuid", "document_id": "doc:<version-uuid>",
  "status": "deleted", "existed": true, "already_deleted": false }
```

- **Patient-scoped**: a mismatched `patient_id` answers 404 and touches nothing.
- **Idempotent**: a repeat answers `already_deleted: true`; deleting a document that never existed
  answers `existed: false` and still succeeds (the worker retries).
- Order is deliberate: **points first, manifest second**. A crash between them leaves a row that
  still says `indexed` and a retry finishes the job; the reverse order would orphan vectors with no
  record that they must be removed.
- Reuses `vectorstore.delete_document`, which gained an optional `patient_id` so the revocation
  carries the same mandatory patient filter every read uses.

### C.2 Stale-ingest protection

`manifest.claim_processing()` now returns `False` when the row is already `deleted`, and
`process_document()` returns immediately in that case — **before** embedding or upserting. A worker
that finishes late can no longer resurrect a revoked document. `mark_indexed()` additionally refuses
to flip a `deleted` row back to `indexed`.

A genuine re-upload still works: it enters through `create_processing()` on the API path, which is an
explicit authorised lifecycle operation.

### C.3 Durable synchronization (migration 024)

`patient_documents` gained:

| Column | Purpose |
| --- | --- |
| `rag_delete_requested_at` | when revocation was asked for (set in the **same transaction** as the soft delete) |
| `rag_delete_attempts` | bounded retries (max 3) |
| `rag_delete_error_code` | last sanitised failure |
| `rag_deleted_at` | set **only** when the RAG confirmed |

Plus `CHECK (rag_deleted_at IS NULL OR rag_delete_requested_at IS NOT NULL)`, `CHECK attempts >= 0`,
and a partial index on the outstanding queue.

`synchronizeRevocations()` runs each tick: for each document that owes a revocation it deletes **every
version's** RAG id (a re-upload creates a new id, so deleting only the current version would leave an
older one searchable), then stamps `rag_deleted_at`. On failure it increments the counter and stores a
short code; the intent survives a restart because it lives in PostgreSQL.

### C.4 Preventing retrieval of revoked content

The requirement forbids relying on hiding a citation after generation, and the retriever exposes no
per-request exclusion filter. The permitted blunt option was chosen:

**`assertNoPendingRevocation()`** runs in `ask` and `summary` (after care access). If the patient has
any document with `rag_delete_requested_at IS NOT NULL AND rag_deleted_at IS NULL`, the request is
refused with **409 `rag_revocation_pending`** and no answer is generated at all.

That is self-healing: the guard clears as soon as the worker confirms the revocation. Conversation
history reads are deliberately **not** blocked — they read stored PostgreSQL rows, not the index.

### C.5 Retention limitations

The original object is deleted at soft-delete time; the audit trail and citation history are
preserved; rows are never hard-deleted. Whether original files must be retained for a legal period
remains an **unresolved policy** and was not changed here.

---

## D. Original document retrieval and citations

### D.1 Endpoints (new, additive)

```
GET /api/patient/documents/:id/file
GET /api/doctor/documents/:id/file
GET /api/doctor/documents/:id/file?version=<versionId>     ← the cited version
```

| Aspect | Behaviour |
| --- | --- |
| Patient auth | `requireRole("patient")`; ownership from the session, never the URL |
| Doctor auth | `requireRole("doctor")` + `accessService.assertCareAccess`; the read is audited as `patient_document_file` |
| Deleted document | 404 (excluded by `deleted_at IS NULL`) |
| Staff / Admin | no route exists |
| Storage | `storageService.get({ provider, key })` — the same abstraction, no second implementation |
| Integrity | SHA-256 recomputed and compared; mismatch → **409 `document_file_corrupt`** |
| Missing object | **404 `document_file_not_found`** (never a fabricated file) |

Response headers: `Content-Type` (whitelisted to `application/pdf`, `image/jpeg`, `image/png`),
`Content-Disposition: inline; filename="…"` (sanitised to `[A-Za-z0-9 ._-]`, 80 chars),
`Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`, `Content-Length`.

No storage key, filesystem path or credential is ever returned.

### D.2 Citation identity and version provenance

`doc:<version-id>` is resolved through `patient_document_versions`:

| Situation | Resolution |
| --- | --- |
| same patient, not deleted | **resolvable**, `kind: "patient_document"`, `openPath` pinned to `?version=<id>` |
| another patient | `patient_mismatch` — no link |
| deleted by the patient | `revoked` — no link, with an explanation |
| unknown id | `not_found` — no link |

Pinning matters: the current file may already be a re-upload, and showing that instead of the cited
version would misrepresent what the answer was based on. Session-report (`report:`) citations keep
their existing behaviour.

### D.3 Frontend

- Patient document rows gained an **Open** action → `/api/patient/documents/:id/file`.
- `EvidencePanel` now labels a resolvable link by kind (*"Open the uploaded document"* vs *"Open the
  original clinical record"*), opens it in a new tab, and explains a `revoked` source instead of
  silently showing nothing.

No redesign: the existing evidence list and document cards were reused.

---

## E. Doctor Patient Profile

### E.1 What the audit actually found

The previous report said the chart was mock-driven. **That is no longer true.**
`PatientProfileRoute` → `FullPatientProfile` already calls `doctorApi.getPatientRecord(patientId)` and
maps the response with `chartToRecord`; `patientId` comes from the real route. The only mock remnant
is `documents: []` in the adapter, which is why the Documents tab looked empty.

So no identity rewiring was needed — the patient id was already real.

### E.2 What was added

`DocumentsTab` now has two clearly separated sections:

- **Patient-uploaded documents** — `GET /api/doctor/patients/:id/documents`, showing title, type,
  document date, upload state, RAG state, type-discrepancy badge and an **Open** action.
- **Chart attachments** — the existing `record.documents` list (currently always empty; the chart has
  no attachment table).

Both are labelled: uploaded documents are **not approved clinical facts**. A doctor without care
access sees an authorization message, not an empty list.

### E.3 Deliberately out of scope

- No review/approval workflow was invented (policy still unresolved).
- No OCR text is written into `patient_medications`, `test_results`, `medical_conditions`,
  `patient_allergies` or `medical_history_entries`.
- Other mock-driven sections of the doctor dashboard were left alone; the chart itself is already
  real, so nothing fictional is shown for a real patient.

---

## F. Database changes

| Item | Result |
| --- | --- |
| New migration | **`024_rag_deletion_sync.sql`** (additive) |
| Columns | 4 on `patient_documents` |
| Constraints | 2 CHECKs |
| Index | 1 partial index on the outstanding revocation queue |
| DBML | updated (`patient_documents` columns + index) |
| Existing migrations | untouched (021, 022, 023 preserved) |
| Applied to | `medora_v1` (`Applied 024, skipped 23`) |

No table was recreated, reset or truncated. No rows were inserted.

---

## G. Files changed

**Created**

```
database/migrations/024_rag_deletion_sync.sql
Backend/tests/ragDocumentLifecycle.test.js
```

**Modified — RAG service (Python)**

```
midecalRag/app/db/manifest.py              get_document_status, mark_deleted, claim_processing
                                           returns bool, mark_indexed refuses 'deleted'
midecalRag/app/services/vectorstore.py     delete_document gains an optional patient scope
midecalRag/app/services/ingest_pipeline.py aborts when the claim is refused (revoked)
midecalRag/app/api/routes.py               GET status + DELETE document endpoints
```

**Modified — Backend**

```
Backend/integrations/ragClient.js          method-aware send(); getDocumentStatus; deleteDocument;
                                           validators
Backend/config/ragConfig.js                statusTimeoutMs
Backend/services/documentJobRunner.js      real status reconciliation + revocation sync
Backend/services/documentService.js        revocation intent on delete; getOwnFile; getFileForDoctor
Backend/controllers/documentController.js  streaming file handlers
Backend/routes/patientDocumentsRoutes.js   GET /:id/file
Backend/routes/doctorDocumentsRoutes.js    GET /documents/:id/file
Backend/services/medicalRagService.js      doc: citation resolution; pending-revocation guard
Backend/services/ragDocumentIdentity.js    corrected the stale "unresolvable" comment
Backend/tests/medicalRag.test.js           citation contract updated + 3 new cases
Backend/package.json                       test:rag-documents registered
database/medora.dbml                       migration 024 columns
```

**Modified — Frontend**

```
src/lib/medical-ai/types.ts                              patient_document kind, revoked reason
src/lib/api/doctor.ts                                    matching union
src/components/doctor/medical-ai/EvidencePanel.tsx       label by kind, revoked explanation
src/components/patient/medical-records/UploadedDocumentsList.tsx   Open action
src/components/doctor/patients/FullPatientProfile.tsx    real uploaded-documents section
```

**Confirmed untouched:** `Medora-ocr-service/**` (no OCR change at all), RAG embedding/chunking/
ranking/generation, `agentService`, `followUpService`, the Scheduler integration, appointment
workflows, and every clinical approval table.

---

## H. Technical verification

| Check | Command | Result |
| --- | --- | --- |
| Python imports | `python -c "import app.main"` | OK |
| RAG routes registered | route introspection | `/rag/documents/{id}/status` GET, `/rag/documents/{id}` DELETE present |
| RAG route auth | `router.dependencies` | `require_api_key`, `require_rate_limit` |
| Backend boots | `require('./server')` | OK |
| Backend routes | Express route introspection | `GET /:id/file` (patient), `GET /documents/:id/file` (doctor) |
| Backend offline suite | `npm run test:offline` | **163 passed, 0 failed** |
| New lifecycle tests | `npm run test:rag-documents` | **7 passed** |
| TypeScript | `npx tsc --noEmit` | clean |
| Lint | `npx next lint --dir src` | no warnings or errors |
| Schema | `npm --prefix Backend run db:validate` | `[OK]` 55/55 tables, 940 checks |

**No runtime verification was performed**, by instruction: no accounts, no seeded data, no documents
uploaded, no live OCR/RAG call, no browser walkthrough. Nothing in this report should be read as
evidence that the end-to-end workflow was executed.

The unit tests added are deterministic and need no database: the RAG client tests replace `fetch`, and
the citation tests use a fake query executor.

---

## I. Final integration status

| Requirement | Implementation | Technical verification | Remaining blocker |
| --- | --- | --- | --- |
| RAG document status | Implemented | Static (import + route + auth introspection) | — |
| Backend status reconciliation | Implemented | Compile-time + unit (client) | Not runtime verified |
| RAG deletion / revocation | Implemented | Static | — |
| Backend deletion synchronization | Implemented | Compile-time | Not runtime verified |
| Patient original-file access | Implemented | Static (route registered) | Not runtime verified |
| Doctor original-file access | Implemented | Static (route registered) | Not runtime verified |
| Uploaded-document citation resolution | Implemented | Unit (4 cases) | Not runtime verified |
| Doctor real patient identity | **Already real** — no change needed | Static (adapter audit) | — |
| Doctor document listing | Implemented | Compile-time | Not runtime verified |
| Doctor document details | Partially: metadata + Open in list | Compile-time | No separate detail drawer; `GET /api/doctor/documents/:id` is available and unused by the UI |

Not claimed: live integration, production readiness, or clinical approval.

---

## J. Deferred testing requirements

For the later phase, once accounts and data exist:

1. Create patient and doctor accounts and one care relationship.
2. Upload one synthetic PDF per document type.
3. Confirm real OCR extraction (Tesseract/Arabic still blocked on this machine).
4. Confirm `rag_pending` → **`rag_indexed`** reconciliation and that the UI shows *Ready*.
5. Delete a document; confirm vectors are revoked, `rag_deleted_at` is set, and Medical AI returns
   `409 rag_revocation_pending` until then.
6. Confirm `GET .../file` for patient and doctor, including the 404/409 paths.
7. Ask a Medical AI question whose answer cites an uploaded document; open the citation and verify it
   lands on the **cited version**.
8. Confirm a doctor without care access is refused on both the list and the file.
9. Confirm a deleted document's citation resolves to `revoked`.
10. Run the full manual guide end to end.
