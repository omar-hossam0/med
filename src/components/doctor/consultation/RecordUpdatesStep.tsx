"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCheck,
  ChevronDown,
  Clock,
  FlaskConical,
  Heart,
  Pill,
  ShieldCheck,
} from "lucide-react";
import type { ConsultationState, ProposalCategory, RecordProposal } from "@/lib/consultation/model";
import {
  ActionBar,
  Chip,
  DemoNote,
  OutlineButton,
  PrimaryButton,
  StepCard,
  StepHeading,
} from "./ui";
import { cn } from "@/lib/cn";

const CATEGORY: Record<ProposalCategory, { icon: typeof Heart; label: string }> = {
  condition: { icon: Heart, label: "Condition" },
  medication: { icon: Pill, label: "Medication" },
  allergy: { icon: AlertTriangle, label: "Allergy" },
  history: { icon: Clock, label: "History" },
  test: { icon: FlaskConical, label: "Test order" },
};

/**
 * Screen 07 — Medical Record Updates (Agent 2).
 *
 * Proposals are suggestions. Nothing is applied until the doctor selects them
 * and confirms, and applying is a separate transition from approving.
 */
export function RecordUpdatesStep({
  state,
  onToggle,
  onApply,
  onRejectAll,
  onDefer,
  onContinue,
  onBack,
}: {
  state: ConsultationState;
  onToggle: (proposalId: string) => void;
  onApply: () => void;
  onRejectAll: () => void;
  onDefer: () => void;
  onContinue: () => void;
  onBack: () => void;
}) {
  const { proposals, status } = state.recordUpdates;
  const [expanded, setExpanded] = useState<string | null>(null);

  const selected = proposals.filter((proposal) => proposal.selected && !proposal.applied);
  const applied = proposals.filter((proposal) => proposal.applied);
  const counts = {
    total: proposals.length,
    new: proposals.filter((proposal) => proposal.action === "new").length,
    updates: proposals.filter((proposal) => proposal.action === "update").length,
    meds: proposals.filter((proposal) => proposal.category === "medication").length,
    tests: proposals.filter((proposal) => proposal.category === "test").length,
    conflicts: proposals.filter((proposal) => proposal.conflict).length,
    selected: selected.length,
  };

  const appliedState = status === "applied";
  const deferred = status === "deferred";

  return (
    <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_262px]">
      <StepCard className="flex flex-col">
        <div className="px-4 pt-4 sm:px-5">
          <StepHeading
            title="Proposed Record Updates"
            description="Agent 2 analyzed the approved structured medical profile and prepared the following proposed updates to the patient's medical record."
            badge={
              appliedState ? (
                <Chip tone="green">
                  <Check size={9} strokeWidth={3} aria-hidden />
                  Applied
                </Chip>
              ) : deferred ? (
                <Chip tone="gray" dot>
                  Deferred
                </Chip>
              ) : (
                <Chip tone="amber" dot>
                  Awaiting review
                </Chip>
              )
            }
          />
        </div>

        <div className="space-y-2 px-4 pb-4 pt-3.5 sm:px-5">
          {appliedState ? (
            <div className="flex items-start gap-2 rounded-xl border border-[#C9EEE7]/50 dark:border-[#0A9189] dark:border-primary/30 bg-[#F2FBF9] dark:bg-surface-muted/50 dark:bg-primary dark:bg-primary/10 px-3 py-2.5">
              <ShieldCheck size={14} aria-hidden className="mt-[1px] shrink-0 text-[#0A9189] dark:text-primary-dark" />
              <div>
                <p className="text-[12.5px] font-semibold text-[#0A9189] dark:text-primary-dark">
                  {applied.length} update{applied.length === 1 ? "" : "s"} applied to the demo record
                </p>
                <p className="mt-0.5 text-[12px] leading-relaxed text-foreground-secondary">
                  Previous values are kept in the history rather than overwritten. Nothing was written
                  to PostgreSQL in this phase.
                </p>
              </div>
            </div>
          ) : null}

          {proposals.map((proposal) => (
            <ProposalCard
              key={proposal.id}
              proposal={proposal}
              expanded={expanded === proposal.id}
              onToggleExpand={() => setExpanded((current) => (current === proposal.id ? null : proposal.id))}
              onSelect={() => onToggle(proposal.id)}
              disabled={appliedState || deferred}
            />
          ))}

          {proposals.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border/50 dark:border-border/30 px-4 py-8 text-center text-[12.5px] text-foreground-muted">
              No record updates were proposed for this consultation.
            </p>
          ) : null}

          <DemoNote>
            Proposals are demonstration data derived from the approved report. Conflicts are shown
            instead of overwriting existing clinical facts.
          </DemoNote>
        </div>

        <ActionBar className="mt-auto">
          <OutlineButton onClick={onBack} className="mr-auto">
            <ArrowLeft size={13} aria-hidden />
            Back
          </OutlineButton>
          {appliedState ? (
            <PrimaryButton onClick={onContinue} arrow>
              Continue to Follow-up
            </PrimaryButton>
          ) : deferred ? (
            <PrimaryButton onClick={onContinue} arrow>
              Continue with pending updates
            </PrimaryButton>
          ) : (
            <>
              <button
                type="button"
                onClick={onRejectAll}
                className="h-9 rounded-full px-3 text-[12.5px] font-semibold text-foreground-muted transition hover:text-[#C0353B] dark:text-[#FFC9D1]"
              >
                Reject All
              </button>
              <OutlineButton onClick={onDefer}>Review Later</OutlineButton>
              <PrimaryButton onClick={onApply} disabled={selected.length === 0} arrow>
                <CheckCheck size={13} aria-hidden />
                Approve &amp; Apply Updates ({selected.length})
              </PrimaryButton>
            </>
          )}
        </ActionBar>
      </StepCard>

      <StepCard className="h-fit p-4">
        <h3 className="text-[13.5px] font-bold text-foreground">Update Summary</h3>
        <ul className="mt-2.5 space-y-2">
          <SummaryRow label="Proposed changes" value={counts.total} />
          <SummaryRow label="New records" value={counts.new} />
          <SummaryRow label="Updated records" value={counts.updates} />
          <SummaryRow label="Medication updates" value={counts.meds} />
          <SummaryRow label="Test orders" value={counts.tests} />
          <SummaryRow label="Conflicts" value={counts.conflicts} tone={counts.conflicts > 0 ? "amber" : undefined} />
        </ul>

        <div className="mt-3 rounded-xl bg-[#F7FCFB] dark:bg-surface-muted/50 dark:bg-surface-elevated/30 px-3 py-2">
          <p className="text-[12px] font-semibold text-foreground">
            {counts.selected} of {counts.total} selected
          </p>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-foreground-muted">
            Only selected proposals are applied. Unselected ones stay pending for a later review.
          </p>
        </div>

        <p className="mt-2.5 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-foreground-muted">
          <ShieldCheck size={10} aria-hidden className="mt-[1px] shrink-0 text-primary" />
          Applying a proposal never deletes prior values; each change keeps its source report version.
        </p>
      </StepCard>
    </div>
  );
}

function ProposalCard({
  proposal,
  expanded,
  onToggleExpand,
  onSelect,
  disabled,
}: {
  proposal: RecordProposal;
  expanded: boolean;
  onToggleExpand: () => void;
  onSelect: () => void;
  disabled: boolean;
}) {
  const meta = CATEGORY[proposal.category];
  const Icon = meta.icon;

  return (
    <article
      className={cn(
        "rounded-xl border border-border bg-surface transition-colors duration-150",
        proposal.selected && !disabled ? "border-primary/50" : "border-border/50 dark:border-border/30",
      )}
    >
      <div className="flex items-start gap-2.5 px-3 py-2.5">
        <label className="mt-[2px] flex cursor-pointer items-center">
          <input
            type="checkbox"
            checked={proposal.selected}
            onChange={onSelect}
            disabled={disabled}
            className="peer sr-only"
            aria-label={`Select ${proposal.title}`}
          />
          <span
            aria-hidden
            className={cn(
              "grid h-[17px] w-[17px] place-items-center rounded-[4px] border transition peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--focus-ring)]",
              proposal.selected
                ? "border-primary bg-primary text-white"
                : "border-border/50 dark:border-border/30 text-transparent",
              disabled && "opacity-60",
            )}
          >
            <Check size={10} strokeWidth={3} aria-hidden />
          </span>
        </label>

        <span className="mt-[1px] grid h-6 w-6 shrink-0 place-items-center rounded-md bg-surface-elevated text-foreground-secondary">
          <Icon size={12} aria-hidden />
        </span>

        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-bold text-foreground">{proposal.title}</p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-foreground-secondary">{proposal.detail}</p>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1">
          <Chip tone="green">{proposal.action === "new" ? "New" : "Update"}</Chip>
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={expanded}
            className="inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-foreground-muted transition hover:text-primary"
          >
            Details
            <ChevronDown size={10} aria-hidden className={cn("transition-transform", expanded && "rotate-180")} />
          </button>
        </div>
      </div>

      {expanded ? (
        <div className="border-t border-border/50 dark:border-border/30 px-3 py-2.5">
          <dl className="grid gap-2 sm:grid-cols-2">
            {proposal.current ? (
              <div>
                <dt className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-foreground-muted">Current</dt>
                <dd className="mt-0.5 text-[12px] text-foreground-secondary">{proposal.current}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-foreground-muted">Proposed</dt>
              <dd className="mt-0.5 text-[12px] font-medium text-foreground">{proposal.proposed}</dd>
            </div>
            <div>
              <dt className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-foreground-muted">Source</dt>
              <dd className="mt-0.5 text-[12px] text-foreground-secondary">{proposal.source}</dd>
            </div>
            <div>
              <dt className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-foreground-muted">Change type</dt>
              <dd className="mt-0.5 text-[12px] text-foreground-secondary">
                {proposal.action === "new" ? "New record" : "Update to existing record"}
              </dd>
            </div>
          </dl>
          {proposal.conflict ? (
            <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-[#FFF8EC] dark:bg-[#D98A0B]/20 dark:bg-[#C77A0A]/10 px-2.5 py-1.5 text-[12px] leading-relaxed text-[#8A6A1E] dark:text-[#FCD34D]/80">
              <AlertTriangle size={10} aria-hidden className="mt-[1px] shrink-0" />
              {proposal.conflict}
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function SummaryRow({ label, value, tone }: { label: string; value: number; tone?: "amber" }) {
  return (
    <li className="flex items-center justify-between gap-2">
      <span className="text-[12px] text-foreground-secondary">{label}</span>
      <span
        className={cn(
          "text-[12.5px] font-bold",
          tone === "amber" && value > 0 ? "text-[#C77A0A] dark:text-[#FCD34D]" : "text-foreground",
        )}
      >
        {value}
      </span>
    </li>
  );
}
