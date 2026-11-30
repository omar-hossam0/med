/**
 * Pure appointment helpers shared by the consultation workspace.
 *
 * These replace the fixture helpers that used to live in `lib/mock`; they
 * contain no data, only formatting and the status vocabulary the backend
 * actually produces.
 */

import type { DoctorAppointmentStatus, PortalAppointment } from "@/lib/mock/doctorPortal";

/** Statuses where clinical work may exist or may begin. */
export const CONSULTATION_STATUSES: DoctorAppointmentStatus[] = [
  "Waiting",
  "In Progress",
  "Completed",
  "Upcoming",
];

/** The visit can only start after reception checks the patient in. */
export function canStartVisit(appointment: PortalAppointment): boolean {
  return appointment.status === "Waiting";
}

export function isActiveVisit(appointment: PortalAppointment): boolean {
  return appointment.status === "In Progress";
}

export function isFinishedVisit(appointment: PortalAppointment): boolean {
  return appointment.status === "Completed";
}

/** "HH:MM" 24h → "h:mm AM/PM". */
export function formatClock(time: string): string {
  const [hours, minutes] = time.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return time;
  const suffix = hours >= 12 ? "PM" : "AM";
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return `${hour12}:${String(minutes).padStart(2, "0")} ${suffix}`;
}
