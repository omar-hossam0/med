#!/usr/bin/env node
/* Run from VS Code PowerShell with node .\start-medora.cjs. */
const options = {
  // Set the approved Agent 1 provider endpoint or the current Colab Quick Tunnel.
  // Empty string disables Agent 1 (no report worker); the rest of Medora runs normally.
  agent1Url: "",
  database: "medora_db",
  postgresService: "postgresql-x64-18",
  replacePreviousDemo: true,
};

const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");
const { randomBytes } = require("node:crypto");
const { spawn, spawnSync } = require("node:child_process");
const { setTimeout: sleep } = require("node:timers/promises");

const root = __dirname;
const backend = path.join(root, "Backend");
const logDir = path.join(root, ".test-artifacts", "local-launch");
const webUrl = "http://127.0.0.1:3000";
const apiUrl = "http://127.0.0.1:5000";
const children = [];

function settings(file, dotenv) {
  const source = path.join(root, file);
  if (!fs.existsSync(source)) throw new Error("Missing " + file + ". Set up the service using the user testing guide.");
  return { ...process.env, ...dotenv.parse(fs.readFileSync(source)) };
}

function powershell(command) {
  return spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], {
    encoding: "utf8", windowsHide: true, timeout: 25000,
  });
}

function demoBackendPid() {
  const result = powershell(`
$ids = @(Get-NetTCPConnection -State Listen -LocalPort 5000 -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique)
if ($ids.Count -eq 1) {
    $p = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $ids[0])
    if ($p.Name -eq 'node.exe' -and $p.CommandLine -match 'Combined Medora API ready' -and
        $p.CommandLine -match 'services/documentJobRunner' -and $p.CommandLine -match 'scripts/report-worker') {
        $p.ProcessId
    }
}
`);
  const pid = result.stdout?.trim();
  return result.status === 0 && /^[1-9][0-9]*$/.test(pid || "") ? Number(pid) : null;
}

function portOpen(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const socket = net.createConnection({ host, port, timeout: 750 });
    const finish = (open) => { socket.destroy(); resolve(open); };
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

async function webPortOpen(port) {
  return (await portOpen(port)) || portOpen(port, "::1");
}

async function jsonAt(url, headers) {
  try {
    const response = await fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(3500) });
    if (response.ok) return await response.json();
  } catch {}
  return null;
}

async function isFrontendReady() {
  try {
    const response = await fetch(webUrl + "/login", { redirect: "error", signal: AbortSignal.timeout(15000) });
    return response.ok && (await response.text()).includes("Medora");
  } catch {
    return false;
  }
}

function start(name, executable, args, cwd, env) {
  const logfile = path.join(logDir, name + ".log");
  const fd = fs.openSync(logfile, "a");
  let child;
  try {
    child = spawn(executable, args, { cwd, env, stdio: ["ignore", fd, fd], windowsHide: true });
  } finally {
    fs.closeSync(fd);
  }
  const entry = { name, child, failed: false };
  child.once("error", () => { entry.failed = true; });
  children.push(entry);
  return entry;
}

function stopChild(pid) {
  return spawnSync("taskkill.exe", ["/PID", String(pid), "/T", "/F"], {
    stdio: "ignore", windowsHide: true, timeout: 10000,
  }).status === 0;
}

function cleanup() {
  for (const { child } of children.reverse()) {
    if (child.pid && child.exitCode === null && child.signalCode === null) stopChild(child.pid);
  }
}

async function waitUntil(name, timeout, ready, entry) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (entry && (entry.failed || entry.child.exitCode !== null || entry.child.signalCode !== null)) {
      throw new Error(name + " stopped. Check " + path.join(logDir, entry.name + ".log") + ".");
    }
    if (await ready()) return;
    await sleep(750);
  }
  throw new Error(name + " did not become ready." + (entry ? " Check the startup logs." : ""));
}

async function configureAgent(env, inputUrl) {
  const { client, configured } = require("./Backend/services/colabDemo");
  const { config } = require("./Backend/scripts/report-worker");
  const savedUrl = configured(env) ? env.REMOTE_STT_URL : env.REPORT_PROVIDER_URL;
  const urlText = inputUrl || (env.AGENT_DISPATCH_ENABLED === "true" ? savedUrl?.trim() : "");
  if (!urlText) {
    env.AGENT_DISPATCH_ENABLED = "false";
    env.MEDORA_COLAB_DEMO = "0";
    return "Agent 1 paused. Set agent1Url at the top of this file or pass --agent1-url.";
  }
  let target;
  try {
    target = new URL(urlText);
  } catch {
    throw new Error("Agent 1 URL must be a full HTTPS URL or an HTTP address on loopback.");
  }
  env.AGENT_API_URL = apiUrl + "/api/internal/agents/reports";
  env.AGENT_SERVICE_TOKEN ||= randomBytes(32).toString("hex");
  env.AGENT_DISPATCH_ENABLED = "true";
  const isTunnel = target.hostname.endsWith(".trycloudflare.com");
  env.MEDORA_COLAB_DEMO = isTunnel ? "1" : "0";
  if (isTunnel) {
    env.REMOTE_STT_URL = urlText;
    env.SYNTHETIC_TRANSCRIPTION_ENABLED = "true";
    try {
      config(env);
      if (!(await client(env).health()).reports) throw new Error("Reports unavailable.");
    } catch {
      throw new Error("Agent 1 Colab tunnel is unavailable or incompatible. Check its report provider and copy the current tunnel origin.");
    }
    return "Agent 1 ready to start in Colab mode with the existing synthetic-input restriction.";
  }
  env.REPORT_PROVIDER_URL = urlText;
  try {
    config(env);
  } catch {
    throw new Error("Check the approved Agent 1 endpoint, REPORT_PROVIDER_TOKEN, and provider/model/prompt settings in Backend/.env.");
  }
  return "Agent 1 provider configured. A live report verifies generation.";
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes("--help")) {
    console.log("node .\\start-medora.cjs [--agent1-url URL] [--check]");
    console.log("Edit agent1Url at the top of the file. --check validates readiness without starting or replacing processes.");
    return;
  }
  if (process.platform !== "win32") throw new Error("This launcher is for the Windows Medora workspace.");
  let agent1Url = options.agent1Url.trim();
  let checkOnly = false;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--check") checkOnly = true;
    else if (argv[i] === "--agent1-url" && argv[i + 1] && !argv[i + 1].startsWith("--")) agent1Url = argv[++i].trim();
    else throw new Error("Use --help for supported launcher options.");
  }

  if (!fs.existsSync(path.join(backend, "node_modules/dotenv")) ||
      !fs.existsSync(path.join(root, "node_modules/next/dist/bin/next"))) {
    throw new Error("Install dependencies with npm ci and npm --prefix Backend ci.");
  }
  const dotenv = require("./Backend/node_modules/dotenv");
  const env = settings("Backend/.env", dotenv);
  const ocr = settings("Medora-ocr-service/.env", dotenv);
  const rag = settings("midecalRag/.env", dotenv);
  const scheduler = settings(".env.scheduler", dotenv);
  if (env.DB_NAME !== options.database || !["127.0.0.1", "localhost"].includes(env.DB_HOST) || env.DB_PORT !== "5432") {
    throw new Error("Backend/.env must select the configured main database on local PostgreSQL port 5432.");
  }
  if ((env.PORT && env.PORT !== "5000") || env.NODE_ENV === "production") {
    throw new Error("This localhost launcher expects Express port 5000 and development mode for local HTTP sign-in.");
  }
  if (!ocr.CAREOS_API_KEY || !rag.RAG_API_KEY || !scheduler.SCHEDULER_API_KEY || !scheduler.GROQ_API_KEY) {
    throw new Error("OCR, RAG, or scheduler service credentials are incomplete.");
  }
  if (!env.OCR_SERVICE_API_KEY || env.OCR_SERVICE_API_KEY !== ocr.CAREOS_API_KEY ||
      !env.RAG_API_KEY || env.RAG_API_KEY !== rag.RAG_API_KEY) {
    throw new Error("Match the OCR and RAG service keys in Backend/.env with their private service settings.");
  }
  env.MEDORA_RUN_DB_TESTS = "0";
  env.MEDORA_TEST_DB_NAME = "";
  env.NODE_ENV = "development";
  env.DISABLE_DOCUMENT_JOB_RUNNER = "0";
  env.OCR_SERVICE_URL = "http://127.0.0.1:8001";
  env.RAG_BASE_URL = "http://127.0.0.1:8000";
  env.SCHEDULER_BASE_URL = "http://127.0.0.1:8002";
  env.SCHEDULER_API_KEY = scheduler.SCHEDULER_API_KEY;
  env.SCHEDULER_ENABLED = "true";
  // The local backend's SCHEDULER_ALLOW_REAL_PATIENTS setting still controls case transfer.
  console.log(await configureAgent(env, agent1Url));

  if (!(await webPortOpen(5432))) {
    if (checkOnly) throw new Error("Local PostgreSQL is stopped. The launcher can start it in a normal run.");
    const name = options.postgresService;
    if (!/^[a-zA-Z0-9_-]+$/.test(name) ||
        powershell("Start-Service -Name '" + name + "' -ErrorAction Stop").status !== 0) {
      throw new Error("Could not start " + name + ". Start it in Windows Services and run the launcher again.");
    }
    await waitUntil("PostgreSQL", 30000, () => webPortOpen(5432));
  }
  const database = spawnSync(process.execPath, ["test-db.js"], {
    cwd: backend, env, encoding: "utf8", timeout: 12000, windowsHide: true,
  });
  if (database.status !== 0 || !database.stdout?.includes("Database: " + options.database)) {
    throw new Error("Could not verify the main PostgreSQL database. Check Backend/.env and use npm --prefix Backend run db:test.");
  }
  console.log("Database verified: " + options.database);

  const frontendRunning = await webPortOpen(3000);
  if (frontendRunning && !(await isFrontendReady())) {
    throw new Error("Port 3000 has a listener that did not serve Medora sign-in. Check the owning process.");
  }
  const backendRunning = await webPortOpen(5000);
  const previousDemo = backendRunning && options.replacePreviousDemo ? demoBackendPid() : null;
  if (backendRunning && !previousDemo) {
    throw new Error("Port 5000 already has a backend. Stop its owning terminal before starting another Medora backend.");
  }

  const ocrPath = ocr.Path || ocr.PATH || "";
  delete ocr.PATH;
  ocr.Path = "C:\\Program Files\\Tesseract-OCR;" + ocrPath;
  const services = [
    { name: "ocr", folder: "Medora-ocr-service", venv: ".venv", module: "app.main:app", port: 8001, env: ocr,
      ready: async () => (await jsonAt(env.OCR_SERVICE_URL + "/health"))?.api_key_required === true },
    { name: "rag", folder: "midecalRag", venv: ".venv", module: "app.main:app", port: 8000, env: rag,
      ready: async () => (await jsonAt(env.RAG_BASE_URL + "/health"))?.service === "careos-rag" },
    { name: "scheduler", folder: ".", venv: ".venv-scheduler", module: "scheduler_api:app", port: 8002, env: scheduler,
      ready: async () => (await jsonAt(env.SCHEDULER_BASE_URL + "/ready", { "X-API-Key": scheduler.SCHEDULER_API_KEY }))?.status === "ready" },
  ];
  for (const service of services) {
    service.running = await webPortOpen(service.port);
    service.cwd = path.join(root, service.folder);
    service.python = path.join(service.cwd, service.venv, "Scripts", "python.exe");
    if (service.running && !(await service.ready())) {
      throw new Error(service.name + " is listening but failed its readiness check. Check its current settings and restart that service if needed.");
    }
    if (!service.running && !fs.existsSync(service.python)) {
      throw new Error("Missing the " + service.name + " Python environment. See the user testing guide.");
    }
    console.log(service.name + (service.running ? " already available." : " will start on port " + service.port + "."));
  }
  if (!/^(1|true|yes|on)$/i.test(env.SCHEDULER_ALLOW_REAL_PATIENTS || "")) {
    console.log("Scheduler service enabled. Backend/.env currently blocks sending scheduling cases.");
  }
  console.log(frontendRunning ? "Reusing the running Medora frontend." : "The Medora frontend will start on port 3000.");
  if (previousDemo) console.log("The previous Medora demo backend will be replaced on port 5000.");
  if (checkOnly) {
    console.log("Preflight complete. No processes were started or replaced.");
    return;
  }

  fs.mkdirSync(logDir, { recursive: true });
  for (const service of services.filter((item) => !item.running)) {
    const entry = start(service.name, service.python,
      ["-m", "uvicorn", service.module, "--host", "127.0.0.1", "--port", String(service.port)],
      service.cwd, service.env);
    await waitUntil(service.name, service.name === "rag" ? 360000 : 45000, service.ready, entry);
    console.log(service.name + " started.");
  }
  if (previousDemo) {
    if (demoBackendPid() !== previousDemo || !stopChild(previousDemo)) {
      throw new Error("The previous demo backend could not be replaced safely. Stop it from its owning terminal.");
    }
    await waitUntil("Port 5000", 15000, async () => !(await webPortOpen(5000)));
  }

  // Use the regular Express application and document runner on local loopback.
  const api = start("backend", process.execPath, ["-e", `
    const app = require('./server');
    app.listen(5000, '127.0.0.1', () => {
      require('./services/authService').pruneSessionsIfDue().catch(() => {});
      require('./services/documentJobRunner').start();
      console.log('Medora Backend is running on 127.0.0.1:5000');
    });
  `], backend, env);
  await waitUntil("Medora backend", 45000,
    async () => (await jsonAt(apiUrl + "/"))?.message === "Medora Backend is running", api);
  if (!frontendRunning) {
    const next = path.join(root, "node_modules/next/dist/bin/next");
    const frontend = start("frontend", process.execPath, [next, "dev", "--hostname", "127.0.0.1", "--port", "3000"], root, process.env);
    await waitUntil("Medora frontend", 120000, isFrontendReady, frontend);
  }
  if (env.AGENT_DISPATCH_ENABLED === "true") {
    start("agent1", process.execPath, ["scripts/report-worker.js"], backend, env);
  }
  const page = "http://localhost:3000/login";
  console.log("Medora is running at " + page + " with " + options.database + ".");
  console.log("Logs: " + logDir + ". Press Ctrl+C to stop the processes started by this launcher.");
  const browser = spawn("explorer.exe", [page], { stdio: "ignore", windowsHide: true });
  browser.on("error", () => {});
  browser.unref();

  for (;;) {
    await sleep(2500);
    const failed = children.find(({ child, failed }) => failed || child.exitCode !== null || child.signalCode !== null);
    if (failed) throw new Error(failed.name + " stopped. Check its startup log.");
  }
}

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.once(signal, () => { cleanup(); process.exit(0); });
}
main().catch((error) => {
  console.error("Medora could not start. " + error.message);
  cleanup();
  process.exitCode = 1;
});
