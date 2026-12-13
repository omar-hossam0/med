/**
 * Centralized error handling middleware for Medora Backend.
 * Ensures internal database details, stack traces, and secrets are never exposed to clients.
 */
function errorHandler(err, req, res, next) {
  // If response has already started streaming, delegate to default Express handler
  if (res.headersSent) {
    return next(err);
  }

  const statusCode = err.statusCode || err.status || 500;
  const isClientError = statusCode >= 400 && statusCode < 500;

  // The JSON parser can quote part of a password. Unexpected driver errors
  // and query strings can contain credentials too. Keep deliberate validation
  // errors intact and never copy provider fields or headers on these failures.
  const recordingRoute = /^\/api\/doctor\/consultations\/[^/?]+\/recordings(?:[/?]|$)/i.test(req.originalUrl);
  if (recordingRoute && (statusCode >= 500 || err.type === "entity.parse.failed")) {
    const known = ["transcription_disabled", "recording_capacity"].includes(err.code);
    if (statusCode >= 500 && !known) console.error("[recording] Request failed", req.method, statusCode);
    return res.status(statusCode).json({
      code: known ? err.code : isClientError ? "validation_error" : "recording_service_error",
      message: known ? "Recording transfer is unavailable. Manual transcription is available." : "Recording request failed.",
    });
  }
  const agentRoute = /^\/api\/internal\/agents(?:[/?]|$)/i.test(req.originalUrl);
  if (agentRoute && (statusCode >= 500 || err.type === "entity.parse.failed")) {
    const disabled = ["service_auth_failed", "dispatch_paused"].includes(err.code);
    if (statusCode >= 500) console.error("[agents] Request failed", req.method, statusCode);
    return res.status(statusCode).json({
      code: disabled ? err.code : isClientError ? "validation_error" : "agent_service_error",
      message: disabled ? "Internal agent service is disabled." : "Agent request failed.",
    });
  }
  const identityRoute = /^\/api\/(?:auth|admin\/users|staff\/patients)(?:[/?]|$)/i.test(req.originalUrl);
  if (identityRoute && err.type === "entity.parse.failed") {
    return res.status(400).json({ error: "Bad Request", message: "Invalid JSON request." });
  }
  if (identityRoute && statusCode >= 500) {
    console.error("[identity] Request failed", req.method, statusCode);
    return res.status(statusCode).json({
      error: "Internal Server Error",
      message: "An unexpected error occurred. Please try again later.",
    });
  }

  // Log server errors internally (do not print client credentials)
  if (statusCode >= 500) {
    console.error(`[Server Error] ${req.method} ${req.originalUrl}:`, err.message);
  }

  // Provide a safe, human-readable response
  const response = {
    error: err.name || (isClientError ? "Client Error" : "Internal Server Error"),
    message: isClientError
      ? err.message
      : "An unexpected error occurred. Please try again later.",
  };

  // Stable machine-readable code for deliberate errors, so clients never have
  // to match on English text.
  if (err.code && typeof err.code === "string") {
    response.code = err.code;
  }

  // Optional validation errors array
  if (err.errors && Array.isArray(err.errors)) {
    response.errors = err.errors;
  }

  // Deliberate response headers (e.g. Retry-After on a temporarily busy
  // dependency). Only set for errors that asked for them; nothing is inferred.
  if (err.headers && typeof err.headers === "object") {
    for (const [name, value] of Object.entries(err.headers)) {
      if (value === undefined || value === null) continue;
      res.setHeader(name, String(value));
    }
  }

  res.status(statusCode).json(response);
}

module.exports = errorHandler;
