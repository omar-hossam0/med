"use client";

import { useState } from "react";
import {
  ArrowLeft,
  CalendarCheck,
  CalendarDays,
  Check,
  Send,
  XCircle,
} from "lucide-react";
import { useConsultationWorkflow } from "./ConsultationWorkflowProvider";
import type { ConsultationState } from "@/lib/consultation/model";
import {
  ActionBar,
  Chip,
  InfoNote,
  Notice,
  OutlineButton,
  PrimaryButton,
  StepCard,
  StepHeading,
} from "./ui";

const STATUS: Record<
  string,
  { label: string; tone: "green" | "amber" | "blue" | "gray" }
> = {
  recommended: { label: "Awaiting your decision", tone: "amber" },
  accepted: { label: "Recommendation accepted", tone: "blue" },
  scheduled: { label: "Appointment scheduled", tone: "green" },
  declined: { label: "No follow-up", tone: "gray" },
  none: { label: "Not available yet", tone: "gray" },
};

function formatDate(value: string | null): string {
  if (!value) return "Not set";
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function formatClock(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

/**
 * Screen 08 — Follow-up.
 *
 * Accepting or declining acts on an existing Agent 3 recommendation. Creating a
 * recommendation or proposing slots is not available: there is no scheduler
 * agent configured, and a recommendation is not a booking anyway.
 */
export function FollowUpStep({
  state,
  busy,
  actionError,
  onContinue,
  onBack,
}: {
  state: ConsultationState;
  busy: string | null;
  actionError: string | null;
  onContinue: () => void;
  onBack: () => void;
}) {
  const workflow = useConsultationWorkflow();
  const { followUp } = state;
  const [error, setError] = useState<string | null>(null);
  const status = STATUS[followUp.status] ?? STATUS.none;
  // "accepted" is settled for navigation: the clinical decision is recorded,
  // and slot proposal/booking happens outside the doctor's workspace.
  const settled = ["accepted", "scheduled", "declined"].includes(
    followUp.status,
  );

  const act = async (fn: () => Promise<boolean>) => {
    setError(null);
    const ok = await fn();
    if (!ok)
      setError(workflow.actionError ?? "The follow-up could not be updated.");
  };

  if (!followUp.id) {
    return (
      <StepCard className="flex flex-col">
        <div className="px-4 pt-4 sm:px-5">
          <StepHeading
            title="Follow-up Recommendation"
            description="Agent 3 recommends follow-up intervals and proposes slots. It has not produced a recommendation for this consultation."
            badge={
              <Chip tone="amber" dot>
                Not available yet
              </Chip>
            }
          />
        </div>

        <div className="space-y-3 px-4 py-4 sm:px-5">
          <Notice tone="amber" title="Follow-up creation is not available yet">
            No scheduler agent is configured, so a recommendation cannot be
            created here. The accept and decline actions are wired and appear
            when a recommendation exists.
          </Notice>
          <InfoNote>
            A recommendation is not a booking. Even with a recommendation, the
            patient selects a slot and reception confirms the appointment.
          </InfoNote>
        </div>

        <ActionBar className="mt-auto">
          <OutlineButton onClick={onBack} className="mr-auto">
            <ArrowLeft size={13} aria-hidden />
            Back
          </OutlineButton>
          <PrimaryButton onClick={onContinue} arrow>
            Continue to Summary
          </PrimaryButton>
        </ActionBar>
      </StepCard>
    );
  }

  return (
    <div className="space-y-3">
      <StepCard className="flex flex-col">
        <div className="px-4 pt-4 sm:px-5">
          <StepHeading
            title="Follow-up Recommendation"
            description="Review the recommendation produced from the approved report. Accepting records the clinical decision; it does not book an appointment."
            badge={
              <Chip tone={status.tone} dot>
                {status.label}
              </Chip>
            }
          />
        </div>

        <div className="grid gap-2.5 px-4 pb-4 pt-3.5 sm:px-5 lg:grid-cols-2">
          <div className="flex flex-col items-center justify-center rounded-2xl border border-border/50 dark:border-border/30 px-4 py-5 text-center">
            <span className="grid h-11 w-11 place-items-center rounded-xl bg-[#EAFBF7] dark:bg-primary/20 dark:bg-primary dark:bg-primary/10 text-[#0A9189] dark:text-primary-dark">
              <CalendarDays size={20} aria-hidden />
            </span>
            <p className="mt-2.5 text-[12.5px] font-bold text-foreground">
              Recommended Follow-up
            </p>
            <p className="mt-1 text-[20px] font-bold text-foreground">
              {followUp.weeks > 0
                ? `${followUp.weeks} weeks`
                : "Interval not set"}
            </p>
            <p className="mt-0.5 text-[12px] text-foreground-secondary">
              {followUp.recommendation}
            </p>
            <p className="mt-1 text-[12px] text-foreground-muted">
              Due {formatDate(followUp.dueOn)}
            </p>
          </div>

          <div className="rounded-2xl border border-border/50 px-4 py-3.5 dark:border-border/30">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12.5px] font-bold text-foreground">
                Proposed Appointment Slots
              </p>
              <Chip tone="gray">Agent 3</Chip>
            </div>

            {followUp.slots.length > 0 ? (
              <ul className="mt-2.5 space-y-1.5">
                {followUp.slots.map((slot) => (
                  <li
                    key={slot.id}
                    className="flex items-center gap-2 rounded-xl border border-transparent px-3 py-2 text-[12.5px] text-foreground-secondary"
                  >
                    <Check size={12} aria-hidden className="text-primary" />
                    {formatDate(slot.startsAt)} — {formatClock(slot.startsAt)}
                    <span className="ml-auto text-[11px] uppercase tracking-[0.05em] text-foreground-muted">
                      {slot.status}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="mt-2.5 rounded-xl border border-dashed border-[#DDE9E8] px-3 py-4 text-center dark:border-border/30">
                <p className="text-[12px] leading-relaxed text-foreground-muted">
                  No slots have been proposed. Slot proposal is not available
                  yet.
                </p>
                <button
                  type="button"
                  onClick={onPropose}
                  className="mt-2 inline-flex h-7 items-center gap-1 rounded-full bg-[#EAFBF7] dark:bg-primary/20 dark:bg-primary dark:bg-primary/10 px-3 text-[12px] font-semibold text-[#0A9189] dark:text-primary-dark transition hover:bg-[#DDF7F2] dark:hover:bg-[#0A9189]/30 dark:bg-primary/20"
                >
                  <Send size={11} aria-hidden />
                  Not available yet
                </button>
              </div>
            )}
          </div>
        </div>

        {error || actionError ? (
          <div className="mx-4 mb-3 sm:mx-5">
            <Notice tone="red" title="The follow-up was not updated">
              {error ?? actionError}
            </Notice>
          </div>
        ) : null}

        <ActionBar className="mt-auto">
          <OutlineButton onClick={onBack} className="mr-auto">
            <ArrowLeft size={13} aria-hidden />
            Back
          </OutlineButton>

          {!settled ? (
            <>
              <button
                type="button"
                disabled={busy !== null || followUp.status !== "recommended"}
                onClick={() =>
                  followUp.id &&
                  act(() =>
                    workflow.declineFollowUp(
                      state.consultationId,
                      followUp.id!,
                    ),
                  )
                }
                className="inline-flex h-9 items-center gap-1 rounded-full px-3 text-[12.5px] font-semibold text-foreground-muted transition hover:text-[#C0353B] disabled:opacity-50 dark:hover:text-[#FFC9D1]"
              >
                <XCircle size={12} aria-hidden />
                Decline
              </button>
              <PrimaryButton
                disabled={busy !== null || followUp.status !== "recommended"}
                onClick={() =>
                  followUp.id &&
                  act(() =>
                    workflow.acceptFollowUp(state.consultationId, followUp.id!),
                  )
                }
                arrow
              >
                <CalendarCheck size={13} aria-hidden />
                {busy === "accept-follow-up"
                  ? "Accepting…"
                  : "Accept Recommendation"}
              </PrimaryButton>
            </>
          ) : (
            <PrimaryButton onClick={onContinue} arrow>
              Continue to Summary
            </PrimaryButton>
          )}
        </ActionBar>
      </StepCard>

      <div className="px-1">
        <InfoNote>
          A recommendation is not a booking. Confirming here records the
          clinical decision; the patient still chooses a slot and reception
          confirms the appointment.
        </InfoNote>
      </div>
    </div>
  );
}
