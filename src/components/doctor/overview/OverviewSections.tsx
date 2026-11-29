"use client";

import Image from "next/image";
import {
  ArrowRight,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  Clock,
  FlaskConical,
  Pill,
  Play,
  Stethoscope,
  UserRound,
  Users,
  type LucideIcon,
} from "lucide-react";
import { ASSETS } from "@/lib/constants";
import { RevealOnScroll } from "@/components/motion/RevealOnScroll";
import { Avatar } from "@/components/patient/ui";
import {
  formatClock,
  formatPortalDate,
  getStatusBreakdown,
  type DoctorAppointmentStatus,
  type DoctorOverviewCounts,
  type PendingTask,
  type PortalAppointment,
  type PortalPatient,
} from "@/lib/mock/doctorPortal";
import { cn } from "@/lib/cn";

/* ------------------------------------------------------------------ */
/* Shared card                                                         */
/* ------------------------------------------------------------------ */

export function DoctorCard({
  children,
  className,
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "rounded-2xl border border-border bg-surface shadow-shadow",
        className,
      )}
    >
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Status badge                                                        */
/* ------------------------------------------------------------------ */

const STATUS_TONE: Record<DoctorAppointmentStatus, string> = {
  Upcoming: "bg-[#F1F5F9] dark:bg-surface-muted text-[#64748B] dark:text-foreground-muted dark:bg-[#64748B]/20 dark:text-[#B9D1D2]",
  Waiting: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D] dark:bg-[#C77A0A]/20 dark:text-[#FCD34D]",
  Arrived: "bg-[#F3EEFF] dark:bg-[#8B5CF6]/20 text-[#7C4DD6] dark:text-[#DDD6FE] dark:bg-[#7C4DD6]/20 dark:text-[#DDD6FE]",
  "In Progress": "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE] dark:bg-[#3B6EF6]/20 dark:text-[#CFFAFE]",
  Completed: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark dark:bg-primary dark:bg-primary/20 dark:text-[#A7F3D0]",
  Cancelled: "bg-[#FDECEF] dark:bg-[#E5484D]/20 text-[#E5484D] dark:text-[#FFC9D1] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]",
};

export function DoctorStatusBadge({ status }: { status: DoctorAppointmentStatus }) {
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-[2px] text-[12px] font-semibold",
        STATUS_TONE[status],
      )}
    >
      <span className="h-[5px] w-[5px] rounded-full bg-current" aria-hidden />
      {status}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Greeting + hero                                                     */
/* ------------------------------------------------------------------ */

export function DoctorGreeting({
  greeting,
  name,
  dateLabel,
}: {
  greeting: string;
  name: string;
  dateLabel: string;
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-[22px] font-bold leading-tight tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[25px]">
          {greeting}, {name}
        </h1>
        <p className="mt-1 text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
          Here&apos;s your clinical overview for today — manage your appointments, patients, reports,
          and follow-ups.
        </p>
      </div>
      <span className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-[#E6EFEE] dark:border-border bg-surface px-2.5 py-1.5 text-[12.5px] font-medium text-[#5B6B7C] dark:text-foreground-secondary dark:border-border dark:text-foreground-secondary">
        <CalendarDays size={12} aria-hidden className="text-[#0A9189] dark:text-primary-dark" />
        {dateLabel}
      </span>
    </div>
  );
}

/**
 * Doctor hero — layered composition.
 *
 * The consultation photograph is the approved scene plate (patient, room,
 * laptop and plants). The transparent doctor sits on top of that same scene,
 * aligned with the doctor already in the photograph, so the two read as one
 * person while the hair can rise above the rounded card. The outer section
 * clips nothing; only the background container is rounded and clipped.
 */
export function DoctorHero({ onStartConsultation }: { onStartConsultation: () => void }) {
  return (
    <section className="relative isolate mt-8 h-[360px] sm:h-[360px] md:mt-8 md:h-[252px] lg:h-[266px] xl:h-[278px]">
      {/* --- Clipped background container ------------------------------- */}
      <div className="doctor-hero-surface absolute inset-0 overflow-hidden rounded-[20px] border border-[#D6EDE8] shadow-[0_18px_44px_-34px_rgba(15,45,74,0.5)] dark:border-border dark:shadow-card lg:rounded-[24px]">
        {/* Consultation scene — patient + clinic + environment, dissolved
            into the dark content area by a controlled horizontal gradient. */}
        <div className="doctor-hero-scene absolute inset-y-0 left-[40%] right-0 hidden md:block">
          <Image
            src={ASSETS.doctorHeroPlate}
            alt="A patient consulting with a smiling doctor in a bright Medora clinic"
            fill
            priority
            sizes="(max-width: 1024px) 56vw, 60vw"
            className="object-fill"
          />
        </div>

        {/* Compact scene for small screens — the plate already contains the
            doctor, so no second cutout is layered over it on mobile. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[150px] md:hidden">
          <Image
            src={ASSETS.doctorHeroPlate}
            alt="Patient consulting with a doctor in a Medora clinic"
            fill
            sizes="100vw"
            className="object-fill"
          />
          <div
            aria-hidden
            className="absolute inset-x-0 top-0 h-12 bg-[linear-gradient(to_bottom,#F7FDFB_0%,rgba(247,253,251,0)_100%)] dark:bg-[linear-gradient(to_bottom,#19372E_0%,rgba(25,55,46,0)_100%)]"
          />
        </div>

        {/* Subtle waves only — behind the copy, never over the subjects */}
        <DoctorHeroWaves />

        {/* Copy */}
        <div className="relative z-10 flex h-full flex-col justify-center px-5 pb-[152px] pt-5 sm:px-7 md:max-w-[56%] md:pb-0 md:pt-0 lg:max-w-[54%] lg:px-8 xl:px-10">
          <p className="text-[13.5px] font-bold uppercase tracking-[0.16em] text-[#0A9189] dark:text-[#22D3CE]">
            Doctor Workspace
          </p>
          <h2 className="mt-2 text-[24px] font-bold leading-[1.1] tracking-[-0.025em] text-[#0F2D4A] dark:text-[#F4FAFA] sm:text-[27px] lg:text-[29px] xl:text-[29px]">
            Manage Today&apos;s Care with Efficiency
          </h2>
          <p className="mt-2.5 max-w-[540px] text-[13.5px] leading-[1.6] text-[#4E6875] dark:text-[#C0D7D7] lg:text-[13.5px]">
            Review your schedule, consult with patients, access clinical records,
            create prescriptions, and complete follow-ups — all in one place.
          </p>
          <button
            type="button"
            onClick={onStartConsultation}
            className="mt-4 inline-flex h-[44px] w-fit items-center gap-2.5 rounded-full bg-[#007F68] pl-3 pr-5 text-[13.5px] font-semibold text-white shadow-[0_12px_24px_-14px_rgba(10,145,137,0.9)] transition hover:bg-[#006B58] dark:bg-primary dark:text-white dark:hover:bg-[#008F76] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189] active:translate-y-px"
          >
            <span className="grid h-7 w-7 place-items-center rounded-full bg-white/20">
              <Play size={11} aria-hidden fill="currentColor" />
            </span>
            Start Consultation
            <ArrowRight size={14} aria-hidden className="opacity-90" />
          </button>
        </div>
      </div>

      {/* --- Foreground doctor: bottom-anchored and aligned with the doctor
          in the photograph, so the scene stays continuous. -------------- */}
      <div className="pointer-events-none absolute bottom-0 right-[14%] hidden h-[calc(100%+34px)] md:block">
        <Image
          src={ASSETS.doctorHeroForeground}
          alt=""
          aria-hidden
          priority
          sizes="(max-width: 1024px) 270px, (max-width: 1280px) 290px, 300px"
          className="h-full w-auto object-contain object-bottom"
        />
      </div>
    </section>
  );
}

function DoctorHeroWaves() {
  return (
    <>
      {/* Light Mode — a single quiet curve behind the scene */}
      <svg
        aria-hidden
        className="pointer-events-none absolute inset-0 h-full w-full dark:hidden"
        viewBox="0 0 1200 280"
        preserveAspectRatio="none"
        fill="none"
      >
        <defs>
          <linearGradient id="dhLightArc" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#CFF0E8" stopOpacity="0.28" />
            <stop offset="1" stopColor="#CFF0E8" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d="M250,280 C390,224 520,224 650,262 C720,284 790,292 860,280 Z" fill="url(#dhLightArc)" />
      </svg>

      {/* Dark Mode — same curve, deep teal, no overlay on the subjects */}
      <svg
        aria-hidden
        className="pointer-events-none absolute inset-0 hidden h-full w-full dark:block"
        viewBox="0 0 1200 280"
        preserveAspectRatio="none"
        fill="none"
      >
        <defs>
          <linearGradient id="dhDarkArc" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#0E625C" stopOpacity="0.34" />
            <stop offset="1" stopColor="#0E625C" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d="M250,280 C390,224 520,224 650,262 C720,284 790,292 860,280 Z" fill="url(#dhDarkArc)" />
      </svg>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Summary cards                                                       */
/* ------------------------------------------------------------------ */

type StatKey = keyof DoctorOverviewCounts;

const STAT_ITEMS: {
  key: StatKey;
  label: string;
  icon: LucideIcon;
  tone: string;
}[] = [
  { key: "todaysAppointments", label: "Today's Appointments", icon: CalendarDays, tone: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark" },
  { key: "waitingPatients", label: "Waiting Patients", icon: Users, tone: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE]" },
  { key: "pendingReports", label: "Pending Reports", icon: ClipboardList, tone: "bg-[#F3EEFF] dark:bg-[#8B5CF6]/20 text-[#8B5CF6] dark:text-[#DDD6FE]" },
  { key: "followUps", label: "Follow-ups", icon: ClipboardCheck, tone: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#D98A0B] dark:text-[#FCD34D]" },
];

export function DoctorStats({
  counts,
  onSelect,
}: {
  counts: DoctorOverviewCounts;
  onSelect: (key: StatKey) => void;
}) {
  return (
    <RevealOnScroll as="section" stagger={55} y={14} className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
      {STAT_ITEMS.map((item) => {
        const Icon = item.icon;
        return (
          <button
            key={item.key}
            type="button"
            onClick={() => onSelect(item.key)}
            className="group flex items-center gap-3 rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface px-4 py-3.5 text-left shadow-[0_10px_30px_-26px_rgba(15,45,74,0.35)] transition-[transform,box-shadow,border-color] duration-200 ease-out hover:-translate-y-[1px] hover:border-[#CFE8E3] dark:hover:border-primary/50 dark:border-border hover:shadow-[0_16px_34px_-26px_rgba(15,45,74,0.45)]"
          >
            <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", item.tone)}>
              <Icon size={18} aria-hidden />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[21px] font-bold leading-none text-[#0F2D4A] dark:text-foreground">
                {counts[item.key]}
              </span>
              <span className="mt-1.5 block text-[12px] font-medium leading-[1.25] text-[#5B6B7C] dark:text-foreground-secondary xl:text-[12.5px]">
                {item.label}
              </span>
            </span>
            <ChevronRight
              size={13}
              aria-hidden
              className="shrink-0 text-[#C3CFDA] dark:text-foreground-muted transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-[#0A9189] dark:group-hover:text-primary-dark dark:hover:text-primary-light dark:text-primary-dark"
            />
          </button>
        );
      })}
    </RevealOnScroll>
  );
}

/* ------------------------------------------------------------------ */
/* Today's schedule                                                    */
/* ------------------------------------------------------------------ */

export function TodaySchedule({
  appointments,
  patients,
  onOpen,
  onViewFull,
}: {
  appointments: PortalAppointment[];
  patients: Record<string, PortalPatient>;
  onOpen: (appointment: PortalAppointment) => void;
  onViewFull: () => void;
}) {
  return (
    <DoctorCard className="flex h-full min-w-0 flex-col p-3">
      <div className="flex items-center justify-between">
        <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Today&apos;s Schedule</h2>
        <button
          type="button"
          onClick={onViewFull}
          className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#0A9189] dark:text-primary-dark transition-colors duration-150 hover:text-[#088078] dark:hover:text-primary-light dark:text-primary-dark"
        >
          View Full Schedule
          <ArrowRight size={11} aria-hidden />
        </button>
      </div>

      <ul className="mt-2.5 flex-1 space-y-1">
        {appointments.map((appointment) => {
          const patient = patients[appointment.patientId];
          if (!patient) return null;

          return (
            <li key={appointment.id}>
              <button
                type="button"
                onClick={() => onOpen(appointment)}
                className="group flex w-full items-center gap-3 rounded-xl border border-transparent px-2 py-3 text-left transition-[background-color,border-color] duration-150 hover:border-[#E6EFEE] dark:border-border hover:bg-[#F8FCFB] dark:hover:bg-surface-hover dark:bg-surface-muted focus-visible:border-[#BFE8E2] dark:focus-visible:border-primary dark:border-border focus-visible:bg-[#F8FCFB] dark:focus-visible:bg-surface-hover dark:bg-surface-muted focus-visible:outline-none"
              >
                <span className="w-[64px] shrink-0 whitespace-nowrap text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                  {formatClock(appointment.time)}
                </span>
                <Avatar name={patient.name} size={34} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {patient.name}
                  </span>
                  <span className="line-clamp-2 text-[12px] leading-[1.35] text-[#8A9AAA] dark:text-foreground-muted">
                    {patient.age} y · {appointment.reason}
                  </span>
                </span>
                <DoctorStatusBadge status={appointment.status} />
                <ChevronRight
                  size={13}
                  aria-hidden
                  className="shrink-0 text-[#C3CFDA] dark:text-foreground-muted transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-[#0A9189] dark:group-hover:text-primary-dark dark:hover:text-primary-light dark:text-primary-dark"
                />
              </button>
            </li>
          );
        })}
      </ul>
    </DoctorCard>
  );
}

/* ------------------------------------------------------------------ */
/* Appointment status donut                                            */
/* ------------------------------------------------------------------ */

export function AppointmentStatusCard({
  appointments,
}: {
  appointments: PortalAppointment[];
}) {
  const slices = getStatusBreakdown(appointments);
  const total = appointments.length;

  const radius = 42;
  const circumference = 2 * Math.PI * radius;
  let offset = 0;

  return (
    <DoctorCard className="p-3">
      <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Appointment Status (Today)</h2>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="relative shrink-0">
          <svg
            viewBox="0 0 110 110"
            role="img"
            aria-label={`${total} appointments: ${slices
              .map((slice) => `${slice.status} ${slice.count}`)
              .join(", ")}`}
            className="h-[92px] w-[92px] -rotate-90"
          >
            <circle cx="55" cy="55" r={radius} fill="none" className="stroke-[#F1F6F6] dark:stroke-[#2E5B4D]" strokeWidth="12" />
            {slices.map((slice) => {
              const length = (slice.count / total) * circumference;
              const dash = `${length} ${circumference - length}`;
              const circle = (
                <circle
                  key={slice.status}
                  cx="55"
                  cy="55"
                  r={radius}
                  fill="none"
                  stroke={slice.color}
                  strokeWidth="12"
                  strokeDasharray={dash}
                  strokeDashoffset={-offset}
                  strokeLinecap="butt"
                />
              );
              offset += length;
              return circle;
            })}
          </svg>
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <div className="text-center">
              <p className="text-[16px] font-bold leading-none text-[#0F2D4A] dark:text-foreground">{total}</p>
              <p className="mt-[2px] text-[7.5px] font-medium text-[#8A9AAA] dark:text-foreground-muted">Appointments</p>
            </div>
          </div>
        </div>

        <ul className="min-w-[118px] flex-1 space-y-[3px]">
          {slices.map((slice) => (
            <li key={slice.status} className="flex items-center gap-1.5 text-[12px]">
              <span className={cn("h-[6px] w-[6px] shrink-0 rounded-full", slice.dot)} aria-hidden />
              <span className="min-w-0 flex-1 truncate text-[#5B6B7C] dark:text-foreground-secondary">{slice.status}</span>
              <span className="shrink-0 font-semibold text-[#0F2D4A] dark:text-foreground">{slice.count}</span>
              <span className="w-[30px] shrink-0 text-right text-[#9AA9B8] dark:text-foreground-muted">{slice.percent}%</span>
            </li>
          ))}
        </ul>
      </div>
    </DoctorCard>
  );
}

/* ------------------------------------------------------------------ */
/* Recent patients                                                     */
/* ------------------------------------------------------------------ */

export function RecentPatientsCard({
  patients,
  onOpen,
  onViewAll,
}: {
  patients: { id: string; name: string; lastVisit: string | null }[];
  onOpen: (patientId: string) => void;
  onViewAll: () => void;
}) {
  return (
    <DoctorCard className="p-3">
      <div className="flex items-center justify-between">
        <h2 className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Recent Patients</h2>
        <button
          type="button"
          onClick={onViewAll}
          className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#0A9189] dark:text-primary-dark transition-colors duration-150 hover:text-[#088078] dark:hover:text-primary-light dark:text-primary-dark"
        >
          View All
          <ArrowRight size={11} aria-hidden />
        </button>
      </div>

      <ul className="mt-1.5 space-y-0.5">
        {patients.length === 0 ? (
          <li className="py-4 text-center text-[12px] text-[#9AA9B8] dark:text-foreground-muted">
            No completed visits yet.
          </li>
        ) : null}
        {patients.map((patient) => {
          return (
            <li key={patient.id}>
              <button
                type="button"
                onClick={() => onOpen(patient.id)}
                className="group flex w-full items-center gap-3 rounded-xl px-1.5 py-[7px] text-left transition-colors duration-150 hover:bg-[#F8FCFB] dark:hover:bg-surface-hover dark:bg-surface-muted"
              >
                <Avatar name={patient.name} size={26} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {patient.name}
                  </span>
                  <span className="block truncate text-[10px] text-[#9AA9B8] dark:text-foreground-muted">
                    Last visit:{" "}
                    {patient.lastVisit
                      ? formatPortalDate(patient.lastVisit.slice(0, 10))
                      : "Not recorded"}
                  </span>
                </span>
                <ChevronRight
                  size={12}
                  aria-hidden
                  className="shrink-0 text-[#C3CFDA] dark:text-foreground-muted transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-[#0A9189] dark:group-hover:text-primary-dark dark:hover:text-primary-light dark:text-primary-dark"
                />
              </button>
            </li>
          );
        })}
      </ul>
    </DoctorCard>
  );
}

/* ------------------------------------------------------------------ */
/* Quick actions                                                       */
/* ------------------------------------------------------------------ */

export type QuickActionKey = "start" | "record" | "pending-reports" | "labs" | "follow-ups";

const QUICK_ACTIONS: { key: QuickActionKey; label: string; icon: LucideIcon; tone: string }[] = [
  { key: "start", label: "Start Consultation", icon: Stethoscope, tone: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark" },
  { key: "record", label: "View Patient Record", icon: UserRound, tone: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE]" },
  { key: "pending-reports", label: "Review Pending Reports", icon: ClipboardList, tone: "bg-[#F3EEFF] dark:bg-[#8B5CF6]/20 text-[#8B5CF6] dark:text-[#DDD6FE]" },
  { key: "labs", label: "Review Lab Results", icon: FlaskConical, tone: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#D98A0B] dark:text-[#FCD34D]" },
  { key: "follow-ups", label: "View Follow-ups", icon: Clock, tone: "bg-[#FDECEF] dark:bg-[#E5484D]/20 text-[#E5486B] dark:text-[#FFC9D1]" },
];

export function QuickActionsCard({ onAction }: { onAction: (key: QuickActionKey) => void }) {
  return (
    <DoctorCard className="p-3">
      <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Quick Actions</h2>
      <ul className="mt-1.5 space-y-0.5">
        {QUICK_ACTIONS.map((action) => {
          const Icon = action.icon;
          return (
            <li key={action.key}>
              <button
                type="button"
                onClick={() => onAction(action.key)}
                className="group flex w-full items-center gap-3 rounded-xl px-1.5 py-[7px] text-left transition-colors duration-150 hover:bg-[#F8FCFB] dark:hover:bg-surface-hover dark:bg-surface-muted"
              >
                <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-lg", action.tone)}>
                  <Icon size={14} aria-hidden />
                </span>
                <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[#0F2D4A] dark:text-foreground">
                  {action.label}
                </span>
                <ChevronRight
                  size={12}
                  aria-hidden
                  className="shrink-0 text-[#C3CFDA] dark:text-foreground-muted transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-[#0A9189] dark:group-hover:text-primary-dark dark:hover:text-primary-light dark:text-primary-dark"
                />
              </button>
            </li>
          );
        })}
      </ul>
    </DoctorCard>
  );
}

/* ------------------------------------------------------------------ */
/* Alerts & pending tasks                                              */
/* ------------------------------------------------------------------ */

const TASK_TONE: Record<PendingTask["tone"], string> = {
  mint: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark",
  amber: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D]",
  blue: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE]",
};

const TASK_ICON: Record<string, LucideIcon> = {
  "task-labs": FlaskConical,
  "task-reports": ClipboardList,
  "task-followups": Clock,
};

export function PendingTasksCard({
  tasks,
  onSelect,
}: {
  tasks: PendingTask[];
  onSelect: (task: PendingTask) => void;
}) {
  return (
    <DoctorCard className="p-3">
      <h2 className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Alerts &amp; Pending Tasks</h2>
      <ul className="mt-1.5 space-y-0.5">
        {tasks.map((task) => {
          const Icon = TASK_ICON[task.id] ?? ClipboardList;
          return (
            <li key={task.id}>
              <button
                type="button"
                onClick={() => onSelect(task)}
                className="group flex w-full items-center gap-3 rounded-xl px-1.5 py-[7px] text-left transition-colors duration-150 hover:bg-[#F8FCFB] dark:hover:bg-surface-hover dark:bg-surface-muted"
              >
                <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-lg", TASK_TONE[task.tone])}>
                  <Icon size={14} aria-hidden />
                </span>
                <span className="min-w-0 flex-1 text-[12.5px] leading-[1.3] text-[#33475B] dark:text-foreground">{task.label}</span>
                <span className="grid h-[18px] min-w-[18px] shrink-0 place-items-center rounded-full bg-[#F1F6F6] dark:bg-surface-muted px-1 text-[11.5px] font-bold text-[#0F2D4A] dark:text-foreground">
                  {task.count}
                </span>
                <ChevronRight
                  size={12}
                  aria-hidden
                  className="shrink-0 text-[#C3CFDA] dark:text-foreground-muted transition-[transform,color] duration-150 group-hover:translate-x-0.5 group-hover:text-[#0A9189] dark:group-hover:text-primary-dark dark:hover:text-primary-light dark:text-primary-dark"
                />
              </button>
            </li>
          );
        })}
      </ul>
    </DoctorCard>
  );
}
