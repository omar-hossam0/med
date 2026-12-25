#!/usr/bin/env node
/**
 * Aggregate CI gate. Reads the JSON of `needs` from the workflow and fails if
 * any mandatory job did not finish with `success`.
 */
const raw = process.env.NEEDS_JSON || "{}";
let needs;
try {
  needs = JSON.parse(raw);
} catch {
  console.error("Invalid NEEDS_JSON payload.");
  process.exit(1);
}

const rows = Object.entries(needs).map(([name, value]) => ({
  job: name,
  result: value?.result || "unknown",
}));
rows.sort((a, b) => a.job.localeCompare(b.job));

console.log("CI job results:");
for (const row of rows) {
  console.log(`- ${row.job}: ${row.result}`);
}

const failed = rows.filter((row) => row.result !== "success");
if (failed.length || rows.length === 0) {
  console.error(`\nCI FAILED: ${failed.map((row) => `${row.job}=${row.result}`).join(", ") || "no jobs"}`);
  process.exit(1);
}
console.log(`\nCI PASSED: all ${rows.length} mandatory jobs succeeded.`);
