"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, ChevronLeft, ChevronRight, SearchX } from "lucide-react";
import { useDoctorWorkspace } from "@/components/doctor/DoctorWorkspace";
import { useConsultationWorkflow } from "@/components/doctor/consultation/ConsultationWorkflowProvider";
import { DoctorCard } from "@/components/doctor/overview/OverviewSections";
import { PatientQuickProfile } from "@/components/doctor/overview/PatientQuickProfile";
import {
  isConsultationEligible,
  type PortalPatient,
} from "@/lib/mock/doctorPortal";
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
import { RescheduleDialog } from "./RescheduleDialog";
import { RescheduleSuccessDialog } from "./RescheduleSuccessDialog";
import { cn } from "@/lib/cn";
import { SCHEDULE_TABS, scheduleUrl, resolveTab, type ScheduleTab } from "@/lib/doctor/navigation";
import { getDoctorFollowUps } from "@/lib/consultation/selectors";
import { FollowUpsTab } from "./FollowUpsTab";

type TabKey = ScheduleTab;

const TAB_LABELS: Record<TabKey, string> = {
  day: "Today",
  upcoming: "Upcoming",
  completed: "Completed",
  cancelled: "Cancelled",
  "follow-ups": "Follow-ups",
};

/** Ids the Consultation Workspace knows about (today's clinic list). */

export function DoctorSchedule() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { startConsultation, doctor } = useDoctorWorkspace();
  const { entries } = useConsultationWorkflow();
  const followUps = getDoctorFollowUps(entries());

  const timeZone = doctor?.timezone || "Africa/Cairo";
  const today = localDateOf(new Date().toISOString(), timeZone);
  const [appointments, setAppointments] = useState<ScheduleAppointment[]>([]);
  const [patientsById, setPatientsById] = useState<Record<string, PortalPatient>>({});
  const [loadStatus, setLoadStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [calendarDate, setCalendarDate] = useState<string | null>(null);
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
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<ScheduleFilters>(EMPTY_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [rescheduleFrom, setRescheduleFrom] = useState<"details" | "row" | null>(null);
  const [patientId, setPatientId] = useState<string | null>(null);
  const [success, setSuccess] = useState<{ id: string; date: string; time: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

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
  }, [timeZone]);

  const patientOf = useCallback((id: string) => patientsById[id] ?? null, [patientsById]);

  /** Ids that belong to today's clinic list, so the workspace can open them. */
  const consultationIds = useMemo(
    () => new Set(appointments.filter((item) => item.date === today).map((item) => item.id)),
    [appointments, today],
  );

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
    const completed = filtered.filter((appointment) => appointment.status === "Completed").length;
    const cancelled = filtered.filter((appointment) => appointment.status === "Cancelled").length;
    return { day, upcoming, completed, cancelled, "follow-ups": followUps.length } as Record<TabKey, number>;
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
      if (tab === "completed") return appointment.status === "Completed";
      return appointment.status === "Cancelled";
    });

    return rows.sort((a, b) =>
      a.date === b.date ? a.time.localeCompare(b.time) : a.date.localeCompare(b.date),
    );
  }, [filtered, tab, selectedDate, today]);

  const details = appointments.find((appointment) => appointment.id === detailsId) ?? null;
  const rescheduling = appointments.find((appointment) => appointment.id === rescheduleId) ?? null;
  const successAppointment = success
    ? appointments.find((appointment) => appointment.id === success.id)
    : undefined;

  const hasActiveFilters = filters.visitTypes.length > 0 || filters.statuses.length > 0 || Boolean(search);

  /* ---------------------------------------------------------------- */
  /* Actions                                                           */
  /* ---------------------------------------------------------------- */

  const clearAll = () => {
    setFilters(EMPTY_FILTERS);
    setSearch("");
    setCalendarDate(null);
  };

  const updateStatus = (id: string, status: ScheduleAppointment["status"], message: string) => {
    setAppointments((current) =>
      current.map((appointment) => (appointment.id === id ? { ...appointment, status } : appointment)),
    );
    setDetailsId(null);
    setToast(message);
  };

  const handleRescheduled = ({ date, time }: { date: string; time: string; reason: string }) => {
    if (!rescheduling) return;
    const id = rescheduling.id;
    setAppointments((current) =>
      current.map((appointment) =>
        appointment.id === id ? { ...appointment, date, time, status: "Upcoming" } : appointment,
      ),
    );
    setRescheduleId(null);
    setRescheduleFrom(null);
    setDetailsId(null);
    setSuccess({ id, date, time });
  };

  return (
    <div className="space-y-3">
      {/* Page header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[25px]">
            My Schedule
          </h1>
          <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            {loadStatus === "loading"
              ? "Loading appointments from the database…"
              : loadStatus === "error"
                ? loadError
                : "View and manage your appointments, check patient details, and take action."}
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
            {tab === "follow-ups" ? (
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
                onReschedule={(appointment) => {
                  setRescheduleFrom("row");
                  setRescheduleId(appointment.id);
                }}
                menuId={menuId}
                onMenuChange={setMenuId}
                patientOf={patientOf}
                showDate={tab !== "day"}
              />
            )}
          </div>

          <p className="mt-3 text-[11.5px] text-[#9AA9B8] dark:text-foreground-muted">
            Appointments are read from the database. Starting or completing a consultation saves
            the new status to the server; rescheduling remains staff-owned.
          </p>
        </DoctorCard>
      </div>

      {/* Overlays */}
      <AppointmentDetailsDialog
        appointment={details}
        patient={details ? patientOf(details.patientId) : undefined}
        canStartConsultation={Boolean(
          details &&
            !details.pendingConfirmation &&
            details.date === today &&
            consultationIds.has(details.id) &&
            isConsultationEligible(details),
        )}
        onClose={() => setDetailsId(null)}
        onStartConsultation={() => {
          if (!details) return;
          startConsultation(details.id);
          router.push(`/doctor/consultation/${details.id}`);
        }}
        onViewPatient={() => {
          if (!details) return;
          setPatientId(details.patientId);
          setDetailsId(null);
        }}
        onReschedule={() => {
          if (!details) return;
          setRescheduleFrom("details");
          setDetailsId(null);
          setRescheduleId(details.id);
        }}
        onMarkArrived={() => {
          if (!details) return;
          updateStatus(details.id, "Arrived", `${patientOf(details.patientId)?.name} marked as arrived (demo).`);
        }}
        onCancel={() => {
          if (!details) return;
          updateStatus(details.id, "Cancelled", "Appointment cancelled in this demo session.");
        }}
      />

      <RescheduleDialog
        appointment={rescheduling}
        patient={rescheduling ? patientOf(rescheduling.patientId) : undefined}
        onClose={() => {
          const id = rescheduleId;
          setRescheduleId(null);
          if (rescheduleFrom === "details" && id) setDetailsId(id);
          setRescheduleFrom(null);
        }}
        onConfirm={handleRescheduled}
      />

      <RescheduleSuccessDialog
        open={Boolean(success)}
        patientName={successAppointment ? patientOf(successAppointment.patientId)?.name ?? "" : ""}
        date={success?.date ?? today}
        time={success?.time ?? "09:00"}
        onBack={() => {
          if (success) {
            showDay(success.date);
          }
          setSuccess(null);
        }}
      />

      <PatientQuickProfile
        patientId={patientId}
        onClose={() => setPatientId(null)}
        onStartConsultation={(id) => {
          const appointment = appointments.find(
            (item) =>
              item.patientId === id &&
              !item.pendingConfirmation &&
              item.date === today &&
              consultationIds.has(item.id) &&
              isConsultationEligible(item),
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
