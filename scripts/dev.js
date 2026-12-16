#!/usr/bin/env node
/**
 * Medora — start every local service with one command:
 *
 *   npm run dev
 *
 *   frontend  Next.js                      :3000
 *   backend   Express (nodemon)            :5000
 *   rag       midecalRag         (uvicorn) :8000
 *   ocr       Medora-ocr-service (uvicorn) :8001
 *
 * No extra dependencies (Node's child_process + net).
 *
 * Rules that matter in practice:
 *   - A port that is ALREADY listening is skipped, not treated as a failure.
 *     Starting a second uvicorn on a busy port exits immediately and, under the
 *     old "any exit shuts everything down" rule, would kill the whole stack.
 *   - A Python service whose virtualenv is missing is skipped with a clear
 *     message instead of crashing the rest.
 *   - Ctrl+C, or any child exiting on its own, stops everything we started.
 */
const { spawn } = require("node:child_process");
const net = require("node:net");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const isWin = process.platform === "win32";

/** First interpreter that actually exists, or null. */
function pythonFor(dir) {
  const candidates = isWin
    ? [path.join(dir, ".venv", "Scripts", "python.exe")]
    : [path.join(dir, ".venv", "bin", "python")];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

/** True when something is already listening on the port. */
function portInUse(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const done = (inUse) => {
      socket.destroy();
      resolve(inUse);
    };
    socket.setTimeout(400);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

const SERVICES = [
  {
    name: "rag",
    port: 8000,
    cwd: path.join(root, "midecalRag"),
    kind: "python",
    args: ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000"],
    hint: "midecalRag/.venv",
  },
  {
    name: "ocr",
    port: 8001,
    cwd: path.join(root, "Medora-ocr-service"),
    kind: "python",
    args: ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8001"],
    hint: "Medora-ocr-service/.venv",
    // Arabic traineddata cannot be written into Program Files without admin, so
    // the project keeps its own tessdata and points Tesseract at it.
    env: (() => {
      const dir = path.join(root, "Medora-ocr-service", "tessdata");
      return fs.existsSync(dir) ? { TESSDATA_PREFIX: dir } : {};
    })(),
  },
  {
    name: "backend",
    port: 5000,
    cwd: path.join(root, "Backend"),
    kind: "npm",
    args: ["run", "dev"],
  },
  {
    name: "frontend",
    port: 3000,
    cwd: root,
    kind: "npm",
    args: ["run", "dev:frontend"],
  },
];

const procs = [];
let stopping = false;

function start(service, command, args) {
  const child = spawn(command, args, {
    cwd: service.cwd,
    stdio: "inherit",
    shell: service.kind === "npm",
    env: { ...process.env, ...(service.env || {}) },
  });
  procs.push({ name: service.name, child });

  child.on("exit", (code) => {
    if (stopping) return;
    console.log(`\n[${service.name}] stopped (code ${code}). Shutting down the rest...`);
    shutdown();
  });

  return child;
}

function killTree(child) {
  if (!child || child.killed || child.exitCode !== null) return;
  if (isWin) {
    try {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    } catch (_) {}
  } else {
    try {
      child.kill("SIGTERM");
    } catch (_) {}
  }
}

function shutdown() {
  if (stopping) return;
  stopping = true;
  procs.forEach(({ child }) => killTree(child));
  setTimeout(() => process.exit(0), 400);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

async function main() {
  console.log("\n  Medora — starting the local stack\n");

  for (const service of SERVICES) {
    if (await portInUse(service.port)) {
      console.log(`  [${service.name}] :${service.port} is already in use — reusing it, not starting a second copy.`);
      continue;
    }

    if (service.kind === "python") {
      const python = pythonFor(service.cwd);
      if (!python) {
        console.log(
          `  [${service.name}] skipped — no virtualenv at ${service.hint}. ` +
            `Create it with: python -m venv ${path.relative(root, service.cwd)}/.venv`
        );
        continue;
      }
      console.log(`  [${service.name}] starting on :${service.port}`);
      start(service, python, service.args);
    } else {
      console.log(`  [${service.name}] starting on :${service.port}`);
      start(service, isWin ? "npm.cmd" : "npm", service.args);
    }
  }

  console.log("\n  Ready. Press Ctrl+C to stop everything.\n");
}

main().catch((err) => {
  console.error(err);
  shutdown();
});
