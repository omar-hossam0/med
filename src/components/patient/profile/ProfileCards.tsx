"use client";

import { useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  CalendarDays,
  CircleUserRound,
  ClipboardList,
  HeartPulse,
  IdCard,
  Mail,
  Pencil,
  Phone,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";
import { Avatar } from "@/components/patient/ui";
import { SelectField } from "@/components/ui/SelectField";
import { cn } from "@/lib/cn";
import type { PatientProfile } from "@/lib/api/patient";

/* ------------------------------------------------------------------ */
/* Shared bits                                                         */
/* ------------------------------------------------------------------ */

export const CARD =
  "rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-4 shadow-[0_10px_30px_-26px_rgba(15,45,74,0.32)] sm:p-5";

export function CardHeading({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#EAFBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]">
          <Icon size={15} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-[14px] font-bold tracking-[-0.01em] text-[#0F2D4A] dark:text-foreground">
            {title}
          </h2>
          {description && (
            <p className="mt-0.5 text-[11.5px] leading-snug text-[#8A99A8] dark:text-foreground-muted">
              {description}
            </p>
          )}
        </div>
      </div>
      {action}
    </div>
  );
}

/** Read-only value chip used by every profile row. */
function ValueChip({
  children,
  muted,
}: {
  children: React.ReactNode;
  muted?: boolean;
}) {
  return (
    <div
      className={cn(
        "flex min-h-[38px] items-center rounded-xl border border-[#EDF3F2] bg-[#F7FBFA] px-3 py-1.5 text-[12.5px] dark:border-border dark:bg-surface-muted",
        muted
          ? "text-[#8A99A8] dark:text-foreground-muted"
          : "text-[#33475B] dark:text-foreground",
      )}
    >
      {children}
    </div>
  );
}

function FieldRow({
  icon: Icon,
  label,
  value,
  muted,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className="grid gap-1 sm:grid-cols-[150px_minmax(0,1fr)] sm:items-center sm:gap-3">
      <span className="flex items-center gap-2 text-[12px] font-medium text-[#5B6B7C] dark:text-foreground-secondary">
        <Icon size={13} aria-hidden className="shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
        {label}
      </span>
      <ValueChip muted={muted}>{value}</ValueChip>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Hero                                                                */
/* ------------------------------------------------------------------ */

export function ProfileHero({
  fullName,
  roleLabel,
  onEdit,
  editing,
}: {
  fullName: string;
  roleLabel: string;
  onEdit: () => void;
  editing: boolean;
}) {
  return (
    <section className="relative isolate overflow-hidden rounded-2xl border border-[#CFE9E5] bg-[linear-gradient(135deg,#F2FCF9_0%,#E6F8F4_55%,#DCF4EE_100%)] px-4 py-5 shadow-[0_16px_40px_-32px_rgba(10,145,137,0.55)] dark:border-border dark:bg-[linear-gradient(135deg,#1F4238_0%,#25483E_55%,#2E5B4D_100%)] sm:px-6 sm:py-7">
      {/* Decorative healthcare marks — contained, non-interactive. */}
      {/* Heart-pulse mark: sits in the gap between the identity block and the
          Edit button, and only appears when that gap actually exists. */}
      <svg
        aria-hidden
        className="pointer-events-none absolute right-[212px] top-1/2 hidden h-16 w-28 -translate-y-1/2 opacity-25 lg:block dark:opacity-30"
        viewBox="0 0 112 64"
        fill="none"
      >
        <path
          d="M56 52C34 38 20 28 20 18a11 11 0 0 1 20-6l4 5 4-5a11 11 0 0 1 20 6c0 10-14 20-32 34z"
          stroke="#0A9189"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <path
          d="M6 34h14l6-10 7 20 7-14 5 8h12"
          stroke="#0A9189"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>

      {/* Medical cross — pinned to the far corner on every width. */}
      <svg
        aria-hidden
        className="pointer-events-none absolute -right-3 -top-3 h-20 w-20 opacity-[0.16] dark:opacity-[0.18] sm:h-24 sm:w-24"
        viewBox="0 0 96 96"
        fill="none"
      >
        <path d="M40 14h16v26h26v16H56v26H40V56H14V40h26z" fill="#0A9189" />
      </svg>
      <svg
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-10 w-full opacity-60 dark:opacity-30"
        viewBox="0 0 800 40"
        preserveAspectRatio="none"
        fill="none"
      >
        <path d="M0 22C140 4 260 34 400 22C540 10 660 34 800 18V40H0Z" fill="#FFFFFF" fillOpacity="0.45" />
        <path
          d="M0 30C140 12 260 40 400 28C540 16 660 40 800 24"
          stroke="#8FDCD0"
          strokeOpacity="0.5"
          strokeWidth="1.5"
        />
      </svg>

      <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-center gap-3.5 sm:gap-4">
          <span className="relative shrink-0">
            <span className="block rounded-full ring-4 ring-white/70 dark:ring-white/10">
              <Avatar name={fullName || "Patient"} size={76} />
            </span>
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-[19px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[22px]">
                {fullName}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#0A9189] px-2 py-[3px] text-[10.5px] font-semibold text-white dark:bg-primary/30 dark:text-[#F4F8F5]">
                <IdCard size={10} aria-hidden />
                {roleLabel}
              </span>
            </div>
            <p className="mt-1 text-[12px] leading-snug text-[#5B6B7C] dark:text-foreground-secondary sm:text-[12.5px]">
              Managing my health and care with Medora.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onEdit}
          disabled={editing}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#0A9189] px-4 text-[12.5px] font-semibold text-white shadow-[0_10px_22px_-14px_rgba(10,145,137,0.9)] transition duration-150 hover:bg-[#087F78] active:translate-y-[1px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
        >
          <Pencil size={13} aria-hidden />
          Edit Profile
        </button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Personal information                                                */
/* ------------------------------------------------------------------ */

export function PersonalInformationCard({
  profile,
  editing,
  draft,
  onDraft,
  errors,
  readOnly,
}: {
  profile: PatientProfile | null;
  editing: boolean;
  draft: { phone: string; date_of_birth: string; gender: string };
  onDraft: (patch: Partial<typeof draft>) => void;
  errors: Record<string, string | undefined>;
  readOnly: boolean;
}) {
  const dobLabel = profile?.date_of_birth
    ? new Date(`${profile.date_of_birth}T00:00:00`).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "";

  const genderLabel = GENDER_LABELS[profile?.gender ?? ""] ?? "";

  return (
    <section className={CARD}>
      <CardHeading
        icon={CircleUserRound}
        title="Personal Information"
        description="Your basic details and contact information."
      />

      <div className="mt-4 space-y-2.5">
        <FieldRow
          icon={Users}
          label="Full Name"
          value={profile?.full_name || "Not provided"}
          muted={!profile?.full_name}
        />
        <FieldRow
          icon={Mail}
          label="Email"
          value={profile?.email || "Not provided"}
          muted={!profile?.email}
        />

        {editing ? (
          <>
            <EditRow icon={Phone} label="Phone Number" error={errors.phone}>
              <input
                id="profile-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={draft.phone}
                onChange={(event) => onDraft({ phone: event.target.value })}
                placeholder="+20 100 123 4567"
                className="medora-field h-[38px] w-full rounded-xl border border-[#E2ECEA] bg-white px-3 text-[12.5px] text-[#33475B] outline-none transition dark:border-border dark:bg-surface-muted dark:text-foreground"
              />
            </EditRow>

            <EditRow icon={CalendarDays} label="Date of Birth" error={errors.date_of_birth}>
              <input
                id="profile-dob"
                type="date"
                value={draft.date_of_birth}
                max={new Date().toISOString().slice(0, 10)}
                onChange={(event) => onDraft({ date_of_birth: event.target.value })}
                className="medora-field h-[38px] w-full rounded-xl border border-[#E2ECEA] bg-white px-3 text-[12.5px] text-[#33475B] outline-none transition dark:border-border dark:bg-surface-muted dark:text-foreground"
              />
            </EditRow>

            <div className="grid gap-1 sm:grid-cols-[150px_minmax(0,1fr)] sm:items-start sm:gap-3">
              <span className="flex items-center gap-2 pt-2 text-[12px] font-medium text-[#5B6B7C] dark:text-foreground-secondary">
                <Users size={13} aria-hidden className="shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
                Gender
              </span>
              <div>
                <GenderSelect
                  value={draft.gender}
                  onChange={(value) => onDraft({ gender: value })}
                />
                {errors.gender && (
                  <p className="mt-1 text-[11.5px] font-medium text-[#C0353B] dark:text-[#FFC9D1]">
                    {errors.gender}
                  </p>
                )}
              </div>
            </div>
          </>
        ) : (
          <>
            <FieldRow
              icon={Phone}
              label="Phone Number"
              value={profile?.phone || "Not provided"}
              muted={!profile?.phone}
            />
            <FieldRow
              icon={CalendarDays}
              label="Date of Birth"
              value={dobLabel || "Not provided"}
              muted={!dobLabel}
            />
            <FieldRow
              icon={Users}
              label="Gender"
              value={genderLabel || "Not provided"}
              muted={!genderLabel}
            />
          </>
        )}
      </div>

      {readOnly && (
        <p className="mt-3 rounded-lg bg-[#F7FBFA] px-3 py-2 text-[11px] leading-snug text-[#8A99A8] dark:bg-surface-muted dark:text-foreground-muted">
          Your name and email are managed by the clinic. Contact the front desk to
          change them.
        </p>
      )}
    </section>
  );
}

function EditRow({
  icon: Icon,
  label,
  error,
  children,
}: {
  icon: LucideIcon;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1 sm:grid-cols-[150px_minmax(0,1fr)] sm:items-start sm:gap-3">
      <span className="flex items-center gap-2 pt-2 text-[12px] font-medium text-[#5B6B7C] dark:text-foreground-secondary">
        <Icon size={13} aria-hidden className="shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
        {label}
      </span>
      <div>
        {children}
        {error && (
          <p className="mt-1 text-[11.5px] font-medium text-[#C0353B] dark:text-[#FFC9D1]">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Gender select — the shared animated Select                          */
/* ------------------------------------------------------------------ */

export const GENDER_OPTIONS = [
  { value: "female", label: "Female" },
  { value: "male", label: "Male" },
  { value: "non_binary", label: "Non-binary" },
  { value: "prefer_not_to_say", label: "Prefer not to say" },
] as const;

export const GENDER_LABELS: Record<string, string> = Object.fromEntries(
  GENDER_OPTIONS.map((option) => [option.value, option.label]),
);

function GenderSelect({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <SelectField
      id="profile-gender"
      label="Gender"
      placeholder="Select gender"
      value={value}
      onChange={onChange}
      options={GENDER_OPTIONS.map((option) => ({ ...option }))}
      icon={Users}
      height={38}
      radiusClassName="rounded-xl"
    />
  );
}

/* ------------------------------------------------------------------ */
/* Profile completion                                                  */
/* ------------------------------------------------------------------ */

export function ProgressRing({
  value,
  size = 84,
  stroke = 8,
  label,
}: {
  value: number;
  size?: number;
  stroke?: number;
  label?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const [shown, setShown] = useState(0);

  // Animate from the previous value so the ring never jumps.
  useEffect(() => {
    const id = window.requestAnimationFrame(() => setShown(clamped));
    return () => window.cancelAnimationFrame(id);
  }, [clamped]);

  const offset = circumference - (shown / 100) * circumference;

  return (
    <div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label ?? `${clamped}% complete`}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          className="stroke-[#E4F1EE] dark:stroke-[#315F4F]"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="stroke-[#0A9189] transition-[stroke-dashoffset] duration-700 ease-out motion-reduce:transition-none dark:stroke-[#C9E8B8]"
        />
      </svg>
      <span className="absolute inset-0 grid place-items-center text-[15px] font-bold text-[#0F2D4A] dark:text-foreground">
        {clamped}%
      </span>
    </div>
  );
}

export function ProfileCompletionCard({
  percent,
  missing,
  completed,
}: {
  percent: number;
  missing: string[];
  completed: boolean;
}) {
  return (
    <section className={CARD}>
      <div className="flex items-center gap-3.5">
        <ProgressRing value={percent} />
        <div className="min-w-0">
          <h2 className="text-[14px] font-bold tracking-[-0.01em] text-[#0F2D4A] dark:text-foreground">
            Profile Completion
          </h2>
          <p className="mt-0.5 text-[11.5px] leading-snug text-[#5B6B7C] dark:text-foreground-secondary">
            {completed
              ? "Your profile is complete. Your care team has everything it needs."
              : `Add ${missing.length === 1 ? "one more detail" : `${missing.length} more details`} for a better care experience.`}
          </p>
        </div>
      </div>

      {!completed && missing.length > 0 && (
        <ul className="mt-3 flex flex-wrap gap-1.5">
          {missing.map((item) => (
            <li
              key={item}
              className="inline-flex items-center gap-1 rounded-full bg-[#FFF6E5] px-2 py-[3px] text-[10.5px] font-semibold text-[#C77A0A] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]"
            >
              <AlertCircle size={10} aria-hidden />
              {item}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Account summary                                                     */
/* ------------------------------------------------------------------ */

function SummaryRow({
  icon: Icon,
  label,
  value,
  badge,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  badge?: { text: string; tone: "active" | "muted" };
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#EEF4F4] py-2 last:border-0 dark:border-border">
      <span className="flex items-center gap-2 text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">
        <Icon size={13} aria-hidden className="shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
        {label}
      </span>
      {badge ? (
        <span
          className={cn(
            "rounded-full px-2 py-[2px] text-[10.5px] font-semibold",
            badge.tone === "active"
              ? "bg-[#E7FBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#9FE3B8]"
              : "bg-[#F1F5F9] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary",
          )}
        >
          {badge.text}
        </span>
      ) : (
        <span className="truncate text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
          {value}
        </span>
      )}
    </div>
  );
}

export function AccountSummaryCard({
  memberSince,
  roleLabel,
  status,
}: {
  memberSince: string | null;
  roleLabel: string;
  status: string | null;
}) {
  const statusLabel = status
    ? status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " ")
    : null;

  return (
    <section className={cn(CARD, "flex h-full flex-col")}>
      <CardHeading icon={ClipboardList} title="Account Summary" />
      <div className="mt-2">
        {memberSince ? (
          <SummaryRow icon={CalendarDays} label="Member Since" value={memberSince} />
        ) : (
          <SummaryRow icon={CalendarDays} label="Member Since" value="Not available" />
        )}
        <SummaryRow icon={IdCard} label="Account Role" value={roleLabel} />
        {statusLabel ? (
          <SummaryRow
            icon={ShieldCheck}
            label="Account Status"
            value={statusLabel}
            badge={{
              text: statusLabel,
              tone: status === "active" ? "active" : "muted",
            }}
          />
        ) : (
          <SummaryRow icon={ShieldCheck} label="Account Status" value="Not available" />
        )}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Emergency contact — no backend support                              */
/* ------------------------------------------------------------------ */

export function EmergencyContactCard() {
  return (
    <section className={CARD}>
      <CardHeading
        icon={Phone}
        title="Emergency Contact"
        description="Who we reach in case of an emergency."
      />
      <div className="mt-3 space-y-2.5">
        <FieldRow icon={CircleUserRound} label="Name" value="Not recorded" muted />
        <FieldRow icon={Phone} label="Phone Number" value="Not recorded" muted />
        <FieldRow icon={Users} label="Relationship" value="Not recorded" muted />
      </div>
      <p className="mt-3 rounded-lg bg-[#F7FBFA] px-3 py-2 text-[11px] leading-snug text-[#8A99A8] dark:bg-surface-muted dark:text-foreground-muted">
        Emergency contacts are not stored in Medora yet, so nothing can be saved here.
        Ask the front desk to add a contact to your record.
      </p>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Quick healthcare info                                               */
/* ------------------------------------------------------------------ */

export function HealthcareInfoCard() {
  return (
    <section className="relative isolate overflow-hidden rounded-2xl border border-[#CFE9E5] bg-[linear-gradient(140deg,#F3FDFB_0%,#E8F9F5_100%)] p-4 shadow-[0_10px_30px_-26px_rgba(10,145,137,0.4)] dark:border-border dark:bg-[linear-gradient(140deg,#1F4238_0%,#25483E_100%)] sm:p-5">
      <svg
        aria-hidden
        className="pointer-events-none absolute -right-4 -top-3 h-24 w-24 opacity-[0.12]"
        viewBox="0 0 96 96"
        fill="none"
      >
        <path d="M40 14h16v26h26v16H56v26H40V56H14V40h26z" fill="#0A9189" />
      </svg>

      <div className="relative">
        <CardHeading
          icon={HeartPulse}
          title="Quick Healthcare Info"
          description="A snapshot from your clinical record."
        />
        <div className="mt-3 space-y-2.5">
          <FieldRow icon={Activity} label="Blood Type" value="Not recorded" muted />
          <FieldRow icon={AlertCircle} label="Allergies" value="Not recorded" muted />
          <FieldRow icon={HeartPulse} label="Chronic Conditions" value="Not recorded" muted />
        </div>
        <p className="mt-3 text-[10.5px] leading-snug text-[#8A99A8] dark:text-foreground-muted">
          &ldquo;Not recorded&rdquo; means no entry exists in your record. It is not a
          clinical finding.
        </p>
      </div>
    </section>
  );
}
