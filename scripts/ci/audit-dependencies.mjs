#!/usr/bin/env node
/**
 * Dependency vulnerability baseline gate for CI.
 *
 * - Runs `npm audit --omit=dev --json` for the frontend and Backend.
 * - Runs `pip-audit -r <requirements> --format=json` for each Python service.
 * - Compares advisory ids with `.github/security/dependency-baseline.json`.
 * - Fails on NEW npm high/critical advisories and on any NEW pip-audit finding.
 *   Existing baseline advisories are reported (not hidden) but do not fail CI.
 *
 * Usage:
 *   node scripts/ci/audit-dependencies.mjs
 *   node scripts/ci/audit-dependencies.mjs --update-baseline
 *
 * The baseline records advisory ids only (no secrets). Upgrade decisions stay
 * manual because the current advisories require breaking major upgrades.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BASELINE = path.join(ROOT, ".github/security/dependency-baseline.json");
const UPDATE = process.argv.includes("--update-baseline");
const PYTHON = process.env.PYTHON || "python";

const NPM_TARGETS = [
  { name: "frontend", cwd: ROOT },
  { name: "backend", cwd: path.join(ROOT, "Backend") },
];

const PIP_TARGETS = [
  { name: "ocr", requirements: "Medora-ocr-service/requirements.txt" },
  { name: "rag", requirements: "midecalRag/requirements.txt" },
  { name: "scheduler", requirements: "scheduler_requirements.txt" },
  { name: "agent-one", requirements: "STT_and_Agent1/requirements.txt" },
];

const SEVERITY_RANK = { info: 0, low: 1, moderate: 2, high: 3, critical: 4 };

function run(command, args, options = {}) {
  return spawnSync(command, args, {
    cwd: options.cwd || ROOT,
    encoding: "utf8",
    shell: process.platform === "win32",
    timeout: 10 * 60 * 1000,
    maxBuffer: 64 * 1024 * 1024,
    env: process.env,
  });
}

function assertAuditCompleted(result, label, hasFindings) {
  if (result.error || result.signal || result.status === null) {
    throw new Error(`${label} did not complete successfully (${result.error?.code || result.signal || "spawn error"}).`);
  }
  if (result.status !== 0 && !(result.status === 1 && hasFindings)) {
    throw new Error(`${label} exited unexpectedly with status ${result.status}.`);
  }
}

function collectNpmAudit(cwd) {
  const result = run("npm", ["audit", "--omit=dev", "--json"], { cwd });
  const text = result.stdout || "";
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`npm audit did not return JSON (${cwd}).`);
  }
  const vulnerabilityEntries = Object.entries(parsed.vulnerabilities || {});
  assertAuditCompleted(result, `npm audit (${cwd})`, vulnerabilityEntries.length > 0);
  const findings = new Map();
  for (const [pkg, entry] of vulnerabilityEntries) {
    for (const via of entry.via || []) {
      if (typeof via !== "object" || !via.url) continue;
      const match = String(via.url).match(/GHSA-[a-z0-9-]+/i);
      if (!match) continue;
      const id = match[0].toUpperCase();
      const severity = String(entry.severity || "low").toLowerCase();
      const previous = findings.get(id);
      if (!previous || (SEVERITY_RANK[severity] ?? 0) > (SEVERITY_RANK[previous.severity] ?? 0)) {
        findings.set(id, { id, package: pkg, severity });
      }
    }
  }
  return [...findings.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function collectPipAudit(requirements) {
  const result = run(PYTHON, ["-m", "pip_audit", "-r", requirements, "--format=json"], { cwd: ROOT });
  const text = result.stdout || "";
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`pip-audit did not return JSON for ${requirements}. Install with: python -m pip install pip-audit`);
  }
  const dependencies = parsed.dependencies || [];
  const hasFindings = dependencies.some((dependency) => (dependency.vulns || []).length > 0);
  assertAuditCompleted(result, `pip-audit (${requirements})`, hasFindings);
  const findings = new Map();
  for (const dep of dependencies) {
    for (const vuln of dep.vulns || []) {
      if (!vuln.id) continue;
      findings.set(vuln.id, {
        id: vuln.id,
        package: dep.name,
        version: dep.version,
        fixVersions: vuln.fix_versions || [],
      });
    }
  }
  return [...findings.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function loadBaseline() {
  if (!fs.existsSync(BASELINE)) return { npm: {}, pip: {} };
  return JSON.parse(fs.readFileSync(BASELINE, "utf8"));
}

function main() {
  const current = { npm: {}, pip: {} };
  for (const target of NPM_TARGETS) {
    current.npm[target.name] = collectNpmAudit(target.cwd);
  }
  for (const target of PIP_TARGETS) {
    current.pip[target.name] = collectPipAudit(target.requirements);
  }

  if (UPDATE) {
    const baseline = {
      updatedAt: new Date().toISOString().slice(0, 10),
      policy:
        "Existing advisories are recorded so CI only fails on newly introduced npm high/critical advisories or new pip-audit findings. Do not treat this baseline as acceptance of risk; plan upgrades separately.",
      npm: Object.fromEntries(
        Object.entries(current.npm).map(([name, items]) => [name, items.map((i) => i.id).sort()]),
      ),
      pip: Object.fromEntries(
        Object.entries(current.pip).map(([name, items]) => [name, items.map((i) => i.id).sort()]),
      ),
    };
    fs.mkdirSync(path.dirname(BASELINE), { recursive: true });
    fs.writeFileSync(BASELINE, JSON.stringify(baseline, null, 2) + "\n");
    console.log(`Baseline written: ${path.relative(ROOT, BASELINE)}`);
  }

  const baseline = loadBaseline();
  const failures = [];
  let total = 0;

  console.log("Dependency audit summary (existing baseline advisories are not failures):");
  for (const target of NPM_TARGETS) {
    const known = new Set(baseline.npm?.[target.name] || []);
    const items = current.npm[target.name];
    total += items.length;
    console.log(`- npm/${target.name}: ${items.length} advisories (baseline ${known.size})`);
    for (const item of items) {
      if (known.has(item.id)) continue;
      const line = `  NEW npm/${target.name} ${item.id} ${item.package} severity=${item.severity}`;
      console.log(line);
      if ((SEVERITY_RANK[item.severity] ?? 0) >= SEVERITY_RANK.high) {
        failures.push(line.trim());
      }
    }
  }
  for (const target of PIP_TARGETS) {
    const known = new Set(baseline.pip?.[target.name] || []);
    const items = current.pip[target.name];
    total += items.length;
    console.log(`- pip/${target.name}: ${items.length} advisories (baseline ${known.size})`);
    for (const item of items) {
      if (known.has(item.id)) continue;
      const line = `  NEW pip/${target.name} ${item.id} ${item.package}==${item.version} fix=${item.fixVersions.join(",") || "none"}`;
      console.log(line);
      failures.push(line.trim());
    }
  }
  console.log(`Total current advisories: ${total}`);

  if (failures.length) {
    console.error("\nFAIL: new dependency advisories not present in the baseline:");
    for (const failure of failures) console.error(`- ${failure}`);
    process.exitCode = 1;
  } else {
    console.log("PASS: no new dependency advisories beyond the recorded baseline.");
  }
}

main();
