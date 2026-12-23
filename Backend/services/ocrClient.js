/**
 * Typed client for Medora-ocr-service `POST /ocr/extract`.
 *
 * Design rules, all of which are load-bearing:
 *
 * - Uses Node's global `fetch` / `FormData` / `Blob`. No axios, no form-data
 *   package: `emailService.js` already uses global fetch, and adding a second
 *   HTTP stack to one process buys nothing.
 * - **Never logs clinical content.** No `raw_text`, no `lines`, no bytes. Only
 *   identifiers and metrics.
 * - Retries only what can succeed on a retry. A `400` is deterministic; retrying
 *   it burns CPU (Tesseract) or credits (Gemini) and fails identically.
 * - Validates the upstream body before returning it, so a malformed response
 *   becomes a typed error here instead of a crash three layers down.
 *
 * The client is a factory with a shared singleton, the same shape as
 * `integrations/ragClient.js`. That is what makes the timeout and
 * connection-refused branches testable without mutating process-wide state.
 */

const crypto = require("crypto");
const ocrConfig = require("../config/ocr");
const { userMessageFor } = require("../utils/documentErrors");

const DOC_TYPES = new Set([
  "lab_result",
  "prescription",
  "radiology",
  "medical_report",
]);
const MAX_RAW_TEXT_CHARS = 100_000;

/** Stable, machine-readable failures. `code` is what the API returns to the UI. */
class OcrError extends Error {
  constructor(
    code,
    message,
    {
      retryable = false,
      statusCode = null,
      upstreamCode = null,
      retryAfterMs = null,
    } = {},
  ) {
    super(message);
    this.name = "OcrError";
    this.code = code;
    this.retryable = retryable;
    this.statusCode = statusCode;
    this.upstreamCode = upstreamCode;
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * Normalise a date to `YYYY-MM-DD`, or null.
 *
 * The OCR service now guarantees ISO, but this is defence in depth for F3: a
 * non-ISO value that slips through becomes a wrong `doc_date` in the RAG store,
 * and that failure is silent.
 */
function normaliseIsoDate(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (!text) return null;

  let year;
  let month;
  let day;

  let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (match) {
    [, year, month, day] = match;
  } else {
    match = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (!match) return null;
    [, day, month, year] = match;
  }

  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (y < 1950 || y > 2099) return null;

  const resolved = new Date(Date.UTC(y, m - 1, d));
  if (
    resolved.getUTCFullYear() !== y ||
    resolved.getUTCMonth() !== m - 1 ||
    resolved.getUTCDate() !== d
  ) {
    return null;
  }
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Validate the `OcrOutput` contract. Field names are frozen — the OCR service
 * and midecalRag both depend on them.
 */
function parseOcrOutput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new OcrError("ocr_bad_response", userMessageFor("ocr_bad_response"), {
      retryable: true,
    });
  }

  const rawText = typeof body.raw_text === "string" ? body.raw_text : null;
  if (rawText === null) {
    throw new OcrError("ocr_bad_response", userMessageFor("ocr_bad_response"), {
      retryable: true,
    });
  }
  if (!rawText.trim()) {
    throw new OcrError("ocr_empty_text", userMessageFor("ocr_empty_text"), {
      retryable: false,
    });
  }
  if (rawText.length > MAX_RAW_TEXT_CHARS) {
    throw new OcrError("ocr_too_large", userMessageFor("ocr_too_large"), {
      retryable: false,
    });
  }

  if (
    body.lines !== undefined &&
    body.lines !== null &&
    !Array.isArray(body.lines)
  ) {
    throw new OcrError("ocr_bad_response", userMessageFor("ocr_bad_response"), {
      retryable: true,
    });
  }
  const lines = Array.isArray(body.lines)
    ? body.lines.map((line) => String(line))
    : [];

  const detected =
    typeof body.detected_doc_type === "string" &&
    DOC_TYPES.has(body.detected_doc_type)
      ? body.detected_doc_type
      : null;

  return {
    raw_text: rawText,
    lines,
    detected_doc_type: detected,
    extracted_date: normaliseIsoDate(body.extracted_date),
  };
}

function retryAfterMsFrom(response) {
  const header = response.headers.get("retry-after");
  if (!header) return null;

  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0)
    return Math.round(seconds * 1000);

  const asDate = Date.parse(header);
  if (!Number.isNaN(asDate)) return Math.max(0, asDate - Date.now());

  return null;
}

/** Map an HTTP failure to a typed error. Retryability is decided here, once. */
function mapUpstreamFailure(status, upstreamCode, retryAfterMs) {
  const base = { statusCode: status, upstreamCode, retryAfterMs };

  if (status === 401 || status === 403) {
    return new OcrError(
      "ocr_unauthorized",
      userMessageFor("ocr_unauthorized"),
      { ...base, retryable: false },
    );
  }
  if (status === 413) {
    return new OcrError("ocr_too_large", userMessageFor("ocr_too_large"), {
      ...base,
      retryable: false,
    });
  }
  if (status === 429) {
    return new OcrError(
      "ocr_rate_limited",
      userMessageFor("ocr_rate_limited"),
      { ...base, retryable: true },
    );
  }
  if (status === 503 && upstreamCode === "engine_unavailable") {
    // The file is fine; the service cannot read it (missing Tesseract / Gemini
    // key). Retryable so it completes on its own once the engine is installed.
    return new OcrError(
      "ocr_engine_unavailable",
      userMessageFor("ocr_engine_unavailable"),
      { ...base, retryable: true },
    );
  }
  if (status >= 500) {
    return new OcrError(
      "ocr_upstream_error",
      userMessageFor("ocr_upstream_error"),
      { ...base, retryable: true },
    );
  }
  if (status === 400) {
    if (upstreamCode === "empty_text") {
      return new OcrError("ocr_empty_text", userMessageFor("ocr_empty_text"), {
        ...base,
        retryable: false,
      });
    }
    return new OcrError(
      "ocr_invalid_document",
      userMessageFor("ocr_invalid_document"),
      { ...base, retryable: false },
    );
  }
  if (status === 404 || status === 405) {
    // Wrong OCR_SERVICE_URL: a configuration problem, not a transient one.
    return new OcrError(
      "ocr_unauthorized",
      userMessageFor("ocr_unauthorized"),
      { ...base, retryable: false },
    );
  }
  return new OcrError(
    "ocr_upstream_error",
    userMessageFor("ocr_upstream_error"),
    { ...base, retryable: true },
  );
}

function createOcrClient({
  config = ocrConfig,
  fetchImpl = globalThis.fetch,
  logger = console,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  function logEvent(event, fields) {
    logger.log(
      JSON.stringify({
        scope: "ocrClient",
        event,
        at: new Date().toISOString(),
        ...fields,
      }),
    );
  }

  function logWarning(event, fields) {
    logger.warn(
      JSON.stringify({
        scope: "ocrClient",
        event,
        at: new Date().toISOString(),
        ...fields,
      }),
    );
  }

  async function readJsonSafely(response) {
    const text = await response.text();
    if (!text) return null;
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  async function attemptExtract({
    fileBytes,
    filename,
    mimeType,
    engine,
    requestId,
  }) {
    const form = new FormData();
    form.append(
      "file",
      new Blob([fileBytes], { type: mimeType }),
      filename || "document",
    );
    if (engine) form.append("engine", engine);

    const startedAt = Date.now();

    let response;
    try {
      response = await fetchImpl(config.extractUrl, {
        method: "POST",
        headers: {
          "X-API-Key": config.apiKey,
          "X-Request-ID": requestId,
        },
        body: form,
        signal: AbortSignal.timeout(config.timeoutMs),
      });
    } catch (err) {
      // Connection refused, DNS failure, TLS error, or the timeout abort.
      const timedOut =
        err && (err.name === "TimeoutError" || err.name === "AbortError");
      logWarning("ocr_unreachable", {
        requestId,
        timedOut,
        errorName: err && err.name,
        durationMs: Date.now() - startedAt,
      });
      throw new OcrError("ocr_unreachable", userMessageFor("ocr_unreachable"), {
        retryable: true,
        upstreamCode: timedOut ? "timeout" : "network",
      });
    }

    const body = await readJsonSafely(response);

    if (!response.ok) {
      const upstreamCode =
        body && typeof body.error === "string" ? body.error : null;
      const mapped = mapUpstreamFailure(
        response.status,
        upstreamCode,
        retryAfterMsFrom(response),
      );
      logWarning("ocr_upstream_failure", {
        requestId,
        status: response.status,
        upstreamCode,
        code: mapped.code,
        retryable: mapped.retryable,
        durationMs: Date.now() - startedAt,
      });
      throw mapped;
    }

    const output = parseOcrOutput(body);
    const pagesHeader = Number(response.headers.get("x-ocr-pages"));
    const countsHeader = response.headers.get("x-ocr-page-lines");
    const counts = countsHeader && /^\d+(,\d+)*$/.test(countsHeader) ? countsHeader.split(",").map(Number) : null;
    const pageLineCounts = counts && counts.length === pagesHeader && counts.every(Number.isSafeInteger) && counts.reduce((sum,count)=>sum+count,0) === output.lines.length ? counts : null;

    return {
      output,
      engineUsed: response.headers.get("x-ocr-engine") || "unknown",
      pages: Number.isInteger(pagesHeader) && pagesHeader > 0 ? pagesHeader : null,
      pageLineCounts,
      durationMs: Date.now() - startedAt,
    };
  }

  function backoffMs(attempt) {
    const base = Math.min(8000, 400 * 2 ** attempt);
    return base + Math.floor(Math.random() * 200);
  }

  /**
   * Extract text from a document via the OCR service.
   *
   * @param {object} args
   * @param {Buffer} args.fileBytes
   * @param {string} args.filename
   * @param {string} args.mimeType
   * @param {'auto'|'tesseract'|'gemini'} [args.engine]
   * @param {string} [args.requestId]     propagated as X-Request-ID
   * @param {string} [args.documentId]    logging correlation only
   * @returns {Promise<{output: object, engineUsed: string, pages: number, durationMs: number}>}
   * @throws {OcrError} with `.code` and `.retryable`
   */
  /**
   * Fail closed per call. The module no longer throws at import, so this is the
   * single place that decides an unconfigured OCR integration is unusable.
   */
  function assertConfigured() {
    if (typeof config.isConfigured === "function" && !config.isConfigured()) {
      throw new OcrError(
        "ocr_not_configured",
        userMessageFor("ocr_not_configured"),
        {
          retryable: false,
        },
      );
    }
    if (!config.extractUrl || !config.apiKey) {
      throw new OcrError(
        "ocr_not_configured",
        userMessageFor("ocr_not_configured"),
        {
          retryable: false,
        },
      );
    }
  }

  async function extract({
    fileBytes,
    filename,
    mimeType,
    engine,
    requestId,
    documentId = null,
  }) {
    assertConfigured();
    if (!Buffer.isBuffer(fileBytes) || fileBytes.length === 0) {
      throw new OcrError(
        "ocr_invalid_document",
        userMessageFor("ocr_invalid_document"),
        {
          retryable: false,
        },
      );
    }
    if (fileBytes.length > config.maxBytes) {
      throw new OcrError("ocr_too_large", userMessageFor("ocr_too_large"), {
        retryable: false,
      });
    }

    const correlationId = requestId || crypto.randomUUID();
    const selectedEngine = engine || config.patientEngine;

    let lastError;
    for (let attempt = 0; attempt <= config.maxRetries; attempt += 1) {
      try {
        const result = await attemptExtract({
          fileBytes,
          filename,
          mimeType,
          engine: selectedEngine,
          requestId: correlationId,
        });

        logEvent("ocr_extracted", {
          requestId: correlationId,
          documentId,
          engineUsed: result.engineUsed,
          pages: result.pages,
          rawTextLength: result.output.raw_text.length,
          lineCount: result.output.lines.length,
          durationMs: result.durationMs,
          attempts: attempt + 1,
        });

        return result;
      } catch (err) {
        lastError = err;
        if (
          !(err instanceof OcrError) ||
          !err.retryable ||
          attempt >= config.maxRetries
        )
          break;

        const delay =
          err.retryAfterMs !== null ? err.retryAfterMs : backoffMs(attempt);
        // Long provider cooldowns are handled by the durable job retry.
        if (delay > 60_000) break;
        logWarning("ocr_retry", {
          requestId: correlationId,
          documentId,
          code: err.code,
          attempt: attempt + 1,
          delayMs: delay,
        });
        await sleep(delay);
      }
    }

    logWarning("ocr_failed", {
      requestId: correlationId,
      documentId,
      code: lastError && lastError.code,
      retryable: Boolean(lastError && lastError.retryable),
    });

    throw lastError;
  }

  return { extract };
}

module.exports = {
  createOcrClient,
  OcrError,
  normaliseIsoDate,
  parseOcrOutput,
  userMessageFor,
  DOC_TYPES,
  MAX_RAW_TEXT_CHARS,
  // Shared singleton: one client, one configuration, one retry policy.
  ...createOcrClient(),
};
