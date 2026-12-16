# Medora — Dockerization Implementation & Runtime Verification Report

Date: 2026-12-16 · Host: Windows 11, Docker Desktop (Linux containers)
Docker Engine 29.4.0 · Docker Compose v5.1.1 · Compose project `medora`

This is an evidence-based report: everything marked **Passed** was executed on this machine.
Items that could not be verified are listed as **Blocked** or **Not executed** with the reason.

---

## A. Executive summary

| Item | Result |
|---|---|
| Services containerized | 8 long-running + 1 one-shot: `postgres`, `migrate`, `backend`, `frontend`, `ocr`, `rag`, `scheduler`, `agent-one`, and `report-worker` (profile `workers`) |
| Dockerfiles that already existed | `Medora-ocr-service/Dockerfile` (improved: non-root user, healthcheck, optional apt mirror arg, no `.env` copied) |
| Dockerfiles created | `Dockerfile.frontend`, `Backend/Dockerfile`, `midecalRag/Dockerfile`, `Dockerfile.scheduler`, `STT_and_Agent1/Dockerfile` |
| Images built successfully | **7 / 7** (`medora-frontend`, `medora-backend`, `medora-ocr`, `medora-rag`, `medora-scheduler`, `medora-agent-one`; `postgres:18-alpine` pulled) |
| Containers started and healthy | `postgres`, `backend`, `frontend`, `ocr`, `rag`, `agent-one` |
| One-shot job | `migrate` → **Exited (0)**, 28 migrations applied on a fresh database |
| Blocked | `scheduler` — exits (1) without `GROQ_API_KEY`; a key was later added to `.env.docker` and the container now starts (see note at the end of this file), but Groq rejects it with 401 `invalid_api_key`; `report-worker` — not started (profile `workers`; needs `REPORT_PROVIDER_*`, none exist) |
| Stack currently running | **Yes** — left running at the end of the task |
| Existing application data | **Untouched.** The host database `medora_v1` (PostgreSQL 18.6, 14 users) was never modified. The Compose database is a new, separate PostgreSQL 18 volume. |
| Application code changes | Only two small ones needed for Docker: proxy destination in `next.config.mjs` (env-driven, default unchanged) and `/health` + `/ready` endpoints in `Backend/server.js`. No AI model, chunking, prompt, clinical policy or UI changed. |

---

## B. Actual Docker architecture

```mermaid
flowchart LR
    B[Browser] -->|"http://localhost:3000"| FE[frontend :3000<br/>Next.js 14 standalone]

    FE -->|"/api/* rewrite → http://backend:5000"| BE[backend :5000<br/>Express + document worker]

    BE -->|"DB_HOST=postgres:5432"| PG[(postgres :5432<br/>postgres:18-alpine<br/>volume postgres_data)]
    BE -->|"OCR_SERVICE_URL=http://ocr:8001"| OCR[ocr :8001<br/>FastAPI + Tesseract ara/eng]
    BE -->|"RAG_BASE_URL=http://rag:8000"| RAG[rag :8000<br/>FastAPI + FastEmbed]
    BE -->|"SCHEDULER_BASE_URL=http://scheduler:8002"| SCH[scheduler :8002<br/>FastAPI + LangGraph]
    BE -.->|"AGENT_API_URL (report dispatch, disabled)"| RW[report-worker<br/>profile: workers]
    RW -.->|"POST /api/internal/agents/reports"| BE

    RAG -->|"DB_URL sqlite:////app/data/rag_manifest.db<br/>volume rag_manifest_data"| RM[(rag_manifest.db)]
    RAG -->|"model cache<br/>volume rag_model_cache"| MC[(/home/medora/.cache)]
    RAG -->|"QDRANT_URL (Qdrant Cloud, external)"| QD[(Qdrant Cloud<br/>careos_medical_records)]
    RAG -->|"OPENROUTER_API_KEY (external)"| OR[OpenRouter / Gemini]

    M[migrate one-shot<br/>npm run db:migrate] -->|"depends_on: postgres healthy"| PG
    BE -->|"depends_on: migrate completed"| M

    OCR -->|"TESSDATA (system)"| T[(tesseract ara/eng/osd)]
    SCH -->|"GROQ_API_KEY (external)"| GQ[Groq]
    BE -->|"volume document_storage<br/>/app/Backend/storage"| DS[(uploaded documents)]

    AO[agent-one :8003<br/>FastAPI STT/Agent 1<br/>volume agent_one_data] -.->|"REMOTE_STT_URL (external, not set)"| STT[Colab Whisper]
    AO -.->|"LLM_API_KEY"| GQ
```

Dashed = defined/configured but not operational in this environment (blocked on credentials).

---

## C. Container inventory

| Service | Container | Image | Base image | Runtime | Startup command | Current state | Health |
|---|---|---|---|---|---|---|---|
| postgres | `medora-postgres` | `postgres:18-alpine` | — | PostgreSQL 18 | image default | Up | healthy |
| migrate | `medora-migrate` | `medora-backend:local` | `node:22-bookworm-slim` | Node 22 | `npm run db:migrate` | **Exited (0)** | one-shot |
| backend | `medora-backend` | `medora-backend:local` | `node:22-bookworm-slim` | Node 22 | `node server.js` | Up | healthy |
| frontend | `medora-frontend` | `medora-frontend:local` | `node:22-alpine` | Node 22 | `node server.js` (Next standalone) | Up | healthy |
| ocr | `medora-ocr` | `medora-ocr:local` | `python:3.13-slim` | Python 3.13 | `uvicorn app.main:app --host 0.0.0.0 --port 8001` | Up | healthy |
| rag | `medora-rag` | `medora-rag:local` | `python:3.12-slim` | Python 3.12 | `uvicorn app.main:app --host 0.0.0.0 --port 8000` | Up | healthy |
| scheduler | `medora-scheduler` | `medora-scheduler:local` | `python:3.12-slim` | Python 3.12 | `uvicorn scheduler_api:app --host 0.0.0.0 --port 8002` | **Exited (1)** — missing `GROQ_API_KEY` | blocked |
| agent-one | `medora-agent-one` | `medora-agent-one:local` | `python:3.12-slim` | Python 3.12 | `uvicorn main:app --host 0.0.0.0 --port 8003` | Up | healthy |
| report-worker | `medora-report-worker` | `medora-backend:local` | `node:22-bookworm-slim` | Node 22 | `npm run worker:reports` | not started (profile `workers`) | n/a |

The document worker is **not** a separate container: `documentJobRunner` starts inside `server.js`
(`[documentJobRunner] started (poll 5000ms)` in the backend log) — preserved as-is.

---

## D. Port mapping

| Service | Container port | Host port (loopback) | Access scope | Internal URL | Host URL |
|---|---:|---:|---|---|---|
| frontend | 3000 | 3000 (`FRONTEND_HOST_PORT`) | browser | `http://frontend:3000` | http://localhost:3000 |
| backend | 5000 | 5000 (`BACKEND_HOST_PORT`) | dev / browser proxy | `http://backend:5000` | http://127.0.0.1:5000 |
| ocr | 8001 | 8001 (`OCR_HOST_PORT`) | internal | `http://ocr:8001` | http://127.0.0.1:8001 |
| rag | 8000 | 8000 (`RAG_HOST_PORT`) | internal | `http://rag:8000` | http://127.0.0.1:8000 |
| scheduler | 8002 | 8002 (`SCHEDULER_HOST_PORT`) | internal | `http://scheduler:8002` | http://127.0.0.1:8002 |
| agent-one | 8003 | 8003 (`AGENT_ONE_HOST_PORT`) | internal | `http://agent-one:8003` | http://127.0.0.1:8003 |
| postgres | 5432 | **not published** | internal only | `postgres:5432` | — |
| report-worker | none | none | internal | — | — |

All host bindings are `127.0.0.1` — nothing is reachable from the network. Ports were free on the
host when the stack started (the local dev stack was not running).

---

## E. Dockerfile details

### `Dockerfile.frontend` (build context: repository root)
- Base: `node:22-alpine`; stages: `deps` → `builder` → `runner`.
- `npm ci` from `package-lock.json`; build with `NEXT_OUTPUT=standalone`, `BACKEND_INTERNAL_URL` build arg.
- Runtime copies `.next/standalone`, `.next/static`, `public/`; runs `node server.js` as user `nextjs` (uid 1001).
- `PORT=3000`, `HOSTNAME=0.0.0.0`.
- Healthcheck: `wget -q -O /dev/null http://127.0.0.1:3000/login` (public page, no session).
- **Why the build arg:** `rewrites()` is evaluated at build time and baked into the route manifest;
  inside Docker the proxy target must be `http://backend:5000`, not `localhost:5000`.
- Image size: 98.7 MB compressed / 364 MB on disk.

### `Backend/Dockerfile` (build context: repository root)
- Base: `node:22-bookworm-slim` (glibc — `argon2` native module); `deps` (npm ci --omit=dev) → `runner`.
- Copies `Backend/` and `database/` — the migration runner resolves `../../../database/migrations`.
- Non-root user `medora` (uid 1001), owns `/app/Backend/storage`.
- `CMD ["node", "server.js"]` (exec form, graceful SIGTERM), `PORT=5000`.
- Healthcheck: `node -e "fetch('http://127.0.0.1:5000/health')..."`.
- Reused by `migrate` and `report-worker` with a command override.
- Image size: 93.4 MB compressed / 429 MB on disk.

### `Medora-ocr-service/Dockerfile` (build context: `Medora-ocr-service/`)
- Base: **`python:3.13-slim`** — `numpy==2.5.5` in `requirements.txt` requires Python ≥ 3.12
  (the first attempt on `python:3.11-slim` failed with *No matching distribution found for numpy==2.5.5*).
- Installs `tesseract-ocr`, `tesseract-ocr-ara`, `tesseract-ocr-eng`, `libgl1`, `libglib2.0-0`.
- Optional build arg `APT_MIRROR` to switch the Debian mirror (slow networks); security repo untouched.
- Non-root user `medora`; healthcheck against `/health` via Python `urllib`.
- Image size: 283 MB compressed / 1.1 GB on disk.

### `midecalRag/Dockerfile` (build context: `midecalRag/`)
- Base: `python:3.12-slim` + `libgomp1` (onnxruntime).
- Non-root user `medora`; pre-creates `/app/data` and `/home/medora/.cache` owned by `medora`
  (so the named volumes inherit writable ownership).
- `HOME=/home/medora`, `DB_URL=sqlite:////app/data/rag_manifest.db`.
- Healthcheck with `start-period=90s` (first start downloads the embedding models).
- Image size: 166 MB compressed / 704 MB on disk.

### `Dockerfile.scheduler` (build context: repository root)
- Base: `python:3.12-slim`; copies `scheduler_requirements.txt` and `scheduler_api.py`.
- Non-root user; healthcheck against `/health` (unauthenticated liveness).
- Image size: 81.5 MB compressed / 379 MB on disk.

### `STT_and_Agent1/Dockerfile` (build context: `STT_and_Agent1/`)
- Base: `python:3.12-slim`; copies the whole folder so `agent_1/` is importable from `stt_pipeline/`.
- `WORKDIR /app/stt_pipeline`, `DATABASE_URL=sqlite:////app/data/careos_agent1.db`.
- Healthcheck against `/health`; image size 69.5 MB compressed / 297 MB on disk.

---

## F. Docker Compose configuration

- Canonical file: `compose.yaml` (project name `medora`).
- Network: `medora_network` (bridge).
- Volumes: `postgres_data`, `document_storage`, `rag_manifest_data`, `rag_model_cache`, `agent_one_data`.
- Environment: `--env-file .env.docker` (template: `.env.docker.example`).
- Startup graph:
  ```
  postgres(healthy) → migrate(completed) → backend(healthy) → frontend(healthy)
  ocr, rag, scheduler, agent-one: independent (backend does not wait for them to be healthy)
  ```
- Restart policies: `unless-stopped` for long-running services; `"no"` for `migrate` and `scheduler`
  (scheduler exits by design without a provider key).
- Profiles: `workers` → `report-worker` only.
- Database mode: Compose-managed PostgreSQL 18 (default). Existing host DB is untouched.
- Qdrant mode: **Qdrant Cloud** via `QDRANT_URL`/`QDRANT_API_KEY` — no local Qdrant container is
  started (the project already uses cloud; starting an empty local collection would silently change
  the data source). A local Qdrant can be added by pointing `QDRANT_URL` at it and removing the key.

---

## G. Environment variable reference

| Variable | Service | Required | Purpose | Secret | Example |
|---|---|---|---|---|---|
| `POSTGRES_USER/PASSWORD/DB` | postgres, migrate, backend, report-worker | yes | Compose DB | password yes | `medora` / `***` / `medora` |
| `APP_URL` | backend | no | cookie/CORS origin | no | `http://localhost:3000` |
| `OCR_SERVICE_URL` | backend | yes | internal OCR URL | no | `http://ocr:8001` |
| `OCR_SERVICE_API_KEY` / `CAREOS_API_KEY` | backend / ocr | yes | shared OCR auth | **yes** | same value both sides |
| `OCR_PATIENT_ENGINE`, `OCR_ENGINE`, `TESSERACT_LANGS` | backend, ocr | no | engine & langs | no | `tesseract`, `ara+eng` |
| `RAG_BASE_URL` / `RAG_API_KEY` | backend / rag | yes | internal RAG URL + auth | key **yes** | `http://rag:8000` |
| `QDRANT_URL`, `QDRANT_API_KEY`, `COLLECTION_NAME` | rag | yes / no | vector store | key **yes** | cloud URL |
| `DENSE_MODEL`, `SPARSE_MODEL` | rag | no | embedding models | no | MiniLM-L12-v2, `Qdrant/bm25` |
| `LLM_PROVIDER`, `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, `OPENROUTER_BASE_URL` | rag | provider key yes | generation | **yes** | `openrouter` |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL` | ocr, rag | no | Gemini (OCR engine / RAG fallback) | **yes** | empty in this env |
| `SCHEDULER_BASE_URL`, `SCHEDULER_API_KEY`, `SCHEDULER_ENABLED`, `SCHEDULER_ALLOW_REAL_PATIENTS` | backend / scheduler | key yes | internal scheduler | key **yes** | `http://scheduler:8002` |
| `GROQ_API_KEY` | scheduler, agent-one | **yes** for scheduler | provider | **yes** | **missing → scheduler blocked** |
| `AGENT_SERVICE_TOKEN`, `AGENT_DISPATCH_ENABLED` | backend, report-worker | no | internal agent auth | token **yes** | dispatch disabled |
| `REPORT_PROVIDER_*` | report-worker | only with `workers` profile | report provider | **yes** | **not configured** |
| `REMOTE_STT_URL`, `STT_PROVIDER` | agent-one | to transcribe | Colab Whisper endpoint | no | **not configured** |
| `DATABASE_URL` (agent-one) | agent-one | no | local SQLite | no | `sqlite:////app/data/careos_agent1.db` |
| `DB_URL` (rag) | rag | no | manifest SQLite | no | `sqlite:////app/data/rag_manifest.db` |
| `STORAGE_PROVIDER`, `STORAGE_LOCAL_ROOT` | backend | no | document storage | no | `local`, `/app/Backend/storage` |
| `NEXT_PUBLIC_FIREBASE_*` | frontend build | no | public Firebase web config | no (public) | baked at build |
| `BACKEND_INTERNAL_URL` | frontend build | yes | Next rewrite target | no | `http://backend:5000` |
| `APT_MIRROR` | ocr build | no | Debian mirror override | no | `mirrors.edge.kernel.org` |

Shared-secret relationships preserved: Backend `OCR_SERVICE_API_KEY` = OCR `CAREOS_API_KEY`;
Backend `RAG_API_KEY` = RAG `RAG_API_KEY`; Backend `SCHEDULER_API_KEY` = Scheduler `SCHEDULER_API_KEY`.

---

## H. Persistent storage

| Volume | Mounted path | Service | Stored data | Verified? |
|---|---|---|---|---|
| `medora_postgres_data` | `/var/lib/postgresql` (PGDATA `/var/lib/postgresql/18/docker`) | postgres | database | Yes — data survives `down`/`up` (schema + 28 migrations persisted) |
| `medora_document_storage` | `/app/Backend/storage` | backend | original uploaded documents | Mount confirmed; empty in the fresh stack |
| `medora_rag_manifest_data` | `/app/data` | rag | `rag_manifest.db` | Yes — 20 KB SQLite file present |
| `medora_rag_model_cache` | `/home/medora/.cache` | rag | FastEmbed/ONNX models | Yes — `huggingface/` + `Microsoft/` downloaded |
| `medora_agent_one_data` | `/app/data` | agent-one | `careos_agent1.db` | Mount confirmed; created on first use |

Existing host data: **not migrated and not modified** (host `medora_v1` still has its 14 users).
Backup/restore procedure for migrating it is documented in `MEDORA_DOCKER_DEPLOYMENT_GUIDE.md` §H.

---

## I. Build execution

Commands executed:

```bash
docker compose --env-file .env.docker config --quiet        # valid
docker compose --env-file .env.docker build                 # 5 images (frontend, backend, rag, scheduler, agent-one)
docker compose --env-file .env.docker build backend         # rebuilt after restoring migration 029
docker compose --env-file .env.docker build rag             # rebuilt with cache-dir ownership fix
docker build --network=host --build-arg APT_MIRROR=mirrors.edge.kernel.org \
  -f Medora-ocr-service/Dockerfile -t medora-ocr:local Medora-ocr-service
docker compose --env-file .env.docker up -d --build         # final clean run
```

Failures encountered and resolved:

| Failure | Root cause | Correction |
|---|---|---|
| OCR `pip install` → `No matching distribution found for numpy==2.5.5` | `numpy==2.5.5` requires Python ≥ 3.12; base image was `python:3.11-slim` | Switched OCR base to `python:3.13-slim` (matches the local venv 3.13.14) |
| OCR `apt-get update` took 15+ min and was aborted | `deb.debian.org` at ~40 KB/s from this network | Added optional `APT_MIRROR` build arg (kernel.org mirror, 2–3 MB/s); security repo left on Debian |
| `apt-get` failed with `mirrors.edge.kernel.org/debian-security does not have a Release file` | Naive host replacement also rewrote the security URI | Sed now rewrites only `URIs: http://deb.debian.org/debian` |
| RAG `embedder_warmup_failed … Permission denied` | Named volume `/home/medora/.cache` created root-owned; container runs as uid 1001 | Dockerfile pre-creates and chowns the cache dir; existing volume chowned via a throwaway alpine container |
| `migrate` reported 0 applied after restore | Backend image had been built before `029_rag_delete_retry_backoff.sql` was restored | Rebuilt backend image, migration 029 applied |
| Compose `up --build` OCR rebuild missed cache and stalled on a 63 MB pip wheel | BuildKit cache key includes network mode | OCR build now uses `network: host` in compose, matching the verified build → cache hit |
| Interrupted `up --build` (manual timeout) left renamed orphan containers | Compose recreate was killed mid-way | `docker compose down` (volumes kept) then clean `up -d --build` |

Final images:

| Image | Compressed (`docker compose images`) | On disk (`docker images`) |
|---|---:|---:|
| `medora-frontend:local` | 98.7 MB | 364 MB |
| `medora-backend:local` | 93.4 MB | 429 MB |
| `medora-ocr:local` | 283 MB | 1.1 GB |
| `medora-rag:local` | 166 MB | 704 MB |
| `medora-scheduler:local` | 81.5 MB | 379 MB |
| `medora-agent-one:local` | 69.5 MB | 297 MB |
| `postgres:18-alpine` (pulled) | 123 MB | 449 MB |

---

## J. Runtime verification matrix

| Check | Expected | Observed | Status | Evidence |
|---|---|---|---|---|
| Docker daemon | reachable | Engine 29.4.0, Compose v5.1.1, linux | **Passed** | `docker version`, `docker compose version` |
| Compose validation | valid | `config --quiet` exit 0 | **Passed** | command output |
| PostgreSQL readiness | healthy | `Up (healthy)` | **Passed** | `docker compose ps -a` |
| Migration | exit 0 | `Exited (0)`, 28 migrations, 58 tables, 0 users | **Passed** | psql query on `medora` |
| Backend startup | healthy | `Up (healthy)`; `[documentJobRunner] started` | **Passed** | container log |
| Backend liveness `/health` | 200 | 200 `{"status":"ok"}` | **Passed** | curl |
| Backend readiness `/ready` | 200 ready | 200 `{"status":"ready","database":"up","schema":"ok"}` | **Passed** | curl |
| Frontend startup | 200 | `/login` 200, `/` 200, `Up (healthy)` | **Passed** | curl + ps |
| Frontend → Backend proxy | JSON 401, not HTML | 401 `application/json`, `x-powered-by: Express` | **Passed** | `curl /api/auth/me` via :3000 |
| Internal DNS backend → rag / agent-one / ocr | 200 | 200 / 200 / 200 | **Passed** | `docker compose exec backend node -e fetch(...)` |
| OCR startup | healthy | `Up (healthy)` | **Passed** | ps |
| Tesseract executable | present | `tesseract 5.5.0` | **Passed** | `exec ocr tesseract --version` |
| OCR languages | ara + eng | `ara, eng, osd`; `tesseract_degraded:false` | **Passed** | `tesseract --list-langs`, `/health` |
| OCR extraction (synthetic PNG) | 200 + lines | 200, lines `["Hemoglobin: 13.8 g/dL","Fasting Glucose: 94 mg/dL"]`, detected `lab_result` | **Passed** | in-container smoke test |
| RAG startup | healthy | `Up (healthy)` | **Passed** | ps |
| RAG embedding models | loaded | `embedder_ready` logged, models in `rag_model_cache` | **Passed** | rag log + volume listing |
| RAG manifest storage | file created | `rag_manifest.db` in volume | **Passed** | `exec rag ls /app/data` |
| RAG → Qdrant | reachable | health 200 (startup creates/checks collection index) | **Passed** | rag log `collection_ready` |
| Scheduler startup | running | `Exited (1)` — `RuntimeError: Set GROQ_API_KEY…` | **Blocked** | `docker compose logs scheduler` |
| Agent 1 startup | healthy | `Up (healthy)` | **Passed** | ps |
| Agent 1 transcription | functional | `REMOTE_STT_URL` not set → blocked on request | **Blocked** | config / env |
| Report worker | running | not started (profile `workers`, no provider) | **Blocked** | compose config |
| Persistent volumes | mounted | 5 named volumes; postgres + rag manifest + model cache populated | **Passed** | `docker inspect`, `exec ls` |
| Restart behavior | recovers | `restart backend frontend` → healthy again, `/ready` ok | **Passed** | ps + curl |
| Existing host DB | untouched | `medora_v1` 14 users intact | **Passed** | read-only query |
| Data survival across `down`/`up` | preserved | volumes kept after `down`; schema intact after `up` | **Passed** | `docker volume ls` + psql |
| Full clinical workflows (upload → OCR → RAG → Medical AI) | — | not run (requires accounts/data) | **Not executed** | out of scope |
| Gemini OCR engine | — | `GEMINI_API_KEY` empty | **Not executed** | `/health gemini_configured:false` |

---

## K. Runtime logs and resource usage

`docker compose ps -a` (final):

```
medora-agent-one   Up (healthy)      127.0.0.1:8003->8003/tcp
medora-backend     Up (healthy)      127.0.0.1:5000->5000/tcp
medora-frontend    Up (healthy)      127.0.0.1:3000->3000/tcp
medora-migrate     Exited (0)
medora-ocr         Up (healthy)      127.0.0.1:8001->8001/tcp
medora-postgres    Up (healthy)      5432/tcp
medora-rag         Up (healthy)      127.0.0.1:8000->8000/tcp
medora-scheduler   Exited (1)
```

`docker stats --no-stream` (idle snapshot, not a peak measurement):

| Container | CPU | Memory |
|---|---:|---:|
| medora-rag | 0.13% | 725.1 MiB |
| medora-ocr | 0.22% | 65.1 MiB |
| medora-agent-one | 0.22% | 60.7 MiB |
| medora-backend | 0.00% | 39.0 MiB |
| medora-frontend | 0.00% | 31.8 MiB |
| medora-postgres | 0.01% | 31.5 MiB |

RAG is the heavy one because both ONNX models are loaded in memory. Docker VM memory limit here:
3.68 GiB (sufficient).

---

## L. Changed files

**Created**

| File | Why |
|---|---|
| `compose.yaml` | the Compose stack |
| `Dockerfile.frontend` | Next.js multi-stage standalone image |
| `Backend/Dockerfile` | Express image (also used by `migrate` and `report-worker`) |
| `midecalRag/Dockerfile` | RAG image |
| `Dockerfile.scheduler` | Scheduler image |
| `STT_and_Agent1/Dockerfile` | Agent 1 image |
| `.dockerignore` | root build-context exclusions (no `.env`, no storage, no node_modules/.venv) |
| `Medora-ocr-service/.dockerignore`, `midecalRag/.dockerignore`, `STT_and_Agent1/.dockerignore` | per-service build-context exclusions |
| `.env.docker.example` | Compose environment template |
| `MEDORA_DOCKER_DEPLOYMENT_GUIDE.md` | operational guide |
| `MEDORA_DOCKERIZATION_REPORT.md` | this report |
| `database/migrations/029_rag_delete_retry_backoff.sql` | **restored** — the file was missing from the repo although migration 029 was applied to the host DB; recreated byte-identically (SHA-256 matches `4e63526a…6877`) |

**Modified**

| File | Change |
|---|---|
| `Medora-ocr-service/Dockerfile` | Python 3.13 base, non-root user, healthcheck, optional `APT_MIRROR` |
| `next.config.mjs` | `BACKEND_INTERNAL_URL` env for the `/api` rewrite (default `http://localhost:5000` unchanged); `NEXT_OUTPUT=standalone` gate |
| `Backend/server.js` | added `GET /health` (liveness) and `GET /ready` (DB + schema readiness) |
| `.gitignore` | allow `.env.docker.example` to be committed (`.env.docker` stays ignored) |

**Not modified:** OCR/RAG/Scheduler/Agent 1 models, chunking, prompts, ranking, clinical policies,
authorization, CSRF, frontend design, existing `.env` files.

---

## M. Remaining blockers

| Blocker | Effect | What is needed |
|---|---|---|
| **No `GROQ_API_KEY`** | `medora-scheduler` exits (1) at import with `Set GROQ_API_KEY…`; backend scheduling calls will fail (graceful degradation — `SCHEDULER_ALLOW_REAL_PATIENTS=false`) | Add the key to `.env.docker` and run `docker compose --env-file .env.docker up -d scheduler` |
| **No report provider** | `report-worker` not started (profile `workers`); `reportDispatch` returns 503 `dispatch_paused` | `AGENT_DISPATCH_ENABLED=true` + `REPORT_PROVIDER_URL/TOKEN/PROVIDER/MODEL/*` |
| **No `REMOTE_STT_URL`** | `agent-one` runs and is healthy, but transcription requests fail until the Colab Whisper endpoint URL is set | Set `REMOTE_STT_URL` (or `STT_PROVIDER=local` with the optional extras) |
| **No `GEMINI_API_KEY`** | OCR uses Tesseract only (as configured); Gemini engine unavailable | Optional — only if the Gemini engine is wanted |
| **Compose DB is empty (schema only)** | Existing accounts are not in the container DB | Restore a `pg_dump` per guide §H |
| **Historical migration 025 file missing** | Fresh DB works (026 recreates `user_avatars`), but the 025 checksum is recorded only on the host DB | Documented; not falsified, no data touched |

---

## N. Exact final startup instructions

```powershell
# 1. environment file (once)
Copy-Item .env.docker.example .env.docker
notepad .env.docker          # set POSTGRES_PASSWORD, shared keys, Qdrant/OpenRouter, optionally GROQ_API_KEY

# 2. (optional) preserve existing data — see guide §H
#    pg_dump the host DB, start postgres only, pg_restore, copy Backend\storage into the volume

# 3. build + start everything
docker compose --env-file .env.docker up -d --build

# 4. status
docker compose --env-file .env.docker ps -a

# 5. open
#    http://localhost:3000

# 6. logs
docker compose --env-file .env.docker logs -f backend
docker compose --env-file .env.docker logs -f frontend

# 7. stop safely (keeps volumes)
docker compose --env-file .env.docker stop

# 8. restart one service
docker compose --env-file .env.docker restart backend
```


---

## Addendum (2026-12-16, after the initial verification)

`GROQ_API_KEY` was added to `.env.docker` (git-ignored). The `scheduler` container now starts and is
`healthy`; `/ready` reports `provider: groq`, `model: openai/gpt-oss-120b`, `service_key_configured: true`,
and the backend reaches `http://scheduler:8002/health` (200).

A synthetic `POST /schedule` smoke test (fake patient, no real data) returned
`502 provider_error` — Groq answers `401 Unauthorized / invalid_api_key` for the configured key.
So the wiring is complete but scheduling inference is still blocked until a valid Groq key is placed in
`.env.docker` and the container is recreated.
