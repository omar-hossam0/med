/** Synthetic fixture only. Database access requires both disposable target guards. */
const { describe, it, before, beforeEach, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { createHash, randomUUID } = require("node:crypto");
const audio = require("../services/syntheticAudio");
const speech = require("../services/transcriptionService");
const colab = require("../services/colabDemo");
const notebook = require("./helpers/colabFixture");
const wav = require("node:fs").readFileSync(require.resolve("./fixtures/synthetic-speech.wav"));
const pool = require("../config/db");
const fixtures = require("./helpers/fixtures");
const { clinicalMutationLimiter } = require("../middleware/rateLimiter");

describe("Consent and draft transcription", { skip: !fixtures.DB_ENABLED }, () => {
  let server, baseUrl, refs, patient, doctor, session, otherSession, day = 0;
  const users = [], sessions = [];
  const token = randomUUID();
  const originalSwitch = process.env.SYNTHETIC_TRANSCRIPTION_ENABLED;
  const original = process.env.AGENT_SERVICE_TOKEN;
  const send = (path, body, as = session) => fixtures.api(baseUrl, "/api/doctor/" + path,
    { method: body ? "POST" : "GET", session: as, body });
  const internal = (body, suffix = "") => fixtures.api(baseUrl, "/api/internal/agents/transcription" + suffix,
    { method: "POST", headers: { "x-service-token": token }, body });
  const base = id => "consultations/" + id;
  const grant = (id, consent_type, status = "granted") => send(base(id) + "/consents",
    { consent_type, status, method: "written" });
  const review = (id, decision) => send("transcript-versions/" + id + "/review", { decision });
  const workflow = async id => {
    const result = await send(base(id) + "/workflow");
    assert.equal(result.status, 200);
    return result.body;
  };
  async function visit() {
    const at = new Date(Date.now() + (++day * 86400000));
    const { rows: [a] } = await pool.query(
      `INSERT INTO appointments
         (patient_user_id,doctor_user_id,specialty_id,clinic_location_id,consultation_type,status,
          scheduled_start_at,scheduled_end_at,confirmed_at,confirmed_by_user_id,booked_by_user_id,version)
       VALUES ($1,$2,$3,$4,'in_person','confirmed',$5,$6,now(),$2,$2,1) RETURNING id`,
      [patient.id,doctor.id,refs.specialtyId,refs.locationId,at,new Date(at.getTime()+1800000)]);
    const { rows: [{ id }] } = await pool.query(
      `INSERT INTO consultations (appointment_id,patient_user_id,doctor_user_id,status,started_at)
       VALUES ($1,$2,$3,'in_progress',now()) RETURNING id`, [a.id,patient.id,doctor.id]);
    return id;
  }

  before(async () => {
    process.env.AGENT_SERVICE_TOKEN = token;
    process.env.SYNTHETIC_TRANSCRIPTION_ENABLED = "true";
    refs = await fixtures.referenceIds();
    patient = await fixtures.createPatient("speech", users);
    doctor = await fixtures.createDoctor("speech", users, refs);
    const other = await fixtures.createDoctor("other-speech", users, refs);
    session = await fixtures.mintSession(doctor.id, sessions);
    otherSession = await fixtures.mintSession(other.id, sessions);
    ({ server, baseUrl } = await fixtures.startServer());
  });

  beforeEach(() => {
    // Independent scenarios share the disposable app's loopback address.
    clinicalMutationLimiter.resetKey("127.0.0.1");
  });

  after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    if (original === undefined) delete process.env.AGENT_SERVICE_TOKEN;
    else process.env.AGENT_SERVICE_TOKEN = original;
    if (originalSwitch === undefined) delete process.env.SYNTHETIC_TRANSCRIPTION_ENABLED;
    else process.env.SYNTHETIC_TRANSCRIPTION_ENABLED = originalSwitch;
    await pool.end();
  });

  it("declining capture leaves manual authoring, correction and review available", async () => {
    const id = await visit();
    assert.equal((await workflow(id)).gates.canAuthorTranscript, true);
    assert.equal((await grant(id, "audio_recording", "declined")).status, 201);
    assert.equal((await grant(id, "ai_assisted_documentation")).status, 201);
    const rejected = await send(base(id) + "/recordings", {
      storage_provider: "browser_memory", storage_key: "local:fixture", mime_type: "audio/webm",
    });
    assert.equal(rejected.status, 403);
    const draft = await send("transcripts", { consultation_id: id, content: "Manual fixture" });
    assert.equal(draft.status, 201);
    assert.equal((await review(draft.body.version.id, "rejected")).status, 200);
    const state = await workflow(id);
    assert.equal(state.gates.canRecordAudio, false);
    assert.equal(state.gates.canAuthorTranscript, true);
    assert.equal(state.reportGeneration.status, "idle");
    const corrected = await send("transcripts/" + draft.body.transcript.id + "/versions",
      { content: "Corrected manual fixture" });
    assert.equal(corrected.status, 201);
    assert.equal((await review(corrected.body.version.id, "approved")).status, 200);
    const saved = await workflow(id);
    assert.equal(saved.consultation.recordings.length, 0);
    assert.equal(saved.transcript.source, "manual");
    assert.equal(saved.transcript.versions.length, 2);
    assert.equal(saved.reportGeneration.sourceVersionId, corrected.body.version.id);
  });
  const metadata = { storage_provider: "synthetic_memory", mime_type: "audio/wav" };
  const route = (id, rid) => base(id) + "/recordings/" + rid;
  const start = (id, rid) => send(route(id, rid) + "/transcribe", {});
  const saved = async rid => (await pool.query("SELECT * FROM consultation_recordings WHERE id=$1", [rid])).rows[0];
  const jobs = async rid => (await pool.query(
    "SELECT * FROM agent_executions WHERE agent_code='speech_to_text' AND idempotency_key=$1 ORDER BY attempt_number",
    [speech.key(rid)])).rows;
  const upload = async (id, rid, bytes = wav, as = session, csrf = true) => {
    const headers = { "content-type": "audio/wav", cookie: as.cookie };
    if (csrf) headers["x-csrf-token"] = as.csrf;
    const response = await fetch(baseUrl + "/api/doctor/" + route(id, rid) + "/audio",
      { method: "PUT", headers, body: bytes });
    return { status: response.status, body: await response.json() };
  };
  async function prepare({ transcribe = true, transfer = true } = {}) {
    const id = await visit();
    const consent = await grant(id, "audio_recording");
    assert.equal(consent.status, 201);
    const transcription = transcribe ? await grant(id, "transcription") : null;
    const result = await send(base(id) + "/recordings", metadata);
    assert.equal(result.status, 201);
    const rid = result.body.recording.id;
    assert.equal(result.body.recording.storage_key, undefined);
    if (transfer) assert.equal((await upload(id, rid)).status, 200);
    const ctx = { params: { id, recordingId: rid }, actorId: doctor.id,
      user: { id: doctor.id, roles: ["doctor"], permissions: ["consultations.view_authorized","transcripts.review"] } };
    return { id, rid, ctx, captureId: consent.body.consent.id, consentId: transcription?.body.consent.id };
  }

  function useColab(t, handle, live = false) {
    const url = live ? process.env.REMOTE_STT_URL : "https://fixture.trycloudflare.com";
    const settings = { NODE_ENV: "test", MEDORA_COLAB_DEMO: "1", REMOTE_STT_URL: url };
    colab.client(settings);
    for (const [key, value] of Object.entries(settings)) {
      const old = process.env[key];
      t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
      process.env[key] = value;
    }
    const realFetch = global.fetch;
    return t.mock.method(global, "fetch", async (target, options) => {
      if (target.startsWith(baseUrl + "/")) return realFetch(target, options);
      assert.equal(target, url.replace(/\/$/, "") + "/transcribe");
      assert.equal(options.headers, undefined);
      assert.equal(options.redirect, "error");
      assert.deepEqual([...options.body.keys()], ["file", "language"]);
      assert.equal(options.body.get("language"), "en");
      assert.ok(Buffer.from(await options.body.get("file").arrayBuffer()).equals(wav));
      return live ? realFetch(target, options) : handle(options);
    });
  }

  it("requires current audio consent, denies supplied keys and never processes legacy metadata", async () => {
    const id = await visit();
    assert.equal((await send(base(id) + "/recordings", metadata)).status, 403);
    assert.equal((await send(base(id) + "/recordings", { ...metadata, storage_key: "../fixture" })).status, 400);
    const legacy = await grant(id, "audio_recording");
    assert.equal(legacy.status, 201);
    const result = await send(base(id) + "/recordings", { storage_provider: "browser_memory",
      storage_key: "local:test", mime_type: "audio/webm;codecs=opus" });
    assert.equal(result.status, 201);
    const rid = result.body.recording.id;
    assert.equal((await upload(id, rid)).status, 404);
    assert.equal((await start(id, rid)).status, 404);
    assert.equal((await workflow(id)).consultation.recordings[0].transferStatus, "metadata_only");
    const forged = await internal({ recording_id: rid, consultation_id: id, content: "Unclaimed fixture",
      storage_key: "local:test", idempotency_key: randomUUID() });
    assert.equal(forged.status, 409);
    const future = await visit();
    const approval = await send(base(future) + "/consents", { consent_type: "audio_recording", status: "granted",
      method: "written", granted_at: new Date(Date.now() + 3600000).toISOString() });
    assert.equal(approval.status, 201);
    assert.equal((await send(base(future) + "/recordings", metadata)).status, 403);
    assert.equal((await workflow(future)).gates.canRecordAudio, false);
  });

  it("respects the upload limit and the pause switch without losing valid metadata", async () => {
    const { id, rid } = await prepare({ transfer: false });
    assert.equal((await upload(id, rid, Buffer.alloc(audio.MAX_BYTES + 1))).status, 413);
    const path = "/api/doctor/" + route(id, rid) + "/audio";
    const wrongType = await fixtures.api(baseUrl, path, { method: "PUT", session, body: { audio: "unsupported" } });
    assert.equal(wrongType.status, 415);
    const pending = await saved(rid);
    assert.equal(pending.status, "pending_upload");
    assert.equal(pending.checksum_sha256, null);
    process.env.SYNTHETIC_TRANSCRIPTION_ENABLED = "false";
    try {
      assert.equal((await upload(id, rid)).status, 503);
      const state = await workflow(id);
      assert.equal(state.gates.syntheticTransferEnabled, false);
      assert.equal(state.gates.canCaptureLiveAudio, false);
      assert.equal(state.gates.canAuthorTranscript, true);
    } finally { process.env.SYNTHETIC_TRANSCRIPTION_ENABLED = "true"; }
    assert.equal((await upload(id, rid)).status, 200);
    assert.equal((await start(id, rid)).status, 201);
  });

  it("scopes binary upload, enforces CSRF, retries a truncated body and requires separate transcription consent", async t => {
    const { id, rid } = await prepare({ transcribe: false, transfer: false });
    const recognize = t.mock.method(audio, "recognize");
    assert.equal((await upload(id, rid, wav, otherSession)).status, 403);
    assert.equal((await upload(id, rid, wav, session, false)).status, 403);
    assert.equal((await upload(await visit(), rid)).status, 404);
    assert.equal((await upload(id, rid, wav.subarray(0, 140))).status, 422);
    assert.equal((await saved(rid)).status, "failed");
    const failure = (await workflow(id)).consultation.recordings[0];
    assert.equal(failure.transferStatus, "failed");
    assert.equal(failure.transferErrorCode, "fixture_required");
    assert.equal((await upload(id, rid)).status, 200);
    assert.equal((await upload(id, rid)).body.duplicate, true);
    assert.equal((await upload(id, rid, wav.subarray(0, 45))).status, 422);
    const row = await saved(rid);
    assert.equal(row.checksum_sha256, audio.DIGEST);
    assert.equal(Number(row.size_bytes), wav.length);
    assert.equal((await start(id, rid)).status, 403);
    assert.equal((await jobs(rid)).length, 0);
    assert.equal(recognize.mock.callCount(), 0);
    const snapshot = await workflow(id);
    assert.equal(snapshot.gates.canTranscribe, false);
    assert.equal(snapshot.consultation.recordings[0].transferStatus, "uploaded");
    assert.equal((await grant(id, "transcription")).status, 201);
    assert.equal((await workflow(id)).gates.canTranscribe, true);
    const results = await Promise.all([start(id, rid), start(id, rid)]);
    assert.equal(results.filter(r => r.status === 201).length, 1);
    assert.equal(recognize.mock.callCount(), 1);
    assert.equal((await jobs(rid)).length, 1);
    assert.equal(audio.get(row), null);
    const state = await workflow(id);
    assert.equal(state.transcript.recordingId, rid);
    assert.equal(state.transcript.language, "en");
    assert.equal(state.transcript.versions.length, 1);
    assert.equal(state.transcript.versions[0].reviewDecision, null);
    assert.equal(state.consultation.recordings[0].transcription.status, "succeeded");
    assert.equal(state.consultation.recordings[0].transferStatus, "deleted");
    assert.equal(state.reportGeneration.status, "idle");
  });

  it("Colab only claims an approved fixture and saves two linked, unapproved drafts", async t => {
    const worker = require("../scripts/report-worker");
    const settings = { NODE_ENV: "test", MEDORA_COLAB_DEMO: "1", AGENT_DISPATCH_ENABLED: "true",
      REMOTE_STT_URL: "https://fixture.trycloudflare.com", AGENT_API_URL: baseUrl + "/api/internal/agents/reports" };
    for (const [key, value] of Object.entries(settings)) {
      const old = process.env[key];
      t.after(() => { if (old === undefined) delete process.env[key]; else process.env[key] = old; });
      process.env[key] = value;
    }
    const realFetch = global.fetch;
    const external = [];
    t.mock.method(global, "fetch", async (url, options) => {
      if (url.startsWith(baseUrl + "/")) return realFetch(url, options);
      assert.equal(new URL(url).origin, settings.REMOTE_STT_URL);
      external.push(new URL(url).pathname);
      if (url.endsWith("/transcribe")) return Response.json(notebook.speech());
      assert.equal(url, settings.REMOTE_STT_URL + "/generate-reports");
      assert.deepEqual(JSON.parse(options.body), { transcript: colab.DEMO_TEXTS[1] });
      assert.deepEqual(options.headers, { "content-type": "application/json" });
      return Response.json(notebook.reports(colab.DEMO_TEXTS[1]));
    });
    const run = () => worker.runOnce(worker.config(process.env));
    const manual = await visit();
    assert.equal((await grant(manual, "ai_assisted_documentation")).status, 201);
    const draft = await send("transcripts", { consultation_id: manual, content: colab.DEMO_TEXTS[1] });
    assert.equal((await review(draft.body.version.id, "approved")).status, 200);
    const { id, rid } = await prepare({ transcribe: false });
    assert.equal((await start(id, rid)).status, 403);
    assert.deepEqual(external, []);
    assert.equal((await grant(id, "transcription")).status, 201);
    const result = await start(id, rid);
    assert.equal(result.status, 201);
    assert.equal((await jobs(rid))[0].engine, "colab_fixture");
    assert.equal((await workflow(id)).consultation.recordings[0].transcription.status, "succeeded");
    assert.equal((await grant(id, "ai_assisted_documentation")).status, 201);
    const edit = await send("transcripts/" + result.body.transcriptId + "/versions", { content: colab.DEMO_TEXTS[1] });
    assert.equal(await run(), "idle");
    assert.deepEqual(external, ["/transcribe"]);
    const version = edit.body.version.id;
    assert.equal((await review(version, "approved")).status, 200);
    assert.equal(await run(), "succeeded");
    assert.equal(await run(), "idle");
    assert.deepEqual(external, ["/transcribe", "/generate-reports"]);
    assert.equal((await workflow(manual)).reportGeneration.status, "queued");
    const { rows } = await pool.query(
      "SELECT * FROM report_versions WHERE source_transcript_version_id=$1", [version]);
    assert.equal(rows.length, 2);
    assert.ok(rows.every(r => !r.review_decision && r.generated_by_execution_id));
    assert.doesNotMatch(JSON.stringify(rows.map(r => r.content)), /untrusted|rag_ingest|approved_at/);
  });

  for (const scope of ["captureId", "consentId"]) {
    it("revoking " + scope + " aborts the in-flight Whisper request", { timeout: 10000 }, async t => {
      let outboundSignal;
      let wireCalls = 0;
      let entered;
      const started = new Promise(resolve => { entered = resolve; });
      useColab(t, async ({ signal }) => {
        wireCalls++;
        outboundSignal = signal;
        const cancellation = once(signal, "abort", { signal: AbortSignal.timeout(5000) });
        entered();
        await cancellation;
        throw signal.reason;
      });
      const item = await prepare();
      const active = start(item.id, item.rid);
      const launch = await Promise.race([started.then(() => "started"), active.then(result => result.status)]);
      assert.equal(launch, "started");
      assert.equal((await send(base(item.id) + "/consents/" + item[scope] + "/revoke", {})).status, 200);
      assert.equal((await active).status, 409);
      assert.equal(outboundSignal.aborted, true);
      assert.equal(wireCalls, 1);
      const state = await workflow(item.id);
      assert.equal(state.transcript, null);
      assert.equal(state.consultation.recordings[0].transcription.errorCode, "consent_revoked");
      assert.equal(state.consultation.recordings[0].transferStatus, "deleted");
      assert.equal(audio.get(await saved(item.rid)), null);
      assert.equal(state.gates.canAuthorTranscript, true);
    });
  }

  it("Whisper failures expose sanitized codes and preserve the bounded retry path", async t => {
    let wireCalls = 0;
    useColab(t, async () => {
      wireCalls++;
      if (wireCalls === 1) throw new DOMException("private-provider-marker", "TimeoutError");
      if (wireCalls === 2) return Response.json({ error: "private-provider-marker" }, { status: 503 });
      return Response.json({ ...notebook.speech(), segments: [] });
    });
    const { id, rid } = await prepare();
    for (const [attempt, code] of ["provider_timeout", "provider_unavailable", "invalid_output"].entries()) {
      assert.equal((await start(id, rid)).status, 422);
      const state = await workflow(id);
      assert.equal(state.transcript, null);
      assert.equal(state.consultation.recordings[0].transcription.errorCode, code);
      assert.equal(state.gates.canTranscribe, attempt < 2);
      assert.equal(state.gates.canAuthorTranscript, true);
      assert.doesNotMatch(JSON.stringify(state), /private-provider-marker|fixture\.trycloudflare\.com/);
    }
    assert.equal((await start(id, rid)).body.code, "attempt_limit");
    assert.equal(wireCalls, 3);
    const attempts = await jobs(rid);
    assert.deepEqual(attempts.slice(1).map(row => row.retry_of_execution_id), attempts.slice(0, 2).map(row => row.id));
    audio.discard(rid);
  });

  it("the callback cannot impersonate a Colab completion", async t => {
    useColab(t, () => assert.fail("The callback must not call Colab."));
    const { ctx } = await prepare();
    const { receipt } = await speech.claim(ctx);
    assert.equal((await internal({ ...receipt, ...audio.EXPECTED })).status, 409);
    assert.equal((await workflow(ctx.params.id)).transcript, null);
    audio.discard(ctx.params.recordingId);
  });

  it("live Whisper creates one authorized synthetic draft", {
    skip: process.env.MEDORA_RUN_COLAB_LIVE_TEST !== "1", timeout: 55000,
  }, async t => {
    const transport = useColab(t, null, true);
    const countRemote = () => transport.mock.calls.filter(call => !call.arguments[0].startsWith(baseUrl + "/")).length;
    const { id, rid } = await prepare({ transcribe: false, transfer: false });
    assert.equal((await upload(id, rid, wav.subarray(0, 140))).status, 422);
    assert.equal((await upload(id, rid, wav, otherSession)).status, 403);
    assert.equal((await send(base(id) + "/recordings/" + rid + "/fixture", {}, otherSession)).status, 403);
    assert.equal((await send(base(id) + "/recordings/" + rid + "/fixture", {})).status, 200);
    const uploaded = await saved(rid);
    const retainedBytes = audio.get(uploaded);
    assert.equal(uploaded.checksum_sha256, audio.DIGEST);
    assert.equal((await start(id, rid)).status, 403);
    assert.equal(countRemote(), 0);
    assert.equal((await grant(id, "transcription")).status, 201);
    const result = await start(id, rid);
    assert.equal(result.status, 201);
    assert.equal((await start(id, rid)).status, 410);
    assert.equal(countRemote(), 1);

    const [job] = await jobs(rid);
    assert.equal(job.engine, "colab_fixture");
    assert.equal(job.engine_version, colab.STT_MODEL);
    assert.equal(job.id, result.body.execution.id);
    assert.equal(job.status, "succeeded");
    assert.equal(job.metadata.claim_hash, undefined);
    const { rows: [stored] } = await pool.query(
      "SELECT * FROM transcript_versions WHERE id = $1", [result.body.versionId]);
    assert.equal(stored.content, audio.EXPECTED.content);
    assert.equal(stored.review_decision, null);
    assert.equal(stored.generated_by_execution_id, job.id);
    assert.equal(stored.content_hash, createHash("sha256").update(stored.content).digest("hex"));
    assert.equal(job.output_hash, stored.content_hash);
    assert.equal(audio.get(uploaded), null);
    assert.ok(retainedBytes.every(byte => byte === 0));
    const state = await workflow(id);
    assert.equal(state.transcript.recordingId, rid);
    assert.equal(state.transcript.language, audio.EXPECTED.language);
    assert.equal(state.transcript.versions.length, 1);
    assert.equal(state.consultation.recordings[0].transferStatus, "deleted");
    assert.equal(state.consultation.recordings[0].transcription.status, "succeeded");
    assert.equal(state.reportGeneration.status, "idle");
  });

  it("failed recognition preserves retryable audio, links the next attempt and stores one draft", async t => {
    const { id, rid } = await prepare();
    const mock = t.mock.method(audio, "recognize", () => { throw new Error("private-provider-marker"); });
    assert.equal((await start(id, rid)).status, 422);
    mock.mock.restore();
    const state = await workflow(id);
    assert.equal(state.consultation.recordings[0].transcription.retryable, true);
    const retry = await start(id, rid);
    assert.equal(retry.status, 201);
    const [first, second] = await jobs(rid);
    assert.equal(first.status, "failed");
    assert.equal(first.error_code, "recognizer_failed");
    assert.equal(second.retry_of_execution_id, first.id);
    assert.equal(second.status, "succeeded");
    const { rows: [v] } = await pool.query("SELECT * FROM transcript_versions WHERE id=$1", [retry.body.versionId]);
    assert.equal(v.generated_by_execution_id, second.id);
    assert.equal(v.content_hash, second.output_hash);
    assert.equal(v.content, audio.EXPECTED.content);
    assert.equal(v.review_decision, null);
    assert.equal((await start(id, rid)).status, 410);
    assert.equal(JSON.stringify([first, second]).includes("private-provider-marker"), false);
  });

  it("caps retries and leaves manual entry available after repeated failures", async t => {
    const { id, rid } = await prepare();
    const mock = t.mock.method(audio, "recognize", () => { throw new Error("synthetic failure"); });
    for (let attempt = 1; attempt <= 3; attempt++) {
      assert.equal((await start(id, rid)).status, 422);
      const state = await workflow(id);
      assert.equal(state.consultation.recordings[0].transcription.attempt, attempt);
      assert.equal(state.gates.canTranscribe, attempt < 3);
      assert.equal(state.gates.canAuthorTranscript, true);
    }
    assert.equal((await start(id, rid)).body.code, "attempt_limit");
    assert.equal(mock.mock.callCount(), 3);
    const history = await jobs(rid);
    assert.equal(history.length, 3);
    assert.equal(history[2].retry_of_execution_id, history[1].id);
    audio.discard(rid);
  });

  for (const scope of ["captureId","consentId"]) {
    it("revocation interrupts a running claim and destroys bytes for " + scope, async () => {
      const item = await prepare();
      const { id, rid, ctx } = item;
      const { receipt, row } = await speech.claim(ctx);
      const revoke = await send(base(id) + "/consents/" + item[scope] + "/revoke", {});
      assert.equal(revoke.status, 200);
      assert.equal(audio.get(row), null);
      assert.equal((await internal({ ...receipt, ...audio.EXPECTED })).status, 409);
      const state = await workflow(id);
      assert.equal(state.transcript, null);
      assert.equal(state.consultation.recordings[0].transcription.status, "cancelled");
      assert.equal((await saved(rid)).status, "deleted");
    });
  }

  it("rejects mismatches and stale claims before and after a doctor correction", async () => {
    const { id, rid, ctx } = await prepare();
    const { receipt } = await speech.claim(ctx);
    const payload = { ...receipt, ...audio.EXPECTED };
    assert.equal((await internal({ ...payload, consultation_id: await visit() })).status, 404);
    assert.equal((await internal({ ...payload, claim_token: randomUUID() })).status, 409);
    assert.equal((await internal({ ...payload, input_hash: "incorrect" })).status, 409);
    assert.equal((await internal(payload)).status, 201);
    const state = await workflow(id);
    const correction = await send("transcripts/" + state.transcript.id + "/versions", { content: "Doctor correction" });
    assert.equal(correction.status, 201);
    assert.equal((await internal(payload)).status, 409);
    const result = await workflow(id);
    assert.equal(result.transcript.versions.length, 2);
    assert.equal(result.transcript.versions[1].content, "Doctor correction");
    assert.equal((await jobs(rid)).length, 1);
    assert.equal((await review(correction.body.version.id, "approved")).status, 200);
    assert.equal((await workflow(id)).reportGeneration.status, "idle");
  });

  it("a manual draft created during processing wins over the late callback", async () => {
    const { id, ctx } = await prepare();
    const { receipt } = await speech.claim(ctx);
    assert.equal((await send("transcripts", { consultation_id: id, content: "Doctor draft" })).status, 201);
    assert.equal((await internal({ ...receipt, ...audio.EXPECTED })).status, 409);
    const state = await workflow(id);
    assert.equal(state.transcript.source, "manual");
    assert.equal(state.transcript.versions[0].content, "Doctor draft");
    assert.equal(state.consultation.recordings[0].transcription.status, "cancelled");
  });

  it("process loss requires re-upload, expired leases can retry and expired bytes cannot be used", async () => {
    const { id, rid, ctx } = await prepare();
    audio.discard(rid);
    assert.equal((await workflow(id)).consultation.recordings[0].transferStatus, "upload_required");
    assert.equal((await start(id, rid)).status, 409);
    assert.equal((await upload(id, rid)).status, 200);
    const { receipt } = await speech.claim(ctx);
    await pool.query("UPDATE agent_executions SET started_at=now()-interval '2 minutes' WHERE id=$1", [receipt.execution_id]);
    assert.equal((await workflow(id)).consultation.recordings[0].transcription.status, "interrupted");
    assert.equal((await start(id, rid)).status, 201);
    assert.equal((await internal({ ...receipt, ...audio.EXPECTED })).status, 409);
    const other = await prepare();
    await pool.query("UPDATE consultation_recordings SET retention_expires_at=now()-interval '1 second' WHERE id=$1", [other.rid]);
    assert.equal((await start(other.id, other.rid)).status, 410);
    assert.equal((await workflow(other.id)).consultation.recordings[0].transferStatus, "expired");
    audio.discard(other.rid);
  });
});
