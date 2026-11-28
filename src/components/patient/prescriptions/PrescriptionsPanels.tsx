"use client";

import {
  Bell,
  CalendarClock,
  ChevronRight,
  Download,
  Pill,
  Stethoscope,
  type LucideIcon,
} from "lucide-react";
import { formatTime12h, type ScheduleSlot } from "@/lib/mock/prescriptions";
import { cn } from "@/lib/cn";

/* ------------------------------------------------------------------ */
/* Quick actions                                                       */
/* ------------------------------------------------------------------ */

type QuickAction = {
  key: string;
  label: string;
  hint: string;
  icon: LucideIcon;
  tone: string;
  onClick: () => void;
};

export function QuickActionsPanel({
  onDownload,
  onSchedule,
  onReminders,
  onRelatedVisit,
}: {
  onDownload: () => void;
  onSchedule: () => void;
  onReminders: () => void;
  onRelatedVisit: () => void;
}) {
  const actions: QuickAction[] = [
    {
      key: "download",
      label: "Download Prescription",
      hint: "Download a copy of your prescription",
      icon: Download,
      tone: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark",
      onClick: onDownload,
    },
    {
      key: "schedule",
      label: "View Medication Schedule",
      hint: "Check your daily medication times",
      icon: CalendarClock,
      tone: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#2563EB] dark:text-[#BFDBFE]",
      onClick: onSchedule,
    },
    {
      key: "reminders",
      label: "Set Medication Reminders",
      hint: "Get reminded when it's time to take",
      icon: Bell,
      tone: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#D98A0B] dark:text-[#FCD34D]",
      onClick: onReminders,
    },
    {
      key: "visit",
      label: "View Related Visit",
      hint: "See the appointment details",
      icon: Stethoscope,
      tone: "bg-[#F3EEFF] dark:bg-[#8B5CF6]/20 text-[#8B5CF6] dark:text-[#DDD6FE]",
      onClick: onRelatedVisit,
    },
  ];

  return (
    <section className="rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-3 shadow-[0_10px_30px_-26px_rgba(15,45,74,0.35)]">
      <h2 className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">Quick Actions</h2>
      <ul className="mt-2 space-y-0.5">
        {actions.map((action) => {
          const Icon = action.icon;
          return (
            <li key={action.key}>
              <button
                type="button"
                onClick={action.onClick}
                className="group flex w-full items-center gap-2.5 rounded-xl px-1.5 py-1.5 text-left transition hover:bg-[#F7FCFB] dark:hover:bg-surface-hover dark:bg-surface-muted"
              >
                <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-lg", action.tone)}>
                  <Icon size={13} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {action.label}
                  </span>
                  <span className="block truncate text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">{action.hint}</span>
                </span>
                <ChevronRight
                  size={13}
                  aria-hidden
                  className="shrink-0 text-[#C3CFDA] dark:text-foreground-muted transition group-hover:translate-x-0.5 group-hover:text-[#0A9189] dark:group-hover:text-primary-dark dark:hover:text-primary-light dark:text-primary-dark"
                />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Today's medications                                                 */
/* ------------------------------------------------------------------ */

export function TodaysMedicationsPanel({
  slots,
  onOpenMedication,
  onViewAll,
}: {
  slots: ScheduleSlot[];
  onOpenMedication: (medicationId: string) => void;
  onViewAll: () => void;
}) {
  // One row per medication; its recorded times are shown together.
  const grouped = slots.reduce<{ medication: ScheduleSlot["medication"]; times: string[] }[]>(
    (rows, slot) => {
      const existing = rows.find((row) => row.medication.id === slot.medication.id);
      if (existing) existing.times.push(slot.time);
      else rows.push({ medication: slot.medication, times: [slot.time] });
      return rows;
    },
    [],
  );

  return (
    <section className="rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-3 shadow-[0_10px_30px_-26px_rgba(15,45,74,0.35)]">
      <div className="flex items-center justify-between">
        <h2 className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">Today&apos;s Medications</h2>
        <button
          type="button"
          onClick={onViewAll}
          className="text-[12px] font-semibold text-[#0A9189] dark:text-primary-dark transition hover:text-[#088078] dark:hover:text-primary-light dark:text-primary-dark"
        >
          View All
        </button>
      </div>

      {grouped.length === 0 ? (
        <p className="py-4 text-center text-[12px] text-[#8A9AAA] dark:text-foreground-muted">
          No medication times recorded for today.
        </p>
      ) : (
        <ul className="mt-2 space-y-1">
          {grouped.slice(0, 4).map((row) => (
            <li key={row.medication.id}>
              <button
                type="button"
                onClick={() => onOpenMedication(row.medication.id)}
                className="flex w-full items-center gap-2 rounded-lg px-1.5 py-1 text-left transition hover:bg-[#F7FCFB] dark:hover:bg-surface-hover dark:bg-surface-muted"
              >
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-[#F3EEFF] dark:bg-[#8B5CF6]/20 text-[#8B5CF6] dark:text-[#DDD6FE]">
                  <Pill size={11} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {row.medication.name}
                  </span>
                  <span className="block truncate text-[10px] text-[#8A9AAA] dark:text-foreground-muted">
                    {row.medication.dosage}
                  </span>
                </span>
                <span className="shrink-0 text-[10px] font-medium text-[#5B6B7C] dark:text-foreground-secondary">
                  {row.times.map(formatTime12h).join(", ")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <p className="mt-2 text-[10px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
        Times come from your recorded prescriptions. Medora does not track whether a dose was
        taken.
      </p>
    </section>
  );
}
