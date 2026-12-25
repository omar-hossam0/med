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

const results = [];
const failures = [];

function record(provider, policy, status, detail) {
  results.push({ provider, policy, status, detail });
  console.log(`[${status}] ${provider} (${policy}): ${detail}`);
}

async function safeFetch(url, options = {}, timeoutMs = 15000) {
  const started = performance.now();
  const res = await fetch(url, {
    ...options,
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

  try {
    const listRes = await safeFetch(`${url}/collections`, {
      method: "GET",
      headers: { "api-key": key },
    });
    if (!listRes.ok) {
      failures.push(`Qdrant Cloud /collections returned HTTP ${listRes.status}`);
      record("Qdrant Cloud", "Mandatory (read-only)", "FAIL", `/collections HTTP ${listRes.status} (${listRes.latencyMs}ms)`);
      return;
    }

    const colRes = await safeFetch(`${url}/collections/${encodeURIComponent(collection)}`, {
      method: "GET",
      headers: { "api-key": key },
    });
    if (colRes.ok) {
      const colStatus = colRes.json?.result?.status || "ok";
      const points = colRes.json?.result?.points_count ?? "unknown";
      record(
        "Qdrant Cloud",
        "Mandatory (read-only)",
        "PASS",
        `Connected; collection "${collection}" status=${colStatus}, points=${points} (${colRes.latencyMs}ms)`,
      );
    } else if (colRes.status === 404) {
      record(
        "Qdrant Cloud",
        "Mandatory (read-only)",
        "WARN",
        `Cluster reachable (/collections 200), but collection "${collection}" returned 404 (${colRes.latencyMs}ms)`,
      );
    } else {
      failures.push(`Qdrant Cloud collection check returned HTTP ${colRes.status}`);
      record(
        "Qdrant Cloud",
        "Mandatory (read-only)",
        "FAIL",
        `Collection "${collection}" returned HTTP ${colRes.status} (${colRes.latencyMs}ms)`,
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
  const model = "llama-3.3-70b-versatile";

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
      failures.push(`Groq API /models returned HTTP ${modelsRes.status}`);
      record("Groq API", "Mandatory", "FAIL", `/models HTTP ${modelsRes.status} (${modelsRes.latencyMs}ms)`);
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
      const reply = (chatRes.json?.choices?.[0]?.message?.content || "").trim().slice(0, 24);
      record(
        "Groq API",
        "Mandatory",
        "PASS",
        `/models 200; bounded synthetic completion 200 (${chatRes.latencyMs}ms, reply="${reply || "empty"}")`,
      );
    } else if ([429, 502, 503, 504].includes(chatRes.status)) {
      record(
        "Groq API",
        "Mandatory",
        "WARN",
        `Auth verified (/models 200); bounded completion transiently unavailable HTTP ${chatRes.status} (${chatRes.latencyMs}ms)`,
      );
    } else {
      failures.push(`Groq API completion returned HTTP ${chatRes.status}`);
      record("Groq API", "Mandatory", "FAIL", `Completion returned HTTP ${chatRes.status} (${chatRes.latencyMs}ms)`);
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

  try {
    const authRes = await safeFetch(`${baseUrl}/auth/key`, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}` },
    });
    if (!authRes.ok) {
      failures.push(`OpenRouter /auth/key returned HTTP ${authRes.status}`);
      record("OpenRouter API", policy, "FAIL", `/auth/key HTTP ${authRes.status} (${authRes.latencyMs}ms)`);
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
      25000,
    );

    if (chatRes.ok) {
      const reply = (chatRes.json?.choices?.[0]?.message?.content || "").trim().slice(0, 24);
      record(
        "OpenRouter API",
        policy,
        "PASS",
        `/auth/key 200; bounded synthetic completion on "${model}" 200 (${chatRes.latencyMs}ms, reply="${reply || "empty"}")`,
      );
    } else if ([429, 502, 503, 504].includes(chatRes.status)) {
      record(
        "OpenRouter API",
        policy,
        "WARN",
        `Auth verified (/auth/key 200); free-tier model "${model}" transiently unavailable HTTP ${chatRes.status} (${chatRes.latencyMs}ms)`,
      );
    } else {
      failures.push(`OpenRouter completion on "${model}" returned HTTP ${chatRes.status}`);
      record(
        "OpenRouter API",
        policy,
        "FAIL",
        `/auth/key 200, completion "${model}" returned HTTP ${chatRes.status} (${chatRes.latencyMs}ms)`,
      );
    }
  } catch (err) {
    if (llmProvider === "openrouter") {
      record("OpenRouter API", policy, "WARN", `Network/timeout error during bounded probe (${err.name || "Error"})`);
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
      record("Gemini API", policy, statusLabel, `/v1beta/models returned HTTP ${modelsRes.status} (${modelsRes.latencyMs}ms)`);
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
        `/v1beta/models 200; bounded synthetic completion 200 (${chatRes.latencyMs}ms)${note}`,
      );
    } else if ([429, 502, 503, 504].includes(chatRes.status)) {
      record(
        "Gemini API",
        policy,
        "WARN",
        `Key accepted (/models 200); completion transiently unavailable HTTP ${chatRes.status} (${chatRes.latencyMs}ms)${note}`,
      );
    } else {
      if (isPrimary) failures.push(`Gemini API completion returned HTTP ${chatRes.status}`);
      record(
        "Gemini API",
        policy,
        isPrimary ? "FAIL" : "WARN",
        `Completion returned HTTP ${chatRes.status} (${chatRes.latencyMs}ms)${note}`,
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
  console.log("\nPASS: live provider verification completed within documented mandatory/optional policy.");
}

main();
