"use client";

import { CalendarClock, ClipboardList, Stethoscope } from "lucide-react";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import { formatClock } from "@/lib/mock/doctorPortal";
import { eligibleAppointmentFor, type PatientRecord } from "@/lib/mock/doctorPatients";

/**
 * Consultation handoff confirmation.
 *
 * A consultation must be attached to an eligible appointment, so when the
 * patient has none today the confirm action is disabled and explains why rather
 * than inventing a visit.
 */
export function StartConsultationDialog({
  record,
  onClose,
  onConfirm,
  onOpenSchedule,
}: {
  record: PatientRecord | null;
  onClose: () => void;
  onConfirm: (appointmentId: string) => void;
  onOpenSchedule: () => void;
}) {
  const appointment = record ? eligibleAppointmentFor(record.patient.id) : undefined;

  return (
    <DoctorOverlay
      open={Boolean(record)}
      onClose={onClose}
      variant="dialog"
      title="Start Consultation"
      description="Begin a new in-person consultation with the selected patient."
      footer={
        record ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={onClose}
              className="h-10 flex-1 rounded-full border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground transition hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:bg-[#F8FCFB] dark:hover:bg-surface-hover dark:bg-surface-muted"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!appointment}
              onClick={() => appointment && onConfirm(appointment.id)}
              className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-[#0A9189] dark:bg-primary text-[12.5px] font-semibold text-white dark:text-primary-foreground shadow-[0_12px_26px_-16px_rgba(10,145,137,0.9)] transition hover:bg-[#087F78] dark:hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-[#C3CFDA] disabled:shadow-none"
            >
              <Stethoscope size={14} aria-hidden />
              Start Consultation
            </button>
          </div>
        ) : null
      }
    >
      {record ? (
        <div className="space-y-3.5">
          <div className="flex flex-col items-center text-center">
            <span className="grid h-[74px] w-[74px] place-items-center rounded-full bg-[#E7FBF8] dark:bg-primary/20 dark:bg-primary/20 text-[#0A9189] dark:text-[#F4F8F5]">
              <span className="grid h-[54px] w-[54px] place-items-center rounded-full border border-[#C9EEE7]">
                <Stethoscope size={26} aria-hidden />
              </span>
            </span>
            <p className="mt-3 max-w-[340px] text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
              You are about to start a new consultation with{" "}
              <span className="font-semibold text-[#0F2D4A] dark:text-foreground">{record.patient.name}</span> (MRN:{" "}
              {record.patient.mrn}).
            </p>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl bg-[#EAFBF7] dark:bg-primary/20 p-3">
            <ClipboardList size={16} aria-hidden className="mt-[1px] shrink-0 text-[#0A9189] dark:text-[#F4F8F5]" />
            <p className="text-[12.5px] leading-relaxed text-[#33475B] dark:text-foreground">
              This will open the Consultation Workspace to document the visit, review history, and
              add clinical notes.
            </p>
          </div>

          {appointment ? (
            <div className="flex items-center gap-2 rounded-xl border border-[#E6EFEE] dark:border-border px-3 py-2 text-[12px] text-[#4A5C6E] dark:text-foreground-secondary">
              <CalendarClock size={12} aria-hidden className="shrink-0 text-[#0A9189] dark:text-[#F4F8F5]" />
              <span className="min-w-0 flex-1 truncate">
                Linked appointment · {formatClock(appointment.time)} · {appointment.reason}
              </span>
              <span className="shrink-0 rounded-full bg-[#EAFBF7] dark:bg-primary/20 px-2 py-[2px] text-[11.5px] font-semibold text-[#0A9189] dark:text-[#F4F8F5]">
                {appointment.status}
              </span>
            </div>
          ) : (
            <div className="rounded-xl border border-[#F7E4BF] dark:border-[#FBBF24]/35 bg-[#FFF8EC] dark:bg-[#D98A0B]/20 px-3 py-2.5">
              <p className="text-[12.5px] font-semibold text-[#A9740A] dark:text-[#FCD34D]">
                No eligible appointment today
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-[#8A6A1E] dark:text-[#FCD34D]">
                A consultation must be linked to a scheduled visit. Book or check in this patient
                from My Schedule first.
              </p>
              <button
                type="button"
                onClick={onOpenSchedule}
                className="mt-2 rounded-full bg-white dark:bg-surface px-3 py-1.5 text-[12px] font-semibold text-[#A9740A] dark:text-[#FCD34D] transition hover:bg-[#FFFDF8] dark:hover:bg-[#D98A0B]/25"
              >
                Open My Schedule
              </button>
            </div>
          )}

          <p className="text-[12px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
            Demo session: starting a consultation only changes the in-browser appointment status. No
            clinical record is written to the database in this phase.
          </p>
        </div>
      ) : null}
    </DoctorOverlay>
  );
}
