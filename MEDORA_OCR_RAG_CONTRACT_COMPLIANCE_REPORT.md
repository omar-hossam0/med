# MEDORA — OCR-to-RAG Contract Compliance Review

**Verdict: contract-compatible after targeted corrections.**

Two genuine incompatibilities were found and corrected:

1. **Document identity (§7/§8)** — the RAG `document_id` was derived from the document
   *version*, so every re-upload minted a new id and superseded vectors were never removed.
2. **Deletion during active ingestion (§9)** — the revocation check ran only before embedding,
   leaving a window in which a stale job could recreate vectors after the deletion completed.

Everything else in the contract was already satisfied. No OCR model, extraction algorithm, engine,
classifier, date extractor, cleaner, embedding model, chunking, ranking, generation model, frontend
design, or unrelated integration was changed.

- Date: 2026-12-09
- Database: `medora_v1`, head **026**, 56 tables (`db:validate` `[OK]`)
- Verification level: **source-code inspection + non-destructive unit/offline checks only**

---

## 1. Method and limits

- The PDF is **not present in this workspace** (no `*.pdf` anywhere in the repository). The contract
  used for this review is the one supplied verbatim in the review request, cross-checked against the
  RAG service's executable contract at `midecalRag/app/schemas/contract.py` — the file whose own
  docstring states its field names "are copied exactly from the plan and must not change without
  owner approval".
- **No runtime verification was performed.** No accounts, no seeded data, no uploaded documents, no
  live OCR or RAG call, no external inference. Every "Compatible" below means *the code implements
  the stated shape*, not *the live system was observed to do so*.
- Checks executed: `node --test` offline suites (**176 passed, 0 failed**), `npx tsc --noEmit`
  (clean), `npx next lint --dir src` (clean), `npm --prefix Backend run db:validate` (`[OK]`), and
  Python import/route introspection.

---

## 2. Frontend upload fields (§1)

| Contract field | Expected type | Required | Current implementation | Compatible? | Evidence |
|---|---|---|---|---|---|
| `file` | PDF / supported image | Yes | `form.append("file", file, file.name)` | ✅ | `src/lib/api/patient.ts:513` |
| `user_selected_type` | String enum | Yes | `form.append("user_selected_type", input.type)`; type is `DocumentType` (the four values) | ✅ | `src/lib/api/patient.ts:514`, `UploadDocument.tsx` type cards |
| `user_selected_date` | `YYYY-MM-DD` | No | Appended **only when set**; empty string never sent | ✅ | `src/lib/api/patient.ts:516` |
| `title` | app-specific | No | Optional, ≤300 chars, does not alter OCR/RAG contracts | ✅ (allowed) | `src/lib/api/patient.ts:517` |
| patient id / document id | must NOT come from the browser | — | Neither is ever sent; both are derived server-side | ✅ | `documentService.createDocument` uses `ctx.actorId` |

Type-first ordering is enforced in the UI: the file input is disabled until a type is selected, and
no type is preselected.

---

## 3. Document-type enum (§1, §3)

| Value | Patient-selectable | Present in backend | Present in RAG | Evidence |
|---|---|---|---|---|
| `lab_result` | Yes | ✅ | ✅ | `documentService.js:30`; `contract.py:19-21` |
| `prescription` | Yes | ✅ | ✅ | same |
| `radiology` | Yes | ✅ | ✅ | same |
| `medical_report` | Yes | ✅ | ✅ | same |
| `session_report` | **No** | Rejected by `parseSelectedType` + DB CHECK | ✅ (RAG only) | `documentService.js:62-69`; migration `023` CHECK |

`session_report` is rejected twice on the upload path: `parseSelectedType` throws
`validation_error`, and `patient_documents_user_type_check` makes it unrepresentable. The RAG still
accepts it for the approved-report path, which is unchanged.

---

## 4. OCR output contract (§2)

| Field | Expected type | Required | Current implementation | Compatible? | Evidence |
|---|---|---|---|---|---|
| `raw_text` | non-empty string | Yes | `str = Field(min_length=1)` + non-blank validator | ✅ | `contract.py:23-38` |
| `lines` | `string[]` | Recommended / optional | `list[str] = Field(default_factory=list)` | ✅ | `contract.py:25` |
| `detected_doc_type` | string or null | No | `str \| None`, validated in the resolver | ✅ | `contract.py:26` |
| `extracted_date` | date string or null | No | `str \| None`, parsed in the resolver; invalid → ignored | ✅ | `contract.py:27` |
| max text length | 100 000 chars | Yes | `settings.max_text_chars`, enforced before chunking | ✅ | `routes.py:82-84` |
| `POST /ocr/extract` | preserved | — | Unchanged | ✅ | `Medora-ocr-service/app/main.py` (untouched) |

Line ordering is preserved end-to-end: the OCR service returns ordered lines, the backend stores them
as a JSON array (`patient_document_versions.ocr_lines`), and `buildIngestPayload` forwards the array
verbatim — no sorting, no re-flattening (`documentJobRunner.js:342`).

---

## 5. Backend → RAG ingestion payload (§3)

| Contract field | Expected type | Required | Current implementation | Compatible? | Evidence |
|---|---|---|---|---|---|
| `patient_id` | non-empty string | Yes | `document.patient_user_id` (from the session, never the body) | ✅ | `documentJobRunner.js:333` |
| `document_id` | non-empty string, **stable** | Yes | `uploadDocumentId(document.id)` → `doc:<document-uuid>` | ✅ **after correction** | `documentJobRunner.js:340` |
| `uploaded_at` | ISO-8601 datetime | Yes | `new Date(document.created_at).toISOString()` | ✅ | `documentJobRunner.js:337` |
| `user_selected_type` | enum | Yes | `document.user_selected_type` (DB-constrained) | ✅ | `documentJobRunner.js:338` |
| `user_selected_date` | `YYYY-MM-DD` or null | No | `dateOnly(...)` → `null` when absent | ✅ | `documentJobRunner.js:339` |
| `ocr_output` | object | Yes (for uploads) | Built from the persisted version, never from the request body | ✅ | `documentJobRunner.js:340-345` |
| `session_report_data` | object | No (mutually exclusive) | Sent as explicit `null` for OCR documents | ✅ | `documentJobRunner.js:346` |
| both sources at once | forbidden | — | RAG `model_validator` rejects it; backend never sends both | ✅ | `contract.py:97-118` |
| extra `source` field | not required | — | Not sent; the RAG derives it | ✅ | `documentJobRunner.js:331-348` |
| `POST /rag/ingest` + `X-API-Key` | preserved | — | Unchanged; key from `ragConfig` | ✅ | `integrations/ragClient.js` |

Payload keys are asserted exactly by `tests/documentEnvelope.test.js` ("carries exactly the contract
fields and no session report").

---

## 6. Session-report compatibility (§4)

| Requirement | Current state | Compatible? | Evidence |
|---|---|---|---|
| `session_report_data` still accepted | Unchanged | ✅ | `contract.py:44-83` |
| Structured fields preserved | `full_report_text`, `chief_complaint`, `history_of_present_illness`, `assessment_and_diagnosis`, `treatment_plan`, `consultation_date`, `approved_at` | ✅ | `contract.py:55-63` |
| Originates from the approved-report workflow | `report:<report-id>` path untouched | ✅ | `medicalRagService.js:35`, `reportDocumentId` |
| Never passes through OCR | Separate branch; no OCR call | ✅ | `medicalRagService.ingestApprovedReport` |
| Agent 1 not modified | No change | ✅ | — |

---

## 7. Type precedence (§5)

| Requirement | Current state | Compatible? | Evidence |
|---|---|---|---|
| `user_selected_type` is authoritative | RAG resolves on `request.user_selected_type` | ✅ | `routes.py:86-91`, `resolver.py:42` |
| OCR prediction kept separately | `ocr_detected_doc_type` stored on the version | ✅ | migration `023`; `documentSerializers.js` `ocr.detectedType` |
| Discrepancy recorded, not logged as content | `ocr.typeMismatch` boolean; no clinical text in logs | ✅ | `utils/documentSerializers.js:71` |
| User type never overwritten | `detected_doc_type` is never written back | ✅ | `documentJobRunner.js:343` |
| Type drives the processing strategy | Unchanged chunker selection | ✅ | `ingest_pipeline.py` |

---

## 8. Date precedence (§6)

| Priority | Implemented? | Evidence |
|---|---|---|
| 1. `user_selected_date` | ✅ | `resolver.py:126` `resolve_doc_date` |
| 2. `ocr_output.extracted_date` | ✅ | same |
| 3. Date parsed from `raw_text` | ✅ | same |
| 4. `uploaded_at` in `Africa/Cairo` | ✅ | same |

The frontend never prefills the date, never sends `""`, and the payload normalises a missing date to
`null` (`documentJobRunner.js:339`). The resolver itself was not modified.

---

## 9. Ingestion response and status semantics (§10)

| Requirement | Current state | Compatible? | Evidence |
|---|---|---|---|
| `202 {document_id, status:"processing"}` | `IngestAccepted` unchanged | ✅ | `contract.py:121-124`, `routes.py:120` |
| 202 ≠ indexed | Backend keeps `rag_pending` until the status endpoint confirms | ✅ | `documentJobRunner.reconcilePendingIngestions` |
| `rag_pending` / `rag_indexed` / `rag_failed` distinguished | Three distinct states + `ocr_*` | ✅ | migration `023` status CHECK |
| Status endpoint preserved | `GET /rag/documents/{id}/status` | ✅ | `midecalRag/app/api/routes.py` |
| Older attempt cannot mark a newer version indexed | `updated_at` vs `rag_requested_at` comparison (±120 s) | ✅ | `documentJobRunner.js` `reconcilePendingIngestions` |

---

## 10. The incompatibility that mattered — document identity (§7)

### 10.1 What the contract requires

`document_id` identifies the **same logical medical document across updates**. A correction or
re-upload must re-ingest with the same `document_id`; the RAG manages its own internal version and
replaces the superseded content.

```
Original:  document_id = doc:123, version = 1
Updated:   document_id = doc:123, version = 2
```

### 10.2 What the code did

`buildIngestPayload` derived the id from the **version row**:

```js
// before — documentJobRunner.js:336
document_id: uploadDocumentId(version.id),   // → doc:<version-uuid>
```

Every re-upload therefore produced a different `document_id`.

### 10.3 Why that is incompatible

The RAG's versioned replacement is written as "upsert the new points, then delete every other version
**of this `document_id`**":

```python
# ingest_pipeline.py
ups(points, ...)
dele(request.document_id, keep_version=version, ...)
```

With a per-version id, that delete targets an id whose only points are the ones just written — the
previous version's points live under a *different* id and are never touched. Consequences:

- §8 violated: **superseded versions stayed searchable indefinitely**, so Medical AI could answer
  from a corrected or replaced document.
- The RAG manifest accumulated one permanent `indexed` row per version.
- Revocation had to be written as a loop over every version (a workaround compensating for the wrong
  identity) — evidence that the identity was wrong rather than the deletion logic.

### 10.4 Correction applied

| Location | Change |
|---|---|
| `documentJobRunner.js:340` | `document_id: uploadDocumentId(document.id)` — the logical document |
| `documentJobRunner.js:490` | status polling uses `uploadDocumentId(row.id)` |
| `documentJobRunner.js:604-616` | revocation deletes the stable id **and** every legacy per-version id |

After the change the RAG's own `keep_version` replacement works as designed: one stable id, N
internal versions, only the newest searchable.

### 10.5 Preserving existing integrations

- Version history is untouched: `patient_document_versions` still holds every version; nothing was
  deleted or rewritten.
- The version id is still recorded on each ingest execution and on the OCR execution row.
- The RAG contract is unchanged — no field was added, removed or renamed.
- Previously stored citations keep working (see §11).

---

## 11. Citation-version provenance (§12)

`Source` carries only `{document_id, doc_type, doc_date, reference_snippet}` — there is no version
field, so provenance has to be reconstructed in the backend.

`resolveSources` now accepts **both** id forms:

| Citation id | Resolution | Provenance |
|---|---|---|
| `doc:<document-id>` (current) | `patient_documents` | version = `current_version_id`, only when `status = 'rag_indexed'` |
| `doc:<version-id>` (legacy) | `patient_document_versions` | version = the cited version, exactly |

Guards, unchanged in spirit and re-verified:

| Condition | Result | Evidence |
|---|---|---|
| Unknown id | `not_found`, no link | `medicalRagService.resolveSources` |
| Another patient's document | `patient_mismatch`, no link | same |
| Patient deleted it | `revoked`, no link | same |
| Document re-uploaded and index not current | `version_ambiguous`, no link | **new** |
| Cited version superseded by a newer one | resolvable, `superseded: true`, link pinned to the cited version | **new** |

The `version_ambiguous` state exists because a stable id carries no version: while the document is
`ocr_pending` / `rag_pending`, the RAG may still hold the previous content while the file on disk is
the new one. Opening the current file there would silently show a *different* document, which §12
forbids — so the honest answer is "the exact version cannot be established". This is exactly the
outcome §12 permits.

Session-report (`report:`) citations are untouched.

---

## 12. Superseded versions in Qdrant (§8)

| Requirement | After correction |
|---|---|
| Current version searchable | ✅ new points upserted under the stable id |
| History retained in PostgreSQL | ✅ all versions still present |
| Superseded content removed from retrieval | ✅ `dele(document_id, keep_version=new)` now matches the old points |
| Failed cleanup cannot silently expose obsolete content | Cleanup failure surfaces as `rag_failed` on the status path; the document is not reported indexed |

Legacy points from before the correction remain under their old per-version ids. They are removed by
the revocation path (`documentJobRunner.js:614`) and, for documents that are still live, by the next
re-ingest under the stable id — which writes the new version and then deletes other versions of the
stable id only. **A one-time cleanup of legacy ids for live documents is not automated**; see §14.

---

## 13. Deletion during active ingestion (§9)

### 13.1 What was protected

`manifest.claim_processing()` returns `False` for a `deleted` row and `process_document` aborts
before chunking — so a job queued *before* the deletion, but not yet started, is safe.

### 13.2 The remaining window

Chunking + embedding take seconds. A revocation landing inside that window was not re-checked:

```
claim_processing (row not deleted)  →  chunk  →  embed  →  ups()   ← deletion happened here
```

The deletion path had already removed the points and marked the manifest `deleted`, and the backend's
revocation worker had already stamped `rag_deleted_at`. The late `ups()` then recreated the vectors,
`mark_indexed` refused to flip the manifest, and **nothing would ever clean the points up again** —
a permanent leak of a revoked document.

### 13.3 Correction

A second manifest read immediately before the vector write:

```python
# midecalRag/app/services/ingest_pipeline.py
current = manifest.get_document_status(request.document_id)
if current is None or current["status"] == "deleted":
    logger.info("ingest_aborted_revoked_before_upsert document_id=%s", request.document_id)
    return
ups(points, ...)
```

This is the narrowest possible fix: one read, at the last boundary before the write, using the
existing manifest — no new table, no new state, no change to the embedding or chunking path.

Preserved: patient isolation (the filter is unchanged), durable deletion synchronization (migration
`024` columns and worker), soft deletion, audit records, and the 409 `rag_revocation_pending` guard
that blocks Medical AI while a revocation is owed.

---

## 14. RAG query and summary contracts (§11)

| Endpoint | Status | Fields verified |
|---|---|---|
| `GET /health` | preserved | — |
| `POST /rag/ingest` | preserved | see §5 |
| `POST /rag/ask` | preserved | `patient_id`, `doctor_query`, `chat_history`, `optional_filters{doc_type, date_from}` — `contract.py:132-138` |
| `POST /rag/patient-summary` | preserved | `patient_id`, `language`, `max_documents` (+ optional `optional_filters`) — `summary.py:42-50` |
| `GET /rag/documents/{id}/status` | additive extension | does not alter the four original endpoints |
| `DELETE /rag/documents/{id}` | additive extension | same |

`Source` fields remain exactly `document_id`, `doc_type`, `doc_date`, `reference_snippet`.

One application-level behaviour to note: `medicalRagService.ask`/`summary` return **409
`rag_revocation_pending`** while a document revocation is outstanding. That is a Medora authorization
decision taken *before* calling the RAG, not a change to the RAG's request or response contract — the
RAG is never called in that state.

---

## 15. Files changed

**Backend**

| File | Reason |
|---|---|
| `Backend/services/documentJobRunner.js` | stable `document_id` in the payload, status polling, revocation covering stable + legacy ids |
| `Backend/services/medicalRagService.js` | resolve `doc:<document-id>` and legacy `doc:<version-id>`; `version_ambiguous` / `superseded` |
| `Backend/tests/documentEnvelope.test.js` | asserts the stable identity + a re-upload keeping it |
| `Backend/tests/medicalRag.test.js` | 3 new cases for stable id, ambiguous version, superseded legacy id |

**RAG service**

| File | Reason |
|---|---|
| `midecalRag/app/services/ingest_pipeline.py` | re-check the manifest immediately before the vector write |

**Frontend (types and copy only, no design change)**

| File | Reason |
|---|---|
| `src/lib/medical-ai/types.ts`, `src/lib/api/doctor.ts` | `version_ambiguous` reason, `superseded` flag |
| `src/components/doctor/medical-ai/EvidencePanel.tsx` | honest message for the new states |

**Docs**

| File | Reason |
|---|---|
| `MEDORA_OCR_MANUAL_TESTING_GUIDE.md` | corrected the `doc:<version-id>` statement |

**Explicitly unchanged:** the OCR service (all files), OCR model/engines/classifier/date
extractor/cleaner, RAG embeddings/chunking/ranking/generation, `agentService`, the Scheduling Agent,
appointment workflows, Agent 1, and the Unified Medical Records and Doctor Dashboard designs.

---

## 16. Verification performed

| Check | Command | Result |
|---|---|---|
| Backend offline suite | `npm --prefix Backend run test:offline` | **176 passed, 0 failed** |
| Contract envelope | `tests/documentEnvelope.test.js` | stable id asserted, keys exact |
| Citation resolution | `tests/medicalRag.test.js` | 47 passed (incl. 3 new) |
| RAG imports / routes | `python -c "import app.main"` + route introspection | OK, 5 endpoints + 2 extensions |
| TypeScript | `npx tsc --noEmit` | clean |
| Lint | `npx next lint --dir src` | clean |
| Schema | `npm --prefix Backend run db:validate` | `[OK]` 56 tables, 946 checks |

**Not performed:** live ingestion, live OCR extraction, live RAG retrieval, Qdrant inspection,
browser walkthrough. Those belong to the deferred testing phase.

---

## 17. Remaining risks and follow-ups

1. **Legacy vectors for live documents.** Documents ingested before this correction still have points
   under `doc:<version-id>`. Revocation cleans them; a live document's legacy points are only removed
   when it is next re-ingested (the stable-id ingest replaces the id, not the old one). A one-time
   sweep calling `DELETE /rag/documents/doc:<version-id>` for historical versions is recommended
   before the testing phase — deliberately **not** run now, because it writes to the shared index.
2. **Citations for stable ids carry no version.** `version_ambiguous` is the honest fallback. If
   version-level citation provenance becomes a hard requirement, the smallest fix is an optional
   `document_version` echo in `Source`, which is a contract change requiring owner approval.
3. **`user_avatars` migration file gap** (from the previous task, unrelated to this review): version
   `025` is recorded but its file is absent; `026_user_avatars_reconcile.sql` recreates the schema
   idempotently.
