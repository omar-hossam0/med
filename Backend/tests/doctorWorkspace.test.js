/**
 * Doctor workspace integration suite — overview, patient directory, RAG.
 *
 * Scope: the two aggregate endpoints added for the doctor portal and the
 * patient-scoped RAG conversation model. Every assertion is about the doctor's
 * own data: no cross-doctor reads, no clinical payload beyond what the page
 * renders.
 *
 * Requires a disposable DB (MEDORA_RUN_DB_TESTS=1 + MEDORA_TEST_DB_NAME).
 */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const pool = require("../config/db");
const fixtures = require("./helpers/fixtures");
const { localDateIn, zonedTimeToUtc } = require("../utils/dbHelpers");

const { DB_ENABLED } = fixtures;

describe("Doctor workspace (DB)", { skip: !DB_ENABLED }, () => {
  let server;
  let baseUrl;
  const sessionHashes = [];
  const userIds = [];

  let references;
  let doctor;
  let otherDoctor;
  let patient;
  let otherPatient;
  let doctorSession;
  let otherDoctorSession;
  let appointmentId;
  let consultationId;

  before(async () => {
    references = await fixtures.referenceIds();
    assert.ok(references.specialtyId, "a specialty is required for fixtures");

    const started = await fixtures.startServer();
    server = started.server;
    baseUrl = started.baseUrl;

    doctor = await fixtures.createDoctor("workspace", userIds, references);
    otherDoctor = await fixtures.createDoctor("workspace-other", userIds, references);
    patient = await fixtures.createPatient("workspace", userIds);
    otherPatient = await fixtures.createPatient("workspace-other", userIds);

    doctorSession = await fixtures.mintSession(doctor.id, sessionHashes);
    otherDoctorSession = await fixtures.mintSession(otherDoctor.id, sessionHashes);

    // One visit today, in the doctor's clinic timezone.
    const today = localDateIn(references.timezone);
    const [year, month, day] = today.split("-").map(Number);
    const start = zonedTimeToUtc(year, month, day, 10, 0, references.timezone);
    const end = new Date(start.getTime() + 30 * 60000);

    const appointment = await pool.query(
      `INSERT INTO appointments
         (patient_user_id, doctor_user_id, specialty_id, consultation_type, status,
          scheduled_start_at, scheduled_end_at, confirmed_at, booked_by_user_id, reason)
       VALUES ($1, $2, $3, 'in_person', 'checked_in', $4, $5, now(), $6, 'Fixture review')
       RETURNING id`,
      [patient.id, doctor.id, references.specialtyId, start, end, doctor.id]
    );
    appointmentId = appointment.rows[0].id;

    const consultation = await pool.query(
      `INSERT INTO consultations (appointment_id, patient_user_id, doctor_user_id, status)
       VALUES ($1, $2, $3, 'in_progress') RETURNING id`,
      [appointmentId, patient.id, doctor.id]
    );
    consultationId = consultation.rows[0].id;

    await pool.query(
      `INSERT INTO medical_reports
         (consultation_id, patient_user_id, doctor_user_id, report_type)
       VALUES ($1, $2, $3, 'report_1_patient_summary')`,
      [consultationId, patient.id, doctor.id]
    );

    await pool.query(
      `INSERT INTO medical_conditions (patient_user_id, condition_name, clinical_status, recorded_at)
       VALUES ($1, 'Fixture Hypertension', 'active', now())`,
      [patient.id]
    );

    // A second doctor's visit, used to prove the aggregates are scoped.
    await pool.query(
      `INSERT INTO appointments
         (patient_user_id, doctor_user_id, specialty_id, consultation_type, status,
          scheduled_start_at, scheduled_end_at, confirmed_at, booked_by_user_id, reason)
       VALUES ($1, $2, $3, 'in_person', 'confirmed', $4, $5, now(), $6, 'Other doctor visit')`,
      [otherPatient.id, otherDoctor.id, references.specialtyId, start, end, otherDoctor.id]
    );
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    // RAG rows restrict-delete their author, so remove them before cleanup.
    if (userIds.length > 0) {
      await pool.query(
        `DELETE FROM rag_citations
          WHERE rag_query_id IN (SELECT id FROM rag_queries WHERE asked_by_user_id = ANY($1::uuid[]))`,
        [userIds]
      );
      await pool.query(`DELETE FROM rag_queries WHERE asked_by_user_id = ANY($1::uuid[])`, [userIds]);
    }
    await fixtures.cleanup(userIds, sessionHashes);
  });

  it("GET /api/doctor/locations returns only active clinic locations", async () => {
    const response = await fixtures.api(baseUrl, "/api/doctor/locations", {
      session: doctorSession,
    });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.success, true);
    assert.ok(Array.isArray(response.body.locations));

    for (const location of response.body.locations) {
      assert.ok(location.id, "location id");
      assert.ok(location.name, "location name");
      assert.ok(location.city, "location city");
      assert.ok(location.timezone, "location timezone");
    }

    const active = await pool.query(
      `SELECT id FROM clinic_locations WHERE is_active ORDER BY id`
    );
    assert.deepEqual(
      response.body.locations.map((location) => location.id).sort(),
      active.rows.map((row) => row.id).sort(),
      "only active locations are returned"
    );
  });

  it("GET /api/doctor/locations rejects unauthenticated requests", async () => {
    const response = await fixtures.api(baseUrl, "/api/doctor/locations");
    assert.equal(response.status, 401);
  });

  it("GET /api/doctor/dashboard returns the doctor's own day", async () => {
    const response = await fixtures.api(baseUrl, "/api/doctor/dashboard", {
      session: doctorSession,
    });
    assert.equal(response.status, 200, JSON.stringify(response.body));

    const body = response.body;
    for (const key of ["doctor", "today", "counts", "todayAppointments", "statusSplit", "pendingTasks", "nextAppointment", "recentPatients"]) {
      assert.ok(key in body, `missing ${key}`);
    }

    assert.equal(body.doctor.id, doctor.id);
    assert.equal(body.doctor.fullName, "Fixture workspace Doctor");
    assert.match(body.today, /^\d{4}-\d{2}-\d{2}$/);

    assert.ok(body.counts.todaysAppointments >= 1, "today's visit must be counted");
    assert.ok(body.counts.waitingPatients >= 1, "a checked-in patient must be waiting");
    assert.ok(body.counts.pendingReports >= 1, "the draft report must be pending");
    assert.equal(Number.isInteger(body.counts.followUps), true);

    const visit = body.todayAppointments.find((row) => row.id === appointmentId);
    assert.ok(visit, "today's appointment must be in the schedule");
    assert.equal(visit.patientId, patient.id);
    assert.equal(visit.patientName, "Fixture workspace Patient");
    assert.match(visit.patientReference, /^PT-[0-9A-F]{6}$/);
    assert.equal(visit.status, "Waiting");
    assert.equal(visit.time, "10:00");
    assert.equal(visit.durationMinutes, 30);
    assert.ok(visit.consultationId, "the visit must expose its consultation");

    const split = body.statusSplit.find((row) => row.status === "Waiting");
    assert.ok(split && split.count >= 1);

    assert.equal(body.pendingTasks.length, 3);
    for (const task of body.pendingTasks) {
      assert.equal(typeof task.count, "number");
      assert.ok(["amber", "mint", "blue"].includes(task.tone));
    }

    // The other doctor's patient must never appear on this dashboard.
    const names = body.todayAppointments.map((row) => row.patientName);
    assert.equal(names.includes("Fixture workspace-other Patient"), false);
  });

  it("GET /api/doctor/dashboard is scoped to the doctor role", async () => {
    const anonymous = await fixtures.api(baseUrl, "/api/doctor/dashboard");
    assert.equal(anonymous.status, 401);

    const asPatient = await fixtures.mintSession(patient.id, sessionHashes);
    const denied = await fixtures.api(baseUrl, "/api/doctor/dashboard", { session: asPatient });
    assert.equal(denied.status, 403);
  });

  it("GET /api/doctor/patients lists only patients this doctor has seen", async () => {
    const response = await fixtures.api(baseUrl, "/api/doctor/patients", {
      session: doctorSession,
    });
    assert.equal(response.status, 200, JSON.stringify(response.body));

    const body = response.body;
    const ids = body.patients.map((row) => row.id);
    assert.ok(ids.includes(patient.id), "the treated patient must be listed");
    assert.equal(ids.includes(otherPatient.id), false, "another doctor's patient must not be listed");

    const row = body.patients.find((entry) => entry.id === patient.id);
    assert.match(row.reference, /^PT-[0-9A-F]{6}$/);
    assert.equal(row.name, "Fixture workspace Patient");
    assert.equal(row.primaryCondition, "Fixture Hypertension");
    assert.equal(row.conditionGroup, "Hypertension");
    assert.ok("lastDepartment" in row, "the directory must expose the last department for the AI picker");
    assert.ok(row.lastDepartment === null || typeof row.lastDepartment === "string");
    assert.ok(row.lastVisit, "the visit date must be present");
    assert.ok(row.visits >= 1);

    assert.ok(body.stats.total >= 1);
    assert.equal(Number.isInteger(body.stats.seenThisWeek), true);
    assert.equal(Number.isInteger(body.stats.followUps), true);
    assert.equal(Number.isInteger(body.stats.newPatients), true);
    assert.ok(body.filters.conditions.includes("Hypertension"));
    assert.equal(body.pagination.total, body.stats.total);
  });

  it("GET /api/doctor/patients searches by name and paginates", async () => {
    const found = await fixtures.api(baseUrl, "/api/doctor/patients?q=workspace%20Patient", {
      session: doctorSession,
    });
    assert.equal(found.status, 200, JSON.stringify(found.body));
    assert.ok(found.body.patients.some((row) => row.id === patient.id));

    const none = await fixtures.api(baseUrl, "/api/doctor/patients?q=zzzznotfound", {
      session: doctorSession,
    });
    assert.equal(none.status, 200);
    assert.equal(none.body.patients.length, 0);
    assert.equal(none.body.pagination.total, found.body.pagination.total, "stats describe the panel, not the filter");

    const paged = await fixtures.api(baseUrl, "/api/doctor/patients?limit=1", {
      session: doctorSession,
    });
    assert.equal(paged.status, 200);
    assert.ok(paged.body.patients.length <= 1);
    assert.equal(paged.body.pagination.limit, 1);
  });

  it("finds a consultation by appointment id for the consultation page", async () => {
    const response = await fixtures.api(
      baseUrl,
      `/api/doctor/consultations?appointment_id=${appointmentId}`,
      { session: doctorSession }
    );
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.equal(response.body.consultations.length, 1);
    assert.equal(response.body.consultations[0].id, consultationId);
    assert.equal(response.body.consultations[0].appointmentId, appointmentId);
  });

  it("GET /api/doctor/consultations/:id/workflow returns one snapshot with honest gates", async () => {
    const response = await fixtures.api(
      baseUrl,
      `/api/doctor/consultations/${consultationId}/workflow`,
      { session: doctorSession }
    );
    assert.equal(response.status, 200, JSON.stringify(response.body));

    const body = response.body;
    assert.equal(body.consultation.id, consultationId);
    assert.equal(body.consultation.patientUserId, patient.id);
    assert.equal(body.consultation.status, "in_progress");
    assert.deepEqual(body.consultation.consents, []);
    assert.deepEqual(body.consultation.recordings, []);
    assert.equal(body.transcript, null);
    assert.equal(body.reports.length, 1);
    assert.equal(body.reports[0].reportType, "report_1_patient_summary");
    assert.deepEqual(body.reports[0].versions, []);
    assert.deepEqual(body.proposals, []);
    assert.deepEqual(body.followUps, []);

    // No provider is configured: the API must say so rather than imply a run.
    assert.equal(body.gates.canGenerateReports, false);
    assert.equal(body.gates.canRecordAudio, false);
    assert.equal(body.gates.canAuthorTranscript, false);
    assert.equal(body.gates.canReviewTranscript, false);
    assert.equal(body.gates.canReviewReports, false);
    assert.equal(body.gates.canPublishReport1, false);
    assert.equal(body.gates.canReviewProposals, false);
    assert.equal(body.gates.canAcceptFollowUp, false);
  });

  it("the workflow snapshot is refused to a doctor without access", async () => {
    const denied = await fixtures.api(
      baseUrl,
      `/api/doctor/consultations/${consultationId}/workflow`,
      { session: otherDoctorSession }
    );
    assert.equal(denied.status, 403);
    assert.equal(denied.body.code, "clinical_access_denied");
  });

  it("recording consent unlocks recording and authoring, never generation", async () => {
    const consent = await fixtures.api(
      baseUrl,
      `/api/doctor/consultations/${consultationId}/consents`,
      {
        method: "POST",
        session: doctorSession,
        body: { consent_type: "audio_recording", status: "granted", method: "in_person_verbal" },
      }
    );
    assert.equal(consent.status, 201, JSON.stringify(consent.body));

    const workflow = await fixtures.api(
      baseUrl,
      `/api/doctor/consultations/${consultationId}/workflow`,
      { session: doctorSession }
    );
    assert.equal(workflow.status, 200);
    assert.equal(workflow.body.consultation.consents.length, 1);
    assert.equal(workflow.body.gates.canRecordAudio, true);
    assert.equal(workflow.body.gates.canAuthorTranscript, true);
    assert.equal(workflow.body.gates.canGenerateReports, false);
  });

  it("a manual transcript can be authored and approved, and the gates follow", async () => {
    const created = await fixtures.api(baseUrl, "/api/doctor/transcripts", {
      method: "POST",
      session: doctorSession,
      body: {
        consultation_id: consultationId,
        content: "Doctor: How have you been?\nPatient: Better, but the evening readings are still high.",
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const versionId = created.body.version.id;

    const approved = await fixtures.api(
      baseUrl,
      `/api/doctor/transcript-versions/${versionId}/review`,
      { method: "POST", session: doctorSession, body: { decision: "approved" } }
    );
    assert.equal(approved.status, 200, JSON.stringify(approved.body));

    const workflow = await fixtures.api(
      baseUrl,
      `/api/doctor/consultations/${consultationId}/workflow`,
      { session: doctorSession }
    );
    assert.equal(workflow.status, 200);
    assert.equal(workflow.body.transcript.status, "approved");
    assert.equal(workflow.body.transcript.approvedVersionId, versionId);
    assert.equal(workflow.body.gates.canReviewTranscript, false);
    assert.equal(workflow.body.gates.canGenerateReports, false);
  });

  it("RAG answers a patient-scoped question from that patient's record", async () => {
    const response = await fixtures.api(baseUrl, "/api/reference/rag/query", {
      method: "POST",
      session: doctorSession,
      body: { question: "hypertension", patient_id: patient.id },
    });
    assert.equal(response.status, 201, JSON.stringify(response.body));

    const { query, citations } = response.body;
    assert.equal(query.patientId, patient.id);
    assert.ok(query.conversationId, "a patient question must open a conversation");
    assert.equal(query.answerStatus, "answered");
    assert.ok(citations.length >= 1);

    const recordCitation = citations.find((row) => row.source === "patient_record");
    assert.ok(recordCitation, "the answer must cite the patient record it used");
    assert.match(recordCitation.sourceLabel, /Patient record/);
    assert.equal(recordCitation.chunkId, null);

    const stored = await pool.query(
      `SELECT patient_user_id, conversation_id FROM rag_queries WHERE id = $1`,
      [query.id]
    );
    assert.equal(stored.rows[0].patient_user_id, patient.id);
    assert.equal(stored.rows[0].conversation_id, query.conversationId);
  });

  it("RAG refuses a patient the doctor has no care access to", async () => {
    const response = await fixtures.api(baseUrl, "/api/reference/rag/query", {
      method: "POST",
      session: otherDoctorSession,
      body: { question: "hypertension", patient_id: patient.id },
    });
    assert.equal(response.status, 403, JSON.stringify(response.body));
    assert.equal(response.body.code, "clinical_access_denied");
  });

  it("RAG rejects a conversation without a patient", async () => {
    const response = await fixtures.api(baseUrl, "/api/reference/rag/query", {
      method: "POST",
      session: doctorSession,
      body: {
        question: "hypertension",
        conversation_id: "00000000-0000-4000-8000-000000000000",
      },
    });
    assert.equal(response.status, 400, JSON.stringify(response.body));
    assert.equal(response.body.code, "validation_error");
  });

  it("conversations are listed per patient and replay their messages", async () => {
    const started = await fixtures.api(baseUrl, "/api/reference/rag/query", {
      method: "POST",
      session: doctorSession,
      body: { question: "hypertension follow up", patient_id: patient.id },
    });
    assert.equal(started.status, 201, JSON.stringify(started.body));
    const conversationId = started.body.query.conversationId;

    const list = await fixtures.api(
      baseUrl,
      `/api/reference/rag/conversations?patient_id=${patient.id}`,
      { session: doctorSession }
    );
    assert.equal(list.status, 200, JSON.stringify(list.body));
    const entry = list.body.conversations.find((row) => row.id === conversationId);
    assert.ok(entry, "the new thread must be listed");
    assert.equal(entry.patientId, patient.id);
    assert.ok(entry.messages >= 1);
    assert.ok(entry.title);

    const detail = await fixtures.api(
      baseUrl,
      `/api/reference/rag/conversations/${conversationId}`,
      { session: doctorSession }
    );
    assert.equal(detail.status, 200, JSON.stringify(detail.body));
    assert.equal(detail.body.conversation.id, conversationId);
    assert.ok(detail.body.conversation.messages.length >= 1);
    assert.ok(Array.isArray(detail.body.conversation.messages[0].citations));
  });

  it("a doctor cannot read another doctor's conversation", async () => {
    const started = await fixtures.api(baseUrl, "/api/reference/rag/query", {
      method: "POST",
      session: doctorSession,
      body: { question: "hypertension", patient_id: patient.id },
    });
    const conversationId = started.body.query.conversationId;

    const response = await fixtures.api(
      baseUrl,
      `/api/reference/rag/conversations/${conversationId}`,
      { session: otherDoctorSession }
    );
    assert.equal(response.status, 404, JSON.stringify(response.body));
  });
});
