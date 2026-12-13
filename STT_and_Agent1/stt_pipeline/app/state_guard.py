"""CareOS - strict session state machine and hard backend guards.

This module is the *only* place allowed to move a session between statuses.
Routers call these functions; they never assign ``session.status`` themselves.

Two guarantees it provides, exactly as locked in the integration agreement:

1. **No report from an unapproved transcript.**
   ``POST /sessions/{id}/reports/generate`` must answer ``409`` when the session
   is not in ``TRANSCRIPT_APPROVED``. The request is well-formed, it simply
   conflicts with the current state - hence 409, not 400.

2. **No report from an empty transcript.**
   Even in the right state, a blank transcript is unprocessable content: ``422``.

Why 409 and not 400 for the first case: the payload is valid, the *state* is not.
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime
from typing import Any, ClassVar, Final

from fastapi import HTTPException, status

from .models import (
    ConsultationSession,
    SessionStatus,
    Transcript,
    utcnow,
)

# --------------------------------------------------------------------------- #
# The state machine
# --------------------------------------------------------------------------- #
SESSION_STATUS_ORDER: Final[tuple[SessionStatus, ...]] = (
    SessionStatus.RECORDING,
    SessionStatus.DRAFT_READY,
    SessionStatus.TRANSCRIPT_APPROVED,
    SessionStatus.REPORTS_GENERATED,
    SessionStatus.REPORTS_APPROVED,
)

#: Legal moves. A self-loop means "same status, new version" (doctor edits a
#: draft transcript, doctor asks for one report to be regenerated).
ALLOWED_TRANSITIONS: Final[dict[SessionStatus, frozenset[SessionStatus]]] = {
    SessionStatus.RECORDING: frozenset({SessionStatus.DRAFT_READY}),
    SessionStatus.DRAFT_READY: frozenset(
        {SessionStatus.DRAFT_READY, SessionStatus.TRANSCRIPT_APPROVED}
    ),
    SessionStatus.TRANSCRIPT_APPROVED: frozenset({SessionStatus.REPORTS_GENERATED}),
    SessionStatus.REPORTS_GENERATED: frozenset(
        {SessionStatus.REPORTS_GENERATED, SessionStatus.REPORTS_APPROVED}
    ),
    SessionStatus.REPORTS_APPROVED: frozenset(),
}

#: The single gateway into Agent 1.
REPORT_GENERATION_GATE: Final[SessionStatus] = SessionStatus.TRANSCRIPT_APPROVED

#: Statuses in which the doctor may still edit the transcript.
TRANSCRIPT_EDITABLE_STATUSES: Final[frozenset[SessionStatus]] = frozenset(
    {SessionStatus.DRAFT_READY}
)


# --------------------------------------------------------------------------- #
# Errors - HTTPException subclasses so FastAPI renders them directly
# --------------------------------------------------------------------------- #
class CareOSError(HTTPException):
    """Base class for guard failures; ``detail`` always carries a stable code."""

    code: ClassVar[str] = "CAREOS_ERROR"
    status_code: ClassVar[int] = status.HTTP_400_BAD_REQUEST
    default_message: ClassVar[str] = "Request rejected by the CareOS state machine."

    def __init__(self, message: str | None = None, **extra: Any) -> None:
        detail: dict[str, Any] = {
            "code": self.code,
            "message": message or self.default_message,
        }
        for key, value in extra.items():
            if value is None:
                continue
            detail[key] = value.value if isinstance(value, SessionStatus) else value
        super().__init__(status_code=self.status_code, detail=detail)


class SessionNotFoundError(CareOSError):
    """404 - the session id does not exist."""

    code = "SESSION_NOT_FOUND"
    status_code = status.HTTP_404_NOT_FOUND
    default_message = "Session not found."


class ConsentRequiredError(CareOSError):
    """403 - no recording / AI-processing consent on file."""

    code = "CONSENT_REQUIRED"
    status_code = status.HTTP_403_FORBIDDEN
    default_message = (
        "Recording consent and AI-processing consent are both required "
        "before a consultation can start."
    )


class InvalidStateTransitionError(CareOSError):
    """409 - the requested move is not in the state machine."""

    code = "INVALID_STATE_TRANSITION"
    status_code = status.HTTP_409_CONFLICT
    default_message = "That transition is not allowed from the current session status."


class TranscriptNotEditableError(CareOSError):
    """409 - the transcript is no longer (or not yet) editable."""

    code = "TRANSCRIPT_NOT_EDITABLE"
    status_code = status.HTTP_409_CONFLICT
    default_message = "The transcript can only be edited while the session is DRAFT_READY."


class ReportGenerationBlockedError(CareOSError):
    """409 - reports requested before the transcript was approved."""

    code = "TRANSCRIPT_NOT_APPROVED"
    status_code = status.HTTP_409_CONFLICT
    default_message = "Report generation requires an approved transcript."


class EmptyTranscriptError(CareOSError):
    """422 - approved status but no usable text."""

    code = "EMPTY_TRANSCRIPT"
    status_code = 422  # Unprocessable Content; literal avoids a renamed constant.
    default_message = "Transcript text is empty; there is nothing to generate reports from."


class ReportsNotGeneratedError(CareOSError):
    """409 - approval requested before the reports exist."""

    code = "REPORTS_NOT_GENERATED"
    status_code = status.HTTP_409_CONFLICT
    default_message = "Reports must be generated before they can be approved."


# --------------------------------------------------------------------------- #
# Pure state helpers
# --------------------------------------------------------------------------- #
def _as_status(value: SessionStatus | str) -> SessionStatus:
    """Coerce a raw string (e.g. from a JSON body or a legacy row) to the enum."""
    return value if isinstance(value, SessionStatus) else SessionStatus(value)


def status_index(value: SessionStatus | str) -> int:
    """Position of a status in the pipeline (0 = RECORDING)."""
    return SESSION_STATUS_ORDER.index(_as_status(value))


def is_terminal(value: SessionStatus | str) -> bool:
    """``REPORTS_APPROVED`` is the end of this slice's pipeline."""
    return not ALLOWED_TRANSITIONS[_as_status(value)]


def is_at_least(value: SessionStatus | str, minimum: SessionStatus | str) -> bool:
    """True when ``value`` is at or past ``minimum`` in pipeline order."""
    return status_index(value) >= status_index(minimum)


def can_transition(current: SessionStatus | str, target: SessionStatus | str) -> bool:
    """Non-raising check, handy for the frontend's "what can I click" logic."""
    try:
        current_status = _as_status(current)
        target_status = _as_status(target)
    except (TypeError, ValueError):
        return False
    return target_status in ALLOWED_TRANSITIONS[current_status]


def assert_transition(
    current: SessionStatus | str,
    target: SessionStatus | str,
    *,
    action: str | None = None,
) -> None:
    """Raise :class:`InvalidStateTransitionError` (409) for an illegal move."""
    if can_transition(current, target):
        return
    current_status = _as_status(current)
    target_status = _as_status(target)
    suffix = f" while {action}" if action else ""
    raise InvalidStateTransitionError(
        f"Cannot move the session from {current_status.value} "
        f"to {target_status.value}{suffix}.",
        current_status=current_status,
        target_status=target_status,
    )


def transition(
    session: ConsultationSession,
    target: SessionStatus,
    *,
    now: datetime | None = None,
    action: str | None = None,
) -> SessionStatus:
    """Validate and apply a transition, returning the new status."""
    assert_transition(session.status, target, action=action)
    timestamp = now or utcnow()
    session.status = target
    session.updated_at = timestamp
    return session.status


# --------------------------------------------------------------------------- #
# Consent
# --------------------------------------------------------------------------- #
def _consent_flag(consent: Any, key: str) -> bool:
    if consent is None:
        return False
    if isinstance(consent, Mapping):
        return bool(consent.get(key))
    return bool(getattr(consent, key, False))


def require_consent(consent: Any) -> dict[str, Any]:
    """Enforce consent before a session starts; return it as a plain dict.

    Accepts either a :class:`~app.models.ConsentPayload` or a raw mapping, so the
    same guard works for API input and for rows loaded from the database.
    """
    missing = [
        name
        for name in ("recording", "ai_processing")
        if not _consent_flag(consent, name)
    ]
    if missing:
        raise ConsentRequiredError(
            "Consent is required before a consultation can start.",
            missing_consents=missing,
        )
    if isinstance(consent, Mapping):
        return dict(consent)
    dump = getattr(consent, "model_dump", None)
    if callable(dump):
        return dict(dump())
    return {"recording": True, "ai_processing": True}


def require_session_consent(session: ConsultationSession) -> dict[str, Any]:
    """Re-check the consent stored on an existing session."""
    return require_consent(session.consent_json)


# --------------------------------------------------------------------------- #
# Transcript guards
# --------------------------------------------------------------------------- #
def require_non_empty_transcript(text: str | None) -> str:
    """Return the stripped text, or raise 422 when it carries no content."""
    cleaned = (text or "").strip()
    if not cleaned:
        raise EmptyTranscriptError()
    return cleaned


def require_transcript_editable(session: ConsultationSession) -> None:
    """The doctor may only edit a transcript that is still a draft."""
    current = _as_status(session.status)
    if current not in TRANSCRIPT_EDITABLE_STATUSES:
        raise TranscriptNotEditableError(
            f"Transcript editing requires status DRAFT_READY, "
            f"current status is {current.value}.",
            current_status=current,
        )


def require_transcript_approved(session: ConsultationSession) -> None:
    """409 unless the session sits exactly on the Agent 1 gateway."""
    current = _as_status(session.status)
    if current != REPORT_GENERATION_GATE:
        raise ReportGenerationBlockedError(
            f"Report generation requires status {REPORT_GENERATION_GATE.value}, "
            f"current status is {current.value}.",
            current_status=current,
            required_status=REPORT_GENERATION_GATE,
        )


# --------------------------------------------------------------------------- #
# The composed hard guard for POST /reports/generate
# --------------------------------------------------------------------------- #
def guard_report_generation(
    session: ConsultationSession,
    transcript_text: str | None,
) -> str:
    """The single check every report-generation call must pass.

    Order matters and mirrors the contract: state first (409), then content (422).

    Returns the cleaned transcript text that may be handed to Agent 1.
    """
    require_transcript_approved(session)
    return require_non_empty_transcript(transcript_text)


# --------------------------------------------------------------------------- #
# Report approval guard
# --------------------------------------------------------------------------- #
def require_reports_generated(session: ConsultationSession) -> None:
    """409 unless the two drafts exist and are awaiting sign-off."""
    current = _as_status(session.status)
    if current != SessionStatus.REPORTS_GENERATED:
        raise ReportsNotGeneratedError(
            f"Report approval requires status REPORTS_GENERATED, "
            f"current status is {current.value}.",
            current_status=current,
        )


# --------------------------------------------------------------------------- #
# Convenience transitions used by the router
# --------------------------------------------------------------------------- #
def mark_draft_ready(
    session: ConsultationSession,
    *,
    now: datetime | None = None,
) -> SessionStatus:
    """``RECORDING -> DRAFT_READY`` once the STT has produced a draft."""
    return transition(session, SessionStatus.DRAFT_READY, now=now, action="finalising the recording")


def approve_transcript(
    session: ConsultationSession,
    transcript: Transcript,
    *,
    doctor_id: str,
    approved_text: str | None = None,
    now: datetime | None = None,
) -> str:
    """Approve the doctor-reviewed transcript and open the Agent 1 gateway.

    Returns the exact text that was approved (this is what Agent 1 will read).
    """
    assert_transition(
        session.status,
        SessionStatus.TRANSCRIPT_APPROVED,
        action="approving the transcript",
    )
    # Fall back from an explicit text, to the doctor's edits, to the raw STT
    # segments - so approving straight after transcription never 422s on a
    # transcript that does have content, only on one that genuinely has none.
    candidate = approved_text if approved_text is not None else (transcript.edited_text or transcript.text)
    final_text = require_non_empty_transcript(candidate)
    timestamp = now or utcnow()
    transcript.edited_text = final_text
    transcript.approved_by = doctor_id
    transcript.approved_at = timestamp
    session.status = SessionStatus.TRANSCRIPT_APPROVED
    session.updated_at = timestamp
    return final_text


def mark_reports_generated(
    session: ConsultationSession,
    *,
    now: datetime | None = None,
) -> SessionStatus:
    """``TRANSCRIPT_APPROVED -> REPORTS_GENERATED`` after both drafts land."""
    return transition(
        session, SessionStatus.REPORTS_GENERATED, now=now, action="storing the generated reports"
    )


def approve_reports(
    session: ConsultationSession,
    *,
    doctor_id: str,
    now: datetime | None = None,
) -> SessionStatus:
    """``REPORTS_GENERATED -> REPORTS_APPROVED``; only then may Report 2 be ingested."""
    require_reports_generated(session)
    timestamp = now or utcnow()
    new_status = transition(
        session, SessionStatus.REPORTS_APPROVED, now=timestamp, action="approving the reports"
    )
    session.reports_approved_by = doctor_id
    session.reports_approved_at = timestamp
    return new_status


__all__ = [
    "ALLOWED_TRANSITIONS",
    "REPORT_GENERATION_GATE",
    "SESSION_STATUS_ORDER",
    "TRANSCRIPT_EDITABLE_STATUSES",
    "CareOSError",
    "ConsentRequiredError",
    "EmptyTranscriptError",
    "InvalidStateTransitionError",
    "ReportGenerationBlockedError",
    "ReportsNotGeneratedError",
    "SessionNotFoundError",
    "TranscriptNotEditableError",
    "approve_reports",
    "approve_transcript",
    "assert_transition",
    "can_transition",
    "guard_report_generation",
    "is_at_least",
    "is_terminal",
    "mark_draft_ready",
    "mark_reports_generated",
    "require_consent",
    "require_non_empty_transcript",
    "require_reports_generated",
    "require_session_consent",
    "require_transcript_approved",
    "require_transcript_editable",
    "status_index",
    "transition",
]
