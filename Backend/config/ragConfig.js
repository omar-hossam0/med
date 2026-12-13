/**
 * Configuration for the Python Medical RAG service.
 *
 * The RAG service is INTERNAL. The browser never talks to it and never sees
 * these values: only this backend holds the shared service key. Everything the
 * Express app needs is a base URL, that key and a time budget.
 *
 * Deliberately absent: Qdrant credentials, OpenRouter/Gemini keys, embedding
 * settings, the SQLite manifest path. Those belong to the Python process; the
 * backend must never be able to reach into its storage.
 *
 * `isConfigured()` is the single source of truth for "can we call the RAG at
 * all". When it is false every RAG operation fails closed with a 503 instead of
 * guessing a default endpoint.
 */
const path = require("path");
const dotenv = require("dotenv");

// Same file the rest of the backend loads. `dotenv` does not override variables
// that already exist in the process environment, so loading it twice is safe.
dotenv.config({ path: path.resolve(__dirname, "../.env") });

/** The RAG applies its own provider retries; a short budget would only add failures. */
const DEFAULT_TIMEOUT_MS = 60_000;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 300_000;

function readInt(raw, fallback, { min, max }) {
  const value = Number(raw);
  if (!Number.isFinite(value) || !Number.isInteger(value)) return fallback;
  if (value < min || value > max) return fallback;
  return value;
}

function readBaseUrl(raw) {
  const text = String(raw || "").trim();
  if (!text) return "";
  // Trailing slashes would produce "//rag/ask" once a path is appended.
  return text.replace(/\/+$/, "");
}

const baseUrl = readBaseUrl(process.env.RAG_BASE_URL);
const apiKey = String(process.env.RAG_API_KEY || "").trim();

const config = {
  baseUrl,
  apiKey,
  /**
   * Ask and patient-summary may legitimately take a minute: query expansion,
   * primary provider, Gemini fallback and one stricter verification retry all
   * live behind a single HTTP call.
   */
  timeoutMs: readInt(process.env.RAG_REQUEST_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, {
    min: MIN_TIMEOUT_MS,
    max: MAX_TIMEOUT_MS,
  }),
  /** Health is a liveness probe, not a pipeline run: it gets a short budget. */
  /** Status polling must fail fast: it runs in the worker loop. */
  statusTimeoutMs: readInt(process.env.RAG_STATUS_TIMEOUT_MS, 8_000, {
    min: MIN_TIMEOUT_MS,
    max: MAX_TIMEOUT_MS,
  }),
  healthTimeoutMs: readInt(process.env.RAG_HEALTH_TIMEOUT_MS, 5_000, {
    min: MIN_TIMEOUT_MS,
    max: MAX_TIMEOUT_MS,
  }),
  /**
   * Ingestion is the one operation that must NOT be retried blindly: a timeout
   * does not prove the service rejected the document, and the upstream pipeline
   * is asynchronous anyway. Zero retries by default.
   */
  ingestRetries: readInt(process.env.RAG_INGEST_RETRIES, 0, { min: 0, max: 2 }),
  /** Ask/summary retry only confirmed transient failures (network, 429, 5xx). */
  readRetries: readInt(process.env.RAG_READ_RETRIES, 1, { min: 0, max: 3 }),
  /** Base delay for exponential backoff; bounded so a doctor is never left waiting. */
  retryBaseDelayMs: readInt(process.env.RAG_RETRY_BASE_DELAY_MS, 400, {
    min: 0,
    max: 5_000,
  }),
};

function isConfigured() {
  return Boolean(config.baseUrl && config.apiKey);
}

/**
 * A description of the configuration for logs and the readiness probe.
 * Only names and booleans — never a value, never a prefix of a value.
 */
function describe() {
  return {
    configured: isConfigured(),
    baseUrlPresent: Boolean(config.baseUrl),
    apiKeyPresent: Boolean(config.apiKey),
    timeoutMs: config.timeoutMs,
    statusTimeoutMs: config.statusTimeoutMs,
    ingestRetries: config.ingestRetries,
    readRetries: config.readRetries,
  };
}

module.exports = { ...config, isConfigured, describe };
