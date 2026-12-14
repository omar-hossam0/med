const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const http = require("node:http");
const { once } = require("node:events");
const { requireServiceAuth } = require("../middleware/serviceAuth");
const { jobIdentity, validDrafts } = require("../services/reportDispatch");
const { config, runOnce } = require("../scripts/report-worker");

const labels = { REPORT_PROVIDER: "synthetic", REPORT_MODEL: "fixture", REPORT_MODEL_VERSION: "1",
  REPORT_PROMPT_VERSION: "v1", REPORT_PROVIDER_TOKEN: randomUUID(), AGENT_SERVICE_TOKEN: randomUUID() };
const reports = { report_1_patient_summary: { text: "synthetic summary" },
  report_2_structured_profile: { treatment_plan: "Review the synthetic log." } };

test("agent authentication rejects absent, placeholder and incorrect secrets", t => {
  const old = process.env.AGENT_SERVICE_TOKEN;
  t.after(() => {
    if (old === undefined) delete process.env.AGENT_SERVICE_TOKEN;
    else process.env.AGENT_SERVICE_TOKEN = old;
  });
  function check(value) {
    let result;
    requireServiceAuth({ get: () => value }, {}, err => { result = err?.statusCode || 200; });
    return result;
  }
  delete process.env.AGENT_SERVICE_TOKEN;
  assert.equal(check(""), 503);
  for (const value of ["  ", "CHANGE_ME", "replace-me-with-token", "your_service_token", "x".repeat(50)]) {
    process.env.AGENT_SERVICE_TOKEN = value;
    assert.equal(check(value), 503);
  }
  process.env.AGENT_SERVICE_TOKEN = randomUUID();
  assert.equal(check(randomUUID()), 401);
  assert.equal(check(process.env.AGENT_SERVICE_TOKEN), 200);
});

test("agent errors never log a query token or a provider narrative", t => {
  const logged = [];
  t.mock.method(console, "error", (...args) => logged.push(args));
  const errorHandler = require("../middleware/errorHandler");
  let response;
  errorHandler(new Error("private-marker"), { method: "POST", originalUrl: "/api/internal/agents/reports?token=private-marker" },
    { status() { return this; }, json(value) { response = value; } }, () => {});
  assert.equal(JSON.stringify([logged, response]).includes("private-marker"), false);
});

test("logical identity separates changed inputs, source versions and regeneration", () => {
  const row = { id: randomUUID(), consultation_id: randomUUID(), content: "synthetic" };
  const first = jobIdentity(row, "initial");
  assert.deepEqual(first, jobIdentity(row, "initial"));
  assert.notEqual(first.key, jobIdentity(row, randomUUID()).key);
  assert.notEqual(first.key, jobIdentity({ ...row, id: randomUUID() }, "initial").key);
  assert.notEqual(first.hash, jobIdentity({ ...row, content: "changed" }, "initial").hash);
});

test("rejects missing, unapproved types and attempted review metadata in the draft envelope", () => {
  assert.equal(validDrafts(reports), true);
  for (const invalid of [null, {}, { ...reports, report_3_medical_report: {} },
    { ...reports, report_2_structured_profile: {} },
    { ...reports, report_2_structured_profile: { generated: false, sections: [] } },
    { ...reports, report_2_structured_profile: { chief_complaint: null, full_report_text: "Placeholder" } },
    { ...reports, report_1_patient_summary: { review_decision: "approved" } }]) {
    assert.equal(validDrafts(invalid), false);
  }
});

test("worker requires separate credentials, protected transport and version labels", () => {
  const env = { ...labels, REPORT_PROVIDER_URL: "https://provider.example/fixture" };
  for (const override of [{ REPORT_PROVIDER_TOKEN: labels.AGENT_SERVICE_TOKEN },
    { REPORT_PROVIDER_TOKEN: "CHANGE_ME" }, { REPORT_MODEL_VERSION: "" },
    { REPORT_PROVIDER_URL: "http://provider.example/" }, { AGENT_API_URL: "https://service.example/?secret=marker" }]) {
    assert.throws(() => config({ ...env, ...override }));
  }
});

for (const outcome of ["succeeded", "provider_timeout", "provider_unavailable", "invalid_output"]) {
  test("local synthetic HTTP worker handles " + outcome + " without forwarding receipt credentials", async t => {
    const requests = [];
    const server = http.createServer(async (req, res) => {
      const parts = [];
      for await (const chunk of req) parts.push(chunk);
      const body = JSON.parse(Buffer.concat(parts).toString());
      requests.push({ path: req.url, body, headers: req.headers });
      if (req.url === "/reports/claim") {
        res.end(JSON.stringify({ job: { execution_id: randomUUID(), claim_token: randomUUID(),
          input_hash: "fixture", input: { content: "private-marker", schema: "report-dispatch-v1" } } }));
      } else if (req.url === "/provider") {
        if (outcome === "provider_timeout") return;
        if (outcome === "provider_unavailable") res.writeHead(503);
        res.end(outcome === "invalid_output" ? "{" : JSON.stringify({ reports }));
      } else res.end(JSON.stringify({ execution: { status: body.error_code || "succeeded" } }));
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => { server.close(); server.closeAllConnections(); });
    const host = "http://127.0.0.1:" + server.address().port;
    const settings = config({ ...labels, AGENT_API_URL: host + "/reports", REPORT_PROVIDER_URL: host + "/provider" });
    if (outcome === "provider_timeout") settings.timeoutMs = 200;
    assert.equal(await runOnce(settings), outcome);
    assert.deepEqual(requests.map(r => r.path), ["/reports/claim", "/provider", "/reports"]);
    const [, provider, receipt] = requests;
    assert.ok(provider.headers.authorization === "Bearer " + labels.REPORT_PROVIDER_TOKEN);
    assert.equal(provider.headers["x-service-token"], undefined);
    assert.equal(provider.body.content, "private-marker");
    assert.equal(provider.body.claim_token, undefined);
    assert.equal(provider.body.execution_id, undefined);
    assert.equal(receipt.headers.authorization, undefined);
    assert.equal(receipt.body.input, undefined);
    assert.equal(JSON.stringify(receipt.body).includes("private-marker"), false);
    if (outcome === "succeeded") assert.deepEqual(receipt.body.reports, reports);
  });
}
