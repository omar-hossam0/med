"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarDays, Check, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { SelectField } from "@/components/ui/SelectField";
import { cn } from "@/lib/cn";
import { ApiError, staffApi, type ApiSlot } from "@/lib/api/staff";
import { useDebouncedValue, useDoctors, usePatients, useSlots } from "@/lib/receptionist/hooks";
import {
  formatDate,
  iso,
  VISIT_TYPES,
  type ReceptionistDoctor,
  type ReceptionistPatient,
  type VisitType,
} from "@/lib/receptionist/types";
import { GhostBtn, Initials, Modal, PrimaryBtn, TONE } from "./ui";

/* ------------------------------------------------------------ mini calendar -- */

const pad = (n: number) => String(n).padStart(2, "0");

export function MiniCalendar({
  value,
  onChange,
  disabledBefore,
}: {
  value: string | null;
  onChange: (date: string) => void;
  disabledBefore?: string;
}) {
  const initial = value ? new Date(`${value}T00:00:00`) : new Date();
  const [cursor, setCursor] = useState(new Date(initial.getFullYear(), initial.getMonth(), 1));

  const days = useMemo(() => {
    const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const start = new Date(first);
    start.setDate(1 - first.getDay());
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
  }, [cursor]);

  const todayIso = iso(new Date());

  return (
    <div>
      <div className="mb-2 flex items-center justify-between">
        <button type="button" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1))} aria-label="Previous month" className="grid h-7 w-7 place-items-center rounded-lg text-[#5B6B7C] transition hover:bg-surface-hover dark:text-foreground-secondary">
          <ChevronLeft size={15} />
        </button>
        <p className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
          {cursor.toLocaleDateString("en-US", { month: "long", year: "numeric" })}
        </p>
        <button type="button" onClick={() => setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1))} aria-label="Next month" className="grid h-7 w-7 place-items-center rounded-lg text-[#5B6B7C] transition hover:bg-surface-hover dark:text-foreground-secondary">
          <ChevronRight size={15} />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-0.5 text-center">
        {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map((d) => (
          <span key={d} className="py-1 text-[9.5px] font-semibold uppercase tracking-wide text-[#8A99A8] dark:text-foreground-muted">
            {d}
          </span>
        ))}
        {days.map((d) => {
          const key = iso(d);
          const outside = d.getMonth() !== cursor.getMonth();
          const disabled = disabledBefore ? key < disabledBefore : false;
          const selected = value === key;
          return (
            <button
              key={key}
              type="button"
              disabled={disabled}
              onClick={() => onChange(key)}
              aria-pressed={selected}
              aria-label={formatDate(key)}
              className={cn(
                "grid h-7 place-items-center rounded-lg text-[11.5px] transition",
                outside && "text-[#B9C6C3] dark:text-foreground-muted/50",
                !outside && !selected && "text-[#0F2D4A] hover:bg-[#EFFAF6] dark:text-foreground dark:hover:bg-surface-hover",
                selected && "bg-[#0A9189] font-semibold text-white dark:bg-primary dark:text-primary-foreground",
                key === todayIso && !selected && "ring-1 ring-[#0A9189]/40 dark:ring-primary/50",
                disabled && "cursor-not-allowed opacity-35",
              )}
            >
              {d.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ wizard -- */

type Draft = {
  patient: ReceptionistPatient | null;
  doctor: ReceptionistDoctor | null;
  consultationType: "in_person" | "online";
  visitType: VisitType;
  reason: string;
  date: string | null;
  slot: ApiSlot | null;
};

const EMPTY: Draft = {
  patient: null,
  doctor: null,
  consultationType: "in_person",
  visitType: "General Checkup",
  reason: "",
  date: null,
  slot: null,
};

const STEPS = ["Select Patient", "Appointment Details", "Date & Time", "Review & Confirm"];

const VISIT_TYPE_TO_API: Record<VisitType, string> = {
  "General Checkup": "general_checkup",
  Consultation: "consultation",
  "Follow-up": "follow_up",
};

function initialStepFor(preselect?: ReceptionistPatient | null) {
  return preselect ? 1 : 0;
}

export function BookingWizard({
  open,
  onClose,
  onViewAppointment,
  preselect,
  onCreatePatient,
}: {
  open: boolean;
  onClose: () => void;
  onViewAppointment: (id: string) => void;
  preselect?: ReceptionistPatient | null;
  onCreatePatient?: () => void;
}) {
  const [step, setStep] = useState(() => initialStepFor(preselect));
  const [draft, setDraft] = useState<Draft>(() => ({ ...EMPTY, patient: preselect ?? null }));
  const [query, setQuery] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ id: string } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const dirty = open && !result && (step > initialStepFor(preselect) || Boolean(draft.doctor) || Boolean(draft.reason.trim()) || Boolean(draft.patient && !preselect));
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const debouncedQuery = useDebouncedValue(query, 300);

  const patientsState = usePatients({ q: debouncedQuery.trim() || undefined, limit: 100 });
  const doctorsState = useDoctors();
  const slotsState = useSlots(draft.doctor?.id ?? null, draft.date, draft.consultationType);

  const reset = () => {
    setStep(initialStepFor(preselect));
    setDraft({ ...EMPTY, patient: preselect ?? null });
    setQuery("");
    setSubmitting(false);
    setResult(null);
    setFailure(null);
  };

  useEffect(() => {
    if (!open || !preselect) return;
    setDraft((d) => (d.patient?.id === preselect.id ? d : { ...d, patient: preselect }));
    setStep((s) => (s === 0 ? 1 : s));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, preselect?.id]);

  const close = () => {
    if (submitting) return;
    if (dirty && !window.confirm("Discard this unfinished booking?")) return;
    reset();
    onClose();
  };

  const patients = patientsState.data?.patients ?? [];
  const doctors = doctorsState.data ?? [];
  const slots = slotsState.data ?? [];

  const canNext =
    (step === 0 && !!draft.patient) ||
    (step === 1 && !!draft.doctor && !!draft.visitType) ||
    (step === 2 && !!draft.date && !!draft.slot) ||
    step === 3;

  /**
   * Real booking.
   *
   * Staff bookings are created already confirmed: the receptionist is the
   * confirming authority. The backend re-checks the slot inside a transaction,
   * so a concurrent booking yields a 409 slot_taken rather than a double slot.
   */
  const confirm = async () => {
    if (!draft.patient || !draft.doctor || !draft.date || !draft.slot) return;
    setSubmitting(true);
    setFailure(null);
    try {
      const { appointment } = await staffApi.createAppointment({
        patient_id: draft.patient.id,
        doctor_id: draft.doctor.id,
        consultation_type: draft.consultationType,
        visit_type: VISIT_TYPE_TO_API[draft.visitType],
        scheduled_start_at: draft.slot.startsAt,
        scheduled_end_at: draft.slot.endsAt,
        reason: draft.reason.trim() || undefined,
      });
      setResult({ id: appointment.id });
      window.dispatchEvent(new Event("medora:appointments-changed"));
    } catch (err) {
      // A lost response can leave a committed booking. Recover its exact
      // patient, doctor and interval before offering another attempt.
      try {
        const existing = await staffApi.listAppointments({ doctor_id: draft.doctor.id, patient: draft.patient.name, date: draft.date, limit: 100 });
        const booked = existing.appointments.find((item) => item.patientId === draft.patient?.id && item.rawStatus === "confirmed" && new Date(item.startsAt ?? "").getTime() === new Date(draft.slot?.startsAt ?? "").getTime() && new Date(item.endsAt ?? "").getTime() === new Date(draft.slot?.endsAt ?? "").getTime());
        if (booked) {
          setResult({ id: booked.id });
          window.dispatchEvent(new Event("medora:appointments-changed"));
          return;
        }
      } catch { /* Keep the original error and draft when recovery is unavailable. */ }
      if (err instanceof ApiError && err.code === "slot_taken") {
        // The slot was taken between generation and submission. Keep every
        // selection and send the receptionist back to pick another slot.
        setFailure("That slot was just taken. Choose another time.");
        setDraft((d) => ({ ...d, slot: null }));
        setStep(2);
        await slotsState.reload();
      } else {
        setFailure(
          err instanceof ApiError ? err.message : "The appointment could not be booked.",
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="Book Appointment"
      subtitle={result ? undefined : `Step ${step + 1} of 4: ${STEPS[step]}`}
      width={620}
      footer={
        result ? (
          <PrimaryBtn onClick={() => { const id = result.id; close(); onViewAppointment(id); }}>
            View Appointment
          </PrimaryBtn>
        ) : (
          <>
            {step > 0 && <GhostBtn onClick={() => setStep(step - 1)}>Back</GhostBtn>}
            {step < 3 ? (
              <PrimaryBtn disabled={!canNext} onClick={() => setStep(step + 1)}>
                Next
                <ChevronRight size={14} aria-hidden />
              </PrimaryBtn>
            ) : (
              <PrimaryBtn disabled={submitting || !canNext} onClick={() => void confirm()}>
                {submitting ? "Booking…" : "Confirm Booking"}
              </PrimaryBtn>
            )}
          </>
        )
      }
    >
      {result ? (
        <div className="flex flex-col items-center gap-2 py-2 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-[#E7FBF8] dark:bg-primary/20 text-[#059669] dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8]">
            <Check size={24} strokeWidth={3} aria-hidden />
          </span>
          <h3 className="text-[16px] font-bold text-[#0F2D4A] dark:text-foreground">Appointment Booked!</h3>
          <p className="text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
            The booking is confirmed and the patient has been notified.
          </p>
        </div>
      ) : (
        <>
          {failure ? (
            <p
              role="alert"
              className="mb-3 rounded-lg border border-[#F3C9CF] bg-[#FDECEF] px-2.5 py-2 text-[11.5px] text-[#9B2C3A] dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]"
            >
              {failure}
            </p>
          ) : null}

          {step === 0 && (
            <div>
              <div className="relative">
                <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A99A8]" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name, phone, or ID"
                  aria-label="Search patients"
                  className="h-9 w-full rounded-full border border-[#E8EFEF] bg-[#F7FAFA] pl-9 pr-3 text-[12px] outline-none focus:border-primary/40 focus:bg-surface dark:border-input-border dark:bg-input-background dark:text-foreground"
                />
              </div>

              <p className="mb-1.5 mt-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8A99A8] dark:text-foreground-muted">
                {query ? "Search results" : "Registered patients"}
              </p>
              <ul className="max-h-[260px] space-y-1 overflow-y-auto">
                {patients.map((p) => {
                  const active = draft.patient?.id === p.id;
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        onClick={() => setDraft((d) => ({ ...d, patient: p }))}
                        aria-pressed={active}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition",
                          active
                            ? "border-[#0A9189] bg-[#F0FBF8] dark:border-primary dark:bg-primary/15"
                            : "border-transparent hover:bg-surface-hover",
                        )}
                      >
                        <Initials name={p.name} size={30} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">{p.name}</span>
                          <span className="block truncate text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                            {p.patientId} · {p.phone}
                          </span>
                        </span>
                        {active && <Check size={15} className="text-[#0A9189] dark:text-[#C9E8B8]" aria-hidden />}
                      </button>
                    </li>
                  );
                })}
                {patientsState.status === "loading" && (
                  <li className="px-2 py-6 text-center text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                    Loading patients…
                  </li>
                )}
                {patientsState.status === "ready" && patients.length === 0 && (
                  <li className="px-2 py-6 text-center text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                    No patient matches that search.
                  </li>
                )}
              </ul>

              <button
                type="button"
                onClick={onCreatePatient}
                disabled={!onCreatePatient}
                className="mt-2 w-full rounded-xl border border-dashed border-[#CFE3DE] py-2 text-[11.5px] font-medium text-[#0A9189] transition hover:bg-[#F5FDFB] disabled:cursor-not-allowed disabled:opacity-50 dark:border-border dark:text-[#C9E8B8] dark:hover:bg-surface-hover"
              >
                + Register New Patient
              </button>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#0F2D4A] dark:text-foreground">Visit type</label>
                <SelectField
                  id="visit-type"
                  label=""
                  placeholder="Select visit type"
                  value={draft.visitType}
                  onChange={(v) => setDraft((d) => ({ ...d, visitType: v as VisitType }))}
                  options={VISIT_TYPES.map((v) => ({ value: v, label: v }))}
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-[#0F2D4A] dark:text-foreground">Consultation type</label>
                <SelectField
                  id="consultation-type"
                  label=""
                  placeholder="Consultation type"
                  value={draft.consultationType}
                  onChange={(v) =>
                    setDraft((d) => ({
                      ...d,
                      consultationType: v === "online" ? "online" : "in_person",
                      slot: null,
                    }))
                  }
                  options={[
                    { value: "in_person", label: "In-Person" },
                    { value: "online", label: "Online" },
                  ]}
                />
              </div>

              <div>
                <p className="mb-1 text-[11px] font-medium text-[#0F2D4A] dark:text-foreground">Doctor</p>
                <ul className="max-h-[220px] space-y-1 overflow-y-auto">
                  {doctors.map((doc) => {
                    const active = draft.doctor?.id === doc.id;
                    return (
                      <li key={doc.id}>
                        <button
                          type="button"
                          onClick={() => setDraft((d) => ({ ...d, doctor: doc, slot: null }))}
                          aria-pressed={active}
                          className={cn(
                            "flex w-full items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition",
                            active
                              ? "border-[#0A9189] bg-[#F0FBF8] dark:border-primary dark:bg-primary/15"
                              : "border-[#EDF4F2] hover:bg-surface-hover dark:border-border",
                          )}
                        >
                          <Initials name={doc.name.replace("Dr. ", "")} size={28} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">{doc.name}</span>
                            <span className="block truncate text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">{doc.specialty}</span>
                          </span>
                          {active && <Check size={15} className="text-[#0A9189] dark:text-[#C9E8B8]" aria-hidden />}
                        </button>
                      </li>
                    );
                  })}
                  {doctorsState.status === "loading" && (
                    <li className="px-2 py-6 text-center text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                      Loading doctors…
                    </li>
                  )}
                  {doctorsState.status === "ready" && doctors.length === 0 && (
                    <li className="px-2 py-6 text-center text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                      No verified doctors are available for booking.
                    </li>
                  )}
                </ul>
              </div>

              <div>
                <label htmlFor="reason" className="mb-1 block text-[11px] font-medium text-[#0F2D4A] dark:text-foreground">
                  Reason <span className="font-normal text-[#8A99A8]">(optional)</span>
                </label>
                <textarea
                  id="reason"
                  rows={2}
                  value={draft.reason}
                  onChange={(e) => setDraft((d) => ({ ...d, reason: e.target.value }))}
                  placeholder="Administrative note for the front desk"
                  className="w-full resize-none rounded-xl border border-[#E8EFEF] bg-[#F7FAFA] px-3 py-2 text-[12px] outline-none focus:border-primary/40 focus:bg-surface dark:border-input-border dark:bg-input-background dark:text-foreground"
                />
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-3">
              <MiniCalendar
                value={draft.date}
                onChange={(date) => setDraft((d) => ({ ...d, date, slot: null }))}
                disabledBefore={iso(new Date())}
              />

              <div>
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8A99A8] dark:text-foreground-muted">
                  Available time slots
                </p>
                {!draft.doctor ? (
                  <p className="text-[10.5px] text-[#B45309] dark:text-[#FCD34D]">Choose a doctor first.</p>
                ) : !draft.date ? (
                  <p className="text-[10.5px] text-[#B45309] dark:text-[#FCD34D]">Pick a date to see its slots.</p>
                ) : slotsState.status === "loading" ? (
                  <p className="text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">Loading available slots…</p>
                ) : slotsState.status === "error" ? (
                  <p role="alert" className="text-xs text-foreground">{slotsState.error} <button type="button" className="font-semibold underline" onClick={() => void slotsState.reload()}>Retry slots</button></p>
                ) : slots.length === 0 ? (
                  <p className="text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                    This doctor has no availability configured for that day.
                  </p>
                ) : (
                  <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                    {slots.map((slot) => {
                      const off = !slot.available;
                      const active = draft.slot?.startsAt === slot.startsAt;
                      return (
                        <button
                          key={slot.startsAt}
                          type="button"
                          disabled={off}
                          onClick={() => setDraft((d) => ({ ...d, slot }))}
                          aria-pressed={active}
                          className={cn(
                            "rounded-lg border px-2 py-1.5 text-[11px] font-medium transition",
                            active
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-[#E3EEEC] text-[#0F2D4A] hover:border-[#BFE3DA] hover:bg-[#F5FDFB] dark:border-border dark:text-foreground dark:hover:bg-surface-hover",
                            off && "cursor-not-allowed border-dashed opacity-40",
                          )}
                        >
                          {slot.time}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {step === 3 && (
            <div>
              <dl className="divide-y divide-[#EDF4F2] rounded-xl border border-[#EDF4F2] px-3 dark:divide-border dark:border-border">
                {[
                  ["Patient", draft.patient?.name ?? "—"],
                  ["Doctor", `${draft.doctor?.name ?? "—"}${draft.doctor ? ` · ${draft.doctor.specialty}` : ""}`],
                  ["Visit type", draft.visitType],
                  ["Consultation type", draft.consultationType === "online" ? "Online" : "In-Person"],
                  ["Date", draft.date ? formatDate(draft.date) : "—"],
                  ["Time", draft.slot?.time ?? "—"],
                  ["Reason", draft.reason || "—"],
                ].map(([k, v]) => (
                  <div key={k} className="flex items-start justify-between gap-4 py-2">
                    <dt className="text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">{k}</dt>
                    <dd className="text-right text-[11.5px] font-medium text-[#0F2D4A] dark:text-foreground">{v}</dd>
                  </div>
                ))}
              </dl>
              <p className={cn("mt-2 rounded-lg px-2.5 py-2 text-[10.5px]", TONE.neutral.bg, TONE.neutral.fg)}>
                Confirming creates a confirmed booking and emails the patient. The slot is re-checked on the server,
                so a concurrent booking will be rejected rather than double-booked.
              </p>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

export { CalendarDays };
