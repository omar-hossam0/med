"use client";

import { useSearchParams } from "next/navigation";
import { FullPatientProfile } from "./FullPatientProfile";

/**
 * Reads `?tab=` and `?section=` so Overview, Schedule and Consultation can
 * deep-link into a record. Legacy tab keys (labs, reports, documents,
 * medications) are mapped inside the workspace so old links keep working.
 */
export function PatientProfileRoute({ patientId }: { patientId: string }) {
  const searchParams = useSearchParams();
  return (
    <FullPatientProfile
      patientId={patientId}
      initialTab={searchParams.get("tab") ?? "overview"}
      initialSection={searchParams.get("section")}
    />
  );
}
