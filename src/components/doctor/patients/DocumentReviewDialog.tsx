"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DoctorOverlay } from "@/components/doctor/overview/DoctorOverlay";
import { useUnsavedWork } from "@/components/doctor/UnsavedWorkGuard";
import { SelectField } from "@/components/ui/SelectField";
import { OcrLine } from "@/components/ui/OcrLine";
import { doctorApi, messageFor, type ApiOcrReview, type ApiPatientDocument } from "@/lib/api/doctor";
import { OutlineButton, PrimaryButton, Notice } from "@/components/doctor/consultation/ui";

const TYPES = [
  { value: "", label: "Unconfirmed" }, { value: "lab_result", label: "Lab result" },
  { value: "prescription", label: "Prescription" }, { value: "radiology", label: "Imaging report" },
  { value: "medical_report", label: "Medical report" },
];

export function DocumentReviewDialog({ documentId, onClose, onSaved }: { documentId: string; onClose: () => void; onSaved: () => void }) {
  const [document, setDocument] = useState<ApiPatientDocument | null>(null);
  const [history, setHistory] = useState<ApiOcrReview[]>([]);
  const [preview, setPreview] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [reason, setReason] = useState("");
  const [type, setType] = useState("");
  const [date, setDate] = useState("");
  const [selected, setSelected] = useState("");
  const request = useRef(0);
  const busy = useRef(false);
  const latest = history[0];
  const current = history.find(item => item.id === selected) ?? latest;
  const pageLines = document?.ocr.pageLineCounts;
  const pageForLine = (index: number) => {
    if (!pageLines) return null;
    let offset = 0;
    for (let page = 0; page < pageLines.length; page++) {
      offset += pageLines[page];
      if (index < offset) return page + 1;
    }
    return null;
  };
  const originalUrl = document?.version ? `/api/doctor/documents/${encodeURIComponent(documentId)}/file?version=${encodeURIComponent(document.version.id)}` : null;
  useUnsavedWork(editing, "An OCR correction has not been saved.");

  const load = useCallback(async () => {
    const id = ++request.current;
    setLoading(true); setError(null);
    try {
      const [detail, reviews] = await Promise.all([doctorApi.getPatientDocument(documentId), doctorApi.listOcrReviews(documentId)]);
      if (id !== request.current) return;
      if (detail.document.version?.id !== reviews.versionId) throw Error("The original document changed. Refresh and try again.");
      setDocument(detail.document); setHistory(reviews.reviews); setSelected("");
    } catch (caught) { if (id === request.current) setError(messageFor(caught, "Document review could not be loaded.")); }
    finally { if (id === request.current) setLoading(false); }
  }, [documentId]);
  useEffect(() => { void load(); return () => { request.current++; }; }, [load]);

  useEffect(() => {
    if (!originalUrl) return;
    const abort = new AbortController(); let url: string | undefined;
    setPreview(null); setPreviewError(false);
    void fetch(originalUrl, { credentials: "same-origin", cache: "no-store", signal: abort.signal }).then(async response => {
      if (!response.ok) throw Error("Preview unavailable");
      const blob = await response.blob();
      if (abort.signal.aborted) return;
      url = URL.createObjectURL(blob); setPreview(url);
    }).catch(() => { if (!abort.signal.aborted) setPreviewError(true); });
    return () => { abort.abort(); if (url) URL.revokeObjectURL(url); };
  }, [originalUrl]);

  const startEdit = () => {
    setText(latest?.text ?? document?.ocrText ?? ""); setReason("");
    setType(latest?.type ?? ""); setDate(latest?.date ?? "");
    setSelected(""); setEditing(true); setError(null);
  };
  const close = () => { if (!saving && (!editing || window.confirm("Discard the unsaved OCR correction?"))) onClose(); };
  const save = async (decision: "reviewed" | "corrected") => {
    if (busy.current || !document?.version) return;
    busy.current = true; setSaving(true); setError(null);
    try {
      await doctorApi.saveOcrReview(documentId, {
        version_id: document.version.id, expected_review_id: latest?.id ?? null, decision,
        ...(decision === "corrected" ? { text, reason, verified_type: type || null, verified_date: date || null } : {}),
      });
      setEditing(false); await load(); onSaved();
    } catch (caught) { setError(messageFor(caught, "Review could not be saved. Your draft is retained.")); }
    finally { busy.current = false; setSaving(false); }
  };

  return (
    <DoctorOverlay open onClose={close} variant="dialog" size="xl" title="Review uploaded document" description={document?.title || document?.typeLabel || "Compare the original and machine-read text."}
      footer={<div className="flex flex-wrap gap-2"><OutlineButton onClick={close} disabled={saving} className="mr-auto">Close</OutlineButton>
        {editing ? <><OutlineButton onClick={() => { if (window.confirm("Discard the unsaved correction?")) setEditing(false); }} disabled={saving}>Discard edit</OutlineButton>
          <PrimaryButton disabled={saving || !text.trim() || !reason.trim()} onClick={() => void save("corrected")}>{saving ? "Saving…" : "Save as new correction"}</PrimaryButton></>
          : <><OutlineButton disabled={loading || saving || !document?.ocr.hasText} onClick={startEdit}>Correct text</OutlineButton>
          <PrimaryButton disabled={loading || saving || !document?.ocr.hasText || current?.id !== latest?.id} onClick={() => { if (window.confirm("Confirm that you compared this text with the original document?")) void save("reviewed"); }}>Confirm reviewed</PrimaryButton></>}
      </div>}>
      {error && <Notice tone="red" title="Review could not be completed">{error} <button className="underline" onClick={() => { if (!editing || window.confirm("Reload and discard your unsaved changes?")) { setEditing(false); void load(); } }}>Refresh review</button></Notice>}
      {loading && <p role="status" className="text-sm text-foreground-secondary">Loading authorized document…</p>}
      {document && <div className="space-y-3">
        <Notice title="Machine extraction requires comparison">Check every value against the original. Review records your assessment; a correction does not create a clinical record automatically.</Notice>
        {document.review?.requiresReindex && <Notice title="Corrected evidence awaits indexing">Medical AI for this patient is temporarily unavailable until the corrected text has been indexed or safely excluded.</Notice>}
        <dl className="flex flex-wrap gap-3 text-xs text-foreground-secondary"><span>File version {document.version?.number}</span><span>Engine: {document.ocr.engine ?? "Not reported"}</span><span>Pages: {document.ocr.pages ?? "Not reported"}</span><span>Quality confidence: Not reported</span><span>Patient type: {document.typeLabel}</span><span>Patient date: {document.date ?? "Not recorded"}</span><span>Detected type: {document.ocr.detectedTypeLabel ?? "Not detected"}</span><span>Detected date: {document.ocr.extractedDate ?? "Not detected"}</span></dl>
        {history.length > 0 && !editing && <SelectField id="ocr-review-revision" label="Review history" placeholder="Choose revision" value={current?.id ?? ""} onChange={setSelected} options={history.map(item => ({ value:item.id,label:`Revision ${item.revision} · ${item.decision} · ${new Date(item.createdAt).toLocaleDateString()}` }))} />}
        <div className="grid min-w-0 gap-3 lg:grid-cols-2">
          <section className="min-w-0 space-y-2 rounded-xl border border-border bg-surface p-3"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold text-foreground">Original file</h3>{originalUrl && <a href={originalUrl} target="_blank" rel="noreferrer" className="rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-foreground">Open original</a>}</div>
            {previewError ? <Notice tone="red" title="Preview unavailable">Try opening the original file separately.</Notice> : !preview ? <p className="text-sm text-foreground-secondary">Loading preview…</p> : document.version?.mimeType === "application/pdf" ? <iframe title="Original PDF preview" src={preview} className="h-[48vh] w-full rounded-lg border border-border" /> : <img alt="Original uploaded medical document" src={preview} className="max-h-[48vh] w-full object-contain" />}
          </section>
          <section className="min-w-0 space-y-2 rounded-xl border border-border bg-surface p-3"><h3 className="font-semibold text-foreground">Original machine-read text</h3>
            <div className="max-h-[48vh] overflow-auto text-sm leading-relaxed text-foreground">{(document.ocrText ?? "No text extracted.").split("\n").map((line,index)=><div key={index} dir="auto"><OcrLine text={line} /></div>)}</div>
            <details><summary className="cursor-pointer text-sm font-semibold text-foreground">Ordered lines ({document.ocrLines?.length ?? 0})</summary><ol className="max-h-52 list-decimal overflow-auto pl-5 text-sm text-foreground-secondary">{document.ocrLines?.map((line,index)=><li key={index} dir="auto" className="break-words">{pageForLine(index) && <span className="font-semibold">Page {pageForLine(index)} · </span>}<OcrLine text={line} /></li>)}</ol></details>
          </section>
        </div>
        {editing ? <section className="space-y-3 rounded-xl border border-border bg-surface p-3"><h3 className="font-semibold text-foreground">New correction</h3><label className="block text-sm text-foreground">Corrected text<textarea dir="auto" className="medora-field mt-1 w-full rounded-xl p-3 text-sm text-foreground" rows={10} maxLength={100000} value={text} onChange={e=>setText(e.target.value)} /></label><SelectField id="verified-document-type" label="Confirmed document type" placeholder="Unconfirmed" value={type} onChange={setType} options={TYPES} /><label className="block text-sm text-foreground">Confirmed date (optional)<input type="date" className="medora-field mt-1 block w-full rounded-xl p-2 text-foreground" value={date} onChange={e=>setDate(e.target.value)} /></label><label className="block text-sm text-foreground">Correction reason<textarea className="medora-field mt-1 w-full rounded-xl p-2 text-foreground" rows={3} maxLength={1000} value={reason} onChange={e=>setReason(e.target.value)} /></label><p className="text-xs text-foreground-secondary">Saving creates an immutable revision and temporarily pauses Medical AI for this patient pending reindexing.</p></section>
          : current && <section className="space-y-2 rounded-xl border border-border bg-surface p-3"><h3 className="font-semibold text-foreground">Review revision {current.revision} · {current.decision}</h3><p className="text-xs text-foreground-secondary">Reviewed by {current.reviewerName || "authorized doctor"} · {new Date(current.createdAt).toLocaleString()}</p><p className="text-xs text-foreground-secondary">Confirmed type: {current.type ?? "Unconfirmed"} · Confirmed date: {current.date ?? "Unconfirmed"}</p>{current.reason && <p className="break-words text-sm text-foreground-secondary">Reason: {current.reason}</p>}<div className="max-h-64 overflow-auto text-sm text-foreground">{current.text.split("\n").map((line,index)=><div key={index} dir="auto"><OcrLine text={line} /></div>)}</div></section>}
      </div>}
    </DoctorOverlay>
  );
}
