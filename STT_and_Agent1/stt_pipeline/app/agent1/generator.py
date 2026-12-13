"""Agent 1 - two reports generated in parallel from one approved transcript.

    Report 1  patient_friendly      patient-friendly summary (Egyptian Arabic)
    Report 2  session_report_data   structured JSON -> SessionReportData

Report 3 (the clinical SOAP note) was removed from the contract and is not
generated anywhere in this module.

Two interchangeable back-ends, chosen by configuration rather than by a flag in
the code:

* **llm** - any OpenAI-compatible ``/chat/completions`` endpoint, driven by
  ``LLM_BASE_URL`` / ``LLM_API_KEY`` / ``LLM_MODEL`` (Groq, Gemini's compat
  layer, vLLM, Ollama, ...).
* **mock** - a deterministic, rule-based extractor used automatically when
  ``LLM_API_KEY`` is empty. It never invents clinical facts: it only reshapes
  what the transcript already says, so the whole pipeline (guards, contract,
  RAG payload, demo) can be exercised offline with no external key.

Both paths run the two reports concurrently with ``asyncio.gather``, so wall
time is the slowest report rather than the sum of the two.

The transcript must already be doctor-approved - the caller enforces that via
``state_guard.guard_report_generation`` before calling :meth:`ReportGenerator.generate`.
"""

from __future__ import annotations

import asyncio
import json
import logging
import re
import time
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import date
from typing import Any, Final, Literal, Self

import httpx
from pydantic import ValidationError

from ..config import Settings, get_settings
from ..models import ReportNo, SessionReportData
from ..state_guard import CareOSError, require_non_empty_transcript

logger = logging.getLogger(__name__)

GenerationMode = Literal["llm", "mock"]

#: Reported in the API response when the deterministic back-end is used.
MOCK_MODEL_NAME: Final[str] = "deterministic-mock"

_RETRYABLE_STATUSES: Final[frozenset[int]] = frozenset({408, 409, 425, 429, 500, 502, 503, 504})
_BACKOFF_SECONDS: Final[float] = 1.5
_ERROR_SNIPPET_CHARS: Final[int] = 300


# --------------------------------------------------------------------------- #
# Errors
# --------------------------------------------------------------------------- #
class ReportGenerationError(CareOSError):
    """502 - the LLM (or the contract) could not produce usable reports."""

    code = "REPORT_GENERATION_FAILED"
    status_code = 502
    default_message = "Agent 1 could not generate the reports."


# --------------------------------------------------------------------------- #
# Prompts (section 8.3 / 19 / 20 of the architecture doc)
# --------------------------------------------------------------------------- #
REPORT1_SYSTEM_PROMPT: Final[str] = """
You are Agent 1 (Medical Report Generation) for CareOS, writing Report 1: a
patient-friendly summary of a finished consultation.

INPUT: a doctor-approved consultation transcript (Arabic / Egyptian Arabic,
with English medical terms).

OUTPUT: a single JSON object with exactly this shape:
{
  "report_type": "patient_friendly",
  "consultation_summary": "string | null",
  "symptoms_and_diagnosis_simple": "string | null",
  "medications_and_treatment": ["string"],
  "required_tests": ["string"],
  "follow_up": {
    "instructions": "string | null",
    "suggested_date": "string | null"
  }
}

LANGUAGE: write the narrative fields in clear, simple Egyptian Arabic that a
patient can understand. Keep drug names, doses and medical terms in English.

HARD RULES:
1. Use ONLY information present in the transcript. Never invent a diagnosis,
   a drug, a dose, a lab test, or an appointment date.
2. Never state a diagnosis the doctor did not confirm.
3. If a field has no information, use null (or [] for the two lists). Never
   write "N/A" or "غير مذكور".
4. Keep drug names and doses in English, with a space between number and unit
   ("Amlodipine 5 mg"). One medication or instruction per list item.
5. suggested_date only when the doctor explicitly stated a date or interval;
   otherwise null.
6. Output valid JSON only. No markdown fences, no commentary.
""".strip()

REPORT2_SYSTEM_PROMPT: Final[str] = """
You are Agent 1 (Medical Report Generation) for CareOS.
INPUT: a doctor-approved consultation transcript (Arabic/English).
TASK: extract information into the JSON schema provided.

JSON SCHEMA (all fields optional, use null when absent):
{
  "chief_complaint": "string | null",
  "history_of_present_illness": "string | null",
  "assessment_and_diagnosis": "string | null",
  "treatment_plan": "string | null",
  "full_report_text": "string | null",
  "allergies": "string | null",
  "consultation_date": "YYYY-MM-DD | null"
}

HARD RULES:
1. Use ONLY information present in the transcript. Never invent a diagnosis or a dose.
2. Write drug names, diagnoses and doses in ENGLISH; put a space between number
   and unit ("Amlodipine 5 mg", NOT "Amlodipine 5mg").
3. In treatment_plan put EACH drug / test / instruction on its OWN LINE,
   separated by \n. Never merge two items in one line.
4. If a field is not mentioned, return null. Do not write "N/A" or "غير مذكور".
5. Add extra keys only for clearly stated facts (e.g. "allergies": "Penicillin").
6. Output valid JSON only. No markdown fences, no commentary.
""".strip()


# --------------------------------------------------------------------------- #
# Result objects
# --------------------------------------------------------------------------- #
@dataclass(frozen=True, slots=True)
class ReportContext:
    """Non-clinical context passed to the prompts."""

    consultation_date: date | None = None
    language: str | None = None


@dataclass(frozen=True, slots=True)
class GeneratedReports:
    """The two drafts, ready to be persisted as ``Report`` rows."""

    patient_friendly: dict[str, Any]
    session_report_data: SessionReportData
    mode: GenerationMode
    model: str
    latency_ms: int
    report_latencies_ms: Mapping[int, int] = field(default_factory=dict)

    def as_report_rows(self) -> dict[int, dict[str, Any]]:
        """Map ``report_no`` to the column values the router should persist."""
        return {
            ReportNo.PATIENT_FRIENDLY: {
                "content_md": None,
                "content": self.patient_friendly,
            },
            ReportNo.SESSION_REPORT_DATA: {
                "content_md": None,
                "content": self.session_report_data.model_dump(),
            },
        }


# --------------------------------------------------------------------------- #
# Deterministic (mock) extraction - pure functions, no randomness
# --------------------------------------------------------------------------- #
_SENTENCE_SPLIT: Final[re.Pattern[str]] = re.compile(r"(?<=[.!?؟])\s+|\n+")

#: Arabic-Indic and Persian digits folded to ASCII before dose matching. Applied
#: only to the text we search - verbatim fields keep the original characters.
_DIGIT_FOLD: Final[dict[int, int]] = str.maketrans(
    "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹",
    "01234567890123456789",
)

#: Units as dictated (English or Arabic) mapped to the canonical form the RAG
#: indexes. Normalising the unit is not inventing: the value is unchanged.
_MOCK_UNIT_ALIASES: Final[dict[str, str]] = {
    "milligrams": "mg",
    "milligram": "mg",
    "mgs": "mg",
    "mg": "mg",
    "ملجم": "mg",
    "مجم": "mg",
    "micrograms": "mcg",
    "microgram": "mcg",
    "mcg": "mcg",
    "ug": "mcg",
    "µg": "mcg",
    "ميكروجرام": "mcg",
    "grams": "g",
    "gram": "g",
    "gm": "g",
    "g": "g",
    "جرام": "g",
    "جم": "g",
    "milliliters": "ml",
    "milliliter": "ml",
    "mls": "ml",
    "ml": "ml",
    "مل": "ml",
    "مللي": "ml",
    "units": "IU",
    "unit": "IU",
    "iu": "IU",
    "وحدة": "IU",
    "وحدات": "IU",
}

_MOCK_UNIT_ALTERNATION: Final[str] = "|".join(
    re.escape(alias) for alias in sorted(_MOCK_UNIT_ALIASES, key=len, reverse=True)
)

#: ``"Amlodipine 5 mg"`` / ``"amlodipine ٥ ملجم"``. The token before the number
#: must look like a name, and the unit must not be the prefix of a longer word.
_DOSE_PATTERN: Final[re.Pattern[str]] = re.compile(
    rf"([A-Za-z][A-Za-z\-]{{2,}})\s+(\d+(?:[.,]\d+)?)\s*"
    rf"({_MOCK_UNIT_ALTERNATION})(?![A-Za-z\u0600-\u06FF])",
    re.IGNORECASE,
)

#: ``"allergic to Penicillin"`` / ``"allergies: Penicillin"`` / ``"حساسية من البنسلين"``.
#: A connector is required so a bare "حساسية الصدر" is not mistaken for an allergen,
#: and the capture stops at the first clause boundary so the following sentence
#: ("... penicillin. Follow up in two weeks") never becomes part of the allergen.
_ALLERGY_PATTERN: Final[re.Pattern[str]] = re.compile(
    r"(?:allerg\w*|حساسية)\s*(?:to|من|:|-)\s*"
    r"([A-Za-z\u0600-\u06FF][A-Za-z\u0600-\u06FF \-]{0,40}?)"
    r"(?=[\n.,;:،؛!?]|\s+(?:and|or|but|then|follow|review|patient|advised)\b|$)",
    re.IGNORECASE,
)

#: Words that sit right before a dose but are never a drug name. Without this,
#: "take 5 mg" would be reported as a drug called "Take".
_NON_DRUG_TOKENS: Final[frozenset[str]] = frozenset(
    {
        "take", "takes", "taking", "use", "uses", "using", "give", "gives", "given",
        "start", "starts", "started", "stop", "stops", "stopped", "add", "added",
        "continue", "continued", "increase", "decrease", "reduce", "switch",
        "dose", "doses", "dosage", "daily", "twice", "thrice", "once", "every",
        "morning", "evening", "night", "weekly", "monthly", "each",
        "tablet", "tablets", "capsule", "capsules", "syrup", "drops", "injection",
        "mg", "mcg", "ml", "iu", "gram", "grams", "milligram", "milligrams",
        "the", "and", "with", "from", "plus", "per", "for", "was", "were", "has",
        "have", "had", "is", "are", "this", "that", "patient", "reports", "report",
        "blood", "pressure", "sugar", "level", "levels", "total", "about", "around",
    }
)

_DIAGNOSIS_HINTS: Final[tuple[str, ...]] = (
    "diagnosis",
    "impression",
    "assessment",
    "consistent with",
    "likely",
    "suggest",
    "تشخيص",
)
_FOLLOW_UP_HINTS: Final[tuple[str, ...]] = (
    "follow up",
    "follow-up",
    "review in",
    "return in",
    "come back",
    "next visit",
    "متابعة",
)


def _sentences(text: str) -> list[str]:
    return [part.strip() for part in _SENTENCE_SPLIT.split(text) if part and part.strip()]


def _fold_digits(text: str) -> str:
    """Fold Arabic-Indic digits to ASCII so dose matching works on mixed input."""
    return text.translate(_DIGIT_FOLD)


def _capitalise_drug(token: str) -> str:
    """``"amlodipine"`` -> ``"Amlodipine"``, ``"co-amoxiclav"`` -> ``"Co-Amoxiclav"``."""
    return "-".join(part.capitalize() for part in token.split("-") if part)


def _clean_allergy(raw: str) -> str | None:
    """Collapse whitespace and cap length, without adding anything.

    An allergen is a name, not a sentence, so anything longer than a few words
    is truncated rather than carried into the report as if it were a diagnosis.
    """
    candidate = " ".join(raw.split()).strip(" -")
    if not candidate:
        return None
    words = candidate.split()[:4]
    return " ".join(words)[:60].rstrip(" -") or None


def _mock_report2(text: str, context: ReportContext) -> SessionReportData:
    """Extract Report 2 with rules only - every field is copied from the transcript.

    Nothing here synthesises clinical content: the narrative fields are verbatim
    slices of the text, and a treatment item is emitted only when a drug-like
    token is immediately followed by a dose. Tokens that are verbs or units
    ("take 5 mg") are skipped rather than promoted to a drug name, and a drug
    written in Arabic script is left alone rather than transliterated.
    """
    sentences = _sentences(text)
    chief_complaint = sentences[0] if sentences else None
    hpi = " ".join(sentences[1:4]) if len(sentences) > 1 else None

    diagnosis = next(
        (sentence for sentence in sentences if any(hint in sentence.lower() for hint in _DIAGNOSIS_HINTS)),
        None,
    )

    searchable = _fold_digits(text)
    plan: list[str] = []
    seen: set[str] = set()
    for match in _DOSE_PATTERN.finditer(searchable):
        token = match.group(1)
        if token.lower() in _NON_DRUG_TOKENS:
            continue
        dose = match.group(2).replace(",", ".")
        unit = _MOCK_UNIT_ALIASES[match.group(3).lower()]
        item = f"{_capitalise_drug(token)} {dose} {unit}"
        if item.casefold() not in seen:
            seen.add(item.casefold())
            plan.append(item)

    for sentence in sentences:
        if not any(hint in sentence.lower() for hint in _FOLLOW_UP_HINTS):
            continue
        # A sentence that already yielded a dose item would duplicate it.
        if _DOSE_PATTERN.search(_fold_digits(sentence)):
            continue
        if sentence not in plan:
            plan.append(sentence)

    allergy_match = _ALLERGY_PATTERN.search(text)
    allergies = _clean_allergy(allergy_match.group(1)) if allergy_match else None

    return SessionReportData(
        chief_complaint=chief_complaint,
        history_of_present_illness=hpi,
        assessment_and_diagnosis=diagnosis,
        treatment_plan=plan or None,
        allergies=allergies,
        consultation_date=(
            context.consultation_date.isoformat() if context.consultation_date else None
        ),
    )


def _render_patient_friendly(report2: SessionReportData) -> dict[str, Any]:
    """Build Report 1 from Report 2 without adding a single new fact.

    Report 1 is a *simplification* of what the transcript already says, so every
    value here is copied from Report 2 (which is itself verbatim-or-null). The
    only text this function writes itself is the generic follow-up advice, which
    states no diagnosis, drug, dose, test or date.
    """
    return {
        "report_type": "patient_friendly",
        "consultation_summary": report2.history_of_present_illness
        or report2.chief_complaint,
        "symptoms_and_diagnosis_simple": report2.assessment_and_diagnosis
        or report2.chief_complaint,
        "medications_and_treatment": report2.treatment_plan_items,
        "required_tests": [],
        "follow_up": {
            "instructions": (
                "اتبع تعليمات الطبيب كما هي مكتوبة أعلاه، وفي حال ظهور أعراض جديدة "
                "أو تدهور الحالة راجع الطبيب فورًا."
            ),
            "suggested_date": None,
        },
    }


def _mock_patient_friendly(text: str, context: ReportContext) -> dict[str, Any]:
    return _render_patient_friendly(_mock_report2(text, context))


# --------------------------------------------------------------------------- #
# LLM response helpers
# --------------------------------------------------------------------------- #
def _snippet(response: httpx.Response) -> str:
    return response.content[:_ERROR_SNIPPET_CHARS].decode("utf-8", errors="replace")


def _extract_content(body: Mapping[str, Any]) -> str:
    """Pull ``choices[0].message.content`` out of an OpenAI-compatible reply."""
    try:
        message = body["choices"][0]["message"]  # type: ignore[index]
    except (KeyError, IndexError, TypeError) as exc:
        raise ReportGenerationError("LLM response has no choices[0].message.") from exc

    content = message.get("content") if isinstance(message, Mapping) else None
    if isinstance(content, list):
        # Some providers return content as a list of parts.
        content = "".join(
            str(part.get("text", "")) for part in content if isinstance(part, Mapping)
        )
    if not isinstance(content, str) or not content.strip():
        raise ReportGenerationError("LLM returned an empty message.")
    return content


def _parse_json_object(raw: str) -> dict[str, Any]:
    """Parse a JSON object, tolerating the code fences models like to add."""
    text = raw.strip()
    if text.startswith("```"):
        text = re.sub(r"^```[A-Za-z]*\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start == -1 or end <= start:
            raise ReportGenerationError("Report 2 was not valid JSON.") from None
        try:
            parsed = json.loads(text[start : end + 1])
        except json.JSONDecodeError as exc:
            raise ReportGenerationError("Report 2 was not valid JSON.") from exc
    if not isinstance(parsed, dict):
        raise ReportGenerationError("Report 2 must be a JSON object.")
    return parsed


def _build_user_prompt(transcript: str, context: ReportContext) -> str:
    parts = [
        "CONSULTATION TRANSCRIPT (approved by the doctor):",
        '"""',
        transcript.strip(),
        '"""',
    ]
    if context.consultation_date:
        parts.append(f"CONSULTATION_DATE: {context.consultation_date.isoformat()}")
    if context.language:
        parts.append(f"CONSULTATION_LANGUAGE: {context.language}")
    return "\n".join(parts)


def _unwrap_value(item: Any, label: str) -> Any:
    """Return a ``gather(..., return_exceptions=True)`` slot, or raise."""
    if isinstance(item, BaseException):
        if isinstance(item, CareOSError):
            raise item
        raise ReportGenerationError(f"{label} generation failed: {item}") from item
    return item


def _unwrap(item: Any, label: str) -> tuple[Any, int]:
    """Unpack a timed ``(value, latency_ms)`` slot, or raise."""
    value = _unwrap_value(item, label)
    value, latency_ms = value
    return value, latency_ms


# --------------------------------------------------------------------------- #
# Generator
# --------------------------------------------------------------------------- #
class ReportGenerator:
    """Generates the two reports concurrently."""

    def __init__(
        self,
        settings: Settings | None = None,
        *,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._client = client
        self._owns_client = client is None
        self._semaphore = asyncio.Semaphore(max(1, self._settings.llm_max_concurrency))

    # ------------------------------------------------------------------ #
    # Properties
    # ------------------------------------------------------------------ #
    @property
    def mode(self) -> GenerationMode:
        """``llm`` when an API key is configured, otherwise the deterministic mock."""
        return "llm" if self._settings.llm_api_key else "mock"

    @property
    def model_name(self) -> str:
        return self._settings.llm_model if self.mode == "llm" else MOCK_MODEL_NAME

    @property
    def endpoint(self) -> str:
        return f"{self._settings.llm_base_url}/chat/completions"

    @property
    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self._settings.llm_api_key}",
            "Content-Type": "application/json",
        }

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(self._settings.llm_timeout_seconds)
            )
            self._owns_client = True
        return self._client

    # ------------------------------------------------------------------ #
    # Public entry point
    # ------------------------------------------------------------------ #
    async def generate(
        self,
        transcript_text: str,
        *,
        context: ReportContext | None = None,
    ) -> GeneratedReports:
        """Generate both reports. Raises on any failure - no partial output."""
        text = require_non_empty_transcript(transcript_text)
        ctx = context or ReportContext()

        started = time.perf_counter()
        if self.mode == "llm":
            report1, report2, latencies = await self._generate_llm(text, ctx)
        else:
            report1, report2, latencies = await self._generate_mock(text, ctx)

        return GeneratedReports(
            patient_friendly=report1,
            session_report_data=report2,
            mode=self.mode,
            model=self.model_name,
            latency_ms=int((time.perf_counter() - started) * 1000),
            report_latencies_ms=latencies,
        )

    async def aclose(self) -> None:
        client, owns = self._client, self._owns_client
        self._client = None
        if owns and client is not None and not client.is_closed:
            await client.aclose()

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(self, exc_type: object, exc: object, tb: object) -> None:
        await self.aclose()

    # ------------------------------------------------------------------ #
    # Path A - OpenAI-compatible LLM, two calls in parallel
    # ------------------------------------------------------------------ #
    async def _generate_llm(
        self, text: str, context: ReportContext
    ) -> tuple[dict[str, Any], SessionReportData, dict[int, int]]:
        user_prompt = _build_user_prompt(text, context)

        gathered = await asyncio.gather(
            self._timed(self._chat_json(REPORT1_SYSTEM_PROMPT, user_prompt)),
            self._timed(self._chat_json(REPORT2_SYSTEM_PROMPT, user_prompt)),
            return_exceptions=True,
        )

        report1_raw, ms1 = _unwrap(gathered[0], "Report 1")
        report2_raw, ms2 = _unwrap(gathered[1], "Report 2")

        return (
            self._parse_report1(report1_raw),
            self._parse_report2(report2_raw),
            {
                ReportNo.PATIENT_FRIENDLY: ms1,
                ReportNo.SESSION_REPORT_DATA: ms2,
            },
        )

    async def _generate_mock(
        self, text: str, context: ReportContext
    ) -> tuple[dict[str, Any], SessionReportData, dict[int, int]]:
        """Same parallel shape as the LLM path, but rule-based and instant."""
        gathered = await asyncio.gather(
            asyncio.to_thread(_mock_patient_friendly, text, context),
            asyncio.to_thread(_mock_report2, text, context),
            return_exceptions=True,
        )
        report1 = _unwrap_value(gathered[0], "Report 1")
        report2 = _unwrap_value(gathered[1], "Report 2")
        return (
            report1,
            report2,
            {ReportNo.PATIENT_FRIENDLY: 0, ReportNo.SESSION_REPORT_DATA: 0},
        )

    @staticmethod
    def _parse_report1(raw: Any) -> dict[str, Any]:
        """Normalise Report 1 to the exact contract shape, dropping extras."""
        if not isinstance(raw, Mapping):
            raise ReportGenerationError("Report 1 must be a JSON object.")

        def _text(value: Any) -> str | None:
            return value.strip() or None if isinstance(value, str) else None

        def _items(value: Any) -> list[str]:
            if not isinstance(value, list):
                return []
            return [str(item).strip() for item in value if str(item).strip()]

        follow_up = raw.get("follow_up")
        follow_up = follow_up if isinstance(follow_up, Mapping) else {}

        return {
            "report_type": "patient_friendly",
            "consultation_summary": _text(raw.get("consultation_summary")),
            "symptoms_and_diagnosis_simple": _text(raw.get("symptoms_and_diagnosis_simple")),
            "medications_and_treatment": _items(raw.get("medications_and_treatment")),
            "required_tests": _items(raw.get("required_tests")),
            "follow_up": {
                "instructions": _text(follow_up.get("instructions")),
                "suggested_date": _text(follow_up.get("suggested_date")),
            },
        }

    @staticmethod
    def _parse_report2(raw: Any) -> SessionReportData:
        if not isinstance(raw, Mapping):
            raise ReportGenerationError("Report 2 must be a JSON object.")
        try:
            return SessionReportData.model_validate(dict(raw))
        except ValidationError as exc:
            raise ReportGenerationError(
                "Report 2 from the LLM does not match the required schema.",
                errors=[
                    {
                        "location": ".".join(str(part) for part in error.get("loc", ())),
                        "message": str(error.get("msg", "")),
                    }
                    for error in exc.errors(include_url=False)
                ],
            ) from exc

    @staticmethod
    async def _timed(coro: Any) -> tuple[Any, int]:
        started = time.perf_counter()
        value = await coro
        return value, int((time.perf_counter() - started) * 1000)

    # ------------------------------------------------------------------ #
    # Transport
    # ------------------------------------------------------------------ #
    def _payload(self, system: str, user: str, *, json_mode: bool = False) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "model": self._settings.llm_model,
            "temperature": self._settings.llm_temperature,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
        }
        if json_mode:
            payload["response_format"] = {"type": "json_object"}
        return payload

    async def _chat_json(self, system: str, user: str) -> dict[str, Any]:
        body = await self._post(self._payload(system, user, json_mode=True))
        return _parse_json_object(_extract_content(body))

    async def _post(self, payload: dict[str, Any]) -> dict[str, Any]:
        """POST to the LLM with bounded retries on transient failures."""
        attempts = self._settings.llm_max_retries + 1
        last_error = "unknown error"

        for attempt in range(attempts):
            try:
                async with self._semaphore:
                    response = await self._get_client().post(
                        self.endpoint, json=payload, headers=self._headers
                    )
            except httpx.TimeoutException:
                last_error = f"timeout after {self._settings.llm_timeout_seconds:g}s"
            except httpx.HTTPError as exc:
                last_error = f"transport error: {exc}"
            else:
                if response.status_code in _RETRYABLE_STATUSES:
                    last_error = f"HTTP {response.status_code}: {_snippet(response)}"
                elif response.status_code >= 400:
                    raise ReportGenerationError(
                        f"LLM rejected the request with HTTP {response.status_code}.",
                        detail=_snippet(response),
                    )
                else:
                    try:
                        body = response.json()
                    except ValueError as exc:
                        raise ReportGenerationError("LLM returned a non-JSON body.") from exc
                    if not isinstance(body, dict):
                        raise ReportGenerationError("LLM returned an unexpected JSON shape.")
                    return body

            if attempt + 1 < attempts:
                await asyncio.sleep(_BACKOFF_SECONDS * (2**attempt))

        raise ReportGenerationError(
            f"LLM call failed after {attempts} attempt(s): {last_error}"
        )


async def generate_reports(
    transcript_text: str,
    *,
    context: ReportContext | None = None,
    settings: Settings | None = None,
) -> GeneratedReports:
    """One-shot helper: build a generator, run it, close the client."""
    generator = ReportGenerator(settings)
    try:
        return await generator.generate(transcript_text, context=context)
    finally:
        await generator.aclose()


__all__ = [
    "MOCK_MODEL_NAME",
    "REPORT1_SYSTEM_PROMPT",
    "REPORT2_SYSTEM_PROMPT",
    "GeneratedReports",
    "GenerationMode",
    "ReportContext",
    "ReportGenerationError",
    "ReportGenerator",
    "generate_reports",
]
