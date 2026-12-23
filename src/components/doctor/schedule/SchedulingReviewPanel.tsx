"use client";

/**
 * Clinical review surface for AI scheduling recommendations.
 *
 * Only the doctor who owns the scheduling run can see these rows, and the
 * backend re-checks care access on the detail path. The UI labels every AI
 * field as decision support — it never presents the classification as a
 * diagnosis, and approving a recommendation does NOT create an appointment.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useVisibleInterval } from "@/lib/hooks/useVisibleInterval";
import { Brain, ChevronDown, ChevronUp, Loader2, ShieldAlert } from "lucide-react";
import {
  ApiError,
  doctorApi,
  type ApiSchedulingReview,
} from "@/lib/api/doctor";
import { cn } from "@/lib/cn";

const URGENCY_LABEL: Record<number, string> = {
  1: "Critical",
  2: "Emergent",
  3: "Urgent",
  4: "Semi-urgent",
  5: "Routine",
};

const STATUS_LABEL: Record<ApiSchedulingReview["schedulingStatus"], string> = {
  proposed: "Suggested",
  moved_up: "Moved up",
  review_required: "Awaiting review",
  after_estimated_wait: "Past estimated wait",
  waiting_list: "No slot assigned",
  emergency_escalation: "Emergency escalation",
};

function formatSlot(value: string | null, timezone?: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: timezone,
  });
}

function describe(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "review_already_decided") return "This recommendation already has a decision.";
    if (error.code === "clinical_access_denied") return "You are not authorized to review this patient's case.";
    return error.message;
  }
  return "The review could not be completed. Please try again.";
}

export function SchedulingReviewPanel() {
  const linkedId = useSearchParams().get("review");
  const [open, setOpen] = useState(Boolean(linkedId));
  const [status, setStatus] = useState<"pending" | "all">(linkedId ? "all" : "pending");
  const [reviews, setReviews] = useState<ApiSchedulingReview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const sequence = useRef(0);
  const inFlight = useRef(false);
  const deciding = useRef(false);
  const invalidate = useCallback(() => { sequence.current++; inFlight.current = false; }, []);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const token = ++sequence.current;
    setLoading(true);
    setError(null);
    try {
      const result = await doctorApi.listSchedulingReviews(status);
      if (token !== sequence.current) return;
      if (linkedId && status === "all" && !result.reviews.some(row=>row.id===linkedId)) {
        const {review} = await doctorApi.getSchedulingReview(linkedId);
        if (token !== sequence.current) return;
        setReviews([review, ...result.reviews]);
      } else setReviews(linkedId ? [...result.reviews].sort((a,b)=>Number(b.id===linkedId)-Number(a.id===linkedId)) : result.reviews);
    } catch (caught) {
      if(token === sequence.current) setError(describe(caught));
    } finally {
      if(token === sequence.current){inFlight.current=false;setLoading(false);}
    }
  }, [status, linkedId]);

  useEffect(() => {
    invalidate();
    void load();
    const focus = () => { if(document.visibilityState === "visible") void load(); };
    window.addEventListener("focus",focus);
    return () => {invalidate();window.removeEventListener("focus",focus);};
  }, [load, invalidate]);
  useEffect(()=>{if(linkedId){setOpen(true);setStatus("all");}},[linkedId]);
  useVisibleInterval(load,30_000,!busyId);

  const decide = async (review: ApiSchedulingReview, decision: "approved" | "rejected") => {
    if (deciding.current) return;
    deciding.current=true;
    setBusyId(review.id);
    setError(null);
    try {
      await doctorApi.decideSchedulingReview(review.id, {
        decision,
        note: noteById[review.id]?.trim() || undefined,
      });
      sequence.current++;
      inFlight.current=false;
      await load();
    } catch (caught) {
      sequence.current++;
      inFlight.current=false;
      await load();
      setError(describe(caught));
    } finally {
      deciding.current=false;
      setBusyId(null);
    }
  };

  const pendingCount = reviews.filter((row) => row.canReview).length;

  return (
    <section className="mb-3 rounded-2xl border border-[#E6EFEE] bg-white dark:border-border dark:bg-surface">
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left"
      >
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#F3E8FF] text-[#7E22CE] dark:bg-[#443E62] dark:text-[#E9D5FF]">
          <Brain size={14} aria-hidden />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[12.5px] font-bold text-[#0F2D4A] dark:text-foreground">
            AI Scheduling Reviews
          </span>
          <span className="block text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">
            {loading
              ? "Loading recommendations…"
              : error && reviews.length === 0 ? "Review list unavailable — expand to retry"
              : pendingCount > 0
                ? `${pendingCount} recommendation(s) awaiting your clinical review`
                : "No recommendations awaiting review"}
          </span>
        </span>
        {open ? (
          <ChevronUp size={14} className="shrink-0 text-[#5B6B7C] dark:text-foreground-muted" aria-hidden />
        ) : (
          <ChevronDown size={14} className="shrink-0 text-[#5B6B7C] dark:text-foreground-muted" aria-hidden />
        )}
      </button>

      {open ? (
        <div className="space-y-2 border-t border-[#EDF3F3] px-3 py-2.5 dark:border-border">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-full bg-[#F1F5F4] p-0.5 dark:bg-surface-muted">
              {(["pending", "all"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setStatus(value)}
                  aria-pressed={status === value}
                  className={cn(
                    "rounded-full px-2.5 py-1 text-[11px] font-semibold transition",
                    status === value
                      ? "bg-white text-[#0F2D4A] shadow-sm dark:bg-surface-elevated dark:text-foreground"
                      : "text-[#5B6B7C] dark:text-foreground-secondary",
                  )}
                >
                  {value === "pending" ? "Pending" : "All"}
                </button>
              ))}
            </div>
            <p className="text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">
              AI classification is decision support, not a diagnosis. Approval does not book the appointment.
            </p>
          </div>

          {error ? (
            <p role="alert" className="rounded-lg bg-[#FDECEF] px-2.5 py-2 text-[11.5px] text-[#9B2C3A] dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]">
              {error}
            </p>
          ) : null}

          {!loading && reviews.length === 0 && !error ? (
            <p className="rounded-xl border border-dashed border-[#E1EBEA] px-3 py-6 text-center text-[11.5px] text-[#5B6B7C] dark:border-border dark:text-foreground-muted">
              {status === "pending"
                ? "No pending recommendations. Select All to see previous decisions."
                : "No recommendations found. Results appear here after the front desk runs AI Smart Scheduling for you."}
            </p>
          ) : null}

          <ul className="space-y-2">
            {reviews.map((review) => {
              const urgent = review.urgencyLevel <= 2 || review.schedulingStatus === "emergency_escalation";
              return (
                <li
                  key={review.id}
                  className={cn(
                    "rounded-xl border px-3 py-2.5",
                    urgent
                      ? "border-[#F3C9CF] bg-[#FFF8F8] dark:border-[#E5484D]/40 dark:bg-[#E5484D]/10"
                      : "border-[#E6EFEE] dark:border-border",
                  )}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                      {review.patientName ?? "Patient"}
                    </p>
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-0.5 text-[10px] font-bold",
                        urgent
                          ? "bg-[#FFE4E6] text-[#BE123C] dark:bg-[#513542] dark:text-[#FDA4AF]"
                          : "bg-[#E2E8F0] text-[#475569] dark:bg-[#3A4658] dark:text-[#E2E8F0]",
                      )}
                    >
                      AI urgency {review.urgencyLevel} · {URGENCY_LABEL[review.urgencyLevel] ?? "—"}
                    </span>
                    <span className="rounded-full bg-[#F1F5F4] px-1.5 py-0.5 text-[10px] font-semibold text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-secondary">
                      {STATUS_LABEL[review.schedulingStatus]}
                    </span>
                    <span className="ml-auto text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">
                      Requested {formatSlot(review.requestedAt)}
                    </span>
                  </div>

                  {review.caseDescription ? (
                    <p className="mt-1.5 rounded-lg bg-[#F7FBFA] px-2.5 py-1.5 text-[11.5px] leading-relaxed text-[#33475B] dark:bg-surface-muted dark:text-foreground-secondary">
                      {review.caseDescription}
                    </p>
                  ) : null}

                  <dl className="mt-1.5 grid gap-x-4 gap-y-1 text-[11px] sm:grid-cols-2">
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#5B6B7C] dark:text-foreground-muted">AI assessment</dt>
                      <dd className="text-right text-[#33475B] dark:text-foreground-secondary">{review.aiReason || "—"}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#5B6B7C] dark:text-foreground-muted">Suggested appointment</dt>
                      <dd className="text-right font-medium text-[#0F2D4A] dark:text-foreground">
                        {formatSlot(review.suggestedAppointmentAt, review.timezone)}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#5B6B7C] dark:text-foreground-muted">Estimated max wait</dt>
                      <dd className="text-right text-[#33475B] dark:text-foreground-secondary">
                        {review.maxSafeWaitHours === null ? "—" : `${review.maxSafeWaitHours} h (model estimate)`}
                      </dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[#5B6B7C] dark:text-foreground-muted">Red flags</dt>
                      <dd className="text-right text-[#33475B] dark:text-foreground-secondary">
                        {review.redFlags.length > 0 ? review.redFlags.join(", ") : "None reported"}
                      </dd>
                    </div>
                  </dl>

                  {review.schedulingStatus === "emergency_escalation" ? (
                    <p className="mt-1.5 flex items-center gap-1.5 rounded-lg bg-[#FFE4E6] px-2.5 py-1.5 text-[11px] font-semibold text-[#BE123C] dark:bg-[#513542] dark:text-[#FDA4AF]">
                      <ShieldAlert size={12} aria-hidden />
                      Emergency escalation. No appointment was assigned and no emergency service was contacted —
                      follow your clinical escalation policy.
                    </p>
                  ) : null}

                  <p className="mt-1.5 text-xs text-foreground-secondary">{review.proposalStatus}{review.expiresAt ? ` · Expires ${formatSlot(review.expiresAt, review.timezone)} (${review.timezone})` : ""}</p>
                  {review.canReview ? (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <input
                        value={noteById[review.id] ?? ""}
                        onChange={(event) =>
                          setNoteById((current) => ({ ...current, [review.id]: event.target.value }))
                        }
                        placeholder="Optional review note"
                        aria-label="Review note"
                        className="h-8 min-w-[180px] flex-1 rounded-lg border border-[#E1EBEA] bg-white px-2.5 text-[11.5px] text-[#0F2D4A] dark:border-border dark:bg-input-background dark:text-foreground"
                      />
                      <button
                        type="button"
                        onClick={() => void decide(review, "approved")}
                        disabled={busyId === review.id}
                        className="inline-flex h-8 items-center gap-1 rounded-full bg-primary px-3 text-[11.5px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                      >
                        {busyId === review.id ? <Loader2 size={11} className="animate-spin" aria-hidden /> : null}
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() => void decide(review, "rejected")}
                        disabled={busyId === review.id}
                        className="inline-flex h-8 items-center rounded-full border border-[#E5A7B0] px-3 text-[11.5px] font-semibold text-[#9B2C3A] disabled:opacity-60 dark:border-[#E5484D]/50 dark:text-[#FFC9D1]"
                      >
                        Reject
                      </button>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">
                      {review.reviewStatus === "approved"
                        ? `Approved${review.reviewedAt ? ` ${formatSlot(review.reviewedAt, review.timezone)}` : ""} — ${review.canConfirm ? "the front desk can now confirm the booking." : review.proposalStatus === "booked" ? "appointment confirmed." : "the front desk must review the current scheduling state."}`
                        : review.reviewStatus === "rejected"
                          ? "Rejected — no booking will be made from this recommendation."
                          : `Proposal ${review.proposalStatus}.`}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
