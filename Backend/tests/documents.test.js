/**
 * Integration suite for patient document upload, OCR orchestration and
 * authorization. Requires a disposable database:
 *
 *   MEDORA_RUN_DB_TESTS=1 MEDORA_TEST_DB_NAME=medora_test npm run test:documents
 *
 * The OCR service is replaced by a stub on a local port, so the suite proves the
 * orchestration (status machine, storage, checksum, audit, authorization)
 * deterministically and without Tesseract. Real extraction quality is covered by
 * Medora-ocr-service's own contract tests.
 */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const fs = require("fs/promises");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const fixtures = require("./helpers/fixtures");
const { makePdf } = require("./helpers/pdf");

const { DB_ENABLED } = fixtures;

const LAB_PDF = makePdf([
  [
    "AL-MOKHTABAR MEDICAL LABORATORY",
    "Report Date: 15/10/2026",
    "Patient: Ahmed Hassan",
    "CBC and Glucose Reference Range",
    "Hemoglobin: 13.8 g/dL (13.0 - 17.0)",
    "Fasting Glucose: 94 mg/dL (70 - 100)",
  ],
]);

const STUB_OUTPUT = {
  raw_text: "Hemoglobin: 13.8 g/dL\nFasting Glucose: 94 mg/dL",
  lines: ["Hemoglobin: 13.8 g/dL", "Fasting Glucose: 94 mg/dL"],
  detected_doc_type: "lab_result",
  extracted_date: "2026-10-15",
};

function assertMetadataOnly(document) {
  assert.equal(Object.hasOwn(document, "ocrText"), false);
  assert.equal(Object.hasOwn(document, "ocrLines"), false);
  assert.equal(JSON.stringify(document).includes(STUB_OUTPUT.lines[0]), false);
}

describe("Patient documents (DB)", { skip: !DB_ENABLED }, () => {
  let server;
  let baseUrl;
  let stubServer;
  let storageRoot;
  let documentJobRunner;
  let storageService;

  const userIds = [];
  const sessionHashes = [];
  const stubRequests = [];

  let patient;
  let otherPatient;
  let doctor;
  let outsiderDoctor;
  let patientSession;
  let otherPatientSession;
  let doctorSession;
  let outsiderDoctorSession;

  before(async () => {
    // 1. Stub the OCR service and point the client at it BEFORE anything
    //    requires config/ocr (which validates at load).
    stubServer = http.createServer((req, res) => {
      const chunks = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        const body = Buffer.concat(chunks);
        stubRequests.push({
          headers: req.headers,
          // The engine is a multipart form field; searching the raw body is
          // enough to prove which engine was requested.
          requestedTesseract: body.includes(Buffer.from("tesseract")),
        });
        res.writeHead(200, {
          "Content-Type": "application/json",
          "X-OCR-Engine": "pdfplumber_digital",
          "X-OCR-Pages": "1",
        });
        res.end(JSON.stringify(STUB_OUTPUT));
      });
    });
    await new Promise((resolve) => stubServer.listen(0, "127.0.0.1", resolve));

    storageRoot = await fs.mkdtemp(path.join(os.tmpdir(), "medora-documents-"));

    process.env.OCR_SERVICE_URL = `http://127.0.0.1:${stubServer.address().port}`;
    process.env.OCR_SERVICE_API_KEY = "documents-fixture-key";
    process.env.OCR_PATIENT_ENGINE = "tesseract";
    process.env.STORAGE_PROVIDER = "local";
    process.env.STORAGE_LOCAL_ROOT = storageRoot;
    // The suite drives `processOnce()` itself, so a background poll (or an
    // upload-triggered kick) must not race it or outlive the stub server.
    process.env.DISABLE_DOCUMENT_JOB_RUNNER = "1";
    // The suite asserts the graceful-degradation path; a developer with RAG
    // configured locally must not turn it into a network call.
    process.env.RAG_BASE_URL = "";
    process.env.RAG_API_KEY = "";

    const refs = await fixtures.referenceIds();
    patient = await fixtures.createPatient("documents", userIds);
    otherPatient = await fixtures.createPatient("documents.other", userIds);
    doctor = await fixtures.createDoctor("documents", userIds, refs);
    outsiderDoctor = await fixtures.createDoctor("documents.outsider", userIds, refs);

    patientSession = await fixtures.mintSession(patient.id, sessionHashes);
    otherPatientSession = await fixtures.mintSession(otherPatient.id, sessionHashes);
    doctorSession = await fixtures.mintSession(doctor.id, sessionHashes);
    outsiderDoctorSession = await fixtures.mintSession(outsiderDoctor.id, sessionHashes);

    // Active care relationship for `doctor` only.
    await require("../config/db").query(
      `INSERT INTO care_relationships
         (patient_user_id, doctor_user_id, source, granted_by_user_id, status)
       VALUES ($1, $2, 'admin_assignment', $2, 'active')`,
      [patient.id, doctor.id]
    );

    const started = await fixtures.startServer();
    server = started.server;
    baseUrl = started.baseUrl;

    documentJobRunner = require("../services/documentJobRunner");
    storageService = require("../services/storageService");
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (stubServer) await new Promise((resolve) => stubServer.close(resolve));
    await fixtures.cleanup(userIds, sessionHashes);
    if (storageRoot) await fs.rm(storageRoot, { recursive: true, force: true });
  });

  function upload(pathname, { session, buffer = LAB_PDF, filename = "lab.pdf", type = "application/pdf", fields = {} } = {}) {
    const form = new FormData();
    form.append("file", new Blob([buffer], { type }), filename);
    for (const [key, value] of Object.entries(fields)) form.append(key, value);

    return fetch(`${baseUrl}${pathname}`, {
      method: "POST",
      headers: { Cookie: session.cookie, "x-csrf-token": session.csrf },
      body: form,
    }).then(async (response) => ({ status: response.status, body: await response.json().catch(() => null) }));
  }

  async function drainJobs() {
    for (let i = 0; i < 10; i += 1) {
      const job = await documentJobRunner.processOnce();
      if (!job) break;
    }
  }

  async function detail(id, session = patientSession) {
    return fixtures.api(baseUrl, `/api/patient/documents/${id}`, { session });
  }

  async function uploadLab(overrides = {}) {
    const { fields = {}, ...rest } = overrides;
    const response = await upload("/api/patient/documents", {
      session: patientSession,
      ...rest,
      fields: { user_selected_type: "lab_result", user_selected_date: "2026-10-15", ...fields },
    });
    return response;
  }

  /* ---------------------------------------------------------------- */

  it("requires authentication", async () => {
    const form = new FormData();
    form.append("file", new Blob([LAB_PDF], { type: "application/pdf" }), "lab.pdf");
    form.append("user_selected_type", "lab_result");

    const response = await fetch(`${baseUrl}/api/patient/documents`, { method: "POST", body: form });
    assert.equal(response.status, 401);
  });

  it("rejects session_report, which is backend-only", async () => {
    const response = await uploadLab({ fields: { user_selected_type: "session_report" } });
    assert.equal(response.status, 400);
    assert.equal(response.body.code, "validation_error");
  });

  it("rejects a future document date", async () => {
    const response = await uploadLab({ fields: { user_selected_date: "2099-01-01" } });
    assert.equal(response.status, 400);
  });

  it("rejects an executable renamed as a PDF", async () => {
    const disguised = Buffer.concat([Buffer.from("MZ\x90\x00", "latin1"), Buffer.alloc(128)]);
    const response = await uploadLab({ buffer: disguised });
    assert.equal(response.status, 400);
    assert.equal(response.body.code, "unsupported_file_type");
  });

  it("rejects a 21 MB upload before any document row is written", async () => {
    const huge = Buffer.concat([LAB_PDF, Buffer.alloc(21 * 1024 * 1024)]);
    const before = await require("../config/db").query(
      `SELECT count(*)::int AS n FROM patient_documents WHERE patient_user_id = $1`,
      [patient.id]
    );

    const response = await uploadLab({ buffer: huge });
    assert.equal(response.status, 413);

    const after = await require("../config/db").query(
      `SELECT count(*)::int AS n FROM patient_documents WHERE patient_user_id = $1`,
      [patient.id]
    );
    assert.equal(after.rows[0].n, before.rows[0].n, "a rejected upload must not create a document");
  });

  it("stores the exact bytes with a matching checksum", async () => {
    const response = await uploadLab({ fields: { title: "Blood work" } });
    assert.equal(response.status, 202);
    assertMetadataOnly(response.body.document);

    const documentId = response.body.document.id;
    assert.equal(response.body.document.status, "ocr_pending");
    assert.equal(response.body.document.type, "lab_result");

    const { rows } = await require("../config/db").query(
      `SELECT v.* FROM patient_document_versions v
        WHERE v.document_id = $1 ORDER BY v.version_number DESC LIMIT 1`,
      [documentId]
    );
    const version = rows[0];
    assert.equal(version.version_number, 1);
    assert.equal(
      version.file_key,
      `patients/${patient.id}/documents/${documentId}/v1`,
      "the key is derived from ids, never from the request"
    );

    const stored = await storageService.get({
      provider: version.file_storage_provider,
      key: version.file_key,
    });
    assert.deepEqual(stored, LAB_PDF, "stored bytes must be identical");
    assert.equal(
      version.file_checksum_sha256,
      crypto.createHash("sha256").update(LAB_PDF).digest("hex")
    );
  });

  it("runs OCR asynchronously and reaches ocr_succeeded", async () => {
    const response = await uploadLab();
    const documentId = response.body.document.id;

    const queued = await detail(documentId);
    assert.equal(queued.status, 200);
    assertMetadataOnly(queued.body.document);
    assert.equal(queued.body.document.status, "ocr_pending");
    assert.equal(queued.body.document.ocr.hasText, false);

    await drainJobs();

    const result = await detail(documentId);
    assert.equal(result.status, 200);
    const document = result.body.document;
    assert.equal(document.status, "ocr_succeeded");
    assertMetadataOnly(document);
    assert.equal(document.ocr.hasText, true);
    assert.equal(document.ocr.detectedType, "lab_result");
    assert.equal(document.ocr.extractedDate, "2026-10-15");
    assert.equal(document.ocr.typeMismatch, false);

    // The run is recorded in the shared envelope, with no consultation.
    const { rows } = await require("../config/db").query(
      `SELECT agent_code, patient_user_id, consultation_id, patient_document_version_id, engine
         FROM agent_executions
        WHERE patient_user_id = $1 AND agent_code = 'patient_document_ocr'`,
      [patient.id]
    );
    assert.ok(rows.length >= 1, "an agent_executions row must exist");
    assert.equal(rows[0].consultation_id, null);
    assert.ok(rows[0].patient_document_version_id);

    // D6: patient documents are OCR'd with Tesseract, never Gemini.
    const lastRequest = stubRequests[stubRequests.length - 1];
    assert.equal(lastRequest.requestedTesseract, true);
    assert.equal(lastRequest.headers["x-api-key"], "documents-fixture-key");
    assert.match(lastRequest.headers["x-request-id"], /^doc-/);

    // RAG is not configured here, so the document is honestly reported as not
    // indexed rather than silently "done".
    assert.equal(document.rag.status, "not_configured");
  });

  it("keeps the user's type when the model disagrees, and records the mismatch", async () => {
    const response = await uploadLab({ fields: { user_selected_type: "prescription" } });
    const documentId = response.body.document.id;

    await drainJobs();

    const result = await detail(documentId);
    assert.equal(result.body.document.type, "prescription", "the human's choice must win");
    assert.equal(result.body.document.ocr.detectedType, "lab_result");
    assert.equal(result.body.document.ocr.typeMismatch, true);

    const { rows } = await require("../config/db").query(
      `SELECT metadata FROM agent_executions
        WHERE patient_user_id = $1 AND agent_code = 'patient_document_ocr'
        ORDER BY created_at DESC LIMIT 1`,
      [patient.id]
    );
    assert.equal(rows[0].metadata.type_mismatch, true);
  });

  it("lists only the caller's own documents", async () => {
    await uploadLab();
    await drainJobs();

    const mine = await fixtures.api(baseUrl, "/api/patient/documents", { session: patientSession });
    assert.equal(mine.status, 200);
    assert.ok(mine.body.documents.length >= 1);
    assert.ok(mine.body.documents.every((doc) => doc.patientUserId === patient.id));
    mine.body.documents.forEach(assertMetadataOnly);

    const theirs = await fixtures.api(baseUrl, "/api/patient/documents", { session: otherPatientSession });
    assert.equal(theirs.status, 200);
    assert.equal(theirs.body.documents.length, 0, "patient B must see none of patient A's documents");
  });

  it("refuses another patient's document with 404, not 403", async () => {
    const created = await uploadLab();
    const documentId = created.body.document.id;

    const denied = await detail(documentId, otherPatientSession);
    assert.equal(denied.status, 404, "existence must not leak across patients");
  });

  it("lets a doctor with care access read it, and refuses one without", async () => {
    const created = await uploadLab();
    const documentId = created.body.document.id;
    await drainJobs();
    assertMetadataOnly((await detail(documentId)).body.document);

    const allowed = await fixtures.api(baseUrl, `/api/doctor/documents/${documentId}`, {
      session: doctorSession,
    });
    assert.equal(allowed.status, 200);
    assert.equal(allowed.body.document.id, documentId);
    assert.equal(allowed.body.document.ocrText, STUB_OUTPUT.raw_text);
    assert.deepEqual(allowed.body.document.ocrLines, STUB_OUTPUT.lines);

    const denied = await fixtures.api(baseUrl, `/api/doctor/documents/${documentId}`, {
      session: outsiderDoctorSession,
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.code, "clinical_access_denied");
  });

  it("serves the original file only to a doctor with care access, and never after deletion", async () => {
    const created = await uploadLab();
    const documentId = created.body.document.id;
    await drainJobs();

    const fetchFile = (pathname, session) =>
      fetch(`${baseUrl}${pathname}`, { headers: { Cookie: session.cookie } }).then(async (response) => ({
        status: response.status,
        type: response.headers.get("content-type"),
        bytes: Buffer.from(await response.arrayBuffer()),
      }));

    const allowed = await fetchFile(`/api/doctor/documents/${documentId}/file`, doctorSession);
    assert.equal(allowed.status, 200);
    assert.match(allowed.type || "", /pdf/);
    assert.ok(allowed.bytes.length > 0, "the original bytes are returned");

    const outsider = await fetchFile(`/api/doctor/documents/${documentId}/file`, outsiderDoctorSession);
    assert.equal(outsider.status, 403);

    const otherPatientFile = await fetchFile(`/api/patient/documents/${documentId}/file`, otherPatientSession);
    assert.equal(otherPatientFile.status, 404, "another patient cannot read the file");

    const deleted = await fixtures.api(baseUrl, `/api/patient/documents/${documentId}`, {
      method: "DELETE",
      session: patientSession,
    });
    assert.equal(deleted.status, 200);
    const afterDelete = await fetchFile(`/api/doctor/documents/${documentId}/file`, doctorSession);
    assert.equal(afterDelete.status, 404, "a removed document cannot be opened");
  });

  it("lets a doctor upload on behalf of a patient under care", async () => {
    const response = await upload(`/api/doctor/patients/${patient.id}/documents`, {
      session: doctorSession,
      fields: { user_selected_type: "lab_result" },
    });
    assert.equal(response.status, 202);
    assertMetadataOnly(response.body.document);
    assert.equal(response.body.document.patientUserId, patient.id);
    assert.equal(response.body.document.uploadedByUserId, doctor.id);
  });

  it("refuses a doctor upload for a patient with no care relationship", async () => {
    const response = await upload(`/api/doctor/patients/${patient.id}/documents`, {
      session: outsiderDoctorSession,
      fields: { user_selected_type: "lab_result" },
    });
    assert.equal(response.status, 403);
  });

  it("notifies once on terminal reading failure and preserves the original for an explicit retry", async t => {
    const created=await uploadLab();const id=created.body.document.id;
    const ocr=require("../services/ocrClient");
    t.mock.method(ocr,"extract",async()=>{throw new ocr.OcrError("ocr_engine_unavailable","Synthetic outage",{retryable:false});});
    await documentJobRunner.processOnce(id);
    const first=await detail(id);assert.equal(first.body.document.status,"ocr_failed");assert.ok(first.body.document.canRetry);
    await fixtures.api(baseUrl,`/api/patient/documents/${id}/retry`,{method:"POST",session:patientSession});
    await documentJobRunner.processOnce(id);
    const pool=require("../config/db");
    const {rows}=await pool.query(`SELECT body,metadata FROM notifications WHERE recipient_user_id=$1 AND related_entity_id=$2`,[patient.id,id]);
    assert.equal(rows.length,1);assert.equal(rows[0].metadata.document_milestone,"action_required");assert.ok(!rows[0].body.includes(STUB_OUTPUT.raw_text));
    const original=await fetch(`${baseUrl}/api/patient/documents/${id}/file`,{headers:{Cookie:patientSession.cookie}});assert.equal(original.status,200);
  });

  it("retries only indexing after a failure, sends a single ready notice, and recovers vector revocation", async t => {
    const created=await uploadLab();const id=created.body.document.id;
    await documentJobRunner.processOnce(id);
    const pool=require("../config/db");const config=require("../config/ragConfig");const rag=require("../integrations/ragClient");
    const before=await pool.query("SELECT ocr_raw_text FROM patient_document_versions WHERE id=$1",[created.body.document.version.id]);
    t.mock.method(config,"isConfigured",()=>true);
    let sends=0;
    t.mock.method(rag,"ingestDocument",async payload=>{sends++;if(sends===1)throw Object.assign(Error("Synthetic indexing outage"),{code:"rag_invalid_request"});return {documentId:payload.document_id,status:"processing"};});
    await documentJobRunner.retryRag(id);assert.equal((await detail(id)).body.document.status,"rag_failed");
    await documentJobRunner.retryRag(id);assert.equal((await detail(id)).body.document.status,"rag_pending");
    t.mock.method(rag,"getDocumentStatus",async()=>({status:"indexed",updatedAt:new Date().toISOString()}));
    await documentJobRunner.reconcilePendingIngestions(id);await documentJobRunner.reconcilePendingIngestions(id);
    assert.equal((await detail(id)).body.document.status,"rag_indexed");assert.equal(sends,2);
    const after=await pool.query("SELECT ocr_raw_text FROM patient_document_versions WHERE id=$1",[created.body.document.version.id]);assert.deepEqual(after.rows,before.rows);
    const notices=await pool.query(`SELECT metadata->>'document_milestone' AS milestone FROM notifications WHERE related_entity_id=$1 ORDER BY milestone`,[id]);assert.deepEqual(notices.rows.map(row=>row.milestone),["action_required","ready"]);
    await fixtures.api(baseUrl,`/api/patient/documents/${id}`,{method:"DELETE",session:patientSession});
    let outage=true;t.mock.method(rag,"deleteDocument",async()=>{if(outage)throw Object.assign(Error("Synthetic outage"),{code:"rag_unavailable"});return {status:"deleted"};});
    assert.equal(await documentJobRunner.synchronizeRevocations(id),0);
    const state=await pool.query("SELECT rag_deleted_at,rag_delete_attempts FROM patient_documents WHERE id=$1",[id]);assert.equal(state.rows[0].rag_deleted_at,null);assert.ok(state.rows[0].rag_delete_attempts>0);
    await pool.query("UPDATE patient_documents SET rag_delete_last_attempt_at=now()-interval '1 hour' WHERE id=$1",[id]);outage=false;
    assert.equal(await documentJobRunner.synchronizeRevocations(id),1);
    assert.ok((await pool.query("SELECT rag_deleted_at FROM patient_documents WHERE id=$1",[id])).rows[0].rag_deleted_at);
  });

  it("recovers an interrupted OCR claim without allowing a late result to overwrite the document", async t => {
    const created = await uploadLab();
    const id=created.body.document.id;
    const ocr=require("../services/ocrClient");
    const real=ocr.extract;
    let release, started;
    const entered=new Promise(resolve=>{started=resolve;});
    const hold=new Promise(resolve=>{release=resolve;});
    t.mock.method(ocr,"extract",async args=>{started();await hold;return real(args);});
    const abandoned=documentJobRunner.processOnce(id);
    await entered;
    await documentJobRunner.recoverExpiredOcrClaims(id,new Date(Date.now()+24*3600000));
    release();await abandoned;
    const pending=await detail(id);assert.equal(pending.body.document.status,"ocr_pending");assert.equal(pending.body.document.ocr.hasText,false);
    // The simulated recovery does not make the original file unavailable.
    const original=await fetch(`${baseUrl}/api/patient/documents/${id}/file`,{headers:{Cookie:patientSession.cookie}});assert.equal(original.status,200);
  });

  it("saves immutable clinician OCR revisions and confirms only the exact corrected index version", async t => {
    const created = await uploadLab();
    const id = created.body.document.id;
    await drainJobs();
    const versionId = created.body.document.version.id;
    const url = `/api/doctor/documents/${id}/ocr-reviews`;
    const review = (body, session = doctorSession) => fixtures.api(baseUrl, url, { method: "POST", session, body });
    const base = { version_id: versionId, expected_review_id: null, decision: "reviewed" };
    assert.equal((await review(base, outsiderDoctorSession)).status, 403);
    assert.equal((await review(base, patientSession)).status, 403);
    const confirmed = await review(base);
    assert.equal(confirmed.status, 201, JSON.stringify(confirmed.body));
    assert.equal(confirmed.body.review.revision, 1);
    assert.equal(confirmed.body.review.requiresReindex, false);
    const correction = { ...base, expected_review_id: confirmed.body.review.id, decision: "corrected", text: "Fictional corrected line: 13.8 g/dL", reason: "Compared against the synthetic original", verified_type: "lab_result", verified_date: "2026-10-15" };
    const copies = await Promise.all([review(correction),review(correction)]);
    assert.deepEqual(copies.map(item=>item.status).sort(), [201,409]);
    const history = await fixtures.api(baseUrl,url,{session:doctorSession});
    assert.equal(history.status,200);assert.equal(history.body.reviews.length,2);
    assert.equal(history.body.reviews[0].text,correction.text);
    assert.equal(history.body.reviews[0].requiresReindex,true);
    const pool = require("../config/db");
    const {rows:[raw]} = await pool.query("SELECT ocr_raw_text,ocr_lines FROM patient_document_versions WHERE id=$1",[versionId]);
    assert.equal(raw.ocr_raw_text,STUB_OUTPUT.raw_text);assert.deepEqual(raw.ocr_lines,STUB_OUTPUT.lines);
    await assert.rejects(pool.query("UPDATE patient_document_ocr_reviews SET effective_text='altered' WHERE id=$1",[history.body.reviews[0].id]),{code:"23001"});
    const patientRead=await detail(id);assertMetadataOnly(patientRead.body.document);assert.equal(patientRead.body.document.review.requiresReindex,true);
    assert.equal(patientRead.body.document.rag.status,"review_pending");assert.equal(patientRead.body.document.canRetry,false);
    assert.equal((await fixtures.api(baseUrl,`/api/patient/documents/${id}/retry`,{method:"POST",session:patientSession})).body.code,"ocr_review_reindex_pending");
    const blocked=await fixtures.api(baseUrl,`/api/doctor/patients/${patient.id}/rag/ask`,{method:"POST",session:doctorSession,body:{question:"What does the fictional document say?"}});
    assert.equal(blocked.status,409);assert.equal(blocked.body.code,"rag_correction_pending");
    const reviewId=history.body.reviews[0].id;
    const expectedVersion=reviewId.replaceAll("-", "");
    const rag=require("../integrations/ragClient");
    let upstreamVersion="old-index", payload;
    t.mock.method(rag,"getDocumentStatus",async()=>({status:"indexed",version:upstreamVersion}));
    t.mock.method(rag,"ingestDocument",async input=>{ payload=input;return {status:"processing"}; });
    await documentJobRunner.reconcileOcrCorrections(id);
    assert.equal(payload.ocr_output.raw_text,correction.text);
    assert.equal(payload.index_version,expectedVersion);
    assert.equal((await detail(id)).body.document.review.requiresReindex,true);
    upstreamVersion=expectedVersion;
    await pool.query("UPDATE ocr_review_index_receipts SET next_attempt_at=now() WHERE review_id=$1",[reviewId]);
    await documentJobRunner.reconcileOcrCorrections(id);
    const confirmedDocument=(await detail(id)).body.document;
    assert.equal(confirmedDocument.review.requiresReindex,false);
    assert.equal(confirmedDocument.rag.status,"indexed");
    const sources = await require("../services/medicalRagService").resolveSources(pool,patient.id,[
      {documentId:`doc:${id}`,indexVersion:"old-index"},{documentId:`doc:${id}`,indexVersion:expectedVersion}]);
    assert.equal(sources[0].resolution.resolvable,false);
    assert.equal(sources[1].resolution.resolvable,true);

  });

  it("soft-deletes a document and removes the stored object", async () => {
    const created = await uploadLab();
    const documentId = created.body.document.id;
    await drainJobs();

    const { rows } = await require("../config/db").query(
      `SELECT v.file_key, v.file_storage_provider FROM patient_document_versions v WHERE v.document_id = $1`,
      [documentId]
    );
    const version = rows[0];

    const deleted = await fixtures.api(baseUrl, `/api/patient/documents/${documentId}`, {
      method: "DELETE",
      session: patientSession,
    });
    assert.equal(deleted.status, 200);
    assert.equal(deleted.body.deleted, true);
    assert.equal(deleted.body.objectDeleted, true);
    assert.equal(deleted.body.ragVectorsDeleted, false, "the RAG delete endpoint does not exist yet");

    const afterDelete = await detail(documentId);
    assert.equal(afterDelete.status, 404, "a deleted document must not be readable");
    const doctorRead = await fixtures.api(baseUrl, `/api/doctor/documents/${documentId}`, {
      session: doctorSession,
    });
    assert.equal(doctorRead.status, 404);

    const list = await fixtures.api(baseUrl, "/api/patient/documents", { session: patientSession });
    assert.ok(!list.body.documents.some((doc) => doc.id === documentId));

    await assert.rejects(
      storageService.get({ provider: version.file_storage_provider, key: version.file_key }),
      "the stored bytes must be erased"
    );

    const row = await require("../config/db").query(
      `SELECT status, deleted_at FROM patient_documents WHERE id = $1`,
      [documentId]
    );
    assert.equal(row.rows[0].status, "deleted");
    assert.ok(row.rows[0].deleted_at, "the audit trail survives the deletion");
  });

  it("refuses to retry an upload that never reached storage", async () => {
    const created = await uploadLab();
    const documentId = created.body.document.id;
    await require("../config/db").query(
      `UPDATE patient_documents SET status = 'upload_failed' WHERE id = $1`,
      [documentId]
    );

    const retried = await fixtures.api(baseUrl, `/api/patient/documents/${documentId}/retry`, {
      method: "POST",
      session: patientSession,
    });
    assert.equal(retried.status, 409);
    assert.equal(retried.body.code, "upload_must_be_repeated");
  });

  it("requeues an OCR failure on explicit retry", async () => {
    const created = await uploadLab();
    const documentId = created.body.document.id;
    await require("../config/db").query(
      `UPDATE patient_documents SET status = 'ocr_failed', ocr_attempts = 3 WHERE id = $1`,
      [documentId]
    );

    const retried = await fixtures.api(baseUrl, `/api/patient/documents/${documentId}/retry`, {
      method: "POST",
      session: patientSession,
    });
    assert.equal(retried.status, 202);
    assert.equal(retried.body.retried, "ocr");
    assertMetadataOnly(retried.body.document);
    assert.equal(retried.body.document.status, "ocr_pending");
  });
});
