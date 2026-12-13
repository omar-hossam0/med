"""Shared fixtures for the CareOS Agent 1 contract suite.

Every test gets its own SQLite file and storage directory under ``tmp_path``, so
the suite never touches ``careos_agent1.db`` and tests cannot leak state into
each other. The cached settings and engine are reset around each test because
both are process-wide singletons in ``app.config`` / ``app.db``.
"""

from __future__ import annotations

import json
from collections.abc import Callable, Iterator
from datetime import date
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from app import router as router_module
from app.config import Settings, get_settings, reset_settings_cache
from app.db import get_session_factory, init_db, reset_db_state
from app.models import (
    ConsultationSession,
    SessionStatus,
    Transcript,
    build_document_id,
)
from app.rag_client import RagClient
from app.stt.base import TranscriptionResult, TranscriptionSegment

#: A realistic mixed Arabic/English dictation, already dose-normalised, so the
#: deterministic Report 2 extractor finds something to work with.
DEFAULT_SEGMENTS: tuple[TranscriptionSegment, ...] = (
    TranscriptionSegment(0.0, 4.5, "المريض يشكو من صداع مستمر من أسبوعين"),
    TranscriptionSegment(4.5, 9.0, "no fever, blood pressure 150 over 95"),
    TranscriptionSegment(9.0, 13.5, "start Amlodipine 5 mg once daily"),
    TranscriptionSegment(13.5, 17.0, "order CBC and creatinine"),
    TranscriptionSegment(17.0, 21.0, "allergic to penicillin"),
    TranscriptionSegment(21.0, 25.0, "follow up in two weeks"),
)


# --------------------------------------------------------------------------- #
# Settings / database
# --------------------------------------------------------------------------- #
@pytest.fixture()
def settings(tmp_path: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch) -> Iterator[Settings]:
    """Isolated settings pointing at a throwaway database and storage dir."""
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("DEBUG", "true")
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{(tmp_path / 'test.db').as_posix()}")
    monkeypatch.setenv("STORAGE_DIR", (tmp_path / "storage").as_posix())
    monkeypatch.setenv("LLM_API_KEY", "")  # force the deterministic generator
    monkeypatch.setenv("STT_PROVIDER", "remote_gpu")
    monkeypatch.setenv("REMOTE_STT_URL", "https://stt.invalid")
    monkeypatch.setenv("RAG_BASE_URL", "https://rag.invalid")
    monkeypatch.setenv("RAG_API_KEY", "test-rag-key")

    reset_settings_cache()
    reset_db_state()
    config = get_settings()
    init_db(config)

    yield config

    reset_db_state()
    reset_settings_cache()


@pytest.fixture()
def session_factory(settings: Settings) -> sessionmaker[Session]:
    """Factory for short-lived sessions used to assert on committed rows."""
    return get_session_factory()


# --------------------------------------------------------------------------- #
# Fakes
# --------------------------------------------------------------------------- #
class FakeSTT:
    """In-process STT provider - no network, deterministic output."""

    name = "fake"

    def __init__(self, segments: tuple[TranscriptionSegment, ...] | None = None) -> None:
        self.segments = DEFAULT_SEGMENTS if segments is None else segments
        self.calls = 0

    async def transcribe(
        self,
        audio: Any,
        *,
        language: str | None = None,
        hotwords: Any = None,
        offset_seconds: float = 0.0,
    ) -> TranscriptionResult:
        self.calls += 1
        duration = self.segments[-1].end if self.segments else 0.0
        return TranscriptionResult(
            segments=self.segments,
            language=language or "ar",
            duration_seconds=duration,
            model="fake-whisper",
            provider=self.name,
            latency_ms=5,
        )

    async def aclose(self) -> None:
        return None


class FakeRag:
    """Records every ``POST /rag/ingest`` and can be told to fail."""

    def __init__(self) -> None:
        self.payloads: list[dict[str, Any]] = []
        self.status = 202
        self.error_code = "invalid_request"

    def handler(self, request: httpx.Request) -> httpx.Response:
        self.payloads.append(json.loads(request.content))
        if self.status >= 400:
            return httpx.Response(self.status, json={"code": self.error_code})
        return httpx.Response(self.status, json={"status": "accepted"})


@pytest.fixture()
def fake_stt() -> FakeSTT:
    return FakeSTT()


@pytest.fixture()
def fake_rag(monkeypatch: pytest.MonkeyPatch) -> FakeRag:
    """Route ``RagClient`` through an in-memory transport instead of the network."""
    rag = FakeRag()

    def _get_client(self: RagClient) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(transport=httpx.MockTransport(rag.handler))
        return self._client

    monkeypatch.setattr(RagClient, "_get_client", _get_client)
    return rag


# --------------------------------------------------------------------------- #
# App / client
# --------------------------------------------------------------------------- #
@pytest.fixture()
def app(settings: Settings, fake_stt: FakeSTT, monkeypatch: pytest.MonkeyPatch) -> FastAPI:
    """The router mounted on a bare app, with STT stubbed out."""
    monkeypatch.setattr(router_module, "build_stt_provider", lambda settings=None: fake_stt)
    application = FastAPI()
    application.include_router(router_module.router, prefix=settings.api_prefix)
    return application


@pytest.fixture()
def client(app: FastAPI) -> Iterator[TestClient]:
    with TestClient(app, raise_server_exceptions=False) as test_client:
        yield test_client


@pytest.fixture()
def client_factory(
    settings: Settings,
    fake_stt: FakeSTT,
    monkeypatch: pytest.MonkeyPatch,
) -> Callable[[Settings], TestClient]:
    """Build a client whose ``get_settings`` dependency is overridden.

    ``build_stt_provider`` is patched here too - without it the route would fall
    back to the real ``RemoteSTTProvider`` and every ``/transcribe`` call would
    try to reach ``REMOTE_STT_URL``.
    """
    monkeypatch.setattr(router_module, "build_stt_provider", lambda settings=None: fake_stt)

    def _build(override: Settings) -> TestClient:
        application = FastAPI()
        application.include_router(router_module.router, prefix=override.api_prefix)
        application.dependency_overrides[get_settings] = lambda: override
        return TestClient(application, raise_server_exceptions=False)

    return _build


# --------------------------------------------------------------------------- #
# Seeding helpers
# --------------------------------------------------------------------------- #
@pytest.fixture()
def make_session(session_factory: sessionmaker[Session]) -> Callable[..., ConsultationSession]:
    """Insert a session (optionally with a transcript) directly, bypassing guards."""
    counter = {"n": 0}

    def _make(
        *,
        status: SessionStatus = SessionStatus.RECORDING,
        transcript_text: str | None = None,
        segments: list[dict[str, Any]] | None = None,
        consent: dict[str, Any] | None = None,
        **kwargs: Any,
    ) -> ConsultationSession:
        counter["n"] += 1
        sequence = counter["n"]
        with session_factory() as db:
            session = ConsultationSession(
                patient_id=kwargs.pop("patient_id", "patient_0001"),
                doctor_id=kwargs.pop("doctor_id", "doctor_014"),
                document_id=kwargs.pop(
                    "document_id", build_document_id(date(2026, 12, 4), sequence)
                ),
                consent_json=consent
                if consent is not None
                else {"recording": True, "ai_processing": True},
                consent_version="v1.2",
                consultation_date=date(2026, 12, 4),
                **kwargs,
            )
            session.status = status
            db.add(session)
            db.flush()

            if transcript_text is not None or segments is not None:
                db.add(
                    Transcript(
                        session_id=session.id,
                        segments=segments or [],
                        edited_text=transcript_text,
                    )
                )
            db.commit()
            db.refresh(session)
            db.expunge(session)
        return session

    return _make
