"use client";


import {
  CalendarClock,
  CalendarDays,
  HeartPulse,
  Info,
  MapPin,
  NotebookPen,
  Play,
  Stethoscope,
  UserRound,
  Users,
} from "lucide-react";
import { Avatar } from "@/components/patient/ui";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import { DoctorStatusBadge } from "@/components/doctor/overview/OverviewSections";
import { formatClock, type PortalPatient } from "@/lib/mock/doctorPortal";
import { formatLongDate, type ScheduleAppointment } from "@/lib/mock/doctorSchedule";
import { cn } from "@/lib/cn";

/**
 * Appointment details.
 *
 * Read-only clinical summary plus the actions the DOCTOR owns: start or resume
 * the consultation and open the patient record. Check-in, rescheduling and
 * cancellation are reception workflows — they are described here, never faked
 * as local state changes.
 */
export function AppointmentDetailsDialog({
  appointment,
  patient,
  specialty,
  canStartConsultation,
  onClose,
  onStartConsultation,
  onResumeConsultation,
  onViewPatient,
}: {
  appointment: ScheduleAppointment | null;
  patient?: PortalPatient;
  /** The signed-in doctor's specialty, when known. */
  specialty?: string | null;
  canStartConsultation: boolean;
  onClose: () => void;
  onStartConsultation: () => void;
  onResumeConsultation: () => void;
  onViewPatient: () => void;
}) {
  return (
    <DoctorOverlay
      open={Boolean(appointment && patient)}
      onClose={onClose}
      variant="dialog"
      size="xl"
      title="Appointment Details"
    >
      {appointment && patient ? (
        <div className="grid gap-5 md:grid-cols-[minmax(0,1fr)_252px]">
          {/* Patient + appointment information */}
          <div className="min-w-0">
            <div className="flex items-start gap-3.5">
              <Avatar name={patient.name} size={64} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-[19px] font-bold leading-tight text-[#0F2D4A] dark:text-foreground">
                    {patient.name}
                  </h3>
                  <DoctorStatusBadge status={appointment.status} label={appointment.pendingConfirmation ? "Requested" : undefined} />
                </div>
                <p className="mt-1 text-[12px] text-[#7187A6] dark:text-foreground-muted">
                  Patient ID: {patient.mrn}
                </p>
              </div>
            </div>

            <ul className="mt-3 flex flex-wrap gap-2">
              {patient.age !== null ? <SummaryChip icon={CalendarDays} label={`${patient.age} years`} /> : null}
              <SummaryChip icon={Users} label={patient.gender} />
              {specialty ? <SummaryChip icon={HeartPulse} label={specialty} /> : null}
            </ul>

            <dl className="mt-4 divide-y divide-[#F2F7F7] dark:divide-border">
              <DetailRow
                icon={CalendarClock}
                label={appointment.pendingConfirmation ? "Requested Time" : "Appointment Time"}
                value={`${formatLongDate(appointment.date)} · ${formatClock(appointment.time)} (${appointment.durationMinutes} min)`}
              />
              <DetailRow icon={Stethoscope} label="Visit Type" value={appointment.visitType} />
              <DetailRow icon={NotebookPen} label="Reason" value={appointment.reason} />
              <DetailRow icon={MapPin} label="Location" value={appointment.location || "Location not set"} />
              {appointment.notes ? (
                <DetailRow icon={NotebookPen} label="Notes" value={appointment.notes} />
              ) : null}
            </dl>
          </div>

          {/* Actions */}
          <div className="min-w-0 border-t border-[#EDF3F3] dark:border-border pt-4 md:border-l md:border-t-0 md:pl-5 md:pt-0">
            <h4 className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">Actions</h4>

            <div className="mt-2.5 space-y-2">
              {appointment.status === "In Progress" ? (
                <button
                  type="button"
                  onClick={onResumeConsultation}
                  className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-[#0A9189] px-3 text-[12.5px] font-semibold text-white shadow-[0_12px_26px_-16px_rgba(10,145,137,0.9)] transition hover:bg-[#087F78] active:translate-y-px dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
                >
                  <Play size={14} aria-hidden fill="currentColor" />
                  Resume Consultation
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onStartConsultation}
                  disabled={!canStartConsultation}
                  title={
                    canStartConsultation
                      ? undefined
                      : "The patient must be checked in by reception before the consultation can start."
                  }
                  className={cn(
                    "inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl px-3 text-[12.5px] font-semibold transition",
                    canStartConsultation
                      ? "bg-[#0A9189] text-white shadow-[0_12px_26px_-16px_rgba(10,145,137,0.9)] hover:bg-[#087F78] active:translate-y-px dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
                      : "cursor-not-allowed bg-[#E7F1EF] text-[#8FA7A3] dark:bg-surface-muted dark:text-foreground-muted",
                  )}
                >
                  <Stethoscope size={15} aria-hidden />
                  Start Consultation
                </button>
              )}

              <ActionButton icon={UserRound} label="View Patient Record" onClick={onViewPatient} />
            </div>

            {!canStartConsultation && appointment.status !== "In Progress" && !appointment.pendingConfirmation ? (
              <p className="mt-2 text-[11.5px] leading-relaxed text-[#8A6A1E] dark:text-[#FCD34D]">
                {appointment.status === "Completed"
                  ? "This visit is completed. Open the consultation to review the summary."
                  : appointment.status === "Cancelled"
                    ? "This appointment was cancelled. No consultation can be started."
                    : "Starting the consultation requires the patient to be checked in by reception."}
              </p>
            ) : null}

            {appointment.status === "Completed" ? (
              <div className="mt-2">
                <ActionButton icon={Stethoscope} label="View Visit Summary" onClick={onResumeConsultation} />
              </div>
            ) : null}

            <p className="mt-3 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
              <Info size={11} aria-hidden className="mt-[2px] shrink-0" />
              Check-in, rescheduling and cancellation are handled by the reception desk. They are
              not available from the doctor portal.
            </p>
          </div>
        </div>
      ) : null}
    </DoctorOverlay>
  );
}

function SummaryChip({
  icon: Icon,
  label,
}: {
  icon: typeof CalendarDays;
  label: string;
}) {
  return (
    <li className="inline-flex items-center gap-1.5 rounded-full border border-[#E6EFEE] dark:border-border px-3 py-1.5 text-[12px] font-medium text-[#33475B] dark:text-foreground">
      <Icon size={13} aria-hidden className="text-[#0A9189] dark:text-[#F4F8F5]" />
      {label}
    </li>
  );
}

function DetailRow({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof CalendarDays;
  label: string;
  value: string;
}) {
  return (
    <div className="flex items-start gap-3 py-2.5">
      <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#F2FAF8] dark:bg-primary/10 text-[#0A9189] dark:text-[#F4F8F5]">
        <Icon size={14} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <dt className="text-[12px] font-semibold uppercase tracking-[0.04em] text-[#8A9AAA] dark:text-foreground-muted">
          {label}
        </dt>
        <dd className="mt-0.5 text-[12.5px] leading-snug text-[#0F2D4A] dark:text-foreground">{value}</dd>
      </div>
    </div>
  );
}

function ActionButton({
  icon: Icon,
  label,
  onClick,
  disabled,
  hint,
}: {
  icon: typeof CalendarDays;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={hint}
      className={cn(
        "inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border px-3 text-[12.5px] font-semibold transition",
        disabled
          ? "cursor-not-allowed border-[#EDF3F3] dark:border-border bg-[#FBFDFD] dark:bg-surface-muted text-[#A8B6C4] dark:text-foreground-muted"
          : "border-[#E6EFEE] dark:border-border bg-white dark:bg-surface text-[#0F2D4A] dark:text-foreground hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:bg-[#F8FCFB] dark:hover:bg-surface-hover dark:bg-surface-muted hover:text-[#0A9189] dark:hover:text-primary-light",
      )}
    >
      <Icon size={15} aria-hidden />
      {label}
    </button>
  );
}
