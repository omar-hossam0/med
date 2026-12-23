# MEDORA — Full-System Testing Guide (Deferred Phase)

**Status:** not executed. This document defines the later comprehensive testing campaign.
**Prerequisite:** the implementation described in `Data dump files/MEDORA_FULL_STACK_COMPLETION_REPORT.md` is deployed to an isolated test environment.

> Do not run this guide against the shared development database or a shared Qdrant collection. Use disposable accounts, synthetic patients and synthetic documents only.

---

## 1. Environment and preparation

### 1.1 Isolated configuration

| Setting | Test value |
|---|---|
| Database | a dedicated disposable database (e.g. `medora_test_local`), never `medora_db` |
| `SCHEDULER_ALLOW_REAL_PATIENTS` | `true` **only** if synthetic data is guaranteed and provider approval is recorded; otherwise `false` |
| `OCR_PATIENT_ENGINE` | `tesseract` for the default run; `gemini` for the consent-specific run |
| `AGENT_DISPATCH_ENABLED` | `true` only for the report-generation run, with a test provider |
| Qdrant | a dedicated test collection, never the shared one |
| `AUTH_DEV_RATE_LIMIT` | `true` in the test environment to avoid lockouts |
| `NODE_ENV` | `development` for the test environment |

### 1.2 Service start order

1. PostgreSQL.
2. Express backend (`npm --prefix Backend run dev`), port 5000.
3. Next.js (`npm run dev`), port 3000.
4. OCR service, port 8001.
5. Medical RAG, port 8000, with a test Qdrant collection.
6. Scheduler (`uvicorn scheduler_api:app --host 127.0.0.1 --port 8002`), if the scheduling run is in scope.
7. Report worker (`npm --prefix Backend run worker:reports`), only for the report run.

Confirm each service's health endpoint before starting a scenario. Record the exact versions and model identifiers used.

### 1.3 Required accounts and relationships

| Account | Purpose |
|---|---|
| Patient A | Primary booking, documents, reports |
| Patient B | Cross-patient authorization tests |
| Doctor A | Care relationship with Patient A |
| Doctor B | No care relationship with Patient A (negative tests) |
| Receptionist | Scheduling, check-in, registration |
| Admin | Provisioning and monitoring only |
| Unauthenticated session | 401 tests |

### 1.4 Required synthetic data

- Two confirmed appointments (one for consultation, one for follow-up).
- One completed consultation with granted consents and an approved transcript.
- One flexible appointment request with a symptom narrative of at least 20 characters.
- Four synthetic documents, one per type, including an Arabic scan and an English digital PDF.
- One document with a deliberately wrong user-selected type (mismatch test).
- One published Report 1; one approved Report 2; one Report 3 left unpublished.
- One open `record_update_proposal` and one follow-up recommendation.

### 1.5 Evidence to capture per scenario

- Request and response status codes.
- The persisted row(s) before and after, by id.
- A screenshot for UI scenarios, in both themes where the UI is involved.
- For failures, the exact error code returned to the client (never the raw provider body).

---

## 2. Patient workflow

### 2.1 Registration and authentication

| Step | Expected outcome | Evidence |
|---|---|---|
| Register a new patient | Account created; role assigned server-side; empty profile created transactionally | `users`, `user_roles`, `patient_profiles` rows |
| Log in with wrong password 11 times | 429 after the configured ceiling; message says wait 15 minutes | response headers, audit rows |
| Set `AUTH_DEV_RATE_LIMIT=true` in development and repeat | Ceiling rises to 100 (or the configured value) | 11th attempt succeeds |
| Set `NODE_ENV=production` and repeat | Ceiling stays 10 regardless of `AUTH_LOGIN_RATE_LIMIT_MAX` | 11th attempt is 429 |
| Log out / expire session, open `/patient/appointments` | Redirected to `/login`; no protected data flashes | network log |

### 2.2 Ordinary booking

| Step | Expected outcome |
|---|---|
| Choose doctor, type, date, slot, reason, symptoms | Appointment created as `requested` with the chosen times |
| Submit | Success confirmation; status label “Request submitted” |
| Receptionist confirms | Status `confirmed`; patient label “Appointment confirmed” |
| Check the appointment row | `booked_by_user_id` = patient; `patient_notes` stores the narrative |

### 2.3 Flexible request

| Step | Expected outcome |
|---|---|
| Enable “I don't have a preferred time” | Calendar and slots hidden; no date/time required |
| Enter fewer than 20 characters | Continue is blocked; message explains the minimum |
| Enter a full narrative and submit | Appointment stored with `requested_start_at IS NULL`, `requested_end_at IS NULL`; status `requested` |
| Inspect the AI scheduler eligible pool | The request appears; `case` equals `patient_notes` |
| Confirm with a slot | A real appointment is created; the request is superseded per the existing state machine |

### 2.4 Emergency notice and Level-1 response

| Step | Expected outcome |
|---|---|
| Open the booking form | The emergency notice is visible before any interaction, in both themes |
| Reload and navigate away/back | The notice is still present (not a toast) |
| With the scheduler disabled, submit any request | Booking succeeds; no `emergency` field; no error shown |
| With the scheduler enabled and a synthetic Level-1 case, submit | Booking succeeds; response contains `emergency.level = 1`; a blocking urgent panel appears; the request is still listed |
| Close the urgent panel | The request remains; the panel does not reappear on reload |
| Verify the response HTTP status | Still the ordinary success status, not an error |

**Negative check:** a non-Level-1 case must not show the urgent panel, and its absence must not be described as a medical all-clear.

### 2.5 Appointment state presentation

Verify the patient list and detail show the persisted state, not a guess:

`requested` → “Request submitted”, `pending_confirmation` → “Under review”, `confirmed` → “Appointment confirmed”, `checked_in` → “Checked in”, `completed` → “Completed”, `cancelled` → “Cancelled”.

A proposed time must not be displayed as confirmed before staff confirmation.

### 2.6 Published reports

| Step | Expected outcome |
|---|---|
| Doctor approves Report 1 | Patient sees it in Medical Records → Reports |
| Report 1 is draft / rejected | Patient does not see it |
| Report 2 exists but is not published | Patient does not see Report 2 content |
| Report 3 exists | No patient-facing page or link |
| No published reports | A valid empty state, not a placeholder report |

---

## 3. Receptionist workflow

| Step | Expected outcome |
|---|---|
| Confirm a requested appointment | Status `confirmed`; patient notified |
| Check in a confirmed patient | Status `checked_in`; appears in the waiting queue |
| Move to waiting | Status `waiting`; queue position reflects reality |
| Cancel with a reason | Status `cancelled`; reason persisted |
| Reschedule | New row linked by `rescheduled_from_appointment_id`; old row `rescheduled` |
| Register a patient | Real row created in the preview module; appears in the directory |
| Open AI Smart Scheduling | Eligible flexible requests load; no clinical OCR text or reports are exposed |
| Run scheduling | A real run and result rows are created; proposals require review |
| Confirm a proposal | Race-safe confirmation rechecks availability and request state |
| Confirm the same proposal twice | Second attempt is rejected (no double booking) |
| Cancel the request, then confirm the stale proposal | Rejected |
| Disable the scheduler and use manual booking | Manual booking, check-in, queue and cancellation still work |

**Access check:** the receptionist must not receive raw OCR text, patient document contents, private reports or Medical AI history. Verify with a direct API call, not only the UI.

---

## 4. Doctor workflow

### 4.1 Consultation and transcript

| Step | Expected outcome |
|---|---|
| Start a consultation | Status `in_progress` |
| Grant required consents | Consent rows are immutable and unique per scope |
| Create a transcript | Draft version created |
| Edit and approve | New version; approval recorded with the reviewer |
| Attempt report generation with an unapproved transcript | Rejected; no execution created |
| Approve, then inspect `agent_executions` | A queued execution with the source version and input hash |

### 4.2 Report generation

| Step | Expected outcome |
|---|---|
| With `AGENT_DISPATCH_ENABLED=false`, click Generate reports | `503 dispatch_paused`; the UI shows an honest error; the approved transcript is unchanged |
| Enable dispatch with a test provider, click Generate | `202`/queued; the worker claims the job; drafts appear |
| Kill the provider mid-run | Execution ends in a failure state with an error code; no fake draft |
| Retry | A new attempt is created; the previous failure is retained |
| Approve Report 1 | Publication becomes possible |
| Publish Report 1 | Patient sees it; publication state and audit row recorded |
| Attempt to publish a draft | Rejected |
| Review Report 2 | Approve/reject works; no automatic approval by the AI |

**Idempotency check:** process the same approved source version twice with the same intent; no duplicate logical report is created.

### 4.3 Record-update proposals

| Step | Expected outcome |
|---|---|
| Create a proposal from an approved Report 2 | Proposal status `proposed`; provenance to the source version |
| Review and approve | The target clinical entity is updated exactly once |
| Apply the same proposal twice | Second apply is rejected or is a no-op; no duplicate fact |
| Create a proposal from a draft report | Rejected |
| Create a proposal for another patient | Rejected |
| Conflict detected | Conflict details are stored; the doctor sees them before applying |

### 4.4 Follow-ups

| Step | Expected outcome |
|---|---|
| Accept a follow-up recommendation | A proposal is created; no appointment yet |
| Select a slot | A proposed appointment exists; still not confirmed |
| Confirm per the state machine | Final appointment created; history retained |
| Expired proposal | Cannot be confirmed |

### 4.5 Doctor documents

| Step | Expected outcome |
|---|---|
| Open a patient with uploaded documents | Real list, real statuses |
| Click “Read text” | Machine-read panel shows engine, pages, detected type/date, raw text and ordered lines |
| Verify the label | “Machine-read text — not a verified clinical result” is visible |
| Open the original file | Streams with the correct MIME type and `private, no-store` |
| Open a citation with `?version=` | The exact cited version is served |
| Doctor B requests Patient A’s document | 403, not an empty list |
| Patient B requests Patient A’s document | 404/403, never the file |

---

## 5. OCR workflow

| Scenario | Expected outcome |
|---|---|
| Digital PDF, English | Text extracted directly; no OCR engine needed |
| Scanned PDF, English | Tesseract path produces text and ordered lines |
| Scanned PDF, Arabic | Arabic text preserved; line order preserved |
| JPEG / PNG / WebP | Accepted and processed |
| TIFF | Accepted by the backend but not offered by the patient UI; document the behavior |
| Empty/garbage image | `ocr_empty_text` or `ocr_failed`; no fake success |
| > 20 MB file | 413 at the transport layer; no row created |
| Unsupported type | 400 before any row is created |
| `session_report` selected in the patient form | Rejected by the backend |
| Patient opens document detail | No `ocrText` / `ocrLines` in the response |
| Doctor opens document detail | OCR text and lines present after care-access check |
| Retry a failed OCR | Re-queued; attempt count increments |
| Retry an `upload_failed` document | Rejected with `upload_must_be_repeated` |
| Type mismatch | Patient sees a discrepancy indicator; the user-selected type remains authoritative |
| Date mismatch | Patient sees a discrepancy indicator; no silent overwrite |

### 5.1 Consent path (only with `OCR_PATIENT_ENGINE=gemini`)

| Scenario | Expected outcome |
|---|---|
| Upload without consent | `400 consent_required`; no row, no storage write |
| Upload with consent | Consent columns populated; audit event records scope/version/actor |
| Retry a document with no recorded consent | Rejected; cannot bypass |
| Switch back to tesseract | Upload proceeds without consent |
| Patient detail | Consent state is visible; no external transfer is implied when none occurred |

---

## 6. Medical RAG workflow

| Scenario | Expected outcome |
|---|---|
| Ingest an OCR document | Envelope contains exactly one content source; 202 returned |
| Immediately query status | `processing`, not `indexed` |
| Poll until terminal | `indexed` only after the service confirms |
| Ask a question with evidence | Answer cites the document; citation resolves to the file |
| Ask with no evidence | `insufficient_evidence`; no fabricated citation |
| Cross-patient source | Answer discarded; no link |
| Re-upload a document (version 2) | Same `doc:<logical-id>`; no new RAG identity |
| Ask after re-upload | The answer reflects the new content, not the old |
| Old citation after re-upload | `version_ambiguous` if the exact version cannot be proven |
| Delete a document | Soft delete, object removed, vectors revoked, `rag_deleted_at` set |
| Query while revocation is pending | Medical AI blocked with `rag_revocation_pending` |
| Query after revocation | Deleted content is not returned or cited |
| Stop the RAG service | Honest 503; original files and OCR text remain |
| Ingest an approved session report | `user_selected_type=session_report`, built from the persisted report version |
| Ingest a draft report | Rejected |

**Stale-attempt check:** start an ingestion, immediately start a second one for the same document, and let the first finish late. The first must not mark the newer attempt indexed.

---

## 7. Security and regression

### 7.1 Authorization matrix

| Actor | Target | Expected |
|---|---|---|
| Patient A | Patient B’s record/document | 403/404, never data |
| Patient A | Own document detail | Metadata only, no OCR text |
| Doctor A (care team) | Patient A’s document | Metadata + OCR text + file |
| Doctor B (no care) | Patient A’s document | 403 |
| Receptionist | Patient document/report/Medical AI | 403 |
| Admin | Patient clinical record | 403 (admin is not a clinical role) |
| Anonymous | Any protected route | 401 |
| Any browser | Python services directly | Connection refused / not exposed |

### 7.2 Regression checks

| Area | Expected |
|---|---|
| Manual booking while scheduler is down | Works |
| Check-in, queue, cancel, reschedule while scheduler is down | Work |
| Existing Medical AI Q&A | Works when RAG is configured |
| Existing clinical approvals | Unchanged |
| Existing auth/session/CSRF | Unchanged |
| Production rate limit | 10 / 15 min, not overridable |
| Development rate limit | Configurable only with both conditions |
| Report generation disabled | 503, transcript preserved |
| Document upload with RAG down | File stored, OCR text kept, status honest |
| Empty database for a new patient | Valid empty states, no mock rows |

### 7.3 Evidence checklist

- [ ] Every scenario above has a recorded status code and persisted row id.
- [ ] UI scenarios have light and dark screenshots.
- [ ] No test used a real patient record.
- [ ] No destructive test ran against a shared database or shared Qdrant collection.
- [ ] No provider credential appears in a screenshot, log or report.
- [ ] All failures are recorded with the exact error code and whether they are expected.

---

## 8. Exit criteria

The testing phase is complete when:

1. Every scenario above has an observed outcome.
2. Every failure is either fixed or recorded as an accepted, documented limitation.
3. Report generation has been exercised with a real provider, or is explicitly accepted as blocked.
4. Scheduler triage has been exercised with the governance gate open on synthetic data, or is explicitly accepted as blocked.
5. OCR and RAG have been exercised against their real services with synthetic documents.
6. No cross-role or cross-patient access succeeded.
7. The results are attached to the project record; this guide alone is not evidence of execution.
