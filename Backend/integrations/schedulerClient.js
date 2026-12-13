/**
 * Centralised HTTP client for the Python AI Scheduling Agent.
 *
 * The only module that knows how to talk to the Scheduler. It owns the base
 * URL, the internal service key, correlation ids, the time budget, bounded
 * retries and response-shape validation.
 *
 * It owns nothing else: no database, no authorisation, no booking, no clinical
 * interpretation. `aiSchedulingService` decides *whether* a batch may run and
 * what to do with the recommendation.
 *
 * Node 22 ships a global `fetch`; no HTTP dependency is added.
 */
const schedulerConfig = require("../config/schedulerConfig");

const STATUS_CODES = new Set([
  "proposed",
  "moved_up",
  "review_required",
  "after_estimated_wait",
  "waiting_list",
  "emergency_escalation",
]);

/** Outcomes that must never carry an appointment time. */
const NO_SLOT_STATUSES = new Set(["waiting_list", "emergency_escalation"]);

/**
 * A failure that came from (or on the way to) the Scheduler.
 * `code` is stable and safe to return to the browser.
 */
class SchedulerError extends Error {
  constructor({
    code,
    message,
    upstreamStatus = null,
    retryAfterSeconds = null,
    operation = null,
    requestId = null,
    transient = false,
  }) {
    super(message);
    this.name = "SchedulerError";
    this.code = code;
    this.upstreamStatus = upstreamStatus;
    this.retryAfterSeconds = retryAfterSeconds;
    this.operation = operation;
    this.requestId = requestId;
    this.transient = transient;
  }
}

function safeRequestId(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > 128) return null;
  for (const char of text) {
    const code = char.charCodeAt(0);
    if (code < 0x21 || code > 0x7e) return null;
  }
  return text;
}

function parseRetryAfter(value) {
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const at = Date.parse(value);
  if (!Number.isNaN(at)) {
    const delta = Math.ceil((at - Date.now()) / 1000);
    return delta > 0 ? delta : 0;
  }
  return null;
}

/**
 * Map an upstream status/code to a stable client code.
 * A 401 means THIS backend's service key is wrong (an operator problem), never
 * that the receptionist is signed out.
 */
function classify(status, upstreamCode) {
  if (status === 400 || status === 422) {
    return {
      code: "scheduler_invalid_request",
      message: "The scheduling service rejected the request payload.",
      transient: false,
    };
  }
  if (status === 401 || status === 403) {
    return {
      code: "scheduler_unauthorized",
      message: "The scheduling service rejected this backend's credentials.",
      transient: false,
    };
  }
  if (status === 429) {
    return {
      code: "scheduler_rate_limited",
      message: "The scheduling service is busy. Please retry shortly.",
      transient: true,
    };
  }
  if (status === 504) {
    return {
      code: "scheduler_timeout",
      message: "The scheduling service timed out.",
      transient: true,
    };
  }
  if (upstreamCode === "provider_error" || upstreamCode === "invalid_model_output") {
    return {
      code: "scheduler_provider_error",
      message: "The triage provider could not classify the requests.",
      transient: false,
    };
  }
  if (status >= 500) {
    return {
      code: "scheduler_unavailable",
      message: "The scheduling service is temporarily unavailable.",
      transient: true,
    };
  }
  return {
    code: "scheduler_unavailable",
    message: "The scheduling service returned an unexpected response.",
    transient: false,
  };
}

/* ------------------------------------------------------------------ */
/* Response validation                                                */
/* ------------------------------------------------------------------ */

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function badResponse(operation, field, requestId) {
  return new SchedulerError({
    code: "scheduler_invalid_response",
    message: "The scheduling service returned an unexpected response.",
    operation,
    requestId,
    upstreamStatus: 200,
    // Field name only: never a value.
    ...{ field },
  });
}

function parseInstant(value) {
  if (typeof value !== "string") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function validateScheduleRow(row, operation, requestId) {
  if (!isObject(row)) throw badResponse(operation, "schedule[]", requestId);

  if (!Number.isInteger(row.rank) || row.rank < 1) throw badResponse(operation, "rank", requestId);
  if (row.patient_id === undefined || row.patient_id === null) {
    throw badResponse(operation, "patient_id", requestId);
  }
  if (!Number.isInteger(row.level) || row.level < 1 || row.level > 5) {
    throw badResponse(operation, "level", requestId);
  }
  if (!STATUS_CODES.has(row.status_code)) throw badResponse(operation, "status_code", requestId);
  if (typeof row.needs_human_review !== "boolean") {
    throw badResponse(operation, "needs_human_review", requestId);
  }

  const bookedAt = parseInstant(row.booked_at);
  if (!bookedAt) throw badResponse(operation, "booked_at", requestId);

  const appointment = row.appointment === null ? null : parseInstant(row.appointment);
  if (row.appointment !== null && !appointment) throw badResponse(operation, "appointment", requestId);

  // A waiting-list or escalation outcome must never carry an invented slot.
  if (NO_SLOT_STATUSES.has(row.status_code) && appointment !== null) {
    throw badResponse(operation, "appointment_for_no_slot_status", requestId);
  }
  if (!NO_SLOT_STATUSES.has(row.status_code) && appointment === null) {
    throw badResponse(operation, "missing_appointment", requestId);
  }

  const latestSafe = row.latest_safe_slot === null || row.latest_safe_slot === undefined
    ? null
    : parseInstant(row.latest_safe_slot);
  if (row.latest_safe_slot !== null && row.latest_safe_slot !== undefined && !latestSafe) {
    throw badResponse(operation, "latest_safe_slot", requestId);
  }

  return {
    rank: row.rank,
    patientId: String(row.patient_id),
    patient: typeof row.patient === "string" ? row.patient : null,
    level: row.level,
    bookedAt,
    appointment,
    statusCode: row.status_code,
    status: typeof row.status === "string" ? row.status : row.status_code,
    reason: typeof row.reason === "string" ? row.reason : "",
    redFlags: Array.isArray(row.red_flags) ? row.red_flags.filter((f) => typeof f === "string") : [],
    score: typeof row.score === "number" && Number.isFinite(row.score) ? row.score : null,
    maxSafeWaitHours: Number.isInteger(row.max_safe_wait_hours) ? row.max_safe_wait_hours : null,
    latestSafeSlot: latestSafe,
    needsHumanReview: row.needs_human_review,
  };
}

function validateScheduleResponse(body, operation, requestId) {
  if (!isObject(body)) throw badResponse(operation, "body", requestId);
  const generatedAt = parseInstant(body.generated_at);
  if (!generatedAt) throw badResponse(operation, "generated_at", requestId);
  if (!Array.isArray(body.schedule)) throw badResponse(operation, "schedule", requestId);

  const rows = body.schedule.map((row) => validateScheduleRow(row, operation, requestId));

  // Structural invariants that do not depend on the caller's request set.
  const ranks = new Set();
  const ids = new Set();
  const assigned = new Set();
  for (const row of rows) {
    if (ranks.has(row.rank)) throw badResponse(operation, "duplicate_rank", requestId);
    ranks.add(row.rank);
    if (ids.has(row.patientId)) throw badResponse(operation, "duplicate_patient_id", requestId);
    ids.add(row.patientId);
    if (row.appointment) {
      const key = row.appointment.toISOString();
      if (assigned.has(key)) throw badResponse(operation, "duplicate_appointment", requestId);
      assigned.add(key);
    }
  }

  return { generatedAt, rows };
}

/* ------------------------------------------------------------------ */
/* Client                                                             */
/* ------------------------------------------------------------------ */

function createSchedulerClient({
  config = schedulerConfig,
  fetchImpl = globalThis.fetch,
  logger = console,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  function ensureConfigured(operation) {
    if (!config.baseUrl || !config.apiKey) {
      throw new SchedulerError({
        code: "scheduler_not_configured",
        message: "The scheduling service is not configured on this server.",
        operation,
      });
    }
  }

  async function send(operation, pathName, { body, timeoutMs, retries, requestId }) {
    ensureConfigured(operation);

    const url = `${config.baseUrl}${pathName}`;
    const deadline = now() + timeoutMs;
    let attempt = 0;
    let lastError = null;

    while (attempt <= retries) {
      attempt += 1;
      const remaining = deadline - now();
      if (remaining <= 0) {
        lastError =
          lastError ||
          new SchedulerError({
            code: "scheduler_timeout",
            message: "The scheduling service did not respond in time.",
            operation,
            requestId,
            transient: true,
          });
        break;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), remaining);

      try {
        const response = await fetchImpl(url, {
          method: body === undefined ? "GET" : "POST",
          headers: {
            Accept: "application/json",
            ...(body === undefined ? {} : { "Content-Type": "application/json" }),
            "X-API-Key": config.apiKey,
            ...(requestId ? { "X-Request-ID": requestId } : {}),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: controller.signal,
        });

        const text = await response.text();
        let parsed = null;
        if (text) {
          try {
            parsed = JSON.parse(text);
          } catch {
            parsed = null;
          }
        }

        if (!response.ok) {
          const upstreamCode =
            isObject(parsed) && isObject(parsed.error) && typeof parsed.error.code === "string"
              ? parsed.error.code
              : null;
          const mapped = classify(response.status, upstreamCode);
          lastError = new SchedulerError({
            code: mapped.code,
            message: mapped.message,
            upstreamStatus: response.status,
            retryAfterSeconds: parseRetryAfter(response.headers?.get?.("retry-after")),
            operation,
            requestId,
            transient: mapped.transient,
          });
          if (!mapped.transient || attempt > retries) throw lastError;

          const wait = Math.min(
            lastError.retryAfterSeconds != null
              ? lastError.retryAfterSeconds * 1000
              : config.retryBaseDelayMs * attempt,
            Math.max(0, deadline - now())
          );
          logger.warn?.(`[schedulerClient] ${operation} upstream ${response.status}; retrying in ${wait}ms`);
          await sleep(wait);
          continue;
        }

        if (parsed === null) throw badResponse(operation, "json", requestId);
        return parsed;
      } catch (err) {
        if (err instanceof SchedulerError) {
          lastError = err;
          if (!err.transient || attempt > retries) throw err;
          await sleep(Math.min(config.retryBaseDelayMs * attempt, Math.max(0, deadline - now())));
          continue;
        }
        const aborted = err?.name === "AbortError";
        lastError = new SchedulerError({
          code: aborted ? "scheduler_timeout" : "scheduler_unavailable",
          message: aborted
            ? "The scheduling service did not respond in time."
            : "The scheduling service is temporarily unavailable.",
          operation,
          requestId,
          transient: true,
        });
        logger.warn?.(`[schedulerClient] ${operation} ${aborted ? "timeout" : "network_error"} attempt ${attempt}`);
        if (attempt > retries) throw lastError;
        await sleep(Math.min(config.retryBaseDelayMs * attempt, Math.max(0, deadline - now())));
      } finally {
        clearTimeout(timer);
      }
    }

    throw lastError;
  }

  return {
    /** Liveness only. */
    async health({ requestId } = {}) {
      ensureConfigured("health");
      const id = safeRequestId(requestId);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), config.healthTimeoutMs);
      try {
        const response = await fetchImpl(`${config.baseUrl}/health`, {
          method: "GET",
          headers: { Accept: "application/json", ...(id ? { "X-Request-ID": id } : {}) },
          signal: controller.signal,
        });
        if (!response.ok) {
          const mapped = classify(response.status, null);
          throw new SchedulerError({
            code: mapped.code,
            message: mapped.message,
            upstreamStatus: response.status,
            operation: "health",
            requestId: id,
            transient: mapped.transient,
          });
        }
        const body = await response.json().catch(() => null);
        return { status: isObject(body) && typeof body.status === "string" ? body.status : "unknown" };
      } catch (err) {
        if (err instanceof SchedulerError) throw err;
        throw new SchedulerError({
          code: err?.name === "AbortError" ? "scheduler_timeout" : "scheduler_unavailable",
          message: "The scheduling service is unreachable.",
          operation: "health",
          requestId: id,
          transient: true,
        });
      } finally {
        clearTimeout(timer);
      }
    },

    /** Configuration readiness (authenticated). Never calls the provider. */
    async readiness({ requestId } = {}) {
      const id = safeRequestId(requestId);
      const body = await send("readiness", "/ready", {
        timeoutMs: config.healthTimeoutMs,
        retries: 0,
        requestId: id,
      });
      return isObject(body) ? body : {};
    },

    /**
     * One batch. Returns validated rows, or throws.
     *
     * `timeoutMs` and `retries` are overridable so the booking-time single-case
     * triage can use a short, bounded budget instead of the batch budget.
     */
    async generateSchedule(payload, { requestId, timeoutMs = config.timeoutMs, retries = config.readRetries } = {}) {
      const id = safeRequestId(requestId);
      const body = await send("schedule", "/schedule", {
        body: payload,
        timeoutMs,
        retries,
        requestId: id,
      });
      return validateScheduleResponse(body, "schedule", id);
    },
  };
}

module.exports = {
  createSchedulerClient,
  SchedulerError,
  STATUS_CODES,
  NO_SLOT_STATUSES,
  ...createSchedulerClient(),
};
