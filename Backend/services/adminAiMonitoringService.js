/**
 * Admin AI monitoring (Phase 10).
 *
 * Built strictly from operational tables (agent_executions, medical_reports,
 * report_versions, audit_logs and workforce joins). The `sanitize()` step is
 * an explicit allowlist: report content, transcript text, patient identifiers
 * and patient names can never appear in a monitoring payload.
 */
const pool = require("../config/db");
const { UUID_REGEX } = require("../utils/validators");
const { iso, dateOnly, pagination } = require("../utils/dbHelpers");

const RANGE_DAYS = { "7d": 7, "30d": 30, "90d": 90 };
const PROCESSING = {
  succeeded: "success",
  failed: "failed",
  cancelled: "failed",
  queued: "queued",
  running: "processing",
};

function rangeBounds(query = {}) {
  const key = RANGE_DAYS[query.range] ? query.range : "30d";
  const days = RANGE_DAYS[key];
  const now = new Date();
  // Exclusive end of today, so a 7d range covers seven complete UTC days.
  const end = new Date(Date.UTC(
    now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1
  ));
  const start = new Date(end.getTime() - days * 86400000);
  return { key, days, start, end };
}

function sanitize(row) {
  return {
    id: row.id,
    caseRef: `MDR-${String(row.consultation_id || row.id).replace(/-/g, "").slice(0, 8).toUpperCase()}`,
    doctorId: row.doctor_id || null,
    doctorName: row.doctor_name || "Unassigned",
    specialty: row.specialty || "",
    department: row.department || "",
    createdAt: iso(row.created_at),
    workflowStatus: row.workflow_status,
    processingStatus: PROCESSING[row.status] || "queued",
    processingSeconds: row.processing_seconds === null || row.processing_seconds === undefined
      ? null
      : Math.max(0, Number(row.processing_seconds)),
    ...(row.error_code ? { failureCategory: row.error_code } : {}),
    jobId: row.id,
    jobStartedAt: iso(row.started_at),
    jobFinishedAt: iso(row.completed_at),
  };
}

async function loadReports({ start, end }) {
  const { rows } = await pool.query(
    `SELECT ae.id, ae.agent_code, ae.status, ae.started_at, ae.completed_at,
            ae.error_code, ae.created_at, ae.consultation_id,
            u.id AS doctor_id, u.full_name AS doctor_name,
            s.name AS specialty,
            -- Department attribution follows migration 014: the doctor's
            -- assigned department wins, the booking-time specialty is the
            -- fallback for unassigned doctors.
            COALESCE(d.name, dsp.name, '') AS department,
            EXTRACT(EPOCH FROM (ae.completed_at - ae.started_at)) AS processing_seconds,
            (SELECT count(*) FROM report_versions rv
               JOIN medical_reports mr ON mr.id = rv.report_id
              WHERE mr.consultation_id = ae.consultation_id
                AND rv.review_decision = 'approved')::int AS approved_versions,
            (SELECT count(*) FROM report_versions rv
               JOIN medical_reports mr ON mr.id = rv.report_id
              WHERE mr.consultation_id = ae.consultation_id
                AND rv.review_decision IS NULL)::int AS awaiting_versions
       FROM agent_executions ae
       LEFT JOIN consultations c     ON c.id = ae.consultation_id
       LEFT JOIN users u             ON u.id = c.doctor_user_id
       LEFT JOIN appointments a      ON a.id = c.appointment_id
       LEFT JOIN specialties s       ON s.id = a.specialty_id
       LEFT JOIN doctor_profiles dp  ON dp.user_id = c.doctor_user_id
       LEFT JOIN departments d       ON d.id = dp.department_id
       LEFT JOIN departments dsp     ON dsp.specialty_id = s.id
      WHERE ae.created_at >= $1 AND ae.created_at < $2
        AND ae.agent_code <> 'agent_2_profile_organization'
      ORDER BY ae.created_at DESC`,
    [start, end]
  );
  return rows.map((row) => sanitize({
    ...row,
    workflow_status: row.approved_versions > 0
      ? "approved"
      : row.awaiting_versions > 0 ? "awaiting_review" : "draft",
  }));
}

function summarize(reports) {
  const summary = {
    total: reports.length,
    approved: 0, awaiting: 0, failures: 0, drafts: 0,
    successes: 0, queued: 0, processing: 0,
    averageSeconds: 0, successRate: null,
  };
  let seconds = 0;
  for (const report of reports) {
    if (report.workflowStatus === "approved") summary.approved++;
    if (report.workflowStatus === "awaiting_review") summary.awaiting++;
    if (report.workflowStatus === "draft") summary.drafts++;
    if (report.processingStatus === "success") {
      summary.successes++;
      seconds += report.processingSeconds || 0;
    }
    if (report.processingStatus === "failed") summary.failures++;
    if (report.processingStatus === "queued") summary.queued++;
    if (report.processingStatus === "processing") summary.processing++;
  }
  const completed = summary.successes + summary.failures;
  summary.averageSeconds = summary.successes ? Math.round(seconds / summary.successes) : 0;
  summary.successRate = completed ? Math.round((summary.successes / completed) * 100) : null;
  return summary;
}

async function getReports({ query }) {
  const { start, end, key } = rangeBounds(query);
  const reports = await loadReports({ start, end });
  let filtered = reports;
  if (query.workflowStatus) filtered = filtered.filter((row) => row.workflowStatus === query.workflowStatus);
  if (query.processingStatus) filtered = filtered.filter((row) => row.processingStatus === query.processingStatus);
  if (query.doctorId) filtered = filtered.filter((row) => row.doctorId === query.doctorId);
  if (query.search) {
    const term = String(query.search).toLowerCase();
    filtered = filtered.filter((row) => [row.caseRef, row.doctorName, row.specialty].join(" ").toLowerCase().includes(term));
  }
  const { limit, offset } = pagination(query, { defaultLimit: 50 });
  return {
    reports: filtered.slice(offset, offset + limit),
    range: key,
    pagination: {
      total: filtered.length, limit, offset,
      returned: Math.min(limit, Math.max(filtered.length - offset, 0)),
      hasMore: offset + limit < filtered.length,
    },
  };
}

async function getSummary({ query }) {
  const { start, end, days, key } = rangeBounds(query);
  const current = await loadReports({ start, end });
  const previous = await loadReports({
    start: new Date(start.getTime() - days * 86400000),
    end: start,
  });
  return { summary: summarize(current), previous: summarize(previous), range: key };
}

async function getDailySeries({ query }) {
  const { start, end, days, key } = rangeBounds(query);
  const reports = await loadReports({ start, end });
  const points = [];
  for (let i = 0; i < days; i++) {
    const date = new Date(start.getTime() + i * 86400000);
    const dayKey = dateOnly(date);
    const label = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(date);
    const fullLabel = new Intl.DateTimeFormat("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }).format(date);
    const dayReports = reports.filter((report) => String(report.createdAt).slice(0, 10) === dayKey);
    points.push({
      key: dayKey,
      label,
      fullLabel,
      generated: dayReports.length,
      approved: dayReports.filter((report) => report.workflowStatus === "approved").length,
      awaiting: dayReports.filter((report) => report.workflowStatus === "awaiting_review").length,
      failed: dayReports.filter((report) => report.processingStatus === "failed").length,
    });
  }
  return { series: points, range: key };
}

async function getDoctorRanking({ query }) {
  const { start, end, key } = rangeBounds(query);
  const reports = await loadReports({ start, end });
  const grouped = new Map();
  for (const report of reports) {
    if (!report.doctorId) continue;
    const current = grouped.get(report.doctorId) || {
      doctor: {
        id: report.doctorId,
        name: report.doctorName,
        specialty: report.specialty,
        department: report.department,
      },
      count: 0,
    };
    current.count++;
    grouped.set(report.doctorId, current);
  }
  const ranking = [...grouped.values()].sort(
    (a, b) => b.count - a.count || a.doctor.name.localeCompare(b.doctor.name)
  );
  const requested = Number(query.limit);
  const limit = Number.isFinite(requested) && requested > 0
    ? Math.min(Math.floor(requested), 100)
    : ranking.length;
  return { ranking: ranking.slice(0, limit), range: key };
}

async function getHealth({ query = {} } = {}) {
  // The health panel is scoped to the selected range; queue length and
  // failures in the last 24 hours stay absolute because they describe current
  // state rather than a historical window.
  const { start, end, key } = rangeBounds(query);
  const [all, period, queue] = await Promise.all([
    pool.query(
      `SELECT status, count(*)::int AS total, created_at::date AS day
         FROM agent_executions
        WHERE agent_code <> 'agent_2_profile_organization'
          AND created_at >= $1 AND created_at < $2
        GROUP BY status, created_at::date`,
      [start, end]
    ),
    loadReports({ start, end }),
    // Queue length is the current outstanding work, not a 30-day historical
    // count: an old stuck job must not disappear from the queue metric.
    pool.query(
      `SELECT count(*)::int AS total
         FROM agent_executions
        WHERE agent_code <> 'agent_2_profile_organization'
          AND status IN ('queued', 'running')`
    ),
  ]);
  const summary = summarize(period);
  const last24h = new Date(Date.now() - 86400000);
  const failedLast24h = period.filter(
    (report) => report.processingStatus === "failed" && new Date(report.createdAt) >= last24h
  ).length;
  const queueLength = queue.rows[0].total;
  const state = summary.total === 0 || summary.successRate === null
    ? "unknown"
    : summary.successRate < 50 ? "degraded" : "operational";

  return {
    health: {
      state,
      averageSeconds: summary.averageSeconds,
      successRate: summary.successRate,
      failedLast24h,
      queueLength,
      lastUpdated: new Date().toISOString(),
      successes: summary.successes,
      failures: summary.failures,
      queued: summary.queued,
      processing: summary.processing,
    },
    range: key,
    dailyTotals: all.rows.map((row) => ({ status: row.status, day: dateOnly(row.day), total: row.total })),
  };
}

const ACTIVITY_TITLES = {
  "agent.execution_registered": {
    type: "generated",
    title: "AI job registered",
    detail: "A new AI processing job was registered.",
  },
  "report.reviewed": {
    type: "approved",
    title: "Report version reviewed",
    detail: "A report version was reviewed.",
  },
  "report.published": {
    type: "approved",
    title: "Patient summary released",
    detail: "A patient summary was released.",
  },
};

/**
 * Tables that own the subject of each activity event. audit_logs is append-only
 * and deliberately outlives the rows it describes, so an event can outlive its
 * job. A monitoring feed must only show activity whose subject still exists,
 * otherwise deleted work keeps appearing as if it were happening now.
 */
const ACTIVITY_SUBJECTS = {
  agent_execution: "agent_executions",
  medical_report: "medical_reports",
  report_version: "report_versions",
  transcript_version: "transcript_versions",
};

/**
 * Operational activity feed.
 *
 * Transcript review events are deliberately excluded: the event name itself is
 * clinical vocabulary and this endpoint is an operational, non-clinical surface.
 * Details are fixed copy, never the raw event type, so an internal event name
 * can never leak into an admin payload.
 */
async function getActivities({ query }) {
  const requested = Number(query.limit);
  const limit = Number.isFinite(requested) && requested > 0
    ? Math.min(Math.floor(requested), 100)
    : 20;
  // Table names come from the constant above, never from the request.
  const subjectExists = Object.entries(ACTIVITY_SUBJECTS)
    .map(([type, table]) =>
      `(a.entity_type = '${type}' AND EXISTS (SELECT 1 FROM ${table} s WHERE s.id = a.entity_id))`
    )
    .join("\n          OR ");
  const { rows } = await pool.query(
    `SELECT a.id, a.event_type, a.occurred_at, a.entity_type, a.entity_id
       FROM audit_logs a
      WHERE a.event_type = ANY($1::text[])
        AND a.metadata->>'agent_code' IS DISTINCT FROM 'agent_2_profile_organization'
        AND (${subjectExists})
      ORDER BY a.occurred_at DESC LIMIT $2`,
    [Object.keys(ACTIVITY_TITLES), limit]
  );
  return {
    activities: rows.map((row) => {
      const meta = ACTIVITY_TITLES[row.event_type];
      return {
        id: row.id,
        type: meta.type,
        title: meta.title,
        detail: meta.detail,
        occurredAt: iso(row.occurred_at),
        reportId: row.entity_type === "medical_report" ? row.entity_id : undefined,
      };
    }),
  };
}

async function getReportEvents({ params }) {
  // Treat a malformed id exactly like an unknown id instead of letting
  // PostgreSQL raise 22P02 and surface as a 500.
  if (typeof params.id !== "string" || !UUID_REGEX.test(params.id)) {
    return { events: [] };
  }
  const { rows } = await pool.query(
    `SELECT id, agent_code, status, created_at, started_at, completed_at, error_code
       FROM agent_executions WHERE id = $1 AND agent_code <> 'agent_2_profile_organization'`,
    [params.id]
  );
  if (rows.length === 0) return { events: [] };
  const row = rows[0];
  const events = [{
    id: `${row.id}-queued`,
    at: iso(row.created_at),
    title: "Processing job queued",
    detail: `${row.agent_code} entered the AI processing queue.`,
  }];
  if (row.started_at) {
    events.push({ id: `${row.id}-started`, at: iso(row.started_at), title: "Processing started", detail: "Worker picked up the job." });
  }
  if (row.completed_at) {
    events.push({
      id: `${row.id}-finished`,
      at: iso(row.completed_at),
      title: row.status === "cancelled" ? "Processing cancelled" : row.status === "failed" ? "Processing failed" : "Processing finished",
      detail: row.status === "cancelled" ? "Job cancelled." : row.status === "failed" ? `Error code: ${row.error_code || "unknown"}.` : "Job completed successfully.",
    });
  }
  return { events };
}

module.exports = {
  RANGE_DAYS,
  ACTIVITY_TITLES,
  rangeBounds,
  sanitize,
  summarize,
  loadReports,
  getReports,
  getSummary,
  getDailySeries,
  getDoctorRanking,
  getHealth,
  getActivities,
  getReportEvents,
};
