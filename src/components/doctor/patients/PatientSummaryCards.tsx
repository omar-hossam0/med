"use client";

import { CalendarCheck, ClipboardCheck, UserPlus, Users, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import type { PatientStats } from "@/lib/mock/doctorPatients";

const CARDS: {
  key: keyof PatientStats;
  label: string;
  icon: LucideIcon;
  tone: string;
}[] = [
  { key: "total", label: "Total Patients", icon: Users, tone: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark" },
  {
    key: "seenThisWeek",
    label: "Seen This Week",
    icon: ClipboardCheck,
    tone: "bg-[#EAF1FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE]",
  },
  {
    key: "followUps",
    label: "Follow-ups",
    icon: CalendarCheck,
    tone: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D]",
  },
  {
    key: "newPatients",
    label: "New Patients",
    icon: UserPlus,
    tone: "bg-[#F3ECFF] dark:bg-[#8B5CF6]/20 text-[#8B5CF6] dark:text-[#DDD6FE]",
  },
];

/** The four compact counters above the patient table. */
export function PatientSummaryCards({ stats }: { stats: PatientStats }) {
  return (
    <ul className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      {CARDS.map(({ key, label, icon: Icon, tone }) => (
        <li
          key={key}
          className="flex items-center gap-3 rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface px-3.5 py-3 shadow-[0_10px_30px_-26px_rgba(15,45,74,0.35)]"
        >
          <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full", tone)}>
            <Icon size={16} aria-hidden />
          </span>
          <span className="min-w-0">
            <span className="block text-[19px] font-bold leading-none text-[#0F2D4A] dark:text-foreground">
              {stats[key]}
            </span>
            <span className="mt-1 block truncate text-[12px] font-medium text-[#5B6B7C] dark:text-foreground-secondary">
              {label}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
