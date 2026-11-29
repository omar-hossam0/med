"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Download } from "lucide-react";
import { downloadCsv } from "@/lib/csv";
import {
  AI_RANGE_OPTIONS,
  formatRangeLabel,
  type AiRangeKey,
  type AiReport,
} from "@/lib/admin/aiMonitoring";
import { AiMonitoringKpis } from "./AiMonitoringKpis";
import { ReportsOverviewChart } from "./ReportsOverviewChart";
import {
  ProcessingHealthPanel,
  RecentActivityPanel,
  TopDoctorsPanel,
} from "./MonitoringPanels";
import { ReportsTable } from "./ReportsTable";
import { ReportDetailsDrawer } from "./ReportDetailsDrawer";
import { ActivityDrawer } from "./ActivityDrawer";
import {
  AiMonitoringGate,
  AiMonitoringProvider,
  useAiMonitoring,
} from "./AiMonitoringProvider";
import { RevealOnScroll } from "@/components/motion/RevealOnScroll";
import { LiveChip, RangeSelect } from "./ui";

type DrawerTab = "details" | "timeline";

export function AiMonitoring() {
  return (
    <AiMonitoringProvider>
      <AiMonitoringGate>
        <AiMonitoringContent />
      </AiMonitoringGate>
    </AiMonitoringProvider>
  );
}

function AiMonitoringContent() {
  const {
    range,
    setRange,
    chartRange,
    setChartRange,
    doctorRange,
    setDoctorRange,
    summary,
    previous,
    health,
    reports,
    reportsTruncated,
    series,
    ranking,
    activities,
    refreshing,
  } = useAiMonitoring();

  const [toast, setToast] = useState<string | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<DrawerTab>("details");
  const [selectedReport, setSelectedReport] = useState<AiReport | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2800);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const handleRangeChange = (next: AiRangeKey) => {
    setRange(next);
    setChartRange(next);
    setDetailsOpen(false);
  };

  const openReport = (report: AiReport, tab: DrawerTab) => {
    setSelectedReport(report);
    setDrawerTab(tab);
    setDetailsOpen(true);
  };

  const exportReport = () => {
    const rows: (string | number)[][] = [
      ["Medora AI Reports Monitoring — Operational Export"],
      ["Reporting period", formatRangeLabel(range)],
      ["Data source", "Admin operational API (/api/admin/ai/*)"],
      ["Exported at", new Date().toISOString()],
      [],
      ["Summary"],
      ["Generated report records", summary.total],
      ["Awaiting doctor review", summary.awaiting],
      ["Approved by doctors", summary.approved],
      ["Processing failures", summary.failures],
      ["Draft / other workflow records", summary.drafts],
      ["Successful jobs", summary.successes],
      ["Average processing time (seconds)", health.averageSeconds],
      [
        "Success rate",
        health.successRate === null ? "No completed jobs" : `${health.successRate.toFixed(1)}%`,
      ],
      ["Queue length", health.queueLength],
      [],
      ["Daily metrics"],
      ["Date", "Generated", "Approved", "Awaiting Review", "Failed"],
      ...series.map((point) => [
        point.fullLabel,
        point.generated,
        point.approved,
        point.awaiting,
        point.failed,
      ]),
      [],
      ["Doctor activity (AI-assisted report volume)"],
      ["Doctor", "Department", "Reports"],
      ...ranking.map((entry) => [entry.doctor.name, entry.doctor.department, entry.count]),
    ];

    downloadCsv(`medora-ai-monitoring-${range}.csv`, rows);
    setToast("Operational export downloaded — nonclinical metrics only");
  };

  return (
    <div className="min-w-0 space-y-3">
      {/* Page header */}
      <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground">
              AI Reports Monitoring
            </h1>
            <LiveChip />
          </div>
          <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-[#7A8B9C] dark:text-foreground-muted">
            Monitor AI-generated medical reports, track processing status, and ensure smooth
            operation of the AI system.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <RangeSelect
            value={range}
            options={AI_RANGE_OPTIONS}
            onChange={handleRangeChange}
            label="Reporting period"
            display={formatRangeLabel(range)}
            icon={CalendarDays}
          />
          <button
            type="button"
            onClick={exportReport}
            title="Download nonclinical operational metrics as a CSV"
            className="inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-[#0A9189] dark:bg-primary px-3.5 text-[12px] font-semibold text-white dark:text-primary-foreground shadow-sm transition hover:bg-[#087F78] dark:hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-[#0A9189]/30"
          >
            <Download size={14} />
            Export Report
          </button>
        </div>
      </div>

      {refreshing && (
        <p className="text-[11.5px] text-[#9AA9B8] dark:text-foreground-muted" role="status">
          Refreshing the selected period…
        </p>
      )}

      <RevealOnScroll y={14}>
        <AiMonitoringKpis
          summary={summary}
          previous={previous}
          serviceState={health.state}
        />
      </RevealOnScroll>

      <RevealOnScroll
        y={16}
        className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_268px]"
      >
        <div className="min-w-0 space-y-3">
          <ReportsOverviewChart
            series={series}
            range={chartRange}
            onRangeChange={setChartRange}
          />
          <ReportsTable
            periodReports={reports}
            range={range}
            onRangeChange={handleRangeChange}
            onView={openReport}
            onNotify={setToast}
            truncated={reportsTruncated}
          />
        </div>

        <div className="min-w-0 space-y-3">
          <ProcessingHealthPanel health={health} />
          <RecentActivityPanel
            activities={activities}
            onSeeAll={() => setActivityOpen(true)}
          />
          <TopDoctorsPanel
            ranking={ranking}
            range={doctorRange}
            onRangeChange={setDoctorRange}
          />
        </div>
      </RevealOnScroll>

      <ReportDetailsDrawer
        report={selectedReport}
        open={detailsOpen}
        initialTab={drawerTab}
        onClose={() => setDetailsOpen(false)}
      />
      <ActivityDrawer
        open={activityOpen}
        onClose={() => setActivityOpen(false)}
        activities={activities}
      />

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-none fixed bottom-6 left-1/2 z-[200] -translate-x-1/2 rounded-full bg-[#0F2D4A] dark:bg-surface-elevated dark:border dark:border-border-strong px-4 py-2 text-[12.5px] font-medium text-white shadow-pop"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
