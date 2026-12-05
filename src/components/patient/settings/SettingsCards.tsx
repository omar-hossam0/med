"use client";

import {
  BellRing,
  Check,
  ChevronRight,
  FlaskConical,
  HeartPulse,
  Info,
  Lock,
  Monitor,
  Moon,
  Pill,
  ShieldCheck,
  Sun,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";

/* ------------------------------------------------------------------ */
/* Section card                                                        */
/* ------------------------------------------------------------------ */

export function SettingsCard({
  icon: Icon,
  title,
  description,
  children,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex h-full flex-col rounded-2xl border border-[#E6EFEE] bg-white p-4 shadow-[0_10px_30px_-26px_rgba(15,45,74,0.32)] dark:border-border dark:bg-surface sm:p-5",
        className,
      )}
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[#EAFBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]">
          <Icon size={15} aria-hidden />
        </span>
        <div className="min-w-0">
          <h2 className="text-[14px] font-bold tracking-[-0.01em] text-[#0F2D4A] dark:text-foreground">
            {title}
          </h2>
          <p className="mt-0.5 text-[11.5px] leading-snug text-[#5B6B7C] dark:text-foreground-muted">
            {description}
          </p>
        </div>
      </div>
      {/* flex column so a trailing note can pin itself with `mt-auto` */}
      <div className="mt-3.5 flex flex-1 flex-col">{children}</div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Accessible switch                                                   */
/* ------------------------------------------------------------------ */

export function PreferenceSwitch({
  checked,
  onChange,
  disabled,
  label,
  describedBy,
}: {
  checked: boolean;
  onChange?: (next: boolean) => void;
  disabled?: boolean;
  label: string;
  describedBy?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      aria-describedby={describedBy}
      disabled={disabled}
      onClick={() => onChange?.(!checked)}
      className={cn(
        "relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full border transition-colors duration-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189]",
        checked
          ? "border-[#0A9189] bg-[#0A9189] dark:border-primary dark:bg-primary"
          : "border-[#D6E3E1] bg-[#E7EEED] dark:border-border dark:bg-surface-muted",
        disabled && "cursor-not-allowed opacity-55",
      )}
    >
      <span
        aria-hidden
        className={cn(
          "ml-[2px] block h-[16px] w-[16px] rounded-full bg-white shadow-sm transition-transform duration-200",
          checked ? "translate-x-[16px]" : "translate-x-0",
        )}
      />
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Generic row                                                         */
/* ------------------------------------------------------------------ */

export function SettingsRow({
  icon: Icon,
  title,
  description,
  trailing,
  tone = "default",
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  trailing?: React.ReactNode;
  tone?: "default" | "muted";
}) {
  return (
    <div className="flex items-center gap-3 border-b border-[#EEF4F4] py-2.5 last:border-0 dark:border-border">
      <span
        className={cn(
          "grid h-8 w-8 shrink-0 place-items-center rounded-lg",
          tone === "muted"
            ? "bg-[#F4F8F8] text-[#9AA9B8] dark:bg-surface-muted dark:text-foreground-muted"
            : "bg-[#F4F8F8] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary",
        )}
      >
        <Icon size={14} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "text-[12.5px] font-semibold",
            tone === "muted"
              ? "text-[#5B6B7C] dark:text-foreground-muted"
              : "text-[#0F2D4A] dark:text-foreground",
          )}
        >
          {title}
        </p>
        {description && (
          <p className="mt-0.5 text-[11px] leading-snug text-[#5B6B7C] dark:text-foreground-muted">
            {description}
          </p>
        )}
      </div>
      {trailing}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Explanation note                                                    */
/* ------------------------------------------------------------------ */

export function SettingsNote({ id, children }: { id?: string; children: React.ReactNode }) {
  return (
    <p
      id={id}
      className="mt-3 flex items-start gap-1.5 rounded-lg bg-[#F7FBFA] px-2.5 py-2 text-[10.5px] leading-snug text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-muted"
    >
      <Info size={11} aria-hidden className="mt-[1px] shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/* ------------------------------------------------------------------ */
/* Theme preview                                                       */
/* ------------------------------------------------------------------ */

function MiniDashboard({ dark }: { dark: boolean }) {
  const line = dark ? "bg-[#3F6B5C]" : "bg-[#DCE9E7]";
  const panel = dark ? "bg-[#25483E]" : "bg-white";
  const accent = dark ? "bg-[#C9E8B8]/45" : "bg-[#0A9189]/30";

  return (
    <div
      aria-hidden
      className={cn(
        "relative h-full min-h-[62px] w-full overflow-hidden rounded-lg border",
        dark ? "border-[#2E5B4D] bg-[#142E28]" : "border-[#E2ECEA] bg-[#F7FBFA]",
      )}
    >
      {/* sidebar rail */}
      <div
        className={cn("absolute inset-y-0 left-0 w-[22%]", dark ? "bg-[#1F4238]" : "bg-white")}
      />
      <div className="absolute inset-y-2 left-[4%] flex w-[14%] flex-col justify-between">
        <span className={cn("block h-[3px] rounded-full", line)} />
        <span className={cn("block h-[3px] rounded-full", accent)} />
        <span className={cn("block h-[3px] rounded-full", line)} />
        <span className={cn("block h-[3px] rounded-full", line)} />
      </div>

      {/* content column — spreads across the full tile height */}
      <div className="absolute inset-y-2 left-[28%] right-[6%] flex flex-col justify-between">
        <div className="flex gap-1.5">
          <span className={cn("h-[16px] flex-1 rounded", panel)} />
          <span className={cn("h-[16px] flex-1 rounded", panel)} />
        </div>
        <div className="space-y-1">
          <span className={cn("block h-[3px] w-[82%] rounded-full", line)} />
          <span className={cn("block h-[3px] w-[64%] rounded-full", line)} />
          <span className={cn("block h-[3px] w-[72%] rounded-full", line)} />
        </div>
        <span className={cn("block h-[11px] w-[44%] rounded", accent)} />
      </div>
    </div>
  );
}

export function ThemePreviewCard({
  mode,
  selected,
  onSelect,
}: {
  mode: "light" | "dark";
  selected: boolean;
  onSelect: () => void;
}) {
  const isDark = mode === "dark";
  const Icon = isDark ? Moon : Sun;
  const label = isDark ? "Dark Mode" : "Light Mode";
  const description = isDark ? "Easy on the eyes at night" : "Clean and bright";

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      className={cn(
        "relative flex h-full w-full flex-col rounded-xl border p-2.5 text-left transition duration-150 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189]",
        selected
          ? "border-[#0A9189] bg-[#F1FCFA] dark:border-primary dark:bg-primary/10"
          : "border-[#E6EFEE] bg-white hover:border-[#BFE8E2] dark:border-border dark:bg-surface dark:hover:border-primary/50",
      )}
    >
      <div className="flex-1">
        <MiniDashboard dark={isDark} />
      </div>

      <div className="mt-2 flex items-start gap-1.5">
        <Icon
          size={13}
          aria-hidden
          className={cn(
            "mt-[1px] shrink-0",
            selected
              ? "text-[#087F78] dark:text-[#F4F8F5]"
              : "text-[#9AA9B8] dark:text-foreground-muted",
          )}
        />
        <div className="min-w-0">
          <p
            className={cn(
              "text-[12px] font-semibold",
              selected
                ? "text-[#087F78] dark:text-[#F4F8F5]"
                : "text-[#0F2D4A] dark:text-foreground",
            )}
          >
            {label}
          </p>
          <p className="mt-0.5 text-[10.5px] leading-snug text-[#5B6B7C] dark:text-foreground-muted">
            {description}
          </p>
        </div>
      </div>

      {selected && (
        <span className="absolute right-2 top-2 grid h-[18px] w-[18px] place-items-center rounded-full bg-[#0A9189] text-white dark:bg-primary dark:text-primary-foreground">
          <Check size={11} aria-hidden />
        </span>
      )}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Read-only preference value                                          */
/* ------------------------------------------------------------------ */

export function PreferenceValue({
  icon: Icon,
  label,
  value,
  hint,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <div className="grid gap-1 py-1.5 sm:grid-cols-[130px_minmax(0,1fr)] sm:items-center sm:gap-3">
      <span className="flex items-center gap-2 text-[12px] font-medium text-[#5B6B7C] dark:text-foreground-secondary">
        <Icon size={13} aria-hidden className="shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
        {label}
      </span>
      <div>
        <div className="flex min-h-[36px] items-center rounded-xl border border-[#EDF3F2] bg-[#F7FBFA] px-3 text-[12.5px] text-[#33475B] dark:border-border dark:bg-surface-muted dark:text-foreground">
          {value}
        </div>
        {hint && (
          <p className="mt-1 text-[10.5px] leading-snug text-[#5B6B7C] dark:text-foreground-muted">
            {hint}
          </p>
        )}
      </div>
    </div>
  );
}

/* Icons re-exported so the module keeps a single import surface. */
export const SETTINGS_ICONS = {
  BellRing,
  FlaskConical,
  HeartPulse,
  Lock,
  Monitor,
  Pill,
  ShieldCheck,
  ChevronRight,
} as const;
