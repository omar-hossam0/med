"use client";

import { useSearchParams } from "next/navigation";
import { PATIENT_TABS, resolveTab } from "@/lib/doctor/navigation";
import { FullPatientProfile } from "./FullPatientProfile";

/** Reads `?tab=` so Overview, Schedule and Consultation can deep-link into a record. */
export function PatientProfileRoute({ patientId }: { patientId: string }) {
  const searchParams = useSearchParams();
  return (
    <FullPatientProfile
      patientId={patientId}
      initialTab={resolveTab(searchParams.get("tab"), PATIENT_TABS, "overview")}
    />
  );
}
