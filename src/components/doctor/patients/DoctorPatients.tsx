"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useAuth } from "@/lib/auth-context";
import { useDoctorWorkspace } from "@/components/doctor/DoctorWorkspace";
import { DoctorCard } from "@/components/doctor/overview/OverviewSections";
import { PatientQuickProfile } from "@/components/doctor/overview/PatientQuickProfile";
import { RevealOnScroll } from "@/components/motion/RevealOnScroll";
import {
  EMPTY_PATIENT_FILTERS,
  matchesFilters,
  matchesSearch,
  type ConditionGroup,
  type PatientFilters,
} from "@/lib/mock/doctorPatients";
import type { PatientRecord } from "@/lib/mock/doctorPatients";
import { doctorApi, messageFor } from "@/lib/api/doctor";
import { toPatientRecord } from "@/lib/doctor/adapters";
import { PatientSummaryCards } from "./PatientSummaryCards";
import { PatientFilterChips, PatientFilterPanel, PatientsToolbar } from "./PatientFilters";
import { PatientsEmptyState, PatientsTable } from "./PatientsTable";
import { StartConsultationDialog } from "./StartConsultationDialog";

/**
 * In-memory list context for this doctor session, so opening a patient chart
 * and returning restores the previous search and filters. It is not written to
 * URLs or browser storage and is scoped to the signed-in user.
 */
type PatientsListMemory = {
  userId: string;
  search: string;
  filters: PatientFilters;
};

let patientsListMemory: PatientsListMemory | null = null;

export function DoctorPatients() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const { startConsultation, appointments } = useDoctorWorkspace();

  const initialQuery = searchParams.get("q");
  const remembered =
    initialQuery === null && patientsListMemory?.userId === userId
      ? patientsListMemory
      : null;

  const [search, setSearch] = useState(() =>
    initialQuery !== null ? initialQuery : remembered?.search ?? "",
  );
  const [filters, setFilters] = useState<PatientFilters>(() =>
    remembered
      ? { ...remembered.filters, conditions: [...remembered.filters.conditions] }
      : EMPTY_PATIENT_FILTERS,
  );

  useEffect(() => {
    if (!userId) return;
    patientsListMemory = {
      userId,
      search,
      filters: { ...filters, conditions: [...filters.conditions] },
    };
  }, [userId, search, filters]);
  const [panelOpen, setPanelOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [quickProfileId, setQuickProfileId] = useState<string | null>(null);
  const [consultId, setConsultId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const [records, setRecords] = useState<PatientRecord[]>([]);
  const [stats, setStats] = useState({ total: 0, seenThisWeek: 0, followUps: 0, newPatients: 0 });
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoadStatus("loading");
    (async () => {
      try {
        const payload = await doctorApi.listPatients({ limit: 200 });
        if (cancelled) return;
        setRecords(payload.patients.map(toPatientRecord));
        setStats(payload.stats);
        setLoadError(null);
        setLoadStatus("ready");
      } catch (err) {
        if (cancelled) return;
        setRecords([]);
        setLoadError(messageFor(err, "Your patient list could not be loaded."));
        setLoadStatus("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const visible = useMemo(
    () =>
      records
        .filter((record) => matchesSearch(record, search) && matchesFilters(record, filters))
        .sort((a, b) => (b.lastVisit ?? "").localeCompare(a.lastVisit ?? "")),
    [records, search, filters],
  );

  const consultRecord = consultId
    ? records.find((record) => record.patient.id === consultId) ?? null
    : null;
  const consultAppointment =
    appointments.find(
      (item) => item.patientId === consultId && (item.status === "Waiting" || item.status === "Arrived"),
    ) ?? null;

  const resetAll = () => {
    setSearch("");
    setFilters(EMPTY_PATIENT_FILTERS);
  };

  const openFull = (id: string, tab?: string) =>
    router.push(tab ? `/doctor/patients/${id}?tab=${tab}` : `/doctor/patients/${id}`);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[21px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[23px]">
            Patients
          </h1>
          <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            Search, find, and manage your patients, view their clinical information, and start
            consultations.
          </p>
        </div>
      </div>

      <RevealOnScroll y={12}>
        <div className="relative">
          <PatientsToolbar
            search={search}
            onSearch={setSearch}
            filters={filters}
            panelOpen={panelOpen}
            onTogglePanel={() => setPanelOpen((current) => !current)}
            onAddPatient={() =>
              setToast("Patient registration is handled by the reception desk, not the doctor portal.")
            }
          />
          <PatientFilterPanel
            open={panelOpen}
            filters={filters}
            onApply={setFilters}
            onClearAll={() => setFilters(EMPTY_PATIENT_FILTERS)}
            onClose={() => setPanelOpen(false)}
          />
        </div>
      </RevealOnScroll>

      <PatientFilterChips
        filters={filters}
        onRemoveCondition={(value: ConditionGroup) =>
          setFilters((current) => ({
            ...current,
            conditions: current.conditions.filter((item) => item !== value),
          }))
        }
        onRemoveAge={() =>
          setFilters((current) => ({ ...current, ageMin: 18, ageMax: 80 }))
        }
        onRemoveGender={() => setFilters((current) => ({ ...current, gender: "All" }))}
        onClearAll={() => setFilters(EMPTY_PATIENT_FILTERS)}
      />

      <RevealOnScroll y={14}>
        <PatientSummaryCards stats={stats} />
      </RevealOnScroll>

      <RevealOnScroll y={16}>
        <DoctorCard className="overflow-visible">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 pb-2 pt-3">
            <p className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
              {visible.length} {visible.length === 1 ? "patient" : "patients"}
              {search || patientFilterActive(filters) ? " matching" : " under your care"}
            </p>
            {selected.length > 0 ? (
              <p className="text-[12px] text-[#8A9AAA] dark:text-foreground-muted">
                {selected.length} selected · selection is local to this view, no bulk actions
              </p>
            ) : null}
          </div>

          {loadStatus === "error" ? (
            <div
              role="alert"
              className="mx-3.5 mb-3 rounded-xl border border-[#F3C9CF] bg-[#FDECEF] px-4 py-5 text-center dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15"
            >
              <p className="text-[12.5px] font-semibold text-[#9B2C3A] dark:text-[#FFC9D1]">
                Your patient list could not be loaded
              </p>
              <p className="mx-auto mt-1 max-w-[360px] text-[12px] leading-relaxed text-[#9B2C3A] dark:text-[#FFC9D1]">
                {loadError ?? "The server did not return your patients."}
              </p>
              <button
                type="button"
                onClick={() => setReloadToken((value) => value + 1)}
                className="mt-3 h-8 rounded-full bg-[#0A9189] px-3.5 text-[12px] font-semibold text-white dark:bg-primary dark:text-primary-foreground"
              >
                Retry
              </button>
            </div>
          ) : loadStatus === "loading" ? (
            <div className="space-y-2 px-3.5 pb-4 pt-1" aria-label="Loading your patients">
              {[0, 1, 2].map((key) => (
                <div key={key} className="h-[52px] animate-pulse rounded-xl bg-[#F4FAF9] dark:bg-surface-muted" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            records.length === 0 ? (
              <div className="grid place-items-center px-4 py-10 text-center">
                <p className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                  No patients are shared with you yet
                </p>
                <p className="mt-1 max-w-[380px] text-[12px] leading-relaxed text-[#7A8CA0] dark:text-foreground-muted">
                  A patient appears here after an appointment or consultation with you, or when
                  reception checks them in for your clinic. You only ever see patients you are
                  authorized to treat.
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  <Link
                    href="/doctor/appointments"
                    className="inline-flex h-8 items-center rounded-full bg-[#0A9189] px-3.5 text-[12px] font-semibold text-white dark:bg-primary dark:text-primary-foreground"
                  >
                    View your appointments
                  </Link>
                  <Link
                    href="/doctor/waiting-queue"
                    className="inline-flex h-8 items-center rounded-full border border-[#E6EFEE] px-3.5 text-[12px] font-semibold text-[#0F2D4A] dark:border-border dark:text-foreground"
                  >
                    Open the waiting queue
                  </Link>
                </div>
              </div>
            ) : (
              <PatientsEmptyState
                onReset={resetAll}
                message="No patient matches the current search and filters. Try a different name, patient ID, or widen the age range."
              />
            )
          ) : (
            <PatientsTable
              records={visible}
              selected={selected}
              onToggle={(id) =>
                setSelected((current) =>
                  current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
                )
              }
              onToggleAll={() =>
                setSelected((current) =>
                  current.length === visible.length ? [] : visible.map((record) => record.patient.id),
                )
              }
              onOpen={(id) => setQuickProfileId(id)}
              onOpenFull={(id) => openFull(id)}
              onReviewLabs={(id) => openFull(id, "labs")}
              menuId={menuId}
              onMenuChange={setMenuId}
            />
          )}
        </DoctorCard>
      </RevealOnScroll>

      <p className="text-[11.5px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
        Patients with a non-cancelled appointment or consultation with you. Clinical detail opens
        from the patient record.
      </p>

      <PatientQuickProfile
        patientId={quickProfileId}
        onClose={() => setQuickProfileId(null)}
        onStartConsultation={(id) => {
          setQuickProfileId(null);
          setConsultId(id);
        }}
        onOpenFullProfile={() => {
          if (quickProfileId) openFull(quickProfileId);
        }}
        onReviewLabs={() => {
          if (quickProfileId) openFull(quickProfileId, "labs");
        }}
      />

      <StartConsultationDialog
        open={Boolean(consultRecord)}
        patientName={consultRecord?.patient.name ?? "Patient"}
        patientReference={consultRecord?.patient.mrn ?? ""}
        appointment={consultAppointment}
        onClose={() => setConsultId(null)}
        onOpenSchedule={() => {
          setConsultId(null);
          router.push("/doctor/appointments");
        }}
        onConfirm={(appointmentId) => {
          void startConsultation(appointmentId);
          setConsultId(null);
          router.push(`/doctor/consultation/${appointmentId}`);
        }}
      />

      {toast ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 left-1/2 z-[90] w-[calc(100%-32px)] max-w-[420px] -translate-x-1/2 rounded-xl bg-navy px-4 py-2.5 text-center text-[12.5px] font-medium text-white dark:border dark:border-border-strong dark:text-foreground shadow-pop"
        >
          {toast}
        </div>
      ) : null}
    </div>
  );
}

function patientFilterActive(filters: PatientFilters): boolean {
  return (
    filters.conditions.length > 0 ||
    filters.gender !== "All" ||
    filters.ageMin !== EMPTY_PATIENT_FILTERS.ageMin ||
    filters.ageMax !== EMPTY_PATIENT_FILTERS.ageMax
  );
}
