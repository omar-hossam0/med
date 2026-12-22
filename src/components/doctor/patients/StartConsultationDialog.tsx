"use client";

import { CalendarClock, ClipboardList, Stethoscope } from "lucide-react";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import { formatClock, type PortalAppointment } from "@/lib/mock/doctorPortal";

/**
 * Consultation start confirmation.
 *
 * A consultation must be attached to an appointment the patient has checked in
 * for, so the dialog receives the real appointment from the doctor's schedule.
 * When there is none, the confirm action is disabled and explains why instead
 * of inventing a visit.
 */
export function StartConsultationDialog({
  open,
  patientName,
  patientReference,
  appointment,
  starting,
  onClose,
  onConfirm,
  onOpenSchedule,
}: {
  open: boolean;
  patientName: string;
  patientReference: string;
  /** The checked-in appointment today, when one exists. */
  appointment: PortalAppointment | null;
  starting?: boolean;
  onClose: () => void;
  onConfirm: (appointmentId: string) => void;
  onOpenSchedule: () => void;
}) {
  return (
    <DoctorOverlay
      open={open}
      onClose={onClose}
      variant="dialog"
      title="Start Consultation"
      description="Begin the consultation for a patient reception has checked in."
      footer={
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={onClose}
            className="h-10 flex-1 rounded-full border border-[#E6EFEE] bg-white text-[12.5px] font-semibold text-[#0F2D4A] transition hover:border-[#BFE8E2] hover:bg-[#F8FCFB] dark:border-border dark:bg-surface dark:text-foreground dark:hover:border-primary/50 dark:hover:bg-surface-hover"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!appointment || starting}
            onClick={() => appointment && onConfirm(appointment.id)}
            className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-[#0A9189] text-[12.5px] font-semibold text-white shadow-[0_12px_26px_-16px_rgba(10,145,137,0.9)] transition hover:bg-[#087F78] disabled:cursor-not-allowed disabled:bg-[#C3CFDA] disabled:shadow-none dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
          >
            <Stethoscope size={14} aria-hidden />
            {starting ? "Starting…" : "Start Consultation"}
          </button>
        </div>
      }
    >
      <div className="space-y-3.5">
        <div className="flex flex-col items-center text-center">
          <span className="grid h-[74px] w-[74px] place-items-center rounded-full bg-[#E7FBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]">
            <span className="grid h-[54px] w-[54px] place-items-center rounded-full border border-[#C9EEE7]">
              <Stethoscope size={26} aria-hidden />
            </span>
          </span>
          <p className="mt-3 max-w-[340px] text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            You are about to start a consultation with{" "}
            <span className="font-semibold text-[#0F2D4A] dark:text-foreground">{patientName}</span>
            {patientReference ? ` (Patient ID: ${patientReference})` : ""}.
          </p>
        </div>

        <div className="flex items-start gap-2.5 rounded-2xl bg-[#EAFBF7] p-3 dark:bg-primary/20">
          <ClipboardList size={16} aria-hidden className="mt-[1px] shrink-0 text-[#0A9189] dark:text-[#F4F8F5]" />
          <p className="text-[12.5px] leading-relaxed text-[#33475B] dark:text-foreground">
            This opens the consultation workspace for this visit: consent, recording, transcript,
            reports and completion are saved to the consultation on the server.
          </p>
        </div>

        {appointment ? (
          <div className="flex items-center gap-2 rounded-xl border border-[#E6EFEE] px-3 py-2 text-[12px] text-[#4A5C6E] dark:border-border dark:text-foreground-secondary">
            <CalendarClock size={12} aria-hidden className="shrink-0 text-[#0A9189] dark:text-[#F4F8F5]" />
            <span className="min-w-0 flex-1 truncate">
              Checked-in appointment · {formatClock(appointment.time)} · {appointment.reason}
            </span>
            <span className="shrink-0 rounded-full bg-[#EAFBF7] px-2 py-[2px] text-[11.5px] font-semibold text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]">
              {appointment.status}
            </span>
          </div>
        ) : (
          <div className="rounded-xl border border-[#F7E4BF] bg-[#FFF8EC] px-3 py-2.5 dark:border-[#FBBF24]/35 dark:bg-[#D98A0B]/20">
            <p className="text-[12.5px] font-semibold text-[#A9740A] dark:text-[#FCD34D]">
              No checked-in appointment today
            </p>
            <p className="mt-1 text-[12px] leading-relaxed text-[#8A6A1E] dark:text-[#FCD34D]">
              A consultation must be linked to a visit the patient has checked in for. Reception
              checks patients in from today&apos;s schedule.
            </p>
            <button
              type="button"
              onClick={onOpenSchedule}
              className="mt-2 rounded-full bg-white px-3 py-1.5 text-[12px] font-semibold text-[#A9740A] transition hover:bg-[#FFFDF8] dark:bg-surface dark:text-[#FCD34D] dark:hover:bg-[#D98A0B]/25"
            >
              Open appointments
            </button>
          </div>
        )}
      </div>
    </DoctorOverlay>
  );
}
