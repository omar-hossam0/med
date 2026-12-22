"use client";

import { CalendarClock, CalendarDays, MapPin, Play, Stethoscope, UserRound } from "lucide-react";
import { Avatar } from "@/components/patient/ui";
import { formatClock, type DoctorAppointmentStatus, type PortalAppointment, type PortalPatient } from "@/lib/mock/doctorPortal";
import { DoctorOverlay, DetailRow } from "./DoctorOverlay";
import { DoctorStatusBadge } from "./OverviewSections";

/**
 * Compact appointment view used by the Overview.
 *
 * Patient identity comes from the workspace snapshot (the same data the
 * schedule table renders), never from the static fixtures — a real patient id
 * has no fixture record, which used to leave this sheet empty.
 */
export function AppointmentQuickView({
  appointment,
  patient,
  dateLabel,
  specialty,
  starting,
  onClose,
  onViewPatient,
  onStartConsultation,
  onResumeConsultation,
}: {
  appointment: PortalAppointment | null;
  patient?: PortalPatient;
  dateLabel: string;
  specialty?: string | null;
  starting?: boolean;
  onClose: () => void;
  onViewPatient: (patientId: string) => void;
  onStartConsultation: (appointment: PortalAppointment) => void;
  onResumeConsultation: (appointment: PortalAppointment) => void;
}) {
  const status: DoctorAppointmentStatus = appointment?.status ?? "Upcoming";
  const name = patient?.name ?? appointment?.patientName ?? "Patient";
  const reference = patient?.mrn ?? appointment?.patientReference ?? "";
  const canStart = status === "Waiting" || status === "Arrived";
  const inProgress = status === "In Progress";

  return (
    <DoctorOverlay
      open={Boolean(appointment)}
      onClose={onClose}
      title="Appointment Details"
      variant="sheet"
      footer={
        appointment ? (
          <div className="space-y-2">
            {inProgress ? (
              <button
                type="button"
                onClick={() => onResumeConsultation(appointment)}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0A9189] px-3 py-2.5 text-[12px] font-semibold text-white shadow-[0_12px_26px_-16px_rgba(10,145,137,0.9)] transition-[background-color,transform] duration-150 hover:bg-[#088078] active:translate-y-[1px] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
              >
                <Play size={13} aria-hidden fill="currentColor" />
                Resume Consultation
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onStartConsultation(appointment)}
                disabled={!canStart || starting}
                title={
                  canStart
                    ? undefined
                    : "The patient must be checked in by reception before the consultation can start."
                }
                className={
                  canStart
                    ? "inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#0A9189] px-3 py-2.5 text-[12px] font-semibold text-white shadow-[0_12px_26px_-16px_rgba(10,145,137,0.9)] transition-[background-color,transform] duration-150 hover:bg-[#088078] active:translate-y-[1px] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
                    : "inline-flex w-full cursor-not-allowed items-center justify-center gap-1.5 rounded-xl bg-[#E7F1EF] px-3 py-2.5 text-[12px] font-semibold text-[#8FA7A3] dark:bg-surface-muted dark:text-foreground-muted"
                }
              >
                <Stethoscope size={14} aria-hidden />
                {starting ? "Starting…" : "Start Consultation"}
              </button>
            )}

            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => onViewPatient(appointment.patientId)}
                className="rounded-xl border border-[#E6EFEE] bg-white px-2 py-2.5 text-[12px] font-semibold text-[#0F2D4A] transition-[border-color,color,background-color] duration-150 hover:border-[#BFE8E2] hover:bg-[#F8FCFB] hover:text-[#0A9189] dark:border-border dark:bg-surface dark:text-foreground dark:hover:border-primary/50 dark:hover:bg-surface-hover dark:hover:text-primary-light"
              >
                View Patient
              </button>
            </div>

            <p className="px-1 text-center text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
              Patient check-in, rescheduling and cancellation are handled by the reception desk.
            </p>
          </div>
        ) : null
      }
    >
      {appointment ? (
        <div className="space-y-3">
          <div className="rounded-xl border border-[#EDF3F3] bg-[#FBFDFD] p-3.5 dark:border-border dark:bg-surface-muted">
            <div className="flex items-start gap-2.5">
              <Avatar name={name} size={38} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h3 className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">{name}</h3>
                  <DoctorStatusBadge status={status} />
                </div>
                <p className="mt-1 text-[12px] text-[#7187A6] dark:text-foreground-muted">
                  Patient ID: {reference || "Not recorded"}
                </p>
              </div>
            </div>

            <ul className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-[#EDF3F3] pt-2.5 text-[12px] text-[#5B6B7C] dark:border-border dark:text-foreground-secondary">
              {patient?.age !== null && patient?.age !== undefined ? (
                <li className="inline-flex items-center gap-1">
                  <UserRound size={11} aria-hidden className="text-[#9AA9B8] dark:text-foreground-muted" />
                  {patient.age} years
                </li>
              ) : null}
              {patient?.gender && patient.gender !== "Not recorded" ? <li>{patient.gender}</li> : null}
              {specialty ? (
                <li className="inline-flex items-center gap-1">
                  <Stethoscope size={11} aria-hidden className="text-[#9AA9B8] dark:text-foreground-muted" />
                  {specialty}
                </li>
              ) : null}
            </ul>
          </div>

          <dl className="divide-y divide-[#F2F7F7] rounded-xl border border-[#EDF3F3] px-3.5 dark:divide-border dark:border-border">
            <DetailRow
              icon={CalendarClock}
              label="Appointment Time"
              value={`${dateLabel} · ${formatClock(appointment.time)} (${appointment.durationMinutes} min)`}
            />
            <DetailRow icon={Stethoscope} label="Visit Reason" value={appointment.reason} />
            <DetailRow icon={MapPin} label="Location" value={appointment.location || "Location not set"} />
            <DetailRow icon={CalendarDays} label="Status" value={<DoctorStatusBadge status={status} />} />
          </dl>
        </div>
      ) : null}
    </DoctorOverlay>
  );
}
