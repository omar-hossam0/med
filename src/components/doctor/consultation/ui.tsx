"use client";

import { ArrowRight, Info, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

/* ------------------------------------------------------------------ */
/* Surfaces                                                            */
/* ------------------------------------------------------------------ */

export function StepCard({
  children,
  className,
  as: Tag = "section",
}: {
  children: React.ReactNode;
  className?: string;
  as?: "section" | "div" | "article";
}) {
  return (
    <Tag
      className={cn(
        "rounded-2xl border border-border bg-surface shadow-shadow",
        className,
      )}
    >
      {children}
    </Tag>
  );
}

export function StepHeading({
  title,
  description,
  badge,
  action,
}: {
  title: string;
  description?: string;
  badge?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-[15px] font-bold tracking-[-0.01em] text-foreground sm:text-[16px]">
            {title}
          </h2>
          {badge}
        </div>
        {description ? (
          <p className="mt-1 max-w-[640px] text-[12.5px] leading-relaxed text-foreground-secondary">
            {description}
          </p>
        ) : null}
      </div>
      {action}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */

const BASE =
  "inline-flex items-center justify-center gap-1.5 rounded-full font-semibold transition-[background-color,border-color,color,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--focus-ring)] disabled:cursor-not-allowed active:translate-y-px disabled:active:translate-y-0";

const SIZES = {
  sm: "h-8 px-3 text-[12.5px]",
  md: "h-9 px-4 text-[12px]",
  lg: "h-10 px-5 text-[12.5px]",
} as const;

export function PrimaryButton({
  children,
  arrow = false,
  size = "md",
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  arrow?: boolean;
  size?: keyof typeof SIZES;
}) {
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        BASE,
        SIZES[size],
        "bg-primary text-primary-foreground shadow-[0_12px_24px_-16px_rgba(10,145,137,0.9)] hover:bg-primary-hover disabled:bg-surface-muted disabled:text-foreground-muted disabled:shadow-none",
        className,
      )}
    >
      {children}
      {arrow ? <ArrowRight size={13} aria-hidden /> : null}
    </button>
  );
}

export function SecondaryButton({
  children,
  size = "md",
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { size?: keyof typeof SIZES }) {
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        BASE,
        SIZES[size],
        "bg-[#EAFBF7] text-[#0A9189] hover:bg-[#DDF7F2] dark:bg-primary/20 dark:text-[#F4F8F5] dark:hover:bg-primary/30 disabled:bg-[#F1F6F6] disabled:text-[#A8B6C4] dark:disabled:bg-surface-muted dark:disabled:text-foreground-muted",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function OutlineButton({
  children,
  size = "md",
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { size?: keyof typeof SIZES }) {
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        BASE,
        SIZES[size],
        "border border-border bg-surface text-foreground hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:bg-[#F8FCFB] dark:hover:bg-surface-hover dark:bg-surface-muted hover:text-primary disabled:text-[#A8B6C4] dark:text-foreground-muted dark:hover:border-primary/50 dark:hover:bg-surface-hover dark:hover:text-primary-dark dark:disabled:text-foreground-muted",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function DangerButton({
  children,
  size = "md",
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { size?: keyof typeof SIZES }) {
  return (
    <button
      type="button"
      {...rest}
      className={cn(
        BASE,
        SIZES[size],
        "bg-[#FDEEF1] dark:bg-[#E5484D]/20 text-[#C0353B] dark:text-[#FFC9D1] hover:bg-[#FBDDE2] dark:hover:bg-[#E5484D]/30 dark:bg-[#E5484D]/20 disabled:bg-[#F7F9FB] dark:bg-surface-muted disabled:text-[#C3CFDA] dark:text-foreground-muted dark:bg-danger/15 dark:text-[#FFC9D1] dark:hover:bg-[#FB7185]/25 dark:disabled:bg-surface-muted dark:disabled:text-foreground-muted",
        className,
      )}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Chips                                                               */
/* ------------------------------------------------------------------ */

export type Tone = "teal" | "green" | "amber" | "red" | "blue" | "purple" | "gray";

const TONES: Record<Tone, string> = {
  teal: "bg-[#EAFBF7] text-primary-dark dark:bg-primary/20 dark:text-foreground",
  green: "bg-[#E7FBF8] text-primary-dark dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8]",
  amber: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-foreground dark:text-[#FCD34D] dark:bg-[#F59E0B]/20 dark:text-[#FCD34D]",
  red: "bg-[#FDEEF1] dark:bg-[#E5484D]/20 text-[#C0353B] dark:text-[#FFC9D1] dark:bg-danger/20 dark:text-[#FFC9D1]",
  blue: "bg-[#EAF1FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE] dark:bg-info/20 dark:text-[#CFFAFE]",
  purple: "bg-[#F3ECFF] dark:bg-[#8B5CF6]/20 text-[#8B5CF6] dark:text-[#DDD6FE] dark:bg-[#A78BFA]/20 dark:text-[#DDD6FE]",
  gray: "bg-[#F1F6F6] dark:bg-surface-muted text-[#5B6B7C] dark:text-foreground-secondary dark:bg-surface-muted dark:text-foreground-secondary",
};

const DOTS: Record<Tone, string> = {
  teal: "bg-[#0A9189] dark:bg-primary-dark",
  green: "bg-[#0A9189] dark:bg-success",
  amber: "bg-[#E0A106] dark:bg-warning",
  red: "bg-[#C0353B] dark:bg-danger",
  blue: "bg-[#3B6EF6] dark:bg-info",
  purple: "bg-[#8B5CF6] dark:bg-[#C4B5FD]",
  gray: "bg-[#9AA9B8] dark:bg-foreground-muted",
};

export function Chip({
  children,
  tone = "gray",
  dot = false,
  className,
}: {
  children: React.ReactNode;
  tone?: Tone;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold",
        TONES[tone],
        className,
      )}
    >
      {dot ? <span className={cn("h-1.5 w-1.5 rounded-full", DOTS[tone])} aria-hidden /> : null}
      {children}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Misc                                                                */
/* ------------------------------------------------------------------ */

export function ActionBar({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-end gap-2 border-t border-border px-4 py-3",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function InfoNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-[12px] leading-relaxed text-foreground-secondary">
      <Info size={10} aria-hidden className="mt-[1px] shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/**
 * "This is simulated" note. Demo-only behaviour has to say so on screen rather
 * than look like a real clinical capability.
 */
export function DemoNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-2.5 py-2 text-[11.5px] leading-relaxed text-[#92400E] dark:border-[#F59E0B]/30 dark:bg-[#F59E0B]/10 dark:text-[#FCD34D]">
      <Info size={11} aria-hidden className="mt-[2px] shrink-0" />
      <span>{children}</span>
    </p>
  );
}

/**
 * Explicit state banner. Used for "not available yet", action failures and
 * empty states so a missing backend capability is never rendered as a spinner
 * or a fake success.
 */
export function Notice({
  tone = "amber",
  title,
  children,
}: {
  tone?: "amber" | "red" | "teal" | "gray";
  title: string;
  children?: React.ReactNode;
}) {
  const styles = {
    amber:
      "border-[#F7E4BF] dark:border-[#FBBF24]/35 bg-[#FFF8EC] dark:bg-[#D98A0B]/20 text-[#8A6A1E] dark:text-[#FCD34D]",
    red:
      "border-[#FBD9DD] dark:border-[#FB7185]/35 bg-[#FFF5F6] dark:bg-[#E5484D]/20 text-[#8A3A3F] dark:text-[#FFC9D1]",
    teal:
      "border-[#C9EEE7] dark:border-primary/30 bg-[#F2FBF9] dark:bg-primary/10 text-[#0F5F5A] dark:text-primary-dark",
    gray: "border-border bg-surface-muted/50 dark:bg-surface-elevated/30 text-foreground-secondary",
  } as const;

  return (
    <div className={cn("rounded-xl border px-3 py-2.5", styles[tone])}>
      <p className="text-[12.5px] font-semibold">{title}</p>
      {children ? <div className="mt-1 text-[12px] leading-relaxed">{children}</div> : null}
    </div>
  );
}

export function IconTile({
  icon: Icon,
  tone = "teal",
  size = 34,
}: {
  icon: LucideIcon;
  tone?: Tone;
  size?: number;
}) {
  return (
    <span
      className={cn("grid shrink-0 place-items-center rounded-full", TONES[tone])}
      style={{ width: size, height: size }}
    >
      <Icon size={Math.round(size * 0.45)} aria-hidden />
    </span>
  );
}

export function ConsentCheckbox({
  checked,
  disabled = false,
  onChange,
  children,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
  children: React.ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={cn(
          "mt-[1px] grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[5px] border border-border transition peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--focus-ring)]",
          checked ? "border-primary bg-primary" : "border-[#C3CFDA] dark:border-border bg-surface dark:border-border-strong dark:bg-input-background",
        )}
      >
        {checked ? (
          <svg viewBox="0 0 10 8" className="h-[8px] w-[10px]" fill="none" aria-hidden>
            <path d="M1 4l2.5 2.5L9 1" className="stroke-white" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        ) : null}
      </span>
      <span className="text-[12.5px] font-medium leading-relaxed text-foreground">{children}</span>
    </label>
  );
}
