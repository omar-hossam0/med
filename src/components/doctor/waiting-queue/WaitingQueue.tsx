"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Clock3,
  Eye,
  Hourglass,
  Info,
  Loader2,
  PhoneCall,
  RefreshCw,
  Search,
  SearchX,
  Stethoscope,
  UserRound,
  Users,
} from "lucide-react";
import { Avatar } from "@/components/patient/ui";
import { DoctorCard, DoctorStatusBadge } from "@/components/doctor/overview/OverviewSections";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import { useDoctorWorkspace } from "@/components/doctor/DoctorWorkspace";
import { useVisibleInterval } from "@/lib/hooks/useVisibleInterval";
import type { PortalAppointment, PortalPatient } from "@/lib/mock/doctorPortal";
import { cn } from "@/lib/cn";

type QueueFilter = "all" | "waiting" | "in-progress" | "completed" | "expected";

const FILTER_LABEL: Record<QueueFilter, string> = {
  all: "All",
  waiting: "Waiting",
  "in-progress": "In Progress",
  completed: "Completed",
  expected: "Expected",
};

const QUEUE_STATUSES = new Set(["Waiting", "Arrived", "In Progress", "Completed"]);

function isWaiting(status: PortalAppointment["status"]) {
  return status === "Waiting" || status === "Arrived";
}

function statusRank(status: PortalAppointment["status"]) {
  if (status === "In Progress") return 0;
  if (isWaiting(status)) return 1;
  if (status === "Completed") return 2;
  return 3;
}

/**
 * Minutes actually spent waiting, from the check-in timestamps stored on the
 * appointment. Returns null when the patient has not checked in yet or the
 * timestamp is missing — the UI never guesses a duration from the slot time.
 */
function waitedMinutes(appointment: PortalAppointment, now: number): number | null {
  const since = appointment.waitingAt || appointment.checkedInAt;
  if (!since) return null;
  const value = new Date(since).getTime();
  if (Number.isNaN(value)) return null;
  return Math.max(0, Math.round((now - value) / 60000));
}

function waitLabel(appointment: PortalAppointment, now: number): string {
  if (appointment.status === "In Progress") return "In room";
  if (!isWaiting(appointment.status)) return "—";
  const minutes = waitedMinutes(appointment, now);
  if (minutes === null) return "Not recorded";
  if (minutes < 1) return "Just checked in";
  return `${minutes} min`;
}

function waitTone(appointment: PortalAppointment, now: number): string {
  if (!isWaiting(appointment.status)) return "text-[#5B6B7C] dark:text-foreground-secondary";
  const minutes = waitedMinutes(appointment, now) ?? 0;
  if (minutes >= 30) return "text-[#C0353B] dark:text-[#FFC9D1]";
  if (minutes >= 15) return "text-[#8A5A06] dark:text-[#FCD34D]";
  return "text-[#087F78] dark:text-primary-dark";
}

export function WaitingQueue() {
  const router = useRouter();
  const { status, error, refreshError, reload, appointments, patients, startConsultation } =
    useDoctorWorkspace();

  const [filter, setFilter] = useState<QueueFilter>("all");
  const [search, setSearch] = useState("");
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [calledId, setCalledId] = useState<string | null>(null);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Receptionist check-ins should appear without a manual refresh: poll while
  // the tab is visible, never overlapping, and keep the last snapshot on failure.
  useVisibleInterval(async () => {
    await reload();
    setNow(Date.now());
  }, 30_000, status === "ready");

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const queueAppointments = useMemo(
    () => appointments.filter((appointment) => QUEUE_STATUSES.has(appointment.status)),
    [appointments],
  );
  const expectedAppointments = useMemo(
    () => appointments.filter((appointment) => appointment.status === "Upcoming"),
    [appointments],
  );

  const counts = useMemo(
    () => ({
      waiting: queueAppointments.filter((appointment) => isWaiting(appointment.status)).length,
      inProgress: queueAppointments.filter((appointment) => appointment.status === "In Progress").length,
      completed: queueAppointments.filter((appointment) => appointment.status === "Completed").length,
      expected: expectedAppointments.length,
    }),
    [queueAppointments, expectedAppointments],
  );

  const rows = useMemo(() => {
    const base =
      filter === "expected"
        ? expectedAppointments
        : filter === "waiting"
          ? queueAppointments.filter((appointment) => isWaiting(appointment.status))
          : filter === "in-progress"
            ? queueAppointments.filter((appointment) => appointment.status === "In Progress")
            : filter === "completed"
              ? queueAppointments.filter((appointment) => appointment.status === "Completed")
              : queueAppointments;

    const term = search.trim().toLowerCase();
    return [...base]
      .filter((appointment) => {
        if (!term) return true;
        const patient = patients[appointment.patientId];
        const name = appointment.patientName ?? patient?.name ?? "";
        return `${name} ${appointment.reason}`.toLowerCase().includes(term);
      })
      .sort((a, b) => statusRank(a.status) - statusRank(b.status) || a.time.localeCompare(b.time));
  }, [filter, queueAppointments, expectedAppointments, search, patients]);

  const nowServing = queueAppointments.find((appointment) => appointment.status === "In Progress") ?? null;
  const nextUp = queueAppointments
    .filter((appointment) => isWaiting(appointment.status))
    .sort((a, b) => a.time.localeCompare(b.time))[0] ?? null;
  const details = appointments.find((appointment) => appointment.id === detailsId) ?? null;

  const refresh = useCallback(async () => {
    setRefreshing(true);
    const ok = await reload();
    setRefreshing(false);
    setNow(Date.now());
    setToast(
      ok
        ? "Queue refreshed from today's schedule."
        : "Refresh failed — showing the last loaded queue.",
    );
  }, [reload]);

  const callPatient = (appointment: PortalAppointment) => {
    setCalledId(appointment.id);
    setToast(`${patientName(appointment, patients)} called. Check-in and rooming are handled by reception.`);
  };

  const start = async (appointment: PortalAppointment) => {
    if (appointment.status === "In Progress") {
      router.push(`/doctor/consultation/${appointment.id}`);
      return;
    }
    setStartingId(appointment.id);
    const ok = await startConsultation(appointment.id);
    setStartingId(null);
    if (ok) {
      setDetailsId(null);
      router.push(`/doctor/consultation/${appointment.id}`);
    } else {
      setToast("The consultation could not be started. Please retry.");
    }
  };

  if (status === "loading") return <QueueSkeleton />;

  if (status === "error") {
    return (
      <div className="space-y-3">
        <QueueHeader />
        <DoctorCard className="p-6 text-center">
          <p className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">The waiting queue could not be loaded</p>
          <p className="mx-auto mt-1 max-w-md text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            {error ?? "The server did not return today's schedule."}
          </p>
          <button
            type="button"
            onClick={() => void refresh()}
            className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-[#087F78] px-4 text-[12px] font-semibold text-white dark:bg-primary dark:text-primary-foreground"
          >
            <RefreshCw size={13} aria-hidden /> Retry
          </button>
        </DoctorCard>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <QueueHeader onRefresh={refresh} refreshing={refreshing} />

      {refreshError ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F7E4BF] bg-[#FFF8EC] px-3.5 py-2 text-[12px] text-[#8A6A1E] dark:border-[#FBBF24]/35 dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]"
        >
          <span>Could not refresh the queue — showing the last loaded data.</span>
          <button
            type="button"
            onClick={() => void refresh()}
            className="h-7 rounded-lg border border-[#E5C88A] px-2.5 text-[11.5px] font-semibold dark:border-[#FBBF24]/40"
          >
            Retry
          </button>
        </div>
      ) : null}

      <ul className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <QueueStat label="Waiting" value={counts.waiting} icon={Hourglass} tone="bg-[#FFF6E5] text-[#C77A0A] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]" onClick={() => setFilter("waiting")} active={filter === "waiting"} />
        <QueueStat label="In Consultation" value={counts.inProgress} icon={Stethoscope} tone="bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-primary-dark" onClick={() => setFilter("in-progress")} active={filter === "in-progress"} />
        <QueueStat label="Completed" value={counts.completed} icon={CheckCircle2} tone="bg-[#EAF1FF] text-[#3B6EF6] dark:bg-[#3B6EF6]/20 dark:text-[#BFDBFE]" onClick={() => setFilter("completed")} active={filter === "completed"} />
        <QueueStat label="Expected" value={counts.expected} icon={CalendarClock} tone="bg-[#F3ECFF] text-[#8B5CF6] dark:bg-[#8B5CF6]/20 dark:text-[#DDD6FE]" onClick={() => setFilter("expected")} active={filter === "expected"} />
      </ul>

      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_318px]">
        <DoctorCard className="min-w-0 overflow-visible">
          <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 pb-2 pt-3">
            <div>
              <h2 className="text-[14px] font-bold text-[#0F2D4A] dark:text-foreground">Today&apos;s Queue</h2>
              <p className="mt-0.5 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                {rows.length} {rows.length === 1 ? "patient" : "patients"} in this view · ordered by scheduled time
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="relative block">
                <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#5B6B7C] dark:text-foreground-muted" aria-hidden />
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search queue..."
                  aria-label="Search waiting queue"
                  className="h-8 w-[180px] rounded-lg border border-[#E1EBEA] bg-white pl-8 pr-2.5 text-[12px] text-[#0F2D4A] outline-none focus:border-[#087F78] dark:border-border dark:bg-input-background dark:text-foreground sm:w-[210px]"
                />
              </label>
              <button
                type="button"
                onClick={() => nextUp && callPatient(nextUp)}
                disabled={!nextUp}
                className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#087F78] px-3 text-[11.5px] font-semibold text-white transition hover:bg-[#00645F] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
              >
                <BellRing size={12} aria-hidden /> Call next
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1 px-3.5 pb-2" role="tablist" aria-label="Queue filter">
            {(Object.keys(FILTER_LABEL) as QueueFilter[]).map((key) => {
              const count =
                key === "waiting" ? counts.waiting : key === "in-progress" ? counts.inProgress : key === "completed" ? counts.completed : key === "expected" ? counts.expected : counts.waiting + counts.inProgress + counts.completed;
              return (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={filter === key}
                  onClick={() => setFilter(key)}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition",
                    filter === key
                      ? "bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-primary-dark"
                      : "text-[#5B6B7C] hover:bg-[#F5FAFA] dark:text-foreground-secondary dark:hover:bg-surface-hover",
                  )}
                >
                  {FILTER_LABEL[key]} ({count})
                </button>
              );
            })}
          </div>

          {rows.length === 0 ? (
            <QueueEmpty
              filter={filter}
              search={search}
              onClearSearch={() => {
                setSearch("");
                setFilter("all");
              }}
              onOpenSchedule={() => router.push("/doctor/appointments")}
            />
          ) : (
            <>
              <ul className="divide-y divide-[#F2F7F7] md:hidden dark:divide-border">
                {rows.map((appointment, index) => {
                  const patient = patients[appointment.patientId];
                  const waiting = isWaiting(appointment.status);
                  const position = waiting ? rows.slice(0, index + 1).filter((row) => isWaiting(row.status)).length : null;
                  return (
                    <li key={appointment.id} className="px-3.5 py-3">
                      <div className="flex items-start gap-2.5">
                        <span className="mt-0.5 w-5 shrink-0 text-[11.5px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary">
                          {position ?? "—"}
                        </span>
                        <Avatar name={appointment.patientName ?? patient?.name ?? "Patient"} size={32} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                              {appointment.patientName ?? patient?.name ?? "Patient unavailable"}
                            </p>
                            <DoctorStatusBadge status={appointment.status} />
                            {calledId === appointment.id ? (
                              <span className="rounded-full bg-[#FFF6E5] px-1.5 py-[1px] text-[9.5px] font-bold text-[#A9740A] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]">Called</span>
                            ) : null}
                          </div>
                          <p className="mt-0.5 text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                            {appointment.time} · {waitLabel(appointment, now)} · {appointment.reason}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            <button type="button" onClick={() => setDetailsId(appointment.id)} className="inline-flex h-7 items-center gap-1 rounded-full border border-[#E1EBEA] px-2 text-[10.5px] font-semibold text-[#5B6B7C] dark:border-border dark:text-foreground-secondary">
                              <Eye size={11} aria-hidden /> Details
                            </button>
                            <button type="button" onClick={() => router.push(`/doctor/patients/${appointment.patientId}`)} className="inline-flex h-7 items-center gap-1 rounded-full border border-[#E1EBEA] px-2 text-[10.5px] font-semibold text-[#5B6B7C] dark:border-border dark:text-foreground-secondary">
                              <UserRound size={11} aria-hidden /> Patient
                            </button>
                            {waiting ? (
                              <button type="button" onClick={() => callPatient(appointment)} className="inline-flex h-7 items-center gap-1 rounded-full border border-[#E1EBEA] px-2 text-[10.5px] font-semibold text-[#5B6B7C] dark:border-border dark:text-foreground-secondary">
                                <BellRing size={11} aria-hidden /> Call
                              </button>
                            ) : null}
                            {waiting || appointment.status === "In Progress" ? (
                              <button type="button" onClick={() => void start(appointment)} disabled={startingId === appointment.id} className="inline-flex h-7 items-center gap-1 rounded-full bg-[#087F78] px-2.5 text-[10.5px] font-semibold text-white disabled:opacity-60 dark:bg-primary dark:text-primary-foreground">
                                {startingId === appointment.id ? <Loader2 size={11} className="animate-spin" aria-hidden /> : <Stethoscope size={11} aria-hidden />}
                                {appointment.status === "In Progress" ? "Open" : "Start"}
                              </button>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>

            <div className="hidden overflow-x-auto px-1 pb-1 md:block">
              <table className="w-full min-w-[760px] border-collapse text-left">
                <thead>
                  <tr className="border-y border-[#EDF3F3] bg-[#FAFDFC] text-[10.5px] font-semibold uppercase tracking-[0.05em] text-[#5B6B7C] dark:border-border dark:bg-surface-muted dark:text-foreground-secondary">
                    <th className="w-[46px] px-3 py-2.5 font-semibold">#</th>
                    <th className="px-3 py-2.5 font-semibold">Patient</th>
                    <th className="px-3 py-2.5 font-semibold">Scheduled</th>
                    <th className="px-3 py-2.5 font-semibold">Waiting</th>
                    <th className="px-3 py-2.5 font-semibold">Reason</th>
                    <th className="px-3 py-2.5 font-semibold">Status</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((appointment, index) => {
                    const patient = patients[appointment.patientId];
                    const waiting = isWaiting(appointment.status);
                    const position = waiting ? rows.slice(0, index + 1).filter((row) => isWaiting(row.status)).length : null;
                    return (
                      <tr key={appointment.id} className="border-b border-[#F2F7F7] text-[12px] text-[#33475B] transition hover:bg-[#FAFDFC] dark:border-border dark:text-foreground dark:hover:bg-surface-hover">
                        <td className="px-3 py-3 text-[11.5px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary">
                          {position ?? "—"}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2">
                            <Avatar name={appointment.patientName ?? patient?.name ?? "Patient"} size={30} />
                            <div className="min-w-0">
                              <p className="truncate text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                                {appointment.patientName ?? patient?.name ?? "Patient unavailable"}
                              </p>
                              <p className="text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                                {patient ? `${patient.gender} · ${patient.age ?? "Age not recorded"}` : "Demographics unavailable"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">{appointment.time}</td>
                        <td className={cn("px-3 py-3 whitespace-nowrap font-semibold", waitTone(appointment, now))}>
                          {waitLabel(appointment, now)}
                        </td>
                        <td className="max-w-[190px] truncate px-3 py-3">{appointment.reason}</td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap items-center gap-1">
                            <DoctorStatusBadge status={appointment.status} />
                            {calledId === appointment.id ? (
                              <span className="rounded-full bg-[#FFF6E5] px-1.5 py-[1px] text-[9.5px] font-bold text-[#A9740A] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]">
                                Called
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => router.push(`/doctor/patients/${appointment.patientId}`)}
                              aria-label={`Open patient record for ${appointment.patientName ?? patient?.name ?? "patient"}`}
                              title="Open patient record"
                              className="grid h-7 w-7 place-items-center rounded-full border border-[#E1EBEA] text-[#5B6B7C] transition hover:border-[#BFE8E2] hover:text-[#087F78] dark:border-border dark:text-foreground-secondary dark:hover:border-primary/50 dark:hover:text-primary-dark"
                            >
                              <UserRound size={11} aria-hidden />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDetailsId(appointment.id)}
                              className="inline-flex h-7 items-center gap-1 rounded-full border border-[#E1EBEA] px-2 text-[10.5px] font-semibold text-[#5B6B7C] transition hover:border-[#BFE8E2] hover:text-[#087F78] dark:border-border dark:text-foreground-secondary dark:hover:border-primary/50 dark:hover:text-primary-dark"
                            >
                              <Eye size={11} aria-hidden /> Details
                            </button>
                            {waiting || appointment.status === "In Progress" ? (
                              <button
                                type="button"
                                onClick={() => void start(appointment)}
                                disabled={startingId === appointment.id}
                                className="inline-flex h-7 items-center gap-1 rounded-full bg-[#087F78] px-2.5 text-[10.5px] font-semibold text-white transition hover:bg-[#00645F] disabled:opacity-60 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
                              >
                                {startingId === appointment.id ? <Loader2 size={11} className="animate-spin" aria-hidden /> : <Stethoscope size={11} aria-hidden />}
                                {appointment.status === "In Progress" ? "Open" : "Start"}
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}

          <p className="px-3.5 pb-3 pt-2 text-[10.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-muted">
            Queue order follows the scheduled appointment time; the waiting column is measured from the
            recorded check-in time. Check-in and no-show status are managed by reception; starting a
            consultation updates the appointment on the server.
          </p>
        </DoctorCard>

        <div className="space-y-3">
          <DoctorCard className="p-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-[13px] font-bold text-[#0F2D4A] dark:text-foreground">Now Serving</h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#E7FBF8] dark:bg-primary/20 px-2 py-0.5 text-[10px] font-bold text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
                <span className="h-1.5 w-1.5 rounded-full bg-[#087F78] dark:bg-primary-dark" />
                Live
              </span>
            </div>
            {nowServing ? (
              <div className="mt-2.5 rounded-xl border border-[#D9EDE9] bg-[#F7FDFB] p-2.5 dark:border-border dark:bg-surface-muted">
                <div className="flex items-center gap-2">
                  <Avatar name={nowServing.patientName ?? patients[nowServing.patientId]?.name ?? "Patient"} size={34} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                      {nowServing.patientName ?? patients[nowServing.patientId]?.name ?? "Patient"}
                    </p>
                    <p className="text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                      {nowServing.location || "Location not recorded"}
                    </p>
                  </div>
                </div>
                <p className="mt-2 text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">{nowServing.reason}</p>
                <button
                  type="button"
                  onClick={() => void start(nowServing)}
                  className="mt-2 inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-full bg-[#087F78] text-[11.5px] font-semibold text-white dark:bg-primary dark:text-primary-foreground"
                >
                  Open consultation <ArrowRight size={12} aria-hidden />
                </button>
              </div>
            ) : (
              <div className="mt-2.5 rounded-xl border border-dashed border-[#DCE9E7] px-3 py-6 text-center dark:border-border">
                <p className="text-[11.5px] font-semibold text-[#0F2D4A] dark:text-foreground">No consultation in progress</p>
                <p className="mt-1 text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                  Start the next waiting patient to begin.
                </p>
              </div>
            )}
            {nextUp ? (
              <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-[#FAFDFC] px-2 py-1.5 dark:bg-surface-muted">
                <Clock3 size={12} className="text-[#C77A0A] dark:text-[#FCD34D]" aria-hidden />
                <p className="min-w-0 flex-1 truncate text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                  Next: <span className="font-semibold text-[#0F2D4A] dark:text-foreground">{nextUp.patientName ?? patients[nextUp.patientId]?.name ?? "Patient"}</span> · {nextUp.time}
                </p>
                <button type="button" onClick={() => callPatient(nextUp)} className="text-[10.5px] font-semibold text-[#087F78] dark:text-primary-dark">
                  Call
                </button>
              </div>
            ) : null}
          </DoctorCard>

          <DoctorCard className="p-3.5">
            <h2 className="text-[13px] font-bold text-[#0F2D4A] dark:text-foreground">Queue Flow</h2>
            <ol className="mt-2 space-y-1.5">
              {[
                { label: "Checked in", value: counts.waiting, icon: Users },
                { label: "In consultation", value: counts.inProgress, icon: Stethoscope },
                { label: "Completed", value: counts.completed, icon: CheckCircle2 },
                { label: "Expected later", value: counts.expected, icon: CalendarClock },
              ].map((step, index) => {
                const Icon = step.icon;
                return (
                  <li key={step.label} className="flex items-center gap-2 rounded-lg px-1 py-1">
                    <span className="grid h-6 w-6 place-items-center rounded-md bg-[#F1F8F7] text-[#087F78] dark:bg-surface-muted dark:text-primary-dark">
                      <Icon size={12} aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1 text-[11px] text-[#33475B] dark:text-foreground-secondary">{step.label}</span>
                    <span className="text-[11.5px] font-bold text-[#0F2D4A] dark:text-foreground">{step.value}</span>
                    {index < 3 ? <span className="sr-only">then</span> : null}
                  </li>
                );
              })}
            </ol>
          </DoctorCard>

          <div className="flex items-start gap-2 rounded-xl border border-[#D9EDE9] bg-[#F4FCFA] px-3 py-2.5 dark:border-border dark:bg-surface-muted">
            <Info size={13} className="mt-0.5 shrink-0 text-[#087F78] dark:text-primary-dark" aria-hidden />
            <p className="text-[10.5px] leading-relaxed text-[#33475B] dark:text-foreground-secondary">
              Calling a patient is a local prompt only. Reception confirms check-in, and no-show is
              recorded by staff — the doctor portal does not change those states.
            </p>
          </div>
        </div>
      </div>

      <QueueDetailsDrawer
        appointment={details}
        patient={details ? patients[details.patientId] : undefined}
        now={now}
        starting={startingId === details?.id}
        onClose={() => setDetailsId(null)}
        onStart={() => details && void start(details)}
        onCall={() => details && callPatient(details)}
        onOpenProfile={() => details && router.push(`/doctor/patients/${details.patientId}`)}
      />

      {toast ? (
        <div role="status" className="fixed bottom-5 left-1/2 z-[90] -translate-x-1/2 rounded-full bg-[#0F2D4A] px-4 py-2 text-[11.5px] font-medium text-white shadow-[0_18px_40px_-20px_rgba(15,45,74,0.8)] dark:border dark:border-border-strong dark:bg-surface-elevated dark:text-foreground">
          {toast}
        </div>
      ) : null}
    </div>
  );
}

function patientName(appointment: PortalAppointment, patients: Record<string, PortalPatient>) {
  return appointment.patientName ?? patients[appointment.patientId]?.name ?? "Patient";
}

function QueueHeader({ onRefresh, refreshing }: { onRefresh?: () => void; refreshing?: boolean }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[25px]">
          Waiting Queue
        </h1>
        <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
          Track today&apos;s checked-in patients, see who is waiting, and start the next consultation.
        </p>
      </div>
      {onRefresh ? (
        <button
          type="button"
          onClick={onRefresh}
          disabled={refreshing}
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E1EBEA] bg-white px-3.5 text-[11.5px] font-semibold text-[#0F2D4A] transition hover:border-[#BFE8E2] disabled:opacity-60 dark:border-border dark:bg-surface dark:text-foreground dark:hover:border-primary/50"
        >
          <RefreshCw size={13} className={refreshing ? "animate-spin" : undefined} aria-hidden />
          Refresh
        </button>
      ) : null}
    </div>
  );
}

function QueueStat({
  label,
  value,
  icon: Icon,
  tone,
  onClick,
  active,
}: {
  label: string;
  value: number;
  icon: typeof Hourglass;
  tone: string;
  onClick: () => void;
  active: boolean;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        className={cn(
          "flex w-full items-center gap-3 rounded-2xl border bg-white px-3.5 py-3 text-left shadow-[0_10px_30px_-26px_rgba(15,45,74,0.35)] transition dark:bg-surface",
          active
            ? "border-[#087F78]/50 ring-2 ring-[#087F78]/15 dark:border-primary/60 dark:ring-primary/20"
            : "border-[#E6EFEE] hover:border-[#CFE8E3] dark:border-border dark:hover:border-primary/40",
        )}
      >
        <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-full", tone)}>
          <Icon size={16} aria-hidden />
        </span>
        <span className="min-w-0">
          <span className="block text-[19px] font-bold leading-none text-[#0F2D4A] dark:text-foreground">{value}</span>
          <span className="mt-1 block truncate text-[12px] font-medium text-[#5B6B7C] dark:text-foreground-secondary">{label}</span>
        </span>
      </button>
    </li>
  );
}

function QueueEmpty({
  filter,
  search,
  onClearSearch,
  onOpenSchedule,
}: {
  filter: QueueFilter;
  search: string;
  onClearSearch: () => void;
  onOpenSchedule: () => void;
}) {
  return (
    <div className="grid place-items-center px-4 py-12 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-full bg-[#F1F8F7] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-muted">
        <SearchX size={18} aria-hidden />
      </span>
      <p className="mt-2 text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
        {search ? "No patients match this search" : filter === "expected" ? "No later appointments today" : "No patients are waiting"}
      </p>
      <p className="mt-1 max-w-[320px] text-[11.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
        {search
          ? "Clear the search or switch filters to see the rest of today's queue."
          : "Checked-in patients appear here automatically as reception updates today's schedule."}
      </p>
      <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
        {search || filter !== "all" ? (
          <button
            type="button"
            onClick={onClearSearch}
            className="h-8 rounded-full border border-[#E1EBEA] px-3 text-[11.5px] font-semibold text-[#0F2D4A] dark:border-border dark:text-foreground"
          >
            Clear search and filters
          </button>
        ) : null}
        <button
          type="button"
          onClick={onOpenSchedule}
          className="h-8 rounded-full bg-[#087F78] px-3 text-[11.5px] font-semibold text-white dark:bg-primary dark:text-primary-foreground"
        >
          View today&apos;s appointments
        </button>
      </div>
    </div>
  );
}

function QueueDetailsDrawer({
  appointment,
  patient,
  now,
  starting,
  onClose,
  onStart,
  onCall,
  onOpenProfile,
}: {
  appointment: PortalAppointment | null;
  patient?: PortalPatient;
  now: number;
  starting: boolean;
  onClose: () => void;
  onStart: () => void;
  onCall: () => void;
  onOpenProfile: () => void;
}) {
  const waiting = appointment ? isWaiting(appointment.status) : false;
  const steps = ["Checked in", "Waiting", "In consultation", "Completed"];
  const currentStep = !appointment
    ? 0
    : appointment.status === "Completed"
      ? 3
      : appointment.status === "In Progress"
        ? 2
        : 1;

  return (
    <DoctorOverlay
      open={Boolean(appointment)}
      onClose={onClose}
      title={appointment?.patientName ?? patient?.name ?? "Patient"}
      description="Queue details and consultation actions"
      variant="sheet"
      footer={
        appointment ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onOpenProfile}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E1EBEA] px-3 text-[11.5px] font-semibold text-[#0F2D4A] dark:border-border dark:text-foreground"
            >
              <UserRound size={13} aria-hidden /> Patient record
            </button>
            <button
              type="button"
              onClick={onCall}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#E1EBEA] px-3 text-[11.5px] font-semibold text-[#0F2D4A] dark:border-border dark:text-foreground"
            >
              <PhoneCall size={13} aria-hidden /> Call patient
            </button>
            {waiting || appointment.status === "In Progress" ? (
              <button
                type="button"
                onClick={onStart}
                disabled={starting}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#087F78] px-3.5 text-[11.5px] font-semibold text-white disabled:opacity-60 dark:bg-primary dark:text-primary-foreground"
              >
                {starting ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Stethoscope size={13} aria-hidden />}
                {appointment.status === "In Progress" ? "Open consultation" : "Start consultation"}
              </button>
            ) : null}
          </div>
        ) : null
      }
    >
      {appointment ? (
        <div className="space-y-3">
          <div className="flex items-center gap-3 rounded-xl border border-[#E6EFEE] bg-[#FAFDFC] p-2.5 dark:border-border dark:bg-surface-muted">
            <Avatar name={appointment.patientName ?? patient?.name ?? "Patient"} size={40} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">
                {appointment.patientName ?? patient?.name ?? "Patient"}
              </p>
              <p className="text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">
                {patient ? `${patient.gender} · ${patient.age ?? "Age not recorded"}` : "Demographics unavailable"}
              </p>
            </div>
            <DoctorStatusBadge status={appointment.status} />
          </div>

          <dl className="space-y-1.5">
            {[
              ["Scheduled", appointment.time],
              ["Waiting", waitLabel(appointment, now)],
              ["Reason", appointment.reason],
              ["Location", appointment.location || "Not recorded"],
              ["Duration", `${appointment.durationMinutes} min`],
            ].map(([label, value]) => (
              <div key={label} className="flex items-start justify-between gap-3 border-b border-[#F1F6F6] pb-1.5 dark:border-border">
                <dt className="text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">{label}</dt>
                <dd className="text-right text-[11.5px] font-medium text-[#0F2D4A] dark:text-foreground">{value}</dd>
              </div>
            ))}
          </dl>

          <div>
            <p className="text-[11px] font-semibold text-[#0F2D4A] dark:text-foreground">Queue stage</p>
            <ol className="mt-2 space-y-1.5">
              {steps.map((step, index) => (
                <li key={step} className="flex items-center gap-2">
                  <span
                    className={cn(
                      "grid h-5 w-5 place-items-center rounded-full text-[9px] font-bold",
                      index < currentStep
                        ? "bg-[#087F78] text-white dark:bg-primary dark:text-primary-foreground"
                        : index === currentStep
                          ? "bg-[#E7FBF8] text-[#087F78] ring-2 ring-[#087F78]/30 dark:bg-primary/20 dark:text-primary-dark dark:ring-primary/30"
                          : "bg-[#F1F6F6] text-[#5B6B7C] dark:bg-surface-elevated dark:text-foreground-muted",
                    )}
                  >
                    {index < currentStep ? <CheckCircle2 size={10} aria-hidden /> : index + 1}
                  </span>
                  <span className={cn("text-[11px]", index <= currentStep ? "font-medium text-[#0F2D4A] dark:text-foreground" : "text-[#5B6B7C] dark:text-foreground-muted")}>
                    {step}
                  </span>
                </li>
              ))}
            </ol>
          </div>

          {patient?.conditions.length ? (
            <div>
              <p className="text-[11px] font-semibold text-[#0F2D4A] dark:text-foreground">Recorded conditions</p>
              <div className="mt-1 flex flex-wrap gap-1">
                {patient.conditions.map((condition) => (
                  <span key={condition} className="rounded-full bg-[#FFF6E5] px-2 py-0.5 text-[10.5px] font-medium text-[#A9740A] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]">
                    {condition}
                  </span>
                ))}
              </div>
            </div>
          ) : null}

          {patient?.allergies.length ? (
            <p className="rounded-lg bg-[#FFF1F3] px-2.5 py-1.5 text-[10.5px] text-[#C0353B] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]">
              Allergies: {patient.allergies.join(", ")}
            </p>
          ) : null}

          <p className="text-[10.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-muted">
            Check-in and no-show are recorded by reception. This view does not change those states.
          </p>
        </div>
      ) : null}
    </DoctorOverlay>
  );
}

function QueueSkeleton() {
  return (
    <div className="space-y-3">
      <QueueHeader />
      <ul className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        {[0, 1, 2, 3].map((key) => (
          <li key={key} className="h-[66px] animate-pulse rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface" />
        ))}
      </ul>
      <div className="h-[320px] animate-pulse rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface" />
    </div>
  );
}
