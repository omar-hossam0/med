import type { Metadata } from "next";
import { Suspense } from "react";
import { AppointmentsModule } from "@/components/patient/appointments/AppointmentsModule";

export const metadata: Metadata = {
  title: "Appointments — Medora",
  description:
    "Manage your Medora appointments: view upcoming, completed and cancelled visits, book a new appointment, reschedule, or cancel an eligible booking.",
};

export default function PatientAppointmentsPage() {
  return <Suspense fallback={<p role="status" className="text-foreground-secondary">Loading appointments…</p>}><AppointmentsModule /></Suspense>;
}
