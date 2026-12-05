"use client";

import { useParams, useRouter } from "next/navigation";
import { AppointmentDetailsView } from "@/components/receptionist/appointments/DetailsView";

export default function ReceptionistAppointmentDetailsPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  return (
    <AppointmentDetailsView
      id={typeof params.id === "string" ? params.id : "a1"}
      onBack={() => router.push("/receptionist/appointments")}
    />
  );
}
