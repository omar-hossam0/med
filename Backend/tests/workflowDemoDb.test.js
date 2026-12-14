/** Repeatable Medora demonstration. Use a migrated, disposable database only. */
const { after, it } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { readFileSync } = require("node:fs");
const pool = require("../config/db");
const worker = require("../scripts/report-worker");
const colab = require("../services/colabDemo");
const { localDateIn, zonedTimeToUtc } = require("../utils/dbHelpers");
const fixtures = require("./helpers/fixtures");
const notebook = require("./helpers/colabFixture");

after(() => pool.end());

it("takes one synthetic appointment from signup to reviewed report release and withdrawal",
  { skip: !fixtures.DB_ENABLED, timeout: 240000 }, async t => {
    const live = process.env.MEDORA_RUN_COLAB_LIVE_TEST === "1";
    const remote = live ? process.env.REMOTE_STT_URL?.replace(/\/$/, "") : "https://fixture.trycloudflare.com";
    const settings = {
      NODE_ENV: "test", MEDORA_COLAB_DEMO: "1", REMOTE_STT_URL: remote, AGENT_DISPATCH_ENABLED: "true",
      AGENT_SERVICE_TOKEN: randomUUID(), SYNTHETIC_TRANSCRIPTION_ENABLED: "true",
      DISABLE_DOCUMENT_JOB_RUNNER: "1", SCHEDULER_ENABLED: "false",
      MAIL_PROVIDER: "", MAIL_FROM: "", RESEND_API_KEY: "", SMTP_HOST: "",
    };
    colab.client(settings);
    for (const [key, value] of Object.entries(settings)) {
      const previous = process.env[key];
      t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
      process.env[key] = value;
    }

    const users = [], hashes = [];
    const refs = await fixtures.referenceIds();
    const doctor = await fixtures.createDoctor("workflow-demo", users, refs);
    const anotherDoctor = await fixtures.createDoctor("workflow-other", users, refs);
    const staff = await fixtures.createStaff("workflow-demo", users, refs);
    const anotherPatient = await fixtures.createPatient("workflow-other", users);
    const [assigned, unassigned, reception, outsider] = await Promise.all(
      [doctor, anotherDoctor, staff, anotherPatient].map(user => fixtures.mintSession(user.id, hashes)));
    const app = require("../server");
    const server = await new Promise(resolve => {
      const listener = app.listen(0, "127.0.0.1", () => resolve(listener));
    });
    t.after(() => new Promise(resolve => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}`;
    const wav = readFileSync(require.resolve("./fixtures/synthetic-speech.wav"));
    const actualFetch = global.fetch;
    const external = [];
    t.mock.method(global, "fetch", async (target, options) => {
      if (target.startsWith(base + "/")) return actualFetch(target, options);
      assert.equal(new URL(target).origin, remote);
      const path = new URL(target).pathname;
      external.push(path);
      assert.equal(options.redirect, "error");
      if (path === "/transcribe") {
        assert.equal(options.headers, undefined);
        assert.deepEqual([...options.body.keys()], ["file", "language"]);
        assert.equal(options.body.get("language"), "en");
        assert.ok(wav.equals(Buffer.from(await options.body.get("file").arrayBuffer())));
        return live ? actualFetch(target, options) : Response.json(notebook.speech());
      }
      assert.equal(path, "/generate-reports");
      assert.deepEqual(options.headers, { "content-type": "application/json" });
      assert.deepEqual(JSON.parse(options.body), { transcript: colab.DEMO_TEXTS[1] });
      return live ? actualFetch(target, options) : Response.json(notebook.reports(colab.DEMO_TEXTS[1]));
    });
    const runWorker = () => worker.runOnce(worker.config({
      ...process.env, AGENT_API_URL: base + "/api/internal/agents/reports",
    }));
    async function request(path, status, session, body, method = body === undefined ? "GET" : "POST") {
      const response = await fixtures.api(base, "/api/" + path, { session, body, method });
      assert.equal(response.status, status, `${method} ${path} (code ${response.body?.code || "none"})`);
      return response.body;
    }

    const email = `workflow.${randomUUID()}@medora.example`;
    const credentials = { email, password: fixtures.PASSWORD };
    const registration = await request("auth/register", 201, undefined,
      { ...credentials, full_name: "Synthetic Workflow Patient", roles: ["doctor"] });
    assert.equal(registration.verificationRequired, true);
    assert.equal(registration.verificationSent, false);
    await request("auth/login", 403, undefined, credentials);
    const token = new URL(registration.previewUrl).searchParams.get("token");
    await request("auth/verify-email", 200, undefined, { token });
    await request("auth/verify-email", 400, undefined, { token });
    const login = await fetch(base + "/api/auth/login", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(credentials),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
    const csrf = cookie.match(/(?:^|; )medora_csrf=([^;]+)/)[1];
    const patient = { cookie, csrf };
    const { profile } = await request("patient/profile", 200, patient, {
      date_of_birth: "1990-05-05", gender: "female", phone: "+20 100 000 0000",
    }, "PATCH");
    assert.equal(profile.completed, true);
    await request("doctor/dashboard", 403, patient);

    const date = localDateIn(refs.timezone, new Date(Date.now() + 5 * 86400000));
    await request("doctor/availability", 201, assigned, {
      clinic_location_id: refs.locationId, weekday: new Date(date + "T12:00:00Z").getUTCDay(),
      start_time: "08:00", end_time: "12:00", slot_minutes: 30, consultation_type: "both",
    });
    const [year, month, day] = date.split("-").map(Number);
    const start = zonedTimeToUtc(year, month, day, 8, 0, refs.timezone);
    const lookup = `patient/availability/slots?doctor_id=${doctor.id}&date=${date}&consultation_type=in_person`;
    assert.equal((await request(lookup, 200, patient)).slots.find(slot => slot.startsAt === start.toISOString()).available, true);
    const booking = { doctor_id: doctor.id, consultation_type: "in_person", reason: "Synthetic demonstration",
      requested_start_at: start.toISOString(), requested_end_at: new Date(start.getTime() + 1800000).toISOString() };
    const { appointment } = await request("patient/appointments", 201, patient, booking);
    await request("patient/appointments", 409, patient, booking);
    assert.equal((await request(lookup, 200, patient)).slots.find(slot => slot.startsAt === start.toISOString()).available, false);
    const staffAppointment = `staff/appointments/${appointment.id}`;
    for (const action of ["confirm", "check-in", "wait"]) {
      await request(`${staffAppointment}/${action}`, 200, reception, {});
    }
    await request(`doctor/appointments/${appointment.id}/start`, 200, assigned, {});
    const { rows: [visit] } = await pool.query(
      "SELECT id, status FROM consultations WHERE appointment_id=$1", [appointment.id]);
    assert.equal(visit.status, "in_progress");
    const path = `doctor/consultations/${visit.id}`;
    await request(path + "/workflow", 403, unassigned);
    const grant = type => request(path + "/consents", 201, assigned,
      { consent_type: type, status: "granted", method: "written" });
    const recording = { storage_provider: "synthetic_memory", mime_type: "audio/wav" };
    await request(path + "/recordings", 403, assigned, recording);
    await grant("audio_recording");
    const created = await request(path + "/recordings", 201, assigned, recording);
    const audioPath = `${path}/recordings/${created.recording.id}`;
    const upload = await fetch(`${base}/api/${audioPath}/audio`, {
      method: "PUT", body: wav,
      headers: { "content-type": "audio/wav", cookie: assigned.cookie, "x-csrf-token": assigned.csrf },
    });
    assert.equal(upload.status, 200);
    await upload.json();
    await request(audioPath + "/transcribe", 403, assigned, {});
    assert.deepEqual(external, []);
    await grant("transcription");
    const speech = await request(audioPath + "/transcribe", 201, assigned, {});
    const workspace = await request(path + "/workflow", 200, assigned);
    assert.equal(workspace.consultation.recordings[0].transcription.status, "succeeded");
    assert.equal(workspace.consultation.recordings[0].transferStatus, "deleted");
    await grant("ai_assisted_documentation");
    const corrected = await request(`doctor/transcripts/${speech.transcriptId}/versions`, 201, assigned,
      { content: colab.DEMO_TEXTS[1] });
    assert.equal(await runWorker(), "idle");
    assert.deepEqual(external, ["/transcribe"]);
    const source = corrected.version.id;
    await request(`doctor/transcript-versions/${source}/review`, 200, assigned, { decision: "approved" });
    assert.equal(await runWorker(), "succeeded");
    assert.equal(await runWorker(), "idle");
    assert.deepEqual(external, ["/transcribe", "/generate-reports"]);

    const { rows: drafts } = await pool.query(
      `SELECT mr.report_type, mr.id AS report_id, rv.id, rv.content_schema_version, rv.review_decision,
              rv.generated_by_execution_id, rv.content_hash
         FROM medical_reports mr JOIN report_versions rv ON rv.report_id=mr.id
        WHERE mr.consultation_id=$1 AND rv.source_transcript_version_id=$2 ORDER BY mr.report_type`,
      [visit.id, source]);
    assert.deepEqual(drafts.map(row => [row.report_type, row.content_schema_version]), [
      ["report_1_patient_summary", "v2"], ["report_2_structured_profile", "v1"],
    ]);
    assert.ok(drafts.every(row => row.content_hash && row.generated_by_execution_id && !row.review_decision));
    assert.equal(drafts[0].generated_by_execution_id, drafts[1].generated_by_execution_id);
    const [summary, profileDraft] = drafts;
    const doctorReport = `doctor/reports/${summary.report_id}`;
    const patientReport = `patient/reports/${summary.report_id}`;
    const publish = { version_id: summary.id };
    assert.equal((await request(doctorReport + "/publish", 409, assigned, publish)).code, "report_not_approved");
    await request(`doctor/report-versions/${summary.id}/review`, 200, assigned, { decision: "approved" });
    await request(patientReport, 404, patient);
    await request(doctorReport + "/publish", 200, assigned, publish);
    await request(doctorReport + "/publish", 409, assigned, publish);
    await request(path + "/complete", 200, assigned, {});
    const { rows: [complete] } = await pool.query(
      "SELECT a.status AS appointment, c.status AS visit FROM appointments a JOIN consultations c ON c.appointment_id=a.id WHERE c.id=$1",
      [visit.id]);
    assert.deepEqual(complete, { appointment: "completed", visit: "completed" });

    const detail = await fetch(`${base}/api/${patientReport}`, { headers: { cookie } });
    assert.equal(detail.status, 200);
    assert.equal(detail.headers.get("cache-control"), "private, no-store");
    const { report } = await detail.json();
    assert.equal(report.publishedVersionId, summary.id);
    assert.ok(report.sections.length > 0);
    assert.equal((await request("patient/reports", 200, patient)).reports[0].publishedVersionId, summary.id);
    assert.equal((await request(`patient/medical-records/visit/${visit.id}`, 200, patient)).record.reportId, summary.report_id);
    await request(patientReport, 404, outsider);
    await request(`patient/reports/${profileDraft.report_id}`, 404, patient);
    const alerts = (await request("notifications", 200, patient)).notifications.filter(n => n.category === "report_ready");
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0].title, "A new report is available");
    await request(doctorReport + "/withdraw", 200, assigned, { reason: "Synthetic release withdrawal" });
    await request(patientReport, 404, patient);
    assert.equal((await request("patient/reports", 200, patient)).reports.length, 0);
    assert.equal((await request(`patient/medical-records/visit/${visit.id}`, 200, patient)).record.reportId, undefined);
    assert.equal((await request("notifications", 200, patient)).notifications.some(n => n.category === "report_ready"), false);
    const { rows: history } = await pool.query(
      `SELECT event_type, metadata->>'published_version_id' AS version_id FROM audit_logs
        WHERE entity_id=$1 AND event_type IN ('report.published','report.withdrawn') ORDER BY occurred_at, id`,
      [summary.report_id]);
    assert.deepEqual(history, ["report.published", "report.withdrawn"].map(event_type => ({ event_type, version_id: summary.id })));
    assert.equal((await pool.query("SELECT review_decision FROM report_versions WHERE id=$1", [summary.id])).rows[0].review_decision,
      "approved");
    await request("auth/logout", 200, patient, {});
    await request("patient/profile", 401, patient);
    t.diagnostic(live ? "Colab Whisper and Agent 1 used the live tunnel." : "Colab I/O used the deterministic contract fixture.");
  });
