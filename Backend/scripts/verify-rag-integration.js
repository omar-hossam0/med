#!/usr/bin/env node
/**
 * Live synthetic verification of the Medical RAG integration.
 *
 * Runs the REAL Express stack against a REAL Python RAG instance, using
 * synthetic documents only. It is not part of `npm test`: it needs PostgreSQL,
 * a running RAG service and an isolated Qdrant collection.
 *
 * Point it at an isolated RAG instance (never the shared collection):
 *
 *   # terminal 1 — isolated RAG (test collection + test manifest)
 *   cd midecalRag
 *   COLLECTION_NAME=careos_medical_records_test \
 *   DB_URL=sqlite:///./careos_manifest_test.db \
 *   ./.venv/Scripts/python.exe -m uvicorn app.main:app --port 8001
 *
 *   # terminal 2 — set MEDORA_RUN_DB_TESTS=1 and MEDORA_TEST_DB_NAME=medora_test
 *   RAG_BASE_URL=http://127.0.0.1:8001 RAG_ALLOW_SYNTHETIC_REPORTS=1 \
 *     node Backend/scripts/verify-rag-integration.js
 *
 * The script creates one care relationship and a session for an existing test
 * doctor, ingests synthetic documents, exercises the gateway, and removes every
 * row it created (audit rows are deliberately kept).
 */
const { spawnSync } = require("child_process");
const path = require("path");

process.env.RAG_BASE_URL = process.env.RAG_BASE_URL || "http://127.0.0.1:8001";
process.env.RAG_ALLOW_SYNTHETIC_REPORTS = process.env.RAG_ALLOW_SYNTHETIC_REPORTS || "1";

const pool = require("../config/testDb");
const authService = require("../services/authService");
const { generateCsrfToken } = require("../middleware/csrf");
const app = require("../server");

const PATIENT_A_EMAIL = "patient-a@medora.example";
const PATIENT_B_EMAIL = "patient-b@medora.example";
const PATIENT_C_EMAIL = "patient-c@medora.example";
const DOCTOR_EMAIL = "doctor@medora.example";

const MANIFEST = path.resolve(__dirname, "../../midecalRag/careos_manifest_test.db");
const PYTHON = path.resolve(__dirname, "../../midecalRag/.venv/Scripts/python.exe");

const results = [];
function record(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
}

function contains(haystack, needle) {
  return String(haystack || "").toLowerCase().includes(String(needle).toLowerCase());
}

/** Document states from the isolated manifest. Test tooling only. */
function readManifest() {
  const script = `
import json, sqlite3
con = sqlite3.connect(r"${MANIFEST.replace(/\\/g, "\\\\")}")
tables = [r[0] for r in con.execute("select name from sqlite_master where type='table'")]
table = "documents" if "documents" in tables else (tables[0] if tables else None)
rows = {}
if table:
    for document_id, status in con.execute(f"select document_id, status from {table}"):
        rows[document_id] = status
print(json.dumps(rows))
`;
  const out = spawnSync(PYTHON, ["-c", script], { encoding: "utf8" });
  if (out.status !== 0) return null;
  try {
    return JSON.parse(out.stdout.trim());
  } catch {
    return null;
  }
}

async function waitForIndexed(documentIds, timeoutMs = 180_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const states = readManifest();
    if (states && documentIds.every((id) => states[id] === "indexed")) return states;
    if (states && documentIds.some((id) => states[id] === "failed")) return states;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  return readManifest();
}

async function main() {
  const startedAt = new Date();

  const { rows: patients } = await pool.query(
    `SELECT id, email FROM users WHERE email = ANY($1::text[])`,
    [[PATIENT_A_EMAIL, PATIENT_B_EMAIL, PATIENT_C_EMAIL]]
  );
  const patientA = patients.find((row) => row.email === PATIENT_A_EMAIL);
  const patientB = patients.find((row) => row.email === PATIENT_B_EMAIL);
  const patientC = patients.find((row) => row.email === PATIENT_C_EMAIL);
  const { rows: doctors } = await pool.query(`SELECT id FROM users WHERE email = $1`, [DOCTOR_EMAIL]);
  if (!patientA || !patientB || !patientC || doctors.length === 0) {
    throw new Error("Synthetic fixture users are missing; use the isolated verification accounts.");
  }
  const doctorId = doctors[0].id;

  const careRelationshipIds = [];
  let sessionToken = null;

  try {
    /* ---------------------------- fixture ---------------------------- */
    // Patient C deliberately gets none: it is the negative control.
    for (const patient of [patientA, patientB]) {
      const existing = await pool.query(
        `SELECT id FROM care_relationships
          WHERE patient_user_id = $1 AND doctor_user_id = $2 AND status = 'active'
            AND (expires_at IS NULL OR expires_at > now())`,
        [patient.id, doctorId]
      );
      if (existing.rowCount === 0) {
        const inserted = await pool.query(
          `INSERT INTO care_relationships
             (patient_user_id, doctor_user_id, source, granted_at, status)
           VALUES ($1, $2, 'admin_assignment', now(), 'active') RETURNING id`,
          [patient.id, doctorId]
        );
        careRelationshipIds.push(inserted.rows[0].id);
      }
    }
    record("fixture: care relationships for patients A and B (none for C)", true);

    const session = await authService.createSessionForUser({ id: doctorId });
    sessionToken = session.token;
    const csrf = generateCsrfToken(session.token);
    const cookie = `medora_session=${session.token}; medora_csrf=${csrf}`;

    const server = app.listen(0);
    await new Promise((resolve) => server.once("listening", resolve));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const api = async (pathName, { method = "GET", body, serviceToken } = {}) => {
      const headers = { Accept: "application/json" };
      if (body !== undefined) headers["Content-Type"] = "application/json";
      if (serviceToken) headers["x-service-token"] = serviceToken;
      else {
        headers.Cookie = cookie;
        if (method !== "GET") headers["x-csrf-token"] = csrf;
      }
      const response = await fetch(`${baseUrl}${pathName}`, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: response.status, body: await response.json().catch(() => null) };
    };

    /* --------------------------- ingestion --------------------------- */
    const serviceToken = process.env.AGENT_SERVICE_TOKEN;
    if (!serviceToken) throw new Error("AGENT_SERVICE_TOKEN is not configured in Backend/.env");

    const documents = [
      {
        document_id: "doc:synthetic-lab-a-2026-10-20",
        user_selected_type: "lab_result",
        user_selected_date: "2026-10-20",
        ocr_output: {
          raw_text: "Synthetic Laboratory Report\nDate: 2026-10-20\nCreatinine: 1.5 mg/dL\nUrea: 52 mg/dL",
          lines: ["Synthetic Laboratory Report", "Date: 2026-10-20", "Creatinine: 1.5 mg/dL", "Urea: 52 mg/dL"],
          detected_doc_type: "lab_result",
          extracted_date: "2026-10-20",
        },
      },
      {
        document_id: "doc:synthetic-lab-a-2026-11-20",
        user_selected_type: "lab_result",
        user_selected_date: "2026-11-20",
        ocr_output: {
          raw_text: "Synthetic Laboratory Report\nDate: 2026-11-20\nCreatinine: 1.8 mg/dL\nUrea: 65 mg/dL",
          lines: ["Synthetic Laboratory Report", "Date: 2026-11-20", "Creatinine: 1.8 mg/dL", "Urea: 65 mg/dL"],
          detected_doc_type: "lab_result",
          extracted_date: "2026-11-20",
        },
      },
      {
        document_id: "doc:synthetic-prescription-a-2026-11-25",
        user_selected_type: "prescription",
        user_selected_date: "2026-11-25",
        ocr_output: {
          raw_text: "Synthetic Prescription\nDate: 2026-11-25\nAmlodipine 5 mg once daily for 30 days",
          lines: ["Synthetic Prescription", "Date: 2026-11-25", "Amlodipine 5 mg once daily for 30 days"],
          detected_doc_type: "prescription",
          extracted_date: "2026-11-25",
        },
      },
      {
        document_id: "doc:synthetic-session-a-2026-12-01",
        user_selected_type: "session_report",
        user_selected_date: null,
        session_report_data: {
          chief_complaint: "Synthetic routine follow-up for integration testing",
          assessment_and_diagnosis: "Synthetic reviewed assessment: stable chronic kidney disease",
          treatment_plan: "Synthetic approved plan: continue current medication and repeat labs in three months",
          full_report_text:
            "Synthetic session report. Routine follow-up. Reviewed clinical context for integration testing only.",
          consultation_date: "2026-12-01",
        },
      },
    ];

    const ingested = [];
    for (const document of documents) {
      const result = await api("/api/internal/agents/rag/documents", {
        method: "POST",
        serviceToken,
        body: {
          patient_id: patientA.id,
          uploaded_at: "2026-12-07T12:00:00Z",
          ...document,
        },
      });
      const ok = result.status === 202 && result.body?.status === "processing";
      record(`ingest ${document.document_id}`, ok, `HTTP ${result.status}`);
      if (ok) ingested.push(document.document_id);
    }

    const patientBDocument = {
      document_id: "doc:synthetic-lab-b-2026-11-25",
      user_selected_type: "lab_result",
      user_selected_date: "2026-11-25",
      ocr_output: {
        raw_text: "Synthetic Laboratory Report\nDate: 2026-11-25\nCreatinine: 0.9 mg/dL",
        lines: ["Synthetic Laboratory Report", "Date: 2026-11-25", "Creatinine: 0.9 mg/dL"],
        detected_doc_type: "lab_result",
        extracted_date: "2026-11-25",
      },
    };
    const patientBIngest = await api("/api/internal/agents/rag/documents", {
      method: "POST",
      serviceToken,
      body: { patient_id: patientB.id, uploaded_at: "2026-12-07T12:00:00Z", ...patientBDocument },
    });
    record("ingest patient B laboratory document", patientBIngest.status === 202, `HTTP ${patientBIngest.status}`);
    if (patientBIngest.status === 202) ingested.push(patientBDocument.document_id);

    const states = await waitForIndexed(ingested);
    const indexed = ingested.filter((id) => states?.[id] === "indexed");
    record(
      "synthetic documents indexed in the isolated collection",
      indexed.length === ingested.length,
      `${indexed.length}/${ingested.length} indexed`
    );

    /* ------------------------------ ask ------------------------------ */
    const ask = (patientId, question) =>
      api(`/api/doctor/patients/${patientId}/rag/ask`, { method: "POST", body: { question } });

    const latest = await ask(patientA.id, "What is the latest documented creatinine level?");
    const latestText = JSON.stringify(latest.body || {});
    record(
      "ask: latest creatinine returns the newer value",
      latest.status === 200 && contains(latestText, "1.8"),
      `HTTP ${latest.status}`
    );
    record(
      "ask: every answer carries its evidence",
      Array.isArray(latest.body?.sources) && latest.body.sources.length > 0,
      `${latest.body?.sources?.length ?? 0} source(s)`
    );

    const trend = await ask(patientA.id, "How has the documented creatinine changed over time?");
    const trendText = JSON.stringify(trend.body || {});
    record(
      "ask: trend question surfaces both measurements",
      trend.status === 200 && contains(trendText, "1.5") && contains(trendText, "1.8"),
      `HTTP ${trend.status}`
    );

    const medication = await ask(patientA.id, "What medication and dose appear in the latest prescription?");
    record(
      "ask: medication retrieval finds Amlodipine 5 mg",
      medication.status === 200 && contains(JSON.stringify(medication.body || {}), "Amlodipine"),
      `HTTP ${medication.status}`
    );

    const patientBAsk = await ask(patientB.id, "What is the latest documented creatinine level?");
    const patientBText = JSON.stringify(patientBAsk.body || {});
    record(
      "isolation: patient B's answer contains only patient B's value",
      patientBAsk.status === 200 && contains(patientBText, "0.9") && !contains(patientBText, "1.8"),
      `HTTP ${patientBAsk.status}`
    );

    const crossAsk = await ask(patientA.id, "Does this patient take amlodipine?");
    record(
      "isolation: patient A's answer never contains patient B's value",
      crossAsk.status === 200 && !contains(JSON.stringify(crossAsk.body || {}), "0.9"),
      `HTTP ${crossAsk.status}`
    );

    /* -------------------------- authorization ------------------------ */
    const before = await pool.query(
      `SELECT count(*)::int AS total FROM rag_queries WHERE patient_user_id = $1`,
      [patientC.id]
    );
    const forbidden = await ask(patientC.id, "What is the latest creatinine?");
    const after = await pool.query(
      `SELECT count(*)::int AS total FROM rag_queries WHERE patient_user_id = $1`,
      [patientC.id]
    );
    record(
      "authorization: a doctor without care access is refused",
      forbidden.status === 403 && forbidden.body?.code === "clinical_access_denied",
      `HTTP ${forbidden.status}`
    );
    record(
      "authorization: a refused request persists no query",
      before.rows[0].total === after.rows[0].total,
      `${before.rows[0].total} → ${after.rows[0].total}`
    );

    /* ---------------------------- summary ---------------------------- */
    const summary = await api(`/api/doctor/patients/${patientA.id}/rag/summary`, {
      method: "POST",
      body: { language: "en" },
    });
    const summaryText = JSON.stringify(summary.body || {});
    record(
      "summary: returns a documented status",
      summary.status === 200 && ["ok", "no_records", "verification_failed"].includes(summary.body?.status),
      `HTTP ${summary.status} status=${summary.body?.status}`
    );
    record(
      "summary: never leaks the other patient's value",
      summary.status === 200 && !contains(summaryText, "0.9")
    );

    const arabic = await api(`/api/doctor/patients/${patientA.id}/rag/summary`, {
      method: "POST",
      body: { language: "ar" },
    });
    record(
      "summary: Arabic request is accepted",
      arabic.status === 200,
      `HTTP ${arabic.status} status=${arabic.body?.status}`
    );

    /* ---------------------- citation resolution ---------------------- */
    const sources = latest.body?.sources || [];
    record(
      "citations: uploaded documents carry no fake original-record link",
      sources.every((source) => source.resolution && source.resolution.resolvable === false),
      `${sources.length} source(s)`
    );

    /* ------------------------- conversation -------------------------- */
    if (latest.body?.conversationId) {
      const thread = await api(`/api/doctor/rag/conversations/${latest.body.conversationId}`);
      record(
        "conversation: stored thread is readable by its owner",
        thread.status === 200 && (thread.body?.conversation?.messages?.length ?? 0) >= 1,
        `HTTP ${thread.status}`
      );
    }

    /* --------------------- report path (no approval) ------------------ */
    const reportAttempt = await api("/api/internal/agents/rag/documents", {
      method: "POST",
      serviceToken,
      body: {
        patient_id: patientA.id,
        report_id: "00000000-0000-4000-8000-000000000000",
        uploaded_at: "2026-12-07T12:00:00Z",
        user_selected_type: "session_report",
      },
    });
    record(
      "ingestion: an unknown report id is refused",
      reportAttempt.status === 404,
      `HTTP ${reportAttempt.status}`
    );

    await new Promise((resolve) => server.close(resolve));

    /* ---------------------------- cleanup ---------------------------- */
    const removed = await pool.query(
      `DELETE FROM rag_queries
        WHERE engine = 'medical_rag' AND asked_by_user_id = $1 AND created_at >= $2
        RETURNING id`,
      [doctorId, startedAt]
    );
    record("cleanup: synthetic queries and citations removed", true, `${removed.rowCount} row(s)`);
  } finally {
    for (const id of careRelationshipIds) {
      await pool.query(`DELETE FROM care_relationships WHERE id = $1`, [id]);
    }
    if (sessionToken) {
      await authService.revokeSession(sessionToken).catch(() => {});
    }
    await pool.end();
  }

  const failed = results.filter((item) => !item.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
  if (failed.length > 0) process.exitCode = 1;
}

main().catch((error) => {
  console.error("\nVerification aborted:", error.message);
  process.exitCode = 1;
});
