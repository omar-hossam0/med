"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useVisibleInterval } from "@/lib/hooks/useVisibleInterval";
import {
  ChevronRight,
  CalendarPlus,
  Pill,
  FlaskConical,
  FolderOpen,
  CalendarClock,
  CalendarCheck,
  ArrowRight,
  type LucideIcon,
  Stethoscope,
  Upload,
} from "lucide-react";
import { usePatientData } from "@/lib/patient/PatientDataProvider";
import { useResource } from "@/lib/patient/useResource";
import {
  describeApiError,
  patientApi,
  type AppointmentProposal,
  type FollowUp,
} from "@/lib/api/patient";
import { Avatar, StatusBadge } from "./ui";
import { EmptyPanel, ErrorPanel, InlineSkeleton, SectionSkeleton } from "./states";
import { cn } from "@/lib/cn";

const CARD =
  "flex h-full min-w-0 flex-col rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-4 shadow-[0_8px_26px_-22px_rgba(15,45,74,0.28)]";

/* ---------------- Recent Appointments ---------------- */
export function RecentAppointmentsCard() {
  const { dashboard, loading } = usePatientData();
  const appointments = dashboard?.recentAppointments ?? [];

  return (
    <div className={cn(CARD, "xl:col-span-5")}>
      <div className="flex items-center justify-between">
        <h3 className="text-[15px] font-semibold text-[#0F2D4A] dark:text-foreground">
          Recent Appointments
        </h3>
        <Link
          href="/patient/appointments"
          className="text-[12px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] transition hover:underline"
        >
          See All
        </Link>
      </div>

      {loading && !dashboard ? (
        <div className="mt-3">
          <SectionSkeleton rows={3} />
        </div>
      ) : appointments.length === 0 ? (
        <EmptyPanel
          className="mt-3 flex-1"
          icon={CalendarClock}
          title="No appointments yet"
          description="Once you request a visit it will appear here with its confirmation status."
        />
      ) : (
        <ul className="mt-1.5 flex-1">
          {appointments.map((appointment) => (
            <li
              key={appointment.id}
              className="border-b border-[#EEF4F4] dark:border-border last:border-0"
            >
              <Link
                href={`/patient/appointments?appointment=${encodeURIComponent(appointment.id)}`}
                className="flex w-full items-center gap-2.5 py-2.5 text-left transition hover:bg-[#FAFDFD] dark:hover:bg-surface-hover dark:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189]"
              >
                <Avatar name={appointment.doctor || "Doctor"} size={34} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {appointment.doctor || "Doctor"}
                  </span>
                  <span className="block truncate text-[12px] text-ink-muted">
                    {appointment.specialty}
                  </span>
                  <span className="mt-0.5 block truncate text-[10px] text-ink-muted sm:hidden">
                    {appointment.date} · {appointment.time}
                  </span>
                </span>
                <span className="hidden shrink-0 text-right sm:block">
                  <span className="block text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">
                    {appointment.date}
                  </span>
                  <span className="block text-[11.5px] text-ink-muted">
                    {appointment.time}
                  </span>
                </span>
                <StatusBadge status={appointment.statusLabel ?? appointment.status} />
                <ChevronRight size={13} className="shrink-0 text-ink-muted" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ---------------- Follow-ups (real recommendations + proposals) ---------------- */

const FOLLOW_UP_LABEL: Record<string, string> = {
  recommended: "Recommended",
  accepted: "Accepted",
  scheduling: "Slots proposed",
  scheduled: "Booked",
  completed: "Completed",
  declined: "Declined",
  cancelled: "Cancelled",
};

function formatSlot(iso: string | null, timeZone?: string) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone,
  });
}

export function FollowUpsCard() {
  const search = useSearchParams();
  const focusProposal = search.get("proposal");
  const focusFollowUp = search.get("followUp");
  const [reloadKey, setReloadKey] = useState(0);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const resource = useResource(
    () => patientApi.listFollowUps(),
    [reloadKey],
  );

  const followUps: FollowUp[] = resource.data?.followUps ?? [];
  const proposals: AppointmentProposal[] = resource.data?.proposals ?? [];
  const focused = focusFollowUp ?? proposals.find(proposal => proposal.id === focusProposal)?.followUpId;
  const hasFocus = Boolean(focusFollowUp || focusProposal);
  const [showAll, setShowAll] = useState(false);
  const reloadFollowUps = resource.reload;
  useEffect(() => { if (hasFocus) { setShowAll(true); reloadFollowUps(); } }, [focusFollowUp, focusProposal, hasFocus, reloadFollowUps]);
  useVisibleInterval(reloadFollowUps, 30_000, !resource.loading && followUps.some(item => !["completed", "cancelled", "declined"].includes(item.status)));
  const openProposals = proposals.filter(
    (proposal) => proposal.status === "proposed",
  );

  const select = async (proposal: AppointmentProposal) => {
    setSelectingId(proposal.id);
    setActionError(null);
    try {
      await patientApi.selectProposal(proposal.id);
      setReloadKey((value) => value + 1);
    } catch (err) {
      setActionError(describeApiError(err).message);
      resource.reload();
    } finally {
      setSelectingId(null);
    }
  };

  return (
    <div id="follow-up-plan" className={cn(CARD, "xl:col-span-4 scroll-mt-24")}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold text-[#0F2D4A] dark:text-foreground">
          Follow-up Plan
        </h3>
        {openProposals.length > 0 && (
          <span className="rounded-full bg-[#FFF6E5] px-2 py-[3px] text-[11px] font-semibold text-[#C77A0A] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]">
            {openProposals.length} slot{openProposals.length === 1 ? "" : "s"}
          </span>
        )}
      </div>

      {resource.loading && !resource.data ? (
        <div className="mt-3">
          <SectionSkeleton rows={2} />
        </div>
      ) : resource.error ? (
        <div className="mt-3">
          <ErrorPanel
            compact
            message={resource.error.message}
            onRetry={resource.reload}
          />
        </div>
      ) : followUps.length === 0 ? (
        <EmptyPanel
          className="mt-3 flex-1"
          icon={CalendarCheck}
          title="No follow-up recommendations"
          description="Your doctor can recommend a follow-up after a consultation. It will appear here."
        />
      ) : (
        <div className="mt-2.5 flex-1 space-y-2">
          {hasFocus && !resource.loading && (!focused || !followUps.some(item => item.id === focused)) && <p role="status" className="text-sm text-foreground-secondary">The linked follow-up is unavailable. You can review your other recommendations below.</p>}
          {(showAll ? followUps : followUps.slice(0, 3)).map((followUp) => {
            const related = proposals.filter(
              (proposal) => proposal.followUpId === followUp.id,
            );
            const booked = related.find(p => p.status === "booked");
            const selected = related.find(p => p.status === "selected");
            const available = !booked && !selected && ["accepted", "scheduling"].includes(followUp.status) ? related.filter(p => p.status === "proposed") : [];
            return (
              <div
                key={followUp.id}
                className={cn("rounded-xl border border-border p-2.5", focused === followUp.id && "ring-2 ring-primary")}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 text-[12.5px] font-medium leading-snug text-[#0F2D4A] dark:text-foreground">
                    {followUp.recommendation}
                  </p>
                  <span className="shrink-0 rounded-full bg-[#F1F6F6] px-2 py-[2px] text-[10.5px] font-semibold text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary">
                    {FOLLOW_UP_LABEL[followUp.status] ?? followUp.status}
                  </span>
                </div>
                <p className="mt-1 text-[11px] text-ink-muted">
                  {followUp.dueOn ? `Due ${followUp.dueOn}` : ""}
                  {followUp.dueOn && followUp.recommendedIntervalDays
                    ? " · "
                    : ""}
                  {followUp.recommendedIntervalDays
                    ? `Recommended interval: ${followUp.recommendedIntervalDays} days`
                    : ""}
                </p>

                {booked?.bookedAppointmentId && <Link href={`/patient/appointments?appointment=${booked.bookedAppointmentId}`} className="mt-2 block rounded-lg border border-border p-2 text-sm font-semibold text-foreground">Booked · View appointment</Link>}
                {!booked && selected && <p className="mt-2 text-sm text-foreground-secondary">Selected time: {formatSlot(selected.startsAt, selected.timezone)}. Awaiting clinic confirmation.</p>}
                {!booked && !selected && !available.length && related.some(p => p.status === "expired") && <p className="mt-2 text-xs text-foreground-secondary">The offered times expired. Contact the clinic for another available time.</p>}
                {available.length > 0 && (
                  <div className="mt-2 space-y-1.5">
                    {available.map((proposal) => (
                      <button
                        key={proposal.id}
                        type="button"
                        disabled={selectingId !== null}
                        onClick={() => void select(proposal)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-surface-subtle px-2.5 py-1.5 text-left text-[11.5px] font-semibold text-foreground transition hover:bg-surface-hover disabled:opacity-60"
                      >
                        <span className="truncate">
                          {selectingId === proposal.id
                            ? "Selecting…"
                            : `Select ${formatSlot(proposal.startsAt, proposal.timezone)}`}
                        </span>
                        <ArrowRight size={12} aria-hidden className="shrink-0" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {!showAll && followUps.length > 3 && <button type="button" className="text-sm font-semibold underline text-foreground" onClick={() => setShowAll(true)}>View all follow-ups</button>}

          {actionError && (
            <p className="rounded-lg bg-[#FDECEF] px-2.5 py-1.5 text-[11px] font-medium text-[#C0353B] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]">
              {actionError}
            </p>
          )}

          <p className="pt-0.5 text-[10.5px] leading-snug text-ink-muted">
            Selecting a slot does not book it — the front desk confirms the
            appointment.
          </p>
        </div>
      )}
    </div>
  );
}

/* ---------------- Quick Actions ---------------- */
const QUICK_ICONS: Record<string, LucideIcon> = {
  "calendar-plus": CalendarPlus,
  stethoscope: Stethoscope,
  upload: Upload,
  pill: Pill,
  flask: FlaskConical,
  folder: FolderOpen,
};

const QUICK_HREFS: Record<string, string> = {
  book: "/patient/appointments?view=book",
  find_doctor: "/patient/my-doctors",
  upload: "/patient/medical-records?tab=upload",
  records: "/patient/medical-records",
  prescriptions: "/patient/medical-records?tab=prescriptions",
  labs: "/patient/medical-records?tab=lab-results",
};

export function QuickActionsCard() {
  const { dashboard } = usePatientData();
  const actions = dashboard?.quickActions ?? [];

  return (
    <div className={cn(CARD, "lg:col-span-2 xl:col-span-3")}>
      <h3 className="text-[15px] font-semibold text-[#0F2D4A] dark:text-foreground">
        Quick Actions
      </h3>
      <div className="mt-2.5 grid grid-cols-2 gap-2">
        {actions.length === 0 && (
          <>
            <InlineSkeleton className="h-[46px] rounded-xl" />
            <InlineSkeleton className="h-[46px] rounded-xl" />
          </>
        )}
        {actions.map((action) => {
          const Icon = QUICK_ICONS[action.icon] ?? FolderOpen;
          return (
            <Link
              key={action.key}
              href={QUICK_HREFS[action.key] ?? "/patient/dashboard"}
              className="group flex min-w-0 items-center gap-1.5 rounded-xl border border-[#EBF2F1] p-2 text-left transition hover:border-[#CFE9E5] dark:hover:border-primary/50 dark:border-border hover:bg-[#F8FCFB] dark:hover:bg-surface-hover dark:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189]"
            >
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#E6FAF7] dark:bg-primary/20 text-[#0A9189] dark:text-[#F4F8F5]">
                <Icon size={14} />
              </span>
              <span className="min-w-0 flex-1 break-words text-[12px] font-medium leading-tight text-[#0F2D4A] dark:text-foreground">
                {action.label}
              </span>
              <ChevronRight
                size={10}
                className="shrink-0 text-ink-muted transition group-hover:translate-x-0.5"
              />
            </Link>
          );
        })}
      </div>

      <div className="relative mt-2.5 flex flex-1 items-center overflow-hidden rounded-xl bg-gradient-to-br from-[#EFE9FF] via-[#E9F8F9] to-[#DDF7F1] p-3.5 dark:from-[#1F4238] dark:via-[#25483E] dark:to-[#2E5B4D]">
        <span
          aria-hidden
          className="pointer-events-none absolute -right-5 -top-6 h-20 w-20 rounded-full bg-white/40 dark:bg-primary-light/10"
        />
        <span
          aria-hidden
          className="pointer-events-none absolute -bottom-8 -left-4 h-20 w-20 rounded-full bg-[#C7F0E8]/50 dark:bg-primary/20"
        />
        <div className="relative flex items-center gap-2.5">
          <div className="min-w-0 flex-1">
            <p className="text-[12.5px] font-semibold leading-snug text-[#0F2D4A] dark:text-foreground">
              Everything in one place
            </p>
            <p className="mt-0.5 text-[11.5px] leading-snug text-[#5B6B7C] dark:text-foreground-secondary">
              Your appointments, records and results stay in sync with the clinic.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
