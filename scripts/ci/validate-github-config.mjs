#!/usr/bin/env node
/**
 * Validates GitHub Actions Secrets (presence-only via boolean flags) and
 * GitHub Actions Variables (`vars.*`) passed into the job environment.
 *
 * Security rule: NEVER pass raw secret values into this script, and NEVER print
 * secret values. Only `HAS_<SECRET_NAME>` ("true"/"false") flags are read.
 */
import fs from "node:fs";

const REQUIRED_CI_SECRETS = [
  { name: "QDRANT_API_KEY", owner: "RAG -> Qdrant Cloud (used in live-provider-verification)" },
  { name: "OPENROUTER_API_KEY", owner: "RAG -> OpenRouter (used in live-provider-verification)" },
  { name: "GROQ_API_KEY", owner: "Scheduler / Agent One -> Groq (used in live-provider-verification)" },
];

const DEPLOYMENT_INTERNAL_SECRETS = [
  { name: "POSTGRES_PASSWORD", owner: "PostgreSQL / Backend / Migrate (CI uses synthetic password)" },
  { name: "OCR_SERVICE_API_KEY", owner: "Backend <-> OCR (CI uses synthetic key)" },
  { name: "RAG_API_KEY", owner: "Backend <-> RAG <-> Agent One (CI uses synthetic key)" },
  { name: "SCHEDULER_API_KEY", owner: "Backend <-> Scheduler (CI uses synthetic key)" },
  { name: "AGENT_SERVICE_TOKEN", owner: "Backend internal agent routes (CI uses synthetic token)" },
];

const OPTIONAL_REGISTERED_SECRETS = [
  { name: "GEMINI_API_KEY", owner: "RAG fallback / optional OCR Gemini" },
];

const OPTIONAL_UNCONFIGURED_SECRETS = [
  { name: "REMOTE_STT_API_KEY", reason: "Required only if REMOTE_STT_URL requires auth" },
  { name: "REPORT_PROVIDER_TOKEN", reason: "Required only when report worker is enabled" },
  { name: "RESEND_API_KEY", reason: "Optional outbound email via Resend" },
  { name: "SMTP_USER", reason: "Optional authenticated SMTP" },
  { name: "SMTP_PASS", reason: "Optional authenticated SMTP" },
  { name: "FIREBASE_PRIVATE_KEY", reason: "Optional Firebase Admin 3-var mode" },
  { name: "AUDIT_HASH_SALT", reason: "Optional stable RAG audit hashing" },
];

const PORT_VARIABLES = [
  "FRONTEND_HOST_PORT",
  "BACKEND_HOST_PORT",
  "OCR_HOST_PORT",
  "RAG_HOST_PORT",
  "SCHEDULER_HOST_PORT",
  "AGENT_ONE_HOST_PORT",
];

const REQUIRED_VARIABLES = [
  "POSTGRES_USER",
  "POSTGRES_DB",
  "APP_DB_NAME",
  "OCR_ENGINE",
  "TESSERACT_LANGS",
  "OCR_PATIENT_ENGINE",
  "GEMINI_MODEL",
  "QDRANT_URL",
  "COLLECTION_NAME",
  "DENSE_MODEL",
  "SPARSE_MODEL",
  "LLM_PROVIDER",
  "OPENROUTER_BASE_URL",
  "OPENROUTER_MODEL",
  "GEMINI_FALLBACK_MODEL",
  "DB_URL",
  "SCHEDULER_ENABLED",
  "SCHEDULER_ALLOW_REAL_PATIENTS",
];

const OPTIONAL_VARIABLES = [
  { name: "APT_MIRROR", note: "Optional Debian apt mirror for OCR Docker build" },
  { name: "APP_URL", note: "Compose defaults to http://localhost:3000; set HTTPS URL for deployment" },
  { name: "REMOTE_STT_URL", note: "Required for live remote_gpu transcription" },
  { name: "AGENT_DISPATCH_ENABLED", note: "Defaults to false until report provider is configured" },
  { name: "REPORT_PROVIDER_URL", note: "Required only when report worker is enabled" },
  { name: "REPORT_PROVIDER", note: "Required only when report worker is enabled" },
  { name: "REPORT_MODEL", note: "Required only when report worker is enabled" },
  { name: "REPORT_MODEL_VERSION", note: "Required only when report worker is enabled" },
  { name: "REPORT_PROMPT_VERSION", note: "Required only when report worker is enabled" },
  { name: "LLM_BASE_URL", note: "Compose defaults to https://api.groq.com/openai/v1" },
  { name: "LLM_MODEL", note: "Compose defaults to llama-3.3-70b-versatile" },
];

const failures = [];
const warnings = [];
const summaryRows = [];

function checkSecretPresence(name, policy, detail) {
  const present = process.env[`HAS_${name}`] === "true";
  if (present) {
    summaryRows.push({ kind: "Secret", name, status: "CONFIGURED", detail });
  } else if (policy === "required-ci") {
    failures.push(`Missing required CI GitHub Secret: ${name} (${detail})`);
    summaryRows.push({ kind: "Secret", name, status: "FAIL (missing)", detail });
  } else if (policy === "deployment-internal") {
    const msg = `Genuinely missing from GitHub Secrets: ${name} (${detail})`;
    warnings.push(msg);
    summaryRows.push({ kind: "Secret", name, status: "WARN (missing deployment secret)", detail });
  } else {
    warnings.push(`Optional GitHub Secret not set: ${name} (${detail})`);
    summaryRows.push({ kind: "Secret", name, status: "MISSING (optional)", detail });
  }
}

for (const s of REQUIRED_CI_SECRETS) checkSecretPresence(s.name, "required-ci", s.owner);
for (const s of DEPLOYMENT_INTERNAL_SECRETS) checkSecretPresence(s.name, "deployment-internal", s.owner);
for (const s of OPTIONAL_REGISTERED_SECRETS) checkSecretPresence(s.name, "optional", s.owner);
for (const s of OPTIONAL_UNCONFIGURED_SECRETS) checkSecretPresence(s.name, "optional", s.reason);

function isTrustedProviderUrl(name, raw) {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
      return false;
    }
    if (name === "QDRANT_URL") {
      return parsed.hostname.endsWith(".cloud.qdrant.io") &&
        ["", "443", "6333"].includes(parsed.port) &&
        ["", "/"].includes(parsed.pathname);
    }
    return parsed.hostname === "openrouter.ai" &&
      ["", "443"].includes(parsed.port) &&
      ["/api/v1", "/api/v1/"].includes(parsed.pathname);
  } catch {
    return false;
  }
}

for (const name of PORT_VARIABLES) {
  const value = (process.env[name] || "").trim();
  const port = Number(value);
  if (!value || !Number.isInteger(port) || port < 1 || port > 65535) {
    failures.push(`Invalid or missing port variable ${name}: "${value}"`);
    summaryRows.push({ kind: "Variable", name, status: "FAIL", detail: `Invalid port (${value || "empty"})` });
  } else {
    summaryRows.push({ kind: "Variable", name, status: "VALID", detail: `port ${port}` });
  }
}

for (const name of REQUIRED_VARIABLES) {
  const value = (process.env[name] || "").trim();
  if (!value) {
    failures.push(`Missing required GitHub Variable: ${name}`);
    summaryRows.push({ kind: "Variable", name, status: "FAIL (missing)", detail: "Empty" });
    continue;
  }

  if ((name === "QDRANT_URL" || name === "OPENROUTER_BASE_URL") && !isTrustedProviderUrl(name, value)) {
    failures.push(`Untrusted or invalid HTTPS provider URL in GitHub Variable ${name}`);
    summaryRows.push({ kind: "Variable", name, status: "FAIL (invalid URL)", detail: "Expected the provider's trusted HTTPS endpoint" });
    continue;
  }

  if (name === "SCHEDULER_ALLOW_REAL_PATIENTS" && value.toLowerCase() !== "false") {
    failures.push(`Safety violation: SCHEDULER_ALLOW_REAL_PATIENTS must be "false" (got "${value}")`);
    summaryRows.push({ kind: "Variable", name, status: "FAIL (safety gate)", detail: `Got "${value}", must be "false"` });
    continue;
  }

  if (name === "GEMINI_FALLBACK_MODEL" && value === "GEMINI_FALLBACK_MODEL") {
    const msg = `GEMINI_FALLBACK_MODEL is set to literal "GEMINI_FALLBACK_MODEL" instead of a model ID (expected e.g. "gemini-2.5-flash").`;
    warnings.push(msg);
    summaryRows.push({ kind: "Variable", name, status: "WARN (misconfigured)", detail: msg });
    continue;
  }

  if (name === "DB_URL") {
    summaryRows.push({
      kind: "Variable",
      name,
      status: "VALID (standalone-only)",
      detail: "Used by standalone RAG only; Compose uses /app/data/rag_manifest.db",
    });
    continue;
  }

  if (name === "APP_DB_NAME") {
    summaryRows.push({
      kind: "Variable",
      name,
      status: "VALID",
      detail: "Configured application database name; test jobs override all writable targets with disposable databases",
    });
    continue;
  }

  const safeDetail = ["QDRANT_URL", "OPENROUTER_BASE_URL"].includes(name)
    ? "Configured trusted HTTPS provider endpoint"
    : `Set (${value})`;
  summaryRows.push({ kind: "Variable", name, status: "VALID", detail: safeDetail });
}

for (const opt of OPTIONAL_VARIABLES) {
  const value = (process.env[opt.name] || "").trim();
  if (value) {
    summaryRows.push({ kind: "Variable", name: opt.name, status: "CONFIGURED (optional)", detail: opt.note });
  } else {
    warnings.push(`Optional GitHub Variable not configured: ${opt.name} — ${opt.note}`);
    summaryRows.push({ kind: "Variable", name: opt.name, status: "MISSING (optional)", detail: opt.note });
  }
}

console.log("=== GitHub Configuration Validation ===");
for (const row of summaryRows) {
  console.log(`[${row.status}] ${row.kind} ${row.name}: ${row.detail}`);
}

if (warnings.length) {
  console.log(`\nWarnings (${warnings.length}):`);
  for (const w of warnings) console.log(`- WARN: ${w}`);
}

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    "### GitHub Secrets & Variables Validation",
    "",
    "| Kind | Name | Status | Notes |",
    "|---|---|---|---|",
    ...summaryRows.map((r) => `| ${r.kind} | \`${r.name}\` | ${r.status} | ${r.detail} |`),
    "",
  ];
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}

if (failures.length) {
  console.error(`\nFAIL: ${failures.length} configuration validation error(s):`);
  for (const f of failures) console.error(`- ${f}`);
  process.exit(1);
}

console.log("\nPASS: all required GitHub Secrets and Variables are registered and valid.");
