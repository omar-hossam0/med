"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { ApiError } from "@/lib/api/admin";
import { adminExtraApi } from "@/lib/api/adminExtra";
import type {
  AiRangeKey,
  AiReport,
  AiServiceHealth,
  AiSummary,
  DailyPoint,
  DoctorRanking,
  OperationalActivity,
} from "@/lib/admin/aiMonitoring";

type Status = "loading" | "ready" | "error";

/** Neutral values so a partially loaded payload can still be rendered. */
const EMPTY_SUMMARY: AiSummary = {
  total: 0,
  approved: 0,
  awaiting: 0,
  failures: 0,
  drafts: 0,
  successes: 0,
  queued: 0,
  processing: 0,
  averageSeconds: 0,
  successRate: null,
};

const EMPTY_HEALTH: AiServiceHealth = {
  state: "unknown",
  averageSeconds: 0,
  successRate: null,
  failedLast24h: 0,
  queueLength: 0,
  lastUpdated: new Date(0).toISOString(),
  successes: 0,
  failures: 0,
  queued: 0,
  processing: 0,
};

type ReportsPayload = {
  reports: AiReport[];
  total: number;
  /** True when the API holds more rows than the client safety cap. */
  truncated: boolean;
};

type AiMonitoringContextValue = {
  range: AiRangeKey;
  setRange: (range: AiRangeKey) => void;
  chartRange: AiRangeKey;
  setChartRange: (range: AiRangeKey) => void;
  doctorRange: AiRangeKey;
  setDoctorRange: (range: AiRangeKey) => void;

  summary: AiSummary;
  previous: AiSummary;
  health: AiServiceHealth;
  reports: AiReport[];
  reportsTotal: number;
  reportsTruncated: boolean;
  series: DailyPoint[];
  ranking: DoctorRanking[];
  activities: OperationalActivity[];

  status: Status;
  error: string | null;
  refreshing: boolean;
  reload: () => void;
};

const AiMonitoringContext = createContext<AiMonitoringContextValue | undefined>(
  undefined,
);

function messageFor(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.errors && error.errors.length > 0) return error.errors[0].message;
    return error.message;
  }
  return fallback;
}

/**
 * Runs `load` whenever its identity changes (i.e. when the selected range
 * changes) and keeps the previous payload visible while the next one is in
 * flight, so changing a range never blanks the page.
 */
function useResource<T>(load: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("loading");
  const hasData = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    load().then(
      (value) => {
        if (cancelled) return;
        hasData.current = true;
        setData(value);
        setStatus("ready");
      },
      (err) => {
        if (cancelled) return;
        setError(messageFor(err, "The monitoring data could not be loaded."));
        // A failed refresh keeps the last good payload on screen.
        setStatus(hasData.current ? "ready" : "error");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [load]);

  return { data, status, error };
}

/**
 * Reads every `/api/admin/ai/*` resource the page needs.
 *
 * The table, the KPI row and the health panel follow `range`; the overview
 * chart and the doctor ranking each have their own period selector, so they
 * are loaded independently and only refetch when their own range changes.
 */
export function AiMonitoringProvider({ children }: { children: ReactNode }) {
  const [range, setRange] = useState<AiRangeKey>("30d");
  const [chartRange, setChartRange] = useState<AiRangeKey>("30d");
  const [doctorRange, setDoctorRange] = useState<AiRangeKey>("30d");
  const [nonce, setNonce] = useState(0);

  const loadSummary = useCallback(
    () => adminExtraApi.getAiSummary(range),
    // `nonce` forces a refetch on retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [range, nonce],
  );

  const loadHealth = useCallback(
    () => adminExtraApi.getAiHealth(range),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [range, nonce],
  );

  /**
   * The reports endpoint caps a page at 200 rows, so the full period is read
   * with an offset loop. 2,000 rows is a hard client cap: beyond that the
   * table shows a truncation notice instead of silently dropping records.
   */
  const loadReports = useCallback(async (): Promise<ReportsPayload> => {
    const pageSize = 200;
    const cap = 2000;
    const collected: AiReport[] = [];
    let total = 0;
    let offset = 0;
    let hasMore = true;

    while (hasMore && collected.length < cap) {
      const response = await adminExtraApi.listAiReports({
        range,
        limit: pageSize,
        offset,
      });
      collected.push(...response.reports);
      total = response.pagination.total;
      hasMore = response.pagination.hasMore && response.reports.length > 0;
      offset += pageSize;
    }

    return { reports: collected, total, truncated: collected.length < total };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range, nonce]);

  const loadSeries = useCallback(
    () => adminExtraApi.getAiDailySeries(chartRange),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [chartRange, nonce],
  );

  const loadRanking = useCallback(
    () => adminExtraApi.getAiDoctorRanking(doctorRange),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [doctorRange, nonce],
  );

  const loadActivities = useCallback(
    () => adminExtraApi.getAiActivities(50),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nonce],
  );

  const summaryResource = useResource(loadSummary);
  const healthResource = useResource(loadHealth);
  const reportsResource = useResource(loadReports);
  const seriesResource = useResource(loadSeries);
  const rankingResource = useResource(loadRanking);
  const activitiesResource = useResource(loadActivities);

  const reload = useCallback(() => setNonce((current) => current + 1), []);

  const error =
    summaryResource.error ??
    reportsResource.error ??
    healthResource.error ??
    seriesResource.error ??
    rankingResource.error ??
    activitiesResource.error;

  const status: Status =
    summaryResource.status === "error" ||
    reportsResource.status === "error" ||
    healthResource.status === "error"
      ? "error"
      : summaryResource.status === "ready" &&
          reportsResource.status === "ready" &&
          healthResource.status === "ready"
        ? "ready"
        : "loading";

  const refreshing =
    status === "ready" &&
    (summaryResource.status === "loading" ||
      reportsResource.status === "loading" ||
      healthResource.status === "loading");

  const value = useMemo<AiMonitoringContextValue>(
    () => ({
      range,
      setRange,
      chartRange,
      setChartRange,
      doctorRange,
      setDoctorRange,

      summary: summaryResource.data?.summary ?? EMPTY_SUMMARY,
      previous: summaryResource.data?.previous ?? EMPTY_SUMMARY,
      health: healthResource.data?.health ?? EMPTY_HEALTH,
      reports: reportsResource.data?.reports ?? [],
      reportsTotal: reportsResource.data?.total ?? 0,
      reportsTruncated: reportsResource.data?.truncated ?? false,
      series: seriesResource.data?.series ?? [],
      ranking: rankingResource.data?.ranking ?? [],
      activities: activitiesResource.data?.activities ?? [],

      status,
      error,
      refreshing,
      reload,
    }),
    [
      range,
      chartRange,
      doctorRange,
      summaryResource.data,
      healthResource.data,
      reportsResource.data,
      seriesResource.data,
      rankingResource.data,
      activitiesResource.data,
      status,
      error,
      refreshing,
      reload,
    ],
  );

  return (
    <AiMonitoringContext.Provider value={value}>
      {children}
    </AiMonitoringContext.Provider>
  );
}

export function useAiMonitoring() {
  const context = useContext(AiMonitoringContext);
  if (!context) {
    throw new Error("useAiMonitoring must be used within AiMonitoringProvider");
  }
  return context;
}

function Block({ className }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-2xl border border-line bg-surface-subtle ${className ?? ""}`}
    />
  );
}

function MonitoringSkeleton() {
  return (
    <div className="min-w-0 space-y-3" aria-busy="true" aria-label="Loading AI monitoring">
      <Block className="h-[76px]" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Block key={index} className="h-[92px]" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_268px]">
        <div className="space-y-3">
          <Block className="h-[320px]" />
          <Block className="h-[420px]" />
        </div>
        <div className="space-y-3">
          <Block className="h-[260px]" />
          <Block className="h-[200px]" />
          <Block className="h-[220px]" />
        </div>
      </div>
    </div>
  );
}

function MonitoringError({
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
        AI monitoring is unavailable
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

/** Renders the page only once the period payload exists. */
export function AiMonitoringGate({ children }: { children: ReactNode }) {
  const { status, error, reload } = useAiMonitoring();
  if (status === "loading") return <MonitoringSkeleton />;
  if (status === "error") return <MonitoringError message={error} onRetry={reload} />;
  return <>{children}</>;
}
