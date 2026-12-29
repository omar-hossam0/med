# Medora — Continuous Integration Implementation Report (DEVOPS-02)

> **Historical implementation snapshot:** This document predates the current full-history Gitleaks findings and Firebase environment-file exception. Do not treat it as verification of the current uncommitted changes; see [MEDORA_CI_FINAL_COMPLETION_REPORT.md](./MEDORA_CI_FINAL_COMPLETION_REPORT.md) and [MEDORA_CI_CONFIGURATION_MATRIX.md](./MEDORA_CI_CONFIGURATION_MATRIX.md).

**Date:** 25 December 2026  
**Scope:** GitHub Actions Continuous Integration only (no GHCR publishing, no CD, no cloud provisioning).  
**Repository:** `omar-hossam0/med` (public), primary branch `main`.  
**Git Strategy:** Direct pushes to `main` by the two-developer Medora team (no pull-request workflow, no `develop` branch, no GitFlow).  
**Workflow:** `.github/workflows/ci.yml` (unified automatic pipeline).

---

## 1. Executive summary

A single unified GitHub Actions workflow (`CI`) in `.github/workflows/ci.yml` automatically validates the Medora platform on every push to `main`:

- **Repository & workflow hygiene (`config-validation`):** `check-repo-hygiene.mjs` (including enforcing `main`-only push triggers), `actionlint` v1.7.12, Docker Compose validation across 4 configurations, and `sh -n` on `database/docker/00-create-app-db.sh`.
- **Centralized GitHub config validation (`github-config-validation`):** `scripts/ci/validate-github-config.mjs` validates presence of all registered GitHub Secrets (boolean `!= ''` flags only; raw secrets are never passed or printed) and validates all 25 registered GitHub Variables (`vars.*`), enforces `SCHEDULER_ALLOW_REAL_PATIENTS == "false"`, and reports genuinely missing optional settings and the misconfigured `GEMINI_FALLBACK_MODEL` value.
- **Frontend validation (`frontend`):** `tsc --noEmit`, ESLint, standalone production build (`NEXT_OUTPUT=standalone`), `.next/standalone/server.js` verification, and report-adapter contract tests.
- **Backend offline validation (`backend-offline`):** `test:offline` and additional offline contract suites (`aiScheduling`, `ragDocumentLifecycle`, `avatar`, `documentOcrConsent`).
- **PostgreSQL 18 migration & integration (`database`):** uses `vars.POSTGRES_USER` and `vars.POSTGRES_DB` against an isolated `postgres:18-alpine` service (`medora_test_ci`), runs migrations, synthetic admin bootstrap, DBML validation, `test:db`, `test:documents`, `test:reception`, and `test:report-release`.
- **AI unit/contract suites (`ocr`, `rag`, `scheduler`, `agent-one`):** Tesseract `ara`+`eng` OCR suite, RAG pytest (isolated local collection/temp manifest, `LLM_PROVIDER: ${{ vars.LLM_PROVIDER }}`), Scheduler pytest (mocked Groq), and Agent One pytest (fake STT/RAG).
- **Docker build & Compose integration (`docker-integration`):** Buildx builds all 6 images with GHA cache, generates `.env.ci` via `scripts/ci/write-compose-env.mjs` from registered `vars.*` plus isolated CI credentials and local Qdrant (`http://qdrant:6333`, `careos_ci_test`), starts `medora-ci`, runs `compose-smoke.mjs`, uploads redacted diagnostics only on failure, and always cleans up `medora-ci`.
- **Playwright E2E (`e2e-patient`, `e2e-doctor`):** isolated `medora_test_e2e` databases, synthetic seeds, Next.js + Express startup, patient and doctor Chromium suites (backend restarted between doctor suites to reset in-memory rate limiters), sanitized failure artifacts (`.auth` excluded).
- **Security checks (`security`):** `pip-audit` + `npm audit` baseline gate (`audit-dependencies.mjs`), `gitleaks` v8.30.1 tracked-tree scan, and Trivy report-only filesystem scan.
- **Authorized live provider verification (`live-provider-verification`):** runs in parallel on `main` pushes, receives only the 4 external provider secrets (`QDRANT_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`), and performs bounded, synthetic, read-only / non-destructive checks via `scripts/ci/verify-live-providers.mjs`.
- **Aggregate gate (`ci-summary`):** `if: always()`, waits for all 14 mandatory jobs, writes a Markdown table to `$GITHUB_STEP_SUMMARY`, and fails if any mandatory job did not finish with `success`.

---

## 2. Trigger, concurrency, and permissions

```yaml
on:
  push:
    branches:
      - main

permissions:
  contents: read

concurrency:
  group: ci-${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
```

Removed triggers (enforced by `scripts/ci/check-repo-hygiene.mjs`):
- `pull_request`
- `pull_request_target`
- `workflow_dispatch`
- `develop` and feature-branch triggers
- Scheduled (`schedule`) and tag triggers

---

## 3. CI job graph

```
config-validation ───────────┐
github-config-validation ────┤
live-provider-verification ──┤
frontend ────────────────────┤
backend-offline ─────────────┤
database ────────────────────┼──▶ ci-summary (required aggregate gate)
ocr ─────────────────────────┤
rag ─────────────────────────┤
scheduler ───────────────────┤
agent-one ───────────────────┤
docker-integration ──────────┤
e2e-patient ─────────────────┤
e2e-doctor ──────────────────┤
security ────────────────────┘
```

---

## 4. Security model and direct-push trade-offs

1. **Least-privilege `GITHUB_TOKEN`:** `permissions: contents: read` (no write scopes, no package registry publishing, no deployments).
2. **Scoped secret injection:**
   - Global `env:` contains zero secrets.
   - `github-config-validation` receives only boolean presence flags (`${{ secrets.NAME != '' }}`).
   - `live-provider-verification` receives only the 4 external provider secrets (`QDRANT_API_KEY`, `OPENROUTER_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`).
   - Internal/database operational secrets (`POSTGRES_PASSWORD`, `OCR_SERVICE_API_KEY`, `RAG_API_KEY`, `SCHEDULER_API_KEY`, `AGENT_SERVICE_TOKEN`) are not injected into any CI job; Compose/DB/E2E jobs run with synthetic `ci-test-*` credentials so failure logs and test environments never touch real operational secrets.
3. **Production data isolation:**
   - Qdrant Cloud is checked read-only (`GET /collections` and `GET /collections/{COLLECTION_NAME}`). `rag` and `docker-integration` point strictly to local `127.0.0.1:6333` / `qdrant:6333` and synthetic collections.
   - Database and E2E jobs run strictly against ephemeral `postgres:18-alpine` service containers (`medora_test_ci` / `medora_test_e2e`).
   - `SCHEDULER_ALLOW_REAL_PATIENTS=false` is enforced by `validate-github-config.mjs`.
4. **Security implications of direct pushes to `main` with secret-consuming workflows:**
   - Because `ci.yml` executes automatically on `push` to `main` and `live-provider-verification` reads repository secrets, any collaborator with `push` (`write`) access to `main` can modify `.github/workflows/ci.yml` or `scripts/ci/verify-live-providers.mjs` and access the 4 external provider secrets during a push-triggered run.
   - Existing repository permissions were preserved untouched (per policy, no GitHub permission or branch protection changes were made): `gh api repos/omar-hossam0/med/collaborators` currently lists 1 admin (`omar-hossam0`) and 5 `write` collaborators (`Mohammed-sallal`, `ahmed-walid28`, `AlaaEldeen0110`, `abdelrahmannaggar2005-debug`, `ahmedlotfui32-star`).
   - **Operational recommendation:** Ensure `write` access to `omar-hossam0/med` is restricted strictly to the active authorized Medora developers, rotate credentials immediately if a collaborator leaves, and when CD/deployment secrets are added later, place deployment secrets in a protected GitHub Environment rather than repository-wide secrets.

---

## 5. Files added / modified for CI

### CI workflow & scripts
- `.github/workflows/ci.yml` — unified `main`-only push CI workflow (15 jobs).
- `scripts/ci/validate-github-config.mjs` — GitHub Secrets presence + Variables validation.
- `scripts/ci/verify-live-providers.mjs` — bounded, synthetic, non-destructive live checks (Qdrant read-only, Groq, OpenRouter, Gemini).
- `scripts/ci/write-compose-env.mjs` — builds isolated `.env.ci` from registered `vars.*` + synthetic CI credentials.
- `scripts/ci/compose-smoke.mjs` — reads host ports dynamically from `.env.ci` and checks health/auth/DNS.
- `scripts/ci/ci-summary.mjs` — aggregate gate + `$GITHUB_STEP_SUMMARY` table.
- `scripts/ci/check-repo-hygiene.mjs` — verifies required files, forbidden tracked files, and `main`-only trigger hygiene.
- `scripts/ci/audit-dependencies.mjs` — npm + pip-audit baseline gate.
- `.github/security/dependency-baseline.json`, `.gitleaks.toml`, `compose.ci.yaml`, `next-env.d.ts`.

### CI documentation
- `docs/MEDORA_CI_CONFIGURATION_MATRIX.md`
- `docs/MEDORA_CI_IMPLEMENTATION_REPORT.md`
- `docs/MEDORA_CI_TEST_REPORT.md`
- `docs/MEDORA_CI_USAGE_GUIDE.md`

---

## 6. Known limitations

1. **`test:persistent-scheduling` excluded from mandatory CI:** hangs on a clean database in GitHub Actions; script remains in `Backend/package.json` for local investigation.
2. **`GEMINI_FALLBACK_MODEL` GitHub Variable misconfigured:** currently registered as literal `"GEMINI_FALLBACK_MODEL"` instead of `"gemini-2.5-flash"`; flagged as `WARN` by `github-config-validation` and `live-provider-verification`.
3. **Optional deployment features unconfigured:** `REMOTE_STT_URL`, `REPORT_PROVIDER_*`, outbound email (`RESEND_API_KEY` / `SMTP_*`), and `NEXT_PUBLIC_FIREBASE_*` are absent in GitHub configuration and reported as missing optional settings.
4. **Trivy is report-only** (`exit-code: 0`) due to existing baseline advisories; `audit-dependencies.mjs` fails CI on any new high/critical npm advisory or any new pip finding.
5. **GHCR & CD are deferred:** no images are pushed and no deployment runs from this workflow.
