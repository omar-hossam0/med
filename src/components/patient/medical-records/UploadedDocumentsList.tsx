"use client";

/**
 * The patient's real uploaded documents.
 *
 * Replaces the fixture list that used to sit behind the Documents tab. Every row
 * comes from `GET /api/patient/documents`, so what the patient sees is what the
 * backend actually stored — including documents that are still being read, or
 * that failed, which are shown honestly instead of being hidden.
 *
 * Polling is bounded and stops on unmount or once every row reaches a terminal
 * state. It never re-uploads the file to refresh a status.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ExternalLink,
  FileText,
  FlaskConical,
  Loader2,
  Pill,
  RefreshCw,
  ScanLine,
  ScanText,
  Trash2,
  Upload,
} from "lucide-react";
import { ApiError, patientApi, type ApiMedicalDocument, type DocumentStatus } from "@/lib/api/patient";
import { useSearchParams } from "next/navigation";
import { EmptyState } from "./ui";
import { OcrTextViewDialog } from "./OcrTextViewDialog";
import { cn } from "@/lib/cn";
import { useVisibleInterval } from "@/lib/hooks/useVisibleInterval";

const PENDING: DocumentStatus[] = ["uploaded", "ocr_pending", "ocr_running", "rag_pending"];

const STATUS_LABEL: Record<DocumentStatus, string> = {
  uploaded: "Uploaded",
  upload_failed: "Upload failed",
  ocr_pending: "Waiting to be read",
  ocr_running: "Reading document",
  ocr_succeeded: "Document read",
  ocr_failed: "Unable to read document",
  rag_pending: "Preparing for Medical AI",
  rag_indexed: "Ready for Medical AI",
  rag_failed: "Search preparation incomplete",
  deleted: "Removed",
};

const STATUS_TONE: Record<DocumentStatus, string> = {
  uploaded: "bg-[#E2E8F0] text-[#475569] dark:bg-[#3A4658] dark:text-[#E2E8F0]",
  upload_failed: "bg-[#FFE4E6] text-[#BE123C] dark:bg-[#513542] dark:text-[#FDA4AF]",
  ocr_pending: "bg-[#DBEAFE] text-[#1D4ED8] dark:bg-[#293F60] dark:text-[#BFDBFE]",
  ocr_running: "bg-[#DBEAFE] text-[#1D4ED8] dark:bg-[#293F60] dark:text-[#BFDBFE]",
  ocr_succeeded: "bg-[#E7FBF8] text-[#047857] dark:bg-primary/20 dark:text-[#9FE3B8]",
  ocr_failed: "bg-[#FFE4E6] text-[#BE123C] dark:bg-[#513542] dark:text-[#FDA4AF]",
  rag_pending: "bg-[#DBEAFE] text-[#1D4ED8] dark:bg-[#293F60] dark:text-[#BFDBFE]",
  rag_indexed: "bg-[#E7FBF8] text-[#047857] dark:bg-primary/20 dark:text-[#9FE3B8]",
  rag_failed: "bg-[#FEF3C7] text-[#92400E] dark:bg-[#51452C] dark:text-[#FCD34D]",
  deleted: "bg-[#E2E8F0] text-[#475569] dark:bg-[#3A4658] dark:text-[#E2E8F0]",
};

const TYPE_ICON = {
  lab_result: FlaskConical,
  prescription: Pill,
  radiology: ScanLine,
  medical_report: FileText,
} as const;

function formatDate(value: string | null) {
  if (!value) return "Date not recorded";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "Date not recorded";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UploadedDocumentsList({
  onUpload,
  onCount,
}: {
  onUpload: () => void;
  /** Lets the tab badge show the real number of stored documents. */
  onCount?: (total: number) => void;
}) {
  const searchParams = useSearchParams();
  const [documents, setDocuments] = useState<ApiMedicalDocument[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [viewingText, setViewingText] = useState<ApiMedicalDocument | null>(null);
  const mounted = useRef(true);

  /* Deep link: /patient/medical-records?tab=documents&document=<id>.
     The id is resolved through the authorised API (ownership is enforced on the
     server); a deleted or foreign document simply resolves to "missing". */
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const [focusDoc, setFocusDoc] = useState<ApiMedicalDocument | null>(null);
  const [focusState, setFocusState] = useState<"idle" | "loading" | "missing" | "error">("idle");

  useEffect(() => {
    const apply = () => {
      setFocusedId(new URLSearchParams(window.location.search).get("document"));
    };
    apply();
    window.addEventListener("popstate", apply);
    return () => window.removeEventListener("popstate", apply);
  }, [searchParams]);

  useEffect(() => {
    let cancelled = false;
    if (!focusedId) {
      setFocusDoc(null);
      setFocusState("idle");
      return;
    }
    setFocusState("loading");
    setFocusDoc(null);
    patientApi
      .getDocument(focusedId)
      .then((result) => {
        if (cancelled) return;
        setFocusDoc(result.document);
        setFocusState("idle");
      })
      .catch((caught) => {
        if (cancelled) return;
        setFocusDoc(null);
        setFocusState(caught instanceof ApiError && caught.status === 404 ? "missing" : "error");
      });
    return () => {
      cancelled = true;
    };
  }, [focusedId]);

  const clearFocus = () => {
    const url = new URL(window.location.href);
    url.searchParams.delete("document");
    window.history.pushState({}, "", `${url.pathname}${url.search}`);
    setFocusedId(null);
  };

  const load = useCallback(async () => {
    try {
      const result = await patientApi.listDocuments({ limit: 50 });
      if (!mounted.current) return;
      setDocuments(result.documents);
      onCount?.(result.pagination?.total ?? result.documents.length);
      setStatus("ready");
      setError(null);
    } catch (caught) {
      if (!mounted.current) return;
      setStatus("error");
      setError(
        caught instanceof ApiError && caught.status === 401
          ? "Your session has expired. Please sign in again."
          : "Your documents could not be loaded.",
      );
    }
  }, [onCount]);

  useEffect(() => {
    mounted.current = true;
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  // Bring a deep-linked row into view once the list has rendered.
  useEffect(() => {
    if (!focusedId || status !== "ready") return;
    const row = window.document.getElementById(`doc-${focusedId}`);
    if (row) row.scrollIntoView({ block: "center" });
  }, [focusedId, status, documents]);

  // Bounded polling: only while something is genuinely in flight.
  const hasPending = documents.some((document) => PENDING.includes(document.status)) || Boolean(focusDoc && PENDING.includes(focusDoc.status));
  const refresh = useCallback(async () => {
    await load();
    if (focusedId) {
      try {
        const { document } = await patientApi.getDocument(focusedId);
        if (mounted.current) { setFocusDoc(document); setFocusState("idle"); }
      } catch (caught) {
        if (mounted.current) { setFocusDoc(null); setFocusState(caught instanceof ApiError && caught.status === 404 ? "missing" : "error"); }
      }
    }
  }, [load, focusedId]);
  useVisibleInterval(refresh, 5000, hasPending);
  useEffect(() => {
    const onFocus = () => { if (window.document.visibilityState === "visible") void refresh(); };
    window.addEventListener("focus", onFocus);
    window.document.addEventListener("visibilitychange", onFocus);
    return () => { window.removeEventListener("focus", onFocus); window.document.removeEventListener("visibilitychange", onFocus); };
  }, [refresh]);

  const retry = async (document: ApiMedicalDocument) => {
    if (busyId) return;
    setBusyId(document.id);
    try {
      await patientApi.retryDocument(document.id);
      await refresh();
    } catch {
      setError("This document could not be retried.");
    } finally {
      setBusyId(null);
    }
  };

  /** The list omits the extracted text, so the detail is fetched on demand. */
  const viewText = async (document: ApiMedicalDocument) => {
    if (busyId) return;
    setBusyId(document.id);
    try {
      const result = await patientApi.getDocument(document.id, { includeText: true });
      setViewingText(result.document);
    } catch {
      setError("The extracted text could not be loaded.");
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (document: ApiMedicalDocument) => {
    if (busyId) return;
    setBusyId(document.id);
    try {
      await patientApi.deleteDocument(document.id);
      await refresh();
    } catch {
      setError("This document could not be removed.");
    } finally {
      setBusyId(null);
    }
  };

  // Rendered in every branch (including the "no documents yet" empty state) so a
  // deep link to a deleted/foreign document always explains itself.
  const focusNotice =
    focusState === "missing" || focusState === "error" ? (
      <div
        role="status"
        className="rounded-xl border border-[#F3C9CF] bg-[#FDECEF] px-3 py-2.5 text-[11.5px] text-[#9B2C3A] dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]"
      >
        <p>
          {focusState === "missing"
            ? "That document isn't available. It may have been removed, or it belongs to another account."
            : "The linked document could not be loaded."}
        </p>
        <button
          type="button"
          onClick={clearFocus}
          className="mt-1.5 inline-flex h-7 items-center rounded-full border border-[#E5A7B0] px-2.5 text-[10.5px] font-semibold dark:border-[#E5484D]/50"
        >
          Show all documents
        </button>
      </div>
    ) : null;

  if (status === "loading") {
    return (
      <div className="grid place-items-center rounded-2xl border border-dashed border-[#E1EBEA] px-4 py-14 text-[12px] text-[#5B6B7C] dark:border-border dark:text-foreground-muted">
        <Loader2 size={18} className="mb-2 animate-spin" aria-hidden />
        Loading your documents…
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="rounded-2xl border border-[#F3C9CF] bg-[#FDECEF] px-4 py-6 text-center dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15">
        <p className="text-[12.5px] text-[#9B2C3A] dark:text-[#FFC9D1]">{error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-full border border-[#E5A7B0] px-3 text-[11.5px] font-semibold text-[#9B2C3A] dark:border-[#E5484D]/50 dark:text-[#FFC9D1]"
        >
          <RefreshCw size={11} aria-hidden /> Retry
        </button>
      </div>
    );
  }

  if (documents.length === 0 && !focusDoc) {
    return (
      <div className="space-y-2">
        {focusNotice}
        <EmptyState
        icon={FileText}
        title="No documents yet"
        description="Upload a lab result, prescription, radiology report or medical report. It is stored privately and processed before it appears in your record."
        action={
          <button
            type="button"
            onClick={onUpload}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-[12px] font-semibold text-primary-foreground transition hover:bg-primary-hover dark:bg-primary dark:text-primary-foreground"
          >
            <Upload size={13} aria-hidden /> Upload Medical Document
          </button>
        }
        />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {error ? (
        <p role="alert" className="rounded-lg bg-[#FDECEF] px-2.5 py-2 text-[11.5px] text-[#9B2C3A] dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]">
          {error}
        </p>
      ) : null}

      {focusNotice}
      <div className="flex justify-end"><button type="button" onClick={() => void refresh()} className="inline-flex items-center gap-1 rounded-full border border-border px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-surface-hover"><RefreshCw size={12} aria-hidden /> Refresh status</button></div>
      {focusDoc && !documents.some((document) => document.id === focusDoc.id) ? (
        <div className="rounded-2xl border border-[#0A9189] bg-[#F4FCFB] px-3 py-2.5 dark:border-primary dark:bg-surface-muted">
          <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#087F78] dark:text-primary-dark">
            Opened from a link
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <p className="min-w-0 flex-1 truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
              {focusDoc.title || focusDoc.typeLabel}
            </p>
            <span
              className={cn(
                "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-semibold",
                STATUS_TONE[focusDoc.review?.requiresReindex ? "rag_failed" : focusDoc.status],
              )}
            >
              {focusDoc.review?.requiresReindex ? "Correction awaiting indexing" : STATUS_LABEL[focusDoc.status]}
            </span>
            {focusDoc.ocr.hasText ? (
              <button
                type="button"
                onClick={() => void viewText(focusDoc)}
                className="inline-flex h-7 items-center gap-1 rounded-full border border-[#E1EBEA] px-2 text-[10.5px] font-semibold text-[#33475B] dark:border-border dark:text-foreground-secondary"
              >
                <ScanText size={10} aria-hidden /> Text
              </button>
            ) : null}
            {focusDoc.version ? (
              <a
                href={`/api/patient/documents/${focusDoc.id}/file`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex h-7 items-center gap-1 rounded-full border border-[#E1EBEA] px-2 text-[10.5px] font-semibold text-[#33475B] dark:border-border dark:text-foreground-secondary"
              >
                <ExternalLink size={10} aria-hidden /> Open
              </a>
            ) : null}
            <button
              type="button"
              onClick={clearFocus}
              className="inline-flex h-7 items-center rounded-full px-2 text-[10.5px] font-semibold text-[#5B6B7C] hover:underline dark:text-foreground-secondary"
            >
              Show all
            </button>
          </div>
        </div>
      ) : null}

      <ul className="space-y-2">
        {documents.map((document) => {
          const Icon = TYPE_ICON[document.type] ?? FileText;
          const pending = !document.review?.requiresReindex && PENDING.includes(document.status);
          return (
            <li
              key={document.id}
              id={`doc-${document.id}`}
              className={cn(
                "rounded-2xl border bg-white px-3 py-2.5 dark:bg-surface",
                document.id === focusedId
                  ? "border-[#0A9189] ring-2 ring-[#0A9189]/25 dark:border-primary dark:ring-primary/30"
                  : "border-[#E6EFEE] dark:border-border",
              )}
            >
              <div className="flex flex-wrap items-start gap-2.5">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
                  <Icon size={15} aria-hidden />
                </span>

                <div className="min-w-0 flex-1">
                  <p className="truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {document.title || document.typeLabel}
                  </p>
                  <p className="mt-0.5 text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">
                    {document.typeLabel} · {formatDate(document.date)}
                    {document.version ? ` · ${formatSize(document.version.sizeBytes)}` : ""}
                    {document.version?.pageCount ? ` · ${document.version.pageCount} page(s)` : ""}
                  </p>
                  <p className="mt-1 text-xs text-foreground-secondary">
                    OCR: {document.ocr.hasText ? "Text extracted" : document.status === "ocr_failed" ? "Reading failed" : "Awaiting text"} · Medical AI: {document.review?.requiresReindex ? "Correction awaiting indexing" : document.rag.status.replaceAll("_", " ")}
                  </p>
                  <p className="text-xs text-foreground-secondary">Doctor review: {document.review?.status ?? "unreviewed"}</p>
                  <p className="text-xs text-foreground-secondary">Updated {new Date(document.updatedAt).toLocaleString()}</p>
                  {document.ocr.typeMismatch && document.ocr.detectedTypeLabel ? (
                    <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-semibold text-[#92400E] dark:bg-[#51452C] dark:text-[#FCD34D]">
                      <AlertTriangle size={9} aria-hidden />
                      The reader recognised this as {document.ocr.detectedTypeLabel}
                    </p>
                  ) : null}
                  {document.ocr.dateMismatch && document.ocr.extractedDate ? (
                    <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] px-1.5 py-0.5 text-[10px] font-semibold text-[#92400E] dark:bg-[#51452C] dark:text-[#FCD34D]">
                      <AlertTriangle size={9} aria-hidden />
                      The reader found a different date: {formatDate(document.ocr.extractedDate)}
                    </p>
                  ) : null}
                  {document.consent.externalRequired ? (
                    <p className="mt-1 text-[10px] text-[#8A99A8] dark:text-foreground-muted">
                      {document.consent.grantedAt
                        ? "External text extraction was acknowledged for this document."
                        : "External text extraction was not acknowledged."}
                    </p>
                  ) : null}
                  {document.rag.status === "not_configured" ? (
                    <p className="mt-1 text-[10px] leading-relaxed text-[#8A99A8] dark:text-foreground-muted">
                      This document was read, but Medical AI search is not configured, so it was not indexed.
                    </p>
                  ) : null}
                  {document.ocr.errorMessage || document.rag.errorMessage ? (
                    <p className="mt-1 text-[10.5px] text-[#9B2C3A] dark:text-[#FFC9D1]">
                      {document.ocr.errorMessage || document.rag.errorMessage}
                    </p>
                  ) : null}
                </div>

                <span
                  className={cn(
                    "inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold",
                    STATUS_TONE[document.review?.requiresReindex ? "rag_failed" : document.status],
                  )}
                >
                  {pending ? <Loader2 size={9} className="animate-spin" aria-hidden /> : null}
                  {document.review?.requiresReindex ? "Correction awaiting indexing" : STATUS_LABEL[document.status]}
                </span>

                <div className="flex shrink-0 items-center gap-1">
                  {document.ocr.hasText && document.status !== "deleted" ? (
                    <button
                      type="button"
                      onClick={() => void viewText(document)}
                      disabled={busyId === document.id}
                      aria-label={`View text read from ${document.title || document.typeLabel}`}
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-[#E1EBEA] px-2 text-[10.5px] font-semibold text-[#33475B] transition hover:bg-[#F1FBF9] disabled:opacity-50 dark:border-border dark:text-foreground-secondary dark:hover:bg-surface-hover"
                    >
                      <ScanText size={10} aria-hidden /> Text
                    </button>
                  ) : null}
                  {document.version && document.status !== "deleted" ? (
                    <a
                      href={`/api/patient/documents/${document.id}/file`}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`Open ${document.title || document.typeLabel}`}
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-[#E1EBEA] px-2 text-[10.5px] font-semibold text-[#33475B] transition hover:bg-[#F1FBF9] dark:border-border dark:text-foreground-secondary dark:hover:bg-surface-hover"
                    >
                      <ExternalLink size={10} aria-hidden /> Open
                    </a>
                  ) : null}
                  {document.canRetry ? (
                    <button
                      type="button"
                      onClick={() => void retry(document)}
                      disabled={busyId === document.id}
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-[#E1EBEA] px-2 text-[10.5px] font-semibold text-[#33475B] disabled:opacity-50 dark:border-border dark:text-foreground-secondary"
                    >
                      <RefreshCw size={10} aria-hidden /> Retry
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => void remove(document)}
                    disabled={busyId === document.id}
                    aria-label={`Remove ${document.title || document.typeLabel}`}
                    className="grid h-7 w-7 place-items-center rounded-full text-[#5B6B7C] transition hover:bg-[#FDECEF] hover:text-[#9B2C3A] disabled:opacity-50 dark:text-foreground-muted dark:hover:bg-[#E5484D]/15"
                  >
                    <Trash2 size={12} aria-hidden />
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <p className="px-1 text-[10px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
        A processed document is searchable by your care team. It is not the same as an approved prescription or a
        confirmed lab result, which only your doctor can create.
      </p>

      {viewingText ? (
        <OcrTextViewDialog document={viewingText} onClose={() => setViewingText(null)} />
      ) : null}
    </div>
  );
}
