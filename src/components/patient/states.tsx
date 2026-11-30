"use client";

import { AlertCircle, RefreshCw, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Shared loading / empty / error surfaces for the patient portal.
 *
 * They reuse the existing card language (same border, radius, surface tokens and
 * type scale) so a failed or empty state never looks like a different product.
 * Every one of them is honest: nothing here renders placeholder clinical data.
 */

export function SectionSkeleton({
  rows = 3,
  className,
}: {
  rows?: number;
  className?: string;
}) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading"
      className={cn("animate-pulse space-y-2.5", className)}
    >
      {Array.from({ length: rows }).map((_, index) => (
        <div
          key={index}
          className="h-[62px] rounded-xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface"
        />
      ))}
    </div>
  );
}

export function InlineSkeleton({ className }: { className?: string }) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading"
      className={cn("h-4 animate-pulse rounded bg-[#EEF4F4] dark:bg-surface-muted", className)}
    />
  );
}

export function ErrorPanel({
  message,
  onRetry,
  className,
  compact = false,
}: {
  message: string;
  onRetry?: () => void;
  className?: string;
  compact?: boolean;
}) {
  return (
    <div
      role="alert"
      className={cn(
        "flex flex-col items-start gap-3 rounded-2xl border border-[#F3D6DA] bg-[#FEF7F8] p-4 dark:border-[#E5484D]/35 dark:bg-[#E5484D]/10",
        compact && "flex-row items-center gap-2.5 p-3",
        className,
      )}
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#FDECEF] text-[#C0353B] dark:bg-[#E5484D]/25 dark:text-[#FFC9D1]">
        <AlertCircle size={17} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[12.5px] font-semibold text-[#8C2F38] dark:text-[#FFC9D1]">
          Something went wrong
        </p>
        <p className="mt-0.5 text-[12px] leading-snug text-[#A0525A] dark:text-[#FFC9D1]/85">
          {message}
        </p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-[#E9BFC4] bg-white px-3 text-[12px] font-semibold text-[#8C2F38] transition hover:bg-[#FDECEF] dark:border-[#E5484D]/40 dark:bg-transparent dark:text-[#FFC9D1] dark:hover:bg-[#E5484D]/20"
        >
          <RefreshCw size={12} aria-hidden />
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyPanel({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[#DCE8E6] bg-[#FBFEFD] px-4 py-8 text-center dark:border-border dark:bg-surface-subtle/60",
        className,
      )}
    >
      {Icon && (
        <span className="grid h-10 w-10 place-items-center rounded-full bg-[#E9FBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]">
          <Icon size={18} aria-hidden />
        </span>
      )}
      <p className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">{title}</p>
      {description && (
        <p className="max-w-[340px] text-[12px] leading-snug text-[#5B6B7C] dark:text-foreground-secondary">
          {description}
        </p>
      )}
      {action}
    </div>
  );
}

/** Small inline "this feature has no backend yet" marker. */
export function UnavailableNote({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p
      className={cn(
        "rounded-xl border border-dashed border-[#DCE8E6] bg-[#FBFEFD] px-3 py-2 text-[11.5px] leading-snug text-[#5B6B7C] dark:border-border dark:bg-surface-subtle/60 dark:text-foreground-secondary",
        className,
      )}
    >
      {children}
    </p>
  );
}
