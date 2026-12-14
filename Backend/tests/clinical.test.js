/**
 * Phase 4/5 integration suite — consent gate, transcript/review approval chain,
 * Agent 1 input gate and patient report release. Requires a disposable DB.
 */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const pool = require("../config/db");
const fixtures = require("./helpers/fixtures");
const reportFixtures = require("./fixtures/report-contracts.json");

const { DB_ENABLED } = fixtures;
const SERVICE_TOKEN = crypto.randomUUID();

describe("Clinical approval chain (DB)", { skip: !DB_ENABLED }, () => {
  let server;
  let baseUrl;
  const userIds = [];
  const sessionHashes = [];
  const originalDispatch = process.env.AGENT_DISPATCH_ENABLED;
  const originalToken = process.env.AGENT_SERVICE_TOKEN;
  let patient;
  let doctor;
  let outsiderDoctor;
  let doctorSession;
  let patientSession;
  let refs;
  let consultationId;
  let appointmentId;
  let transcriptId;
  let unapprovedTranscriptVersionId;
  let approvedTranscriptVersionId;

  before(async () => {
    process.env.AGENT_SERVICE_TOKEN = SERVICE_TOKEN;
    process.env.AGENT_DISPATCH_ENABLED = 'true';
    refs = await fixtures.referenceIds();
    patient = await fixtures.createPatient("clinical", userIds);
    doctor = await fixtures.createDoctor("clinical", userIds, refs);
    outsiderDoctor = await fixtures.createDoctor("outsider", userIds, refs);
    doctorSession = await fixtures.mintSession(doctor.id, sessionHashes);
    patientSession = await fixtures.mintSession(patient.id, sessionHashes);

    const start = new Date(Date.now() + 2 * 86400000);
    const inserted = await pool.query(
      `INSERT INTO appointments
         (patient_user_id, doctor_user_id, specialty_id, clinic_location_id,
          consultation_type, status, requested_start_at, requested_end_at,
          scheduled_start_at, scheduled_end_at, confirmed_at, confirmed_by_user_id,
          booked_by_user_id, version)
       VALUES ($1, $2, $3, $4, 'in_person', 'confirmed', $5, $6, $5, $6, now(), $2, $2, 1)
       RETURNING id`,
      [patient.id, doctor.id, refs.specialtyId, refs.locationId,
        start.toISOString(), new Date(start.getTime() + 1800000).toISOString()]
    );
    appointmentId = inserted.rows[0].id;
    const consultation = await pool.query(
      `INSERT INTO consultations (appointment_id, patient_user_id, doctor_user_id, status)
       VALUES ($1, $2, $3, 'scheduled') RETURNING id`,
      [appointmentId, patient.id, doctor.id]
    );
    consultationId = consultation.rows[0].id;
    await pool.query(
      `INSERT INTO care_relationships
         (patient_user_id, doctor_user_id, source, source_appointment_id, granted_by_user_id, status)
       VALUES ($1, $2, 'appointment', $3, $1, 'active')`,
      [patient.id, doctor.id, appointmentId]
    );

    const started = await fixtures.startServer();
    server = started.server;
    baseUrl = started.baseUrl;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    await fixtures.cleanup(userIds, sessionHashes);
    if (originalDispatch === undefined) delete process.env.AGENT_DISPATCH_ENABLED;
    else process.env.AGENT_DISPATCH_ENABLED = originalDispatch;
    if (originalToken === undefined) delete process.env.AGENT_SERVICE_TOKEN;
    else process.env.AGENT_SERVICE_TOKEN = originalToken;
  });

  function serviceApi(path, body) {
    return fixtures.api(baseUrl, path, {
      method: "POST",
      body,
      headers: { "x-service-token": SERVICE_TOKEN },
    });
  }

  it("audits a denied visit transition outside the rolled-back transaction", async () => {
    const outsider = await fixtures.mintSession(outsiderDoctor.id, sessionHashes);
    const state = async () => (await pool.query(
      `SELECT status, version, (SELECT count(*) FROM notifications WHERE related_entity_id = $1) AS notices
         FROM appointments WHERE id = $1`, [appointmentId]
    )).rows[0];
    const before = await state();
    const denied = await fixtures.api(baseUrl, `/api/staff/appointments/${appointmentId}/start`, {
      method: "POST", session: outsider, body: { version: before.version, note: "private-test-marker" },
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.body.code, "clinical_access_denied");
    assert.deepEqual(await state(), before);
    const result = await pool.query(
      `SELECT metadata FROM audit_logs
        WHERE actor_user_id = $1 AND event_type = 'security.clinical_access_denied'
          AND metadata->>'entity_id' = $2 AND outcome = 'denied'`,
      [outsiderDoctor.id, appointmentId]
    );
    assert.equal(result.rowCount, 1);
    assert.equal(JSON.stringify(result.rows).includes("private-test-marker"), false);
  });

  it("refuses a recording without granted audio consent", async () => {
    const response = await fixtures.api(baseUrl, `/api/doctor/consultations/${consultationId}/recordings`, {
      method: "POST", session: doctorSession,
      body: {
        storage_provider: "local", storage_key: `fixture/${crypto.randomBytes(6).toString("hex")}.wav`,
        mime_type: "audio/wav", size_bytes: 1024,
      },
    });
    assert.equal(response.status, 403);
    assert.equal(response.body.code, "consent_required");
  });

  it("records consent once, rejects duplicates and refuses audio bytes", async () => {
    const consent = await fixtures.api(baseUrl, `/api/doctor/consultations/${consultationId}/consents`, {
      method: "POST", session: doctorSession,
      body: { consent_type: "audio_recording", status: "granted", method: "written" },
    });
    assert.equal(consent.status, 201, JSON.stringify(consent.body));
    const duplicate = await fixtures.api(baseUrl, `/api/doctor/consultations/${consultationId}/consents`, {
      method: "POST", session: doctorSession,
      body: { consent_type: "audio_recording", status: "granted", method: "written" },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.code, "consent_exists");

    const withAudio = await fixtures.api(baseUrl, `/api/doctor/consultations/${consultationId}/recordings`, {
      method: "POST", session: doctorSession,
      body: { storage_provider: "local", storage_key: "fixture/audio.wav", mime_type: "audio/wav", audio: "BASE64" },
    });
    assert.equal(withAudio.status, 400);
  });

  it("metadata registration cannot assert a successful transfer", async () => {
    const key = `fixture/${crypto.randomBytes(6).toString("hex")}.wav`;
    const created = await fixtures.api(baseUrl, `/api/doctor/consultations/${consultationId}/recordings`, {
      method: "POST", session: doctorSession,
      body: { storage_provider: "local", storage_key: key, mime_type: "audio/wav", size_bytes: 2048 },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const recordingId = created.body.recording.id;

    const updated = await fixtures.api(baseUrl, `/api/doctor/consultations/${consultationId}/recordings/${recordingId}`, {
      method: "PATCH", session: doctorSession, body: { status: "uploaded" },
    });
    assert.equal(updated.status, 409);
    assert.equal(updated.body.code, "invalid_status_transition");
    const backwards = await fixtures.api(baseUrl, `/api/doctor/consultations/${consultationId}/recordings/${recordingId}`, {
      method: "PATCH", session: doctorSession, body: { status: "pending_upload" },
    });
    assert.equal(backwards.status, 409);
  });

  it("a doctor without a care relationship receives 403 clinical_access_denied", async () => {
    const outsiderSession = await fixtures.mintSession(outsiderDoctor.id, sessionHashes);
    const response = await fixtures.api(baseUrl, `/api/doctor/consultations/${consultationId}`, { session: outsiderSession });
    assert.equal(response.status, 403);
    assert.equal(response.body.code, "clinical_access_denied");
    const events = await pool.query(
      `SELECT id FROM v_security_events WHERE event_type = 'security.clinical_access_denied' ORDER BY occurred_at DESC LIMIT 1`
    );
    assert.equal(events.rowCount, 1, "denials must write a security event");
  });

  it("transcript versions are append-only and approval is recorded on the version", async () => {
    const created = await fixtures.api(baseUrl, "/api/doctor/transcripts", {
      method: "POST", session: doctorSession,
      body: { consultation_id: consultationId, content: "Fixture transcript v1", language: "en" },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    transcriptId = created.body.transcript.id;
    unapprovedTranscriptVersionId = created.body.version.id;

    const second = await fixtures.api(baseUrl, `/api/doctor/transcripts/${transcriptId}/versions`, {
      method: "POST", session: doctorSession, body: { content: "Fixture transcript v2 (doctor edited)" },
    });
    assert.equal(second.status, 201, JSON.stringify(second.body));
    assert.equal(second.body.version.versionNumber, 2);
    approvedTranscriptVersionId = second.body.version.id;

    const consent = await fixtures.api(baseUrl, `/api/doctor/consultations/${consultationId}/consents`, {
      method: "POST", session: doctorSession,
      body: { consent_type: "ai_assisted_documentation", status: "granted", method: "written" },
    });
    assert.equal(consent.status, 201);
    const approved = await fixtures.api(baseUrl, `/api/doctor/transcript-versions/${approvedTranscriptVersionId}/review`, {
      method: "POST", session: doctorSession, body: { decision: "approved", note: "Fixture approval" },
    });
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const twice = await fixtures.api(baseUrl, `/api/doctor/transcript-versions/${approvedTranscriptVersionId}/review`, {
      method: "POST", session: doctorSession, body: { decision: "rejected" },
    });
    assert.equal(twice.status, 409);
    assert.equal(twice.body.code, "version_conflict");

    const status = await pool.query(`SELECT status FROM transcripts WHERE id = $1`, [transcriptId]);
    assert.equal(status.rows[0].status, "approved", "trigger maintains transcripts.status");
  });

  it("Agent 1 rejects unclaimed callbacks even for an approved version", async () => {
    for (const id of [unapprovedTranscriptVersionId, crypto.randomUUID(), approvedTranscriptVersionId]) {
      const result = await serviceApi("/api/internal/agents/reports", {
        consultation_id: consultationId, source_transcript_version_id: id, idempotency_key: crypto.randomUUID(),
      });
      assert.equal(result.status, 409);
      assert.equal(result.body.code, "claim_conflict");
    }
  });

  it("Agent 1 produces two unapproved drafts once and reserves the third identity", async () => {
    const claim = await serviceApi("/api/internal/agents/reports/claim", {
      model_provider: "synthetic", model_name: "fixture", model_version: "1", prompt_version: "1",
    });
    assert.equal(claim.status, 200);
    assert.equal(claim.body.job?.source_transcript_version_id, approvedTranscriptVersionId);
    const { input, ...receipt } = claim.body.job;
    assert.equal(input.content, "Fixture transcript v2 (doctor edited)");
    const payload = { ...receipt, reports: {
      report_1_patient_summary: reportFixtures.samples.find(sample => sample.name === "legacy doctor").content,
      report_2_structured_profile: { treatment_plan: "Review the synthetic log." },
    } };
    const response = await serviceApi("/api/internal/agents/reports", payload);
    assert.equal(response.status, 200);
    assert.equal(response.body.reports.length, 2);
    const replay = await serviceApi("/api/internal/agents/reports", payload);
    assert.equal(replay.status, 409);
  });

  it("only a doctor-approved Report 1 can be published to the patient", async () => {
    const reports = await fixtures.api(baseUrl, `/api/doctor/consultations/${consultationId}/reports`, { session: doctorSession });
    assert.equal(reports.status, 200);
    assert.equal(reports.body.reports.length, 3);

    const report1 = reports.body.reports.find((row) => row.reportType === "report_1_patient_summary");
    const report2 = reports.body.reports.find((row) => row.reportType === "report_2_structured_profile");
    assert.equal(reports.body.reports.find(r => r.reportType === "report_3_medical_report").versions.length, 0);
    assert.equal(report1.versions.length, 1);
    const version1 = report1.versions[0].id;
    const read = await fixtures.api(baseUrl, `/api/doctor/reports/${report1.id}/versions/${version1}`, { session: doctorSession });
    assert.equal(read.status, 200);
    assert.equal(read.body.version.contentSchemaVersion, "v2");
    assert.deepEqual(read.body.version.sections, reportFixtures.sections);
    assert.deepEqual(read.body.version.content, { sections: reportFixtures.sections });

    const blocked = await fixtures.api(baseUrl, `/api/doctor/reports/${report1.id}/publish`, {
      method: "POST", session: doctorSession, body: { version_id: version1 },
    });
    assert.equal(blocked.status, 409);
    assert.equal(blocked.body.code, "report_not_approved");

    const reviewed = await fixtures.api(baseUrl, `/api/doctor/report-versions/${version1}/review`, {
      method: "POST", session: doctorSession, body: { decision: "approved" },
    });
    assert.equal(reviewed.status, 200, JSON.stringify(reviewed.body));

    const published = await fixtures.api(baseUrl, `/api/doctor/reports/${report1.id}/publish`, {
      method: "POST", session: doctorSession, body: { version_id: version1 },
    });
    assert.equal(published.status, 200, JSON.stringify(published.body));
    assert.equal(published.body.report.publicationState, "published");

    const report2Publish = await fixtures.api(baseUrl, `/api/doctor/reports/${report2.id}/publish`, {
      method: "POST", session: doctorSession, body: {},
    });
    assert.equal(report2Publish.status, 409);
    assert.equal(report2Publish.body.code, "publication_not_allowed");
  });

  it("the patient sees released reports only", async () => {
    const list = await fixtures.api(baseUrl, "/api/patient/reports", { session: patientSession });
    assert.equal(list.status, 200);
    assert.equal(list.body.reports.length, 1);
    const reportId = list.body.reports[0].id;

    const detail = await fixtures.api(baseUrl, `/api/patient/reports/${reportId}`, { session: patientSession });
    assert.equal(detail.status, 200);
    assert.equal(detail.body.report.publicationState, "published");
    assert.deepEqual(detail.body.report.content, { sections: reportFixtures.sections });
    const record = await fixtures.api(baseUrl, `/api/patient/medical-records/report/${reportId}`, { session: patientSession });
    assert.equal(record.status, 200);
    const snapshot = await fixtures.api(baseUrl, `/api/doctor/consultations/${consultationId}/workflow`, { session: doctorSession });
    assert.equal(snapshot.status, 200);
    const displayed = snapshot.body.reports.find(report => report.id === reportId).versions[0];
    assert.deepEqual(displayed.sections, detail.body.report.sections);
    assert.deepEqual(record.body.record.sections, detail.body.report.sections);
    assert.equal(record.body.record.renderedText, displayed.renderedText);

    const all = await pool.query(`SELECT id FROM medical_reports WHERE consultation_id = $1`, [consultationId]);
    const unpublished = all.rows.find((row) => row.id !== reportId);
    const hidden = await fixtures.api(baseUrl, `/api/patient/reports/${unpublished.id}`, { session: patientSession });
    assert.equal(hidden.status, 404, "a 404 must not distinguish unpublished from missing");
  });

  it("rejects malformed or conflicting drafts and preserves the storage hash of a published legacy version", async () => {
    const { rows: [report] } = await pool.query(
      "SELECT id FROM medical_reports WHERE consultation_id = $1 AND report_type = 'report_1_patient_summary'", [consultationId]);
    const path = `/api/doctor/reports/${report.id}`;
    const post = (url, body) => fixtures.api(baseUrl, url, { method: "POST", session: doctorSession, body });
    assert.equal((await post(path + "/withdraw", {})).status, 200);
    const get = name => reportFixtures.samples.find(sample => sample.name === name);
    for (const [sample, code] of [
      [get("scaffold"), "report_content_invalid"],
      [get("malformed body"), "report_content_invalid"],
      [get("conflicting rendered text"), "report_content_conflict"],
      [get("future version"), "report_schema_unsupported"],
    ]) {
      const result = await post(path + "/versions", {
        content: sample.content, content_schema_version: sample.version,
        rendered_text: sample.renderedText, source_transcript_version_id: approvedTranscriptVersionId,
      });
      assert.equal(result.status, 422);
      assert.equal(result.body.code, code);
    }

    async function storedFixture(sample, reviewed) {
      const json = JSON.stringify(sample.content);
      const hash = crypto.createHash("sha256").update(json).digest("hex");
      const { rows: [version] } = await pool.query(
        `INSERT INTO report_versions (report_id, version_number, content, content_schema_version,
            source_transcript_version_id, edited_by_user_id, rendered_text, content_hash,
            review_decision, reviewed_by_user_id, reviewed_at)
         SELECT $1, MAX(version_number) + 1, $2, $3, $4, $5, $6, $7,
            CASE WHEN $8 THEN 'approved' END, CASE WHEN $8 THEN $5::uuid END, CASE WHEN $8 THEN now() END
         FROM report_versions WHERE report_id = $1 RETURNING id, content_hash`,
        [report.id, json, sample.version, approvedTranscriptVersionId, doctor.id, sample.renderedText ?? null, hash, reviewed]);
      return version;
    }
    const valid = await storedFixture(get("legacy doctor"), false);
    const blank = await storedFixture(get("scaffold"), false);
    const blockedApproval = await post(`/api/doctor/report-versions/${blank.id}/review`, { decision: "approved" });
    assert.equal(blockedApproval.status, 409);
    assert.equal(blockedApproval.body.code, "report_content_invalid");
    const conflicting = await storedFixture(get("conflicting rendered text"), true);
    const blockedPublish = await post(path + "/publish", { version_id: conflicting.id });
    assert.equal(blockedPublish.status, 409);
    assert.equal(blockedPublish.body.code, "report_content_conflict");

    const approval = await post(`/api/doctor/report-versions/${valid.id}/review`, { decision: "approved" });
    assert.equal(approval.status, 200);
    assert.equal((await post(path + "/publish", { version_id: valid.id })).status, 200);
    const detail = await fixtures.api(baseUrl, `/api/patient/reports/${report.id}`, { session: patientSession });
    assert.equal(detail.status, 200);
    assert.deepEqual(detail.body.report.content, { sections: reportFixtures.sections });
    assert.doesNotMatch(JSON.stringify(detail.body), /synthetic-private-marker/);
    const untouched = await pool.query(
      "SELECT content_schema_version, content_hash, content FROM report_versions WHERE id = $1", [valid.id]);
    assert.deepEqual(untouched.rows[0], {
      content_schema_version: "v1", content_hash: valid.content_hash, content: get("legacy doctor").content,
    });
  });
});
