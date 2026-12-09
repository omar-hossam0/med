/**
 * Configuration for the Medora OCR service client.
 *
 * Validation happens at module load and throws, deliberately. The alternative —
 * starting with no OCR service configured — produces documents that sit in
 * `ocr_pending` forever with no explanation, which is the failure mode this
 * whole integration exists to avoid. A missing variable must be impossible to
 * miss, and the message must say exactly how to fix it.
 *
 * `OCR_SERVICE_URL` must point at port 8001: midecalRag binds 8000 and the two
 * services collide otherwise (risk R12 in OCR_INTEGRATION_ACTION_PLAN.md).
 */

const path = require("path");
const dotenv = require("dotenv");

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
  if (patientEngine === "gemini") {
    // Allowed only as an explicit, recorded decision — it sends PHI to a third party.
    console.warn(
      "[ocr] OCR_PATIENT_ENGINE=gemini: patient document images will be sent to Google Gemini. " +
        "This requires an explicit compliance decision (D6)."
    );
  }

  if (problems.length > 0) throw new OcrConfigError(problems);

  return Object.freeze({
    baseUrl,
    apiKey,
    timeoutMs,
    maxBytes,
    maxRetries,
    patientEngine,
    extractUrl: `${baseUrl}/ocr/extract`,
  });
}

const loaded = loadOcrConfig();

module.exports = {
  ...loaded,
  loadOcrConfig,
  OcrConfigError,
  DEFAULT_MAX_BYTES,
};
