import assert from "node:assert/strict";
import { test } from "node:test";
import { openRouterBaseUrl, qdrantCloudUrl, safeFetch } from "./verify-live-providers.mjs";

test("Qdrant probe accepts only trusted HTTPS cloud endpoints", () => {
  assert.equal(
    qdrantCloudUrl("https://cluster.us-east-1-0.aws.cloud.qdrant.io:6333/"),
    "https://cluster.us-east-1-0.aws.cloud.qdrant.io:6333",
  );
  assert.throws(() => qdrantCloudUrl("http://cluster.cloud.qdrant.io:6333"));
  assert.throws(() => qdrantCloudUrl("https://attacker.example"));
  assert.throws(() => qdrantCloudUrl("https://user:pass@cluster.cloud.qdrant.io"));
});

test("OpenRouter probe accepts only the trusted HTTPS API endpoint", () => {
  assert.equal(
    openRouterBaseUrl("https://openrouter.ai/api/v1/"),
    "https://openrouter.ai/api/v1",
  );
  assert.throws(() => openRouterBaseUrl("http://openrouter.ai/api/v1"));
  assert.throws(() => openRouterBaseUrl("https://attacker.example/api/v1"));
  assert.throws(() => openRouterBaseUrl("https://openrouter.ai/api/v1?redirect=elsewhere"));
});

test("provider requests reject redirects before following them", async () => {
  const originalFetch = globalThis.fetch;
  let redirectMode;
  globalThis.fetch = async (_url, options) => {
    redirectMode = options.redirect;
    return new Response("{}", { status: 200 });
  };

  try {
    const response = await safeFetch("https://api.groq.com/openai/v1/models");
    assert.equal(response.status, 200);
    assert.equal(redirectMode, "error");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
