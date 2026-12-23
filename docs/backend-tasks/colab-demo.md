# Medora and Colab demo

The backend connects directly to the temporary FastAPI tunnel. The [repository notebook](../../STT_and_Agent1/colab/careos_colab_server.ipynb) defines the contract below. A [shared Google notebook](https://colab.research.google.com/drive/11x1gOdm7rH4deGZwFuInKMLv2s_hJ-w7?usp=sharing) can change independently. Check the running service every session.

## Start a temporary session

1. Use a GPU runtime. For Agent 1, configure `GROQ_API_KEY` in Colab Secrets and grant the notebook access. The key stays in Colab. Without it, Whisper can run alone.
2. Run notebook cells 1, 2 and 3 in order. Confirm Whisper loaded, FastAPI started on port 8002 and the tunnel printed a public HTTPS URL. Keep the runtime open. The notebook has no caller authentication and allows broad browser access. Anyone with its URL could consume compute or API quota. Use synthetic data, keep the address private and terminate the runtime after the demo.
3. From `Backend`, use a terminal with Node, installed dependencies, `NODE_ENV=development` and a configured local demo database. The existing Medora API port must be free. Stop a running development server before starting the demo. Keep other report workers stopped.

   ```powershell
   Set-Location 'C:\Graduation Project\med\Backend'
   npm run colab:check
   npm run colab:demo
   ```

   Each command prompts for the current `https://…trycloudflare.com` origin. Alternatively set `REMOTE_STT_URL` in the terminal environment for that session. Omit endpoint paths and credentials. Never put the tunnel URL in the tracked example. The Google notebook link opens the editor and cannot serve inference requests.
4. The check probes health and transcribes only the [pinned WAV](../../Backend/tests/fixtures/synthetic-speech.wav). A report capability flag means that the notebook advertises the expected model and has a key. Only a successful reviewed job verifies report inference.
5. The demo runs Express on IPv4 loopback at the configured `PORT` (normally 5000). The report worker polls every five seconds when Agent 1 is available. A fresh service token lives in that process only. The launch skips automatic session cleanup and the document worker. No extra Python server, direct browser connection, schema change or persistent flag is required.
6. Stop with Ctrl+C, close the Colab runtime and clear any temporary environment override. Start the usual backend with `npm run dev`. A new tunnel requires a fresh check and restart. In-memory WAVs disappear on restart. Existing saved drafts and audit history remain in the database.

## Integration decisions

| Notebook route | Input and validation | Medora outcome |
| --- | --- | --- |
| GET /health | Eight-second limit. Requires the Colab role, remote GPU, ready STT and large-v3-turbo. Agent 1 requires the configured Groq key flag, ready flag and openai/gpt-oss-120b. | Enables speech alone or speech plus Agent 1. No clinical input. |
| POST /transcribe | Multipart `file` and `language=en`. Validate the pinned bytes before transport, join ordered segments, validate bounds, model and language, then compare with the known phrase allowing case, whitespace and final punctuation differences. | Records engine `colab_fixture` and model. Creates one canonical, unapproved English transcript version. Unexpected recognition fails visibly. |
| POST /generate-reports | JSON with the single field `transcript`. The demo accepts only the pinned Whisper phrases and the exact fictional manual transcript approved for [Task 10](10-agent-1.md). The notebook supplies its default demo date and placeholder identity. Medora sends no IDs, dates, credentials, claims or prompts. | Validates and saves `report_1_patient_summary` and `report_2_structured_profile` together. Both remain drafts linked to the approved version and execution. An incomplete response saves neither draft. Medora replaces the model-supplied Report 2 consultation date with the actual clinic-local encounter date. The doctor must review follow-up wording and other dates in the draft. |
| POST /process-consultation | Never called. This route would generate reports before Medora can obtain the doctor's decision. | The existing physician review stays mandatory. |

The notebook's `approved_at`, echoed text, RAG ingestion request and any publication instructions are excluded from stored drafts. No automatic RAG upload, third report, patient release, scheduling or medical-record update occurs. The public tunnel is untrusted. A matching health response does not prove who operates the notebook. The model and prompt labels identify the expected repository contract, not an independently verified remote revision.

## Doctor API demonstration

Use a synthetic consultation, its assigned doctor session, the usual CSRF token for writes and the [Task 08 API details](08-recording-transcription.md). All routes in this section start with `/api/doctor`. UX Task 04 also exposes the approved fixture and report review path through the doctor consultation screen. See [the user walkthrough](../../MEDORA_USER_TESTING_GUIDE.md#5-doctor-consultation-agent-1-and-patient-report).

1. Record current `audio_recording` and `transcription` grants using `POST /consultations/:id/consents`. Obtain separate `ai_assisted_documentation` consent before approving a transcript for Agent 1.
2. Register `{"storage_provider":"synthetic_memory","mime_type":"audio/wav"}` at `POST /consultations/:id/recordings`. Send the raw WAV as `audio/wav` to `PUT /consultations/:id/recordings/:recordingId/audio`, or use `POST /consultations/:id/recordings/:recordingId/fixture` to upload the exact server-side fixture under the same access and consent checks. The backend verifies the exact SHA-256 digest. The in-memory deadline is 15 minutes.
3. Send `{}` to `POST /consultations/:id/recordings/:recordingId/transcribe`. Review the resulting draft through `GET /consultations/:id/workflow`. The fixture's canonical text is `Synthetic recording for testing.`
4. For a meaningful report demo, the doctor can add this exact synthetic correction via `POST /transcripts/:id/versions` in the `content` field.

   > Synthetic recording for testing. This is a fictional demo visit. The reason for the visit is to review a daily activity log. The log has been incomplete for one week. The agreed plan is to record daily walks in the log and bring it to a follow-up visit in two weeks.

   A short original phrase can produce empty sections. Empty reports fail validation. A copied Whisper phrase remains ineligible as a manual transcript. To test manual authoring, use the separate [Task 10 fictional transcript](../../Backend/fixtures/agent1-manual-demo.txt) exactly as written and review it through the same doctor workflow.
5. Only after reviewing the chosen version, submit `{"decision":"approved"}` to `POST /transcript-versions/:id/review`. The worker claims eligible work through the authenticated internal API. It never submits a claim token to Colab. Consent, current approval, reviewer access, lease and receipt are rechecked before the callback saves drafts.
6. Check `reportGeneration`, transcript lineage and the two report drafts using the workflow endpoint. Check that no patient publication or report review was granted. The authenticated reviewer must decide each report separately.

## Failure handling and verification

- Invalid address, redirects, HTML, unexpected models, malformed JSON and oversized responses fail closed. Health, speech and report response limits are 8,192, 32,000 and 128,000 bytes respectively. The final report envelope is capped at 80,000 bytes.
- Each inference deadline is 40 seconds within a 60-second claim. Speech failures allow manual authoring or a bounded retry while the WAV remains available. There is no automatic substitution of local recognition. Report timeouts and provider errors use the existing three-attempt limit. Malformed drafts stop that attempt chain. The notebook has no exactly-once guarantee, so retries may consume additional quota.
- If a tunnel expires, stop the demo, obtain the new origin, check it and relaunch. If Agent 1 is unavailable, verify the Colab secret and restart the runtime. An incompatible response requires contract review. Never bypass a failed gate by using the combined endpoint.
- `npm run test:offline` includes the adapter checks. With the repository's disposable database opt-in and a migrated test database, run `node --test tests/transcriptionDb.test.js` and `node --test tests/reportDispatchDb.test.js` separately. These exercise the local workflow with simulated provider responses. They do not verify the GPU, tunnel or Groq account.
