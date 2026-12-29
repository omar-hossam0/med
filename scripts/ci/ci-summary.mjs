#!/usr/bin/env node
/**
 * Aggregate CI gate. Reads the JSON of `needs` from the workflow and fails if
 * any mandatory job did not finish with `success`.
 */
import fs from "node:fs";

const MANDATORY_JOBS = [
  "config-validation",
  "github-config-validation",
  "frontend",
  "backend-offline",
  "database",
  "ocr",
  "rag",
  "scheduler",
  "agent-one",
  "docker-integration",
  "e2e-patient",
  "e2e-doctor",
  "security",
  "live-provider-verification",
];

const raw = process.env.NEEDS_JSON || "{}";
let needs;
try {
  needs = JSON.parse(raw);
} catch {
  console.error("Invalid NEEDS_JSON payload.");
  process.exit(1);
}
if (!needs || typeof needs !== "object" || Array.isArray(needs)) {
  console.error("Invalid NEEDS_JSON payload.");
  process.exit(1);
}

const rows = MANDATORY_JOBS.map((job) => ({
  job,
  result: Object.hasOwn(needs, job) ? needs[job]?.result || "unknown" : "missing",
}));
rows.sort((a, b) => a.job.localeCompare(b.job));

console.log("CI job results:");
for (const row of rows) {
  console.log(`- ${row.job}: ${row.result}`);
}

if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    "### Aggregate CI Summary",
    "",
    "| Job | Result |",
    "|---|---|",
    ...rows.map((r) => `| \`${r.job}\` | ${r.result} |`),
    "",
  ];
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
}

const failed = rows.filter((row) => row.result !== "success");
if (failed.length) {
  console.error(`\nCI FAILED: ${failed.map((row) => `${row.job}=${row.result}`).join(", ")}`);
  process.exit(1);
}
console.log(`\nCI PASSED: all ${MANDATORY_JOBS.length} mandatory jobs succeeded.`);
