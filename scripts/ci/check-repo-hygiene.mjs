#!/usr/bin/env node
/**
 * Repository hygiene checks that do not need Docker or a database.
 * Runs in CI before the test matrix and locally for fast feedback.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const failures = [];
const notes = [];

function exists(rel) {
  return fs.existsSync(path.join(ROOT, rel));
}

function checkFile(rel) {
  if (!exists(rel)) failures.push(`Missing required file: ${rel}`);
}

function trackedFiles() {
  return execFileSync("git", ["ls-files"], { cwd: ROOT, encoding: "utf8" })
    .split(/\r?\n/)
    .filter(Boolean);
}

const REQUIRED_FILES = [
  "package.json",
  "package-lock.json",
  "Backend/package.json",
  "Backend/package-lock.json",
  "next.config.mjs",
  "tsconfig.json",
  ".eslintrc.json",
  "compose.yaml",
  "docker-compose.dev.yml",
  ".env.docker.example",
  "Dockerfile.frontend",
  "Backend/Dockerfile",
  "Dockerfile.scheduler",
  "Medora-ocr-service/Dockerfile",
  "midecalRag/Dockerfile",
  "STT_and_Agent1/Dockerfile",
  "database/migrations",
  "Backend/scripts/migrate.js",
  "Backend/scripts/validate-dbml.js",
  "Medora-ocr-service/tests/test_contract.py",
  "midecalRag/tests/conftest.py",
  "scheduler_tests/test_scheduler.py",
  "STT_and_Agent1/stt_pipeline/tests/test_contracts.py",
  "e2e/auth.setup.ts",
  "e2e/doctor/auth.setup.ts",
  "playwright.config.ts",
  "playwright.doctor.config.ts",
  "scripts/ci/audit-dependencies.mjs",
  "scripts/ci/validate-github-config.mjs",
  "scripts/ci/verify-live-providers.mjs",
  "scripts/ci/write-compose-env.mjs",
  ".gitleaks.toml",
  ".github/security/dependency-baseline.json",
];

for (const file of REQUIRED_FILES) checkFile(file);

const rootPkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
for (const script of ["lint", "build"]) {
  if (!rootPkg.scripts?.[script]) failures.push(`Root package.json is missing script: ${script}`);
}
const backendPkg = JSON.parse(fs.readFileSync(path.join(ROOT, "Backend/package.json"), "utf8"));
for (const script of ["test:offline", "db:migrate", "db:validate", "test:db", "test:documents", "test:reception"]) {
  if (!backendPkg.scripts?.[script]) failures.push(`Backend package.json is missing script: ${script}`);
}

const files = trackedFiles();
const forbidden = [
  { re: /(^|\/)\.env$/, label: "real .env file" },
  { re: /(^|\/)\.env\.(local|docker)$/, label: "local/docker .env file" },
  { re: /(^|\/)\.env\.ci$/, label: "generated CI environment file" },
  { re: /(^|\/)backups\//, label: "database backup directory" },
  { re: /\.(dump|sql\.gz|pem|key|p12)$/i, label: "credential/dump artifact" },
  { re: /firebase-adminsdk.*\.json$/i, label: "Firebase service-account key" },
  { re: /(^|\/)docs\/ux-evidence\/.*\/\.auth\//, label: "Playwright auth storage state" },
];
for (const file of files) {
  if (file.endsWith(".example")) continue;
  for (const rule of forbidden) {
    if (rule.re.test(file)) failures.push(`Forbidden tracked file (${rule.label}): ${file}`);
  }
}

// Workflows must not silently swallow failures or run untrusted PR code with secrets.
const workflowDir = path.join(ROOT, ".github/workflows");
if (fs.existsSync(workflowDir)) {
  for (const name of fs.readdirSync(workflowDir)) {
    if (!/\.ya?ml$/.test(name)) continue;
    const text = fs.readFileSync(path.join(workflowDir, name), "utf8");
    if (/continue-on-error\s*:\s*true/.test(text)) {
      failures.push(`Workflow ${name} uses continue-on-error: true`);
    }
    if (/pull_request_target\s*:/.test(text)) {
      failures.push(`Workflow ${name} uses pull_request_target`);
    }
    if (name === "ci.yml") {
      if (/\bpull_request\s*:/.test(text)) {
        failures.push(`Workflow ${name} must not define pull_request trigger (direct push to main strategy)`);
      }
      if (/\bworkflow_dispatch\s*:/.test(text)) {
        failures.push(`Workflow ${name} must not define workflow_dispatch trigger (automatic push to main only)`);
      }
      if (/(branches:\s*\[[^\]]*\bdevelop\b|^\s*-\s*develop\s*$)/m.test(text)) {
        failures.push(`Workflow ${name} must not reference develop branch triggers`);
      }
    }
  }
} else {
  failures.push("Missing .github/workflows directory");
}

// .dockerignore must keep local secrets and dumps out of build contexts.
const dockerignore = fs.readFileSync(path.join(ROOT, ".dockerignore"), "utf8");
for (const required of [".env", "backups", "node_modules", "docs"]) {
  if (!dockerignore.includes(required)) {
    notes.push(`.dockerignore does not mention "${required}" (verify manually)`);
  }
}

console.log(`Repository hygiene: ${files.length} tracked files checked.`);
for (const note of notes) console.log(`NOTE: ${note}`);
if (failures.length) {
  console.error(`\nFAIL: ${failures.length} hygiene problem(s):`);
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log("PASS: repository hygiene checks passed.");
}
