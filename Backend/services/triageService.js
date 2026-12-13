/**
 * Booking-time emergency triage.
 *
 * One question only: is THIS case a Level-1 emergency that must be shown to the
 * patient immediately, before the normal staff workflow runs?
 *
 * This is deliberately NOT a scheduling run:
 *   - it writes no appointment_scheduling_runs/results row,
 *   - it proposes no slot and books nothing,
 *   - it never blocks or rolls back the appointment request,
 *   - it has a short, hard timeout.
 *
 * The Python agent's classification prompt and model are reused unchanged. The
 * request is a normal `/schedule` call with one patient and an EMPTY slot list,
 * which the agent already supports (freedate defaults to []). A waiting-list
 * result is therefore expected and is not treated as an emergency.
 *
 * Absence of a Level-1 result is never evidence that the patient is safe.
 */
const crypto = require("crypto");
const schedulerConfig = require("../config/schedulerConfig");
const schedulerClient = require("../integrations/schedulerClient");

/** Bounded so a slow provider cannot hold the booking response open. */
const TRIAGE_TIMEOUT_MS = 4_000;

/** Same ceiling the Python service enforces for one case. */
const CASE_MAX_CHARS = 2_000;

const EMERGENCY_MESSAGE =
  "Seek emergency care now. Call an ambulance (123) or go to the nearest emergency department. Do not wait for this appointment.";

function cleanCase(value) {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, CASE_MAX_CHARS);
}

/**
 * Best-effort triage of one booking request.
 *
 * Always resolves; never throws. The caller must treat `emergency` as optional
 * and keep the ordinary booking result regardless of this outcome.
 *
 * @returns {Promise<{emergency: {level:number,message:string}|null, status:string, code?:string}>}
 */
async function triageOne({ caseText, requestId } = {}) {
  const text = cleanCase(caseText);
  if (!text) return { emergency: null, status: "skipped", code: "no_narrative" };

  // Same two gates as batch scheduling: the deployment switch and the
  // clinical-governance switch for real patient text.
  if (!schedulerConfig.isAvailable()) {
    return { emergency: null, status: "unavailable", code: "scheduler_not_configured" };
  }
  if (!schedulerConfig.allowRealPatients) {
    return { emergency: null, status: "unavailable", code: "real_patients_not_approved" };
  }

  const id = requestId || crypto.randomUUID();
  const payload = {
    patients: [
      {
        id: "booking",
        name: "Patient 1",
        case: text,
        filldate: new Date().toISOString(),
      },
    ],
    // No slots: this call only asks for the urgency classification.
    freedate: [],
    now: new Date().toISOString(),
  };

  try {
    const rows = await schedulerClient.generateSchedule(payload, {
      requestId: id,
      timeoutMs: TRIAGE_TIMEOUT_MS,
      retries: 0,
    });
    const row = Array.isArray(rows) ? rows[0] : null;
    if (!row || typeof row.level !== "number") {
      return { emergency: null, status: "unavailable", code: "invalid_output" };
    }
    if (row.level === 1) {
      return {
        emergency: { level: 1, message: EMERGENCY_MESSAGE },
        status: "level_1",
      };
    }
    return { emergency: null, status: "classified", code: `level_${row.level}` };
  } catch (err) {
    // Never surface provider detail, and never fail the booking.
    return {
      emergency: null,
      status: "unavailable",
      code: err && err.code ? String(err.code).slice(0, 60) : "provider_unavailable",
    };
  }
}

module.exports = { triageOne, TRIAGE_TIMEOUT_MS, EMERGENCY_MESSAGE, CASE_MAX_CHARS };
