/**
 * Centralised HTTP client for the Python Medical RAG service.
 *
 * This module is the ONLY place that knows how to speak to the RAG. It owns:
 *   base URL, endpoint paths, the shared service key, JSON serialisation,
 *   request correlation, the time budget, bounded retries, response shape
 *   validation and safe error normalisation.
 *
 * It owns nothing else. There is no doctor, no patient, no database, no audit
 * and no clinical decision here — `medicalRagService` does that. Keeping the
 * split strict is what makes the client reusable by the future OCR and Agent 1
 * workflows without dragging authorization along.
 *
 * Node 22 ships a global `fetch`; no HTTP dependency is added.
 */
const ragConfig = require("../config/ragConfig");

/** Document types the RAG contract accepts. Anything else is a defect, not a 400. */
const DOC_TYPES = new Set([
  "lab_result",
  "prescription",
  "radiology",
  "medical_report",
  "session_report",
]);

const SUMMARY_STATUSES = new Set(["ok", "no_records", "verification_failed"]);

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * A failure that came from (or on the way to) the RAG service.
 *
 * `code` is stable and safe to return to the browser. `upstreamStatus` is for
 * logs only. The message never contains a key, a URL with credentials, a
 * patient question or clinical text.
 */
class RagServiceError extends Error {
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
    this.name = "RagServiceError";
    this.code = code;
    this.upstreamStatus = upstreamStatus;
    this.retryAfterSeconds = retryAfterSeconds;
    this.operation = operation;
    this.requestId = requestId;
    this.transient = transient;
  }
}

/** 128 printable-ASCII characters, matching the service's own sanitiser. */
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
 * Map an upstream status to a stable client code.
 *
 * 401 is deliberately NOT treated as "the doctor is signed out": it means this
 * backend's service key is wrong, which is an operator problem (502), not a
 * user-session problem.
 */
function classifyStatus(status, upstreamCode) {
  if (status === 400) {
    return { code: "rag_invalid_request", message: "The RAG service rejected the request payload.", transient: false };
  }
  if (status === 401 || status === 403) {
    return {
      code: "rag_unauthorized",
      message: "The Medical AI service rejected this backend's credentials.",
      transient: false,
    };
  }
  if (status === 413) {
    return { code: "rag_document_too_large", message: "The document is too large for the Medical AI service.", transient: false };
  }
  if (status === 429) {
    return { code: "rag_busy", message: "The Medical AI service is busy. Please retry shortly.", transient: true };
  }
  if (status === 503 && upstreamCode === "model_mismatch") {
    // Retrying cannot fix a model/collection mismatch; it needs an operator.
    return {
      code: "rag_model_mismatch",
      message: "The Medical AI index was built with different embedding models and cannot serve requests.",
      transient: false,
    };
  }
  if (status === 504 && upstreamCode === "query_timeout") return { code: "rag_timeout", message: "The Medical AI request exceeded its processing deadline.", transient: true };
  if (status >= 500) {
    return { code: "rag_unavailable", message: "The Medical AI service is temporarily unavailable.", transient: true };
  }
  return { code: "rag_unavailable", message: "The Medical AI service returned an unexpected response.", transient: false };
}

/* ------------------------------------------------------------------ */
/* Response validation                                                */
/* ------------------------------------------------------------------ */

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function invalidResponse(operation, reason, requestId) {
  return new RagServiceError({
    code: "rag_bad_response",
    message: "The Medical AI service returned an unexpected response.",
    operation,
    requestId,
    transient: false,
    // `reason` names a field, never a value: safe for logs.
    ...{ upstreamStatus: 200, field: reason },
  });
}

function validateSource(source, operation, requestId) {
  if (!isObject(source)) throw invalidResponse(operation, "sources[]", requestId);
  if (typeof source.document_id !== "string" || !source.document_id.trim() || source.document_id.length > 128) {
    throw invalidResponse(operation, "sources[].document_id", requestId);
  }
  if (!DOC_TYPES.has(source.doc_type)) throw invalidResponse(operation, "sources[].doc_type", requestId);
  if (source.doc_date !== null && source.doc_date !== undefined && typeof source.doc_date !== "string") {
    throw invalidResponse(operation, "sources[].doc_date", requestId);
  }
  if (typeof source.reference_snippet !== "string") {
    throw invalidResponse(operation, "sources[].reference_snippet", requestId);
  }
  return {
    documentId: source.document_id,
    docType: source.doc_type,
    // The contract promises YYYY-MM-DD; a malformed value is dropped rather
    // than shown as if it were a real clinical date.
    docDate:
      typeof source.doc_date === "string" && ISO_DATE.test(source.doc_date) ? source.doc_date : null,
    referenceSnippet: source.reference_snippet,
    ...(typeof source.index_version === "string" ? { indexVersion: source.index_version } : {}),
  };
}

function validateAskResponse(body, operation, requestId) {
  if (!isObject(body)) throw invalidResponse(operation, "body", requestId);
  if (typeof body.answer !== "string") throw invalidResponse(operation, "answer", requestId);
  if (!Array.isArray(body.sources)) throw invalidResponse(operation, "sources", requestId);
  return {
    answer: body.answer,
    sources: body.sources.map((source) => validateSource(source, operation, requestId)),
  };
}

function validateSummaryResponse(body, operation, requestId) {
  if (!isObject(body)) throw invalidResponse(operation, "body", requestId);
  if (!SUMMARY_STATUSES.has(body.status)) throw invalidResponse(operation, "status", requestId);
  if (typeof body.message !== "string") throw invalidResponse(operation, "message", requestId);
  const sections = Array.isArray(body.sections) ? body.sections : null;
  if (!sections) throw invalidResponse(operation, "sections", requestId);
  const sources = Array.isArray(body.sources) ? body.sources : null;
  if (!sources) throw invalidResponse(operation, "sources", requestId);

  return {
    status: body.status,
    message: body.message,
    sections: sections.map((section) => {
      if (!isObject(section) || typeof section.key !== "string" || typeof section.content !== "string") {
        throw invalidResponse(operation, "sections[]", requestId);
      }
      const sectionSources = Array.isArray(section.sources) ? section.sources : [];
      return {
        key: section.key,
        title: typeof section.title === "string" ? section.title : section.key,
        content: section.content,
        sources: sectionSources.map((source) => validateSource(source, operation, requestId)),
      };
    }),
    sources: sources.map((source) => validateSource(source, operation, requestId)),
  };
}

function validateIngestResponse(body, operation, requestId) {
  if (!isObject(body)) throw invalidResponse(operation, "body", requestId);
  if (typeof body.document_id !== "string" || !body.document_id) {
    throw invalidResponse(operation, "document_id", requestId);
  }
  // The only accepted state is the documented 202 body. A service that answers
  // "indexed" here would be lying about an asynchronous pipeline.
  if (body.status !== "processing") throw invalidResponse(operation, "status", requestId);
  return { documentId: body.document_id, status: "processing" };
}

/** Terminal states the Backend is allowed to act on. */
const DOCUMENT_STATUSES = new Set(["processing", "indexed", "failed", "deleted"]);

function validateDocumentStatus(body, operation, requestId) {
  if (!isObject(body)) throw invalidResponse(operation, "body", requestId);
  if (typeof body.document_id !== "string" || !body.document_id) {
    throw invalidResponse(operation, "document_id", requestId);
  }
  if (!DOCUMENT_STATUSES.has(body.status)) {
    throw invalidResponse(operation, "status", requestId);
  }
  if (typeof body.patient_id !== "string" || !body.patient_id) {
    throw invalidResponse(operation, "patient_id", requestId);
  }
  return {
    patientId: body.patient_id,
    documentId: body.document_id,
    status: body.status,
    version: typeof body.version === "string" ? body.version : null,
    errorCode: typeof body.error_code === "string" ? body.error_code : null,
    updatedAt: typeof body.updated_at === "string" ? body.updated_at : null,
  };
}

function validateDocumentDelete(body, operation, requestId) {
  if (!isObject(body)) throw invalidResponse(operation, "body", requestId);
  if (body.status !== "deleted") throw invalidResponse(operation, "status", requestId);
  return {
    documentId: typeof body.document_id === "string" ? body.document_id : null,
    status: "deleted",
    alreadyDeleted: body.already_deleted === true,
    existed: body.existed === true,
  };
}

function validateHealthResponse(body, operation, requestId) {
  if (!isObject(body) || typeof body.status !== "string") {
    throw invalidResponse(operation, "status", requestId);
  }
  return { status: body.status, service: typeof body.service === "string" ? body.service : null };
}

/* ------------------------------------------------------------------ */
/* Client                                                             */
/* ------------------------------------------------------------------ */

function createRagClient({
  config = ragConfig,
  fetchImpl = globalThis.fetch,
  logger = console,
  now = () => Date.now(),
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
} = {}) {
  function ensureConfigured(operation) {
    if (!config.baseUrl || !config.apiKey) {
      throw new RagServiceError({
        code: "rag_not_configured",
        message: "The Medical AI service is not configured on this server.",
        operation,
        transient: false,
      });
    }
  }

  /**
   * One HTTP round trip with an overall deadline.
   *
   * `budgetMs` covers EVERY attempt, so a retry can never double the time a
   * doctor waits. A timed-out attempt that consumed the budget simply ends the
   * operation.
   */
  async function send(operation, path, { body, timeoutMs, retries, validate, requestId, method }) {
    ensureConfigured(operation);
    // GET/DELETE carry no body; POST does. Anything else would be a new
    // convention, so it is not allowed silently.
    const httpMethod = method || (body === undefined ? "GET" : "POST");

    const url = `${config.baseUrl}${path}`;
    const deadline = now() + timeoutMs;
    let attempt = 0;
    let lastError = null;

    while (attempt <= retries) {
      attempt += 1;
      const remaining = deadline - now();
      if (remaining <= 0) {
        lastError =
          lastError ||
          new RagServiceError({
            code: "rag_timeout",
            message: "The Medical AI service did not respond in time.",
            operation,
            requestId,
            transient: true,
          });
        break;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), remaining);
      const startedAt = now();

      try {
        const response = await fetchImpl(url, {
          method: httpMethod,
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
          const mapped = classifyStatus(response.status, upstreamCode);
          lastError = new RagServiceError({
            code: mapped.code,
            message: mapped.message,
            upstreamStatus: response.status,
            retryAfterSeconds: parseRetryAfter(response.headers?.get?.("retry-after")),
            operation,
            requestId,
            transient: mapped.transient,
          });

          const canRetry = mapped.transient && attempt <= retries;
          if (!canRetry) throw lastError;

          const wait = Math.min(
            lastError.retryAfterSeconds != null
              ? lastError.retryAfterSeconds * 1000
              : config.retryBaseDelayMs * attempt,
            Math.max(0, deadline - now())
          );
          logger.warn?.(
            `[ragClient] ${operation} upstream ${response.status} attempt ${attempt}/${retries + 1}; retrying in ${wait}ms`
          );
          await sleep(wait);
          continue;
        }

        if (parsed === null) {
          throw invalidResponse(operation, "json", requestId);
        }

        const value = validate(parsed, operation, requestId);
        return { value, attempts: attempt, durationMs: now() - startedAt };
      } catch (err) {
        if (err instanceof RagServiceError) {
          // Non-transient errors were already thrown above; a transient one
          // only reaches here when retries are exhausted.
          lastError = err;
          if (!err.transient || attempt > retries) throw err;
          await sleep(Math.min(config.retryBaseDelayMs * attempt, Math.max(0, deadline - now())));
          continue;
        }

        const aborted = err?.name === "AbortError";
        lastError = new RagServiceError({
          code: aborted ? "rag_timeout" : "rag_unavailable",
          message: aborted
            ? "The Medical AI service did not respond in time."
            : "The Medical AI service is temporarily unavailable.",
          operation,
          requestId,
          transient: true,
        });

        logger.warn?.(
          `[ragClient] ${operation} ${aborted ? "timeout" : "network_error"} attempt ${attempt}/${retries + 1}`
        );

        if (attempt > retries) throw lastError;
        await sleep(Math.min(config.retryBaseDelayMs * attempt, Math.max(0, deadline - now())));
      } finally {
        clearTimeout(timer);
      }
    }

    throw (
      lastError ||
      new RagServiceError({
        code: "rag_unavailable",
        message: "The Medical AI service is temporarily unavailable.",
        operation,
        requestId,
        transient: true,
      })
    );
  }

  return {
    /** Liveness only. A 200 here does NOT prove Qdrant, models or providers work. */
    async getHealth({ requestId } = {}) {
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
        const text = await response.text();
        let parsed = null;
        try {
          parsed = text ? JSON.parse(text) : null;
        } catch {
          parsed = null;
        }
        if (!response.ok) {
          const mapped = classifyStatus(response.status, null);
          throw new RagServiceError({
            code: mapped.code,
            message: mapped.message,
            upstreamStatus: response.status,
            operation: "health",
            requestId: id,
            transient: mapped.transient,
          });
        }
        return validateHealthResponse(parsed, "health", id);
      } catch (err) {
        if (err instanceof RagServiceError) throw err;
        throw new RagServiceError({
          code: err?.name === "AbortError" ? "rag_timeout" : "rag_unavailable",
          message: "The Medical AI service is unreachable.",
          operation: "health",
          requestId: id,
          transient: true,
        });
      } finally {
        clearTimeout(timer);
      }
    },

    /** 202 Accepted. Never interpret this as "indexed". */
    async ingestDocument(payload, { requestId } = {}) {
      const { value } = await send("ingest", "/rag/ingest", {
        body: payload,
        timeoutMs: config.timeoutMs,
        retries: config.ingestRetries,
        requestId: safeRequestId(requestId),
        validate: validateIngestResponse,
      });
      return value;
    },

    async askQuestion(payload, { requestId, retries = config.readRetries } = {}) {
      const { value, attempts, durationMs } = await send("ask", "/rag/ask", {
        body: payload,
        timeoutMs: config.timeoutMs,
        retries,
        requestId: safeRequestId(requestId),
        validate: validateAskResponse,
      });
      return { ...value, attempts, durationMs };
    },

    /**
     * Real indexing state for one document.
     *
     * 404 is a legitimate answer (the document is unknown to this patient), so
     * it is returned as a state rather than thrown: the worker must be able to
     * distinguish "not there" from "the service is down".
     */
    async getDocumentStatus({ patientId, documentId }, { requestId } = {}) {
      const path =
        `/rag/documents/${encodeURIComponent(documentId)}/status` +
        `?patient_id=${encodeURIComponent(patientId)}`;
      try {
        const { value } = await send("documentStatus", path, {
          method: "GET",
          timeoutMs: config.statusTimeoutMs,
          retries: 0,
          requestId: safeRequestId(requestId),
          validate: validateDocumentStatus,
        });
        return value;
      } catch (err) {
        if (err instanceof RagServiceError && err.upstreamStatus === 404) {
          return { patientId, documentId, status: "not_found" };
        }
        throw err;
      }
    },

    /** Revoke one document's vectors. Idempotent upstream. */
    async deleteDocument({ patientId, documentId }, { requestId } = {}) {
      const path =
        `/rag/documents/${encodeURIComponent(documentId)}` +
        `?patient_id=${encodeURIComponent(patientId)}`;
      const { value } = await send("documentDelete", path, {
        method: "DELETE",
        timeoutMs: config.timeoutMs,
        retries: config.readRetries,
        requestId: safeRequestId(requestId),
        validate: validateDocumentDelete,
      });
      return value;
    },

    async getPatientSummary(payload, { requestId } = {}) {
      const { value, attempts, durationMs } = await send("summary", "/rag/patient-summary", {
        body: payload,
        timeoutMs: config.timeoutMs,
        retries: config.readRetries,
        requestId: safeRequestId(requestId),
        validate: validateSummaryResponse,
      });
      return { ...value, attempts, durationMs };
    },
  };
}

module.exports = {
  createRagClient,
  RagServiceError,
  DOC_TYPES,
  SUMMARY_STATUSES,
  // Shared singleton: one client, one configuration, one retry policy.
  ...createRagClient(),
};
