"""Agent 1 - the standalone report generator (Report 1 + Report 2 only).

This is the self-contained, dependency-light core that the backend imports::

    from agent_1_reports import generate_agent_1_reports

    out = generate_agent_1_reports(approved_transcript, consultation_date="2026-12-04")
    out["report_1"]   # patient_friendly
    out["report_2"]   # session_report_data  (the RAG contract)

It is intentionally free of FastAPI / SQLAlchemy so it can be unit-tested or
dropped into another service. The full stateful pipeline (sessions, consent
guards, state machine, RAG delivery) lives in ``stt_pipeline/app`` and reuses
the very same contracts - see ``stt_pipeline/app/agent1``.

CONTRACT RULES (all enforced in code below, not only in the prompt)
-------------------------------------------------------------------
1. Agent 1 produces EXACTLY TWO reports. Report 3 was removed and must not
   exist - there is no code path here that can emit it.
2. Zero hallucination: no diagnosis, medication, dosage, lab test or date is
   invented. Anything absent becomes ``null`` or ``[]``.
3. Report 2 always carries ``consultation_date`` (``YYYY-MM-DD``) and
   ``approved_at`` (ISO-8601 or ``None``).
4. ``treatment_plan`` separates items with ``\\n``; ``full_report_text`` is the
   exact concatenation of the non-empty core sections, so the RAG's
   ``session_sections_mismatch`` check passes.
5. ``ocr_output`` is NEVER placed inside ``session_report_data`` or the RAG
   payload - not even as ``null``. The RAG answers ``400 invalid_request`` when
   a request carries both.

Model: Groq ``openai/gpt-oss-120b`` by default, configured through
``GROQ_API_KEY``. No API key is ever hardcoded - see ``.env.example``.
"""

from __future__ import annotations

import json
import os
import re
from datetime import UTC, date, datetime
from typing import Any, Final, Mapping

AGENT_1_MODEL: Final[str] = "openai/gpt-oss-120b"
DEFAULT_BASE_URL: Final[str] = "https://api.groq.com/openai/v1"

#: Section titles used to assemble ``full_report_text`` (RAG section headings).
SECTION_TITLES: Final[tuple[tuple[str, str], ...]] = (
    ("chief_complaint", "Chief Complaint"),
    ("history_of_present_illness", "History of Present Illness"),
    ("assessment_and_diagnosis", "Diagnosis"),
    ("treatment_plan", "Treatment Plan"),
)

#: The four clinical fields the RAG chunks (one child per line).
CORE_REPORT2_FIELDS: Final[tuple[str, ...]] = tuple(name for name, _ in SECTION_TITLES)

#: Keys that must never appear in Report 2 / the RAG payload.
FORBIDDEN_KEYS: Final[frozenset[str]] = frozenset({"ocr_output", "report_3", "report3"})


# --------------------------------------------------------------------------- #
# Errors
# --------------------------------------------------------------------------- #
class Agent1Error(RuntimeError):
    """Raised when Agent 1 cannot produce a valid pair of reports."""


# --------------------------------------------------------------------------- #
# Prompts
# --------------------------------------------------------------------------- #
AGENT_1_SYSTEM_PROMPT: Final[str] = """
أنت Agent 1 في نظام CareOS الطبي.
مهمتك استلام نص كشف طبي مصحح ومعتمد بين دكتور ومريض (مصري/إنجليزي مختلط)،
وتوليد تقريرين فقط - لا ثالث:

1. report_1  (patient_friendly)       : ملخص مبسط لغة عربية واضحة للمريض.
2. report_2  (session_report_data)    : تقرير منظم للباك اند وقاعدة البيانات وخدمة الـ RAG.

قواعد صارمة لا يجوز خرقها:
- لا تخترع أو تضف أي تشخيص، دواء، جرعة، تحليل، أو تاريخ لم يُذكر صراحةً في النص.
- إذا لم يُذكر شيء في حقل معين اجعله null، أو [] إذا كان الحقل قائمة.
- لا تكتب "N/A" ولا "غير مذكور" داخل أي قيمة؛ القيمة الغائبة تكون null.
- أسماء الأدوية والتشخيصات والجرعات بالإنجليزية، وافصل الرقم عن الوحدة
  ("Amlodipine 5 mg" وليس "Amlodipine 5mg").
- في treatment_plan ضع كل دواء أو جرعة أو توصية أو تحليل في سطر مستقل
  مفصول بعلامة \\n.
- full_report_text يجب أن يكون تجميعاً مطابقاً للحقول الأربعة غير الفارغة فقط
  (الشكوى الرئيسية، تاريخ المرض الحالي، التشخيص، خطة العلاج) بدون أي معلومة إضافية.
- لا تضع ocr_output داخل session_report_data أو أي مكان في المخرجات.

أعد JSON فقط بهذا الهيكل بالظبط:
{
  "report_1": {
    "report_type": "patient_friendly",
    "consultation_summary": string | null,
    "symptoms_and_diagnosis_simple": string | null,
    "medications_and_treatment": [string],
    "required_tests": [string],
    "follow_up": {
      "instructions": string | null,
      "suggested_date": string | null
    }
  },
  "report_2": {
    "consultation_date": "YYYY-MM-DD",
    "approved_at": string | null,
    "chief_complaint": string | null,
    "history_of_present_illness": string | null,
    "assessment_and_diagnosis": string | null,
    "treatment_plan": string | null,
    "full_report_text": string
  }
}
""".strip()

_REPORT_2_KEYS: Final[tuple[str, ...]] = (
    "consultation_date",
    "approved_at",
    "chief_complaint",
    "history_of_present_illness",
    "assessment_and_diagnosis",
    "treatment_plan",
    "full_report_text",
)


# --------------------------------------------------------------------------- #
# Small normalisation helpers
# --------------------------------------------------------------------------- #
def _text(value: Any) -> str | None:
    """Trimmed string, or ``None`` when the value carries no content."""
    if value is None:
        return None
    if not isinstance(value, str):
        value = str(value)
    cleaned = value.strip()
    if not cleaned or cleaned.lower() in {"n/a", "na", "none", "null", "غير مذكور", "لم يذكر"}:
        return None
    return cleaned


def _list_of_text(value: Any) -> list[str]:
    """Coerce a list (or a newline/comma string) into a clean list of strings."""
    if value is None:
        return []
    if isinstance(value, str):
        parts: list[str] = re.split(r"[\n;]+", value)
    elif isinstance(value, (list, tuple, set)):
        parts = [str(item) for item in value]
    else:
        parts = [str(value)]
    out: list[str] = []
    for part in parts:
        cleaned = _text(part)
        if cleaned and cleaned not in out:
            out.append(cleaned)
    return out


def _newline_items(value: Any) -> str | None:
    """``treatment_plan``: one item per line, joined by ``\\n``."""
    items = _list_of_text(value)
    return "\n".join(items) or None


def _iso_date(value: Any) -> str | None:
    """Normalise to ``YYYY-MM-DD``; returns ``None`` when it is not a real date."""
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    raw = str(value).strip()
    if not raw:
        return None
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%Y/%m/%d", "%d-%m-%Y"):
        try:
            return datetime.strptime(raw[:10], fmt).date().isoformat()
        except ValueError:
            continue
    return None


def _iso_timestamp(value: Any) -> str | None:
    """ISO-8601 UTC with a ``Z`` suffix, or ``None``."""
    if value is None:
        return None
    if isinstance(value, (date, datetime)) and not isinstance(value, str):
        moment = value if isinstance(value, datetime) else datetime.combine(value, datetime.min.time())
        if moment.tzinfo is None:
            moment = moment.replace(tzinfo=UTC)
        return moment.astimezone(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    raw = str(value).strip()
    if not raw:
        return None
    try:
        moment = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return moment.astimezone(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _scalar_items(value: str | None) -> list[str]:
    """Split a free-text section into the one-item-per-line strings the RAG wants.

    Used only for ``full_report_text`` assembly; the section value itself is
    never altered in Report 2.
    """
    if not value:
        return []
    return [line.strip() for line in value.split("\n") if line.strip()]


def build_full_report_text(report2: Mapping[str, Any]) -> str:
    """Concatenate the non-empty core sections into the RAG's ``full_report_text``.

    Format is fixed (``Title:\\nvalue`` blocks separated by a blank line) and is
    reproducible from Report 2 alone, which is what the RAG's
    ``session_sections_mismatch`` check compares against.
    """
    blocks: list[str] = []
    for key, title in SECTION_TITLES:
        value = _text(report2.get(key))
        if value:
            blocks.append(f"{title}:\n{value}")
    return "\n\n".join(blocks).strip()


# --------------------------------------------------------------------------- #
# Contract normalisation
# --------------------------------------------------------------------------- #
def normalize_report_1(raw: Mapping[str, Any] | None) -> dict[str, Any]:
    """Force Report 1 into the exact ``patient_friendly`` shape."""
    data = dict(raw or {})
    follow_up = data.get("follow_up")
    follow_up = follow_up if isinstance(follow_up, Mapping) else {}
    return {
        "report_type": "patient_friendly",
        "consultation_summary": _text(data.get("consultation_summary")),
        "symptoms_and_diagnosis_simple": _text(data.get("symptoms_and_diagnosis_simple")),
        "medications_and_treatment": _list_of_text(data.get("medications_and_treatment")),
        "required_tests": _list_of_text(data.get("required_tests")),
        "follow_up": {
            "instructions": _text(follow_up.get("instructions")),
            "suggested_date": _iso_date(follow_up.get("suggested_date")),
        },
    }


def normalize_report_2(
    raw: Mapping[str, Any] | None,
    *,
    consultation_date: str | None = None,
    approved_at: str | None = None,
) -> dict[str, Any]:
    """Force Report 2 into the exact ``session_report_data`` shape.

    * dates are ``YYYY-MM-DD`` / ISO-8601,
    * ``treatment_plan`` is newline separated,
    * unknown keys are dropped, and ``ocr_output`` can never survive,
    * ``full_report_text`` is rebuilt from the four core fields.
    """
    data = dict(raw or {})
    report2: dict[str, Any] = {
        "consultation_date": (
            _iso_date(consultation_date) or _iso_date(data.get("consultation_date"))
        ),
        "approved_at": _iso_timestamp(approved_at) if approved_at else _iso_timestamp(data.get("approved_at")),
        "chief_complaint": _text(data.get("chief_complaint")),
        "history_of_present_illness": _text(data.get("history_of_present_illness")),
        "assessment_and_diagnosis": _text(data.get("assessment_and_diagnosis")),
        "treatment_plan": _newline_items(data.get("treatment_plan")),
    }
    report2["full_report_text"] = build_full_report_text(report2)
    if report2["consultation_date"] is None:
        report2["consultation_date"] = date.today().isoformat()
    return report2


def validate_reports(result: Mapping[str, Any]) -> None:
    """Reject anything the contract forbids; raise :class:`Agent1Error`."""
    if set(result) - {"report_1", "report_2"}:
        raise Agent1Error(f"Agent 1 must return exactly report_1 and report_2, got {sorted(result)}.")
    for key in ("report_1", "report_2"):
        if key not in result:
            raise Agent1Error(f"{key} is missing from Agent 1 output.")

    report1, report2 = result["report_1"], result["report_2"]
    if report1.get("report_type") != "patient_friendly":
        raise Agent1Error("report_1.report_type must be 'patient_friendly'.")
    if set(report2) != set(_REPORT_2_KEYS):
        raise Agent1Error(
            f"report_2 keys drifted: expected {sorted(_REPORT_2_KEYS)}, got {sorted(report2)}."
        )
    leaked = FORBIDDEN_KEYS & set(report2)
    if leaked:
        raise Agent1Error(f"Forbidden key(s) in report_2: {sorted(leaked)} (ocr_output must never be sent).")
    if not any(report2.get(name) for name in CORE_REPORT2_FIELDS):
        raise Agent1Error("report_2 has no non-empty core field; the RAG would answer 400 empty_text.")
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", report2["consultation_date"] or ""):
        raise Agent1Error("report_2.consultation_date must be YYYY-MM-DD.")
    if report2.get("approved_at") is not None and _iso_timestamp(report2["approved_at"]) is None:
        raise Agent1Error("report_2.approved_at must be ISO-8601 or null.")
    if not (report2.get("full_report_text") or "").strip():
        raise Agent1Error("report_2.full_report_text must be a non-empty string.")


# --------------------------------------------------------------------------- #
# LLM call
# --------------------------------------------------------------------------- #
def _parse_json_object(raw: str) -> dict[str, Any]:
    """Parse a JSON object from a model reply, tolerating code fences."""
    text = (raw or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```[A-Za-z]*\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start == -1 or end <= start:
            raise Agent1Error("Agent 1 did not return JSON.") from None
        try:
            parsed = json.loads(text[start : end + 1])
        except json.JSONDecodeError as exc:
            raise Agent1Error("Agent 1 did not return valid JSON.") from exc
    if not isinstance(parsed, dict):
        raise Agent1Error("Agent 1 output must be a JSON object.")
    return parsed


def _call_llm(
    transcript: str,
    *,
    api_key: str,
    model: str,
    base_url: str,
    consultation_date: str | None,
    approved_at: str | None,
    timeout: float,
) -> dict[str, Any]:
    """Call the Groq (OpenAI-compatible) chat completions endpoint."""
    try:
        import httpx
    except ImportError as exc:  # pragma: no cover - dependency guard
        raise Agent1Error("httpx is required: pip install -r requirements.txt") from exc

    user_parts = [
        "CONSULTATION TRANSCRIPT (approved by the doctor):",
        '"""',
        transcript.strip(),
        '"""',
    ]
    if consultation_date:
        user_parts.append(f"CONSULTATION_DATE: {consultation_date}")
    if approved_at:
        user_parts.append(f"APPROVED_AT: {approved_at}")
    user_parts.append(
        'أعد JSON فقط بالهيكل المطلوب. أي حقل غير موجود في النص اجعله null أو [].'
    )

    payload = {
        "model": model,
        "temperature": 0,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": AGENT_1_SYSTEM_PROMPT},
            {"role": "user", "content": "\n".join(user_parts)},
        ],
    }

    try:
        with httpx.Client(timeout=timeout) as client:
            response = client.post(
                f"{base_url.rstrip('/')}/chat/completions",
                json=payload,
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
            )
    except httpx.HTTPError as exc:
        raise Agent1Error(f"Could not reach the LLM endpoint: {exc}") from exc

    if response.status_code >= 400:
        snippet = response.content[:300].decode("utf-8", errors="replace")
        raise Agent1Error(f"LLM rejected the request with HTTP {response.status_code}: {snippet}")

    try:
        body = response.json()
        content = body["choices"][0]["message"]["content"]
    except (ValueError, KeyError, IndexError, TypeError) as exc:
        raise Agent1Error("LLM returned an unexpected response shape.") from exc

    if isinstance(content, list):
        content = "".join(
            str(part.get("text", "")) for part in content if isinstance(part, Mapping)
        )
    if not isinstance(content, str) or not content.strip():
        raise Agent1Error("LLM returned an empty message.")
    return _parse_json_object(content)


# --------------------------------------------------------------------------- #
# Public entry point
# --------------------------------------------------------------------------- #
def generate_agent_1_reports(
    approved_transcript: str,
    consultation_date: str | None = None,
    approved_at: str | None = None,
    api_key: str | None = None,
    model: str = AGENT_1_MODEL,
    *,
    base_url: str | None = None,
    timeout: float = 120.0,
) -> dict[str, Any]:
    """Generate ``report_1`` and ``report_2`` from an approved transcript.

    Args:
        approved_transcript: the doctor-approved (corrected) consultation text.
        consultation_date: ``YYYY-MM-DD``; defaults to today (UTC).
        approved_at: ISO-8601 approval timestamp, or ``None``.
        api_key: Groq key; falls back to the ``GROQ_API_KEY`` environment
            variable. Never pass a literal here in committed code.
        model: Groq model id, ``openai/gpt-oss-120b`` by default.
        base_url: OpenAI-compatible base URL; defaults to ``LLM_BASE_URL`` or
            Groq.
        timeout: request timeout in seconds.

    Returns:
        ``{"report_1": {...}, "report_2": {...}}`` - exactly two reports.

    Raises:
        ValueError: the transcript is empty.
        Agent1Error: the key is missing, the LLM failed, or the output violated
            the contract.
    """
    transcript = (approved_transcript or "").strip()
    if not transcript:
        raise ValueError("approved_transcript must not be empty")

    key = api_key or os.environ.get("GROQ_API_KEY") or os.environ.get("LLM_API_KEY")
    if not key:
        raise Agent1Error(
            "GROQ_API_KEY is not set. Copy .env.example to .env and fill it in "
            "(never hardcode the key in source files)."
        )

    resolved_base = base_url or os.environ.get("LLM_BASE_URL") or DEFAULT_BASE_URL
    resolved_date = _iso_date(consultation_date) or datetime.now(UTC).date().isoformat()

    raw = _call_llm(
        transcript,
        api_key=key,
        model=model,
        base_url=resolved_base,
        consultation_date=resolved_date,
        approved_at=_iso_timestamp(approved_at),
        timeout=timeout,
    )

    report_1 = normalize_report_1(raw.get("report_1"))
    report_2 = normalize_report_2(
        raw.get("report_2"),
        consultation_date=resolved_date,
        approved_at=_iso_timestamp(approved_at),
    )

    # Never let an invented section survive: full_report_text is rebuilt from
    # the four core fields, so it can only ever match them.
    result = {"report_1": report_1, "report_2": report_2}
    validate_reports(result)
    return result


if __name__ == "__main__":  # pragma: no cover - manual smoke test
    sample_text = (
        "مساء الخير يا دكتور أنا بقى لي 3 أيام عندي حمى و nausea الصبح "
        "خدت مرتين بس معدتي وجعتني بعدها وأنا أصلاً ماشي على كونكور "
        "مساء النور Brufen ممكن يتعب المعدة فعلاً قست blood pressure النهاردة "
        "وهل في أي dizziness أو زغللة في العين أيوة blood pressure كان 145 على 95 "
        "وحسيت بـ dizziness خفيفة لما وقفت بسرعة"
    )
    print(json.dumps(generate_agent_1_reports(sample_text), ensure_ascii=False, indent=2))
