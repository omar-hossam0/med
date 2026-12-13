#!/usr/bin/env node
/**
 * Live verification of the patient-document OCR pipeline.
 *
 * Unlike `npm test`, this exercises the REAL stack end to end: real multipart
 * upload, real object storage, the REAL Medora-ocr-service, the real database,
 * and the real background worker. It is not part of the test suite because it
 * needs both services running.
 *
 * It refuses to run against the application database: the two-key guard must be
 * set, so it can only ever touch a disposable one.
 *
 *   # terminal 1 — the OCR service
 *   cd Medora-ocr-service
 *   ./.venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8001
 *
 *   # terminal 2
 *   MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test \
 *     node Backend/scripts/verify-ocr-integration.js
 *
 * The document is a generated digital PDF, because that path runs through
 * pdfplumber and does not require the Tesseract binary. Uploading a scanned
 * image would additionally require `tesseract --list-langs` to include `ara`.
 */

if (process.env.MEDORA_RUN_DB_TESTS !== "1" || !process.env.MEDORA_TEST_DB_NAME) {
  console.error(
    "Refusing to run: this script writes real rows. Set MEDORA_RUN_DB_TESTS=1 and " +
      "MEDORA_TEST_DB_NAME=<disposable database>."
  );
  process.exit(2);
}

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const pool = require("../config/db");
const authService = require("../services/authService");
const { generateCsrfToken } = require("../middleware/csrf");
const storageService = require("../services/storageService");
const documentJobRunner = require("../services/documentJobRunner");
const { makePdf } = require("../tests/helpers/pdf");

const ocrConfig = require("../config/ocr");
const app = require("../server");

const PATIENT_EMAIL = `ocr.verify.${Date.now()}@medora.example`;
const TERMINAL = new Set(["ocr_succeeded", "ocr_failed", "rag_failed", "rag_indexed", "upload_failed"]);

const results = [];
function check(label, condition, detail = "") {
  results.push({ label, ok: Boolean(condition), detail });
  console.log(`  [${condition ? "PASS" : "FAIL"}] ${label}${detail ? ` — ${detail}` : ""}`);
}

/**
 * A capability the upstream service does not expose. It is NOT a failure of this
 * integration and must not be reported as a pass either: the honest state is
 * "blocked", with the gap named.
 */
const blocked = [];
function block(label, detail = "") {
  blocked.push({ label, detail });
  console.log(`  [BLOCKED] ${label}${detail ? ` — ${detail}` : ""}`);
}

const LAB_PDF = makePdf([
  [
    "AL-MOKHTABAR MEDICAL LABORATORY",
    "Report Date: 15/10/2026",
    "Patient: Ahmed Hassan",
    "CBC and Glucose Reference Range",
    "Hemoglobin: 13.8 g/dL (13.0 - 17.0)",
    "Fasting Glucose: 94 mg/dL (70 - 100)",
    "Platelets: 245 x10^3/uL (150 - 400)",
  ],
]);

/**
 * Upload source. Defaults to a generated digital PDF (no Tesseract needed);
 * set OCR_VERIFY_FILE to drive the real pipeline with any real document.
 *
 *   OCR_VERIFY_FILE="C:/path/prescription.jpg" OCR_VERIFY_TYPE=prescription ...
 */
const INPUT_FILE = process.env.OCR_VERIFY_FILE ? path.resolve(process.env.OCR_VERIFY_FILE) : null;
const UPLOAD_BYTES = INPUT_FILE ? fs.readFileSync(INPUT_FILE) : LAB_PDF;
const UPLOAD_NAME = INPUT_FILE ? path.basename(INPUT_FILE) : "lab-report.pdf";
const UPLOAD_MIME = INPUT_FILE
  ? path.extname(INPUT_FILE).toLowerCase() === ".pdf"
    ? "application/pdf"
    : "image/jpeg"
  : "application/pdf";
// With a real document the type is whatever the human chose; only assert the
// detected type when it was explicitly declared.
const SELECTED_TYPE = process.env.OCR_VERIFY_TYPE || (INPUT_FILE ? "prescription" : "lab_result");
const EXPECTED_TYPE = process.env.OCR_VERIFY_TYPE || (INPUT_FILE ? null : "lab_result");
const EXPECTED_DATE = process.env.OCR_VERIFY_DATE || (INPUT_FILE ? null : "2026-10-15");

let server;
let patientId = null;
let documentId = null;

async function main() {
  console.log("\n=== OCR integration — live verification ===\n");
  console.log(`  database      : ${(await pool.query("SELECT current_database() AS d")).rows[0].d}`);
  console.log(`  ocr service   : ${ocrConfig.baseUrl}`);
  console.log(`  storage       : ${storageService.PROVIDER} (${storageService.LOCAL_ROOT})`);
  console.log("");

  // 1. The OCR service must be reachable and authenticated.
  const health = await fetch(`${ocrConfig.baseUrl}/health`).catch(() => null);
  check("OCR service /health responds", health && health.status === 200, health ? `HTTP ${health.status}` : "unreachable");
  if (!health || health.status !== 200) {
    finish(1);
    return;
  }
  const healthBody = await health.json();
  check("OCR service enforces the API key", healthBody.api_key_required === true);

  const unauthenticated = await fetch(`${ocrConfig.baseUrl}/ocr/extract`, { method: "POST" });
  check("OCR /ocr/extract rejects a request with no key", unauthenticated.status === 401, `HTTP ${unauthenticated.status}`);

  // 2. A disposable patient and a real session.
  const inserted = await pool.query(
    `INSERT INTO users (full_name, email, password_hash, status)
     VALUES ('OCR Verify Patient', $1, NULL, 'active') RETURNING id`,
    [PATIENT_EMAIL]
  );
  patientId = inserted.rows[0].id;
  await pool.query(
    `INSERT INTO user_roles (user_id, role_id) SELECT $1, id FROM roles WHERE name = 'patient'`,
    [patientId]
  );

  const session = await authService.createSessionForUser({ id: patientId });
  const csrf = generateCsrfToken(session.token);

  server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const cookie = `medora_session=${session.token}; medora_csrf=${csrf}`;

  // 3. Upload through the real HTTP endpoint.
  const form = new FormData();
  form.append("file", new Blob([UPLOAD_BYTES], { type: UPLOAD_MIME }), UPLOAD_NAME);
  form.append("user_selected_type", SELECTED_TYPE);
  if (EXPECTED_DATE) form.append("user_selected_date", EXPECTED_DATE);
  form.append("title", `Live verification (${SELECTED_TYPE})`);

  const uploadResponse = await fetch(`${baseUrl}/api/patient/documents`, {
    method: "POST",
    headers: { Cookie: cookie, "x-csrf-token": csrf },
    body: form,
  });
  const uploadBody = await uploadResponse.json().catch(() => null);
  check("upload returns 202 Accepted", uploadResponse.status === 202, `HTTP ${uploadResponse.status}`);
  if (uploadResponse.status !== 202) {
    console.error(JSON.stringify(uploadBody));
    finish(1);
    return;
  }

  documentId = uploadBody.document.id;
  check("document starts in ocr_pending", uploadBody.document.status === "ocr_pending", uploadBody.document.status);

  // 4. Run the worker exactly as production does, then poll for a terminal state.
  documentJobRunner.start();

  let document = null;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const response = await fetch(`${baseUrl}/api/patient/documents/${documentId}`, {
      headers: { Cookie: cookie },
    });
    const body = await response.json();
    document = body.document;
    if (TERMINAL.has(document.status)) break;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }

  // `rag_pending` is the honest end state today: midecalRag answers 202 for
  // /rag/ingest and exposes NO ingestion-status endpoint, so this backend cannot
  // learn whether Qdrant finished. Reporting "indexed" would be a fabrication,
  // and polling forever would be a lie about progress. See the report, §G.
  if (document && document.status === "rag_pending") {
    block(
      "RAG indexing terminal state",
      "midecalRag exposes no status endpoint; the document stays rag_pending by design",
    );
  } else {
    check("document reaches a terminal state", document && TERMINAL.has(document.status), document ? document.status : "timeout");
  }
  check("OCR produced text", Boolean(document && document.ocrText && document.ocrText.length > 0));
  check("OCR produced ordered lines", Boolean(document && document.ocrLines && document.ocrLines.length >= 3));
  if (EXPECTED_TYPE) {
    check("document type detected", document && document.ocr.detectedType === EXPECTED_TYPE, document && document.ocr.detectedType);
  } else {
    console.log(`  [INFO] detected type: ${document && document.ocr.detectedType}`);
  }
  if (EXPECTED_DATE) {
    check(
      "extracted date normalised to ISO",
      document && document.ocr.extractedDate === EXPECTED_DATE,
      document && document.ocr.extractedDate
    );
    check("the user's date is what was stored", document && document.date === EXPECTED_DATE, document && document.date);
  } else {
    console.log(`  [INFO] extracted date: ${document && document.ocr.extractedDate}`);
  }
  check("no type disagreement", document && document.ocr.typeMismatch === false);
  check("RAG state is reported honestly", document && ["not_configured", "pending", "indexed"].includes(document.rag.status), document && document.rag.status);

  const { rows: executions } = await pool.query(
    `SELECT agent_code, consultation_id, patient_document_version_id, engine, output_character_count
       FROM agent_executions WHERE patient_user_id = $1 AND agent_code = 'patient_document_ocr'`,
    [patientId]
  );
  check("run recorded in agent_executions", executions.length === 1, `${executions.length} row(s)`);
  check("the run carries no consultation", executions[0] && executions[0].consultation_id === null);
  check("the run points at the document version", Boolean(executions[0] && executions[0].patient_document_version_id));
  check("the engine is recorded", Boolean(executions[0] && executions[0].engine), executions[0] && executions[0].engine);

  const { rows: versions } = await pool.query(
    `SELECT file_key, file_storage_provider, file_checksum_sha256 FROM patient_document_versions WHERE document_id = $1`,
    [documentId]
  );
  const stored = await storageService.get({ provider: versions[0].file_storage_provider, key: versions[0].file_key });
  check(
    "stored bytes match the recorded checksum",
    crypto.createHash("sha256").update(stored).digest("hex") === versions[0].file_checksum_sha256
  );

  // 5. No clinical text in the audit trail.
  const { rows: audit } = await pool.query(
    `SELECT metadata::text AS m, before_state::text AS b, after_state::text AS a
       FROM audit_logs WHERE patient_user_id = $1`,
    [patientId]
  );
  const auditText = audit.map((row) => `${row.m || ""}${row.b || ""}${row.a || ""}`).join(" ");
  const leaked = ["Hemoglobin", "Glucose", "Ahmed Hassan", "MOKHTABAR"].filter((needle) => auditText.includes(needle));
  check("no clinical content in audit_logs", leaked.length === 0, leaked.join(", "));

  if (document && document.ocrText) {
    console.log("\n  --- extracted text (first 300 chars) ---");
    console.log(document.ocrText.slice(0, 300).split("\n").map((line) => `  | ${line}`).join("\n"));
  }

  finish(results.every((r) => r.ok) ? 0 : 1);
}

async function cleanup() {
  if (!patientId) return;
  try {
    if (documentId) {
      const { rows } = await pool.query(
        `SELECT file_key, file_storage_provider FROM patient_document_versions WHERE document_id = $1`,
        [documentId]
      );
      for (const row of rows) {
        await storageService.remove({ provider: row.file_storage_provider, key: row.file_key }).catch(() => {});
      }
    }
    await pool.query(
      `UPDATE patient_document_versions SET ocr_execution_id = NULL
        WHERE document_id IN (SELECT id FROM patient_documents WHERE patient_user_id = $1)`,
      [patientId]
    );
    await pool.query(
      `DELETE FROM agent_executions WHERE agent_code = 'patient_document_ocr' AND patient_user_id = $1`,
      [patientId]
    );
    await pool.query(`UPDATE patient_documents SET current_version_id = NULL WHERE patient_user_id = $1`, [patientId]);
    await pool.query(
      `DELETE FROM patient_document_versions
        WHERE document_id IN (SELECT id FROM patient_documents WHERE patient_user_id = $1)`,
      [patientId]
    );
    await pool.query(`DELETE FROM patient_documents WHERE patient_user_id = $1`, [patientId]);
    await pool.query(`DELETE FROM sessions WHERE user_id = $1`, [patientId]);
    await pool.query(`DELETE FROM user_roles WHERE user_id = $1`, [patientId]);
    await pool.query(`DELETE FROM patient_profiles WHERE user_id = $1`, [patientId]).catch(() => {});
    await pool.query(`DELETE FROM users WHERE id = $1`, [patientId]);
  } catch (err) {
    console.warn(`[verify-ocr] cleanup incomplete: ${err.message}`);
  }
}

async function finish(code) {
  documentJobRunner.stop();
  if (server) await new Promise((resolve) => server.close(resolve));
  await cleanup();
  await pool.end().catch(() => {});

  const passed = results.filter((r) => r.ok).length;
  const failed = results.length - passed;
  console.log(`\n--- ${passed} passed, ${failed} failed, ${blocked.length} blocked by upstream ---\n`);
  if (blocked.length > 0) {
    console.log("Blocked (not a defect in this integration):");
    for (const item of blocked) console.log(`  - ${item.label}: ${item.detail}`);
    console.log("");
  }
  process.exit(code);
}

main().catch(async (err) => {
  console.error(`\n[verify-ocr] ${err.message}\n`);
  await finish(1);
});
