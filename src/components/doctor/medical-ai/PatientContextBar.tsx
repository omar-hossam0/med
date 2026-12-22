"use client";

import { UserRound } from "lucide-react";
import { Avatar } from "@/components/patient/ui";
import type { MedicalAIPatient } from "@/lib/medical-ai/types";
import { SelectField } from "@/components/ui/SelectField";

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
            {patient
              ? `${patient.gender} · ${
                  patient.age === null ? "Age not recorded" : `${patient.age} years`
                }`
              : "Select a patient to begin"}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-end gap-2.5">
        <div className="block">
          <span className="block text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted">
            Department
          </span>
          <div className="mt-0.5 w-[180px]">
            <SelectField
              id="medical-ai-department"
              label="Department"
              placeholder="All Departments"
              value={department}
              onChange={onDepartment}
              height={32}
              radiusClassName="rounded-lg"
              triggerClassName="text-[12.5px] font-medium"
              options={[
                { value: "all", label: "All Departments" },
                ...departments.map((item) => ({ value: item, label: item })),
              ]}
            />
          </div>
        </div>

        <div className="block">
          <span className="block text-[9.5px] font-semibold uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted">
            Condition
          </span>
          <div className="mt-0.5 w-[180px]">
            <SelectField
              id="medical-ai-condition"
              label="Condition"
              placeholder="All Conditions"
              value={condition}
              onChange={onCondition}
              height={32}
              radiusClassName="rounded-lg"
              triggerClassName="text-[12.5px] font-medium"
              options={[
                { value: "all", label: "All Conditions" },
                ...conditions.map((item) => ({ value: item, label: item })),
              ]}
            />
          </div>
        </div>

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
