const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const fixture = require("node:fs").readFileSync(require.resolve("./fixtures/synthetic-speech.wav"));
const audio = require("../services/syntheticAudio");

function row() {
  return { id: randomUUID(), storage_key: randomUUID(), storage_provider: audio.PROVIDER, status: "uploaded",
    retention_expires_at: new Date(Date.now() + audio.TTL_MS), checksum_sha256: audio.DIGEST,
    size_bytes: fixture.length, mime_type: "audio/wav" };
}

test("only the pinned, mono 16 kHz synthetic speech fixture is recognized", () => {
  assert.deepEqual(audio.recognize(fixture), { language: "en", content: "Synthetic recording for testing." });
  for (const offset of [0, 20, 22, 24, 34, 40, 100]) {
    const altered = Buffer.from(fixture);
    altered[offset] ^= 1;
    assert.throws(() => audio.validate(altered), { code: "fixture_required" });
  }
  for (const data of [Buffer.alloc(0), Buffer.alloc(audio.MAX_BYTES + 1), fixture.subarray(0, 44), {}]) {
    assert.throws(() => audio.validate(data), { code: "fixture_required" });
  }
});

test("a recording reference cannot resolve a different, expired or deleted object", () => {
  const r = row();
  audio.put(r, fixture);
  const bytes = audio.get(r);
  try {
    assert.ok(bytes.equals(fixture));
    for (const change of [{ id: randomUUID() }, { storage_key: "../untrusted" }, { checksum_sha256: "invalid" },
      { status: "deleted" }, { retention_expires_at: new Date(0) }, { storage_provider: "browser_memory" }]) {
      assert.equal(audio.get({ ...r, ...change }), null);
    }
  } finally { audio.discard(r.id); }
  assert.equal(audio.get(r), null);
  assert.ok(bytes.every(byte => byte === 0));
  assert.throws(() => audio.put({ ...r, retention_expires_at: new Date(0) }, fixture), { code: "recording_expired" });
});

test("the timer removes expired audio from memory and aborts transport", async () => {
  const r = row();
  r.retention_expires_at = new Date(Date.now() + 60);
  let removed = false;
  audio.put(r, fixture, () => { removed = true; });
  const { signal } = audio.forRecognition(r);
  assert.equal(signal.aborted, false);
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(removed, true);
  assert.equal(audio.get(r), null);
  assert.equal(signal.aborted, true);
});

test("synthetic mode needs an explicit switch and service credential and cannot run in production", t => {
  const saved = { ...process.env };
  t.after(() => {
    for (const key of ["NODE_ENV", "AGENT_SERVICE_TOKEN", "SYNTHETIC_TRANSCRIPTION_ENABLED"]) {
      if (key in saved) process.env[key] = saved[key];
      else delete process.env[key];
    }
  });
  process.env.NODE_ENV = "test";
  process.env.AGENT_SERVICE_TOKEN = randomUUID();
  delete process.env.SYNTHETIC_TRANSCRIPTION_ENABLED;
  assert.equal(audio.enabled(), false);
  process.env.SYNTHETIC_TRANSCRIPTION_ENABLED = "true";
  assert.equal(audio.enabled(), true);
  process.env.NODE_ENV = "production";
  assert.equal(audio.enabled(), false);
  process.env.NODE_ENV = "test";
  process.env.AGENT_SERVICE_TOKEN = "CHANGE_ME";
  assert.equal(audio.enabled(), false);
});

test("recording failures do not log identifiers, query tokens or private messages", t => {
  const logged = [];
  t.mock.method(console, "error", (...args) => logged.push(args));
  const handle = require("../middleware/errorHandler");
  const marker = randomUUID();
  const req = { method: "PUT", originalUrl: "/api/doctor/consultations/" + marker + "/recordings/" + marker + "/audio?token=" + marker };
  const responses = [];
  const res = { status() { return this; }, json(value) { responses.push(value); } };
  handle(new Error(marker), req, res, () => {});
  handle({ message: marker, statusCode: 503, code: "transcription_disabled" }, req, res, () => {});
  handle({ message: marker, statusCode: 400, type: "entity.parse.failed" }, req, res, () => {});
  assert.deepEqual(responses.map(r => r.code), ["recording_service_error", "transcription_disabled", "validation_error"]);
  assert.equal(JSON.stringify([logged, responses]).includes(marker), false);
});
