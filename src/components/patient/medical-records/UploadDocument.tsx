"use client";

import { useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  Check,
  CheckCircle2,
  CloudUpload,
  FileText,
  FlaskConical,
  Loader2,
  Pill,
  ScanLine,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { ApiError, patientApi, type ApiMedicalDocument, type DocumentType } from "@/lib/api/patient";
import { SectionCard } from "./ui";
import { cn } from "@/lib/cn";

const MAX_BYTES = 20 * 1024 * 1024;
const ALLOWED_TYPES = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
const ALLOWED_EXTENSIONS = ["PDF", "JPG", "JPEG", "PNG", "WEBP"];

/**
 * The four types a patient may choose. `session_report` is deliberately absent:
 * it belongs to the doctor-approved Agent 1 workflow and the backend rejects it.
 */
const DOCUMENT_TYPES: {
  value: DocumentType;
  label: string;
  hint: string;
  icon: typeof FlaskConical;
}[] = [
  { value: "lab_result", label: "Lab Result", hint: "Blood work, cultures, pathology", icon: FlaskConical },
  { value: "prescription", label: "Prescription", hint: "A prescription from another clinic", icon: Pill },
  { value: "radiology", label: "Radiology Report", hint: "X-ray, CT, MRI, ultrasound", icon: ScanLine },
  { value: "medical_report", label: "Medical Report", hint: "Discharge summary, referral, other", icon: FileText },
];

type Status = "idle" | "uploading" | "accepted" | "error";

function extensionOf(name: string) {
  const parts = name.split(".");
  return parts.length > 1 ? parts.pop()!.toUpperCase() : "";
}

function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Map a gateway error onto something a patient can act on. */
function describeFailure(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case "document_too_large":
        return "This file is too large. The maximum size is 20 MB.";
      case "unsupported_media_type":
      case "invalid_document":
        return "This file type isn't supported, or the file is damaged.";
      case "validation_error":
        return error.message;
      case "document_not_retryable":
        return "This document can't be retried right now.";
      default:
        break;
    }
    if (error.status === 401) return "Your session has expired. Please sign in again.";
    if (error.status === 403) return "You are not authorized to upload documents.";
    if (error.status === 429) return "Too many uploads. Please wait a moment and try again.";
    return error.message;
  }
  return "The upload could not be completed. Check your connection and try again.";
}

export function UploadDocument({
  onBack,
  onUploaded,
}: {
  onBack: () => void;
  onUploaded: (document: ApiMedicalDocument) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [type, setType] = useState<DocumentType | "">("");
  const [date, setDate] = useState("");
  const [title, setTitle] = useState("");
  const [errors, setErrors] = useState<Partial<Record<"file" | "type" | "date" | "consent" | "form", string>>>({});
  const [status, setStatus] = useState<Status>("idle");
  const uploading = useRef(false);
  // External-processing acknowledgement. Never preselected.
  const [consent, setConsent] = useState(false);
  const [accepted, setAccepted] = useState<ApiMedicalDocument | null>(null);

  const todayIso = () => new Date().toISOString().slice(0, 10);

  /** A type must be chosen before the file picker is usable. */
  const applyFile = (next: File) => {
    const ext = extensionOf(next.name);
    if (!ALLOWED_TYPES.includes(next.type) && !ALLOWED_EXTENSIONS.includes(ext)) {
      setErrors((current) => ({ ...current, file: "Unsupported format. Upload a PDF, JPG, PNG, or WebP file." }));
      return;
    }
    if (next.size > MAX_BYTES) {
      setErrors((current) => ({
        ...current,
        file: `File is ${formatSize(next.size)}. The maximum allowed size is 20 MB.`,
      }));
      return;
    }
    setFile(next);
    setConsent(false);
    setTitle((current) => current || next.name.replace(/\.[^.]+$/, ""));
    setErrors((current) => ({ ...current, file: undefined, form: undefined }));
    setStatus("idle");
  };

  const clearFile = () => {
    setFile(null);
    setConsent(false);
    setErrors((current) => ({ ...current, file: undefined }));
    if (inputRef.current) inputRef.current.value = "";
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (uploading.current) return;

    const next: typeof errors = {};
    if (!type) next.type = "Choose the type of document before selecting a file.";
    if (!file) next.file = "Choose a PDF, JPG, PNG, or WebP file to upload.";
    if (date && date > todayIso()) next.date = "The document date cannot be in the future.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    uploading.current = true;
    setStatus("uploading");
    try {
      const result = await patientApi.uploadDocument({
        file: file!,
        type: type as DocumentType,
        date: date || null,
        title: title.trim() || null,
        // The backend is the authority: it rejects the upload with
        // `consent_required` when the configured engine transfers externally.
        consent: consent ? "gemini_transfer" : null,
      });
      setAccepted(result.document);
      setStatus("accepted");
    } catch (error) {
      setStatus("error");
      setErrors({ form: describeFailure(error) });
    } finally {
      uploading.current = false;
    }
  };

  /* ---------------------------- accepted ---------------------------- */
  if (status === "accepted" && accepted) {
    return (
      <SectionCard className="p-4">
        <div className="mx-auto max-w-[520px] py-6 text-center">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#E7FBF8] text-[#047857] dark:bg-primary/20 dark:text-[#9FE3B8]">
            <CheckCircle2 size={26} aria-hidden />
          </span>
          <h2 className="mt-3 text-[17px] font-bold text-[#0F2D4A] dark:text-foreground">Document uploaded</h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            {accepted.title || accepted.typeLabel} has been accepted. Reading and search preparation continue in the background. Open this document in Medical Records to follow the saved status and view the original.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => onUploaded(accepted)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-[12px] font-semibold text-primary-foreground transition hover:bg-primary-hover dark:bg-primary dark:text-primary-foreground"
            >
              View in Medical Records
            </button>
            <button
              type="button"
              onClick={() => {
                setStatus("idle");
                setAccepted(null);
                setFile(null);
                setConsent(false);
                setTitle("");
                setDate("");
                setType("");
              }}
              className="inline-flex h-9 items-center rounded-full border border-[#E1EBEA] px-4 text-[12px] font-semibold text-[#33475B] dark:border-border dark:text-foreground-secondary"
            >
              Upload another
            </button>
          </div>
        </div>
      </SectionCard>
    );
  }

  /* ------------------------------ form ------------------------------ */
  const locked = !type;

  return (
    <SectionCard className="p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="mb-1 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#5B6B7C] transition hover:text-[#0A9189] dark:text-foreground-secondary dark:hover:text-primary-light"
          >
            <ArrowLeft size={12} aria-hidden />
            Back to Medical Records
          </button>
          <h2 className="text-[18px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-foreground">
            Upload Medical Document
          </h2>
          <p className="mt-1 text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            Add an external document to your records. Choose what it is first, then select the file.
          </p>
        </div>
      </div>

      <form onSubmit={submit} className="mt-4 space-y-4">
        {/* Step 1 — type first */}
        <fieldset>
          <legend className="mb-1.5 block text-[12px] font-semibold text-[#33475B] dark:text-foreground">
            1. Document type <span className="text-[#E5484D] dark:text-[#FFC9D1]">*</span>
          </legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {DOCUMENT_TYPES.map((option) => {
              const Icon = option.icon;
              const selected = type === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => {
                    setType(option.value);
                    setErrors((current) => ({ ...current, type: undefined }));
                    setStatus("idle");
                  }}
                  className={cn(
                    "flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-left transition",
                    selected
                      ? "border-[#0A9189] bg-[#F1FBF9] ring-2 ring-[#0A9189]/15 dark:border-primary dark:bg-primary/15"
                      : "border-[#E6EFEE] bg-white hover:border-[#0A9189]/40 dark:border-border dark:bg-surface",
                  )}
                >
                  <span
                    className={cn(
                      "grid h-8 w-8 shrink-0 place-items-center rounded-lg",
                      selected
                        ? "bg-primary text-primary-foreground"
                        : "bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-primary-dark",
                    )}
                  >
                    <Icon size={15} aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                        {option.label}
                      </span>
                      {selected ? <Check size={12} className="text-[#0A9189] dark:text-primary-light" aria-hidden /> : null}
                    </span>
                    <span className="mt-0.5 block text-[10.5px] leading-snug text-[#5B6B7C] dark:text-foreground-muted">
                      {option.hint}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
          {errors.type ? (
            <p className="mt-1 flex items-start gap-1 text-[11.5px] font-medium text-[#D33A4A] dark:text-[#FDA4AF]">
              <AlertTriangle size={11} className="mt-[1px] shrink-0" aria-hidden />
              {errors.type}
            </p>
          ) : null}
        </fieldset>

        {/* Step 2 — file */}
        <div>
          <span className="mb-1.5 block text-[12px] font-semibold text-[#33475B] dark:text-foreground">
            2. File <span className="text-[#E5484D] dark:text-[#FFC9D1]">*</span>
          </span>
          <div
            onDragOver={(event) => {
              if (locked) return;
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              if (locked) return;
              const next = event.dataTransfer.files?.[0];
              if (next) applyFile(next);
            }}
            className={cn(
              "rounded-xl border-2 border-dashed px-4 py-5 text-center transition",
              locked
                ? "border-[#E6EFEE] bg-[#FAFCFC] dark:border-border dark:bg-surface-muted"
                : dragging
                  ? "border-[#0A9189] bg-[#F1FBF9] dark:border-primary dark:bg-primary/10"
                  : "border-[#D8E8E5] bg-white dark:border-border dark:bg-surface",
            )}
          >
            <input
              ref={inputRef}
              type="file"
              aria-label="Choose medical document file"
              accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp"
              disabled={locked}
              className="sr-only"
              onChange={(event) => {
                const next = event.target.files?.[0];
                if (next) applyFile(next);
              }}
            />

            {file ? (
              <div className="flex flex-wrap items-center justify-center gap-2 text-left">
                <span className="grid h-9 w-9 place-items-center rounded-lg bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
                  <FileText size={15} aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                    {file.name}
                  </span>
                  <span className="block text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">
                    {formatSize(file.size)} · {extensionOf(file.name)}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={clearFile}
                  className="ml-1 inline-flex items-center gap-1 rounded-full border border-[#E1EBEA] px-2 py-1 text-[10.5px] font-semibold text-[#5B6B7C] dark:border-border dark:text-foreground-secondary"
                >
                  <X size={10} aria-hidden /> Remove
                </button>
              </div>
            ) : (
              <>
                <span className="mx-auto grid h-10 w-10 place-items-center rounded-xl bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
                  <CloudUpload size={18} aria-hidden />
                </span>
                <p className="mt-2 text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                  {locked ? "Choose a document type first" : "Drop your file here, or browse"}
                </p>
                <p className="mt-0.5 text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">
                  PDF, JPG, PNG or WebP · up to 20 MB
                </p>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => inputRef.current?.click()}
                  className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-full border border-[#0A9189]/30 bg-[#F1FBF9] px-3 text-[11.5px] font-semibold text-[#087F78] transition hover:bg-[#E7FBF8] disabled:cursor-not-allowed disabled:opacity-50 dark:border-primary/40 dark:bg-primary/15 dark:text-primary-light"
                >
                  <Upload size={12} aria-hidden /> Choose file
                </button>
              </>
            )}
          </div>
          {errors.file ? (
            <p className="mt-1 flex items-start gap-1 text-[11.5px] font-medium text-[#D33A4A] dark:text-[#FDA4AF]">
              <AlertTriangle size={11} className="mt-[1px] shrink-0" aria-hidden />
              {errors.file}
            </p>
          ) : (
            <p className="mt-1.5 flex items-start gap-1 text-[10px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
              <ShieldCheck size={11} className="mt-[1px] shrink-0" aria-hidden />
              Stored privately. Only you and clinicians with an active care relationship can open it.
            </p>
          )}
        </div>

        {/* Step 3 — metadata */}
        <div className="grid gap-2.5 sm:grid-cols-2">
          <div>
            <span className="mb-1 block text-[12px] font-semibold text-[#33475B] dark:text-foreground">
              Document date <span className="font-normal text-[#9AA9B8] dark:text-foreground-muted">(optional)</span>
            </span>
            <div className="relative">
              <CalendarDays
                size={13}
                className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[#9AA9B8] dark:text-foreground-muted"
                aria-hidden
              />
              <input
                type="date"
                aria-label="Document date"
                value={date}
                max={todayIso()}
                onChange={(event) => {
                  setDate(event.target.value);
                  setErrors((current) => ({ ...current, date: undefined }));
                }}
                className="h-9 w-full rounded-lg border border-[#E6EFEE] bg-white pl-8 pr-2.5 text-[12.5px] text-[#0F2D4A] outline-none transition focus:border-[#0A9189] focus:ring-4 focus:ring-[#0A9189]/10 dark:border-border dark:bg-surface dark:text-foreground"
              />
            </div>
            <p className="mt-1 text-[10px] text-[#9AA9B8] dark:text-foreground-muted">
              When the document was issued, if you know it. Leave blank otherwise.
            </p>
            {errors.date ? (
              <p className="mt-1 text-[11.5px] font-medium text-[#D33A4A] dark:text-[#FDA4AF]">{errors.date}</p>
            ) : null}
          </div>

          <div>
            <span className="mb-1 block text-[12px] font-semibold text-[#33475B] dark:text-foreground">
              Title <span className="font-normal text-[#9AA9B8] dark:text-foreground-muted">(optional)</span>
            </span>
            <input
              type="text"
              aria-label="Document title"
              value={title}
              maxLength={300}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="e.g. External MRI Report"
              className="h-9 w-full rounded-lg border border-[#E6EFEE] bg-white px-2.5 text-[12.5px] text-[#0F2D4A] outline-none transition placeholder:text-[#9AA9B8] focus:border-[#0A9189] focus:ring-4 focus:ring-[#0A9189]/10 dark:border-border dark:bg-surface dark:text-foreground dark:placeholder:text-input-placeholder"
            />
          </div>
        </div>

        <label className="flex items-start gap-2 rounded-xl border border-[#E6EFEE] bg-[#FAFCFC] px-3 py-2.5 dark:border-border dark:bg-surface-muted">
          <input
            type="checkbox"
            checked={consent}
            disabled={!file}
            onChange={(event) => {
              setConsent(event.target.checked);
              setErrors((current) => ({ ...current, consent: undefined }));
            }}
            className="mt-[2px] h-4 w-4 shrink-0 accent-[#0A9189]"
          />
          <span className="text-[11px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            I understand that this medical document may be sent to Google Gemini for automated text extraction. This
            is used only to read the document; it does not create a diagnosis or an approved clinical record.
          </span>
        </label>
        {errors.consent ? (
          <p className="text-[11.5px] font-medium text-[#D33A4A] dark:text-[#FDA4AF]">{errors.consent}</p>
        ) : null}

        {errors.form ? (
          <p
            role="alert"
            className="flex items-start gap-1.5 rounded-lg bg-[#FDECEF] px-2.5 py-2 text-[11.5px] text-[#9B2C3A] dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]"
          >
            <AlertTriangle size={12} className="mt-[1px] shrink-0" aria-hidden />
            {errors.form}
          </p>
        ) : null}

        <div className="flex items-center justify-end gap-2 border-t border-[#EDF3F3] pt-3 dark:border-border">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-9 items-center rounded-full border border-[#E1EBEA] px-4 text-[12px] font-semibold text-[#33475B] dark:border-border dark:text-foreground-secondary"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={status === "uploading" || !file || !type}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-[12px] font-semibold text-primary-foreground transition hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 dark:bg-primary dark:text-primary-foreground"
          >
            {status === "uploading" ? (
              <Loader2 size={13} className="animate-spin" aria-hidden />
            ) : (
              <Upload size={13} aria-hidden />
            )}
            {status === "uploading" ? "Uploading…" : "Upload Document"}
          </button>
        </div>
      </form>
    </SectionCard>
  );
}
