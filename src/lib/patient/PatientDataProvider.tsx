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
import { useAuth } from "@/lib/auth-context";
import { useVisibleInterval } from "@/lib/hooks/useVisibleInterval";
import {
  describeApiError,
  notificationApi,
  patientApi,
  type PatientDashboard,
  type PatientNotification,
  type PatientProfile,
} from "@/lib/api/patient";

/**
 * Session-scoped patient data.
 *
 * Holds the three resources that several pages share — profile, dashboard and
 * notifications — so the topbar, the home dashboard and the profile surfaces
 * always agree without each re-fetching. Everything is keyed to the
 * authenticated user id: when the identity changes (logout, account switch) the
 * cached values are dropped, so one patient's data can never render for another.
 *
 * No value is ever seeded from mock data. A failed request leaves the field
 * `null` and exposes `error`.
 */
type PatientData = {
  profile: PatientProfile | null;
  dashboard: PatientDashboard | null;
  notifications: PatientNotification[];
  unreadCount: number;
};

type PatientContextValue = PatientData & {
  loading: boolean;
  error: { message: string; code?: string; status?: number; isSession: boolean } | null;
  /** Re-fetch profile + dashboard + notifications. */
  refresh: () => void;
  /** Re-fetch only the dashboard (counters change after every mutation). */
  refreshDashboard: () => void;
  /** Re-fetch only notifications. */
  refreshNotifications: () => void;
  /** Apply a read-state change locally after the server confirms it. */
  applyNotificationRead: (id: string) => void;
  setProfile: (profile: PatientProfile) => void;
};

const PatientContext = createContext<PatientContextValue | null>(null);

export function PatientDataProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [profile, setProfileState] = useState<PatientProfile | null>(null);
  const [dashboard, setDashboard] = useState<PatientDashboard | null>(null);
  const [notifications, setNotifications] = useState<PatientNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<PatientContextValue["error"]>(null);

  const requestId = useRef(0);
  const notificationGeneration = useRef(0);
  const notificationBusy = useRef(false);

  const loadAll = useCallback(async () => {
    if (!userId) {
      setProfileState(null);
      setDashboard(null);
      setNotifications([]);
      setUnreadCount(0);
      setLoading(false);
      return;
    }

    const id = ++requestId.current;
    const notificationId = ++notificationGeneration.current;
    setLoading(true);
    try {
      const [profileRes, dashboardRes, notificationRes] = await Promise.all([
        patientApi.getProfile(),
        patientApi.getDashboard(),
        notificationApi.list({ limit: 10 }),
      ]);
      if (id !== requestId.current) return;
      setProfileState(profileRes.profile);
      setDashboard(dashboardRes.dashboard);
      if (notificationId === notificationGeneration.current) {
        setNotifications(notificationRes.notifications);
        setUnreadCount(notificationRes.unreadCount);
      }
      setError(null);
    } catch (err) {
      if (id !== requestId.current) return;
      setError(describeApiError(err));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [userId]);

  // Re-run whenever the identity changes, and drop cached data immediately so a
  // stale patient identity can never flash after an account switch.
  useEffect(() => {
    notificationGeneration.current += 1;
    notificationBusy.current = false;
    setProfileState(null);
    setDashboard(null);
    setNotifications([]);
    setUnreadCount(0);
    setError(null);
    void loadAll();
  }, [loadAll]);

  const refreshDashboard = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await patientApi.getDashboard();
      setDashboard(res.dashboard);
    } catch {
      // A background refresh failure must not blank the page; the next
      // explicit load surfaces the error.
    }
  }, [userId]);

  const refreshNotifications = useCallback(async () => {
    if (!userId || notificationBusy.current) return;
    notificationBusy.current = true;
    const generation = ++notificationGeneration.current;
    try {
      const res = await notificationApi.list({ limit: 10 });
      if (generation !== notificationGeneration.current) return;
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      /* keep the last known state */
    } finally {
      notificationBusy.current = false;
    }
  }, [userId]);

  useVisibleInterval(refreshNotifications, 30_000, Boolean(userId));
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void refreshNotifications(); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refreshNotifications]);

  const applyNotificationRead = useCallback((id: string) => {
    notificationGeneration.current += 1;
    setNotifications((current) =>
      current.map((item) =>
        item.id === id ? { ...item, status: "read", readAt: new Date().toISOString() } : item,
      ),
    );
    setUnreadCount((count) => Math.max(0, count - 1));
  }, []);

  const value = useMemo<PatientContextValue>(
    () => ({
      profile,
      dashboard,
      notifications,
      unreadCount,
      loading,
      error,
      refresh: () => void loadAll(),
      refreshDashboard: () => void refreshDashboard(),
      refreshNotifications: () => void refreshNotifications(),
      applyNotificationRead,
      setProfile: setProfileState,
    }),
    [
      profile,
      dashboard,
      notifications,
      unreadCount,
      loading,
      error,
      loadAll,
      refreshDashboard,
      refreshNotifications,
      applyNotificationRead,
    ],
  );

  return <PatientContext.Provider value={value}>{children}</PatientContext.Provider>;
}

export function usePatientData(): PatientContextValue {
  const context = useContext(PatientContext);
  if (!context) {
    throw new Error("usePatientData must be used inside PatientDataProvider");
  }
  return context;
}
