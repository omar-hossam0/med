"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { SelectField } from "@/components/ui/SelectField";
import { cn } from "@/lib/cn";
import {
  GENDERS,
  PATIENT_STATUSES,
  RECEPTIONIST_PATIENTS,
  calculateAge,
  formatDate,
  patientById,
  type Gender,
  type PatientStatus,
  type ReceptionistPatient,
} from "@/lib/receptionist/patients-preview-data";
import { ActionsMenu, CARD, EmptyState, PatientAvatar, PatientStatusBadge, PrimaryBtn } from "./ui";

const COLUMN_WIDTHS = {
  id: "w-[15%]",
  name: "w-[25%]",
  phone: "w-[20%]",
  dob: "w-[16%]",
  status: "w-[13%]",
  actions: "w-[11%]",
};

export function PatientsDirectory({
  onRegister,
}: {
  onRegister: () => void;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("all");
  const [gender, setGender] = useState("");
  const [status, setStatus] = useState("");

  const filtered = useMemo(() => {
    let list = [...RECEPTIONIST_PATIENTS];
    if (category === "active") list = list.filter((p) => p.status === "Active");
    if (category === "inactive") list = list.filter((p) => p.status === "Inactive");
    if (gender) list = list.filter((p) => p.gender === gender);
    if (status) list = list.filter((p) => p.status === status);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.phone.replace(/\s/g, "").includes(q.replace(/\s/g, "")) ||
          p.patientId.toLowerCase().includes(q),
      );
    }
    return list;
  }, [query, category, gender, status]);

  const hasFilters = category !== "all" || gender || status;

  const resetFilters = () => {
    setQuery("");
    setCategory("all");
    setGender("");
    setStatus("");
  };

  const openPatient = (id: string) => router.push(`/receptionist/patients/${id}`);

  return (
    <div className="mx-auto w-full max-w-[1440px]">
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-[19px] font-bold text-[#0F2D4A] dark:text-foreground sm:text-[21px]">Patients</h1>
          <p className="mt-0.5 text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">Manage patient information.</p>
        </div>
        <PrimaryBtn onClick={onRegister}>
          <Plus size={14} aria-hidden />
          Register Patient
        </PrimaryBtn>
      </header>

      <div className={cn(CARD, "mb-3 flex flex-wrap items-center gap-2 p-2.5")}>
        <div className="relative min-w-[180px] flex-1">
          <Search size={14} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A99A8]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search patients by name, phone, or ID..."
            aria-label="Search patients by name, phone, or ID"
            className="h-9 w-full rounded-full border border-[#E8EFEF] bg-[#F7FAFA] pl-9 pr-3 text-[12px] outline-none transition placeholder:text-[#9AA9B8] focus:border-primary/40 focus:bg-surface dark:border-input-border dark:bg-input-background dark:text-foreground"
          />
        </div>

        <div className="w-full sm:w-[140px]">
          <SelectField
            id="patient-category"
            label="Category"
            placeholder="All Patients"
            value={category}
            onChange={setCategory}
            options={[
              { value: "all", label: "All Patients" },
              { value: "active", label: "Active" },
              { value: "inactive", label: "Inactive" },
            ]}
            height={36}
            radiusClassName="rounded-xl"
            triggerClassName="text-[12px]"
            icon={SlidersHorizontal}
            iconSize={13}
          />
        </div>

        <div className="w-full sm:w-[140px]">
          <SelectField
            id="patient-gender"
            label="Gender"
            placeholder="All Genders"
            value={gender}
            onChange={setGender}
            options={[{ value: "", label: "All Genders" }, ...GENDERS.map((g) => ({ value: g, label: g }))]}
            height={36}
            radiusClassName="rounded-xl"
            triggerClassName="text-[12px]"
            iconSize={13}
          />
        </div>

        <div className="w-full sm:w-[140px]">
          <SelectField
            id="patient-status"
            label="Status"
            placeholder="All Statuses"
            value={status}
            onChange={setStatus}
            options={[{ value: "", label: "All Statuses" }, ...PATIENT_STATUSES.map((s) => ({ value: s, label: s }))]}
            height={36}
            radiusClassName="rounded-xl"
            triggerClassName="text-[12px]"
            iconSize={13}
          />
        </div>

        {hasFilters && (
          <button
            type="button"
            onClick={resetFilters}
            className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-[11.5px] font-medium text-[#5B6B7C] transition hover:bg-surface-hover dark:text-foreground-secondary"
          >
            <X size={13} />
            Reset
          </button>
        )}
      </div>

      <section className={cn(CARD, "overflow-hidden")}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left">
            <thead>
              <tr className="text-[10px] uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted">
                <th className={cn("whitespace-nowrap rounded-tl-2xl bg-[#F0FBF8] px-4 py-3 font-semibold dark:bg-surface-muted", COLUMN_WIDTHS.id)}>Patient ID</th>
                <th className={cn("whitespace-nowrap bg-[#F0FBF8] px-4 py-3 font-semibold dark:bg-surface-muted", COLUMN_WIDTHS.name)}>Patient Name</th>
                <th className={cn("whitespace-nowrap bg-[#F0FBF8] px-4 py-3 font-semibold dark:bg-surface-muted", COLUMN_WIDTHS.phone)}>Phone</th>
                <th className={cn("whitespace-nowrap bg-[#F0FBF8] px-4 py-3 font-semibold dark:bg-surface-muted", COLUMN_WIDTHS.dob)}>Date of Birth</th>
                <th className={cn("whitespace-nowrap bg-[#F0FBF8] px-4 py-3 font-semibold dark:bg-surface-muted", COLUMN_WIDTHS.status)}>Status</th>
                <th className={cn("whitespace-nowrap rounded-tr-2xl bg-[#F0FBF8] px-4 py-3 font-semibold dark:bg-surface-muted", COLUMN_WIDTHS.actions)}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((patient) => (
                <tr
                  key={patient.id}
                  className="border-b border-[#F1F6F5] text-[11.5px] last:border-0 hover:bg-[#FAFEFD] dark:border-border dark:hover:bg-surface-hover"
                >
                  <td className="px-4 py-3 font-medium text-[#0F2D4A] dark:text-foreground">{patient.patientId}</td>
                  <td className="px-4 py-3">
                    <span className="flex items-center gap-2">
                      <PatientAvatar name={patient.name} tone={patient.avatarTone} size={32} />
                      <span className="truncate font-medium text-[#0F2D4A] dark:text-foreground">{patient.name}</span>
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">{patient.phone}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">
                    {formatDate(patient.dateOfBirth)}
                    <span className="ml-1 text-[10px] text-[#8A99A8] dark:text-foreground-muted">({calculateAge(patient.dateOfBirth)} yrs)</span>
                  </td>
                  <td className="px-4 py-3">
                    <PatientStatusBadge status={patient.status} />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openPatient(patient.id)}
                        aria-label={`View ${patient.name}`}
                        className="grid h-7 w-7 place-items-center rounded-lg text-[#5B6B7C] transition hover:bg-surface-hover dark:text-foreground-secondary"
                      >
                        <Eye size={16} />
                      </button>
                      <ActionsMenu
                        items={[
                          { label: "View Patient Details", onClick: () => openPatient(patient.id) },
                          { label: "View Appointment History", onClick: () => router.push(`/receptionist/patients/${patient.id}?tab=appointments`) },
                          { label: "Book Appointment", onClick: () => router.push(`/receptionist/appointments?patient=${patient.id}`) },
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {filtered.length === 0 && (
          <EmptyState
            title="No patients found"
            body={hasFilters ? "Try adjusting your search or filters." : "Patients registered at the front desk will appear here."}
          />
        )}
      </section>
    </div>
  );
}
