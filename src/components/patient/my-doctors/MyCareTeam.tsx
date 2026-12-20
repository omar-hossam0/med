"use client";

/**
 * "My Doctors" — the doctors this patient actually has an active care
 * relationship with (GET /api/patient/dashboard → careTeam).
 *
 * This is deliberately NOT the doctor directory. A newly registered patient
 * has no care team yet, so the empty state explains how a doctor gets here
 * (a confirmed appointment) and offers a way into Find a Doctor.
 */

import { CalendarPlus, Stethoscope, UserRound } from "lucide-react";

export type CareTeamMember = { id: string; name: string; specialty: string };

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

export function MyCareTeam({
  members,
  loading,
  error,
  onRetry,
  onViewDoctor,
  onBook,
  onFindDoctor,
  knownDoctorIds,
}: {
  members: CareTeamMember[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onViewDoctor: (id: string) => void;
  onBook: (id: string) => void;
  onFindDoctor: () => void;
  /** Doctors that still appear in the public directory (can open a profile). */
  knownDoctorIds: Set<string>;
}) {
  return (
    <section aria-labelledby="care-team-heading">
      <div>
        <h1
          id="care-team-heading"
          className="text-[23px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground sm:text-[25px]"
        >
          My Doctors
        </h1>
        <p className="mt-1 text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary sm:text-[12px]">
          Doctors you have an active care relationship with at Medora.
        </p>
      </div>

      {loading ? (
        <div className="mt-5 grid gap-3 sm:grid-cols-2" aria-busy="true" aria-label="Loading your doctors">
          {[0, 1].map((item) => (
            <div
              key={item}
              className="h-[92px] animate-pulse rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface"
            />
          ))}
        </div>
      ) : error ? (
        <div className="mt-5 rounded-2xl border border-[#F3C9CF] bg-[#FDECEF] px-4 py-3 text-[12px] text-[#9B2C3A] dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]">
          <p>{error}</p>
          <button
            type="button"
            onClick={onRetry}
            className="mt-2 inline-flex h-8 items-center rounded-full border border-[#E1A2AB] px-3 text-[11.5px] font-semibold dark:border-[#E5484D]/50"
          >
            Try again
          </button>
        </div>
      ) : members.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-dashed border-[#CFE3E0] bg-[#F8FCFB] px-5 py-8 text-center dark:border-border dark:bg-surface-muted">
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
            <Stethoscope size={18} aria-hidden />
          </span>
          <p className="mt-3 text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">
            You don&apos;t have a doctor yet
          </p>
          <p className="mx-auto mt-1 max-w-[46ch] text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            A doctor is added here automatically once an appointment with them is confirmed. You can browse
            doctors and request your first appointment now.
          </p>
          <button
            type="button"
            onClick={onFindDoctor}
            className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0A9189] px-4 text-[12px] font-semibold text-white transition hover:bg-[#087F78] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
          >
            <UserRound size={13} aria-hidden /> Find a Doctor
          </button>
        </div>
      ) : (
        <ul className="mt-5 grid gap-3 sm:grid-cols-2">
          {members.map((member) => (
            <li
              key={member.id}
              className="flex items-center gap-3 rounded-2xl border border-[#E6EFEE] bg-white px-4 py-3 dark:border-border dark:bg-surface"
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#E7FBF8] text-[12px] font-bold text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
                {initials(member.name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">{member.name}</p>
                <p className="truncate text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                  {member.specialty || "General practice"}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {knownDoctorIds.has(member.id) ? (
                  <button
                    type="button"
                    onClick={() => onViewDoctor(member.id)}
                    className="inline-flex h-8 items-center rounded-full border border-[#E1EBEA] px-3 text-[11px] font-semibold text-[#33475B] transition hover:bg-[#F1FBF9] dark:border-border dark:text-foreground-secondary dark:hover:bg-surface-hover"
                  >
                    Profile
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => onBook(member.id)}
                  className="inline-flex h-8 items-center gap-1 rounded-full bg-[#0A9189] px-3 text-[11px] font-semibold text-white transition hover:bg-[#087F78] dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
                >
                  <CalendarPlus size={12} aria-hidden /> Book
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
