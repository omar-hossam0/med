const rateLimit = require("express-rate-limit");

/**
 * Login ceiling.
 *
 * Production is always strict (10 per 15 minutes). A developer who is repeatedly
 * signing in against a local database can opt into a higher ceiling, but ONLY
 * with both conditions true:
 *   NODE_ENV !== "production"  AND  AUTH_DEV_RATE_LIMIT=true
 *
 * The override is therefore impossible to inherit accidentally in a deployment,
 * and no client-controlled header can change it.
 */
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const PRODUCTION_LOGIN_MAX = 10;
const DEVELOPMENT_LOGIN_MAX = 100;

function devLoginOverrideEnabled(env = process.env) {
  return env.NODE_ENV !== "production" && String(env.AUTH_DEV_RATE_LIMIT || "").toLowerCase() === "true";
}

function loginMax(env = process.env) {
  if (!devLoginOverrideEnabled(env)) return PRODUCTION_LOGIN_MAX;
  const configured = Number(env.AUTH_LOGIN_RATE_LIMIT_MAX);
  if (!Number.isInteger(configured) || configured < 1 || configured > 1000) {
    return DEVELOPMENT_LOGIN_MAX;
  }
  return configured;
}

/**
 * Rate limiter for authentication login endpoint.
 * Restricts multiple failed attempts within a 15-minute window.
 */
const loginRateLimiter = rateLimit({
  windowMs: LOGIN_WINDOW_MS,
  max: loginMax(),
  standardHeaders: true, // Return rate limit info in `RateLimit-*` headers
  legacyHeaders: false, // Disable `X-RateLimit-*` headers
  message: {
    error: "Too Many Requests",
    message: "Too many login attempts. Please wait 15 minutes before trying again.",
  },
  skipSuccessfulRequests: false,
});

/**
 * Rate limiter for administrative mutations (provisioning, status changes,
 * invitations). The admin surface is small and deliberate, so the ceiling is
 * generous but finite.
 */
const adminActionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too Many Requests",
    message: "Too many administrative changes. Please wait before trying again.",
  },
});

/**
 * Rate limiter for the public activation endpoint, which consumes a token and
 * hashes a password on every call.
 */
const activationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too Many Requests",
    message: "Too many activation attempts. Please wait 15 minutes before trying again.",
  },
});

/**
 * Account-security mutations (password change, session revocation, sign-out of
 * all devices). Every call verifies a password or invalidates credentials, so
 * the ceiling is deliberately low.
 */
const securityActionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too Many Requests",
    message: "Too many security changes. Please wait 15 minutes before trying again.",
  },
});

/**
 * Clinical reads are cheap but sensitive. The ceiling is deliberately generous
 * for a clinician's working day while still bounding automated scraping.
 */
const clinicalReadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too Many Requests",
    message: "Too many clinical record reads. Please wait before trying again.",
  },
});

/** Internal agent executions: idempotent, but never unmetered. */
const agentRunLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too Many Requests",
    message: "Too many agent executions. Please wait before retrying.",
  },
});

/** RAG queries can be expensive; bound them per client. */
const ragQueryLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too Many Requests",
    message: "Too many reference queries. Please wait before trying again.",
  },
});

/**
 * Medical AI (generated answer / patient brief). Every call costs an LLM
 * round trip and the upstream service enforces a shared 60/min ceiling, so the
 * per-client ceiling here stays below it: one doctor's burst must not starve
 * the others sharing the same service key.
 */
const medicalRagLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 12,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too Many Requests",
    message: "Too many Medical AI requests. Please wait a moment before trying again.",
  },
});

/** General bounds on state-changing clinical/patient mutations. */
const clinicalMutationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too Many Requests",
    message: "Too many changes were submitted. Please wait before trying again.",
  },
});


/**
 * Public email-verification requests. Each call can trigger an email, so keep
 * the ceiling low.
 */
const verificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 6,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too Many Requests",
    message: "Too many verification requests. Please wait 15 minutes before trying again.",
  },
});

/**
 * Document uploads. Each accepted file triggers a CPU-bound OCR run (or a
 * billable model call), so the ceiling is low. A patient uploading a handful of
 * lab results in one sitting is well inside it.
 */
const documentUploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: "Too Many Requests",
    message: "Too many document uploads. Please wait before uploading again.",
  },
});

module.exports = {
  loginRateLimiter,
  devLoginOverrideEnabled,
  loginMax,
  adminActionLimiter,
  activationLimiter,
  verificationLimiter,
  securityActionLimiter,
  clinicalReadLimiter,
  agentRunLimiter,
  ragQueryLimiter,
  medicalRagLimiter,
  clinicalMutationLimiter,
  documentUploadLimiter,
};
