"use client";

import { useMemo, useState } from "react";
import { Loader2, RefreshCw, Search, UserRound, X } from "lucide-react";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import { SelectField } from "@/components/ui/SelectField";
import { Avatar } from "@/components/patient/ui";
import type { MedicalAIPatient } from "@/lib/medical-ai/types";

/**
 * Patient picker for the Medical AI workspace.
 *
 * The list is the doctor's own directory (`GET /api/doctor/patients`), which is
 * already scoped to patients this doctor has seen. Selecting a row is a UI
 * action only — the backend re-checks care access on every question, so a stale
 * or tampered list cannot widen access.
 */
export function PatientSelectionDialog({
  open,
  onClose,
  onSelect,
  currentPatientId,
  patients,
  loading,
  error,
  onRetry,
  departments,
  conditions,
}: {
  open: boolean;
  onClose: () => void;
  onSelect: (patient: MedicalAIPatient) => void;
  currentPatientId: string | null;
  patients: MedicalAIPatient[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  departments: string[];
  conditions: string[];
}) {
  const [search, setSearch] = useState("");
  const [department, setDepartment] = useState("all");
  const [condition, setCondition] = useState("all");

  const results = useMemo(
    () =>
      patients.filter((patient) => {
        if (department !== "all" && patient.department !== department) return false;
        if (condition !== "all" && patient.condition !== condition) return false;
        if (search.trim() && !patient.name.toLowerCase().includes(search.trim().toLowerCase())) return false;
        return true;
      }),
    [patients, department, condition, search],
  );

  const reset = () => {
    setSearch("");
    setDepartment("all");
    setCondition("all");
  };

  return (
    <DoctorOverlay
      open={open}
      onClose={onClose}
      title="Select Patient"
      description="Choose the patient whose records the assistant may use."
      variant="dialog"
      size="xl"
    >
      <div className="space-y-3">
        <label className="relative block">
          <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#5B6B7C] dark:text-foreground-muted" aria-hidden />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search patients by name..."
            aria-label="Search patients by name"
            className="h-10 w-full rounded-xl border border-[#E1EBEA] bg-white pl-9 pr-3 text-[13px] text-[#0F2D4A] placeholder:text-[#94A3B8] outline-none transition focus:border-[#087F78] focus:ring-2 focus:ring-[#0A9189]/15 dark:border-border dark:bg-input-background dark:text-foreground dark:placeholder:text-input-placeholder"
          />
        </label>

        <div className="grid gap-2 sm:grid-cols-2">
          <div className="block">
            <span className="block text-[11px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary">Department</span>
            <div className="mt-1">
              <SelectField
                id="patient-dialog-department"
                label="Department"
                placeholder="All Departments"
                value={department}
                onChange={setDepartment}
                height={36}
                radiusClassName="rounded-lg"
                triggerClassName="text-[12.5px]"
                options={[
                  { value: "all", label: "All Departments" },
                  ...departments.map((item) => ({ value: item, label: item })),
                ]}
              />
            </div>
          </div>
          <div className="block">
            <span className="block text-[11px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary">Recorded condition</span>
            <div className="mt-1">
              <SelectField
                id="patient-dialog-condition"
                label="Recorded condition"
                placeholder="All Conditions"
                value={condition}
                onChange={setCondition}
                height={36}
                radiusClassName="rounded-lg"
                triggerClassName="text-[12.5px]"
                options={[
                  { value: "all", label: "All Conditions" },
                  ...conditions.map((item) => ({ value: item, label: item })),
                ]}
              />
            </div>
          </div>
        </div>

        {(search || department !== "all" || condition !== "all") && (
          <button type="button" onClick={reset} className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[#087F78] dark:text-primary-dark">
            <X size={12} aria-hidden /> Reset search and filters
          </button>
        )}

        {loading ? (
          <div className="grid place-items-center rounded-xl border border-dashed border-border px-4 py-10 text-[12px] text-[#5B6B7C] dark:text-foreground-muted">
            <Loader2 size={18} className="mb-2 animate-spin" aria-hidden />
            Loading your patients…
          </div>
        ) : error ? (
          <div className="rounded-xl border border-[#F3C9CE] bg-[#FFF5F6] px-4 py-6 text-center dark:border-[#E5484D]/50 dark:bg-[#E5484D]/15">
            <p className="text-[12px] text-[#A3282F] dark:text-[#FFC9D1]">{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-full border border-[#D92B33]/40 px-3 text-[11.5px] font-semibold text-[#A3282F] dark:text-[#FFC9D1]"
            >
              <RefreshCw size={12} aria-hidden /> Retry
            </button>
          </div>
        ) : (
          <ul className="max-h-[46vh] space-y-1.5 overflow-y-auto pr-1">
            {results.length === 0 ? (
              <li className="rounded-xl border border-dashed border-border px-4 py-8 text-center text-[12px] text-[#5B6B7C] dark:text-foreground-muted">
                {patients.length === 0
                  ? "No patients are assigned to you yet."
                  : "No patients match the current search and filters."}
              </li>
            ) : (
              results.map((patient) => {
                const active = patient.id === currentPatientId;
                return (
                  <li
                    key={patient.id}
                    className={
                      active
                        ? "flex flex-wrap items-center gap-3 rounded-xl border border-[#087F78]/40 bg-[#F1FBF9] px-3 py-2.5 dark:border-primary/50 dark:bg-primary/15"
                        : "flex flex-wrap items-center gap-3 rounded-xl border border-[#EDF3F3] bg-white px-3 py-2.5 dark:border-border dark:bg-surface"
                    }
                  >
                    <Avatar name={patient.name} size={34} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">{patient.name}</p>
                      <p className="mt-0.5 text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">
                        {patient.gender} · {patient.age === null ? "age not recorded" : `${patient.age} years`} · {patient.department}
                        {patient.condition ? ` · ${patient.condition}` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelect(patient)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#087F78] px-3 text-[11.5px] font-semibold text-white transition hover:bg-[#00645F] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
                    >
                      <UserRound size={12} aria-hidden />
                      {active ? "Selected" : "Select Patient"}
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        )}
      </div>
    </DoctorOverlay>
  );
}
