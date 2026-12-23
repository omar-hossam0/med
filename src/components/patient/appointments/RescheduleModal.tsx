"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import {
  CalendarDays,
  Check,
  Clock,
  MapPin,
  RefreshCw,
  Star,
  Video,
} from "lucide-react";
import {
  dateFromKey,
  formatLongDate,
  formatTime,
  formatTimeRange,
  startOfMonth,
  toDateKey,
  type Appointment,
} from "@/lib/mock/appointments";
import { ASSETS } from "@/lib/constants";
import type { Doctor } from "@/lib/mock/doctors";
import { patientApi, describeApiError, type AvailabilitySlot } from "@/lib/api/patient";
import { DoctorPortrait } from "../DoctorPortrait";
import { Calendar } from "./Calendar";
import { ModalShell } from "./ModalShell";
import { cn } from "@/lib/cn";

function timeKey(date: Date): string {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/**
 * Reschedule overlay. The original booking is only replaced when the patient
 * presses Confirm Reschedule; closing or cancelling leaves it untouched.
 */
export function RescheduleModal({
  appointment,
  today,
  doctor,
  onClose,
  onConfirm,
}: {
  appointment: Appointment | null;
  /** Kept for layout compatibility; availability now comes from the API. */
  appointments?: Appointment[];
  today: Date;
  /** Real directory record resolved by the module. */
  doctor: Doctor | null;
  onClose: () => void;
  onConfirm: (dateKey: string, time: string, slot: AvailabilitySlot) => void;
}) {
  const currentDateKey = appointment ? toDateKey(appointment.startsAt) : "";
  const currentTime = appointment ? timeKey(appointment.startsAt) : "";

  const [dateKey, setDateKey] = useState<string | null>(currentDateKey || null);
  const [time, setTime] = useState<string | null>(null);
  const [month, setMonth] = useState(() =>
    startOfMonth(appointment?.startsAt ?? today),
  );

  /** Real availability from GET /api/patient/availability/slots. */
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);

  useEffect(() => {
    if (!appointment || !doctor || !dateKey) {
      setSlots([]);
      return;
    }
    let alive = true;
    setSlotsLoading(true);
    setSlotsError(null);
    patientApi
      .getSlots({
        doctor_id: doctor.id,
        date: dateKey,
        consultation_type:
          appointment.consultationType === "Online" ? "online" : "in_person",
      })
      .then((res) => {
        if (alive) setSlots(res.slots);
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setSlots([]);
        setSlotsError(describeApiError(err).message);
      })
      .finally(() => {
        if (alive) setSlotsLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [appointment, doctor, dateKey]);

  const chosenSlot = slots.find((slot) => slot.time === time);
  const isSameSlot = Boolean(
    dateKey && time && dateKey === currentDateKey && time === currentTime,
  );
  const canConfirm = Boolean(chosenSlot?.available && !isSameSlot);

  return (
    <ModalShell
      open={Boolean(appointment)}
      onClose={onClose}
      labelledBy="reschedule-title"
      maxWidth="max-w-[760px]"
      panelClassName="p-4 sm:p-5"
      closeLabel="Close reschedule dialog"
    >
      {appointment && doctor ? (
        <>
          <div className="flex items-start gap-2.5 pr-8">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#EAFBF8] dark:bg-primary/20 text-[#0A9189] dark:text-[#F4F8F5]">
              <RefreshCw size={16} />
            </span>
            <div className="min-w-0">
              <h2 id="reschedule-title" className="text-[16px] font-semibold text-[#0F2D4A] dark:text-foreground">
                Reschedule Appointment
              </h2>
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
                Choose a new date and time with the same doctor. Your current booking stays
                unchanged until you confirm.
              </p>
            </div>
          </div>

          {/* Current booking */}
          <div className="mt-4 rounded-xl border border-[#E6EFEE] dark:border-border bg-[#FBFDFD] dark:bg-surface-muted p-3">
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-[#9AA9B8] dark:text-foreground-muted">
              Current booking
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <DoctorPortrait
                  name={doctor.name}
                  photoUrl={doctor.photoUrl}
                  size={36}
                />
                <div className="min-w-0">
                  <p className="truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {doctor.name}
                  </p>
                  <p className="truncate text-[12px] text-[#8A99A8] dark:text-foreground-muted">{doctor.specialty}</p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-[12px] text-[#33475B] dark:text-foreground">
                <CalendarDays size={12} className="text-[#9AA9B8] dark:text-foreground-muted" />
                {appointment.hasTime === false ? "Flexible request" : formatLongDate(appointment.startsAt, appointment.timezone)}
              </div>
              <div className="flex items-center gap-1.5 text-[12px] text-[#33475B] dark:text-foreground">
                <Clock size={12} className="text-[#9AA9B8] dark:text-foreground-muted" />
                {appointment.hasTime === false ? "Time being arranged" : formatTimeRange(appointment.startsAt, appointment.durationMinutes, appointment.timezone)}
              </div>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EAFBF8] dark:bg-primary/20 px-2 py-0.5 text-[11.5px] font-semibold text-[#0A9189] dark:text-[#F4F8F5]">
                {appointment.consultationType === "Online" ? (
                  <Video size={10} />
                ) : (
                  <MapPin size={10} />
                )}
                {appointment.consultationType}
              </span>
            </div>
          </div>

          <div className="mt-3 grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
            {/* Calendar */}
            <div className="rounded-xl border border-[#EEF4F4] dark:border-border p-2.5">
              <p className="mb-2 flex items-center gap-1.5 text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                <CalendarDays size={12} className="text-[#0A9189] dark:text-[#F4F8F5]" /> Select a new date
              </p>
              <Calendar
                month={month}
                onMonthChange={setMonth}
                selected={dateKey}
                onSelect={(nextKey) => {
                  setDateKey(nextKey);
                  setTime(null);
                }}
                minDate={today}
                markedDateKey={currentDateKey}
                isDateDisabled={(date) =>
                  (doctor.weekly[date.getDay()]?.length ?? 0) === 0
                }
                compact
              />
            </div>

            {/* Slots + location */}
            <div className="space-y-2.5">
              <div className="rounded-xl border border-[#EEF4F4] dark:border-border p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    <Clock size={12} className="text-[#0A9189] dark:text-[#F4F8F5]" /> Available time slots
                  </p>
                  {dateKey && (
                    <span className="text-[10px] text-[#8A99A8] dark:text-foreground-muted">
                      {slots.filter((slot) => slot.available).length} available
                    </span>
                  )}
                </div>

                {!dateKey ? (
                  <p className="mt-2 rounded-lg bg-[#FBFDFD] dark:bg-surface-muted px-2 py-3 text-center text-[12px] text-[#8A99A8] dark:text-foreground-muted">
                    Select a date to see available times.
                  </p>
                ) : slots.every((slot) => !slot.available) ? (
                  <p className="mt-2 rounded-lg bg-[#FFF8EC] dark:bg-[#D98A0B]/20 px-2 py-3 text-center text-[12px] text-[#A86A08] dark:text-[#FCD34D]">
                    No times available on this date. Choose another day.
                  </p>
                ) : (
                  <div className="mt-2 grid grid-cols-3 gap-1.5">
                    {slots.map((slot) => {
                      const active = time === slot.time;
                      const unchanged = dateKey === currentDateKey && slot.time === currentTime;
                      return (
                        <button
                          key={slot.time}
                          type="button"
                          disabled={!slot.available || unchanged}
                          onClick={() => setTime(slot.time)}
                          aria-pressed={active}
                          className={cn(
                            "h-8 rounded-lg border text-[12px] font-semibold transition",
                            active
                              ? "border-[#0A9189] dark:border-primary bg-[#0A9189] dark:bg-primary text-white dark:text-primary-foreground shadow-[0_6px_14px_-8px_rgba(10,145,137,0.9)]"
                              : slot.available && !unchanged
                                ? "border-[#E6EFEE] dark:border-border bg-white dark:bg-surface text-[#33475B] dark:text-foreground hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:bg-[#F1FBFA] dark:hover:bg-surface-hover hover:text-[#0A9189] dark:hover:text-primary-light"
                                : "cursor-not-allowed border-[#EEF4F4] dark:border-border bg-[#F8FBFA] dark:bg-surface-muted text-[#C4D0D6] line-through",
                          )}
                        >
                          {formatTime(slot.time)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2.5 rounded-xl border border-[#E6EFEE] dark:border-border bg-[#FBFDFD] dark:bg-surface-muted p-2">
                {appointment.consultationType === "Online" ? (
                  <span className="grid h-[58px] w-[74px] shrink-0 place-items-center rounded-lg bg-gradient-to-br from-[#EFE9FF] via-[#E9F8F9] to-[#DDF7F1] dark:from-[#2B2F4A] dark:via-[#24403E] dark:to-[#2E5B4D] text-[#3B6EF6] dark:text-[#BFDBFE]">
                    <Video size={18} />
                  </span>
                ) : (
                  <div className="relative h-[58px] w-[74px] shrink-0 overflow-hidden rounded-lg">
                    <Image
                      src={ASSETS.clinic}
                      alt="Medora Medical Center clinic exterior"
                      fill
                      sizes="74px"
                      className="object-cover"
                    />
                  </div>
                )}
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    <Star size={11} className="fill-[#0A9189] text-[#0A9189] dark:text-[#F4F8F5]" />
                    {doctor.name}
                    <span className="font-normal text-[#8A99A8] dark:text-foreground-muted">· {doctor.experience}</span>
                  </p>
                  <p className="mt-0.5 flex items-start gap-1.5 text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
                    {appointment.consultationType === "Online" ? (
                      <Video size={11} className="mt-[2px] shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
                    ) : (
                      <MapPin size={11} className="mt-[2px] shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
                    )}
                    {appointment.consultationType === "Online"
                      ? "Secure online consultation — a link would be shared after confirmation."
                      : `${doctor.clinic}, ${doctor.address}`}
                  </p>
                </div>
              </div>

              {time && !isSameSlot && (
                <div className="rounded-xl border border-[#D7F1EC] bg-[#F4FCFA] dark:bg-primary/10 p-2.5">
                  <p className="flex items-center gap-1.5 text-[12px] font-semibold text-[#0A9189] dark:text-[#F4F8F5]">
                    <Check size={11} strokeWidth={3} /> New slot selected
                  </p>
                  <p className="mt-0.5 text-[12px] font-medium text-[#33475B] dark:text-foreground">
                    {dateKey ? formatLongDate(dateFromKey(dateKey)) : ""} ·{" "}
                    {formatTime(time)}
                  </p>
                </div>
              )}
            </div>
          </div>

          <div className="mt-4 flex flex-col-reverse gap-2 border-t border-[#EEF4F4] dark:border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
              The clinic is notified and the replacement needs confirmation.
            </p>
            <div className="flex gap-2 sm:shrink-0">
              <button
                type="button"
                onClick={onClose}
                className="h-9 flex-1 rounded-xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface px-3.5 text-[12px] font-semibold text-[#33475B] dark:text-foreground transition hover:bg-[#F7FAFA] dark:hover:bg-surface-hover dark:bg-surface-muted sm:flex-none"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!canConfirm}
                onClick={() => {
                  if (!dateKey || !time) return;
                  chosenSlot && onConfirm(dateKey, time, chosenSlot);
                }}
                className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#0A9189] dark:bg-primary px-3.5 text-[12px] font-semibold text-white dark:text-primary-foreground transition hover:bg-[#087F78] dark:hover:bg-primary-hover disabled:cursor-not-allowed disabled:bg-[#DCEBE9] disabled:text-[#8FAFAB] dark:disabled:bg-surface-muted dark:disabled:text-foreground-muted sm:flex-none"
              >
                <RefreshCw size={13} />
                Confirm Reschedule
              </button>
            </div>
          </div>

          {isSameSlot && (
            <p className="mt-2 text-right text-[12px] text-[#A86A08] dark:text-[#FCD34D]" role="alert">
              That is the current appointment slot. Choose a different date or time.
            </p>
          )}
        </>
      ) : null}
    </ModalShell>
  );
}
