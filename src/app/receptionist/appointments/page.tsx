"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { AppointmentsModule } from "@/components/receptionist/appointments/AppointmentsModule";
import { SavedSchedulingWork } from "@/components/receptionist/appointments/SavedSchedulingWork";
import type { ApiAiSchedulingQueueStatus } from "@/lib/api/staff";

const TABS = ["all", "today", "upcoming", "followups", "pending", "queue"] as const;
type TabParam = (typeof TABS)[number];

export default function ReceptionistAppointmentsPage() {
  const router = useRouter();
  const search = useSearchParams();

  const patient = search.get("patient") ?? undefined;
  const doctor = search.get("doctor") ?? undefined;
  const rawTab = search.get("tab");
  const tab = TABS.includes(rawTab as TabParam) ? (rawTab as TabParam) : undefined;

  if (rawTab === "ai-scheduling") return <SavedSchedulingWork key={search.toString()}
    proposalId={search.get("proposal") ?? undefined} appointmentId={search.get("appointment") ?? undefined}
    runId={search.get("run") ?? undefined} initialStatus={search.get("status") as ApiAiSchedulingQueueStatus | null} />;

  return (
    <AppointmentsModule
      key={`${doctor ?? ""}:${patient ?? ""}:${search.get("status") ?? ""}:${search.get("stage") ?? ""}:${search.get("request_mode") ?? ""}`}
      initialPatientId={patient}
      initialTab={tab}
      initialDoctorId={doctor}
      initialStatus={search.get("status") ?? undefined}
      initialFollowUpStage={search.get("stage") ?? undefined}
      initialRequestMode={search.get("request_mode") === "fixed" ? "fixed" : search.get("request_mode") === "flexible" ? "flexible" : undefined}
      onOpen={(id) => router.push(`/receptionist/appointments/${id}`)}
    />
  );
}
