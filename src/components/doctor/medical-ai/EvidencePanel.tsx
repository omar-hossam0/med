"use client";

import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  ClipboardList,
  FileText,
  FlaskConical,
  Layers,
  Pill,
  ScanLine,
} from "lucide-react";
import { formatDocDate } from "@/lib/medical-ai/mock-data";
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

export function EvidencePanel({
  sources,
  highlightId,
  onClearHighlight,
}: {
  sources: MedicalSource[];
  highlightId: string | null;
  onClearHighlight: () => void;
}) {
  const [expanded, setExpanded] = useState<string[]>(() =>
    sources.filter((source) => source.primary).map((source) => source.document_id),
  );
  const refs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    setExpanded((current) => {
      const primaryIds = sources.filter((source) => source.primary).map((source) => source.document_id);
      const merged = Array.from(new Set([...current, ...primaryIds]));
      return merged.filter((id) => sources.some((source) => source.document_id === id));
    });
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
              const Icon = SOURCE_ICON[source.doc_type];
              const isOpen = expanded.includes(source.document_id);
              const highlighted = highlightId === source.document_id;
              return (
                <li key={source.document_id}>
                  <div
                    ref={(node) => {
                      refs.current[source.document_id] = node;
                    }}
                    className={cn(
                      "rounded-xl border bg-white p-2.5 transition dark:bg-surface-elevated",
                      highlighted
                        ? "border-[#087F78] ring-2 ring-[#0A9189]/25 dark:border-primary dark:ring-primary/30"
                        : "border-[#E6EFEE] dark:border-border",
                    )}
                  >
                    <button type="button" onClick={() => toggle(source.document_id)} className="flex w-full items-start gap-2 text-left">
                      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
                        <Icon size={13} aria-hidden />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[11px] font-bold text-[#087F78] dark:text-primary-dark">[{index + 1}]</span>
                          <span className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">{SOURCE_LABEL[source.doc_type]}</span>
                          {source.primary ? (
                            <span className="rounded-full bg-[#E7FBF8] dark:bg-primary/20 px-1.5 py-[1px] text-[10.5px] font-bold text-[#087F78] dark:bg-primary/25 dark:text-primary-light">
                              Primary Source
                            </span>
                          ) : null}
                        </span>
                        <span className="mt-0.5 block text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">
                          {formatDocDate(source.doc_date)}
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
                          &ldquo;{source.reference_snippet}&rdquo;
                        </blockquote>
                        {source.details?.length ? (
                          <dl className="mt-2 divide-y divide-[#F1F6F6] dark:divide-border">
                            {source.details.map((detail) => (
                              <div key={detail.label} className="flex items-center justify-between gap-2 py-1">
                                <dt className="text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">{detail.label}</dt>
                                <dd className="text-[10.5px] font-medium text-[#0F2D4A] dark:text-foreground">{detail.value}</dd>
                              </div>
                            ))}
                          </dl>
                        ) : null}
                      </div>
                    ) : (
                      <p className="mt-1.5 line-clamp-2 text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">
                        {source.reference_snippet}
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
