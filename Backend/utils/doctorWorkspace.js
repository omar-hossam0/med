/**
 * Pure display helpers for the doctor workspace.
 *
 * Everything here is derived from persisted values only. Nothing invents a
 * clinical fact: when a field has no stored source the helper returns null and
 * the UI renders an honest empty state.
 *
 * `patientReference` is deliberately NOT a medical record number. No MRN column
 * exists in the schema, so the API exposes a stable display reference derived
 * from the patient UUID. It is deterministic, non-sequential and carries no
 * clinical meaning.
 */

const DOCTOR_APPOINTMENT_STATUS = {
  requested: "Upcoming",
  pending_confirmation: "Upcoming",
  confirmed: "Upcoming",
  checked_in: "Waiting",
  // Migration 020. 'waiting' is the patient sitting in the waiting area after
  // check-in; the doctor sees it in the same bucket as checked_in.
  waiting: "Waiting",
  in_progress: "In Progress",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "Cancelled",
  rescheduled: "Upcoming",
};

/** Statuses that still represent a live visit on the doctor's day. */
const LIVE_STATUSES = [
  "requested", "pending_confirmation", "confirmed", "checked_in", "waiting", "in_progress",
];

/** Display order used by the overview status split. */
const STATUS_ORDER = ["Completed", "In Progress", "Waiting", "Upcoming", "Cancelled"];

/**
 * Database status → doctor-facing label.
 *
 * `Arrived` exists in the UI vocabulary but has no persisted state: the schema
 * only records `checked_in`, which maps to `Waiting`.
 */
function toDoctorAppointmentStatus(status) {
  return DOCTOR_APPOINTMENT_STATUS[status] || "Cancelled";
}

/** Stable display reference derived from the UUID: PT-7F3A9C. */
function patientReference(id) {
  const compact = String(id || "").replace(/-/g, "");
  return compact ? `PT-${compact.slice(0, 6).toUpperCase()}` : null;
}

/** Whole years between a DATE value and `at`, or null when the date is unusable. */
function ageFromDateOfBirth(dateOfBirth, at = new Date()) {
  if (!dateOfBirth) return null;
  const iso = String(dateOfBirth).slice(0, 10);
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return null;

  let age = at.getUTCFullYear() - year;
  const monthNow = at.getUTCMonth() + 1;
  if (monthNow < month || (monthNow === month && at.getUTCDate() < day)) age -= 1;
  return age >= 0 && age <= 130 ? age : null;
}

/**
 * Coarse grouping used by the directory's "Primary Condition" filter.
 *
 * This is a display grouping over free-text condition names, not a diagnosis.
 * Anything unrecognised falls into "Other" rather than being hidden.
 */
const CONDITION_PATTERNS = [
  ["Hypertension", /hypertens|blood pressure|\bhbp\b/i],
  ["Diabetes", /diabet|glyc[ae]m|hba1c/i],
  ["Heart Disease", /heart|cardi|coronary|myocard|angina|arrhythm|atrial/i],
];

function conditionGroupOf(conditionName) {
  if (!conditionName) return null;
  for (const [group, pattern] of CONDITION_PATTERNS) {
    if (pattern.test(conditionName)) return group;
  }
  return "Other";
}

/** "HH:MM" in the doctor's clinic timezone, or null. */
function clockInZone(value, timeZone) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timeZone || "UTC",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/** Whole minutes between two timestamps, or the fallback. */
function minutesBetween(start, end, fallback = 30) {
  if (!start || !end) return fallback;
  const from = new Date(start);
  const to = new Date(end);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return fallback;
  const minutes = Math.round((to.getTime() - from.getTime()) / 60000);
  return minutes > 0 ? minutes : fallback;
}

/**
 * Count appointments per doctor-facing status, in display order, with a share
 * of the total. An empty input yields an empty array rather than zeroed rows.
 */
function statusSplit(rawStatuses) {
  if (!Array.isArray(rawStatuses) || rawStatuses.length === 0) return [];
  const counts = new Map();
  for (const raw of rawStatuses) {
    const label = toDoctorAppointmentStatus(raw);
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  const total = rawStatuses.length;
  return STATUS_ORDER.filter((status) => counts.has(status)).map((status) => ({
    status,
    count: counts.get(status),
    percent: Math.round((counts.get(status) / total) * 100),
  }));
}

module.exports = {
  DOCTOR_APPOINTMENT_STATUS,
  LIVE_STATUSES,
  STATUS_ORDER,
  toDoctorAppointmentStatus,
  patientReference,
  ageFromDateOfBirth,
  conditionGroupOf,
  clockInZone,
  minutesBetween,
  statusSplit,
};
