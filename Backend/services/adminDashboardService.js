/**
 * Admin overview (Phase 10, completed with real deltas and health metrics).
 *
 * Strictly operational data: no clinical content, no patient names and no
 * report/transcript text is ever joined into a response. Patient identifiers
 * appear only as a masked, non-identifying label derived from the appointment
 * id.
 *
 * All windows are UTC day-aligned so a 7-day series means seven complete
 * calendar days, not a rolling 168-hour window with partial first and last
 * points.
 */
const pool = require("../config/db");
const { iso, dateOnly } = require("../utils/dbHelpers");
const { displayTime, displayDate, displayDateTime } = require("../utils/displayTime");

const QUICK_ACTIONS = [
  { key: "doctors", label: "Manage Doctors", icon: "stethoscope" },
  { key: "staff", label: "Manage Staff", icon: "users" },
  { key: "appointments", label: "View Appointments", icon: "calendar" },
  { key: "reports", label: "View AI Reports", icon: "file" },
];

const EVENT_META = {
  "appointment.created": {
    icon: "calendar",
    tone: "violet",
    text: "A new appointment was requested",
  },
  "user.provisioned": {
    icon: "user",
    tone: "blue",
    text: "A new account was provisioned",
  },
  "report.published": {
    icon: "check",
    tone: "teal",
    text: "A patient summary was released",
  },
};

const USER_STATUS = {
  active: "Active",
  pending_activation: "Pending",
  suspended: "Suspended",
  disabled: "Inactive",
};

function maskPatient(appointmentId) {
  return `Patient ${String(appointmentId || "").replace(/-/g, "").slice(0, 4).toUpperCase()}`;
}

function dayLabel(date) {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/** Human-readable uptime for the Application health card. */
function formatDuration(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0));
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/**
 * Percentage change for a KPI. `null` means there is no honest comparison
 * (both periods are zero). A non-zero value against a zero baseline is shown
 * as "New" rather than dividing by zero.
 */
function percentChange(current, previous, label) {
  const now = Number(current) || 0;
  const before = Number(previous) || 0;
  if (before === 0) {
    return now > 0 ? { value: "New", direction: "up", label } : null;
  }
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return { value: "0%", direction: "up", label };
  return {
    value: `${Math.abs(pct)}%`,
    direction: pct > 0 ? "up" : "down",
    label,
  };
}

/** Align grouped daily rows to a complete UTC day range. */
function dailySeries(rows, start, days, key) {
  const byDay = new Map(rows.map((row) => [dateOnly(row.day), Number(row[key]) || 0]));
  const values = [];
  for (let index = 0; index < days; index += 1) {
    const day = new Date(start.getTime() + index * 86400000);
    values.push(byDay.get(dateOnly(day)) || 0);
  }
  return values;
}

function withChange(kpi, change) {
  return change ? { ...kpi, change } : kpi;
}

async function getDashboard({ user }) {
  const now = new Date();
  const todayUtc = dateOnly(now);
  const todayStart = new Date(Date.UTC(
    now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()
  ));
  const tomorrowStart = new Date(todayStart.getTime() + 86400000);
  const yesterdayStart = new Date(todayStart.getTime() - 86400000);
  const sevenDaysAgo = new Date(todayStart.getTime() - 6 * 86400000);
  const eightDaysAgo = new Date(todayStart.getTime() - 7 * 86400000);
  const fourteenDaysAgo = new Date(todayStart.getTime() - 13 * 86400000);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

  // Measure one real database round-trip rather than labelling the panel with
  // a hard-coded "Operational" string.
  const dbProbe = (async () => {
    const started = process.hrtime.bigint();
    await pool.query("SELECT 1");
    return Math.max(0, Math.round(Number(process.hrtime.bigint() - started) / 1e6));
  })();

  const [
    counts,
    trend,
    distribution,
    recentAppointments,
    recentUsers,
    events,
    ai,
    aiDaily,
    referenceTotal,
    referenceDaily,
    dbLatencyMs,
  ] = await Promise.all([
    pool.query(
      `SELECT
         (SELECT count(*) FROM user_roles ur
            JOIN roles r ON r.id = ur.role_id
           WHERE r.name = 'patient')::int AS patients,
         (SELECT count(*) FROM user_roles ur
            JOIN roles r ON r.id = ur.role_id
           WHERE r.name = 'patient' AND ur.assigned_at < $1)::int AS patients_at_month_start,
         (SELECT count(*) FROM users u
            JOIN user_roles ur ON ur.user_id = u.id
            JOIN roles r ON r.id = ur.role_id
            JOIN doctor_profiles dp ON dp.user_id = u.id
           WHERE r.name = 'doctor'
             AND u.status = 'active'
             AND dp.verification_status = 'verified')::int AS doctors,
         (SELECT count(*) FROM users u
            JOIN user_roles ur ON ur.user_id = u.id
            JOIN roles r ON r.id = ur.role_id
            JOIN doctor_profiles dp ON dp.user_id = u.id
           WHERE r.name = 'doctor'
             AND u.status = 'active'
             AND dp.verification_status = 'verified'
             AND dp.created_at < $1)::int AS doctors_at_month_start,
         (SELECT count(*) FROM appointments
           WHERE COALESCE(scheduled_start_at, requested_start_at) >= $2
             AND COALESCE(scheduled_start_at, requested_start_at) < $3)::int AS today_appointments,
         (SELECT count(*) FROM appointments
           WHERE COALESCE(scheduled_start_at, requested_start_at) >= $4
             AND COALESCE(scheduled_start_at, requested_start_at) < $2)::int AS yesterday_appointments,
         (SELECT count(*) FROM medical_reports)::int AS reports,
         -- Complete 7-day windows: D-7..D-1 and D-14..D-8. Comparing a
         -- partial current week with a complete previous week would overstate
         -- a decline early in the day.
         (SELECT count(*) FROM medical_reports
           WHERE created_at >= $5 AND created_at < $2)::int AS reports_this_week,
         (SELECT count(*) FROM medical_reports
           WHERE created_at >= $6 AND created_at < $5)::int AS reports_last_week,
         (SELECT count(*) FROM appointments
           WHERE status IN ('requested', 'pending_confirmation'))::int AS pending`,
      [
        monthStart,
        todayStart,
        tomorrowStart,
        yesterdayStart,
        eightDaysAgo,
        fourteenDaysAgo,
      ]
    ),
    pool.query(
      `SELECT date_trunc('day', COALESCE(scheduled_start_at, requested_start_at)) AS day,
              consultation_type, status, count(*)::int AS total
         FROM appointments
        WHERE COALESCE(scheduled_start_at, requested_start_at) >= $1
          AND COALESCE(scheduled_start_at, requested_start_at) < $2
        GROUP BY 1, 2, 3
        ORDER BY 1`,
      [sevenDaysAgo, tomorrowStart]
    ),
    pool.query(
      // Department attribution follows migration 014: a doctor's assigned
      // department (doctor_profiles.department_id) is authoritative, and the
      // booking-time specialty is only a fallback. Before 014 the two were
      // always equal, so this changes nothing for existing rows while making a
      // later reassignment visible here.
      `SELECT COALESCE(d.name, dsp.name, 'Unassigned') AS label, count(*)::int AS total
         FROM appointments a
         LEFT JOIN doctor_profiles dp ON dp.user_id = a.doctor_user_id
         LEFT JOIN departments d      ON d.id = dp.department_id
         LEFT JOIN specialties s      ON s.id = a.specialty_id
         LEFT JOIN departments dsp    ON dsp.specialty_id = s.id
        WHERE COALESCE(a.scheduled_start_at, a.requested_start_at) >= $1
          AND COALESCE(a.scheduled_start_at, a.requested_start_at) < $2
        GROUP BY 1
        ORDER BY total DESC, label`,
      [todayStart, tomorrowStart]
    ),
    pool.query(
      `SELECT a.id, a.status, a.consultation_type,
              COALESCE(a.scheduled_start_at, a.requested_start_at) AS starts_at,
              u.full_name AS doctor_name
         FROM appointments a
         JOIN users u ON u.id = a.doctor_user_id
        ORDER BY a.created_at DESC
        LIMIT 5`
    ),
    pool.query(
      `SELECT u.id, u.full_name, u.status, u.created_at, r.name AS role
         FROM users u
         JOIN user_roles ur ON ur.user_id = u.id
         JOIN roles r       ON r.id = ur.role_id
        WHERE r.name IN ('doctor', 'receptionist')
        ORDER BY u.created_at DESC
        LIMIT 5`
    ),
    pool.query(
      // audit_logs is append-only and outlives the rows it describes. Only show
      // an event while its subject still exists, so a deleted account or
      // appointment cannot keep appearing as fresh activity on the overview.
      `SELECT a.id, a.event_type, a.occurred_at
         FROM audit_logs a
        WHERE a.event_type IN ('appointment.created', 'user.provisioned', 'report.published')
          AND (
            (a.entity_type = 'user'            AND EXISTS (SELECT 1 FROM users x WHERE x.id = a.entity_id))
         OR (a.entity_type = 'appointment'     AND EXISTS (SELECT 1 FROM appointments x WHERE x.id = a.entity_id))
         OR (a.entity_type = 'medical_report'  AND EXISTS (SELECT 1 FROM medical_reports x WHERE x.id = a.entity_id))
          )
        ORDER BY a.occurred_at DESC
        LIMIT 4`
    ),
    pool.query(
      `SELECT count(*) FILTER (WHERE status = 'succeeded')::int AS successes,
              count(*) FILTER (WHERE status = 'failed')::int AS failures,
              count(*) FILTER (WHERE status IN ('queued', 'running'))::int AS pending,
              count(*)::int AS total
         FROM agent_executions
        WHERE agent_code <> 'agent_2_profile_organization'
          AND created_at >= $1 AND created_at < $2`,
      [sevenDaysAgo, tomorrowStart]
    ),
    pool.query(
      `SELECT date_trunc('day', created_at)::date AS day,
              count(*) FILTER (WHERE status = 'succeeded')::int AS successes
         FROM agent_executions
        WHERE agent_code <> 'agent_2_profile_organization'
          AND created_at >= $1 AND created_at < $2
        GROUP BY 1
        ORDER BY 1`,
      [eightDaysAgo, tomorrowStart]
    ),
    pool.query(`SELECT count(*)::int AS total FROM reference_documents`),
    pool.query(
      `SELECT date_trunc('day', created_at)::date AS day, count(*)::int AS total
         FROM reference_documents
        WHERE created_at >= $1 AND created_at < $2
        GROUP BY 1
        ORDER BY 1`,
      [eightDaysAgo, tomorrowStart]
    ),
    dbProbe,
  ]);

  const c = counts.rows[0];
  const trendDays = [];
  const series = { inperson: [], online: [], cancelled: [] };
  for (let index = 0; index < 7; index += 1) {
    const day = new Date(sevenDaysAgo.getTime() + index * 86400000);
    const key = dateOnly(day);
    trendDays.push(dayLabel(day));
    const rows = trend.rows.filter((row) => dateOnly(row.day) === key);
    const sum = (predicate) =>
      rows.filter(predicate).reduce((total, row) => total + row.total, 0);
    series.inperson.push(
      sum((row) => row.consultation_type === "in_person" && row.status !== "cancelled")
    );
    series.online.push(
      sum((row) => row.consultation_type === "online" && row.status !== "cancelled")
    );
    series.cancelled.push(sum((row) => row.status === "cancelled"));
  }

  const departmentTotal = distribution.rows.reduce(
    (total, row) => total + row.total,
    0
  );
  const palette = ["#0A9189", "#3B6EF6", "#8B5CF6", "#22B8CF", "#F59E0B", "#EC4899", "#94A3B8"];
  const top = distribution.rows.slice(0, 6).map((row, index) => ({
    label: row.label,
    percent: departmentTotal ? Math.round((row.total / departmentTotal) * 100) : 0,
    color: palette[index % palette.length],
  }));
  const others = distribution.rows
    .slice(6)
    .reduce((total, row) => total + row.total, 0);
  if (others > 0) {
    top.push({
      label: "Others",
      percent: departmentTotal ? Math.round((others / departmentTotal) * 100) : 0,
      color: palette[6],
    });
  }

  const aiRow = ai.rows[0];
  const completed = aiRow.successes + aiRow.failures;
  const successRate = completed
    ? Math.round((aiRow.successes / completed) * 100)
    : null;
  const aiTrend = dailySeries(aiDaily.rows, eightDaysAgo, 8, "successes");
  const referenceTrend = dailySeries(referenceDaily.rows, eightDaysAgo, 8, "total");

  return {
    kpis: [
      withChange(
        {
          key: "patients",
          label: "Total Patients",
          value: c.patients.toLocaleString("en-US"),
          icon: "users",
          tone: "teal",
        },
        percentChange(c.patients, c.patients_at_month_start, "vs last month")
      ),
      withChange(
        {
          key: "doctors",
          label: "Active Doctors",
          value: String(c.doctors),
          icon: "stethoscope",
          tone: "blue",
        },
        percentChange(c.doctors, c.doctors_at_month_start, "vs last month")
      ),
      withChange(
        {
          key: "appointments",
          label: "Today's Appointments",
          value: String(c.today_appointments),
          icon: "calendar",
          tone: "violet",
        },
        percentChange(c.today_appointments, c.yesterday_appointments, "vs yesterday")
      ),
      withChange(
        {
          key: "ai",
          label: "AI Reports",
          value: String(c.reports),
          icon: "file",
          tone: "amber",
        },
        percentChange(c.reports_this_week, c.reports_last_week, "vs last week")
      ),
      {
        key: "pending",
        label: "Pending Actions",
        value: String(c.pending),
        icon: "alert",
        tone: "rose",
        note: "Requires attention",
      },
    ],
    trendDays,
    trendSeries: [
      { key: "inperson", label: "In-person", color: "#0A9189", data: series.inperson },
      { key: "online", label: "Online", color: "#3B6EF6", data: series.online },
      { key: "cancelled", label: "Cancelled", color: "#8B5CF6", data: series.cancelled },
    ],
    departments: top,
    departmentTotal,
    notifications: events.rows.map((row) => {
      const meta = EVENT_META[row.event_type] || {
        icon: "check",
        tone: "teal",
        text: "System activity recorded",
      };
      return {
        id: row.id,
        icon: meta.icon,
        tone: meta.tone,
        text: meta.text,
        // Display label for the existing panel plus the machine-readable value.
        time: displayDateTime(row.occurred_at, now),
        occurredAt: iso(row.occurred_at),
      };
    }),
    quickActions: QUICK_ACTIONS,
    systemHealth: [
      {
        key: "app",
        label: "Application",
        value: formatDuration(process.uptime()),
        trend: [],
      },
      {
        key: "db",
        label: "Database",
        value: `${dbLatencyMs} ms`,
        trend: [],
      },
      {
        key: "ai",
        label: "AI Processing",
        value: successRate === null ? "No runs" : `${successRate}% success`,
        trend: aiTrend,
      },
      {
        key: "files",
        label: "Reference Library",
        value: `${referenceTotal.rows[0].total} documents`,
        trend: referenceTrend,
      },
    ],
    recentAppointments: recentAppointments.rows.map((row) => ({
      id: row.id,
      patient: maskPatient(row.id),
      doctor: row.doctor_name,
      time: displayTime(row.starts_at),
      startsAt: iso(row.starts_at),
      type: row.consultation_type === "online" ? "Online" : "In-person",
      status:
        row.status === "completed"
          ? "Completed"
          : row.status === "in_progress"
            ? "In Progress"
            : ["cancelled", "no_show", "rescheduled"].includes(row.status)
              ? "Cancelled"
              : "Upcoming",
    })),
    recentUsers: recentUsers.rows.map((row) => ({
      id: row.id,
      name: row.full_name,
      role: row.role === "doctor" ? "Doctor" : "Staff",
      created: displayDate(row.created_at),
      createdAt: dateOnly(row.created_at),
      status: USER_STATUS[row.status] || "Unknown",
    })),
    adminUser: {
      name: "Admin",
      role: "Administrator",
      fullName: user.full_name || "Admin",
    },
    today: new Intl.DateTimeFormat("en-US", {
      weekday: "long",
      month: "long",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(now),
    // Decorative copy has no database source; an empty string is honest.
    quote: "",
    todayKey: todayUtc,
  };
}

module.exports = {
  getDashboard,
  maskPatient,
  percentChange,
  formatDuration,
  dailySeries,
};
