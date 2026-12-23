"use client";

import { useAuth } from "@/lib/auth-context";
import { formatPersonName } from "@/lib/format";
import { useDashboard } from "@/lib/receptionist/hooks";
import Link from "next/link";
import {
  ActivityCard,
  AppointmentsCard,
  DoctorsAvailabilityCard,
  FrontDeskTasksCard,
  ReceptionHero,
  StatRow,
  WaitingQueueCard,
} from "@/components/receptionist/overview/OverviewSections";

/**
 * Receptionist Overview.
 *
 * Composition follows the approved reference top to bottom: greeting, hero,
 * four statistics, the three operational cards, then doctors and quick tasks.
 *
 * Every number comes from `GET /api/staff/dashboard`. The four queue buckets are
 * mutually exclusive on the server, so they always sum to today's live visits.
 */

function greeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export default function ReceptionistOverviewPage() {
  const { user } = useAuth();
  const name = formatPersonName(user?.full_name) || "there";
  const { data, status, error, reload, updatedAt } = useDashboard();

  const loading = status === "loading";
  const stats = data?.stats ?? [];
  const queue = data?.queue ?? [];
  const today = data?.todayAppointments ?? [];
  const activity = data?.activity ?? [];
  const doctors = data?.doctors ?? [];

  return (
    <div className="mx-auto w-full max-w-[1440px]">
      <header className="px-0.5">
        <h1 className="text-[19px] font-bold tracking-[-0.01em] text-[#0F2D4A] dark:text-foreground sm:text-[21px]">
          {greeting()}, {name}
        </h1>
        <p className="mt-0.5 text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">
          Here&rsquo;s what&rsquo;s happening at the front desk today.
        </p>
      </header>

      {status === "error" ? (
        <div
          role="alert"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F3C9CF] bg-[#FDECEF] px-3.5 py-2.5 dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15"
        >
          <p className="text-[12.5px] text-[#9B2C3A] dark:text-[#FFC9D1]">
            {error ?? "The front desk overview could not be loaded."}
          </p>
          <button
            type="button"
            onClick={() => void reload()}
            className="h-8 rounded-lg border border-[#E5A7B0] px-3 text-[12px] font-semibold text-[#9B2C3A] transition hover:bg-white/60 dark:border-[#E5484D]/50 dark:text-[#FFC9D1] dark:hover:bg-[#E5484D]/20"
          >
            Retry
          </button>
        </div>
      ) : null}

      <section className="mt-4 rounded-2xl border border-border bg-surface p-4" aria-labelledby="attention-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="attention-heading" className="text-base font-semibold text-foreground">Requires Attention</h2>
          <button type="button" onClick={() => void reload()} className="rounded-full border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-surface-hover">Refresh</button>
        </div>
        {updatedAt && <p className="mt-1 text-xs text-foreground-secondary">Last updated {new Date(updatedAt).toLocaleTimeString(undefined, { timeZone: data?.timezone })}{status === "error" ? " · showing last successful snapshot" : ""}</p>}
        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {[
            ["Ready to confirm", data?.attention.readyToConfirm, "/receptionist/appointments?tab=ai-scheduling&status=ready_to_confirm"],
            ["Requests with selected time", data?.attention.fixed, "/receptionist/appointments?tab=pending&request_mode=fixed"],
            ["Flexible requests", data?.attention.flexible, "/receptionist/appointments?tab=pending&request_mode=flexible"],
            ["Awaiting doctor review", data?.attention.awaitingReview, "/receptionist/appointments?tab=ai-scheduling&status=awaiting_review"],
            ["AI proposals needing attention", data?.attention.needsAttention, "/receptionist/appointments?tab=ai-scheduling&status=needs_attention"],
            ["Pending patient activation", data?.attention.invitations, "/receptionist/patients?status=pending_activation"],
            ["Follow-ups ready to book", data?.attention.followUps, "/receptionist/appointments?tab=followups&stage=ready_to_book"],
          ].map(([label, count, href]) => (
            <Link key={String(label)} href={String(href)} className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-border bg-surface-subtle p-3 text-sm font-medium text-foreground hover:bg-surface-hover">
              <span>{label}</span><span className="shrink-0 font-semibold tabular-nums" title={count === null ? "Count unavailable; refresh to retry" : undefined}>{count ?? "—"}</span>
            </Link>
          ))}
        </div>
        {data && Object.values(data.attention).some((count) => count === null) && <p role="status" className="mt-2 text-xs text-foreground-secondary">Some counts are unavailable. Refresh to retry.</p>}
      </section>
      <StatRow stats={stats} loading={loading} />
      <Link href="/receptionist/appointments?tab=today&status=confirmed" className="mt-3 flex items-center justify-between rounded-xl border border-border bg-surface p-3 font-medium text-foreground hover:bg-surface-hover"><span>Confirmed today · ready for arrival</span><span>{data?.confirmedToday ?? "—"}</span></Link>

      <div className="mt-3.5 grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-[1.72fr_0.92fr_1fr]">
        <div id="appointments" className="min-w-0 lg:col-span-2 xl:col-span-1">
          <AppointmentsCard appointments={today} loading={loading} />
        </div>
        <div id="waiting-queue" className="min-w-0">
          <WaitingQueueCard rows={queue} loading={loading} />
        </div>
        <div className="min-w-0">
          <ActivityCard items={activity} loading={loading} />
        </div>
      </div>

      <div className="mt-3.5 grid grid-cols-1 gap-3 xl:grid-cols-[1.55fr_1fr]">
        <DoctorsAvailabilityCard doctors={doctors} loading={loading} />
        <FrontDeskTasksCard />
      </div>
      <ReceptionHero />

      <p className="mt-3 text-[11.5px] text-[#9AA9B8] dark:text-foreground-muted">
        {loading
          ? "Loading the front desk from the database…"
          : "Counters, today's schedule and the queue are read from the database. Status changes are saved to the server."}
      </p>
    </div>
  );
}
