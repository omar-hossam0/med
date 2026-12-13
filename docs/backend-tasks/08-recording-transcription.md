[Backend task index](README.md)  /  Phase 2 · Consultations and reports

# T08 · Connect consented recording to draft transcription

Make recorded audio available for authorized speech-to-text and retain the physician’s manual transcript path.

| Planning field | Details |
| --- | --- |
| Status | Planned · High |
| Proposed responsibility | Backend + AI + frontend |
| Inputs | [T07](07-agent-dispatch.md) |
| Used by | [T29](29-integration-tests.md) |
| Guide coverage | B0 |

## Current behavior

Browser recording uses local memory. Registration stores metadata and explicitly refuses audio in JSON. A transcription callback can store supplied text. These steps do not yet transfer a recording to a recognizer.

## Scope and decisions

Use synthetic audio only. Provider, retention and consent-revocation policy need an owner decision before any real transfer. This path can be developed independently of the manual transcript demonstration.

## Implementation checklist

- [ ] Map each scope separately. Verify active audio consent before capture or upload, transcription consent before processing and AI documentation consent before report generation. Define behavior on refusal, expiry or revocation.
- [ ] Agree the recording transport, trusted storage, permitted formats, size and duration, retention and deletion responsibility. Keep the JSON registration contract for metadata. Use a dedicated authorized transfer if storage is approved.
- [ ] Bind a server-generated recording reference to the consultation, patient, consent and integrity metadata. Resolve the trusted object server-side before sending it to the worker. Avoid trusting an arbitrary caller-supplied path.
- [ ] Use the existing transcription contract for an execution-bound result. Save an initial draft with language, recording, hash and execution provenance. Doctor corrections append immutable versions. Require approval of the exact version used later.
- [ ] Expose transfer and transcription failure states to the workspace. Retain manual authoring when capture is declined or unavailable. Prevent retries from duplicating or replacing the doctor’s edits.

## Acceptance checks

- [ ] Missing audio permission prevents registration. Missing transcription permission prevents recognizer calls. Revocation during processing prevents unauthorized reuse.
- [ ] Interrupted upload or transcription can be retried safely. A mismatched recording and consultation are rejected. A late callback cannot overwrite a correction.
- [ ] A new transcript starts unapproved. A rejected version cannot launch reports. A manually entered transcript can still be reviewed without recorded audio.

## Completion evidence

Deliver a consent matrix, transfer lifecycle, synthetic speech-to-text test and manual fallback test. If transport fails, disable capture or processing and display the true saved state.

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
