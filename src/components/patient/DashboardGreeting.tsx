"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  MapPin,
  ChevronRight,
} from "lucide-react";
import { ASSETS } from "@/lib/constants";
import { useAuth } from "@/lib/auth-context";
import { formatFirstName } from "@/lib/format";
import { usePatientData } from "@/lib/patient/PatientDataProvider";
import { Avatar } from "./ui";
import { InlineSkeleton } from "./states";

function greetingForHour(hour: number) {
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

export function DashboardGreeting() {
  const { user } = useAuth();
  const { dashboard, profile, loading } = usePatientData();

  // Real identity: the authenticated account, then the patient profile, then
  // the dashboard payload. No mock name is used as a fallback.
  const firstName =
    formatFirstName(profile?.full_name) ||
    formatFirstName(dashboard?.patient.fullName) ||
    formatFirstName(user?.full_name) ||
    "there";

  const next = dashboard?.nextAppointment ?? null;

  // Client-only clock so the greeting and date stay current without a
  // server/client hydration mismatch.
  const [greeting, setGreeting] = useState("Good morning");
  const [dateLabel, setDateLabel] = useState("");

  useEffect(() => {
    const now = new Date();
    setGreeting(greetingForHour(now.getHours()));
    setDateLabel(
      now.toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      }),
    );
  }, []);

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[25px]">
            {greeting}, {firstName} <span aria-hidden>👋</span>
          </h1>
          <p className="mt-1 max-w-2xl text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary sm:text-[13.5px]">
            Take charge of your health journey with Medora. Book appointments, view your
            records, and stay connected with your healthcare team — all in one place.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 pb-0.5">
          <span className="text-[12.5px] text-ink-muted">{dateLabel}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_336px]">
        {/* Hero */}
        <div className="relative overflow-hidden rounded-2xl bg-[#F2FCF9] shadow-[0_12px_34px_-26px_rgba(10,145,137,0.42)] dark:border dark:border-border dark:bg-surface-subtle dark:shadow-card md:min-h-[264px]">
          {/* Doctor / patient photograph (desktop) */}
          <div className="absolute inset-y-0 right-0 hidden w-[52%] md:block">
            <Image
              src={ASSETS.patientHero}
              alt="A Medora doctor consulting with a patient in a bright clinic"
              fill
              priority
              sizes="(max-width: 1280px) 50vw, 430px"
              className="object-cover object-[center_38%]"
            />
          </div>

          {/* Layered organic mint wave between copy and photograph */}
          <svg
            aria-hidden
            className="pointer-events-none absolute inset-0 hidden h-full w-full dark:hidden md:block"
            viewBox="0 0 1000 320"
            preserveAspectRatio="none"
            fill="none"
          >
            <defs>
              <linearGradient id="patientHeroMint" x1="0" y1="0" x2="0.95" y2="0.45">
                <stop offset="0" stopColor="#FBFEFD" />
                <stop offset="0.5" stopColor="#F1FCF9" />
                <stop offset="1" stopColor="#DDF8F1" />
              </linearGradient>
              <linearGradient id="patientHeroRibbon" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#C9F1E8" stopOpacity="0.58" />
                <stop offset="1" stopColor="#8FDCCF" stopOpacity="0.1" />
              </linearGradient>
              <radialGradient id="patientHeroGlow" cx="0.32" cy="0.16" r="0.78">
                <stop offset="0" stopColor="#FFFFFF" stopOpacity="0.92" />
                <stop offset="1" stopColor="#D8F6EF" stopOpacity="0" />
              </radialGradient>
            </defs>

            <ellipse cx="300" cy="12" rx="430" ry="210" fill="url(#patientHeroGlow)" />

            {/* Wide translucent mint ribbon sweeping over the photograph */}
            <path
              d="M604,-30 C700,24 736,104 694,170 C654,234 578,280 512,340"
              stroke="url(#patientHeroRibbon)"
              strokeWidth="70"
              strokeLinecap="round"
              fill="none"
            />
            {/* Slim aqua accent line */}
            <path
              d="M622,-30 C718,24 754,104 712,172 C672,236 598,282 532,342"
              stroke="#8FDCD0"
              strokeOpacity="0.34"
              strokeWidth="5"
              strokeLinecap="round"
              fill="none"
            />

            {/* Main mint panel with the flowing S-shaped right edge */}
            <path
              d="M0,0 H560 C642,30 690,92 662,152 C636,212 562,258 496,320 H0 Z"
              fill="url(#patientHeroMint)"
            />

            {/* Soft inner highlight along the boundary */}
            <path
              d="M560,0 C642,30 690,92 662,152 C636,212 562,258 496,320"
              stroke="#FFFFFF"
              strokeOpacity="0.85"
              strokeWidth="5"
              fill="none"
            />
            <path
              d="M560,0 C642,30 690,92 662,152 C636,212 562,258 496,320"
              stroke="#A7E6DB"
              strokeOpacity="0.5"
              strokeWidth="1.5"
              fill="none"
            />
          </svg>

          {/* Layered organic deep-teal wave (Dark Mode) */}
          <svg
            aria-hidden
            className="pointer-events-none absolute inset-0 hidden h-full w-full md:dark:block"
            viewBox="0 0 1000 320"
            preserveAspectRatio="none"
            fill="none"
          >
            <defs>
              <linearGradient id="patientHeroDark" x1="0" y1="0" x2="0.95" y2="0.45">
                <stop offset="0" stopColor="#10241F" />
                <stop offset="0.5" stopColor="#142E28" />
                <stop offset="1" stopColor="#1F4238" />
              </linearGradient>
              <linearGradient id="patientHeroRibbonDark" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stopColor="#2E5B4D" stopOpacity="0.65" />
                <stop offset="1" stopColor="#25483E" stopOpacity="0.15" />
              </linearGradient>
            </defs>

            <path
              d="M604,-30 C700,24 736,104 694,170 C654,234 578,280 512,340"
              stroke="url(#patientHeroRibbonDark)"
              strokeWidth="70"
              strokeLinecap="round"
              fill="none"
            />
            <path
              d="M622,-30 C718,24 754,104 712,172 C672,236 598,282 532,342"
              stroke="#C9E8B8"
              strokeOpacity="0.25"
              strokeWidth="4"
              strokeLinecap="round"
              fill="none"
            />
            <path
              d="M0,0 H560 C642,30 690,92 662,152 C636,212 562,258 496,320 H0 Z"
              fill="url(#patientHeroDark)"
            />
            <path
              d="M560,0 C642,30 690,92 662,152 C636,212 562,258 496,320"
              stroke="#C9E8B8"
              strokeOpacity="0.32"
              strokeWidth="1.5"
              fill="none"
            />
          </svg>

          {/* Copy */}
          <div className="relative z-10 p-5 sm:p-6 md:max-w-[60%] md:p-7">
            <p className="text-[11.5px] font-bold uppercase tracking-[0.16em] text-[#0A9189] dark:text-[#F4F8F5]">
              Your Health Matters
            </p>
            <h2 className="mt-2 text-[clamp(28px,2.3vw,32px)] font-bold leading-[1.08] tracking-[-0.025em] text-[#0F2D4A] dark:text-foreground">
              Expert Care
              <br />
              for a Healthier Tomorrow
            </h2>
            <p className="mt-2.5 max-w-[350px] text-[12px] leading-[1.55] text-[#56697C] dark:text-foreground-secondary sm:text-[13.5px]">
              Access trusted doctors, book appointments, manage your health records, and
              more — all in one place.
            </p>
            <Link
              href="/patient/appointments?view=book"
              className="mt-4 inline-flex h-[40px] items-center gap-2 rounded-full bg-[#0A9189] dark:bg-primary px-5 text-[12px] font-semibold text-white dark:text-primary-foreground shadow-[0_12px_24px_-14px_rgba(10,145,137,0.75)] transition hover:bg-[#087F78] dark:hover:bg-primary-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189]"
            >
              Book New Appointment
              <ArrowRight size={14} />
            </Link>
          </div>

          {/* Photograph (mobile) with a mint wave transition from the copy */}
          <div className="relative h-[176px] w-full md:hidden">
            <Image
              src={ASSETS.patientHero}
              alt="A Medora doctor consulting with a patient in a bright clinic"
              fill
              priority
              sizes="100vw"
              className="object-cover object-center"
            />
            <svg
              aria-hidden
              className="pointer-events-none absolute inset-x-0 top-0 h-9 w-full"
              viewBox="0 0 400 40"
              preserveAspectRatio="none"
              fill="none"
            >
              <path
                d="M0,0 H400 V10 C336,34 276,4 208,16 C142,28 74,30 0,14 Z"
                className="fill-[#F7FEFC] dark:fill-[#142E28]"
              />
              <path
                d="M0,10 C74,26 142,24 208,12 C276,0 336,30 400,6"
                className="stroke-[#CFF1E9] dark:stroke-[#467063]"
                strokeOpacity="0.75"
                strokeWidth="2"
                fill="none"
              />
            </svg>
          </div>
        </div>

        {/* Next appointment — real payload from GET /api/patient/dashboard */}
        <div className="flex flex-col rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-4 shadow-[0_10px_30px_-26px_rgba(15,45,74,0.28)]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold text-[#0F2D4A] dark:text-foreground">
              Your Next Appointment
            </h3>
            <Link
              href="/patient/appointments"
              className="text-[12px] font-semibold text-[#0A9189] dark:text-[#F4F8F5] transition hover:underline"
            >
              View All
            </Link>
          </div>

          {loading && !dashboard ? (
            <div className="mt-3 space-y-2">
              <InlineSkeleton className="h-6 w-40" />
              <InlineSkeleton className="h-10 w-full" />
              <InlineSkeleton className="h-4 w-32" />
            </div>
          ) : next ? (
            <>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[#E9FBF8] dark:bg-primary/20 px-2.5 py-1 text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">
                  <CalendarDays size={12} className="text-[#0A9189] dark:text-[#F4F8F5]" />
                  {next.date} <span className="text-[#8A99A8] dark:text-foreground-muted">·</span>{" "}
                  {next.time}
                </span>
                <span
                  className={
                    next.pendingConfirmation
                      ? "inline-flex items-center rounded-full bg-[#FFF6E5] px-2 py-[3px] text-[11px] font-semibold text-[#C77A0A] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]"
                      : "inline-flex items-center rounded-full bg-[#E7FBF8] dark:bg-primary/20 px-2 py-[3px] text-[11px] font-semibold text-[#0A9189] dark:bg-primary/20 dark:text-[#9FE3B8]"
                  }
                >
                  {next.pendingConfirmation ? "Awaiting confirmation" : "Confirmed"}
                </span>
              </div>

              {next.timezone && <p className="mt-1 text-[11px] text-foreground-secondary">Clinic time ({next.timezone})</p>}

              <Link
                href={next.id ? `/patient/appointments?appointment=${encodeURIComponent(next.id)}` : "/patient/appointments"}
                className="mt-3 flex w-full items-center gap-2.5 rounded-lg text-left transition hover:bg-[#FAFDFD] dark:hover:bg-surface-hover dark:bg-surface-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A9189]"
              >
                <Avatar name={next.doctor} size={38} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {next.doctor}
                  </span>
                  <span className="block text-[12.5px] text-ink-muted">
                    {next.specialty}
                  </span>
                </span>
                <ChevronRight size={15} className="shrink-0 text-ink-muted" />
              </Link>

              {next.location ? (
                <div className="mt-2.5 flex items-start gap-2 border-t border-[#EEF4F4] dark:border-border pt-2.5 text-[12.5px] leading-snug text-[#5B6B7C] dark:text-foreground-secondary">
                  <MapPin size={13} className="mt-0.5 shrink-0 text-[#0A9189] dark:text-[#F4F8F5]" />
                  <span>
                    <span className="block font-medium text-[#0F2D4A] dark:text-foreground">
                      {next.location}
                    </span>
                    {next.address}
                  </span>
                </div>
              ) : null}

              <div className="mt-auto flex gap-2 pt-3">
                <Link
                  href="/patient/appointments"
                  className="grid h-[34px] flex-1 place-items-center rounded-full border border-[#DCE8E6] dark:border-border text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground transition hover:bg-[#F6FAFA] dark:hover:bg-surface-hover dark:bg-surface-muted"
                >
                  Reschedule
                </Link>
                <Link
                  href={next.id ? `/patient/appointments?appointment=${encodeURIComponent(next.id)}` : "/patient/appointments"}
                  className="grid h-[34px] flex-1 place-items-center rounded-full bg-[#0A9189] dark:bg-primary text-[12.5px] font-semibold text-white dark:text-primary-foreground transition hover:bg-[#087F78] dark:hover:bg-primary-hover"
                >
                  View Details
                </Link>
              </div>
            </>
          ) : (
            <div className="mt-3 flex flex-1 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#DCE8E6] bg-[#FBFEFD] px-3 py-6 text-center dark:border-border dark:bg-surface-subtle/60">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-[#E9FBF8] text-[#0A9189] dark:bg-primary/20 dark:text-[#F4F8F5]">
                <CalendarDays size={16} aria-hidden />
              </span>
              <p className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                No upcoming appointment
              </p>
              <p className="text-[11.5px] leading-snug text-[#5B6B7C] dark:text-foreground-secondary">
                Book a visit and it will appear here once a request exists.
              </p>
              <Link
                href="/patient/appointments?view=book"
                className="mt-1 inline-flex h-8 items-center gap-1.5 rounded-full bg-[#0A9189] px-3.5 text-[11.5px] font-semibold text-white transition hover:bg-[#087F78] dark:bg-primary dark:text-primary-foreground"
              >
                Book appointment
                <ArrowRight size={12} />
              </Link>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
