"use client";

import { useParams } from "next/navigation";
import { LabResultDetail } from "@/components/patient/lab-results/LabResultDetail";
import { patientApi } from "@/lib/api/patient";
import { toUiLabResult } from "@/lib/patient/adapters";
import { useResource } from "@/lib/patient/useResource";
import { ErrorPanel } from "@/components/patient/states";

/**
 * Lab result detail.
 *
 * The page used to resolve its record from the demo fixture at render time.
 * It is now a client component that fetches `GET /api/patient/lab-results/:id`;
 * a record the patient does not own returns 404 from the backend and is shown
 * as "not available" — never as demo data.
 */
export default function PatientLabResultDetailPage() {
  const params = useParams<{ id: string }>();
  const id = String(params?.id ?? "");

  const resource = useResource(() => patientApi.getLabResult(id), [id]);

  if (resource.error) {
    return (
      <div className="pt-2">
        <ErrorPanel
          message={
            resource.error.status === 404
              ? "This lab result is not available in your account."
              : resource.error.message
          }
          onRetry={resource.reload}
        />
      </div>
    );
  }

  if (resource.loading || !resource.data) {
    return (
      <div className="space-y-3 pt-2" aria-busy="true" aria-label="Loading lab result">
        <div className="h-7 w-52 animate-pulse rounded-lg bg-[#E9F1F0] dark:bg-surface-muted" />
        <div className="h-24 animate-pulse rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface" />
        <div className="h-64 animate-pulse rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface" />
      </div>
    );
  }

  return <LabResultDetail lab={toUiLabResult(resource.data.labResult)} labId={id} />;
}
