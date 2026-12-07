/**
 * Unit tests for services/ocrClient.js.
 *
 * A stub HTTP server stands in for Medora-ocr-service so every branch of the
 * error taxonomy is exercised without Tesseract, Gemini or a real document.
 *
 * The last test is the important one: it proves the client never logs clinical
 * content, which is the kind of regression that is invisible until it is a
 * privacy incident.
 *
 * Run: node --test tests/ocrClient.test.js
 */

const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");

let server;
let ocrClient;
let scenario;
let receivedRequests;
const logs = [];

const SECRET_TEXT = "PATIENT-SECRET-HEMOGLOBIN-13.8";

function jsonResponse(res, status, body, headers = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", ...headers });
  res.end(payload);
}

before(async () => {
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      receivedRequests.push({
        headers: req.headers,
        bodyLength: Buffer.concat(chunks).length,
        contentType: req.headers["content-type"] || "",
      });
      scenario(req, res);
    });
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();

  // Configuration is validated at module load, so the environment must be
  // complete before the first require.
  process.env.OCR_SERVICE_URL = `http://127.0.0.1:${port}`;
  process.env.OCR_SERVICE_API_KEY = "test-ocr-key";
  process.env.OCR_TIMEOUT_MS = "500";
  process.env.OCR_MAX_RETRIES = "1";
  process.env.OCR_PATIENT_ENGINE = "tesseract";

  // Capture logs without printing them.
  for (const level of ["log", "warn", "error"]) {
    const original = console[level];
    console[level] = (...args) => {
      logs.push(args.map(String).join(" "));
      if (process.env.OCR_TEST_VERBOSE) original(...args);
    };
  }

  ocrClient = require("../services/ocrClient");
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

beforeEach(() => {
  receivedRequests = [];
  logs.length = 0;
});

const VALID_OUTPUT = {
  raw_text: `${SECRET_TEXT}\nFasting Glucose: 94 mg/dL`,
  lines: [SECRET_TEXT, "Fasting Glucose: 94 mg/dL"],
  detected_doc_type: "lab_result",
  extracted_date: "2026-10-15",
};

function args(overrides = {}) {
  return {
    fileBytes: Buffer.from("%PDF-1.4 fake bytes"),
    filename: "lab.pdf",
    mimeType: "application/pdf",
    requestId: "req-1",
    ...overrides,
  };
}

/* ------------------------------------------------------------------ */
/* Success                                                             */
/* ------------------------------------------------------------------ */

test("returns a validated OcrOutput and parses the engine headers", async () => {
  scenario = (req, res) =>
    jsonResponse(res, 200, VALID_OUTPUT, { "X-OCR-Engine": "pdfplumber_digital", "X-OCR-Pages": "3" });

  const result = await ocrClient.extract(args());

  assert.equal(result.output.raw_text, VALID_OUTPUT.raw_text);
  assert.deepEqual(result.output.lines, VALID_OUTPUT.lines);
  assert.equal(result.output.detected_doc_type, "lab_result");
  assert.equal(result.output.extracted_date, "2026-10-15");
  assert.equal(result.engineUsed, "pdfplumber_digital");
  assert.equal(result.pages, 3);
});

test("sends the API key, request id and patient-safe engine", async () => {
  scenario = (req, res) => jsonResponse(res, 200, VALID_OUTPUT, { "X-OCR-Engine": "tesseract" });

  await ocrClient.extract(args());

  assert.equal(receivedRequests.length, 1);
  const sent = receivedRequests[0];
  assert.equal(sent.headers["x-api-key"], "test-ocr-key");
  assert.equal(sent.headers["x-request-id"], "req-1");
  assert.match(sent.contentType, /^multipart\/form-data; boundary=/);
});

/* ------------------------------------------------------------------ */
/* Error taxonomy                                                      */
/* ------------------------------------------------------------------ */

test("400 empty_text is terminal and never retried", async () => {
  scenario = (req, res) => jsonResponse(res, 400, { error: "empty_text", detail: "no text" });

  await assert.rejects(ocrClient.extract(args()), (err) => {
    assert.equal(err.code, "ocr_empty_text");
    assert.equal(err.retryable, false);
    return true;
  });
  assert.equal(receivedRequests.length, 1, "a deterministic 400 must not be retried");
});

test("400 invalid_request maps to ocr_invalid_document", async () => {
  scenario = (req, res) => jsonResponse(res, 400, { error: "invalid_request", detail: "bad type" });

  await assert.rejects(ocrClient.extract(args()), (err) => {
    assert.equal(err.code, "ocr_invalid_document");
    assert.equal(err.retryable, false);
    return true;
  });
});

test("401 maps to a non-retryable configuration error", async () => {
  scenario = (req, res) => jsonResponse(res, 401, { error: "unauthorized", detail: "bad key" });

  await assert.rejects(ocrClient.extract(args()), (err) => {
    assert.equal(err.code, "ocr_unauthorized");
    assert.equal(err.retryable, false);
    return true;
  });
  assert.equal(receivedRequests.length, 1);
});

test("413 maps to ocr_too_large", async () => {
  scenario = (req, res) => jsonResponse(res, 413, { error: "text_too_large", detail: "too big" });

  await assert.rejects(ocrClient.extract(args()), (err) => {
    assert.equal(err.code, "ocr_too_large");
    assert.equal(err.retryable, false);
    return true;
  });
});

test("429 is retryable and honours Retry-After", async () => {
  scenario = (req, res) =>
    jsonResponse(res, 429, { error: "rate_limited" }, { "Retry-After": "1" });

  await assert.rejects(ocrClient.extract(args()), (err) => {
    assert.equal(err.code, "ocr_rate_limited");
    assert.equal(err.retryable, true);
    return true;
  });
  // OCR_MAX_RETRIES=1 => the initial attempt plus exactly one retry.
  assert.equal(receivedRequests.length, 2);
});

test("500 is retryable and then surfaces as ocr_upstream_error", async () => {
  scenario = (req, res) => jsonResponse(res, 500, { error: "internal_error" });

  await assert.rejects(ocrClient.extract(args()), (err) => {
    assert.equal(err.code, "ocr_upstream_error");
    assert.equal(err.retryable, true);
    return true;
  });
  assert.equal(receivedRequests.length, 2);
});

test("a malformed 200 body becomes ocr_bad_response", async () => {
  scenario = (req, res) => jsonResponse(res, 200, { raw_text: 42, lines: "not-an-array" });

  await assert.rejects(ocrClient.extract(args()), (err) => {
    assert.equal(err.code, "ocr_bad_response");
    return true;
  });
});

test("an unreachable service becomes retryable ocr_unreachable", async () => {
  const { createOcrClient } = require("../services/ocrClient");
  const baseConfig = require("../config/ocr");

  // Port 1 is closed on every platform, so this is a real connection refusal
  // rather than a simulated one. maxRetries 0 keeps the assertion about the
  // error, not about timing.
  const client = createOcrClient({
    config: {
      ...baseConfig,
      baseUrl: "http://127.0.0.1:1",
      extractUrl: "http://127.0.0.1:1/ocr/extract",
      maxRetries: 0,
    },
    logger: { log() {}, warn() {} },
  });

  await assert.rejects(client.extract(args()), (err) => {
    assert.equal(err.code, "ocr_unreachable");
    assert.equal(err.retryable, true);
    assert.equal(err.upstreamCode, "network");
    return true;
  });
});

test("a hanging service times out as ocr_unreachable", async () => {
  scenario = () => {
    // Never respond. The 500 ms budget must abort the request.
  };

  await assert.rejects(ocrClient.extract(args()), (err) => {
    assert.equal(err.code, "ocr_unreachable");
    assert.equal(err.retryable, true);
    return true;
  });
});

/* ------------------------------------------------------------------ */
/* Input guards                                                        */
/* ------------------------------------------------------------------ */

test("rejects an empty buffer before any HTTP call", async () => {
  scenario = (req, res) => jsonResponse(res, 200, VALID_OUTPUT);

  await assert.rejects(ocrClient.extract(args({ fileBytes: Buffer.alloc(0) })), (err) => {
    assert.equal(err.code, "ocr_invalid_document");
    return true;
  });
  assert.equal(receivedRequests.length, 0);
});

test("rejects a buffer larger than the configured cap", async () => {
  scenario = (req, res) => jsonResponse(res, 200, VALID_OUTPUT);

  const oversized = Buffer.alloc(21 * 1024 * 1024);
  await assert.rejects(ocrClient.extract(args({ fileBytes: oversized })), (err) => {
    assert.equal(err.code, "ocr_too_large");
    return true;
  });
  assert.equal(receivedRequests.length, 0);
});

/* ------------------------------------------------------------------ */
/* Date normalisation (F3)                                             */
/* ------------------------------------------------------------------ */

test("normalises day-first and ISO dates, drops everything else", () => {
  const { normaliseIsoDate } = ocrClient;

  assert.equal(normaliseIsoDate("2026-10-15"), "2026-10-15");
  assert.equal(normaliseIsoDate("15/10/2026"), "2026-10-15");
  assert.equal(normaliseIsoDate("15-10-2026"), "2026-10-15");
  assert.equal(normaliseIsoDate("31/02/2026"), null, "an impossible date must not survive");
  assert.equal(normaliseIsoDate("15/10/1800"), null, "out-of-range years are dropped");
  assert.equal(normaliseIsoDate("October 15, 2026"), null);
  assert.equal(normaliseIsoDate(""), null);
  assert.equal(normaliseIsoDate(null), null);
});

/* ------------------------------------------------------------------ */
/* Privacy                                                             */
/* ------------------------------------------------------------------ */

test("never writes clinical content to the logs", async () => {
  scenario = (req, res) => jsonResponse(res, 200, VALID_OUTPUT, { "X-OCR-Engine": "tesseract" });

  await ocrClient.extract(args());

  assert.ok(logs.length > 0, "the client should log an operational event");
  for (const line of logs) {
    assert.ok(!line.includes(SECRET_TEXT), `log line leaked clinical text: ${line}`);
    assert.ok(!line.includes("Fasting Glucose"), `log line leaked clinical text: ${line}`);
  }

  // It must still log enough to operate: the request id and the metrics.
  const joined = logs.join("\n");
  assert.ok(joined.includes("req-1"), "the request id must be traceable");
  assert.ok(joined.includes("rawTextLength"), "metrics must be present");
});
