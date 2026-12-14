/**
 * Receptionist UI vocabulary.
 *
 * Types, controlled vocabularies, tone maps and pure formatters only. There is
 * deliberately NO data in this module: every screen is filled from
 * `/api/staff/*` through `src/lib/receptionist/adapters.ts`.
 *
 * The three former `*-preview-data.ts` files mixed these two concerns, which is
 * why deleting the synthetic rows also deleted the vocabulary the components
 * were typed against. This module is the surviving half.
 *
 * Honesty rules for anything added here:
 *   - a controlled vocabulary (GENDERS, VISIT_TYPES, …) is a real set of options
 *     the API validates against, never a fixture row;
 *   - a missing value stays null/empty; nothing is padded with a plausible fake.
 */

/* ------------------------------------------------------------- vocabulary -- */

export type StatTone = "teal" | "blue" | "amber" | "purple";

export type AppointmentStatus =
  | "Requested"
  | "Scheduled"
  | "Checked In"
  | "Waiting"
  | "In Consultation"
  | "Completed"
  | "Cancelled"
  | "No-show"
  | "Rescheduled";

export type VisitType = "General Checkup" | "Consultation" | "Follow-up";

export type PatientStatus = "Active" | "Inactive" | "Pending Activation";

export type Gender = "Female" | "Male" | "Non-binary" | "Prefer not to say";

export type AvatarTone = "blue" | "lavender" | "slate" | "rose";

export type DoctorAvailability = "Available" | "In Consultation";

export type FollowUpStage =
  | "Recommended"
  | "Awaiting Selection"
  | "Ready to Book"
  | "Booked"
  | "Completed";

export type ActivityKind = "checkin" | "booking" | "queue" | "completed";

export const VISIT_TYPES: VisitType[] = ["General Checkup", "Consultation", "Follow-up"];

export const GENDERS: Gender[] = ["Female", "Male", "Non-binary", "Prefer not to say"];

export const PATIENT_STATUSES: PatientStatus[] = ["Active", "Inactive", "Pending Activation"];

/* ----------------------------------------------------------------- shapes -- */

export type ReceptionistPatient = {
  id: string;
  /** Staff-facing code from patient_profiles.patient_code, e.g. "P-10285". */
  patientId: string;
  name: string;
  phone: string;
  email: string;
  /** yyyy-mm-dd, or "" when the patient has not supplied one. */
  dateOfBirth: string;
  gender: Gender | "";
  status: PatientStatus;
  /** Raw account status, used for invitation eligibility. */
  accountStatus: string;
  address?: string;
  /** yyyy-mm-dd */
  registeredAt: string;
  avatarTone: AvatarTone;
  /** Count of appointments on this patient's record; 0 when none. */
  visitCount: number;
  /** ISO timestamp of the most recent completed visit, or null. */
  lastVisitAt: string | null;
  /** True once the patient has completed their own demographic profile. */
  profileCompleted: boolean;
};

export type ReceptionistDoctor = {
  id: string;
  name: string;
  specialty: string;
  /** Null because no doctor photo storage exists; the UI renders initials. */
  photo: string | null;
  title?: string;
  department?: string;
  supportsInPerson?: boolean;
  supportsOnline?: boolean;
};

export type ReceptionistAppointment = {
  id: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  visitType: VisitType;
  /** yyyy-mm-dd in the clinic timezone. */
  date: string;
  /** HH:mm in the clinic timezone. */
  start: string;
  end: string;
  status: AppointmentStatus;
  /** The persisted status, kept so the UI can gate actions on the real state. */
  rawStatus: string;
  reason?: string;
  room?: string;
  /** Optimistic-concurrency token every mutation must echo. */
  version: number;
  /** Human-readable booking reference, e.g. MDR-1A2B3C4D. */
  reference: string;
  consultationType: "In-Person" | "Online";
  location: string | null;
  /** ISO timestamp, or null. */
  checkedInAt: string | null;
  waitingAt: string | null;
  /** Minutes seated in the waiting area; null unless status is Waiting. */
  waitMinutes: number | null;
  internalNotes: string | null;
};

export type AppointmentNote = {
  id: string;
  body: string;
  author: string;
  /** ISO timestamp. */
  at: string;
};

export type TimelineEvent = {
  id: string;
  label: string;
  /** ISO timestamp. */
  at: string;
  actor?: string;
  tone: "teal" | "blue" | "amber" | "green" | "red" | "purple";
};

export type ReceptionistFollowUp = {
  id: string;
  patientId: string;
  patientName: string;
  doctorId: string;
  doctorName: string;
  /** e.g. "In 14 days", or "Not specified". */
  interval: string;
  dueDate: string;
  stage: FollowUpStage;
  recommendation: string;
  proposal?: {
    id: string;
    status: string;
    date: string;
    time: string;
    expiresAt: string;
  };
};

export type ActivityItem = {
  id: string;
  kind: ActivityKind;
  text: string;
  meta?: string;
  /** ISO timestamp. */
  at: string;
};

export type OverviewStat = {
  id: string;
  label: string;
  value: number;
  tone: StatTone;
  href: string;
};

export type QueueRow = {
  id: string;
  label: string;
  count: number;
  tone: StatTone;
};

export type OverviewDoctor = {
  id: string;
  name: string;
  specialty: string;
  status: DoctorAvailability;
  /** Null: no doctor photo storage exists. */
  photo: string | null;
};

/* -------------------------------------------------------------- formatters -- */

const pad = (n: number) => String(n).padStart(2, "0");

export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** yyyy-mm-dd → "Mar 15, 1996". Returns "" for an absent value. */
export function formatDate(value: string | null | undefined) {
  if (!value) return "";
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return "";
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function appointmentDateLabel(appointment: ReceptionistAppointment): string {
  const date = formatDate(appointment.date);
  if (date) return date;
  return appointment.rawStatus === "requested" || appointment.rawStatus === "pending_confirmation"
    ? "Flexible request"
    : "No date recorded";
}

/** yyyy-mm-dd → "March 15, 1996". Returns "" for an absent value. */
export function formatDateLong(value: string | null | undefined) {
  if (!value) return "";
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return "";
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

/** "HH:mm" → "09:30 AM". Returns "" for an absent value. */
export function formatTime(value: string | null | undefined) {
  if (!value) return "";
  const [h, m] = value.slice(0, 5).split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return "";
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${pad(hour)}:${pad(m)} ${suffix}`;
}

export function formatDateTime(value: string | null | undefined, time: string) {
  const date = formatDate(value);
  return date ? `${date} · ${time}` : time;
}

/** Whole years from a yyyy-mm-dd date, or null when it is absent/unusable. */
export function calculateAge(dateOfBirth: string | null | undefined) {
  if (!dateOfBirth) return null;
  const [y, m, d] = dateOfBirth.slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return null;
  const birth = new Date(y, m - 1, d);
  if (Number.isNaN(birth.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const monthDiff = today.getMonth() - birth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) age -= 1;
  return age >= 0 && age <= 130 ? age : null;
}

export function initials(name: string) {
  return name
    .replace(/^Dr\.\s+/i, "")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * ISO timestamp → "14 minutes ago".
 *
 * Relative rather than absolute so the activity feed reads the way the approved
 * design shows it, without inventing a timezone the server did not send.
 */
export function formatRelative(isoTimestamp: string | null | undefined, now = Date.now()) {
  if (!isoTimestamp) return "";
  const then = new Date(isoTimestamp).getTime();
  if (Number.isNaN(then)) return "";
  const seconds = Math.round((now - then) / 1000);
  if (seconds < 45) return "Just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return formatDate(isoTimestamp);
}

/* --------------------------------------------------------------- tone maps -- */

export const AVATAR_TONE: Record<AvatarTone, { bg: string; fg: string }> = {
  blue: { bg: "bg-[#DBEAFE] dark:bg-[#293F60]", fg: "text-[#1D4ED8] dark:text-[#BFDBFE]" },
  lavender: { bg: "bg-[#EDE9FE] dark:bg-[#443E62]", fg: "text-[#6D28D9] dark:text-[#DDD6FE]" },
  slate: { bg: "bg-[#E2E8F0] dark:bg-[#3A4658]", fg: "text-[#475569] dark:text-[#E2E8F0]" },
  rose: { bg: "bg-[#FFE4E6] dark:bg-[#513542]", fg: "text-[#BE123C] dark:text-[#FDA4AF]" },
};

export const PATIENT_STATUS_TONE: Record<PatientStatus, { bg: string; fg: string; dot: string }> = {
  Active: {
    bg: "bg-[#DCFCE7] dark:bg-[#9FE3B8]/15",
    fg: "text-[#166534] dark:text-[#9FE3B8]",
    dot: "bg-[#166534] dark:bg-[#9FE3B8]",
  },
  Inactive: {
    bg: "bg-[#E2E8F0] dark:bg-[#64748B]/25",
    fg: "text-[#475569] dark:text-[#CBD5E1]",
    dot: "bg-[#475569] dark:bg-[#CBD5E1]",
  },
  "Pending Activation": {
    bg: "bg-[#FEF3C7] dark:bg-[#F59E0B]/20",
    fg: "text-[#92400E] dark:text-[#FCD34D]",
    dot: "bg-[#92400E] dark:bg-[#FCD34D]",
  },
};

export const STATUS_TONE: Record<AppointmentStatus, string> = {
  Requested: "amber",
  Scheduled: "blue",
  "Checked In": "green",
  Waiting: "amber",
  "In Consultation": "blue",
  Completed: "purple",
  Cancelled: "red",
  "No-show": "red",
  Rescheduled: "neutral",
};

/**
 * Deterministic avatar tone from a patient id.
 *
 * Presentation only. It must be stable for a given patient so the directory
 * does not reshuffle between renders, and it must not encode anything clinical.
 */
export function avatarToneFor(id: string): AvatarTone {
  const tones: AvatarTone[] = ["blue", "lavender", "slate", "rose"];
  let hash = 0;
  for (let i = 0; i < id.length; i += 1) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return tones[hash % tones.length];
}
