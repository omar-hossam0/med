"""HTTP surface for the Agent 1 slice.

Mount it without owning the team's app::

    from app.router import router
    app.include_router(router, prefix=settings.api_prefix)   # -> /api/v1/sessions...

Routes (architecture doc section 10):

    POST   /sessions                                  create session + consent
    GET    /sessions/{session_id}                     current status
    POST   /sessions/{session_id}/transcribe          audio -> transcript (RECORDING -> DRAFT_READY)
    GET    /sessions/{session_id}/transcript          draft + segments
    PATCH  /sessions/{session_id}/transcript          doctor edits (version++)
    POST   /sessions/{session_id}/transcript/approve  -> TRANSCRIPT_APPROVED
    POST   /sessions/{session_id}/reports/generate    guarded 409/422, runs Agent 1
    GET    /sessions/{session_id}/reports             Report 1 + Report 2
    POST   /sessions/{session_id}/reports/approve     -> REPORTS_APPROVED, then RAG ingest

Design notes
------------
* Every state change goes through :mod:`app.state_guard`; this module never
  assigns ``session.status`` directly.
* Endpoints that only touch the database are ``def`` so FastAPI runs them in its
  threadpool. The three that call out (STT, LLM, RAG) are ``async def``.
* No path, URL or credential is hardcoded - everything comes from ``Settings``.
* Agent 1 produces exactly two reports. Report 1 never reaches the RAG: only
  ``build_rag_payload`` output is ever handed to ``ingest_report2``.
"""

from __future__ import annotations

import logging
from datetime import date
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, File, Form, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .agent1 import (
    Report2ContractError,
    ReportContext,
    ReportGenerator,
    build_rag_payload,
    validate_session_report_data,
)
from .config import Settings, get_settings
from .db import get_db
from .models import (
    ConsultationSession,
    Report,
    ReportBundle,
    ReportNo,
    ReportRead,
    ReportStatus,
    SessionCreate,
    SessionRead,
    SessionStatus,
    Transcript,
    TranscriptApproveRequest,
    TranscriptPatch,
    TranscriptRead,
    build_document_id,
    utcnow,
)
from .rag_client import RagIngestOutcome, ingest_report2
from .state_guard import (
    CareOSError,
    EmptyTranscriptError,
    InvalidStateTransitionError,
    ReportsNotGeneratedError,
    SessionNotFoundError,
    approve_reports,
    approve_transcript,
    assert_transition,
    guard_report_generation,
    mark_reports_generated,
    require_consent,
    require_reports_generated,
    require_transcript_editable,
    transition,
)
from .stt import STTError, build_stt_provider

logger = logging.getLogger(__name__)

router = APIRouter(tags=["careos-agent1"])


# --------------------------------------------------------------------------- #
# Router-local errors
# --------------------------------------------------------------------------- #
class TranscriptNotFoundError(CareOSError):
    """404 - no transcript has been produced for this session yet."""

    code = "TRANSCRIPT_NOT_FOUND"
    status_code = 404
    default_message = "This session has no transcript yet."


class TranscriptAlreadyReadyError(CareOSError):
    """409 - re-transcribing would discard the reviewed draft."""

    code = "TRANSCRIPT_ALREADY_READY"
    status_code = 409
    default_message = (
        "The transcript is already DRAFT_READY. Re-send with force=true to "
        "replace it, or edit it with PATCH /transcript."
    )


class TranscriptVersionConflictError(CareOSError):
    """409 - the doctor edited a stale version of the draft."""

    code = "VERSION_CONFLICT"
    status_code = 409
    default_message = "The transcript changed since you loaded it; reload and retry."


class EmptyAudioError(CareOSError):
    """422 - the uploaded audio is empty."""

    code = "EMPTY_AUDIO"
    status_code = 422
    default_message = "The uploaded audio file is empty."


class AudioTooLargeError(CareOSError):
    """413 - the upload exceeds ``MAX_AUDIO_SIZE_MB``."""

    code = "AUDIO_TOO_LARGE"
    status_code = 413
    default_message = "The uploaded audio file is too large."


class STTFailureError(CareOSError):
    """503 - the configured STT provider is unavailable or failed."""

    code = "STT_FAILED"
    status_code = 503
    default_message = "Speech-to-text is unavailable right now."


class DocumentIdConflictError(CareOSError):
    """409 - a concurrent request took the same ``document_id``."""

    code = "DOCUMENT_ID_CONFLICT"
    status_code = 409
    default_message = "Could not allocate a unique document_id; retry the request."


# --------------------------------------------------------------------------- #
# Response models
# --------------------------------------------------------------------------- #
class TranscribeResponse(BaseModel):
    """Result of one transcription pass."""

    session_id: str
    status: SessionStatus
    provider: str
    model: str | None = None
    latency_ms: int | None = None
    segment_count: int = 0
    transcript: TranscriptRead


class ReportGenerationResponse(BaseModel):
    """The two freshly generated drafts."""

    generation_mode: Literal["llm", "mock"]
    model: str
    latency_ms: int
    reports: ReportBundle


class RagDeliveryInfo(BaseModel):
    """Delivery status of Report 2 to the RAG."""

    accepted: bool
    document_id: str
    status_code: int | None = None
    error_code: str | None = None
    retryable: bool = False

    @classmethod
    def from_outcome(cls, outcome: RagIngestOutcome) -> RagDeliveryInfo:
        return cls(
            accepted=outcome.accepted,
            document_id=outcome.document_id,
            status_code=outcome.status_code,
            error_code=outcome.error_code,
            retryable=outcome.retryable,
        )


class ReportsApproveResponse(BaseModel):
    """Approved reports plus the RAG hand-off result."""

    reports: ReportBundle
    rag: RagDeliveryInfo


class ReportsApproveRequest(BaseModel):
    """``POST /sessions/{id}/reports/approve`` body."""

    model_config = {"extra": "forbid"}

    doctor_id: str = Field(min_length=1, description="Doctor signing the reports off.")
    signature: str | None = Field(default=None, description="Optional e-signature.")


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def _get_session_or_404(db: Session, session_id: str) -> ConsultationSession:
    session = db.get(ConsultationSession, session_id)
    if session is None:
        raise SessionNotFoundError(
            f"Session {session_id!r} does not exist.", session_id=session_id
        )
    return session


def _get_transcript_or_404(session: ConsultationSession) -> Transcript:
    if session.transcript is None:
        raise TranscriptNotFoundError(session_id=session.id)
    return session.transcript


def _allocate_document_id(
    db: Session, consultation_date: date, settings: Settings
) -> str:
    """Next free ``session_YYYYMMDD_NN`` for that date.

    Reads the sequences already issued for the date and takes ``max + 1``,
    rather than counting rows: a deleted session would otherwise make
    ``count() + 1`` hand out a number that is already in use. Keeping the id
    monotonic also means a number is never recycled, which matters because the
    RAG treats ``document_id`` as an audit key.

    The unique constraint on ``document_id`` is still the real guard against a
    concurrent insert; this just makes the common case collision-free.
    """
    prefix = settings.document_id_prefix
    stem = f"{prefix}_{consultation_date:%Y%m%d}_"

    issued = db.scalars(
        select(ConsultationSession.document_id).where(
            ConsultationSession.document_id.like(f"{stem}%")
        )
    ).all()

    highest = 0
    taken: set[int] = set()
    for document_id in issued:
        suffix = document_id[len(stem) :] if document_id.startswith(stem) else ""
        if suffix.isdigit():
            value = int(suffix)
            taken.add(value)
            highest = max(highest, value)

    candidate = highest + 1
    while candidate in taken:  # defensive: never reuse an issued number
        candidate += 1
    return build_document_id(consultation_date, candidate, prefix=prefix)


def _load_reports(db: Session, session_id: str) -> list[Report]:
    return list(
        db.scalars(
            select(Report).where(Report.session_id == session_id).order_by(Report.report_no)
        )
    )


def _build_bundle(db: Session, session: ConsultationSession) -> ReportBundle:
    return ReportBundle(
        session_id=session.id,
        document_id=session.document_id,
        status=session.status,
        reports=[ReportRead.model_validate(row) for row in _load_reports(db, session.id)],
    )


def _persist_audio(
    settings: Settings, session: ConsultationSession, data: bytes, filename: str | None
) -> str:
    """Write the audio beside the text (never to an LLM) and return its key.

    Storage-side encryption is still to do; the file is kept separate from the
    transcript so that can be added without touching this flow.
    """
    settings.ensure_storage_dirs()
    suffix = Path(filename or "").suffix.lower() or ".wav"
    key = f"audio/{session.document_id}_{int(utcnow().timestamp())}{suffix}"
    target = settings.storage_path / key
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)
    return key


def _upsert_reports(
    db: Session,
    session: ConsultationSession,
    report2: Any,
    *,
    report1: dict[str, Any],
    latencies: dict[int, int] | None = None,
) -> None:
    """Insert or refresh the two report rows for this session."""
    existing = {row.report_no: row for row in _load_reports(db, session.id)}
    contents: dict[int, dict[str, Any]] = {
        int(ReportNo.PATIENT_FRIENDLY): {"content_md": None, "content": report1},
        int(ReportNo.SESSION_REPORT_DATA): {"content_md": None, "content": report2.model_dump()},
    }
    timings = latencies or {}
    for report_no, values in contents.items():
        row = existing.get(report_no)
        if row is None:
            row = Report(session_id=session.id, report_no=report_no)
            db.add(row)
        row.content_md = values["content_md"]
        row.content = values["content"]
        row.status = ReportStatus.DRAFT
        row.approved_at = None
        row.latency_ms = timings.get(report_no)


# --------------------------------------------------------------------------- #
# Sessions
# --------------------------------------------------------------------------- #
@router.post("/sessions", response_model=SessionRead, status_code=201)
def create_session(
    payload: SessionCreate,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> SessionRead:
    """Start a consultation. Consent is mandatory and ``document_id`` is minted here."""
    consent = require_consent(payload.consent)  # 403 if either flag is missing

    now = utcnow()
    consultation_date = now.date()
    document_id = _allocate_document_id(db, consultation_date, settings)

    session = ConsultationSession(
        patient_id=payload.patient_id,
        doctor_id=payload.doctor_id,
        appointment_id=payload.appointment_id,
        document_id=document_id,
        consent_json=consent,
        consent_version=str(consent.get("consent_version") or settings.consent_version),
        consent_given_at=now,
        language_hint=payload.language_hint,
        stt_provider=settings.stt_provider,
        consultation_date=consultation_date,
    )
    db.add(session)
    try:
        db.commit()
    except IntegrityError as exc:  # concurrent request took the same document_id
        db.rollback()
        raise DocumentIdConflictError(document_id=document_id) from exc

    db.refresh(session)
    logger.info("session created: id=%s document_id=%s", session.id, session.document_id)
    return SessionRead.model_validate(session)


@router.get("/sessions/{session_id}", response_model=SessionRead)
def get_session(session_id: str, db: Annotated[Session, Depends(get_db)]) -> SessionRead:
    """Current status and metadata of one session."""
    return SessionRead.model_validate(_get_session_or_404(db, session_id))


# --------------------------------------------------------------------------- #
# Transcription
# --------------------------------------------------------------------------- #
@router.post("/sessions/{session_id}/transcribe", response_model=TranscribeResponse)
async def transcribe_session(
    session_id: str,
    file: Annotated[UploadFile, File(description="Audio chunk (wav/webm/ogg/mp3/m4a/flac)")],
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
    language: Annotated[str | None, Form()] = None,
    offset_seconds: Annotated[float, Form()] = 0.0,
    force: Annotated[bool, Form()] = False,
) -> TranscribeResponse:
    """Transcribe an audio chunk and move ``RECORDING -> DRAFT_READY``.

    ``force=true`` allows replacing an existing draft (for example after a bad
    transcription); the doctor's edits are discarded, so the API says so
    explicitly rather than silently overwriting them.
    """
    session = _get_session_or_404(db, session_id)

    if session.status is SessionStatus.DRAFT_READY and not force:
        raise TranscriptAlreadyReadyError(current_status=session.status)
    if session.status not in (SessionStatus.RECORDING, SessionStatus.DRAFT_READY):
        raise InvalidStateTransitionError(
            f"Transcription is only possible while RECORDING or DRAFT_READY, "
            f"current status is {session.status.value}.",
            current_status=session.status,
        )

    data = await file.read()
    if not data:
        raise EmptyAudioError()
    max_bytes = settings.max_audio_size_mb * 1024 * 1024
    if len(data) > max_bytes:
        raise AudioTooLargeError(
            f"Upload is {len(data)} bytes; the limit is {max_bytes}.",
            max_audio_size_mb=settings.max_audio_size_mb,
        )

    try:
        provider = build_stt_provider(settings)
    except STTError as exc:
        raise STTFailureError(str(exc), provider_code=exc.code) from exc

    try:
        result = await provider.transcribe(
            data,
            language=language or settings.stt_language,
            hotwords=settings.hotword_list,
            offset_seconds=offset_seconds,
        )
    except STTError as exc:
        raise STTFailureError(str(exc), provider_code=exc.code) from exc
    finally:
        await provider.aclose()

    if result.is_empty:
        raise EmptyTranscriptError(
            "No speech was detected in the uploaded audio."
        )

    transcript = session.transcript
    if transcript is None:
        transcript = Transcript(session_id=session.id, version=1)
        db.add(transcript)
    else:
        transcript.version += 1
        transcript.edited_text = None  # a fresh transcription supersedes old edits

    transcript.segments = result.to_segments()
    transcript.stt_model = result.model or settings.stt_model_size
    transcript.stt_latency_ms = result.latency_ms
    transcript.updated_at = utcnow()

    if result.duration_seconds:
        session.duration_ms = int(result.duration_seconds * 1000)
    session.audio_object_key = _persist_audio(settings, session, data, file.filename)

    # RECORDING -> DRAFT_READY; from DRAFT_READY this is the legal self-loop.
    transition(session, SessionStatus.DRAFT_READY, action="storing the transcript")

    db.commit()
    db.refresh(session)
    db.refresh(transcript)

    logger.info(
        "transcribed: session=%s segments=%d latency_ms=%s",
        session.id,
        len(result.segments),
        result.latency_ms,
    )
    return TranscribeResponse(
        session_id=session.id,
        status=session.status,
        provider=result.provider or settings.stt_provider,
        model=result.model,
        latency_ms=result.latency_ms,
        segment_count=len(result.segments),
        transcript=TranscriptRead.model_validate(transcript),
    )


@router.get("/sessions/{session_id}/transcript", response_model=TranscriptRead)
def get_transcript(session_id: str, db: Annotated[Session, Depends(get_db)]) -> TranscriptRead:
    """The current draft, with per-segment timestamps for audio sync."""
    session = _get_session_or_404(db, session_id)
    return TranscriptRead.model_validate(_get_transcript_or_404(session))


@router.patch("/sessions/{session_id}/transcript", response_model=TranscriptRead)
def patch_transcript(
    session_id: str,
    payload: TranscriptPatch,
    db: Annotated[Session, Depends(get_db)],
) -> TranscriptRead:
    """Save the doctor's corrections while the session is ``DRAFT_READY``."""
    session = _get_session_or_404(db, session_id)
    require_transcript_editable(session)  # 409 unless DRAFT_READY
    transcript = _get_transcript_or_404(session)

    if payload.expected_version is not None and payload.expected_version != transcript.version:
        raise TranscriptVersionConflictError(
            f"Expected version {payload.expected_version}, current version is {transcript.version}.",
            expected_version=payload.expected_version,
            current_version=transcript.version,
        )

    transcript.edited_text = payload.edited_text
    transcript.version += 1
    transcript.updated_at = utcnow()

    db.commit()
    db.refresh(transcript)
    return TranscriptRead.model_validate(transcript)


@router.post("/sessions/{session_id}/transcript/approve", response_model=TranscriptRead)
def approve_session_transcript(
    session_id: str,
    payload: TranscriptApproveRequest,
    db: Annotated[Session, Depends(get_db)],
) -> TranscriptRead:
    """Doctor sign-off: ``DRAFT_READY -> TRANSCRIPT_APPROVED``, opening Agent 1."""
    session = _get_session_or_404(db, session_id)

    # State is checked before the transcript row is looked up: a session that
    # never reached DRAFT_READY usually has no transcript yet, and answering 404
    # "transcript not found" would hide the real reason (409, wrong state).
    assert_transition(
        session.status,
        SessionStatus.TRANSCRIPT_APPROVED,
        action="approving the transcript",
    )
    transcript = _get_transcript_or_404(session)

    # 409 if not DRAFT_READY, 422 if the text is empty.
    approve_transcript(session, transcript, doctor_id=payload.doctor_id)

    db.commit()
    # The session's status/updated_at changed in this request and are read again
    # below (and by the logger), so reload it rather than trusting the cache.
    db.refresh(session)
    db.refresh(transcript)
    logger.info("transcript approved: session=%s doctor=%s", session.id, payload.doctor_id)
    return TranscriptRead.model_validate(transcript)


# --------------------------------------------------------------------------- #
# Reports
# --------------------------------------------------------------------------- #
@router.post("/sessions/{session_id}/reports/generate", response_model=ReportGenerationResponse)
async def generate_session_reports(
    session_id: str,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ReportGenerationResponse:
    """Run Agent 1 on the approved transcript.

    Hard guard: 409 unless ``TRANSCRIPT_APPROVED``, then 422 if the text is
    empty. Both come from :func:`app.state_guard.guard_report_generation`.
    """
    session = _get_session_or_404(db, session_id)
    transcript = session.transcript
    approved_text = guard_report_generation(session, transcript.text if transcript else None)

    generator = ReportGenerator(settings)
    try:
        generated = await generator.generate(
            approved_text,
            context=ReportContext(
                consultation_date=session.consultation_date,
                language=session.language_hint,
            ),
        )
    finally:
        await generator.aclose()

    # Contract pre-flight: a Report 2 the RAG would reject never reaches the DB.
    report2 = validate_session_report_data(
        generated.session_report_data, settings=settings
    )

    _upsert_reports(
        db,
        session,
        report2,
        report1=generated.patient_friendly,
        latencies=dict(generated.report_latencies_ms),
    )
    mark_reports_generated(session)  # TRANSCRIPT_APPROVED -> REPORTS_GENERATED

    db.commit()
    db.refresh(session)

    logger.info(
        "reports generated: session=%s mode=%s latency_ms=%s",
        session.id,
        generated.mode,
        generated.latency_ms,
    )
    return ReportGenerationResponse(
        generation_mode=generated.mode,
        model=generated.model,
        latency_ms=generated.latency_ms,
        reports=_build_bundle(db, session),
    )


@router.get("/sessions/{session_id}/reports", response_model=ReportBundle)
def get_session_reports(session_id: str, db: Annotated[Session, Depends(get_db)]) -> ReportBundle:
    """The two reports (drafts or approved)."""
    session = _get_session_or_404(db, session_id)
    if not _load_reports(db, session.id):
        raise ReportsNotGeneratedError(
            "No reports exist for this session yet; call /reports/generate first.",
            current_status=session.status,
        )
    return _build_bundle(db, session)


@router.post("/sessions/{session_id}/reports/approve", response_model=ReportsApproveResponse)
async def approve_session_reports(
    session_id: str,
    payload: ReportsApproveRequest,
    db: Annotated[Session, Depends(get_db)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> ReportsApproveResponse:
    """Doctor sign-off on the reports, then Report 2 goes to the RAG.

    Order matters: Report 2 is validated *before* the state changes, so a
    contract violation cannot leave the session half-approved. Delivery itself is
    best-effort - the reports stay approved even if the RAG is unreachable, and
    the ``rag_ingestions`` row records the failure for a later retry.
    """
    session = _get_session_or_404(db, session_id)
    require_reports_generated(session)  # 409 unless REPORTS_GENERATED

    reports = _load_reports(db, session.id)
    report2_row = next(
        (row for row in reports if row.report_no == int(ReportNo.SESSION_REPORT_DATA)), None
    )
    if report2_row is None or not report2_row.content:
        raise Report2ContractError("Report 2 is missing; generate the reports again.")

    # 422 / 413 before any state change.
    report2 = validate_session_report_data(report2_row.content, settings=settings)

    approve_reports(session, doctor_id=payload.doctor_id)  # -> REPORTS_APPROVED
    for row in reports:
        row.status = ReportStatus.APPROVED
        row.approved_at = session.reports_approved_at
    db.commit()
    # Reload: build_rag_payload below reads reports_approved_at, and the final
    # bundle reads status, both of which this request just changed.
    db.refresh(session)

    # Now that reports_approved_at exists, the payload can carry it.
    rag_payload = build_rag_payload(session, report2, settings=settings)
    outcome = await ingest_report2(db, session, rag_payload, settings=settings)
    db.commit()
    db.refresh(session)

    if not outcome.accepted:
        logger.warning(
            "rag ingestion not accepted: session=%s document_id=%s code=%s retryable=%s",
            session.id,
            outcome.document_id,
            outcome.error_code,
            outcome.retryable,
        )

    return ReportsApproveResponse(
        reports=_build_bundle(db, session),
        rag=RagDeliveryInfo.from_outcome(outcome),
    )


__all__ = ["router"]
