"""CareOS - application entrypoint.

Run it::

    uvicorn main:app --reload --port 8000

Mounts:

* ``/api/v1/...``           the full stateful pipeline (sessions, consent,
                            guards, transcripts, report approval, RAG delivery)
                            from :mod:`app.router`.
* ``/process-consultation`` audio -> STT -> Agent 1  (one-shot, for the demo)
* ``/generate-reports``     text  -> Agent 1         (one-shot, for the demo)
* ``/health``, ``/schemas`` liveness + the JSON contract for the Web Demo

CORS is enabled for browser testing (the Web Demo runs from ``file://``, whose
origin is the literal string ``"null"``, so that value is allowed explicitly).

Nothing here holds a secret: the Groq key is read from ``GROQ_API_KEY`` at call
time, and the STT endpoint from ``REMOTE_STT_URL``.
"""

from __future__ import annotations

import logging
import os
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated, Any

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field

from app.config import get_settings
from app.db import init_db
from app.router import router as pipeline_router
from app.stt import STTError, build_stt_provider

logger = logging.getLogger("careos")
logging.basicConfig(level=logging.INFO, format="%(levelname)s %(name)s: %(message)s")

# --------------------------------------------------------------------------- #
# Agent 1 - imported from the agent_1 package at the repo root.
# The repo root is added to sys.path explicitly so this works whether uvicorn
# is started from stt_pipeline/ (the documented way) or from the repo root.
# --------------------------------------------------------------------------- #
_REPO_ROOT = Path(__file__).resolve().parent.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

try:  # pragma: no cover - exercised by the deployment, not by unit tests
    from agent_1.agent_1_reports import (
        AGENT_1_MODEL,
        Agent1Error,
        generate_agent_1_reports,
        normalize_report_1,
        normalize_report_2,
    )
    from agent_1.rag_ingest_preview import RagPayloadError, build_agent_1_result

    AGENT_1_AVAILABLE = True
except ImportError as exc:  # keeps the pipeline API usable on its own
    AGENT_1_AVAILABLE = False
    AGENT_1_MODEL = "openai/gpt-oss-120b"
    _IMPORT_ERROR = exc

    class Agent1Error(RuntimeError):  # type: ignore[no-redef]
        """Placeholder when the agent_1 package is not importable."""

    class RagPayloadError(ValueError):  # type: ignore[no-redef]
        """Placeholder when the agent_1 package is not importable."""

    def _agent1_missing(*_args: Any, **_kwargs: Any) -> Any:  # type: ignore[misc]
        raise HTTPException(
            status_code=503,
            detail={
                "code": "AGENT1_UNAVAILABLE",
                "message": f"agent_1 could not be imported: {_IMPORT_ERROR}",
            },
        )

    generate_agent_1_reports = normalize_report_1 = normalize_report_2 = _agent1_missing
    build_agent_1_result = _agent1_missing


settings = get_settings()

app = FastAPI(
    title="CareOS - STT + Agent 1",
    version="1.0.0",
    description=(
        "Speech-to-text pipeline and Agent 1 report generation "
        "(Report 1 patient_friendly + Report 2 session_report_data). "
        "Report 3 has been removed."
    ),
)

# --------------------------------------------------------------------------- #
# CORS - the Web Demo is opened from a file:// URL, whose Origin is "null".
# --------------------------------------------------------------------------- #
_allowed_origins = settings.cors_origin_list + [
    "http://localhost:8000",
    "http://127.0.0.1:8000",
    "http://localhost:5500",
    "http://127.0.0.1:5500",
    "null",
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=sorted(set(_allowed_origins)),
    allow_origin_regex=r"^https?://(localhost|127\.0\.0\.1)(:\d+)?$",
    allow_credentials=False,  # the demo sends no cookies; "*"-friendly headers
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
    expose_headers=["*"],
)


@app.on_event("startup")
def _startup() -> None:
    init_db(settings)
    logger.info(
        "CareOS ready | stt_provider=%s llm_model=%s agent1=%s",
        settings.stt_provider,
        os.environ.get("LLM_MODEL", AGENT_1_MODEL),
        "ok" if AGENT_1_AVAILABLE else "UNAVAILABLE",
    )


# --------------------------------------------------------------------------- #
# Models
# --------------------------------------------------------------------------- #
class GenerateReportsRequest(BaseModel):
    """``POST /generate-reports`` body - transcript in, two reports out."""

    transcript: str = Field(min_length=1, description="Approved/corrected transcript.")
    consultation_date: str | None = Field(default=None, description="YYYY-MM-DD; defaults to today.")
    approved_at: str | None = Field(default=None, description="ISO-8601 approval time.")
    patient_id: str = "patient_0001"
    document_id: str | None = Field(default=None, description="Stable RAG id; generated when absent.")
    user_selected_date: str | None = Field(default=None, description="YYYY-MM-DD or null.")


class HealthResponse(BaseModel):
    status: str
    time: str
    stt_provider: str
    remote_stt_configured: bool
    agent_1_model: str
    groq_key_configured: bool
    agent_1_available: bool


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def _error(status_code: int, code: str, message: str, **extra: Any) -> HTTPException:
    return HTTPException(status_code=status_code, detail={"code": code, "message": message, **extra})


def _wrap_agent_1_output(
    agent_output: dict[str, Any],
    *,
    patient_id: str,
    document_id: str | None,
    user_selected_date: str | None,
) -> dict[str, Any]:
    """Add the RAG ingest preview the backend / demo needs."""
    try:
        return build_agent_1_result(
            agent_output,
            patient_id=patient_id,
            document_id=document_id,
            user_selected_date=user_selected_date,
        )
    except RagPayloadError as exc:
        raise _error(422, "RAG_PAYLOAD_INVALID", str(exc)) from exc


def _build_response_body(
    *,
    source: str,
    transcript: str,
    agent_output: dict[str, Any],
    patient_id: str,
    document_id: str | None,
    user_selected_date: str | None,
    stt: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Assemble the single JSON shape both endpoints return.

    ``report_1`` and ``report_2`` are duplicated at the top level for convenience;
    the downstream hand-off lives under ``rag_ingest``.
    """
    wrapped = _wrap_agent_1_output(
        agent_output,
        patient_id=patient_id,
        document_id=document_id,
        user_selected_date=user_selected_date,
    )
    return {
        "ok": True,
        "source": source,
        "generated_at": datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        "transcript": transcript,
        "report_1": wrapped["report_1"],
        "report_2": wrapped["report_2"],
        "rag_ingest": wrapped["rag_ingest"],
        "stt": stt,
    }


async def _transcribe(
    audio: bytes,
    filename: str,
    content_type: str,
    language: str | None,
) -> tuple[str, dict[str, Any]]:
    """Run the existing STT provider and return ``(text, stt_metadata)``."""
    try:
        provider = build_stt_provider(settings)
    except STTError as exc:
        raise _error(503, exc.code, str(exc), retryable=exc.retryable) from exc

    try:
        result = await provider.transcribe(
            audio,
            language=language or settings.stt_language,
            hotwords=settings.hotword_list,
        )
    except STTError as exc:
        raise _error(
            503 if exc.retryable else 502, exc.code, str(exc), retryable=exc.retryable
        ) from exc
    finally:
        await provider.aclose()

    if result.is_empty:
        raise _error(422, "EMPTY_TRANSCRIPT", "No speech was detected in the recording.")

    metadata = {
        "provider": result.provider or settings.stt_provider,
        "model": result.model,
        "language": result.language,
        "duration_seconds": result.duration_seconds,
        "latency_ms": result.latency_ms,
        "segment_count": len(result.segments),
        "segments": result.to_segments(),
    }
    return result.text, metadata


# --------------------------------------------------------------------------- #
# Routes
# --------------------------------------------------------------------------- #
@app.get("/health", response_model=HealthResponse, tags=["meta"])
def health() -> HealthResponse:
    """Liveness + which integrations are configured (never returns secret values)."""
    return HealthResponse(
        status="ok",
        time=datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
        stt_provider=settings.stt_provider,
        remote_stt_configured=bool(settings.remote_stt_url),
        agent_1_model=os.environ.get("LLM_MODEL", AGENT_1_MODEL),
        groq_key_configured=bool(os.environ.get("GROQ_API_KEY") or os.environ.get("LLM_API_KEY")),
        agent_1_available=AGENT_1_AVAILABLE,
    )


@app.get("/schemas", tags=["meta"])
def schemas() -> dict[str, Any]:
    """The JSON the demo renders, so the contract is visible in one place."""
    return {
        "report_1": {
            "report_type": "patient_friendly",
            "consultation_summary": "string | null",
            "symptoms_and_diagnosis_simple": "string | null",
            "medications_and_treatment": ["string"],
            "required_tests": ["string"],
            "follow_up": {"instructions": "string | null", "suggested_date": "string | null"},
        },
        "report_2": {
            "consultation_date": "YYYY-MM-DD",
            "approved_at": "ISO-8601 | null",
            "chief_complaint": "string | null",
            "history_of_present_illness": "string | null",
            "assessment_and_diagnosis": "string | null",
            "treatment_plan": "string | null  (\\n separated)",
            "full_report_text": "string",
        },
        "rag_ingest": {
            "method": "POST",
            "endpoint": "/rag/ingest",
            "payload": {
                "patient_id": "string",
                "document_id": "session_YYYYMMDD_NN",
                "uploaded_at": "ISO-8601",
                "user_selected_type": "session_report",
                "user_selected_date": "YYYY-MM-DD | null",
                "session_report_data": "{report_2}",
            },
            "note": "ocr_output is NEVER included - the RAG answers 400 invalid_request.",
        },
    }


@app.post("/process-consultation", tags=["pipeline"])
async def process_consultation(
    file: Annotated[UploadFile, File(description="Audio: wav/webm/ogg/mp3/m4a/flac")],
    language: Annotated[str | None, Form()] = None,
    consultation_date: Annotated[str | None, Form()] = None,
    patient_id: Annotated[str, Form()] = "patient_0001",
    document_id: Annotated[str | None, Form()] = None,
    user_selected_date: Annotated[str | None, Form()] = None,
) -> JSONResponse:
    """Audio -> STT -> Agent 1, in one request.

    This is the one-shot path the Web Demo uses: record, stop, and the transcript
    plus both reports come back together.
    """
    audio = await file.read()
    if not audio:
        raise _error(422, "EMPTY_AUDIO", "The uploaded audio file is empty.")
    max_bytes = settings.max_audio_size_mb * 1024 * 1024
    if len(audio) > max_bytes:
        raise _error(413, "AUDIO_TOO_LARGE", f"Upload is {len(audio)} bytes; limit {max_bytes}.")

    transcript, stt_meta = await _transcribe(
        audio, file.filename or "consultation.webm", file.content_type or "audio/webm", language
    )

    try:
        agent_output = generate_agent_1_reports(
            transcript,
            consultation_date=consultation_date,
            approved_at=datetime.now(UTC).replace(microsecond=0).isoformat().replace("+00:00", "Z"),
            model=os.environ.get("LLM_MODEL", AGENT_1_MODEL),
        )
    except Agent1Error as exc:
        raise _error(502, "AGENT_1_FAILED", str(exc)) from exc
    except ValueError as exc:
        raise _error(422, "EMPTY_TRANSCRIPT", str(exc)) from exc

    body = _build_response_body(
        source="audio",
        transcript=transcript,
        agent_output=agent_output,
        patient_id=patient_id,
        document_id=document_id,
        user_selected_date=user_selected_date,
        stt=stt_meta,
    )
    return JSONResponse(body)


@app.post("/generate-reports", tags=["pipeline"])
def generate_reports(payload: GenerateReportsRequest) -> JSONResponse:
    """Transcript -> Agent 1 (no audio). Used by the demo's text box."""
    if not payload.transcript.strip():
        raise _error(422, "EMPTY_TRANSCRIPT", "The transcript is empty.")

    try:
        agent_output = generate_agent_1_reports(
            payload.transcript,
            consultation_date=payload.consultation_date,
            approved_at=payload.approved_at,
            model=os.environ.get("LLM_MODEL", AGENT_1_MODEL),
        )
    except Agent1Error as exc:
        raise _error(502, "AGENT_1_FAILED", str(exc)) from exc
    except ValueError as exc:
        raise _error(422, "EMPTY_TRANSCRIPT", str(exc)) from exc

    body = _build_response_body(
        source="text",
        transcript=payload.transcript.strip(),
        agent_output=agent_output,
        patient_id=payload.patient_id,
        document_id=payload.document_id,
        user_selected_date=payload.user_selected_date,
    )
    return JSONResponse(body)


@app.get("/", include_in_schema=False)
def serve_demo() -> Any:
    """Serve ``web_demo/index.html`` when it exists (same-origin, so no CORS at all)."""
    demo = _REPO_ROOT / "web_demo" / "index.html"
    if demo.is_file():
        return FileResponse(demo, media_type="text/html")
    return JSONResponse(
        {"message": "CareOS API is running.", "docs": "/docs", "demo": "web_demo/index.html"}
    )


# The stateful pipeline lives under its configured prefix (/api/v1 by default).
app.include_router(pipeline_router, prefix=settings.api_prefix)


def create_app() -> FastAPI:
    """Factory for ``uvicorn main:create_app --factory``."""
    return app


__all__ = ["app", "create_app"]
