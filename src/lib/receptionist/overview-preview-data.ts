/**
 * SYNTHETIC design-preview data for the Receptionist Overview.
 *
 * Nothing here is read from PostgreSQL and nothing here is written to it. The
 * numbers reproduce the approved design so the composition can be reviewed;
 * they must be replaced by the Staff API when the Receptionist workspace is
 * wired to the backend.
 *
 * Definitions worth keeping when that happens (they are NOT the same number):
 *  - `checkedIn`     cumulative arrivals today (a person can leave and re-enter)
 *  - `waiting`       people currently seated and waiting
 *  - `inConsultation` people currently inside a consultation room
 *  - `completed`     visits closed today
 * They overlap on purpose in the design preview; the real API must define them
 * as mutually exclusive buckets or the dashboard will double-count.
 */

export type StatTone = "teal" | "blue" | "amber" | "purple";

export type OverviewStat = {
  id: string;
  label: string;
  value: number;
  tone: StatTone;
  href: string;
};

export const OVERVIEW_STATS: OverviewStat[] = [
  { id: "today", label: "Today's Appointments", value: 28, tone: "teal", href: "#appointments" },
  { id: "pending", label: "Pending Requests", value: 6, tone: "blue", href: "#appointments" },
  { id: "checked-in", label: "Checked In", value: 18, tone: "amber", href: "#waiting-queue" },
  { id: "completed", label: "Completed Visits", value: 9, tone: "purple", href: "#appointments" },
];

export type AppointmentStatus = "Checked In" | "Waiting" | "Scheduled" | "In Consultation" | "Completed";

export type PreviewAppointment = {
  id: string;
  time: string;
  patient: string;
  doctor: string;
  visitType: string;
  status: AppointmentStatus;
};

export const TODAY_APPOINTMENTS: PreviewAppointment[] = [
  { id: "a1", time: "09:00 AM", patient: "Amina Saleh", doctor: "Dr. Karim Nasser", visitType: "General Checkup", status: "Checked In" },
  { id: "a2", time: "09:30 AM", patient: "Mostafa Hany", doctor: "Dr. Salma Adel", visitType: "Follow-up", status: "Waiting" },
  { id: "a3", time: "10:00 AM", patient: "Nour Saad", doctor: "Dr. Omar Khaled", visitType: "Consultation", status: "Scheduled" },
  { id: "a4", time: "10:30 AM", patient: "Youssef Amer", doctor: "Dr. Salma Adel", visitType: "General Checkup", status: "Scheduled" },
  { id: "a5", time: "11:00 AM", patient: "Layla Mohamed", doctor: "Dr. Karim Nasser", visitType: "Follow-up", status: "Scheduled" },
];

export type QueueRow = {
  id: string;
  label: string;
  count: number;
  tone: StatTone;
};

export const WAITING_QUEUE: QueueRow[] = [
  { id: "q1", label: "Checked In", count: 18, tone: "teal" },
  { id: "q2", label: "Waiting", count: 7, tone: "amber" },
  { id: "q3", label: "In Consultation", count: 5, tone: "blue" },
  { id: "q4", label: "Completed", count: 9, tone: "purple" },
];

export type ActivityKind = "checkin" | "booking" | "queue" | "completed";

export type PreviewActivity = {
  id: string;
  kind: ActivityKind;
  text: string;
  meta?: string;
  time: string;
};

export const RECENT_ACTIVITY: PreviewActivity[] = [
  { id: "r1", kind: "checkin", text: "Amina Saleh checked in", time: "2 minutes ago" },
  { id: "r2", kind: "booking", text: "New appointment booked for Youssef Amer", time: "9 minutes ago" },
  { id: "r3", kind: "queue", text: "Waiting queue updated", meta: "Nour Saad moved to In Consultation", time: "14 minutes ago" },
  { id: "r4", kind: "completed", text: "Visit completed for Karim Adel", time: "22 minutes ago" },
];

export type DoctorAvailability = "Available" | "In Consultation";

export type PreviewDoctor = {
  id: string;
  name: string;
  specialty: string;
  status: DoctorAvailability;
  photo: string;
};

export const DOCTORS_AVAILABILITY: PreviewDoctor[] = [
  { id: "d1", name: "Dr. Karim Nasser", specialty: "Internal Medicine", status: "Available", photo: "/images/members/kareem_mostafa.png" },
  { id: "d2", name: "Dr. Salma Adel", specialty: "Family Medicine", status: "Available", photo: "/images/members/fatma_adel.png" },
  { id: "d3", name: "Dr. Omar Khaled", specialty: "Cardiology", status: "In Consultation", photo: "/images/members/omar_hassan.png" },
];
