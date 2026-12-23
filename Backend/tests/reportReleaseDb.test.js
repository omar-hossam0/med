/** Report disclosure lifecycle. Uses only the guarded disposable database. */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const pool = require("../config/db");
const fixtures = require("./helpers/fixtures");

describe("Patient report release", { skip: !fixtures.DB_ENABLED }, () => {
  let server, baseUrl, doctor, patient, otherDoctor, doctorSession, patientSession, otherSession, otherDoctorSession;
  let visit, lab, summary, privateReport, transcriptVersion;
  const users = [], sessions = [];
  const refsText = {
    A: { sections: [{ heading: "Summary", body: "Synthetic summary A." }] },
    B: { sections: [{ heading: "Summary", body: "Synthetic correction B." }] },
  };
  const send = (path, session, body) => fixtures.api(baseUrl, "/api/" + path, {
    method: body ? "POST" : "GET", session, body,
  });
  const doctorApi = (path, body, as = doctorSession) => send("doctor/" + path, as, body);
  const patientApi = path => send("patient/" + path, patientSession);
  const notices = () => send("notifications", patientSession);
  const publish = (version_id, as) => doctorApi(`reports/${summary}/publish`, version_id ? { version_id } : {}, as);
  const withdraw = as => doctorApi(`reports/${summary}/withdraw`, { reason: "Synthetic release test" }, as);
  const review = (id, decision, as) => doctorApi(`report-versions/${id}/review`, { decision }, as);

  async function encounter(patientId, doctorId, refs, day) {
    const start = new Date(Date.now() - day * 86400000);
    const end = new Date(start.getTime() + 1800000);
    const { rows: [appointment] } = await pool.query(
      `INSERT INTO appointments (patient_user_id, doctor_user_id, specialty_id, clinic_location_id,
          consultation_type, status, scheduled_start_at, scheduled_end_at, confirmed_at, completed_at, booked_by_user_id)
       VALUES ($1,$2,$3,$4,'in_person','completed',$5,$6,$5,$6,$2) RETURNING id`,
      [patientId, doctorId, refs.specialtyId, refs.locationId, start, end]);
    const { rows: [consultation] } = await pool.query(
      `INSERT INTO consultations (appointment_id, patient_user_id, doctor_user_id, status, started_at, ended_at)
       VALUES ($1,$2,$3,'completed',$4,$5) RETURNING id`, [appointment.id, patientId, doctorId, start, end]);
    return { appointment: appointment.id, consultation: consultation.id };
  }

  before(async () => {
    const refs = await fixtures.referenceIds();
    patient = await fixtures.createPatient("release", users);
    const otherPatient = await fixtures.createPatient("release-other", users);
    doctor = await fixtures.createDoctor("release", users, refs);
    otherDoctor = await fixtures.createDoctor("release-other", users, refs);
    [doctorSession, patientSession, otherSession, otherDoctorSession] = await Promise.all(
      [doctor, patient, otherPatient, otherDoctor].map(user => fixtures.mintSession(user.id, sessions)));
    ({ server, baseUrl } = await fixtures.startServer());
    visit = await encounter(patient.id, doctor.id, refs, 2);
    const historical = await encounter(patient.id, otherDoctor.id, refs, 3);
    visit.historicalAppointment = historical.appointment;
    // Migration 011's lab-order trigger reads NEW.source_type, which that
    // table lacks. Seed this one fixture with the trigger suspended inside
    // the disposable test transaction and restore it before any API reads.
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("ALTER TABLE test_orders DISABLE TRIGGER trg_test_orders_provenance");
      const { rows: [order] } = await client.query(
        `INSERT INTO test_orders (patient_user_id, ordered_by_doctor_user_id, consultation_id, test_name)
         VALUES ($1,$2,$3,'Synthetic lab') RETURNING id`, [patient.id, doctor.id, visit.consultation]);
      await client.query("ALTER TABLE test_orders ENABLE TRIGGER trg_test_orders_provenance");
      await client.query("COMMIT");
      lab = order.id;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    const created = await doctorApi("transcripts", { consultation_id: visit.consultation, content: "Release lifecycle fixture." });
    assert.equal(created.status, 201);
    transcriptVersion = created.body.version.id;
    assert.equal((await doctorApi(`transcript-versions/${transcriptVersion}/review`, { decision: "approved" })).status, 200);
    const { rows } = await pool.query(
      `INSERT INTO medical_reports (consultation_id, patient_user_id, doctor_user_id, report_type)
       SELECT $1, $2, $3, type FROM unnest(ARRAY['report_1_patient_summary','report_2_structured_profile']) AS type
       RETURNING id, report_type`, [visit.consultation, patient.id, doctor.id]);
    summary = rows.find(row => row.report_type === "report_1_patient_summary").id;
    privateReport = rows.find(row => row.report_type === "report_2_structured_profile").id;
  });

  after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    await pool.end();
  });

  async function issueVersion(report, content) {
    const result = await doctorApi(`reports/${report}/versions`, {
      source_transcript_version_id: transcriptVersion, content,
    });
    assert.equal(result.status, 201, JSON.stringify(result.body));
    return result.body.version.id;
  }

  async function releaseSnapshot() {
    const paths = ["reports", `reports/${summary}`, "medical-records?type=report", `medical-records/report/${summary}`,
      `medical-records/visit/${visit.consultation}`, `lab-results/${lab}`, `medical-records/lab/${lab}`, "dashboard"];
    const [list, detail, feed, record, visitRecord, labResult, labRecord, dashboard] = await Promise.all(paths.map(patientApi));
    for (const result of [list, feed, visitRecord, labResult, labRecord, dashboard]) assert.equal(result.status, 200);
    return { list, detail, feed, record, visitRecord, labResult, labRecord, dashboard };
  }

  async function assertHidden() {
    const { list, detail, feed, record, visitRecord, labResult, labRecord, dashboard } = await releaseSnapshot();
    assert.equal(list.body.reports.length, 0);
    assert.equal(detail.status, 404);
    assert.equal(record.status, 404);
    assert.equal(feed.body.entries.length, 0);
    assert.equal(visitRecord.body.record.reportId, undefined);
    assert.equal(labResult.body.labResult.reportId, undefined);
    assert.equal(labRecord.body.record.reportId, undefined);
    assert.equal(dashboard.body.dashboard.counts.publishedReports, 0);
    assert.equal(dashboard.body.dashboard.notifications.recent.some(n => n.category === "report_ready"), false);
  }

  it("pins the exact approved version, guards release access and withdraws all patient links", async () => {
    const a = await issueVersion(summary, refsText.A);
    assert.equal((await publish(a)).body.code, "report_not_approved");
    const crossReport = await issueVersion(privateReport, { treatment_plan: "Synthetic profile." });
    assert.equal((await publish(crossReport)).status, 404);
    assert.equal((await doctorApi(`reports/${privateReport}/publish`, { version_id: crossReport })).body.code, "publication_not_allowed");
    assert.equal((await review(a, "approved")).status, 200);
    await assertHidden();
    assert.equal((await doctorApi(`reports/${summary}`, undefined, otherDoctorSession)).status, 200);
    assert.equal((await publish(a, otherDoctorSession)).status, 403);
    // Two requests against the same release produce exactly one audit and notification.
    const simultaneous = await Promise.all([publish(), publish(a)]);
    assert.deepEqual(simultaneous.map(result => result.status).sort(), [200, 409]);
    const b = await issueVersion(summary, refsText.B);
    const served = await releaseSnapshot();
    const cachedRead = await fetch(baseUrl + `/api/patient/reports/${summary}`, {
      headers: { Cookie: patientSession.cookie },
    });
    assert.equal(cachedRead.status, 200);
    assert.equal(cachedRead.headers.get("cache-control"), "private, no-store");
    const etag = cachedRead.headers.get("etag");
    await cachedRead.json();
    assert.equal(served.detail.body.report.publishedVersionId, a);
    assert.equal(served.record.body.record.publishedVersionId, a);
    assert.equal(served.record.body.record.relatedVisitId, visit.consultation);
    assert.equal(served.list.body.reports[0].relatedVisitId, visit.consultation);
    assert.deepEqual(served.detail.body.report.sections, refsText.A.sections);
    assert.deepEqual(served.record.body.record.sections, refsText.A.sections);
    assert.equal(served.list.body.reports[0].publishedVersionId, a);
    assert.equal(served.feed.body.entries[0].id, summary);
    assert.equal(served.visitRecord.body.record.reportId, summary);
    assert.equal(served.labResult.body.labResult.reportId, summary);
    assert.equal(served.labRecord.body.record.reportId, summary);
    assert.equal(served.dashboard.body.dashboard.counts.publishedReports, 1);
    assert.equal((await send(`patient/reports/${summary}`, otherSession)).status, 404);
    assert.equal((await send(`patient/medical-records/report/${summary}`, otherSession)).status, 404);
    assert.equal((await patientApi(`reports/${privateReport}`)).status, 404);
    assert.equal((await withdraw(otherDoctorSession)).status, 403);

    const { rows: [grant] } = await pool.query(
      `INSERT INTO care_relationships
         (patient_user_id, doctor_user_id, source, source_appointment_id, granted_by_user_id, status)
       VALUES ($1,$2,'appointment',$3,$1,'active') RETURNING id`, [patient.id, otherDoctor.id, visit.historicalAppointment]);
    const alert = (await notices()).body.notifications.filter(n => n.category === "report_ready");
    assert.equal(alert.length, 1);
    assert.equal((await withdraw(otherDoctorSession)).status, 200);
    await assertHidden();
    const withdrawnRead = await fetch(baseUrl + `/api/patient/reports/${summary}`, {
      headers: { Cookie: patientSession.cookie, ...(etag && { "If-None-Match": etag }) },
    });
    assert.equal(withdrawnRead.status, 404);
    assert.equal(withdrawnRead.headers.get("cache-control"), "private, no-store");
    await withdrawnRead.json();
    assert.equal((await notices()).body.unreadCount, 0);
    assert.equal((await send("notifications/unread-count", patientSession)).body.unreadCount, 0);
    const oldAlert = await fixtures.api(baseUrl, `/api/notifications/${alert[0].id}/read`, {
      method: "PATCH", session: patientSession, body: {},
    });
    assert.equal(oldAlert.status, 404);
    assert.equal((await publish()).body.code, "report_version_required");
    assert.equal((await review(b, "rejected")).status, 200);
    assert.equal((await publish(b)).body.code, "report_not_approved");
    const correction = await issueVersion(summary, refsText.B);
    assert.equal((await review(correction, "approved")).status, 200);
    assert.equal((await publish()).body.code, "report_version_required");
    assert.equal((await publish(correction, otherDoctorSession)).status, 200);
    const newAlerts = (await notices()).body.notifications.filter(n => n.category === "report_ready");
    assert.equal(newAlerts.length, 1);
    assert.notEqual(newAlerts[0].id, alert[0].id);
    assert.equal((await patientApi(`reports/${summary}`)).body.report.publishedVersionId, correction);
    await pool.query(
      "UPDATE care_relationships SET status='revoked', revoked_at=now(), revoked_by_user_id=$2 WHERE id=$1",
      [grant.id, patient.id]);
    assert.equal((await withdraw(otherDoctorSession)).status, 403);
    assert.equal((await withdraw()).status, 200);
    await assertHidden();

    const { rows: history } = await pool.query(
      "SELECT id, review_decision, content_hash FROM report_versions WHERE report_id=$1 ORDER BY version_number", [summary]);
    assert.deepEqual(history.map(({ id, review_decision }) => [id, review_decision]),
      [[a, "approved"], [b, "rejected"], [correction, "approved"]]);
    assert.equal(history[0].content_hash, createHash("sha256").update(JSON.stringify(refsText.A)).digest("hex"));
    const { rows: audit } = await pool.query(
      `SELECT event_type, metadata->>'published_version_id' AS version
         FROM audit_logs WHERE entity_id=$1 AND event_type IN ('report.published','report.withdrawn')
         ORDER BY occurred_at, id`, [summary]);
    assert.deepEqual(audit.map(row => [row.event_type, row.version]),
      [["report.published", a], ["report.withdrawn", a], ["report.published", correction], ["report.withdrawn", correction]]);
    const { rows: [notificationHistory] } = await pool.query(
      "SELECT count(*)::int AS count FROM notifications WHERE related_entity_id=$1 AND category='report_ready'", [summary]);
    assert.equal(notificationHistory.count, 2);
  });
});
