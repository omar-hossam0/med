"""RAG ingest preview - how the backend sends Report 2 to ``POST /rag/ingest``.

This module builds (and can preview, without sending) the exact envelope the
RAG expects. It is the single source of truth for the payload shape, so the
backend, the demo and the tests all agree.

THE ENVELOPE
------------
::

    {
      "patient_id": "patient_0001",
      "document_id": "session_20261204_01",
      "uploaded_at": "2026-12-04T18:35:00Z",
      "user_selected_type": "session_report",
      "user_selected_date": null,
      "session_report_data": { ...Report 2... }
    }

CRITICAL RULE - ``ocr_output`` IS NOT A KEY HERE
-------------------------------------------------
The RAG answers ``400 invalid_request`` when a request carries ``ocr_output``
together with ``session_report_data``. ``"ocr_output": null`` is *not* a safe
exception - the field must be absent entirely. :func:`build_rag_ingest_payload`
therefore builds the dict key by key and never copies a key it does not know,
and :func:`assert_valid_payload` rejects the payload if the key ever reappears.
"""

from __future__ import annotations

import json
from datetime import UTC, date, datetime
from typing import Any, Final, Mapping

#: The only document type the RAG accepts for a consultation transcript.
RAG_DOCUMENT_TYPE: Final[str] = "session_report"

#: Endpoint the backend posts this payload to.
RAG_INGEST_PATH: Final[str] = "/rag/ingest"

#: Keys that make the RAG answer ``400 invalid_request`` when present.
FORBIDDEN_PAYLOAD_KEYS: Final[frozenset[str]] = frozenset({"ocr_output", "report_1", "report_3"})

#: The exact top-level keys of a valid request, in contract order.
PAYLOAD_KEYS: Final[tuple[str, ...]] = (
    "patient_id",
    "document_id",
    "uploaded_at",
    "user_selected_type",
    "user_selected_date",
    "session_report_data",
)

#: The four clinical fields the RAG chunks (one child per line).
CORE_FIELDS: Final[tuple[str, ...]] = (
    "chief_complaint",
    "history_of_present_illness",
    "assessment_and_diagnosis",
    "treatment_plan",
)


class RagPayloadError(ValueError):
    """The payload would be rejected by the RAG."""


def _iso_utc(moment: datetime | None = None) -> str:
    """ISO-8601 UTC with a ``Z`` suffix and second precision."""
    value = moment or datetime.now(UTC)
    if value.tzinfo is None:
        value = value.replace(tzinfo=UTC)
    return value.astimezone(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _iso_date(value: Any) -> str | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    raw = str(value).strip()
    return raw[:10] if raw else None


def build_document_id(consultation_date: str | date, sequence: int = 1, *, prefix: str = "session") -> str:
    """``session_YYYYMMDD_NN`` - immutable for the lifetime of a session."""
    day = _iso_date(consultation_date)
    if day is None:
        raise RagPayloadError("document_id needs a consultation date.")
    if sequence < 1:
        raise RagPayloadError("sequence must be >= 1")
    return f"{prefix}_{day.replace('-', '')}_{sequence:02d}"


def build_rag_ingest_payload(
    report_2: Mapping[str, Any],
    *,
    patient_id: str,
    document_id: str,
    uploaded_at: datetime | str | None = None,
    user_selected_date: str | date | None = None,
) -> dict[str, Any]:
    """Build the ``POST /rag/ingest`` body from Report 2.

    Args:
        report_2: the ``session_report_data`` produced by Agent 1.
        patient_id: the patient the consultation belongs to.
        document_id: stable per session (``session_YYYYMMDD_NN``).
        uploaded_at: ISO-8601 UTC; defaults to now.
        user_selected_date: ``YYYY-MM-DD`` or ``None`` (the default - the
            doctor's summary was machine-generated, not hand-dated). When it is
            given it must be a real ``YYYY-MM-DD`` date.

    Returns:
        A JSON-safe dict with exactly :data:`PAYLOAD_KEYS`.
    """
    if not patient_id or not str(patient_id).strip():
        raise RagPayloadError("patient_id is required.")
    if not document_id or not str(document_id).strip():
        raise RagPayloadError("document_id is required.")
    if any(char.isspace() for char in str(document_id)):
        raise RagPayloadError("document_id must not contain whitespace.")

    # Copy only the keys the contract knows: unknown keys (and ocr_output in
    # particular) are dropped here, never forwarded.
    data = {key: report_2.get(key) for key in (*CORE_FIELDS, "full_report_text", "allergies")}
    data = {key: value for key, value in data.items() if value is not None}
    for key in ("consultation_date", "approved_at"):
        if report_2.get(key) is not None:
            data[key] = report_2[key]

    if user_selected_date is not None:
        resolved = _iso_date(user_selected_date)
        if resolved is None:
            raise RagPayloadError("user_selected_date must be YYYY-MM-DD or null.")
        if isinstance(user_selected_date, str) and not _looks_like_iso_date(user_selected_date):
            raise RagPayloadError(
                f"user_selected_date must be YYYY-MM-DD, got {user_selected_date!r} "
                "(the RAG answers 400 invalid_request otherwise)."
            )
        user_selected_date_value: str | None = resolved
    else:
        user_selected_date_value = None

    uploaded = uploaded_at if isinstance(uploaded_at, str) else _iso_utc(uploaded_at)

    payload = {
        "patient_id": str(patient_id).strip(),
        "document_id": str(document_id).strip(),
        "uploaded_at": uploaded,
        "user_selected_type": RAG_DOCUMENT_TYPE,
        "user_selected_date": user_selected_date_value,
        "session_report_data": data,
    }
    assert_valid_payload(payload)
    return payload


def _looks_like_iso_date(value: str) -> bool:
    raw = value.strip()
    return len(raw) == 10 and raw[4] == "-" and raw[7] == "-" and raw.replace("-", "").isdigit()


def assert_valid_payload(payload: Mapping[str, Any]) -> None:
    """Raise :class:`RagPayloadError` if the RAG would reject this payload.

    Mirrors the RAG's own checks so a bad payload fails here, before it is sent:

    =========================  ==========================================
    rule                       RAG answer
    =========================  ==========================================
    ``ocr_output`` present     400 invalid_request
    ``user_selected_type``     400 invalid_request
    ``user_selected_date``     400 invalid_request
    all core fields empty      400 empty_text
    text over 100,000 chars    413 text_too_large
    =========================  ==========================================
    """
    forbidden = FORBIDDEN_PAYLOAD_KEYS & set(payload)
    if forbidden:
        raise RagPayloadError(
            f"Payload contains {sorted(forbidden)}; the RAG answers 400 invalid_request "
            "when ocr_output is sent with session_report_data (even as null)."
        )
    missing = set(PAYLOAD_KEYS) - set(payload)
    if missing:
        raise RagPayloadError(f"Payload is missing required key(s): {sorted(missing)}")
    extra = set(payload) - set(PAYLOAD_KEYS)
    if extra:
        raise RagPayloadError(f"Payload has unknown key(s): {sorted(extra)}")

    if payload["user_selected_type"] != RAG_DOCUMENT_TYPE:
        raise RagPayloadError(f"user_selected_type must be {RAG_DOCUMENT_TYPE!r}.")

    selected = payload["user_selected_date"]
    if selected is not None and not _looks_like_iso_date(str(selected)):
        raise RagPayloadError("user_selected_date must be YYYY-MM-DD or null.")

    data = payload["session_report_data"]
    if not isinstance(data, Mapping):
        raise RagPayloadError("session_report_data must be an object.")
    if "ocr_output" in data:
        raise RagPayloadError("session_report_data must not contain ocr_output.")
    if not any((data.get(name) or "").strip() for name in CORE_FIELDS):
        raise RagPayloadError("All core fields are empty; the RAG answers 400 empty_text.")

    size = len(json.dumps(data, ensure_ascii=False))
    if size > 100_000:
        raise RagPayloadError(f"session_report_data is {size} chars; the limit is 100,000.")


def build_agent_1_result(
    agent_1_output: Mapping[str, Any],
    *,
    patient_id: str = "patient_0001",
    document_id: str | None = None,
    uploaded_at: datetime | str | None = None,
    user_selected_date: str | date | None = None,
) -> dict[str, Any]:
    """Wrap Agent 1 output with the RAG preview the backend needs.

    Returns ``{"report_1", "report_2", "rag_ingest"}`` where ``rag_ingest`` is
    ``{"endpoint", "method", "payload"}`` ready to POST. No network call is made.
    """
    report_2 = agent_1_output.get("report_2") or {}
    resolved_document_id = document_id or build_document_id(
        report_2.get("consultation_date") or date.today().isoformat()
    )
    payload = build_rag_ingest_payload(
        report_2,
        patient_id=patient_id,
        document_id=resolved_document_id,
        uploaded_at=uploaded_at,
        user_selected_date=user_selected_date,
    )
    return {
        "report_1": agent_1_output.get("report_1"),
        "report_2": report_2,
        "rag_ingest": {
            "method": "POST",
            "endpoint": RAG_INGEST_PATH,
            "payload": payload,
        },
    }


__all__ = [
    "CORE_FIELDS",
    "FORBIDDEN_PAYLOAD_KEYS",
    "PAYLOAD_KEYS",
    "RAG_DOCUMENT_TYPE",
    "RAG_INGEST_PATH",
    "RagPayloadError",
    "assert_valid_payload",
    "build_agent_1_result",
    "build_document_id",
    "build_rag_ingest_payload",
]
