#!/usr/bin/env node
/**
 * Safe, bounded, non-destructive live provider verification for Medora CI.
 *
 * Policy:
 * - Qdrant Cloud: MANDATORY read-only metadata check (zero writes/mutations).
 * - Groq API: MANDATORY auth & connectivity check (/models + 1 bounded synthetic prompt).
 *             Transient 429/5xx on completion after valid /models auth is reported as WARN.
 * - OpenRouter API: MANDATORY auth check (/auth/key); free-tier (:free) completion
 *                   transient 429/502/503/504 is reported as WARN (non-blocking),
 *                   while 401/403 or invalid model 400/404 fails.
 * - Gemini API: OPTIONAL fallback provider when LLM_PROVIDER != "gemini";
 *               reports real status (PASS / WARN / misconfigured) without blocking
 *               unless Gemini is selected as primary.
 *
 * Never prints API keys, Authorization headers, or raw secrets.
 */
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const results = [];
const failures = [];
const MAX_REQUESTS = 8;
let requestCount = 0;

function qdrantCloudUrl(raw) {
  const parsed = new URL(raw);
  if (
    parsed.protocol !== "https:" ||
    !parsed.hostname.endsWith(".cloud.qdrant.io") ||
    !["", "443", "6333"].includes(parsed.port) ||
    !["", "/"].includes(parsed.pathname) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error("Untrusted Qdrant endpoint");
  }
  return parsed.href.replace(/\/$/, "");
}

function openRouterBaseUrl(raw) {
  const parsed = new URL(raw);
  if (
    parsed.protocol !== "https:" ||
    parsed.hostname !== "openrouter.ai" ||
    !["", "443"].includes(parsed.port) ||
    !["/api/v1", "/api/v1/"].includes(parsed.pathname) ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error("Untrusted OpenRouter endpoint");
  }
  return parsed.href.replace(/\/$/, "");
}

function httpDescription(status) {
  if (status === 401 || status === 403) return `invalid credentials (HTTP ${status})`;
  if (status === 429) return "provider rate limited the request (HTTP 429)";
  if (status >= 500) return `provider unavailable (HTTP ${status})`;
  return `HTTP ${status}`;
}

function record(provider, policy, status, detail) {
  results.push({ provider, policy, status, detail });
  console.log(`[${status}] ${provider} (${policy}): ${detail}`);
}

async function safeFetch(url, options = {}, timeoutMs = 15000) {
  if (requestCount >= MAX_REQUESTS) {
    throw new Error("Live-provider request budget exceeded");
  }
  requestCount += 1;
  const started = performance.now();
  const res = await fetch(url, {
    ...options,
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  const latencyMs = Math.round(performance.now() - started);
  const text = await res.text().catch(() => "");
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, ok: res.ok, latencyMs, json };
}

async function verifyQdrant() {
  const url = (process.env.QDRANT_URL || "").trim().replace(/\/+$/, "");
  const key = (process.env.QDRANT_API_KEY || "").trim();
  const collection = (process.env.COLLECTION_NAME || "").trim();

  if (!url || !key) {
    failures.push("Qdrant Cloud: missing QDRANT_URL or QDRANT_API_KEY");
    record("Qdrant Cloud", "Mandatory (read-only)", "FAIL", "Missing QDRANT_URL or QDRANT_API_KEY");
    return;
  }

  let trustedUrl;
  try {
    trustedUrl = qdrantCloudUrl(url);
  } catch {
    failures.push("Qdrant Cloud: QDRANT_URL is not a trusted HTTPS Qdrant Cloud endpoint");
    record("Qdrant Cloud", "Mandatory (read-only)", "FAIL", "Rejected untrusted QDRANT_URL; no request was sent");
    return;
  }
  if (!collection) {
    failures.push("Qdrant Cloud: missing COLLECTION_NAME");
    record("Qdrant Cloud", "Mandatory (read-only)", "FAIL", "Missing COLLECTION_NAME");
    return;
  }

  try {
    const listRes = await safeFetch(`${trustedUrl}/collections`, {
      method: "GET",
      headers: { "api-key": key },
    });
    if (!listRes.ok) {
      failures.push(`Qdrant Cloud /collections ${httpDescription(listRes.status)}`);
      record("Qdrant Cloud", "Mandatory (read-only)", "FAIL", `/collections ${httpDescription(listRes.status)} (${listRes.latencyMs}ms)`);
      return;
    }

    const colRes = await safeFetch(`${trustedUrl}/collections/${encodeURIComponent(collection)}`, {
      method: "GET",
      headers: { "api-key": key },
    });
    if (colRes.ok) {
      record(
        "Qdrant Cloud",
        "Mandatory (read-only)",
        "PASS",
        `Connected; configured collection is accessible (${colRes.latencyMs}ms)`,
      );
    } else if (colRes.status === 404) {
      record(
        "Qdrant Cloud",
        "Mandatory (read-only)",
        "WARN",
        `Cluster reachable (/collections 200), but configured collection returned 404 (${colRes.latencyMs}ms)`,
      );
    } else {
      failures.push(`Qdrant Cloud collection check ${httpDescription(colRes.status)}`);
      record(
        "Qdrant Cloud",
        "Mandatory (read-only)",
        "FAIL",
        `Configured collection ${httpDescription(colRes.status)} (${colRes.latencyMs}ms)`,
      );
    }
  } catch (err) {
    failures.push(`Qdrant Cloud request error: ${err.name || "Error"}`);
    record("Qdrant Cloud", "Mandatory (read-only)", "FAIL", `Network/timeout error (${err.name || "Error"})`);
  }
}

async function verifyGroq() {
  const key = (process.env.GROQ_API_KEY || "").trim();
  const baseUrl = "https://api.groq.com/openai/v1";
  // Groq shut down llama-3.3-70b-versatile for free/developer tiers on
  // 2026-08-16; openai/gpt-oss-120b is the current production replacement.
  const model = (process.env.LLM_MODEL || "").trim() || "openai/gpt-oss-120b";

  if (!key) {
    failures.push("Groq API: missing GROQ_API_KEY");
    record("Groq API", "Mandatory", "FAIL", "Missing GROQ_API_KEY");
    return;
  }

  try {
    const modelsRes = await safeFetch(`${baseUrl}/models`, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!modelsRes.ok) {
      failures.push(`Groq API /models ${httpDescription(modelsRes.status)}`);
      record("Groq API", "Mandatory", "FAIL", `/models ${httpDescription(modelsRes.status)} (${modelsRes.latencyMs}ms)`);
      return;
    }

    if (!Array.isArray(modelsRes.json?.data) || !modelsRes.json.data.some((item) => item?.id === model)) {
      failures.push("Groq API: configured LLM_MODEL is not available");
      record("Groq API", "Mandatory", "FAIL", "/models returned 200, but configured LLM_MODEL was not listed");
      return;
    }

    const chatRes = await safeFetch(
      `${baseUrl}/chat/completions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: "Reply with the single word OK." }],
          max_tokens: 16,
          temperature: 0,
        }),
      },
      20000,
    );

    if (chatRes.ok) {
      record(
        "Groq API",
        "Mandatory",
        "PASS",
        `/models 200; configured model listed; bounded synthetic completion 200 (${chatRes.latencyMs}ms)`,
      );
    } else if ([429, 502, 503, 504].includes(chatRes.status)) {
      record(
        "Groq API",
        "Mandatory",
        "WARN",
        `Auth verified (/models 200); bounded completion transiently unavailable: ${httpDescription(chatRes.status)} (${chatRes.latencyMs}ms)`,
      );
    } else {
      failures.push(`Groq API completion ${httpDescription(chatRes.status)}`);
      record("Groq API", "Mandatory", "FAIL", `Completion ${httpDescription(chatRes.status)} (${chatRes.latencyMs}ms)`);
    }
  } catch (err) {
    failures.push(`Groq API request error: ${err.name || "Error"}`);
    record("Groq API", "Mandatory", "FAIL", `Network/timeout error (${err.name || "Error"})`);
  }
}

async function verifyOpenRouter() {
  const key = (process.env.OPENROUTER_API_KEY || "").trim();
  const baseUrl = (process.env.OPENROUTER_BASE_URL || "").trim().replace(/\/+$/, "");
  const model = (process.env.OPENROUTER_MODEL || "").trim();
  const llmProvider = (process.env.LLM_PROVIDER || "").trim().toLowerCase();
  const policy = llmProvider === "openrouter" ? "Mandatory auth (free-tier non-blocking)" : "Optional";

  if (!key || !baseUrl || !model) {
    const msg = "Missing OPENROUTER_API_KEY, OPENROUTER_BASE_URL, or OPENROUTER_MODEL";
    if (llmProvider === "openrouter") failures.push(`OpenRouter: ${msg}`);
    record("OpenRouter API", policy, llmProvider === "openrouter" ? "FAIL" : "WARN", msg);
    return;
  }

  let trustedBaseUrl;
  try {
    trustedBaseUrl = openRouterBaseUrl(baseUrl);
  } catch {
    const msg = "OPENROUTER_BASE_URL is not the trusted HTTPS OpenRouter API endpoint";
    if (llmProvider === "openrouter") failures.push(`OpenRouter: ${msg}`);
    record("OpenRouter API", policy, llmProvider === "openrouter" ? "FAIL" : "WARN", `${msg}; no request was sent`);
    return;
  }

  try {
    const authRes = await safeFetch(`${trustedBaseUrl}/auth/key`, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!authRes.ok) {
      failures.push(`OpenRouter /auth/key ${httpDescription(authRes.status)}`);
      record("OpenRouter API", policy, "FAIL", `/auth/key ${httpDescription(authRes.status)} (${authRes.latencyMs}ms)`);
      return;
    }

    const chatRes = await safeFetch(
      `${trustedBaseUrl}/chat/completions`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [{ role: "user", content: "Reply with the single word OK." }],
          max_tokens: 16,
          temperature: 0,
        }),
      },
      25000,
    );

    if (chatRes.ok) {
      record(
        "OpenRouter API",
        policy,
        "PASS",
        `/auth/key 200; configured model synthetic completion 200 (${chatRes.latencyMs}ms)`,
      );
    } else if ([429, 502, 503, 504].includes(chatRes.status)) {
      record(
        "OpenRouter API",
        policy,
        "WARN",
        `Auth verified (/auth/key 200); configured model transiently unavailable: ${httpDescription(chatRes.status)} (${chatRes.latencyMs}ms)`,
      );
    } else {
      failures.push(`OpenRouter configured-model completion ${httpDescription(chatRes.status)}`);
      record(
        "OpenRouter API",
        policy,
        "FAIL",
        `/auth/key 200, configured-model completion ${httpDescription(chatRes.status)} (${chatRes.latencyMs}ms)`,
      );
    }
  } catch (err) {
    if (llmProvider === "openrouter") {
      failures.push(`OpenRouter request error: ${err.name || "Error"}`);
      record("OpenRouter API", policy, "FAIL", `Network/timeout error during bounded probe (${err.name || "Error"})`);
    } else {
      record("OpenRouter API", policy, "WARN", `Network/timeout error (${err.name || "Error"})`);
    }
  }
}

async function verifyGemini() {
  const key = (process.env.GEMINI_API_KEY || "").trim();
  const configuredFallback = (process.env.GEMINI_FALLBACK_MODEL || "").trim();
  const llmProvider = (process.env.LLM_PROVIDER || "").trim().toLowerCase();
  const isPrimary = llmProvider === "gemini";
  const policy = isPrimary ? "Mandatory (primary)" : "Optional (fallback)";

  if (!key) {
    if (isPrimary) failures.push("Gemini API: missing GEMINI_API_KEY while LLM_PROVIDER=gemini");
    record("Gemini API", policy, isPrimary ? "FAIL" : "WARN", "GEMINI_API_KEY not configured");
    return;
  }

  const misconfiguredFallback = !configuredFallback || configuredFallback === "GEMINI_FALLBACK_MODEL";
  const modelToTest = misconfiguredFallback ? "gemini-2.5-flash" : configuredFallback;

  try {
    const modelsRes = await safeFetch("https://generativelanguage.googleapis.com/v1beta/models", {
      method: "GET",
      headers: { "x-goog-api-key": key },
    });
    if (!modelsRes.ok) {
      const statusLabel = isPrimary ? "FAIL" : "WARN";
      if (isPrimary) failures.push(`Gemini API /v1beta/models returned HTTP ${modelsRes.status}`);
      record("Gemini API", policy, statusLabel, `/v1beta/models ${httpDescription(modelsRes.status)} (${modelsRes.latencyMs}ms)`);
      return;
    }

    const modelListed = Array.isArray(modelsRes.json?.models) &&
      modelsRes.json.models.some((item) => item?.name === `models/${modelToTest}`);
    if (!modelListed) {
      const statusLabel = isPrimary ? "FAIL" : "WARN";
      if (isPrimary) failures.push("Gemini API: configured model is not available");
      record("Gemini API", policy, statusLabel, "/v1beta/models returned 200, but the configured model was not listed");
      return;
    }

    const chatRes = await safeFetch(
      "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: modelToTest,
          messages: [{ role: "user", content: "Reply with the single word OK." }],
          max_tokens: 16,
          temperature: 0,
        }),
      },
      20000,
    );

    const note = misconfiguredFallback
      ? ` (Note: GEMINI_FALLBACK_MODEL var is "${configuredFallback || "empty"}", probed "${modelToTest}")`
      : "";

    if (chatRes.ok) {
      record(
        "Gemini API",
        policy,
        misconfiguredFallback ? "WARN" : "PASS",
        `/v1beta/models 200; configured model listed; bounded synthetic completion 200 (${chatRes.latencyMs}ms)${note}`,
      );
    } else if ([429, 502, 503, 504].includes(chatRes.status)) {
      record(
        "Gemini API",
        policy,
        "WARN",
        `Key accepted (/models 200); completion transiently unavailable: ${httpDescription(chatRes.status)} (${chatRes.latencyMs}ms)${note}`,
      );
    } else {
      if (isPrimary) failures.push(`Gemini API completion returned HTTP ${chatRes.status}`);
      record(
        "Gemini API",
        policy,
        isPrimary ? "FAIL" : "WARN",
        `Completion ${httpDescription(chatRes.status)} (${chatRes.latencyMs}ms)${note}`,
      );
    }
  } catch (err) {
    if (isPrimary) failures.push(`Gemini API request error: ${err.name || "Error"}`);
    record("Gemini API", policy, isPrimary ? "FAIL" : "WARN", `Network/timeout error (${err.name || "Error"})`);
  }
}

async function main() {
  console.log("=== Safe Live Provider Verification (bounded, synthetic, non-destructive) ===");
  await verifyQdrant();
  await verifyGroq();
  await verifyOpenRouter();
  await verifyGemini();

  if (process.env.GITHUB_STEP_SUMMARY) {
    const lines = [
      "### Live Provider Verification (Bounded & Non-Destructive)",
      "",
      "| Provider | Policy | Status | Details |",
      "|---|---|---|---|",
      ...results.map((r) => `| ${r.provider} | ${r.policy} | ${r.status} | ${r.detail} |`),
      "",
    ];
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  }

  if (failures.length) {
    console.error(`\nFAIL: ${failures.length} mandatory live provider check(s) failed:`);
    for (const f of failures) console.error(`- ${f}`);
    process.exit(1);
  }
  console.log(`\nPASS: live provider verification completed within documented mandatory/optional policy (${requestCount}/${MAX_REQUESTS} requests).`);
}

export { main, openRouterBaseUrl, qdrantCloudUrl, safeFetch };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(() => {
    console.error("FAIL: live provider verification could not complete safely.");
    process.exitCode = 1;
  });
}
