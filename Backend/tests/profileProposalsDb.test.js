const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const pool = require("../config/db");
const { withTransaction } = require("../utils/dbHelpers");
const { inspectDrafts } = require("../utils/reportDrafts");
const { saveAgentDrafts } = require("../services/clinicalReviewService");
const { insertExecution } = require("../services/executionRegistration");
const fixtures = require("./helpers/fixtures");

describe("Approved Report 2 to medical history", { skip: !fixtures.DB_ENABLED }, () => {
  const token = randomUUID();
  const overrides = { AGENT_SERVICE_TOKEN: token, AGENT_DISPATCH_ENABLED: "false", MEDORA_COLAB_DEMO: "0" };
  const original = Object.fromEntries(Object.keys(overrides).map(key => [key, process.env[key]]));
  let server, baseUrl, doctor, patient, session, other, patientSession, visit, report, transcript, appointment;
  const send = (path, body, as = session) => fixtures.api(baseUrl, "/api/doctor/" + path, {
    method: body ? "POST" : "GET", session: as, body,
  });
  const review = (id, decision = "approved", as) => send(`report-versions/${id}/review`, { decision }, as);
  const decide = (id, decision = "approved", as) => send(`proposals/${id}/review`, { decision }, as);
  const apply = (id, as) => send(`proposals/${id}/apply`, {}, as);
  const snapshot = async () => (await send(`consultations/${visit}/workflow`)).body;
  const chart = async () => (await send(`patients/${patient.id}/record`)).body.record;
  const profile = {
    chief_complaint: "Fictional concern.",
    history_of_present_illness: "No previous episodes reported.",
    assessment_and_diagnosis: "No diagnosis established.",
    treatment_plan: "Review the fictional log.",
    consultation_date: "2026-01-15",
  };

  async function draft(content, reportId = report) {
    const result = await send(`reports/${reportId}/versions`, { content, source_transcript_version_id: transcript });
    assert.equal(result.status, 201, result.body.code);
    return result.body.version.id;
  }

  before(async () => {
    Object.assign(process.env, overrides);
    const refs = await fixtures.referenceIds();
    const users = [], sessions = [];
    patient = await fixtures.createPatient("profile", users);
    doctor = await fixtures.createDoctor("profile", users, refs);
    const stranger = await fixtures.createDoctor("profile-other", users, refs);
    [session, other, patientSession] = await Promise.all(
      [doctor, stranger, patient].map(user => fixtures.mintSession(user.id, sessions)));
    ({ server, baseUrl } = await fixtures.startServer());
    const at = new Date();
    const { rows: [a] } = await pool.query(
      `INSERT INTO appointments
         (patient_user_id,doctor_user_id,specialty_id,clinic_location_id,consultation_type,status,
          scheduled_start_at,scheduled_end_at,confirmed_at,confirmed_by_user_id,booked_by_user_id,version)
       VALUES ($1,$2,$3,$4,'in_person','confirmed',$5,$6,now(),$2,$2,1) RETURNING id`,
      [patient.id,doctor.id,refs.specialtyId,refs.locationId,at,new Date(at.getTime()+1800000)]);
    appointment = a.id;
    const { rows: [c] } = await pool.query(
      `INSERT INTO consultations (appointment_id,patient_user_id,doctor_user_id,status,started_at)
       VALUES ($1,$2,$3,'in_progress',now()) RETURNING id`, [appointment,patient.id,doctor.id]);
    visit = c.id;
    const tx = await send("transcripts", { consultation_id: visit, content: "Fictional consultation for profile tests." });
    assert.equal(tx.status, 201, tx.body.code);
    transcript = tx.body.version.id;
    assert.equal((await send(`transcript-versions/${transcript}/review`, { decision: "approved" })).status, 200);
    const { rows } = await pool.query(
      `INSERT INTO medical_reports (consultation_id, patient_user_id, doctor_user_id, report_type)
       SELECT $1,$2,$3,type FROM unnest(ARRAY['report_1_patient_summary','report_2_structured_profile']) AS type
       RETURNING id, report_type`, [visit,patient.id,doctor.id]);
    report = rows.find(row => row.report_type === "report_2_structured_profile").id;
    const summary = rows.find(row => row.report_type === "report_1_patient_summary").id;
    const summaryVersion = await draft({ sections: [{ heading: "Summary", body: "Fictional visit." }] }, summary);
    assert.equal((await review(summaryVersion)).status, 200);
  });

  after(async () => {
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (server) await new Promise(resolve => server.close(resolve));
    await pool.end();
  });

  it("creates nothing from Report 1, rejection or an unsupported profile and rolls back failed approval", async () => {
    const rejected = await draft(profile);
    assert.equal((await review(rejected, "rejected")).status, 200);
    const invalid = await draft({ note: "Unsupported profile." });
    assert.equal((await review(invalid)).status, 422);
    const { rows } = await pool.query("SELECT review_decision FROM report_versions WHERE id=$1", [invalid]);
    assert.equal(rows[0].review_decision, null);
    assert.equal((await snapshot()).proposals.length, 0);
  });

  it("serializes concurrent approvals and requires separate decisions and application", async () => {
    // Exercise the real Agent 1 draft writer without claiming unrelated jobs
    // in a retained test database or contacting a provider.
    const version = await withTransaction(async client => {
      const execution = await insertExecution(client, { idempotencyKey: randomUUID(), attemptNumber: 1 }, {
        agentCode: "agent_1_report_generation", status: "succeeded", patientUserId: patient.id,
        consultationId: visit, sourceTranscriptVersionId: transcript, input: { transcript },
        startedAt: new Date(), completedAt: new Date(), metadata: { fixture: true },
      });
      const { drafts } = inspectDrafts({
        report_1_patient_summary: { sections: [{ heading: "Summary", body: "Fictional visit." }] },
        report_2_structured_profile: profile,
      });
      const saved = await saveAgentDrafts(client, {
        consultation: { id: visit, patient_user_id: patient.id, doctor_user_id: doctor.id },
        transcriptVersionId: transcript, executionId: execution.id, contentByType: drafts,
      });
      return saved.find(item => item.id === report).versionId;
    });
    assert.equal((await review(version, "approved", other)).status, 403);
    assert.equal((await snapshot()).proposals.length, 0);
    const approvals = await Promise.all([review(version), review(version)]);
    assert.deepEqual(approvals.map(r => r.status).sort(), [200, 409]);
    const result = approvals.find(r => r.status === 200).body;
    const callback = await fixtures.api(baseUrl, "/api/internal/agents/profile-organization", {
      method: "POST", headers: { "x-service-token": token },
      body: { source_report_version_id: version, proposals: [], idempotency_key: randomUUID() },
    });
    assert.equal(callback.status, 410);
    const { proposals, gates } = await snapshot();
    assert.equal(proposals.length, 4);
    assert.equal(gates.canReviewProposals, true);
    assert.ok(proposals.every(p => p.status === "proposed" && p.sourceReportVersionId === version &&
      p.patientUserId === patient.id && p.targetEntityType === "medical_history_entry" &&
      p.proposedChanges.occurred_on === profile.consultation_date && result.proposalIds.includes(p.id)));
    const [first, second, third] = Object.values(profile).slice(0, 3).map(text =>
      proposals.find(p => p.proposedChanges.description === text));
    assert.equal((await apply(first.id)).status, 409);
    assert.equal((await decide(first.id, "approved", other)).status, 403);
    assert.equal((await decide(first.id, "approved", patientSession)).status, 403);
    assert.equal((await decide(second.id, "rejected")).status, 200);
    assert.equal((await apply(second.id)).status, 409);
    assert.equal((await decide(first.id)).status, 200);
    assert.equal((await decide(third.id)).status, 200);
    assert.equal((await snapshot()).gates.canApplyProposals, true);
    assert.equal((await chart()).history.length, 0);
    assert.equal((await apply(first.id, other)).status, 403);
    const applications = await Promise.all([apply(first.id), apply(first.id)]);
    assert.deepEqual(applications.map(r => r.status).sort(), [200, 409]);
    const record = await chart();
    assert.equal(record.history.length, 1);
    assert.equal(record.history[0].source_proposal_id, first.id);
    assert.equal(record.history[0].source_report_version_id, version);
    assert.equal(record.history[0].created_by_user_id, doctor.id);
    assert.equal(record.history[0].description, profile.chief_complaint);
    assert.equal(record.conditions.length + record.medications.length + record.testOrders.length, 0);

    const { rows: events } = await pool.query(
      `SELECT entity_id, event_type, metadata FROM audit_logs
        WHERE patient_user_id = $1 AND actor_user_id = $2
          AND entity_id = ANY($3::uuid[]) AND event_type IN
          ('report.reviewed','proposal.reviewed','proposal.applied','clinical.record_created')`,
      [patient.id, doctor.id, [version, first.id, record.history[0].id]]);
    assert.deepEqual(events.map(row => row.event_type).sort(),
      ["clinical.record_created", "proposal.applied", "proposal.reviewed", "report.reviewed"]);
    const approval = events.find(row => row.entity_id === version);
    assert.equal(approval.metadata.executionId, result.executionId);
    assert.deepEqual(approval.metadata.proposalIds, result.proposalIds);
    assert.ok(!JSON.stringify(events).includes(profile.chief_complaint));
    const monitor = require("../services/adminAiMonitoringService");
    assert.deepEqual(await monitor.getReportEvents({ params: { id: result.executionId } }), { events: [] });
  });

  it("retires unfinished work, skips unchanged entries and preserves the previous fact when correcting it", async () => {
    const old = (await snapshot()).proposals.filter(p => ["approved", "proposed"].includes(p.status));
    assert.equal(old.length, 2);
    const unchanged = { chief_complaint: profile.chief_complaint, consultation_date: profile.consultation_date };
    const stale = await draft(unchanged);
    const same = await review(await draft(unchanged));
    assert.deepEqual(same.body.proposalIds, []);
    assert.equal(same.body.supersededProposalIds.length, 2);
    assert.equal((await review(stale)).status, 409);
    for (const p of old) assert.equal((await apply(p.id)).status, 409);
    const changed = await draft({ ...unchanged, chief_complaint: "Corrected fictional concern.", treatment_plan: null });
    assert.equal((await review(changed)).status, 200);
    const changes = (await snapshot()).proposals.filter(p => p.status === "proposed");
    assert.equal(changes.length, 1);
    const correction = changes[0];
    assert.equal(correction.proposalType, "correct");
    assert.equal(correction.conflictDetected, true);
    assert.equal(correction.conflictDetails.previous_text, profile.chief_complaint);
    assert.equal((await chart()).history[0].id, correction.targetEntityId);
    assert.equal((await decide(correction.id)).status, 200);
    assert.equal((await apply(correction.id)).status, 200);
    const { history } = await chart();
    assert.equal(history.length, 1);
    assert.equal(history[0].source_report_version_id, changed);
    const { rows: [prior] } = await pool.query("SELECT description, superseded_by_id FROM medical_history_entries WHERE id=$1", [correction.targetEntityId]);
    assert.equal(prior.description, profile.chief_complaint);
    assert.equal(prior.superseded_by_id, history[0].id);
  });
});
