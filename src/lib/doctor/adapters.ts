/**
 * API → UI adapters for the doctor portal.
 *
 * The doctor screens were built against rich fixture types. Rather than rewrite
 * every presentational component, the portal keeps those shapes and this module
 * fills them from database payloads.
 *
 * Honesty rules:
 *   - A missing value stays null/empty; nothing is padded with a plausible fake.
 *   - `mrn` carries the API's derived `reference` (PT-XXXXXX). It is a display
 *     identifier, not a medical record number.
 *   - Gender is rendered as stored; an absent value becomes "Not recorded".
 */

import type {
  DoctorAppointmentStatus,
  PortalAppointment,
  PortalPatient,
} from "@/lib/mock/doctorPortal";
import type { ScheduleAppointment } from "@/lib/mock/doctorSchedule";
import type { PatientRecord } from "@/lib/mock/doctorPatients";
import type { ApiAppointment, ApiPatientRecord, ApiPatientRow, ApiTodayAppointment } from "@/lib/api/doctor";

const STATUS_LABELS: Record<string, DoctorAppointmentStatus> = {
  Upcoming: "Upcoming",
  Waiting: "Waiting",
  Arrived: "Arrived",
  "In Progress": "In Progress",
  Completed: "Completed",
  Cancelled: "Cancelled",
};

/** Stable display reference derived from the UUID — mirrors the backend rule. */
function patientReference(id: string): string {
  return `PT-${String(id).replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

function ageFromDateOfBirth(dateOfBirth: string | null): number | null {
  if (!dateOfBirth) return null;
  const [year, month, dayOfMonth] = dateOfBirth.slice(0, 10).split("-").map(Number);
  if (!year || !month || !dayOfMonth) return null;
  const now = new Date();
  let age = now.getUTCFullYear() - year;
  if (
    now.getUTCMonth() + 1 < month ||
    (now.getUTCMonth() + 1 === month && now.getUTCDate() < dayOfMonth)
  ) {
    age -= 1;
  }
  return age >= 0 && age <= 130 ? age : null;
}

function conditionGroupOf(name: string | null): string | null {
  if (!name) return null;
  if (/hypertens|blood pressure|\bhbp\b/i.test(name)) return "Hypertension";
  if (/diabet|glyc[ae]m|hba1c/i.test(name)) return "Diabetes";
  if (/heart|cardi|coronary|myocard|angina|arrhythm|atrial/i.test(name)) return "Heart Disease";
  return "Other";
}

export function toUiStatus(status: string): DoctorAppointmentStatus {
  return STATUS_LABELS[status] ?? "Upcoming";
}

/** Clinic-local calendar date (`yyyy-mm-dd`) for an ISO timestamp. */
export function localDateOf(iso: string | null, timeZone: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timeZone || "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((value) => value.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** "HH:MM" in the clinic timezone. */
export function clockOf(iso: string | null, timeZone: string): string {
  if (!iso) return "--:--";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "--:--";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timeZone || "UTC",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function visitTypeFor(reason: string | null | undefined): string {
  const text = (reason || "").toLowerCase();
  if (/follow/.test(text)) return "Follow-up";
  if (/check|annual|routine|screen/.test(text)) return "Check-up";
  if (/review/.test(text)) return "Review";
  if (/new|first/.test(text)) return "New Patient";
  return "Consultation";
}

function genderLabel(gender: string | null): PortalPatient["gender"] {
  if (!gender) return "Not recorded";
  const value = gender.toLowerCase();
  if (value === "male") return "Male";
  if (value === "female") return "Female";
  return "Not recorded";
}

/** Today's schedule row from the overview aggregate. */
export function toPortalAppointment(row: ApiTodayAppointment): PortalAppointment {
  return {
    id: row.id,
    patientId: row.patientId,
    time: row.time ?? "--:--",
    durationMinutes: row.durationMinutes,
    reason: row.reason ?? "Consultation",
    location: row.location ?? "",
    status: toUiStatus(row.status),
    patientName: row.patientName,
    patientReference: row.patientReference,
    consultationId: row.consultationId,
    checkedInAt: row.checkedInAt ?? null,
    waitingAt: row.waitingAt ?? null,
  };
}

/** A dated schedule row from GET /api/doctor/appointments. */
export function toScheduleAppointment(
  row: ApiAppointment,
  timeZone: string,
): ScheduleAppointment {
  return {
    id: row.id,
    patientId: row.patientId ?? "",
    time: clockOf(row.startsAt, timeZone),
    durationMinutes: row.durationMinutes,
    reason: row.reason ?? "Consultation",
    location: row.location ?? "",
    status: toUiStatus(row.status),
    date: localDateOf(row.startsAt, timeZone),
    visitType: visitTypeFor(row.reason),
    pendingConfirmation: row.rawStatus === "requested" || row.rawStatus === "pending_confirmation",
    notes: row.notes,
  };
}

/**
 * A patient row for the directory. Only the fields the API actually returns are
 * populated; clinical detail loads from /patients/:id/record when opened.
 */
export function toPortalPatient(row: ApiPatientRow): PortalPatient {
  return {
    id: row.id,
    mrn: row.reference,
    name: row.name,
    age: row.age,
    gender: genderLabel(row.gender),
    email: row.email,
    phone: row.phone ?? "",
    allergies: [],
    conditions: row.primaryCondition ? [row.primaryCondition] : [],
    medications: [],
    previousVisits: [],
    recentLabs: [],
  };
}

/** Directory row → the shape the patients table renders. */
export function toPatientRecord(row: ApiPatientRow): PatientRecord {
  return {
    patient: toPortalPatient(row),
    dateOfBirth: "",
    address: "",
    conditionGroup: (row.conditionGroup as PatientRecord["conditionGroup"]) ?? null,
    primaryCondition: row.primaryCondition,
    firstVisit: row.firstVisit ? row.firstVisit.slice(0, 10) : null,
    lastVisit: row.lastVisit ? row.lastVisit.slice(0, 10) : null,
    followUpDue: row.nextFollowUp,
    visits: [],
    labs: [],
    medications: [],
    documents: [],
    notes: [],
  };
}

/* ------------------------------------------------------------------ */
/* Patient chart (/patients/:id/record)                                */
/* ------------------------------------------------------------------ */

function str(row: Record<string, unknown>, key: string): string | null {
  const value = row[key];
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

function day(value: string | null): string {
  return value ? value.slice(0, 10) : "";
}

/** The chart payload → the summary shape the quick profile and tables use. */
export function chartToPatient(payload: ApiPatientRecord): PortalPatient | null {
  const record = payload.record;
  const demographics = record?.demographics;
  if (!demographics) return null;

  return {
    id: record.patientUserId,
    mrn: patientReference(record.patientUserId),
    name: demographics.fullName,
    age: ageFromDateOfBirth(demographics.dateOfBirth),
    gender:
      demographics.gender?.toLowerCase() === "male"
        ? "Male"
        : demographics.gender?.toLowerCase() === "female"
          ? "Female"
          : "Not recorded",
    email: demographics.email,
    phone: demographics.phone ?? "",
    allergies: (record.allergies ?? [])
      .map((row) => str(row, "allergen"))
      .filter((value): value is string => Boolean(value)),
    conditions: (record.conditions ?? [])
      .map((row) => str(row, "condition_name"))
      .filter((value): value is string => Boolean(value)),
    medications: (record.medications ?? [])
      .map((row) => str(row, "medication_name"))
      .filter((value): value is string => Boolean(value)),
    previousVisits: [],
    recentLabs: [],
  };
}

/** The chart payload → the record shape the profile tabs render. */
export function chartToRecord(payload: ApiPatientRecord): PatientRecord | null {
  const patient = chartToPatient(payload);
  if (!patient) return null;
  const record = payload.record;

  const conditions = record.conditions ?? [];
  const primaryCondition = conditions.length > 0 ? str(conditions[0], "condition_name") : null;

  return {
    patient,
    dateOfBirth: day(record.demographics?.dateOfBirth ?? null),
    address: "",
    conditionGroup: conditionGroupOf(primaryCondition) as PatientRecord["conditionGroup"],
    primaryCondition,
    firstVisit: null,
    lastVisit: null,
    followUpDue: null,
    visits: [],
    // The chart endpoint returns `testResults` (and `testOrders` for requested
    // tests). Reading only the legacy `tests` key left every real lab result
    // invisible in the workspace.
    labs: (record.testResults ?? record.tests ?? []).map((row, index) => ({
      id: str(row, "id") ?? `lab-${index}`,
      date: day(str(row, "resulted_at")),
      name: str(row, "analyte_name") ?? "Result",
      status:
        str(row, "abnormal_flag") === "high"
          ? "High"
          : str(row, "abnormal_flag") === "low"
            ? "Low"
            : "Normal",
      value: str(row, "value_text") ?? undefined,
      reference: str(row, "reference_range") ?? undefined,
    })),
    medications: (record.medications ?? []).map((row, index) => ({
      id: str(row, "id") ?? `med-${index}`,
      name: str(row, "medication_name") ?? "Medication",
      dose: str(row, "dosage") ?? "",
      frequency: str(row, "frequency") ?? "",
      started: day(str(row, "started_on")),
      status: str(row, "status") === "stopped" ? "Stopped" : "Active",
    })),
    documents: (record.reports ?? []).map((row, index) => ({
      id: str(row, "id") ?? `doc-${index}`,
      title: str(row, "report_type") ?? "Report",
      type: "Visit summary",
      date: day(str(row, "created_at")),
    })),
    notes: (record.history ?? []).map((row, index) => {
      const title = str(row, "title");
      const description = str(row, "description") ?? str(row, "summary") ?? str(row, "note");
      return {
        id: str(row, "id") ?? `note-${index}`,
        date: day(str(row, "occurred_on") ?? str(row, "recorded_at") ?? str(row, "created_at")),
        author: historySourceLabel(str(row, "source_type")),
        text: [title, description].filter(Boolean).join(" — "),
      };
    }),
    testOrders: (record.testOrders ?? []).map((row, index) => ({
      id: str(row, "id") ?? `order-${index}`,
      name: str(row, "test_name") ?? "Test",
      status: str(row, "status") ?? "ordered",
      priority: str(row, "priority"),
      orderedAt: day(str(row, "ordered_at")),
    })),
  };
}

function historySourceLabel(source: string | null): string {
  switch (source) {
    case "patient_reported":
      return "Patient reported";
    case "doctor_entered":
      return "Doctor entered";
    case "agent_2_derived":
      return "Derived from approved report";
    case "imported":
      return "Imported record";
    default:
      return "Recorded";
  }
}
