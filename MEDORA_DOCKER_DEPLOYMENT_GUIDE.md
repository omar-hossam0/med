# Medora — Docker Deployment Guide

How to run the whole Medora stack (frontend, backend, PostgreSQL, OCR, RAG, Scheduler,
Agent 1 / transcription) with Docker Compose instead of starting each service in its
own terminal.

> Status: verified on Docker Engine 29.4.0 / Docker Compose v5.1.1, Linux containers.
> See `MEDORA_DOCKERIZATION_REPORT.md` for what was actually built, started and tested.

---

## A. Prerequisites

| Requirement | Notes |
|---|---|
| Docker Desktop (Windows/macOS) or Docker Engine + Compose plugin (Linux) | Must be running. `docker version` and `docker compose version` must both answer. |
| Linux containers | The stack is built for Linux images. On Windows keep Docker Desktop in Linux-container mode (WSL2 backend recommended). |
| ~8 GB free disk | Images are ~2.7 GB together; RAG embedding models download into a named volume on first start (~100 MB). |
| ~4 GB RAM for Docker | The RAG service loads two ONNX models; the frontend build is the memory peak during `--build`. |
| Internet access | Needed for the first build (npm/pip/apt) and for RAG model download + Qdrant Cloud / OpenRouter / Groq calls. |
| Provider credentials | Only the ones you already use: Qdrant Cloud URL + API key, OpenRouter key (or Gemini), Groq key for the scheduler, Firebase web config (optional). |

**Ports used on the host (loopback only):** 3000 frontend · 5000 backend · 8000 rag ·
8001 ocr · 8002 scheduler · 8003 agent-one. PostgreSQL and internal AI ports are **not**
published. Every host port can be changed in `.env.docker` (`*_HOST_PORT`).

---

## B. Initial setup

### 1. Create the Docker environment file

```powershell
# PowerShell (Windows)
Copy-Item .env.docker.example .env.docker
notepad .env.docker
```

```bash
# bash (macOS / Linux)
cp .env.docker.example .env.docker
${EDITOR:-nano} .env.docker
```

`.env.docker` is git-ignored. Fill in:

| Section | What to set |
|---|---|
| PostgreSQL | `POSTGRES_USER`, `POSTGRES_PASSWORD` (choose a strong one), `POSTGRES_DB` |
| Shared secrets | `OCR_SERVICE_API_KEY`, `RAG_API_KEY`, `SCHEDULER_API_KEY`, `AGENT_SERVICE_TOKEN`. Each value is passed to **both** sides (backend + the service), so they always match. |
| RAG | `QDRANT_URL`, `QDRANT_API_KEY`, `OPENROUTER_API_KEY` (or `GEMINI_API_KEY`), model names |
| OCR | `OCR_ENGINE=tesseract`, `TESSERACT_LANGS=ara+eng` |
| Scheduler | `GROQ_API_KEY` (required — without it the scheduler container exits by design) |
| Agent 1 | `REMOTE_STT_URL` (public URL of the Colab Whisper endpoint; transcription is blocked until set) |
| Frontend | `NEXT_PUBLIC_FIREBASE_*` (public web config, baked into the client bundle at build) |

If you already have working local `.env` files, copy the same values across —
do not create new credentials.

### 2. Choose the database mode

| Mode | When | What to do |
|---|---|---|
| **Compose-managed PostgreSQL (default)** | Fresh local Docker environment | Nothing — `postgres` starts with an empty volume and the `migrate` service applies `database/migrations/001…029`. |
| **Preserve an existing host database** | You want the accounts/records from your local PostgreSQL 18 in the stack | Take a logical backup and restore it into the Compose database — see section H. |

> ⚠️ The default Compose database starts **empty** (schema only, no accounts).
> If you expect your existing accounts to be there, restore a backup first (section H).

### 3. Start the stack

```powershell
docker compose --env-file .env.docker up -d --build
```

The first build takes a while (npm + pip + apt downloads). Later builds are cached.

---

## C. Start all services

```powershell
docker compose --env-file .env.docker up -d
```

or, rebuilding images after code changes:

```powershell
docker compose --env-file .env.docker up -d --build
```

Startup order is enforced by health checks, not sleeps:

```text
postgres (healthy) → migrate (exits 0) → backend (healthy) → frontend (healthy)
ocr / rag / scheduler / agent-one start independently; the backend retries them
```

The report worker is behind a profile and is **not** started by default:

```powershell
docker compose --env-file .env.docker --profile workers up -d report-worker
```

(it needs `AGENT_DISPATCH_ENABLED=true` and `REPORT_PROVIDER_*` — none exist in this repo yet)

---

## D. View service status

```powershell
docker compose --env-file .env.docker ps -a
```

Expected: `medora-postgres` healthy, `medora-migrate` **Exited (0)**, `medora-backend`,
`medora-frontend`, `medora-ocr`, `medora-rag`, `medora-agent-one` running/healthy.
`medora-scheduler` only runs when `GROQ_API_KEY` is set.

Quick probes:

```powershell
curl.exe http://127.0.0.1:3000/login                       # frontend
curl.exe http://127.0.0.1:5000/health                      # backend liveness
curl.exe http://127.0.0.1:5000/ready                       # backend readiness (DB + schema)
curl.exe http://127.0.0.1:8001/health                      # OCR (shows tesseract_degraded)
curl.exe http://127.0.0.1:8000/health                      # RAG
curl.exe http://127.0.0.1:8002/health                      # Scheduler
curl.exe http://127.0.0.1:8003/health                      # Agent 1
```

---

## E. View logs

```powershell
docker compose --env-file .env.docker logs -f backend
docker compose --env-file .env.docker logs -f frontend
docker compose --env-file .env.docker logs -f ocr
docker compose --env-file .env.docker logs -f rag
docker compose --env-file .env.docker logs -f scheduler
docker compose --env-file .env.docker logs -f agent-one
docker compose --env-file .env.docker logs -f postgres
docker compose --env-file .env.docker logs --tail=100 migrate
```

---

## F. Rebuild one service

```powershell
docker compose --env-file .env.docker up -d --build ocr
```

When a rebuild affects another service, restart that one too:

| Changed | Rebuild / restart |
|---|---|
| `Backend/` | `up -d --build backend` (also rebuilds the shared image used by `migrate` and `report-worker`) |
| `src/`, `public/`, `next.config.mjs` | `up -d --build frontend` |
| `Medora-ocr-service/` | `up -d --build ocr` |
| `midecalRag/` | `up -d --build rag` |
| `scheduler_api.py` | `up -d --build scheduler` |
| `STT_and_Agent1/` | `up -d --build agent-one` |
| `database/migrations/` | `up -d --build backend` then `docker compose --env-file .env.docker run --rm migrate` |

Changing `BACKEND_INTERNAL_URL` or `NEXT_PUBLIC_*` requires rebuilding the frontend
(they are baked into the build).

---

## G. Stop the application safely

```powershell
docker compose --env-file .env.docker stop          # stop containers, keep them
docker compose --env-file .env.docker down          # remove containers + network, KEEP volumes
docker compose --env-file .env.docker down -v       # ⚠️ also deletes postgres_data, document_storage, RAG manifest, model cache
```

> ⚠️ **Never run `down -v`** unless you intend to erase the database, uploaded documents,
> the RAG manifest and the downloaded models. Plain `down` preserves named volumes.

---

## H. Existing database preservation

The stack uses a **new** Compose-managed PostgreSQL. Your existing local database
(`medora_v1` on PostgreSQL 18.6) is never touched.

### H.1 Back up the existing database

```powershell
# find the dump binary (Windows install example)
$pgdump = "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe"

& $pgdump -U <your_user> -h 127.0.0.1 -p 5432 -d medora_v1 -Fc -f medora_v1.dump
# enter your password when prompted
```

The custom-format dump contains schema, data and `schema_migrations` history.
Store it outside Git (it contains clinical data). Never commit dumps.

### H.2 Restore into the Compose database

```powershell
# start only postgres first
docker compose --env-file .env.docker up -d postgres

# copy the dump into the container and restore it
docker cp medora_v1.dump medora-postgres:/tmp/medora_v1.dump
docker compose --env-file .env.docker exec postgres pg_restore -U medora -d medora --clean --if-exists /tmp/medora_v1.dump
docker compose --env-file .env.docker exec postgres rm /tmp/medora_v1.dump

# then bring up the rest; `migrate` will only apply anything still missing
docker compose --env-file .env.docker up -d
```

The dump's role must match `POSTGRES_USER`; if the dump was taken with a different
owner, restore with `--no-owner`.

### H.3 Preserve uploaded documents

Original documents live in `Backend/storage` on the host and inside the
`document_storage` volume at `/app/Backend/storage`.

```powershell
docker compose --env-file .env.docker up -d backend
docker cp Backend\storage\. medora-backend:/app/Backend/storage
```

Document rows reference files by storage key; restoring only the database without the
files leaves links broken, and vice versa. Restore both.

### H.4 What is *not* migrated

- The local RAG manifest SQLite (`midecalRag/careos_manifest.db`) starts fresh inside
  `rag_manifest_data`. Vectors live in Qdrant Cloud and are shared by URL/collection —
  they are **not** copied or cleared.
- Agent 1 local SQLite (`careos_agent1.db`) starts fresh in `agent_one_data`.
- Model caches re-download into `rag_model_cache` on first start.

---

## I. Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| `Cannot connect to the Docker daemon` | Docker Desktop not running | Start Docker Desktop and wait for the whale icon. |
| `port is already allocated` | A local dev server uses 3000/5000/8000/8001 | Stop it, or change `FRONTEND_HOST_PORT`, `BACKEND_HOST_PORT`, … in `.env.docker`. |
| `POSTGRES_PASSWORD must be set` | `.env.docker` missing or `--env-file` omitted | Always pass `--env-file .env.docker`. |
| `medora-migrate` exited non-zero | Migration SQL failed | `docker compose --env-file .env.docker logs migrate` — read the first error. |
| Backend `/ready` → 503 `database: down` | Wrong DB credentials or postgres still starting | Check `docker compose logs postgres`; verify `POSTGRES_*` match `DB_*`. |
| Frontend loads but `/api/*` returns 502/404 HTML | Proxy points at localhost | Rebuild frontend: `up -d --build frontend` (build arg `BACKEND_INTERNAL_URL=http://backend:5000`). |
| `ocr` unhealthy / `tesseract_degraded: true` | Language pack missing | `docker compose exec ocr tesseract --list-langs` must list `ara` and `eng`. |
| OCR returns `503 engine_unavailable` | Tesseract missing inside image | Rebuild ocr image; the Dockerfile installs `tesseract-ocr-ara/eng`. |
| OCR returns `400 invalid_request` | File unsupported or corrupt | Check the response `detail`; images need Tesseract, PDFs use pdfplumber. |
| `rag` unhealthy for a minute after start | Embedding models downloading | Wait for `start_period` (90 s); watch `docker compose logs -f rag` for `embedder_ready`. |
| RAG answers `503` / provider errors | Missing/invalid OpenRouter or Gemini key | Set `OPENROUTER_API_KEY` (or `GEMINI_API_KEY`) in `.env.docker` and restart `rag`. |
| RAG cannot reach Qdrant | Wrong `QDRANT_URL` / key, or no internet | Verify with `docker compose exec rag python -c "..."`; cloud Qdrant must stay reachable. |
| `medora-scheduler` Exited (1) | `GROQ_API_KEY` empty | Add the key to `.env.docker`, then `up -d scheduler`. |
| Scheduler `/ready` reports provider unconfigured | Same as above | Same fix. |
| `agent-one` up but transcription fails | `REMOTE_STT_URL` empty | Point it at the Colab/cloud Whisper endpoint, or switch `STT_PROVIDER=local` and install the optional extras. |
| `report-worker` exits immediately | Missing `REPORT_PROVIDER_*` or wrong `AGENT_API_URL` | Expected: report dispatch is not configured. Leave the profile off. |
| Volume permission denied | Non-root container user | The images create their own users and chown their data dirs; do not bind-mount host folders with root-only permissions. |
| Everything is slow the first time | apt/pip/npm downloads + model download | Subsequent starts are fast; model cache is persisted in `rag_model_cache`. |

---

## Quick reference

```powershell
docker compose --env-file .env.docker up -d --build     # build + start everything
docker compose --env-file .env.docker ps -a             # status
docker compose --env-file .env.docker logs -f backend   # follow one service
docker compose --env-file .env.docker restart backend   # restart one service
docker compose --env-file .env.docker stop              # stop, keep containers/volumes
docker compose --env-file .env.docker down              # remove containers, keep volumes
```

Open http://localhost:3000 after the stack is healthy.
