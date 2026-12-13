[Backend task index](README.md)  /  Phase 2 · Consultations and reports

# T08 · Connect consented recording to draft transcription

Make recorded audio available for authorized speech-to-text and retain the physician’s manual transcript path.

| Planning field | Details |
| --- | --- |
| Status | Verified 2026-12-13 · Synthetic backend and API handoff |
| Proposed responsibility | Backend + AI + frontend |
| Inputs | [T07](07-agent-dispatch.md) |
| Used by | [T29](29-integration-tests.md) |
| Guide coverage | B0 |

## Current behavior

The backend accepts one known synthetic audio fixture through a dedicated binary upload and produces a reviewable draft. Browser capture remains local and is not connected to this backend path. The manual transcript workflow remains available.

## Scope and decisions

The approved development scope is a synthetic WAV fixture, private process memory, a 15-minute retention limit and a deterministic local recognizer. The implementation is backend-only. Real recording transfer, provider selection and production retention remain out of scope.

## Implementation checklist

- [x] Map each scope separately. Verify active audio consent before capture or upload, transcription consent before processing and AI documentation consent before report generation. Define behavior on refusal, expiry or revocation.
- [x] Agree the recording transport, trusted storage, permitted formats, size and duration, retention and deletion responsibility. Keep the JSON registration contract for metadata. Use a dedicated authorized transfer if storage is approved.
- [x] Bind a server-generated recording reference to the consultation, patient, consent and integrity metadata. Resolve the trusted object server-side before sending it to the worker. Avoid trusting an arbitrary caller-supplied path.
- [x] Use the existing transcription contract for an execution-bound result. Save an initial draft with language, recording, hash and execution provenance. Doctor corrections append immutable versions. Require approval of the exact version used later.
- [x] Expose transfer and transcription failure states to the workspace. Retain manual authoring when capture is declined or unavailable. Prevent retries from duplicating or replacing the doctor’s edits.

## Acceptance checks

- [x] Missing audio permission prevents registration. Missing transcription permission prevents recognizer calls. Revocation during processing prevents unauthorized reuse.
- [x] Interrupted upload or transcription can be retried safely. A mismatched recording and consultation are rejected. A late callback cannot overwrite a correction.
- [x] A new transcript starts unapproved. A rejected version cannot launch reports. A manually entered transcript can still be reviewed without recorded audio.

## Completion evidence

### Consent matrix

| Scope | What it permits | Missing, declined, future-dated or revoked |
| --- | --- | --- |
| `audio_recording` | Register metadata and transfer the approved synthetic WAV while the matching patient grant is active. The recording references that exact consent. | Block registration and transfer. The server checks again after the upload body arrives. |
| `transcription` | Authorize the local fixture recognizer together with current audio consent. Both grants must match the patient and consultation. | Block recognition. Revoking either audio or transcription consent cancels outstanding synthetic work and removes the managed bytes. A late result cannot create a draft. |
| `ai_assisted_documentation` | Allow [T07](07-agent-dispatch.md) to queue the exact eligible, doctor-approved transcript version. | The manual workflow and approved version remain available. No new report job is launched without this grant. The report worker rechecks it at claim and completion. |
| Manual entry | An authorized doctor can write, correct and review a transcript independently of audio capture. | Refusing audio or transcription does not disable manual entry. |

The consent table has grant and revocation times, with no separate expiry column. Future grants are inactive. The 15-minute deadline applies to the synthetic recording. Revocation does not erase the clinical version history. Retention and reuse policies for real recordings still require owner review.

### Transfer lifecycle and API handoff

Use a single development backend process with `SYNTHETIC_TRANSCRIPTION_ENABLED=true` and a configured server-only `AGENT_SERVICE_TOKEN`. The example defaults to disabled. Production mode always disables this transfer. Report dispatch has a separate switch. All doctor writes require an authenticated doctor session and CSRF token. Managed transfer and transcription require the assigned doctor, `consultations.view_authorized`, `transcripts.review` and an in-progress or completed consultation.

1. Record each consent separately with `POST /api/doctor/consultations/:id/consents`. Example body is `{"consent_type":"audio_recording","status":"granted","method":"written"}`. Use the matching decision for each scope. Revoke with `POST /api/doctor/consultations/:id/consents/:consentId/revoke`.
2. Send `POST /api/doctor/consultations/:id/recordings` with `{"storage_provider":"synthetic_memory","mime_type":"audio/wav"}`. The 201 response contains `recording.id` and `pending_upload`. The server generates the private object key and sets expiry at registration. Send neither a path nor bytes. Existing browser-memory metadata is still accepted and has transfer status `metadata_only`. Its caller-supplied path is discarded. A status PATCH cannot certify an upload.
3. Send the raw [synthetic WAV](../../Backend/tests/fixtures/synthetic-speech.wav) using `PUT /api/doctor/consultations/:id/recordings/:recordingId/audio` with `Content-Type: audio/wav`. This 3.1-second spoken fixture is 99,244 bytes, mono, 16 kHz, 16-bit PCM. The integer duration rounds up to 4 seconds. The system permits only this exact SHA-256 digest, subject to a 1 MiB and 30-second ceiling. A retry of the same upload returns 200 with `duplicate: true` while the bytes are present. No JSON audio, base64, arbitrary WAV or external storage URL is accepted.
4. With both audio and transcription consent, send `POST /api/doctor/consultations/:id/recordings/:recordingId/transcribe` with `{}`. The backend commits a running attempt, runs the deterministic recognizer locally and delivers its result through the same service used by `POST /api/internal/agents/transcription`. A 201 response contains `execution`, `transcriptId` and `versionId`. No live provider or separate speech worker is needed.
5. The internal endpoint requires `x-service-token` and a current private receipt. This receipt binds `execution_id`, `recording_id`, `consultation_id`, `idempotency_key`, `attempt_number`, `input_hash` and `claim_token`. The only accepted success is the pinned synthetic result with `language` and `content`. The browser never receives the receipt. Arbitrary service submissions and replayed results are rejected.
6. The first machine draft has a recording reference, language, content hash, execution ID and no review decision. A new document cannot displace an existing transcript. Corrections use `POST /api/doctor/transcripts/:id/versions` with `{"content":"Synthetic correction"}`. Review that exact version through `POST /api/doctor/transcript-versions/:id/review` with `{"decision":"approved"}` or `{"decision":"rejected"}`. Only an eligible approval may launch reports.
7. For manual fallback use `POST /api/doctor/transcripts` with `consultation_id`, `content` and optional `language`. No recording is required. The consultation lock serializes manual entry and late delivery.

### Status and recovery

Refresh `GET /api/doctor/consultations/:id/workflow` after each action. Render `consultation.recordings[].transferStatus` and `transcription.status` separately. A successful transcription leaves a draft and removes the audio, so `deleted` and `succeeded` can coexist. The old `canRecordAudio` gate represents audio consent. Use `canCaptureLiveAudio` (false), `syntheticTransferEnabled`, `canTranscribe` and `canAuthorTranscript` for the corresponding actions.

| Observation | Client behavior |
| --- | --- |
| `metadata_only` or `pending_upload` | No server audio is available. Offer manual entry or upload the approved fixture for a managed reference. |
| 413 or 415 | Body too large or unsupported content type. The byte parser rejects it before storage. |
| 422 `fixture_required` | A failed first transfer shows `failed` and `transferErrorCode`. Retry with the fixture. A bad second upload preserves a valid first upload. |
| `uploaded` | Server memory holds the verified bytes. Request transcription only when its separate consent gate is open. |
| `upload_required` or 409 `upload_required` | Process memory was lost. Re-upload the same fixture against the same live reference before retrying. |
| `running`, `interrupted`, `failed` | Read `attempt`, `errorCode` and `retryable`. A 60-second lease permits explicit recovery. At most three attempts share a logical recording key and each retry links to its predecessor. |
| 403, 404, 409 or 410 | Recheck authorization and consent, parent recording, claim or transcript conflict, and expiry respectively. Never replace a doctor correction. |
| 503 or transfer disabled | Stop processing and offer the manual workflow. |

The backend holds at most 64 verified fixture copies in private process memory. It clears bytes on successful delivery, revocation or the original deadline. Expiry is checked on access even if a timer or process is lost. The version-controlled synthetic test file remains available for repeatable tests. No patient audio is stored on disk. The browser screen and microphone hook were left unchanged by request. The frontend owner should replace simulated progress with the returned status and avoid invoking the microphone in synthetic mode.

### Verification on 2026-12-13

- `npm --prefix Backend run test:offline` passed 206 tests. The offline suite covers WAV integrity, invalid format and size, object isolation, expiry, zeroing, production disablement and error redaction.
- Disposable PostgreSQL with migrations 001–024 passed 44 tests across transcription (11), clinical (10), report dispatch (7) and doctor workspace (16). All temporary clusters were removed. Coverage includes manual fallback after refusal, exact-version approval, separate consent scopes, CSRF and doctor access, disabled mode, truncated and repeated transfers, concurrent starts, retry limits, revocation during processing, mismatched and late callbacks, process loss and lease recovery.
- The local fixture recognizer validates the complete file and returns its known phrase. This checks the transfer and clinical workflow. Speech recognition accuracy, real audio, external providers and browser rendering remain unverified.
- The development metadata check matched migrations 001–023 with 024 pending and passed all 940 checks. No migration or development data change was needed.

### Changed files

- `Backend/services/syntheticAudio.js` and `transcriptionService.js` implement fixture handling and execution-bound delivery.
- `Backend/services/consultationService.js`, `consultationWorkflowService.js`, `clinicalReviewService.js` and `agentService.js` implement consent, state, manual entry and the existing callback.
- `Backend/routes/doctorRoutes.js`, `Backend/controllers/doctorController.js`, `Backend/middleware/errorHandler.js`, `Backend/.env.example` and `Backend/package.json` expose the guarded API and tests.
- `Backend/tests/syntheticAudio.test.js`, `transcriptionDb.test.js`, `clinical.test.js`, `doctorWorkspace.test.js` and `fixtures/synthetic-speech.wav` provide verification.

## Repository starting points

- `Backend/services/consultationService.js`
- `Backend/services/agentService.js`
- `Backend/services/clinicalReviewService.js`
- `Backend/services/consultationWorkflowService.js`
- `src/components/doctor/consultation/RecordingStep.tsx`
- `src/lib/audio/useAudioRecorder.ts`
- `database/migrations/008_consultations_transcripts.sql`
- `Backend/tests/clinical.test.js`

Use the [shared verification rules](README.md#verification-rules) for database tests, privacy and handoff.
