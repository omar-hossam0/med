"use client";

import { useRouter } from "next/navigation";
import { AppointmentsModule } from "@/components/receptionist/appointments/AppointmentsModule";

export default function ReceptionistWaitingQueuePage() {
  const router = useRouter();

  return (
    <AppointmentsModule
      initialTab="queue"
      onOpen={(id) => router.push(`/receptionist/appointments/${id}`)}
    />
  );
}
