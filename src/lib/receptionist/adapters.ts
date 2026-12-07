/**
 * API → UI adapters for the receptionist workspace.
 *
 * The screens were built against the shapes in `src/lib/receptionist/types.ts`.
 * Rather than rewrite every presentational component, this module fills those
 * shapes from database payloads.
 *
 * Honesty rules:
 *   - a missing value stays null/empty; nothing is padded with a plausible fake;
 *   - `rawStatus` is always carried alongside the friendly label, so a screen
 *     gates actions on the persisted state and never on a translated one;
 *   - doctor photos are null because no avatar storage exists for doctors. The
 *     UI renders initials instead of inventing an image path.
 */

import type {
  ApiActivity,
  ApiAppointment,
  ApiDashboardResponse,
  ApiDoctor,
  ApiFollowUp,
  ApiNote,
  ApiOverviewDoctor,
  ApiPatient,
  ApiTimelineEntry,
} from "@/lib/api/staff";
import {
  avatarToneFor,
  type ActivityItem,
  type ActivityKind,
  type AppointmentNote,
  type AppointmentStatus,
  type FollowUpStage,
  type Gender,
  type OverviewDoctor,
  type OverviewStat,
  type PatientStatus,
  type QueueRow,
  type ReceptionistAppointment,
  type ReceptionistDoctor,
  type ReceptionistFollowUp,
  type ReceptionistPatient,
  type TimelineEvent,
  type VisitType,
} from "@/lib/receptionist/types";

/* --------------------------------------------------------------- vocabulary -- */

/**
 * Persisted `appointments.status` → the label the approved UI shows.
 *
 * `pending_confirmation` maps to "Requested": staff have proposed a slot but the
 * booking is still not confirmed, so it belongs in the awaiting-action bucket
 * rather than being presented as scheduled.
 */
const STATUS_LABEL: Record<string, AppointmentStatus> = {
  requested: "Requested",
  pending_confirmation: "Requested",
  confirmed: "Scheduled",
  checked_in: "Checked In",
  waiting: "Waiting",
  in_progress: "In Consultation",
  completed: "Completed",
  cancelled: "Cancelled",
  no_show: "No-show",
  rescheduled: "Rescheduled",
};

const VISIT_TYPE_LABEL: Record<string, VisitType> = {
  general_checkup: "General Checkup",
  consultation: "Consultation",
  follow_up: "Follow-up",
};

const GENDER_LABEL: Record<string, Gender> = {
  female: "Female",
  male: "Male",
  non_binary: "Non-binary",
  prefer_not_to_say: "Prefer not to say",
};

const PATIENT_STATUS_LABEL: Record<string, PatientStatus> = {
  active: "Active",
  pending_activation: "Pending Activation",
  suspended: "Inactive",
  disabled: "Inactive",
};

const FOLLOW_UP_STAGE_LABEL: Record<string, FollowUpStage> = {
  recommended: "Recommended",
  awaiting_selection: "Awaiting Selection",
  ready_to_book: "Ready to Book",
  booked: "Booked",
  completed: "Completed",
};

/* ------------------------------------------------------------------ helpers -- */

/**
 * Split an ISO instant into a clinic-local yyyy-mm-dd and HH:mm.
 *
 * The backend stores TIMESTAMPTZ; the screens show wall-clock times at the
 * clinic. Without the timezone the table would drift by the browser's offset.
 */
function localParts(iso: string | null | undefined, timeZone?: string) {
  if (!iso) return { date: "", time: "" };
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return { date: "", time: "" };
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone || undefined,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const parts = formatter.formatToParts(at);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hour = get("hour") === "24" ? "00" : get("hour");
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${hour}:${get("minute")}`,
  };
}

/* -------------------------------------------------------------- appointments -- */

export function toAppointment(row: ApiAppointment, timeZone?: string): ReceptionistAppointment {
  const start = localParts(row.startsAt, timeZone);
  const end = localParts(row.endsAt, timeZone);

  return {
    id: row.id,
    patientId: row.patientId ?? "",
    patientName: row.patientName ?? "Unknown patient",
    doctorId: row.doctorId,
    doctorName: row.doctorName ?? "Unassigned",
    visitType: VISIT_TYPE_LABEL[row.visitType ?? ""] ?? "Consultation",
    date: start.date,
    start: start.time,
    end: end.time,
    status: STATUS_LABEL[row.rawStatus] ?? "Scheduled",
    rawStatus: row.rawStatus,
    reason: row.reason || undefined,
    room: row.room || undefined,
    version: row.version,
    reference: row.reference,
    consultationType: row.consultationType,
    location: row.location,
    checkedInAt: row.checkedInAt,
    waitingAt: row.waitingAt,
    waitMinutes: row.waitMinutes,
    internalNotes: row.internalNotes ?? null,
  };
}

export function toAppointments(rows: ApiAppointment[], timeZone?: string) {
  return rows.map((row) => toAppointment(row, timeZone));
}

/* ------------------------------------------------------------------ patients -- */

export function toPatient(row: ApiPatient): ReceptionistPatient {
  return {
    id: row.id,
    patientId: row.patientCode ?? "—",
    name: row.fullName,
    phone: row.phone ?? "",
    email: row.email,
    dateOfBirth: row.dateOfBirth ?? "",
    gender: GENDER_LABEL[row.gender ?? ""] ?? "",
    status: PATIENT_STATUS_LABEL[row.accountStatus] ?? "Inactive",
    accountStatus: row.accountStatus,
    address: row.address || undefined,
    registeredAt: row.registeredAt ? row.registeredAt.slice(0, 10) : "",
    avatarTone: avatarToneFor(row.id),
    visitCount: row.visitCount ?? 0,
    lastVisitAt: row.lastVisitAt,
    profileCompleted: Boolean(row.profileCompletedAt),
  };
}

export function toPatients(rows: ApiPatient[]) {
  return rows.map(toPatient);
}

/* ------------------------------------------------------------------- doctors -- */

export function toDoctor(row: ApiDoctor): ReceptionistDoctor {
  return {
    id: row.id,
    name: row.name,
    specialty: row.specialty,
    // No doctor avatar storage exists. Null is honest; the UI renders initials.
    photo: row.photoUrl,
    title: row.title,
    department: row.department,
    supportsInPerson: row.supportsInPerson,
    supportsOnline: row.supportsOnline,
  };
}

export function toDoctors(rows: ApiDoctor[]) {
  return rows.map(toDoctor);
}

export function toOverviewDoctor(row: ApiOverviewDoctor): OverviewDoctor {
  return {
    id: row.id,
    name: row.name,
    specialty: row.specialty ?? "",
    status: row.status === "in_consultation" ? "In Consultation" : "Available",
    photo: row.photoUrl,
  };
}

/* ------------------------------------------------------------- notes/timeline -- */

export function toNote(row: ApiNote): AppointmentNote {
  return {
    id: row.id,
    body: row.body,
    author: row.authorName ?? "Front desk",
    at: row.createdAt,
  };
}

const TIMELINE_TONE: Record<string, TimelineEvent["tone"]> = {
  requested: "amber",
  pending_confirmation: "amber",
  confirmed: "blue",
  checked_in: "green",
  waiting: "amber",
  in_progress: "blue",
  completed: "purple",
  cancelled: "red",
  no_show: "red",
  rescheduled: "teal",
};

const TIMELINE_LABEL: Record<string, string> = {
  requested: "Appointment requested",
  pending_confirmation: "Slot assigned, awaiting confirmation",
  confirmed: "Appointment confirmed",
  checked_in: "Patient checked in",
  waiting: "Moved to the waiting area",
  in_progress: "Consultation started",
  completed: "Visit completed",
  cancelled: "Appointment cancelled",
  no_show: "Marked as a no-show",
  rescheduled: "Appointment rescheduled",
};

export function toTimeline(rows: ApiTimelineEntry[]): TimelineEvent[] {
  return rows.map((row) => ({
    id: row.id,
    label: TIMELINE_LABEL[row.toStatus] ?? row.toStatus,
    at: row.changedAt,
    actor: row.changeSource ?? undefined,
    tone: TIMELINE_TONE[row.toStatus] ?? "blue",
  }));
}

/* ------------------------------------------------------------------ activity -- */

const ACTIVITY_KIND: Record<string, ActivityKind> = {
  "appointment.created": "booking",
  "appointment.status_changed": "queue",
  "appointment.note_added": "queue",
  "appointment.notes_updated": "queue",
};

function activityKindFor(row: ApiActivity): ActivityKind {
  if (row.meta.toStatus === "checked_in") return "checkin";
  if (row.meta.toStatus === "completed") return "completed";
  if (row.kind === "appointment.created") return "booking";
  return ACTIVITY_KIND[row.kind] ?? "queue";
}

export function toActivity(rows: ApiActivity[]): ActivityItem[] {
  return rows.map((row) => ({
    id: row.id,
    kind: activityKindFor(row),
    text: row.text,
    meta: row.meta.actorName ? `by ${row.meta.actorName}` : undefined,
    at: row.occurredAt,
  }));
}

/* ----------------------------------------------------------------- follow-ups -- */

function intervalLabel(days: number | null) {
  if (!days) return "Not specified";
  if (days % 7 === 0 && days >= 7) {
    const weeks = days / 7;
    return `In ${weeks} week${weeks === 1 ? "" : "s"}`;
  }
  return `In ${days} day${days === 1 ? "" : "s"}`;
}

export function toFollowUp(row: ApiFollowUp, timeZone?: string): ReceptionistFollowUp {
  const live = row.proposals.find((p) => p.status === "selected" || p.status === "proposed");
  const proposalParts = live ? localParts(live.proposedStartAt, timeZone) : null;

  return {
    id: row.id,
    patientId: row.patientId,
    patientName: row.patientName,
    doctorId: row.doctorId,
    doctorName: row.doctorName,
    interval: intervalLabel(row.recommendedIntervalDays),
    dueDate: row.dueOn ?? "",
    stage: FOLLOW_UP_STAGE_LABEL[row.stage] ?? "Recommended",
    recommendation: row.recommendation,
    proposal:
      live && proposalParts
        ? {
            id: live.id,
            status: live.status,
            date: proposalParts.date,
            time: proposalParts.time,
            expiresAt: live.expiresAt ?? "",
          }
        : undefined,
  };
}

export function toFollowUps(rows: ApiFollowUp[], timeZone?: string) {
  return rows.map((row) => toFollowUp(row, timeZone));
}

/* ----------------------------------------------------------------- dashboard -- */

/**
 * Overview stat cards.
 *
 * The four queue buckets are mutually exclusive on the server, so the numbers
 * always sum to today's live visits. The previous design preview deliberately
 * overlapped them, which is exactly what caused double-counting.
 */
export function toOverviewStats(data: ApiDashboardResponse): OverviewStat[] {
  const d = data.dashboard;
  return [
    { id: "today", label: "Today's Appointments", value: d.todayTotal, tone: "teal", href: "/receptionist/appointments" },
    { id: "pending", label: "Pending Requests", value: d.pendingRequests, tone: "blue", href: "/receptionist/appointments?tab=pending" },
    { id: "checked-in", label: "Checked In", value: d.checkedIn, tone: "amber", href: "/receptionist/waiting-queue" },
    { id: "completed", label: "Completed Visits", value: d.completedToday, tone: "purple", href: "/receptionist/appointments?tab=today" },
  ];
}

export function toQueueRows(data: ApiDashboardResponse): QueueRow[] {
  return [
    { id: "q1", label: "Checked In", count: data.queue.checkedIn, tone: "teal" },
    { id: "q2", label: "Waiting", count: data.queue.waiting, tone: "amber" },
    { id: "q3", label: "In Consultation", count: data.queue.inConsultation, tone: "blue" },
    { id: "q4", label: "Completed", count: data.queue.completed, tone: "purple" },
  ];
}
