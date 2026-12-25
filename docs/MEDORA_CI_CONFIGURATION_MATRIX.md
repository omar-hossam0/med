# Medora — CI Configuration Matrix (DEVOPS-02)

**Date:** 25 December 2026  
**Verification method:** `gh secret list` / `gh variable list` against `omar-hossam0/med` (names/timestamps/variable values only; secret values were never read or printed). Repository is public; primary branch `main` (direct-push workflow).  
**Centralized configuration policy:** `.github/workflows/ci.yml` runs exclusively on `push` to `main`, consumes registered `${{ vars.* }}` for applicable non-secret settings (avoiding duplicated hardcoded defaults), validates secret registration presence via `${{ secrets.* != '' }}` in `github-config-validation`, and injects only the 4 external provider secrets strictly into the trusted `live-provider-verification` job. Deterministic DB, RAG, E2E, and Compose smoke jobs remain isolated on synthetic credentials and local/ephemeral endpoints.

---

## 1. GitHub Secrets — verified registration status

| Secret name | Registered? | Consumer / purpose | Consumed in CI? | Required for deployment? | Notes |
|---|---|---|---|---|---|
| `POSTGRES_PASSWORD` | **Confirmed** | Docker PostgreSQL / Backend / migrate / worker | Presence check only (`github-config-validation`) | Yes (Compose stack) | DB/E2E/Compose CI jobs use ephemeral isolated `ci-test-password` |
| `OCR_SERVICE_API_KEY` | **Confirmed** | Backend ↔ OCR shared key | Presence check only (`github-config-validation`) | Yes | Maps to OCR `CAREOS_API_KEY`; Compose/E2E CI use synthetic key |
| `RAG_API_KEY` | **Missing in GitHub Secrets** (verified absent in `gh secret list`) | Backend ↔ RAG ↔ Agent One | Presence check (`WARN` in `github-config-validation`) | Yes | Genuinely missing in GitHub Secrets; CI uses isolated synthetic key. Local `.env.docker` value was weak (18 chars); register a strong rotated value before deployment |
| `SCHEDULER_API_KEY` | **Confirmed** | Backend ↔ Scheduler | Presence check only (`github-config-validation`) | Yes | Must differ from `GROQ_API_KEY` |
| `AGENT_SERVICE_TOKEN` | **Confirmed** | `/api/internal/agents/*`, report worker | Presence check only (`github-config-validation`) | Yes (if report dispatch enabled) | Must be ≥16 chars, not placeholder |
| `QDRANT_API_KEY` | **Confirmed** | RAG → Qdrant Cloud | Yes (`live-provider-verification` read-only + presence check) | Yes | Never injected into `rag` or `docker-integration` (preserves zero-mutation isolation) |
| `OPENROUTER_API_KEY` | **Confirmed** | RAG → OpenRouter | Yes (`live-provider-verification` + presence check) | Yes (current RAG primary) | Bounded synthetic prompt only |
| `GEMINI_API_KEY` | **Confirmed** | RAG fallback / OCR optional Gemini | Yes (`live-provider-verification` optional + presence check) | Optional | Docker RAG primary is `openrouter` |
| `GROQ_API_KEY` | **Confirmed** | Scheduler + Agent One LLM | Yes (`live-provider-verification` + presence check) | Yes | Maps to Agent One `LLM_API_KEY` |

### Optional / future secrets (genuinely missing — confirmed absent)

| Secret name | Purpose | Required for CI? | Required for deployment? | Recommended |
|---|---|---|---|---|
| `REMOTE_STT_API_KEY` | Remote Whisper/STT endpoint auth | No | Only if the remote STT endpoint requires auth | Register when `REMOTE_STT_URL` is configured |
| `REPORT_PROVIDER_TOKEN` | Report worker provider auth | No | Only when `workers` profile/provider is enabled | Must differ from `AGENT_SERVICE_TOKEN` |
| `RESEND_API_KEY` | Email via Resend | No | Optional | Register only if Resend chosen |
| `SMTP_PASS` / `SMTP_USER` | SMTP auth | No | Optional | Register if authenticated SMTP chosen |
| `FIREBASE_PRIVATE_KEY` | Firebase Admin alternate credential mode | No | Optional | Prefer mounted service-account file |
| `AUDIT_HASH_SALT` | Stable RAG audit hash salt | No | Optional | Register if audit retention required |

**CI-consumed Secrets missing: NONE.** All 3 mandatory live-provider CI secrets (`QDRANT_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`) + optional `GEMINI_API_KEY` are registered. **Genuinely missing deployment secret:** `RAG_API_KEY` is not yet registered in GitHub Secrets (flagged as `WARN` by `github-config-validation`).

---

## 2. GitHub Variables — verified registration status

Registered (25 names, confirmed via `gh variable list`):

| Variable | Registered value / classification | Consumed by CI job(s) | Assessment |
|---|---|---|---|
| `FRONTEND_HOST_PORT` | `3000` | `github-config-validation`, `docker-integration` | Valid port |
| `BACKEND_HOST_PORT` | `5000` | `github-config-validation`, `docker-integration` | Valid port |
| `OCR_HOST_PORT` | `8001` | `github-config-validation`, `docker-integration` | Valid port |
| `RAG_HOST_PORT` | `8000` | `github-config-validation`, `docker-integration` | Valid port |
| `SCHEDULER_HOST_PORT` | `8002` | `github-config-validation`, `docker-integration` | Valid port |
| `AGENT_ONE_HOST_PORT` | `8003` | `github-config-validation`, `docker-integration` | Valid port |
| `POSTGRES_USER` | `medora` | `github-config-validation`, `database`, `docker-integration`, `e2e-patient`, `e2e-doctor` | Valid |
| `POSTGRES_DB` | `medora` | `github-config-validation`, `database`, `docker-integration`, `e2e-patient`, `e2e-doctor` | Valid |
| `APP_DB_NAME` | `medora_migrated` | `github-config-validation`, `docker-integration` | Exercises init script in ephemeral `medora-ci` container; DB/E2E jobs stay on `medora_test_*` |
| `OCR_ENGINE` | `tesseract` | `github-config-validation`, `docker-integration` | Valid |
| `TESSERACT_LANGS` | `ara+eng` | `github-config-validation`, `docker-integration` | Matches apt install in `ocr` job |
| `OCR_PATIENT_ENGINE` | `tesseract` | `github-config-validation`, `docker-integration` | Valid |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | `github-config-validation`, `docker-integration`, `live-provider-verification` | Preserved |
| `GEMINI_FALLBACK_MODEL` | **`GEMINI_FALLBACK_MODEL`** (literal, misconfigured) | `github-config-validation`, `docker-integration`, `live-provider-verification` | **Misconfigured in GitHub Variables**; should be `gemini-2.5-flash`. Flagged as `WARN` in CI |
| `QDRANT_URL` | Registered Qdrant Cloud HTTPS URL | `github-config-validation`, `live-provider-verification` (read-only) | Intentionally NOT passed to `rag` or `docker-integration` (isolated local Qdrant URL) |
| `COLLECTION_NAME` | `careos_medical_records` | `github-config-validation`, `live-provider-verification` (read-only) | Intentionally NOT passed to `rag` or `docker-integration` (`careos_ci_test` / `careos_pytest_test`) |
| `DENSE_MODEL` | `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` | `github-config-validation`, `docker-integration` | Valid |
| `SPARSE_MODEL` | `Qdrant/bm25` | `github-config-validation`, `docker-integration` | Valid |
| `LLM_PROVIDER` | `openrouter` | `github-config-validation`, `rag`, `docker-integration`, `live-provider-verification` | Valid |
| `OPENROUTER_BASE_URL` | `https://openrouter.ai/api/v1` | `github-config-validation`, `docker-integration`, `live-provider-verification` | Valid |
| `OPENROUTER_MODEL` | `google/gemma-4-31b-it:free` | `github-config-validation`, `docker-integration`, `live-provider-verification` | Valid |
| `DB_URL` | `sqlite:///./careos_manifest.db` | `github-config-validation` (validated as standalone-only) | Compose hardcodes `/app/data/rag_manifest.db`; intentionally not injected into Compose |
| `APT_MIRROR` | `mirrors.edge.kernel.org` | `github-config-validation`, `docker-integration` | Optional OCR build mirror |
| `SCHEDULER_ENABLED` | `true` | `github-config-validation`, `docker-integration` | E2E jobs keep `false` because scheduler service is not launched there |
| `SCHEDULER_ALLOW_REAL_PATIENTS` | `false` | `github-config-validation` (safety gate), `docker-integration` | Must remain `false`; CI fails if changed to `true` |

### 2.1 Variables confirmed missing (not in `gh variable list`)

| Variable | Required for CI? | Required for deployment? | Purpose / recommended value |
|---|---|---|---|
| `APP_URL` | No | Optional (Compose default `http://localhost:3000`) | Browser origin; set to deployed HTTPS URL |
| `POSTGRES_HOST_PORT` | No | Optional | Leave unset to keep Postgres unpublished |
| `OCR_APP_ENV`, `OCR_MAX_*`, `OCR_RATE_LIMIT_PER_MINUTE`, `OCR_TIMEOUT_MS` | No | No (Compose defaults used) | Optional tuning |
| `RAG_REQUEST_TIMEOUT_MS`, `RAG_ALLOW_SYNTHETIC_REPORTS` | No | No (defaults 60000/0) | Optional tuning |
| `SCHEDULER_PROVIDER_TIMEOUT_SECONDS`, `SCHEDULER_MAX_BATCH`, `SCHEDULER_MAX_SLOTS`, `SCHEDULER_REQUEST_TIMEOUT_MS`, `SCHEDULER_LOG_LEVEL` | No | No (Compose defaults 45/25/200/60000/INFO) | Optional tuning |
| `AGENT_ONE_APP_ENV`, `AGENT_ONE_DEBUG`, `STT_PROVIDER`, `LLM_BASE_URL`, `LLM_MODEL` | No | Optional (Compose defaults used) | Register if overriding defaults via GitHub config |
| `REMOTE_STT_URL` | No | **Required for live transcription** (`STT_PROVIDER=remote_gpu`) | Obtain approved HTTPS endpoint; empty means transcription disabled |
| `AGENT_DISPATCH_ENABLED` | No | Optional (default `false`) | Set `true` only with report worker configured |
| `REPORT_PROVIDER_URL`, `REPORT_PROVIDER`, `REPORT_MODEL`, `REPORT_MODEL_VERSION`, `REPORT_PROMPT_VERSION` | No | **Required only if report worker enabled** | Provider-specific values; do not invent |
| `NEXT_PUBLIC_FIREBASE_*` (6 variables) | No | Optional (empty disables Firebase client auth) | Public browser config build args |
| `MAIL_PROVIDER`, `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT` | No | Optional | Email features disabled in Docker unless configured |

---

## 3. Live provider verification policy (`live-provider-verification`)

| Provider | Secrets & Vars used | Operation | Policy |
|---|---|---|---|
| **Qdrant Cloud** | `QDRANT_API_KEY`, `QDRANT_URL`, `COLLECTION_NAME` | `GET /collections` and `GET /collections/{COLLECTION_NAME}` (read-only, zero mutations) | **Mandatory** — cluster reachability/auth failure (`401`/`403`/network) fails CI |
| **Groq API** | `GROQ_API_KEY` | `GET /models` + 1 bounded `POST /chat/completions` (`max_tokens: 16`, `"Reply with the single word OK."`) | **Mandatory auth/connectivity** — `401`/`403`/network/4xx fails CI; transient `429`/`5xx` after valid `/models` reports `WARN` |
| **OpenRouter API** | `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL`, `OPENROUTER_MODEL` | `GET /auth/key` + 1 bounded `POST /chat/completions` (`max_tokens: 16`, synthetic prompt) | **Mandatory auth** (`401`/`403` or invalid model `400`/`404` fails); free-tier `:free` rate-limit/upstream `429`/`502`/`503`/`504` reports `WARN` |
| **Gemini API** | `GEMINI_API_KEY`, `GEMINI_FALLBACK_MODEL` | `GET /v1beta/models` + 1 bounded `POST /v1beta/openai/chat/completions` | **Optional fallback** when `LLM_PROVIDER=openrouter` (reports `PASS` or `WARN` honestly; mandatory only if `LLM_PROVIDER=gemini`) |

---

## 4. CI-only isolated configuration (never replaced by production targets)

| Setting | Value class | Where generated | Purpose |
|---|---|---|---|
| `POSTGRES_PASSWORD` | synthetic `ci-test-password` | workflow service container / `.env.ci` | Isolated ephemeral Postgres |
| `MEDORA_TEST_DB_NAME` | `medora_test_ci` / `medora_test_e2e` | `database` / `e2e-*` jobs | Satisfies `Backend/config/testTarget.js` guard |
| `OCR_SERVICE_API_KEY`, `RAG_API_KEY`, `SCHEDULER_API_KEY`, `AGENT_SERVICE_TOKEN` | synthetic `ci-test-*` | `.env.ci` / `e2e-*` env | Isolated local service auth (never leaked in failure artifacts) |
| `QDRANT_URL` / `COLLECTION_NAME` in `rag` & `docker-integration` | `http://127.0.0.1:6333` / `http://qdrant:6333` and `careos_ci_test` / `careos_pytest_test` | workflow / `write-compose-env.mjs` / `conftest` | Protects real Qdrant Cloud collection from test writes |
| `E2E_*` synthetic users & synthetic admin | fixed synthetic emails/passwords | seed scripts / `database` job | Isolated browser & admin tests |

---

## 5. Alias mapping (verified against Compose/source)

| GitHub/local configuration | Service-internal variable | Mapping location |
|---|---|---|
| `POSTGRES_PASSWORD` | Backend `DB_PASSWORD` | `compose.yaml` |
| `OCR_SERVICE_API_KEY` | OCR `CAREOS_API_KEY` | `compose.yaml` |
| `GROQ_API_KEY` | Agent One `LLM_API_KEY` | `compose.yaml` |
| `APP_DB_NAME` | Backend/migrate/worker `DB_NAME` | `compose.yaml` |
| `GEMINI_FALLBACK_MODEL` | RAG `gemini_model` field (env alias) | `compose.yaml` / `midecalRag/app/config.py` |
| `DB_URL` (Compose hardcoded) | RAG `DB_URL=sqlite:////app/data/rag_manifest.db` | `compose.yaml` |
| `BACKEND_INTERNAL_URL` | Next rewrite destination (build-time) | `Dockerfile.frontend` / `next.config.mjs` |

Do not create duplicate GitHub Secrets for aliases.
