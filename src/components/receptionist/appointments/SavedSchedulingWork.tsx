"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, RefreshCw, Sparkles } from "lucide-react";
import { ApiError, staffApi, type ApiAiSchedulingQueueStatus, type ApiAiSchedulingRunRow, type ApiAiSchedulingRunSummary } from "@/lib/api/staff";
import { useVisibleInterval } from "@/lib/hooks/useVisibleInterval";
import { SelectField } from "@/components/ui/SelectField";
import { GhostBtn, Modal, PrimaryBtn } from "./ui";
import { AiSchedulingPanel } from "./AiSchedulingPanel";

const BASE = "/receptionist/appointments?tab=ai-scheduling";
const LABELS: Record<ApiAiSchedulingQueueStatus, string> = {
  awaiting_review: "Awaiting doctor review",
  ready_to_confirm: "Ready to confirm",
  needs_attention: "Needs attention",
  confirmed: "Confirmed",
  history: "History",
};
const OPTIONS = [{ value: "all", label: "All proposals" }, ...Object.entries(LABELS).map(([value, label]) => ({ value, label }))];
const PAGE_SIZE = 20;

const REASONS: Record<string, string> = {
  review_required: "Waiting for the doctor's decision",
  ready_to_confirm: "Doctor approved",
  review_rejected: "Doctor rejected the recommendation",
  waiting_list: "No available slot",
  emergency_escalation: "Clinical escalation required",
  expired: "Proposal expired",
  invalidated: "The request or slot changed",
  superseded: "Replaced by another recommendation",
  booked: "Appointment booked",
};

function time(value: string | null | undefined, timezone = "Africa/Cairo") {
  if (!value) return "No time assigned";
  return new Date(value).toLocaleString("en-GB", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" });
}

function message(error: unknown) {
  return error instanceof ApiError ? error.message : "The scheduling work could not be loaded. Please retry.";
}

export function SavedSchedulingWork({ proposalId, appointmentId, runId, initialStatus }: { proposalId?: string; appointmentId?: string; runId?: string; initialStatus?: ApiAiSchedulingQueueStatus | null }) {
  const [status, setStatus] = useState<ApiAiSchedulingQueueStatus | "">(initialStatus && Object.hasOwn(LABELS, initialStatus) ? initialStatus : "");
  const [doctor, setDoctor] = useState("");
  const [doctors, setDoctors] = useState<{ id: string; name: string }[]>([]);
  const [offset, setOffset] = useState(0);
  const [runOffset, setRunOffset] = useState(0);
  const [snapshot, setSnapshot] = useState<Awaited<ReturnType<typeof staffApi.aiSchedulingListProposals>> | null>(null);
  const [runs, setRuns] = useState<Awaited<ReturnType<typeof staffApi.aiSchedulingListRuns>> | null>(null);
  const [selectedRun, setSelectedRun] = useState<ApiAiSchedulingRunSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [generator, setGenerator] = useState(false);
  const [replacement, setReplacement] = useState<ApiAiSchedulingRunRow | null>(null);
  const [confirmRow, setConfirmRow] = useState<ApiAiSchedulingRunRow | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const inFlight = useRef(false);
  const sequence = useRef(0);
  const mutation = useRef(false);
  const invalidate = useCallback(() => { sequence.current++; inFlight.current = false; }, []);

  useEffect(() => {
    let active = true;
    void staffApi.listDoctors({}).then((response) => { if (active) setDoctors(response.doctors); }).catch(() => {});
    return () => { active = false; };
  }, []);

  const load = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    const token = ++sequence.current;
    setLoading(true);
    try {
      const [proposals, history, selected] = await Promise.all([
        staffApi.aiSchedulingListProposals({ doctor_id: doctor || undefined, status: status || undefined, proposal_id: proposalId, appointment_id: appointmentId, run_id: runId, limit: PAGE_SIZE, offset }),
        staffApi.aiSchedulingListRuns({ doctor_id: doctor || undefined, limit: 10, offset: runOffset }),
        runId ? staffApi.aiSchedulingGetRun(runId) : Promise.resolve(null),
      ]);
      if (token !== sequence.current) return;
      setSnapshot(proposals);
      setRuns(history);
      setSelectedRun(selected?.run ?? null);
      setError(null);
    } catch (caught) {
      if (token === sequence.current) setError(message(caught));
    } finally {
      if (token === sequence.current) { inFlight.current = false; setLoading(false); }
    }
  }, [doctor, status, proposalId, appointmentId, runId, offset, runOffset]);

  useEffect(() => {
    invalidate();
    setSnapshot(null);
    setSelectedRun(null);
    void load();
    const focus = () => { if (document.visibilityState === "visible") void load(); };
    window.addEventListener("focus", focus);
    return () => { invalidate(); window.removeEventListener("focus", focus); };
  }, [load, invalidate]);
  useVisibleInterval(load, 30_000, !confirming);

  const confirm = async () => {
    if (!confirmRow || mutation.current) return;
    mutation.current = true;
    setConfirming(true);
    setConfirmError(null);
    try {
      await staffApi.aiSchedulingConfirm(confirmRow.id, confirmRow.appointmentVersion);
      setNotice(`Appointment confirmed for ${confirmRow.patientName ?? "the patient"}.`);
      setConfirmRow(null);
      window.dispatchEvent(new Event("medora:appointments-changed"));
    } catch (caught) {
      setConfirmError(message(caught));
    } finally {
      mutation.current = false;
      setConfirming(false);
      invalidate();
      await load();
    }
  };

  const openGenerator = (row: ApiAiSchedulingRunRow | null = null) => { setReplacement(row); setGenerator(true); };
  const scoped = Boolean(appointmentId || proposalId || runId);

  return (
    <div className="mx-auto max-w-[1440px] space-y-4 text-foreground">
      <Link href="/receptionist/appointments?tab=pending" className="inline-flex items-center gap-1.5 text-sm text-foreground-secondary hover:text-foreground"><ArrowLeft size={14} /> Appointments</Link>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-xl font-bold">AI Scheduling Requests</h1><p className="mt-1 text-sm text-foreground-secondary">Saved recommendations, doctor decisions and appointment confirmation.</p></div>
        <PrimaryBtn onClick={() => openGenerator()}><Sparkles size={14} /> Generate Schedule</PrimaryBtn>
      </header>
      {scoped && <Link href={BASE} className="inline-block rounded-lg border border-border px-3 py-2 text-sm">Show all scheduling work</Link>}
      {notice && <p role="status" className="rounded-xl border border-border bg-surface px-4 py-3 text-sm">{notice}</p>}
      <section className="min-w-0 space-y-3 rounded-2xl border border-border bg-surface p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1 basis-48"><SelectField id="scheduling-doctor-filter" label="Doctor" placeholder="All doctors" value={doctor || "all"} options={[{value:"all",label:"All doctors"}, ...doctors.map(d=>({value:d.id,label:d.name}))]} onChange={(value)=>{setDoctor(value === "all" ? "" : value);setOffset(0);setRunOffset(0);}} height={36}/></div>
          <div className="min-w-0 flex-1 basis-48"><SelectField id="scheduling-status-filter" label="Proposal status" placeholder="All proposals" value={status || "all"} options={OPTIONS.map(o=>({...o,label:o.value !== "all" && snapshot?.counts ? `${o.label} (${snapshot.counts[o.value as ApiAiSchedulingQueueStatus] ?? 0})` : o.label}))} onChange={(value)=>{setStatus(value === "all" ? "" : value as ApiAiSchedulingQueueStatus);setOffset(0);}} height={36}/></div>
          <GhostBtn onClick={() => void load()} disabled={loading}><RefreshCw size={13}/> Refresh</GhostBtn>
        </div>
        {error && <p role="alert" className="rounded-lg border border-border px-3 py-2 text-sm">{error} {snapshot ? "Showing the last saved results." : ""}</p>}
        {selectedRun && <p role="status" className="text-sm">Run {selectedRun.status} {selectedRun.errorCode ? `· ${selectedRun.errorCode}` : ""}</p>}
        {snapshot ? (
          <>
            {snapshot.proposals.length ? <ul className="space-y-2">{snapshot.proposals.map(row => (
              <li key={row.id} className="grid min-w-0 gap-3 rounded-xl border border-border bg-surface-muted p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center">
                <div className="min-w-0 break-words"><p className="font-semibold">{row.patientName ?? "Patient"}</p><p className="text-sm text-foreground-secondary">{row.doctorName ?? "Assigned doctor"}</p><p className="text-xs text-foreground-secondary">{LABELS[row.queueStatus]} · {REASONS[row.actionReasonCode] ?? row.proposalStatus}</p></div>
                <div className="min-w-0 text-sm"><p>{time(row.suggestedAppointmentAt, row.timezone)}</p><p className="text-xs text-foreground-secondary">{row.timezone} {row.expiresAt && row.proposalStatus === "active" && `· Expires ${time(row.expiresAt, row.timezone)}`}</p>{row.schedulingStatus === "emergency_escalation" && <p className="text-xs font-semibold">Clinical escalation required</p>}</div>
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={`/receptionist/appointments/${row.appointmentId}`} className="rounded-full border border-border px-3 py-2 text-xs font-medium">View appointment</Link>
                  {row.canConfirm && <PrimaryBtn onClick={()=>{setConfirmError(null);setConfirmRow(row);}}>Confirm</PrimaryBtn>}
                  {row.canReplace && <GhostBtn onClick={()=>openGenerator(row)}>Generate replacement</GhostBtn>}
                </div>
              </li>
            ))}</ul> : <p className="py-8 text-center text-sm text-foreground-secondary">{scoped ? "No matching proposal is available yet. Refresh to check saved work." : "No matching saved proposals."}</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-foreground-secondary"><span>{snapshot.pagination.total} saved proposals</span><div className="flex gap-2"><GhostBtn disabled={offset===0 || loading} onClick={()=>setOffset(Math.max(0,offset-PAGE_SIZE))}>Previous</GhostBtn><GhostBtn disabled={!snapshot.pagination.hasMore || loading} onClick={()=>setOffset(offset+PAGE_SIZE)}>Next</GhostBtn></div></div>
          </>
        ) : <p className="py-8 text-center text-sm text-foreground-secondary">{loading ? "Loading saved scheduling work…" : "Saved work is unavailable."}</p>}
      </section>
      <section className="rounded-2xl border border-border bg-surface p-4">
        <h2 className="mb-3 font-semibold">Saved scheduling runs</h2>
        {runs?.runs.length ? <ul className="space-y-2">{runs.runs.map(run => <li key={run.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3 text-sm"><div className="min-w-0"><p className="font-medium">{run.doctorName ?? "Doctor"} · {run.status}</p><p className="text-xs text-foreground-secondary">{run.windowFrom} – {run.windowTo} · {run.eligibleCount} requests {run.errorCode && `· ${run.errorCode}`}</p></div><Link className="rounded-full border border-border px-3 py-2 text-xs" href={`${BASE}&run=${encodeURIComponent(run.id)}`}>View run</Link></li>)}</ul> : <p className="text-sm text-foreground-secondary">{loading ? "Loading runs…" : "No saved runs."}</p>}
        {runs && <div className="mt-3 flex justify-end gap-2"><GhostBtn disabled={!runOffset || loading} onClick={()=>setRunOffset(Math.max(0,runOffset-10))}>Previous</GhostBtn><GhostBtn disabled={!runs.pagination.hasMore || loading} onClick={()=>setRunOffset(runOffset+10)}>Next</GhostBtn></div>}
      </section>
      {generator && <AiSchedulingPanel open onClose={()=>{setGenerator(false);void load();}} onBooked={()=>void load()} replacement={replacement} onGenerated={()=>void load()}/>}
      <Modal open={Boolean(confirmRow)} onClose={()=>{if(!confirming)setConfirmRow(null);}} title="Confirm AI scheduling proposal" width={480} footer={<><GhostBtn disabled={confirming} onClick={()=>setConfirmRow(null)}>Cancel</GhostBtn><PrimaryBtn disabled={confirming || !snapshot?.proposals.find(row=>row.id===confirmRow?.id)?.canConfirm} onClick={()=>void confirm()}>{confirming ? "Confirming…" : "Confirm appointment"}</PrimaryBtn></>}>
        {confirmRow && <div className="space-y-2 text-sm"><p>Patient: {confirmRow.patientName}</p><p>Doctor: {confirmRow.doctorName}</p><p>Appointment: {time(confirmRow.suggestedAppointmentAt,confirmRow.timezone)} ({confirmRow.timezone})</p><p className="text-foreground-secondary">Doctor approved. The server will check availability again before booking.</p>{confirmError && <p role="alert">{confirmError}</p>}</div>}
      </Modal>
    </div>
  );
}
