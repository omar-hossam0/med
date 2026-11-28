"use client";

import {
  CalendarDays,
  ClipboardList,
  FileText,
  FlaskConical,
  Image as ImageIcon,
  Pill,
  Stethoscope,
  type LucideIcon,
} from "lucide-react";
import type { RecordType } from "@/lib/mock/medicalRecords";
import { cn } from "@/lib/cn";

export const CATEGORY_LABELS: Record<RecordType, string> = {
  visit: "Visit",
  prescription: "Prescription",
  lab: "Lab Result",
  imaging: "Imaging",
  document: "Document",
  report: "Medical Report",
};

const CATEGORY_ICONS: Record<RecordType, LucideIcon> = {
  visit: Stethoscope,
  prescription: Pill,
  lab: FlaskConical,
  imaging: ImageIcon,
  document: FileText,
  report: ClipboardList,
};

const CATEGORY_STYLES: Record<RecordType, string> = {
  visit: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#2563EB] dark:text-[#BFDBFE]",
  prescription: "bg-[#F3EEFF] dark:bg-[#8B5CF6]/20 text-[#7C3AED] dark:text-[#DDD6FE]",
  lab: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D]",
  imaging: "bg-[#FFE9EE] dark:bg-[#E5484D]/20 text-[#E5486B] dark:text-[#FFC9D1]",
  document: "bg-[#F1F5F9] dark:bg-surface-muted text-[#5B6B7C] dark:text-foreground-secondary",
  report: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark",
};

const ICON_STYLES: Record<RecordType, string> = {
  visit: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark",
  prescription: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#D98A0B] dark:text-[#FCD34D]",
  lab: "bg-[#F3EEFF] dark:bg-[#8B5CF6]/20 text-[#8B5CF6] dark:text-[#DDD6FE]",
  imaging: "bg-[#FFE9EE] dark:bg-[#E5484D]/20 text-[#E5486B] dark:text-[#FFC9D1]",
  document: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE]",
  report: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#2563EB] dark:text-[#BFDBFE]",
};

export function RecordTypeIcon({
  type,
  size = "md",
  className,
}: {
  type: RecordType;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const Icon = CATEGORY_ICONS[type];
  const box =
    size === "lg" ? "h-12 w-12 rounded-xl" : size === "sm" ? "h-8 w-8 rounded-lg" : "h-10 w-10 rounded-xl";
  const icon = size === "lg" ? 22 : size === "sm" ? 14 : 18;

  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center",
        box,
        ICON_STYLES[type],
        className,
      )}
    >
      <Icon size={icon} strokeWidth={2} />
    </span>
  );
}

export function CategoryBadge({
  type,
  className,
}: {
  type: RecordType;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold leading-none",
        CATEGORY_STYLES[type],
        className,
      )}
    >
      {CATEGORY_LABELS[type]}
    </span>
  );
}

const STATUS_STYLES: Record<string, string> = {
  Completed: "bg-[#E9F9EF] dark:bg-[#1E9E56]/20 text-[#1E9E56] dark:text-[#A7F3D0]",
  Scheduled: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#2563EB] dark:text-[#BFDBFE]",
  Upcoming: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark",
  Cancelled: "bg-[#FFE9EE] dark:bg-[#E5484D]/20 text-[#E5486B] dark:text-[#FFC9D1]",
  Pending: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D]",
  Active: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark",
  Normal: "bg-[#E9F9EF] dark:bg-[#1E9E56]/20 text-[#1E9E56] dark:text-[#A7F3D0]",
  Abnormal: "bg-[#FFE9EE] dark:bg-[#E5484D]/20 text-[#E5486B] dark:text-[#FFC9D1]",
  Recorded: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#2563EB] dark:text-[#BFDBFE]",
  "Patient Uploaded": "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#2563EB] dark:text-[#BFDBFE]",
  "Clinically Reviewed": "bg-[#F3EEFF] dark:bg-[#8B5CF6]/20 text-[#7C3AED] dark:text-[#DDD6FE]",
  "Awaiting Review": "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D]",
  Draft: "bg-[#F1F5F9] dark:bg-surface-muted text-[#5B6B7C] dark:text-foreground-secondary",
  Reviewed: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark",
};

export function RecordStatusBadge({
  status,
  className,
}: {
  status: string;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-semibold leading-none",
        STATUS_STYLES[status] ?? "bg-[#F1F5F9] dark:bg-surface-muted text-[#5B6B7C] dark:text-foreground-secondary",
        className,
      )}
    >
      {status}
    </span>
  );
}

export function CategoryCountBadge({ count }: { count: number }) {
  return (
    <span className="ml-1 inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#F1F7F7] dark:bg-surface-muted px-1 text-[11.5px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary">
      {count}
    </span>
  );
}

export function SourceBadge({ source }: { source: "patient" | "clinician" }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-semibold",
        source === "patient"
          ? "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#2563EB] dark:text-[#BFDBFE]"
          : "bg-[#F3EEFF] dark:bg-[#8B5CF6]/20 text-[#7C3AED] dark:text-[#DDD6FE]",
      )}
    >
      {source === "patient" ? "Uploaded by you" : "Shared by care team"}
    </span>
  );
}

export function CalendarIcon() {
  return <CalendarDays size={13} aria-hidden />;
}
