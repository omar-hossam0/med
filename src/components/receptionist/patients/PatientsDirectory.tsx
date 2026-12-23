"use client";

import { useWorkspaceValue } from "@/lib/receptionist/workspace-context";
import { useRouter } from "next/navigation";
import { Eye, Plus, Search, SlidersHorizontal, X } from "lucide-react";
import { SelectField } from "@/components/ui/SelectField";
import { cn } from "@/lib/cn";
import { useDebouncedValue, usePatients } from "@/lib/receptionist/hooks";
import {
  GENDERS,
  PATIENT_STATUSES,
  calculateAge,
  formatDate,
  type Gender,
  type PatientStatus,
} from "@/lib/receptionist/types";
import { ActionsMenu, CARD, EmptyState, PatientAvatar, PatientStatusBadge, PrimaryBtn } from "./ui";

const COLUMN_WIDTHS = {
  id: "w-[15%]",
  name: "w-[25%]",
  phone: "w-[20%]",
  dob: "w-[16%]",
  status: "w-[13%]",
  actions: "w-[11%]",
};

/** UI label → the value `GET /api/staff/patients` validates against. */
const GENDER_TO_API: Record<Gender, string> = {
  Female: "female",
  Male: "male",
  "Non-binary": "non_binary",
  "Prefer not to say": "prefer_not_to_say",
};

const STATUS_TO_API: Record<PatientStatus, string> = {
  Active: "active",
  "Pending Activation": "pending_activation",
  Inactive: "disabled",
};

const PAGE_SIZE = 25;

export function PatientsDirectory({ onRegister, initialQuery = "", initialStatus }: { onRegister: () => void; initialQuery?: string; initialStatus?: string }) {
  const router = useRouter();
  const explicit = Boolean(initialQuery || initialStatus);
  const [query, setQuery] = useWorkspaceValue("patient-query", initialQuery, explicit);
  const [category, setCategory] = useWorkspaceValue<"all" | "active" | "inactive">("patient-category", "all", explicit);
  const [gender, setGender] = useWorkspaceValue("patient-gender", "", explicit);
  const [status, setStatus] = useWorkspaceValue("patient-status", Object.keys(STATUS_TO_API).find((label) => STATUS_TO_API[label as PatientStatus] === initialStatus) ?? "", explicit);
  const [offset, setOffset] = useWorkspaceValue("patient-offset", 0, explicit);

  const debouncedQuery = useDebouncedValue(query, 300);

  // Filtering and paging happen in SQL on the server; the client only sends
  // the criteria. `counts` come from the same predicates as the rows, so a tab
  // badge can never disagree with the list it labels.
  const { data, status: loadStatus, error, reload } = usePatients({
    q: debouncedQuery.trim() || undefined,
    category,
    gender: gender ? GENDER_TO_API[gender as Gender] : undefined,
    status: status ? STATUS_TO_API[status as PatientStatus] : undefined,
    limit: PAGE_SIZE,
    offset,
  });

  const patients = data?.patients ?? [];
  const counts = data?.counts ?? { all: 0, active: 0, inactive: 0 };
  const total = data?.total ?? 0;
  const hasMore = data?.hasMore ?? false;
  const loading = loadStatus === "loading";

  const hasFilters = category !== "all" || Boolean(gender) || Boolean(status);

  const resetFilters = () => {
    setQuery("");
    setCategory("all");
    setGender("");
    setStatus("");
    setOffset(0);
  };

  const setCategoryFilter = (value: string) => {
    setCategory(value as "all" | "active" | "inactive");
    setOffset(0);
  };

  const setGenderFilter = (value: string) => {
    setGender(value);
    setOffset(0);
  };

  const setStatusFilter = (value: string) => {
    setStatus(value);
    setOffset(0);
  };

  const openPatient = (id: string) => router.push(`/receptionist/patients/${id}`);

  return (
    <div className="mx-auto w-full max-w-[1440px]">
      <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h1 className="text-[19px] font-bold text-[#0F2D4A] dark:text-foreground sm:text-[21px]">Patients</h1>
          <p className="mt-0.5 text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">
            Manage patient information.
          </p>
        </div>
        <PrimaryBtn onClick={onRegister}>
          <Plus size={14} aria-hidden />
          Register Patient
        </PrimaryBtn>
      </header>

      {loadStatus === "error" ? (
        <div
          role="alert"
          className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F3C9CF] bg-[#FDECEF] px-3.5 py-2.5 dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15"
        >
          <p className="text-[12.5px] text-[#9B2C3A] dark:text-[#FFC9D1]">
            {error ?? "The patient directory could not be loaded."}
          </p>
          <button
            type="button"
            onClick={() => void reload()}
            className="h-8 rounded-lg border border-[#E5A7B0] px-3 text-[12px] font-semibold text-[#9B2C3A] transition hover:bg-white/60 dark:hover:bg-white/10 dark:border-[#E5484D]/50 dark:text-[#FFC9D1]"
          >
            Retry
          </button>
        </div>
      ) : null}

      <div className={cn(CARD, "mb-3 flex flex-wrap items-center gap-2 p-2.5")}>
        <div className="relative min-w-[180px] flex-1">
          <Search
            size={14}
            aria-hidden
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#8A99A8]"
          />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOffset(0);
            }}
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
            onChange={setCategoryFilter}
            options={[
              { value: "all", label: `All Patients (${counts.all})` },
              { value: "active", label: `Active (${counts.active})` },
              { value: "inactive", label: `Inactive (${counts.inactive})` },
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
            onChange={setGenderFilter}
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
            onChange={setStatusFilter}
            options={[
              { value: "", label: "All Statuses" },
              ...PATIENT_STATUSES.map((s) => ({ value: s, label: s })),
            ]}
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
              {loading && patients.length === 0
                ? Array.from({ length: 5 }).map((_, index) => (
                    <tr key={index} className="border-b border-[#F1F6F5] last:border-0 dark:border-border">
                      <td colSpan={6} className="px-4 py-3">
                        <span className="block h-5 animate-pulse rounded bg-[#F6FBFA] dark:bg-surface-muted" />
                      </td>
                    </tr>
                  ))
                : patients.map((patient) => {
                    const age = calculateAge(patient.dateOfBirth);
                    return (
                      <tr
                        key={patient.id}
                        className="border-b border-[#F1F6F5] text-[11.5px] last:border-0 hover:bg-[#FAFEFD] dark:border-border dark:hover:bg-surface-hover"
                      >
                        <td className="px-4 py-3 font-medium text-[#0F2D4A] dark:text-foreground">
                          {patient.patientId}
                        </td>
                        <td className="px-4 py-3">
                          <span className="flex items-center gap-2">
                            <PatientAvatar name={patient.name} tone={patient.avatarTone} size={32} />
                            <span className="truncate font-medium text-[#0F2D4A] dark:text-foreground">
                              {patient.name}
                            </span>
                          </span>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">
                          {patient.phone || "—"}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">
                          {patient.dateOfBirth ? formatDate(patient.dateOfBirth) : "—"}
                          {age !== null && (
                            <span className="ml-1 text-[10px] text-[#8A99A8] dark:text-foreground-muted">
                              ({age} yrs)
                            </span>
                          )}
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
                                {
                                  label: "View Appointment History",
                                  onClick: () => router.push(`/receptionist/patients/${patient.id}?tab=appointments`),
                                },
                                {
                                  label: "Book Appointment",
                                  onClick: () => router.push(`/receptionist/appointments?patient=${patient.id}`),
                                },
                              ]}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
            </tbody>
          </table>
        </div>

        {!loading && patients.length === 0 && (
          <EmptyState
            title="No patients found"
            body={
              hasFilters || query
                ? "Try adjusting your search or filters."
                : "Patients registered at the front desk will appear here."
            }
          />
        )}

        {total > PAGE_SIZE && (
          <footer className="flex items-center justify-between gap-2 border-t border-[#EDF3F3] px-4 py-3 text-[11.5px] text-[#5B6B7C] dark:border-border dark:text-foreground-secondary">
            <span>
              Showing {offset + 1}–{Math.min(offset + patients.length, total)} of {total}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={offset === 0 || loading}
                onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
                className="h-8 rounded-lg border border-[#DDE9E6] px-3 font-medium transition hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45 dark:border-border"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={!hasMore || loading}
                onClick={() => setOffset(offset + PAGE_SIZE)}
                className="h-8 rounded-lg border border-[#DDE9E6] px-3 font-medium transition hover:bg-surface-hover disabled:cursor-not-allowed disabled:opacity-45 dark:border-border"
              >
                Next
              </button>
            </div>
          </footer>
        )}
      </section>
    </div>
  );
}
