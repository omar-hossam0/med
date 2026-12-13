"""Report 2 contract enforcement - the gate between Agent 1 and the RAG.

Report 2 is the only report that crosses into Agent 2 / RAG, so it gets the
strictest pre-flight in the system. Everything the RAG would reject, we reject
locally first, with the same error vocabulary:

======================  =======  ==========================================
RAG response            ours     meaning
======================  =======  ==========================================
``400 empty_text``      422      every core field is empty / whitespace
``413 text_too_large``  413      payload over ``RAG_MAX_TEXT_CHARS``
``400 invalid_request`` 422      wrong shape, bad date, extra top-level keys
======================  =======  ==========================================

Rules enforced here (mirroring section 9 of the architecture doc):

* ``user_selected_type`` is always exactly ``"session_report"``.
* ``ocr_output`` is NEVER sent - not even as ``null``. The RAG rejects a request
  carrying both ``ocr_output`` and ``session_report_data`` with
  ``400 invalid_request``, so the key is absent from the payload model and this
  module refuses to build one that contains it.
* ``document_id`` is the session's immutable id - reused on every re-send.
* ``treatment_plan`` is one item per line, joined by ``\\n``.
* ``consultation_date`` / ``user_selected_date`` are ``YYYY-MM-DD``.
* at least one core field carries text.
* total text stays under the configured character ceiling.

Report 1 never passes through here - it has no RAG path at all.
"""

from __future__ import annotations

import logging
from collections.abc import Mapping
from datetime import UTC, datetime
from typing import Any, Final

from pydantic import ValidationError

from ..config import Settings, get_settings
from ..models import (
    CORE_REPORT2_FIELDS,
    ConsultationSession,
    RagIngestPayload,
    SessionReportData,
)
from ..state_guard import CareOSError

logger = logging.getLogger(__name__)

#: The only document type the RAG accepts for a consultation transcript.
RAG_DOCUMENT_TYPE: Final[str] = "session_report"


# --------------------------------------------------------------------------- #
# Errors
# --------------------------------------------------------------------------- #
class Report2ContractError(CareOSError):
    """422 - Report 2 does not match the integration contract."""

    code = "INVALID_REPORT2"
    status_code = 422
    default_message = "Report 2 does not satisfy the RAG integration contract."


class Report2EmptyError(CareOSError):
    """422 - the RAG would answer ``400 empty_text``."""

    code = "EMPTY_TEXT"
    status_code = 422
    default_message = (
        "Report 2 has no non-empty core field; the RAG would reject it with 400 empty_text."
    )


class Report2TooLargeError(CareOSError):
    """413 - the RAG would answer ``413 text_too_large``."""

    code = "TEXT_TOO_LARGE"
    status_code = 413
    default_message = "Report 2 exceeds the maximum text size accepted by the RAG."


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def _compact_errors(exc: ValidationError) -> list[dict[str, str]]:
    """JSON-safe summary of a Pydantic error, for the HTTP detail."""
    return [
        {
            "location": ".".join(str(part) for part in error.get("loc", ())),
            "message": str(error.get("msg", "")),
            "type": str(error.get("type", "")),
        }
        for error in exc.errors(include_url=False)
    ]


def split_plan_items(value: Any) -> list[str]:
    """Split ``treatment_plan`` into non-empty items, whatever shape it arrives in."""
    if value is None:
        return []
    if isinstance(value, str):
        normalised = value.replace("\r\n", "\n").replace("\r", "\n")
        raw: list[str] = normalised.split("\n")
    elif isinstance(value, (list, tuple, set)):
        raw = [str(item) for item in value]
    else:
        raw = [str(value)]
    return [item.strip() for item in raw if item and item.strip()]


def ensure_newline_separated(report2: SessionReportData) -> SessionReportData:
    """Guarantee ``treatment_plan`` is ``\\n``-joined, one item per line.

    ``SessionReportData`` already normalises this on validation; this covers
    objects built with ``model_construct`` (which skips validators) or mutated
    in place by a caller.
    """
    items = split_plan_items(report2.treatment_plan)
    joined = "\n".join(items) or None
    if joined == report2.treatment_plan:
        return report2
    return report2.model_copy(update={"treatment_plan": joined})


def _iso_utc(moment: datetime) -> str:
    """ISO-8601 in UTC with a ``Z`` suffix and second precision."""
    if moment.tzinfo is None:
        moment = moment.replace(tzinfo=UTC)
    return (
        moment.astimezone(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z")
    )


def _normalise_for_compare(text: str) -> str:
    return " ".join(text.split())


def sections_match(full_report_text: str | None, report2: SessionReportData) -> bool:
    """True when ``full_report_text`` is a faithful concatenation of the four fields.

    The RAG logs ``session_sections_mismatch`` when this fails; we only warn.
    """
    if not full_report_text:
        return True
    parts = [getattr(report2, name) for name in CORE_REPORT2_FIELDS]
    expected = _normalise_for_compare(" ".join(part for part in parts if part))
    return _normalise_for_compare(full_report_text) == expected


# --------------------------------------------------------------------------- #
# Validation
# --------------------------------------------------------------------------- #
def enforce_contract(report2: SessionReportData, *, settings: Settings | None = None) -> SessionReportData:
    """Apply the size, emptiness and plan-shape rules. Raises on failure."""
    config = settings or get_settings()
    normalised = ensure_newline_separated(report2)

    if not normalised.has_core_content():
        raise Report2EmptyError(
            f"All core fields are empty ({', '.join(CORE_REPORT2_FIELDS)}).",
            core_fields=list(CORE_REPORT2_FIELDS),
        )

    text_size = normalised.text_size()
    if text_size > config.rag_max_text_chars:
        raise Report2TooLargeError(
            f"Report 2 is {text_size} characters; the RAG accepts at most "
            f"{config.rag_max_text_chars}.",
            text_size=text_size,
            max_text_chars=config.rag_max_text_chars,
        )

    if not sections_match(normalised.full_report_text, normalised):
        logger.warning(
            "session_sections_mismatch: full_report_text does not match the four core fields "
            "(the RAG will log the same warning)."
        )

    return normalised


def validate_session_report_data(
    raw: Mapping[str, Any] | SessionReportData,
    *,
    settings: Settings | None = None,
    field_name: str = "session_report_data",
) -> SessionReportData:
    """Parse and fully validate Report 2, or raise 422 / 413."""
    if isinstance(raw, SessionReportData):
        parsed = raw
    else:
        try:
            parsed = SessionReportData.model_validate(dict(raw))
        except ValidationError as exc:
            raise Report2ContractError(
                f"{field_name} failed schema validation.",
                errors=_compact_errors(exc),
            ) from exc
    return enforce_contract(parsed, settings=settings)


# --------------------------------------------------------------------------- #
# Payload building
# --------------------------------------------------------------------------- #
def build_rag_payload(
    session: ConsultationSession,
    report2: SessionReportData,
    *,
    settings: Settings | None = None,
) -> RagIngestPayload:
    """Build the exact ``POST /rag/ingest`` envelope for this session's Report 2.

    Fills the two fields the backend owns - ``consultation_date`` and
    ``approved_at`` - then pins the constants the contract fixes.
    """
    config = settings or get_settings()
    data = enforce_contract(report2, settings=config)

    updates: dict[str, Any] = {}
    if data.consultation_date is None and session.consultation_date is not None:
        updates["consultation_date"] = session.consultation_date.isoformat()
    if data.approved_at is None and session.reports_approved_at is not None:
        updates["approved_at"] = _iso_utc(session.reports_approved_at)
    if updates:
        data = data.model_copy(update=updates)

    if not session.document_id:
        raise Report2ContractError(
            "Session has no document_id; the RAG requires a stable id per session."
        )

    payload = RagIngestPayload.from_report2(
        patient_id=session.patient_id,
        document_id=session.document_id,
        session_report_data=data,
        user_selected_date=session.consultation_date,
    )
    assert_payload_invariants(payload)
    return payload


def assert_payload_invariants(payload: RagIngestPayload) -> None:
    """Belt-and-braces check on the constants that must never drift."""
    if payload.user_selected_type != RAG_DOCUMENT_TYPE:
        raise Report2ContractError(
            f"user_selected_type must be {RAG_DOCUMENT_TYPE!r}, got {payload.user_selected_type!r}."
        )
    if "ocr_output" in payload.model_dump():
        # Unreachable while the field is absent from the model; kept so that
        # re-adding it fails loudly here instead of as a 400 from the RAG.
        raise Report2ContractError(
            "ocr_output must never be sent with session_report_data "
            "(the RAG answers 400 invalid_request)."
        )
    if any(char.isspace() for char in payload.document_id):
        raise Report2ContractError("document_id must not contain whitespace.")


def summarise_payload(payload: RagIngestPayload) -> dict[str, Any]:
    """Small, log-safe view of a payload (no clinical text)."""
    data = payload.session_report_data
    return {
        "document_id": payload.document_id,
        "user_selected_type": payload.user_selected_type,
        "user_selected_date": payload.user_selected_date,
        "text_size": data.text_size(),
        "treatment_plan_items": len(data.treatment_plan_items),
        "core_fields_present": [
            name for name in CORE_REPORT2_FIELDS if getattr(data, name)
        ],
    }


__all__ = [
    "RAG_DOCUMENT_TYPE",
    "Report2ContractError",
    "Report2EmptyError",
    "Report2TooLargeError",
    "assert_payload_invariants",
    "build_rag_payload",
    "enforce_contract",
    "ensure_newline_separated",
    "sections_match",
    "split_plan_items",
    "summarise_payload",
    "validate_session_report_data",
]
