const { createHash, randomUUID } = require("node:crypto");
const { mock, test } = require("node:test");
const assert = require("node:assert/strict");

mock.method(require("dotenv"), "config", () => ({ parsed: {} }));
const demoPatient = randomUUID();
const otherPatient = randomUUID();
process.env.OCR_SERVICE_URL = "http://127.0.0.1:1";
process.env.OCR_SERVICE_API_KEY = "test-ocr-key";
process.env.OCR_PATIENT_ENGINE = "gemini";
process.env.OCR_GEMINI_DEMO_PATIENT_IDS = "";

const pool = require("../config/db");
const ocr = require("../services/ocrClient");
const storage = require("../services/storageService");
const audit = require("../services/auditService");
const { uploadOwnDocument } = require("../services/documentService");
const { processOnce } = require("../services/documentJobRunner");
const { GEMINI_CONSENT_SCOPE, GEMINI_CONSENT_VERSION } = require("../utils/documentOcrConsent");

test("Gemini OCR serves every patient account and requires recorded consent", async (t) => {
  const file = Buffer.from("synthetic consent routing test");
  const version = {
    id: randomUUID(), mime_type: "image/png",
    file_checksum_sha256: createHash("sha256").update(file).digest("hex"),
  };
  const document = {
    id: randomUUID(), patient_user_id: demoPatient, uploaded_by_user_id: demoPatient,
    current_version_id: version.id, ocr_attempts: 1, user_selected_type: "medical_report",
  };
  const consent = {
    ocr_consent_scope: GEMINI_CONSENT_SCOPE, ocr_consent_version: GEMINI_CONSENT_VERSION,
    ocr_consent_at: new Date(), ocr_consent_actor_user_id: demoPatient,
  };
  let queued;
  const engines = [];
  const failures = [];
  t.mock.method(pool, "connect", async () => ({
    async query(sql, params) {
      if (sql.includes("SET ocr_error_code = $1")) failures.push(params[0]);
      if (sql.includes("WITH candidate AS")) return { rows: [queued] };
      if (sql.includes("SELECT id FROM patient_documents") && sql.includes("FOR UPDATE")) return { rows: [{ id: queued.id }], rowCount: 1 };
      if (sql.includes("INSERT INTO agent_executions")) return { rows: [{ id: randomUUID() }] };
      return { rows: [] };
    },
    release() {},
  }));
  t.mock.method(pool, "query", async (sql) => ({
    rows: sql.includes("FROM patient_document_versions") ? [version] : [],
  }));
  t.mock.method(storage, "get", async () => file);
  t.mock.method(audit, "record", async () => {});
  t.mock.method(ocr, "extract", async ({ engine }) => {
    engines.push(engine);
    return {
      engineUsed: engine, pages: 1,
      output: { raw_text: "Synthetic text", lines: ["Synthetic text"], detected_doc_type: "medical_report", extracted_date: null },
    };
  });

  await assert.rejects(uploadOwnDocument({
    actorId: demoPatient, body: { user_selected_type: "medical_report" }, req: { file: { buffer: file } },
  }), { code: "consent_required" });

  for (const job of [
    document,
    { ...document, ...consent, ocr_consent_version: "obsolete" },
    { ...document, ...consent, ocr_consent_actor_user_id: otherPatient },
    { ...document, ...consent, patient_user_id: otherPatient, uploaded_by_user_id: otherPatient, ocr_consent_actor_user_id: otherPatient },
    { ...document, ...consent },
  ]) {
    queued = job;
    await processOnce();
  }
  assert.deepEqual(engines, ["gemini", "gemini"]);
  assert.deepEqual(failures, ["ocr_consent_required", "ocr_consent_required", "ocr_consent_required"]);
  assert.equal(require("../config/ocr").patientEngineFor(randomUUID()), "gemini");
});
