const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { randomUUID } = require("node:crypto");
const colab = require("../services/colabDemo");
const worker = require("../scripts/report-worker");
const fixture = require("./helpers/colabFixture");
const wav = readFileSync(require.resolve("./fixtures/synthetic-speech.wav"));
const env = { NODE_ENV: "test", MEDORA_COLAB_DEMO: "1", REMOTE_STT_URL: "https://demo.trycloudflare.com/",
  AGENT_SERVICE_TOKEN: randomUUID(), AGENT_API_URL: "http://127.0.0.1:5000/api/internal/agents/reports" };
const input = { schema: "report-dispatch-v1", content: colab.DEMO_TEXTS[0], format: "plain_text", language: "en" };

test("demo requires explicit non-production mode, bare HTTPS tunnel and loopback worker", () => {
  for (const patch of [{ MEDORA_COLAB_DEMO: "" }, { NODE_ENV: "production" }, { NODE_ENV: undefined },
    { AGENT_API_URL: "https://remote.example/api" }, { AGENT_SERVICE_TOKEN: "" }]) {
    assert.throws(() => worker.config({ ...env, ...patch }));
  }
  for (const url of ["", "http://demo.trycloudflare.com", "https://demo.trycloudflare.com.attacker.net",
    "https://user@demo.trycloudflare.com", "https://127.0.0.1", env.REMOTE_STT_URL + "transcribe",
    env.REMOTE_STT_URL + "?token=x", "https://colab.research.google.com/drive/demo"]) {
    assert.throws(() => colab.client({ ...env, REMOTE_STT_URL: url }));
  }
});

test("health distinguishes speech-only and rejects incompatible services", async t => {
  const data = fixture.health();
  t.mock.method(global, "fetch", async (url, init) => {
    assert.equal(url, env.REMOTE_STT_URL + "health");
    assert.equal(init.redirect, "error");
    assert.equal(init.credentials, "omit");
    return Response.json(data);
  });
  const provider = colab.client(env);
  assert.deepEqual(await provider.health(), { speech: true, reports: true });
  data.groq_key_configured = false;
  assert.equal((await provider.health()).reports, false);
  data.model = "other";
  await assert.rejects(provider.health(), SyntaxError);
});

test("speech sends only the pinned WAV and language and rejects wrong or empty recognition", async t => {
  const data = fixture.speech();
  const calls = t.mock.method(global, "fetch", async (url, init) => {
    assert.equal(url, env.REMOTE_STT_URL + "transcribe");
    assert.equal(init.method, "POST");
    assert.equal(init.headers, undefined);
    assert.equal(init.redirect, "error");
    assert.deepEqual([...init.body.keys()], ["file", "language"]);
    assert.equal(init.body.get("language"), "en");
    assert.deepEqual(Buffer.from(await init.body.get("file").arrayBuffer()), wav);
    return Response.json(data);
  });
  const provider = colab.client(env);
  await assert.rejects(provider.recognize(wav.subarray(0, 1024)));
  assert.equal(calls.mock.callCount(), 0);
  assert.equal((await provider.recognize(wav)).content, input.content);
  for (const changes of [{ language: "ar" }, { duration: 800 }, { model: "other" },
    { segments: [] }, { segments: [{ start: 0, end: 1, text: "unexpected" }] }]) {
    Object.assign(data, fixture.speech(), changes);
    await assert.rejects(provider.recognize(wav), SyntaxError);
  }
});

test("Agent 1 sees only the approved fixture and returns exactly two unapproved drafts", async t => {
  const data = fixture.reports();
  data.report_1.follow_up.publish = "untrusted";
  const calls = t.mock.method(global, "fetch", async (url, init) => {
    assert.equal(url, env.REMOTE_STT_URL + "generate-reports");
    assert.deepEqual(init.headers, { "content-type": "application/json" });
    assert.deepEqual(JSON.parse(init.body), { transcript: input.content });
    return Response.json(data);
  });
  const provider = colab.client(env);
  for (const patch of [{ language: "ar" }, { content: "private-marker" }, { format: "json" }]) {
    await assert.rejects(provider.generate({ ...input, ...patch }), SyntaxError);
  }
  assert.equal(calls.mock.callCount(), 0);
  const reports = await provider.generate({ ...input, claim_token: "private-marker" });
  assert.deepEqual(Object.keys(reports), ["report_1_patient_summary", "report_2_structured_profile"]);
  assert.doesNotMatch(JSON.stringify(reports), /untrusted|approved_at|rag_ingest|publish/);
  for (const patch of [{ report_3: {} }, { transcript: "different" }, { report_2: null },
    { report_1: { ...data.report_1, required_tests: [{}] } },
    { report_2: { ...data.report_2, chief_complaint: null, treatment_plan: null } }]) {
    for (const key of Object.keys(data)) delete data[key];
    Object.assign(data, fixture.reports(), patch);
    await assert.rejects(provider.generate(input), SyntaxError);
  }
});

test("expired tunnels, oversized bodies and malformed responses fail without leaking provider content", async t => {
  for (const response of [new Response("private-marker", { status: 503 }), Response.json("x".repeat(9000)),
    new Response("private-marker", { headers: { "content-type": "application/json" } }), new Response("<html>")]) {
    const mock = t.mock.method(global, "fetch", async () => response);
    await assert.rejects(colab.client(env).health(), e => !e.message.includes("private-marker"));
    mock.mock.restore();
  }
});
