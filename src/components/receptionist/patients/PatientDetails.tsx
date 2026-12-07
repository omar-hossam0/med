"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, CalendarDays, Mail, MailPlus, MapPin, Phone, UserRound, Pencil, CalendarPlus, CheckCircle2, AlertCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { usePatient, usePatientAppointments } from "@/lib/receptionist/hooks";
import { ApiError, staffApi } from "@/lib/api/staff";
import {
  calculateAge,
  formatDate,
  formatDateLong,
  formatTime,
  type ReceptionistAppointment,
  type ReceptionistPatient,
} from "@/lib/receptionist/types";
import { StatusPill } from "@/components/receptionist/appointments/ui";
import { CARD, PatientAvatar, PatientStatusBadge, PrimaryBtn, SecondaryBtn } from "./ui";
import { EditPatientDialog } from "./EditPatientDialog";

export function PatientDetails({
  id,
  initialTab = "info",
  onBookAppointment,
}: {
  id: string;
  initialTab?: "info" | "appointments";
  onBookAppointment?: () => void;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"info" | "appointments">(initialTab);
  const [historyTab, setHistoryTab] = useState<"all" | "upcoming" | "completed" | "cancelled">("all");
  const [editOpen, setEditOpen] = useState(false);
  const [localPatient, setLocalPatient] = useState<ReceptionistPatient | null>(null);
  const [resendBusy, setResendBusy] = useState(false);
  const [resendNotice, setResendNotice] = useState<{ tone: "success" | "error"; message: string } | null>(null);

  const patientState = usePatient(id);
  const appointmentsState = usePatientAppointments(id, historyTab);
  const patient = localPatient ?? patientState.data;

  const back = () => router.push("/receptionist/patients");

  if (patientState.status === "error") {
    return (
      <div className="mx-auto w-full max-w-[1440px]">
        <button type="button" onClick={back} className="mb-3 inline-flex items-center gap-1 text-[11.5px] font-medium text-[#5B6B7C] hover:text-[#0A9189] dark:text-foreground-secondary">
          <ArrowLeft size={14} aria-hidden />
          Back to Patients
        </button>
        <div role="alert" className={cn(CARD, "p-8 text-center")}>
          <p className="text-[13px] font-semibold text-[#9B2C3A] dark:text-[#FFC9D1]">
            {patientState.error ?? "The patient record could not be loaded."}
          </p>
          <button
            type="button"
            onClick={() => void patientState.reload()}
            className="mt-3 h-8 rounded-lg border border-[#E5A7B0] px-3 text-[12px] font-semibold text-[#9B2C3A] dark:border-[#E5484D]/50 dark:text-[#FFC9D1]"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (patientState.status === "loading" || !patient) {
    return (
      <div className="mx-auto w-full max-w-[1440px]">
        <button type="button" onClick={back} className="mb-3 inline-flex items-center gap-1 text-[11.5px] font-medium text-[#5B6B7C] hover:text-[#0A9189] dark:text-foreground-secondary">
          <ArrowLeft size={14} aria-hidden />
          Back to Patients
        </button>
        <div className={cn(CARD, "p-8 text-center text-[12px] text-[#5B6B7C] dark:text-foreground-secondary")}>
          Loading patient record…
        </div>
      </div>
    );
  }

  const handleSave = (updated: ReceptionistPatient) => {
    setLocalPatient(updated);
  };

  const resendInvitation = async () => {
    if (resendBusy) return;
    setResendBusy(true);
    setResendNotice(null);
    try {
      const { invitation } = await staffApi.resendInvitation(patient.id);
      if (invitation.sent) {
        const expiry = invitation.expiresAt
          ? new Date(invitation.expiresAt).toLocaleString("en-US", {
              month: "short",
              day: "numeric",
              year: "numeric",
              hour: "numeric",
              minute: "2-digit",
            })
          : null;
        setResendNotice({
          tone: "success",
          message: expiry
            ? `Activation email sent. The invitation expires ${expiry}.`
            : "Activation email sent.",
        });
      } else if (invitation.reason === "mail_not_configured") {
        setResendNotice({
          tone: "error",
          message: "No activation email was sent — mail is not configured on this server.",
        });
      } else if (invitation.reason === "delivery_failed") {
        setResendNotice({
          tone: "error",
          message: "The activation email could not be delivered. Try again shortly.",
        });
      } else {
        setResendNotice({
          tone: "error",
          message: "No activation email was sent. Try again shortly.",
        });
      }
      await patientState.reload();
    } catch (err) {
      const message =
        err instanceof ApiError && err.code === "invitation_not_applicable"
          ? "This patient account is already activated or no longer requires an invitation."
          : err instanceof ApiError
            ? err.message
            : "The invitation could not be sent.";
      setResendNotice({ tone: "error", message });
    } finally {
      setResendBusy(false);
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1440px]">
      <button
        type="button"
        onClick={back}
        className="mb-3 inline-flex items-center gap-1 text-[11.5px] font-medium text-[#5B6B7C] hover:text-[#0A9189] dark:text-foreground-secondary dark:hover:text-[#C9E8B8]"
      >
        <ArrowLeft size={14} aria-hidden />
        Back to Patients
      </button>

      <section className={cn(CARD, "p-4")}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <PatientAvatar name={patient.name} tone={patient.avatarTone} size={52} />
            <div>
              <h1 className="text-[17px] font-bold text-[#0F2D4A] dark:text-foreground sm:text-[19px]">
                {patient.name}
              </h1>
              <p className="text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                Patient ID: {patient.patientId} · {calculateAge(patient.dateOfBirth) ?? "—"} years ·{" "}
                {patient.gender || "Not recorded"}
              </p>
              <div className="mt-1.5">
                <PatientStatusBadge status={patient.status} />
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {patient.accountStatus === "pending_activation" ? (
              <SecondaryBtn onClick={() => void resendInvitation()} disabled={resendBusy}>
                <MailPlus size={13} aria-hidden />
                {resendBusy ? "Sending…" : "Resend Invitation"}
              </SecondaryBtn>
            ) : null}
            <SecondaryBtn onClick={() => setEditOpen(true)}>
              <Pencil size={13} aria-hidden />
              Edit Information
            </SecondaryBtn>
            <PrimaryBtn
              onClick={onBookAppointment ? () => onBookAppointment() : () => router.push(`/receptionist/appointments?patient=${patient.id}`)}
            >
              <CalendarPlus size={14} aria-hidden />
              Book Appointment
            </PrimaryBtn>
          </div>
        </div>
      </section>

      {resendNotice ? (
        <div
          role="status"
          className={cn(
            "mt-2 flex items-start gap-2 rounded-xl border px-3 py-2 text-[11.5px]",
            resendNotice.tone === "success"
              ? "border-[#CDE9E2] bg-[#F2FCF9] text-[#0F5B50] dark:border-primary/30 dark:bg-primary/10 dark:text-foreground-secondary"
              : "border-[#F3C6CB] bg-[#FFF5F6] text-[#A11D27] dark:border-[#7F2A35] dark:bg-[#3A1D22] dark:text-[#FFD5DA]",
          )}
        >
          {resendNotice.tone === "success" ? (
            <CheckCircle2 size={14} className="mt-[1px] shrink-0" aria-hidden />
          ) : (
            <AlertCircle size={14} className="mt-[1px] shrink-0" aria-hidden />
          )}
          <span>{resendNotice.message}</span>
        </div>
      ) : null}

      <div className="mt-3">
        <div className="inline-flex rounded-full border border-[#E3EEEC] bg-[#F4FAF8] p-0.5 dark:border-border dark:bg-surface-muted">
          {[
            { id: "info", label: "Patient Information" },
            { id: "appointments", label: "Appointment History" },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as typeof tab)}
              aria-pressed={tab === item.id}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-[11.5px] font-medium transition",
                tab === item.id
                  ? "bg-surface text-[#0A9189] shadow-sm dark:bg-[#42635C] dark:text-white"
                  : "text-[#5B6B7C] hover:text-[#0F2D4A] dark:text-foreground-secondary dark:hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="mt-3">
          {tab === "info" ? (
            <AdministrativeInformation patient={patient} />
          ) : (
            <AppointmentHistory
              appointments={appointmentsState.data ?? []}
              loading={appointmentsState.status === "loading"}
              error={appointmentsState.error}
              filter={historyTab}
              onFilter={setHistoryTab}
              onReload={() => void appointmentsState.reload()}
            />
          )}
        </div>
      </div>

      <EditPatientDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        patient={patient}
        onSave={handleSave}
      />
    </div>
  );
}

function AdministrativeInformation({ patient }: { patient: ReceptionistPatient }) {
  const age = calculateAge(patient.dateOfBirth);
  const fields: { icon: React.ReactNode; label: string; value: string }[] = [
    { icon: <UserRound size={14} aria-hidden />, label: "Full Name", value: patient.name },
    {
      icon: <CalendarDays size={14} aria-hidden />,
      label: "Date of Birth",
      value: patient.dateOfBirth
        ? `${formatDateLong(patient.dateOfBirth)}${age !== null ? ` (${age} years)` : ""}`
        : "Not recorded",
    },
    { icon: <UserRound size={14} aria-hidden />, label: "Gender", value: patient.gender || "Not recorded" },
    { icon: <Phone size={14} aria-hidden />, label: "Phone", value: patient.phone || "Not recorded" },
    { icon: <Mail size={14} aria-hidden />, label: "Email", value: patient.email },
    { icon: <MapPin size={14} aria-hidden />, label: "Address", value: patient.address || "Not provided" },
  ];

  return (
    <section className={cn(CARD, "p-4")}>
      <h2 className="mb-3 text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">
        Administrative Information
      </h2>
      <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
        {fields.map((field) => (
          <div key={field.label} className="flex items-start gap-2.5">
            <span className="mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#F0FBF8] text-[#0A9189] dark:bg-surface-muted dark:text-[#9FE3B8]">
              {field.icon}
            </span>
            <div className="min-w-0">
              <p className="text-[10px] font-medium uppercase tracking-wide text-[#8A99A8] dark:text-foreground-muted">
                {field.label}
              </p>
              <p className="mt-0.5 truncate text-[12.5px] font-medium text-[#0F2D4A] dark:text-foreground">
                {field.value || "—"}
              </p>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function AppointmentHistory({
  appointments,
  loading,
  error,
  filter,
  onFilter,
  onReload,
}: {
  appointments: ReceptionistAppointment[];
  loading: boolean;
  error: string | null;
  filter: "all" | "upcoming" | "completed" | "cancelled";
  onFilter: (value: "all" | "upcoming" | "completed" | "cancelled") => void;
  onReload: () => void;
}) {
  const router = useRouter();

  return (
    <section className={cn(CARD, "p-4")}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">Appointment History</h2>
        <div className="inline-flex rounded-full border border-[#E3EEEC] bg-[#F4FAF8] p-0.5 dark:border-border dark:bg-surface-muted">
          {[
            { id: "all", label: "All Appointments" },
            { id: "upcoming", label: "Upcoming" },
            { id: "completed", label: "Completed" },
            { id: "cancelled", label: "Cancelled" },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onFilter(item.id as typeof filter)}
              aria-pressed={filter === item.id}
              className={cn(
                "rounded-full px-2.5 py-1 text-[10.5px] font-medium transition",
                filter === item.id
                  ? "bg-surface text-[#0A9189] shadow-sm dark:bg-[#42635C] dark:text-white"
                  : "text-[#5B6B7C] hover:text-[#0F2D4A] dark:text-foreground-secondary dark:hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <div className="py-8 text-center">
          <p className="text-[12.5px] text-[#9B2C3A] dark:text-[#FFC9D1]">{error}</p>
          <button
            type="button"
            onClick={onReload}
            className="mt-2 h-8 rounded-lg border border-[#E5A7B0] px-3 text-[11.5px] font-semibold text-[#9B2C3A] dark:border-[#E5484D]/50 dark:text-[#FFC9D1]"
          >
            Retry
          </button>
        </div>
      ) : loading ? (
        <p className="py-8 text-center text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
          Loading appointment history…
        </p>
      ) : appointments.length === 0 ? (
        <div className="py-8 text-center">
          <p className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">No appointments recorded</p>
          <p className="mt-1 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
            Appointments associated with this patient will appear here.
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] border-collapse text-left">
            <thead>
              <tr className="text-[10px] uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted">
                <th className="whitespace-nowrap rounded-tl-2xl bg-[#F0FBF8] px-4 py-3 font-semibold dark:bg-surface-muted">Date &amp; Time</th>
                <th className="whitespace-nowrap bg-[#F0FBF8] px-4 py-3 font-semibold dark:bg-surface-muted">Doctor</th>
                <th className="whitespace-nowrap bg-[#F0FBF8] px-4 py-3 font-semibold dark:bg-surface-muted">Visit Type</th>
                <th className="whitespace-nowrap bg-[#F0FBF8] px-4 py-3 font-semibold dark:bg-surface-muted">Status</th>
                <th className="whitespace-nowrap rounded-tr-2xl bg-[#F0FBF8] px-4 py-3 font-semibold dark:bg-surface-muted">Actions</th>
              </tr>
            </thead>
            <tbody>
              {appointments.map((appointment) => (
                <tr
                  key={appointment.id}
                  className="border-b border-[#F1F6F5] text-[11.5px] last:border-0 hover:bg-[#FAFEFD] dark:border-border dark:hover:bg-surface-hover"
                >
                  <td className="whitespace-nowrap px-4 py-3 text-[#0F2D4A] dark:text-foreground">
                    {formatDate(appointment.date)} · {formatTime(appointment.start)}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">
                    {appointment.doctorName}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">
                    {appointment.visitType}
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill status={appointment.status} />
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => router.push(`/receptionist/appointments/${appointment.id}`)}
                      className="text-[11px] font-medium text-[#0A9189] hover:underline dark:text-[#9FE3B8]"
                    >
                      View Details
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
