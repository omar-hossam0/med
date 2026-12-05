"use client";

import { useEffect, useState } from "react";
import {
  BellRing,
  CalendarDays,
  Check,
  Clock3,
  LayoutList,
  Lock,
  LogOut,
  Monitor,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { useTheme } from "@/components/theme/ThemeProvider";
import { useAuth } from "@/lib/auth-context";
import { cn } from "@/lib/cn";
import {
  PreferenceSwitch,
  PreferenceValue,
  SettingsCard,
  SettingsNote,
  SettingsRow,
  ThemePreviewCard,
} from "@/components/patient/settings/SettingsCards";

const VIEW_KEY = "medora_reception_view";
type DefaultView = "list" | "calendar";

function readView(): DefaultView {
  if (typeof window === "undefined") return "list";
  return window.localStorage.getItem(VIEW_KEY) === "calendar" ? "calendar" : "list";
}

export function ReceptionistSettings() {
  const { theme, setTheme, mounted } = useTheme();
  const { user, logout } = useAuth();
  const [view, setView] = useState<DefaultView>("list");
  const [signingOut, setSigningOut] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    setView(readView());
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const chooseView = (next: DefaultView) => {
    setView(next);
    window.localStorage.setItem(VIEW_KEY, next);
    setToast(`Default appointments view saved: ${next === "list" ? "List" : "Calendar"}.`);
  };

  const signOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await logout();
    } finally {
      setSigningOut(false);
    }
  };

  const role = user?.roles?.includes("receptionist") ? "Receptionist" : user?.roles?.[0] ?? "Staff";
  const status = user?.status
    ? user.status.charAt(0).toUpperCase() + user.status.slice(1).replace(/_/g, " ")
    : "Not available";

  return (
    <div className="space-y-3">
      <div className="min-w-0">
        <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[25px]">
          Settings
        </h1>
        <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
          Manage your workspace appearance, front-desk defaults, and account session.
        </p>
      </div>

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
          <p className="mt-auto pt-3 text-[10.5px] leading-snug text-[#5B6B7C] dark:text-foreground-muted">
            Your choice is saved on this device and stays in step with the theme button in the top bar.
          </p>
        </SettingsCard>

        <SettingsCard
          icon={CalendarDays}
          title="Front Desk Defaults"
          description="How the appointments workspace opens for you."
        >
          <div className="grid grid-cols-2 gap-2.5">
            {[
              { key: "list" as const, label: "List view", description: "Table of appointments", icon: LayoutList },
              { key: "calendar" as const, label: "Calendar view", description: "Day, week and month", icon: CalendarDays },
            ].map(({ key, label, description, icon: Icon }) => {
              const selected = view === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => chooseView(key)}
                  aria-pressed={selected}
                  className={cn(
                    "relative flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition",
                    selected
                      ? "border-[#0A9189] bg-[#F1FCFA] dark:border-primary dark:bg-primary/10"
                      : "border-[#E6EFEE] bg-white hover:border-[#BFE8E2] dark:border-border dark:bg-surface dark:hover:border-primary/50",
                  )}
                >
                  <span
                    className={cn(
                      "grid h-8 w-8 place-items-center rounded-lg",
                      selected
                        ? "bg-[#0A9189] text-white dark:bg-primary dark:text-primary-foreground"
                        : "bg-[#F4F8F8] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary",
                    )}
                  >
                    <Icon size={14} aria-hidden />
                  </span>
                  <span className="mt-1 text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">{label}</span>
                  <span className="text-[10.5px] leading-snug text-[#5B6B7C] dark:text-foreground-muted">{description}</span>
                  {selected ? (
                    <span className="absolute right-2 top-2 grid h-[18px] w-[18px] place-items-center rounded-full bg-[#0A9189] text-white dark:bg-primary dark:text-primary-foreground">
                      <Check size={11} aria-hidden />
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          <SettingsNote>
            The appointments page opens in this view by default. You can still switch views at any
            time from the page header.
          </SettingsNote>
        </SettingsCard>

        <SettingsCard
          icon={BellRing}
          title="Notifications"
          description="Front-desk alerts and reminders."
        >
          <div>
            <SettingsRow
              icon={BellRing}
              title="New appointment requests"
              description="When a patient requests a booking."
              tone="muted"
              trailing={<PreferenceSwitch checked={false} disabled label="New appointment requests" describedBy="reception-notifications-note" />}
            />
            <SettingsRow
              icon={CalendarDays}
              title="Check-in reminders"
              description="When a patient arrives for their slot."
              tone="muted"
              trailing={<PreferenceSwitch checked={false} disabled label="Check-in reminders" describedBy="reception-notifications-note" />}
            />
            <SettingsRow
              icon={Clock3}
              title="Queue updates"
              description="When a patient moves through the queue."
              tone="muted"
              trailing={<PreferenceSwitch checked={false} disabled label="Queue updates" describedBy="reception-notifications-note" />}
            />
          </div>
          <SettingsNote id="reception-notifications-note">
            Notification delivery is not configurable in this build. The controls are shown
            disabled rather than pretending to save a preference.
          </SettingsNote>
        </SettingsCard>

        <SettingsCard
          icon={ShieldCheck}
          title="Account & Session"
          description="Your signed-in account and security."
        >
          <PreferenceValue icon={UserRound} label="Signed in as" value={user?.full_name ?? "Receptionist"} hint={user?.email} />
          <PreferenceValue icon={ShieldCheck} label="Role" value={role} />
          <PreferenceValue icon={Lock} label="Session status" value={`${status} · secure session`} />
          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 pt-3">
            <p className="max-w-[260px] text-[10.5px] leading-snug text-[#5B6B7C] dark:text-foreground-muted">
              Password changes and additional sessions are managed by your administrator.
            </p>
            <button
              type="button"
              onClick={() => void signOut()}
              disabled={signingOut}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#F3C6CB] px-3.5 text-[11.5px] font-semibold text-[#C0353B] transition hover:bg-[#FFF7F8] disabled:opacity-60 dark:border-[#E5484D]/40 dark:text-[#FFC9D1] dark:hover:bg-[#E5484D]/20"
            >
              <LogOut size={13} aria-hidden />
              {signingOut ? "Signing out…" : "Sign out"}
            </button>
          </div>
        </SettingsCard>
      </div>

      {toast ? (
        <div role="status" className="fixed bottom-5 left-1/2 z-[90] -translate-x-1/2 rounded-full bg-[#0F2D4A] px-4 py-2 text-[11.5px] font-medium text-white shadow-[0_18px_40px_-20px_rgba(15,45,74,0.8)] dark:border dark:border-border-strong dark:bg-surface-elevated dark:text-foreground">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
