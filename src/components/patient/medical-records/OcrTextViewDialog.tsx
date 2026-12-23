"use client";

/**
 * Shows the text the OCR reader extracted from one of the patient's own
 * documents.
 *
 * This is the raw machine-read output — evidence, not a clinical fact. It is
 * labelled as such because a patient must not read a machine transcription as a
 * confirmed prescription or an approved result.
 */

import { useEffect } from "react";
import { ScanLine, X } from "lucide-react";
import { OcrLine } from "@/components/ui/OcrLine";
import type { ApiMedicalDocument } from "@/lib/api/patient";

function formatDate(value: string | null) {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function OcrTextViewDialog({
  document,
  onClose,
}: {
  document: ApiMedicalDocument;
  onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const lines = document.ocrLines?.length
    ? document.ocrLines
    : (document.ocrText ?? "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);

  const extractedDate = formatDate(document.ocr.extractedDate);

  return (
    <div className="fixed inset-0 z-[130] grid place-items-center px-4 py-6">
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="modal-scrim absolute inset-0"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ocr-text-title"
        className="modal-zoom relative flex max-h-[85vh] w-full max-w-[640px] flex-col rounded-2xl border border-[#E6EFEE] bg-white shadow-[0_28px_60px_-30px_rgba(15,45,74,0.55)] dark:border-border dark:bg-surface"
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#EEF4F4] px-4 py-3 dark:border-border">
          <div className="min-w-0">
            <h2
              id="ocr-text-title"
              className="flex items-center gap-1.5 text-[13.5px] font-bold text-[#0F2D4A] dark:text-foreground"
            >
              <ScanLine size={14} aria-hidden /> Text read from your document
            </h2>
            <p className="mt-0.5 truncate text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
              {document.title || document.typeLabel}
              {document.ocr.engine ? ` · ${document.ocr.engine}` : ""}
              {document.ocr.pages ? ` · ${document.ocr.pages} page(s)` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[#5B6B7C] transition hover:bg-[#F1F5F4] dark:text-foreground-muted dark:hover:bg-surface-hover"
          >
            <X size={14} aria-hidden />
          </button>
        </div>

        {(document.ocr.typeMismatch || document.ocr.dateMismatch) && (
          <div className="border-b border-[#EEF4F4] px-4 py-2 text-[11px] text-[#92400E] dark:border-border dark:text-[#FCD34D]">
            {document.ocr.typeMismatch && document.ocr.detectedTypeLabel
              ? `The reader recognised this as a ${document.ocr.detectedTypeLabel}. `
              : ""}
            {document.ocr.dateMismatch && extractedDate
              ? `The reader found a different date: ${extractedDate}.`
              : ""}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          {lines.length === 0 ? (
            <p className="text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">
              No text could be extracted from this document.
            </p>
          ) : (
            <ol className="space-y-1">
              {lines.map((line, index) => (
                <li
                  key={index}
                  className="flex gap-2 rounded-lg bg-[#F7FBFA] px-2.5 py-1.5 text-[12px] leading-relaxed text-[#1F3A4D] dark:bg-surface-muted dark:text-foreground"
                >
                  <span className="w-5 shrink-0 text-right text-[10px] leading-5 text-[#9AA9B8] dark:text-foreground-muted">
                    {index + 1}
                  </span>
                  <span className="min-w-0"><OcrLine text={line} /></span>
                </li>
              ))}
            </ol>
          )}
        </div>

        <p className="border-t border-[#EEF4F4] px-4 py-2.5 text-[10.5px] leading-relaxed text-[#8A99A8] dark:border-border dark:text-foreground-muted">
          This is the raw text the reader extracted from your file. It is not a confirmed diagnosis or an approved
          prescription or lab result — only your doctor can create those.
        </p>
      </div>
    </div>
  );
}
