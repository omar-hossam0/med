"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, CalendarDays, Check, MapPin, UserRound, Mail, Phone, AlertTriangle } from "lucide-react";
import { SelectField } from "@/components/ui/SelectField";
import { ApiError, staffApi, type ApiInvitationResult } from "@/lib/api/staff";
import { toPatient } from "@/lib/receptionist/adapters";
import {
  GENDERS,
  calculateAge,
  formatDateLong,
  iso,
  type Gender,
  type ReceptionistPatient,
} from "@/lib/receptionist/types";
import { GhostBtn, Modal, PrimaryBtn, SecondaryBtn, StepIndicator } from "./ui";

export type RegisterWizardMode =
  | { mode: "standalone"; onPatientCreated?: (patient: ReceptionistPatient) => void }
  | { mode: "booking"; onComplete: (patient: ReceptionistPatient) => void; onCancel: () => void };

type Props = {
  open: boolean;
  onClose: () => void;
} & RegisterWizardMode;

type Draft = {
  fullName: string;
  dateOfBirth: string;
  gender: Gender | "";
  phone: string;
  email: string;
  address: string;
};

const EMPTY: Draft = {
  fullName: "",
  dateOfBirth: "",
  gender: "",
  phone: "",
  email: "",
  address: "",
};

const STEPS = ["Personal Information", "Contact Information", "Review Registration"];

/** UI label → the value the API validates against. */
const GENDER_TO_API: Record<Gender, string> = {
  Female: "female",
  Male: "male",
  "Non-binary": "non_binary",
  "Prefer not to say": "prefer_not_to_say",
};

const INVITATION_REASON: Record<string, string> = {
  mail_not_configured:
    "Mail is not configured on this server, so no activation email was sent. Use “Resend invitation” on the patient record once mail is available.",
  delivery_failed:
    "The account was created but the activation email could not be delivered. Use “Resend invitation” on the patient record.",
};

export function RegisterPatientWizard(props: Props) {
  const { open, onClose } = props;
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [result, setResult] = useState<{ patient: ReceptionistPatient; invitation: ApiInvitationResult } | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [existing, setExisting] = useState<ReceptionistPatient | null>(null);
  const dirty = open && !result && Object.values(draft).some(Boolean);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const reset = () => {
    setStep(0);
    setDraft(EMPTY);
    setErrors({});
    setResult(null);
    setSubmitting(false);
    setFailure(null);
    setExisting(null);
  };

  const close = () => {
    if (submitting) return;
    if (dirty && !window.confirm("Discard this unfinished patient registration?")) return;
    reset();
    onClose();
  };

  const update = (patch: Partial<Draft>) => { setExisting(null); setDraft((d) => ({ ...d, ...patch })); };

  const validateStep = (s: number) => {
    const nextErrors: Partial<Record<keyof Draft, string>> = {};
    if (s === 0) {
      if (!draft.fullName.trim()) nextErrors.fullName = "Full name is required.";
      else if (draft.fullName.trim().length < 2) nextErrors.fullName = "Name must be at least 2 characters.";
      if (!draft.dateOfBirth) nextErrors.dateOfBirth = "Date of birth is required.";
      else if (draft.dateOfBirth > iso(new Date())) nextErrors.dateOfBirth = "Date of birth cannot be in the future.";
      if (!draft.gender) nextErrors.gender = "Gender is required.";
    }
    if (s === 1) {
      if (!draft.phone.trim()) nextErrors.phone = "Phone number is required.";
      if (!draft.email.trim()) nextErrors.email = "Email is required.";
      else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email)) nextErrors.email = "Enter a valid email address.";
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const next = () => {
    if (!validateStep(step)) return;
    if (step < STEPS.length - 1) setStep(step + 1);
  };

  const back = () => {
    if (step > 0) setStep(step - 1);
  };

  /**
   * Real registration.
   *
   * The server creates a pending_activation account with no password and emails
   * a one-time activation link. The receptionist never chooses a password, and
   * no token is ever returned here.
   */
  const confirm = async () => {
    if (!validateStep(0) || !validateStep(1)) return;
    setSubmitting(true);
    setFailure(null);
    try {
      const response = await staffApi.registerPatient({
        full_name: draft.fullName.trim(),
        email: draft.email.trim(),
        date_of_birth: draft.dateOfBirth || undefined,
        gender: draft.gender ? GENDER_TO_API[draft.gender] : undefined,
        phone: draft.phone.trim() || undefined,
        address: draft.address.trim() || undefined,
      });
      setResult({ patient: toPatient(response.patient), invitation: response.invitation });
    } catch (err) {
      try {
        const result = await staffApi.listPatients({ q: draft.email.trim(), limit: 25 });
        const match = result.patients.find((patient) => patient.email.toLowerCase() === draft.email.trim().toLowerCase());
        if (match) setExisting(toPatient(match));
      } catch { /* The registration error remains available when lookup fails. */ }
      if (err instanceof ApiError) {
        // Field-level errors from the server win over the local checks.
        if (err.errors?.length) {
          const mapped: Partial<Record<keyof Draft, string>> = {};
          const fieldMap: Record<string, keyof Draft> = {
            full_name: "fullName",
            date_of_birth: "dateOfBirth",
            gender: "gender",
            phone: "phone",
            email: "email",
            address: "address",
          };
          for (const item of err.errors) {
            const key = fieldMap[item.field];
            if (key) mapped[key] = item.message;
          }
          if (Object.keys(mapped).length) setErrors(mapped);
        }
        setFailure(err.message);
      } else {
        setFailure("The patient could not be registered.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const viewDetails = () => {
    if (!result) return;
    close();
    if (props.mode === "booking") {
      props.onComplete(result.patient);
    } else {
      router.push(`/receptionist/patients/${result.patient.id}`);
      if (props.onPatientCreated) props.onPatientCreated(result.patient);
    }
  };

  const registerAnother = () => reset();

  return (
    <Modal
      open={open}
      onClose={close}
      title={result ? "Registration Result" : "Register Patient"}
      subtitle={result ? undefined : `Step ${step + 1} of ${STEPS.length}: ${STEPS[step]}`}
      width={560}
      footer={
        result ? (
          <>
            <SecondaryBtn onClick={registerAnother}>Register Another Patient</SecondaryBtn>
            {props.mode === "standalone" && <SecondaryBtn onClick={() => { const id = result.patient.id; close(); router.push(`/receptionist/appointments?patient=${id}`); }}>Book appointment</SecondaryBtn>}
            <PrimaryBtn onClick={viewDetails}>{props.mode === "booking" ? "Continue to booking" : "View Patient Details"}</PrimaryBtn>
          </>
        ) : (
          <>
            <GhostBtn onClick={step === 0 ? close : back}>{step === 0 ? "Cancel" : "Back"}</GhostBtn>
            {step < STEPS.length - 1 ? (
              <PrimaryBtn onClick={next}>
                Next
                <ArrowRight size={14} aria-hidden />
              </PrimaryBtn>
            ) : (
              <PrimaryBtn onClick={() => void confirm()} disabled={submitting}>
                {submitting ? "Registering…" : "Confirm Registration"}
              </PrimaryBtn>
            )}
          </>
        )
      }
    >
      {result ? (
        <div className="flex flex-col items-center gap-2 py-2 text-center">
          <span className="grid h-16 w-16 place-items-center rounded-full bg-primary/15 text-foreground">
            <Check size={28} strokeWidth={3} aria-hidden />
          </span>
          <h3 className="text-[16px] font-bold text-[#0F2D4A] dark:text-foreground">
            Patient Registered Successfully!
          </h3>
          <p className="text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
            {result.patient.name} has been added to the patients list.
          </p>
          <div className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-[#EDF4F2] p-3 text-left dark:border-border">
            <UserRound size={14} className="text-[#8A99A8] dark:text-foreground-muted" aria-hidden />
            <span className="text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">Patient ID</span>
            <span className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
              {result.patient.patientId}
            </span>
          </div>

          {result.invitation.sent ? (
            <p className="w-full rounded-lg bg-[#F0FBF8] px-2.5 py-2 text-[10.5px] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary">
              An activation link was emailed to {result.patient.email}. The patient sets their own password
              to claim the account.
            </p>
          ) : (
            <p className="flex w-full items-start gap-1.5 rounded-lg border border-[#F3C9CF] bg-[#FDECEF] px-2.5 py-2 text-left text-[10.5px] text-[#9B2C3A] dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" aria-hidden />
              <span>
                {INVITATION_REASON[result.invitation.reason ?? ""] ??
                  "The activation email could not be sent."}
              </span>
            </p>
          )}
        </div>
      ) : (
        <>
          <StepIndicator steps={STEPS} current={step} />

          {failure ? (
            <p
              role="alert"
              className="mt-3 rounded-lg border border-[#F3C9CF] bg-[#FDECEF] px-2.5 py-2 text-[11.5px] text-[#9B2C3A] dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]"
            >
              {failure}
            </p>
          ) : null}
          {existing && <div className="mt-3 rounded-xl border border-border bg-surface-subtle p-3 text-sm text-foreground">
            <p>An existing account matches this email. Verify the patient before continuing.</p>
            <p className="mt-1 font-semibold">{existing.name} · {existing.patientId}</p>
            <button type="button" className="mt-2 rounded-full bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground" onClick={() => {
              const patient = existing;
              reset(); onClose();
              if (props.mode === "booking") props.onComplete(patient);
              else router.push(`/receptionist/patients/${patient.id}`);
            }}>Use existing patient</button>
          </div>}

          {step === 0 && (
            <div className="mt-4 space-y-3">
              <Field label="Full Name *" error={errors.fullName}>
                <input
                  value={draft.fullName}
                  onChange={(e) => update({ fullName: e.target.value })}
                  placeholder="Enter full name"
                  className="medora-field h-[38px] w-full rounded-xl border border-[#E2ECEA] bg-white px-3 text-[12.5px] text-[#33475B] outline-none transition dark:border-border dark:bg-surface-muted dark:text-foreground"
                />
              </Field>

              <Field label="Date of Birth *" error={errors.dateOfBirth}>
                <div className="relative">
                  <CalendarDays
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A99A8] dark:text-foreground-muted"
                  />
                  <input
                    type="date"
                    value={draft.dateOfBirth}
                    max={iso(new Date())}
                    onChange={(e) => update({ dateOfBirth: e.target.value })}
                    className="medora-field h-[38px] w-full rounded-xl border border-[#E2ECEA] bg-white px-3 pl-9 text-[12.5px] text-[#33475B] outline-none transition dark:border-border dark:bg-surface-muted dark:text-foreground"
                  />
                </div>
              </Field>

              <Field label="Gender *" error={errors.gender}>
                <SelectField
                  id="register-gender"
                  label="Gender"
                  placeholder="Select gender"
                  value={draft.gender}
                  onChange={(v) => update({ gender: v as Gender })}
                  options={GENDERS.map((g) => ({ value: g, label: g }))}
                  height={38}
                  radiusClassName="rounded-xl"
                />
              </Field>
            </div>
          )}

          {step === 1 && (
            <div className="mt-4 space-y-3">
              <Field label="Phone Number *" error={errors.phone}>
                <div className="relative">
                  <Phone
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A99A8] dark:text-foreground-muted"
                  />
                  <input
                    value={draft.phone}
                    onChange={(e) => update({ phone: e.target.value })}
                    placeholder="Enter phone number"
                    className="medora-field h-[38px] w-full rounded-xl border border-[#E2ECEA] bg-white px-3 pl-9 text-[12.5px] text-[#33475B] outline-none transition dark:border-border dark:bg-surface-muted dark:text-foreground"
                  />
                </div>
              </Field>

              <Field label="Email Address *" error={errors.email}>
                <div className="relative">
                  <Mail
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A99A8] dark:text-foreground-muted"
                  />
                  <input
                    type="email"
                    value={draft.email}
                    onChange={(e) => update({ email: e.target.value })}
                    placeholder="Enter email address"
                    className="medora-field h-[38px] w-full rounded-xl border border-[#E2ECEA] bg-white px-3 pl-9 text-[12.5px] text-[#33475B] outline-none transition dark:border-border dark:bg-surface-muted dark:text-foreground"
                  />
                </div>
              </Field>

              <Field label="Address">
                <div className="relative">
                  <MapPin
                    size={14}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A99A8] dark:text-foreground-muted"
                  />
                  <input
                    value={draft.address}
                    onChange={(e) => update({ address: e.target.value })}
                    placeholder="Enter address (optional)"
                    className="medora-field h-[38px] w-full rounded-xl border border-[#E2ECEA] bg-white px-3 pl-9 text-[12.5px] text-[#33475B] outline-none transition dark:border-border dark:bg-surface-muted dark:text-foreground"
                  />
                </div>
              </Field>
            </div>
          )}

          {step === 2 && (
            <div className="mt-4 space-y-3">
              <ReviewSection
                title="Personal Information"
                rows={[
                  ["Full Name", draft.fullName],
                  [
                    "Date of Birth",
                    draft.dateOfBirth
                      ? `${formatDateLong(draft.dateOfBirth)} (${calculateAge(draft.dateOfBirth)} years)`
                      : "—",
                  ],
                  ["Gender", draft.gender || "—"],
                ]}
              />
              <ReviewSection
                title="Contact Information"
                rows={[
                  ["Phone Number", draft.phone || "—"],
                  ["Email Address", draft.email || "—"],
                  ["Address", draft.address || "Not provided"],
                ]}
              />
              <p className="rounded-lg bg-[#F0FBF8] px-2.5 py-2 text-[10.5px] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary">
                Confirming creates the patient record and emails a one-time activation link. The patient sets
                their own password; the front desk never chooses one.
              </p>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 sm:grid-cols-[140px_minmax(0,1fr)] sm:items-start sm:gap-3">
      <label className="pt-2 text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">{label}</label>
      <div>
        {children}
        {error && <p className="mt-1 text-[11.5px] font-medium text-[#E5484D] dark:text-[#FDA4AF]">{error}</p>}
      </div>
    </div>
  );
}

function ReviewSection({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <div className="rounded-xl border border-[#EDF4F2] p-3 dark:border-border">
      <h4 className="mb-2 flex items-center gap-1.5 text-[12px] font-semibold text-[#0A9189] dark:text-[#9FE3B8]">
        <UserRound size={14} aria-hidden />
        {title}
      </h4>
      <dl className="space-y-1.5">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-start justify-between gap-3 text-[11.5px]">
            <dt className="text-[#5B6B7C] dark:text-foreground-secondary">{k}</dt>
            <dd className="text-right font-medium text-[#0F2D4A] dark:text-foreground">{v}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
