"use client";

import { Download, Eye, FileText, Image as ImageIcon, Trash2 } from "lucide-react";
import type { MedicalFile } from "@/lib/mock/medicalRecords";
import { formatRecordDate } from "@/lib/mock/medicalRecords";
import { cn } from "@/lib/cn";

export function FilePreviewItem({
  file,
  onPreview,
  onDownload,
  onDelete,
  className,
}: {
  file: MedicalFile;
  onPreview: () => void;
  onDownload: () => void;
  onDelete?: () => void;
  className?: string;
}) {
  const isImage = ["JPG", "JPEG", "PNG", "WEBP"].includes(file.fileType);
  const isPdf = file.fileType === "PDF";
  const Icon = isImage ? ImageIcon : FileText;

  return (
    <div
      className={cn(
        "flex items-center gap-2.5 rounded-xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-2.5 transition hover:border-[#CFE9E5] dark:hover:border-primary/50 dark:border-border",
        className,
      )}
    >
      <span
        aria-hidden
        className={cn(
          "grid h-9 w-9 shrink-0 place-items-center rounded-lg",
          isPdf
            ? "bg-[#FFE9EE] dark:bg-[#E5484D]/20 text-[#E5486B] dark:text-[#FFC9D1]"
            : isImage
              ? "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#2563EB] dark:text-[#BFDBFE]"
              : "bg-[#F1F5F9] dark:bg-surface-muted text-[#5B6B7C] dark:text-foreground-secondary",
        )}
      >
        <Icon size={16} />
      </span>

      <button
        type="button"
        onClick={onPreview}
        className="min-w-0 flex-1 text-left"
      >
        <span className="block truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
          {file.name}
        </span>
        <span className="mt-0.5 block truncate text-[10px] text-[#8A99A8] dark:text-foreground-muted">
          {file.size} • {formatRecordDate(file.date)} • {file.fileType}
        </span>
      </button>

      <div className="flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={onPreview}
          aria-label={`Preview ${file.name}`}
          className="grid h-7 w-7 place-items-center rounded-lg text-[#7187A6] dark:text-foreground-muted transition hover:bg-[#F1F7F7] dark:hover:bg-surface-hover dark:bg-surface-muted hover:text-[#0A9189] dark:hover:text-primary-light dark:text-primary-dark"
        >
          <Eye size={13} aria-hidden />
        </button>
        <button
          type="button"
          onClick={onDownload}
          aria-label={`Download ${file.name}`}
          className="grid h-7 w-7 place-items-center rounded-lg text-[#7187A6] dark:text-foreground-muted transition hover:bg-[#F1F7F7] dark:hover:bg-surface-hover dark:bg-surface-muted hover:text-[#0A9189] dark:hover:text-primary-light dark:text-primary-dark"
        >
          <Download size={13} aria-hidden />
        </button>
        {onDelete ? (
          <button
            type="button"
            onClick={onDelete}
            aria-label={`Delete ${file.name}`}
            className="grid h-7 w-7 place-items-center rounded-lg text-[#A83A4C] transition hover:bg-[#FFF1F3] dark:bg-[#E5484D]/20 hover:text-[#E5484D] dark:text-[#FFC9D1]"
          >
            <Trash2 size={13} aria-hidden />
          </button>
        ) : null}
      </div>
    </div>
  );
}
