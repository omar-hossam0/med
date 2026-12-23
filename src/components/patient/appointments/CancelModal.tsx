"use client";

import { useEffect, useState } from "react";
import {
  CalendarDays,
  CalendarX2,
  Clock,
  MapPin,
  ShieldCheck,
  Video,
} from "lucide-react";
import {
  CANCEL_REASONS,
  formatLongDate,
  formatTimeRange,
  type Appointment,
} from "@/lib/mock/appointments";
import { DoctorPortrait } from "../DoctorPortrait";
import { ModalShell } from "./ModalShell";

/**
 * Cancellation confirmation. Opening the dialog never changes data; only
 * Confirm Cancellation posts to the backend and reflects the persisted state.
 */
export function CancelModal({
  appointment,
  onClose,
  onConfirm,
  doctor: doctorProp,
}: {
  appointment: Appointment | null;
  onClose: () => void;
  onConfirm: (reason: string, notes: string) => void;
  doctor?: { name: string; specialty: string; photoUrl: string | null } | null;
}) {
  // Doctor comes from the real directory (resolved by the module).
  const doctor = doctorProp;
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");

  // Reset the form whenever a different appointment opens the dialog.
  useEffect(() => {
    setReason("");
    setNotes("");
  }, [appointment?.id]);

  return (
    <ModalShell
      open={Boolean(appointment)}
      onClose={onClose}
      labelledBy="cancel-title"
      maxWidth="max-w-[480px]"
      panelClassName="p-5"
      closeLabel="Close cancellation dialog"
    >
      {appointment && doctor ? (
        <>
          <div className="flex flex-col items-center text-center">
            <span className="grid h-12 w-12 place-items-center rounded-full bg-[#FDECEF] dark:bg-[#E5484D]/20 text-[#E5484D] dark:text-[#FFC9D1]">
              <CalendarX2 size={22} />
            </span>
            <h2 id="cancel-title" className="mt-3 text-[17px] font-semibold text-[#0F2D4A] dark:text-foreground">
              Cancel Appointment?
            </h2>
            <p className="mt-1 max-w-sm text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
              Are you sure you want to cancel this appointment? Cancelling cannot be
              undone, but the record stays in your appointment history.
            </p>
          </div>

          {/* Appointment summary */}
          <div className="mt-4 rounded-xl border border-[#E6EFEE] dark:border-border bg-[#FBFDFD] dark:bg-surface-muted p-3">
            <div className="flex items-center gap-2.5">
              <DoctorPortrait
                name={doctor?.name ?? "Doctor"}
                photoUrl={doctor?.photoUrl ?? null}
                size={36}
              />
              <div className="min-w-0">
                <p className="truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                  {doctor?.name ?? "Doctor"}
                </p>
                <p className="truncate text-[12px] text-[#8A99A8] dark:text-foreground-muted">{doctor?.specialty ?? ""}</p>
              </div>
              <span className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-full bg-white dark:bg-surface px-2 py-0.5 text-[11.5px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary ring-1 ring-inset ring-[#E6EFEE] dark:ring-border-strong">
                {appointment.consultationType === "Online" ? (
                  <Video size={10} />
                ) : (
                  <MapPin size={10} />
                )}
                {appointment.consultationType}
              </span>
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#EEF4F4] dark:border-border pt-2">
              <p className="flex items-center gap-1 text-[12px] text-[#33475B] dark:text-foreground">
                <CalendarDays size={11} className="text-[#9AA9B8] dark:text-foreground-muted" />
                {appointment.hasTime === false ? "Flexible request" : formatLongDate(appointment.startsAt, appointment.timezone)}
              </p>
              <p className="flex items-center gap-1 text-[12px] text-[#33475B] dark:text-foreground">
                <Clock size={11} className="text-[#9AA9B8] dark:text-foreground-muted" />
                {appointment.hasTime === false ? "Time being arranged" : formatTimeRange(appointment.startsAt, appointment.durationMinutes, appointment.timezone)}
              </p>
            </div>
            <p className="mt-1 text-[10px] text-[#9AA9B8] dark:text-foreground-muted">
              Reference: {appointment.reference}
            </p>
          </div>

          <div className="mt-3 space-y-2.5">
            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-[#33475B] dark:text-foreground">
                Reason for Cancellation{" "}
                <span className="text-[#E5484D] dark:text-[#FFC9D1]">*</span>
              </span>
              <select
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                className="h-9 w-full rounded-lg border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface px-2.5 text-[12px] text-[#0F2D4A] dark:text-foreground outline-none transition focus:border-[#0A9189] dark:focus:border-primary dark:border-primary/40 focus:ring-4 focus:ring-[#0A9189]/10"
              >
                <option value="">Select a reason</option>
                {CANCEL_REASONS.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </select>
              {!reason ? (
                <span className="mt-1 block text-[10.5px] text-[#8A99A8] dark:text-foreground-muted">
                  Choose a reason so the clinic knows why the visit was cancelled.
                </span>
              ) : null}
            </label>

            <label className="block">
              <span className="mb-1 block text-[12px] font-semibold text-[#33475B] dark:text-foreground">
                Additional Notes <span className="font-normal text-[#9AA9B8] dark:text-foreground-muted">(optional)</span>
              </span>
              <textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value.slice(0, 300))}
                rows={2}
                maxLength={300}
                placeholder="Anything you'd like the clinic to know..."
                className="w-full resize-none rounded-lg border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface px-2.5 py-2 text-[12px] leading-relaxed text-[#0F2D4A] dark:text-foreground outline-none transition placeholder:text-[#9AA9B8] dark:placeholder:text-input-placeholder dark:text-foreground-muted focus:border-[#0A9189] dark:focus:border-primary dark:border-primary/40 focus:ring-4 focus:ring-[#0A9189]/10"
              />
            </label>
          </div>

          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={onClose}
              className="h-9 flex-1 rounded-xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface text-[12px] font-semibold text-[#33475B] dark:text-foreground transition hover:bg-[#F7FAFA] dark:hover:bg-surface-hover dark:bg-surface-muted"
            >
              Keep Appointment
            </button>
            <button
              type="button"
              onClick={() => onConfirm(reason, notes)}
              disabled={!reason}
              title={!reason ? "Select a reason for cancellation first" : undefined}
              className="h-9 flex-1 rounded-xl bg-[#E5484D] text-[12px] font-semibold text-white shadow-[0_10px_20px_-14px_rgba(229,72,77,0.9)] transition hover:bg-[#D33A40] disabled:cursor-not-allowed disabled:opacity-50:bg-[#CF3B40]"
            >
              Confirm Cancellation
            </button>
          </div>

          <p className="mt-2 flex items-start justify-center gap-1 text-center text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
            <ShieldCheck size={11} className="mt-[1px] shrink-0" />
            The clinic is notified and the slot is released.
          </p>
        </>
      ) : null}
    </ModalShell>
  );
}
