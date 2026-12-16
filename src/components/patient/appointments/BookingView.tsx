"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock,
  Info,
  Lightbulb,
  MapPin,
  Search,
  Star,
  Stethoscope,
  Video,
  type LucideIcon,
} from "lucide-react";
import {
  PREPARATION_TIPS,
  REASONS_FOR_VISIT,
  dateFromKey,
  formatLongDate,
  formatSlotTime,
  startOfMonth,
  type Appointment,
  type BookingDraft,
  type ConsultationType,
} from "@/lib/mock/appointments";
import type { Doctor } from "@/lib/mock/doctors";
import { patientApi, describeApiError, type AvailabilitySlot } from "@/lib/api/patient";
import { DoctorPortrait } from "../DoctorPortrait";
import { Calendar } from "./Calendar";
import { STEP_TRANSITION } from "@/components/transitions/stepper";
import { cn } from "@/lib/cn";

type Step = 1 | 2 | 3;

const STEP_ITEMS: { number: Step; label: string }[] = [
  { number: 1, label: "Doctor & Time" },
  { number: 2, label: "Details" },
  { number: 3, label: "Review" },
];

/**
 * Existing Book New Appointment workflow, restyled to the approved third
 * reference panel. The doctor is always handed in from My Doctors; this view
 * never owns a second doctor directory.
 */
export function BookingView({
  appointments,
  today,
  doctor,
  doctorLoading = false,
  initialDoctorId,
  onBack,
  onChangeDoctor,
  onConfirm,
}: {
  appointments: Appointment[];
  today: Date;
  /** Real directory record resolved by the module from the API. */
  doctor: Doctor | null;
  doctorLoading?: boolean;
  initialDoctorId?: string;
  onBack: () => void;
  onChangeDoctor: () => void;
  /** Resolves to an error message, or null when the request was accepted. */
  onConfirm: (draft: BookingDraft) => Promise<string | null>;
}) {
  const reduce = useReducedMotion();
  const requestedDoctorId = initialDoctorId?.trim() || undefined;
  const invalidDoctor = Boolean(requestedDoctorId) && !doctor && !doctorLoading;

  const [consultationType, setConsultationType] = useState<ConsultationType>(() =>
    doctor && !doctor.supportsInPerson && doctor.supportsOnline ? "Online" : "In-Person",
  );
  const [dateKey, setDateKey] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  // A flexible request asks for a suggested time instead of choosing one. The
  // backend stores it as a request with no slot; AI Smart Scheduling may propose
  // one, and only staff confirmation makes it real.
  const [flexible, setFlexible] = useState(false);
  const [reason, setReason] = useState("");
  const [notes, setNotes] = useState("");
  const [step, setStep] = useState<Step>(1);
  const [month, setMonth] = useState(() => startOfMonth(today));
  const [validationMessage, setValidationMessage] = useState<string | null>(null);

  /**
   * Availability comes from `GET /api/patient/availability/slots`.
   *
   * The backend is the only scheduling authority — this view never generates
   * or guesses a slot. An empty array is an honest "no slots that day".
   */
  const [slots, setSlots] = useState<AvailabilitySlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState<string | null>(null);

  /**
   * The alert lives above the form, but the wizard's action buttons sit at the
   * bottom of a scrolled page. Without this, a rejected step looks like a dead
   * button because the explanation is rendered off-screen.
   */
  const validationRef = useRef<HTMLParagraphElement | null>(null);
  useEffect(() => {
    if (!validationMessage) return;
    validationRef.current?.scrollIntoView({
      block: "center",
      behavior: reduce ? "auto" : "smooth",
    });
  }, [validationMessage, reduce]);

  const loadSlots = useCallback(
    async (date: string, type: ConsultationType) => {
      if (!doctor) return [] as AvailabilitySlot[];
      const res = await patientApi.getSlots({
        doctor_id: doctor.id,
        date,
        consultation_type: type === "Online" ? "online" : "in_person",
      });
      return res.slots;
    },
    [doctor],
  );

  useEffect(() => {
    if (!doctor || !dateKey) {
      setSlots([]);
      return;
    }
    let alive = true;
    setSlotsLoading(true);
    setSlotsError(null);
    loadSlots(dateKey, consultationType)
      .then((next) => {
        if (alive) setSlots(next);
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
  }, [doctor, dateKey, consultationType, loadSlots]);

  const selectedSlot = slots.find((slot) => slot.time === time);
  // A flexible request needs a meaningful narrative instead of a slot. The
  // 20-character floor mirrors the backend's minimum for AI-assisted requests;
  // ordinary slot booking is unaffected.
  const narrativeReady = notes.trim().length >= 20;
  const canContinue = flexible
    ? Boolean(doctor && narrativeReady)
    : Boolean(doctor && dateKey && time && selectedSlot?.available);
  /**
   * Step 1 only chooses doctor, type, date and time. The flexible narrative is
   * entered on step 2, so requiring it here would deadlock the wizard: the
   * textarea is not rendered yet, and the patient could never reach it.
   */
  const canLeaveStep1 = flexible
    ? Boolean(doctor)
    : Boolean(doctor && dateKey && time && selectedSlot?.available);

  const tips = PREPARATION_TIPS[consultationType];

  const typeSupported = (type: ConsultationType) =>
    Boolean(doctor && (type === "Online" ? doctor.supportsOnline : doctor.supportsInPerson));

  /** True when the doctor has a real availability window on that weekday. */
  const worksOn = (date: Date) =>
    Boolean(doctor && (doctor.weekly[date.getDay()]?.length ?? 0) > 0);

  const chooseType = (nextType: ConsultationType) => {
    if (!typeSupported(nextType)) return;
    setConsultationType(nextType);
    setTime(null);
    setStep(1);
    setValidationMessage(null);
    if (doctor && dateKey && !worksOn(dateFromKey(dateKey))) {
      setDateKey(null);
    }
  };

  const chooseDate = (nextKey: string) => {
    setDateKey(nextKey);
    setTime(null);
    setValidationMessage(null);
  };

  const goToStep = (next: Step) => {
    if (next === 2 && !canLeaveStep1) {
      setValidationMessage(
        "Choose a consultation type, date and available time before continuing.",
      );
      return;
    }
    if (next === 3 && !canContinue) {
      setValidationMessage(
        flexible
          ? "Describe your symptoms in at least 20 characters so a time can be proposed."
          : "Choose a consultation type, date and available time before continuing.",
      );
      return;
    }
    setValidationMessage(null);
    setStep(next);
  };

  const [submitting, setSubmitting] = useState(false);

  const handleConfirm = async () => {
    if (!doctor || submitting) return;
    if (!flexible && (!dateKey || !time)) return;
    if (flexible && !narrativeReady) return;

    const slot = flexible ? null : slots.find((item) => item.time === time);
    if (!flexible && (!slot || !slot.available)) {
      setTime(null);
      setStep(1);
      setValidationMessage(
        "That time is no longer available. Please choose another slot.",
      );
      return;
    }

    setSubmitting(true);
    setValidationMessage(null);
    try {
      // The backend re-validates the interval inside its own transaction, so a
      // stale slot here surfaces as `409 slot_taken` rather than a fake success.
      const error = await onConfirm({
        doctorId: doctor.id,
        consultationType,
        dateKey: flexible ? "" : dateKey!,
        time: flexible ? "" : time!,
        reason,
        notes,
        flexible,
        startsAt: slot?.startsAt,
        endsAt: slot?.endsAt,
      });
      if (error) {
        setValidationMessage(error);
        if (!flexible) {
          setTime(null);
          setStep(1);
          try {
            const fresh = await loadSlots(dateKey!, consultationType);
            setSlots(fresh);
          } catch {
            /* keep the current list; the message already explains the conflict */
          }
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section aria-labelledby="book-heading">
      {/*
        Persistent emergency guidance. It is deliberately NOT a toast and does
        not depend on the AI service: it is rendered before the patient touches
        the form, on every visit. Absence of an AI emergency flag is never a
        medical all-clear.
      */}
      <div
        role="note"
        className="mb-3 flex items-start gap-2 rounded-xl border border-[#F3C6CB] bg-[#FDECEF] px-3 py-2.5 dark:border-[#E5484D]/40 dark:bg-[#E5484D]/12"
      >
        <AlertTriangle size={15} className="mt-[1px] shrink-0 text-[#C0353B] dark:text-[#FFC9D1]" aria-hidden />
        <p className="text-[11.5px] leading-relaxed text-[#8F2A32] dark:text-[#FFC9D1]">
          <strong className="font-semibold">This is not an emergency service.</strong> If you have severe chest
          pain, difficulty breathing, heavy bleeding, loss of consciousness, or another medical emergency, call an
          ambulance (123) or seek emergency care now. Do not wait for an appointment.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 rounded-lg px-1 py-1 text-[12px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] transition hover:text-[#087F78] dark:hover:text-primary-light"
        >
          <ArrowLeft size={14} /> Back to Appointments
        </button>
        <span className="inline-flex items-center gap-1 rounded-full border border-[#CFE9E5] dark:border-border bg-white dark:bg-surface px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-[#0A9189] dark:text-[#F4F8F5]">
          Request only
        </span>
      </div>

      <div className="mt-1.5">
        <h1
          id="book-heading"
          className="text-[23px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[27px]"
        >
          Book New Appointment
        </h1>
        <p className="mt-1 text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary sm:text-[13.5px]">
          {doctor
            ? `Schedule your visit with ${doctor.name} — all in one place.`
            : "Choose a doctor from My Doctors, then schedule your visit — all in one place."}
        </p>
      </div>

      {!doctor ? (
        <DoctorGate
          invalid={invalidDoctor}
          onBack={onBack}
          onFindDoctor={onChangeDoctor}
        />
      ) : (
        <>
          <StepIndicator
            step={step}
            canLeaveStep1={canLeaveStep1}
            canContinue={canContinue}
            onSelect={(next) => goToStep(next)}
          />

          {validationMessage && (
            <p
              ref={validationRef}
              role="alert"
              aria-live="assertive"
              className="mx-auto mt-2 max-w-xl rounded-lg bg-[#FFF6E5] dark:bg-[#D98A0B]/20 px-3 py-2 text-center text-[12.5px] font-medium text-[#A86A08] dark:text-[#FCD34D]"
            >
              {validationMessage}
            </p>
          )}

          <div className="mt-4 grid gap-4 xl:grid-cols-[minmax(0,1fr)_300px]">
            <div className="min-w-0">
              {/* Selected doctor */}
              <div className="rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-4 shadow-[0_12px_32px_-30px_rgba(15,45,74,0.45)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-[14.5px] font-bold text-[#0F2D4A] dark:text-foreground">
                    Selected Doctor
                  </h2>
                  <button
                    type="button"
                    onClick={onChangeDoctor}
                    className="inline-flex h-7 items-center gap-1 rounded-full border border-[#BFE8E2] dark:border-border bg-[#F0FCFA] dark:bg-surface-muted px-2.5 text-[12px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] transition hover:bg-[#E1F9F4] dark:hover:bg-surface-hover"
                  >
                    Change Doctor
                  </button>
                </div>

                <div className="mt-3 flex items-start gap-3.5">
                  <DoctorPortrait
                    name={doctor.name}
                    photoUrl={doctor.photoUrl}
                    size={92}
                    className="bg-[#EAF2F2] dark:bg-surface-muted"
                  />
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-[16px] font-bold tracking-[-0.01em] text-[#0F2D4A] dark:text-foreground">
                      {doctor.name}
                    </h3>
                    <p className="mt-0.5 text-[12px] font-medium text-[#5B6B7C] dark:text-foreground-secondary">
                      {doctor.specialty} Specialist
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">
                      <span className="inline-flex items-center gap-1">
                        <Star size={11} className="fill-[#F5A623] text-[#F5A623]" />
                        <span className="font-semibold text-[#0F2D4A] dark:text-foreground">
                          {doctor.rating.toFixed(1)}
                        </span>
                        <span className="text-[#8A99A8] dark:text-foreground-muted">({doctor.reviews})</span>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock size={11} className="text-[#9AA9B8] dark:text-foreground-muted" />
                        {doctor.years}+ years experience
                      </span>
                    </div>
                    <p className="mt-1.5 flex items-start gap-1.5 text-[12px] leading-snug text-[#8A99A8] dark:text-foreground-muted">
                      <MapPin size={11} className="mt-[1px] shrink-0" />
                      <span>
                        {doctor.clinic}
                        <span className="block">{doctor.city}, Egypt</span>
                      </span>
                    </p>
                  </div>
                </div>
              </div>

              {step === 1 && (
                <motion.div
                  key="step-doctor-time"
                  initial={reduce ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={STEP_TRANSITION}
                >
                  <div className="mt-4">
                    <h2 className="text-[14.5px] font-bold text-[#0F2D4A] dark:text-foreground">
                      1. Choose Consultation Type
                    </h2>
                    <div className="mt-2 grid gap-2.5 sm:grid-cols-2">
                      <ConsultationCard
                        active={consultationType === "In-Person"}
                        enabled={typeSupported("In-Person")}
                        icon={Building2}
                        title="In-Person Visit"
                        hint="At the clinic"
                        onSelect={() => chooseType("In-Person")}
                      />
                      <ConsultationCard
                        active={consultationType === "Online"}
                        enabled={typeSupported("Online")}
                        icon={Video}
                        title="Online Consultation"
                        hint="Video call"
                        onSelect={() => chooseType("Online")}
                      />
                    </div>
                  </div>

                  <div className="mt-4">
                    <h2 className="text-[14.5px] font-bold text-[#0F2D4A] dark:text-foreground">
                      2. Select Date &amp; Time
                    </h2>

                    <label className="mt-2 flex items-start gap-2 rounded-xl border border-[#E6EFEE] bg-[#FAFCFC] px-3 py-2.5 dark:border-border dark:bg-surface-muted">
                      <input
                        type="checkbox"
                        checked={flexible}
                        onChange={(event) => {
                          setFlexible(event.target.checked);
                          setTime(null);
                          setValidationMessage(null);
                        }}
                        className="mt-[2px] h-4 w-4 shrink-0 accent-[#0A9189]"
                      />
                      <span className="text-[11.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
                        <strong className="font-semibold text-[#0F2D4A] dark:text-foreground">
                          I don&apos;t have a preferred time.
                        </strong>{" "}
                        Ask the clinic to propose a suitable time. You will be told when it is confirmed — a
                        proposal is not a booking.
                      </span>
                    </label>

                    {flexible && (
                      <div className="mt-2 rounded-xl border border-dashed border-[#CFE3DE] bg-[#F7FDFB] px-3 py-4 text-[11.5px] leading-relaxed text-[#5B6B7C] dark:border-border dark:bg-surface-muted dark:text-foreground-secondary">
                        No date or time is needed. In the next step, describe your symptoms and when they started.
                        The clinic reviews the request and confirms an appointment.
                      </div>
                    )}

                    <div className={cn("mt-2 rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-3 shadow-[0_12px_32px_-30px_rgba(15,45,74,0.45)] sm:p-4", flexible && "hidden")}>
                      <div className="grid gap-3 md:grid-cols-[minmax(0,1.04fr)_minmax(0,0.96fr)]">
                        <div className="rounded-xl border border-[#EEF4F4] dark:border-border p-2">
                          <Calendar
                            month={month}
                            onMonthChange={setMonth}
                            selected={dateKey}
                            onSelect={chooseDate}
                            minDate={today}
                            isDateDisabled={(date) => !worksOn(date)}
                            compact
                          />
                          <p className="mt-1.5 px-1 text-center text-[10px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
                            {consultationType === "Online"
                              ? "Days with clinic or video hours are selectable."
                              : "Days this doctor works at the clinic are selectable."}
                          </p>
                        </div>

                        <div className="min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                              Available Time Slots
                            </p>
                            {dateKey && (
                              <span className="text-[10px] text-[#8A99A8] dark:text-foreground-muted">
                                {slots.filter((item) => item.available).length} available
                              </span>
                            )}
                          </div>

                          {dateKey && (
                            <p className="mt-0.5 truncate text-[11.5px] text-[#8A99A8] dark:text-foreground-muted">
                              {formatLongDate(dateFromKey(dateKey))}
                            </p>
                          )}

                          {!dateKey ? (
                            <div className="mt-2 rounded-lg border border-dashed border-[#E1ECEB] bg-[#FBFDFD] dark:bg-surface-muted px-2.5 py-6 text-center">
                              <CalendarDays
                                size={16}
                                className="mx-auto text-[#B9C6CC]"
                              />
                              <p className="mt-1 text-[12px] leading-relaxed text-[#8A99A8] dark:text-foreground-muted">
                                Select a date to see available times.
                              </p>
                            </div>
                          ) : slots.length === 0 || slots.every((item) => !item.available) ? (
                            <div className="mt-2 rounded-lg bg-[#FFF8EC] dark:bg-[#D98A0B]/20 px-2.5 py-5 text-center">
                              <p className="text-[12px] leading-relaxed text-[#A86A08] dark:text-[#FCD34D]">
                                No available times on this date. Please choose another day.
                              </p>
                            </div>
                          ) : (
                            <div className="mt-2 grid max-h-[286px] grid-cols-3 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-2">
                              {slots.map((slot) => {
                                const active = time === slot.time;
                                return (
                                  <button
                                    key={slot.time}
                                    type="button"
                                    disabled={!slot.available}
                                    onClick={() => {
                                      setTime(slot.time);
                                      setValidationMessage(null);
                                    }}
                                    aria-pressed={active}
                                    className={cn(
                                      "h-9 rounded-lg border text-[12px] font-semibold transition",
                                      active
                                        ? "border-[#0A9189] dark:border-primary bg-[#0A9189] dark:bg-primary text-white dark:text-primary-foreground shadow-[0_6px_14px_-8px_rgba(10,145,137,0.9)]"
                                        : slot.available
                                          ? "border-[#E6EFEE] dark:border-border bg-white dark:bg-surface text-[#33475B] dark:text-foreground hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:bg-[#F1FBFA] dark:hover:bg-surface-hover hover:text-[#0A9189] dark:hover:text-primary-light"
                                          : "cursor-not-allowed border-[#EEF4F4] dark:border-border bg-[#F8FBFA] dark:bg-surface-muted text-[#C4D0D6] line-through",
                                    )}
                                  >
                                    {formatSlotTime(slot.time)}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="mt-3 rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-3.5">
                    <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-[#0F2D4A] dark:text-foreground">
                      <Lightbulb size={14} className="text-[#0A9189] dark:text-[#F4F8F5]" />
                      Preparation Tips
                    </p>
                    <ul className="mt-2 grid gap-1.5 sm:grid-cols-2">
                      {tips.map((tip) => (
                        <li
                          key={tip}
                          className="flex items-start gap-1.5 text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary"
                        >
                          <Check size={10} className="mt-[2px] shrink-0 text-[#0A9189] dark:text-[#F4F8F5]" />
                          {tip}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
                      {flexible
                        ? "Describe your symptoms next — the clinic reviews the request and confirms a time."
                        : "Selecting a slot does not confirm it — continue to review first."}
                    </p>
                    <PrimaryButton disabled={!canLeaveStep1} onClick={() => goToStep(2)}>
                      Continue to Details
                      <ArrowRight size={14} />
                    </PrimaryButton>
                  </div>
                </motion.div>
              )}

              {step === 2 && (
                <motion.div
                  key="step-details"
                  initial={reduce ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={STEP_TRANSITION}
                >
                  <div className="mt-4 rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-4 shadow-[0_12px_32px_-30px_rgba(15,45,74,0.45)]">
                    <div className="flex items-center gap-2">
                      <span className="grid h-8 w-8 place-items-center rounded-full bg-[#EAFBF8] dark:bg-primary/20 text-[#0A9189] dark:text-[#F4F8F5]">
                        <Info size={15} />
                      </span>
                      <div>
                        <h2 className="text-[14px] font-bold text-[#0F2D4A] dark:text-foreground">
                          Appointment Details{" "}
                          <span className="text-[12px] font-normal text-[#9AA9B8] dark:text-foreground-muted">
                            (Optional)
                          </span>
                        </h2>
                        <p className="text-[12px] text-[#8A99A8] dark:text-foreground-muted">
                          Share anything that would help your doctor prepare.
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-[#D7F1EC] bg-[#F4FCFA] dark:bg-primary/10 px-2.5 py-2 text-[12px] text-[#33475B] dark:text-foreground">
                      <span className="inline-flex items-center gap-1 font-semibold text-[#0F2D4A] dark:text-foreground">
                        <Stethoscope size={11} className="text-[#0A9189] dark:text-[#F4F8F5]" />
                        {doctor.name}
                      </span>
                      <span>
                        {dateKey ? formatLongDate(dateFromKey(dateKey)) : "—"}
                      </span>
                      <span>{time ? formatSlotTime(time) : ""}</span>
                      <button
                        type="button"
                        onClick={() => goToStep(1)}
                        className="ml-auto text-[11.5px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] hover:underline"
                      >
                        Edit
                      </button>
                    </div>

                    <div className="mt-3 space-y-2.5">
                      <label className="block">
                        <span className="mb-1 block text-[12px] font-semibold text-[#33475B] dark:text-foreground">
                          Reason for Visit
                        </span>
                        <div className="relative">
                          <select
                            value={reason}
                            onChange={(event) => setReason(event.target.value)}
                            className="h-10 w-full appearance-none rounded-xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface px-3 pr-8 text-[12px] text-[#0F2D4A] dark:text-foreground outline-none transition focus:border-[#0A9189] dark:focus:border-primary dark:border-primary/40 focus:ring-4 focus:ring-[#0A9189]/10"
                          >
                            <option value="">Select a reason</option>
                            {REASONS_FOR_VISIT.map((item) => (
                              <option key={item} value={item}>
                                {item}
                              </option>
                            ))}
                          </select>
                          <ChevronDown
                            size={13}
                            aria-hidden
                            className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8A99A8] dark:text-foreground-muted"
                          />
                        </div>
                      </label>

                      <label className="block">
                        <span className="mb-1 block text-[12px] font-semibold text-[#33475B] dark:text-foreground">
                          Describe your symptoms
                          {flexible ? (
                            <span className="ml-1 font-normal text-[#D33A4A] dark:text-[#FDA4AF]">*</span>
                          ) : (
                            <span className="ml-1 font-normal text-[#9AA9B8] dark:text-foreground-muted">(optional)</span>
                          )}
                        </span>
                        <textarea
                          value={notes}
                          onChange={(event) => setNotes(event.target.value.slice(0, 1000))}
                          rows={5}
                          maxLength={1000}
                          placeholder="Describe your symptoms, when they started, and how severe they are."
                          aria-invalid={flexible && !narrativeReady}
                          aria-describedby="symptoms-hint"
                          className={cn(
                            "w-full resize-none rounded-xl border bg-white dark:bg-surface px-3 py-2 text-[12px] leading-relaxed text-[#0F2D4A] dark:text-foreground outline-none transition placeholder:text-[#9AA9B8] dark:placeholder:text-input-placeholder dark:text-foreground-muted focus:ring-4 focus:ring-[#0A9189]/10",
                            flexible && !narrativeReady
                              ? "border-[#E7B65A] focus:border-[#D98A0B] dark:border-[#D98A0B]/60"
                              : "border-[#E6EFEE] focus:border-[#0A9189] dark:border-border dark:focus:border-primary",
                          )}
                        />
                        <div
                          id="symptoms-hint"
                          className="mt-1 flex items-start justify-between gap-2 text-[11.5px]"
                        >
                          <span
                            className={cn(
                              "flex items-start gap-1.5",
                              flexible && !narrativeReady
                                ? "font-medium text-[#A86A08] dark:text-[#FCD34D]"
                                : "text-[#9AA9B8] dark:text-foreground-muted",
                            )}
                          >
                            {flexible && !narrativeReady && (
                              <AlertTriangle size={12} className="mt-[1px] shrink-0" aria-hidden />
                            )}
                            <span>
                              {flexible
                                ? narrativeReady
                                  ? "Enough detail for the clinic to review your request."
                                  : `Add ${Math.max(20 - notes.trim().length, 0)} more character${
                                      20 - notes.trim().length === 1 ? "" : "s"
                                    } so the clinic can propose a time.`
                                : "This is shared with the clinic, not a diagnosis."}
                            </span>
                          </span>
                          <span className="shrink-0 text-[#9AA9B8] dark:text-foreground-muted">
                            {notes.length}/1000
                          </span>
                        </div>
                      </label>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <SecondaryButton onClick={() => goToStep(1)}>
                      <ArrowLeft size={13} /> Back to Doctor &amp; Time
                    </SecondaryButton>
                    <PrimaryButton disabled={!canContinue} onClick={() => goToStep(3)}>
                      Continue to Review
                      <ArrowRight size={14} />
                    </PrimaryButton>
                  </div>
                </motion.div>
              )}

              {step === 3 && (
                <motion.div
                  key="step-review"
                  initial={reduce ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={STEP_TRANSITION}
                >
                  <div className="mt-4 rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-4 shadow-[0_12px_32px_-30px_rgba(15,45,74,0.45)]">
                    <div className="flex items-center gap-2">
                      <span className="grid h-8 w-8 place-items-center rounded-full bg-[#EAFBF8] dark:bg-primary/20 text-[#0A9189] dark:text-[#F4F8F5]">
                        <ClipboardCheck size={15} />
                      </span>
                      <div>
                        <h2 className="text-[14px] font-bold text-[#0F2D4A] dark:text-foreground">
                          Review Your Appointment
                        </h2>
                        <p className="text-[12px] text-[#8A99A8] dark:text-foreground-muted">
                          Check the details below before confirming.
                        </p>
                      </div>
                    </div>

                    <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-[#E6EFEE] dark:border-border bg-[#FBFDFD] dark:bg-surface-muted p-2.5">
                      <DoctorPortrait
                        name={doctor.name}
                        photoUrl={doctor.photoUrl}
                        size={42}
                      />
                      <div className="min-w-0">
                        <p className="truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                          {doctor.name}
                        </p>
                        <p className="truncate text-[12px] text-[#8A99A8] dark:text-foreground-muted">
                          {doctor.title}
                        </p>
                      </div>
                    </div>

                    <dl className="mt-2 divide-y divide-[#EEF4F4] dark:divide-border">
                      <ReviewRow label="Specialty" value={doctor.specialty} />
                      <ReviewRow
                        label="Consultation Type"
                        value={
                          consultationType === "Online"
                            ? "Online Consultation"
                            : "In-Person Visit"
                        }
                      />
                      <ReviewRow
                        label="Date"
                        value={
                          flexible
                            ? "Flexible — the clinic proposes a time"
                            : dateKey
                              ? formatLongDate(dateFromKey(dateKey))
                              : "—"
                        }
                      />
                      <ReviewRow
                        label="Time"
                        value={flexible ? "Not selected" : time ? formatSlotTime(time) : "—"}
                      />
                      <ReviewRow
                        label="Location"
                        value={
                          consultationType === "Online"
                            ? "Secure online consultation — a video link would be shared after confirmation."
                            : `${doctor.clinic}, ${doctor.address}`
                        }
                      />
                      <ReviewRow label="Reason for Visit" value={reason || "Not provided"} />
                      <ReviewRow label="Symptoms" value={notes || "Not provided"} />
                    </dl>

                    <div className="mt-3 rounded-xl bg-[#F4FCFA] dark:bg-primary/10 px-3 py-2 text-[11.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
                      This submits an appointment request. The clinic confirms it, and you
                      can reschedule or cancel it from your appointments list once confirmed.
                    </div>
                  </div>

                  <div className="mt-3 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <SecondaryButton onClick={() => goToStep(2)}>
                      <ArrowLeft size={13} /> Back to Details
                    </SecondaryButton>
                    <PrimaryButton disabled={flexible && !narrativeReady} onClick={handleConfirm}>
                      <CheckCircle2 size={14} />
                      Confirm Appointment
                    </PrimaryButton>
                  </div>
                </motion.div>
              )}
            </div>

            {/* Booking summary */}
            <aside className="min-w-0 space-y-3 xl:sticky xl:top-4 xl:self-start">
              <div className="rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-4 shadow-[0_12px_32px_-30px_rgba(15,45,74,0.45)]">
                <div className="flex items-center justify-between">
                  <h2 className="text-[14px] font-bold text-[#0F2D4A] dark:text-foreground">Booking Summary</h2>
                  <span className="rounded-full bg-[#EAFBF8] dark:bg-primary/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[#0A9189] dark:text-[#F4F8F5]">
                    Request
                  </span>
                </div>

                <div className="mt-3 flex items-center gap-2.5 rounded-xl bg-[#F4FCFA] dark:bg-primary/10 p-2.5">
                  <DoctorPortrait
                    name={doctor.name}
                    photoUrl={doctor.photoUrl}
                    size={42}
                  />
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                      {doctor.name}
                    </p>
                    <p className="truncate text-[11.5px] text-[#8A99A8] dark:text-foreground-muted">
                      {doctor.specialty} Specialist
                    </p>
                  </div>
                </div>

                <dl className="mt-3 space-y-2.5">
                  <SummaryRow
                    icon={consultationType === "Online" ? Video : Building2}
                    label="Consultation Type"
                    value={
                      consultationType === "Online"
                        ? "Online Consultation"
                        : "In-Person Visit"
                    }
                  />
                  <SummaryRow
                    icon={CalendarDays}
                    label="Date"
                    value={
                      dateKey ? formatLongDate(dateFromKey(dateKey)) : "Select a date"
                    }
                    muted={!dateKey}
                  />
                  <SummaryRow
                    icon={Clock}
                    label="Time"
                    value={time ? formatSlotTime(time) : "Select a time"}
                    muted={!time}
                  />
                  <SummaryRow
                    icon={MapPin}
                    label="Location"
                    value={
                      consultationType === "Online"
                        ? "Secure video consultation"
                        : doctor.clinic
                    }
                    hint={
                      consultationType === "Online"
                        ? "Link shared after confirmation"
                        : doctor.address
                    }
                  />
                </dl>

                <div className="mt-3 border-t border-[#EEF4F4] dark:border-border pt-2.5">
                  <p className="flex items-center gap-1.5 text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    <Lightbulb size={11} className="text-[#0A9189] dark:text-[#F4F8F5]" />
                    Preparation
                  </p>
                  <p className="mt-1 text-[10px] leading-relaxed text-[#8A99A8] dark:text-foreground-muted">
                    {tips.slice(0, 2).join(" · ")}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-4">
                <div className="flex items-start gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#EAFBF8] dark:bg-primary/20 text-[#0A9189] dark:text-[#F4F8F5]">
                    <Info size={14} />
                  </span>
                  <div>
                    <p className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                      Need to Reschedule?
                    </p>
                    <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
                      You can reschedule or cancel anytime from your appointments.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onBack}
                  className="mt-2.5 inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface text-[12px] font-semibold text-[#33475B] dark:text-foreground transition hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:bg-[#F7FAFA] dark:hover:bg-surface-hover dark:bg-surface-muted hover:text-[#0A9189] dark:hover:text-primary-light"
                >
                  View My Appointments
                </button>
              </div>

              <p className="px-1 text-center text-[10px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
                Requests are reviewed by the clinic. No payment is taken here.
              </p>
            </aside>
          </div>
        </>
      )}
    </section>
  );
}

function StepIndicator({
  step,
  canLeaveStep1,
  canContinue,
  onSelect,
}: {
  step: Step;
  canLeaveStep1: boolean;
  canContinue: boolean;
  onSelect: (step: Step) => void;
}) {
  return (
    <div className="mt-4 flex justify-center">
      <ol className="flex w-full max-w-[560px] items-center">
        {STEP_ITEMS.map((item, index) => {
          const done = step > item.number;
          const active = step === item.number;
          const reachable =
            item.number === 1 || (item.number === 2 ? canLeaveStep1 : canContinue);
          return (
            <li key={item.number} className="flex flex-1 items-center last:flex-none">
              <button
                type="button"
                onClick={() => onSelect(item.number)}
                disabled={!reachable}
                aria-current={active ? "step" : undefined}
                className={cn(
                  "flex shrink-0 items-center gap-1.5",
                  reachable ? "cursor-pointer" : "cursor-not-allowed",
                )}
              >
                <span
                  className={cn(
                    "grid h-7 w-7 place-items-center rounded-full text-[12.5px] font-bold transition",
                    active
                      ? "bg-[#0A9189] dark:bg-primary text-white dark:text-primary-foreground shadow-[0_4px_10px_-4px_rgba(10,145,137,0.8)]"
                      : done
                        ? "bg-[#D7F4EF] dark:bg-primary/25 text-[#0A9189] dark:text-[#F4F8F5]"
                        : "bg-[#EDF3F3] dark:bg-surface-muted text-[#9AA9B8] dark:text-foreground-muted",
                  )}
                >
                  {done ? <Check size={12} strokeWidth={3} /> : item.number}
                </span>
                <span
                  className={cn(
                    "text-[12.5px] font-semibold transition-colors sm:text-[12px]",
                    active
                      ? "text-[#0A9189] dark:text-[#F4F8F5]"
                      : done
                        ? "text-[#33475B] dark:text-foreground"
                        : "text-[#9AA9B8] dark:text-foreground-muted",
                  )}
                >
                  {item.label}
                </span>
              </button>
              {index < STEP_ITEMS.length - 1 && (
                <span
                  aria-hidden
                  className={cn(
                    "mx-2 h-[2px] flex-1 rounded-full transition-colors sm:mx-3",
                    step > item.number ? "bg-[#9EE0D7] dark:bg-primary/60" : "bg-[#E6EFEE] dark:bg-border",
                  )}
                />
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function ConsultationCard({
  active,
  enabled,
  icon: Icon,
  title,
  hint,
  onSelect,
}: {
  active: boolean;
  enabled: boolean;
  icon: LucideIcon;
  title: string;
  hint: string;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      disabled={!enabled}
      onClick={onSelect}
      aria-pressed={active}
      title={enabled ? undefined : "This doctor does not offer this consultation type."}
      className={cn(
        "relative flex items-center gap-3 rounded-xl border p-3 text-left transition",
        active
          ? "border-[#0A9189] dark:border-primary bg-[#F0FCFA] dark:bg-surface-muted ring-1 ring-[#0A9189]/25"
          : enabled
            ? "border-[#E6EFEE] dark:border-border bg-white dark:bg-surface hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:bg-[#FBFDFD] dark:hover:bg-surface-hover dark:bg-surface-muted"
            : "cursor-not-allowed border-[#EEF4F4] dark:border-border bg-[#F8FBFA] dark:bg-surface-muted opacity-70",
      )}
    >
      <span
        className={cn(
          "grid h-10 w-10 shrink-0 place-items-center rounded-lg",
          active
            ? "bg-white dark:bg-surface text-[#0A9189] dark:text-[#F4F8F5]"
            : enabled
              ? "bg-[#F1F7F7] dark:bg-surface-muted text-[#5B6B7C] dark:text-foreground-secondary"
              : "bg-[#F1F5F5] dark:bg-surface-muted text-[#B9C6CC]",
        )}
      >
        <Icon size={18} />
      </span>
      <span className="min-w-0">
        <span
          className={cn(
            "block text-[12.5px] font-semibold",
            active ? "text-[#0A9189] dark:text-[#F4F8F5]" : enabled ? "text-[#0F2D4A] dark:text-foreground" : "text-[#9AA9B8] dark:text-foreground-muted",
          )}
        >
          {title}
        </span>
        <span className="mt-0.5 block text-[11.5px] text-[#8A99A8] dark:text-foreground-muted">
          {enabled ? hint : "Not offered by this doctor"}
        </span>
      </span>
      {active && (
        <span className="absolute right-2 top-2 grid h-4 w-4 place-items-center rounded-full bg-[#0A9189] dark:bg-primary text-white dark:text-primary-foreground">
          <Check size={9} strokeWidth={3} />
        </span>
      )}
    </button>
  );
}

function PrimaryButton({
  children,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#0A9189] to-[#14B8A6] px-4 text-[12.5px] font-semibold text-white shadow-[0_14px_26px_-16px_rgba(10,145,137,0.85)] transition hover:from-[#087F78] hover:to-[#0FA79A] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189] disabled:cursor-not-allowed disabled:from-[#DCEBE9] disabled:to-[#DCEBE9] disabled:text-[#8FAFAB] dark:disabled:from-surface-muted dark:disabled:to-surface-muted dark:disabled:text-foreground-muted disabled:shadow-none sm:w-auto"
    >
      {children}
    </button>
  );
}

function SecondaryButton({
  children,
  onClick,
}: {
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface px-3.5 text-[12px] font-semibold text-[#33475B] dark:text-foreground transition hover:bg-[#F7FAFA] dark:hover:bg-surface-hover dark:bg-surface-muted sm:w-auto"
    >
      {children}
    </button>
  );
}

function SummaryRow({
  icon: Icon,
  label,
  value,
  hint,
  muted,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
  muted?: boolean;
}) {
  return (
    <div className="flex items-start gap-2">
      <Icon size={13} className="mt-[1px] shrink-0 text-[#8A99A8] dark:text-foreground-muted" />
      <div className="min-w-0 flex-1">
        <dt className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[#9AA9B8] dark:text-foreground-muted">
          {label}
        </dt>
        <dd
          className={cn(
            "mt-0.5 text-[12px] font-medium leading-snug",
            muted ? "text-[#9AA9B8] dark:text-foreground-muted" : "text-[#33475B] dark:text-foreground",
          )}
        >
          {value}
        </dd>
        {hint && <p className="mt-0.5 text-[10px] leading-snug text-[#9AA9B8] dark:text-foreground-muted">{hint}</p>}
      </div>
    </div>
  );
}

function ReviewRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2 text-[12.5px]">
      <dt className="shrink-0 text-[#8A99A8] dark:text-foreground-muted">{label}</dt>
      <dd className="min-w-0 text-right font-medium leading-relaxed text-[#33475B] dark:text-foreground">
        {value}
      </dd>
    </div>
  );
}

function DoctorGate({
  invalid,
  onBack,
  onFindDoctor,
}: {
  invalid: boolean;
  onBack: () => void;
  onFindDoctor: () => void;
}) {
  return (
    <div className="mx-auto mt-6 max-w-xl rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface px-5 py-10 text-center shadow-[0_16px_40px_-38px_rgba(15,45,74,0.5)]">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#EAFBF8] dark:bg-primary/20 text-[#0A9189] dark:text-[#F4F8F5]">
        {invalid ? <Info size={21} /> : <Search size={20} />}
      </span>
      <h2 className="mt-3 text-[16px] font-semibold text-[#0F2D4A] dark:text-foreground">
        {invalid ? "Doctor not available" : "Choose a doctor first"}
      </h2>
      <p className="mx-auto mt-1.5 max-w-sm text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
        {invalid
          ? "That doctor is no longer available in the directory. Please choose an available doctor from My Doctors."
          : "New appointments start from My Doctors. Choose a department or search for a doctor, then press Book Appointment on the profile."}
      </p>
      <div className="mt-4 flex flex-col-reverse justify-center gap-2 sm:flex-row">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface px-3.5 text-[12px] font-semibold text-[#33475B] dark:text-foreground transition hover:bg-[#F7FAFA] dark:hover:bg-surface-hover dark:bg-surface-muted"
        >
          <ArrowLeft size={13} /> Back to Appointments
        </button>
        <button
          type="button"
          onClick={onFindDoctor}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#0A9189] dark:bg-primary px-3.5 text-[12px] font-semibold text-white dark:text-primary-foreground transition hover:bg-[#087F78] dark:hover:bg-primary-hover"
        >
          <Stethoscope size={13} /> Find a Doctor
        </button>
      </div>
    </div>
  );
}
