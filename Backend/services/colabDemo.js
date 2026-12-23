/** Development-only client for STT_and_Agent1/colab/careos_colab_server.ipynb. */
const audio = require("./syntheticAudio");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { REPORT_1, REPORT_2, PROFILE_SECTIONS } = require("../utils/reportContent");
const { inspectDrafts, IncompleteDraftsError } = require("../utils/reportDrafts");

const STT_MODEL = "large-v3-turbo";
// A doctor may use this fixed synthetic correction to demonstrate a nonempty plan.
const DEMO_TEXTS = Object.freeze([audio.EXPECTED.content,
  audio.EXPECTED.content + " This is a fictional demo visit. The reason for the visit is to review a daily activity log. The log has been incomplete for one week. The agreed plan is to record daily walks in the log and bring it to a follow-up visit in two weeks."]);
const MANUAL_DEMO_TEXT = readFileSync(join(__dirname, "../fixtures/agent1-manual-demo.txt"), "utf8").trim();
const LABELS = Object.freeze({
  model_provider: "colab-demo", model_name: "openai/gpt-oss-120b",
  model_version: "notebook-pinned", prompt_version: "careos-two-reports-v1",
});

function configured(env = process.env) {
  return env.MEDORA_COLAB_DEMO === "1";
}

function origin(env = process.env) {
  if (!configured(env) || !["development", "test"].includes(env.NODE_ENV) ||
      !/^https:\/\/[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.trycloudflare\.com\/?$/.test(env.REMOTE_STT_URL)) {
    throw new Error("Expected a development Colab Quick Tunnel origin.");
  }
  return env.REMOTE_STT_URL.replace(/\/$/, "");
}

function requireShape(ok) {
  if (!ok) throw new SyntaxError("Unexpected Colab response.");
}

async function request(base, path, init, timeout, limit, cancellation) {
  const deadline = AbortSignal.timeout(timeout);
  const signal = cancellation ? AbortSignal.any([cancellation, deadline]) : deadline;
  signal.throwIfAborted();
  const res = await fetch(base + path, {
    ...init, credentials: "omit", redirect: "error", signal,
  });
  if (!res.ok || !/^application\/json(?:;|$)/i.test(res.headers.get("content-type") || "")) {
    await res.body?.cancel();
    throw new Error("Colab unavailable.");
  }
  requireShape(res.body);
  const chunks = [];
  let length = 0;
  for await (const bytes of res.body) {
    length += bytes.length;
    requireShape(length <= limit);
    chunks.push(bytes);
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks)));
  } catch {
    throw new SyntaxError("Invalid Colab JSON.");
  }
}

function record(value) {
  return value && typeof value === "object" && !Array.isArray(value);
}

function knownFields(value, keys) {
  return record(value) ? Object.fromEntries(keys.filter(key => Object.hasOwn(value, key)).map(key => [key, value[key]])) : value;
}

function drafts(payload, transcript, visitDate) {
  // Rebuild both drafts from scalar fields. Never trust approved_at, rag_ingest,
  // the echoed transcript or any provider-supplied workflow instructions.
  requireShape(record(payload) && payload.ok === true && payload.source === "text" &&
    payload.transcript === transcript && !Object.hasOwn(payload, "report_3"));
  const summary = knownFields(payload.report_1, ["report_type", "consultation_summary", "symptoms_and_diagnosis_simple",
    "medications_and_treatment", "required_tests", "follow_up", "generated"]);
  // Force the named-field contract even when a malformed object has no report_type.
  if (record(summary) && !Object.hasOwn(summary, "report_type")) summary.report_type = null;
  const profile = knownFields(payload.report_2, ["consultation_date", "generated", ...PROFILE_SECTIONS.map(([key]) => key)]);
  if (record(profile) && visitDate !== undefined) profile.consultation_date = visitDate;
  const reports = {};
  if (summary !== undefined) reports[REPORT_1] = summary;
  if (profile !== undefined) reports[REPORT_2] = profile;
  const checked = inspectDrafts(reports);
  requireShape(checked);
  if (checked.incomplete) throw new IncompleteDraftsError(checked.incomplete);
  return checked.drafts;
}

function client(env = process.env) {
  const base = origin(env);
  return {
    async health() {
      const data = await request(base, "/health", {}, 8000, 8192);
      requireShape(data?.status === "ok" && data.role === "colab_backend_and_stt" &&
        data.stt_ready === true && data.model === STT_MODEL && data.stt_provider === "remote_gpu");
      return { speech: true, reports: data.agent_1_ready === true && data.groq_key_configured === true &&
        data.agent_1_model === LABELS.model_name };
    },
    async recognize(bytes, signal) {
      audio.validate(bytes);
      const form = new FormData();
      form.append("file", new Blob([bytes], { type: "audio/wav" }), "fixture.wav");
      form.append("language", "en");
      const data = await request(base, "/transcribe", { method: "POST", body: form }, 40000, 32000, signal);
      requireShape(data?.model === STT_MODEL && data.language === "en" &&
        Number.isFinite(data.duration) && data.duration > 0 && data.duration <= audio.SECONDS &&
        Array.isArray(data.segments) && data.segments.length > 0);
      const text = data.segments.map(s => {
        requireShape(typeof s?.text === "string" && s.text.trim() && Number.isFinite(s.start) &&
          Number.isFinite(s.end) && s.start >= 0 && s.end >= s.start && s.end <= audio.SECONDS);
        return s.text.trim();
      }).join(" ");
      // Keep the existing exact fixture callback contract, even on this public tunnel.
      const normalize = s => s.replace(/\s+/g, " ").toLowerCase().replace(/[.!?]$/, "");
      requireShape(normalize(text) === normalize(audio.EXPECTED.content));
      return audio.EXPECTED;
    },
    async generate(input) {
      requireShape(input?.schema === "report-dispatch-v1" &&
        (input.content === MANUAL_DEMO_TEXT || DEMO_TEXTS.includes(input.content)) &&
        input.language === "en" && input.format === "plain_text");
      const transcript = input.content;
      const data = await request(base, "/generate-reports", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ transcript }),
      }, 40000, 128000);
      return drafts(data, transcript, input.consultation_date);
    },
  };
}

module.exports = { client, configured, STT_MODEL, LABELS, DEMO_TEXTS, MANUAL_DEMO_TEXT };
