import type { Appointment } from "@/lib/mock/appointments";

export function appointmentProgress(appointment: Appointment) {
  const stage = appointment.progress?.stage ?? (appointment.pendingConfirmation
    ? appointment.hasTime === false ? "request_received" : "awaiting_confirmation"
    : appointment.status === "Cancelled" ? "closed" : "confirmed");
  const labels = {
    request_received: ["Request received", "The clinic is arranging a suitable time. Check here for updates."],
    awaiting_review: ["Awaiting doctor review", "Your doctor is reviewing the scheduling recommendation."],
    awaiting_confirmation: ["Awaiting clinic confirmation", "Reception will confirm the appointment after checking availability."],
    needs_scheduling: ["Another time is being arranged", "The clinic needs to arrange another suitable time. You can also request a time from the available slots."],
    confirmed: ["Appointment confirmed", "Your appointment has been confirmed by the clinic."],
    closed: ["Request closed", "View the status and any replacement appointment in your records."],
  } as const;
  return { stage, label: labels[stage][0], next: labels[stage][1] };
}

export function canRescheduleAppointment(appointment: Appointment) {
  return appointment.rawStatus ? ["requested", "pending_confirmation", "confirmed", "checked_in"].includes(appointment.rawStatus) : appointment.status === "Upcoming";
}

export function canCancelAppointment(appointment: Appointment) {
  return appointment.rawStatus ? ["requested", "pending_confirmation", "confirmed"].includes(appointment.rawStatus) : appointment.status === "Upcoming";
}
