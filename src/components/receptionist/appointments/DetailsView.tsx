"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarDays, Check, ChevronRight, Clock, Mail, Phone, Stethoscope, User } from "lucide-react";
import { cn } from "@/lib/cn";
import { ApiError, CANCELLATION_REASONS, staffApi, type ApiSlot } from "@/lib/api/staff";
import { useAppointment, usePatient, useSlots } from "@/lib/receptionist/hooks";
import {
  appointmentDateLabel,
  formatDate,
  formatRelative,
  formatTime,
  iso,
  type ReceptionistAppointment,
} from "@/lib/receptionist/types";
import { SelectField } from "@/components/ui/SelectField";
import { MiniCalendar } from "./BookingWizard";
import { CARD, GhostBtn, Initials, Modal, PrimaryBtn, StatusPill, TONE } from "./ui";

const canConfirm = (a: ReceptionistAppointment) => Boolean(a.start) && (a.rawStatus === "requested" || a.rawStatus === "pending_confirmation");
const canCheckIn = (a: ReceptionistAppointment) => a.rawStatus === "confirmed";
const canReschedule = (a: ReceptionistAppointment) =>
  ["requested", "pending_confirmation", "confirmed", "checked_in"].includes(a.rawStatus);
const canNoShow = (a: ReceptionistAppointment) => ["confirmed", "checked_in", "waiting"].includes(a.rawStatus);
const canCancel = (a: ReceptionistAppointment) =>
  ["requested", "pending_confirmation", "confirmed"].includes(a.rawStatus);

function appointmentTimeLabel(appointment: ReceptionistAppointment): string {
  const start = formatTime(appointment.start);
  const end = formatTime(appointment.end);
  if (!start) return "No time selected";
  return end ? `${start} – ${end}` : start;
}

export function AppointmentDetailsView({ id, onBack }: { id: string; onBack: () => void }) {
  const detail = useAppointment(id);
  const appointment = detail.data?.appointment;
  const patientState = usePatient(appointment?.patientId ?? "");

  const [dialog, setDialog] = useState<null | "confirm" | "checkin" | "reschedule" | "noshow" | "cancel" | "note">(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [room, setRoom] = useState("");
  const [cancelReason, setCancelReason] = useState("");
  const [cancelNotes, setCancelNotes] = useState("");

  const patient = patientState.data;
  const timeline = detail.data?.timeline ?? [];
  const notes = detail.data?.notes ?? [];

  const showFlash = (message: string) => {
    setFlash(message);
    window.setTimeout(() => setFlash(null), 2800);
  };

  /** Every mutation is followed by a reload so the screen reflects the server. */
  const mutate = async (label: string, action: () => Promise<unknown>) => {
    setBusy(true);
    setFailure(null);
    try {
      await action();
      await detail.reload();
      setDialog(null);
      showFlash(label);
      window.dispatchEvent(new Event("medora:appointments-changed"));
    } catch (err) {
      const conflict = err instanceof ApiError && err.code === "version_conflict";
      await detail.reload();
      setFailure(
        conflict
          ? "This appointment was changed by someone else. Review the latest state and try again."
          : err instanceof ApiError
            ? err.message
            : "The change could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  };

  if (detail.status === "error" && !appointment) {
    return (
      <div className="mx-auto w-full max-w-[1240px]">
        <button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
          <ArrowLeft size={13} aria-hidden /> Appointments
        </button>
        <div role="alert" className={cn(CARD, "p-8 text-center text-[12.5px] text-[#9B2C3A] dark:text-[#FFC9D1]")}>
          {detail.error ?? "The appointment could not be loaded."}
          <button type="button" onClick={() => void detail.reload()} className="ml-3 rounded-full border border-border px-3 py-1 text-foreground">Retry</button>
        </div>
      </div>
    );
  }

  if (detail.status === "loading" || !appointment) {
    return (
      <div className="mx-auto w-full max-w-[1240px]">
        <button type="button" onClick={onBack} className="mb-2 inline-flex items-center gap-1 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
          <ArrowLeft size={13} aria-hidden /> Appointments
        </button>
        <div className={cn(CARD, "p-8 text-center text-[12px] text-[#5B6B7C] dark:text-foreground-secondary")}>
          Loading appointment…
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-[1240px]">
      <nav aria-label="Breadcrumb" className="mb-2 flex items-center gap-1.5 text-[11.5px] text-[#8A99A8] dark:text-foreground-muted">
        <button type="button" onClick={onBack} className="inline-flex items-center gap-1 hover:text-[#0A9189] dark:hover:text-[#C9E8B8]">
          <ArrowLeft size={13} aria-hidden />
          Appointments
        </button>
        <ChevronRight size={12} aria-hidden />
        <span className="text-[#0F2D4A] dark:text-foreground">{appointment.reference}</span>
      </nav>

      <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h1 className="text-[19px] font-bold text-[#0F2D4A] dark:text-foreground sm:text-[21px]">Appointment Details</h1>
          <StatusPill status={appointment.status} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canConfirm(appointment) && (
            <PrimaryBtn onClick={() => { setFailure(null); setDialog("confirm"); }}>Confirm Appointment</PrimaryBtn>
          )}
          {appointment.rawStatus === "requested" && !appointment.start && (
            <Link href={`/receptionist/appointments?tab=ai-scheduling&appointment=${appointment.id}`} className="rounded-full border border-border px-4 py-2 text-xs font-semibold">View AI Proposal</Link>
          )}
          {canCheckIn(appointment) && (
            <PrimaryBtn onClick={() => { setFailure(null); setRoom(appointment.room ?? ""); setDialog("checkin"); }}>Check In</PrimaryBtn>
          )}
          {appointment.rawStatus === "checked_in" && (
            <PrimaryBtn disabled={busy} onClick={() => void mutate("Patient moved to the waiting area.", () => staffApi.wait(appointment.id, appointment.version))}>
              Move to Waiting
            </PrimaryBtn>
          )}
          {appointment.rawStatus === "waiting" && <span className="text-xs font-medium text-foreground-secondary">Awaiting doctor{appointment.waitMinutes !== null ? ` · ${appointment.waitMinutes} min` : ""}</span>}
          {appointment.rawStatus === "in_progress" && <span className="text-xs font-medium text-foreground-secondary">Consultation in progress</span>}
          {canReschedule(appointment) && (
            <GhostBtn onClick={() => { setFailure(null); setDialog("reschedule"); }}>{appointment.rawStatus === "requested" && !appointment.start ? "Schedule manually" : "Reschedule"}</GhostBtn>
          )}
          {canCancel(appointment) && (
            <GhostBtn
              tone="danger"
              onClick={() => {
                setFailure(null);
                setCancelReason("");
                setCancelNotes("");
                setDialog("cancel");
              }}
            >
              Cancel Appointment
            </GhostBtn>
          )}
          {canNoShow(appointment) && (
            <GhostBtn tone="danger" onClick={() => { setFailure(null); setDialog("noshow"); }}>Mark as No-show</GhostBtn>
          )}
        </div>
      </header>
      {detail.status === "error" && <p role="alert" className="mb-3 text-sm text-foreground">Refresh failed. Showing last saved appointment. <button type="button" onClick={() => void detail.reload()} className="underline">Retry</button></p>}

      {flash && (
        <p role="status" className="mb-3 rounded-xl bg-[#E7FBF8] px-3 py-2 text-[11.5px] font-medium text-[#047857] dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8]">
          {flash}
        </p>
      )}
      {failure && dialog === null && (
        <p role="alert" className="mb-3 rounded-xl border border-[#F3C9CF] bg-[#FDECEF] px-3 py-2 text-[11.5px] text-[#9B2C3A] dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]">
          {failure}
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_1fr]">
        <section className={cn(CARD, "p-4")}>
          <h2 className="mb-2.5 text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">Patient Information</h2>
          <div className="flex items-center gap-2.5">
            <Initials name={appointment.patientName} size={40} />
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">
                {appointment.patientName}
              </p>
              <p className="text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                {patient?.patientId ?? "—"}
              </p>
            </div>
          </div>
          <dl className="mt-3 space-y-1.5 text-[11.5px]">
            <div className="flex items-center gap-2">
              <Phone size={13} className="text-[#0A9189] dark:text-[#C9E8B8]" aria-hidden />
              <dt className="sr-only">Phone</dt>
              <dd className="text-[#0F2D4A] dark:text-foreground">{patient?.phone || "Not recorded"}</dd>
            </div>
            <div className="flex items-center gap-2">
              <Mail size={13} className="text-[#0A9189] dark:text-[#C9E8B8]" aria-hidden />
              <dt className="sr-only">Email</dt>
              <dd className="truncate text-[#0F2D4A] dark:text-foreground">{patient?.email ?? "—"}</dd>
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
              [Stethoscope, "Doctor", appointment.doctorName],
              [CalendarDays, "Visit type", appointment.visitType],
              [CalendarDays, "Date", appointmentDateLabel(appointment)],
              [Clock, "Time", appointmentTimeLabel(appointment)],
              [User, "Room", appointment.room ?? "—"],
              [User, "Status", appointment.status],
            ].map(([Icon, key, value]) => {
              const I = Icon as typeof User;
              return (
                <div key={key as string} className="flex items-center gap-2">
                  <I size={13} className="text-[#0A9189] dark:text-[#C9E8B8]" aria-hidden />
                  <dt className="w-[86px] shrink-0 text-[#5B6B7C] dark:text-foreground-secondary">{key as string}</dt>
                  <dd className="truncate font-medium text-[#0F2D4A] dark:text-foreground">{value as string}</dd>
                </div>
              );
            })}
          </dl>
        </section>

        <section className={cn(CARD, "p-4")}>
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">Notes</h2>
            <button type="button" onClick={() => { setFailure(null); setDialog("note"); }} className="text-[11px] font-medium text-[#0A9189] hover:underline dark:text-[#C9E8B8]">
              + Add Note
            </button>
          </div>
          {notes.length === 0 ? (
            <p className="py-4 text-center text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">No notes yet.</p>
          ) : (
            <ul className="space-y-2">
              {notes.map((note) => (
                <li key={note.id} className="rounded-xl border border-[#EDF4F2] px-2.5 py-2 dark:border-border">
                  <p className="text-[11.5px] leading-snug text-[#0F2D4A] dark:text-foreground">{note.body}</p>
                  <p className="mt-1 text-[10px] text-[#8A99A8] dark:text-foreground-muted">
                    {note.author} · {formatRelative(note.at)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={cn(CARD, "p-4")}>
          <h2 className="mb-2.5 text-[13px] font-semibold text-[#0F2D4A] dark:text-foreground">Timeline</h2>
          <ol className="relative space-y-2.5 pl-1">
            <span aria-hidden className="absolute bottom-2 left-[11px] top-2 w-px bg-[#E8F1EF] dark:bg-border" />
            {timeline.length === 0 ? (
              <li className="text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">No status changes recorded.</li>
            ) : (
              timeline.map((event) => {
                const tone = TONE[event.tone] ?? TONE.neutral;
                return (
                  <li key={event.id} className="relative flex gap-2.5">
                    <span className={cn("z-10 grid h-6 w-6 shrink-0 place-items-center rounded-full", tone.bg, tone.fg)}>
                      <Check size={12} aria-hidden />
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[11.5px] text-[#0F2D4A] dark:text-foreground">{event.label}</span>
                      <span className="block text-[10px] text-[#8A99A8] dark:text-foreground-muted">
                        {formatRelative(event.at)}{event.actor ? ` · ${event.actor}` : ""}
                      </span>
                    </span>
                  </li>
                );
              })
            )}
          </ol>
        </section>
      </div>

      <Modal
        open={dialog === "confirm"}
        onClose={() => setDialog(null)}
        title="Confirm Appointment"
        width={460}
        footer={<><GhostBtn onClick={() => setDialog(null)}>Cancel</GhostBtn><PrimaryBtn disabled={busy} onClick={() => void mutate("Appointment confirmed and patient notified.", () => staffApi.confirm(appointment.id, appointment.version))}>{busy ? "Confirming…" : "Confirm Appointment"}</PrimaryBtn></>}
      >
        <Summary appointment={appointment} patientName={appointment.patientName} />
        <p className="mt-2 text-[10.5px] text-[#8A99A8] dark:text-foreground-muted">
          The backend re-checks doctor availability before confirming.
        </p>
      </Modal>

      <Modal
        open={dialog === "checkin"}
        onClose={() => setDialog(null)}
        title="Confirm Patient Arrival"
        width={460}
        footer={<><GhostBtn onClick={() => setDialog(null)}>Cancel</GhostBtn><PrimaryBtn disabled={busy} onClick={() => void mutate("Patient checked in.", () => staffApi.checkIn(appointment.id, appointment.version, room.trim() || undefined))}>{busy ? "Saving…" : "Confirm Check In"}</PrimaryBtn></>}
      >
        <Summary appointment={appointment} patientName={appointment.patientName} />
        <label className="mt-3 block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted" htmlFor="checkin-room">
          Room <span className="font-normal normal-case tracking-normal text-[#8A99A8]">(optional)</span>
        </label>
        <input
          id="checkin-room"
          type="text"
          maxLength={40}
          value={room}
          onChange={(event) => setRoom(event.target.value)}
          placeholder="e.g. Room 2"
          className="mt-1 h-10 w-full rounded-xl border border-[#DCEBE6] bg-white px-3 text-[12px] text-[#0F2D4A] outline-none transition placeholder:text-[#9AA9B8] focus:border-[#0A9189] focus:ring-2 focus:ring-[#0A9189]/20 dark:border-input-border dark:bg-input-background dark:text-foreground"
        />
        <p className="mt-1 text-[10px] text-[#8A99A8] dark:text-foreground-muted">
          Leave blank to keep the existing room unchanged. Maximum 40 characters.
        </p>
        <p className="mt-2 text-[10.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
          The patient is added to today&rsquo;s live queue and can then be moved to the waiting area.
        </p>
      </Modal>

      <RescheduleDialog
        open={dialog === "reschedule"}
        onClose={() => setDialog(null)}
        appointment={appointment}
        patientName={appointment.patientName}
        busy={busy}
        failure={failure}
        onConfirm={async (slot) => {
          const manual = appointment.rawStatus === "requested" && !appointment.start;
          await mutate(manual ? "Appointment scheduled. Confirm the selected time." : "Appointment rescheduled.", () =>
            (manual ? staffApi.schedule : staffApi.reschedule)(appointment.id, {
              version: appointment.version,
              scheduled_start_at: slot.startsAt,
              scheduled_end_at: slot.endsAt,
            }),
          );
        }}
      />

      <Modal
        open={dialog === "noshow"}
        onClose={() => setDialog(null)}
        title="Mark as No-show"
        width={440}
        footer={<><GhostBtn onClick={() => setDialog(null)}>Cancel</GhostBtn><GhostBtn tone="danger" onClick={() => void mutate("Marked as a no-show.", () => staffApi.noShow(appointment.id, appointment.version))}>Confirm No-show</GhostBtn></>}
      >
        <p className="text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
          {appointment.patientName} will be recorded as not attending the {formatTime(appointment.start)} appointment.
          This is an operational record, not a clinical note.
        </p>
      </Modal>

      <Modal
        open={dialog === "cancel"}
        onClose={() => setDialog(null)}
        title="Cancel Appointment"
        width={480}
        footer={
          <>
            <GhostBtn onClick={() => setDialog(null)}>Keep Appointment</GhostBtn>
            <GhostBtn
              tone="danger"
              disabled={busy || !cancelReason}
              onClick={() =>
                void mutate("Appointment cancelled.", () =>
                  staffApi.cancel(appointment.id, {
                    version: appointment.version,
                    cancellation_reason: cancelReason,
                    notes: cancelNotes.trim() || undefined,
                  }),
                )
              }
            >
              {busy ? "Cancelling…" : "Cancel Appointment"}
            </GhostBtn>
          </>
        }
      >
        <Summary appointment={appointment} patientName={appointment.patientName} />
        <label className="mt-3 block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted" htmlFor="cancel-reason">
          Cancellation reason
        </label>
        <div className="mt-1">
          <SelectField
            id="cancel-reason"
            label="Cancellation reason"
            placeholder="Select a reason"
            value={cancelReason}
            onChange={setCancelReason}
            height={40}
            radiusClassName="rounded-xl"
            triggerClassName="text-[12px]"
            options={CANCELLATION_REASONS.map((reason) => ({ value: reason, label: reason }))}
          />
        </div>
        <label className="mt-3 block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted" htmlFor="cancel-notes">
          Notes <span className="font-normal normal-case tracking-normal text-[#8A99A8]">(optional)</span>
        </label>
        <textarea
          id="cancel-notes"
          value={cancelNotes}
          onChange={(event) => setCancelNotes(event.target.value.slice(0, 500))}
          maxLength={500}
          rows={3}
          placeholder="Anything the front desk should know."
          className="mt-1 w-full rounded-xl border border-[#DCEBE6] bg-white px-3 py-2 text-[12px] text-[#0F2D4A] outline-none transition placeholder:text-[#9AA9B8] focus:border-[#0A9189] focus:ring-2 focus:ring-[#0A9189]/20 dark:border-input-border dark:bg-input-background dark:text-foreground"
        />
        <div className="mt-1 flex items-center justify-between text-[10px] text-[#8A99A8] dark:text-foreground-muted">
          <span>Cancelling is different from marking a no-show.</span>
          <span>{cancelNotes.length}/500</span>
        </div>
        {failure ? (
          <p role="alert" className="mt-2 rounded-xl border border-[#F3C6CB] bg-[#FFF5F6] px-3 py-2 text-[11px] text-[#A11D27] dark:border-[#7F2A35] dark:bg-[#3A1D22] dark:text-[#FFD5DA]">
            {failure}
          </p>
        ) : null}
      </Modal>

      <AddNoteDialog
        open={dialog === "note"}
        onClose={() => setDialog(null)}
        busy={busy}
        failure={failure}
        onSave={async (body) => {
          await mutate("Note added.", () => staffApi.addNote(appointment.id, body));
        }}
      />
    </div>
  );
}

function Summary({ appointment, patientName }: { appointment: ReceptionistAppointment; patientName: string }) {
  return (
    <dl className="divide-y divide-[#EDF4F2] rounded-xl border border-[#EDF4F2] px-3 dark:divide-border dark:border-border">
      {[
        ["Patient", patientName],
        ["Reference", appointment.reference],
        ["Date", appointmentDateLabel(appointment)],
        ["Time", appointmentTimeLabel(appointment)],
        ["Visit type", appointment.visitType],
      ].map(([key, value]) => (
        <div key={key} className="flex justify-between gap-4 py-2 text-[11.5px]">
          <dt className="text-[#5B6B7C] dark:text-foreground-secondary">{key}</dt>
          <dd className="text-right font-medium text-[#0F2D4A] dark:text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function RescheduleDialog({
  open,
  onClose,
  appointment,
  patientName,
  busy,
  failure,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  appointment: ReceptionistAppointment;
  patientName: string;
  busy: boolean;
  failure: string | null;
  onConfirm: (slot: ApiSlot) => Promise<void>;
}) {
  const [date, setDate] = useState<string | null>(null);
  const [slot, setSlot] = useState<ApiSlot | null>(null);
  const slotsState = useSlots(appointment.doctorId, date, appointment.consultationType === "Online" ? "online" : "in_person");
  const slots = slotsState.data ?? [];
  const manual = appointment.rawStatus === "requested" && !appointment.start;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={manual ? "Schedule Appointment Manually" : "Reschedule Appointment"}
      subtitle={manual ? "Choose an available time, then confirm the appointment." : "Current appointment → new date and time"}
      width={560}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn><PrimaryBtn disabled={!slot || busy} onClick={() => slot && void onConfirm(slot)}>{busy ? "Saving…" : manual ? "Save selected time" : "Confirm Reschedule"}</PrimaryBtn></>}
    >
      <div className="mb-3 rounded-xl border border-[#EDF4F2] px-3 py-2 text-[11.5px] dark:border-border">
        <p className="font-medium text-[#0F2D4A] dark:text-foreground">{patientName}</p>
        <p className="text-[#5B6B7C] dark:text-foreground-secondary">
          {appointment.start
            ? `Currently ${appointmentDateLabel(appointment)} at ${formatTime(appointment.start)}`
            : appointmentDateLabel(appointment)}
        </p>
      </div>

      {failure && (
        <p role="alert" className="mb-2 rounded-lg border border-[#F3C9CF] bg-[#FDECEF] px-2.5 py-2 text-[11px] text-[#9B2C3A] dark:border-[#E5484D]/40 dark:bg-[#E5484D]/15 dark:text-[#FFC9D1]">
          {failure}
        </p>
      )}

      <MiniCalendar value={date} onChange={(day) => { setDate(day); setSlot(null); }} disabledBefore={iso(new Date())} />

      <div className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-4">
        {!date ? (
          <p className="col-span-full text-[10.5px] text-[#B45309] dark:text-[#FCD34D]">Pick a date to see available slots.</p>
        ) : slotsState.status === "loading" ? (
          <p className="col-span-full text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">Loading slots…</p>
        ) : slotsState.status === "error" ? (
          <p role="alert" className="col-span-full text-xs text-foreground">{slotsState.error} <button type="button" className="font-semibold underline" onClick={() => void slotsState.reload()}>Retry slots</button></p>
        ) : slots.length === 0 ? (
          <p className="col-span-full text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">No availability on that day.</p>
        ) : (
          slots.map((option) => (
            <button
              key={option.startsAt}
              type="button"
              disabled={!option.available}
              onClick={() => setSlot(option)}
              aria-pressed={slot?.startsAt === option.startsAt}
              className={cn(
                "rounded-lg border px-2 py-1.5 text-[11px] font-medium transition",
                slot?.startsAt === option.startsAt
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-[#E3EEEC] text-[#0F2D4A] hover:bg-[#F5FDFB] dark:border-border dark:text-foreground dark:hover:bg-surface-hover",
                !option.available && "cursor-not-allowed border-dashed opacity-40",
              )}
            >
              {option.time}
            </button>
          ))
        )}
      </div>

      {date && slot && (
        <p className="mt-2 rounded-lg bg-[#F0FBF8] px-2.5 py-2 text-[11px] text-[#047857] dark:bg-[#9FE3B8]/15 dark:text-[#9FE3B8]">
          New time: {formatDate(date)} at {slot.time}. The old row stays in the audit trail.
        </p>
      )}
    </Modal>
  );
}

function AddNoteDialog({
  open,
  onClose,
  busy,
  failure,
  onSave,
}: {
  open: boolean;
  onClose: () => void;
  busy: boolean;
  failure: string | null;
  onSave: (body: string) => Promise<void>;
}) {
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Add Administrative Note"
      width={460}
      footer={<><GhostBtn onClick={onClose}>Cancel</GhostBtn>
        <PrimaryBtn disabled={busy} onClick={() => {
          if (body.trim().length < 3) { setError("Write at least a few words."); return; }
          void onSave(body.trim()).then(() => setBody(""));
        }}>{busy ? "Saving…" : "Save Note"}</PrimaryBtn></>}
    >
      <label htmlFor="note-body" className="mb-1 block text-[11px] font-medium text-[#0F2D4A] dark:text-foreground">Note</label>
      <textarea
        id="note-body"
        rows={4}
        value={body}
        onChange={(e) => { setBody(e.target.value); setError(null); }}
        placeholder="Operational note for the front desk"
        className="w-full resize-none rounded-xl border border-[#E8EFEF] bg-[#F7FAFA] px-3 py-2 text-[12px] outline-none focus:border-primary/40 focus:bg-surface dark:border-input-border dark:bg-input-background dark:text-foreground"
      />
      {error && <p className="mt-1 text-[10.5px] text-[#C0353B] dark:text-[#FFC9D1]">{error}</p>}
      {failure && <p role="alert" className="mt-1 text-[10.5px] text-[#C0353B] dark:text-[#FFC9D1]">{failure}</p>}
      <p className="mt-2 text-[10px] text-[#8A99A8] dark:text-foreground-muted">
        Notes are append-only operational records. Clinical notes are not editable from the front desk.
      </p>
    </Modal>
  );
}
