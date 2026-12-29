const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const authRoutes = require("./routes/authRoutes");
const adminRoutes = require("./routes/adminRoutes");
const adminExtensionRoutes = require("./routes/adminExtensionRoutes");
const patientRoutes = require("./routes/patientRoutes");
const doctorRoutes = require("./routes/doctorRoutes");
const staffRoutes = require("./routes/staffRoutes");
const notificationRoutes = require("./routes/notificationRoutes");
const referenceRoutes = require("./routes/referenceRoutes");
const internalAgentRoutes = require("./routes/internalAgentRoutes");
const patientDocumentsRoutes = require("./routes/patientDocumentsRoutes");
const doctorDocumentsRoutes = require("./routes/doctorDocumentsRoutes");
const { requireAuth, requireRole } = require("./middleware/auth");
const errorHandler = require("./middleware/errorHandler");
const authService = require("./services/authService");
const pool = require("./config/db");
const documentJobRunner = require("./services/documentJobRunner");
const avatarRoutes = require("./routes/avatarRoutes");

const app = express();
const port = process.env.PORT || 5000;
const isProduction = process.env.NODE_ENV === "production";

// Behind the production reverse proxy (Caddy/Cloudflare -> Next rewrite ->
// Express) the TCP peer is a loopback/container address, and Next's rewrite
// forwards X-Forwarded-For unchanged. Trust exactly one proxy hop so req.ip,
// rate limiters and audit records see the real client instead of the proxy.
// Set TRUST_PROXY_HOPS=0 to disable when Express is exposed directly.
const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY_HOPS ?? "1", 10);
if (Number.isInteger(trustProxyHops) && trustProxyHops > 0) {
  app.set("trust proxy", trustProxyHops);
}

// Explicit origins for credentialed CORS. In development any loopback origin is
// also accepted, because Next falls back to :3001, :3002, ... when :3000 is
// already in use — and a blocked origin used to surface as a generic 500.
const allowedOrigins = [
  process.env.FRONTEND_ORIGIN,
  "http://localhost:3000",
  "http://127.0.0.1:3000",
].filter(Boolean);

const LOOPBACK_HOSTS = ["localhost", "127.0.0.1", "::1", "[::1]"];

function isAllowedOrigin(origin) {
  // No Origin header: curl, server-to-server, or the Next rewrite proxy.
  if (!origin) return true;
  if (allowedOrigins.includes(origin)) return true;
  if (isProduction) return false;

  try {
    const url = new URL(origin);
    const httpish = url.protocol === "http:" || url.protocol === "https:";
    return httpish && LOOPBACK_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}

app.use(
  cors({
    origin: (origin, callback) => {
      if (isAllowedOrigin(origin)) {
        return callback(null, true);
      }

      console.warn(`[CORS] Blocked origin: ${origin}`);
      const error = new Error(`CORS origin not allowed: ${origin}`);
      error.statusCode = 403;
      error.code = "cors_origin_denied";
      return callback(error);
    },
    credentials: true,
  })
);

app.use(cookieParser());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Health check endpoint
app.get("/", (req, res) => {
  res.json({ message: "Medora Backend is running" });
});

// Liveness: the process is up and answering HTTP. No dependencies touched, so
// a database or AI-service outage never makes the container look dead.
app.get("/health", (req, res) => {
  res.json({ status: "ok", service: "medora-backend" });
});

// Readiness: PostgreSQL is reachable AND the schema has been migrated. Only
// boolean state is returned — never the connection string or driver error text.
app.get("/ready", async (req, res) => {
  try {
    await pool.query("SELECT 1");
    const { rows } = await pool.query(
      `SELECT to_regclass('public.schema_migrations') IS NOT NULL AS migrated`
    );
    if (!rows[0] || !rows[0].migrated) {
      return res.status(503).json({ status: "not_ready", database: "up", schema: "pending" });
    }
    return res.json({ status: "ready", database: "up", schema: "ok" });
  } catch {
    return res.status(503).json({ status: "not_ready", database: "down", schema: "unknown" });
  }
});

// Authentication routes
app.use("/api/auth", authRoutes);

// Admin dashboard routes (users, doctors & staff, reference data)
app.use("/api/admin", adminRoutes);
// Additional admin-only operational surfaces. Mounted after the baseline
// router so existing /api/admin/* routes keep their exact behaviour.
app.use("/api/admin", adminExtensionRoutes);

// Clinical, scheduling and workspace routers. Each applies its own role gate.
// Document uploads are mounted before the general patient/doctor routers so a
// future catch-all in either cannot shadow them.
app.use("/api/avatars", avatarRoutes);
app.use("/api/patient/documents", patientDocumentsRoutes);
app.use("/api/doctor", doctorDocumentsRoutes);

app.use("/api/patient", patientRoutes);
app.use("/api/doctor", doctorRoutes);
app.use("/api/staff", staffRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/reference", referenceRoutes);

// Internal AI service workflows — service token only, never a browser session.
app.use("/api/internal/agents", internalAgentRoutes);

// Protected demonstration endpoints for RBAC verification
app.get("/api/admin/check", requireAuth, requireRole("admin"), (req, res) => {
  res.json({
    success: true,
    message: "Admin authorization verified.",
    user: req.user,
  });
});

app.get("/api/patient/check", requireAuth, requireRole("patient"), (req, res) => {
  res.json({
    success: true,
    message: "Patient authorization verified.",
    user: req.user,
  });
});

// Centralized error handling middleware
app.use(errorHandler);

if (require.main === module) {
  app.listen(port, () => {
    console.log(`Medora Backend is running at http://localhost:${port}`);

    // Boot-time session hygiene: drop expired rows and sessions whose token
    // never reached a browser. Non-blocking — a failure here must never stop
    // the API from serving.
    authService
      .pruneSessionsIfDue()
      .then((removed) => {
        if (removed > 0) console.log(`[sessions] pruned ${removed} stale session(s)`);
      })
      .catch(() => {});

    // Asynchronous OCR/RAG worker. Long documents cannot be processed inside a
    // request, so a poller drains `ocr_pending`. Disabled explicitly in tests,
    // which drive `processOnce()` themselves.
    if (process.env.DISABLE_DOCUMENT_JOB_RUNNER !== "1") {
      documentJobRunner.start();
    }
  });
}

module.exports = app;
