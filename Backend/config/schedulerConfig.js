/**
 * Configuration for the Python AI Scheduling Agent.
 *
 * The Scheduler is INTERNAL. The browser never calls it and never sees these
 * values. Only this backend holds the shared service key.
 *
 * Deliberately absent: the Groq API key. That credential belongs to the Python
 * process; the Express backend has no reason and no right to hold it.
 *
 * TWO separate gates, on purpose:
 *   SCHEDULER_ENABLED            the feature switch (deployment)
 *   SCHEDULER_ALLOW_REAL_PATIENTS clinical-governance gate (default false)
 * A deployment switch alone must never be enough to send real patient text to
 * an external model.
 */
const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "../.env") });

const DEFAULT_TIMEOUT_MS = 60_000;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 300_000;

function readInt(raw, fallback, { min, max }) {
  const value = Number(raw);
  if (!Number.isFinite(value) || !Number.isInteger(value)) return fallback;
  if (value < min || value > max) return fallback;
  return value;
}

function readBool(raw, fallback = false) {
  if (raw === undefined || raw === null || raw === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(raw).trim().toLowerCase());
}

const baseUrl = String(process.env.SCHEDULER_BASE_URL || "").trim().replace(/\/+$/, "");
const apiKey = String(process.env.SCHEDULER_API_KEY || "").trim();

const config = {
  enabled: readBool(process.env.SCHEDULER_ENABLED, false),
  baseUrl,
  apiKey,
  /**
   * A batch classifies every case with one provider call. Query expansion,
   * provider retries and a 25-patient batch all live behind this budget.
   */
  timeoutMs: readInt(process.env.SCHEDULER_REQUEST_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, {
    min: MIN_TIMEOUT_MS,
    max: MAX_TIMEOUT_MS,
  }),
  healthTimeoutMs: readInt(process.env.SCHEDULER_HEALTH_TIMEOUT_MS, 5_000, {
    min: MIN_TIMEOUT_MS,
    max: MAX_TIMEOUT_MS,
  }),
  /** Generation is expensive and not idempotent; retry once at most. */
  readRetries: readInt(process.env.SCHEDULER_READ_RETRIES, 1, { min: 0, max: 2 }),
  retryBaseDelayMs: readInt(process.env.SCHEDULER_RETRY_BASE_DELAY_MS, 500, {
    min: 0,
    max: 5_000,
  }),
  /** Hard ceiling on a single batch, mirrored by the Python service. */
  maxBatch: readInt(process.env.SCHEDULER_MAX_BATCH, 25, { min: 1, max: 100 }),
  maxSlots: readInt(process.env.SCHEDULER_MAX_SLOTS, 200, { min: 1, max: 500 }),
  /** Clinical-governance gate. Must stay false until approval is recorded. */
  allowRealPatients: readBool(process.env.SCHEDULER_ALLOW_REAL_PATIENTS, false),
};

function isConfigured() {
  return Boolean(config.baseUrl && config.apiKey);
}

/** Ready to serve an application request right now. */
function isAvailable() {
  return config.enabled && isConfigured();
}

function describe() {
  return {
    enabled: config.enabled,
    configured: isConfigured(),
    baseUrlPresent: Boolean(config.baseUrl),
    apiKeyPresent: Boolean(config.apiKey),
    allowRealPatients: config.allowRealPatients,
    timeoutMs: config.timeoutMs,
    maxBatch: config.maxBatch,
    maxSlots: config.maxSlots,
  };
}

module.exports = { ...config, isConfigured, isAvailable, describe };
