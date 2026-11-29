"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { ApiError } from "@/lib/api/admin";
import { adminExtraApi } from "@/lib/api/adminExtra";
import type { AdminOverview } from "@/lib/admin/overview";

type Status = "loading" | "ready" | "error";

type OverviewContextValue = {
  data: AdminOverview | null;
  status: Status;
  error: string | null;
  reload: () => void;
};

const OverviewContext = createContext<OverviewContextValue | undefined>(undefined);

export function AdminOverviewProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setStatus("loading");
    setError(null);
    try {
      const response = await adminExtraApi.getDashboard();
      setData(response);
      setStatus("ready");
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "The overview could not be loaded.",
      );
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const value = useMemo(
    () => ({ data, status, error, reload: () => void load() }),
    [data, status, error, load],
  );

  return (
    <OverviewContext.Provider value={value}>{children}</OverviewContext.Provider>
  );
}

export function useAdminOverview() {
  const context = useContext(OverviewContext);
  if (!context) {
    throw new Error("useAdminOverview must be used within AdminOverviewProvider");
  }
  return context;
}

/** For components rendered only after the gate has confirmed data exists. */
export function useAdminOverviewData(): AdminOverview {
  const { data } = useAdminOverview();
  if (!data) {
    throw new Error("Admin overview data is not available yet");
  }
  return data;
}

function Block({ className }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-2xl border border-line bg-surface-subtle ${className ?? ""}`}
    />
  );
}

function OverviewSkeleton() {
  return (
    <div
      className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_268px]"
      aria-busy="true"
      aria-label="Loading the administration overview"
    >
      <div className="min-w-0 space-y-3">
        <Block className="h-[176px]" />
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {Array.from({ length: 5 }).map((_, index) => (
            <Block key={index} className="h-[92px]" />
          ))}
        </div>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <Block className="h-[300px]" />
          <Block className="h-[300px]" />
        </div>
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
          <Block className="h-[220px]" />
          <Block className="h-[220px]" />
        </div>
      </div>
      <div className="space-y-3">
        <Block className="h-[46px]" />
        <Block className="h-[220px]" />
        <Block className="h-[150px]" />
        <Block className="h-[170px]" />
      </div>
    </div>
  );
}

function OverviewError({
  message,
  onRetry,
}: {
  message: string | null;
  onRetry: () => void;
}) {
  return (
    <div className="rounded-2xl border border-line bg-white p-8 text-center shadow-soft dark:bg-surface">
      <span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-[#FDECEF] text-[#E5484D] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]">
        <AlertTriangle size={20} aria-hidden />
      </span>
      <p className="mt-3 text-[14px] font-semibold text-[#0F2D4A] dark:text-foreground">
        The overview is unavailable
      </p>
      <p className="mx-auto mt-1 max-w-md text-[12.5px] leading-relaxed text-[#7A8B9C] dark:text-foreground-muted">
        {message ?? "The request could not be completed."}
      </p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 inline-flex h-9 items-center gap-2 rounded-xl bg-[#0A9189] px-4 text-[12px] font-semibold text-white transition hover:bg-[#087F78] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
      >
        <RefreshCw size={13} aria-hidden />
        Try again
      </button>
    </div>
  );
}

/**
 * Renders the real page only when the payload exists, so every child can use
 * `useAdminOverviewData()` without null checks.
 */
export function AdminOverviewGate({ children }: { children: ReactNode }) {
  const { status, error, reload } = useAdminOverview();

  if (status === "loading") return <OverviewSkeleton />;
  if (status === "error") return <OverviewError message={error} onRetry={reload} />;
  return <>{children}</>;
}
