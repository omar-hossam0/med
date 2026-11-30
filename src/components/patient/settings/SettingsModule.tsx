"use client";

import { useState } from "react";
import {
  CalendarClock,
  CalendarDays,
  Fingerprint,
  FlaskConical,
  Globe,
  HeartPulse,
  Languages,
  Lock,
  LogOut,
  Monitor,
  Pill,
  UserRound,
} from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { useAuth } from "@/lib/auth-context";
import { PrivacySecurityCard } from "@/components/patient/security/PrivacySecurityCard";
import { cn } from "@/lib/cn";
import {
  PreferenceSwitch,
  PreferenceValue,
  SettingsCard,
  SettingsNote,
  SettingsRow,
  ThemePreviewCard,
} from "./SettingsCards";

/**
 * Settings.
 *
 * Only two controls on this page actually persist:
 *   • the theme (the existing global ThemeProvider + `medora-theme` key);
 *   • Sign Out (the existing `POST /api/auth/logout`).
 *
 * Everything else is rendered as an explicit, explained unavailable state —
 * there is no notification-preference API, no password-change endpoint, no 2FA,
 * no session list and no localisation system. Nothing here pretends otherwise.
 */
export function SettingsModule() {
  const { theme, setTheme, mounted } = useTheme();
  const { user, logout } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const statusLabel = user?.status
    ? user.status.charAt(0).toUpperCase() + user.status.slice(1).replace(/_/g, " ")
    : null;

  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      // Clears the session server-side, drops the cached user and redirects.
      await logout();
    } finally {
      setSigningOut(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="min-w-0">
        <h1 className="text-[26px] font-bold leading-tight tracking-[-0.025em] text-[#0F2D4A] dark:text-foreground sm:text-[29px]">
          Settings
        </h1>
        <p className="mt-1 text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary sm:text-[13.5px]">
          Manage your account, preferences, notifications, and security.
        </p>
      </div>

      {/* Row 1 — Appearance · Notifications */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <SettingsCard
          icon={Monitor}
          title="Appearance"
          description="Choose how Medora looks on your device."
        >
          <div className="grid flex-1 grid-cols-2 gap-2.5">
            <ThemePreviewCard
              mode="light"
              selected={mounted && theme === "light"}
              onSelect={() => setTheme("light")}
            />
            <ThemePreviewCard
              mode="dark"
              selected={mounted && theme === "dark"}
              onSelect={() => setTheme("dark")}
            />
          </div>
          <p className="mt-auto pt-3 text-[10.5px] leading-snug text-[#8A99A8] dark:text-foreground-muted">
            Your choice is saved on this device and stays in step with the theme
            button in the top bar.
          </p>
        </SettingsCard>

        <SettingsCard
          icon={CalendarClock}
          title="Notifications"
          description="Choose what updates you want to receive."
        >
          <div>
            <SettingsRow
              icon={CalendarClock}
              title="Appointment reminders"
              description="Confirmation, changes and reminders."
              tone="muted"
              trailing={
                <PreferenceSwitch
                  checked={false}
                  disabled
                  label="Appointment reminders"
                  describedBy="notifications-note"
                />
              }
            />
            <SettingsRow
              icon={FlaskConical}
              title="Lab & test results"
              description="When a result is released to you."
              tone="muted"
              trailing={
                <PreferenceSwitch
                  checked={false}
                  disabled
                  label="Lab and test results"
                  describedBy="notifications-note"
                />
              }
            />
            <SettingsRow
              icon={Pill}
              title="Prescription updates"
              description="New prescriptions and changes."
              tone="muted"
              trailing={
                <PreferenceSwitch
                  checked={false}
                  disabled
                  label="Prescription updates"
                  describedBy="notifications-note"
                />
              }
            />
            <SettingsRow
              icon={HeartPulse}
              title="Health tips & care updates"
              description="Occasional guidance from your care team."
              tone="muted"
              trailing={
                <PreferenceSwitch
                  checked={false}
                  disabled
                  label="Health tips and care updates"
                  describedBy="notifications-note"
                />
              }
            />
          </div>
          <SettingsNote id="notifications-note">
            Medora does not store notification preferences yet, so these switches are
            shown for reference only. The bell in the top bar still shows every
            notification the clinic sends you.
          </SettingsNote>
        </SettingsCard>
      </div>

      {/* Row 2 — Privacy & Security · Account Preferences */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <PrivacySecurityCard className="h-full" />

        <SettingsCard
          icon={Monitor}
          title="Account Preferences"
          description="Customise your Medora experience."
        >
          <div>
            <PreferenceValue
              icon={Languages}
              label="Language"
              value="English (US)"
              hint="Medora is currently English-only."
            />
            <PreferenceValue
              icon={Globe}
              label="Time Zone"
              value="Clinic time (Africa/Cairo)"
              hint="Appointments always show the clinic's time zone."
            />
            <PreferenceValue
              icon={CalendarDays}
              label="Date Format"
              value="Mar 15, 1990"
              hint="Month, day, year — used across the patient portal."
            />
          </div>
          <SettingsNote>
            These follow Medora&apos;s current display policy. They are not per-account
            settings, and changing them here would not change how appointments are
            scheduled.
          </SettingsNote>
        </SettingsCard>
      </div>

      {/* Row 3 — Session & Account */}
      <SettingsCard
        icon={UserRound}
        title="Session & Account"
        description="Manage your active session and account access."
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3 rounded-xl border border-[#EDF3F2] bg-[#F7FBFA] px-3 py-2.5 dark:border-border dark:bg-surface-muted">
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#EAFBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]">
              <Monitor size={14} aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                Current session
              </p>
              <p className="text-[11px] text-[#8A99A8] dark:text-foreground-muted">
                This browser — no device or location details are recorded.
              </p>
            </div>
            {statusLabel && (
              <span
                className={cn(
                  "ml-auto shrink-0 rounded-full px-2 py-[2px] text-[10.5px] font-semibold",
                  user?.status === "active"
                    ? "bg-[#E7FBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#A7F3D0]"
                    : "bg-[#F1F5F9] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary",
                )}
              >
                {statusLabel}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => void signOut()}
              disabled={signingOut}
              className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-[#DCE8E6] px-3.5 text-[12.5px] font-semibold text-[#0F2D4A] transition hover:bg-[#F6FAFA] disabled:opacity-60 dark:border-border dark:text-foreground dark:hover:bg-surface-hover"
            >
              <LogOut size={13} aria-hidden />
              {signingOut ? "Signing out…" : "Sign Out"}
            </button>
            <button
              type="button"
              disabled
              title="Revoking every session is not supported yet"
              className="inline-flex h-9 cursor-not-allowed items-center justify-center gap-1.5 rounded-xl border border-[#F0C9CE] bg-[#FDF4F5] px-3.5 text-[12.5px] font-semibold text-[#C0353B] opacity-60 dark:border-[#E5484D]/35 dark:bg-[#E5484D]/10 dark:text-[#FFC9D1]"
            >
              <LogOut size={13} aria-hidden />
              Sign Out of All Devices
            </button>
          </div>
        </div>
        <SettingsNote>
          Medora revokes the session you are using now. Revoking every device at once
          is not supported yet.
        </SettingsNote>
      </SettingsCard>
    </div>
  );
}
