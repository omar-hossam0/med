/** Tab keys and URL helpers shared by the consolidated Doctor Dashboard modules. */

export const SCHEDULE_TABS = ["day", "upcoming", "in-progress", "completed", "cancelled", "follow-ups"] as const;
export type ScheduleTab = (typeof SCHEDULE_TABS)[number];

export const CONSULTATION_TABS = ["today", "in-progress", "pending-review", "completed"] as const;
export type ConsultationTab = (typeof CONSULTATION_TABS)[number];

/** Existing patient-profile keys are preserved so old deep links keep working. */
export const PATIENT_TABS = [
  "overview",
  "history",
  "visits",
  "labs",
  "medications",
  "reports",
  "follow-ups",
  "documents",
] as const;
export type PatientTab = (typeof PATIENT_TABS)[number];

export function resolveTab<T extends string>(
  value: string | null | undefined,
  allowed: readonly T[],
  fallback: T,
): T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

export function scheduleUrl(tab: ScheduleTab): string {
  return `/doctor/appointments?tab=${tab}`;
}

export function consultationUrl(tab: ConsultationTab): string {
  return `/doctor/consultation?tab=${tab}`;
}

export function patientTabUrl(patientId: string, tab: PatientTab): string {
  return `/doctor/patients/${encodeURIComponent(patientId)}?tab=${tab}`;
}

/** Review stage deep link into an individual consultation workflow. */
export function consultationReviewUrl(appointmentId: string, step: string): string {
  return `/doctor/consultation/${encodeURIComponent(appointmentId)}?step=${step}`;
}
