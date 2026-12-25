#!/usr/bin/env node
/**
 * Generates an isolated `.env.ci` file for the `docker-integration` job.
 * Non-secret application settings come from `process.env` (populated via
 * GitHub Actions `vars.*`), while credentials and Qdrant endpoints stay
 * strictly isolated/synthetic so CI never mutates external data.
 */
import fs from "node:fs";

const envVars = [
  ["APP_URL", `http://127.0.0.1:${process.env.FRONTEND_HOST_PORT}`],
  ["FRONTEND_HOST_PORT", process.env.FRONTEND_HOST_PORT],
  ["BACKEND_HOST_PORT", process.env.BACKEND_HOST_PORT],
  ["OCR_HOST_PORT", process.env.OCR_HOST_PORT],
  ["RAG_HOST_PORT", process.env.RAG_HOST_PORT],
  ["SCHEDULER_HOST_PORT", process.env.SCHEDULER_HOST_PORT],
  ["AGENT_ONE_HOST_PORT", process.env.AGENT_ONE_HOST_PORT],
  ["POSTGRES_USER", process.env.POSTGRES_USER],
  ["POSTGRES_PASSWORD", "ci-test-password"],
  ["POSTGRES_DB", process.env.POSTGRES_DB],
  ["APP_DB_NAME", process.env.APP_DB_NAME],
  ["OCR_SERVICE_API_KEY", "ci-test-ocr-key-0123456789"],
  ["RAG_API_KEY", "ci-test-rag-key-0123456789"],
  ["SCHEDULER_API_KEY", "ci-test-scheduler-key-0123456789"],
  ["AGENT_SERVICE_TOKEN", "ci-test-agent-token-0123456789"],
  ["APT_MIRROR", process.env.APT_MIRROR ?? ""],
  ["OCR_APP_ENV", "production"],
  ["OCR_ENGINE", process.env.OCR_ENGINE],
  ["TESSERACT_LANGS", process.env.TESSERACT_LANGS],
  ["OCR_PATIENT_ENGINE", process.env.OCR_PATIENT_ENGINE],
  ["OCR_MAX_UPLOAD_MB", "20"],
  ["OCR_MAX_PDF_PAGES", "50"],
  ["OCR_RATE_LIMIT_PER_MINUTE", "120"],
  ["OCR_TIMEOUT_MS", "120000"],
  ["OCR_MAX_RETRIES", "2"],
  ["OCR_MAX_BYTES", "20971520"],
  ["GEMINI_API_KEY", ""],
  ["GEMINI_MODEL", process.env.GEMINI_MODEL],
  ["QDRANT_URL", "http://qdrant:6333"],
  ["QDRANT_API_KEY", ""],
  ["COLLECTION_NAME", "careos_ci_test"],
  ["DENSE_MODEL", process.env.DENSE_MODEL],
  ["SPARSE_MODEL", process.env.SPARSE_MODEL],
  ["LLM_PROVIDER", process.env.LLM_PROVIDER],
  ["OPENROUTER_API_KEY", ""],
  ["OPENROUTER_BASE_URL", process.env.OPENROUTER_BASE_URL],
  ["OPENROUTER_MODEL", process.env.OPENROUTER_MODEL],
  ["GEMINI_FALLBACK_MODEL", process.env.GEMINI_FALLBACK_MODEL],
  ["RAG_REQUEST_TIMEOUT_MS", "60000"],
  ["RAG_ALLOW_SYNTHETIC_REPORTS", "0"],
  ["SCHEDULER_ENABLED", process.env.SCHEDULER_ENABLED],
  ["SCHEDULER_ALLOW_REAL_PATIENTS", process.env.SCHEDULER_ALLOW_REAL_PATIENTS],
  ["SCHEDULER_PROVIDER_TIMEOUT_SECONDS", "45"],
  ["SCHEDULER_MAX_BATCH", "25"],
  ["SCHEDULER_MAX_SLOTS", "200"],
  ["SCHEDULER_REQUEST_TIMEOUT_MS", "60000"],
  ["SCHEDULER_LOG_LEVEL", "INFO"],
  ["GROQ_API_KEY", "ci-test-groq-key-0123456789"],
  ["AGENT_ONE_APP_ENV", "development"],
  ["AGENT_ONE_DEBUG", "false"],
  ["STT_PROVIDER", "remote_gpu"],
  ["REMOTE_STT_URL", ""],
  ["REMOTE_STT_API_KEY", ""],
  ["LLM_BASE_URL", "https://api.groq.com/openai/v1"],
  ["LLM_MODEL", "llama-3.3-70b-versatile"],
  ["SYNTHETIC_TRANSCRIPTION_ENABLED", "false"],
  ["MEDORA_COLAB_DEMO", "0"],
  ["STORAGE_MAX_BYTES", "20971520"],
  ["FIREBASE_PROJECT_ID", ""],
  ["FIREBASE_SERVICE_ACCOUNT_PATH", ""],
  ["AGENT_DISPATCH_ENABLED", "false"],
  ["REPORT_PROVIDER_URL", ""],
  ["REPORT_PROVIDER_TOKEN", ""],
  ["REPORT_PROVIDER", ""],
  ["REPORT_MODEL", ""],
  ["REPORT_MODEL_VERSION", ""],
  ["REPORT_PROMPT_VERSION", ""],
  ["NEXT_PUBLIC_FIREBASE_API_KEY", ""],
  ["NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN", ""],
  ["NEXT_PUBLIC_FIREBASE_PROJECT_ID", ""],
  ["NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET", ""],
  ["NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID", ""],
  ["NEXT_PUBLIC_FIREBASE_APP_ID", ""],
];

const lines = envVars.map(([key, value]) => {
  const clean = String(value ?? "").replace(/[\r\n]/g, "");
  return `${key}=${clean}`;
});

fs.writeFileSync(".env.ci", lines.join("\n") + "\n", "utf8");
console.log(`Generated isolated .env.ci (${lines.length} entries) from GitHub Variables + synthetic CI keys.`);
