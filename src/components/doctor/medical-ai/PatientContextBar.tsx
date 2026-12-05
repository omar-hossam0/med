"use client";

import { ChevronDown, UserRound } from "lucide-react";
import { Avatar } from "@/components/patient/ui";
import type { MedicalAIPatient } from "@/lib/medical-ai/types";

export function PatientContextBar({
  patient,
  departments,
  conditions,
  department,
  condition,
  onDepartment,
  onCondition,
  onChangePatient,
}: {
  patient: MedicalAIPatient | null;
  departments: string[];
  conditions: string[];
  department: string;
  condition: string;
  onDepartment: (value: string) => void;
  onCondition: (value: string) => void;
  onChangePatient: () => void;
}) {
  return (
    <section className="flex flex-wrap items-center gap-3 rounded-2xl border border-[#E6EFEE] bg-white px-3 py-2 shadow-[0_10px_30px_-26px_rgba(15,45,74,0.35)] dark:border-border dark:bg-surface">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#E7FBF8] dark:bg-primary/20 text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
          {patient ? <Avatar name={patient.name} size={32} /> : <UserRound size={17} aria-hidden />}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[13.5px] font-bold text-[#0F2D4A] dark:text-foreground">
            {patient ? patient.name : "No patient selected"}
          </p>
          <p className="mt-0.5 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
            {patient ? `${patient.gender} · ${patient.age} years` : "Select a patient to begin"}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2.5">
        <label className="block">
          <span className="block text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted">
            Department
          </span>
          <span className="relative mt-0.5 block">
            <select
              value={department}
              onChange={(event) => onDepartment(event.target.value)}
              className="h-8 min-w-[145px] appearance-none rounded-lg border border-[#E1EBEA] bg-white pl-3 pr-8 text-[12.5px] font-medium text-[#0F2D4A] outline-none transition focus:border-[#087F78] focus:ring-2 focus:ring-[#0A9189]/15 dark:border-border dark:bg-input-background dark:text-foreground"
            >
              <option value="all">All Departments</option>
              {departments.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            <ChevronDown size={13} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5B6B7C] dark:text-foreground-muted" aria-hidden />
          </span>
        </label>

        <label className="block">
          <span className="block text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted">
            Condition
          </span>
          <span className="relative mt-0.5 block">
            <select
              value={condition}
              onChange={(event) => onCondition(event.target.value)}
              className="h-8 min-w-[145px] appearance-none rounded-lg border border-[#E1EBEA] bg-white pl-3 pr-8 text-[12.5px] font-medium text-[#0F2D4A] outline-none transition focus:border-[#087F78] focus:ring-2 focus:ring-[#0A9189]/15 dark:border-border dark:bg-input-background dark:text-foreground"
            >
              <option value="all">All Conditions</option>
              {conditions.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
            <ChevronDown size={13} className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[#5B6B7C] dark:text-foreground-muted" aria-hidden />
          </span>
        </label>

        <button
          type="button"
          onClick={onChangePatient}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#087F78]/25 bg-[#E7FBF8] px-3.5 text-[12px] font-semibold text-[#087F78] transition hover:border-[#087F78]/50 hover:bg-[#DDF7F2] dark:border-primary/40 dark:bg-primary/15 dark:text-[#F4F8F5] dark:hover:bg-primary/25"
        >
          <UserRound size={13} aria-hidden />
          Change Patient
        </button>
      </div>
    </section>
  );
}
