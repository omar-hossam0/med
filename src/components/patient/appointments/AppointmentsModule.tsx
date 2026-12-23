"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AlertTriangle, ArrowLeft, CheckCircle2, X } from "lucide-react";
import {
  formatLongDate,
  type Appointment,
  type BookingDraft,
} from "@/lib/mock/appointments";
import type { Doctor } from "@/lib/mock/doctors";
import { patientApi, describeApiError, type AvailabilitySlot } from "@/lib/api/patient";
import { toUiAppointments, toUiAppointment, toUiDoctors } from "@/lib/patient/adapters";
import { usePatientData } from "@/lib/patient/PatientDataProvider";
import { AppointmentsList } from "./AppointmentsList";
import { AppointmentDetailsView } from "./AppointmentDetailsView";
import { BookingView } from "./BookingView";
import { BookingSuccessModal } from "./BookingSuccessModal";
import { CancelModal } from "./CancelModal";
import { RescheduleModal } from "./RescheduleModal";
import { STEP_TRANSITION } from "@/components/transitions/stepper";
import { ErrorPanel } from "@/components/patient/states";
import { useVisibleInterval } from "@/lib/hooks/useVisibleInterval";
import { canCancelAppointment, canRescheduleAppointment } from "@/lib/patient/appointmentProgress";

type View = "list" | "book" | "details";

/**
 * Client orchestrator for the Patient Appointments module.
 *
 * All views and overlays live inside /patient/appointments; the sidebar/topbar
 * shell is never remounted. Bookings, reschedules and cancellations are kept in
 * React state only — nothing is sent to a backend.
 */
export function AppointmentsModule() {
  const reduce = useReducedMotion();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshDashboard } = usePatientData();

  const [ready, setReady] = useState(false);
  const [now, setNow] = useState<Date | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [doctors, setDoctors] = useState<Doctor[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [view, setView] = useState<View>("list");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [bookDoctorId, setBookDoctorId] = useState<string | undefined>(undefined);
  const [bookingKey, setBookingKey] = useState(0);

  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [successId, setSuccessId] = useState<string | null>(null);
  // Level-1 triage response from the booking call. Kept separate from the
  // ordinary success modal so the urgent message is never presented as a
  // celebratory confirmation.
  const [emergency, setEmergency] = useState<{ level: number; message: string; appointmentId: string } | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const appointmentsRef = useRef<Appointment[]>(appointments);
  appointmentsRef.current = appointments;
  const requestId = useRef<string | null>(null);
  const bookingBusy = useRef(false);
  const loadGeneration = useRef(0);
  const loadingRef = useRef(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailTick, setDetailTick] = useState(0);

  /* ---------------- Load real appointments + directory ---------------- */
  const reload = useCallback(async (background = false) => {
    if (background && loadingRef.current) return;
    loadingRef.current = true;
    const generation = ++loadGeneration.current;
    try {
      const [first, doctorsRes] = await Promise.all([
        patientApi.listAppointments({ limit: 100 }),
        patientApi.listDoctors(),
      ]);
      const all = [...first.appointments];
      let next = first;
      while (next.pagination.hasMore && next.pagination.returned > 0) {
        next = await patientApi.listAppointments({ limit: 100, offset: next.pagination.offset + next.pagination.returned });
        if (generation !== loadGeneration.current) return;
        all.push(...next.appointments);
      }
      if (generation !== loadGeneration.current) return;
      const mapped = toUiAppointments(all);
      setAppointments(mapped);
      appointmentsRef.current = mapped;
      setDoctors(toUiDoctors(doctorsRes.doctors));
      setLoadError(null);
    } catch (err) {
      if (generation === loadGeneration.current) setLoadError(describeApiError(err).message);
    } finally {
      if (generation === loadGeneration.current) loadingRef.current = false;
    }
  }, []);

  useEffect(() => {
    const nowDate = new Date();

    setNow(nowDate);

    const applyFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const nextView = params.get("view");

      if (nextView === "book") {
        requestId.current = params.get("request");
        setBookDoctorId(
          params.get("doctor") ?? params.get("doctorId") ?? undefined,
        );
        setView("book");
      } else if (nextView === "details" || params.get("appointment")) {
        const id = params.get("appointment") ?? params.get("id");
        if (id) {
          // Enter the details view immediately: the appointment list may still
          // be loading on a cold deep link, and previously that race silently
          // dropped the patient on the list instead of the requested record.
          setSelectedId(id);
          setView("details");
        } else {
          setView("list");
        }
      } else {
        setView("list");
      }

      setRescheduleId(null);
      setCancelId(null);
      setSuccessId(null);
    };

    applyFromUrl();
    window.addEventListener("popstate", applyFromUrl);
    void reload().finally(() => setReady(true));

    return () => window.removeEventListener("popstate", applyFromUrl);
  }, [reload]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("appointment") ?? params.get("id");
    if (id && (params.get("appointment") || params.get("view") === "details")) {
      setSelectedId(id); setView("details");
    }
  }, [searchParams]);

  const outstanding = appointments.some(item => item.status === "Upcoming");
  useVisibleInterval(() => reload(true), 30_000, ready && (outstanding || view === "details") && view !== "book");
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") void reload(true); };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [reload]);

  useEffect(() => {
    if (view !== "details" || !selectedId) return;
    let cancelled = false;
    setDetailLoading(true); setDetailError(null);
    patientApi.getAppointment(selectedId).then(res => {
      if (cancelled) return;
      const item = toUiAppointment(res.appointment);
      setAppointments(current => [item, ...current.filter(row => row.id !== item.id)]);
    }).catch(err => { if (!cancelled) setDetailError(describeApiError(err).message); })
      .finally(() => { if (!cancelled) setDetailLoading(false); });
    return () => { cancelled = true; };
  }, [selectedId, view, detailTick]);

  /* ---------------- Feedback toast ---------------- */
  const showToast = useCallback((message: string) => {
    setToast(message);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  /* ---------------- Navigation ---------------- */
  const navigate = useCallback(
    (next: View, options: { id?: string; doctorId?: string } = {}) => {
      if (next === "book") {
        requestId.current = null;
        setBookDoctorId(options.doctorId);
        setBookingKey((key) => key + 1);
      }
      if (next === "details" && options.id) {
        setSelectedId(options.id);
      }

      setView(next);
      setRescheduleId(null);
      setCancelId(null);

      const params = new URLSearchParams();
      if (next === "book") {
        params.set("view", "book");
        if (options.doctorId) params.set("doctor", options.doctorId);
      } else if (next === "details" && options.id) {
        params.set("view", "details");
        params.set("id", options.id);
      }

      const query = params.toString();
      window.history.pushState(
        { view: next },
        "",
        query ? `?${query}` : window.location.pathname,
      );
    },
    [],
  );

  const backToList = useCallback(() => navigate("list"), [navigate]);

  // Internal views are long; start each one at the top of the page.
  useEffect(() => {
    if (!ready) return;
    window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  }, [view, ready]);

  /* ---------------- Derived data ---------------- */
  const today = useMemo(() => now ?? new Date(), [now]);

  const selectedAppointment = useMemo(
    () => appointments.find((item) => item.id === selectedId) ?? null,
    [appointments, selectedId],
  );

  const rescheduleTarget = useMemo(
    () => appointments.find((item) => item.id === rescheduleId) ?? null,
    [appointments, rescheduleId],
  );

  const cancelTarget = useMemo(
    () => appointments.find((item) => item.id === cancelId) ?? null,
    [appointments, cancelId],
  );

  const successTarget = useMemo(
    () => appointments.find((item) => item.id === successId) ?? null,
    [appointments, successId],
  );

  /* ---------------- Eligibility guards ---------------- */
  const openReschedule = (id: string) => {
    const target = appointments.find((item) => item.id === id);
    if (!target || !canRescheduleAppointment(target)) {
      showToast("Only upcoming appointments can be rescheduled.");
      return;
    }
    setRescheduleId(id);
  };

  const openCancel = (id: string) => {
    const target = appointments.find((item) => item.id === id);
    if (!target || !canCancelAppointment(target)) {
      showToast("Only upcoming appointments can be cancelled.");
      return;
    }
    setCancelId(id);
  };

  /* ---------------- Real mutations ---------------- */

  const handleBook = async (draft: BookingDraft): Promise<{ message: string; code?: string } | null> => {
    if (bookingBusy.current) return { message: "Your request is already being submitted." };
    if (!draft.flexible && (!draft.startsAt || !draft.endsAt)) {
      return { message: "The selected slot has expired. Please choose another time.", code: "slot_taken" };
    }
    if (draft.flexible && draft.notes.trim().length < 20) {
      return { message: "Describe your symptoms in at least 20 characters so a time can be proposed." };
    }
    bookingBusy.current = true;
    try {
      if (!requestId.current) {
        requestId.current = crypto.randomUUID();
        const url = new URL(window.location.href);
        url.searchParams.set("request", requestId.current);
        window.history.replaceState(null, "", url);
      }
      const res = await patientApi.createAppointment({
        client_request_id: requestId.current,
        doctor_id: draft.doctorId,
        consultation_type: draft.consultationType === "Online" ? "online" : "in_person",
        ...(draft.flexible
          ? { flexible: true }
          : {
              requested_start_at: draft.startsAt,
              requested_end_at: draft.endsAt,
            }),
        reason: draft.reason || undefined,
        patient_notes: draft.notes || undefined,
      });
      const created = toUiAppointment(res.appointment);
      setAppointments((current) => [created, ...current.filter(item => item.id !== created.id)]);
      appointmentsRef.current = [created, ...appointmentsRef.current];
      if (res.emergency) {
        // The request is already persisted; the urgent panel must not hide it.
        setEmergency({ ...res.emergency, appointmentId: created.id });
        setSuccessId(null);
      } else {
        setSuccessId(created.id);
      }
      refreshDashboard();
      return null;
    } catch (err) {
      return describeApiError(err);
    } finally {
      bookingBusy.current = false;
    }
  };

  const handleReschedule = async (
    dateKey: string,
    time: string,
    slot: AvailabilitySlot,
  ) => {
    if (!rescheduleTarget) return;
    try {
      const res = await patientApi.rescheduleAppointment(rescheduleTarget.id, {
        version: rescheduleTarget.version ?? 1,
        requested_start_at: slot.startsAt,
        requested_end_at: slot.endsAt,
        reason: "Patient requested a new slot",
      });
      const replacement = toUiAppointment(res.appointment);
      // The original is preserved by the backend as `rescheduled`; the
      // replacement is a new appointment with its own identifier.
      setAppointments((current) => [
        replacement,
        ...current.map((item) =>
          item.id === rescheduleTarget.id
            ? { ...item, status: "Cancelled" as const, statusLabel: "Rescheduled" }
            : item,
        ),
      ]);
      setRescheduleId(null);
      await reload();
      refreshDashboard();
      showToast(
        `New slot requested for ${formatLongDate(replacement.startsAt)} at ${time}. Awaiting confirmation.`,
      );
    } catch (err) {
      await reload();
      showToast(describeApiError(err).message);
    }
  };

  const handleCancel = async (reason: string, notes: string) => {
    if (!cancelTarget) return;
    try {
      const res = await patientApi.cancelAppointment(cancelTarget.id, {
        version: cancelTarget.version ?? 1,
        cancellation_reason: reason,
        notes: notes || undefined,
      });
      const updated = toUiAppointment(res.appointment);
      setAppointments((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setCancelId(null);
      refreshDashboard();
      showToast("Appointment cancelled.");
    } catch (err) {
      await reload();
      showToast(describeApiError(err).message);
    }
  };

  const successViewAll = () => {
    setSuccessId(null);
    backToList();
  };

  const successBookAnother = () => {
    const doctorId = successTarget?.doctorId;
    setSuccessId(null);
    navigate("book", doctorId ? { doctorId } : {});
  };

  const changeDoctor = useCallback(() => {
    router.push("/patient/my-doctors");
  }, [router]);

  /* ---------------- Render ---------------- */
  if (!ready || !now) {
    return <AppointmentsSkeleton />;
  }

  const viewKey = view === "details" ? `details-${selectedId ?? "none"}` : view;

  return (
    <>
      {loadError && appointments.length > 0 && <ErrorPanel message={`Refresh failed. Showing last saved appointments. ${loadError}`} onRetry={() => void reload()} />}
      {/* Keep list controls mounted while the patient reads an appointment. */}
      <div hidden={view !== "list"}>
        {!(loadError && appointments.length === 0) && <AppointmentsList
          appointments={appointments} today={today} doctors={doctors}
          onBook={() => navigate("book")} onView={(id) => navigate("details", { id })}
          onReschedule={openReschedule} onCancel={openCancel} onBookAgain={(doctorId) => navigate("book", { doctorId })}
        />}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={viewKey}
          initial={reduce ? false : { opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
          transition={reduce ? { duration: 0 } : STEP_TRANSITION}
        >
          {view === "list" && loadError && appointments.length === 0 && (
            <div className="mt-3">
              <ErrorPanel
                message={loadError}
                onRetry={() => {
                  setLoadError(null);
                  void reload();
                }}
              />
            </div>
          )}

          {view === "book" && (
            <BookingView
              key={bookingKey}
              appointments={appointments}
              today={today}
              doctor={
                doctors.find((item) => item.id === bookDoctorId) ?? null
              }
              initialDoctorId={bookDoctorId}
              onBack={backToList}
              onChangeDoctor={changeDoctor}
              onConfirm={handleBook}
            />
          )}

          {view === "details" &&
            (detailError ? <div className="space-y-3"><button type="button" onClick={backToList} className="text-sm font-semibold text-foreground underline">Back to Appointments</button><ErrorPanel message={detailError} onRetry={() => setDetailTick(value => value + 1)} /></div> : selectedAppointment ? (
              <AppointmentDetailsView
                appointment={selectedAppointment}
                doctor={doctors.find((item) => item.id === selectedAppointment.doctorId) ?? null}
                onBack={backToList}
                onReschedule={() => openReschedule(selectedAppointment.id)}
                onCancel={() => openCancel(selectedAppointment.id)}
                onBookAgain={(doctorId) => navigate("book", { doctorId })}
                onNotify={showToast}
              />
            ) : detailLoading ? (
              <div
                role="status"
                aria-busy="true"
                className="mt-4 grid place-items-center rounded-2xl border border-dashed border-[#E1EBEA] px-4 py-14 text-[12px] text-[#5B6B7C] dark:border-border dark:text-foreground-muted"
              >
                Loading appointment…
              </div>
            ) : (
              <MissingAppointment onBack={backToList} />
            ))}
        </motion.div>
      </AnimatePresence>

      <RescheduleModal
        key={rescheduleId ?? "closed"}
        appointment={rescheduleTarget}
        today={today}
        doctor={
          rescheduleTarget
            ? doctors.find((item) => item.id === rescheduleTarget.doctorId) ?? null
            : null
        }
        onClose={() => setRescheduleId(null)}
        onConfirm={handleReschedule}
      />

      <CancelModal
        key={cancelId ?? "closed"}
        appointment={cancelTarget}
        doctor={
          cancelTarget
            ? doctors.find((item) => item.id === cancelTarget.doctorId) ?? null
            : null
        }
        onClose={() => setCancelId(null)}
        onConfirm={handleCancel}
      />

      <BookingSuccessModal
        appointment={successTarget}
        doctor={
          successTarget
            ? doctors.find((item) => item.id === successTarget.doctorId) ?? null
            : null
        }
        onViewAll={successViewAll}
        onBookAnother={successBookAnother}
      />

      {/* Level-1 triage: a prominent, blocking urgent panel. The appointment
          request is already saved; this never replaces it with a routine
          "booked" celebration. */}
      {emergency && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="emergency-title"
          className="modal-scrim fixed inset-0 z-[140] grid place-items-center p-4"
        >
          <div className="modal-zoom w-full max-w-[460px] rounded-2xl border-2 border-[#C0353B] bg-white p-5 shadow-pop dark:border-[#E5484D] dark:bg-surface">
            <div className="flex items-start gap-2.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[#FDECEF] text-[#C0353B] dark:bg-[#E5484D]/20 dark:text-[#FFC9D1]">
                <AlertTriangle size={18} aria-hidden />
              </span>
              <div className="min-w-0">
                <h2 id="emergency-title" className="text-[15px] font-bold text-[#8F2A32] dark:text-[#FFC9D1]">
                  Seek emergency care now
                </h2>
                <p className="mt-1 text-[12px] leading-relaxed text-[#5B3A3D] dark:text-[#FFD9DE]">
                  {emergency.message}
                </p>
              </div>
            </div>
            <p className="mt-3 rounded-lg bg-[#FFF7F7] px-2.5 py-2 text-[11px] leading-relaxed text-[#7A4A4E] dark:bg-[#E5484D]/10 dark:text-[#FFD9DE]">
              Your appointment request was saved, but it is <strong>not</strong> a substitute for emergency care.
              Do not wait for confirmation.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setEmergency(null)}
                className="inline-flex h-9 items-center rounded-full border border-[#E1EBEA] px-4 text-[12px] font-semibold text-[#33475B] dark:border-border dark:text-foreground-secondary"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = emergency.appointmentId;
                  setEmergency(null);
                  navigate("details", { id });
                }}
                className="inline-flex h-9 items-center rounded-full bg-[#C0353B] px-4 text-[12px] font-semibold text-white transition hover:bg-[#A82C32] dark:bg-[#E5484D] dark:hover:bg-[#CF3B40]"
              >
                View my request
              </button>
            </div>
          </div>
        </div>
      )}

      <AnimatePresence>
        {toast && (
          <motion.div
            initial={reduce ? false : { opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.97 }}
            transition={reduce ? { duration: 0 } : STEP_TRANSITION}
            role="status"
            aria-live="polite"
            className="fixed bottom-5 right-5 z-[120] flex max-w-[330px] items-start gap-2.5 rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-3 shadow-pop"
          >
            <span className="mt-[1px] grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#EAFBF8] dark:bg-primary/20 text-[#0A9189] dark:text-[#F4F8F5]">
              <CheckCircle2 size={14} />
            </span>
            <p className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-[#33475B] dark:text-foreground">
              {toast}
            </p>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
              className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[#9AA9B8] dark:text-foreground-muted transition hover:bg-[#F1F7F7] dark:hover:bg-surface-hover dark:bg-surface-muted hover:text-[#0F2D4A] dark:hover:text-foreground dark:text-foreground"
            >
              <X size={12} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function MissingAppointment({ onBack }: { onBack: () => void }) {
  return (
    <section className="rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface px-5 py-14 text-center">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-[#FFF6E5] dark:bg-[#D98A0B]/20 text-[#C77A0A] dark:text-[#FCD34D]">
        <ArrowLeft size={22} />
      </span>
      <h1 className="mt-3 text-[16px] font-semibold text-[#0F2D4A] dark:text-foreground">
        Appointment not found
      </h1>
      <p className="mx-auto mt-1 max-w-sm text-[12.5px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
        This appointment may have been cancelled, rescheduled, or may not belong to
        your account.
      </p>
      <button
        type="button"
        onClick={onBack}
        className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-xl bg-[#0A9189] dark:bg-primary px-3.5 text-[12px] font-semibold text-white dark:text-primary-foreground transition hover:bg-[#087F78] dark:hover:bg-primary-hover"
      >
        <ArrowLeft size={13} /> Back to Appointments
      </button>
    </section>
  );
}

function AppointmentsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading appointments" className="animate-pulse">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-2">
          <div className="h-6 w-40 rounded-lg bg-[#E9F1F0] dark:bg-surface-muted" />
          <div className="h-3 w-72 max-w-full rounded bg-[#EEF4F4] dark:bg-surface-muted" />
        </div>
        <div className="h-10 w-40 rounded-xl bg-[#E3F3F0] dark:bg-surface-muted" />
      </div>

      <div className="mt-4 flex gap-4 border-b border-[#E6EFEE] dark:border-border pb-2.5">
        {[40, 64, 72, 66].map((width) => (
          <div key={width} className="h-3 rounded bg-[#EEF4F4] dark:bg-surface-muted" style={{ width }} />
        ))}
      </div>

      <div className="mt-3 h-10 rounded-xl bg-[#F1F7F7] dark:bg-surface-muted" />

      <div className="mt-3 space-y-2.5">
        {[0, 1, 2].map((row) => (
          <div
            key={row}
            className="flex items-center gap-4 rounded-2xl border border-[#E6EFEE] dark:border-border bg-white dark:bg-surface p-4"
          >
            <div className="h-12 w-[52px] rounded-xl bg-[#F1F7F7] dark:bg-surface-muted" />
            <div className="h-9 w-9 rounded-full bg-[#EEF4F4] dark:bg-surface-muted" />
            <div className="flex-1 space-y-1.5">
              <div className="h-3 w-36 rounded bg-[#EEF4F4] dark:bg-surface-muted" />
              <div className="h-2.5 w-24 rounded bg-[#F4F8F8] dark:bg-surface-muted" />
            </div>
            <div className="hidden h-8 w-28 rounded-lg bg-[#F4F8F8] dark:bg-surface-muted sm:block" />
            <div className="h-8 w-24 rounded-lg bg-[#E3F3F0] dark:bg-surface-muted" />
          </div>
        ))}
      </div>
    </div>
  );
}
