/** Offline HTTP contract. Real routes, authorization, controllers and serializers.
 * Only sessions, database I/O, storage and background work are synthetic. */
const { after, before, beforeEach, mock, test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");

mock.method(require("dotenv"), "config", () => ({ parsed: {} }));
process.env.OCR_SERVICE_URL = "http://127.0.0.1:1";
process.env.OCR_SERVICE_API_KEY = randomUUID();
process.env.RAG_BASE_URL = "";
process.env.RAG_API_KEY = "";
process.env.DISABLE_DOCUMENT_JOB_RUNNER = "1";

const { serializeDocument } = require("../utils/documentSerializers");
const { generateCsrfToken } = require("../middleware/csrf");
const pool = require("../config/db");
const { makePdf } = require("./helpers/pdf");

const marker = "synthetic-private-marker";
const id = randomUUID();
const owner = randomUUID();
const doctor = randomUUID();
const rawText = marker + "-text";
const lines = [marker + "-line"];
const documentKeys = [
  "id", "patientUserId", "uploadedByUserId", "type", "typeLabel", "date", "title",
  "status", "version", "ocr", "rag", "canRetry", "consent", "quality", "review", "createdAt", "updatedAt",
];
const ocrKeys = [
  "engine", "pages", "pageLineCounts", "detectedType", "detectedTypeLabel", "extractedDate",
  "typeMismatch", "dateMismatch", "hasText", "errorCode", "errorMessage", "attempts",
];

function keys(value, expected) {
  assert.deepEqual(Object.keys(value).sort(), [...expected].sort());
}

function assertPrivateFieldsAbsent(body) {
  const json = JSON.stringify(body);
  assert.equal(json.includes(marker), false, "response contains private fixture data");
  const privateKey = /"(?:ocrText|ocrLines|raw_text|ocr_raw_text|ocr_lines|file_key|fileKey|checksum)":/;
  assert.equal(privateKey.test(json), false, "response contains a private key");
}

function assertDisclosureMetadata(doc) {
  keys(doc.consent, ["externalRequired", "scope", "version", "grantedAt"]);
  keys(doc.quality, ["machineRead", "needsReview", "reason"]);
  keys(doc.review, ["status", "reviewedAt", "requiresReindex"]);
  assert.equal(typeof doc.review.requiresReindex, "boolean");
  assert.equal(typeof doc.consent.externalRequired, "boolean");
  assert.equal(doc.canRetry, !doc.review.requiresReindex && ["ocr_failed", "rag_failed", "ocr_succeeded"].includes(doc.status));
  assert.equal(doc.quality.machineRead, true);
  assert.equal(doc.quality.needsReview, doc.ocr.typeMismatch || doc.ocr.dateMismatch);
  assert.equal(doc.quality.reason, doc.ocr.typeMismatch ? "type_mismatch" : doc.ocr.dateMismatch ? "date_mismatch" : null);
}

function assertMetadata(doc) {
  assert.equal(Object.hasOwn(doc, "ocrText"), false);
  assert.equal(Object.hasOwn(doc, "ocrLines"), false);
  keys(doc, documentKeys);
  keys(doc.ocr, ocrKeys);
  keys(doc.rag, ["status", "attempts", "errorCode", "errorMessage", "requestedAt"]);
  keys(doc.version, ["id", "number", "mimeType", "sizeBytes", "pageCount"]);
  assertDisclosureMetadata(doc);
  assertPrivateFieldsAbsent(doc);
}

let row;
beforeEach(() => {
  row = {
    id, patient_user_id: owner, uploaded_by_user_id: owner, deleted_at: null,
    user_selected_type: "prescription", user_selected_date: "2026-10-15",
    title: "Fixture", status: "ocr_succeeded", created_at: new Date(), updated_at: new Date(),
    version_id: randomUUID(), version_number: 1, mime_type: "application/pdf", file_size_bytes: 400,
    file_key: marker, file_storage_provider: marker, file_checksum_sha256: marker,
    ocr_consent_actor_user_id: marker,
    ocr_raw_text: rawText, ocr_lines: lines, ocr_attempts: 1, rag_attempts: 0,
    ocr_engine: "pdfplumber_digital", page_count: 1,
    ocr_detected_doc_type: "lab_result", ocr_extracted_date: "2026-10-14",
  };
});

test("consent metadata distinguishes absent and recorded consent without exposing the actor", () => {
  const options = { externalOcrRequired: true };
  const missing = serializeDocument(row, options);
  assertMetadata(missing);
  assert.deepEqual(missing.consent, { externalRequired: true, scope: null, version: null, grantedAt: null });
  const grantedAt = "2026-12-13T10:00:00.000Z";
  const granted = serializeDocument({
    ...row, ocr_consent_scope: "gemini_transfer", ocr_consent_version: "2026-12-13",
    ocr_consent_at: new Date(grantedAt),
  }, options);
  assertMetadata(granted);
  assert.deepEqual(granted.consent, {
    externalRequired: true, scope: "gemini_transfer", version: "2026-12-13", grantedAt,
  });
});

test("the serializer omits raw properties by default, even with null or empty OCR", () => {
  for (const [text, values] of [[null, null], ["", []], [rawText, lines]]) {
    const doc = serializeDocument({ ...row, ocr_raw_text: text, ocr_lines: values });
    assertMetadata(doc);
    assert.equal(doc.ocr.hasText, Boolean(text));
  }
  const projected = serializeDocument({ ...row, ocr_raw_text: undefined, ocr_lines: undefined, ocr_has_text: true });
  assertMetadata(projected);
  assert.equal(projected.ocr.hasText, true);
});

// Deliberately over-supply private columns even on metadata reads so a serializer
// regression is visible independently of the production SQL projection.
async function query(sql, args = []) {
  if (sql.includes("FROM care_relationships")) {
    return { rows: [{ granted: args[0] === owner && args[1] === doctor }] };
  }
  if (/FROM patient_documents\b/.test(sql) && !sql.startsWith("UPDATE")) {
    const visible = !(row.deleted_at && sql.includes("deleted_at IS NULL"));
    const matchesOwner = !sql.includes("patient_user_id = $2") || args[1] === owner;
    const matchesList = !sql.includes("d.patient_user_id = $1") || args[0] === owner;
    return { rows: visible && matchesOwner && matchesList ? [row] : [] };
  }
  if (sql.includes("SET status = 'ocr_pending'")) row.status = "ocr_pending";
  return { rows: [] };
}

const sessions = new Map();
function session(role, userId = randomUUID()) {
  const token = randomUUID();
  sessions.set(token, { user: { id: userId, roles: [role] }, session: { id: randomUUID() } });
  const csrf = generateCsrfToken(token);
  return { Cookie: `medora_session=${token}; medora_csrf=${csrf}`, "x-csrf-token": csrf };
}
const patient = session("patient", owner);
const clinician = session("doctor", doctor);
const patientUrl = `/api/patient/documents/${id}`;
const doctorUrl = `/api/doctor/documents/${id}`;
let server;
let origin;
before(async () => {
  mock.method(pool, "query", query);
  mock.method(pool, "connect", async () => ({ query, release() {} }));
  mock.method(require("../services/authService"), "getSessionByToken", async (token) => sessions.get(token));
  mock.method(require("../services/storageService"), "put", async () => {});
  mock.method(require("../services/documentJobRunner"), "retryRag", async () => ({ status: "failed" }));
  server = require("../server").listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  mock.restoreAll();
});

async function request(url, headers, expected, options = {}) {
  const response = await fetch(origin + url, { headers, ...options });
  const body = await response.json();
  assert.equal(response.status, expected);
  if (url !== doctorUrl || expected !== 200) assertPrivateFieldsAbsent(body);
  return body;
}

test("owner detail omits OCR in processing, success and failure states", async () => {
  for (const [status, text, values] of [
    ["ocr_pending", null, null], ["ocr_running", "", []],
    ["ocr_succeeded", rawText, lines], ["ocr_failed", rawText, lines],
    ["rag_pending", rawText, lines], ["rag_indexed", rawText, lines], ["rag_failed", rawText, lines],
  ]) {
    Object.assign(row, { status, ocr_raw_text: text, ocr_lines: values });
    const body = await request(patientUrl, patient, 200);
    keys(body, ["success", "document"]);
    assertMetadata(body.document);
    const { ocr } = body.document;
    assert.equal(body.document.status, status);
    assert.equal(ocr.hasText, Boolean(text));
    assert.equal(ocr.detectedType, "lab_result");
    assert.equal(ocr.extractedDate, "2026-10-14");
    assert.equal(ocr.typeMismatch, true);
    assert.equal(ocr.dateMismatch, true);
    assert.equal(ocr.engine, "pdfplumber_digital");
  }
});

test("only a doctor with care access gets the stored text and ordered lines", async () => {
  const body = await request(doctorUrl, clinician, 200);
  keys(body, ["success", "document"]);
  keys(body.document, [...documentKeys, "ocrText", "ocrLines"]);
  assertDisclosureMetadata(body.document);
  keys(body.document.ocr, ocrKeys);
  assert.equal(body.document.ocrText, rawText);
  assert.deepEqual(body.document.ocrLines, lines);
  const denied = await request(doctorUrl, session("doctor"), 403);
  assert.equal(denied.code, "clinical_access_denied");
  await request(doctorUrl, patient, 403);
  await request(patientUrl, session("patient"), 404);
  row.deleted_at = new Date();
  await request(patientUrl, patient, 404);
  await request(doctorUrl, clinician, 404);
});

test("document lists and the medical record feed do not disclose private columns", async () => {
  for (const [url, actor] of [
    ["/api/patient/documents", patient], [`/api/doctor/patients/${owner}/documents`, clinician],
  ]) {
    const body = await request(url, actor, 200);
    assert.equal(body.documents.length, 1);
    assertMetadata(body.documents[0]);
  }
  await request("/api/patient/medical-records", patient, 200);
});

test("upload and both retry branches return only metadata, including error paths", async () => {
  const form = new FormData();
  form.append("file", new Blob([makePdf([["Fixture"]])], { type: "application/pdf" }), "fixture.pdf");
  form.append("user_selected_type", "lab_result");
  const upload = await request("/api/patient/documents", patient, 202, { method: "POST", body: form });
  assertMetadata(upload.document);
  for (const stage of ["ocr", "rag"]) {
    row.status = stage + "_failed";
    const retry = await request(patientUrl + "/retry", patient, 202, { method: "POST" });
    assert.equal(retry.retried, stage);
    assertMetadata(retry.document);
  }
  row.status = "upload_failed";
  await request(patientUrl + "/retry", patient, 409, { method: "POST" });
});

test("a document deleted during retry is absent from the response", async () => {
  row.status = "rag_failed";
  require("../services/documentJobRunner").retryRag.mock.mockImplementationOnce(async () => {
    row.deleted_at = new Date();
    return { status: "missing" };
  });
  const body = await request(patientUrl + "/retry", patient, 404, { method: "POST" });
  assert.equal(body.code, "not_found");
});

test("stored diagnostics and unrecognized provider values stay out of responses", async () => {
  Object.assign(row, {
    status: "ocr_failed", ocr_engine: marker, ocr_error_code: "ocr_empty_text",
    ocr_error_message: marker, rag_error_code: "rag_timeout", rag_error_message: marker,
  });
  const { document } = await request(patientUrl, patient, 200);
  assert.equal(document.ocr.errorCode, "ocr_empty_text");
  assert.equal(document.ocr.errorMessage, "We couldn't read any text from this file.");
  assert.equal(document.rag.errorCode, "rag_timeout");
  assert.ok(document.rag.errorMessage);
  row.ocr_error_code = row.rag_error_code = marker;
  const list = await request("/api/patient/documents", patient, 200);
  assert.equal(list.documents[0].ocr.errorCode, "ocr_failed");
  assert.equal(list.documents[0].rag.errorCode, "rag_failed");
});
