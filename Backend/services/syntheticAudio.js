/**
 * Private process memory for the pinned synthetic fixture. The pin applies
 * at upload and use, including when the Colab demo is enabled.
 */
const crypto = require("node:crypto");
const { configuredSecret } = require("../middleware/serviceAuth");
const { httpError } = require("../utils/httpError");

const PROVIDER = "synthetic_memory";
const DIGEST = "637ea3c79ebd1f611c6782d9985db175c068d110798b040bb89759bc3e2b56bf";
const SIZE = 99244;
const SECONDS = 4; // 3.1 seconds, rounded up for the integer metadata column.
const TTL_MS = 15 * 60 * 1000;
const MAX_BYTES = 1024 * 1024;
const objects = new Map();

function enabled() {
  return process.env.NODE_ENV !== "production" && process.env.SYNTHETIC_TRANSCRIPTION_ENABLED === "true" &&
    configuredSecret(process.env.AGENT_SERVICE_TOKEN);
}

function requireEnabled() {
  if (!enabled()) throw httpError(503, "transcription_disabled", "Synthetic transcription is disabled.");
}

function validate(bytes) {
  if (!Buffer.isBuffer(bytes) || bytes.length !== SIZE || bytes.length > MAX_BYTES ||
      bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 16) !== "WAVEfmt " ||
      bytes.readUInt16LE(20) !== 1 || bytes.readUInt16LE(22) !== 1 || bytes.readUInt32LE(24) !== 16000 ||
      bytes.readUInt16LE(34) !== 16 || bytes.toString("ascii", 36, 40) !== "data" ||
      bytes.readUInt32LE(40) !== bytes.length - 44 || bytes.readUInt32LE(40) > 30 * 32000 ||
      crypto.createHash("sha256").update(bytes).digest("hex") !== DIGEST) {
    throw httpError(422, "fixture_required", "Only the approved synthetic WAV fixture is permitted.");
  }
}

function discard(id) {
  const entry = objects.get(id);
  if (!entry) return;
  clearTimeout(entry.timer);
  entry.bytes.fill(0);
  objects.delete(id);
  entry.controller.abort();
}

function put(row, bytes, onExpire) {
  validate(bytes);
  const ttl = Math.min(TTL_MS, new Date(row.retention_expires_at).getTime() - Date.now());
  if (!(ttl > 0)) throw httpError(410, "recording_expired", "Recording expired.");
  if (!objects.has(row.id) && objects.size >= 64) {
    throw httpError(503, "recording_capacity", "Synthetic storage is temporarily full.");
  }
  discard(row.id);
  const timer = setTimeout(() => {
    discard(row.id);
    onExpire?.();
  }, ttl);
  timer.unref();
  objects.set(row.id, { bytes: Buffer.from(bytes), key: row.storage_key, timer, until: Date.now() + ttl,
    controller: new AbortController() });
}

function forRecognition(row) {
  const entry = objects.get(row.id);
  if (!entry || entry.until <= Date.now() || entry.key !== row.storage_key ||
      row.storage_provider !== PROVIDER || row.checksum_sha256 !== DIGEST ||
      Number(row.size_bytes) !== SIZE || row.mime_type !== "audio/wav" ||
      row.status === "deleted" || !(new Date(row.retention_expires_at).getTime() > Date.now())) return null;
  validate(entry.bytes);
  return { bytes: entry.bytes, signal: entry.controller.signal };
}

function get(row) {
  return forRecognition(row)?.bytes ?? null;
}

const EXPECTED = Object.freeze({ language: "en", content: "Synthetic recording for testing." });

function recognize(bytes) {
  validate(bytes);
  return EXPECTED;
}

module.exports = { EXPECTED, PROVIDER, SIZE, SECONDS, TTL_MS, MAX_BYTES, DIGEST, enabled, requireEnabled,
  validate, put, get, forRecognition, discard, recognize };
