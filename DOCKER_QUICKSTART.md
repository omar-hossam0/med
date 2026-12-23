# Medora — Run the app with Docker (team quickstart)

One command starts everything (frontend, backend, PostgreSQL, OCR, RAG, scheduler, Agent 1).
No need to open separate terminals for each service.

> Full reference: `MEDORA_DOCKER_DEPLOYMENT_GUIDE.md` · Verification evidence: `MEDORA_DOCKERIZATION_REPORT.md`

---

## 1. What you need

- **Docker Desktop** installed and running (Linux containers).
  Check: `docker version` and `docker compose version` both answer.
- **~8 GB free disk** (images ≈ 2.7 GB + RAG models downloaded on first start).
- **~4 GB RAM** given to Docker.
- Internet for the first build (npm/pip/apt) and for the AI providers (Qdrant Cloud, OpenRouter, Groq).

---

## 2. First run (after cloning / pulling)

### Step 1 — create your env file

```powershell
# PowerShell (Windows)
Copy-Item .env.docker.example .env.docker
notepad .env.docker
```

```bash
# macOS / Linux
cp .env.docker.example .env.docker
nano .env.docker
```

`.env.docker` is git-ignored — it is never pushed. Fill in the values you have:

| Variable | Needed for | Notes |
|---|---|---|
| `POSTGRES_PASSWORD` | database | choose any strong password — it is only for your local Compose DB |
| `OCR_SERVICE_API_KEY`, `RAG_API_KEY`, `SCHEDULER_API_KEY`, `AGENT_SERVICE_TOKEN` | internal service auth | pick any random strings; each is passed to both sides automatically |
| `QDRANT_URL`, `QDRANT_API_KEY` | RAG search | Qdrant Cloud cluster URL + key |
| `OPENROUTER_API_KEY` (or `GEMINI_API_KEY`) | Medical AI answers | OpenRouter key |
| `GROQ_API_KEY` | Scheduler triage | required, otherwise the `scheduler` container exits |
| `NEXT_PUBLIC_FIREBASE_*` | Google sign-in | optional, public web config |
| `REMOTE_STT_URL` | transcription | optional, Colab Whisper URL |

Everything else can stay at its default. If a teammate already has a working `.env.docker`,
ask them for the shared provider keys instead of creating new ones.

### Step 2 — start in development mode

```powershell
docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml up -d --build
```

This keeps dependencies inside containers while syncing source files from the
worktree. Frontend Fast Refresh and backend/Python file watchers reload ordinary
source changes without rebuilding. The initial build takes several minutes;
later builds are cached.

> **Automatic sync:** in development mode, `src/` and `Backend/` are bind-mounted
> from the worktree — edits appear in the running containers without rebuilding.
> Do not recreate the stack with `-f compose.yaml` alone if you want this behavior;
> production mode bakes the code and needs `--build` after each change.
> If a Dockerfile or `docker-compose.dev.yml` changes, rebuild once with the dev command above.

To run the production configuration instead (no source bind mounts):

```powershell
docker compose --env-file .env.docker -f compose.yaml up -d --build
```

### Step 3 — check it is healthy

```powershell
docker compose --env-file .env.docker ps -a
```

You should see `postgres`, `backend`, `frontend`, `ocr`, `rag`, `agent-one`, `scheduler` as
**Up (healthy)** and `migrate` as **Exited (0)**.

### Step 4 — open the app

**http://localhost:3000**

---

## 3. What is running

| Service | Address | Notes |
|---|---|---|
| frontend (Next.js) | http://localhost:3000 | the only URL you open in the browser |
| backend (Express) | http://127.0.0.1:5000 | `/health`, `/ready` |
| ocr | http://127.0.0.1:8001 | Tesseract ara+eng |
| rag | http://127.0.0.1:8000 | embeddings + Qdrant Cloud |
| scheduler | http://127.0.0.1:8002 | needs `GROQ_API_KEY` |
| agent-one | http://127.0.0.1:8003 | needs `REMOTE_STT_URL` to transcribe |
| postgres | internal only | not exposed to the host |

The browser calls `/api/*` on port 3000 and Next proxies it to the backend — you never call
the AI services directly.

**Database:** the Compose database starts **empty** (schema only, created by the `migrate`
service). It does **not** contain your local PostgreSQL data. To bring existing data in, follow
`MEDORA_DOCKER_DEPLOYMENT_GUIDE.md` §H (backup → restore), then set `APP_DB_NAME` in
`.env.docker` to the restored database name.

---

## 4. Everyday commands

```powershell
# status
docker compose --env-file .env.docker ps -a

# logs (one service)
docker compose --env-file .env.docker logs -f backend
docker compose --env-file .env.docker logs -f frontend
docker compose --env-file .env.docker logs -f ocr

# start development stack again after a reboot (no rebuild)
docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml up -d

# start production stack again after a reboot
docker compose --env-file .env.docker -f compose.yaml up -d

# restart one service
docker compose --env-file .env.docker restart backend

# stop safely (keeps the database and uploaded files)
docker compose --env-file .env.docker stop
docker compose --env-file .env.docker down

# optional development background worker (needs REPORT_PROVIDER_* configured)
docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml --profile workers up -d report-worker
```

### Dependency and configuration changes

Ordinary code changes in the mounted source paths need no rebuild. Bind mounts
do not install new dependencies, rebuild operating-system packages, or apply
database schema migrations.

- After changing `package.json` or `package-lock.json`, rebuild/recreate the
  service and refresh its container-only named dependency volume:

  ```powershell
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml stop frontend
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml build frontend
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml run --rm --no-deps --entrypoint npm frontend ci
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml up -d frontend

  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml stop backend
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml build backend
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml run --rm --no-deps --entrypoint npm backend ci
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml up -d backend
  ```

- After changing a Python requirements file, rebuild only its service, for
  example:

  ```powershell
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml up -d --build ocr rag scheduler agent-one
  ```

- Rebuild the affected service after changing its Dockerfile.

- Environment changes require recreating the affected service; public Firebase
  config is read by the development Next.js process from `.env.docker`:

  ```powershell
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml up -d --force-recreate frontend
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml up -d --force-recreate backend
  ```

  In production, public Firebase configuration is baked into the frontend
  image, so rebuild it after changing those values:

  ```powershell
  docker compose --env-file .env.docker -f compose.yaml up -d --build frontend
  ```

- Database migrations remain the responsibility of the existing one-shot
  `migrate` service. Review migration files and `APP_DB_NAME` before starting
  against an existing database; source syncing itself does not apply migrations.
  For an approved migration change, rebuild and run the existing migration
  service explicitly:

  ```powershell
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml build migrate
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml run --rm migrate
  ```

- In production mode, source changes still require rebuilding the affected
  production image, for example:

  ```powershell
  docker compose --env-file .env.docker -f compose.yaml up -d --build frontend backend
  ```

---

## 5. Rules

- **Never** run `docker compose down -v` — it deletes the database, uploaded documents and the
  model cache.
- **Never** commit `.env.docker` or any dump/backup file — they contain secrets / patient data.
- Always pass `--env-file .env.docker`; without it Compose uses empty defaults and the DB password
  check fails.
- Do not run the old `npm run dev` at the same time as the Docker stack — both use ports
  3000/5000/8000/8001.

---

## 6. If something is wrong

| Symptom | Fix |
|---|---|
| `Cannot connect to the Docker daemon` | Start Docker Desktop and wait for it to be ready. |
| `port is already allocated` | A local dev server is using 3000/5000/8000/8001 — stop it, or change `*_HOST_PORT` in `.env.docker`. |
| `POSTGRES_PASSWORD must be set` | You forgot `--env-file .env.docker`, or `.env.docker` does not exist (step 1). |
| `medora-migrate` exited non-zero | `docker compose --env-file .env.docker logs migrate` — read the first error. |
| frontend loads but `/api/*` returns 502 / HTML | In development, confirm `BACKEND_INTERNAL_URL=http://backend:5000` and recreate frontend; in production, rebuild frontend because the proxy target is baked into the image. |
| `scheduler` exits (1) | `GROQ_API_KEY` is empty in `.env.docker` — add it, then `up -d scheduler`. |
| `scheduler` returns 502 `provider_error` | The Groq key was rejected (401 invalid_api_key) — use a valid key and `up -d --force-recreate scheduler`. |
| RAG unhealthy for ~1 minute after start | It is downloading/loading the embedding models; wait for the healthcheck. |
| RAG answers 503 / provider errors | Missing or invalid `OPENROUTER_API_KEY` / `GEMINI_API_KEY`. |
| OCR returns 503 `engine_unavailable` | Rebuild the ocr image (`up -d --build ocr`). |
| Everything is slow the first time | First build + model download; later starts are fast. |

Still stuck? Check `docker compose --env-file .env.docker logs <service>` and the full guide
`MEDORA_DOCKER_DEPLOYMENT_GUIDE.md` §I (troubleshooting).
