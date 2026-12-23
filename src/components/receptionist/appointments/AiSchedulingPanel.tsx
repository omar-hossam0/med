"use client";

/**
 * AI Smart Scheduling panel.
 *
 * Lives inside Receptionist -> Appointments -> Pending. It is an operational
 * tool: it shows WHO has a proposed slot and WHAT the next action is, never the
 * patient's clinical text, the AI's reasoning, red flags or urgency level.
 *
 * The browser never talks to the Python Scheduler. Every call goes to the
 * authenticated Express gateway, which builds the trusted payload from
 * authorised records and owns the booking transaction.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { SelectField } from "@/components/ui/SelectField";
import { CalendarClock, CheckCircle2, Loader2, RefreshCw, Sparkles, TriangleAlert } from "lucide-react";
import { ApiError, staffApi, type ApiAiSchedulingRunRow, type ApiAiSchedulingRunSummary } from "@/lib/api/staff";
import type { ApiDoctor } from "@/lib/api/staff";
import { GhostBtn, Modal, PrimaryBtn, TONE } from "./ui";
import { cn } from "@/lib/cn";

const STATUS_LABEL: Record<ApiAiSchedulingRunRow["schedulingStatus"], string> = {
  proposed: "Suggested",
  moved_up: "Moved up",
  review_required: "Awaiting clinical review",
  after_estimated_wait: "Review required — past estimated wait",
  waiting_list: "No available slot",
  emergency_escalation: "Clinical escalation required",
};

const STATUS_TONE: Record<ApiAiSchedulingRunRow["schedulingStatus"], keyof typeof TONE> = {
  proposed: "blue",
  moved_up: "purple",
  review_required: "amber",
  after_estimated_wait: "amber",
  waiting_list: "neutral",
  emergency_escalation: "red",
};

const PROPOSAL_LABEL: Record<ApiAiSchedulingRunRow["proposalStatus"], string> = {
  active: "Ready",
  booked: "Booking confirmed",
  expired: "Proposal expired",
  superseded: "Superseded",
  invalidated: "Regeneration required",
};

function today(offset = 0, timezone = "Africa/Cairo") {
  const parts = new Intl.DateTimeFormat("en-GB", {year:"numeric",month:"2-digit",day:"2-digit",timeZone:timezone}).formatToParts(new Date());
  const value = (type: string) => Number(parts.find(part=>part.type===type)?.value);
  const date = new Date(Date.UTC(value("year"),value("month")-1,value("day")+offset));
  return date.toISOString().slice(0, 10);
}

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

function formatRequested(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** Map a gateway error to an operational message the front desk can act on. */
function describe(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "scheduler_disabled":
        return "AI scheduling is switched off on this server. Manual booking is unaffected.";
      case "scheduler_not_configured":
        return "AI scheduling is not configured. Manual booking is unaffected.";
      case "scheduler_real_patients_disabled":
        return "AI scheduling of real patient cases is not approved yet. Use manual booking.";
      case "scheduler_unavailable":
        return "The AI scheduling service is temporarily unavailable. Manual booking still works.";
      case "scheduler_timeout":
        return "The AI scheduling service timed out. Please retry, or book manually.";
      case "scheduler_rate_limited":
        return "The AI scheduling service is busy. Please retry in a moment.";
      case "scheduler_provider_error":
        return "The triage provider could not classify the requests. Nothing was booked.";
      case "scheduler_invalid_response":
        return "The AI scheduling service returned an unusable result. Nothing was booked.";
      case "review_required":
        return "A clinician must approve this recommendation before it can be booked.";
      case "proposal_expired":
        return "This proposal has expired. Generate a new schedule.";
      case "proposal_not_actionable":
        return "This proposal is no longer active. Generate a new schedule.";
      case "stale_proposal":
        return "The request changed after this schedule was generated. Generate a new schedule.";
      case "version_conflict":
        return "This appointment was changed by someone else. Reload and try again.";
      case "slot_taken":
        return "That slot is no longer free. Generate a new schedule.";
      default:
        return error.message;
    }
  }
  return "The request could not be completed. Please try again.";
}

export function AiSchedulingPanel({
  open,
  onClose,
  onBooked,
  onGenerated,
  replacement,
}: {
  open: boolean;
  onClose: () => void;
  onBooked?: () => void;
  onGenerated?: () => void;
  replacement?: ApiAiSchedulingRunRow | null;
}) {
  const [doctors, setDoctors] = useState<ApiDoctor[]>([]);
  const [doctorsError, setDoctorsError] = useState<string | null>(null);

  const [doctorId, setDoctorId] = useState(replacement?.doctorId ?? "");
  const [consultationType, setConsultationType] = useState<"in_person" | "online">(replacement?.consultationType ?? "in_person");
  const [from, setFrom] = useState(today(1,replacement?.timezone));
  const [to, setTo] = useState(today(4,replacement?.timezone));

  const [eligibleCount, setEligibleCount] = useState<number | null>(null);
  const [slotCount, setSlotCount] = useState<number | null>(null);
  const [checking, setChecking] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [run, setRun] = useState<ApiAiSchedulingRunSummary | null>(null);
  const [rows, setRows] = useState<ApiAiSchedulingRunRow[]>([]);
  const [refreshingRun, setRefreshingRun] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const eligibilitySequence = useRef(0);

  useEffect(() => {
    if (!open || doctors.length > 0) return;
    let cancelled = false;
    void (async () => {
      try {
        const result = await staffApi.listDoctors({});
        if (!cancelled) setDoctors(result.doctors);
      } catch (caught) {
        if (!cancelled) setDoctorsError(describe(caught));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, doctors.length]);

  const checkEligibility = useCallback(async () => {
    if (!doctorId) return;
    const sequence = ++eligibilitySequence.current;
    setChecking(true);
    setError(null);
    try {
      const result = await staffApi.aiSchedulingEligible({
        doctor_id: doctorId,
        consultation_type: consultationType,
        from,
        to,
      });
      if (sequence !== eligibilitySequence.current) return;
      setEligibleCount(result.eligibleCount);
      setSlotCount(result.availableSlotCount);
    } catch (caught) {
      if (sequence !== eligibilitySequence.current) return;
      setEligibleCount(null);
      setSlotCount(null);
      setError(describe(caught));
    } finally {
      if (sequence === eligibilitySequence.current) setChecking(false);
    }
  }, [doctorId, consultationType, from, to]);

  useEffect(() => {
    if (!open || !doctorId) return;
    void checkEligibility();
  }, [open, doctorId, consultationType, from, to, checkEligibility]);

  const reloadRun = async (runId: string) => {
    const refreshed = await staffApi.aiSchedulingGetRun(runId);
    setRun(refreshed.run);
    setRows(refreshed.results);
  };

  const refresh = async () => {
    if (!run) {
      await checkEligibility();
      return;
    }
    setRefreshingRun(true);
    try {
      await Promise.all([checkEligibility(), reloadRun(run.id)]);
    } catch (caught) {
      setError(describe(caught));
    } finally {
      setRefreshingRun(false);
    }
  };

  const generate = async () => {
    if (!doctorId || generating || refreshingRun || confirmingId) return;
    setGenerating(true);
    setError(null);
    setNotice(null);
    setRun(null);
    setRows([]);
    try {
      const result = await staffApi.aiSchedulingCreateRun({
        doctor_id: doctorId,
        consultation_type: consultationType,
        from,
        to,
        replace_proposal_id: replacement?.id,
      });
      setRun(result.run);
      setRows(result.results);
      onGenerated?.();
      if (result.message) setNotice(result.message);
      else if (result.results.length === 0) setNotice("No requests are currently eligible for AI scheduling.");
    } catch (caught) {
      setError(describe(caught));
      onGenerated?.();
    } finally {
      setGenerating(false);
    }
  };

  const confirm = async (row: ApiAiSchedulingRunRow) => {
    if (confirmingId || refreshingRun || generating) return;
    setConfirmingId(row.id);
    setError(null);
    setNotice(null);
    try {
      // The backend re-reads the version; the client only supplies the one it saw.
      await staffApi.aiSchedulingConfirm(row.id, row.appointmentVersion);
      setNotice(`Appointment confirmed for ${row.patientName ?? "the patient"}.`);
      if (run) await reloadRun(run.id);
      onBooked?.();
    } catch (caught) {
      setError(describe(caught));
      if (run) await reloadRun(run.id).catch(()=>{});
    } finally {
      setConfirmingId(null);
    }
  };

  const selectedDoctor = useMemo(() => doctors.find((item) => item.id === doctorId) ?? null, [doctors, doctorId]);
  const actionable = rows.filter((row) => row.canConfirm).length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="AI Smart Scheduling"
      subtitle="Proposes appointment times for flexible requests. Nothing is booked until a clinician approves and the front desk confirms."
      width={980}
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-[#5B6B7C] dark:text-foreground-muted">
            AI proposals are decision support only. Review the original request before confirming.
          </p>
          <div className="flex items-center gap-2">
            <GhostBtn onClick={onClose}>Close</GhostBtn>
            <PrimaryBtn onClick={() => void generate()} disabled={!doctorId || checking || generating || refreshingRun || Boolean(confirmingId) || (!replacement && eligibleCount === 0) || Boolean(replacement && run?.status === "completed")}>
              {generating ? <Loader2 size={14} className="animate-spin" aria-hidden /> : <Sparkles size={14} aria-hidden />}
              {generating ? "Generating…" : replacement ? "Generate replacement" : "Generate Schedule"}
            </PrimaryBtn>
          </div>
        </div>
      }
    >
      <div className="space-y-3">
        <Link href="/receptionist/appointments?tab=ai-scheduling" onClick={onClose} className="inline-flex rounded-full border border-border px-3 py-2 text-xs font-semibold text-foreground">View saved scheduling work</Link>
        {replacement && <p className="text-sm text-foreground-secondary">Generate a fresh recommendation for {replacement.patientName ?? "this patient"}. The doctor must review it again.</p>}
        {doctorsError ? (
          <div role="alert" className="rounded-xl border border-[#F3C9CF] bg-[#FDECEF] px-3 py-2 text-[12px] text-[#9B2C3A] dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]">
            {doctorsError}
          </div>
        ) : null}

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <SelectField id="ai-scheduling-doctor" label="Doctor" placeholder="Select a doctor" height={36} value={doctorId || "none"}
            options={[{value:"none",label:"Select a doctor",disabled:true},...doctors.filter(d=>!replacement || d.id===replacement.doctorId).map(d=>({value:d.id,label:d.name+(d.specialty ? ` — ${d.specialty}` : "")}))]}
            onChange={value=>{setDoctorId(value);setRun(null);setRows([]);setNotice(null);}}/>
          <SelectField id="ai-scheduling-consultation-type" label="Consultation type" placeholder="Select type" height={36} value={consultationType}
            options={[{value:"in_person",label:"In person"},{value:"online",label:"Online"}].filter(o=>!replacement || o.value===replacement.consultationType)}
            onChange={value=>setConsultationType(value as "in_person" | "online")}/>

          <label className="block">
            <span className="block text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#5B6B7C] dark:text-foreground-muted">
              From
            </span>
            <input
              type="date"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-[#E1EBEA] bg-white px-2.5 text-[12.5px] text-[#0F2D4A] dark:border-border dark:bg-input-background dark:text-foreground"
            />
          </label>

          <label className="block">
            <span className="block text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#5B6B7C] dark:text-foreground-muted">
              To
            </span>
            <input
              type="date"
              value={to}
              onChange={(event) => setTo(event.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-[#E1EBEA] bg-white px-2.5 text-[12.5px] text-[#0F2D4A] dark:border-border dark:bg-input-background dark:text-foreground"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[#E6EFEE] bg-[#FBFEFD] px-3 py-2 dark:border-border dark:bg-surface-muted">
          <span className="inline-flex items-center gap-1.5 text-[12px] text-[#33475B] dark:text-foreground-secondary">
            <CalendarClock size={13} aria-hidden />
            {checking ? "Checking eligible requests…" : `${replacement ? 1 : eligibleCount ?? 0} ${replacement ? "replacement" : "new eligible"} request(s) · ${slotCount ?? 0} available slot(s)`}
          </span>
          {selectedDoctor ? (
            <span className="text-[11px] text-[#5B6B7C] dark:text-foreground-muted">
              {selectedDoctor.name}
              {selectedDoctor.specialty ? ` · ${selectedDoctor.specialty}` : ""}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={!doctorId || checking || refreshingRun || generating || Boolean(confirmingId)}
            className="ml-auto inline-flex items-center gap-1 text-[11px] font-semibold text-[#087F78] disabled:opacity-50 dark:text-foreground-secondary"
          >
            <RefreshCw size={11} aria-hidden /> Refresh
          </button>
        </div>

        {error ? (
          <div role="alert" className="rounded-xl border border-[#F3C9CF] bg-[#FDECEF] px-3 py-2 text-[12px] text-[#9B2C3A] dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]">
            {error}
          </div>
        ) : null}

        {notice ? (
          <div className="rounded-xl border border-[#BFE8E2] bg-[#F1FBF9] px-3 py-2 text-[12px] text-[#0F6B63] dark:border-primary/40 dark:bg-primary/15 dark:text-primary-light">
            {notice}
          </div>
        ) : null}

        {rows.length > 0 ? (
          <div className="overflow-x-auto rounded-xl border border-[#E6EFEE] dark:border-border">
            <table className="w-full min-w-[720px] border-collapse text-left">
              <thead className="bg-[#F7FBFA] text-[10.5px] uppercase tracking-[0.06em] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-muted">
                <tr>
                  <th className="px-3 py-2 font-semibold">Patient</th>
                  <th className="px-3 py-2 font-semibold">Requested</th>
                  <th className="px-3 py-2 font-semibold">Suggested appointment</th>
                  <th className="px-3 py-2 font-semibold">Scheduling</th>
                  <th className="px-3 py-2 font-semibold">Proposal</th>
                  <th className="px-3 py-2 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EDF3F3] text-[12px] dark:divide-border">
                {rows.map((row) => {
                  const tone = TONE[STATUS_TONE[row.schedulingStatus]];
                  return (
                    <tr key={row.id} className="align-top">
                      <td className="px-3 py-2 font-medium text-[#0F2D4A] dark:text-foreground">
                        {row.patientName ?? "Patient"}
                      </td>
                      <td className="px-3 py-2 text-[#5B6B7C] dark:text-foreground-secondary">
                        {formatRequested(row.requestedAt)}
                      </td>
                      <td className="px-3 py-2 text-[#0F2D4A] dark:text-foreground">
                        {formatSlot(row.suggestedAppointmentAt, row.timezone)}
                      </td>
                      <td className="px-3 py-2">
                        <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold", tone.bg, tone.fg)}>
                          <span className={cn("h-1.5 w-1.5 rounded-full", tone.dot)} />
                          {STATUS_LABEL[row.schedulingStatus]}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-[#5B6B7C] dark:text-foreground-secondary">
                        {PROPOSAL_LABEL[row.proposalStatus] ?? row.proposalStatus}
                        {row.reviewStatus === "pending" && row.proposalStatus === "active" ? (
                          <span className="ml-1 text-[10.5px] text-[#92400E] dark:text-[#FCD34D]">· awaiting review</span>
                        ) : null}
                      </td>
                      <td className="px-3 py-2">
                        {row.canConfirm ? (
                          <button
                            type="button"
                            onClick={() => { if (window.confirm(`Confirm the proposed appointment for ${row.patientName ?? "this patient"} at ${formatSlot(row.suggestedAppointmentAt, row.timezone)} (${row.timezone})?`)) void confirm(row); }}
                            disabled={Boolean(confirmingId) || refreshingRun || generating}
                            className="inline-flex h-7 items-center gap-1 rounded-full bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground hover:bg-primary-hover disabled:opacity-60"
                          >
                            {confirmingId === row.id ? (
                              <Loader2 size={11} className="animate-spin" aria-hidden />
                            ) : (
                              <CheckCircle2 size={11} aria-hidden />
                            )}
                            Confirm
                          </button>
                        ) : (
                          <span className="text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">
                            {row.schedulingStatus === "emergency_escalation"
                              ? "Clinical escalation — not bookable here"
                              : row.reviewStatus === "pending"
                                ? "Awaiting clinician review"
                                : row.reviewStatus === "rejected"
                                  ? "Rejected by clinician"
                                  : row.suggestedAppointmentAt
                                    ? "Not confirmable"
                                    : "No slot assigned"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}

        {run && rows.length > 0 ? (
          <p className="flex items-center gap-1.5 text-[11px] text-[#5B6B7C] dark:text-foreground-muted">
            <TriangleAlert size={11} aria-hidden />
            {run.proposalCount ?? actionable} proposal(s), {run.reviewRequiredCount ?? 0} requiring clinical review,
            {" "}
            {run.waitingListCount ?? 0} with no slot, {run.escalationCount ?? 0} escalation(s).
            {run.expiresAt ? ` Proposals expire ${formatSlot(run.expiresAt)}.` : ""}
          </p>
        ) : null}

        {!generating && !run && rows.length === 0 && !error ? (
          <p className="rounded-xl border border-dashed border-[#E1EBEA] px-4 py-8 text-center text-[12px] text-[#5B6B7C] dark:border-border dark:text-foreground-muted">
            Select a doctor and a date range, then generate a schedule. Only flexible requests without a chosen time
            are included — appointments where the patient already picked a slot stay in the manual confirmation flow.
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
