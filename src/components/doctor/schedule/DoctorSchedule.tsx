"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, ChevronLeft, ChevronRight, SearchX } from "lucide-react";
import { useAuth } from "@/lib/auth-context";
import { useDoctorWorkspace } from "@/components/doctor/DoctorWorkspace";
import { useConsultationWorkflow } from "@/components/doctor/consultation/ConsultationWorkflowProvider";
import { DoctorCard } from "@/components/doctor/overview/OverviewSections";
import { PatientQuickProfile } from "@/components/doctor/overview/PatientQuickProfile";
import type { PortalPatient } from "@/lib/mock/doctorPortal";
import { canStartVisit } from "@/lib/doctor/appointments";
import {
  STATUS_OPTIONS,
  VISIT_TYPE_OPTIONS,
  addDays,
  formatLongDate,
  formatShortDate,
  type ScheduleAppointment,
} from "@/lib/mock/doctorSchedule";
import { doctorApi, messageFor } from "@/lib/api/doctor";
import { localDateOf, toScheduleAppointment } from "@/lib/doctor/adapters";
import { ScheduleCalendar } from "./ScheduleCalendar";
import { ScheduleTable } from "./ScheduleTable";
import {
  ActiveFilterChips,
  EMPTY_FILTERS,
  FilterPanel,
  ScheduleToolbar,
  type ScheduleFilters,
} from "./ScheduleFilters";
import { AppointmentDetailsDialog } from "./AppointmentDetailsDialog";
import { cn } from "@/lib/cn";
import { SCHEDULE_TABS, scheduleUrl, resolveTab, type ScheduleTab } from "@/lib/doctor/navigation";
import { getDoctorFollowUps } from "@/lib/consultation/selectors";
import { FollowUpsTab } from "./FollowUpsTab";

type TabKey = ScheduleTab;

const TAB_LABELS: Record<TabKey, string> = {
  day: "Today",
  upcoming: "Upcoming",
  "in-progress": "In Progress",
  completed: "Completed",
  cancelled: "Cancelled",
  "follow-ups": "Follow-ups",
};

/** Ids the Consultation Workspace knows about (today's clinic list). */

/**
 * In-memory schedule context for this doctor session (search, filters, chosen
 * date). The tab already lives in the URL; this keeps the rest when the doctor
 * opens a patient and returns. Scoped to the signed-in user, never persisted.
 */
type ScheduleMemory = {
  userId: string;
  search: string;
  filters: ScheduleFilters;
  calendarDate: string | null;
};

let scheduleMemory: ScheduleMemory | null = null;

export function DoctorSchedule() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { user } = useAuth();
  const userId = user?.id ?? "";
  const { startConsultation, doctor } = useDoctorWorkspace();
  const { entries } = useConsultationWorkflow();
  const followUps = getDoctorFollowUps(entries());

  const timeZone = doctor?.timezone || "Africa/Cairo";
  const today = localDateOf(new Date().toISOString(), timeZone);
  const remembered = scheduleMemory?.userId === userId ? scheduleMemory : null;
  const [appointments, setAppointments] = useState<ScheduleAppointment[]>([]);
  const [patientsById, setPatientsById] = useState<Record<string, PortalPatient>>({});
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [calendarDate, setCalendarDate] = useState<string | null>(
    remembered?.calendarDate ?? null,
  );
  const selectedDate = calendarDate ?? today;
  const [tab, setTab] = useState<TabKey>(() =>
    resolveTab(searchParams.get("tab"), SCHEDULE_TABS, "day"),
  );
  const changeTab = (next: TabKey) => {
    setTab(next);
    if (next !== tab) router.replace(scheduleUrl(next), { scroll: false });
  };
  const showDay = (date: string) => {
    setCalendarDate(date === today ? null : date);
    changeTab("day");
  };
  const [search, setSearch] = useState(() => remembered?.search ?? "");
  const [filters, setFilters] = useState<ScheduleFilters>(() =>
    remembered
      ? {
          visitTypes: [...remembered.filters.visitTypes],
          statuses: [...remembered.filters.statuses],
        }
      : EMPTY_FILTERS,
  );

  useEffect(() => {
    if (!userId) return;
    scheduleMemory = {
      userId,
      search,
      filters: {
        visitTypes: [...filters.visitTypes],
        statuses: [...filters.statuses],
      },
      calendarDate,
    };
  }, [userId, search, filters, calendarDate]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const reload = useCallback(() => setReloadToken((value) => value + 1), []);

  useEffect(() => {
    let cancelled = false;
    setLoadStatus("loading");
    (async () => {
      try {
        const payload = await doctorApi.listAppointments({ limit: 200 });
        if (cancelled) return;
        setAppointments(payload.appointments.map((row) => toScheduleAppointment(row, timeZone)));
        const map: Record<string, PortalPatient> = {};
        for (const row of payload.appointments) {
          if (!row.patientId) continue;
          map[row.patientId] = {
            id: row.patientId,
            mrn: row.patientReference ?? "",
            name: row.patientName ?? "Patient",
            age: null,
            gender: "Not recorded",
            email: "",
            phone: "",
            allergies: [],
            conditions: [],
            medications: [],
            previousVisits: [],
            recentLabs: [],
          };
        }
        setPatientsById(map);
        setLoadError(null);
        setLoadStatus("ready");
      } catch (err) {
        if (cancelled) return;
        setLoadError(messageFor(err, "Your schedule could not be loaded."));
        setLoadStatus("error");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [timeZone, reloadToken]);

  const patientOf = useCallback((id: string) => patientsById[id] ?? null, [patientsById]);

  /* ---------------------------------------------------------------- */
  /* Derived data                                                      */
  /* ---------------------------------------------------------------- */

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();

    return appointments.filter((appointment) => {
      if (filters.visitTypes.length > 0 && !filters.visitTypes.includes(appointment.visitType)) {
        return false;
      }
      if (filters.statuses.length > 0 && !filters.statuses.includes(appointment.status)) {
        return false;
      }
      if (!query) return true;

      const patient = patientOf(appointment.patientId);
      return [patient?.name, patient?.mrn, appointment.visitType, appointment.reason]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query));
    });
  }, [appointments, filters, search, patientOf]);

  const counts = useMemo(() => {
    const day = filtered.filter((appointment) => appointment.date === selectedDate).length;
    const upcoming = filtered.filter(
      (appointment) =>
        appointment.date > today &&
        appointment.status !== "Completed" &&
        appointment.status !== "Cancelled",
    ).length;
    const inProgress = filtered.filter((appointment) => appointment.status === "In Progress").length;
    const completed = filtered.filter((appointment) => appointment.status === "Completed").length;
    const cancelled = filtered.filter((appointment) => appointment.status === "Cancelled").length;
    return { day, upcoming, "in-progress": inProgress, completed, cancelled, "follow-ups": followUps.length } as Record<
      TabKey,
      number
    >;
  }, [filtered, selectedDate, today, followUps.length]);

  const visible = useMemo(() => {
    const rows = filtered.filter((appointment) => {
      if (tab === "follow-ups") return false;
      if (tab === "day") return appointment.date === selectedDate;
      if (tab === "upcoming") {
        return (
          appointment.date > today &&
          appointment.status !== "Completed" &&
          appointment.status !== "Cancelled"
        );
      }
      if (tab === "in-progress") return appointment.status === "In Progress";
      if (tab === "completed") return appointment.status === "Completed";
      return appointment.status === "Cancelled";
    });

    return rows.sort((a, b) =>
      a.date === b.date ? a.time.localeCompare(b.time) : a.date.localeCompare(b.date),
    );
  }, [filtered, tab, selectedDate, today]);

  const details = appointments.find((appointment) => appointment.id === detailsId) ?? null;

  const hasActiveFilters = filters.visitTypes.length > 0 || filters.statuses.length > 0 || Boolean(search);

  /* ---------------------------------------------------------------- */
  /* Actions                                                           */
  /* ---------------------------------------------------------------- */

  const clearAll = () => {
    setFilters(EMPTY_FILTERS);
    setSearch("");
    setCalendarDate(null);
  };

  return (
    <div className="space-y-3">
      {/* Page header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[25px]">
            Appointments
          </h1>
          <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            {loadStatus === "loading"
              ? "Loading appointments from the database…"
              : loadStatus === "error"
                ? "Your schedule could not be loaded."
                : "Your clinic schedule, patient context and the clinical action for each visit."}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="inline-flex h-9 items-center gap-2 rounded-full border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface px-3 text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
            <CalendarDays size={14} aria-hidden className="text-[#0A9189] dark:text-[#F4F8F5]" />
            {formatLongDate(selectedDate)}
          </span>
          <div className="flex items-center gap-0.5 rounded-full border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-0.5">
            <button
              type="button"
              onClick={() => showDay(addDays(selectedDate, -1))}
              aria-label="Previous day"
              className="grid h-8 w-8 place-items-center rounded-full text-[#7A8CA0] dark:text-foreground-muted transition hover:bg-[#F1F7F6] dark:hover:bg-surface-hover dark:bg-surface-muted hover:text-[#0F2D4A] dark:hover:text-foreground dark:text-foreground"
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              onClick={() => showDay(addDays(selectedDate, 1))}
              aria-label="Next day"
              className="grid h-8 w-8 place-items-center rounded-full text-[#7A8CA0] dark:text-foreground-muted transition hover:bg-[#F1F7F6] dark:hover:bg-surface-hover dark:bg-surface-muted hover:text-[#0F2D4A] dark:hover:text-foreground dark:text-foreground"
            >
              <ChevronRight size={15} />
            </button>
          </div>
          <button
            type="button"
            onClick={() => showDay(today)}
            className="h-9 rounded-full bg-[#0A9189] dark:bg-primary px-4 text-[12px] font-semibold text-white dark:text-primary-foreground transition hover:bg-[#087F78] dark:hover:bg-primary-hover"
          >
            Today
          </button>
        </div>
      </div>

      <div className="grid items-start gap-3 xl:grid-cols-[268px_minmax(0,1fr)]">
        <ScheduleCalendar value={selectedDate} today={today} onChange={showDay} />

        <DoctorCard className="min-w-0 p-3.5">
          <div className="relative">
            <ScheduleToolbar
              search={search}
              onSearch={setSearch}
              filters={filters}
              selectedDate={tab === "day" ? selectedDate : today}
              today={today}
              open={filtersOpen}
              onTogglePanel={() => setFiltersOpen((current) => !current)}
            />
            <FilterPanel
              open={filtersOpen}
              filters={filters}
              selectedDate={selectedDate}
              visitTypes={VISIT_TYPE_OPTIONS}
              statuses={STATUS_OPTIONS}
              onApply={setFilters}
              onClearAll={clearAll}
              onClose={() => setFiltersOpen(false)}
            />
          </div>

          {/* Tabs */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {(Object.keys(TAB_LABELS) as TabKey[]).map((key) => {
              const active = tab === key;
              const label = key === "day" && selectedDate !== today ? formatShortDate(selectedDate) : TAB_LABELS[key];
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => changeTab(key)}
                  aria-pressed={active}
                  className={cn(
                    "relative inline-flex h-8 items-center gap-1 rounded-full border px-3 text-[12.5px] font-semibold transition",
                    active
                      ? "border-[#0A9189] dark:border-primary bg-white dark:bg-surface text-[#0A9189] dark:text-[#F4F8F5]"
                      : "border-[#E6EFEE] dark:border-border bg-white dark:bg-surface text-[#5B6B7C] dark:text-foreground-secondary hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:text-[#0F2D4A] dark:hover:text-foreground dark:text-foreground",
                  )}
                >
                  {label} ({counts[key]})
                  {active ? (
                    <span className="absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-[#0A9189] dark:bg-primary" />
                  ) : null}
                </button>
              );
            })}

            {selected.length > 0 ? (
              <span className="ml-auto inline-flex items-center gap-2 text-[12px] font-medium text-[#5B6B7C] dark:text-foreground-secondary">
                {selected.length} selected
                <button
                  type="button"
                  onClick={() => setSelected([])}
                  className="font-semibold text-[#0A9189] dark:text-[#F4F8F5] transition hover:underline"
                >
                  Clear
                </button>
              </span>
            ) : null}
          </div>

          {(filters.visitTypes.length > 0 ||
            filters.statuses.length > 0 ||
            (tab === "day" && selectedDate !== today)) && (
            <div className="mt-2.5">
              <ActiveFilterChips
                filters={filters}
                selectedDate={tab === "day" ? selectedDate : today}
                today={today}
                onRemoveVisitType={(value) =>
                  setFilters((current) => ({
                    ...current,
                    visitTypes: current.visitTypes.filter((item) => item !== value),
                  }))
                }
                onRemoveStatus={(value) =>
                  setFilters((current) => ({
                    ...current,
                    statuses: current.statuses.filter((item) => item !== value),
                  }))
                }
                onResetDate={() => setCalendarDate(null)}
                onClearAll={clearAll}
              />
            </div>
          )}

          <div className="mt-3">
            {loadStatus === "error" ? (
              <div role="alert" className="rounded-xl border border-[#F3C9CF] bg-[#FDECEF] px-4 py-6 text-center dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15">
                <p className="text-[12.5px] font-semibold text-[#9B2C3A] dark:text-[#FFC9D1]">
                  Your schedule could not be loaded
                </p>
                <p className="mx-auto mt-1 max-w-[360px] text-[12px] leading-relaxed text-[#9B2C3A] dark:text-[#FFC9D1]">
                  {loadError ?? "The server did not return your appointments."}
                </p>
                <button
                  type="button"
                  onClick={reload}
                  className="mt-3 h-8 rounded-full bg-[#0A9189] px-3.5 text-[12px] font-semibold text-white dark:bg-primary dark:text-primary-foreground"
                >
                  Retry
                </button>
              </div>
            ) : tab === "follow-ups" ? (
              <FollowUpsTab followUps={followUps} />
            ) : visible.length === 0 ? (
              <div className="grid place-items-center rounded-xl border border-dashed border-[#E0ECEA] dark:border-border bg-[#FBFDFD] dark:bg-surface-muted px-4 py-10 text-center">
                <span className="grid h-11 w-11 place-items-center rounded-full bg-[#EFFAF7] dark:bg-primary/20 text-[#0A9189] dark:text-[#F4F8F5]">
                  <SearchX size={18} aria-hidden />
                </span>
                <p className="mt-2.5 text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                  No appointments found
                </p>
                <p className="mt-1 max-w-[300px] text-[12.5px] leading-relaxed text-[#8A9AAA] dark:text-foreground-muted">
                  {hasActiveFilters
                    ? "No appointments match the current search and filters."
                    : "There are no appointments for this date in the selected tab."}
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                  {hasActiveFilters ? (
                    <button
                      type="button"
                      onClick={clearAll}
                      className="h-8 rounded-full border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface px-3 text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground transition hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:text-[#0A9189] dark:hover:text-primary-light"
                    >
                      Clear search &amp; filters
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => showDay(today)}
                    className="h-8 rounded-full bg-[#0A9189] dark:bg-primary px-3 text-[12.5px] font-semibold text-white dark:text-primary-foreground transition hover:bg-[#087F78] dark:hover:bg-primary-hover"
                  >
                    Go to today
                  </button>
                </div>
              </div>
            ) : (
              <ScheduleTable
                appointments={visible}
                selected={selected}
                onToggle={(id) =>
                  setSelected((current) =>
                    current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
                  )
                }
                onToggleAll={() =>
                  setSelected((current) =>
                    current.length === visible.length ? [] : visible.map((item) => item.id),
                  )
                }
                onOpen={(appointment) => setDetailsId(appointment.id)}
                onOpenPatient={(id) => router.push(`/doctor/patients/${id}`)}
                menuId={menuId}
                onMenuChange={setMenuId}
                patientOf={patientOf}
                showDate={tab !== "day"}
              />
            )}
          </div>

          <p className="mt-3 text-[11.5px] text-[#9AA9B8] dark:text-foreground-muted">
            Appointments are read from the database. Starting or completing a consultation saves the
            new status to the server. Check-in, rescheduling and cancellation are handled by the
            reception desk.
          </p>
        </DoctorCard>
      </div>

      {/* Overlays */}
      <AppointmentDetailsDialog
        appointment={details}
        patient={details ? patientOf(details.patientId) : undefined}
        specialty={doctor?.specialty ?? null}
        canStartConsultation={Boolean(details && canStartVisit(details))}
        onClose={() => setDetailsId(null)}
        onStartConsultation={() => {
          if (!details) return;
          void startConsultation(details.id);
          router.push(`/doctor/consultation/${details.id}`);
        }}
        onResumeConsultation={() => {
          if (!details) return;
          router.push(`/doctor/consultation/${details.id}`);
        }}
        onViewPatient={() => {
          if (!details) return;
          setPatientId(details.patientId);
          setDetailsId(null);
        }}
      />

      <PatientQuickProfile
        patientId={patientId}
        onClose={() => setPatientId(null)}
        onStartConsultation={(id) => {
          const appointment = appointments.find(
            (item) => item.patientId === id && item.date === today && canStartVisit(item),
          );
          if (!appointment) {
            setPatientId(null);
            setToast("This patient has no eligible appointment today.");
            return;
          }
          setPatientId(null);
          startConsultation(appointment.id);
          router.push(`/doctor/consultation/${appointment.id}`);
        }}
        onOpenFullProfile={() => {
          const id = patientId;
          setPatientId(null);
          if (id) router.push(`/doctor/patients/${id}`);
        }}
        onReviewLabs={() => {
          const id = patientId;
          setPatientId(null);
          if (id) router.push(`/doctor/patients/${id}?tab=labs`);
        }}
      />

      {toast ? (
        <div
          role="status"
          className="fixed bottom-5 left-1/2 z-[90] -translate-x-1/2 rounded-full bg-[#0F2D4A] dark:bg-surface-elevated dark:border dark:border-border-strong px-4 py-2 text-[12px] font-medium text-white shadow-[0_18px_40px_-20px_rgba(15,45,74,0.8)]"
        >
          {toast}
        </div>
      ) : null}
    </div>
  );
}
