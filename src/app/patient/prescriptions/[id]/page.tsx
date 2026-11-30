"use client";

import { useParams } from "next/navigation";
import { PrescriptionDetail } from "@/components/patient/prescriptions/PrescriptionDetail";
import { patientApi } from "@/lib/api/patient";
import { useResource } from "@/lib/patient/useResource";
import { ErrorPanel } from "@/components/patient/states";
import type {
  Medication,
  PrescriptionRecord,
} from "@/lib/mock/prescriptions";

/**
 * Prescription detail.
 *
 * Fetches `GET /api/patient/prescriptions/:id` for the authenticated patient.
 * A record the patient does not own returns 404 and is shown as unavailable —
 * the demo fixture is no longer consulted on a production route.
 */
export default function PatientPrescriptionDetailPage() {
  const params = useParams<{ id: string }>();
  const id = String(params?.id ?? "");

  const resource = useResource(() => patientApi.getPrescription(id), [id]);

  if (resource.error) {
    return (
      <div className="pt-2">
        <ErrorPanel
          message={
            resource.error.status === 404
              ? "This prescription is not available in your account."
              : resource.error.message
          }
          onRetry={resource.reload}
        />
      </div>
    );
  }

  if (resource.loading || !resource.data) {
    return (
      <div className="space-y-3 pt-2" aria-busy="true" aria-label="Loading prescription">
        <div className="h-7 w-56 animate-pulse rounded-lg bg-[#E9F1F0] dark:bg-surface-muted" />
        <div className="h-28 animate-pulse rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface" />
        <div className="h-64 animate-pulse rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface" />
      </div>
    );
  }

  return (
    <PrescriptionDetail
      prescriptionId={id}
      prescription={resource.data.prescriptionRecord as unknown as PrescriptionRecord}
      medications={resource.data.medications as unknown as Medication[]}
    />
  );
}
