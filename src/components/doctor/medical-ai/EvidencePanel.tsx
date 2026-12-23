"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  ClipboardList,
  ExternalLink,
  FileText,
  FlaskConical,
  Layers,
  Pill,
  ScanLine,
} from "lucide-react";
import { formatDocDate } from "@/lib/medical-ai/format";
import type { MedicalDocType, MedicalSource } from "@/lib/medical-ai/types";
import { cn } from "@/lib/cn";

const SOURCE_ICON: Record<MedicalDocType, typeof FlaskConical> = {
  lab_result: FlaskConical,
  prescription: Pill,
  radiology: ScanLine,
  medical_report: FileText,
  session_report: ClipboardList,
};

const SOURCE_LABEL: Record<MedicalDocType, string> = {
  lab_result: "Lab Result",
  prescription: "Prescription",
  radiology: "Imaging Report",
  medical_report: "Medical Report",
  session_report: "Consultation Report",
};

/**
 * Evidence list for one answer.
 *
 * Every entry is a document the service actually retrieved. The snippet is the
 * service's own excerpt, shown verbatim. A link to the original record appears
 * only when the backend resolved the document id to a record this doctor may
 * open; otherwise the panel says so instead of inventing a destination.
 */
export function EvidencePanel({
  sources,
  highlightId,
  onClearHighlight,
}: {
  sources: MedicalSource[];
  highlightId: string | null;
  onClearHighlight: () => void;
}) {
  const [expanded, setExpanded] = useState<string[]>([]);
  const refs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    setExpanded((current) => current.filter((id) => sources.some((source) => source.documentId === id)));
  }, [sources]);

  useEffect(() => {
    if (!highlightId) return;
    setExpanded((current) => (current.includes(highlightId) ? current : [...current, highlightId]));
    const node = refs.current[highlightId];
    if (node) {
      node.scrollIntoView({ behavior: "smooth", block: "center" });
      window.setTimeout(() => onClearHighlight(), 2200);
    }
  }, [highlightId, onClearHighlight]);

  const toggle = (id: string) =>
    setExpanded((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]));

  return (
    <aside className="flex h-full min-h-0 flex-col rounded-2xl border border-[#E6EFEE] bg-white p-2.5 shadow-[0_10px_30px_-26px_rgba(15,45,74,0.35)] dark:border-border dark:bg-surface">
      <div className="flex items-center gap-2 px-0.5 pb-2">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
          <Layers size={14} aria-hidden />
        </span>
        <h2 className="text-[12.5px] font-bold text-[#0F2D4A] dark:text-foreground">
          Evidence &amp; Sources{sources.length ? ` (${sources.length})` : ""}
        </h2>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
        {sources.length === 0 ? (
          <div className="grid h-full place-items-center px-4 text-center">
            <div>
              <span className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-[#F1F8F7] text-[#5B6B7C] dark:bg-surface-muted dark:text-foreground-muted">
                <Layers size={18} aria-hidden />
              </span>
              <p className="mt-2 text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">Sources will appear here</p>
              <p className="mt-1 text-[11px] leading-relaxed text-[#5B6B7C] dark:text-foreground-muted">
                Evidence from the selected patient&apos;s records will be displayed when the assistant responds.
              </p>
            </div>
          </div>
        ) : (
          <ul className="space-y-2">
            {sources.map((source, index) => {
              const Icon = SOURCE_ICON[source.docType] ?? FileText;
              const key = `${source.documentId}-${index}`;
              const isOpen = expanded.includes(source.documentId);
              const highlighted = highlightId === source.documentId;
              return (
                <li key={key}>
                  <div
                    ref={(node) => {
                      refs.current[source.documentId] = node;
                    }}
                    className={cn(
                      "rounded-xl border bg-white p-2.5 transition dark:bg-surface-elevated",
                      highlighted
                        ? "border-[#087F78] ring-2 ring-[#0A9189]/25 dark:border-primary dark:ring-primary/30"
                        : "border-[#E6EFEE] dark:border-border",
                    )}
                  >
                    <button type="button" onClick={() => toggle(source.documentId)} className="flex w-full items-start gap-2 text-left">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
                        <Icon size={13} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-bold text-[#087F78] dark:text-primary-dark">[{index + 1}]</span>
                          <span className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                            {SOURCE_LABEL[source.docType] ?? "Medical document"}
                          </span>
                        </span>
                        <span className="mt-0.5 block text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">
                          {formatDocDate(source.docDate)}
                        </span>
                      </span>
                      {isOpen ? (
                        <ChevronUp size={13} className="mt-1 shrink-0 text-[#5B6B7C] dark:text-foreground-muted" aria-hidden />
                      ) : (
                        <ChevronDown size={13} className="mt-1 shrink-0 text-[#5B6B7C] dark:text-foreground-muted" aria-hidden />
                      )}
                    </button>

                    {isOpen ? (
                      <div className="mt-2">
                        <p className="text-[10px] font-bold uppercase tracking-[0.06em] text-[#5B6B7C] dark:text-foreground-muted">
                          Relevant Excerpt
                        </p>
                        <blockquote className="mt-1 rounded-lg bg-[#F4F8FB] px-2.5 py-2 text-[11.5px] italic leading-relaxed text-[#33475B] dark:bg-surface-muted dark:text-foreground-secondary">
                          &ldquo;{source.referenceSnippet}&rdquo;
                        </blockquote>
                        {source.resolution.resolvable ? (
                          <a
                            href={source.resolution.openPath}
                            target="_blank"
                            rel="noreferrer"
                            className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-[#087F78] underline-offset-2 hover:underline dark:text-primary-dark"
                          >
                            <ExternalLink size={11} aria-hidden />
                            {source.resolution.kind === "patient_document"
                              ? source.resolution.superseded
                                ? "Open the cited version (document has since been updated)"
                                : "Open the uploaded document"
                              : "Open the original clinical record"}
                          </a>
                        ) : (
                          <p className="mt-2 text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">
                            {source.resolution.reason === "revoked"
                              ? "This document was removed by the patient after the answer was generated, so it can no longer be opened."
                              : source.resolution.reason === "ocr_correction_pending"
                                ? "Historical machine-read evidence. A doctor has since corrected the document; the revised text awaits indexing."
                                : source.resolution.reason === "version_ambiguous"
                                ? "This document has been updated since the answer was generated, so the cited version cannot be opened with certainty."
                                : "No original record is linked to this evidence, so it is shown as text only."}
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="mt-1.5 line-clamp-2 text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">
                        {source.referenceSnippet}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </aside>
  );
}
