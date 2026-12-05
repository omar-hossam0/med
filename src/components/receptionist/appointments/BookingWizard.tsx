"use client";

import { useEffect, useMemo, useState } from "react";
import { CalendarDays, Check, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { SelectField } from "@/components/ui/SelectField";
import { cn } from "@/lib/cn";
import {
  DOCTORS,
  PATIENTS,
  TIME_SLOTS,
  UNAVAILABLE_SLOTS,
  VISIT_TYPES,
  formatDate,
  iso,
  type PreviewDoctor,
  type PreviewPatient,
  type VisitType,
} from "@/lib/receptionist/appointments-preview-data";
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
  const initial = value ? new Date(value) : new Date();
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
  patient: PreviewPatient | null;
  doctor: PreviewDoctor | null;
  visitType: VisitType;
  reason: string;
  date: string | null;
  time: string | null;
};

const EMPTY: Draft = { patient: null, doctor: null, visitType: "General Checkup", reason: "", date: null, time: null };

const STEPS = ["Select Patient", "Appointment Details", "Date & Time", "Review & Confirm"];

/**
 * When the wizard is opened from a patient context (`?patient=`), the patient
 * step is already satisfied — the wizard still shows it as completed so the
 * receptionist can go back and change the selection.
 */
function initialStepFor(preselect?: PreviewPatient | null) {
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
  /** Patient chosen on the Patients module / passed via `?patient=`. */
  preselect?: PreviewPatient | null;
  /** Opens the shared Register Patient wizard (Screen 04) without leaving the booking flow. */
  onCreatePatient?: () => void;
}) {
  const [step, setStep] = useState(() => initialStepFor(preselect));
  const [draft, setDraft] = useState<Draft>(() => ({ ...EMPTY, patient: preselect ?? null }));
  const [query, setQuery] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<"booked" | "conflict" | null>(null);

  const reset = () => {
    setStep(initialStepFor(preselect));
    setDraft({ ...EMPTY, patient: preselect ?? null });
    setQuery("");
    setSubmitting(false);
    setResult(null);
  };

  // Adopt a patient chosen elsewhere (e.g. registered inline, or `?patient=`
  // resolved after mount) without discarding the doctor/date already picked.
  useEffect(() => {
    if (!open || !preselect) return;
    setDraft((d) => (d.patient?.id === preselect.id ? d : { ...d, patient: preselect }));
    setStep((s) => (s === 0 ? 1 : s));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, preselect?.id]);

  const close = () => {
    reset();
    onClose();
  };

  const patients = PATIENTS.filter((p) =>
    `${p.name} ${p.phone}`.toLowerCase().includes(query.toLowerCase()),
  );

  const canNext =
    (step === 0 && !!draft.patient) ||
    (step === 1 && !!draft.doctor && !!draft.visitType) ||
    (step === 2 && !!draft.date && !!draft.time) ||
    step === 3;

  const confirm = () => {
    setSubmitting(true);
    // Preview only: no request is sent, nothing is persisted.
    window.setTimeout(() => {
      setSubmitting(false);
      setResult("booked");
    }, 550);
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
          <PrimaryBtn onClick={() => onViewAppointment("a1")}>View Appointment</PrimaryBtn>
        ) : (
          <>
            {step > 0 && <GhostBtn onClick={() => setStep(step - 1)}>Back</GhostBtn>}
            {step < 3 ? (
              <PrimaryBtn disabled={!canNext} onClick={() => setStep(step + 1)}>
                Next
                <ChevronRight size={14} aria-hidden />
              </PrimaryBtn>
            ) : (
              <PrimaryBtn disabled={submitting} onClick={confirm}>
                {submitting ? "Booking…" : "Confirm Booking"}
              </PrimaryBtn>
            )}
          </>
        )
      }
    >
      {result === "booked" && (
        <div className="flex flex-col items-center gap-2 py-2 text-center">
          <span className="grid h-12 w-12 place-items-center rounded-full bg-[#E7FBF8] dark:bg-primary/20 text-[#059669] dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8]">
            <Check size={24} strokeWidth={3} aria-hidden />
          </span>
          <h3 className="text-[16px] font-bold text-[#0F2D4A] dark:text-foreground">Appointment Booked!</h3>
          <p className="text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
            This is a preview result — no record was saved to the database.
          </p>
          <dl className="mt-2 w-full rounded-xl border border-[#EDF4F2] p-3 text-left text-[11.5px] dark:border-border">
            {[
              ["Patient", draft.patient?.name ?? "—"],
              ["Doctor", draft.doctor?.name ?? "—"],
              ["Date", draft.date ? formatDate(draft.date) : "—"],
              ["Time", draft.time ?? "—"],
              ["Visit type", draft.visitType],
            ].map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 py-0.5">
                <dt className="text-[#5B6B7C] dark:text-foreground-secondary">{k}</dt>
                <dd className="font-medium text-[#0F2D4A] dark:text-foreground">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {result === "conflict" && (
        <div className="py-2 text-center">
          <h3 className="text-[14px] font-semibold text-[#0F2D4A] dark:text-foreground">
            This time slot is no longer available
          </h3>
          <p className="mt-1 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
            Please select another available appointment time. Your patient and doctor selections are kept.
          </p>
          <div className="mt-3">
            <GhostBtn
              onClick={() => {
                setResult(null);
                setDraft((d) => ({ ...d, time: null }));
                setStep(2);
              }}
            >
              Back to date & time
            </GhostBtn>
          </div>
        </div>
      )}

      {!result && step === 0 && (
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
            Recent patients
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
                      <span className="block truncate text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">{p.phone}</span>
                    </span>
                    {active && <Check size={15} className="text-[#0A9189] dark:text-[#C9E8B8]" aria-hidden />}
                  </button>
                </li>
              );
            })}
            {patients.length === 0 && (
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
          <p className="mt-1 text-[10px] text-[#8A99A8] dark:text-foreground-muted">
            Opens the Patients module registration form and returns here with the new patient selected.
          </p>
        </div>
      )}

      {!result && step === 1 && (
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
            <p className="mb-1 text-[11px] font-medium text-[#0F2D4A] dark:text-foreground">Doctor</p>
            <ul className="space-y-1">
              {DOCTORS.map((doc) => {
                const active = draft.doctor?.id === doc.id;
                return (
                  <li key={doc.id}>
                    <button
                      type="button"
                      onClick={() => setDraft((d) => ({ ...d, doctor: doc, time: null }))}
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

      {!result && step === 2 && (
        <div className="space-y-3">
          <MiniCalendar
            value={draft.date}
            onChange={(date) => setDraft((d) => ({ ...d, date, time: null }))}
            disabledBefore={iso(new Date())}
          />

          <div>
            <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-[#8A99A8] dark:text-foreground-muted">
              Available time slots
            </p>
            <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
              {TIME_SLOTS.map((slot) => {
                const off = UNAVAILABLE_SLOTS.includes(slot);
                const active = draft.time === slot;
                return (
                  <button
                    key={slot}
                    type="button"
                    disabled={off}
                    onClick={() => setDraft((d) => ({ ...d, time: slot }))}
                    aria-pressed={active}
                    className={cn(
                      "rounded-lg border px-2 py-1.5 text-[11px] font-medium transition",
                      active
                        ? "border-[#0A9189] bg-[#0A9189] text-white dark:border-primary dark:bg-primary dark:text-primary-foreground"
                        : "border-[#E3EEEC] text-[#0F2D4A] hover:border-[#BFE3DA] hover:bg-[#F5FDFB] dark:border-border dark:text-foreground dark:hover:bg-surface-hover",
                      off && "cursor-not-allowed border-dashed opacity-40",
                    )}
                  >
                    {slot}
                  </button>
                );
              })}
            </div>
            {!draft.date && (
              <p className="mt-2 text-[10.5px] text-[#B45309] dark:text-[#FCD34D]">Pick a date to see its slots.</p>
            )}
          </div>
        </div>
      )}

      {!result && step === 3 && (
        <div>
          <dl className="divide-y divide-[#EDF4F2] rounded-xl border border-[#EDF4F2] px-3 dark:divide-border dark:border-border">
            {[
              ["Patient", draft.patient?.name ?? "—"],
              ["Doctor", `${draft.doctor?.name ?? "—"}${draft.doctor ? ` · ${draft.doctor.specialty}` : ""}`],
              ["Visit type", draft.visitType],
              ["Date", draft.date ? formatDate(draft.date) : "—"],
              ["Time", draft.time ?? "—"],
              ["Reason", draft.reason || "—"],
            ].map(([k, v]) => (
              <div key={k} className="flex items-start justify-between gap-4 py-2">
                <dt className="text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">{k}</dt>
                <dd className="text-right text-[11.5px] font-medium text-[#0F2D4A] dark:text-foreground">{v}</dd>
              </div>
            ))}
          </dl>
          <p className={cn("mt-2 rounded-lg px-2.5 py-2 text-[10.5px]", TONE.neutral.bg, TONE.neutral.fg)}>
            Preview only — confirming here does not create a database record.
          </p>
          <button type="button" onClick={() => setResult("conflict")} className="mt-2 text-[10.5px] text-[#5B6B7C] underline dark:text-foreground-muted">
            Simulate a scheduling conflict
          </button>
        </div>
      )}
    </Modal>
  );
}

export { CalendarDays };
