"use client";

import Link from "next/link";
import { Check, ChevronRight, Lock } from "lucide-react";
import { Avatar } from "@/components/patient/ui";
import {
  PHASES,
  type ConsultationState,
  type PhaseKey,
  type StepKey,
  phaseForStep,
} from "@/lib/consultation/model";
import { stepState } from "@/lib/consultation/server";
import { Chip, type Tone } from "./ui";
import { cn } from "@/lib/cn";

const STATUS_TONE: Record<string, Tone> = {
  Waiting: "amber",
  Arrived: "purple",
  "In Progress": "blue",
  Completed: "green",
  Upcoming: "gray",
  Cancelled: "red",
  in_progress: "blue",
  scheduled: "gray",
  completed: "green",
  cancelled: "red",
};

/** Persistent identity bar: the patient must never change mid-workflow. */
export function PatientContextHeader({
  name,
  meta,
  reason,
  status,
  statusLabel,
  patientId,
  appointmentLabel,
  right,
}: {
  name: string;
  meta: string;
  reason: string;
  status: string;
  statusLabel?: string;
  /** When present, offers a return link to the patient workspace. */
  patientId?: string | null;
  appointmentLabel?: string | null;
  right?: React.ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-[#E6EFEE] bg-white px-3.5 py-2.5 shadow-[0_10px_30px_-26px_rgba(15,45,74,0.35)] dark:border-border dark:bg-surface">
      <div className="flex flex-wrap items-center gap-3">
        <Avatar name={name} size={36} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13px] font-bold text-[#0F2D4A] dark:text-foreground">{name}</p>
          <p className="mt-0.5 truncate text-[12px] text-[#7187A6] dark:text-foreground-muted">{meta}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <div className="hidden text-right sm:block">
            <p className="max-w-[220px] truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
              {reason}
            </p>
            {appointmentLabel ? (
              <p className="text-[11px] text-[#8A9AAA] dark:text-foreground-muted">{appointmentLabel}</p>
            ) : null}
          </div>
          <Chip tone={STATUS_TONE[status] ?? "gray"} dot>
            {statusLabel ?? status.replace(/_/g, " ")}
          </Chip>
        </div>
        {right}
      </div>
      {patientId ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-[#EDF3F3] pt-2 text-[11.5px] dark:border-border">
          <Link
            href={`/doctor/patients/${patientId}`}
            className="font-semibold text-[#0A9189] hover:underline dark:text-primary-dark"
          >
            Patient record
          </Link>
          <Link
            href={`/doctor/patients/${patientId}?tab=records&section=documents`}
            className="font-semibold text-[#0A9189] hover:underline dark:text-primary-dark"
          >
            Medical records
          </Link>
          <Link
            href={`/doctor/medical-ai?patient=${patientId}`}
            className="font-semibold text-[#0A9189] hover:underline dark:text-primary-dark"
          >
            Medical AI
          </Link>
          <span className="text-[#9AA9B8] dark:text-foreground-muted">
            Opening these leaves this consultation saved exactly as it is.
          </span>
        </div>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Phase stepper                                                       */
/* ------------------------------------------------------------------ */

function phaseStatus(
  state: ConsultationState,
  phaseKey: PhaseKey,
  current: StepKey | "completed",
): "done" | "current" | "available" | "locked" {
  const phase = PHASES.find((item) => item.key === phaseKey)!;
  if (phaseForStep(current) === phaseKey) return "current";
  if (phaseKey === "finish") {
    if (state.completed) return "done";
    return stepState(state, "follow-up") === "locked" ? "locked" : "available";
  }
  const statuses = phase.steps.map((step) => stepState(state, step));
  if (statuses.every((status) => status === "done")) return "done";
  if (statuses.every((status) => status === "locked")) return "locked";
  return "available";
}

/** First step inside a phase the doctor can actually open. */
function phaseTarget(
  state: ConsultationState,
  phaseKey: PhaseKey,
): StepKey | "completed" | null {
  if (phaseKey === "finish" && state.completed) return "completed";
  const phase = PHASES.find((item) => item.key === phaseKey)!;
  const open = phase.steps.find((step) => {
    const status = stepState(state, step);
    return status === "current" || status === "available";
  });
  if (open) return open;
  const done = [...phase.steps].reverse().find((step) => stepState(state, step) === "done");
  return done ?? null;
}

/**
 * Four-phase workflow navigation.
 *
 * Phases are a presentation grouping over the existing server-gated steps.
 * A phase whose prerequisites are missing stays locked — a URL cannot unlock
 * it, and the underlying consent / transcript / report rules are unchanged.
 */
export function ConsultationStepper({
  state,
  current,
  onNavigate,
}: {
  state: ConsultationState;
  current: StepKey | "completed";
  onNavigate: (step: StepKey | "completed") => void;
}) {
  const activePhase = phaseForStep(current);
  const activePhaseDef = PHASES.find((item) => item.key === activePhase)!;
  const subSteps: (StepKey | "completed")[] = activePhaseDef.includes ?? activePhaseDef.steps;

  return (
    <div className="space-y-2">
      <nav
        aria-label="Consultation phases"
        className="overflow-x-auto rounded-2xl border border-[#E6EFEE] bg-white px-2 py-1.5 shadow-[0_10px_30px_-26px_rgba(15,45,74,0.35)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:border-border dark:bg-surface"
      >
        <ol className="flex min-w-max items-center gap-1">
          {PHASES.map((phase, index) => {
            const status = phaseStatus(state, phase.key, current);
            const locked = status === "locked";
            const target = phaseTarget(state, phase.key);
            const isActive = activePhase === phase.key;

            return (
              <li key={phase.key} className="flex items-center">
                {index > 0 ? (
                  <span aria-hidden className="mx-1 h-4 w-px bg-[#EDF3F3] dark:bg-border" />
                ) : null}
                <button
                  type="button"
                  onClick={() => target && onNavigate(target)}
                  disabled={locked || !target}
                  aria-current={isActive ? "step" : undefined}
                  title={locked ? "Complete the earlier phases first" : undefined}
                  className={cn(
                    "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition-colors duration-150",
                    isActive &&
                      "bg-[#0A9189] text-white shadow-[0_8px_18px_-12px_rgba(10,145,137,0.9)] dark:bg-primary dark:text-primary-foreground",
                    !isActive &&
                      status === "done" &&
                      "bg-[#EAFBF7] text-[#0A9189] hover:bg-[#DDF7F2] dark:bg-primary/20 dark:text-[#F4F8F5] dark:hover:bg-primary/30",
                    !isActive &&
                      status === "available" &&
                      "text-[#5B6B7C] hover:bg-[#F5FAFA] dark:text-foreground-secondary dark:hover:bg-surface-hover",
                    locked && "cursor-not-allowed text-[#B6C2CE] dark:text-foreground-muted",
                  )}
                >
                  <PhaseGlyph status={status} active={isActive} index={index + 1} />
                  <span className="hidden sm:inline">{phase.label}</span>
                  <span className="sm:hidden">{phase.short}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Sub-steps of the active phase keep every existing step reachable. */}
      <div className="flex flex-wrap items-center gap-1.5 px-1" role="tablist" aria-label="Steps in this phase">
        <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#9AA9B8] dark:text-foreground-muted">
          {activePhaseDef.label}
        </span>
        {subSteps.map((stepKey) => {
          const isCompleted = stepKey === "completed";
          const status = isCompleted ? "available" : stepState(state, stepKey);
          const locked = status === "locked";
          const label = isCompleted
            ? "Finish & Summary"
            : stepKey === "consent"
              ? "Consent"
              : stepKey === "recording"
                ? "Recording"
                : stepKey === "transcript"
                  ? "Transcript"
                  : stepKey === "reports"
                    ? "Reports"
                    : stepKey === "record-updates"
                      ? "Medical Record Updates"
                      : "Follow-up";
          const active = current === stepKey;
          return (
            <button
              key={stepKey}
              type="button"
              role="tab"
              aria-selected={active}
              disabled={locked}
              onClick={() => onNavigate(stepKey)}
              className={cn(
                "rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition-colors",
                active
                  ? "bg-[#EAFBF7] text-[#0A9189] ring-1 ring-[#0A9189]/30 dark:bg-primary/20 dark:text-primary-dark"
                  : locked
                    ? "cursor-not-allowed text-[#B6C2CE] dark:text-foreground-muted"
                    : "text-[#5B6B7C] hover:bg-[#F5FAFA] dark:text-foreground-secondary dark:hover:bg-surface-hover",
              )}
            >
              {locked ? <Lock size={9} aria-hidden className="mr-1 inline" /> : null}
              {label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function PhaseGlyph({
  status,
  active,
  index,
}: {
  status: "done" | "current" | "available" | "locked";
  active: boolean;
  index: number;
}) {
  if (status === "locked") return <Lock size={10} aria-hidden className="shrink-0" />;
  if (status === "done" && !active) {
    return (
      <span
        aria-hidden
        className="grid h-3.5 w-3.5 place-items-center rounded-full bg-[#0A9189] dark:bg-primary"
      >
        <Check size={9} strokeWidth={3.2} className="text-white" />
      </span>
    );
  }
  if (active) return <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-white dark:bg-surface-muted" />;
  return (
    <span
      aria-hidden
      className="grid h-3.5 w-3.5 place-items-center rounded-full bg-[#F1F6F6] text-[9px] font-bold text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary"
    >
      {index}
    </span>
  );
}

/** Compact breadcrumb used on the completion screen. */
export function StepperTrail({ state }: { state: ConsultationState }) {
  return (
    <p className="flex flex-wrap items-center gap-1 text-[12px] text-[#9AA9B8] dark:text-foreground-muted">
      {PHASES.map((phase) => {
        const done = phase.steps.every((step) => stepState(state, step) === "done");
        return (
          <span key={phase.key} className="inline-flex items-center gap-1">
            <span className={cn(done ? "text-[#0A9189] dark:text-[#F4F8F5]" : "text-[#9AA9B8] dark:text-foreground-muted")}>
              {phase.short}
            </span>
            <ChevronRight size={9} aria-hidden />
          </span>
        );
      })}
    </p>
  );
}
