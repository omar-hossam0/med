# Backend Completion Guide

This guide tracks backend, PostgreSQL and Python service delivery against the project decisions and the latest verification.

**Companion files:** `FRONTEND_COMPLETION_GUIDE.md` (items `F*`), `PROJECT_COMPLETION_STATUS_2026-12-11.md` (§5.1 live run), `WORKFLOW_CURRENT_AND_TARGET.md` (as-is / to-be).  
**Baseline:** 224 backend tests, 16 document tests, 132 schema tests, 33 scheduling tests, 24 OCR tests — all passing. A live run on 2026-12-12 (101 assertions) confirmed the behaviours marked **[live]** below.

## Backend verification · 2026-12-14

The current synthetic clinical path passed from registration to report withdrawal through Express and disposable PostgreSQL. Twenty-seven migrations applied with matching checksums. The canonical DBML validator matched all 56 PostgreSQL tables and their column names. The demonstration ran once with a deterministic fixture and once using live Colab Whisper and Agent 1. The focused tests also passed for direct Whisper transcription and the approved manual transcript fallback against the live tunnel. Authentication used the local verification preview. The runtime configuration pointed the test process to the temporary tunnel and isolated database.

| Boundary | Verified behavior |
| --- | --- |
| Booking and encounter | Patient availability, request, duplicate rejection, reception confirmation, check-in and waiting, assigned-doctor start and consultation completion. The appointment and encounter finished together. |
| Capture and transcription | Independent current recording and transcription consents, a private upload limited to the pinned WAV, draft transcript and byte disposal. An unassigned doctor and missing-scope operations were refused. |
| Dispatch | Current AI documentation consent plus an exact doctor-approved transcript version. The dedicated report worker claims through the loopback internal API and sends only the fictional transcript across the tunnel. |
| Report storage | The pair commits together as Report 1 `v2` and Report 2 `v1`. Both carry provenance and hashes and require human review. The dispatch suite covers incomplete output, retry and stale claims. Report 3 is reserved. |
| Publication and withdrawal | `POST /api/doctor/reports/:id/publish` pins the approved `version_id`. `POST /api/doctor/reports/:id/withdraw` removes patient projections and the release alert while retaining version and audit history. Dedicated tests cover visit and lab links, access grants and cache handling. |

### Reproduce the clinical path

1. Use a fresh disposable PostgreSQL instance and a database named `medora_test_workflow`. Point `DB_HOST`, `DB_PORT`, `DB_USER` and `DB_PASSWORD` at that instance. Set `DB_NAME=medora_test_workflow` in the migration process for `npm --prefix Backend run db:migrate`. In the test process set `MEDORA_RUN_DB_TESTS=1` and `MEDORA_TEST_DB_NAME=medora_test_workflow`, then restore `DB_NAME` to its application value or leave it unset. The two database names must differ. See [the test-target guard](Backend/config/testTarget.js).
2. Run `node --test Backend/tests/workflowDemoDb.test.js` from the repository root. The default fixture checks that the backend sends exactly the allowed WAV and transcript. The test binds Express to loopback and creates synthetic fixtures in the selected database.
3. To repeat with live Colab, start the [demo notebook](STT_and_Agent1/colab/careos_colab_server.ipynb), verify readiness with `npm --prefix Backend run colab:check` using `MEDORA_COLAB_DEMO=1` and the current `REMOTE_STT_URL`, then set `MEDORA_RUN_COLAB_LIVE_TEST=1` for the same test. The report worker supplies its own transient internal service token for the test.
4. Stop and remove only the disposable instance. Keep the temporary tunnel and local credential values out of repository documentation and logs.

One existing lab-order issue remains. Migration 011's shared provenance trigger references `NEW.source_type` for a table that lacks that field. The release suite temporarily bypasses that trigger only to seed a synthetic lab fixture and restores it before checking routes. Lab-order creation requires a separate fix and verification. Live patient-document OCR, RAG ingest/deletion, deployment of the scheduler and automated Agent 2/3 handoffs are outside the evidence for the proven report journey.

The dated baseline and B0–B11 below are retained as historical work items. Current routes and tests, including patient-safe OCR projections and authenticated file endpoints, take precedence over the baseline's missing-capability statements.

---

## 0. Decisions that constrain this work

| #  | Decision                                          | Effect on the backend                                                                   |
| -- | ------------------------------------------------- | --------------------------------------------------------------------------------------- |
| D1 | Patients do **not** see raw OCR text              | The patient detail endpoint must stop returning `ocrText`; the doctor endpoint keeps it |
| D2 | Gemini **is** allowed for patient documents       | `OCR_PATIENT_ENGINE=gemini`, plus a consent record at upload                            |
| D3 | Document → medication record                      | **Postponed** — no work                                                                 |
| D4 | AI scheduling is in scope                         | Scheduler must be documented, enabled and verified                                      |
| D5 | No anonymous intake form                          | **No work** — the narrative already exists as `appointments.patient_notes`              |
| D6 | Level-1 triage interrupts the patient immediately | A bounded triage call inside appointment creation, failing open                         |

**Do not** re-open these. If an item below conflicts with a decision, the decision wins.

---

## 1. Current state (verified)

| Area | State |
|---|---|
| Core clinical flow | **[live]** booking → confirm → check-in → start → complete works; consultation and transcript reach `approved` |
| **Agent service** | **[live]** does not exist. `medical_reports` has 0 rows; `POST /api/internal/agents/reports` returns **503** (`AGENT_SERVICE_TOKEN` unset) |
| Documents API | 5 patient + 4 doctor routes, fully tested; **no file download** — **[live]** `GET /:id/file` returns 404 |
| OCR text visibility | **[live]** the patient detail endpoint returns `ocrText` — violates D1 |
| OCR pipeline | Complete; runs on Tesseract; Gemini configured but not selected |
| Scheduler | Complete and tested (33 tests); **disabled** — **[live]** `{enabled:false, configured:false, baseUrlPresent:false, apiKeyPresent:false}`; no virtualenv |
| RAG | Complete; **not configured** — **[live]** documents end at `ocr_succeeded` with `rag.status = not_configured` |
| Medical-record feed | Returns `documents: 0` hardcoded |
| Auth | **[live]** login works for all four roles; 15-minute lockout after repeated attempts |

---

## B0 — Agent service plan from 2026-12-12

The report portion now has a verified synthetic implementation. Its active contract produces two drafts and keeps Report 3 reserved. The historical three-output plan below does not describe the current adapter. Agent 2 and Agent 3 require separate integration evidence.

**Why:** the live run proved this is the only thing standing between a working consultation and a working product. With an approved transcript in place, `medical_reports` is empty because `createReportScaffolding()` in `clinicalReviewService.js` is the sole writer, and it is only reachable through `/api/internal/agents/*`, which answers **503** — there is no service and no `AGENT_SERVICE_TOKEN`.

**What the service must implement** (contracts already exist and are tested):

| Endpoint | Consumes | Produces |
|---|---|---|
| `POST /api/internal/agents/reports` | approved `source_transcript_version_id` | 3 report drafts (`report_1_patient_summary`, `report_2_structured_profile`, `report_3_medical_report`) |
| `POST /api/internal/agents/profile-organization` | approved report 2 version | record-update proposals |
| `POST /api/internal/agents/follow-up-scheduling` | approved report | follow-up proposals + slot options |
| `POST /api/internal/agents/transcription` | recording reference | draft transcript |
| `POST /api/internal/agents/extraction` | document reference | structured fields |

**Rules the service must not break**
- It may only consume a **doctor-approved** version; the backend enforces this and returns `409 transcript_not_approved` / `report_not_approved`.
- It never approves anything. Approval stays with the doctor.
- It authenticates with `x-service-token` matching `AGENT_SERVICE_TOKEN`.

**Also required**
- Add `AGENT_SERVICE_TOKEN=` to `.env.example` with a note that it must be a long random value and must match the service.
- Decide the port (8003 is free) and document how to start it.
- Add an integration test that runs the full chain with a stubbed agent, so the gap cannot silently return.

**Acceptance**
- `AGENT_SERVICE_TOKEN` set → the internal endpoint accepts a valid token and rejects a wrong one (`401`/`403`).
- From an approved transcript, three report rows and three versions appear, each linked to that transcript version.
- A doctor can review, approve and publish report 1; the patient then sees it on `/api/patient/reports`.
- Running the agent twice does not duplicate reports (`ON CONFLICT (consultation_id, report_type)`).

---

## B1 — Stop sending OCR text to patients *(D1, blocking for F8)*

**Why:** decision D1. Today the patient detail endpoint returns clinical text that may be confidently wrong. **[live]** Confirmed: `GET /api/patient/documents/:id` includes `ocrText` in the patient response while the doctor's response correctly includes it too — so the field is not role-gated at all.

**Where:** `Backend/services/documentService.js` → `getOwnDocument()`

```js
// now
return { document: serialize(rows[0], { includeText: true }) };
// change to
return { document: serialize(rows[0], { includeText: false }) };
```

`getDocumentForDoctor()` keeps `includeText: true`. The list endpoint already omits text, so no change there.

**Acceptance**

- `GET /api/patient/documents/:id` response contains **no** `ocrText` / `ocrLines` keys.
- `GET /api/doctor/documents/:id` still returns both.
- `Backend/tests/documents.test.js`: add an assertion for each side.

---

## B2 — File streaming endpoint *(blocking for F10)*

**Why:** stored originals cannot be displayed or downloaded. `storageService.getSignedUrl()` returns `null` for local disk, and the frontend must not receive `file_key`. **[live]** `GET /api/patient/documents/:id/file` currently returns **404**.

**Add to `Backend/services/documentService.js`**

```js
async function streamOwnDocument(ctx) { /* same lookup as getOwnDocument */ }
async function streamDocumentForDoctor(ctx) { /* same lookup as getDocumentForDoctor */ }
```

Each must:

1. Resolve the document with the **same authorization** as its detail endpoint (patient: `patient_user_id = ctx.actorId`; doctor: `assertCareAccess`).
2. Reject soft-deleted rows (`deleted_at IS NULL`) with `404`.
3. Load bytes via `storageService.get({ provider, key })`.
4. Stream with headers:
   - `Content-Type`: the stored `mime_type`
   - `Content-Length`: `file_size_bytes`
   - `Content-Disposition: inline; filename="<id>.<ext>"`
   - `Cache-Control: private, no-store`
   - `X-Content-Type-Options: nosniff`
5. Never expose `file_key`, `file_storage_provider` or the checksum.

**Routes**

```js
// patientDocumentsRoutes.js
router.get("/:id/file", clinicalReadLimiter, documentController.streamOwn);
// doctorDocumentsRoutes.js
router.get("/documents/:id/file", clinicalReadLimiter, documentController.streamForDoctor);
```

**Acceptance**

- `200` with byte-identical content (compare SHA-256 to the stored checksum).
- `404` for another patient's document, a deleted document, or a missing object.
- `403` for a doctor without care access.
- Content-Type matches the stored MIME type.

---

## B3 — Enable and document the scheduler *(D4, blocking for the deliverable)*

**Why:** decision D4 puts AI scheduling in scope, but `SCHEDULER_ENABLED` defaults to `false` and no variable is documented. **[live]** `GET /api/staff/ai-scheduling/health` reports `{enabled:false, configured:false, baseUrlPresent:false, apiKeyPresent:false, reachable:false}`, and a run returns `503 scheduler_disabled`.

**Add to `Backend/.env.example`** (values are examples):

```bash
SCHEDULER_ENABLED=false                 # true to enable AI scheduling
SCHEDULER_BASE_URL=http://127.0.0.1:8002
SCHEDULER_API_KEY=                      # must equal SCHEDULER_API_KEY in the Python service
SCHEDULER_REQUEST_TIMEOUT_MS=60000
SCHEDULER_HEALTH_TIMEOUT_MS=5000
SCHEDULER_READ_RETRIES=1
SCHEDULER_RETRY_BASE_DELAY_MS=500
SCHEDULER_MAX_BATCH=25
SCHEDULER_MAX_SLOTS=200
SCHEDULER_ALLOW_REAL_PATIENTS=false     # keep false until the synthetic path is signed off
```

**Add to `Medora-ocr-service`-style docs / the scheduler service `.env`:**

```bash
GROQ_API_KEY=                           # never in the frontend, never committed
SCHEDULER_API_KEY=                      # shared secret
SCHEDULER_LOG_LEVEL=INFO
SCHEDULER_PROVIDER_TIMEOUT_SECONDS=45
SCHEDULER_MAX_BATCH=25
SCHEDULER_MAX_SLOTS=200
SCHEDULER_CORS_ORIGINS=                 # empty in production: the backend calls it, not the browser
```

**Run and verify**

There is **no virtualenv for the scheduler** and `langgraph` / `langchain_openai` are not installed in the OCR service's venv. `scheduler_api.py` also has **no `if __name__ == "__main__"` block**, so `python scheduler_api.py` starts nothing — it must be served with uvicorn.

```bash
cd "C:/Graduation Project/med"
python -m venv .venv-scheduler
./.venv-scheduler/Scripts/python.exe -m pip install -r scheduler_requirements.txt

./.venv-scheduler/Scripts/python.exe -m uvicorn scheduler_api:app \
  --host 127.0.0.1 --port 8002

curl -s http://127.0.0.1:8002/health
curl -s -H "X-API-Key: $SCHEDULER_API_KEY" http://127.0.0.1:8002/ready
```

Port 8002 avoids the RAG service (8000) and the OCR service (8001). Add `.venv-scheduler/` to `.gitignore`.

Then set `SCHEDULER_ENABLED=true`, restart the backend, and confirm `GET /api/staff/ai-scheduling/health` reports reachable with the provider verified.

**Acceptance**

- The documented variables alone are enough to start both services.
- One real run produces rows in `appointment_scheduling_runs` and `appointment_scheduling_results`.
- A doctor sees the resulting reviews; confirming a proposal creates/updates the appointment.

---

## B4 — Send the patient narrative to the triage agent *(D5, high value)*

**Why:** the narrative already exists and is already captured. `POST /api/patient/appointments` accepts `patient_notes` (max 1000) and the frontend sends it (`AppointmentsModule.tsx:221`). The scheduler simply never reads it — `fetchEligible` selects only `a.reason`, a `varchar(255)` dropdown value.

**Where:** `Backend/services/aiSchedulingService.js`

1. `fetchEligible()` — add `a.patient_notes` to the SELECT.
2. The payload builder (~line 346) — use the narrative first:

```js
case: String(row.patient_notes || row.reason || "").slice(0, CASE_MAX_CHARS),
```

1. Keep the pseudonymous name. Never send `full_name`, phone, email or ids that map to a person.

**Acceptance**

- A request with notes sends the notes as `case`; without notes it falls back to `reason`.
- `aiScheduling.test.js` asserts the payload contains the narrative and still excludes PII.
- The eligible filter continues to require a non-empty `reason` **or** `patient_notes` (adjust the `WHERE` clause accordingly).

---

## B5 — Synchronous level-1 triage at booking *(D6, new behaviour)*

**Why:** decision D6. A patient with an emergency must not wait for a staff member to run the scheduler.

**Design constraints**

- This is the **only** place the "the form must not wait" rule bends, so the call must be **bounded** (3–5 s) and must **fail open**: if the scheduler is disabled, unreachable or slow, the booking still succeeds.
- It must not create a persisted scheduling run. Use an ephemeral call and record the outcome in `agent_executions` or the audit log only.
- It must never block or roll back the appointment on error.

**Where:** `Backend/services/schedulingService.js` → `createAppointment()`, after the appointment row is committed.

```js
// after commit, best-effort
const triage = await aiSchedulingService.triageOne({
  appointmentId, reason, patientNotes, consultationType,
  timeoutMs: 4000,
});
if (triage?.level === 1) {
  // attach to the response, do not throw
  response.emergency = {
    level: 1,
    message: "Seek emergency care now. Call an ambulance (123) or go to the nearest emergency department.",
  };
}
```

Add `aiSchedulingService.triageOne()` that calls the scheduler with `patients: [one]`, `freedate: []`, reads `level` from the single row, and returns `null` on any failure. Log a metric, never the case text.

**Acceptance**

- Scheduler disabled → booking returns `201` with no `emergency` field and no added latency beyond the guard.
- Scheduler slow → the call aborts at the timeout and booking still succeeds.
- Level-1 case → `201` with `emergency.level === 1` and the message.
- No new rows in `appointment_scheduling_runs` for triage-only calls.
- Test coverage for all four cases with a stubbed client.

---

## B6 — Real document count in the medical-record feed

**Where:** `Backend/services/patientClinicalService.js:220` — currently `documents: 0` with a comment saying no table exists. The table exists now.

```sql
SELECT count(*)::int AS n FROM patient_documents
 WHERE patient_user_id = $1 AND deleted_at IS NULL
```

**Acceptance:** the feed's `stats.documents` matches the number of non-deleted documents; the existing clinical test still passes.

---


## B7 — Consent record for the Gemini transfer *(D2)*

**Why:** decision D2 sends patient images to Google. That needs an explicit, auditable consent, not an implicit one.

**Recommended shape** — migration `024_document_ocr_consent.sql`:

```sql
ALTER TABLE patient_documents
  ADD COLUMN ocr_consent_at timestamptz,
  ADD COLUMN ocr_consent_version varchar(20);
```

Upload accepts `consent` (`"gemini_transfer"`), rejects with `400 consent_required` when the patient engine is Gemini and consent is absent, and records both the column and an `audit_logs` entry.

**Acceptance:** uploading to Gemini without consent returns `400`; with consent, both the column and the audit row are written; Tesseract uploads are unaffected.

> If you prefer to avoid a migration, store consent only in `audit_logs` — but then it is not queryable per document, and I would not recommend it for a transfer of clinical images to a third party.

---

## B8 — The "Other" document category *(decision needed)*

The UI offers five categories; the backend accepts four (`lab_result`, `prescription`, `radiology`, `medical_report`). "Other" has no representation.

**Recommendation: drop "Other" from the UI** — zero backend change, and every document gets a real type. Adding a fifth type instead requires a `CHECK` constraint change (migration 024), a serializer label, and a review of the RAG document-type contract. Pick one before F5.

---

## B9 — RAG configuration and the deletion gap

**[live]** Documents currently end at `ocr_succeeded` with `rag.status = "not_configured"`. That is the honest state, not a failure — but it means no document has ever been indexed, so Medical AI has no patient-document evidence to cite.

1. Set `RAG_BASE_URL` and `RAG_API_KEY` in `Backend/.env`, start `midecalRag`, and confirm `GET /api/internal/agents/rag/health`.
2. Upload a document and confirm it reaches `rag_indexed` rather than `ocr_succeeded` / `not_configured`.
3. **Known upstream gap:** `midecalRag` has no delete endpoint, so document deletion removes the object but leaves vectors. `documentService.deleteOwnDocument` already records `rag_vectors_deleted: false` honestly. Either add a delete endpoint upstream or document the retention exception formally.

---

## B10 — Optional hardening

- **Quality gate:** if `ocr_raw_text` yields fewer than N meaningful lines, set a `needs_review` flag rather than reporting plain success. Requires a column and a UI state; decide before implementing.
- **Rate limit on the file endpoint** — reuse `clinicalReadLimiter` (already specified in B2).
- **`SCHEDULER_ALLOW_REAL_PATIENTS`** — keep `false` in development; flipping it needs a clinical sign-off, not a code change.

---

## B11 — Relax the login rate limit in development

**[live]** Repeated logins during testing returned `429` with `retry-after: 751` — a 15-minute lockout. The protection is correct and should stay in production, but it makes manual QA and demos impractical: three or four sign-ins in a row lock the whole team out.

**Recommended:** read the limit from configuration and default it higher when `APP_ENV=development` (e.g. 100 per 15 minutes), keeping the strict value for any other environment. Log the effective limit at startup so it is never a mystery.

**Acceptance:** a development server allows a normal QA session without a lockout; production behaviour is unchanged; a test asserts the strict value applies when `APP_ENV !== "development"`.

---

## 12. Suggested order

| Order | Item                | Blocks                                                              |
| ----- | ------------------- | ------------------------------------------------------------------- |
| 1     | **B0 (agent service)** | Report review, publishing, patient reports, Agent 2 and Agent 3   |
| 2     | B1 (text gating)    | F8                                                                  |
| 3     | B2 (file streaming) | F10                                                                 |
| 4     | B6 (document count) | —                                                                   |
| 5     | B4 (narrative)      | —                                                                   |
| 6     | B3 (scheduler)      | —                                                                   |
| 7     | B5 (level-1 triage) | F11                                                                 |
| 8     | B7 (consent)        | F4                                                                  |
| 9     | B11 (dev rate limit) | Manual QA                                                          |
| 10    | B8, B9, B10         | —                                                                   |

**B0 is first because the live run proved it is the only blocker of an entire chain** — five capabilities sit behind it. **B1 and B2 are next** because they are small and unblock the whole frontend documents module. Everything after that is independent and can be parallelised.

---

## 13. Definition of done

```bash
cd Backend
npm test                      # expect 224+ passing
npm run test:documents        # expect 16+ passing
npm run test:schema           # expect 132 passing
npm run test:ai-scheduling    # expect 33+ passing
npm run db:validate           # expect [OK], table count matches
```

Plus:

- [ ] `GET /api/patient/documents/:id` returns no OCR text
- [ ] `GET /api/patient/documents/:id/file` streams the original with a matching checksum
- [ ] `SCHEDULER_*` and `GROQ_API_KEY` documented; scheduler runs live once
- [ ] Triage payload contains `patient_notes`, never PII
- [ ] Level-1 booking returns `emergency` and fails open
- [ ] Feed `stats.documents` is real
- [ ] Consent recorded when Gemini is the patient engine
- [ ] **Agent service running**: approved transcript → 3 reports → doctor approves → patient sees report 1
- [ ] **`AGENT_SERVICE_TOKEN` documented**; a wrong token is rejected
- [ ] **Development login limit relaxed**; production value unchanged

## 14. Traceability to the workflow document

| `WORKFLOW_CURRENT_AND_TARGET.md` break point | Fixed by |
|---|---|
| 1 — Agent service absent | **B0** |
| 2 — Scheduler disabled | **B3** |
| 3 — RAG not configured | **B9** |
| 4 — Documents UI is a demo | F1, F2, F4 (frontend) |
| 5 — No file endpoint | **B2** |
| 6 — Patient receives OCR text | **B1** |
