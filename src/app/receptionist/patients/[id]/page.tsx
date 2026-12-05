"use client";

import { useParams, useSearchParams } from "next/navigation";
import { PatientDetails } from "@/components/receptionist/patients/PatientDetails";

export default function ReceptionistPatientDetailsPage() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const tab = search.get("tab") === "appointments" ? "appointments" : "info";

  return <PatientDetails id={typeof params.id === "string" ? params.id : ""} initialTab={tab} />;
}
