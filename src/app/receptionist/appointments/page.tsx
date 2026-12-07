"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { AppointmentsModule } from "@/components/receptionist/appointments/AppointmentsModule";

const TABS = ["all", "today", "upcoming", "followups", "pending", "queue"] as const;
type TabParam = (typeof TABS)[number];

export default function ReceptionistAppointmentsPage() {
  const router = useRouter();
  const search = useSearchParams();

  const patient = search.get("patient") ?? undefined;
  const doctor = search.get("doctor") ?? undefined;
  const rawTab = search.get("tab");
  const tab = TABS.includes(rawTab as TabParam) ? (rawTab as TabParam) : undefined;

  return (
    <AppointmentsModule
      initialPatientId={patient}
      initialTab={tab}
      initialDoctorId={doctor}
      onOpen={(id) => router.push(`/receptionist/appointments/${id}`)}
    />
  );
}
