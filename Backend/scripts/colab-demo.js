/** Single local demo process. No persistent changes to .env or the normal server. */
const { randomBytes } = require("node:crypto");
const { once } = require("node:events");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { createInterface } = require("node:readline/promises");
const { setTimeout: sleep } = require("node:timers/promises");
const colab = require("../services/colabDemo");
const worker = require("./report-worker");

async function main() {
  require("dotenv").config({ path: join(__dirname, "../.env"), quiet: true });
  const env = process.env;
  env.MEDORA_COLAB_DEMO = "1";
  if (!env.REMOTE_STT_URL && process.stdin.isTTY) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    try {
      env.REMOTE_STT_URL = (await rl.question("Current Colab Quick Tunnel URL (no keys): ")).trim();
    } finally {
      rl.close();
    }
  }
  const provider = colab.client();
  const status = await provider.health();
  console.info("[colab] Whisper ready. Agent 1 configuration:", status.reports ? "present" : "unavailable");
  if (process.argv.includes("--check")) {
    await provider.recognize(readFileSync(join(__dirname, "../tests/fixtures/synthetic-speech.wav")));
    console.info("[colab] Synthetic speech matched. Reports require a reviewed Medora claim.");
    return;
  }
  const port = Number(env.PORT || 5000);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Invalid demo port.");
  env.AGENT_SERVICE_TOKEN = randomBytes(32).toString("hex");
  env.AGENT_API_URL = "http://127.0.0.1:" + port + "/api/internal/agents/reports";
  env.AGENT_DISPATCH_ENABLED = String(status.reports);
  env.SYNTHETIC_TRANSCRIPTION_ENABLED = "true";
  const settings = worker.config(env);
  // Import the app without starting background document jobs or session pruning.
  const server = require("../server").listen(port, "127.0.0.1");
  await once(server, "listening");
  console.info("[colab] Medora demo listening on 127.0.0.1:" + port + ". Stop with Ctrl+C.");
  if (!status.reports) return;
  while (server.listening) {
    try {
      const state = await worker.runOnce(settings);
      if (state !== "idle") console.info("[colab] Report worker:", state);
      if (state === "disabled") break;
    } catch {
      console.error("[colab] Worker unavailable. Check the local API and tunnel.");
    }
    await sleep(5000);
  }
}

main().catch(err => {
  console.error("[colab]", err.code === "EADDRINUSE" ? "Local API port already in use." :
    err instanceof SyntaxError ? "Notebook response or synthetic transcript did not match." :
    "Check NODE_ENV, REMOTE_STT_URL and the running GPU notebook.");
  process.exitCode = 1;
});
