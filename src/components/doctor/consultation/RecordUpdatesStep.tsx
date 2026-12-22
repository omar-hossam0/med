"use client";

import { useEffect, useState } from "react";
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
import { useConsultationWorkflow } from "./ConsultationWorkflowProvider";
import type {
  ConsultationState,
  ProposalCategory,
  RecordProposal,
} from "@/lib/consultation/model";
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
import { cn } from "@/lib/cn";

const CATEGORY: Record<
  ProposalCategory,
  { icon: typeof Heart; label: string }
> = {
  condition: { icon: Heart, label: "Condition" },
  medication: { icon: Pill, label: "Medication" },
  allergy: { icon: AlertTriangle, label: "Allergy" },
  history: { icon: Clock, label: "History" },
  test: { icon: FlaskConical, label: "Test order" },
};

/**
 * Screen 07 — Medical Record Updates (Agent 2).
 *
 * Proposals are suggestions. Approving a proposal and applying it are two
 * server transitions: review records the decision, apply writes the clinical
 * row. Nothing is applied in the same call that approves it, and a failure is
 * shown rather than swallowed.
 */
export function RecordUpdatesStep({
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
  const { proposals, status } = state.recordUpdates;
  const [expanded, setExpanded] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setSelected(
      proposals
        .filter((proposal) => proposal.status === "proposed")
        .map((proposal) => proposal.id),
    );
  }, [proposals]);

  const selectable = proposals.filter(
    (proposal) => proposal.status === "proposed",
  );
  const applied = proposals.filter((proposal) => proposal.applied);
  const appliedState = applied.length > 0;
  const counts = {
    total: proposals.length,
    new: proposals.filter((proposal) => proposal.action === "new").length,
    updates: proposals.filter((proposal) => proposal.action === "update")
      .length,
    meds: proposals.filter((proposal) => proposal.category === "medication")
      .length,
    tests: proposals.filter((proposal) => proposal.category === "test").length,
    conflicts: proposals.filter((proposal) => proposal.conflict).length,
    selected: selected.length,
  };

  const toggle = (id: string) =>
    setSelected((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );

  const approveAndApply = async () => {
    setError(null);
    const targets = proposals.filter((proposal) =>
      selected.includes(proposal.id),
    );
    for (const proposal of targets) {
      if (proposal.status === "proposed") {
        const reviewed = await workflow.reviewProposal(
          state.consultationId,
          proposal.id,
          "approved",
        );
        if (!reviewed) {
          setError(workflow.lastActionError() ?? "A proposal could not be approved.");
          return;
        }
      }
    }
    for (const proposal of targets) {
      const appliedOk = await workflow.applyProposal(
        state.consultationId,
        proposal.id,
      );
      if (!appliedOk) {
        setError(workflow.lastActionError() ?? "A proposal could not be applied.");
        return;
      }
    }
  };

  const rejectAll = async () => {
    setError(null);
    for (const proposal of selectable) {
      const ok = await workflow.reviewProposal(
        state.consultationId,
        proposal.id,
        "rejected",
      );
      if (!ok) {
        setError(workflow.lastActionError() ?? "A proposal could not be rejected.");
        return;
      }
    }
  };

  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_262px]">
      <StepCard className="flex flex-col">
        <div className="px-4 pt-4 sm:px-5">
          <StepHeading
            title="Proposed Record Updates"
            description="Agent 2 proposes changes from the approved structured profile. You approve each proposal, then apply the approved ones to the record."
            badge={
              status === "applied" ? (
                <Chip tone="green">
                  <Check size={9} strokeWidth={3} aria-hidden />
                  Applied
                </Chip>
              ) : status === "deferred" ? (
                <Chip tone="gray" dot>
                  No updates
                </Chip>
              ) : status === "empty" ? (
                <Chip tone="gray" dot>
                  Not available yet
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
            <div className="flex items-start gap-2 rounded-xl border border-[#C9EEE7]/50 dark:border-primary dark:border-primary/30 bg-[#F2FBF9] dark:bg-surface-muted/50 dark:bg-primary dark:bg-primary/10 px-3 py-2.5">
              <ShieldCheck
                size={14}
                aria-hidden
                className="mt-[1px] shrink-0 text-[#0A9189] dark:text-primary-dark"
              />
              <div>
                <p className="text-[12.5px] font-semibold text-[#0A9189] dark:text-primary-dark">
                  {applied.length} update{applied.length === 1 ? "" : "s"}{" "}
                  applied to the patient record
                </p>
                <p className="mt-0.5 text-[12px] leading-relaxed text-foreground-secondary">
                  Previous values are preserved as superseded rows; nothing was
                  overwritten in place.
                </p>
              </div>
            </div>
          ) : null}

          {proposals.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-surface-muted/30 px-4 py-8 text-center">
              <p className="text-[12.5px] font-semibold text-foreground">
                No record update proposals
              </p>
              <p className="mx-auto mt-1 max-w-[420px] text-[12px] leading-relaxed text-foreground-secondary">
                Agent 2 produces proposals only from an approved structured profile. Nothing is
                proposed for this consultation, so there is nothing to review or apply. You can
                continue to the follow-up stage.
              </p>
            </div>
          ) : null}

          {proposals.map((proposal) => (
            <ProposalCard
              key={proposal.id}
              proposal={proposal}
              expanded={expanded === proposal.id}
              selected={selected.includes(proposal.id)}
              onToggleExpand={() =>
                setExpanded((current) =>
                  current === proposal.id ? null : proposal.id,
                )
              }
              onSelect={() => toggle(proposal.id)}
              disabled={proposal.status !== "proposed"}
            />
          ))}

          {error || actionError ? (
            <Notice tone="red" title="The update could not be saved">
              {error ?? actionError}
            </Notice>
          ) : null}

          <InfoNote>
            Conflicts are surfaced instead of overwriting an existing clinical
            fact. Applying a proposal keeps its source report version as
            provenance.
          </InfoNote>
        </div>

        <ActionBar className="mt-auto">
          <OutlineButton onClick={onBack} className="mr-auto">
            <ArrowLeft size={13} aria-hidden />
            Back
          </OutlineButton>
          {status === "applied" ||
          status === "deferred" ||
          status === "empty" ? (
            <PrimaryButton onClick={onContinue} arrow>
              Continue to Follow-up
            </PrimaryButton>
          ) : (
            <>
              <button
                type="button"
                onClick={() => void rejectAll()}
                disabled={selectable.length === 0 || busy !== null}
                className="h-9 rounded-full px-3 text-[12.5px] font-semibold text-foreground-muted transition hover:text-[#C0353B] disabled:opacity-50 dark:hover:text-[#FFC9D1]"
              >
                Reject All
              </button>
              <OutlineButton onClick={onContinue} disabled={busy !== null}>
                Review Later
              </OutlineButton>
              <PrimaryButton
                onClick={() => void approveAndApply()}
                disabled={selected.length === 0 || busy !== null}
                arrow
              >
                <CheckCheck size={13} aria-hidden />
                {busy ? "Applying…" : `Approve & Apply (${selected.length})`}
              </PrimaryButton>
            </>
          )}
        </ActionBar>
      </StepCard>

      <StepCard className="h-fit p-4">
        <h3 className="text-[13.5px] font-bold text-foreground">
          Update Summary
        </h3>
        <ul className="mt-2.5 space-y-2">
          <SummaryRow label="Proposed changes" value={counts.total} />
          <SummaryRow label="New records" value={counts.new} />
          <SummaryRow label="Updated records" value={counts.updates} />
          <SummaryRow label="Medication updates" value={counts.meds} />
          <SummaryRow label="Test orders" value={counts.tests} />
          <SummaryRow
            label="Conflicts"
            value={counts.conflicts}
            tone={counts.conflicts > 0 ? "amber" : undefined}
          />
        </ul>

        <div className="mt-3 rounded-xl bg-[#F7FCFB] px-3 py-2 dark:bg-surface-elevated/30">
          <p className="text-[12px] font-semibold text-foreground">
            {counts.selected} of {counts.total} selected
          </p>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-foreground-muted">
            Only selected proposals are approved and applied. Unselected ones
            stay pending.
          </p>
        </div>

        <p className="mt-2.5 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-foreground-muted">
          <ShieldCheck
            size={10}
            aria-hidden
            className="mt-[1px] shrink-0 text-primary"
          />
          Approving and applying are separate server transitions.
        </p>
      </StepCard>
    </div>
  );
}

function ProposalCard({
  proposal,
  expanded,
  selected,
  onToggleExpand,
  onSelect,
  disabled,
}: {
  proposal: RecordProposal;
  expanded: boolean;
  selected: boolean;
  onToggleExpand: () => void;
  onSelect: () => void;
  disabled: boolean;
}) {
  const meta = CATEGORY[proposal.category];
  const Icon = meta.icon;
  const statusLabel =
    proposal.status === "applied"
      ? "Applied"
      : proposal.status === "approved"
        ? "Approved"
        : proposal.status === "rejected"
          ? "Rejected"
          : "Proposed";

  return (
    <article
      className={cn(
        "rounded-xl border border-border bg-surface transition-colors duration-150",
        selected && !disabled
          ? "border-primary/50"
          : "border-border/50 dark:border-border/30",
      )}
    >
      <div className="flex items-start gap-2.5 px-3 py-2.5">
        <label className="mt-[2px] flex cursor-pointer items-center">
          <input
            type="checkbox"
            checked={selected}
            onChange={onSelect}
            disabled={disabled}
            className="peer sr-only"
            aria-label={`Select ${proposal.title}`}
          />
          <span
            aria-hidden
            className={cn(
              "grid h-[17px] w-[17px] place-items-center rounded-[4px] border transition peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--focus-ring)]",
              selected
                ? "border-primary bg-primary text-white"
                : "border-border/50 text-transparent dark:border-border/30",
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
          <p className="text-[12px] font-bold text-foreground">
            {proposal.title}
          </p>
          <p className="mt-0.5 text-[12px] leading-relaxed text-foreground-secondary">
            {proposal.detail}
          </p>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1">
          <Chip
            tone={
              proposal.applied
                ? "green"
                : proposal.status === "rejected"
                  ? "red"
                  : "green"
            }
          >
            {proposal.action === "new" ? "New" : "Update"}
          </Chip>
          <span className="text-[11px] text-foreground-muted">
            {statusLabel}
          </span>
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={expanded}
            className="inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-foreground-muted transition hover:text-primary"
          >
            Details
            <ChevronDown
              size={10}
              aria-hidden
              className={cn("transition-transform", expanded && "rotate-180")}
            />
          </button>
        </div>
      </div>

      {expanded ? (
        <div className="border-t border-border/50 px-3 py-2.5 dark:border-border/30">
          <dl className="grid gap-2 sm:grid-cols-2">
            <div>
              <dt className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-foreground-muted">
                Proposed
              </dt>
              <dd className="mt-0.5 text-[12px] font-medium text-foreground">
                {proposal.proposed ?? "No field changes supplied."}
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-foreground-muted">
                Source
              </dt>
              <dd className="mt-0.5 text-[12px] text-foreground-secondary">
                {proposal.source}
              </dd>
            </div>
          </dl>
          {proposal.conflict ? (
            <p className="mt-2 flex items-start gap-1.5 rounded-lg bg-[#FFF8EC] px-2.5 py-1.5 text-[12px] leading-relaxed text-[#8A6A1E] dark:bg-[#C77A0A]/10 dark:text-[#FCD34D]/80">
              <AlertTriangle
                size={10}
                aria-hidden
                className="mt-[1px] shrink-0"
              />
              {proposal.conflict}
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

function SummaryRow({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone?: "amber";
}) {
  return (
    <li className="flex items-center justify-between gap-2">
      <span className="text-[12px] text-foreground-secondary">{label}</span>
      <span
        className={cn(
          "text-[12.5px] font-bold",
          tone === "amber" && value > 0
            ? "text-[#C77A0A] dark:text-[#FCD34D]"
            : "text-foreground",
        )}
      >
        {value}
      </span>
    </li>
  );
}
