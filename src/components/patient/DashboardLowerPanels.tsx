"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { patientNotificationHref } from "@/lib/patient/notificationHref";
import {
  Activity,
  Bell,
  ChevronRight,
  Droplets,
  FlaskConical,
  HeartPulse,
  Stethoscope,
  type LucideIcon,
} from "lucide-react";
import { usePatientData } from "@/lib/patient/PatientDataProvider";
import { notificationApi } from "@/lib/api/patient";
import { Avatar, StatusBadge } from "./ui";
import { EmptyPanel, ErrorPanel, SectionSkeleton } from "./states";
import { cn } from "@/lib/cn";

const LAB_ICONS: Record<string, LucideIcon> = {
  flask: FlaskConical,
  droplet: Droplets,
  liver: Activity,
  heart: HeartPulse,
};

const LAB_TONES: Record<string, { bg: string; fg: string }> = {
  violet: { bg: "bg-[#F3EEFF] dark:bg-[#8B5CF6]/20", fg: "text-[#8B5CF6] dark:text-[#DDD6FE]" },
  blue: { bg: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20", fg: "text-[#3B6EF6] dark:text-[#BFDBFE]" },
  teal: { bg: "bg-[#E6FAF7] dark:bg-primary/20", fg: "text-[#0A9189] dark:text-[#F4F8F5]" },
  rose: { bg: "bg-[#FDECEF] dark:bg-[#E5484D]/20", fg: "text-[#E5484D] dark:text-[#FFC9D1]" },
};

const CARD_CLASS =
  "flex h-full min-w-0 flex-col rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-4 shadow-[0_8px_26px_-22px_rgba(15,45,74,0.28)]";

export function RecentLabResultsCard() {
  const { dashboard, loading } = usePatientData();
  const results = dashboard?.labResults ?? [];

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center justify-between">
        <h3 className="text-[15px] font-semibold text-[#0F2D4A] dark:text-foreground">
          Recent Lab Results
        </h3>
        <Link
          href="/patient/lab-results"
          className="text-[12px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] transition hover:underline"
        >
          See All
        </Link>
      </div>

      {loading && !dashboard ? (
        <div className="mt-3">
          <SectionSkeleton rows={3} />
        </div>
      ) : results.length === 0 ? (
        <EmptyPanel
          className="mt-3 flex-1"
          icon={FlaskConical}
          title="No lab results yet"
          description="Results appear here after a test is ordered and completed."
        />
      ) : (
        <ul className="mt-1.5 flex-1">
          {results.map((result) => {
            const Icon = LAB_ICONS[result.icon] ?? FlaskConical;
            const tone = LAB_TONES[result.tone] ?? LAB_TONES.violet;
            return (
              <li
                key={result.id}
                className="border-b border-[#EEF4F4] dark:border-border last:border-0"
              >
                <Link
                  href={`/patient/lab-results/${encodeURIComponent(result.id)}`}
                  className="flex w-full items-center gap-2.5 py-2.5 text-left transition hover:bg-[#FAFDFD] dark:hover:bg-surface-hover dark:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189]"
                >
                  <span
                    className={cn(
                      "grid h-7 w-7 shrink-0 place-items-center rounded-full",
                      tone.bg,
                      tone.fg,
                    )}
                  >
                    <Icon size={13} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[12.5px] font-medium text-[#0F2D4A] dark:text-foreground">
                      {result.name}
                    </span>
                    <span className="mt-0.5 block text-[10px] text-ink-muted">
                      {result.date}
                    </span>
                  </span>
                  <StatusBadge status={result.status} />
                  <ChevronRight size={13} className="shrink-0 text-ink-muted" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function MyDoctorsCard() {
  const { dashboard, loading } = usePatientData();
  const careTeam = dashboard?.careTeam ?? [];

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center justify-between">
        <h3 className="text-[15px] font-semibold text-[#0F2D4A] dark:text-foreground">
          My Doctors
        </h3>
        <Link
          href="/patient/my-doctors"
          className="text-[12px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] transition hover:underline"
        >
          See All
        </Link>
      </div>

      {loading && !dashboard ? (
        <div className="mt-3">
          <SectionSkeleton rows={3} />
        </div>
      ) : careTeam.length === 0 ? (
        <EmptyPanel
          className="mt-3 flex-1"
          icon={Stethoscope}
          title="No care team yet"
          description="Doctors you book with are added to your care team automatically."
        />
      ) : (
        <ul className="mt-1.5 flex-1">
          {careTeam.map((doctor) => (
            <li
              key={doctor.id}
              className="flex items-center gap-1 border-b border-[#EEF4F4] dark:border-border py-2 last:border-0"
            >
              <Link
                href={`/patient/my-doctors?doctor=${encodeURIComponent(doctor.id)}`}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189]"
              >
                <Avatar name={doctor.name} size={32} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {doctor.name}
                  </span>
                  <span className="block truncate text-[10px] text-ink-muted">
                    {doctor.specialty}
                  </span>
                </span>
              </Link>
              <ChevronRight size={13} className="shrink-0 text-ink-muted" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * Replaces the previous "Messages from Healthcare Team" card.
 *
 * There is no messaging table in the schema, so that card could only ever show
 * invented conversations. The slot now shows the patient's real notifications,
 * which the backend already produces.
 */
export function NotificationsCard() {
  const router = useRouter();
  const {
    notifications,
    unreadCount,
    loading,
    error,
    refresh,
    applyNotificationRead,
  } = usePatientData();

  const markRead = async (id: string, isUnread: boolean) => {
    if (!isUnread) return;
    try {
      await notificationApi.markRead(id);
      applyNotificationRead(id);
    } catch {
      // Leave the badge untouched; the next refresh reconciles.
      refresh();
    }
  };

  return (
    <div className={CARD_CLASS}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold text-[#0F2D4A] dark:text-foreground">
          Notifications
        </h3>
        {unreadCount > 0 && (
          <span className="shrink-0 rounded-full bg-[#FDECEF] px-2 py-[2px] text-[11px] font-semibold text-[#C0353B] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]">
            {unreadCount} new
          </span>
        )}
      </div>

      {loading && notifications.length === 0 ? (
        <div className="mt-3">
          <SectionSkeleton rows={3} />
        </div>
      ) : error && notifications.length === 0 ? (
        <div className="mt-3">
          <ErrorPanel compact message={error.message} onRetry={refresh} />
        </div>
      ) : notifications.length === 0 ? (
        <EmptyPanel
          className="mt-3 flex-1"
          icon={Bell}
          title="No notifications"
          description="Appointment and report updates will appear here."
        />
      ) : (
        <ul className="mt-1.5 flex-1">
          {notifications.slice(0, 4).map((notification) => {
            const isUnread = notification.status !== "read";
            return (
              <li
                key={notification.id}
                className="border-b border-[#EEF4F4] dark:border-border last:border-0"
              >
                <button
                  type="button"
                  onClick={() => {
                    void markRead(notification.id, isUnread);
                    const href = patientNotificationHref(notification.relatedEntityType, notification.relatedEntityId);
                    if (href) router.push(href);
                  }}
                  className="flex w-full items-start gap-2.5 py-2.5 text-left transition hover:bg-[#FAFDFD] dark:hover:bg-surface-hover dark:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189]"
                >
                  <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#E6FAF7] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]">
                    <Bell size={13} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        "block truncate text-[12.5px] text-[#0F2D4A] dark:text-foreground",
                        isUnread ? "font-semibold" : "font-medium",
                      )}
                    >
                      {notification.title}
                    </span>
                    <span className="mt-0.5 block truncate text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                      {notification.body}
                    </span>
                  </span>
                  {isUnread && (
                    <span
                      aria-label="Unread"
                      className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#3B6EF6]"
                    />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
