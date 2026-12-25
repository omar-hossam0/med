# Medora — CI Usage Guide (DEVOPS-02)

**Date:** 25 December 2026  
**Workflow:** `.github/workflows/ci.yml` (name: `CI`)  
**Repository:** `omar-hossam0/med`  
**Primary branch:** `main` (simplified direct-push workflow for the 2-developer team)

---

## 1. How CI starts

The unified `CI` workflow runs automatically **only on pushes to `main`**:

```yaml
on:
  push:
    branches:
      - main
```

- Pushes to other branches do **not** trigger CI.
- Pull requests do **not** trigger CI.
- Manual `workflow_dispatch` is **not** configured or required.
- Pushing a new commit to `main` automatically cancels any superseded in-progress run (`concurrency.cancel-in-progress: true`).

---

## 2. Standard developer workflow (direct push to `main`)

No feature branches, `develop` branches, or pull requests are required:

```bash
git pull --ff-only origin main
# make and verify changes locally
git add .
git commit -m "Update Medora"
git push origin main
```

After `git push origin main`, GitHub Actions automatically starts all 14 validation/test/live-verification jobs and the final `ci-summary` gate.

### Optional fast local checks before pushing

```bash
node scripts/ci/check-repo-hygiene.mjs
npx tsc --noEmit
npm run lint
NEXT_OUTPUT=standalone BACKEND_INTERNAL_URL=http://backend:5000 npm run build
node --test scripts/report-adapters.test.cjs

npm --prefix Backend run test:offline
(cd Backend && node --test tests/aiScheduling.test.js tests/ragDocumentLifecycle.test.js tests/avatar.test.js tests/documentOcrConsent.test.js)

# Python services (in each service environment)
(cd Medora-ocr-service && python -m pytest -q)
(cd midecalRag && python -m pytest tests -q)
python -m pytest scheduler_tests -q
(cd STT_and_Agent1/stt_pipeline && python -m pytest -q)

# Security baseline gate (requires pip-audit)
node scripts/ci/audit-dependencies.mjs
```

For database tests locally, always use a **disposable** PostgreSQL test database (never `medora_v1` or `medora_migrated`):

```bash
export DB_HOST=127.0.0.1 DB_PORT=5432 DB_USER=medora DB_PASSWORD=... DB_NAME=medora
export MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test_ci
npm --prefix Backend run db:migrate
ADMIN_NAME="CI Administrator" ADMIN_EMAIL="ci.admin@medora.test" ADMIN_PASSWORD="ci-test-AdminPass123" \
  npm --prefix Backend run bootstrap:admin
npm --prefix Backend run db:validate
npm --prefix Backend run test:db
npm --prefix Backend run test:documents
npm --prefix Backend run test:reception
npm --prefix Backend run test:report-release
```

---

## 3. Inspecting GitHub Actions runs

### Web UI

Repository → **Actions** → **CI** → select the latest `main` push run → inspect the job graph, `$GITHUB_STEP_SUMMARY` tables, and logs.

### GitHub CLI

```bash
gh run list --repo omar-hossam0/med --branch main --limit 10
gh run view <RUN_ID> --repo omar-hossam0/med
gh run view <RUN_ID> --repo omar-hossam0/med --log-failed
gh run watch <RUN_ID> --repo omar-hossam0/med --exit-status
```

---

## 4. Understanding CI jobs and failures

| Job | Purpose | Common failure causes |
|---|---|---|
| `config-validation` | Hygiene, `actionlint`, Compose configs, init script | Tracked `.env`/`.auth`, forbidden triggers (`pull_request`/`workflow_dispatch`/`develop`), YAML/shell syntax error |
| `github-config-validation` | Validates Secret presence (`!= ''`) and `vars.*` | Missing required GitHub Secret/Variable, invalid port/URL, `SCHEDULER_ALLOW_REAL_PATIENTS != false` |
| `frontend` | `tsc`, lint, standalone build, report adapters | TypeScript error, build error, missing Backend deps for adapter tests |
| `backend-offline` | Backend unit + contract tests | Unit/contract regression |
| `database` | Postgres 18 migrate, admin bootstrap, DBML check, DB suites | Migration/checksum drift, DBML mismatch, DB integration regression |
| `ocr` | Tesseract `ara+eng` + OCR pytest | Missing `ara`/`eng` traineddata, OCR regression |
| `rag` | RAG pytest (isolated collection + temp manifest) | RAG regression |
| `scheduler` | Scheduler pytest (mocked Groq) | Scheduler contract regression |
| `agent-one` | Agent One pytest (fake STT/RAG) | Agent One contract regression |
| `docker-integration` | Builds 6 images, writes `.env.ci` from `vars.*`, runs Compose smoke checks | Dockerfile/context error, service health/auth/DNS failure (redacted artifact `compose-diagnostics` on failure) |
| `e2e-patient` | Playwright patient suite against isolated `medora_test_e2e` | Patient UX regression (artifact `e2e-patient-failure` on failure, `.auth` excluded) |
| `e2e-doctor` | Playwright doctor workspace + final UX suites | Doctor UX regression (artifact `e2e-doctor-failure` on failure) |
| `security` | `audit-dependencies.mjs`, `gitleaks`, Trivy report | New high/critical npm advisory, new pip finding, leaked credential |
| `live-provider-verification` | Bounded read-only Qdrant + synthetic Groq/OpenRouter/Gemini checks | Invalid/revoked Qdrant/Groq/OpenRouter key or unreachable mandatory provider |
| `ci-summary` | Aggregate gate over all 14 mandatory jobs | Any mandatory job failed, cancelled, or skipped |

---

## 5. Repository permissions & security posture

- Both authorized developers push directly to `main` without pull-request approval gates or branch protection rules requiring PRs.
- Because `ci.yml` runs on pushes to `main` and `live-provider-verification` accesses the 4 external provider secrets (`QDRANT_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`), anyone with repository `write` permission can modify workflow files and consume those secrets.
- Keep `write` access restricted only to the authorized team developers, never print secrets in workflow steps, and keep internal/DB operational secrets out of CI jobs (they remain presence-checked only via `${{ secrets.* != '' }}`).
- Future GHCR publishing and Continuous Deployment will be added separately only after CI on `main` is fully verified and deployment Environments are configured.
