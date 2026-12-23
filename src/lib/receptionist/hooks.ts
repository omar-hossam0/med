"use client";

/**
 * Receptionist data hooks.
 *
 * Deliberately small and per-route rather than one workspace provider: each
 * receptionist screen reads a different slice (dashboard vs directory vs
 * appointment list) and none of them share state, so a single global store
 * would only add coupling.
 *
 * Every hook exposes `status`, `error` and `reload` so a screen can render an
 * honest loading or failure state instead of silently showing nothing.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useVisibleInterval } from "@/lib/hooks/useVisibleInterval";
import { ApiError, staffApi } from "@/lib/api/staff";
import {
  toActivity,
  toAppointment,
  toAppointments,
  toDoctors,
  toFollowUps,
  toOverviewDoctor,
  toOverviewStats,
  toPatient,
  toPatients,
  toQueueRows,
  toTimeline,
} from "@/lib/receptionist/adapters";
import type {
  ActivityItem,
  AppointmentNote,
  OverviewDoctor,
  OverviewStat,
  QueueRow,
  ReceptionistAppointment,
  ReceptionistDoctor,
  ReceptionistFollowUp,
  ReceptionistPatient,
  TimelineEvent,
} from "@/lib/receptionist/types";

export type LoadStatus = "loading" | "ready" | "error";

export type AsyncState<T> = {
  data: T | null;
  status: LoadStatus;
  error: string | null;
  reload: () => Promise<void>;
  updatedAt: number | null;
};

function messageFor(err: unknown) {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error) return err.message;
  return "The request could not be completed.";
}

/**
 * Debounce a rapidly changing value.
 *
 * Search inputs fire on every keystroke; without this the directory would issue
 * a database query per character. 300ms is short enough to feel immediate and
 * long enough to collapse a burst of typing into one request.
 */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);

  return debounced;
}

/**
 * Shared fetch-on-mount helper.
 *
 * `deps` drives refetching; an in-flight request is cancelled by a generation
 * counter so a fast filter change cannot let an older response overwrite a
 * newer one.
 */
function useAsync<T>(
  loader: () => Promise<T>,
  deps: unknown[],
  initial: T | null = null,
  live = false,
): AsyncState<T> {
  const [data, setData] = useState<T | null>(initial);
  const [status, setStatus] = useState<LoadStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const running = useRef(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);

  const run = useCallback(async (background = false) => {
    if (background && running.current) return;
    running.current = true;
    const current = ++generation.current;
    try {
      const result = await loader();
      if (current !== generation.current) return;
      setData(result);
      setUpdatedAt(Date.now());
      setError(null);
      setStatus("ready");
    } catch (err) {
      if (current !== generation.current) return;
      setError(messageFor(err));
      setStatus("error");
    } finally {
      if (current === generation.current) running.current = false;
    }
    // loader is recreated whenever deps change; that is intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    generation.current += 1;
    running.current = false;
    setData(initial);
    setStatus("loading");
    setError(null);
    setUpdatedAt(null);
    void run();
    return () => { generation.current += 1; running.current = false; };
    // initial is a fallback, not a request dependency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  useVisibleInterval(() => run(true), 30_000, live);
  useEffect(() => {
    if (!live) return;
    const refresh = () => { if (document.visibilityState === "visible") void run(true); };
    window.addEventListener("focus", refresh);
    window.addEventListener("medora:appointments-changed", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("medora:appointments-changed", refresh);
    };
  }, [live, run]);

  return { data, status, error, reload: run, updatedAt };
}

/* ---------------------------------------------------------------- dashboard -- */

export type DashboardView = {
  stats: OverviewStat[];
  queue: QueueRow[];
  todayAppointments: ReceptionistAppointment[];
  activity: ActivityItem[];
  doctors: OverviewDoctor[];
  timezone: string;
  today: string;
  attention: { awaitingReview: number | null; readyToConfirm: number | null; needsAttention: number | null; fixed: number; flexible: number; invitations: number | null; followUps: number | null };
  confirmedToday: number;
};

export function useDashboard(): AsyncState<DashboardView> {
  return useAsync<DashboardView>(async () => {
    const [data, secondary] = await Promise.all([
      staffApi.getDashboard(),
      Promise.allSettled([
        staffApi.aiSchedulingListProposals({ limit: 1 }),
        staffApi.listPatients({ status: "pending_activation", limit: 1 }),
        staffApi.listFollowUps({ stage: "ready_to_book", limit: 1 }),
      ] as const),
    ]);
    const [proposals, invitations, followUps] = secondary;
    return {
      stats: toOverviewStats(data),
      queue: toQueueRows(data),
      todayAppointments: toAppointments(data.todayAppointments, data.dashboard.timezone),
      activity: toActivity(data.recentActivity),
      doctors: data.doctors.map(toOverviewDoctor),
      timezone: data.dashboard.timezone,
      today: data.dashboard.today,
      attention: {
        fixed: data.dashboard.fixedRequests,
        flexible: data.dashboard.flexibleRequests,
        awaitingReview: proposals.status === "fulfilled" ? proposals.value.counts.awaiting_review : null,
        readyToConfirm: proposals.status === "fulfilled" ? proposals.value.counts.ready_to_confirm : null,
        needsAttention: proposals.status === "fulfilled" ? proposals.value.counts.needs_attention : null,
        invitations: invitations.status === "fulfilled" ? invitations.value.pagination.total : null,
        followUps: followUps.status === "fulfilled" ? followUps.value.counts.readyToBook : null,
      },
      confirmedToday: data.dashboard.confirmedToday,
    };
  }, [], null, true);
}

/* ----------------------------------------------------------------- patients -- */

export type PatientListView = {
  patients: ReceptionistPatient[];
  counts: { all: number; active: number; inactive: number };
  total: number;
  hasMore: boolean;
};

export function usePatients(query: {
  q?: string;
  gender?: string;
  status?: string;
  category?: "all" | "active" | "inactive";
  limit?: number;
  offset?: number;
}): AsyncState<PatientListView> {
  return useAsync<PatientListView>(async () => {
    const data = await staffApi.listPatients(query);
    return {
      patients: toPatients(data.patients),
      counts: data.counts,
      total: data.pagination.total,
      hasMore: data.pagination.hasMore,
    };
  }, [query.q, query.gender, query.status, query.category, query.limit, query.offset]);
}

export function usePatient(id: string): AsyncState<ReceptionistPatient> {
  return useAsync<ReceptionistPatient>(async () => {
    const { patient } = await staffApi.getPatient(id);
    return toPatient(patient);
  }, [id]);
}

export function usePatientAppointments(
  id: string,
  tab?: "all" | "upcoming" | "completed" | "cancelled",
): AsyncState<ReceptionistAppointment[]> {
  return useAsync<ReceptionistAppointment[]>(async () => {
    const data = await staffApi.listPatientAppointments(id, {
      tab: tab && tab !== "all" ? tab : undefined,
      limit: 50,
    });
    return toAppointments(data.appointments);
  }, [id, tab]);
}

/* ------------------------------------------------------------- appointments -- */

export type AppointmentListView = {
  appointments: ReceptionistAppointment[];
  counts: {
    all: number;
    today: number;
    upcoming: number;
    pending: number;
    queue: number;
    followUps: number;
  };
  total: number;
  hasMore: boolean;
  timezone: string;
  today: string;
};

export function useAppointments(query: {
  request_mode?: "fixed" | "flexible";
  tab?: "all" | "today" | "upcoming" | "pending" | "queue" | "follow_ups";
  status?: string;
  doctor_id?: string;
  patient?: string;
  date?: string;
  visit_type?: string;
  limit?: number;
  offset?: number;
}): AsyncState<AppointmentListView> {
  return useAsync<AppointmentListView>(async () => {
    const data = await staffApi.listAppointments(query);
    return {
      appointments: toAppointments(data.appointments, data.timezone),
      counts: data.counts,
      total: data.pagination.total,
      hasMore: data.pagination.hasMore,
      timezone: data.timezone,
      today: data.today,
    };
  }, [
    query.tab,
    query.status,
    query.doctor_id,
    query.patient,
    query.date,
    query.visit_type,
    query.limit,
    query.offset,
    query.request_mode,
  ], null, true);
}

export type AppointmentDetailView = {
  appointment: ReceptionistAppointment;
  timeline: TimelineEvent[];
  notes: AppointmentNote[];
};

export function useAppointment(id: string): AsyncState<AppointmentDetailView> {
  return useAsync<AppointmentDetailView>(async () => {
    const [detail, notes] = await Promise.all([
      staffApi.getAppointment(id),
      staffApi.listNotes(id),
    ]);
    return {
      appointment: toAppointment(detail.appointment, detail.timezone),
      timeline: toTimeline(detail.timeline),
      notes: notes.notes.map((note) => ({
        id: note.id,
        body: note.body,
        author: note.authorName ?? "Front desk",
        at: note.createdAt,
      })),
    };
  }, [id], null, true);
}

/* ------------------------------------------------------ doctors and slots -- */

export function useDoctors(query: { search?: string } = {}): AsyncState<ReceptionistDoctor[]> {
  return useAsync<ReceptionistDoctor[]>(async () => {
    const data = await staffApi.listDoctors(query);
    return toDoctors(data.doctors);
  }, [query.search]);
}

/**
 * Authoritative slot list for one doctor and date.
 *
 * `date` is null until the receptionist picks one, which avoids requesting
 * availability for a day that was never chosen.
 */
export function useSlots(
  doctorId: string | null,
  date: string | null,
  consultationType: "in_person" | "online" = "in_person",
): AsyncState<{ time: string; startsAt: string; endsAt: string; available: boolean }[]> {
  return useAsync(
    async () => {
      if (!doctorId || !date) return [];
      const data = await staffApi.getSlots({
        doctor_id: doctorId,
        date,
        consultation_type: consultationType,
      });
      return data.slots;
    },
    [doctorId, date, consultationType],
    [],
  );
}

/* ---------------------------------------------------------------- follow-ups -- */

export type FollowUpListView = {
  followUps: ReceptionistFollowUp[];
  counts: {
    recommended: number;
    awaitingSelection: number;
    readyToBook: number;
    booked: number;
    completed: number;
    other: number;
  };
};

export function useFollowUps(
  query: { stage?: string; q?: string; limit?: number; offset?: number } = {},
): AsyncState<FollowUpListView> {
  return useAsync<FollowUpListView>(async () => {
    const data = await staffApi.listFollowUps(query);
    return {
      followUps: toFollowUps(data.followUps),
      counts: data.counts,
    };
  }, [query.stage, query.q, query.limit, query.offset], null, true);
}
