/**
 * API DTO → existing UI view-model adapters.
 *
 * The patient pages were built against typed demo fixtures. Rather than rewrite
 * ~15k lines of approved JSX, the containers now hydrate those same view-model
 * shapes from real API responses. Every mapping here is mechanical and
 * lossless: a field the backend does not provide is mapped to the honest empty
 * value the UI already handles (empty string, empty array, `0` where `0` is the
 * true count).
 */
import type {
  DoctorSummary,
  Department as ApiDepartment,
  PatientAppointment,
} from "@/lib/api/patient";
import type { Appointment as UiAppointment } from "@/lib/mock/appointments";
import type {
  LabResult as ApiLabResult,
  LabObservation,
} from "@/lib/api/patient";
import type {
  LabResult as UiLabResult,
  LabObservation as UiLabObservation,
} from "@/lib/mock/medicalRecords";
import type {
  Department as UiDepartment,
  DepartmentIcon,
  DepartmentTone,
  Doctor,
  TimeRange,
} from "@/lib/mock/doctors";

const DEPARTMENT_ICONS: DepartmentIcon[] = [
  "heart",
  "sparkles",
  "baby",
  "bone",
  "plus",
  "brain",
];

const DEPARTMENT_TONES: DepartmentTone[] = [
  "rose",
  "amber",
  "violet",
  "blue",
  "teal",
  "indigo",
];

/** Stable hash so a department always keeps the same icon and tone. */
function hash(value: string) {
  let h = 0;
  for (let i = 0; i < value.length; i += 1) h = (h * 31 + value.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/**
 * The backend returns `weekly` keyed by the string weekday; the UI expects
 * numeric keys (0 = Sunday). Availability windows are real data, so they are
 * passed through unchanged apart from the key type.
 */
function toWeekly(weekly: DoctorSummary["weekly"]): Record<number, TimeRange[]> {
  const result: Record<number, TimeRange[]> = {};
  for (const [key, ranges] of Object.entries(weekly ?? {})) {
    const day = Number(key);
    if (!Number.isInteger(day) || day < 0 || day > 6) continue;
    result[day] = Array.isArray(ranges)
      ? ranges.map((range) => ({ start: range.start, end: range.end }))
      : [];
  }
  return result;
}

export function toUiDoctor(doctor: DoctorSummary): Doctor {
  return {
    id: doctor.id,
    name: doctor.name,
    title: doctor.title,
    specialty: doctor.specialty,
    departmentId: doctor.departmentId ?? "",
    department: doctor.department,
    verified: doctor.verified,
    // No review table exists. These stay 0 and the UI hides the rating block.
    rating: doctor.rating,
    reviews: doctor.reviews,
    years: doctor.years,
    experience: doctor.experience,
    languages: doctor.languages ?? [],
    bio: doctor.bio ?? "",
    tags: doctor.tags ?? [],
    services: doctor.services ?? [],
    clinic: doctor.clinic ?? "",
    address: doctor.address ?? "",
    city: doctor.city ?? "",
    supportsInPerson: doctor.supportsInPerson,
    supportsOnline: doctor.supportsOnline,
    photoUrl: doctor.photoUrl ?? null,
    featured: doctor.featured,
    weekly: toWeekly(doctor.weekly),
    patientReviews: [],
  };
}

export function toUiDepartment(department: ApiDepartment): UiDepartment {
  const seed = hash(department.id || department.name);
  // The backend stores an icon key; unknown keys fall back to a neutral "plus".
  const icon = DEPARTMENT_ICONS.includes(department.icon as DepartmentIcon)
    ? (department.icon as DepartmentIcon)
    : "plus";
  const tone = DEPARTMENT_TONES.includes(department.tone as DepartmentTone)
    ? (department.tone as DepartmentTone)
    : DEPARTMENT_TONES[seed % DEPARTMENT_TONES.length];
  return {
    id: department.id,
    name: department.name,
    icon,
    tone,
    blurb: department.blurb ?? "",
  };
}

export function toUiDepartments(departments: ApiDepartment[]): UiDepartment[] {
  return departments.map(toUiDepartment);
}

export function toUiDoctors(doctors: DoctorSummary[]): Doctor[] {
  return doctors.map(toUiDoctor);
}

/* ------------------------------------------------------------------ */
/* Appointments                                                        */
/* ------------------------------------------------------------------ */

/**
 * API appointment → the view model the approved appointment screens use.
 *
 * `status` stays the coarse tab bucket; `statusLabel` carries the real
 * workflow state so "Awaiting confirmation" is never shown as "Upcoming" only.
 */
export function toUiAppointment(appointment: PatientAppointment): UiAppointment {
  const startsAt = appointment.startsAt
    ? new Date(appointment.startsAt)
    : new Date(appointment.createdAt ?? Date.now());
  return {
    id: appointment.id,
    reference: appointment.reference,
    doctorId: appointment.doctorId,
    doctorName: appointment.doctorName ?? null,
    startsAt,
    durationMinutes: appointment.durationMinutes,
    consultationType: appointment.consultationType,
    status: appointment.status,
    statusLabel: appointment.statusLabel,
    pendingConfirmation: appointment.pendingConfirmation,
    version: appointment.version,
    rawStatus: appointment.rawStatus,
    hasTime: Boolean(appointment.startsAt),
    flexible: appointment.flexible ?? !appointment.startsAt,
    timezone: appointment.timezone,
    location: appointment.location,
    address: appointment.address,
    confirmed: appointment.confirmed,
    progress: appointment.schedulingProgress,
    rescheduledFromId: appointment.rescheduledFromId,
    replacementId: appointment.replacementId,
    relatedVisitId: appointment.relatedVisitId,
    reason: appointment.reason,
    notes: appointment.notes,
    cancellationReason: appointment.cancellationReason,
  };
}

export function toUiAppointments(
  appointments: PatientAppointment[],
): UiAppointment[] {
  return appointments.map(toUiAppointment);
}

/* ------------------------------------------------------------------ */
/* Lab results                                                         */
/* ------------------------------------------------------------------ */

/**
 * The backend lab serializer was designed against this exact UI contract, so
 * the mapping is limited to null → empty-string normalisation. `status` keeps
 * "Pending" for an ordered test with no final analyte.
 */
export function toUiLabResult(lab: ApiLabResult): UiLabResult {
  return {
    id: lab.id,
    name: lab.name,
    date: lab.date,
    facility: lab.facility,
    category: lab.category,
    status: lab.status,
    doctorId: lab.doctorId ?? "",
    relatedVisitId: lab.relatedVisitId,
    specimen: lab.specimen ?? "",
    method: lab.method ?? "",
    collectedAt: lab.collectedAt ?? "",
    reportedAt: lab.reportedAt ?? "",
    notes: lab.notes ?? "",
    results: (lab.results ?? []).map((item) => ({
      name: item.name,
      value: item.value,
      unit: item.unit,
      referenceRange: item.referenceRange,
      status: item.status as UiLabObservation["status"],
    })),
    trends: (lab.trends ?? []) as UiLabResult["trends"],
  };
}

export function toUiLabResults(labs: ApiLabResult[]): UiLabResult[] {
  return labs.map(toUiLabResult);
}
