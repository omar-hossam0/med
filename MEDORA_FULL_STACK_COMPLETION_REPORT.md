# MEDORA — Full-Stack Integration Completion Report

**Date:** 2026-12-13
**Branch:** `main`
**Migration head:** `028_document_ocr_consent.sql`
**Scope:** implementation and static verification. Comprehensive live end-to-end testing is explicitly deferred to the separate testing phase.

---

## A. Repository baseline

### A.1 What was actually checked out

| Item | Observed |
|---|---|
| Branch | `main` |
| Working tree at start | clean; HEAD `c98e204` (merge, 2026-12-13 09:56 +0200) |
| Applied migration history | 26 rows, `001`–`026` |
| Applied `022` | `022_ai_scheduling.sql` |
| Applied `023` | `023_patient_documents.sql` |
| Applied `024` | `024_rag_deletion_sync.sql` |
| Applied `025` | `025_user_avatars.sql` — **file absent from the repository** |
| Applied `026` | `026_user_avatars_reconcile.sql` |
| Public relations | 58 at start (56 base tables + 2 views) |
| Backend routers | 12 files in `Backend/routes/` |
| Python services | `Medora-ocr-service/`, `midecalRag/`, `scheduler_api.py` |

### A.2 Conflicts between the historical report and the repository

The December 12 report described a different migration layout. The checked-out repository had:

- **Two files numbered 023**: `023_ai_scheduling.sql` and `023_patient_documents.sql`.
- **Two files numbered 024**: `024_single_admin_concurrency.sql` and `024_rag_deletion_sync.sql`.
- **No `022_*` file**, although the database had applied `022_ai_scheduling.sql`.
- **No `025_user_avatars.sql`**, although the database had applied it.

The migration loader refuses duplicate numbers, so `npm run db:validate` and `npm run db:migrate` both failed before doing anything:

```
Duplicate migration version 023: "023_ai_scheduling.sql" and "023_patient_documents.sql".
```

Checksum comparison against `schema_migrations` proved the intended layout:

- `023_ai_scheduling.sql` had **exactly** the checksum recorded for version `022` → it had been renamed away from its applied version.
- `023_patient_documents.sql` matched version `023`.
- `024_rag_deletion_sync.sql` matched version `024`.
- `024_single_admin_concurrency.sql` was **never applied**.
- `026_user_avatars_reconcile.sql` matched version `026`.

### A.3 Reconciliation performed

| Action | Reason |
|---|---|
| `023_ai_scheduling.sql` → `022_ai_scheduling.sql` | Restores the filename whose bytes the database actually recorded. No renumbering of an applied migration. |
| `024_single_admin_concurrency.sql` → `027_single_admin_concurrency.sql` | It was never applied and collided with an applied version. Moving an **unapplied** file to the next free number is safe. |
| Added `database/migrations/EXTERNALLY_APPLIED.json` | Documents version `025` (checksum `ee866f71…`) as applied-but-file-lost. The runner accepts it **only** when the recorded checksum matches. |
| Extended `validateHistory` | Allows a missing file only when it is listed in that manifest with the exact checksum; unknown versions still fail. |
| Restored four missing DBML Table blocks | `patient_documents`, `patient_document_versions`, `appointment_scheduling_runs`, `appointment_scheduling_results`. The merge had kept their Refs and TableGroups but dropped the definitions. |
| Corrected `EXPECTED_TABLE_COUNT` | 53 → 56, matching the live schema instead of a stale report. |

`EXTERNALLY_APPLIED.json` is not a way to hide drift: an entry is accepted only if the database checksum equals the manifest checksum, and the file explicitly says to remove the entry if the file is ever restored.

### A.4 Genuine defects found during the audit

| Defect | Evidence | Impact |
|---|---|---|
| `ocrClient.js` declared `userMessageFor` twice | `require("../utils/documentErrors")` plus a local `function userMessageFor` | `SyntaxError` on import. This broke `tests/medicalRag.test.js` and every document-processing path. Fixed by deleting the duplicate local copy. |
| Patient document API client was missing entirely | `UploadDocument.tsx` called `patientApi.uploadDocument`; `UploadedDocumentsList` called `listDocuments`, `retryDocument`, `deleteDocument` | TypeScript errors and a non-functional document UI. Added the methods and aligned the types with the real serializer. |
| `patientClinicalService` hardcoded `documents: 0` | line 221 | Dashboard and Medical Records badges always showed zero. Replaced with a real `COUNT(*)`. |
| Upload limit mismatch | frontend 10 MB, backend/OCR 20 MB | Aligned to 20 MB. |
| WebP accepted by storage but not served | `SERVEABLE_MIME` excluded `image/webp` | A WebP upload could be stored but not opened. Added WebP end to end. |
| Report generation had no UI action | `/transcript-versions/:id/regenerate` existed; no client method or button | Added the client method, provider action, button, and an honest 503 when dispatch is disabled. |
| Doctor document view never showed OCR text | no `ocrText` reference anywhere in `src/components/doctor/` | Added an on-demand machine-read panel. |

---

## B. Agent and consultation workflow

### B.1 What already existed

The report-generation pipeline is real and well-designed, not a stub:

- `Backend/services/reportDispatch.js` — durable `agent_executions` queue, claim/complete lifecycle, lease expiry, idempotency key, input hash, provider/model provenance.
- `Backend/scripts/report-worker.js` — separate process that claims a job, calls `REPORT_PROVIDER_URL`, and posts validated drafts back. It refuses to start without separate worker credentials and model metadata.
- `Backend/services/agentService.js` — `reports()` delegates to `reportDispatch.complete`; `profileOrganization()` persists validated proposals; `followUpScheduling()` exists.
- `Backend/services/clinicalReviewService.js` — transcript versioning, approval, report version review, publication, withdrawal.
- Doctor UI — report review, approve/reject, Report 1 publish, proposal review/apply were already wired to real endpoints.

### B.2 What was completed

| Change | Detail |
|---|---|
| `doctorApi.regenerateReports` | Calls the existing `POST /api/doctor/transcript-versions/:id/regenerate` with a per-click `generation_id` (the server's idempotency intent). |
| Provider action | `ConsultationWorkflowProvider.regenerateReports` runs the call, reloads the snapshot, and surfaces the error without fabricating a draft. |
| UI action | `ReportsStep` now has a **Generate reports** button and renders `actionError` in the empty state. |
| Honest failure | `reportDispatch.regenerate` now returns `503 dispatch_paused` when `AGENT_DISPATCH_ENABLED` is not true, instead of queueing silently into a paused deployment. |
| Copy | The empty state no longer claims generation is impossible forever; it states that nothing is simulated and that a real provider is required. |

### B.3 What is still blocked

**No report-generation provider exists in the repository.** `report-worker.js` requires:

```
AGENT_DISPATCH_ENABLED=true
AGENT_SERVICE_TOKEN=<set>
REPORT_PROVIDER_URL=<reachable endpoint>
REPORT_PROVIDER_TOKEN=<set, different from AGENT_SERVICE_TOKEN>
REPORT_PROVIDER=<name>
REPORT_MODEL=<name>
REPORT_MODEL_VERSION=<version>
REPORT_PROMPT_VERSION=<version>
```

`AGENT_DISPATCH_ENABLED` is absent from `Backend/.env`, so the API correctly returns 503. No model was selected or invented: choosing a clinical generation model without project approval is explicitly out of scope. **Report generation is therefore wired but not operational.**

### B.4 Report 2 profile organization

- The backend-owned workflow exists: `POST /api/internal/agents/profile-organization` validates a proposal array against `PROPOSAL_TARGETS` / `PROPOSAL_TYPES`, requires an **approved Report 2 version**, inserts `record_update_proposals`, and records an `agent_executions` row.
- Doctor review and apply are implemented in `medicalRecordService`.
- **Missing:** a deterministic mapper from the Report 2 content object to proposals. The repository does not define a stable Report 2 JSON schema, so inventing field names would create clinical facts from guessed keys. This is documented as a blocker rather than implemented speculatively.

### B.5 Report 3

Preserved exactly as-is: type `report_3_medical_report`, storage, versioning and authorization unchanged. No patient-facing page or publication channel was added. Purpose/recipient remain unresolved.

---

## C. Patient medical documents

| Item | State |
|---|---|
| Unified Medical Records | Preserved at `/patient/medical-records` with Visits, Prescriptions, Lab Results, Imaging, Reports, Documents. Legacy routes remain. |
| Real listing | `UploadedDocumentsList` loads `GET /api/patient/documents`, polls every 5 s only while a document is pending, stops on unmount and terminal states. |
| Mock removal | `MedicalRecordsModule` no longer seeds `documents` from `@/lib/mock/medicalRecords`; the array is empty and the real list is the only document source. |
| Upload | Multipart via the existing `requestForm` (no manual `Content-Type`), type-first, duplicate-submit disabled, HTTP 202 shown as “accepted/processing”. |
| Categories | Exactly `lab_result`, `prescription`, `radiology`, `medical_report`. `session_report` is rejected by the backend and never offered. |
| Limits | 20 MB end to end: frontend, `STORAGE_MAX_BYTES`/`OCR_MAX_BYTES`, multer, storage, OCR client. |
| Formats | PDF, JPEG, PNG, WebP. TIFF is supported by storage/OCR but deliberately not offered because browsers cannot preview it. |
| Patient OCR privacy | `documentSelect()` includes OCR text only when `includeText` is true; the patient serializer defaults to false and only the doctor detail path passes true. Verified across list, detail, upload, retry and delete responses. |
| Doctor OCR access | New “Read text” panel loads `GET /api/doctor/documents/:id`, shows engine, pages, detected type/date, the raw text, and ordered lines, labelled **machine-read — not a verified clinical result**. |
| Original file | `GET /api/patient/documents/:id/file` and `/api/doctor/documents/:id/file` enforce ownership/care access, exact `?version=`, checksum verification, `Content-Disposition: inline`, `Cache-Control: private, no-store`, `nosniff`. WebP added to the serveable set. |
| Status mapping | `uploaded`, `ocr_pending/running`, `ocr_succeeded`, `rag_pending`, `rag_indexed`, `ocr_failed`, `rag_failed`, `upload_failed`, `deleted` are distinct in the UI. 202 is never treated as indexed. |
| Retry | Backend-computed `canRetry` (OCR failed, RAG failed, OCR succeeded) is now serialized; the UI no longer guesses. |
| Counts | `patientClinicalService` returns a real `COUNT(*)` of non-deleted documents; the Documents tab badge uses the list pagination total. |
| Quality | Deterministic `quality.needsReview`, raised only for a detected type/date disagreement. No confidence percentage, no line-count threshold. |

### C.1 Consent (decision D2 / B7)

- **Migration 028** adds `ocr_consent_at`, `ocr_consent_version`, `ocr_consent_scope`, `ocr_consent_actor_user_id` to `patient_documents`.
- **Enforcement:** `assertConsent` runs before a row or object is created, and again on retry. It only requires consent when the configured engine is `gemini`. The current `.env` uses `OCR_PATIENT_ENGINE=tesseract`, so no external transfer occurs today.
- **Audit:** `document.uploaded` records `external_ocr_required`, `ocr_consent_scope`, `ocr_consent_version`.
- **UI:** a non-preselected disclosure checkbox; the backend remains the authority (the browser cannot grant consent on its own, and the form does not block a local-only upload).
- **Retry:** a document with no recorded consent cannot be re-queued for external processing.

---

## D. Medical RAG

| Item | State |
|---|---|
| Configuration | `RAG_BASE_URL`, `RAG_API_KEY`, `RAG_REQUEST_TIMEOUT_MS` present; service variables documented in the RAG service. Not runtime verified in this task. |
| Ingestion envelope | `buildIngestPayload` sends exactly `patient_id`, `document_id`, `uploaded_at`, `user_selected_type`, `user_selected_date`, `ocr_output`, `session_report_data: null`. |
| Stable identity | `document_id: uploadDocumentId(document.id)` — the **logical document**, not the version. Verified in `documentJobRunner.buildIngestPayload` and in the new unit test. |
| Type/date precedence | User-selected type is authoritative; OCR type/date are forwarded as evidence; RAG resolves the date fallback chain. Unchanged. |
| Status reconciliation | `GET /rag/documents/:id/status?patient_id=` exists; `processing/indexed/failed/not_found` map to `rag_pending/rag_indexed/rag_failed`. A success older than `rag_requested_at` is rejected. |
| Deletion | Soft delete + durable `rag_delete_requested_at`; worker deletes the stable id **and** every legacy `doc:<version-id>` id; records `rag_deleted_at`. |
| Revoked evidence | Deleted documents resolve as `revoked` and are not linkable. `rag_revocation_pending` still blocks Medical AI when a revocation is owed. |
| Citation provenance | Legacy `doc:<version-id>` citations open the exact version. Stable-id citations now return `version_ambiguous` when the document has **more than one version**, because the exact cited file cannot be proven; this prevents silently opening a newer file. |
| Session reports | `report_id` + `user_selected_type=session_report` path builds `session_report_data` from the approved report version. |

### D.1 Known limitation

The ingestion-attempt reconciliation still compares upstream `updated_at` against `rag_requested_at`. It rejects an older success but cannot cryptographically identify a specific attempt, because the RAG status payload exposes no backend-supplied generation token and the original ingestion contract has no such field. Adding one unilaterally would break the “do not change the mandatory ingestion fields” rule. This is recorded as an unresolved hardening item, not hidden.

### D.2 Superseded-vector cleanup

Deletion revokes both the stable id and every legacy per-version id. Re-ingestion under the stable id relies on the RAG service replacing its own internal version for that id. No destructive cleanup was run against Qdrant, and no collection-wide operation was added.

---

## E. AI Scheduling

| Item | State |
|---|---|
| Existing agent | `scheduler_api.py` reused unchanged: LangGraph, Groq-hosted model, deterministic slot assignment, `/health`, `/ready`, `/schedule`. |
| Backend integration | `schedulerClient.js` + `aiSchedulingService.js` preserved. |
| Configuration | `SCHEDULER_ENABLED=true`, `SCHEDULER_ALLOW_REAL_PATIENTS=false`, base URL and key present. The governance gate is closed, which is correct until approval is recorded. |
| Patient narrative | `fetchEligible` now selects `a.patient_notes`; eligibility accepts notes **or** reason; the case is `patient_notes || reason`, capped at 1 000 characters (the column limit). |
| Flexible requests | Already implemented in `schedulingService.createAppointment` (`flexible: true`, no times). The patient UI now exposes it. |
| Immediate triage | New `triageService.triageOne`: one patient, empty `freedate`, 4 s timeout, zero retries, no `appointment_scheduling_runs` row, no slot, never throws. |
| Booking durability | Triage runs **after** the booking transaction commits. Any failure returns the ordinary booking result. |
| Level-1 response | The booking response gains `emergency: { level: 1, message }` only for a validated Level 1. HTTP status is unchanged. |
| Patient UI | Persistent emergency notice above the form; “Describe your symptoms” with a 1 000-character counter; flexible toggle; blocking urgent panel on Level 1 that states the request was saved but is not emergency care. |
| Staff / doctor | Existing `AiSchedulingPanel` and `SchedulingReviewPanel` remain wired; no duplicate dashboard. |
| Manual booking | Untouched and independent of the scheduler. |

Because `SCHEDULER_ALLOW_REAL_PATIENTS=false`, `triageOne` currently returns `unavailable` with `real_patients_not_approved`. Booking still succeeds. This is the intended governance behavior, not a defect.

---

## F. Frontend completion

| Area | Change |
|---|---|
| Patient documents | Completed the missing API client (`uploadDocument`, `listDocuments`, `getDocument`, `retryDocument`, `deleteDocument`); aligned `ApiMedicalDocument` with the serializer (`ocr.attempts`, `rag.status/attempts`, `quality`, `consent`, `canRetry`); removed the duplicate `DocumentType`/`DocumentStatus` declarations that made `deleted` invisible to the type checker. |
| Upload | 20 MB, WebP, consent disclosure, backend-authoritative consent. |
| Documents list | Real data only; fixture seed removed; status labels, retry/delete, original-file link, mismatch badges. |
| Booking | Emergency notice, symptom narrative, flexible request, urgent Level-1 panel. |
| Doctor | Machine-read OCR panel with engine/pages/detected type/date, raw text, ordered lines. |
| Doctor reports | Generate/retry action wired to the real endpoint with honest 503 handling. |
| Receptionist | Patients module (directory, details, appointment history, registration wizard, edit dialog) preserved; Overview quick actions now link to real routes. |
| Design | Existing tokens, ThemeProvider, cards, dialogs, tables and light/dark modes reused. No new design system. |
| Deferred | Optional `?document=<id>` deep link (requires routing work beyond the scope); “Appointment proposed” label (no proposal state is exposed on the patient appointment list). |

---

## G. Database

| Item | Value |
|---|---|
| Migrations applied in this task | `027_single_admin_concurrency.sql`, `028_document_ocr_consent.sql` |
| Final migration head | `028` |
| Local files / applied | 27 local files, 27 matching checksums, 1 externally applied (`025`) |
| Pending versions | none |
| Public base tables | 56 |
| DBML tables | 56 |
| DBML refs | 147 |
| DBML validation | `[OK]` |
| Data modified | none. No reset, truncate, seed or admin bootstrap. |
| Existing tables | none recreated or renamed. |

`028` is additive and idempotent (`ADD COLUMN IF NOT EXISTS`). `027` creates the single-admin unique index; the database had exactly one admin assignment, so it applied cleanly.

---

## H. Security and privacy

- Patient OCR text is excluded by serializer default; only the doctor detail path includes it after `assertCareAccess`.
- Original files are served only through authenticated routes with ownership/care checks, exact version validation, checksum verification and private cache headers.
- Consent is enforced server-side before storage/queueing and re-checked on retry.
- Internal service calls use `x-service-token`; no service key is exposed to browser code.
- The scheduler governance gate (`SCHEDULER_ALLOW_REAL_PATIENTS`) remains false.
- Login rate limiting: production is fixed at 10 attempts / 15 minutes; a higher ceiling requires `NODE_ENV !== production` **and** `AUTH_DEV_RATE_LIMIT=true`. Tested.
- Report generation refuses to queue when dispatch is disabled rather than pretending success.
- No clinical text or credentials are written to operational logs by the new triage path.

---

## I. Configuration

### I.1 Variables added to `Backend/.env.example`

```
AUTH_DEV_RATE_LIMIT=false
AUTH_LOGIN_RATE_LIMIT_MAX=100
SCHEDULER_REQUEST_TIMEOUT_MS=60000
SCHEDULER_HEALTH_TIMEOUT_MS=5000
SCHEDULER_READ_RETRIES=1
SCHEDULER_RETRY_BASE_DELAY_MS=500
SCHEDULER_MAX_BATCH=25
SCHEDULER_MAX_SLOTS=200
```

Already present and unchanged: `AGENT_DISPATCH_ENABLED`, `AGENT_API_URL`, `AGENT_SERVICE_TOKEN`, `REPORT_PROVIDER*`, `OCR_*`, `RAG_*`, `SCHEDULER_ENABLED`, `SCHEDULER_BASE_URL`, `SCHEDULER_API_KEY`, `SCHEDULER_ALLOW_REAL_PATIENTS`.

### I.2 Service state observed (no secrets printed)

| Service | State |
|---|---|
| PostgreSQL | Reachable; schema validated |
| OCR service | `OCR_SERVICE_URL` set; engine `tesseract`; not called during this task |
| Medical RAG | `RAG_BASE_URL` set; key present; not called during this task |
| Scheduler | enabled, configured, real-patient gate closed; not called |
| Report provider | **unconfigured** (`AGENT_DISPATCH_ENABLED` absent) |

---

## J. Verification

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit --incremental false` | clean |
| ESLint (changed files) | `npx next lint --file …` | clean |
| Offline backend suite | `npm --prefix Backend run test:offline` | **116 pass, 0 fail** |
| AI scheduling | `npm --prefix Backend run test:ai-scheduling` | **33 pass, 0 fail** |
| Migration safety | `node --test Backend/tests/databaseSafety.test.js` | **9 pass, 0 fail** |
| OCR client | `npm --prefix Backend run test:ocr` | **15 pass, 0 fail** |
| DBML vs PostgreSQL | `npm --prefix Backend run db:validate` | `[OK]`, 56/56 tables |
| Migrations | `npm --prefix Backend run db:migrate` | applied 027, 028 |
| Production build | `NEXT_DIST_DIR=.next-build-completion npx next build` | success |

**Not verified at runtime:** report generation (no provider), scheduler triage (governance gate closed), Gemini consent path (engine is tesseract), RAG ingestion/revocation (service not exercised), live browser walkthroughs.

---

## K. Changed files

### Created

| File | Purpose |
|---|---|
| `Backend/services/triageService.js` | Bounded, best-effort single-case Level-1 triage. |
| `Backend/tests/integrationCompletion.test.js` | Offline regression tests for rate limiting, triage, narrative, identity. |
| `database/migrations/028_document_ocr_consent.sql` | Consent columns. |
| `database/migrations/EXTERNALLY_APPLIED.json` | Documents the lost `025` file by checksum. |

### Modified — backend

`Backend/.env.example`, `Backend/integrations/schedulerClient.js`, `Backend/middleware/rateLimiter.js`, `Backend/package.json`, `Backend/scripts/lib/migrations.js`, `Backend/scripts/validate-dbml.js`, `Backend/services/aiSchedulingService.js`, `Backend/services/documentService.js`, `Backend/services/medicalRagService.js`, `Backend/services/ocrClient.js`, `Backend/services/patientClinicalService.js`, `Backend/services/reportDispatch.js`, `Backend/services/schedulingService.js`, `Backend/tests/medicalRag.test.js`, `Backend/utils/documentSerializers.js`, `Backend/utils/patientSerializers.js`.

### Modified — frontend

`src/lib/api/patient.ts`, `src/lib/api/doctor.ts`, `src/lib/mock/appointments.ts`, `src/components/patient/appointments/BookingView.tsx`, `src/components/patient/appointments/AppointmentsModule.tsx`, `src/components/patient/medical-records/UploadDocument.tsx`, `src/components/patient/medical-records/MedicalRecordsModule.tsx`, `src/components/doctor/patients/FullPatientProfile.tsx`, `src/components/doctor/consultation/ReportsStep.tsx`, `src/components/doctor/consultation/ConsultationRun.tsx`, `src/components/doctor/consultation/ConsultationWorkflowProvider.tsx`.

### Renamed

`database/migrations/023_ai_scheduling.sql` → `022_ai_scheduling.sql`
`database/migrations/024_single_admin_concurrency.sql` → `027_single_admin_concurrency.sql`

### Schema documentation

`database/medora.dbml` — four restored Table blocks, consent columns.

### Preserved without modification

Scheduler Python model and algorithm, RAG embedding/ranking models, OCR extraction engines, auth/session/CSRF architecture, Report 3 policy, all existing clinical tables and approval constraints.

---

## L. Remaining blockers

| Category | Item |
|---|---|
| Missing external implementation | Report-generation provider (model, endpoint, credentials). Agent 1 cannot produce drafts until it exists. |
| Missing schema contract | Report 2 structured JSON schema, required for a deterministic proposal mapper. |
| Governance | `SCHEDULER_ALLOW_REAL_PATIENTS=false`; immediate triage is disabled for real patients until approval. |
| Governance | `OCR_PATIENT_ENGINE=tesseract`; the Gemini consent path exists but is not active. |
| Runtime verification | RAG ingestion, status reconciliation and revocation were not exercised against the live service. |
| Runtime verification | OCR upload/processing was not exercised against the live service. |
| Product decision | Report 3 purpose, recipient and publication channel. |
| Product decision | OCR `needsReview` threshold (current flag is discrepancy-only). |
| Hardening | Ingestion-attempt identity remains timestamp-based; no backend-supplied generation token exists in the RAG contract. |
| Deferred | Optional document deep link; “Appointment proposed” patient label (no proposal state exposed). |
| Deferred | Comprehensive live end-to-end testing per the separate guide. |

---

## M. B/F completion matrix

| ID | Initial state | Actual action | Source evidence | Verification | Remaining blocker |
|---|---|---|---|---|---|
| B0 | Queue + worker + regenerate endpoint existed; no UI action; provider absent | Added client method, provider action, button, 503 gate | `reportDispatch.js`, `ReportsStep.tsx`, `ConsultationWorkflowProvider.tsx` | tsc, lint, build | No report provider |
| B1 | Already excluded | Verified default `includeText:false`; only doctor detail true | `documentService.js`, `documentSerializers.js` | code inspection, tests | none |
| B2 | Existed | Verified ownership, exact version, checksum; added WebP | `documentService.js` file path | code inspection | none |
| B3 | Configured, gate closed | Documented env; triage respects gate | `schedulerConfig.js`, `.env.example` | config read | provider credentials unverified |
| B4 | Used `reason` only | Select/use `patient_notes`; eligibility accepts notes | `aiSchedulingService.js` | unit test | none |
| B5 | Absent | `triageService` + after-commit call + response field | `triageService.js`, `schedulingService.js` | unit tests | gate closed |
| B6 | Hardcoded 0 | Real `COUNT(*)` | `patientClinicalService.js` | code inspection | none |
| B7 | Absent | Migration 028, enforcement, audit, UI, retry gate | migration, `documentService.js`, `UploadDocument.tsx` | db validate, tsc | engine tesseract |
| B8 | Correct 4 types | Verified; `session_report` blocked | `documentService.js`, API types | tests | none |
| B9 | Status/delete/identity existed | Conservative `version_ambiguous` for multi-version citations | `medicalRagService.js` | tests | attempt identity limitation |
| B10 | Absent | Deterministic `quality.needsReview` | `documentSerializers.js` | tsc | threshold policy |
| B11 | Hard 10/15min | Dev-only override, production fixed | `rateLimiter.js` | unit tests | none |
| F1 | `requestForm` existed | Verified no manual Content-Type | `admin.ts` | code inspection | none |
| F2 | Missing methods | Added 5 methods, aligned types | `patient.ts` | tsc, lint | none |
| F3 | Mock seed | Removed; real list is sole source | `MedicalRecordsModule.tsx` | tsc | none |
| F4 | Real upload, missing client | Added client + consent | `patient.ts`, `UploadDocument.tsx` | tsc | external path untested |
| F5 | Correct | Verified | API + backend enums | tests | none |
| F6 | 10 vs 20 MB; WebP gap | 20 MB; WebP end to end | frontend + backend | tsc, inspection | none |
| F7 | Mapping existed | Added server `canRetry` | serializer + list | tsc | none |
| F8 | Metadata view existed | Verified no OCR rendering; mismatch badges | `UploadedDocumentsList.tsx` | inspection | none |
| F9 | List/detail/file existed; no OCR text | Added machine-read panel | `FullPatientProfile.tsx` | tsc, lint | none |
| F10 | File routes existed | Verified + WebP | `documentService.js` | inspection | none |
| F11 | No notice, no flexible UI | Notice, narrative, flexible, urgent panel | `BookingView.tsx`, `AppointmentsModule.tsx` | tsc, lint | triage gate |
| F12 | Real list, mock count | Real count + tab badge | backend + list | tsc | none |
| F13 | Broad labels | Request submitted / Under review / Confirmed | `patientSerializers.js` | tests | proposal state absent |

---

## N. Summary

The repository was in a genuinely broken migration state, and `ocrClient.js` could not be imported at all. Both are fixed and verified. The document frontend was calling API methods that did not exist; those are implemented and typechecked. The patient booking flow now carries a real symptom narrative, offers a flexible request, shows permanent emergency guidance, and renders a blocking Level-1 warning after a saved request. Consent, real document counts, dev-only login limits, machine-read labelling and citation-version conservatism are implemented.

Report generation is wired end to end on the application side but remains **blocked by the absence of a report-generation provider**; nothing was fabricated to hide that. Scheduler triage is implemented but intentionally inactive for real patients until the governance gate opens. RAG and OCR services were not exercised live in this task.
