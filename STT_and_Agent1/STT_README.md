# CareOS — Speech-to-Text + Agent 1 (Medical Report Generation)

End-to-end slice of the CareOS multi-agent medical consultation system for
**code-switched Egyptian Arabic + English** doctor–patient conversations.

This repository owns two modules:

| # | Module | Responsibility |
|---|--------|----------------|
| 1 | **STT Pipeline** (`stt_pipeline/`) | Transcribe doctor–patient audio with `faster-whisper` + Silero VAD (local or on Colab GPU), then correct dose/terminology formatting |
| 2 | **Agent 1** (`agent_1/`) | Turn the approved/corrected transcript into **exactly two reports**: `report_1` (`patient_friendly`) and `report_2` (`session_report_data`) |

> **Report 3 was removed and must not exist.** There is no code path in this
> repository that produces it.

---

## Table of contents

1. [Architecture](#1-architecture)
2. [Project structure](#2-project-structure)
3. [Setup](#3-setup)
4. [Running the backend](#4-running-the-backend)
5. [Colab GPU tunnel](#5-colab-gpu-tunnel)
6. [Web Demo](#6-web-demo)
7. [API reference](#7-api-reference)
8. [JSON schemas](#8-json-schemas)
9. [The RAG contract](#9-the-rag-contract)
10. [Tests](#10-tests)
11. [Security notes](#11-security-notes)

---

## 1. Architecture

```
                          ┌──────────────────────────────────────────────┐
   🎙️ doctor + patient    │            Web Demo (web_demo/index.html)    │
   ─────────────────────► │  record → stop → transcript + Report 1       │
                          │  hand-off tabs: Report 2 · RAG · raw JSON    │
                          └───────────────────────┬──────────────────────┘
                                                  │ HTTPS (CORS enabled)
                          ┌───────────────────────▼──────────────────────┐
                          │        FastAPI backend (stt_pipeline/)       │
                          │                                              │
   audio ──► POST /process-consultation ──► STT ──► Agent 1            │
   text  ──► POST /generate-reports     ─────────► Agent 1            │
                          │                                              │
                          │  stateful pipeline under /api/v1:            │
                          │  sessions · consent · state machine ·        │
                          │  transcripts · report approval · RAG outbox  │
                          └───────┬──────────────────────┬───────────────┘
                                  │                      │
              ┌───────────────────▼──────┐   ┌───────────▼─────────────┐
              │  STT provider (swappable)│   │  Groq LLM (Agent 1)     │
              │  • remote_gpu → Colab    │   │  openai/gpt-oss-120b    │
              │    faster-whisper+VAD    │   │  via OPENAI-compatible  │
              │  • local → in-process    │   │  /chat/completions      │
              └──────────────────────────┘   └─────────────────────────┘
                                                  │
                                       Report 2 only │  POST /rag/ingest
                                                  ┌──▼───────────────────┐
                                                  │  RAG / Agent 2       │
                                                  │  (Qdrant)            │
                                                  └──────────────────────┘
```

**Session state machine** (enforced in code, not just documented):

```
RECORDING → DRAFT_READY → TRANSCRIPT_APPROVED → REPORTS_GENERATED → REPORTS_APPROVED
```

Report generation is refused with **409** unless the transcript is approved, and
with **422** when the approved text is empty.
Only **Report 2** ever reaches the RAG — Report 1 has no RAG path at all.

---

## 2. Project structure

```
.
├── README.md
├── requirements.txt              # lightweight install (remote STT)
├── .env.example                  # copy to .env - no secrets committed
├── .gitignore
│
├── agent_1/                      # ★ Agent 1 - the two reports
│   ├── __init__.py
│   ├── agent_1_reports.py        # generate_agent_1_reports(...) → report_1 + report_2
│   ├── rag_ingest_preview.py     # build_agent_1_result(...) → POST /rag/ingest payload
│   └── smoke_test.py             # offline end-to-end check (stubbed LLM/STT)
│
├── stt_pipeline/                 # ★ STT pipeline + FastAPI backend
│   ├── main.py                   # app entrypoint: CORS, /process-consultation,
│   │                             #   /generate-reports, /health, /schemas, serves the demo
│   ├── requirements-stt.txt      # optional heavy extras for STT_PROVIDER=local
│   ├── pytest.ini
│   ├── app/
│   │   ├── config.py             # typed settings from the environment
│   │   ├── db.py                 # SQLAlchemy engine / session factory
│   │   ├── models.py             # ORM tables + Pydantic schemas (incl. RAG contract)
│   │   ├── state_guard.py        # state machine + 409/422 hard guards
│   │   ├── router.py             # /api/v1 session + report endpoints
│   │   ├── rag_client.py         # outbound POST /rag/ingest (Report 2 only)
│   │   ├── stt/
│   │   │   ├── base.py           # provider interface, results, dose normalisation
│   │   │   ├── remote_client.py  # HTTP client for the Colab GPU server
│   │   │   └── local_whisper.py  # in-process faster-whisper
│   │   └── agent1/
│   │       ├── generator.py      # Report 1 + Report 2 (LLM or deterministic mock)
│   │       └── report2_contract.py # RAG pre-flight validation + payload builder
│   ├── tests/                    # contract test suite
│   ├── demo_tester/              # interactive pipeline walkthrough + mock RAG
│   └── stt_tester.html           # standalone STT test page
│
└── web_demo/
    └── index.html                # single-file Web Demo (no build step)
```

---

## 3. Setup

```bash
git clone <your-repo-url>
cd CareOS

python -m venv .venv
# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
cp .env.example .env      # then fill in the values
```

Edit `.env`:

```ini
# Required for Agent 1
GROQ_API_KEY=gsk_...          # https://console.groq.com/keys
LLM_MODEL=openai/gpt-oss-120b

# Required while STT_PROVIDER=remote_gpu
REMOTE_STT_URL=https://<something>.trycloudflare.com
```

> `.env` is git-ignored. **Never** paste a key into a `.py`, `.html` or notebook
> file — see [Security notes](#11-security-notes).

### Local (offline) transcription

```bash
pip install -r stt_pipeline/requirements-stt.txt
# .env
STT_PROVIDER=local
```

`ffmpeg` must be on `PATH` for non-WAV inputs.

---

## 4. Running the backend

```bash
cd stt_pipeline
uvicorn main:app --env-file ../.env --host 127.0.0.1 --port 8000 --reload
```

| URL | What |
|-----|------|
| `http://127.0.0.1:8000/docs` | Swagger / OpenAPI |
| `http://127.0.0.1:8000/health` | liveness + which integrations are configured |
| `http://127.0.0.1:8000/schemas` | the JSON contract the demo renders |
| `http://127.0.0.1:8000/` | the Web Demo (served same-origin) |

Check it is alive:

```bash
curl http://127.0.0.1:8000/health
```

```json
{
  "status": "ok",
  "stt_provider": "remote_gpu",
  "remote_stt_configured": true,
  "agent_1_model": "openai/gpt-oss-120b",
  "groq_key_configured": true,
  "agent_1_available": true
}
```

`groq_key_configured` reports only *whether* a key exists — never its value.

---

## 5. Colab GPU tunnel

When the demo machine has no GPU, the Whisper model runs on Colab and the
backend only speaks HTTP to it.

**Step 1 — expose the transcription server in Colab.** The server must match the
wire contract in `stt_pipeline/app/stt/remote_client.py`:

```python
# POST {REMOTE_STT_URL}/transcribe   (multipart/form-data)
#   file=<audio>, language, hotwords, vad_filter, word_timestamps, offset_seconds
# -> 200 {"segments":[{"start":0.0,"end":4.2,"text":"..."}],
#         "language":"ar","duration":612.0,"model":"large-v3-turbo"}
```

A minimal FastAPI server that satisfies it:

```python
from fastapi import FastAPI, File, Form, UploadFile
from faster_whisper import WhisperModel
import uvicorn, tempfile, os

app = FastAPI()
model = WhisperModel("large-v3-turbo", device="cuda", compute_type="float16")

@app.post("/transcribe")
async def transcribe(
    file: UploadFile = File(...),
    language: str = Form("ar"),
    hotwords: str = Form(""),
    vad_filter: bool = Form(True),
    word_timestamps: bool = Form(True),
    offset_seconds: float = Form(0.0),
):
    with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as tmp:
        tmp.write(await file.read())
        path = tmp.name
    segments, info = model.transcribe(
        path, language=language or None, beam_size=5,
        vad_filter=vad_filter, initial_prompt=hotwords or None,
        word_timestamps=word_timestamps,
    )
    out = [{"start": s.start + offset_seconds, "end": s.end + offset_seconds,
            "text": s.text.strip()} for s in segments]
    os.unlink(path)
    return {"segments": out, "language": info.language,
            "duration": info.duration, "model": "large-v3-turbo"}

uvicorn.run(app, host="0.0.0.0", port=8000)
```

**Step 2 — open the tunnel (in a second Colab cell):**

```bash
!wget -q -O cloudflared https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-amd64
!chmod +x cloudflared
!./cloudflared tunnel --url http://127.0.0.1:8000
```

Copy the printed `https://<random>.trycloudflare.com` URL — **no trailing slash**.

**Step 3 — point the backend at it.** Either set
`REMOTE_STT_URL=https://<random>.trycloudflare.com` in `.env` and restart, or
simply paste the tunnel URL into the demo's top bar (the demo talks to the
*backend*, so the backend still needs to know the tunnel URL).

> **Two tunnels.** If the backend also runs on Colab, expose *it* with a second
> tunnel and paste **that** URL into the Web Demo's top bar. The demo's
> connection check calls `<url>/health`.
>
> `trycloudflare` URLs are ephemeral: restarting the tunnel produces a new URL.
> The first transcription request is slow while the model loads (the client
> timeout is 300 s by default).

---

## 6. Web Demo

Open one of:

* **`http://127.0.0.1:8000/`** — served by the backend itself. Same-origin, so
  CORS never applies. **Recommended for recording** (see note below).
* `web_demo/index.html` directly from disk (`file://`). Works for the text box
  and for pasting a tunnel URL; CORS allows the `null` origin.

The page provides:

| Area | Purpose |
|------|---------|
| **Top bar** | paste the Colab tunnel / backend URL, "Check connection" (calls `/health`), live status dot |
| **Record / Stop** | record the consultation from the mic; audio player for playback |
| **Text box** | paste an approved transcript to exercise Agent 1 directly |
| **Transcript** | the STT output with provider/model/segment metadata |
| **Report 1** | rendered `patient_friendly` summary for the doctor/patient view |
| **Hand-off tabs** | `Report 2` · `RAG Ingest payload` · `Full Raw JSON` (each with copy button) |

> **Mic note:** browsers only allow `getUserMedia` in a secure context —
> `https://` or `http://localhost` / `http://127.0.0.1`.
> **Opening the page as `file://` blocks the microphone**; the demo detects this
> and tells you to use `http://127.0.0.1:8000/` instead.

---

## 7. API reference

### `POST /process-consultation` — audio → STT → Agent 1

`multipart/form-data`

| field | type | notes |
|-------|------|-------|
| `file` | file | wav / webm / ogg / mp3 / m4a / flac |
| `language` | string | default `STT_LANGUAGE` (`ar`) |
| `consultation_date` | string | `YYYY-MM-DD`, defaults to today |
| `patient_id` | string | default `patient_0001` |
| `document_id` | string | stable RAG id; generated when absent |
| `user_selected_date` | string | `YYYY-MM-DD` or omit for `null` |

```bash
curl -X POST http://127.0.0.1:8000/process-consultation \
  -F "file=@consultation.webm" \
  -F "consultation_date=2026-12-04" \
  -F "patient_id=patient_0001"
```

### `POST /generate-reports` — transcript → Agent 1

```bash
curl -X POST http://127.0.0.1:8000/generate-reports \
  -H "Content-Type: application/json" \
  -d '{"transcript":"مساء الخير يا دكتور ...","consultation_date":"2026-12-04"}'
```

### Response (both endpoints)

```json
{
  "ok": true,
  "source": "audio",
  "generated_at": "2026-12-04T18:35:00Z",
  "transcript": "…",
  "report_1": { "…": "…" },
  "report_2": { "…": "…" },
  "rag_ingest": {
    "method": "POST",
    "endpoint": "/rag/ingest",
    "payload": { "…": "…" }
  },
  "stt": { "provider": "remote_gpu", "segment_count": 6, "segments": [] }
}
```

### Stateful pipeline (`/api/v1`)

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/api/v1/sessions` | create session + consent |
| `GET` | `/api/v1/sessions/{id}` | status |
| `POST` | `/api/v1/sessions/{id}/transcribe` | audio → transcript (`RECORDING → DRAFT_READY`) |
| `GET` / `PATCH` | `/api/v1/sessions/{id}/transcript` | read / doctor edits (`version++`) |
| `POST` | `/api/v1/sessions/{id}/transcript/approve` | `→ TRANSCRIPT_APPROVED` |
| `POST` | `/api/v1/sessions/{id}/reports/generate` | **409** unless approved, **422** if empty |
| `GET` | `/api/v1/sessions/{id}/reports` | Report 1 + Report 2 |
| `POST` | `/api/v1/sessions/{id}/reports/approve` | `→ REPORTS_APPROVED`, then RAG ingest |

---

## 8. JSON schemas

### `report_1` — `patient_friendly`

```json
{
  "report_type": "patient_friendly",
  "consultation_summary": "string | null",
  "symptoms_and_diagnosis_simple": "string | null",
  "medications_and_treatment": ["string"],
  "required_tests": ["string"],
  "follow_up": {
    "instructions": "string | null",
    "suggested_date": "string | null"
  }
}
```

### `report_2` — `session_report_data`

```json
{
  "consultation_date": "2026-12-04",
  "approved_at": "2026-12-04T18:34:00Z",
  "chief_complaint": "string | null",
  "history_of_present_illness": "string | null",
  "assessment_and_diagnosis": "string | null",
  "treatment_plan": "Start Amlodipine 5 mg once daily\nOrder CBC\nLow-salt diet",
  "full_report_text": "Chief Complaint:\n…\n\nHistory of Present Illness:\n…"
}
```

**Rules**

* `consultation_date` — always `YYYY-MM-DD`
* `approved_at` — ISO-8601 string or `null`
* `treatment_plan` — one item per line, joined with `\n` (the RAG builds one
  child per line)
* `full_report_text` — reproducible concatenation of the four non-empty core
  sections, so the RAG's `session_sections_mismatch` check never fires
* absent facts are `null` / `[]` — never invented, never `"N/A"`

### RAG ingest preview — `POST /rag/ingest`

```json
{
  "patient_id": "patient_0001",
  "document_id": "session_20261204_01",
  "uploaded_at": "2026-12-04T18:35:00Z",
  "user_selected_type": "session_report",
  "user_selected_date": null,
  "session_report_data": { "…report_2…" }
}
```

---

## 9. The RAG contract

| Rule | Value |
|------|-------|
| `user_selected_type` | exactly `"session_report"` |
| `user_selected_date` | `YYYY-MM-DD` **or `null`** |
| `document_id` | stable per session (`session_YYYYMMDD_NN`) |
| `uploaded_at` | ISO-8601 UTC |
| at least one core field non-empty | else `400 empty_text` |
| total text ≤ 100,000 chars | else `413 text_too_large` |

### ⚠️ `ocr_output` must NEVER be sent

The RAG answers **`400 invalid_request`** when a request carries `ocr_output`
together with `session_report_data`. `"ocr_output": null` is **not** a safe
exception — the key must be **absent entirely**.

This is enforced structurally rather than by convention:

* `RagIngestPayload` (the Pydantic model) has **no** `ocr_output` field and
  `extra="forbid"`, so the key cannot be emitted and cannot be added back.
* `build_rag_ingest_payload()` copies only known keys.
* `assert_valid_payload()` rejects the payload if the key ever reappears.
* `agent_1/smoke_test.py` asserts `"ocr_output"` appears nowhere in the
  response body.

> Historical note: `some files/careos-workflow-architecture.md` shows
> `"ocr_output": null` in its example payload — that example contradicts the
> binding integration contract (and its own rule table) and should be corrected.

---

## 10. Tests

```bash
# Contract + guard suite (stubbed STT, stubbed RAG, deterministic generator)
cd stt_pipeline
pytest -q

# Offline end-to-end: audio → STT → Agent 1 → RAG preview
python ../agent_1/smoke_test.py

# Interactive walkthrough against a mock RAG
cd demo_tester && python run_demo.py
```

Agent 1 falls back to a **deterministic, rule-based extractor** when
`LLM_API_KEY`/`GROQ_API_KEY` is empty, so the whole pipeline can be exercised
offline without spending credits. It only reshapes text already present in the
transcript.

---

## 11. Security notes

* **No API key is stored in this repository.** All credentials come from the
  environment (`GROQ_API_KEY`, `LLM_API_KEY`, `REMOTE_STT_API_KEY`,
  `RAG_API_KEY`).
* `.env`, `__pycache__/`, virtual environments, databases and recorded audio
  are git-ignored.
* `/health` reports *whether* a key is configured, never the key itself.
* The audio file is stored separately from the transcript and is **never** sent
  to the LLM.
* If a key was ever committed or shared, **rotate it** at
  <https://console.groq.com/keys> — removing it from a file does not revoke it.

---

## Ownership

* **STT Pipeline** — audio → corrected transcript (local or Colab GPU)
* **Agent 1** — approved transcript → `report_1` + `report_2` (Report 3 removed)
