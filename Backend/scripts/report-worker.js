/** Run separately from Express. No database credentials or browser session required. */
const { setTimeout: sleep } = require("node:timers/promises");
const { configuredSecret } = require("../middleware/serviceAuth");
const colab = require("../services/colabDemo");
const { IncompleteDraftsError } = require("../utils/reportDrafts");

function endpoint(value) {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password || url.search || url.hash ||
      !(url.protocol === "https:" || (local && url.protocol === "http:"))) {
    throw new Error("Invalid worker endpoint.");
  }
  return url.href;
}

function config(env) {
  if (colab.configured(env)) {
    const api = endpoint(env.AGENT_API_URL);
    if (!configuredSecret(env.AGENT_SERVICE_TOKEN) ||
        !/^http:\/\/127\.0\.0\.1:\d+\/api\/internal\/agents\/reports$/.test(api)) {
      throw new Error("The demo requires a local Medora API.");
    }
    return { api, serviceToken: env.AGENT_SERVICE_TOKEN, labels: colab.LABELS, demo: colab.client(env) };
  }
  if (!configuredSecret(env.AGENT_SERVICE_TOKEN) || !configuredSecret(env.REPORT_PROVIDER_TOKEN) ||
      env.AGENT_SERVICE_TOKEN === env.REPORT_PROVIDER_TOKEN) throw new Error("Separate worker credentials required.");
  const labels = {
    model_provider: env.REPORT_PROVIDER, model_name: env.REPORT_MODEL,
    model_version: env.REPORT_MODEL_VERSION, prompt_version: env.REPORT_PROMPT_VERSION,
  };
  if (Object.values(labels).some(v => !v)) throw new Error("Missing model metadata.");
  return {
    api: endpoint(env.AGENT_API_URL || "http://127.0.0.1:5000/api/internal/agents/reports").replace(/\/$/, ""),
    provider: endpoint(env.REPORT_PROVIDER_URL), serviceToken: env.AGENT_SERVICE_TOKEN,
    providerToken: env.REPORT_PROVIDER_TOKEN, labels, timeoutMs: 20000,
  };
}

async function post(url, headers, body, timeoutMs, limit) {
  const response = await fetch(url, {
    method: "POST", signal: AbortSignal.timeout(timeoutMs), redirect: "error",
    headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error("Request failed.");
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw new SyntaxError("Invalid response.");
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function runOnce(settings) {
  const headers = { "x-service-token": settings.serviceToken };
  const { job, disabled } = await post(settings.api + "/claim", headers, settings.labels, 5000, 1500000);
  if (!job) return disabled ? "disabled" : "idle";
  const { input, ...receipt } = job;
  let output;
  try {
    // Never send the service credential, claim or database identifiers to the provider.
    if (settings.demo) {
      output = { reports: await settings.demo.generate(input) };
    } else {
      const result = await post(settings.provider, {
        authorization: "Bearer " + settings.providerToken,
        "idempotency-key": job.input_hash,
      }, { ...input, ...settings.labels }, settings.timeoutMs, 82000);
      output = { reports: result?.reports ?? {} };
    }
  } catch (err) {
    output = err instanceof IncompleteDraftsError
      ? { error_code: "incomplete_output", incomplete: err.details }
      : { error_code: ["AbortError", "TimeoutError"].includes(err.name) ? "provider_timeout"
        : err instanceof SyntaxError ? "invalid_output" : "provider_unavailable" };
  }
  const result = await post(settings.api, headers, { ...receipt, ...output }, 5000, 10000);
  return result.execution.status;
}

async function main() {
  require("dotenv").config({ path: require("node:path").join(__dirname, "../.env"), quiet: true });
  if (process.env.AGENT_DISPATCH_ENABLED !== "true") {
    console.info("[report-worker] disabled");
    return;
  }
  const settings = config(process.env);
  const once = process.argv.includes("--once");
  do {
    try {
      const state = await runOnce(settings);
      if (state !== "idle") console.info("[report-worker]", state);
      if (state === "disabled") return;
    } catch {
      // Never log network errors, bodies, URLs, authorization headers or claims.
      console.error("[report-worker] Request failed. Outstanding claims recover on expiry.");
      if (once) process.exitCode = 1;
    }
    if (!once) await sleep(10000);
  } while (!once);
}

if (require.main === module) main().catch(() => {
  console.error("[report-worker] Check worker configuration.");
  process.exitCode = 1;
});

module.exports = { config, runOnce };
