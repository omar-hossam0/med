"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CheckCircle2, X } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { usePatientData } from "@/lib/patient/PatientDataProvider";
import { describeApiError, patientApi } from "@/lib/api/patient";
import { formatPersonName } from "@/lib/format";
import { ErrorPanel } from "@/components/patient/states";
import { AvatarUploader } from "@/components/ui/AvatarUploader";
import { PrivacySecurityCard } from "@/components/patient/security/PrivacySecurityCard";
import {
  AccountSummaryCard,
  EmergencyContactCard,
  GENDER_OPTIONS,
  HealthcareInfoCard,
  PersonalInformationCard,
  ProfileCompletionCard,
  ProfileHero,
} from "./ProfileCards";

/** Same shape the backend enforces (`PHONE_REGEX` in utils/validators.js). */
const PHONE_PATTERN = /^[+()\d][\d\s()-]{6,}$/;

type Draft = { phone: string; date_of_birth: string; gender: string };

/**
 * My Profile.
 *
 * Read-only by default. Editing is limited to the three fields the backend
 * actually accepts (`date_of_birth`, `phone`, `gender`) — see
 * `PATCH /api/patient/profile`. Full name and email are displayed but not
 * editable, because the API rejects them.
 */
export function ProfileModule() {
  const { user } = useAuth();
  const { profile, loading, error, refresh, setProfile } = usePatientData();

  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [draft, setDraft] = useState<Draft>({ phone: "", date_of_birth: "", gender: "" });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | undefined>>({});
  const [toast, setToast] = useState<{ tone: "success" | "error"; message: string } | null>(
    null,
  );
  const autoEditRef = useRef(false);

  const fullName =
    formatPersonName(profile?.full_name) ||
    formatPersonName(user?.full_name) ||
    "Patient";

  const roleLabel = user?.roles?.length
    ? user.roles[0].charAt(0).toUpperCase() + user.roles[0].slice(1)
    : "Patient";

  const startEdit = useCallback(() => {
    setDraft({
      phone: profile?.phone ?? "",
      date_of_birth: profile?.date_of_birth ?? "",
      gender: profile?.gender ?? "",
    });
    setFieldErrors({});
    setEditing(true);
  }, [profile]);

  const cancelEdit = useCallback(() => {
    setEditing(false);
    setFieldErrors({});
  }, []);

  // Google sign-up lands here with ?complete=1. Open the editor once so the
  // patient can finish the three fields the backend accepts.
  useEffect(() => {
    if (autoEditRef.current || !profile) return;
    if (new URLSearchParams(window.location.search).get("complete") === "1") {
      autoEditRef.current = true;
      startEdit();
    }
  }, [profile, startEdit]);

  const onDraft = useCallback((patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setFieldErrors((current) => {
      const next = { ...current };
      for (const key of Object.keys(patch)) delete next[key];
      return next;
    });
  }, []);

  /** Mirrors the backend rules so the patient gets feedback before a round-trip. */
  const validate = (value: Draft) => {
    const errors: Record<string, string | undefined> = {};

    const phone = value.phone.trim();
    if (phone && !PHONE_PATTERN.test(phone)) {
      errors.phone = "Enter a valid phone number.";
    }

    const dob = value.date_of_birth.trim();
    if (dob) {
      const parsed = new Date(`${dob}T00:00:00Z`);
      if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dob) {
        errors.date_of_birth = "Enter a real calendar date.";
      } else if (dob > new Date().toISOString().slice(0, 10)) {
        errors.date_of_birth = "Date of birth cannot be in the future.";
      } else if (dob <= "1900-01-01") {
        errors.date_of_birth = "Date of birth must be after 1 January 1900.";
      }
    }

    if (value.gender && !GENDER_OPTIONS.some((option) => option.value === value.gender)) {
      errors.gender = "Select one of the listed options.";
    }

    return errors;
  };

  const save = async () => {
    if (saving) return;
    const errors = validate(draft);
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSaving(true);
    try {
      const res = await patientApi.updateProfile({
        // Send the trimmed value, and `null` for a cleared field so the backend
        // stores an explicit "not provided" rather than an empty string.
        phone: draft.phone.trim() || null,
        date_of_birth: draft.date_of_birth.trim() || null,
        gender: (draft.gender || null) as
          | "female"
          | "male"
          | "non_binary"
          | "prefer_not_to_say"
          | null,
      });
      setProfile(res.profile);
      setEditing(false);
      setToast({ tone: "success", message: "Profile updated." });
      // Keep the shared dashboard/identity data in step with the saved profile.
      refresh();
    } catch (err) {
      const info = describeApiError(err);
      setToast({ tone: "error", message: info.message });
      if (info.status === 400 && err instanceof Object && "errors" in err) {
        const list = (err as { errors?: { field: string; message: string }[] }).errors ?? [];
        const mapped: Record<string, string | undefined> = {};
        for (const item of list) mapped[item.field] = item.message;
        setFieldErrors(mapped);
      }
    } finally {
      setSaving(false);
    }
  };

  /* Completion is derived from the three fields the backend requires. */
  const completion = useMemo(() => {
    const checks = [
      { key: "phone", label: "Phone number", done: Boolean(profile?.phone) },
      { key: "date_of_birth", label: "Date of birth", done: Boolean(profile?.date_of_birth) },
      { key: "gender", label: "Gender", done: Boolean(profile?.gender) },
    ];
    const done = checks.filter((item) => item.done).length;
    return {
      percent: Math.round((done / checks.length) * 100),
      missing: checks.filter((item) => !item.done).map((item) => item.label),
      completed: Boolean(profile?.completed) || done === checks.length,
    };
  }, [profile]);

  const memberSince = user?.created_at
    ? new Date(user.created_at).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : null;

  if (error && !profile) {
    return (
      <div className="space-y-3">
        <ProfileHeader />
        <ErrorPanel message={error.message} onRetry={refresh} />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <ProfileHeader />

      <ProfileHero
        fullName={fullName}
        roleLabel={roleLabel}
        onEdit={startEdit}
        editing={editing}
      />

      {/* Profile picture — one picture per account, stored with the account. */}
      <section className="rounded-2xl border border-[#E6EFEE] bg-white px-4 py-3.5 dark:border-border dark:bg-surface">
        <AvatarUploader name={fullName} />
      </section>

      {loading && !profile ? (
        <ProfileSkeleton />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <PersonalInformationCard
              profile={profile}
              editing={editing}
              draft={draft}
              onDraft={onDraft}
              errors={fieldErrors}
              readOnly={!editing}
            />

            <div className="space-y-3">
              <ProfileCompletionCard
                percent={completion.percent}
                missing={completion.missing}
                completed={completion.completed}
              />
              <AccountSummaryCard
                memberSince={memberSince}
                roleLabel={roleLabel}
                status={user?.status ?? null}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
            <EmergencyContactCard />
            <HealthcareInfoCard />
          </div>

          {/* Same component as Settings — one source of truth, so a change made
              on either page is reflected on the other. */}
          <PrivacySecurityCard />
        </>
      )}

      {editing && (
        <div className="sticky bottom-3 z-20 flex flex-col-reverse gap-2 rounded-2xl border border-[#E6EFEE] bg-white/95 p-2.5 shadow-[0_16px_40px_-24px_rgba(15,45,74,0.5)] backdrop-blur dark:border-border dark:bg-surface/95 sm:flex-row sm:items-center sm:justify-end">
          <p className="flex-1 px-1 text-[11.5px] text-[#8A99A8] dark:text-foreground-muted">
            Name and email are managed by the clinic and cannot be changed here.
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={cancelEdit}
              disabled={saving}
              className="h-9 flex-1 rounded-xl border border-[#DCE8E6] px-3.5 text-[12.5px] font-semibold text-[#0F2D4A] transition hover:bg-[#F6FAFA] disabled:opacity-60 dark:border-border dark:text-foreground dark:hover:bg-surface-hover sm:flex-none"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className="h-9 flex-1 rounded-xl bg-[#0A9189] px-3.5 text-[12.5px] font-semibold text-white transition hover:bg-[#087F78] disabled:cursor-not-allowed disabled:opacity-70 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover sm:flex-none"
            >
              {saving ? "Saving…" : "Save Changes"}
            </button>
          </div>
        </div>
      )}

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-4 z-[120] flex max-w-[330px] items-start gap-2.5 rounded-2xl border border-[#E6EFEE] bg-white p-3 shadow-pop dark:border-border dark:bg-surface"
        >
          <span
            className={
              toast.tone === "success"
                ? "mt-[1px] grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#EAFBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]"
                : "mt-[1px] grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#FDECEF] text-[#C0353B] dark:bg-[#E5484D]/25 dark:text-[#FFC9D1]"
            }
          >
            <CheckCircle2 size={14} aria-hidden />
          </span>
          <p className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-[#33475B] dark:text-foreground">
            {toast.message}
          </p>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss"
            className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[#9AA9B8] transition hover:bg-[#F1F7F7] dark:text-foreground-muted dark:hover:bg-surface-hover"
          >
            <X size={12} />
          </button>
        </div>
      )}
    </div>
  );
}

function ProfileHeader() {
  return (
    <div className="min-w-0">
      <h1 className="text-[26px] font-bold leading-tight tracking-[-0.025em] text-[#0F2D4A] dark:text-foreground sm:text-[29px]">
        My Profile
      </h1>
      <p className="mt-1 text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary sm:text-[13.5px]">
        View and manage your personal information, account details, and healthcare
        preferences.
      </p>
    </div>
  );
}

function ProfileSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="h-[320px] animate-pulse rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface" />
      <div className="space-y-3">
        <div className="h-[120px] animate-pulse rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface" />
        <div className="h-[150px] animate-pulse rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface" />
      </div>
    </div>
  );
}
