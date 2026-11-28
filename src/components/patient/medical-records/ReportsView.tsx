"use client";

import {
  ArrowLeft,
  CalendarDays,
  ClipboardList,
  Download,
  Eye,
  FileText,
  Hospital,
  Stethoscope,
  UserRound,
} from "lucide-react";
import {
  formatRecordDate,
  getMedicalDoctor,
  getVisit,
  type MedicalReport,
} from "@/lib/mock/medicalRecords";
import { RecordStatusBadge } from "./badges";
import { InfoNote, SectionCard, demoExport, downloadTextFile } from "./ui";

export function ReportsList({
  reports,
  onView,
  onOpenVisit,
  onDownload,
}: {
  reports: MedicalReport[];
  onView: (id: string) => void;
  onOpenVisit: (id: string) => void;
  onDownload: (report: MedicalReport) => void;
}) {
  return (
    <SectionCard className="overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-[#EEF4F4] dark:border-border px-3.5 py-3">
        <div className="min-w-0">
          <h2 className="text-[13.5px] font-bold tracking-[-0.01em] text-[#0F2D4A] dark:text-foreground">
            Report Library
          </h2>
          <p className="mt-0.5 text-[12px] text-[#8A99A8] dark:text-foreground-muted">
            {reports.length} report(s) available to view and download.
          </p>
        </div>
        <span className="shrink-0 rounded-full bg-[#E7FBF8] dark:bg-primary/20 px-2.5 py-1 text-[11.5px] font-semibold text-[#0A9189] dark:text-primary-dark">
          {reports.length} approved
        </span>
      </div>

      <ul className="divide-y divide-[#F0F5F5]">
        {reports.map((report) => {
          const doctor = getMedicalDoctor(report.doctorId);
          const visit = getVisit(report.relatedVisitId);
          return (
            <li key={report.id} className="px-3.5 py-3 transition hover:bg-[#FBFDFD] dark:hover:bg-surface-hover dark:bg-surface-muted">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start">
                <span
                  aria-hidden
                  className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#2563EB] dark:text-[#BFDBFE]"
                >
                  <ClipboardList size={18} />
                </span>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <h3 className="text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground">
                      {report.title}
                    </h3>
                    <RecordStatusBadge status={report.status} />
                  </div>
                  <p className="mt-1 text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
                    {report.description}
                  </p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-[#8A99A8] dark:text-foreground-muted">
                    <span className="inline-flex items-center gap-1">
                      <CalendarDays size={10} aria-hidden />
                      {formatRecordDate(report.date)}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <UserRound size={10} aria-hidden />
                      {doctor?.name ?? "Medora care team"}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Stethoscope size={10} aria-hidden />
                      {report.specialty}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Hospital size={10} aria-hidden />
                      {report.facility}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onView(report.id)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#BFE8E2] dark:border-border bg-white dark:bg-surface px-2.5 text-[12px] font-semibold text-[#0A9189] dark:text-primary-dark transition hover:bg-[#F0FCFA] dark:hover:bg-surface-hover dark:bg-surface-muted"
                  >
                    <Eye size={12} aria-hidden />
                    View Report
                  </button>
                  <button
                    type="button"
                    onClick={() => onDownload(report)}
                    aria-label={`Download ${report.title}`}
                    className="grid h-8 w-8 place-items-center rounded-lg border border-[#E6EFEE] dark:border-border text-[#7187A6] dark:text-foreground-muted transition hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:text-[#0A9189] dark:hover:text-primary-light dark:text-primary-dark"
                  >
                    <Download size={13} aria-hidden />
                  </button>
                  {visit ? (
                    <button
                      type="button"
                      onClick={() => onOpenVisit(visit.id)}
                      className="h-8 rounded-lg border border-[#E6EFEE] dark:border-border px-2.5 text-[12px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary transition hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:text-[#0A9189] dark:hover:text-primary-light dark:text-primary-dark"
                    >
                      Related visit
                    </button>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <p className="border-t border-[#EEF4F4] dark:border-border px-3.5 py-2 text-[10px] leading-relaxed text-[#9AA9B8] dark:text-foreground-muted">
        Reports are clinician-authored and read-only. Patients can view and download
        approved reports but cannot edit them.
      </p>
    </SectionCard>
  );
}

export function ReportDetail({
  report,
  onBack,
  onOpenVisit,
  onToast,
  backLabel = "Back to Medical Reports",
}: {
  report: MedicalReport;
  onBack: () => void;
  onOpenVisit: (id: string) => void;
  onToast: (message: string) => void;
  backLabel?: string;
}) {
  const doctor = getMedicalDoctor(report.doctorId);
  const visit = getVisit(report.relatedVisitId);

  const download = () => {
    downloadTextFile(
      `${report.title.replace(/\s+/g, "-").toLowerCase()}-demo.txt`,
      demoExport(report.title, [
        `Date: ${formatRecordDate(report.date)}`,
        `Doctor: ${doctor?.name ?? "Medora care team"}`,
        `Specialty: ${report.specialty}`,
        `Facility: ${report.facility}`,
        `Status: ${report.status}`,
        "",
        ...report.sections.flatMap((section) => [
          section.heading.toUpperCase(),
          section.body,
          "",
        ]),
      ]),
    );
    onToast("Report downloaded as a demo text file.");
  };

  return (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary transition hover:text-[#0A9189] dark:hover:text-primary-light dark:text-primary-dark"
      >
        <ArrowLeft size={13} aria-hidden />
        {backLabel}
      </button>

      <SectionCard className="p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <span
            aria-hidden
            className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#2563EB] dark:text-[#BFDBFE]"
          >
            <ClipboardList size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[19px] font-bold leading-tight tracking-[-0.015em] text-[#0F2D4A] dark:text-foreground">
                {report.title}
              </h2>
              <RecordStatusBadge status={report.status} />
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12px] text-[#5B6B7C] dark:text-foreground-secondary">
              <span className="inline-flex items-center gap-1">
                <CalendarDays size={11} className="text-[#9AA9B8] dark:text-foreground-muted" aria-hidden />
                {formatRecordDate(report.date)}
              </span>
              <span className="inline-flex items-center gap-1">
                <UserRound size={11} className="text-[#9AA9B8] dark:text-foreground-muted" aria-hidden />
                {doctor?.name ?? "Medora care team"}
              </span>
              <span className="inline-flex items-center gap-1">
                <Stethoscope size={11} className="text-[#9AA9B8] dark:text-foreground-muted" aria-hidden />
                {report.specialty}
              </span>
              <span className="inline-flex items-center gap-1">
                <Hospital size={11} className="text-[#9AA9B8] dark:text-foreground-muted" aria-hidden />
                {report.facility}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {visit ? (
              <button
                type="button"
                onClick={() => onOpenVisit(visit.id)}
                className="h-8 rounded-lg border border-[#E6EFEE] dark:border-border px-2.5 text-[12px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary transition hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:text-[#0A9189] dark:hover:text-primary-light dark:text-primary-dark"
              >
                Related Visit
              </button>
            ) : null}
            <button
              type="button"
              onClick={download}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0A9189] dark:bg-primary px-2.5 text-[12px] font-semibold text-white dark:text-primary-foreground transition hover:bg-[#087F78] dark:hover:bg-primary-hover"
            >
              <Download size={12} aria-hidden />
              Download
            </button>
          </div>
        </div>

        <div className="mt-3 rounded-xl border border-[#E6EFEE] dark:border-border bg-[#FBFDFD] dark:bg-surface-muted px-3.5 py-3">
          <p className="text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            {report.description}
          </p>
        </div>

        <article className="mt-3 space-y-3">
          {report.sections.map((section) => (
            <section key={section.heading}>
              <div className="flex items-center gap-1.5">
                <FileText size={12} className="text-[#0A9189] dark:text-primary-dark" aria-hidden />
                <h3 className="text-[12px] font-bold uppercase tracking-[0.08em] text-[#33475B] dark:text-foreground">
                  {section.heading}
                </h3>
              </div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
                {section.body}
              </p>
            </section>
          ))}
        </article>

        <div className="mt-3.5 flex flex-col gap-2 border-t border-[#EEF4F4] dark:border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[10px] text-[#9AA9B8] dark:text-foreground-muted">
            Approved by {doctor?.name ?? "your care team"} · Read-only document
          </p>
          <button
            type="button"
            onClick={onBack}
            className="h-8 shrink-0 rounded-lg border border-[#E6EFEE] dark:border-border px-3 text-[12px] font-semibold text-[#5B6B7C] dark:text-foreground-secondary transition hover:border-[#CFE9E5] dark:hover:border-primary/50 dark:border-border hover:text-[#0F2D4A] dark:hover:text-foreground dark:text-foreground"
          >
            {backLabel}
          </button>
        </div>
      </SectionCard>

      <InfoNote>
        This report was prepared and approved by your doctor. If something looks
        incorrect, contact your care team — patients cannot edit clinical reports.
      </InfoNote>
    </div>
  );
}
