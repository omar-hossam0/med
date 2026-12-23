"use client";

import { useEffect, useState } from "react";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import { useUnsavedWork } from "@/components/doctor/UnsavedWorkGuard";
import { SelectField } from "@/components/ui/SelectField";
import { summarySections, type ReportSection } from "@/lib/reportContent";
import { useConsultationWorkflow } from "./ConsultationWorkflowProvider";
import type { ConsultationState, ReportKey } from "@/lib/consultation/model";
import { Chip, Notice, OutlineButton, PrimaryButton } from "./ui";

const PROFILE_FIELDS = [["chief_complaint", "Chief complaint"], ["history_of_present_illness", "History of present illness"], ["assessment_and_diagnosis", "Assessment and diagnosis"], ["treatment_plan", "Treatment plan"]] as const;
const textField = "medora-field w-full rounded-xl border border-border bg-surface p-2 text-sm text-foreground";

export function ReportReviewPanel({ state, reportKey, busy, onClose }: { state: ConsultationState; reportKey: ReportKey | null; busy: string | null; onClose: () => void }) {
  const workflow = useConsultationWorkflow();
  const report = reportKey ? state.reports[reportKey] : undefined;
  const [versionId, setVersionId] = useState<string>("");
  const [editing, setEditing] = useState(false);
  const [sections, setSections] = useState<ReportSection[]>([]);
  const [profile, setProfile] = useState<Record<string, unknown>>({});
  const [error, setError] = useState<string | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);
  const [reason, setReason] = useState("");
  const versions = report?.versions ?? [];
  const version = versions.find(item => item.id === versionId) ?? versions.at(-1);
  const source = state.transcript.versions.find(item => item.id === version?.sourceTranscriptVersionId);
  const approved = version?.reviewDecision === "approved";
  const published = report?.publicationState === "published" && report.publishedVersionId === version?.id;
  const isProfile = reportKey === "report2";
  const profileDate = isProfile && version?.content && typeof version.content === "object" && !Array.isArray(version.content)
    ? (version.content as Record<string, unknown>).consultation_date : null;
  const canEdit = Boolean(source?.decision === "approved" && version && reportKey !== "report3");
  useUnsavedWork(editing, "The report correction has not been saved.");
  useEffect(() => { setVersionId(""); setEditing(false); setError(null); setWithdrawing(false); setReason(""); }, [reportKey]);
  if (!report || !version || !reportKey) return null;

  const act = async (action: () => Promise<boolean>) => {
    setError(null);
    const ok = await action();
    if (!ok) setError(workflow.lastActionError() ?? "The action could not be saved.");
    return ok;
  };
  const beginEdit = () => {
    if (isProfile) {
      const content = version.content && typeof version.content === "object" && !Array.isArray(version.content) ? version.content as Record<string, unknown> : {};
      const allowed = new Set([...PROFILE_FIELDS.map(([key]) => key), "consultation_date", "full_report_text"]);
      if (Object.keys(content).some(key => !allowed.has(key as typeof PROFILE_FIELDS[number][0] | "consultation_date" | "full_report_text"))) {
        setError("This historical profile uses fields outside the agreed Report 2 editor contract."); return;
      }
      setProfile(content);
    } else setSections(summarySections(version).length ? summarySections(version) : [{ heading: "Summary", body: "" }]);
    setEditing(true); setError(null);
  };
  const close = () => {
    if (busy) return;
    if (editing && !window.confirm("Discard the unsaved report correction?")) return;
    setEditing(false); onClose();
  };
  const save = async () => {
    if (!source) return;
    const content = isProfile ? Object.fromEntries(Object.entries(profile).filter(([key]) => key !== "full_report_text")) : { sections: sections.map(section => ({ heading: section.heading.trim(), body: section.body.trim() })) };
    if (await act(() => workflow.createReportVersion(state.consultationId, report.id, { content, content_schema_version: isProfile ? "v1" : "v2", source_transcript_version_id: source.id }))) {
      setEditing(false); setVersionId("");
    }
  };
  return <DoctorOverlay open onClose={close} variant="dialog" size="xl" title={report.title} description={report.subtitle} footer={
    <div className="flex flex-wrap items-center gap-2">
      <OutlineButton onClick={close} className="mr-auto">Close</OutlineButton>
      {editing ? <><OutlineButton onClick={() => { if (window.confirm("Discard this correction?")) setEditing(false); }}>Discard edit</OutlineButton><PrimaryButton disabled={Boolean(busy) || (!isProfile && sections.some(s => !s.heading.trim() || !s.body.trim()))} onClick={() => void save()}>Save new version</PrimaryButton></> : <>
        <OutlineButton disabled={!canEdit || Boolean(busy)} onClick={beginEdit}>Edit as new version</OutlineButton>
        {!version.reviewDecision && <><OutlineButton disabled={Boolean(busy)} onClick={() => void act(() => workflow.reviewReport(state.consultationId, version.id, "rejected"))}>Reject</OutlineButton><PrimaryButton disabled={Boolean(busy)} onClick={() => void act(() => workflow.reviewReport(state.consultationId, version.id, "approved"))}>Approve Report</PrimaryButton></>}
        {reportKey === "report1" && approved && report.publicationState !== "published" && <PrimaryButton disabled={Boolean(busy)} onClick={() => { if (window.confirm(`Publish version ${version.versionNumber} to ${state.patientName}?`)) void act(() => workflow.publishReport1(state.consultationId, report.id, version.id)); }}>Publish to Patient</PrimaryButton>}
        {reportKey === "report1" && report.publicationState === "published" && <OutlineButton disabled={Boolean(busy)} onClick={() => setWithdrawing(true)}>Withdraw release</OutlineButton>}
      </>}
    </div>}>
    <div className="space-y-3">
      {error && <Notice tone="red" title="The report action could not be completed">{error}</Notice>}
      <SelectField id="report-version" label="Report version" placeholder="Choose version" value={version.id} onChange={next => { if (!editing || window.confirm("Discard the unsaved correction?")) { setEditing(false); setVersionId(next); setError(null); } }} options={versions.map(item => ({ value: item.id, label: `v${item.versionNumber} · ${item.reviewDecision ?? "draft"}${report.publishedVersionId === item.id && report.publicationState === "published" ? " · published" : ""}` }))} />
      <div className="flex flex-wrap gap-2"><Chip tone={approved ? "green" : "amber"}>Version {version.versionNumber} · {version.reviewDecision ?? "draft"}</Chip>{published && <Chip tone="teal">Published to patient</Chip>}<Chip tone="gray">Source transcript {source ? `v${source.versionNumber}` : "unavailable"}</Chip></div>
      {report.publicationState === "published" && !published && <Notice tone="teal" title="A different version is published">The patient continues to receive version {versions.find(item => item.id === report.publishedVersionId)?.versionNumber ?? "previously released"}.</Notice>}
      {withdrawing && <div className="space-y-2 rounded-xl border border-border bg-surface p-3"><label htmlFor="withdraw-reason" className="text-sm font-semibold text-foreground">Reason for withdrawing the patient release</label><textarea id="withdraw-reason" className={textField} value={reason} onChange={event => setReason(event.target.value)} /><p className="text-sm text-foreground-secondary">Withdrawal removes patient access and retains clinical history.</p><PrimaryButton disabled={!reason.trim() || Boolean(busy)} onClick={async () => { if (window.confirm("Withdraw the released patient report?" ) && await act(() => workflow.withdrawReport1(state.consultationId, report.id, reason.trim()))) setWithdrawing(false); }}>Confirm withdrawal</PrimaryButton></div>}
      <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-2">
        <section className="min-w-0 space-y-2 rounded-xl border border-border bg-surface p-3">
          <h3 className="text-sm font-semibold text-foreground">{editing ? "Corrected draft" : "Report content"}</h3>
          {isProfile && <p className="text-xs text-foreground-secondary">Consultation date: {typeof profileDate === "string" ? profileDate : "Not recorded"}</p>}
          {editing ? isProfile ? PROFILE_FIELDS.map(([key, label]) => <label key={key} className="block space-y-1 text-xs font-semibold text-foreground">{label}<textarea className={textField} rows={4} value={typeof profile[key] === "string" ? profile[key] as string : ""} onChange={event => setProfile(current => ({ ...current, [key]: event.target.value || null }))} /></label>) : <>
            {sections.map((section, index) => <div key={index} className="space-y-1"><label className="block text-xs text-foreground">Section heading<input className={textField} value={section.heading} onChange={event => setSections(current => current.map((item, i) => i === index ? { ...item, heading: event.target.value } : item))} /></label><label className="block text-xs text-foreground">Section text<textarea className={textField} rows={4} value={section.body} onChange={event => setSections(current => current.map((item, i) => i === index ? { ...item, body: event.target.value } : item))} /></label>{sections.length > 1 && <OutlineButton onClick={() => setSections(current => current.filter((_, i) => i !== index))}>Remove section</OutlineButton>}</div>)}<OutlineButton onClick={() => setSections(current => [...current, { heading: "", body: "" }])}>Add section</OutlineButton>
          </> : <div className="max-h-[46vh] overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground">{isProfile ? version.renderedText || PROFILE_FIELDS.map(([key, label]) => { const value = (version.content as Record<string, unknown>)?.[key]; return typeof value === "string" ? `${label}\n${value}` : ""; }).filter(Boolean).join("\n\n") : summarySections(version).map(section => `${section.heading}\n${section.body}`).join("\n\n") || "No readable content is available."}</div>}
        </section>
        <section className="min-w-0 rounded-xl border border-border bg-surface-subtle p-3"><h3 className="text-sm font-semibold text-foreground">Exact source transcript</h3><p className="mt-2 max-h-[46vh] overflow-y-auto whitespace-pre-wrap break-words text-sm leading-relaxed text-foreground-secondary">{source?.text || "The source version is unavailable in this consultation snapshot."}</p></section>
      </div>
      <p className="text-xs text-foreground-secondary">Check the clinic-local visit date and retain relative follow-up intervals when the transcript gives no calendar date. Corrections create a new reviewable version. Only an explicitly released Report 1 version is visible to the patient.</p>
    </div>
  </DoctorOverlay>;
}
