/**
 * Admin departments (Phase 10, completed by migration 014).
 *
 * Persisted fields: name, slug, description, icon, display_order, is_active,
 * services and doctor membership. Department membership is organizational and
 * stored on doctor_profiles.department_id; it never rewrites the doctor's
 * clinical specialty.
 *
 * Deliberately absent: head of department, clinic location and photo storage.
 * No existing screen edits them and there is no reliable source of truth, so
 * the API returns honest empties instead of derived or invented values.
 */
const pool = require("../config/db");
const auditService = require("./auditService");
const { Validator } = require("../utils/validators");
const { httpError } = require("../utils/httpError");
const { assertUuid, iso, withTransaction } = require("../utils/dbHelpers");

const ACTIVITY = {
  "department.created": { action: "Department created", type: "created" },
  "department.updated": { action: "Department details updated", type: "updated" },
  "department.status_changed": { action: "Status changed", type: "status_changed" },
  "department.doctors_assigned": { action: "Doctors assigned", type: "doctor_assigned" },
  "department.doctors_removed": { action: "Doctors removed", type: "doctor_removed" },
  "department.services_updated": { action: "Services updated", type: "updated" },
};

function slugify(value) {
  return String(value)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
}

function iconValue(v, value) {
  const icon = v.text(value, "icon", { max: 50, label: "Icon" });
  if (icon && !/^[a-z][a-z0-9_]*$/.test(icon)) {
    v.fail("icon", "Icon must be a lowercase key (letters, digits, underscore).");
    return null;
  }
  return icon;
}

/**
 * Validate a service list and return names in display order. Duplicate names
 * are rejected case-insensitively so the API error is clearer than the unique
 * index violation.
 */
function serviceList(v, value, { required = false } = {}) {
  const raw = v.array(value, "services", { required, max: 50, label: "Services" });
  if (raw === null) return null;

  const seen = new Set();
  const services = [];
  raw.forEach((item, index) => {
    const name = v.text(item, `services[${index}]`, {
      required: true,
      max: 150,
      label: "Service name",
    });
    if (!name) return;

    const key = name.toLowerCase();
    if (seen.has(key)) {
      v.fail(`services[${index}]`, `Duplicate service "${name}".`);
      return;
    }
    seen.add(key);
    services.push(name);
  });
  return services;
}

async function replaceServices(client, departmentId, services) {
  // Soft-retire first: a service that is removed from the current list keeps
  // its row for history, while the unique index lets the same name be
  // reactivated later instead of creating a duplicate.
  await client.query(
    `UPDATE department_services
        SET is_active = FALSE
      WHERE department_id = $1 AND is_active`,
    [departmentId]
  );
  if (!services || services.length === 0) return;
  await client.query(
    `INSERT INTO department_services (department_id, name, display_order, is_active)
     SELECT $1, name, ordinality - 1, TRUE
       FROM unnest($2::text[]) WITH ORDINALITY AS input(name, ordinality)
     ON CONFLICT (department_id, lower(name)) DO UPDATE
       SET name = EXCLUDED.name,
           display_order = EXCLUDED.display_order,
           is_active = TRUE,
           updated_at = now()`,
    [departmentId, services]
  );
}

/**
 * Load every relation for a set of departments in four queries, then group in
 * memory. This replaces the previous per-department N+1 pattern.
 */
async function loadDepartmentRelations(executor, ids) {
  const relations = {
    doctors: new Map(),
    stats: new Map(),
    services: new Map(),
    activity: new Map(),
  };
  if (ids.length === 0) return relations;

  // Sequential on purpose: mutation paths pass a transaction client, and a
  // single pg client must not have concurrent queries in flight (deprecated in
  // pg 8 and removed in pg 9). The four statements are still O(1), not N+1.
  const doctors = await executor.query(
    `SELECT department_id, user_id
       FROM doctor_profiles
      WHERE department_id = ANY($1::uuid[])
      ORDER BY user_id`,
    [ids]
  );
  const stats = await executor.query(
    `SELECT dp.department_id,
            count(a.id)::int AS total,
            count(a.id) FILTER (WHERE a.status = 'completed')::int AS completed,
            count(a.id) FILTER (WHERE a.status IN ('cancelled', 'no_show'))::int AS cancelled
       FROM doctor_profiles dp
       LEFT JOIN appointments a ON a.doctor_user_id = dp.user_id
      WHERE dp.department_id = ANY($1::uuid[])
      GROUP BY dp.department_id`,
    [ids]
  );
  const services = await executor.query(
    `SELECT department_id, name
       FROM department_services
      WHERE department_id = ANY($1::uuid[]) AND is_active
      ORDER BY department_id, display_order, lower(name)`,
    [ids]
  );
  const activity = await executor.query(
    `SELECT id, entity_id, event_type, occurred_at, actor_name
       FROM (
         SELECT al.id, al.entity_id, al.event_type, al.occurred_at,
                u.full_name AS actor_name,
                ROW_NUMBER() OVER (
                  PARTITION BY al.entity_id ORDER BY al.occurred_at DESC
                ) AS position
           FROM audit_logs al
           LEFT JOIN users u ON u.id = al.actor_user_id
          WHERE al.entity_type = 'department'
            AND al.entity_id = ANY($1::uuid[])
       ) ranked
      WHERE position <= 5
      ORDER BY entity_id, occurred_at DESC`,
    [ids]
  );

  for (const row of doctors.rows) {
    const list = relations.doctors.get(row.department_id) || [];
    list.push(row.user_id);
    relations.doctors.set(row.department_id, list);
  }
  for (const row of stats.rows) {
    relations.stats.set(row.department_id, {
      totalAppointments: row.total,
      completedAppointments: row.completed,
      cancelledAppointments: row.cancelled,
    });
  }
  for (const row of services.rows) {
    const list = relations.services.get(row.department_id) || [];
    list.push(row.name);
    relations.services.set(row.department_id, list);
  }
  for (const row of activity.rows) {
    const list = relations.activity.get(row.entity_id) || [];
    list.push(row);
    relations.activity.set(row.entity_id, list);
  }

  return relations;
}

function buildDepartment(row, relations) {
  const assignedDoctorIds = relations.doctors.get(row.id) || [];
  const stats = relations.stats.get(row.id) || {
    totalAppointments: 0,
    completedAppointments: 0,
    cancelledAppointments: 0,
  };

  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description || "",
    icon: row.icon || "activity",
    status: row.is_active ? "active" : "inactive",
    displayOrder: row.display_order ?? 0,
    assignedDoctorIds,
    services: relations.services.get(row.id) || [],
    // No editor and no reliable source: honest empties, not derived values.
    headOfDepartment: undefined,
    location: "",
    locationBadge: undefined,
    locationAddress: "",
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    stats: {
      assignedDoctors: assignedDoctorIds.length,
      totalAppointments: stats.totalAppointments,
      completedAppointments: stats.completedAppointments,
      cancelledAppointments: stats.cancelledAppointments,
    },
    recentActivity: (relations.activity.get(row.id) || []).map((event) => {
      const meta = ACTIVITY[event.event_type] || {
        action: "Department updated",
        type: "updated",
      };
      return {
        id: event.id,
        action: meta.action,
        timestamp: iso(event.occurred_at),
        actor: event.actor_name || "System",
        type: meta.type,
      };
    }),
  };
}

async function departmentCard(executor, row) {
  const relations = await loadDepartmentRelations(executor, [row.id]);
  return buildDepartment(row, relations);
}

async function listDepartments() {
  const { rows } = await pool.query(
    `SELECT * FROM departments ORDER BY display_order, name`
  );
  const relations = await loadDepartmentRelations(pool, rows.map((row) => row.id));
  return { departments: rows.map((row) => buildDepartment(row, relations)) };
}

async function createDepartment(ctx) {
  const v = new Validator();
  const name = v.text(ctx.body.name, "name", {
    required: true,
    min: 2,
    max: 100,
    label: "Department name",
  });
  const slugInput = v.text(ctx.body.slug, "slug", { max: 100, label: "Slug" });
  const description = v.text(ctx.body.description, "description", {
    max: 200,
    label: "Description",
  });
  const icon = iconValue(v, ctx.body.icon);
  const displayOrder = v.integer(ctx.body.display_order, "display_order", {
    min: 0,
    max: 10000,
    label: "Display order",
  });
  const status = ctx.body.status === undefined
    ? "active"
    : v.oneOf(ctx.body.status, "status", ["active", "inactive"], { label: "Status" });
  const services = serviceList(v, ctx.body.services);
  v.done();

  const slug = slugInput ? slugify(slugInput) : slugify(name);
  if (!slug) {
    throw httpError(400, "validation_error", "A valid department slug is required.");
  }

  return withTransaction(async (client) => {
    const { rows } = await client.query(
      `INSERT INTO departments
         (name, slug, kind, specialty_id, is_active, description, icon, display_order)
       VALUES ($1, $2, 'support', NULL, $3, $4, $5, $6)
       RETURNING *`,
      [
        name,
        slug,
        status === "active",
        description || "",
        icon || "activity",
        displayOrder ?? 0,
      ]
    );

    if (services && services.length > 0) {
      await replaceServices(client, rows[0].id, services);
    }

    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "department.created",
      eventCategory: "configuration",
      entityType: "department",
      entityId: rows[0].id,
      after: {
        name,
        slug,
        kind: "support",
        description: description || "",
        icon: icon || "activity",
        display_order: displayOrder ?? 0,
        services: services || [],
      },
      metadata: {},
      context: ctx.context,
    });

    return { department: await departmentCard(client, rows[0]) };
  });
}

async function updateDepartment(ctx) {
  const id = assertUuid(ctx.params.id, "Department");
  const v = new Validator();
  const patch = {};
  let services = null;

  if (Object.prototype.hasOwnProperty.call(ctx.body, "name")) {
    patch.name = v.text(ctx.body.name, "name", {
      required: true,
      min: 2,
      max: 100,
      label: "Department name",
    });
  }
  if (Object.prototype.hasOwnProperty.call(ctx.body, "slug")) {
    patch.slug = slugify(v.text(ctx.body.slug, "slug", {
      required: true,
      max: 100,
      label: "Slug",
    }));
  }
  if (Object.prototype.hasOwnProperty.call(ctx.body, "status")) {
    const status = v.oneOf(ctx.body.status, "status", ["active", "inactive"], {
      label: "Status",
    });
    patch.is_active = status === "active";
  }
  if (Object.prototype.hasOwnProperty.call(ctx.body, "description")) {
    patch.description = v.text(ctx.body.description, "description", {
      max: 200,
      label: "Description",
    }) || "";
  }
  if (Object.prototype.hasOwnProperty.call(ctx.body, "icon")) {
    patch.icon = iconValue(v, ctx.body.icon);
  }
  if (Object.prototype.hasOwnProperty.call(ctx.body, "display_order")) {
    patch.display_order = v.integer(ctx.body.display_order, "display_order", {
      min: 0,
      max: 10000,
      label: "Display order",
    });
  }
  if (Object.prototype.hasOwnProperty.call(ctx.body, "services")) {
    services = serviceList(v, ctx.body.services);
  }
  v.done();

  if (Object.keys(patch).length === 0 && services === null) {
    throw httpError(400, "validation_error", "No editable department fields were supplied.");
  }

  return withTransaction(async (client) => {
    const current = await client.query(
      `SELECT * FROM departments WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (current.rowCount === 0) throw httpError(404, "not_found", "Department not found.");
    const before = current.rows[0];

    const columns = Object.keys(patch);
    const values = columns.map((column) => patch[column]);
    values.push(id);
    const { rows } = await client.query(
      `UPDATE departments
          SET ${columns.length > 0
            ? columns.map((column, index) => `${column} = $${index + 1}`).join(", ")
            : "updated_at = now()"}
        WHERE id = $${values.length}
        RETURNING *`,
      values
    );

    if (services !== null) {
      await replaceServices(client, id, services);
    }

    const onlyStatus = patch.is_active !== undefined && columns.length === 1 && services === null;
    const onlyServices = columns.length === 0 && services !== null;
    const eventType = onlyStatus
      ? "department.status_changed"
      : onlyServices
        ? "department.services_updated"
        : "department.updated";

    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType,
      eventCategory: "configuration",
      entityType: "department",
      entityId: id,
      before: {
        name: before.name,
        slug: before.slug,
        is_active: before.is_active,
        description: before.description,
        icon: before.icon,
        display_order: before.display_order,
      },
      after: {
        ...patch,
        ...(services !== null ? { services } : {}),
      },
      metadata: {},
      context: ctx.context,
    });

    return { department: await departmentCard(client, rows[0]) };
  });
}

async function setDepartmentDoctors(ctx) {
  const id = assertUuid(ctx.params.id, "Department");
  const v = new Validator();
  const hasDoctorIds = Object.prototype.hasOwnProperty.call(ctx.body, "doctorIds");
  const hasRemoveIds = Object.prototype.hasOwnProperty.call(ctx.body, "removeDoctorIds");

  if (!hasDoctorIds && !hasRemoveIds) {
    throw httpError(400, "validation_error", "Supply doctorIds or removeDoctorIds.");
  }

  const doctorIds = hasDoctorIds
    ? v.array(ctx.body.doctorIds, "doctorIds", { required: true, max: 200 })
    : null;
  const removeIds = hasRemoveIds
    ? v.array(ctx.body.removeDoctorIds, "removeDoctorIds", { max: 200 })
    : [];

  const doctorIdSet = new Set();
  const removeIdSet = new Set();
  const collect = (list, field, target) => {
    (list || []).forEach((doctorId, index) => {
      const uuid = v.uuid(doctorId, `${field}[${index}]`, { required: true });
      if (uuid) target.add(uuid);
    });
  };
  collect(doctorIds, "doctorIds", doctorIdSet);
  collect(removeIds, "removeDoctorIds", removeIdSet);
  const validated = [...new Set([...doctorIdSet, ...removeIdSet])];
  v.done();

  return withTransaction(async (client) => {
    const current = await client.query(
      `SELECT * FROM departments WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (current.rowCount === 0) throw httpError(404, "not_found", "Department not found.");
    const department = current.rows[0];

    if (validated.length > 0) {
      const doctors = await client.query(
        `SELECT u.id
           FROM users u
           JOIN user_roles ur ON ur.user_id = u.id
           JOIN roles r ON r.id = ur.role_id AND r.name = 'doctor'
          WHERE u.id = ANY($1::uuid[])`,
        [validated]
      );
      const found = new Set(doctors.rows.map((row) => row.id));
      const missing = validated.filter((doctorId) => !found.has(doctorId));
      if (missing.length > 0) {
        throw httpError(400, "validation_error", "One or more doctors do not exist.", [
          { field: "doctorIds", message: `Unknown doctor ids: ${missing.join(", ")}.` },
        ]);
      }
    }

    const assigned = await client.query(
      `SELECT user_id FROM doctor_profiles WHERE department_id = $1`,
      [id]
    );
    const currentIds = new Set(assigned.rows.map((row) => row.user_id));

    let addIds = [];
    let removeIdsFinal = [];
    if (doctorIds !== null) {
      // doctorIds is the complete desired membership for this department.
      // An explicit removeDoctorIds entry wins if the same doctor appears in
      // both lists.
      addIds = [...doctorIdSet].filter((doctorId) => !currentIds.has(doctorId));
      removeIdsFinal = [...currentIds].filter(
        (doctorId) => !doctorIdSet.has(doctorId) || removeIdSet.has(doctorId)
      );
    } else {
      removeIdsFinal = [...removeIdSet].filter((doctorId) => currentIds.has(doctorId));
    }

    if (addIds.length > 0) {
      await client.query(
        `UPDATE doctor_profiles SET department_id = $1 WHERE user_id = ANY($2::uuid[])`,
        [id, addIds]
      );
    }
    if (removeIdsFinal.length > 0) {
      await client.query(
        `UPDATE doctor_profiles
            SET department_id = NULL
          WHERE department_id = $1 AND user_id = ANY($2::uuid[])`,
        [id, removeIdsFinal]
      );
    }

    if (addIds.length > 0) {
      await auditService.recordMutation(client, {
        actorUserId: ctx.actorId,
        eventType: "department.doctors_assigned",
        eventCategory: "configuration",
        entityType: "department",
        entityId: id,
        after: { doctorIds: addIds },
        metadata: { count: addIds.length },
        context: ctx.context,
      });
    }
    if (removeIdsFinal.length > 0) {
      await auditService.recordMutation(client, {
        actorUserId: ctx.actorId,
        eventType: "department.doctors_removed",
        eventCategory: "configuration",
        entityType: "department",
        entityId: id,
        after: { doctorIds: removeIdsFinal },
        metadata: { count: removeIdsFinal.length },
        context: ctx.context,
      });
    }

    const updated = await client.query(
      `UPDATE departments SET updated_at = now() WHERE id = $1 RETURNING *`,
      [id]
    );

    return {
      department: await departmentCard(client, updated.rows[0]),
      assigned: addIds.length,
      removed: removeIdsFinal.length,
    };
  });
}

async function setDepartmentServices(ctx) {
  const id = assertUuid(ctx.params.id, "Department");
  const v = new Validator();
  const services = serviceList(v, ctx.body.services, { required: true });
  v.done();

  return withTransaction(async (client) => {
    const current = await client.query(
      `SELECT * FROM departments WHERE id = $1 FOR UPDATE`,
      [id]
    );
    if (current.rowCount === 0) throw httpError(404, "not_found", "Department not found.");

    const before = await client.query(
      `SELECT name FROM department_services
        WHERE department_id = $1 AND is_active
        ORDER BY display_order, lower(name)`,
      [id]
    );

    await replaceServices(client, id, services);
    const updated = await client.query(
      `UPDATE departments SET updated_at = now() WHERE id = $1 RETURNING *`,
      [id]
    );

    await auditService.recordMutation(client, {
      actorUserId: ctx.actorId,
      eventType: "department.services_updated",
      eventCategory: "configuration",
      entityType: "department",
      entityId: id,
      before: { services: before.rows.map((row) => row.name) },
      after: { services },
      metadata: {},
      context: ctx.context,
    });

    return { department: await departmentCard(client, updated.rows[0]) };
  });
}

module.exports = {
  slugify,
  listDepartments,
  createDepartment,
  updateDepartment,
  setDepartmentDoctors,
  setDepartmentServices,
};
