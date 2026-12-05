"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, CalendarDays, Check, ChevronRight, Clock, Mail, Phone, Stethoscope, User } from "lucide-react";
import { cn } from "@/lib/cn";
import {
  NOTES,
  TIME_SLOTS,
  TIMELINE,
  UNAVAILABLE_SLOTS,
  appointmentOf,
  doctorOf,
  formatDate,
  formatTime,
  iso,
  patientOf,
  type PreviewAppointment,
} from "@/lib/receptionist/appointments-preview-data";
import { MiniCalendar } from "./BookingWizard";
import { CARD, GhostBtn, Initials, Modal, PrimaryBtn, StatusPill, TONE } from "./ui";

const canConfirm = (a: PreviewAppointment) => a.status === "Requested";
const canCheckIn = (a: PreviewAppointment) => a.status === "Scheduled";
const canReschedule = (a: PreviewAppointment) => ["Scheduled", "Requested", "Rescheduled"].includes(a.status);
const canNoShow = (a: PreviewAppointment) => a.status === "Scheduled";

export function AppointmentDetailsView({ id, onBack }: { id: string; onBack: () => void }) {
  const appt = appointmentOf(id) ?? appointmentOf("a1")!;
  const patient = patientOf(appt.patientId)!;
  const doctor = doctorOf(appt.doctorId)!;

  const [status, setStatus] = useState(appt.status);
  const [notes, setNotes] = useState(NOTES);
  const [dialog, setDialog] = useState<null | "confirm" | "checkin" | "reschedule" | "noshow" | "note">(null);
  const [flash, setFlash] = useState<string | null>(null);

  const done = (message: string, next?: typeof status) => {
    setDialog(null);
    if (next) setStatus(next);
    setFlash(message);
    window.setTimeout(() => setFlash(null), 2600);
  };

  return (
    <div className="mx-auto w-full max-w-[1240px]">
      <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-[11.5px] text-[#8A99A8] dark:text-foreground-muted">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 hover:text-[#0A9189] dark:hover:text-[#C9E8B8]">
          <ArrowLeft size={13} aria-hidden />
          Appointments
        </button>
        <ChevronRight size={12} aria-hidden />
        <span className="text-[#0F2D4A] dark:text-foreground">Appointment Details</span>
      </nav>

      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-[19px] font-bold text-[#0F2D4A] dark:text-foreground sm:text-[21px]">Appointment Details</h1>
          <StatusPill status={status} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canConfirm({ ...appt, status }) && <PrimaryBtn onClick={() => setDialog("confirm")}>Confirm Appointment</PrimaryBtn>}
          {canCheckIn({ ...appt, status }) && <PrimaryBtn onClick={() => setDialog("checkin")}>Check In</PrimaryBtn>}
          {canReschedule({ ...appt, status }) && <GhostBtn onClick={() => setDialog("reschedule")}>Reschedule</GhostBtn>}
          {canNoShow({ ...appt, status }) && <GhostBtn tone="danger" onClick={() => setDialog("noshow")}>Mark as No-show</GhostBtn>}
        </div>
      </header>

      {flash && (
        <p role="status" className="mb-3 rounded-xl bg-[#E7FBF8] px-3 py-2 text-[11.5px] font-medium text-[#047857] dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8]">
          {flash}
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_1fr]">
        <section className={cn(CARD, "p-4")}>
          <h2 className="mb-2.5 text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">Patient Information</h2>
          <div className="flex items-center gap-2.5">
            <Initials name={patient.name} size={40} />
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">{patient.name}</p>
              <p className="text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                {patient.age} years · {patient.gender}
              </p>
            </div>
          </div>
          <dl className="mt-3 space-y-1.5 text-[11.5px]">
            <div className="flex items-center gap-2">
              <Phone size={13} className="text-[#0A9189] dark:text-[#C9E8B8]" aria-hidden />
              <dt className="sr-only">Phone</dt>
              <dd className="text-[#0F2D4A] dark:text-foreground">{patient.phone}</dd>
            </div>
            <div className="flex items-center gap-2">
              <Mail size={13} className="text-[#0A9189] dark:text-[#C9E8B8]" aria-hidden />
              <dt className="sr-only">Email</dt>
              <dd className="truncate text-[#0F2D4A] dark:text-foreground">{patient.email}</dd>
            </div>
          </dl>
          <p className="mt-3 text-[10px] text-[#8A99A8] dark:text-foreground-muted">
            Administrative details only — clinical records are not available to the front desk.
          </p>
        </section>

        <section className={cn(CARD, "p-4")}>
          <h2 className="mb-2.5 text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">Appointment Information</h2>
          <dl className="space-y-2 text-[11.5px]">
            {[
              [Stethoscope, "Doctor", doctor.name],
              [User, "Specialty", doctor.specialty],
              [CalendarDays, "Visit type", appt.visitType],
              [CalendarDays, "Date", formatDate(appt.date)],
              [Clock, "Time", `${formatTime(appt.start)} – ${formatTime(appt.end)}`],
              [User, "Room", appt.room ?? "—"],
            ].map(([Icon, k, v]) => {
              const I = Icon as typeof User;
              return (
                <div key={k as string} className="flex items-center gap-2">
                  <I size={13} className="text-[#0A9189] dark:text-[#C9E8B8]" aria-hidden />
                  <dt className="w-[86px] shrink-0 text-[#5B6B7C] dark:text-foreground-secondary">{k as string}</dt>
                  <dd className="truncate font-medium text-[#0F2D4A] dark:text-foreground">{v as string}</dd>
                </div>
              );
            })}
          </dl>
        </section>

        <section className={cn(CARD, "p-4")}>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">Notes</h2>
            <button type="button" onClick={() => setDialog("note")} className="text-[11px] font-medium text-[#0A9189] hover:underline dark:text-[#C9E8B8]">
              + Add Note
            </button>
          </div>
          {notes.length === 0 ? (
            <p className="py-4 text-center text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">No notes yet.</p>
          ) : (
            <ul className="space-y-2">
              {notes.map((n) => (
                <li key={n.id} className="rounded-xl border border-[#EDF4F2] px-2.5 py-2 dark:border-border">
                  <p className="text-[11.5px] leading-snug text-[#0F2D4A] dark:text-foreground">{n.body}</p>
                  <p className="mt-1 text-[10px] text-[#8A99A8] dark:text-foreground-muted">{n.author} · {n.at}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={cn(CARD, "p-4")}>
          <h2 className="mb-2.5 text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">Timeline</h2>
          <ol className="relative space-y-2.5 pl-1">
            <span aria-hidden className="absolute bottom-2 left-[11px] top-2 w-px bg-[#E8F1EF] dark:bg-border" />
            {TIMELINE.map((e) => {
              const tone = TONE[e.tone] ?? TONE.neutral;
              return (
                <li key={e.id} className="relative flex gap-2.5">
                  <span className={cn("z-10 grid h-6 w-6 shrink-0 place-items-center rounded-full", tone.bg, tone.fg)}>
                    <Check size={12} aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[11.5px] text-[#0F2D4A] dark:text-foreground">{e.label}</span>
                    <span className="block text-[10px] text-[#8A99A8] dark:text-foreground-muted">
                      {e.at}{e.actor ? ` · ${e.actor}` : ""}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      </div>

      <Modal open={dialog === "confirm"} onClose={() => setDialog(null)} title="Confirm Appointment" width={460}
        footer={<><GhostBtn onClick={() => setDialog(null)}>Cancel</GhostBtn><PrimaryBtn onClick={() => done("Appointment confirmed (preview).", "Scheduled")}>Confirm Appointment</PrimaryBtn></>}>
        <Summary appt={appt} patientName={patient.name} doctorName={doctor.name} />
        <p className="mt-2 text-[10.5px] text-[#8A99A8] dark:text-foreground-muted">Availability is re-checked by the backend when confirmation is wired up.</p>
      </Modal>

      <Modal open={dialog === "checkin"} onClose={() => setDialog(null)} title="Confirm Patient Arrival" width={460}
        footer={<><GhostBtn onClick={() => setDialog(null)}>Cancel</GhostBtn><PrimaryBtn onClick={() => done("Patient checked in (preview).", "Checked In")}>Confirm Check In</PrimaryBtn></>}>
        <Summary appt={appt} patientName={patient.name} doctorName={doctor.name} />
        <p className="mt-2 text-[10.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
          This is a preview interaction. The Waiting Queue view is not available in this
          build, so the patient is not added to a live queue.
        </p>
      </Modal>

      <RescheduleDialog
        open={dialog === "reschedule"}
        onClose={() => setDialog(null)}
        appt={appt}
        patientName={patient.name}
        doctorName={doctor.name}
        onConfirm={() => done("Appointment rescheduled (preview).", "Rescheduled")}
      />

      <Modal open={dialog === "noshow"} onClose={() => setDialog(null)} title="Mark as No-show" width={440}
        footer={<><GhostBtn onClick={() => setDialog(null)}>Cancel</GhostBtn><GhostBtn tone="danger" onClick={() => done("Marked as no-show (preview).", "No-show")}>Confirm No-show</GhostBtn></>}>
        <p className="text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
          {patient.name} will be recorded as not attending the {formatTime(appt.start)} appointment with {doctor.name}.
          This is an operational record, not a clinical note.
        </p>
      </Modal>

      <AddNoteDialog
        open={dialog === "note"}
        onClose={() => setDialog(null)}
        onSave={(body) => {
          setNotes((list) => [{ id: `n${Date.now()}`, body, author: "You", at: "Just now" }, ...list]);
          setDialog(null);
          setFlash("Note added to this preview session only.");
          window.setTimeout(() => setFlash(null), 2600);
        }}
      />
    </div>
  );
}

function Summary({ appt, patientName, doctorName }: { appt: PreviewAppointment; patientName: string; doctorName: string }) {
  return (
    <dl className="divide-y divide-[#EDF4F2] rounded-xl border border-[#EDF4F2] px-3 dark:divide-border dark:border-border">
      {[
        ["Patient", patientName],
        ["Doctor", doctorName],
        ["Date", formatDate(appt.date)],
        ["Time", `${formatTime(appt.start)} – ${formatTime(appt.end)}`],
        ["Visit type", appt.visitType],
      ].map(([k, v]) => (
        <div key={k} className="flex justify-between gap-4 py-2 text-[11.5px]">
          <dt className="text-[#5B6B7C] dark:text-foreground-secondary">{k}</dt>
          <dd className="text-right font-medium text-[#0F2D4A] dark:text-foreground">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function RescheduleDialog({ open, onClose, appt, patientName, doctorName, onConfirm }: {
  open: boolean; onClose: () => void; appt: PreviewAppointment; patientName: string; doctorName: string; onConfirm: () => void;
}) {
  const [date, setDate] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);

  return (
    <Modal open={open} onClose={onClose} title="Reschedule Appointment" subtitle="Current appointment → new date and time" width={560}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn disabled={!date || !time} onClick={onConfirm}>Confirm Reschedule</PrimaryBtn></>}>
      <div className="mb-3 rounded-xl border border-[#EDF4F2] px-3 py-2 text-[11.5px] dark:border-border">
        <p className="font-medium text-[#0F2D4A] dark:text-foreground">{patientName} · {doctorName}</p>
        <p className="text-[#5B6B7C] dark:text-foreground-secondary">
          Currently {formatDate(appt.date)} at {formatTime(appt.start)}
        </p>
      </div>

      <MiniCalendar value={date} onChange={(d) => { setDate(d); setTime(null); }} disabledBefore={iso(new Date())} />

      <div className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-4">
        {TIME_SLOTS.map((slot) => {
          const off = UNAVAILABLE_SLOTS.includes(slot);
          return (
            <button key={slot} type="button" disabled={off} onClick={() => setTime(slot)} aria-pressed={time === slot}
              className={cn("rounded-lg border px-2 py-1.5 text-[11px] font-medium transition",
                time === slot ? "border-[#0A9189] bg-[#0A9189] text-white dark:border-primary dark:bg-primary dark:text-primary-foreground"
                  : "border-[#E3EEEC] text-[#0F2D4A] hover:bg-[#F5FDFB] dark:hover:bg-surface-hover dark:border-border dark:text-foreground",
                off && "cursor-not-allowed border-dashed opacity-40")}>
              {slot}
            </button>
          );
        })}
      </div>

      {date && time && (
        <p className="mt-2 rounded-lg bg-[#F0FBF8] px-2.5 py-2 text-[11px] text-[#047857] dark:bg-primary/15 dark:text-[#9FE3B8]">
          New time: {formatDate(date)} at {time}
        </p>
      )}
    </Modal>
  );
}

function AddNoteDialog({ open, onClose, onSave }: { open: boolean; onClose: () => void; onSave: (body: string) => void }) {
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);

  return (
    <Modal open={open} onClose={onClose} title="Add Administrative Note" width={460}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn>
        <PrimaryBtn onClick={() => (body.trim().length < 3 ? setError("Write at least a few words.") : onSave(body.trim()))}>Save Note</PrimaryBtn></>}>
      <label htmlFor="note-body" className="mb-1 block text-[11px] font-medium text-[#0F2D4A] dark:text-foreground">
        Note
      </label>
      <textarea id="note-body" rows={4} value={body} onChange={(e) => { setBody(e.target.value); setError(null); }}
        placeholder="Operational note for the front desk"
        className="w-full resize-none rounded-xl border border-[#E8EFEF] bg-[#F7FAFA] px-3 py-2 text-[12px] outline-none focus:border-primary/40 focus:bg-surface dark:border-input-border dark:bg-input-background dark:text-foreground" />
      {error && <p className="mt-1 text-[10.5px] text-[#C0353B] dark:text-[#FFC9D1]">{error}</p>}
      <p className="mt-2 text-[10px] text-[#8A99A8] dark:text-foreground-muted">Administrative only. Clinical notes are not editable from the front desk.</p>
    </Modal>
  );
}
