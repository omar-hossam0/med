"use client";

import { useAuth } from "@/lib/auth-context";
import { formatPersonName } from "@/lib/format";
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
 * Every number on this page comes from `overview-preview-data` — synthetic
 * design data, not a database read.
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

      <ReceptionHero />
      <StatRow />

      <div className="mt-3.5 grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-[1.72fr_0.92fr_1fr]">
        <div id="appointments" className="min-w-0 lg:col-span-2 xl:col-span-1">
          <AppointmentsCard />
        </div>
        <div id="waiting-queue" className="min-w-0">
          <WaitingQueueCard />
        </div>
        <div className="min-w-0">
          <ActivityCard />
        </div>
      </div>

      <div className="mt-3.5 grid grid-cols-1 gap-3 xl:grid-cols-[1.55fr_1fr]">
        <DoctorsAvailabilityCard />
        <FrontDeskTasksCard />
      </div>
    </div>
  );
}
