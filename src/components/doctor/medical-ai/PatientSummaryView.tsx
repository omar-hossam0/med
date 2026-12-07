"use client";

import { CalendarDays, ClipboardList, FileText, FlaskConical, Loader2, Pill, Sparkles } from "lucide-react";
import { formatDocDate } from "@/lib/medical-ai/format";
import type { MedicalAIPatient, PatientSummaryResponse, SummaryLanguage, SummarySectionKey } from "@/lib/medical-ai/types";
import { SelectField } from "@/components/ui/SelectField";

const SECTION_ICON: Record<SummarySectionKey, typeof Pill> = {
  medications: Pill,
  labs: FlaskConical,
  reports: FileText,
  visits: CalendarDays,
};

export function PatientSummaryView({
  patient,
  language,
  onLanguage,
  summary,
  loading,
  error,
  onGenerate,
  onSourceClick,
}: {
  patient: MedicalAIPatient | null;
  language: SummaryLanguage;
  onLanguage: (value: SummaryLanguage) => void;
  summary: PatientSummaryResponse | null;
  loading: boolean;
  error: string | null;
  onGenerate: () => void;
  onSourceClick: (documentId: string) => void;
}) {
  if (!patient) {
    return (
      <div className="grid h-full place-items-center px-6 text-center">
        <p className="text-[12px] text-[#5B6B7C] dark:text-foreground-muted">Select a patient to generate a summary.</p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="rounded-xl border border-[#E6EFEE] bg-[#FBFEFD] p-3 dark:border-border dark:bg-surface-muted">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h3 className="text-[14px] font-bold text-[#0F2D4A] dark:text-foreground">Patient Summary</h3>
            <p className="mt-0.5 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
              Generate a concise overview of the selected patient&apos;s available medical records.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="w-[120px]">
              <SelectField
                id="summary-language"
                label="Summary language"
                placeholder="Language"
                value={language}
                onChange={(value) => onLanguage(value as SummaryLanguage)}
                height={36}
                radiusClassName="rounded-lg"
                triggerClassName="text-[12px] font-medium"
                options={[
                  { value: "en", label: "English" },
                  { value: "ar", label: "العربية" },
                ]}
              />
            </div>
            <button
              type="button"
              onClick={onGenerate}
              disabled={loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#087F78] px-3.5 text-[12px] font-semibold text-white transition hover:bg-[#00645F] disabled:opacity-60 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
            >
              {loading ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Sparkles size={13} aria-hidden />}
              {loading ? "Generating…" : "Generate Summary"}
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="rounded-xl border border-dashed border-border px-4 py-10 text-center text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">
          Preparing a summary from the selected patient&apos;s records…
        </div>
      ) : null}

      {error ? (
        <div className="rounded-xl border border-[#F3C9CE] bg-[#FFF5F6] px-3 py-2.5 text-[12px] text-[#A3282F] dark:border-[#E5484D]/50 dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]">
          <p className="font-semibold">Summary unavailable</p>
          <p className="mt-0.5">{error}</p>
          <button
            type="button"
            onClick={onGenerate}
            className="mt-1.5 rounded-full bg-[#D92B33] px-3 py-1 text-[11px] font-semibold text-white"
          >
            Retry
          </button>
        </div>
      ) : null}

      {!loading && !summary ? (
        <div className="rounded-xl border border-dashed border-[#E1EBEA] px-4 py-10 text-center dark:border-border">
          <p className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">No summary generated yet</p>
          <p className="mt-1 text-[11.5px] text-[#5B6B7C] dark:text-foreground-muted">
            Choose a language and generate a summary of {patient.name}&apos;s available records.
          </p>
        </div>
      ) : null}

      {summary && summary.status !== "ok" ? (
        <div className="rounded-xl border border-[#F3E2BC] bg-[#FFF8EC] px-3 py-2.5 text-[12px] text-[#8A6A1E] dark:border-[#FCD34D]/40 dark:bg-[#D98A0B]/15 dark:text-[#FCD34D]">
          <p className="font-semibold">
            {summary.status === "no_records" ? "No records available" : "Verification failed"}
          </p>
          <p className="mt-0.5">{summary.message}</p>
          {summary.sources.length ? (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {summary.sources.map((source, index) => (
                <button
                  key={`${source.documentId}-${index}`}
                  type="button"
                  onClick={() => onSourceClick(source.documentId)}
                  className="rounded-full border border-current/30 px-2 py-0.5 text-[10.5px] font-semibold"
                >
                  [{index + 1}] {formatDocDate(source.docDate)}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}

      {summary?.status === "ok" ? (
        <div className="grid gap-2.5 lg:grid-cols-2">
          {summary.sections.map((section) => {
            const Icon = SECTION_ICON[section.key];
            return (
              <section
                key={section.key}
                className="rounded-xl border border-[#E6EFEE] bg-white p-3 dark:border-border dark:bg-surface-elevated"
              >
                <div className="flex items-center gap-2">
                  <span className="grid h-7 w-7 place-items-center rounded-lg bg-[#E7FBF8] text-[#087F78] dark:bg-primary/20 dark:text-primary-dark">
                    <Icon size={13} aria-hidden />
                  </span>
                  <h4 className="text-[12.5px] font-bold text-[#0F2D4A] dark:text-foreground">{section.title}</h4>
                </div>
                <p className="mt-2 text-[11.5px] leading-relaxed text-[#33475B] dark:text-foreground-secondary">
                  {section.content}
                </p>
                {section.sources.length ? (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {section.sources.map((source, index) => (
                      <button
                        key={`${source.documentId}-${index}`}
                        type="button"
                        onClick={() => onSourceClick(source.documentId)}
                        className="rounded-full bg-[#F1F8F7] px-2 py-0.5 text-[10px] font-medium text-[#2F6B6A] hover:bg-[#E7FBF8] dark:bg-surface-muted dark:text-foreground-secondary dark:hover:bg-surface-hover"
                      >
                        [{index + 1}] {formatDocDate(source.docDate)}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="mt-2 text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">No supporting source recorded.</p>
                )}
              </section>
            );
          })}
        </div>
      ) : null}

      <p className="flex items-center gap-1.5 text-[10.5px] text-[#5B6B7C] dark:text-foreground-muted">
        <ClipboardList size={11} aria-hidden />
        Generated by the Medical AI service from this patient&apos;s indexed documents. Review the original records before making clinical decisions.
      </p>
    </div>
  );
}
