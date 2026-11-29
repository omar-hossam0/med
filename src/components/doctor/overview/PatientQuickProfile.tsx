"use client";

import {
  AlertTriangle,
  CalendarDays,
  FlaskConical,
  HeartPulse,
  Pill,
  Stethoscope,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Avatar } from "@/components/patient/ui";
import { doctorApi, type ApiPatientRecord } from "@/lib/api/doctor";
import { chartToPatient, chartToRecord } from "@/lib/doctor/adapters";
import { DoctorOverlay } from "./DoctorOverlay";
import { cn } from "@/lib/cn";

const LAB_TONE: Record<string, string> = {
  Normal: "bg-[#E7FBF8] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark",
  High: "bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D]",
  Low: "bg-[#EFF4FF] dark:bg-[#3B6EF6]/20 text-[#3B6EF6] dark:text-[#BFDBFE]",
};

/** "2026-11-27" → "Nov 27, 2026". Local so the overlay has no fixture dependency. */
function formatPortalDate(value: string): string {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}

/**
 * Read-only clinical summary — shared by the Overview and the Patients module.
 *
 * Deliberately contains no editors: notes, diagnoses and prescriptions belong
 * to the Consultation Workspace, and the complete history belongs to the full
 * patient profile. This view is a pre-consultation glance only.
 */
export function PatientQuickProfile({
  patientId,
  onClose,
  onStartConsultation,
  onOpenFullProfile,
  onReviewLabs,
}: {
  patientId: string | null;
  onClose: () => void;
  onStartConsultation: (patientId: string) => void;
  onOpenFullProfile: () => void;
  onReviewLabs: () => void;
}) {
  const [chart, setChart] = useState<ApiPatientRecord | null>(null);
  const [loadState, setLoadState] = useState<"idle" | "loading" | "ready" | "error">("idle");

  useEffect(() => {
    if (!patientId) {
      setChart(null);
      setLoadState("idle");
      return;
    }
    let cancelled = false;
    setLoadState("loading");
    doctorApi
      .getPatientRecord(patientId)
      .then((payload) => {
        if (cancelled) return;
        setChart(payload);
        setLoadState("ready");
      })
      .catch(() => {
        if (cancelled) return;
        setChart(null);
        setLoadState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [patientId]);

  const patient = useMemo(() => (chart ? chartToPatient(chart) : null), [chart]);
  const record = useMemo(() => (chart ? chartToRecord(chart) : null), [chart]);
  const previousVisits = record?.visits.slice(0, 2) ?? [];

  return (
    <DoctorOverlay
      open={Boolean(patientId)}
      onClose={onClose}
      variant="dialog"
      title="Patient Quick Profile"
      description="A concise patient summary to quickly review key clinical information before the consultation."
      footer={
        patient ? (
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={onOpenFullProfile}
              className="h-10 flex-1 rounded-full border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground transition hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:bg-[#F8FCFB] dark:hover:bg-surface-hover dark:bg-surface-muted"
            >
              Open Full Profile
            </button>
            <button
              type="button"
              onClick={() => onStartConsultation(patient.id)}
              className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full bg-[#0A9189] dark:bg-primary text-[12px] font-semibold text-white dark:text-primary-foreground shadow-[0_12px_26px_-16px_rgba(10,145,137,0.9)] transition hover:bg-[#087F78] dark:hover:bg-primary-hover active:translate-y-px"
            >
              <Stethoscope size={13} aria-hidden />
              Start Consultation
            </button>
            <button
              type="button"
              onClick={onReviewLabs}
              className="inline-flex h-10 flex-1 items-center justify-center gap-2 rounded-full border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface text-[12px] font-semibold text-[#0F2D4A] dark:text-foreground transition hover:border-[#BFE8E2] dark:hover:border-primary/50 dark:border-border hover:bg-[#F8FCFB] dark:hover:bg-surface-hover dark:bg-surface-muted"
            >
              <FlaskConical size={13} aria-hidden />
              Review Labs
            </button>
          </div>
        ) : null
      }
    >
      {loadState === "loading" ? (
        <p className="py-10 text-center text-[12.5px] text-[#7187A6] dark:text-foreground-muted">
          Loading the patient record…
        </p>
      ) : loadState === "error" ? (
        <p className="py-10 text-center text-[12.5px] text-[#9B2C3A] dark:text-[#FFC9D1]">
          This record could not be loaded. You may not have access to it.
        </p>
      ) : patient ? (
        <div className="space-y-3">
          <div className="flex items-start gap-3.5">
            <Avatar name={patient.name} size={48} />
            <div className="min-w-0 flex-1">
              <h3 className="text-[15px] font-bold text-[#0F2D4A] dark:text-foreground">{patient.name}</h3>
              <p className="mt-1 text-[12.5px] text-[#7187A6] dark:text-foreground-muted">
                {patient.age !== null ? `${patient.age} years` : "Age not recorded"} · {patient.gender} · MRN {patient.mrn}
              </p>
            </div>
          </div>

          <ul className="grid gap-2 sm:grid-cols-3">
            <ProfileChip
              icon={AlertTriangle}
              label="Allergies"
              values={patient.allergies}
              tone="bg-[#FDEEF1] dark:bg-[#E5484D]/20 text-[#C0353B] dark:text-[#FFC9D1]"
              empty="None recorded"
            />
            <ProfileChip
              icon={HeartPulse}
              label="Chronic Conditions"
              values={patient.conditions}
              tone="bg-[#FDF3E3] dark:bg-[#D98A0B]/20 text-[#A9740A] dark:text-[#FCD34D]"
              empty="None recorded"
            />
            <ProfileChip
              icon={Pill}
              label="Current Medications"
              values={patient.medications}
              tone="bg-[#E6F9F5] dark:bg-primary/20 text-[#0A9189] dark:text-primary-dark"
              empty="None recorded"
            />
          </ul>

          <section className="rounded-2xl bg-[#F7F9FB] dark:bg-surface-muted p-3.5">
            <div className="flex items-center justify-between">
              <h4 className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Recent Notes</h4>
              {patient.recentNote ? (
                <span className="text-[12px] text-[#9AA9B8] dark:text-foreground-muted">
                  {formatPortalDate(patient.recentNote.date)}
                </span>
              ) : null}
            </div>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-[#4A5C6E] dark:text-foreground-secondary">
              {patient.recentNote?.text ?? "No recent clinical note recorded."}
            </p>
          </section>

          <div className="grid gap-2.5 sm:grid-cols-2">
            <section className="rounded-2xl border border-[#EDF3F3] dark:border-border p-3.5">
              <div className="flex items-center justify-between">
                <h4 className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Previous Visits</h4>
                <button
                  type="button"
                  onClick={onOpenFullProfile}
                  className="text-[12px] font-semibold text-[#0A9189] dark:text-primary-dark transition hover:text-[#087F78] dark:hover:text-primary-light dark:text-primary-dark"
                >
                  View All
                </button>
              </div>
              <ul className="mt-2 space-y-1.5">
                {previousVisits.length === 0 ? (
                  <li className="text-[12px] text-[#9AA9B8] dark:text-foreground-muted">No previous visits recorded.</li>
                ) : (
                  previousVisits.map((visit) => (
                    <li key={visit.id} className="flex items-start gap-1.5">
                      <CalendarDays
                        size={11}
                        aria-hidden
                        className="mt-[2px] shrink-0 text-[#9AA9B8] dark:text-foreground-muted"
                      />
                      <span className="min-w-0">
                        <span className="block text-[12px] text-[#8A9AAA] dark:text-foreground-muted">
                          {formatPortalDate(visit.date)}
                        </span>
                        <span className="block truncate text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">
                          {visit.title}
                        </span>
                      </span>
                    </li>
                  ))
                )}
              </ul>
            </section>

            <section className="rounded-2xl border border-[#EDF3F3] dark:border-border p-3.5">
              <div className="flex items-center justify-between">
                <h4 className="text-[12.5px] font-semibold text-[#0F2D4A] dark:text-foreground">Recent Lab Results</h4>
                <button
                  type="button"
                  onClick={onReviewLabs}
                  className="text-[12px] font-semibold text-[#0A9189] dark:text-primary-dark transition hover:text-[#087F78] dark:hover:text-primary-light dark:text-primary-dark"
                >
                  View All
                </button>
              </div>
              <ul className="mt-2 space-y-1.5">
                {patient.recentLabs.length === 0 ? (
                  <li className="text-[12px] text-[#9AA9B8] dark:text-foreground-muted">No recent lab results.</li>
                ) : (
                  patient.recentLabs.map((lab) => (
                    <li key={lab.id} className="flex items-center gap-1.5">
                      <FlaskConical size={11} aria-hidden className="shrink-0 text-[#9AA9B8] dark:text-foreground-muted" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-medium text-[#0F2D4A] dark:text-foreground">
                          {lab.name}
                        </span>
                        <span className="block text-[11.5px] text-[#8A9AAA] dark:text-foreground-muted">
                          {formatPortalDate(lab.date)}
                        </span>
                      </span>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2 py-[2px] text-[10px] font-semibold",
                          LAB_TONE[lab.status] ?? "bg-[#F1F6F6] dark:bg-surface-muted text-[#5B6B7C] dark:text-foreground-secondary",
                        )}
                      >
                        {lab.status}
                      </span>
                    </li>
                  ))
                )}
              </ul>
            </section>
          </div>
        </div>
      ) : null}
    </DoctorOverlay>
  );
}

function ProfileChip({
  icon: Icon,
  label,
  values,
  tone,
  empty,
}: {
  icon: typeof AlertTriangle;
  label: string;
  values: string[];
  tone: string;
  empty: string;
}) {
  return (
    <li className={cn("rounded-3xl px-3.5 py-2.5", tone)}>
      <p className="flex items-center gap-1.5 text-[12px] font-semibold">
        <Icon size={11} aria-hidden />
        {label}
      </p>
      <p className="mt-1 text-[12.5px] font-medium leading-snug">
        {values.length > 0 ? values.join(", ") : empty}
      </p>
    </li>
  );
}
