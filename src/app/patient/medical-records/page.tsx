import type { Metadata } from "next";
import { Suspense } from "react";
import { MedicalRecordsModule } from "@/components/patient/medical-records/MedicalRecordsModule";

export const metadata: Metadata = {
  title: "Medical Records — Medora",
  description:
    "Review your Medora medical history: visits, prescriptions, lab results, imaging, medical reports and documents shared by your care team.",
};

export default function PatientMedicalRecordsPage() {
  return <Suspense fallback={<p role="status" className="text-foreground-secondary">Loading medical records…</p>}><MedicalRecordsModule /></Suspense>;
}
