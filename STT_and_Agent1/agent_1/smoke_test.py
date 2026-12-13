"""Offline end-to-end check: audio -> STT -> Agent 1 -> RAG preview.

No network and no API key: the STT provider and the LLM call are both stubbed,
so this validates the wiring and the contract shape only. Run from
``stt_pipeline/``::

    python -c "import runpy; runpy.run_path('../agent_1/smoke_test.py')"
"""

from __future__ import annotations

import json
import os
import sys
import tempfile

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "stt_pipeline")))

os.environ.setdefault("APP_ENV", "development")
os.environ.setdefault("STT_PROVIDER", "remote_gpu")
os.environ.setdefault("REMOTE_STT_URL", "https://stt.invalid")
os.environ.setdefault("GROQ_API_KEY", "test-key-not-real")

_tmp = tempfile.mkdtemp()
os.environ.setdefault("DATABASE_URL", f"sqlite:///{_tmp}/smoke.db")
os.environ.setdefault("STORAGE_DIR", f"{_tmp}/storage")

from fastapi.testclient import TestClient  # noqa: E402

import main  # noqa: E402
from app.stt.base import TranscriptionResult, TranscriptionSegment  # noqa: E402

TRANSCRIPT = (
    "المريض يشكو من صداع مستمر من أسبوعين\n"
    "no fever, blood pressure 150 over 95\n"
    "start Amlodipine 5 mg once daily\n"
    "order CBC and creatinine\n"
    "allergic to penicillin\n"
    "follow up in two weeks"
)

FAKE_LLM_OUTPUT = {
    "report_1": {
        "report_type": "patient_friendly",
        "consultation_summary": "بتشكو من صداع مستمر من أسبوعين وضغطك مرتفع.",
        "symptoms_and_diagnosis_simple": "ضغط الدم مرتفع.",
        "medications_and_treatment": ["Amlodipine 5 mg مرة يومياً"],
        "required_tests": ["CBC", "Creatinine"],
        "follow_up": {"instructions": "تابع الضغط يومياً.", "suggested_date": None},
        "report_3": "MUST BE DROPPED",
    },
    "report_2": {
        "chief_complaint": "صداع مستمر من أسبوعين",
        "history_of_present_illness": "no fever, blood pressure 150 over 95",
        "assessment_and_diagnosis": "ضغط مرتفع",
        "treatment_plan": ["start Amlodipine 5 mg once daily", "order CBC and creatinine"],
        "full_report_text": "INVENTED TEXT THAT MUST BE REBUILT",
        "ocr_output": "MUST BE DROPPED",
    },
    "report_3": {"soap": "MUST NOT EXIST"},
}


class _FakeSTT:
    name = "fake"

    async def transcribe(self, audio, *, language=None, hotwords=None, offset_seconds=0.0):
        return TranscriptionResult(
            segments=tuple(
                TranscriptionSegment(i * 2.0, i * 2.0 + 2.0, line)
                for i, line in enumerate(TRANSCRIPT.split("\n"))
            ),
            language="ar-EG",
            duration_seconds=12.0,
            model="fake-whisper",
            provider="fake",
            latency_ms=7,
        )

    async def aclose(self):
        return None


def _fake_call_llm(*_args, **_kwargs):
    return json.loads(json.dumps(FAKE_LLM_OUTPUT))


main.build_stt_provider = lambda settings=None: _FakeSTT()

from agent_1 import agent_1_reports as a1  # noqa: E402

a1._call_llm = _fake_call_llm

client = TestClient(main.app, raise_server_exceptions=False)
failures: list[str] = []


def check(condition: bool, label: str) -> None:
    print(("PASS  " if condition else "FAIL  ") + label)
    if not condition:
        failures.append(label)


# -- health ------------------------------------------------------------------ #
health = client.get("/health")
check(health.status_code == 200, "/health returns 200")
check(health.json()["groq_key_configured"] is True, "/health reports key configured (no value leaked)")

# -- audio -> STT -> Agent 1 -------------------------------------------------- #
resp = client.post(
    "/process-consultation",
    files={"file": ("consultation.webm", b"RIFF" + b"\x00" * 1024, "audio/webm")},
    data={"consultation_date": "2026-12-04", "patient_id": "patient_0001"},
)
check(resp.status_code == 200, f"/process-consultation returns 200 (got {resp.status_code})")
body = resp.json()

check(body["source"] == "audio", "response marks source=audio")
check(body["stt"]["segment_count"] == 6, "STT segments carried through")
check(body["transcript"].split("\n")[0].startswith("المريض"), "transcript text returned")

r1 = body["report_1"]
check(set(r1) == {
    "report_type", "consultation_summary", "symptoms_and_diagnosis_simple",
    "medications_and_treatment", "required_tests", "follow_up",
}, "report_1 has exactly the contract keys")
check(set(r1["follow_up"]) == {"instructions", "suggested_date"}, "report_1.follow_up keys")

r2 = body["report_2"]
check(set(r2) == {
    "consultation_date", "approved_at", "chief_complaint", "history_of_present_illness",
    "assessment_and_diagnosis", "treatment_plan", "full_report_text",
}, "report_2 has exactly the contract keys")
check(r2["consultation_date"] == "2026-12-04", "report_2.consultation_date is YYYY-MM-DD")
check("\n" in r2["treatment_plan"], "report_2.treatment_plan is newline separated")
check(r2["full_report_text"].startswith("Chief Complaint:"), "full_report_text rebuilt from sections")
check("INVENTED" not in r2["full_report_text"], "invented full_report_text was replaced")

check("report_3" not in body, "no report_3 at top level")
check("ocr_output" not in json.dumps(body), "ocr_output absent everywhere")

rag = body["rag_ingest"]
check(rag["endpoint"] == "/rag/ingest" and rag["method"] == "POST", "rag_ingest endpoint/method")
check(set(rag["payload"]) == {
    "patient_id", "document_id", "uploaded_at", "user_selected_type",
    "user_selected_date", "session_report_data",
}, "rag payload has exactly the contract keys")
check(rag["payload"]["user_selected_type"] == "session_report", "user_selected_type pinned")
check(rag["payload"]["user_selected_date"] is None, "user_selected_date is null by default")
check("ocr_output" not in rag["payload"]["session_report_data"], "ocr_output not in session_report_data")

# -- text -> Agent 1 ---------------------------------------------------------- #
resp2 = client.post("/generate-reports", json={
    "transcript": TRANSCRIPT, "consultation_date": "2026-12-04", "patient_id": "patient_0002",
})
check(resp2.status_code == 200, "`/generate-reports` returns 200")
check(resp2.json()["source"] == "text", "text source marked")

# -- guards ------------------------------------------------------------------- #
empty = client.post("/generate-reports", json={"transcript": "   "})
check(empty.status_code == 422, "empty transcript -> 422")
noaudio = client.post("/process-consultation", files={"file": ("a.webm", b"", "audio/webm")})
check(noaudio.status_code == 422, "empty audio -> 422")

# -- CORS --------------------------------------------------------------------- #
pre = client.options("/generate-reports", headers={
    "Origin": "null", "Access-Control-Request-Method": "POST",
})
check("access-control-allow-origin" in {k.lower() for k in pre.headers}, "CORS allows file:// origin (null)")

print()
print("ALL CHECKS PASSED" if not failures else f"{len(failures)} FAILURE(S): {failures}")
sys.exit(1 if failures else 0)
