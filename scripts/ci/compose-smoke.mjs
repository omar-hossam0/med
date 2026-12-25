#!/usr/bin/env node
/**
 * Sanitized Docker Compose integration smoke checks for CI.
 * Requires the isolated Compose project (default: medora-ci) to be running.
 * Uses only synthetic CI values from the generated env file; never prints keys.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";

const envFile = process.argv.includes("--env-file")
  ? process.argv[process.argv.indexOf("--env-file") + 1]
  : ".env.ci";
const project = "medora-ci";
const composeArgs = [
  "compose",
  "--env-file",
  envFile,
  "-f",
  "compose.yaml",
  "-f",
  "compose.ci.yaml",
  "-p",
  project,
];

function envValue(name) {
  if (!fs.existsSync(envFile)) throw new Error(`Missing ${envFile}`);
  for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=(.*)$/);
    if (match && match[1] === name) return match[2].trim();
  }
  return "";
}

function compose(args, options = {}) {
  return execFileSync("docker", [...composeArgs, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  });
}

async function request(url, options = {}) {
  const response = await fetch(url, {
    redirect: "manual",
    signal: AbortSignal.timeout(8000),
    ...options,
  });
  await response.arrayBuffer().catch(() => {});
  return response.status;
}

async function waitFor(name, url, expected, timeoutMs = 240000) {
  const started = Date.now();
  let last = "no response";
  while (Date.now() - started < timeoutMs) {
    try {
      const status = await request(url);
      last = String(status);
      if (expected.includes(status)) {
        console.log(`PASS wait ${name}: HTTP ${status}`);
        return;
      }
    } catch (error) {
      last = error.name === "TimeoutError" ? "timeout" : "connection error";
    }
    await new Promise((resolve) => setTimeout(resolve, 4000));
  }
  throw new Error(`Timed out waiting for ${name} (${url}); last=${last}`);
}

async function expectStatus(name, url, expected, options = {}) {
  const status = await request(url, options);
  if (!expected.includes(status)) {
    throw new Error(`${name}: expected HTTP ${expected.join("/")}, got ${status}`);
  }
  console.log(`PASS ${name}: HTTP ${status}`);
}

function internalChecks() {
  const script = `
    const urls = [
      ["ocr", "http://ocr:8001/health"],
      ["rag", "http://rag:8000/health"],
      ["scheduler", "http://scheduler:8002/health"],
      ["agent-one", "http://agent-one:8003/health"],
    ];
    Promise.all(urls.map(async ([name, url]) => {
      const r = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (!r.ok) throw new Error(name + " HTTP " + r.status);
      return name + "=" + r.status;
    })).then((rows) => console.log("PASS internal: " + rows.join(" ")))
      .catch((err) => { console.error("FAIL internal: " + err.message); process.exit(1); });
  `;
  const output = compose(["exec", "-T", "backend", "node", "-e", script]);
  process.stdout.write(output);
}

async function main() {
  const schedulerKey = envValue("SCHEDULER_API_KEY");
  const frontendPort = envValue("FRONTEND_HOST_PORT") || "3000";
  const backendPort = envValue("BACKEND_HOST_PORT") || "5000";
  const ocrPort = envValue("OCR_HOST_PORT") || "8001";
  const ragPort = envValue("RAG_HOST_PORT") || "8000";
  const schedulerPort = envValue("SCHEDULER_HOST_PORT") || "8002";
  const agentOnePort = envValue("AGENT_ONE_HOST_PORT") || "8003";

  await waitFor("backend readiness", `http://127.0.0.1:${backendPort}/ready`, [200]);
  await waitFor("frontend login", `http://127.0.0.1:${frontendPort}/login`, [200]);

  await expectStatus("backend liveness", `http://127.0.0.1:${backendPort}/health`, [200]);
  await expectStatus("backend readiness", `http://127.0.0.1:${backendPort}/ready`, [200]);
  await expectStatus("frontend proxy -> backend auth", `http://127.0.0.1:${frontendPort}/api/auth/me`, [401]);
  await expectStatus("ocr liveness", `http://127.0.0.1:${ocrPort}/health`, [200]);
  await expectStatus("rag liveness", `http://127.0.0.1:${ragPort}/health`, [200]);
  await expectStatus("scheduler liveness", `http://127.0.0.1:${schedulerPort}/health`, [200]);
  await expectStatus("scheduler auth (missing key)", `http://127.0.0.1:${schedulerPort}/ready`, [401]);
  await expectStatus(
    "scheduler auth (service key)",
    `http://127.0.0.1:${schedulerPort}/ready`,
    [200],
    { headers: { "X-API-Key": schedulerKey } },
  );
  await expectStatus("agent-one liveness", `http://127.0.0.1:${agentOnePort}/health`, [200]);
  internalChecks();

  const ps = compose(["ps", "--format", "table {{.Service}}\\t{{.State}}\\t{{.Health}}"]);
  process.stdout.write(ps);
  console.log("PASS compose smoke checks completed.");
}

main().catch((error) => {
  console.error(`FAIL compose smoke: ${error.message}`);
  process.exit(1);
});
