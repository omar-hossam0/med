/**
 * Configuration for the Medora OCR service client.
 *
 * `loadOcrConfig()` still throws on an invalid environment, and tests call it
 * directly to assert that. The MODULE, however, must not throw: `server.js`
 * reaches this file through the document routes, so a load-time throw took the
 * whole API down whenever OCR was unconfigured — including appointment booking,
 * the patient portal and every unrelated route. An unconfigured OCR integration
 * therefore fails CLOSED per operation (`ocr_not_configured`) instead of
 * preventing Medora from starting.
 *
 * `OCR_SERVICE_URL` must point at port 8001: midecalRag binds 8000 and the two
 * services collide otherwise (risk R12 in OCR_INTEGRATION_ACTION_PLAN.md).
 */

const path = require("path");
const dotenv = require("dotenv");
const { UUID_REGEX } = require("../utils/validators");

// Load the same file the rest of the backend uses. `dotenv` never overrides a
// variable that already exists, so this is safe alongside config/db.js. Doing it
// here — rather than relying on config/db being imported first — keeps this
// module correct on its own: requiring services/ocrClient directly used to throw
// "not configured" purely because of import order.
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const DEFAULT_TIMEOUT_MS = 120_000;
const DEFAULT_MAX_BYTES = 20 * 1024 * 1024;
const DEFAULT_MAX_RETRIES = 2;

/** D6: patient documents are never sent to Gemini. Tesseract runs locally. */
const DEFAULT_PATIENT_ENGINE = "tesseract";

const ALLOWED_ENGINES = new Set(["auto", "tesseract", "gemini"]);

class OcrConfigError extends Error {
  constructor(problems) {
    super(
      "OCR client is not configured. " +
        problems.join(" ") +
        " See Backend/.env.example for the required values."
    );
    this.name = "OcrConfigError";
    this.problems = problems;
  }
}

function positiveInt(raw, fallback, label, problems) {
  if (raw === undefined || raw === null || String(raw).trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    problems.push(`${label} must be a positive integer (got "${raw}").`);
    return fallback;
  }
  return value;
}

/**
 * Pure loader so tests can validate without mutating the real environment.
 * @returns {Readonly<object>}
 */
function loadOcrConfig(env = process.env) {
  const problems = [];

  const rawUrl = String(env.OCR_SERVICE_URL || "").trim();
  let baseUrl = "";
  if (!rawUrl) {
    problems.push("OCR_SERVICE_URL is required (for example http://127.0.0.1:8001).");
  } else {
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        problems.push("OCR_SERVICE_URL must use http or https.");
      } else {
        baseUrl = rawUrl.replace(/\/+$/, "");
      }
    } catch {
      problems.push(`OCR_SERVICE_URL is not a valid URL (got "${rawUrl}").`);
    }
  }

  const apiKey = String(env.OCR_SERVICE_API_KEY || "").trim();
  if (!apiKey) {
    problems.push(
      "OCR_SERVICE_API_KEY is required and must equal CAREOS_API_KEY in Medora-ocr-service/.env."
    );
  }

  const timeoutMs = positiveInt(env.OCR_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, "OCR_TIMEOUT_MS", problems);
  const maxBytes = positiveInt(env.OCR_MAX_BYTES, DEFAULT_MAX_BYTES, "OCR_MAX_BYTES", problems);
  const maxRetries = positiveInt(env.OCR_MAX_RETRIES, DEFAULT_MAX_RETRIES, "OCR_MAX_RETRIES", problems);

  const patientEngine = String(env.OCR_PATIENT_ENGINE || DEFAULT_PATIENT_ENGINE).trim().toLowerCase();
  if (!ALLOWED_ENGINES.has(patientEngine)) {
    problems.push(
      `OCR_PATIENT_ENGINE must be one of auto, tesseract, gemini (got "${patientEngine}").`
    );
  }
  const geminiDemoPatientIds = String(env.OCR_GEMINI_DEMO_PATIENT_IDS || "")
    .split(",")
    .map((id) => id.trim().toLowerCase())
    .filter(Boolean);
  if (geminiDemoPatientIds.some((id) => !UUID_REGEX.test(id))) {
    problems.push("OCR_GEMINI_DEMO_PATIENT_IDS must contain comma-separated patient UUIDs.");
  }

  if (problems.length > 0) throw new OcrConfigError(problems);

  return Object.freeze({
    baseUrl,
    apiKey,
    timeoutMs,
    maxBytes,
    maxRetries,
    patientEngine,
    geminiDemoPatientIds: Object.freeze(geminiDemoPatientIds),
    extractUrl: `${baseUrl}/ocr/extract`,
  });
}

/**
 * Load without throwing, so importing this module can never break the API.
 * Returns the parsed values when valid, or the defaults plus the problems.
 */
function loadOcrConfigSafe(env = process.env) {
  try {
    return { configured: true, problems: [], values: loadOcrConfig(env) };
  } catch (err) {
    if (!(err instanceof OcrConfigError)) throw err;
    return {
      configured: false,
      problems: err.problems,
      values: Object.freeze({
        baseUrl: "",
        apiKey: "",
        timeoutMs: DEFAULT_TIMEOUT_MS,
        maxBytes: DEFAULT_MAX_BYTES,
        maxRetries: DEFAULT_MAX_RETRIES,
        patientEngine: DEFAULT_PATIENT_ENGINE,
        geminiDemoPatientIds: Object.freeze([]),
        extractUrl: "",
      }),
    };
  }
}

const loaded = loadOcrConfigSafe();

function patientEngineFor(patientUserId) {
  const { patientEngine, geminiDemoPatientIds } = loaded.values;
  if (patientEngine === "gemini" && geminiDemoPatientIds.length > 0) {
    return geminiDemoPatientIds.includes(String(patientUserId).toLowerCase())
      ? patientEngine
      : DEFAULT_PATIENT_ENGINE;
  }
  return patientEngine;
}

module.exports = {
  ...loaded.values,
  configured: loaded.configured,
  problems: loaded.problems,
  isConfigured: () => loaded.configured,
  patientEngineFor,
  loadOcrConfig,
  loadOcrConfigSafe,
  OcrConfigError,
  DEFAULT_MAX_BYTES,
};
