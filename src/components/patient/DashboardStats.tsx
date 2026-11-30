"use client";

import Link from "next/link";
import {
  CalendarDays,
  FileText,
  Pill,
  FlaskConical,
  ChevronRight,
  type LucideIcon,
} from "lucide-react";
import { usePatientData } from "@/lib/patient/PatientDataProvider";
import { RevealOnScroll } from "@/components/motion/RevealOnScroll";
import { cn } from "@/lib/cn";

type StatIcon = "calendar" | "file" | "pill" | "flask";
type StatTone = "teal" | "blue" | "amber" | "violet";

const ICONS: Record<StatIcon, LucideIcon> = {
  calendar: CalendarDays,
  file: FileText,
  pill: Pill,
  flask: FlaskConical,
};

/** Where each counter actually leads. */
const HREFS: Record<string, string> = {
  appointments: "/patient/appointments",
  records: "/patient/medical-records",
  prescriptions: "/patient/prescriptions",
  labs: "/patient/lab-results",
};

const TONES: Record<StatTone, { bg: string; fg: string }> = {
  teal: { bg: "bg-[#E7FBF8] dark:bg-primary/20", fg: "text-[#0A9189] dark:text-[#F4F8F5]" },
  blue: { bg: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20", fg: "text-[#3B6EF6] dark:text-[#BFDBFE]" },
  amber: { bg: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20", fg: "text-[#E09A1B]" },
  violet: { bg: "bg-[#F3EEFF] dark:bg-[#8B5CF6]/20", fg: "text-[#8B5CF6] dark:text-[#DDD6FE]" },
};

export function DashboardStats() {
  const { dashboard, loading } = usePatientData();
  const stats = dashboard?.dashboardStats ?? [];

  return (
    <RevealOnScroll
      as="section"
      stagger={50}
      y={14}
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
    >
      {stats.length === 0 && loading
        ? [0, 1, 2, 3].map((item) => (
            <div
              key={item}
              aria-busy="true"
              className="h-[70px] animate-pulse rounded-xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface"
            />
          ))
        : stats.map((stat) => {
        const Icon = ICONS[(stat.icon as StatIcon)] ?? CalendarDays;
        const tone = TONES[(stat.tone as StatTone)] ?? TONES.teal;
        return (
          <Link
            key={stat.key}
            href={HREFS[stat.key] ?? "/patient/dashboard"}
            className="group flex items-center gap-3 rounded-xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-3.5 text-left shadow-[0_6px_20px_-18px_rgba(15,45,74,0.28)] transition duration-200 hover:-translate-y-0.5 hover:border-[#CFE9E5] dark:hover:border-primary/50 dark:border-border hover:shadow-soft focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189]"
          >
            <span
              className={cn(
                "grid h-10 w-10 shrink-0 place-items-center rounded-full",
                tone.bg,
                tone.fg,
              )}
            >
              <Icon size={19} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[19px] font-bold leading-none text-[#0F2D4A] dark:text-foreground">
                {stat.value}
              </span>
              <span className="mt-1 block truncate text-[12.5px] leading-tight text-[#5B6B7C] dark:text-foreground-secondary">
                {stat.label}
              </span>
            </span>
            <span className="inline-flex shrink-0 items-center gap-0.5 text-[12px] font-semibold text-[#0A9189] dark:text-[#F4F8F5]">
              <span className="hidden min-[1360px]:inline">View All</span>
              <ChevronRight
                size={12}
                aria-hidden
                className="transition group-hover:translate-x-0.5"
              />
            </span>
          </Link>
        );
      })}
    </RevealOnScroll>
  );
}
