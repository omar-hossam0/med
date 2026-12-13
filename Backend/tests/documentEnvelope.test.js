/**
 * Envelope tests for the RAG handoff (P6).
 *
 * The human-in-the-loop rule is the single most important property of this
 * payload: `user_selected_type` and `user_selected_date` are what the RAG stores
 * as the record, and the model's guesses travel alongside as evidence only. If
 * those two ever swap, every downstream answer is built on a machine guess that
 * nobody confirmed — and nothing would fail loudly.
 *
 * Offline: no database, no HTTP.
 *
 * Run: node --test tests/documentEnvelope.test.js
 */

process.env.OCR_SERVICE_URL = process.env.OCR_SERVICE_URL || "http://127.0.0.1:1";
process.env.OCR_SERVICE_API_KEY = process.env.OCR_SERVICE_API_KEY || "envelope-test-key";

const { test } = require("node:test");
const assert = require("node:assert/strict");

const { buildIngestPayload } = require("../services/documentJobRunner");

const VERSION_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_VERSION_ID = "44444444-4444-4444-8444-444444444444";
/** The logical document id carried by `documentRow()`. */
const DOCUMENT_ID = "22222222-2222-4222-8222-222222222222";

function documentRow(overrides = {}) {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    patient_user_id: "33333333-3333-4333-8333-333333333333",
    user_selected_type: "prescription",
    user_selected_date: "2026-10-15",
    created_at: new Date("2026-10-15T12:00:00Z"),
    ...overrides,
  };
}

function versionRow(overrides = {}) {
  return {
    id: VERSION_ID,
    ocr_raw_text: "Rx: Amoxicillin 500mg",
    ocr_lines: ["Rx: Amoxicillin 500mg"],
    ocr_detected_doc_type: "lab_result",
    ocr_extracted_date: "2026-10-14",
    ...overrides,
  };
}

test("the user's type and date win over the model's guesses", () => {
  const payload = buildIngestPayload(documentRow(), versionRow());

  assert.equal(payload.user_selected_type, "prescription", "the human's choice must be stored");
  assert.equal(payload.user_selected_date, "2026-10-15", "the human's date must be stored");

  // The model's disagreement is preserved as evidence, not applied.
  assert.equal(payload.ocr_output.detected_doc_type, "lab_result");
  assert.equal(payload.ocr_output.extracted_date, "2026-10-14");
});

test("a missing user date stays null rather than inheriting the model's date", () => {
  const payload = buildIngestPayload(documentRow({ user_selected_date: null }), versionRow());

  assert.equal(payload.user_selected_date, null);
  assert.equal(payload.ocr_output.extracted_date, "2026-10-14");
});

test("document_id names the LOGICAL document, not the version", () => {
  const first = buildIngestPayload(documentRow(), versionRow());
  const second = buildIngestPayload(documentRow(), versionRow());

  // The ingestion contract requires a stable id across updates so the RAG can
  // replace its internal version. Keying this on the version id gave every
  // upload a new id and left superseded vectors searchable.
  assert.equal(first.document_id, `doc:${DOCUMENT_ID}`);
  assert.notEqual(first.document_id, `doc:${VERSION_ID}`);
  assert.equal(second.document_id, first.document_id, "a retry must not create a second document");
});

test("a re-upload keeps the same document_id and only the version differs", () => {
  const v1 = buildIngestPayload(documentRow(), versionRow());
  const v2 = buildIngestPayload(documentRow(), versionRow({ id: OTHER_VERSION_ID }));

  assert.equal(v1.document_id, v2.document_id, "the logical document identity must not change");
  assert.notEqual(v1.document_id, `doc:${OTHER_VERSION_ID}`);
});

test("carries exactly the contract fields and no session report", () => {
  const payload = buildIngestPayload(documentRow(), versionRow());

  assert.deepEqual(Object.keys(payload).sort(), [
    "document_id",
    "ocr_output",
    "patient_id",
    "session_report_data",
    "uploaded_at",
    "user_selected_date",
    "user_selected_type",
  ]);
  assert.equal(payload.session_report_data, null, "a document upload is never a session report");
  assert.deepEqual(Object.keys(payload.ocr_output).sort(), [
    "detected_doc_type",
    "extracted_date",
    "lines",
    "raw_text",
  ]);
});

test("internal indexing retains the version's text and ordered lines", () => {
  const version = versionRow({ ocr_raw_text: "first\nsecond", ocr_lines: ["first", "second"] });
  const payload = buildIngestPayload(documentRow(), version);
  assert.equal(payload.ocr_output.raw_text, version.ocr_raw_text);
  assert.deepEqual(payload.ocr_output.lines, version.ocr_lines);
});

test("uploaded_at is ISO-8601 UTC", () => {
  const payload = buildIngestPayload(documentRow(), versionRow());
  assert.equal(payload.uploaded_at, "2026-10-15T12:00:00.000Z");
});

test("a null detected type and empty lines are still contract-valid", () => {
  const payload = buildIngestPayload(
    documentRow({ user_selected_date: null }),
    versionRow({ ocr_detected_doc_type: null, ocr_extracted_date: null, ocr_lines: null })
  );

  assert.equal(payload.ocr_output.detected_doc_type, null);
  assert.equal(payload.ocr_output.extracted_date, null);
  assert.deepEqual(payload.ocr_output.lines, []);
});
