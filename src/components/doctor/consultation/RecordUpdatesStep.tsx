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
 * Screen 07 — Medical Record Updates.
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
  const [saving, setSaving] = useState(false);
  const locked = saving || busy !== null;
  const pending = proposals.filter(({ status }) => status === "proposed" || status === "approved");
  const chosen = pending.filter(({ id }) => selected.includes(id));
  const toReview = chosen.filter(({ status }) => status === "proposed");
  const toApply = chosen.filter(({ status }) => status === "approved");
  const applied = proposals.filter((proposal) => proposal.applied);
  const appliedState = applied.length > 0;
  const counts = {
    total: pending.length,
    new: pending.filter((proposal) => proposal.action === "new").length,
    updates: pending.filter((proposal) => proposal.action === "update")
      .length,
    meds: pending.filter((proposal) => proposal.category === "medication")
      .length,
    tests: pending.filter((proposal) => proposal.category === "test").length,
    conflicts: pending.filter((proposal) => proposal.conflict).length,
    selected: chosen.length,
  };

  const toggle = (id: string) =>
    setSelected((current) =>
      current.includes(id)
        ? current.filter((item) => item !== id)
        : [...current, id],
    );

  const save = async (decision: "approved" | "rejected" | "apply") => {
    const targets = decision === "apply" ? toApply : toReview;
    setError(null);
    setSaving(true);
    try {
      for (const { id } of targets) {
        const ok = decision === "apply"
          ? await workflow.applyProposal(state.consultationId, id)
          : await workflow.reviewProposal(state.consultationId, id, decision);
        if (!ok) {
          setError(workflow.lastActionError() ?? "Check the saved decisions before retrying.");
          return;
        }
        setSelected((current) => current.filter((item) => item !== id));
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_262px]">
      <StepCard className="flex flex-col">
        <div className="px-4 pt-4 sm:px-5">
          <StepHeading
            title="Proposed Record Updates"
            description="Medora prepares proposals from approved Report 2 sections. Review each change, then select approved items to apply them to the chart."
            badge={
              status === "applied" ? (
                <Chip tone="green">
                  <Check size={9} strokeWidth={3} aria-hidden />
                  Applied
                </Chip>
              ) : status === "deferred" ? (
                <Chip tone="gray" dot>
                  No pending updates
                </Chip>
              ) : status === "empty" ? (
                <Chip tone="gray" dot>
                  No proposals
                </Chip>
              ) : (
                <Chip tone="amber" dot>
                  {pending.some((item) => item.status === "proposed") ? "Awaiting review" : "Ready to apply"}
                </Chip>
              )
            }
          />
        </div>

        <div className="space-y-2 px-4 pb-4 pt-3.5 sm:px-5">
          {appliedState ? (
            <div className="flex items-start gap-2 rounded-xl border border-border bg-surface-muted px-3 py-2.5">
              <ShieldCheck
                size={14}
                aria-hidden
                className="mt-[1px] shrink-0 text-foreground"
              />
              <div>
                <p className="text-[12.5px] font-semibold text-foreground">
                  {applied.length} update{applied.length === 1 ? "" : "s"}{" "}
                  applied to the patient record
                </p>
                <p className="mt-0.5 whitespace-pre-wrap text-[12px] leading-relaxed text-foreground-secondary">
                  When an entry changes, its previous version stays in the record history.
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
                No changes are waiting for review. You can continue to follow-up.
              </p>
            </div>
          ) : null}

          {proposals.map((proposal) => (
            <ProposalCard
              key={proposal.id}
              proposal={proposal}
              expanded={expanded === proposal.id}
              selected={chosen.some((item) => item.id === proposal.id)}
              onToggleExpand={() =>
                setExpanded((current) =>
                  current === proposal.id ? null : proposal.id,
                )
              }
              onSelect={() => toggle(proposal.id)}
              disabled={locked || (proposal.status !== "proposed" && proposal.status !== "approved")}
            />
          ))}

          {error || actionError ? (
            <Notice tone="red" title="The update could not be saved">
              {error ?? actionError}
            </Notice>
          ) : null}

          <InfoNote>
            Check the source report and any previous entry before applying a change.
          </InfoNote>
        </div>

        <ActionBar className="mt-auto">
          <OutlineButton onClick={onBack} disabled={locked} className="mr-auto">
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
              <OutlineButton onClick={onContinue} disabled={locked}>
                Review Later
              </OutlineButton>
              {pending.some(({ status }) => status === "proposed") && (
                <>
                  <OutlineButton onClick={() => void save("rejected")} disabled={!toReview.length || locked}>
                    Reject ({toReview.length})
                  </OutlineButton>
                  <PrimaryButton onClick={() => void save("approved")} disabled={!toReview.length || locked}>
                    <Check size={13} aria-hidden />
                    Approve ({toReview.length})
                  </PrimaryButton>
                </>
              )}
              {pending.some(({ status }) => status === "approved") && (
                <PrimaryButton onClick={() => void save("apply")} disabled={!toApply.length || locked}>
                  <CheckCheck size={13} aria-hidden />
                  Apply to chart ({toApply.length})
                </PrimaryButton>
              )}
            </>
          )}
        </ActionBar>
      </StepCard>

      <StepCard className="h-fit p-4">
        <h3 className="text-[13.5px] font-bold text-foreground">
          Update Summary
        </h3>
        <ul className="mt-2.5 space-y-2">
          <SummaryRow label="Pending changes" value={counts.total} />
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

        <div className="mt-3 rounded-xl bg-surface-muted px-3 py-2">
          <p className="text-[12px] font-semibold text-foreground">
            {counts.selected} of {counts.total} selected
          </p>
          <p className="mt-0.5 text-[11.5px] leading-relaxed text-foreground-secondary">
            After approval, select the items again to apply them. Unselected items stay pending.
          </p>
        </div>

        <p className="mt-2.5 flex items-start gap-1.5 text-[11.5px] leading-relaxed text-foreground-secondary">
          <ShieldCheck
            size={10}
            aria-hidden
            className="mt-[1px] shrink-0 text-primary"
          />
          Only Apply to chart changes the medical record.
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
          : proposal.status === "superseded"
            ? "Superseded"
            : "Proposed";

  return (
    <article
      className={cn(
        "min-w-0 [overflow-wrap:anywhere] rounded-xl border border-border bg-surface transition-colors duration-150",
        selected && !disabled
          ? "border-primary/50"
          : "border-border/50 dark:border-border/30",
      )}
    >
      <div className="flex items-start gap-2.5 px-3 py-2.5">
        <label className="flex min-h-6 min-w-6 cursor-pointer items-center justify-center">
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
                ? "border-primary bg-primary text-primary-foreground"
                : "border-foreground-secondary text-transparent",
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
          <p className="mt-0.5 text-[11.5px] text-foreground-secondary">{proposal.source}</p>
          <p className="mt-0.5 whitespace-pre-wrap text-[12px] leading-relaxed text-foreground-secondary">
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
                  : proposal.status === "superseded" ? "gray" : "green"
            }
          >
            {proposal.action === "new" ? "New" : "Update"}
          </Chip>
          <span className="text-[11px] text-foreground-secondary">
            {statusLabel}
          </span>
          <button
            type="button"
            onClick={onToggleExpand}
            aria-expanded={expanded}
            className="inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-foreground-secondary transition hover:text-foreground"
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

      {proposal.conflict ? (
        <p className="mx-3 mb-2 flex items-start gap-1.5 rounded-lg bg-surface-muted px-2.5 py-1.5 text-[12px] leading-relaxed text-foreground">
          <AlertTriangle
            size={10}
            aria-hidden
            className="mt-[1px] shrink-0"
          />
          <span>Previous entry · {proposal.conflict}</span>
        </p>
      ) : null}
      {expanded ? (
        <div className="border-t border-border/50 px-3 py-2.5 dark:border-border/30">
          <dl>
            <div>
              <dt className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-foreground-secondary">
                Proposed
              </dt>
              <dd className="mt-0.5 text-[12px] font-medium text-foreground">
                {proposal.proposed ?? "No field changes supplied."}
              </dd>
            </div>
          </dl>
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
            ? "text-foreground font-extrabold"
            : "text-foreground",
        )}
      >
        {value}
      </span>
    </li>
  );
}
