"use client";

import { useAuth } from "@/lib/auth-context";
import { formatPersonName } from "@/lib/format";
import { useDashboard } from "@/lib/receptionist/hooks";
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
  const { data, status, error, reload } = useDashboard();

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

      <ReceptionHero />
      <StatRow stats={stats} loading={loading} />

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

      <p className="mt-3 text-[11.5px] text-[#9AA9B8] dark:text-foreground-muted">
        {loading
          ? "Loading the front desk from the database…"
          : "Counters, today's schedule and the queue are read from the database. Status changes are saved to the server."}
      </p>
    </div>
  );
}
