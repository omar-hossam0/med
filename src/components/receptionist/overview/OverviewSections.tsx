"use client";

import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Clock,
  FileText,
  Hourglass,
  ListOrdered,
  Search,
  Stethoscope,
  UserCheck,
  UserPlus,
  type LucideIcon,
} from "lucide-react";
import { useComingSoon } from "@/components/patient/ComingSoon";
import { formatRelative, formatTime, initials } from "@/lib/receptionist/types";
import type {
  ActivityItem,
  AppointmentStatus,
  OverviewDoctor,
  OverviewStat,
  QueueRow,
  ReceptionistAppointment,
  StatTone,
} from "@/lib/receptionist/types";

/* ---------------------------------------------------------------- tokens -- */

const TONE: Record<StatTone, { bg: string; fg: string }> = {
  teal: { bg: "bg-[#E7FBF8] dark:bg-primary/20", fg: "text-[#0A9189] dark:text-[#C9E8B8]" },
  blue: { bg: "bg-[#EAF0FE] dark:bg-[#3B6EF6]/25", fg: "text-[#3B6EF6] dark:text-[#BFDBFE]" },
  amber: { bg: "bg-[#FEF4E6] dark:bg-[#F59E0B]/20", fg: "text-[#B45309] dark:text-[#FCD34D]" },
  purple: { bg: "bg-[#F4EDFE] dark:bg-[#A855F7]/20", fg: "text-[#7E3FF2] dark:text-[#DDD6FE]" },
};

const STATUS: Record<AppointmentStatus, string> = {
  Requested: "bg-[#FEF4E6] text-[#B45309] dark:bg-[#F59E0B]/20 dark:text-[#FCD34D]",
  "Checked In": "bg-[#E7FBF8] text-[#047857] dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8]",
  Waiting: "bg-[#FEF4E6] text-[#B45309] dark:bg-[#F59E0B]/20 dark:text-[#FCD34D]",
  Scheduled: "bg-[#EAF0FE] text-[#2563EB] dark:bg-[#3B6EF6]/20 dark:text-[#BFDBFE]",
  "In Consultation": "bg-[#EAF0FE] text-[#2563EB] dark:bg-[#3B6EF6]/20 dark:text-[#BFDBFE]",
  Completed: "bg-[#F4EDFE] text-[#7E3FF2] dark:bg-[#A855F7]/20 dark:text-[#DDD6FE]",
  Cancelled: "bg-[#FFE4E6] text-[#BE123C] dark:bg-[#E5484D]/20 dark:text-[#FDA4AF]",
  "No-show": "bg-[#FFE4E6] text-[#BE123C] dark:bg-[#E5484D]/20 dark:text-[#FDA4AF]",
  Rescheduled: "bg-[#E2E8F0] text-[#475569] dark:bg-[#64748B]/25 dark:text-[#CBD5E1]",
};

const CARD =
  "rounded-2xl border border-[#E6EFEE] bg-surface shadow-[0_10px_30px_-26px_rgba(15,45,74,0.28)] dark:border-border dark:shadow-theme";

/** Honest placeholder while the dashboard is still loading. */
function CardSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <ul className="flex flex-1 flex-col gap-2" aria-hidden>
      {Array.from({ length: rows }).map((_, index) => (
        <li
          key={index}
          className="h-9 animate-pulse rounded-xl border border-[#EDF4F2] bg-[#F6FBFA] dark:border-border dark:bg-surface-muted"
        />
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ hero -- */

export function ReceptionHero() {
  return (
    <section className="relative mt-4 overflow-hidden rounded-2xl border border-[#DDF0EA] bg-[#EAFBF5] dark:border-border dark:bg-surface-subtle">
      <div className="relative h-[300px] sm:h-[268px] lg:h-[288px]">
        {/* Photograph: flush to the top, right and bottom edges — no inner card,
            no frame, exactly as in the approved reference. */}
        <div className="reception-hero-photo absolute inset-y-0 right-0 w-full sm:w-[46%]">
          <Image
            src="/images/dashboard/reception-photo-v3.png"
            alt="Medora receptionist at the front desk"
            fill
            priority
            sizes="(max-width: 640px) 100vw, 46vw"
            className="object-cover object-[72%_10%]"
          />
        </div>

        {/* The mint field: a large organic blob whose right edge bulges out over
            the photograph, then returns. This is the shape in the reference. */}
        <svg
          aria-hidden
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 h-full w-full"
        >
          <defs>
            <linearGradient id="heroMint" x1="0" y1="0.1" x2="1" y2="0.6">
              <stop offset="0%" stopColor="#F2FDF9" />
              <stop offset="60%" stopColor="#E3F9F1" />
              <stop offset="100%" stopColor="#CDEFE4" />
            </linearGradient>
            <linearGradient id="heroMintDark" x1="0" y1="0.1" x2="1" y2="0.6">
              <stop offset="0%" stopColor="#0A3B33" />
              <stop offset="60%" stopColor="#0B463C" />
              <stop offset="100%" stopColor="#0D5145" />
            </linearGradient>
          </defs>
          <path
            d="M0,0 H48 C63,16 66,62 54,100 H0 Z"
            className="fill-[url(#heroMint)] dark:fill-[url(#heroMintDark)]"
          />
          <path d="M52,0 C67,16 70,62 58,100" fill="none" strokeWidth="0.18" className="stroke-[#0A9189]/25 dark:stroke-[#93C5FD]/25" />
        </svg>

        <div className="relative z-10 flex h-full max-w-[560px] flex-col justify-center gap-2 px-5 py-4 sm:px-7 lg:px-8">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.2em] text-[#0A9189] dark:text-[#93C5FD] sm:text-[11.5px]">
            Front desk operations
          </p>
          <h1 className="text-[27px] font-bold leading-[1.05] tracking-[-0.03em] text-[#0F2D4A] dark:text-white sm:text-[31px] lg:text-[35px]">
            Reception Workspace
          </h1>
          <p className="max-w-[32ch] text-[12.5px] leading-relaxed text-[#4B5F6B] dark:text-[#E2E8F0] sm:text-[13.5px]">
            Manage appointments, patient check-in, and clinic flow smoothly — all in one place.
          </p>

          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Link
              href="/receptionist/appointments"
              className="group inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-[#0A9189] pl-3.5 pr-2 text-[12px] font-semibold text-white shadow-[0_12px_24px_-14px_rgba(10,145,137,0.9)] transition hover:bg-[#088077] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
            >
              <CalendarDays size={15} aria-hidden />
              Manage Appointments
              <span className="grid h-5.5 w-5.5 place-items-center rounded-full bg-white/20 transition group-hover:translate-x-0.5 dark:bg-white/15">
                <ArrowRight size={12} aria-hidden />
              </span>
            </Link>
            <Link
              href="/receptionist/patients"
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[#D7E9E4] bg-white px-3.5 text-[12px] font-medium text-[#0F2D4A] transition hover:border-[#BFE3DA] hover:bg-[#F7FDFB] dark:border-border dark:bg-surface-hover dark:text-white dark:hover:bg-[#30594c]"
            >
              <Search size={14} aria-hidden className="text-[#0A9189] dark:text-[#93C5FD]" />
              Find Patient
            </Link>
            <Link
              href="/receptionist/patients?register=1"
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-[#D7E9E4] bg-white px-3.5 text-[12px] font-medium text-[#0F2D4A] transition hover:border-[#BFE3DA] hover:bg-[#F7FDFB] dark:border-border dark:bg-surface-hover dark:text-white dark:hover:bg-[#30594c]"
            >
              <UserPlus size={14} aria-hidden className="text-[#0A9189] dark:text-[#93C5FD]" />
              Register Patient
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ----------------------------------------------------------------- stats -- */

const STAT_ICON: Record<string, LucideIcon> = {
  today: CalendarDays,
  pending: ClipboardList,
  "checked-in": UserCheck,
  completed: CheckCircle2,
};

export function StatRow({ stats, loading }: { stats: OverviewStat[]; loading: boolean }) {
  return (
    <section className="mt-3.5 grid grid-cols-2 gap-3 xl:grid-cols-4">
      {stats.map((stat) => {
        const tone = TONE[stat.tone];
        const Icon = STAT_ICON[stat.id] ?? CalendarDays;
        return (
          <Link
            key={stat.id}
            href={stat.href}
            className={`${CARD} flex items-center gap-3 px-3.5 py-3 transition hover:-translate-y-0.5 hover:shadow-[0_16px_34px_-26px_rgba(15,45,74,0.4)]`}
          >
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${tone.bg} ${tone.fg}`}>
              <Icon size={18} aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[20px] font-bold leading-none text-[#0F2D4A] dark:text-foreground">
                {loading ? "—" : stat.value}
              </p>
              <p className="mt-1 line-clamp-2 text-[11.5px] leading-snug text-[#5B6B7C] dark:text-foreground-secondary">
                {stat.label}
              </p>
            </div>
            <span className="hidden shrink-0 items-center gap-0.5 text-[10.5px] font-medium text-[#0A9189] transition hover:underline dark:text-[#C9E8B8] sm:inline-flex">
              View All
              <ChevronRight size={12} aria-hidden />
            </span>
          </Link>
        );
      })}
    </section>
  );
}

/* ---------------------------------------------------------- appointments -- */

export function AppointmentsCard({
  appointments,
  loading,
}: {
  appointments: ReceptionistAppointment[];
  loading: boolean;
}) {
  return (
    <section className={`${CARD} flex min-w-0 flex-col p-3.5`}>
      <header className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
          Today&rsquo;s Appointments
        </h2>
        <Link
          href="/receptionist/appointments?tab=today"
          className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-[#0A9189] transition hover:underline dark:text-[#C9E8B8]"
        >
          View Schedule
          <ChevronRight size={12} aria-hidden />
        </Link>
      </header>

      {loading ? (
        <CardSkeleton rows={5} />
      ) : appointments.length === 0 ? (
        <p className="px-2 py-10 text-center text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
          No appointments are scheduled for today yet.
        </p>
      ) : (
        <div className="-mx-1 overflow-x-auto">
          <table className="w-full min-w-[420px] border-collapse text-left">
            <thead>
              <tr className="bg-[#F0FBF8] text-[10px] uppercase tracking-[0.08em] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-muted">
                <th className="rounded-l-lg px-2 py-1.5 font-semibold">Time</th>
                <th className="px-2 py-1.5 font-semibold">Patient</th>
                <th className="px-2 py-1.5 font-semibold">Doctor</th>
                <th className="px-2 py-1.5 font-semibold">Visit Type</th>
                <th className="rounded-r-lg px-2 py-1.5 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody>
              {appointments.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-[#F1F6F5] text-[11.5px] last:border-0 dark:border-border"
                >
                  <td className="whitespace-nowrap px-2 py-2 font-medium text-[#0F2D4A] dark:text-foreground">
                    {formatTime(row.start)}
                  </td>
                  <td className="px-2 py-2">
                    <span className="flex items-center gap-1.5">
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#E7FBF8] dark:bg-primary/20 text-[9.5px] font-bold text-[#0A9189] dark:bg-primary/25 dark:text-[#C9E8B8]">
                        {initials(row.patientName)}
                      </span>
                      <Link href={`/receptionist/appointments/${row.id}`} className="truncate text-foreground hover:underline">
                        {row.patientName}
                      </Link>
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-[#5B6B7C] dark:text-foreground-secondary">
                    {row.doctorName}
                  </td>
                  <td className="whitespace-nowrap px-2 py-2 text-[#5B6B7C] dark:text-foreground-secondary">
                    {row.visitType}
                  </td>
                  <td className="px-2 py-2">
                    <span
                      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-[3px] text-[10px] font-semibold ${STATUS[row.status]}`}
                    >
                      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
                      {row.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/* --------------------------------------------------------- waiting queue -- */

const QUEUE_ICON: Record<string, LucideIcon> = {
  q1: UserCheck,
  q2: Hourglass,
  q3: Stethoscope,
  q4: CheckCircle2,
};

export function WaitingQueueCard({ rows, loading }: { rows: QueueRow[]; loading: boolean }) {
  return (
    <section className={`${CARD} flex flex-col p-3.5`}>
      <header className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Waiting Queue</h2>
        <Link
          href="/receptionist/waiting-queue"
          className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-[#0A9189] transition hover:underline dark:text-[#C9E8B8]"
        >
          View Queue
          <ChevronRight size={12} aria-hidden />
        </Link>
      </header>

      {loading ? (
        <CardSkeleton rows={4} />
      ) : (
        <ul className="flex flex-1 flex-col gap-1.5">
          {rows.map((row) => {
            const Icon = QUEUE_ICON[row.id] ?? ListOrdered;
            const tone = TONE[row.tone];
            return (
              <li
                key={row.id}
                className="flex items-center gap-2.5 rounded-xl border border-[#EDF4F2] px-2.5 py-2 dark:border-border"
              >
                <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${tone.bg} ${tone.fg}`}>
                  <Icon size={14} aria-hidden />
                </span>
                <Link href={`/receptionist/appointments?tab=today&status=${({q1:"checked_in",q2:"waiting",q3:"in_progress",q4:"completed"} as Record<string,string>)[row.id] ?? ""}`} className="min-w-0 flex-1 truncate text-[11.5px] text-foreground hover:underline">
                  {row.label}
                </Link>
                <span className={`grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[10.5px] font-bold ${tone.bg} ${tone.fg}`}>
                  {row.count}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* -------------------------------------------------------------- activity -- */

const ACTIVITY_TONE: Record<string, { bg: string; fg: string; dot: string }> = {
  checkin: { bg: "bg-[#E7FBF8] dark:bg-primary/20", fg: "text-[#0A9189] dark:text-[#C9E8B8]", dot: "bg-[#0A9189] dark:bg-[#C9E8B8]" },
  booking: { bg: "bg-[#EAF0FE] dark:bg-[#3B6EF6]/25", fg: "text-[#3B6EF6] dark:text-[#BFDBFE]", dot: "bg-[#3B6EF6] dark:bg-[#BFDBFE]" },
  queue: { bg: "bg-[#FEF4E6] dark:bg-[#F59E0B]/20", fg: "text-[#B45309] dark:text-[#FCD34D]", dot: "bg-[#F59E0B] dark:bg-[#FCD34D]" },
  completed: { bg: "bg-[#F4EDFE] dark:bg-[#A855F7]/20", fg: "text-[#7E3FF2] dark:text-[#DDD6FE]", dot: "bg-[#A855F7] dark:bg-[#DDD6FE]" },
};

const ACTIVITY_ICON: Record<string, LucideIcon> = {
  checkin: UserCheck,
  booking: CalendarDays,
  queue: ListOrdered,
  completed: CheckCircle2,
};

export function ActivityCard({ items, loading }: { items: ActivityItem[]; loading: boolean }) {
  return (
    <section className={`${CARD} flex flex-col p-3.5`}>
      <header className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Recent Activity</h2>
        <Link
          href="/receptionist/appointments"
          className="text-[10.5px] font-medium text-[#0A9189] transition hover:underline dark:text-[#C9E8B8]"
        >
          See All
        </Link>
      </header>

      {loading ? (
        <CardSkeleton rows={4} />
      ) : items.length === 0 ? (
        <p className="px-2 py-10 text-center text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
          No front-desk activity recorded yet today.
        </p>
      ) : (
        <ol className="relative flex flex-1 flex-col gap-2.5 pl-1">
          <span aria-hidden className="absolute bottom-2 left-[13px] top-2 w-px bg-[#E8F1EF] dark:bg-border" />
          {items.map((item) => {
            const tone = ACTIVITY_TONE[item.kind] ?? ACTIVITY_TONE.checkin;
            const Icon = ACTIVITY_ICON[item.kind] ?? Clock;
            return (
              <li key={item.id} className="relative flex gap-2.5">
                <span className={`z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full ${tone.bg} ${tone.fg}`}>
                  <Icon size={13} aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[11.5px] leading-snug text-[#0F2D4A] dark:text-foreground">
                    {item.text}
                  </span>
                  {item.meta && (
                    <span className="block text-[10.5px] leading-snug text-[#5B6B7C] dark:text-foreground-secondary">
                      {item.meta}
                    </span>
                  )}
                  <span className="mt-0.5 block text-[10px] text-[#8A99A8] dark:text-foreground-muted">
                    {formatRelative(item.at)}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

/* --------------------------------------------------------------- doctors -- */

export function DoctorsAvailabilityCard({
  doctors,
  loading,
}: {
  doctors: OverviewDoctor[];
  loading: boolean;
}) {
  const comingSoon = useComingSoon();

  return (
    <section className={`${CARD} p-3.5`}>
      <header className="mb-2.5 flex items-center justify-between gap-2">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Doctors Availability</h2>
        <Link
          href="/receptionist/appointments"
          className="inline-flex items-center gap-0.5 text-[10.5px] font-medium text-[#0A9189] transition hover:underline dark:text-[#C9E8B8]"
        >
          View All Doctors
          <ChevronRight size={12} aria-hidden />
        </Link>
      </header>

      {loading ? (
        <CardSkeleton rows={3} />
      ) : doctors.length === 0 ? (
        <p className="px-2 py-10 text-center text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
          No verified doctors are available for booking.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {doctors.map((doctor) => {
            const available = doctor.status === "Available";
            return (
              <article
                key={doctor.id}
                className="flex items-center gap-2.5 rounded-xl border border-[#EDF4F2] p-2.5 transition hover:border-[#CFE9E1] dark:border-border dark:hover:border-primary/40"
              >
                {doctor.photo ? (
                  <span className="relative h-9 w-9 shrink-0 overflow-hidden rounded-full bg-[#E7FBF8] dark:bg-primary/20">
                    <Image src={doctor.photo} alt="" fill sizes="36px" className="object-cover" />
                  </span>
                ) : (
                  // No doctor avatar storage exists, so initials are rendered
                  // rather than inventing an image path.
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#E7FBF8] text-[11px] font-bold text-[#047857] dark:bg-primary/25 dark:text-[#C9E8B8]">
                    {initials(doctor.name)}
                  </span>
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[11.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {doctor.name}
                  </p>
                  <p className="truncate text-[10px] text-[#5B6B7C] dark:text-foreground-secondary">
                    {doctor.specialty}
                  </p>
                  <span
                    className={`mt-1 inline-flex items-center gap-1 rounded-full px-1.5 py-[2px] text-[9.5px] font-semibold ${
                      available
                        ? "bg-[#E7FBF8] text-[#047857] dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8]"
                        : "bg-[#EAF0FE] text-[#2563EB] dark:bg-[#3B6EF6]/20 dark:text-[#BFDBFE]"
                    }`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden />
                    {doctor.status}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => comingSoon("Doctor calendar")}
                  aria-label={`Open ${doctor.name} schedule`}
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#E7FBF8] text-[#0A9189] transition hover:bg-[#D8F5EC] dark:hover:bg-primary/30 dark:bg-primary/20 dark:text-[#C9E8B8]"
                >
                  <CalendarDays size={13} aria-hidden />
                </button>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ----------------------------------------------------------------- tasks -- */

const TASKS: { label: string; icon: LucideIcon; href: string }[] = [
  { label: "Book Appointment", icon: CalendarDays, href: "/receptionist/appointments" },
  { label: "Register Patient", icon: UserPlus, href: "/receptionist/patients?register=1" },
  { label: "Check In Patient", icon: CheckCircle2, href: "/receptionist/appointments?tab=today" },
  { label: "Manage Follow-ups", icon: FileText, href: "/receptionist/appointments?tab=followups" },
];

export function FrontDeskTasksCard() {
  return (
    <section className={`${CARD} p-3.5`}>
      <header className="mb-2.5 flex items-center justify-between gap-2">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Front Desk Tasks</h2>
      </header>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        {TASKS.map(({ label, icon: Icon, href }) => (
          <Link
            key={label}
            href={href}
            className="flex flex-col items-center justify-center gap-2 rounded-xl border border-[#EDF4F2] bg-[#F8FDFB] px-2 py-3 text-center transition hover:-translate-y-0.5 hover:border-[#CFE9E1] hover:bg-[#F1FBF7] dark:border-border dark:bg-surface-muted dark:hover:border-primary/40 dark:hover:bg-surface-hover"
          >
            <span className="grid h-8 w-8 place-items-center rounded-full bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:bg-primary/20 dark:text-[#C9E8B8]">
              <Icon size={16} aria-hidden />
            </span>
            <span className="text-[10.5px] font-medium leading-tight text-[#0F2D4A] dark:text-foreground">
              {label}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
