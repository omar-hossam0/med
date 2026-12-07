"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CalendarDays, Mail, MapPin, Phone, UserRound } from "lucide-react";
import { SelectField } from "@/components/ui/SelectField";
import { cn } from "@/lib/cn";
import { ApiError, staffApi } from "@/lib/api/staff";
import { toPatient } from "@/lib/receptionist/adapters";
import {
  GENDERS,
  iso,
  type Gender,
  type ReceptionistPatient,
} from "@/lib/receptionist/types";
import { GhostBtn, Modal, PrimaryBtn } from "./ui";

/**
 * Screen 07 — Edit Patient Information.
 *
 * Opens prefilled from the saved patient and writes through PATCH
 * /api/staff/patients/:id. The Patient ID is read-only: the database makes it
 * immutable because renumbering would break printed records and audit trails.
 *
 * A claimed account's email is its login identity. The server refuses to change
 * it here (409 email_change_requires_patient) and the patient must use their own
 * verified email-change flow, so this dialog reflects that rule in the UI.
 */

type Draft = {
  fullName: string;
  dateOfBirth: string;
  gender: Gender | "";
  phone: string;
  email: string;
  address: string;
};

function toDraft(p: ReceptionistPatient): Draft {
  return {
    fullName: p.name,
    dateOfBirth: p.dateOfBirth,
    gender: p.gender,
    phone: p.phone,
    email: p.email,
    address: p.address ?? "",
  };
}

const SAME = (a: Draft, b: Draft) =>
  a.fullName === b.fullName &&
  a.dateOfBirth === b.dateOfBirth &&
  a.gender === b.gender &&
  a.phone === b.phone &&
  a.email === b.email &&
  a.address === b.address;

export function EditPatientDialog({
  open,
  onClose,
  patient,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  patient: ReceptionistPatient;
  onSave: (updated: ReceptionistPatient) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() => toDraft(patient));
  const [errors, setErrors] = useState<Partial<Record<keyof Draft, string>>>({});
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  // Re-seed whenever the dialog is opened for a (possibly different) patient,
  // so the form is always a true reflection of the saved record.
  useEffect(() => {
    if (!open) return;
    setDraft(toDraft(patient));
    setErrors({});
    setConfirmDiscard(false);
    setFailure(null);
  }, [open, patient]);

  const dirty = !SAME(draft, toDraft(patient));

  const update = (patch: Partial<Draft>) => setDraft((d) => ({ ...d, ...patch }));

  const validate = () => {
    const next: Partial<Record<keyof Draft, string>> = {};
    if (!draft.fullName.trim()) next.fullName = "Full name is required.";
    else if (draft.fullName.trim().length < 2) next.fullName = "Name must be at least 2 characters.";
    if (!draft.dateOfBirth) next.dateOfBirth = "Date of birth is required.";
    else if (draft.dateOfBirth > iso(new Date())) next.dateOfBirth = "Date of birth cannot be in the future.";
    if (!draft.gender) next.gender = "Gender is required.";
    if (!draft.phone.trim()) next.phone = "Phone number is required.";
    if (!draft.email.trim()) next.email = "Email is required.";
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.email)) next.email = "Enter a valid email address.";
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const requestClose = () => {
    if (dirty) {
      setConfirmDiscard(true);
      return;
    }
    onClose();
  };

  const save = async () => {
    if (!validate()) return;
    setSaving(true);
    setFailure(null);
    try {
      // Only send fields the server allows staff to edit. Email is included
      // only for a pending account; for a claimed account it is a login
      // identity the patient alone may change through the verified flow.
      const body: {
        full_name: string;
        date_of_birth?: string;
        gender?: string;
        phone?: string;
        address?: string;
        email?: string;
      } = {
        full_name: draft.fullName.trim(),
        phone: draft.phone.trim(),
        address: draft.address.trim(),
      };
      if (draft.dateOfBirth) body.date_of_birth = draft.dateOfBirth;
      if (draft.gender) {
        body.gender = {
          Female: "female",
          Male: "male",
          "Non-binary": "non_binary",
          "Prefer not to say": "prefer_not_to_say",
        }[draft.gender];
      }
      if (patient.status === "Pending Activation" && draft.email.trim()) {
        body.email = draft.email.trim();
      }

      const { patient: updated } = await staffApi.updatePatient(patient.id, body);
      onSave(toPatient(updated));
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setFailure(err.message);
        if (err.code === "email_change_requires_patient") {
          setErrors({ email: "This patient must change their own email from their settings." });
        }
      } else {
        setFailure("The changes could not be saved.");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={requestClose}
      title="Edit Patient Information"
      subtitle="Administrative details only — no clinical information is edited here."
      width={560}
      footer={
        <>
          <GhostBtn onClick={requestClose}>Cancel</GhostBtn>
          <PrimaryBtn onClick={() => void save()} disabled={!dirty || saving}>
            {saving ? "Saving…" : "Save Changes"}
          </PrimaryBtn>
        </>
      }
    >
      <div className="space-y-3">
        {failure ? (
          <p
            role="alert"
            className="rounded-lg border border-[#F3C9CF] bg-[#FDECEF] px-2.5 py-2 text-[11.5px] text-[#9B2C3A] dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]"
          >
            {failure}
          </p>
        ) : null}
        <div className="flex items-center gap-2.5 rounded-xl border border-[#EDF4F2] bg-[#FAFEFD] px-3 py-2 dark:border-border dark:bg-surface-muted">
          <UserRound size={14} className="shrink-0 text-[#8A99A8] dark:text-foreground-muted" aria-hidden />
          <span className="text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">Patient ID</span>
          <span className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">{patient.patientId}</span>
          <span className="ml-auto text-[10px] font-medium text-[#8A99A8] dark:text-foreground-muted">Read-only</span>
        </div>

        <Field label="Full Name *" error={errors.fullName}>
          <TextInput
            value={draft.fullName}
            onChange={(v) => update({ fullName: v })}
            placeholder="Enter full name"
            invalid={Boolean(errors.fullName)}
          />
        </Field>

        <Field label="Date of Birth *" error={errors.dateOfBirth}>
          <div className="relative">
            <CalendarDays
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A99A8] dark:text-foreground-muted"
              aria-hidden
            />
            <input
              type="date"
              value={draft.dateOfBirth}
              max={iso(new Date())}
              onChange={(e) => update({ dateOfBirth: e.target.value })}
              aria-label="Date of Birth"
              className={cn(
                "medora-field h-[38px] w-full rounded-xl border bg-white pl-9 pr-3 text-[12.5px] text-[#33475B] outline-none transition dark:bg-surface-muted dark:text-foreground",
                errors.dateOfBirth ? "border-[#E5484D]" : "border-[#E2ECEA] dark:border-border",
              )}
            />
          </div>
        </Field>

        <Field label="Gender *" error={errors.gender}>
          <SelectField
            id="edit-patient-gender"
            label="Gender"
            placeholder="Select gender"
            value={draft.gender}
            onChange={(v) => update({ gender: v as Gender })}
            options={GENDERS.map((g) => ({ value: g, label: g }))}
            height={38}
            radiusClassName="rounded-xl"
          />
        </Field>

        <Field label="Phone Number *" error={errors.phone}>
          <div className="relative">
            <Phone
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A99A8] dark:text-foreground-muted"
              aria-hidden
            />
            <TextInput
              value={draft.phone}
              onChange={(v) => update({ phone: v })}
              placeholder="Enter phone number"
              invalid={Boolean(errors.phone)}
              iconPad
            />
          </div>
        </Field>

        <Field label="Email Address *" error={errors.email}>
          <div className="relative">
            <Mail
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A99A8] dark:text-foreground-muted"
              aria-hidden
            />
            <TextInput
              value={draft.email}
              onChange={(v) => update({ email: v })}
              placeholder="Enter email address"
              type="email"
              invalid={Boolean(errors.email)}
              iconPad
            />
          </div>
        </Field>

        <Field label="Address">
          <div className="relative">
            <MapPin
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A99A8] dark:text-foreground-muted"
              aria-hidden
            />
            <TextInput
              value={draft.address}
              onChange={(v) => update({ address: v })}
              placeholder="Enter address (optional)"
              iconPad
            />
          </div>
        </Field>

        <p className="rounded-lg bg-[#F0FBF8] px-2.5 py-2 text-[10.5px] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary">
          Changes are saved to the patient record. Only administrative details are editable here — no clinical
          information.{" "}
          {patient.status === "Pending Activation"
            ? "The email can be edited until the patient claims the account."
            : "The email is the patient's login identity and can only be changed by the patient."}
        </p>
      </div>

      {confirmDiscard && (
        <div
          role="alertdialog"
          aria-label="Discard unsaved changes"
          className="mt-3 flex flex-col gap-2 rounded-xl border border-[#F3C6CB] bg-[#FDECEF] p-3 dark:border-[#E5484D]/40 dark:bg-[#E5484D]/12 sm:flex-row sm:items-center"
        >
          <AlertTriangle size={16} className="shrink-0 text-[#C0353B] dark:text-[#FFC9D1]" aria-hidden />
          <p className="flex-1 text-[11.5px] font-medium text-[#C0353B] dark:text-[#FFC9D1]">
            You have unsaved changes. Discard them?
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmDiscard(false)}
              className="h-7 rounded-full border border-[#F3C6CB] px-2.5 text-[11px] font-medium text-[#C0353B] transition hover:bg-white/60 dark:hover:bg-[#E5484D]/20 dark:border-[#E5484D]/40 dark:text-[#FFC9D1]"
            >
              Keep Editing
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmDiscard(false);
                onClose();
              }}
              className="h-7 rounded-full bg-[#C0353B] px-2.5 text-[11px] font-semibold text-white transition hover:bg-[#A82C32] dark:bg-[#E5484D] dark:hover:bg-[#CF3B40]"
            >
              Discard
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function TextInput({
  value,
  onChange,
  placeholder,
  type = "text",
  invalid,
  iconPad,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
  invalid?: boolean;
  iconPad?: boolean;
}) {
  return (
    <input
      type={type}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      aria-invalid={invalid || undefined}
      className={cn(
        "medora-field h-[38px] w-full rounded-xl border bg-white pr-3 text-[12.5px] text-[#33475B] outline-none transition dark:bg-surface-muted dark:text-foreground",
        iconPad ? "pl-9" : "pl-3",
        invalid ? "border-[#E5484D]" : "border-[#E2ECEA] dark:border-border",
      )}
    />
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
