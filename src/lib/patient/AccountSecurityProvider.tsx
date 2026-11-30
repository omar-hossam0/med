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
import {
  accountSecurityApi,
  describeApiError,
  type AccountSession,
  type SecurityStatus,
} from "@/lib/api/patient";

/**
 * Shared account-security state for the patient portal.
 *
 * One source of truth for the Privacy & Security card, which is rendered on
 * both Profile and Settings. A change made from either page updates this
 * provider, so the other page reflects it immediately without a reload.
 *
 * Keyed to the authenticated user id: switching accounts drops every cached
 * value, so one patient's sessions can never render for another.
 */
type AccountSecurityContextValue = {
  status: SecurityStatus | null;
  sessions: AccountSession[];
  loading: boolean;
  error: { message: string; status?: number; code?: string } | null;
  refresh: () => Promise<void>;
};

const AccountSecurityContext = createContext<AccountSecurityContextValue | null>(null);

export function AccountSecurityProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;

  const [status, setStatus] = useState<SecurityStatus | null>(null);
  const [sessions, setSessions] = useState<AccountSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<AccountSecurityContextValue["error"]>(null);

  const requestId = useRef(0);

  const refresh = useCallback(async () => {
    if (!userId) {
      setStatus(null);
      setSessions([]);
      setLoading(false);
      return;
    }

    const id = ++requestId.current;
    setLoading(true);
    try {
      const [statusRes, sessionsRes] = await Promise.all([
        accountSecurityApi.getStatus(),
        accountSecurityApi.listSessions(),
      ]);
      if (id !== requestId.current) return;
      setStatus(statusRes.security);
      setSessions(sessionsRes.sessions);
      setError(null);
    } catch (err) {
      if (id !== requestId.current) return;
      const info = describeApiError(err);
      setError({ message: info.message, status: info.status, code: info.code });
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [userId]);

  // Reset on identity change so nothing leaks between accounts.
  useEffect(() => {
    setStatus(null);
    setSessions([]);
    setError(null);
    void refresh();
  }, [refresh]);

  const value = useMemo(
    () => ({ status, sessions, loading, error, refresh }),
    [status, sessions, loading, error, refresh],
  );

  return (
    <AccountSecurityContext.Provider value={value}>
      {children}
    </AccountSecurityContext.Provider>
  );
}

export function useAccountSecurity(): AccountSecurityContextValue {
  const context = useContext(AccountSecurityContext);
  if (!context) {
    throw new Error("useAccountSecurity must be used inside AccountSecurityProvider");
  }
  return context;
}
