/** Integration tests. Only run with the disposable-target guard enabled. */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const http = require("node:http");
const { once } = require("node:events");
const execFile = require("node:util").promisify(require("node:child_process").execFile);
const pool = require("../config/db");
const fixtures = require("./helpers/fixtures");
const dispatch = require("../services/reportDispatch");
const worker = require("../scripts/report-worker");

describe("Durable report dispatch", { skip: !fixtures.DB_ENABLED }, () => {
  let server, baseUrl, refs, patient, doctor, session, provider, env, seq = 0;
  const token = randomUUID(), users = [], sessions = [];
  const originalToken = process.env.AGENT_SERVICE_TOKEN;
  const originalEnabled = process.env.AGENT_DISPATCH_ENABLED;
  const path = "/api/internal/agents/reports";
  const marker = "private-fixture-" + randomUUID();
  const reports = { report_1_patient_summary: { text: "synthetic summary" },
    report_2_structured_profile: { text: "synthetic profile" } };
  const send = (url, body) => fixtures.api(baseUrl, "/api/doctor/" + url,
    { method: body ? "POST" : "GET", session, body });
  const internal = (suffix, body) => fixtures.api(baseUrl, path + suffix,
    { method: "POST", headers: { "x-service-token": token }, body });
  async function claim() {
    const result = await internal("/claim", worker.config(env).labels);
    assert.equal(result.status, 200);
    return result.body.job;
  }
  const receipt = ({ input, ...ids }) => ({ ...ids, reports });
  const attempts = async id => (await pool.query(
    "SELECT * FROM agent_executions WHERE consultation_id=$1 ORDER BY created_at,attempt_number", [id])).rows;
  const versions = async id => (await pool.query(
    `SELECT rv.* FROM report_versions rv JOIN medical_reports mr ON mr.id=rv.report_id
      WHERE mr.consultation_id=$1 ORDER BY rv.version_number`, [id])).rows;
  async function workflow(id) {
    const result = await send("consultations/" + id + "/workflow");
    assert.equal(result.status, 200);
    return result.body.reportGeneration;
  }
  async function visit({ consent = true, decision = "approved" } = {}) {
    const at = new Date(Date.now() + (++seq * 86400000));
    const { rows: [a] } = await pool.query(
      `INSERT INTO appointments
         (patient_user_id,doctor_user_id,specialty_id,clinic_location_id,consultation_type,status,
          scheduled_start_at,scheduled_end_at,confirmed_at,confirmed_by_user_id,booked_by_user_id,version)
       VALUES ($1,$2,$3,$4,'in_person','confirmed',$5,$6,now(),$2,$2,1) RETURNING id`,
      [patient.id,doctor.id,refs.specialtyId,refs.locationId,at,new Date(at.getTime()+1800000)]);
    const { rows: [{ id }] } = await pool.query(
      `INSERT INTO consultations (appointment_id,patient_user_id,doctor_user_id,status,started_at)
       VALUES ($1,$2,$3,'in_progress',now()) RETURNING id`, [a.id,patient.id,doctor.id]);
    let consentId;
    if (consent) {
      const grant = await send("consultations/" + id + "/consents", {
        consent_type: "ai_assisted_documentation", status: "granted", method: "written",
      });
      assert.equal(grant.status, 201);
      consentId = grant.body.consent.id;
    }
    const tx = await send("transcripts", { consultation_id: id, content: marker });
    assert.equal(tx.status, 201);
    const version = tx.body.version.id;
    const result = await send("transcript-versions/" + version + "/review", { decision });
    assert.equal(result.status, 200);
    return { id, version, consentId };
  }

  before(async () => {
    process.env.AGENT_SERVICE_TOKEN = token;
    process.env.AGENT_DISPATCH_ENABLED = "true";
    refs = await fixtures.referenceIds();
    patient = await fixtures.createPatient("dispatch", users);
    doctor = await fixtures.createDoctor("dispatch", users, refs);
    session = await fixtures.mintSession(doctor.id, sessions);
    ({ server, baseUrl } = await fixtures.startServer());
    const providerToken = randomUUID();
    provider = http.createServer(async (req, res) => {
      const parts = [];
      for await (const chunk of req) parts.push(chunk);
      const body = JSON.parse(Buffer.concat(parts).toString());
      if (req.headers.authorization !== "Bearer " + providerToken || body.content !== marker ||
          body.claim_token || body.consultation_id || req.headers["x-service-token"]) {
        res.writeHead(400).end();
        return;
      }
      if (req.url === "/timeout") return;
      res.end(JSON.stringify({ reports }));
    });
    provider.listen(0, "127.0.0.1");
    await once(provider, "listening");
    env = { AGENT_API_URL: baseUrl + path, AGENT_SERVICE_TOKEN: token, AGENT_DISPATCH_ENABLED: "true",
      REPORT_PROVIDER_URL: "http://127.0.0.1:" + provider.address().port, REPORT_PROVIDER_TOKEN: providerToken,
      REPORT_PROVIDER: "synthetic", REPORT_MODEL: "fixture", REPORT_MODEL_VERSION: "1", REPORT_PROMPT_VERSION: "1" };
  });

  after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    if (provider) { provider.close(); provider.closeAllConnections(); }
    if (originalToken === undefined) delete process.env.AGENT_SERVICE_TOKEN;
    else process.env.AGENT_SERVICE_TOKEN = originalToken;
    if (originalEnabled === undefined) delete process.env.AGENT_DISPATCH_ENABLED;
    else process.env.AGENT_DISPATCH_ENABLED = originalEnabled;
    await pool.end();
  });

  it("no work for rejected or nonconsenting sources, even with a valid token", async () => {
    for (const opts of [{ decision: "rejected" }, { consent: false }]) {
      const { id, version } = await visit(opts);
      assert.equal((await attempts(id)).length, 0);
      const result = await send("transcript-versions/" + version + "/regenerate", { generation_id: randomUUID() });
      assert.equal(result.status, 409);
    }
    assert.equal(await claim(), null);
  });

  it("paused approval survives a worker exit, expired lease and fresh worker process", async () => {
    process.env.AGENT_DISPATCH_ENABLED = "false";
    const { id } = await visit();
    const status = await workflow(id);
    assert.ok(status.disabled && status.status === "queued");
    assert.equal(await claim(), null);
    process.env.AGENT_DISPATCH_ENABLED = "true";
    // Process one exits after claiming without delivering a result.
    const run = (args) => execFile(process.execPath, args, { windowsHide: true, env: {
      ...env, SystemRoot: process.env.SystemRoot, PATH: process.env.PATH, DOTENV_CONFIG_QUIET: "true",
    } });
    await run(["-e", `fetch(process.env.AGENT_API_URL + "/claim", {method:"POST",headers:{
      "content-type":"application/json","x-service-token":process.env.AGENT_SERVICE_TOKEN},
      body:JSON.stringify({model_provider:"synthetic",model_name:"fixture",model_version:"1",prompt_version:"1"})
    }).then(r=>r.json()).then(b=>{if(!b.job)process.exitCode=1})`]);
    const [first] = await attempts(id);
    assert.equal(first.status, "running");
    await pool.query("UPDATE agent_executions SET started_at=now()-interval '2 minutes' WHERE id=$1", [first.id]);
    const args = [require.resolve("../scripts/report-worker"), "--once"];
    await run(args);
    assert.equal((await workflow(id)).retryable, true);
    const result = await run(args);
    assert.equal(result.stdout.includes("succeeded"), true);
    assert.equal([marker,token,env.REPORT_PROVIDER_TOKEN].some(v => (result.stdout+result.stderr).includes(v)), false);
    const [failed, success] = await attempts(id);
    assert.equal(failed.error_code, "lease_expired");
    assert.equal(success.retry_of_execution_id, first.id);
    assert.equal(success.input_hash, first.input_hash);
    assert.equal(success.status, "succeeded");
    assert.equal((await versions(id)).length, 2);
  });

  it("two workers get one claim, two deliveries commit once, explicit regeneration appends", async () => {
    const { id, version } = await visit();
    const jobs = (await Promise.all([claim(), claim()])).filter(Boolean);
    assert.equal(jobs.length, 1);
    const payload = receipt(jobs[0]);
    for (const change of [{ consultation_id: randomUUID() }, { source_transcript_version_id: randomUUID() },
      { claim_token: randomUUID() }, { input_hash: "wrong" }, { attempt_number: 2 }]) {
      assert.equal((await internal("", { ...payload, ...change })).status, 409);
    }
    const posted = await Promise.all([internal("", payload), internal("", payload)]);
    assert.deepEqual(posted.map(r => r.status).sort(), [200,409]);
    const executions = await attempts(id);
    assert.equal(executions.length, 1);
    assert.equal(executions[0].metadata.claim_hash, undefined);
    assert.equal(executions[0].prompt_version, "1");
    assert.ok(executions[0].started_at && executions[0].completed_at && executions[0].output_hash);
    const original = await versions(id);
    assert.equal(original.length, 2);
    assert.ok(original.every(v => !v.review_decision && v.generated_by_execution_id === payload.execution_id));
    const intent = { generation_id: randomUUID() };
    const regenerate = () => send("transcript-versions/" + version + "/regenerate", intent);
    assert.equal((await regenerate()).body.queued, true);
    assert.equal((await regenerate()).body.duplicate, true);
    assert.equal(await worker.runOnce(worker.config(env)), "succeeded");
    const history = await versions(id);
    assert.equal(history.length, 4);
    assert.deepEqual(history.map(v => v.version_number), [1,1,2,2]);
    const rows = await attempts(id);
    assert.notEqual(rows[0].idempotency_key, rows[1].idempotency_key);
    assert.equal(rows[1].retry_of_execution_id, null);
    const logs = await pool.query("SELECT metadata FROM audit_logs WHERE entity_id=$1", [rows[0].id]);
    const safe = JSON.stringify([logs.rows, rows, await workflow(id)]);
    assert.equal([marker,token,payload.claim_token].some(v => safe.includes(v)), false);
  });

  it("revocation before transfer and cancellation before result discard work", async () => {
    const revoked = await visit();
    assert.equal((await send("consultations/" + revoked.id + "/consents/" + revoked.consentId + "/revoke", {})).status, 200);
    assert.equal(await claim(), null);
    assert.equal((await workflow(revoked.id)).status, "cancelled");
    const { id } = await visit();
    const payload = receipt(await claim());
    await pool.query("UPDATE consultations SET status='cancelled' WHERE id=$1", [id]);
    assert.equal((await internal("", payload)).status, 409);
    assert.equal((await versions(id)).length, 0);
    assert.equal((await workflow(id)).status, "cancelled");
  });

  it("revoked consent during generation prevents a result and admin events show cancellation", async () => {
    const { id, consentId } = await visit();
    const job = (await dispatch.claim({ body: worker.config(env).labels })).job;
    const revoke = await send("consultations/" + id + "/consents/" + consentId + "/revoke", {});
    assert.equal(revoke.status, 200);
    assert.equal((await internal("", receipt(job))).status, 409);
    assert.equal((await versions(id)).length, 0);
    const monitoring = require("../services/adminAiMonitoringService");
    const { events } = await monitoring.getReportEvents({ params: { id: job.execution_id } });
    assert.equal(events.at(-1).title, "Processing cancelled");
  });

  it("suspending the reviewer blocks dispatch and an invalid result is terminal", async () => {
    const suspended = await visit();
    await pool.query("UPDATE users SET status='suspended' WHERE id=$1", [doctor.id]);
    try {
      assert.equal((await dispatch.claim({ body: worker.config(env).labels })).job, null);
      assert.equal((await attempts(suspended.id))[0].status, "cancelled");
    } finally {
      await pool.query("UPDATE users SET status='active' WHERE id=$1", [doctor.id]);
    }
    const { id } = await visit();
    const job = (await dispatch.claim({ body: worker.config(env).labels })).job;
    const bad = await internal("", { ...receipt(job), reports: { report_1_patient_summary: { approved: true } } });
    assert.equal(bad.body.execution.status, "failed");
    assert.equal((await attempts(id))[0].error_code, "invalid_output");
    assert.equal((await versions(id)).length, 0);
  });

  it("provider timeout is bounded, retry chain stops at three and manual approval survives", async () => {
    const { id, version } = await visit();
    const settings = worker.config(env);
    settings.provider = new URL("/timeout", settings.provider).href;
    settings.timeoutMs = 150;
    assert.equal(await worker.runOnce(settings), "failed");
    const [first, next] = await attempts(id);
    assert.equal(first.error_code, "provider_timeout");
    assert.equal(next.retry_of_execution_id, first.id);
    assert.equal((await workflow(id)).errorCode, "provider_timeout");
    for (let n = 2; n <= 3; n++) {
      const job = await dispatch.claim({ body: settings.labels });
      assert.equal(job.job.attempt_number, n);
      const { input, ...ids } = job.job;
      const result = await dispatch.complete({ body: { ...ids, error_code: "provider_timeout" } });
      assert.equal(result.retryQueued, n < 3);
    }
    const status = await workflow(id);
    assert.equal(status.status, "failed");
    assert.equal(status.retryable, false);
    assert.equal(status.errorCode, "provider_timeout");
    assert.equal((await attempts(id)).length, 3);
    assert.equal((await versions(id)).length, 0);
    const source = await pool.query("SELECT review_decision FROM transcript_versions WHERE id=$1", [version]);
    assert.equal(source.rows[0].review_decision, "approved");
  });
});
