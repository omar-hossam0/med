"""Shared plumbing for the ``demo_tester`` scripts.

Everything here talks to the application through its public surface only -
``app.router`` for HTTP, ``app.models`` / ``app.state_guard`` for direct state
work - so nothing in ``demo_tester/`` can accidentally become an import of the
production slice.

Three things are stubbed so the demo runs on a laptop with no GPU, no LLM key
and no RAG service:

``DemoSTT``
    A deterministic in-process transcription provider. ``--real-stt`` turns it
    off and uses whatever ``STT_PROVIDER`` says (e.g. the Colab GPU endpoint).

``MockRagReceiver``
    Replaces the network call with an ``httpx.MockTransport`` handler, so the
    Report 2 payload can be inspected in-process. ``--rag-url`` turns it off and
    points ``RAG_BASE_URL`` at ``demo_tester.mock_rag`` or the real service.

A throwaway SQLite file
    ``demo_tester/.demo/demo.db`` by default, wiped at the start of every run so
    repeated runs always begin from a clean state machine.
"""

from __future__ import annotations

import json
import os
import shutil
import sys
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Self

# Allow `python demo_tester/run_demo.py` as well as `python -m demo_tester.run_demo`.
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

import httpx
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app import router as router_module
from app.config import Settings, get_settings, reset_settings_cache
from app.db import get_session_factory, init_db, reset_db_state
from app.rag_client import RagClient
from app.stt.base import TranscriptionResult, TranscriptionSegment

DEMO_DIR = Path(__file__).resolve().parent / ".demo"
DEFAULT_DB = DEMO_DIR / "demo.db"

#: Captured before any harness patch so the real factory can always come back.
_ORIGINAL_BUILD_STT = router_module.build_stt_provider

#: A dictation that exercises every Report 2 section: complaint, vitals,
#: medication with a dose, investigation, allergy, follow-up. Mixed
#: Arabic/English on purpose - that is what the clinic actually produces.
DEMO_SEGMENTS: tuple[TranscriptionSegment, ...] = (
    TranscriptionSegment(0.0, 4.8, "المريض يشكو من صداع مستمر منذ أسبوعين"),
    TranscriptionSegment(4.8, 9.6, "no fever, no vomiting, blood pressure 150 over 95"),
    TranscriptionSegment(9.6, 14.2, "start Amlodipine 5 mg once daily"),
    TranscriptionSegment(14.2, 18.4, "order CBC, creatinine and fasting glucose"),
    TranscriptionSegment(18.4, 22.9, "allergic to penicillin"),
    TranscriptionSegment(22.9, 27.5, "follow up in two weeks"),
)


# --------------------------------------------------------------------------- #
# Console output
# --------------------------------------------------------------------------- #
_COLOUR = sys.stdout.isatty() and os.environ.get("NO_COLOR") is None


def _paint(text: str, code: str) -> str:
    return f"\033[{code}m{text}\033[0m" if _COLOUR else text


def green(text: str) -> str:
    return _paint(text, "32")


def red(text: str) -> str:
    return _paint(text, "31")


def yellow(text: str) -> str:
    return _paint(text, "33")


def cyan(text: str) -> str:
    return _paint(text, "36")


def dim(text: str) -> str:
    return _paint(text, "2")


@dataclass
class Reporter:
    """Prints a readable run log and remembers anything that went wrong."""

    verbose: bool = False
    failures: list[str] = field(default_factory=list)
    checks: int = 0

    def section(self, title: str) -> None:
        print(f"\n{cyan('==')} {cyan(title)}")

    def step(self, label: str) -> None:
        print(f"  {dim('->')} {label}")

    def detail(self, label: str, value: Any) -> None:
        if self.verbose:
            print(f"     {dim(label)}: {value}")

    def pass_check(self, label: str) -> None:
        self.checks += 1
        print(f"  {green('PASS')} {label}")

    def fail_check(self, label: str, reason: str) -> None:
        self.checks += 1
        self.failures.append(f"{label} ({reason})")
        print(f"  {red('FAIL')} {label} {dim('-')} {reason}")

    def summary(self) -> int:
        print()
        if self.failures:
            print(red(f"{len(self.failures)} of {self.checks} checks failed:"))
            for failure in self.failures:
                print(f"  {red('x')} {failure}")
            return 1
        print(green(f"all {self.checks} checks passed"))
        return 0


# --------------------------------------------------------------------------- #
# STT stub
# --------------------------------------------------------------------------- #
class DemoSTT:
    """Deterministic transcription provider - no model, no network."""

    name = "demo"

    def __init__(self, segments: tuple[TranscriptionSegment, ...] = DEMO_SEGMENTS) -> None:
        self.segments = segments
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
            model="demo-whisper",
            provider=self.name,
            latency_ms=4,
        )

    async def aclose(self) -> None:
        return None


# --------------------------------------------------------------------------- #
# RAG stub
# --------------------------------------------------------------------------- #
@dataclass
class MockRagReceiver:
    """In-process stand-in for ``POST /rag/ingest``.

    ``status`` controls the response so failure paths (413/500) can be
    demonstrated without touching the real service.
    """

    status: int = 202
    error_code: str = "invalid_request"
    payloads: list[dict[str, Any]] = field(default_factory=list)

    def handler(self, request: httpx.Request) -> httpx.Response:
        try:
            self.payloads.append(json.loads(request.content))
        except ValueError:  # pragma: no cover - the app always sends JSON
            self.payloads.append({"__raw__": request.content.decode("utf-8", "replace")})
        if self.status >= 400:
            return httpx.Response(self.status, json={"code": self.error_code})
        return httpx.Response(self.status, json={"status": "accepted"})

    @contextmanager
    def install(self) -> Iterator[MockRagReceiver]:
        """Route ``RagClient`` through this receiver for the block's duration."""
        receiver = self
        original = RagClient._get_client

        def _patched(client_self: RagClient) -> httpx.AsyncClient:
            if client_self._client is None or client_self._client.is_closed:
                client_self._client = httpx.AsyncClient(
                    transport=httpx.MockTransport(receiver.handler)
                )
            return client_self._client

        RagClient._get_client = _patched  # type: ignore[method-assign]
        try:
            yield self
        finally:
            RagClient._get_client = original  # type: ignore[method-assign]


# --------------------------------------------------------------------------- #
# Harness
# --------------------------------------------------------------------------- #
AUDIO = {"file": ("chunk.wav", b"RIFF" + b"\x00" * 2048, "audio/wav")}
DOCTOR = {"doctor_id": "doctor_014"}
CONSENT = {"recording": True, "ai_processing": True, "consent_version": "v1.2"}


class Harness:
    """A ready-to-use app instance plus small wrappers around each route."""

    def __init__(self, settings: Settings, *, stt: Any | None = None) -> None:
        self.settings = settings
        self.prefix = settings.api_prefix
        self.stt = stt
        self.app = FastAPI(title="CareOS Agent 1 - demo harness")
        self.app.include_router(router_module.router, prefix=self.prefix)
        # Pin the dependency to this harness's settings: ``get_settings`` is
        # process-cached, so a ``model_copy`` override (e.g. a tiny
        # ``rag_max_text_chars``) would otherwise be ignored by the routes.
        self.app.dependency_overrides[get_settings] = lambda: self.settings
        self.client = TestClient(self.app, raise_server_exceptions=False)

    # -- lifecycle ---------------------------------------------------------- #
    def close(self) -> None:
        self.client.close()

    def __enter__(self) -> Self:
        return self

    def __exit__(self, *_exc: object) -> None:
        self.close()

    # -- route wrappers ----------------------------------------------------- #
    def create_session(self, **overrides: Any) -> httpx.Response:
        payload: dict[str, Any] = {
            "patient_id": "patient_0001",
            "doctor_id": "doctor_014",
            "consent": dict(CONSENT),
        }
        payload.update(overrides)
        return self.client.post(f"{self.prefix}/sessions", json=payload)

    def get_session(self, session_id: str) -> httpx.Response:
        return self.client.get(f"{self.prefix}/sessions/{session_id}")

    def transcribe(self, session_id: str) -> httpx.Response:
        return self.client.post(f"{self.prefix}/sessions/{session_id}/transcribe", files=AUDIO)

    def get_transcript(self, session_id: str) -> httpx.Response:
        return self.client.get(f"{self.prefix}/sessions/{session_id}/transcript")

    def patch_transcript(self, session_id: str, text: str, version: int) -> httpx.Response:
        return self.client.patch(
            f"{self.prefix}/sessions/{session_id}/transcript",
            json={"edited_text": text, "expected_version": version},
        )

    def approve_transcript(self, session_id: str, **payload: Any) -> httpx.Response:
        return self.client.post(
            f"{self.prefix}/sessions/{session_id}/transcript/approve",
            json={"doctor_id": DOCTOR["doctor_id"], **payload},
        )

    def generate_reports(self, session_id: str) -> httpx.Response:
        return self.client.post(f"{self.prefix}/sessions/{session_id}/reports/generate")

    def get_reports(self, session_id: str) -> httpx.Response:
        return self.client.get(f"{self.prefix}/sessions/{session_id}/reports")

    def approve_reports(self, session_id: str, **payload: Any) -> httpx.Response:
        return self.client.post(
            f"{self.prefix}/sessions/{session_id}/reports/approve",
            json={"doctor_id": DOCTOR["doctor_id"], **payload},
        )

    # -- convenience -------------------------------------------------------- #
    def new_session(self) -> dict[str, Any]:
        """Create a session and return the parsed body (asserts 201)."""
        response = self.create_session()
        if response.status_code != 201:
            raise RuntimeError(f"could not create session: {response.status_code} {response.text}")
        return response.json()


# --------------------------------------------------------------------------- #
# Build helpers
# --------------------------------------------------------------------------- #
def demo_settings(
    *,
    db_path: Path | str = DEFAULT_DB,
    rag_base_url: str | None = None,
    rag_max_text_chars: int | None = None,
    stt_provider: str | None = None,
    reset: bool = True,
) -> Settings:
    """Build ``Settings`` for a demo run.

    Env vars are set before the settings cache is reset because
    :class:`app.config.Settings` reads them (and ``.env``) at instantiation.
    ``LLM_API_KEY`` is blanked so the deterministic generator is used unless the
    caller's ``.env`` already opted into a real model.
    """
    DEMO_DIR.mkdir(parents=True, exist_ok=True)
    db_file = Path(db_path)
    if reset and db_file.exists():
        db_file.unlink()

    os.environ["DATABASE_URL"] = f"sqlite:///{db_file.as_posix()}"
    os.environ.setdefault("STORAGE_DIR", (DEMO_DIR / "storage").as_posix())
    if rag_base_url is not None:
        os.environ["RAG_BASE_URL"] = rag_base_url
    if stt_provider is not None:
        os.environ["STT_PROVIDER"] = stt_provider

    reset_settings_cache()
    reset_db_state()
    config = get_settings()

    updates: dict[str, Any] = {}
    if rag_max_text_chars is not None:
        updates["rag_max_text_chars"] = rag_max_text_chars
    if updates:
        config = config.model_copy(update=updates)

    init_db(config)
    config.ensure_storage_dirs()
    return config


def build_harness(
    settings: Settings,
    *,
    fake_stt: bool = True,
    segments: tuple[TranscriptionSegment, ...] = DEMO_SEGMENTS,
) -> Harness:
    """Mount the router on a bare app, stubbing STT when asked."""
    stt = DemoSTT(segments) if fake_stt else None
    # Restore the factory captured at import time before (possibly) replacing it,
    # so repeated calls in one process never stack patches.
    router_module.build_stt_provider = _ORIGINAL_BUILD_STT  # type: ignore[assignment]
    if fake_stt:
        router_module.build_stt_provider = lambda settings=None: stt  # type: ignore[assignment]
    return Harness(settings, stt=stt)


def wipe_demo_dir() -> None:
    """Remove generated artefacts so a demo run starts from zero."""
    if DEMO_DIR.exists():
        shutil.rmtree(DEMO_DIR, ignore_errors=True)


def elapsed_ms(start: float) -> int:
    return int((time.perf_counter() - start) * 1000)


def status_of(response: httpx.Response) -> str:
    try:
        return str(response.json().get("status", ""))
    except ValueError:  # pragma: no cover
        return ""


def error_code_of(response: httpx.Response) -> str:
    try:
        detail = response.json().get("detail")
    except ValueError:  # pragma: no cover
        return ""
    return detail.get("code", "") if isinstance(detail, dict) else ""


def describe(response: httpx.Response) -> str:
    """One-line ``200 OK`` style description for logs."""
    code = error_code_of(response)
    suffix = f" {dim(code)}" if code else ""
    return f"{response.status_code}{suffix}"


def outbox_rows(session_id: str) -> list[Any]:
    """Read the Report 2 outbox rows for a session (PENDING/SENT/FAILED)."""
    from sqlalchemy import select

    from app.models import RagIngestion

    with get_session_factory()() as db:
        return list(
            db.scalars(
                select(RagIngestion)
                .where(RagIngestion.session_id == session_id)
                .order_by(RagIngestion.created_at)
            )
        )


__all__ = [
    "AUDIO",
    "CONSENT",
    "DEFAULT_DB",
    "DEMO_DIR",
    "DEMO_SEGMENTS",
    "DOCTOR",
    "DemoSTT",
    "Harness",
    "MockRagReceiver",
    "Reporter",
    "build_harness",
    "cyan",
    "demo_settings",
    "describe",
    "dim",
    "elapsed_ms",
    "error_code_of",
    "green",
    "outbox_rows",
    "red",
    "status_of",
    "wipe_demo_dir",
    "yellow",
]
