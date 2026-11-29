/**
 * Phase 10 integration suite — admin dashboard, AI monitoring and departments.
 * Strictly operational: every assertion guards against clinical data leakage.
 * Requires a disposable DB with one Admin account already provisioned.
 */
const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const pool = require("../config/db");
const fixtures = require("./helpers/fixtures");

const { DB_ENABLED } = fixtures;

describe("Admin extensions (DB)", { skip: !DB_ENABLED }, () => {
  let server;
  let baseUrl;
  const sessionHashes = [];
  const createdDepartmentIds = [];
  const userIds = [];
  let adminSession;
  let adminId;

  before(async () => {
    adminId = await fixtures.findAdmin();
    assert.ok(adminId, "An Admin account is required. Run `npm run bootstrap:admin` against the disposable test database.");
    adminSession = await fixtures.mintSession(adminId, sessionHashes);
    const started = await fixtures.startServer();
    server = started.server;
    baseUrl = started.baseUrl;
  });

  after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    // Agent executions restrict-delete their consultation, so they must go
    // before fixtures.cleanup removes the clinical rows.
    if (userIds.length > 0) {
      await pool.query(
        `DELETE FROM agent_executions
          WHERE consultation_id IN (
            SELECT id FROM consultations
             WHERE patient_user_id = ANY($1::uuid[]) OR doctor_user_id = ANY($1::uuid[])
          )`,
        [userIds]
      );
    }
    // Fixture doctors are removed before the departments they were assigned
    // to, because the delete guard refuses a department that still has one.
    if (userIds.length > 0) await fixtures.cleanup(userIds, []);
    if (createdDepartmentIds.length > 0) {
      await pool.query(
        `UPDATE doctor_profiles SET department_id = NULL
          WHERE department_id = ANY($1::uuid[])`,
        [createdDepartmentIds]
      );
      await pool.query(
        `DELETE FROM departments
          WHERE id = ANY($1::uuid[]) AND kind = 'support' AND specialty_id IS NULL`,
        [createdDepartmentIds]
      );
    }
    if (sessionHashes.length > 0) {
      await pool.query(`DELETE FROM sessions WHERE token_hash = ANY($1::text[])`, [sessionHashes]);
    }
  });

  it("GET /api/admin/dashboard matches the A.6 shape and contains no clinical data", async () => {
    const response = await fixtures.api(baseUrl, "/api/admin/dashboard", { session: adminSession });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const body = response.body;
    for (const key of ["kpis", "trendDays", "trendSeries", "departments", "notifications", "quickActions", "systemHealth", "recentAppointments", "recentUsers", "adminUser", "today"]) {
      assert.ok(key in body, `missing ${key}`);
    }
    const serialized = JSON.stringify(body);
    for (const forbidden of ["content", "patient_user_id", "transcript", "diagnosis", "internal_notes"]) {
      assert.equal(serialized.includes(forbidden), false, `leaked ${forbidden}`);
    }
    assert.equal(body.trendDays.length, 7);
    assert.equal(body.trendSeries.length, 3);
    for (const series of body.trendSeries) {
      assert.equal(series.data.length, 7, `${series.key} must cover seven complete days`);
    }
    assert.equal(body.kpis.length, 5);
    for (const kpi of body.kpis) {
      assert.equal(typeof kpi.value, "string");
      if (kpi.change) {
        assert.equal(typeof kpi.change.value, "string");
        assert.ok(["up", "down"].includes(kpi.change.direction));
        assert.equal(typeof kpi.change.label, "string");
      }
    }
    assert.equal(body.systemHealth.length, 4);
    for (const item of body.systemHealth) {
      assert.equal(typeof item.value, "string", `${item.key} must be a measured value`);
      assert.ok(Array.isArray(item.trend));
    }

    // Display labels are printed verbatim by the existing panels, so they must
    // be render-ready while the ISO value stays available for machines.
    for (const user of body.recentUsers) {
      assert.match(user.created, /^[A-Z][a-z]{2} \d{1,2}, \d{4}$/, `bad date label: ${user.created}`);
      assert.match(user.createdAt, /^\d{4}-\d{2}-\d{2}$/, `bad ISO date: ${user.createdAt}`);
    }
    for (const appointment of body.recentAppointments) {
      assert.match(appointment.time, /^\d{2}:\d{2} (AM|PM)$/, `bad time label: ${appointment.time}`);
      assert.ok(
        appointment.startsAt === null || !Number.isNaN(Date.parse(appointment.startsAt)),
        `bad ISO timestamp: ${appointment.startsAt}`
      );
    }
    for (const note of body.notifications) {
      assert.match(
        note.time,
        /^(Today|Yesterday|[A-Z][a-z]{2} \d{1,2}), \d{2}:\d{2} (AM|PM)$/,
        `bad notification label: ${note.time}`
      );
      assert.ok(
        note.occurredAt === null || !Number.isNaN(Date.parse(note.occurredAt)),
        `bad ISO timestamp: ${note.occurredAt}`
      );
    }
  });

  it("AI monitoring endpoints return sanitized, allowlisted payloads", async () => {
    const paths = [
      "/api/admin/ai/reports?range=7d",
      "/api/admin/ai/summary?range=30d",
      "/api/admin/ai/daily-series?range=7d",
      "/api/admin/ai/doctors/ranking?range=90d",
      "/api/admin/ai/health",
      "/api/admin/ai/activities",
    ];
    for (const path of paths) {
      const response = await fixtures.api(baseUrl, path, { session: adminSession });
      assert.equal(response.status, 200, `${path}: ${JSON.stringify(response.body)}`);
      assert.equal(response.body.success, true);
      const serialized = JSON.stringify(response.body);
      for (const forbidden of ["content", "patient_user_id", "patientName", "transcript", "CLINICAL"]) {
        assert.equal(serialized.includes(forbidden), false, `${path} leaked ${forbidden}`);
      }
    }
  });

  it("activity feed never surfaces events whose subject no longer exists", async () => {
    // audit_logs is append-only and outlives the rows it describes, so a job
    // deleted after its audit event was written must not keep appearing as
    // current activity on the monitoring page.
    const response = await fixtures.api(baseUrl, "/api/admin/ai/activities?limit=100", {
      session: adminSession,
    });
    assert.equal(response.status, 200, JSON.stringify(response.body));

    const ids = response.body.activities.map((activity) => activity.id);
    if (ids.length === 0) return;

    const { rows } = await pool.query(
      `SELECT count(*)::int AS n
         FROM audit_logs a
        WHERE a.id = ANY($1::uuid[])
          AND (
            (a.entity_type = 'agent_execution'    AND NOT EXISTS (SELECT 1 FROM agent_executions x WHERE x.id = a.entity_id))
         OR (a.entity_type = 'medical_report'     AND NOT EXISTS (SELECT 1 FROM medical_reports x WHERE x.id = a.entity_id))
         OR (a.entity_type = 'report_version'     AND NOT EXISTS (SELECT 1 FROM report_versions x WHERE x.id = a.entity_id))
         OR (a.entity_type = 'transcript_version' AND NOT EXISTS (SELECT 1 FROM transcript_versions x WHERE x.id = a.entity_id))
          )`,
      [ids]
    );
    assert.equal(rows[0].n, 0, "the feed returned activity for a job that no longer exists");
  });

  it("GET /api/admin/ai/reports/:id/events is empty for unknown and malformed ids", async () => {
    for (const id of ["00000000-0000-4000-8000-000000000000", "not-a-uuid"]) {
      const response = await fixtures.api(baseUrl, `/api/admin/ai/reports/${id}/events`, { session: adminSession });
      assert.equal(response.status, 200, `${id}: ${JSON.stringify(response.body)}`);
      assert.deepEqual(response.body.events, []);
    }
  });

  it("department cards expose persisted fields and honest empties", async () => {
    const response = await fixtures.api(baseUrl, "/api/admin/departments", { session: adminSession });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.ok(Array.isArray(response.body.departments));
    for (const department of response.body.departments) {
      assert.equal(typeof department.description, "string");
      assert.equal(typeof department.icon, "string");
      assert.equal(typeof department.displayOrder, "number");
      assert.ok(Array.isArray(department.services));
      assert.ok(Array.isArray(department.assignedDoctorIds));
      assert.ok("stats" in department);
      assert.ok(Array.isArray(department.recentActivity));
      // No editor or source of truth exists for these two fields yet.
      assert.equal(department.headOfDepartment, undefined);
      assert.equal(department.location, "");
    }
  });

  it("an admin can create and edit a support department with services", async () => {
    const suffix = `${Date.now()}`;
    const created = await fixtures.api(baseUrl, "/api/admin/departments", {
      method: "POST",
      session: adminSession,
      body: {
        name: `Fixture Support ${suffix}`,
        slug: `fixture-support-${suffix}`,
        description: "Short operational description.",
        icon: "heart",
        display_order: 7,
        services: ["Consultation", "Follow-up"],
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const department = created.body.department;
    createdDepartmentIds.push(department.id);
    assert.equal(department.status, "active");
    assert.equal(department.description, "Short operational description.");
    assert.equal(department.icon, "heart");
    assert.equal(department.displayOrder, 7);
    assert.deepEqual(department.services, ["Consultation", "Follow-up"]);

    const list = await fixtures.api(baseUrl, "/api/admin/departments", { session: adminSession });
    const listed = list.body.departments.find((row) => row.id === department.id);
    assert.ok(listed, "created department must appear in the list");
    assert.deepEqual(listed.services, ["Consultation", "Follow-up"]);

    const updated = await fixtures.api(baseUrl, `/api/admin/departments/${department.id}`, {
      method: "PATCH",
      session: adminSession,
      body: {
        description: "Updated description.",
        icon: "brain",
        display_order: 9,
        services: ["Consultation", "ECG"],
      },
    });
    assert.equal(updated.status, 200, JSON.stringify(updated.body));
    assert.equal(updated.body.department.description, "Updated description.");
    assert.equal(updated.body.department.icon, "brain");
    assert.equal(updated.body.department.displayOrder, 9);
    assert.deepEqual(updated.body.department.services, ["Consultation", "ECG"]);

    const retired = await fixtures.api(baseUrl, `/api/admin/departments/${department.id}`, {
      method: "PATCH",
      session: adminSession,
      body: { status: "inactive" },
    });
    assert.equal(retired.status, 200);
    assert.equal(retired.body.department.status, "inactive");

    const replaced = await fixtures.api(baseUrl, `/api/admin/departments/${department.id}/services`, {
      method: "PUT",
      session: adminSession,
      body: { services: ["X-Ray", "Consultation"] },
    });
    assert.equal(replaced.status, 200, JSON.stringify(replaced.body));
    assert.deepEqual(replaced.body.department.services, ["X-Ray", "Consultation"]);

    const cleared = await fixtures.api(baseUrl, `/api/admin/departments/${department.id}/services`, {
      method: "PUT",
      session: adminSession,
      body: { services: [] },
    });
    assert.equal(cleared.status, 200);
    assert.deepEqual(cleared.body.department.services, []);

    const duplicate = await fixtures.api(baseUrl, `/api/admin/departments/${department.id}/services`, {
      method: "PUT",
      session: adminSession,
      body: { services: ["Consultation", "consultation"] },
    });
    assert.equal(duplicate.status, 400);
    assert.equal(duplicate.body.code, "validation_error");
  });

  it("duplicate department names and slugs return a specific 409", async () => {
    const suffix = `${Date.now()}`;
    const first = await fixtures.api(baseUrl, "/api/admin/departments", {
      method: "POST",
      session: adminSession,
      body: { name: `Fixture Unique ${suffix}`, slug: `fixture-unique-${suffix}` },
    });
    assert.equal(first.status, 201, JSON.stringify(first.body));
    createdDepartmentIds.push(first.body.department.id);

    const sameName = await fixtures.api(baseUrl, "/api/admin/departments", {
      method: "POST",
      session: adminSession,
      body: { name: first.body.department.name, slug: `fixture-other-${suffix}` },
    });
    assert.equal(sameName.status, 409);
    assert.equal(sameName.body.code, "department_exists");

    const sameSlug = await fixtures.api(baseUrl, "/api/admin/departments", {
      method: "POST",
      session: adminSession,
      body: { name: `Fixture Other ${suffix}`, slug: first.body.department.slug },
    });
    assert.equal(sameSlug.status, 409);
    assert.equal(sameSlug.body.code, "department_exists");
  });

  it("an admin can assign and unassign a doctor without changing their specialty", async () => {
    const suffix = `${Date.now()}`;
    const created = await fixtures.api(baseUrl, "/api/admin/departments", {
      method: "POST",
      session: adminSession,
      body: { name: `Fixture Doctors ${suffix}`, slug: `fixture-doctors-${suffix}` },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const departmentId = created.body.department.id;
    createdDepartmentIds.push(departmentId);

    const references = await fixtures.referenceIds();
    const doctor = await fixtures.createDoctor("department-assign", userIds, references);
    const before = await pool.query(
      `SELECT specialty_id FROM doctor_profiles WHERE user_id = $1`,
      [doctor.id]
    );

    const assigned = await fixtures.api(baseUrl, `/api/admin/departments/${departmentId}/doctors`, {
      method: "PUT",
      session: adminSession,
      body: { doctorIds: [doctor.id] },
    });
    assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
    assert.equal(assigned.body.assigned, 1);
    assert.ok(assigned.body.department.assignedDoctorIds.includes(doctor.id));

    const linked = await pool.query(
      `SELECT specialty_id, department_id FROM doctor_profiles WHERE user_id = $1`,
      [doctor.id]
    );
    assert.equal(linked.rows[0].department_id, departmentId);
    assert.equal(linked.rows[0].specialty_id, before.rows[0].specialty_id);

    const removed = await fixtures.api(baseUrl, `/api/admin/departments/${departmentId}/doctors`, {
      method: "PUT",
      session: adminSession,
      body: { removeDoctorIds: [doctor.id] },
    });
    assert.equal(removed.status, 200, JSON.stringify(removed.body));
    assert.equal(removed.body.removed, 1);
    assert.equal(removed.body.department.assignedDoctorIds.includes(doctor.id), false);

    const cleared = await pool.query(
      `SELECT department_id FROM doctor_profiles WHERE user_id = $1`,
      [doctor.id]
    );
    assert.equal(cleared.rows[0].department_id, null);
  });

  it("department attribution follows the doctor's assigned department", async () => {
    const suffix = `${Date.now()}`;
    const departmentName = `Fixture Attribution ${suffix}`;
    const created = await fixtures.api(baseUrl, "/api/admin/departments", {
      method: "POST",
      session: adminSession,
      body: { name: departmentName, slug: `fixture-attribution-${suffix}` },
    });
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const departmentId = created.body.department.id;
    createdDepartmentIds.push(departmentId);

    const references = await fixtures.referenceIds();
    const doctor = await fixtures.createDoctor("attribution", userIds, references);
    const patient = await fixtures.createPatient("attribution", userIds);

    const assigned = await fixtures.api(baseUrl, `/api/admin/departments/${departmentId}/doctors`, {
      method: "PUT",
      session: adminSession,
      body: { doctorIds: [doctor.id] },
    });
    assert.equal(assigned.status, 200, JSON.stringify(assigned.body));

    // One appointment today plus the AI execution that belongs to it.
    const start = new Date();
    start.setUTCHours(10, 0, 0, 0);
    const end = new Date(start.getTime() + 30 * 60000);

    const appointment = await pool.query(
      `INSERT INTO appointments
         (patient_user_id, doctor_user_id, specialty_id, consultation_type, status,
          scheduled_start_at, scheduled_end_at, confirmed_at, booked_by_user_id)
       VALUES ($1, $2, $3, 'in_person', 'confirmed', $4, $5, now(), $6)
       RETURNING id`,
      [patient.id, doctor.id, references.specialtyId, start, end, adminId]
    );
    const consultation = await pool.query(
      `INSERT INTO consultations (appointment_id, patient_user_id, doctor_user_id, status)
       VALUES ($1, $2, $3, 'scheduled') RETURNING id`,
      [appointment.rows[0].id, patient.id, doctor.id]
    );
    const execution = await pool.query(
      `INSERT INTO agent_executions
         (agent_code, status, patient_user_id, consultation_id, idempotency_key,
          started_at, completed_at)
       VALUES ('speech_to_text', 'succeeded', $1, $2, $3, now() - interval '10 seconds', now())
       RETURNING id`,
      [patient.id, consultation.rows[0].id, `fixture-attribution-${suffix}`]
    );

    try {
      // The AI report row must name the assigned department, not the specialty.
      const reports = await fixtures.api(baseUrl, "/api/admin/ai/reports?range=7d", {
        session: adminSession,
      });
      assert.equal(reports.status, 200, JSON.stringify(reports.body));
      const report = reports.body.reports.find((row) => row.id === execution.rows[0].id);
      assert.ok(report, "the execution must appear in the 7-day report window");
      assert.equal(report.department, departmentName);

      // The overview donut counts the same appointment under that department.
      const dashboard = await fixtures.api(baseUrl, "/api/admin/dashboard", {
        session: adminSession,
      });
      assert.equal(dashboard.status, 200, JSON.stringify(dashboard.body));
      const slice = dashboard.body.departments.find((row) => row.label === departmentName);
      assert.ok(slice, `donut must include ${departmentName}; got ${JSON.stringify(dashboard.body.departments)}`);
      assert.ok(slice.percent > 0);
    } finally {
      await pool.query(`DELETE FROM agent_executions WHERE id = $1`, [execution.rows[0].id]);
      await pool.query(`DELETE FROM consultations WHERE id = $1`, [consultation.rows[0].id]);
      await pool.query(`DELETE FROM appointments WHERE id = $1`, [appointment.rows[0].id]);
    }
  });

  it("admin extensions are 403 for non-admin roles", async () => {
    // Mint a patient session to prove the matrix, without requiring a second admin.
    const patient = await fixtures.createPatient("admin-deny", userIds);
    const patientSession = await fixtures.mintSession(patient.id, sessionHashes);
    const response = await fixtures.api(baseUrl, "/api/admin/dashboard", { session: patientSession });
    assert.equal(response.status, 403);
    await fixtures.cleanup([patient.id], []);
  });
});
