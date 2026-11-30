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
import { doctorApi, messageFor, type ApiDashboard } from "@/lib/api/doctor";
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
 * payload arrives, and a failed load keeps `error` set instead of falling back
 * to fixtures.
 */

type Status = "loading" | "ready" | "error";

type DoctorWorkspaceValue = {
  status: Status;
  error: string | null;
  reload: () => Promise<void>;

  doctor: ApiDashboard["doctor"] | null;
  today: string | null;
  counts: ApiDashboard["counts"];
  statusSplit: ApiDashboard["statusSplit"];
  pendingTasks: ApiDashboard["pendingTasks"];
  recentPatients: ApiDashboard["recentPatients"];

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
  const [activeAppointmentId, setActiveAppointmentId] = useState<string | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    try {
      const payload = await doctorApi.getDashboard();
      if (!mounted.current) return;
      setData(payload);
      setError(null);
      setStatus("ready");
    } catch (err) {
      if (!mounted.current) return;
      setError(messageFor(err, "Your workspace could not be loaded."));
      setStatus("error");
    }
  }, []);

  useEffect(() => {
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
      }
    },
    [load],
  );

  const completeConsultation = useCallback(
    async (appointmentId: string) => {
      try {
        await doctorApi.completeAppointment(appointmentId);
        setActiveAppointmentId((current) => (current === appointmentId ? null : current));
        await load();
        return true;
      } catch (err) {
        setError(messageFor(err, "The consultation could not be completed."));
        return false;
      }
    },
    [load],
  );

  const value = useMemo<DoctorWorkspaceValue>(
    () => ({
      status,
      error,
      reload: load,
      doctor: data?.doctor ?? null,
      today: data?.today ?? null,
      counts: data?.counts ?? EMPTY_COUNTS,
      statusSplit: data?.statusSplit ?? [],
      pendingTasks: data?.pendingTasks ?? [],
      recentPatients: data?.recentPatients ?? [],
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
