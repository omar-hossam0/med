/**
 * SYNTHETIC preview data for the Receptionist Appointments module.
 *
 * Not read from PostgreSQL, never written to it. Dates are derived from "today"
 * so the calendar and the Today tab stay meaningful — the approved design's
 * January 2025 is illustrative only.
 */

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

export type PreviewPatient = {
  id: string;
  name: string;
  phone: string;
  email: string;
  age: number;
  gender: string;
  lastVisit?: string;
};

export type PreviewDoctor = {
  id: string;
  name: string;
  specialty: string;
  photo: string;
};

export type PreviewAppointment = {
  id: string;
  patientId: string;
  doctorId: string;
  visitType: VisitType;
  date: string; // yyyy-mm-dd
  start: string; // HH:mm
  end: string;
  status: AppointmentStatus;
  reason?: string;
  room?: string;
};

export type TimelineEvent = {
  id: string;
  label: string;
  at: string;
  actor?: string;
  tone: "teal" | "blue" | "amber" | "green" | "red" | "purple";
};

export type PreviewNote = { id: string; body: string; author: string; at: string };

export type FollowUpStage = "Recommended" | "Awaiting Selection" | "Ready to Book" | "Booked" | "Completed";

export type PreviewFollowUp = {
  id: string;
  patientId: string;
  doctorId: string;
  interval: string;
  dueDate: string;
  stage: FollowUpStage;
  proposal?: { date: string; time: string; expiresAt: string };
};

export const PATIENTS: PreviewPatient[] = [
  { id: "p1", name: "Amina Saleh", phone: "(010) 234 5678", email: "amina.saleh@email.com", age: 29, gender: "Female", lastVisit: "Dec 12, 2025" },
  { id: "p2", name: "Mostafa Hany", phone: "(011) 998 2140", email: "mostafa.hany@email.com", age: 41, gender: "Male" },
  { id: "p3", name: "Nour Saad", phone: "(012) 774 3390", email: "nour.saad@email.com", age: 34, gender: "Female" },
  { id: "p4", name: "Youssef Amer", phone: "(015) 220 8811", email: "youssef.amer@email.com", age: 52, gender: "Male" },
  { id: "p5", name: "Layla Mohamed", phone: "(010) 556 1102", email: "layla.mohamed@email.com", age: 27, gender: "Female" },
  { id: "p6", name: "Karim Adel", phone: "(011) 334 7781", email: "karim.adel@email.com", age: 38, gender: "Male" },
];

export const DOCTORS: PreviewDoctor[] = [
  { id: "d1", name: "Dr. Karim Nasser", specialty: "Internal Medicine", photo: "/images/members/kareem_mostafa.png" },
  { id: "d2", name: "Dr. Salma Adel", specialty: "Family Medicine", photo: "/images/members/fatma_adel.png" },
  { id: "d3", name: "Dr. Omar Khaled", specialty: "Cardiology", photo: "/images/members/omar_hassan.png" },
];

export const VISIT_TYPES: VisitType[] = ["General Checkup", "Consultation", "Follow-up"];

const pad = (n: number) => String(n).padStart(2, "0");
export const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const TODAY = iso(new Date());
const dayOffset = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return iso(d);
};

export const APPOINTMENTS: PreviewAppointment[] = [
  { id: "a1", patientId: "p1", doctorId: "d1", visitType: "General Checkup", date: TODAY, start: "09:00", end: "09:30", status: "Checked In", room: "Room 2" },
  { id: "a2", patientId: "p2", doctorId: "d2", visitType: "Follow-up", date: TODAY, start: "09:30", end: "10:00", status: "Waiting", room: "Room 1" },
  { id: "a3", patientId: "p3", doctorId: "d3", visitType: "Consultation", date: TODAY, start: "10:00", end: "10:45", status: "Scheduled", room: "Room 4" },
  { id: "a4", patientId: "p4", doctorId: "d2", visitType: "General Checkup", date: TODAY, start: "10:30", end: "11:00", status: "Scheduled", room: "Room 1" },
  { id: "a5", patientId: "p5", doctorId: "d1", visitType: "Follow-up", date: TODAY, start: "11:00", end: "11:30", status: "Scheduled", room: "Room 2" },
  { id: "a6", patientId: "p6", doctorId: "d1", visitType: "Consultation", date: TODAY, start: "11:30", end: "12:15", status: "Completed", room: "Room 2" },
  { id: "a7", patientId: "p3", doctorId: "d2", visitType: "Consultation", date: dayOffset(1), start: "09:00", end: "09:45", status: "Scheduled", room: "Room 1" },
  { id: "a8", patientId: "p1", doctorId: "d3", visitType: "Follow-up", date: dayOffset(1), start: "13:00", end: "13:30", status: "Scheduled", room: "Room 4" },
  { id: "a9", patientId: "p5", doctorId: "d1", visitType: "General Checkup", date: dayOffset(2), start: "10:00", end: "10:30", status: "Scheduled", room: "Room 2" },
  { id: "a10", patientId: "p2", doctorId: "d3", visitType: "Consultation", date: dayOffset(3), start: "15:00", end: "15:45", status: "Requested", room: "Room 4", reason: "Requested via the patient portal." },
  { id: "a11", patientId: "p4", doctorId: "d1", visitType: "General Checkup", date: dayOffset(4), start: "11:00", end: "11:30", status: "Requested", reason: "Requested via the patient portal." },
  { id: "a12", patientId: "p6", doctorId: "d2", visitType: "Follow-up", date: dayOffset(-2), start: "09:30", end: "10:00", status: "Completed", room: "Room 1" },
];

/** Preview slots — availability is NOT live. */
export const TIME_SLOTS = ["09:00 AM", "09:30 AM", "10:00 AM", "10:30 AM", "11:00 AM", "11:30 AM", "12:00 PM", "01:00 PM", "02:00 PM", "02:30 PM", "03:00 PM", "04:00 PM"];
export const UNAVAILABLE_SLOTS = ["11:00 AM", "02:00 PM"];

export const NOTES: PreviewNote[] = [
  { id: "n1", body: "Patient asked to be seen before 10:00 if a slot opens.", author: "Omar Rashid", at: "Today, 08:12" },
  { id: "n2", body: "Insurance card verified at the front desk.", author: "Omar Rashid", at: "Yesterday, 16:40" },
];

export const TIMELINE: TimelineEvent[] = [
  { id: "t1", label: "Appointment requested", at: "Yesterday, 09:14", actor: "Patient portal", tone: "amber" },
  { id: "t2", label: "Appointment confirmed", at: "Yesterday, 09:40", actor: "Omar Rashid", tone: "blue" },
  { id: "t3", label: "Patient checked in", at: "Today, 08:52", actor: "Front desk", tone: "green" },
];

export const FOLLOW_UPS: PreviewFollowUp[] = [
  { id: "f1", patientId: "p1", doctorId: "d2", interval: "In 2 weeks", dueDate: dayOffset(14), stage: "Ready to Book", proposal: { date: dayOffset(15), time: "10:30 AM", expiresAt: dayOffset(10) } },
  { id: "f2", patientId: "p2", doctorId: "d1", interval: "In 1 month", dueDate: dayOffset(30), stage: "Awaiting Selection" },
  { id: "f3", patientId: "p3", doctorId: "d3", interval: "In 3 weeks", dueDate: dayOffset(21), stage: "Recommended" },
  { id: "f4", patientId: "p5", doctorId: "d1", interval: "In 1 month", dueDate: dayOffset(28), stage: "Booked", proposal: { date: dayOffset(2), time: "10:00 AM", expiresAt: dayOffset(20) } },
  { id: "f5", patientId: "p6", doctorId: "d2", interval: "In 2 weeks", dueDate: dayOffset(-3), stage: "Completed" },
];

export const patientOf = (id: string) => PATIENTS.find((p) => p.id === id);

/**
 * Adds a patient registered in the Patients module (Screen 04) to the
 * booking wizard's in-memory list so the handoff lands on a selected row.
 * Preview only — the array is never persisted.
 */
export function addPreviewPatient(patient: PreviewPatient) {
  if (PATIENTS.some((p) => p.id === patient.id)) return;
  PATIENTS.push(patient);
}

export const doctorOf = (id: string) => DOCTORS.find((d) => d.id === id);
export const appointmentOf = (id: string) => APPOINTMENTS.find((a) => a.id === id);

export function formatDate(value: string) {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

export function formatTime(value: string) {
  const [h, m] = value.split(":").map(Number);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour = h % 12 === 0 ? 12 : h % 12;
  return `${pad(hour)}:${pad(m)} ${suffix}`;
}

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
