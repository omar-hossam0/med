"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { DoctorAppointmentStatus, PortalAppointment, PortalPatient } from "@/lib/mock/doctorPortal";
import { doctorApi, messageFor, type ApiDashboard, type ApiTodayAppointment } from "@/lib/api/doctor";
import { toPortalAppointment, toPortalPatient } from "@/lib/doctor/adapters";

/**
 * Doctor workspace state, sourced from GET /api/doctor/dashboard.
 *
 * The provider sits in the doctor layout, so every page shares one snapshot of
 * today's schedule and one set of counters. Starting or completing a
 * consultation calls the API and then refetches, so the Overview, My Schedule
 * and Consultation Workspace cannot disagree.
 *
 * Loading and failure are explicit: `status` is "loading" until the first
 * payload arrives, and a failed FIRST load keeps `error` set instead of falling
 * back to fixtures. A failed REFRESH keeps the last good snapshot on screen and
 * reports the problem through `refreshError`, so a transient network blip never
 * blanks a queue the doctor is working from.
 */

type Status = "loading" | "ready" | "error";

type DoctorWorkspaceValue = {
  status: Status;
  error: string | null;
  /** Failure of the most recent background refresh, while usable data is still shown. */
  refreshError: string | null;
  /** True while a refresh is in flight (initial load excluded). */
  refreshing: boolean;
  /** Refetch the dashboard. Resolves true when the refresh succeeded. */
  reload: () => Promise<boolean>;

  doctor: ApiDashboard["doctor"] | null;
  today: string | null;
  counts: ApiDashboard["counts"];
  statusSplit: ApiDashboard["statusSplit"];
  clinicalAttention: ApiDashboard["clinicalAttention"];
  pendingTasks: ApiDashboard["pendingTasks"];
  recentPatients: ApiDashboard["recentPatients"];
  /** Server-selected next appointment, or null when the server has none. */
  nextAppointment: ApiTodayAppointment | null;

  appointments: PortalAppointment[];
  patients: Record<string, PortalPatient>;
  statusFor: (appointment: PortalAppointment) => DoctorAppointmentStatus;
  activeAppointmentId: string | null;
  startConsultation: (appointmentId: string) => Promise<boolean>;
  completeConsultation: (appointmentId: string) => Promise<boolean>;
  isDemoState: boolean;
};

const EMPTY_COUNTS = {
  todaysAppointments: 0,
  waitingPatients: 0,
  pendingReports: 0,
  followUps: 0,
};

const DoctorWorkspaceContext = createContext<DoctorWorkspaceValue | null>(null);

export function useDoctorWorkspace(): DoctorWorkspaceValue {
  const value = useContext(DoctorWorkspaceContext);
  if (!value) {
    throw new Error("useDoctorWorkspace must be used inside <DoctorWorkspaceProvider>");
  }
  return value;
}

export function DoctorWorkspaceProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<ApiDashboard | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [activeAppointmentId, setActiveAppointmentId] = useState<string | null>(null);
  const mounted = useRef(true);
  const hasData = useRef(false);
  const loadInFlight = useRef(false);
  const initialLoadStarted = useRef(false);
  const actionInFlight = useRef<Record<string, boolean>>({});

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async (): Promise<boolean> => {
    // Never overlap dashboard requests: a slow response must not race a newer one.
    if (loadInFlight.current) return false;
    loadInFlight.current = true;
    if (hasData.current) setRefreshing(true);
    try {
      const payload = await doctorApi.getDashboard();
      if (!mounted.current) return false;
      hasData.current = true;
      setData(payload);
      setError(null);
      setRefreshError(null);
      setStatus("ready");
      return true;
    } catch (err) {
      if (!mounted.current) return false;
      const message = messageFor(err, "Your workspace could not be loaded.");
      if (hasData.current) {
        // Keep the last good snapshot; only flag that the refresh failed.
        setRefreshError(message);
      } else {
        setError(message);
        setStatus("error");
      }
      return false;
    } finally {
      loadInFlight.current = false;
      if (mounted.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // Strict mode re-runs mount effects in development; fetch the snapshot once.
    if (initialLoadStarted.current) return;
    initialLoadStarted.current = true;
    void load();
  }, [load]);

  const appointments = useMemo(
    () => (data ? data.todayAppointments.map(toPortalAppointment) : []),
    [data],
  );

  const patients = useMemo(() => {
    const map: Record<string, PortalPatient> = {};
    for (const row of data?.todayAppointments ?? []) {
      map[row.patientId] = toPortalPatient({
        id: row.patientId,
        reference: row.patientReference,
        name: row.patientName,
        email: "",
        phone: null,
        age: row.age,
        gender: row.gender,
        primaryCondition: null,
        conditionGroup: null,
        firstVisit: null,
        lastVisit: null,
        nextFollowUp: null,
        visits: 0,
      });
    }
    return map;
  }, [data]);

  const statusFor = useCallback(
    (appointment: PortalAppointment) => appointment.status,
    [],
  );

  const startConsultation = useCallback(
    async (appointmentId: string) => {
      // A double click must not send two start transitions.
      if (actionInFlight.current[appointmentId]) return false;
      actionInFlight.current[appointmentId] = true;
      try {
        await doctorApi.startAppointment(appointmentId);
        // Starting the appointment is not the same as starting the clinical
        // encounter. Move the consultation to in_progress too, so the
        // workspace does not ask the doctor to start the visit twice.
        try {
          const payload = await doctorApi.listConsultations({ appointmentId });
          const consultation = payload.consultations[0];
          if (consultation && consultation.status === "scheduled") {
            await doctorApi.startConsultation(consultation.id);
          }
        } catch {
          // The appointment transition already succeeded; the consultation
          // page reports any remaining state.
        }
        setActiveAppointmentId(appointmentId);
        await load();
        return true;
      } catch (err) {
        setError(messageFor(err, "The consultation could not be started."));
        return false;
      } finally {
        actionInFlight.current[appointmentId] = false;
      }
    },
    [load],
  );

  const completeConsultation = useCallback(
    async (appointmentId: string) => {
      if (actionInFlight.current[appointmentId]) return false;
      actionInFlight.current[appointmentId] = true;
      try {
        await doctorApi.completeAppointment(appointmentId);
        setActiveAppointmentId((current) => (current === appointmentId ? null : current));
        await load();
        return true;
      } catch (err) {
        setError(messageFor(err, "The consultation could not be completed."));
        return false;
      } finally {
        actionInFlight.current[appointmentId] = false;
      }
    },
    [load],
  );

  const value = useMemo<DoctorWorkspaceValue>(
    () => ({
      status,
      error,
      refreshError,
      refreshing,
      reload: load,
      doctor: data?.doctor ?? null,
      today: data?.today ?? null,
      counts: data?.counts ?? EMPTY_COUNTS,
      statusSplit: data?.statusSplit ?? [],
      clinicalAttention: data?.clinicalAttention,
      pendingTasks: data?.pendingTasks ?? [],
      recentPatients: data?.recentPatients ?? [],
      nextAppointment: data?.nextAppointment ?? null,
      appointments,
      patients,
      statusFor,
      activeAppointmentId,
      startConsultation,
      completeConsultation,
      isDemoState: false,
    }),
    [
      status,
      error,
      refreshError,
      refreshing,
      load,
      data,
      appointments,
      patients,
      statusFor,
      activeAppointmentId,
      startConsultation,
      completeConsultation,
    ],
  );

  return (
    <DoctorWorkspaceContext.Provider value={value}>{children}</DoctorWorkspaceContext.Provider>
  );
}
