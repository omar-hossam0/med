"use client";

import {
  Users,
  Stethoscope,
  CalendarDays,
  FileText,
  AlertCircle,
  ArrowUp,
  ArrowDown,
  type LucideIcon,
} from "lucide-react";
import { type KpiIcon, type KpiTone } from "@/lib/admin/overview";
import { useAdminOverviewData } from "./AdminOverviewProvider";
import { useComingSoon } from "./ComingSoon";
import { RevealOnScroll } from "@/components/motion/RevealOnScroll";
import { cn } from "@/lib/cn";

const ICONS: Record<KpiIcon, LucideIcon> = {
  users: Users,
  stethoscope: Stethoscope,
  calendar: CalendarDays,
  file: FileText,
  alert: AlertCircle,
};

const TONES: Record<KpiTone, { bg: string; fg: string }> = {
  teal: { bg: "bg-[#E6FAF7] dark:bg-primary/20", fg: "text-[#0A9189] dark:text-primary-dark" },
  blue: { bg: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20", fg: "text-[#3B6EF6] dark:text-[#BFDBFE]" },
  violet: { bg: "bg-[#F3EEFF] dark:bg-[#8B5CF6]/20", fg: "text-[#8B5CF6] dark:text-[#DDD6FE]" },
  amber: { bg: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20", fg: "text-[#E09A1B]" },
  rose: { bg: "bg-[#FDECEF] dark:bg-[#E5484D]/20", fg: "text-[#E5484D] dark:text-[#FFC9D1]" },
};

export function AdminKpiRow() {
  const comingSoon = useComingSoon();
  const { kpis } = useAdminOverviewData();

  return (
    <RevealOnScroll
      as="section"
      stagger={50}
      y={14}
      className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5"
    >
      {kpis.map((kpi) => {
        const Icon = ICONS[kpi.icon];
        const tone = TONES[kpi.tone];
        return (
          <button
            key={kpi.key}
            type="button"
            onClick={() => comingSoon(kpi.label)}
            className="rounded-2xl border border-line bg-white dark:bg-surface p-3.5 text-left transition hover:border-primary/30 hover:shadow-soft"
          >
            <div className="flex items-center gap-2">
              <span
                className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-lg", tone.bg, tone.fg)}
              >
                <Icon size={14} />
              </span>
              <span className="text-[12.5px] leading-tight text-[#5B6B7C] dark:text-foreground-secondary">{kpi.label}</span>
            </div>
            <p className="mt-2 text-[22px] font-bold leading-none text-[#0F2D4A] dark:text-foreground">{kpi.value}</p>
            {kpi.change ? (
              <p className="mt-1.5 flex items-center gap-1 text-[12px] text-ink-muted">
                <span
                  className={cn(
                    "inline-flex items-center gap-0.5 font-semibold",
                    kpi.change.direction === "up" ? "text-[#1E9E56] dark:text-[#A7F3D0]" : "text-[#E5484D] dark:text-[#FFC9D1]",
                  )}
                >
                  {kpi.change.direction === "up" ? (
                    <ArrowUp size={10} />
                  ) : (
                    <ArrowDown size={10} />
                  )}
                  {kpi.change.value}
                </span>
                {kpi.change.label}
              </p>
            ) : (
              <p className="mt-1.5 text-[12px] font-medium text-[#C77A0A] dark:text-[#FCD34D]">{kpi.note}</p>
            )}
          </button>
        );
      })}
    </RevealOnScroll>
  );
}
