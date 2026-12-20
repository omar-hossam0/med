# Medora Docker Development Mode Report

## Architecture

Production remains the default build target and continues to use the unchanged
base Compose file, `compose.yaml`. Development layers `docker-compose.dev.yml`
on top and selects `dev` build targets. The development overlay does not change
the production startup commands or enable the optional `workers` profile.

Development source mounts are limited to application code and configuration.
They do not mount host `node_modules`, Python virtual environments, `.env`
files, backups, logs, uploaded documents, or generated data. Frontend and
backend dependencies are held in separate named volumes; Python dependencies
remain in each service image.

## Development bind mounts and watchers

| Service | Host source | Container destination | Startup / reload |
|---|---|---|---|
| Frontend | `src/`, `public/images/`, `next.config.mjs`, `tailwind.config.ts`, `postcss.config.mjs`, `tsconfig.json`, `.eslintrc.json` | Matching paths under `/app` | `next dev --hostname 0.0.0.0`; Watchpack polling is enabled for Windows Docker Desktop. Fast Refresh/HMR uses the isolated `/app/.next` cache volume. |
| Backend | `Backend/server.js`, `config/`, `controllers/`, `integrations/`, `middleware/`, `routes/`, `scripts/`, `services/`, `utils/` | Matching paths under `/app/Backend` | Nodemon polls the mounted source with `--legacy-watch`; storage and logs are ignored. |
| OCR | `Medora-ocr-service/app/`, `Medora-ocr-service/static/` | `/app/app`, `/app/static` | Existing `app.main:app` Uvicorn entry point, `--reload` on `/app/app`; watchfiles polling enabled. |
| RAG | `midecalRag/app/`, `midecalRag/static/` | `/app/app`, `/app/static` | Existing `app.main:app` Uvicorn entry point, `--reload` on `/app/app`; watchfiles polling enabled. |
| Scheduler | `scheduler_api.py` | `/app/scheduler_api.py` | Existing `scheduler_api:app` entry point, Uvicorn `--reload` on `/app`; watchfiles polling enabled. |
| Agent One | `STT_and_Agent1/stt_pipeline/main.py`, `stt_pipeline/app/`, `agent_1/` | Matching paths under `/app/stt_pipeline` and `/app/agent_1` | Existing `main:app` entry point, Uvicorn `--reload` on both source directories; watchfiles polling enabled. |
| Report worker (optional) | Backend `config/`, `controllers/`, `integrations/`, `middleware/`, `scripts/`, `services/`, `utils/` | Matching paths under `/app/Backend` | Nodemon polls source and restarts `scripts/report-worker.js`; remains disabled unless the existing `workers` profile is requested. |

The frontend proxy remains pointed at `http://backend:5000`; ports, backend
PostgreSQL connection, internal OCR/RAG/Scheduler/Agent One URLs, health checks,
and service networking are inherited from `compose.yaml`.

The Node development targets install dependencies in the Linux container.
`frontend_dev_node_modules` and `backend_dev_node_modules` prevent host packages
from overriding them. Python dependencies are installed from the existing
requirements files in their container images; no host environment is mounted.

## Persistence and safe restarts

The base named volumes remain attached unchanged:

- `postgres_data` (PostgreSQL data)
- `document_storage` (medical documents; mounted over the backend storage path)
- `rag_manifest_data` (RAG SQLite manifest)
- `rag_model_cache` (RAG model cache)
- `agent_one_data` (Agent One SQLite storage)

The overlay adds only frontend/backend dependency volumes and the frontend
Next.js cache volume. Source mounts do not cover the persistent application
data paths. No volume deletion, database reset, migration, seed, Qdrant
operation, or document modification was performed for this change.

Python reload restarts the running application process. A change during an
active OCR, RAG, Scheduler, or Agent One request can interrupt that request.
RAG startup can reload its embedding models; its existing cache volume is
preserved, but model initialization may still take time. For the report worker,
avoid editing watched files while a job is active: a process restart can leave
an existing lease to expire before the unchanged worker recovery logic retries
it. These development watchers do not change job, lease, idempotency, or
application persistence logic.

## Startup commands

Development (first start/build):

```powershell
docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml up -d --build
```

Subsequent ordinary source edits are synchronized and watched; do not rerun
the startup command for those edits.

Production (base configuration only):

```powershell
docker compose --env-file .env.docker -f compose.yaml up -d --build
```

Do not run local npm development servers concurrently on the Docker-published
ports.

## Rebuild exceptions

Source syncing does not install dependencies, rebuild OS packages, process
Dockerfile changes, or apply database migrations.

- For frontend or backend `package.json` / lockfile changes, rebuild and
  recreate the affected dev service, then refresh its persistent dependency
  volume:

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

- For Python requirements changes, rebuild the affected service, for example:

  ```powershell
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml up -d --build ocr rag scheduler agent-one
  ```

- Rebuild the affected service after changing its Dockerfile.
- Recreate the affected service after environment-variable changes. The
  development frontend reads its public Firebase configuration and internal
  proxy target from the Compose environment:

  ```powershell
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml up -d --force-recreate frontend
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml up -d --force-recreate backend
  ```

  In production, public Firebase values are baked into the frontend image;
  rebuild it after changing them:

  ```powershell
  docker compose --env-file .env.docker -f compose.yaml up -d --build frontend
  ```
- The existing one-shot `migrate` service remains responsible for schema
  changes; bind mounts do not apply migrations. The base stack still runs its
  configured migration service on startup, so review pending migration files
  and `APP_DB_NAME` before using it with an existing database. For an approved
  migration update, explicitly rebuild and run the existing service:

  ```powershell
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml build migrate
  docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml run --rm migrate
  ```

In production mode, ordinary source edits still require rebuilding the affected
production image.

## Verification

Executed checks:

- Development Compose configuration validation:
  `docker compose --env-file .env.docker -f compose.yaml -f docker-compose.dev.yml config --quiet` — passed.
- Production Compose configuration validation:
  `docker compose --env-file .env.docker -f compose.yaml config --quiet` — passed.
- Opt-in worker Compose validation with `--profile workers` — passed; the
  profile remains inactive in the normal development startup command.
- Nodemon development command parsing with local Nodemon 3.1.14 `--dump` —
  passed without starting the report worker.
- `git diff --check` — passed.
- `.env.docker` currently sets `APP_DB_NAME=medora_migrated`; the configuration
  was inspected without displaying credentials.

Docker Desktop's Linux engine was unavailable in this environment
(`docker info` could not connect to `dockerDesktopLinuxEngine`). Therefore
containers could not be started, image/container identities could not be
recorded, and live bind-mount, reload, browser/API, or volume-content tests
could not be performed. No temporary source changes were made. The rows below
distinguish configured behavior from tests that remain blocked.

| Service | Source bind mounted | Automatic reload | Actual test result |
|---|---|---|---|
| Frontend | Yes | Next dev Fast Refresh/HMR; Windows polling enabled | Blocked: Docker engine unavailable; no browser test |
| Backend | Yes | Nodemon polling | Blocked: Docker engine unavailable; no API test |
| OCR | Yes | Uvicorn reload with polling | Blocked: Docker engine unavailable |
| RAG | Yes | Uvicorn reload with polling | Blocked: Docker engine unavailable; no AI request fabricated |
| Scheduler | Yes | Uvicorn reload with polling | Blocked: Docker engine unavailable |
| Agent One | Yes | Uvicorn reload with polling | Blocked: Docker engine unavailable; no AI request fabricated |
| Report worker, if configured | Yes | Nodemon polling; profile remains opt-in | Blocked: Docker engine unavailable; not enabled |

## Confirmation and limitations

- **Existing database:** the configured target remains `medora_migrated`; the
  base PostgreSQL volume and DB settings were not changed. No database or
  migration command was run. Actual database/volume availability could not be
  inspected without Docker.
- **Existing application storage:** all five base persistent volumes remain
  inherited; no destructive volume or storage operation was run. Runtime
  contents could not be checked.
- **AI models:** prompts, model identifiers, inference logic, provider
  configuration, and external contracts were not changed. Existing cache/data
  volumes remain mounted.
- **Production Docker configuration:** `compose.yaml` was not changed and its
  Compose configuration validates. Production build/runtime could not be
  exercised without Docker Desktop.
- **Ordinary frontend/backend code changes:** the development bind mounts and
  watchers are configured so these changes do not require image rebuilds.
  Their live behavior remains unverified until Docker Desktop is available.
