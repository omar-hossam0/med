import { Suspense } from "react";
import type { Metadata } from "next";
import { PatientProfileRoute } from "@/components/doctor/patients/PatientProfileRoute";

export const dynamic = "force-dynamic";

// The record is fetched client-side under the doctor's session, so the title
// cannot depend on it without leaking patient identity into server metadata.
export const metadata: Metadata = {
  title: "Patient — Medora",
  description: "Full patient record: overview, medical history, visits, labs, medications and documents.",
};

export default function DoctorPatientProfilePage({ params }: { params: { patientId: string } }) {
  return (
    <Suspense fallback={null}>
      <PatientProfileRoute patientId={params.patientId} />
    </Suspense>
  );
}
