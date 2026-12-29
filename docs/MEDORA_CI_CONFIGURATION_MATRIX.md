# Medora — CI Configuration Matrix (DEVOPS-02)

**Date:** 25 December 2026  
**Verification method:** `gh secret list` / `gh variable list` against `omar-hossam0/med` (names/timestamps/variable values only; secret values were never read or printed). Repository is public; primary branch `main` (direct-push workflow).  
**Centralized configuration policy:** `.github/workflows/ci.yml` runs exclusively on `push` to `main`, consumes registered `${{ vars.* }}` for applicable non-secret settings (avoiding duplicated hardcoded defaults), validates secret registration presence via `${{ secrets.* != '' }}` in `github-config-validation`, and injects only the 4 external provider secrets strictly into the trusted `live-provider-verification` job. Deterministic DB, RAG, E2E, and Compose smoke jobs remain isolated on synthetic credentials and local/ephemeral endpoints.

> **Current status:** This matrix includes the Firebase environment-file exception and the local full-history secret-scan result. CI remains incomplete; see [MEDORA_CI_FINAL_COMPLETION_REPORT.md](./MEDORA_CI_FINAL_COMPLETION_REPORT.md) and [MEDORA_CI_FINAL_TEST_REPORT.md](./MEDORA_CI_FINAL_TEST_REPORT.md). Earlier green runs are not evidence for the current uncommitted changes.

---

## 1. GitHub Secrets — verified registration status

| Secret name | Registered? | Consumer / purpose | Consumed in CI? | Required for deployment? | Notes |
|---|---|---|---|---|---|
| `POSTGRES_PASSWORD` | **Confirmed** | Docker PostgreSQL / Backend / migrate / worker | Presence check only (`github-config-validation`) | Yes (Compose stack) | DB/E2E/Compose CI jobs use ephemeral isolated `ci-test-password` |
| `OCR_SERVICE_API_KEY` | **Confirmed** | Backend ↔ OCR shared key | Presence check only (`github-config-validation`) | Yes | Maps to OCR `CAREOS_API_KEY`; Compose/E2E CI use synthetic key |
| `RAG_API_KEY` | **Missing in GitHub Secrets** (verified absent in `gh secret list`) | Backend ↔ RAG ↔ Agent One | Presence check (`WARN` in `github-config-validation`) | Yes | Genuinely missing in GitHub Secrets; CI uses isolated synthetic key. Local `.env.docker` value was weak (18 chars); register a strong rotated value before deployment |
| `SCHEDULER_API_KEY` | **Confirmed** | Backend ↔ Scheduler | Presence check only (`github-config-validation`) | Yes | Must differ from `GROQ_API_KEY`; a historical example-file finding requires owner review and rotation unless proven to be a placeholder |
| `AGENT_SERVICE_TOKEN` | **Confirmed** | `/api/internal/agents/*`, report worker | Presence check only (`github-config-validation`) | Yes (if report dispatch enabled) | Must be ≥16 chars, not placeholder |
| `QDRANT_API_KEY` | **Confirmed** | RAG → Qdrant Cloud | Yes (`live-provider-verification` read-only + presence check) | Yes | Never injected into `rag` or `docker-integration` (preserves zero-mutation isolation) |
| `OPENROUTER_API_KEY` | **Confirmed** | RAG → OpenRouter | Yes (`live-provider-verification` + presence check) | Yes (current RAG primary) | Bounded synthetic prompt only |
| `GEMINI_API_KEY` | **Confirmed** | RAG fallback / OCR optional Gemini | Yes (`live-provider-verification` optional + presence check) | Optional | Docker RAG primary is `openrouter` |
| `GROQ_API_KEY` | **Confirmed** | Scheduler + Agent One LLM | Yes (`live-provider-verification` + presence check) | Yes | Maps to Agent One `LLM_API_KEY`; the same Groq-format credential was found in historical `.env` and `.env.scheduler.example`; rotate/revoke before deployment. The latest live check using the GitHub secret returned 401; its value was not read and may not be the historical credential. |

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
| `MAIL_PROVIDER`, `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT` | No | Optional | Email features disabled in Docker unless configured |

### 2.2 Firebase public configuration — explicit environment-file exception

These six public Firebase Web SDK values are intentionally **not** registered in GitHub Variables or Secrets. Their current local sources are `.env.local` for Next.js development and `.env.docker` for Compose development. Both files contain all six non-empty entries; their values are private local configuration and are not reproduced here. The committed `.env.example` and `.env.docker.example` contain the same names with empty values.

| Environment | Loading mechanism | Firebase values | Result |
|---|---|---|---|
| Local Next.js development | Next.js auto-loads `.env.local` | Present locally | Google sign-in can initialize when the configuration is complete |
| Local Docker Compose | `docker compose --env-file .env.docker ...` (as documented in `compose.yaml`) | Present locally and interpolated into frontend build args | Firebase configuration is preserved for local Docker builds |
| GitHub-hosted CI | Cannot access developer-local, untracked environment files; the six `${{ vars.NEXT_PUBLIC_FIREBASE_* }}` references were removed | Empty in generated `.env.ci`; Dockerfile args default to empty | Frontend build and isolated tests run without live Firebase; Google sign-in is not configured in CI |

`src/lib/firebase/client.ts` reads the six values from `process.env`; it does not hardcode Firebase configuration. `isFirebaseConfigured()` guards Firebase initialization. `Dockerfile.frontend` has empty defaults for the six build arguments, and Compose passes empty defaults when no local env-file is provided. If a future hosted deployment requires Firebase, obtain approval for a delivery mechanism before changing this policy. `FIREBASE_PRIVATE_KEY` is a separate optional server credential and is not included in this six-variable exception.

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

---

## 6. Current historical secret-scan findings

The local Gitleaks v8.30.1 full-history scan examined 101 commits and returned **129 findings** (124 `generic-api-key`, 5 `aws-access-token`). Only redacted metadata was used for this review; no credential values are included in this document.

- Two historical `.env` findings are the same Groq-format credential, also present in `.env.scheduler.example`. Treat it as exposed and revoke/rotate it with Groq, then update the authorized GitHub secret and local configuration. The latest provider check using the GitHub secret returned HTTP 401; its value was not read, so it may not be the historical credential and does not prove revocation.
- One `SCHEDULER_API_KEY` finding exists in the historical example file. Treat it as exposed and rotate it before deployment unless the repository owner independently verifies that the historical value was only a placeholder.
- The other 125 findings are in the historical `.tmp-cdp-patients` browser-profile tree (including five AWS access-key-like matches). The tree is absent from the current index and is excluded by `.gitignore`, but deletion from the current tree did not remove it from Git history. Classify any genuine cloud keys and revoke them; invalidate any potentially captured browser sessions. These matches are not asserted to be valid credentials.

Do not add broad path allowlists. Keep the full-history scan failing until findings are classified and credentials are remediated; only then add narrowly scoped, owner-reviewed fingerprint exceptions for confirmed harmless matches or already-rotated findings.

## 7. Verification status

- The current working tree changes are uncommitted and have not been verified by a GitHub Actions run.
- Latest run: [51842194182](https://github.com/omar-hossam0/med/actions/runs/51842194182), SHA `a869b214c0844063b85f56ac506822e42d34f5e9`; overall cancelled and `ci-summary` failed. Actual provider results: Qdrant PASS (read-only), Groq FAIL (HTTP 401), OpenRouter auth HTTP 200 then completion WARN (HTTP 429), optional Gemini WARN (model-list and completion HTTP 200; fallback variable misconfigured, so the check used `gemini-2.5-flash`).
- The same run completed migration, synthetic Admin bootstrap, and DBML validation; database integration tests were cancelled. E2E and Docker integration were cancelled before builds/tests. The security job's old workflow scanned the tracked tree and ran the filesystem Trivy report; it did not run the newly added full-history scan or image scans.
- Last successful run: [51839253582](https://github.com/omar-hossam0/med/actions/runs/51839253582), SHA `25ecc16478120c977411cc5e067554bc23aceb1a`. Historical only; it does not validate current uncommitted workflow changes.
- Local Docker is unavailable, so current Compose runtime, ephemeral DB integration, E2E, and image scans were not verified locally. `test:persistent-scheduling` remains excluded pending a clean-database run.

## 8. Database target mapping

| Workflow operations | Target database | Isolation proof |
|---|---|---|
| `database`: `db:migrate`, `bootstrap:admin`, `db:validate`, `test:db`, documents, reception, report-release | `medora_test_ci` | PostgreSQL service starts with that database. `MEDORA_RUN_DB_TESTS=1` and `MEDORA_TEST_DB_NAME=medora_test_ci` make the shared pool override `DB_NAME` and verify `current_database()`/`public` on every new connection. Migrations and Admin bootstrap use that pool. |
| `e2e-patient`, `e2e-doctor`: migration and seed steps | `medora_test_e2e` | Service database and guarded `MEDORA_TEST_DB_NAME` both use this disposable name. The app process also sets `DB_NAME=medora_test_e2e`. |
| `docker-integration`: Compose migrate/backend services | `medora_test_ci_app` | CI `.env.ci` sets `POSTGRES_DB=medora_test_ci` and `APP_DB_NAME=medora_test_ci_app`; the PostgreSQL init script creates the app DB. Compose cleanup removes only project `medora-ci` and its disposable volume. |

`test:persistent-scheduling` blocker root cause: the test awaited a `startedProvider` promise without a timeout. `createRun()` returns a completed empty run without calling the scheduler when `fetchEligible()` returns no rows, leaving that promise unresolved. The wait now times out after 10 seconds and teardown releases the mock. Why the clean-database run yielded zero eligible requests was not captured and remains unverified until the test runs against a disposable PostgreSQL instance.

## 9. Trivy image baseline

There is **no approved per-image vulnerability baseline or measured result yet**. The six current image steps scan `HIGH,CRITICAL`, set `ignore-unfixed: true`, and use `exit-code: "0"` so known pre-existing image findings do not unexpectedly block CI before owners review an initial report and approve a threshold. The latest hosted run predates these steps and its Docker job was cancelled before image builds; the local machine has no Docker daemon. The separate filesystem Trivy report and npm/pip dependency baseline are not image baselines. After the first complete image scan, record per-image results, agree on accepted exceptions and a failing threshold, then change the policy with owner approval.
