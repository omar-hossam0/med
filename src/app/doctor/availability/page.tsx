"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  CalendarOff,
  Check,
  Clock,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import {
  ApiError,
  doctorApi,
  type ApiAvailability,
  type ApiAvailabilityWindow,
  type ApiClinicLocation,
  type AvailabilityPayload,
} from "@/lib/api/doctor";
import { cn } from "@/lib/cn";
import { useBeforeUnload } from "@/lib/hooks/useBeforeUnload";
import { SelectField } from "@/components/ui/SelectField";

const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const CONSULTATION_TYPES = [
  { value: "in_person", label: "In person" },
  { value: "online", label: "Online" },
  { value: "both", label: "Both" },
] as const;

const CARD =
  "rounded-2xl border border-[#E6EFEE] bg-white shadow-[0_14px_40px_-34px_rgba(15,45,74,0.35)] dark:border-border dark:bg-surface";

const FIELD =
  "h-10 w-full rounded-xl border border-[#DCEBE6] bg-white px-3 text-[12px] text-[#0F2D4A] outline-none transition placeholder:text-[#9AA9B8] focus:border-[#0A9189] focus:ring-2 focus:ring-[#0A9189]/20 dark:border-input-border dark:bg-input-background dark:text-foreground dark:placeholder:text-input-placeholder";

const LABEL = "mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-[#5B6B7C] dark:text-foreground-muted";

type EditorState =
  | { mode: "create" }
  | { mode: "edit"; window: ApiAvailabilityWindow }
  | null;

type WindowForm = {
  weekday: string;
  start: string;
  end: string;
  slot: string;
  consultationType: "in_person" | "online" | "both";
  locationId: string;
  effectiveFrom: string;
  effectiveTo: string;
  isActive: boolean;
};

const emptyForm = (): WindowForm => ({
  weekday: "1",
  start: "09:00",
  end: "17:00",
  slot: "30",
  consultationType: "both",
  locationId: "",
  effectiveFrom: "",
  effectiveTo: "",
  isActive: true,
});

function formForWindow(window: ApiAvailabilityWindow): WindowForm {
  return {
    weekday: String(window.weekday),
    start: window.startTime.slice(0, 5),
    end: window.endTime.slice(0, 5),
    slot: String(window.slotMinutes),
    consultationType: window.consultationType,
    locationId: window.clinicLocationId,
    effectiveFrom: window.effectiveFrom ?? "",
    effectiveTo: window.effectiveTo ?? "",
    isActive: window.isActive,
  };
}

function messageFor(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.code === "unknown_location") {
      return "That clinic location is no longer active. Choose another location.";
    }
    if (error.code === "not_found") {
      return "That availability window could not be found. Refresh the page.";
    }
    return error.message || fallback;
  }
  return fallback;
}

export default function DoctorAvailabilityPage() {
  const [availability, setAvailability] = useState<ApiAvailability | null>(null);
  const [locations, setLocations] = useState<ApiClinicLocation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState>(null);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [availabilityResponse, locationResponse] = await Promise.all([
        doctorApi.getAvailability(),
        doctorApi.listLocations(),
      ]);
      setAvailability({
        availability: availabilityResponse.availability,
        timeOff: availabilityResponse.timeOff,
      });
      setLocations(locationResponse.locations);
    } catch (err) {
      setError(messageFor(err, "Availability could not be loaded."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const showToast = (message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 2800);
  };

  const refetchAvailability = async () => {
    const response = await doctorApi.getAvailability();
    setAvailability({ availability: response.availability, timeOff: response.timeOff });
  };

  const activeWindows = useMemo(
    () => (availability?.availability ?? []).filter((window) => window.isActive),
    [availability],
  );

  const grouped = useMemo(() => {
    const map = new Map<number, ApiAvailabilityWindow[]>();
    for (let day = 0; day < 7; day += 1) map.set(day, []);
    for (const window of availability?.availability ?? []) {
      map.get(window.weekday)?.push(window);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.startTime.localeCompare(b.startTime));
    }
    return map;
  }, [availability]);

  const setActive = async (windowItem: ApiAvailabilityWindow, isActive: boolean) => {
    if (isActive === windowItem.isActive) return;

    if (!isActive) {
      const confirmed = window.confirm(
        "Deactivate this availability window? Existing appointments are kept, but no new slots will be offered.",
      );
      if (!confirmed) return;
    }

    try {
      await doctorApi.updateAvailability(windowItem.id, { is_active: isActive });
      await refetchAvailability();
      showToast(isActive ? "Availability window reactivated." : "Availability window deactivated.");
    } catch (err) {
      setToast(messageFor(err, "The availability window could not be updated."));
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1240px]">
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[#0A9189] dark:text-[#C9E8B8]">
            Schedule configuration
          </p>
          <h1 className="mt-1 text-[24px] font-bold tracking-[-0.02em] text-[#0F2D4A] dark:text-[#F4F8F5] sm:text-[28px]">
            Availability
          </h1>
          <p className="mt-1 max-w-[680px] text-[12px] leading-relaxed text-[#5B6B7C] dark:text-foreground-secondary">
            Weekly windows generate the slots patients and receptionists can book. Times use the clinic location&apos;s timezone.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#DCEBE6] px-3 text-[11.5px] font-semibold text-[#0F2D4A] transition hover:bg-surface-hover disabled:opacity-60 dark:border-border dark:text-foreground"
          >
            <RefreshCw size={13} className={cn(loading && "animate-spin")} aria-hidden />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setEditor({ mode: "create" })}
            disabled={locations.length === 0}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0A9189] px-3.5 text-[11.5px] font-semibold text-white transition hover:bg-[#087F78] disabled:cursor-not-allowed disabled:opacity-50 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover"
          >
            <Plus size={14} aria-hidden />
            Add window
          </button>
        </div>
      </header>

      {toast ? (
        <p
          role="status"
          className="mb-3 rounded-xl border border-[#CDE9E2] bg-[#F2FCF9] px-3 py-2 text-[11.5px] font-medium text-[#0F5B50] dark:border-primary/30 dark:bg-primary/10 dark:text-foreground-secondary"
        >
          {toast}
        </p>
      ) : null}

      {loading && !availability ? (
        <div className={cn(CARD, "flex items-center justify-center gap-2 p-12 text-[12px] text-[#5B6B7C] dark:text-foreground-secondary")}>
          <Loader2 size={16} className="animate-spin" aria-hidden />
          Loading availability…
        </div>
      ) : error ? (
        <div className={cn(CARD, "p-6")}>
          <div role="alert" className="flex items-start gap-2.5 rounded-xl border border-[#F3C6CB] bg-[#FFF5F6] px-3.5 py-3 text-left dark:border-[#7F2A35] dark:bg-[#3A1D22]">
            <AlertCircle size={16} className="mt-[1px] shrink-0 text-[#C0353B] dark:text-[#FF9AA5]" aria-hidden />
            <div>
              <p className="text-[12.5px] font-semibold text-[#A11D27] dark:text-[#FFD5DA]">Availability could not be loaded</p>
              <p className="mt-1 text-[11.5px] text-[#A11D27]/80 dark:text-[#FFD5DA]/80">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0A9189] px-3.5 text-[11.5px] font-semibold text-white dark:bg-primary dark:text-primary-foreground"
          >
            <RefreshCw size={13} aria-hidden /> Retry
          </button>
        </div>
      ) : (
        <>
          {locations.length === 0 ? (
            <div className="mb-3 flex items-start gap-2.5 rounded-xl border border-[#F1D6A5] bg-[#FFF9ED] px-3.5 py-3 text-[11.5px] text-[#7A4A08] dark:border-[#FCD34D]/30 dark:bg-[#F59E0B]/10 dark:text-[#FCD34D]">
              <AlertCircle size={15} className="mt-[1px] shrink-0" aria-hidden />
              No active clinic locations are available, so a window cannot be created yet. Ask an administrator to activate a clinic location.
            </div>
          ) : null}

          <section className={cn(CARD, "overflow-hidden")}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF3F3] px-4 py-3 dark:border-border">
              <div>
                <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-[#F4F8F5]">Weekly schedule</h2>
                <p className="mt-0.5 text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">
                  {activeWindows.length === 0
                    ? "No active windows. Patients cannot book until one is added."
                    : `${activeWindows.length} active window${activeWindows.length === 1 ? "" : "s"}.`}
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#F2FCF9] px-2.5 py-1 text-[10.5px] font-medium text-[#0F5B50] dark:bg-primary/10 dark:text-foreground-secondary">
                <Clock size={12} aria-hidden />
                Sunday → Saturday
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2 xl:grid-cols-7">
              {WEEKDAYS.map((label, weekday) => {
                const windows = grouped.get(weekday) ?? [];
                return (
                  <div
                    key={label}
                    className={cn(
                      "flex min-h-[150px] flex-col rounded-xl border p-2.5",
                      windows.length === 0
                        ? "border-dashed border-[#DCEBE6] bg-[#FBFDFC] dark:border-border dark:bg-surface-subtle/40"
                        : "border-[#E6EFEE] bg-[#FCFEFD] dark:border-border dark:bg-surface-muted/40",
                    )}
                  >
                    <div className="mb-2 flex items-center justify-between">
                      <p className="text-[11px] font-semibold text-[#0F2D4A] dark:text-foreground">{label}</p>
                      <span className="text-[9.5px] text-[#8A99A8] dark:text-foreground-muted">{windows.length}</span>
                    </div>

                    {windows.length === 0 ? (
                      <p className="my-auto text-center text-[10px] leading-snug text-[#8A99A8] dark:text-foreground-muted">
                        No windows
                      </p>
                    ) : (
                      <ul className="space-y-1.5">
                        {windows.map((window) => (
                          <li
                            key={window.id}
                            className={cn(
                              "rounded-lg border px-2 py-1.5",
                              window.isActive
                                ? "border-[#DCEBE6] bg-white dark:border-border dark:bg-surface"
                                : "border-[#E8EEF3] bg-[#F4F7F9] opacity-70 dark:border-border dark:bg-surface-subtle",
                            )}
                          >
                            <div className="flex items-start justify-between gap-1">
                              <p className="text-[10.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                                {window.startTime.slice(0, 5)}–{window.endTime.slice(0, 5)}
                              </p>
                              {!window.isActive ? (
                                <span className="rounded-full bg-[#E8EEF3] px-1.5 py-0.5 text-[8.5px] font-semibold uppercase tracking-wide text-[#5B6B7C] dark:bg-[#64748B]/25 dark:text-[#CBD5E1]">
                                  Inactive
                                </span>
                              ) : null}
                            </div>
                            <p className="mt-0.5 text-[9.5px] text-[#5B6B7C] dark:text-foreground-secondary">
                              {window.slotMinutes} min · {labelForType(window.consultationType)}
                            </p>
                            <p className="mt-0.5 flex items-center gap-1 truncate text-[9.5px] text-[#8A99A8] dark:text-foreground-muted">
                              <MapPin size={9} aria-hidden />
                              <span className="truncate">{window.locationName}</span>
                            </p>
                            <div className="mt-1.5 flex items-center gap-0.5">
                              <button
                                type="button"
                                onClick={() => setEditor({ mode: "edit", window })}
                                aria-label={`Edit ${label} ${window.startTime} window`}
                                className="grid h-6 w-6 place-items-center rounded-md text-[#5B6B7C] transition hover:bg-[#EAF6F3] hover:text-[#0A9189] dark:text-foreground-secondary dark:hover:bg-surface-hover"
                              >
                                <Pencil size={11} aria-hidden />
                              </button>
                              <button
                                type="button"
                                onClick={() => void setActive(window, !window.isActive)}
                                aria-label={window.isActive ? `Deactivate ${label} window` : `Reactivate ${label} window`}
                                className={cn(
                                  "grid h-6 w-6 place-items-center rounded-md transition",
                                  window.isActive
                                    ? "text-[#9B2C3A] hover:bg-[#FDECEF] dark:text-[#FDA4AF] dark:hover:bg-[#E5484D]/15"
                                    : "text-[#0A9189] hover:bg-[#EAF6F3] dark:text-[#9FE3B8] dark:hover:bg-primary/10",
                                )}
                              >
                                <Power size={11} aria-hidden />
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <TimeOffSection
            timeOff={availability?.timeOff ?? []}
            onChanged={async (message) => {
              await refetchAvailability();
              showToast(message);
            }}
          />
        </>
      )}

      {editor ? (
        <WindowEditor
          mode={editor.mode}
          window={editor.mode === "edit" ? editor.window : undefined}
          locations={locations}
          onClose={() => setEditor(null)}
          onSaved={async (message) => {
            setEditor(null);
            await refetchAvailability();
            showToast(message);
          }}
        />
      ) : null}
    </div>
  );
}

function labelForType(type: string) {
  return CONSULTATION_TYPES.find((item) => item.value === type)?.label ?? type;
}

function WindowEditor({
  mode,
  window,
  locations,
  onClose,
  onSaved,
}: {
  mode: "create" | "edit";
  window?: ApiAvailabilityWindow;
  locations: ApiClinicLocation[];
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const [form, setForm] = useState<WindowForm>(() => (window ? formForWindow(window) : emptyForm()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initial = useMemo(
    () => (window ? formForWindow(window) : emptyForm()),
    [window],
  );
  const dirty = useMemo(
    () => (Object.keys(initial) as (keyof WindowForm)[]).some((key) => form[key] !== initial[key]),
    [form, initial],
  );

  // Refresh or closing the tab with an unsaved edit must warn as well.
  useBeforeUnload(dirty);

  // Closing with unsaved edits must be a deliberate choice.
  const requestClose = () => {
    if (busy) return;
    if (dirty && !globalThis.window.confirm("Discard the unsaved changes to this availability window?")) return;
    onClose();
  };

  const set = <K extends keyof WindowForm>(key: K, value: WindowForm[K]) =>
    setForm((current) => ({ ...current, [key]: value }));

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!form.locationId) {
      setError("Choose an active clinic location.");
      return;
    }
    if (form.end <= form.start) {
      setError("End time must be after start time.");
      return;
    }
    const slot = Number(form.slot);
    if (!Number.isInteger(slot) || slot < 10 || slot > 120) {
      setError("Slot length must be between 10 and 120 minutes.");
      return;
    }
    if (form.effectiveFrom && form.effectiveTo && form.effectiveTo < form.effectiveFrom) {
      setError("End date must be on or after the start date.");
      return;
    }

    const payload: AvailabilityPayload = {
      weekday: Number(form.weekday),
      start_time: form.start,
      end_time: form.end,
      slot_minutes: slot,
      consultation_type: form.consultationType,
      clinic_location_id: form.locationId,
      is_active: form.isActive,
      ...(form.effectiveFrom ? { effective_from: form.effectiveFrom } : {}),
      ...(form.effectiveTo ? { effective_to: form.effectiveTo } : {}),
    };

    setBusy(true);
    try {
      if (mode === "edit" && window) {
        await doctorApi.updateAvailability(window.id, payload);
        await onSaved("Availability window updated.");
      } else {
        await doctorApi.createAvailability(payload);
        await onSaved("Availability window added.");
      }
    } catch (err) {
      setError(messageFor(err, "The availability window could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-3" role="dialog" aria-modal="true" aria-label={mode === "edit" ? "Edit availability window" : "Add availability window"}>
      <button type="button" aria-label="Close" onClick={requestClose} className="modal-scrim absolute inset-0" />
      <div className="modal-zoom relative max-h-[90vh] w-full max-w-[560px] overflow-y-auto rounded-2xl border border-[#E6EFEE] bg-white p-4 shadow-pop dark:border-border dark:bg-surface sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-bold text-[#0F2D4A] dark:text-[#F4F8F5]">
              {mode === "edit" ? "Edit availability" : "Add availability"}
            </h2>
            <p className="mt-0.5 flex items-center gap-2 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">
              Slots are generated from this weekly window.
              {dirty ? (
                <span className="rounded-full bg-[#FFF6E5] px-2 py-[1px] text-[10.5px] font-semibold text-[#8A5A06] dark:bg-[#D98A0B]/20 dark:text-[#FCD34D]">
                  Unsaved changes
                </span>
              ) : null}
            </p>
          </div>
          <button type="button" onClick={requestClose} aria-label="Close dialog" className="grid h-8 w-8 place-items-center rounded-full text-[#5B6B7C] hover:bg-surface-hover dark:text-foreground-secondary">
            <X size={16} aria-hidden />
          </button>
        </div>

        <form onSubmit={submit} className="mt-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className={LABEL} htmlFor="av-weekday">Weekday</label>
              <SelectField
                id="av-weekday"
                label="Weekday"
                placeholder="Select a weekday"
                value={form.weekday}
                onChange={(value) => set("weekday", value)}
                height={40}
                radiusClassName="rounded-xl"
                triggerClassName="text-[12px]"
                options={WEEKDAYS.map((label, index) => ({ value: String(index), label }))}
              />
            </div>
            <div>
              <label className={LABEL} htmlFor="av-location">Clinic location</label>
              <SelectField
                id="av-location"
                label="Clinic location"
                placeholder="Choose a location"
                value={form.locationId}
                onChange={(value) => set("locationId", value)}
                height={40}
                radiusClassName="rounded-xl"
                triggerClassName="text-[12px]"
                options={locations.map((location) => ({
                  value: location.id,
                  label: `${location.name} — ${location.city}`,
                }))}
              />
            </div>
            <div>
              <label className={LABEL} htmlFor="av-start">Start time</label>
              <input id="av-start" type="time" value={form.start} onChange={(event) => set("start", event.target.value)} className={FIELD} required />
            </div>
            <div>
              <label className={LABEL} htmlFor="av-end">End time</label>
              <input id="av-end" type="time" value={form.end} onChange={(event) => set("end", event.target.value)} className={FIELD} required />
            </div>
            <div>
              <label className={LABEL} htmlFor="av-slot">Slot length (minutes)</label>
              <input id="av-slot" type="number" min={10} max={120} step={5} value={form.slot} onChange={(event) => set("slot", event.target.value)} className={FIELD} required />
            </div>
            <div>
              <label className={LABEL} htmlFor="av-type">Consultation type</label>
              <SelectField
                id="av-type"
                label="Consultation type"
                placeholder="Select a type"
                value={form.consultationType}
                onChange={(value) => set("consultationType", value as WindowForm["consultationType"])}
                height={40}
                radiusClassName="rounded-xl"
                triggerClassName="text-[12px]"
                options={CONSULTATION_TYPES.map((item) => ({ value: item.value, label: item.label }))}
              />
            </div>
            <div>
              <label className={LABEL} htmlFor="av-from">Effective from <span className="font-normal normal-case tracking-normal text-[#8A99A8]">(optional)</span></label>
              <input id="av-from" type="date" value={form.effectiveFrom} onChange={(event) => set("effectiveFrom", event.target.value)} className={FIELD} />
            </div>
            <div>
              <label className={LABEL} htmlFor="av-to">Effective to <span className="font-normal normal-case tracking-normal text-[#8A99A8]">(optional)</span></label>
              <input id="av-to" type="date" value={form.effectiveTo} onChange={(event) => set("effectiveTo", event.target.value)} className={FIELD} />
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-[11.5px] text-[#0F2D4A] dark:text-foreground">
            <input type="checkbox" checked={form.isActive} onChange={(event) => set("isActive", event.target.checked)} className="h-4 w-4 rounded border-[#DCEBE6] text-[#0A9189] focus:ring-[#0A9189]/30 dark:border-border" />
            Active — offer slots from this window
          </label>

          {error ? (
            <div role="alert" className="flex items-start gap-2 rounded-xl border border-[#F3C6CB] bg-[#FFF5F6] px-3 py-2.5 text-[11.5px] text-[#A11D27] dark:border-[#7F2A35] dark:bg-[#3A1D22] dark:text-[#FFD5DA]">
              <AlertCircle size={14} className="mt-[1px] shrink-0" aria-hidden />
              <span>{error}</span>
            </div>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button type="button" onClick={requestClose} disabled={busy} className="h-9 rounded-full px-4 text-[11.5px] font-semibold text-[#5B6B7C] hover:bg-surface-hover disabled:opacity-50 dark:text-foreground-secondary">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[#0A9189] px-4 text-[11.5px] font-semibold text-white transition hover:bg-[#087F78] disabled:cursor-not-allowed disabled:opacity-60 dark:bg-primary dark:text-primary-foreground dark:hover:bg-primary-hover">
              {busy ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Check size={13} aria-hidden />}
              {busy ? "Saving…" : mode === "edit" ? "Save changes" : "Add window"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function TimeOffSection({
  timeOff,
  onChanged,
}: {
  timeOff: ApiAvailability["timeOff"];
  onChanged: (message: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    if (!startsAt || !endsAt) {
      setError("Choose a start and end date/time.");
      return;
    }
    const start = new Date(startsAt);
    const end = new Date(endsAt);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
      setError("End date/time must be after the start.");
      return;
    }
    if (reason.length > 255) {
      setError("Reason must be 255 characters or fewer.");
      return;
    }

    setBusy(true);
    try {
      await doctorApi.createTimeOff({
        starts_at: start.toISOString(),
        ends_at: end.toISOString(),
        reason: reason.trim() || undefined,
      });
      setStartsAt("");
      setEndsAt("");
      setReason("");
      setOpen(false);
      await onChanged("Time off added.");
    } catch (err) {
      setError(messageFor(err, "Time off could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm("Remove this time-off period?")) return;
    try {
      await doctorApi.cancelTimeOff(id);
      await onChanged("Time off removed.");
    } catch (err) {
      setError(messageFor(err, "Time off could not be removed."));
    }
  };

  return (
    <section className={cn(CARD, "mt-3 overflow-hidden")}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EDF3F3] px-4 py-3 dark:border-border">
        <div>
          <h2 className="text-[13.5px] font-semibold text-[#0F2D4A] dark:text-[#F4F8F5]">Time off</h2>
          <p className="mt-0.5 text-[11px] text-[#5B6B7C] dark:text-foreground-secondary">
            Blocks booking for the selected period. Existing appointments are not cancelled automatically.
          </p>
        </div>
        <button
          type="button"
          onClick={() => { setError(null); setOpen((value) => !value); }}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#DCEBE6] px-3 text-[11px] font-semibold text-[#0F2D4A] transition hover:bg-surface-hover dark:border-border dark:text-foreground"
        >
          {open ? <X size={12} aria-hidden /> : <Plus size={12} aria-hidden />}
          {open ? "Close" : "Add time off"}
        </button>
      </div>

      {open ? (
        <form onSubmit={submit} className="border-b border-[#EDF3F3] px-4 py-3 dark:border-border">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className={LABEL} htmlFor="to-start">Starts</label>
              <input id="to-start" type="datetime-local" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} className={FIELD} required />
            </div>
            <div>
              <label className={LABEL} htmlFor="to-end">Ends</label>
              <input id="to-end" type="datetime-local" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} className={FIELD} required />
            </div>
            <div>
              <label className={LABEL} htmlFor="to-reason">Reason <span className="font-normal normal-case tracking-normal text-[#8A99A8]">(optional)</span></label>
              <input id="to-reason" type="text" maxLength={255} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Conference" className={FIELD} />
            </div>
          </div>
          {error ? <p role="alert" className="mt-2 text-[11px] text-[#A11D27] dark:text-[#FFD5DA]">{error}</p> : null}
          <div className="mt-2 flex justify-end">
            <button type="submit" disabled={busy} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#0A9189] px-3.5 text-[11px] font-semibold text-white disabled:opacity-60 dark:bg-primary dark:text-primary-foreground">
              {busy ? <Loader2 size={12} className="animate-spin" aria-hidden /> : <Check size={12} aria-hidden />}
              {busy ? "Saving…" : "Save time off"}
            </button>
          </div>
        </form>
      ) : null}

      {timeOff.length === 0 ? (
        <div className="px-4 py-8 text-center">
          <CalendarOff size={20} className="mx-auto text-[#8A99A8] dark:text-foreground-muted" aria-hidden />
          <p className="mt-1.5 text-[11.5px] text-[#5B6B7C] dark:text-foreground-secondary">No time-off periods scheduled.</p>
        </div>
      ) : (
        <ul className="divide-y divide-[#F1F6F5] dark:divide-border">
          {timeOff.map((item) => (
            <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <div className="min-w-0">
                <p className="text-[11.5px] font-semibold text-[#0F2D4A] dark:text-foreground">
                  {formatDateTime(item.startsAt)} → {formatDateTime(item.endsAt)}
                </p>
                <p className="text-[10.5px] text-[#5B6B7C] dark:text-foreground-secondary">{item.reason || "No reason provided"}</p>
              </div>
              <button
                type="button"
                onClick={() => void remove(item.id)}
                className="inline-flex h-7 items-center gap-1 rounded-full px-2.5 text-[10.5px] font-semibold text-[#9B2C3A] transition hover:bg-[#FDECEF] dark:text-[#FDA4AF] dark:hover:bg-[#E5484D]/15"
              >
                <Trash2 size={11} aria-hidden /> Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function formatDateTime(value: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
