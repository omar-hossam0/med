"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, CalendarDays, Mail, MapPin, Phone, UserRound, Pencil, CalendarPlus } from "lucide-react";
import { cn } from "@/lib/cn";
import { AppointmentStatus, doctorOf, type PreviewAppointment } from "@/lib/receptionist/appointments-preview-data";
import {
  calculateAge,
  formatDate,
  formatDateLong,
  patientAppointments,
  patientById,
  type ReceptionistPatient,
} from "@/lib/receptionist/patients-preview-data";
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
  const [patient, setPatient] = useState<ReceptionistPatient | undefined>(() => patientById(id));
  const [tab, setTab] = useState<"info" | "appointments">(initialTab);
  const [editOpen, setEditOpen] = useState(false);

  if (!patient) {
    return (
      <div className="mx-auto w-full max-w-[1440px]">
        <button
          type="button"
          onClick={() => router.push("/receptionist/patients")}
          className="mb-3 inline-flex items-center gap-1 text-[11.5px] font-medium text-[#5B6B7C] hover:text-[#0A9189] dark:text-foreground-secondary dark:hover:text-[#C9E8B8]"
        >
          <ArrowLeft size={14} aria-hidden />
          Back to Patients
        </button>
        <section className={cn(CARD, "p-8 text-center")}>
          <p className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">Patient not found</p>
          <p className="mt-1 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
            The requested patient record does not exist or is no longer available.
          </p>
        </section>
      </div>
    );
  }

  const appointments = patientAppointments(patient.id);

  const handleSave = (updated: ReceptionistPatient) => {
    setPatient(updated);
  };

  return (
    <div className="mx-auto w-full max-w-[1440px]">
      <button
        type="button"
        onClick={() => router.push("/receptionist/patients")}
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
              <h1 className="text-[17px] font-bold text-[#0F2D4A] dark:text-foreground sm:text-[19px]">{patient.name}</h1>
              <p className="text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                Patient ID: {patient.patientId} · {calculateAge(patient.dateOfBirth)} years · {patient.gender}
              </p>
              <div className="mt-1.5">
                <PatientStatusBadge status={patient.status} />
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SecondaryBtn onClick={() => setEditOpen(true)}>
              <Pencil size={13} aria-hidden />
              Edit Information
            </SecondaryBtn>
            <PrimaryBtn onClick={onBookAppointment ? () => onBookAppointment() : () => router.push(`/receptionist/appointments?patient=${patient.id}`)}>
              <CalendarPlus size={14} aria-hidden />
              Book Appointment
            </PrimaryBtn>
          </div>
        </div>
      </section>

      <div className="mt-3">
        <div className="inline-flex rounded-full border border-[#E3EEEC] bg-[#F4FAF8] p-0.5 dark:border-border dark:bg-surface-muted">
          {[
            { id: "info", label: "Patient Information" },
            { id: "appointments", label: "Appointment History" },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as typeof tab)}
              aria-pressed={tab === t.id}
              className={cn(
                "rounded-full px-3.5 py-1.5 text-[11.5px] font-medium transition",
                tab === t.id
                  ? "bg-surface text-[#0A9189] shadow-sm dark:bg-[#42635C] dark:text-white"
                  : "text-[#5B6B7C] hover:text-[#0F2D4A] dark:text-foreground-secondary dark:hover:text-foreground",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="mt-3">
          {tab === "info" ? (
            <AdministrativeInformation patient={patient} />
          ) : (
            <AppointmentHistory patient={patient} appointments={appointments} />
          )}
        </div>
      </div>

      <EditPatientDialog open={editOpen} onClose={() => setEditOpen(false)} patient={patient} onSave={handleSave} />
    </div>
  );
}

function AdministrativeInformation({ patient }: { patient: ReceptionistPatient }) {
  const fields: { icon: React.ReactNode; label: string; value: string }[] = [
    { icon: <UserRound size={14} aria-hidden />, label: "Full Name", value: patient.name },
    {
      icon: <CalendarDays size={14} aria-hidden />,
      label: "Date of Birth",
      value: `${formatDateLong(patient.dateOfBirth)} (${calculateAge(patient.dateOfBirth)} years)`,
    },
    { icon: <UserRound size={14} aria-hidden />, label: "Gender", value: patient.gender },
    { icon: <Phone size={14} aria-hidden />, label: "Phone", value: patient.phone },
    { icon: <Mail size={14} aria-hidden />, label: "Email", value: patient.email },
    { icon: <MapPin size={14} aria-hidden />, label: "Address", value: patient.address || "Not provided" },
  ];

  return (
    <section className={cn(CARD, "p-4")}>
      <h2 className="mb-3 text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">Administrative Information</h2>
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
  patient,
  appointments,
}: {
  patient: ReceptionistPatient;
  appointments: PreviewAppointment[];
}) {
  const router = useRouter();
  const [filter, setFilter] = useState<"all" | "upcoming" | "completed" | "cancelled">("all");

  const filtered = appointments.filter((a) => {
    if (filter === "upcoming") return ["Scheduled", "Requested", "Checked In", "Waiting", "In Consultation", "Rescheduled"].includes(a.status);
    if (filter === "completed") return a.status === "Completed";
    if (filter === "cancelled") return ["Cancelled", "No-show"].includes(a.status);
    return true;
  });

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
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id as typeof filter)}
              aria-pressed={filter === f.id}
              className={cn(
                "rounded-full px-2.5 py-1 text-[10.5px] font-medium transition",
                filter === f.id
                  ? "bg-surface text-[#0A9189] shadow-sm dark:bg-[#42635C] dark:text-white"
                  : "text-[#5B6B7C] hover:text-[#0F2D4A] dark:text-foreground-secondary dark:hover:text-foreground",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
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
              {filtered.map((a) => (
                <tr
                  key={a.id}
                  className="border-b border-[#F1F6F5] text-[11.5px] last:border-0 hover:bg-[#FAFEFD] dark:border-border dark:hover:bg-surface-hover"
                >
                  <td className="whitespace-nowrap px-4 py-3 text-[#0F2D4A] dark:text-foreground">
                    {formatDate(a.date)} · {a.start}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">
                    {doctorOf(a.doctorId)?.name ?? "Unassigned"}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-[#5B6B7C] dark:text-foreground-secondary">{a.visitType}</td>
                  <td className="px-4 py-3">
                    <StatusPill status={a.status as AppointmentStatus} />
                  </td>
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => router.push(`/receptionist/appointments/${a.id}`)}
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
