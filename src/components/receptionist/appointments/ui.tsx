"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, MoreHorizontal, X } from "lucide-react";
import { cn } from "@/lib/cn";
import type { AppointmentStatus } from "@/lib/receptionist/types";

export const CARD =
  "rounded-2xl border border-[#E6EFEE] bg-surface shadow-[0_10px_30px_-26px_rgba(15,45,74,0.28)] dark:border-border dark:shadow-theme";

export const TONE: Record<string, { bg: string; fg: string; dot: string }> = {
  // Pastel surfaces + dark ink in light mode, pale ink on a slate surface in dark.
  // Green is used for success/available states to match the overview design reference.
  teal: { bg: "bg-[#E7FBF8] dark:bg-primary/20", fg: "text-[#047857] dark:text-[#9FE3B8]", dot: "bg-[#0A9189] dark:bg-[#C9E8B8]" },
  green: { bg: "bg-[#E7FBF8] dark:bg-primary/20", fg: "text-[#047857] dark:text-[#9FE3B8]", dot: "bg-[#0A9189] dark:bg-[#C9E8B8]" },
  blue: { bg: "bg-[#DBEAFE] dark:bg-[#293F60]", fg: "text-[#1D4ED8] dark:text-[#BFDBFE]", dot: "bg-[#2563EB] dark:bg-[#93C5FD]" },
  amber: { bg: "bg-[#FEF3C7] dark:bg-[#51452C]", fg: "text-[#92400E] dark:text-[#FCD34D]", dot: "bg-[#B45309] dark:bg-[#FCD34D]" },
  purple: { bg: "bg-[#F3E8FF] dark:bg-[#443E62]", fg: "text-[#7E22CE] dark:text-[#E9D5FF]", dot: "bg-[#9333EA] dark:bg-[#C084FC]" },
  red: { bg: "bg-[#FFE4E6] dark:bg-[#513542]", fg: "text-[#BE123C] dark:text-[#FDA4AF]", dot: "bg-[#E11D48] dark:bg-[#FB7185]" },
  neutral: { bg: "bg-[#E2E8F0] dark:bg-[#3A4658]", fg: "text-[#475569] dark:text-[#E2E8F0]", dot: "bg-[#64748B] dark:bg-[#CBD5E1]" },
};

const STATUS_TONE: Record<AppointmentStatus, keyof typeof TONE> = {
  Requested: "amber",
  Scheduled: "blue",
  "Checked In": "green",
  Waiting: "amber",
  "In Consultation": "blue",
  Completed: "purple",
  Cancelled: "red",
  "No-show": "red",
  Rescheduled: "neutral",
};

export function StatusPill({ status, className }: { status: AppointmentStatus; className?: string }) {
  const tone = TONE[STATUS_TONE[status]];
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-[3px] text-[10px] font-semibold", tone.bg, tone.fg, className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", tone.dot)} aria-hidden />
      {status}
    </span>
  );
}

export function Initials({ name, size = 26 }: { name: string; size?: number }) {
  const text = name.split(" ").filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join("");
  return (
    <span
      className="grid shrink-0 place-items-center rounded-full bg-[#E7FBF8] dark:bg-primary/20 font-bold text-[#047857] dark:bg-primary/25 dark:text-[#9FE3B8]"
      style={{ width: size, height: size, fontSize: size * 0.36 }}
      aria-hidden
    >
      {text}
    </span>
  );
}

/* ------------------------------------------------------------------ modal -- */

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  width = 520,
  labelledBy = "modal-title",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  labelledBy?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center p-0 sm:items-center sm:p-6">
      <div className="absolute inset-0 bg-navy/40 backdrop-blur-[2px] dark:bg-[rgba(4,20,18,0.72)]" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        className="relative flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-2xl border border-[#E6EFEE] bg-surface shadow-pop outline-none dark:border-border sm:rounded-2xl"
        style={{ maxWidth: width }}
      >
        <header className="flex items-start justify-between gap-3 border-b border-[#EDF3F3] px-5 py-3.5 dark:border-border">
          <div className="min-w-0">
            <h2 id={labelledBy} className="text-[14px] font-semibold text-[#0F2D4A] dark:text-foreground">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#5B6B7C] transition hover:bg-surface-hover dark:text-foreground-secondary"
          >
            <X size={16} />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer && (
          <footer className="flex items-center justify-end gap-2 border-t border-[#EDF3F3] px-5 py-3 dark:border-border">
            {footer}
          </footer>
        )}
      </div>
    </div>
  );
}

export function PrimaryBtn({ children, onClick, disabled, type = "button" }: { children: ReactNode; onClick?: () => void; disabled?: boolean; type?: "button" | "submit" }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0A9189] px-4 text-[12px] font-semibold text-white transition hover:bg-[#088077] disabled:cursor-not-allowed disabled:opacity-45 dark:bg-primary dark:text-primary-foreground"
    >
      {children}
    </button>
  );
}

export function GhostBtn({ children, onClick, tone = "neutral", disabled }: { children: ReactNode; onClick?: () => void; tone?: "neutral" | "danger"; disabled?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "inline-flex h-9 items-center gap-1.5 rounded-full border px-4 text-[12px] font-medium transition disabled:cursor-not-allowed disabled:opacity-60",
        tone === "danger"
          ? "border-[#F3C6CB] text-[#C0353B] hover:bg-[#FDECEF] dark:border-[#E5484D]/40 dark:text-[#FFC9D1] dark:hover:bg-[#E5484D]/15"
          : "border-[#DDE9E6] text-[#0F2D4A] hover:bg-surface-hover dark:border-border dark:text-foreground",
      )}
    >
      {children}
    </button>
  );
}

/* ------------------------------------------------------------- row actions -- */

export function ActionsMenu({ items }: { items: { label: string; onClick: () => void; danger?: boolean }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  if (!items.length) return null;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        className="grid h-7 w-7 place-items-center rounded-lg text-[#5B6B7C] transition hover:bg-surface-hover dark:text-foreground-secondary"
      >
        <MoreHorizontal size={16} />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-8 z-20 w-52 overflow-hidden rounded-xl border border-[#E6EFEE] bg-surface p-1 shadow-pop dark:border-border">
          {items.map((item) => (
            <button
              key={item.label}
              role="menuitem"
              type="button"
              onClick={() => {
                setOpen(false);
                item.onClick();
              }}
              className={cn(
                "block w-full rounded-lg px-2.5 py-1.5 text-left text-[12px] transition hover:bg-surface-hover",
                item.danger ? "text-[#C0353B] dark:text-[#FFC9D1]" : "text-[#0F2D4A] dark:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[] }) {
  return (
    <div className="inline-flex rounded-full border border-[#E3EEEC] bg-[#F4FAF8] p-0.5 dark:border-border dark:bg-surface-muted">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          aria-pressed={value === o.value}
          className={cn(
            "rounded-full px-3 py-1 text-[11.5px] font-medium transition",
            value === o.value
              ? "bg-surface text-[#0A9189] shadow-sm dark:bg-[#334E68] dark:text-white"
              : "text-[#5B6B7C] hover:text-[#0F2D4A] dark:text-foreground-secondary dark:hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 px-6 py-12 text-center">
      <span className="grid h-10 w-10 place-items-center rounded-full bg-[#DBEAFE] text-[#1D4ED8] dark:bg-[#293F60] dark:text-[#BFDBFE]">
        <Check size={18} aria-hidden />
      </span>
      <p className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">{title}</p>
      <p className="max-w-[42ch] text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">{body}</p>
    </div>
  );
}
