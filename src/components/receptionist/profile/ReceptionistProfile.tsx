"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BadgeCheck,
  BriefcaseBusiness,
  Building2,
  CalendarDays,
  Clock3,
  IdCard,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { Avatar } from "@/components/patient/ui";
import { AvatarUploader } from "@/components/ui/AvatarUploader";
import { useOwnAvatar } from "@/lib/useOwnAvatar";
import { useAuth } from "@/lib/auth-context";
import { staffApi, type ApiStaffProfile } from "@/lib/api/staff";
import { cn } from "@/lib/cn";

const CARD =
  "rounded-2xl border border-[#E6EFEE] bg-white p-4 shadow-[0_10px_30px_-26px_rgba(15,45,74,0.32)] dark:border-border dark:bg-surface sm:p-5";

function formatDate(value: string | null): string {
  if (!value) return "Not recorded";
  const date = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return "Not recorded";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function statusLabel(value: string | null): string {
  if (!value) return "Not available";
  return value.charAt(0).toUpperCase() + value.slice(1).replace(/_/g, " ");
}

export function ReceptionistProfile() {
  const { user } = useAuth();
  const [profile, setProfile] = useState<ApiStaffProfile | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setState("loading");
    try {
      const payload = await staffApi.getMe();
      setProfile(payload.profile);
      setError(null);
      setState("ready");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Your staff profile could not be loaded.");
      setState("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const fullName = profile?.fullName || user?.full_name || "Receptionist";
  const [ownAvatar] = useOwnAvatar();
  const role = user?.roles?.includes("receptionist") ? "Receptionist" : user?.roles?.[0] ?? "Staff";
  const accountStatus = profile?.accountStatus ?? user?.status ?? null;

  if (state === "loading") {
    return (
      <div className="space-y-3">
        <ProfileHeader />
        <div className="h-[150px] animate-pulse rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface" />
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="h-[280px] animate-pulse rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface" />
          <div className="h-[280px] animate-pulse rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface" />
        </div>
      </div>
    );
  }

  if (state === "error") {
    return (
      <div className="space-y-3">
        <ProfileHeader />
        <div className={cn(CARD, "py-8 text-center")}>
          <p className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">
            Your profile could not be loaded
          </p>
          <p className="mx-auto mt-1 max-w-md text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            {error ?? "The server did not return your staff profile."}
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0A9189] px-4 text-[12px] font-semibold text-white dark:bg-primary dark:text-primary-foreground"
          >
            <RefreshCw size={13} aria-hidden /> Retry
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <ProfileHeader />

      {/* Profile picture — one picture per account, stored with the account. */}
      <section className="rounded-2xl border border-[#E6EFEE] bg-white px-4 py-3.5 dark:border-border dark:bg-surface">
        <AvatarUploader name={fullName} />
      </section>

      {/* Identity */}
      <section className="relative overflow-hidden rounded-2xl border border-[#D6EDE8] bg-[linear-gradient(135deg,#F3FCF9_0%,#E7F8F3_55%,#DCF3ED_100%)] px-4 py-5 shadow-[0_16px_40px_-32px_rgba(10,145,137,0.55)] dark:border-border dark:bg-[linear-gradient(135deg,#1B3A2A_0%,#234A35_55%,#2C5A41_100%)] sm:px-6 sm:py-6">
        <div className="pointer-events-none absolute -right-6 -top-8 h-32 w-32 rounded-full bg-[#0A9189]/10 dark:bg-primary/10" />
        <div className="relative flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3.5">
            <span className="block rounded-full ring-4 ring-white/70 dark:ring-white/10">
              <Avatar name={fullName} size={72} src={ownAvatar} />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-[20px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[23px]">
                  {fullName}
                </h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#087F78] px-2 py-[3px] text-[10.5px] font-semibold text-white dark:bg-primary dark:text-primary-foreground">
                  <BadgeCheck size={10} aria-hidden /> {role}
                </span>
              </div>
              <p className="mt-1 text-[12.5px] text-[#4B5F6B] dark:text-foreground-secondary">
                {profile?.jobTitle ?? "Front Desk Team"}
                {profile?.department ? ` · ${profile.department}` : ""}
              </p>
              <p className="mt-0.5 inline-flex items-center gap-1 text-[11.5px] text-[#5B6B7C] dark:text-foreground-muted">
                <MapPin size={11} aria-hidden />
                {profile?.locationName ?? "Primary location not assigned"}
              </p>
            </div>
          </div>
          <span
            className={cn(
              "inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold",
              accountStatus === "active"
                ? "bg-[#E7FBF8] text-[#047857] dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8]"
                : "bg-[#F1F6F6] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary",
            )}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-current" />
            {statusLabel(accountStatus)}
          </span>
        </div>
      </section>

      <div className="grid items-start gap-3 lg:grid-cols-2">
        {/* Personal information */}
        <section className={CARD}>
          <CardTitle icon={UserRound} title="Personal Information" description="Your staff account details." />
          <dl className="mt-3 space-y-0">
            <InfoRow icon={UserRound} label="Full name" value={fullName} />
            <InfoRow icon={Mail} label="Email" value={profile?.email ?? user?.email ?? "Not recorded"} />
            <InfoRow icon={Phone} label="Phone" value={profile?.phone ?? "Not recorded"} muted={!profile?.phone} />
            <InfoRow icon={IdCard} label="Employment ID" value={profile?.employmentId ?? "Not recorded"} muted={!profile?.employmentId} />
            <InfoRow icon={BriefcaseBusiness} label="Job title" value={profile?.jobTitle ?? "Not recorded"} muted={!profile?.jobTitle} />
            <InfoRow icon={Building2} label="Department" value={profile?.department ?? "Not recorded"} muted={!profile?.department} />
            <InfoRow icon={Clock3} label="Work shift" value={profile?.workShift ?? "Not recorded"} muted={!profile?.workShift} />
            <InfoRow icon={MapPin} label="Primary location" value={profile?.locationName ?? "Not recorded"} muted={!profile?.locationName} />
          </dl>
          <p className="mt-3 rounded-lg bg-[#F7FBFA] px-3 py-2 text-[11px] leading-snug text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-muted">
            Staff account details are managed by an administrator. Ask your admin to update your
            name, phone, shift or location.
          </p>
        </section>

        {/* Account + access */}
        <div className="space-y-3">
          <section className={CARD}>
            <CardTitle icon={ShieldCheck} title="Account Summary" description="Role and access state." />
            <dl className="mt-3 space-y-0">
              <InfoRow icon={BadgeCheck} label="Account role" value={role} />
              <InfoRow icon={ShieldCheck} label="Account status" value={statusLabel(accountStatus)} />
              <InfoRow icon={CalendarDays} label="Member since" value={formatDate(profile?.joinedAt ?? user?.created_at ?? null)} />
            </dl>
          </section>

          <section className={CARD}>
            <CardTitle
              icon={CalendarDays}
              title="Access & Responsibilities"
              description="What the reception workspace covers."
            />
            <ul className="mt-3 space-y-2">
              {[
                "Schedule, reschedule and confirm appointments.",
                "Check patients in and manage the waiting queue.",
                "Register patients and maintain front-desk details.",
                "Coordinate follow-up bookings.",
              ].map((item) => (
                <li key={item} className="flex items-start gap-2 text-[11.5px] leading-relaxed text-[#33475B] dark:text-foreground-secondary">
                  <span className="mt-[5px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#0A9189] dark:bg-primary-dark" />
                  {item}
                </li>
              ))}
            </ul>
            <p className="mt-3 rounded-lg bg-[#FFF8EC] px-3 py-2 text-[11px] leading-snug text-[#8A5A06] dark:bg-[#D98A0B]/15 dark:text-[#FCD34D]">
              Clinical records, transcripts and reports are not accessible from the reception
              workspace.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}

function ProfileHeader() {
  return (
    <div className="min-w-0">
      <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[25px]">
        Profile
      </h1>
      <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
        Your staff account details and front-desk responsibilities.
      </p>
    </div>
  );
}

function CardTitle({
  icon: Icon,
  title,
  description,
}: {
  icon: typeof UserRound;
  title: string;
  description: string;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#EAFBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]">
        <Icon size={15} aria-hidden />
      </span>
      <div className="min-w-0">
        <h2 className="text-[14px] font-bold text-[#0F2D4A] dark:text-foreground">{title}</h2>
        <p className="mt-0.5 text-[11.5px] leading-snug text-[#5B6B7C] dark:text-foreground-muted">{description}</p>
      </div>
    </div>
  );
}

function InfoRow({
  icon: Icon,
  label,
  value,
  muted,
}: {
  icon: typeof UserRound;
  label: string;
  value: string;
  muted?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-[#F1F6F6] py-2 last:border-0 dark:border-border">
      <dt className="flex min-w-0 items-center gap-1.5 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
        <Icon size={12} className="shrink-0 text-[#5B6B7C] dark:text-foreground-muted" aria-hidden />
        {label}
      </dt>
      <dd
        className={cn(
          "max-w-[62%] break-words text-right text-[11.5px] font-medium",
          muted ? "text-[#5B6B7C] dark:text-foreground-muted" : "text-[#0F2D4A] dark:text-foreground",
        )}
      >
        {value}
      </dd>
    </div>
  );
}
