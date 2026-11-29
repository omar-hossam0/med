/**
 * Types, labels and formatters for the Admin AI monitoring surface.
 *
 * Presentation-only: no fixture data. Every value comes from
 * `/api/admin/ai/*` through `adminExtraApi`.
 */

export type AiRangeKey = "7d" | "30d" | "90d";

export const AI_RANGE_OPTIONS: {
  value: AiRangeKey;
  label: string;
  days: number;
}[] = [
  { value: "7d", label: "Last 7 days", days: 7 },
  { value: "30d", label: "Last 30 days", days: 30 },
  { value: "90d", label: "Last 90 days", days: 90 },
];

export function getRangeDays(key: AiRangeKey) {
  return AI_RANGE_OPTIONS.find((range) => range.value === key)?.days ?? 30;
}

const DAY_MS = 86_400_000;

const MONTH_DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
});
const MONTH_DAY_YEAR = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});
const TIME_FMT = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: true,
  timeZone: "UTC",
});

export function formatMonthDay(date: Date) {
  return MONTH_DAY.format(date);
}

export function formatDate(date: Date) {
  return MONTH_DAY_YEAR.format(date);
}

export function formatTime(date: Date) {
  return TIME_FMT.format(date);
}

export function formatDateTime(date: Date) {
  return `${formatDate(date)}, ${formatTime(date)}`;
}

/** Complete UTC days, matching the backend's day-aligned ranges. */
export function getRangeBounds(key: AiRangeKey, now = new Date()) {
  const days = getRangeDays(key);
  const end = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1),
  );
  const start = new Date(end.getTime() - days * DAY_MS);
  return { start, end, days };
}

export function formatRangeLabel(key: AiRangeKey, now = new Date()) {
  const { start, end } = getRangeBounds(key, now);
  const last = new Date(end.getTime() - DAY_MS);
  return `${formatDate(start)} - ${formatDate(last)}`;
}

export type WorkflowStatus = "approved" | "awaiting_review" | "draft";
export type ProcessingStatus = "success" | "failed" | "queued" | "processing";

export const WORKFLOW_LABEL: Record<WorkflowStatus, string> = {
  approved: "Approved",
  awaiting_review: "Awaiting Review",
  draft: "Draft",
};

export const PROCESSING_LABEL: Record<ProcessingStatus, string> = {
  success: "Success",
  failed: "Failed",
  queued: "Queued",
  processing: "Processing",
};

export type AiDoctor = {
  id: string;
  name: string;
  specialty: string;
  department: string;
};

export type AiReport = {
  id: string;
  caseRef: string;
  /** null when the job has no linked doctor (unassigned consultation). */
  doctorId: string | null;
  doctorName: string;
  specialty: string;
  department: string;
  createdAt: string;
  workflowStatus: WorkflowStatus;
  processingStatus: ProcessingStatus;
  processingSeconds: number | null;
  failureCategory?: string;
  jobId: string;
  jobStartedAt: string | null;
  jobFinishedAt: string | null;
};

export type AiSummary = {
  total: number;
  approved: number;
  awaiting: number;
  failures: number;
  drafts: number;
  successes: number;
  queued: number;
  processing: number;
  averageSeconds: number;
  /** null when no run completed in the period: there is no honest rate. */
  successRate: number | null;
};

export type DailyPoint = {
  key: string;
  label: string;
  fullLabel: string;
  generated: number;
  approved: number;
  awaiting: number;
  failed: number;
};

export type DoctorRanking = { doctor: AiDoctor; count: number };

export type ServiceState = "operational" | "degraded" | "unavailable" | "unknown";

export const SERVICE_STATE_LABEL: Record<ServiceState, string> = {
  operational: "Operational",
  degraded: "Degraded",
  unavailable: "Unavailable",
  unknown: "Unknown",
};

export type AiServiceHealth = {
  state: ServiceState;
  averageSeconds: number;
  successRate: number | null;
  failedLast24h: number;
  queueLength: number;
  lastUpdated: string;
  successes: number;
  failures: number;
  queued: number;
  processing: number;
};

export type ActivityType =
  | "generated"
  | "approved"
  | "failed"
  | "retry"
  | "health"
  | "maintenance";

export type OperationalActivity = {
  id: string;
  type: ActivityType;
  title: string;
  detail: string;
  occurredAt: string;
  reportId?: string;
};

export type ReportEvent = {
  id: string;
  at: string;
  title: string;
  detail: string;
};

/** "Just now" / "12 minutes ago" / "3 hours ago" / "2 days ago". */
export function relativeActivityTime(occurredAt: string, now = Date.now()) {
  const minutes = Math.max(0, Math.round((now - Date.parse(occurredAt)) / 60_000));
  if (!Number.isFinite(minutes)) return "";
  if (minutes < 1) return "Just now";
  if (minutes < 60) return `${minutes} minutes ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.round(hours / 24);
  return `${days} ${days === 1 ? "day" : "days"} ago`;
}
