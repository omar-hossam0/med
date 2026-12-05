"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CalendarClock, Clock3, ShieldCheck, Users } from "lucide-react";
import { DoctorCard } from "@/components/doctor/overview/OverviewSections";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import { patientTabUrl } from "@/lib/doctor/navigation";
import type { DoctorFollowUp } from "@/lib/consultation/selectors";
import { formatPortalDate, getPortalPatient } from "@/lib/mock/doctorPortal";
import { cn } from "@/lib/cn";

const SUMMARIES = [
  { key: "Awaiting Review", label: "Pending Recommendations", icon: Clock3, tone: "text-[#C77A0A] dark:text-[#FCD34D]" },
  { key: "Awaiting Patient Selection", label: "Awaiting Patient Selection", icon: Users, tone: "text-[#3B6EF6] dark:text-[#BFDBFE]" },
  { key: "Awaiting Confirmation", label: "Awaiting Confirmation", icon: ShieldCheck, tone: "text-[#8B5CF6] dark:text-[#DDD6FE]" },
  { key: "Scheduled", label: "Scheduled Follow-ups", icon: CalendarClock, tone: "text-[#0A9189] dark:text-[#F4F8F5]" },
] as const;

function statusTone(status: DoctorFollowUp["status"]): string {
  switch (status) {
    case "Scheduled":
      return "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-[#F4F8F5]";
    case "Declined":
      return "bg-[#FDECEF] dark:bg-[#E5484D]/20 text-[#E5484D] dark:text-[#FFC9D1]";
    case "Awaiting Review":
      return "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D]";
    default:
      return "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE]";
  }
}

export function FollowUpsTab({ followUps }: { followUps: DoctorFollowUp[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<DoctorFollowUp | null>(null);

  return (
    <div className="mt-2.5 space-y-3">
      <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {SUMMARIES.map((summary) => {
          const Icon = summary.icon;
          return (
            <DoctorCard key={summary.key} className="p-3">
              <div className="flex items-center gap-2">
                <span className={cn("grid h-7 w-7 place-items-center rounded-lg bg-[#F5FAFA] dark:bg-surface-muted", summary.tone)}>
                  <Icon size={13} aria-hidden />
                </span>
                <div>
                  <p className="text-[15px] font-bold leading-none text-[#0F2D4A] dark:text-foreground">
                    {followUps.filter((item) => item.status === summary.key).length}
                  </p>
                  <p className="mt-0.5 text-[10px] text-[#8A9AAA] dark:text-foreground-muted">
                    {summary.label}
                  </p>
                </div>
              </div>
            </DoctorCard>
          );
        })}
      </div>

      <DoctorCard className="p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
            Follow-up Recommendations
          </h2>
          <p className="text-[11.5px] text-[#9AA9B8] dark:text-foreground-muted">
            Recommendations are not bookings. Confirmed follow-ups use the existing appointment workflow.
          </p>
        </div>

        {followUps.length === 0 ? (
          <div className="py-10 text-center">
            <p className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
              No follow-up recommendations recorded
            </p>
            <p className="mt-1 text-[12.5px] text-[#8A9AAA] dark:text-foreground-muted">
              Recommendations created in the Consultation Workspace appear here.
            </p>
          </div>
        ) : (
          <div className="mt-2.5 overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead>
                <tr className="border-b border-[#EDF3F3] dark:border-border text-[11.5px] font-semibold uppercase tracking-[0.04em] text-[#5B6B7C] dark:text-foreground-secondary">
                  <th className="px-3 py-2.5 font-semibold">Patient</th>
                  <th className="px-3 py-2.5 font-semibold">Reason</th>
                  <th className="px-3 py-2.5 font-semibold">Recommended</th>
                  <th className="px-3 py-2.5 font-semibold">Appointment</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {followUps.map((item) => {
                  const patient = getPortalPatient(item.patientId);
                  return (
                    <tr key={item.id} className="border-b border-[#F5F9F9] dark:border-border text-[12.5px] text-[#33475B] dark:text-foreground">
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => router.push(patientTabUrl(item.patientId, "follow-ups"))}
                          className="font-semibold text-[#0F2D4A] dark:text-foreground hover:underline"
                        >
                          {patient?.name ?? "Patient unavailable"}
                        </button>
                        <span className="block text-[11.5px] text-[#9AA9B8] dark:text-foreground-muted">
                          {patient?.mrn ?? "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">{item.reason}</td>
                      <td className="px-3 py-2.5">
                        {item.recommendedDate ? formatPortalDate(item.recommendedDate) : `${item.intervalWeeks} weeks`}
                      </td>
                      <td className="px-3 py-2.5">{item.appointment ?? "Not selected"}</td>
                      <td className="px-3 py-2.5">
                        <span className={cn("rounded-full px-2 py-[2px] text-[10px] font-semibold", statusTone(item.status))}>
                          {item.status}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setSelected(item)}
                          className="rounded-full px-2.5 py-1 text-[11.5px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] hover:bg-[#F5FAFA] dark:hover:bg-surface-hover"
                        >
                          View Details
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </DoctorCard>

      <DoctorOverlay
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        title="Follow-up Details"
        description="Recommendation and appointment proposal status"
        variant="sheet"
        footer={
          selected ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => router.push(patientTabUrl(selected.patientId, "follow-ups"))}
                className="rounded-full border border-[#E6EFEE] dark:border-border px-3 py-2 text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground"
              >
                View Patient Profile
              </button>
              <button
                type="button"
                onClick={() =>
                  router.push(`/doctor/consultation/${selected.appointmentId}?step=follow-up`)
                }
                className="rounded-full bg-[#0A9189] dark:bg-primary px-3 py-2 text-[12.5px] font-semibold text-white dark:text-primary-foreground"
              >
                Open Related Consultation
              </button>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-3 text-[12.5px]">
            <p className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">
              {getPortalPatient(selected.patientId)?.name ?? "Patient unavailable"}
            </p>
            {[
              ["Reason", selected.reason],
              ["Interval", `${selected.intervalWeeks} weeks`],
              ["Recommended date", selected.recommendedDate ? formatPortalDate(selected.recommendedDate) : "Not recorded"],
              ["Appointment", selected.appointment ?? "No appointment selected"],
              ["Status", selected.status],
              ["Source", selected.source],
            ].map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3 border-b border-border pb-2">
                <span className="text-[#8A9AAA] dark:text-foreground-muted">{label}</span>
                <span className="text-right font-medium text-[#0F2D4A] dark:text-foreground">{value}</span>
              </div>
            ))}
            <p className="text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
              A proposed slot is not a confirmed appointment. Patient selection and staff
              confirmation remain separate steps.
            </p>
          </div>
        ) : null}
      </DoctorOverlay>
    </div>
  );
}
