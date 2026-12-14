const { DEMO_TEXTS, STT_MODEL, LABELS } = require("../../services/colabDemo");

function health() {
  return { status: "ok", role: "colab_backend_and_stt", stt_ready: true, model: STT_MODEL,
    stt_provider: "remote_gpu", agent_1_ready: true, groq_key_configured: true, agent_1_model: LABELS.model_name };
}

function speech() {
  return { language: "en", model: STT_MODEL, duration: 3.1,
    segments: [{ start: 0, end: 1, text: " Synthetic recording" }, { start: 1, end: 3, text: "for testing." }] };
}

function reports(transcript = DEMO_TEXTS[0]) {
  return { ok: true, source: "text", transcript,
    report_1: { report_type: "patient_friendly", consultation_summary: "Fixture summary",
      symptoms_and_diagnosis_simple: null, medications_and_treatment: [], required_tests: [],
      follow_up: { instructions: null, suggested_date: null } },
    report_2: { consultation_date: "2026-12-13", approved_at: "untrusted", chief_complaint: null,
      history_of_present_illness: null, assessment_and_diagnosis: null, treatment_plan: "Fixture",
      full_report_text: "Plan: Fixture" },
    rag_ingest: { endpoint: "untrusted" } };
}

module.exports = { health, speech, reports };
