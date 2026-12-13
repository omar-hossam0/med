# demo_tester

A standalone harness for the Agent 1 slice of CareOS. It talks to `app/` through
its public surface only (`app.router`, `app.models`, `app.state_guard`), so
nothing here can accidentally become a dependency of the integration copy.
`app/` never imports this package.

The point is to run the whole pipeline - consent, transcription, review,
generation, approval, RAG hand-off - on a laptop with no GPU, no LLM key and no
RAG service running.

## Scripts

| Script | What it does |
|---|---|
| `run_demo.py` | Drives one consultation through all five statuses and checks 13 things along the way: consent gate, edit + version conflict, parallel generation, approval, the exact RAG payload, outbox row, terminal state. |
| `check_guards.py` | Asserts every refusal: 403 consent, 404 unknown session, 409 illegal transition / stale version / double approval, 422 empty transcript / empty audio, 413 oversized Report 2. 23 checks. |
| `walk_states.py` | Prints the transition table straight from `ALLOWED_TRANSITIONS`, then walks one session state by state, proving each skip-ahead is refused before taking the legal step. |
| `send_sample_audio.py` | Pushes one clip through the configured STT provider - the fastest way to check whether the Colab GPU endpoint is reachable. |
| `mock_rag.py` | A real HTTP stand-in for `POST /rag/ingest`, so the RAG hop can be exercised (and made to fail) without the other team's service. |
| `_harness.py` | Shared plumbing: app factory, STT stub, in-process RAG receiver, console reporter. Not a script. |

Every script exits `0` on success and `1` on any failed check, so they can be
used as smoke tests in CI.

## Running

From the project root (`D:\college\Graduation Project`), either form works:

```bash
python -m demo_tester.run_demo
python demo_tester/run_demo.py
```

Nothing needs to be configured first. By default:

* transcription is stubbed in-process (`--real-stt` to use `STT_PROVIDER`);
* the RAG is an in-process `httpx.MockTransport` (`--rag-url` for real HTTP);
* reports come from the deterministic generator (set `LLM_API_KEY` for a model);
* the database is `demo_tester/.demo/demo.db`, wiped at the start of each run
  (`--keep` to reuse it).

### Common invocations

```bash
# full pipeline, verbose payloads
python -m demo_tester.run_demo --verbose

# every guard
python -m demo_tester.check_guards

# the state machine on its own
python -m demo_tester.walk_states

# prove the outbox records a failed delivery while the reports stay approved
python -m demo_tester.run_demo --fail-rag --fail-rag-status 413
```

### Exercising the real HTTP hop

Start the mock RAG in one terminal, point the demo at it in another:

```bash
python -m demo_tester.mock_rag --port 8001
python -m demo_tester.run_demo --rag-url http://127.0.0.1:8001
```

The receiver writes every accepted payload to
`demo_tester/.demo/rag_inbox/<timestamp>_<document_id>.json` and exposes
`GET /rag/inbox` and `GET /health`. Use `--fail-status 413` (or `500`, `503`) to
watch the client's failure classification instead of the happy path.

### Checking the GPU STT endpoint

```bash
python -m demo_tester.send_sample_audio --real-stt
python -m demo_tester.send_sample_audio --file path/to/clinic.wav --real-stt
```

The generated clip is a quiet 220 Hz tone, so a real model will report little or
no speech - that is expected. What matters is the transport result: provider,
model, latency, and a hint mapped from the error code when it fails
(`STT_MISCONFIGURED`, `STT_UNREACHABLE`, `STT_TIMEOUT`, ...).

## Notes

* `demo_tester/.demo/` holds the throwaway database, the generated WAV and the
  mock RAG inbox. It is git-ignored and safe to delete.
* The STT stub returns a fixed mixed Arabic/English dictation
  (`DEMO_SEGMENTS` in `_harness.py`) chosen to exercise every Report 2 section:
  complaint, vitals, a dosed medication, investigations, an allergy and a
  follow-up.
* These scripts are not a substitute for `tests/` - they are for demos,
  integration smoke tests and manual poking.
