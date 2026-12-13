"""Remote speech-to-text client (Colab / Kaggle GPU server).

The heavy model (faster-whisper + Silero VAD) runs in a notebook; this process
only speaks HTTP, which is why the lightweight ``requirements.txt`` is enough.

Wire contract this client assumes - keep the Colab notebook in sync::

    POST {REMOTE_STT_URL}{REMOTE_STT_TRANSCRIBE_PATH}      e.g. /transcribe
    Content-Type: multipart/form-data
    X-API-Key: {REMOTE_STT_API_KEY}                        (optional)

      file            = the audio bytes (wav/webm/ogg/mp3/m4a/flac)
      language        = "ar"
      hotwords        = "Amlodipine,Atorvastatin,..."
      vad_filter      = "true"
      word_timestamps = "true"
      offset_seconds  = "180.00"      # chunk position on the session timeline

    -> 200 {
         "segments": [{"start": 0.0, "end": 4.2, "text": "..."}],
         "language": "ar",
         "duration": 612.0,
         "model": "large-v3-turbo"
       }

A plain ``{"text": "..."}`` response is also accepted (single segment), so a
minimal notebook works before it returns timestamps.

Every transport failure is converted into an :class:`~app.stt.base.STTError`
subclass carrying ``retryable`` - the caller never sees an ``httpx`` exception.
"""

from __future__ import annotations

import time
from collections.abc import Mapping, Sequence
from dataclasses import replace
from typing import Any, ClassVar, Final

import httpx

from ..config import Settings
from .base import (
    AudioSource,
    STTConfigurationError,
    STTConnectionError,
    STTProvider,
    STTResponseError,
    STTTimeoutError,
    TranscriptionResult,
    TranscriptionSegment,
    normalize_doses,
    prepare_audio,
)

#: How much of an error body to keep in the exception message.
_ERROR_SNIPPET_CHARS: Final[int] = 300


def _as_float(value: Any) -> float | None:
    """Best-effort float conversion for loosely typed provider JSON."""
    if value is None:
        return None
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def _body_snippet(response: httpx.Response) -> str:
    """First few hundred characters of an error body, decoded leniently."""
    return response.content[:_ERROR_SNIPPET_CHARS].decode("utf-8", errors="replace")


def parse_transcription(
    payload: Mapping[str, Any],
    *,
    provider: str | None = None,
    latency_ms: int | None = None,
    offset_seconds: float = 0.0,
    normalize: bool = True,
) -> TranscriptionResult:
    """Turn a provider's JSON body into a :class:`TranscriptionResult`.

    Kept separate from the transport so it can be tested without a network.
    """
    if not isinstance(payload, Mapping):
        raise STTResponseError("Remote STT response must be a JSON object.")

    raw_segments = payload.get("segments")
    segments: list[TranscriptionSegment] = []
    if isinstance(raw_segments, list):
        for raw in raw_segments:
            if not isinstance(raw, Mapping):
                continue
            try:
                segments.append(TranscriptionSegment.from_mapping(raw))
            except ValueError as exc:
                raise STTResponseError(f"Malformed segment in STT response: {exc}") from exc

    if not segments:
        # Minimal servers return text only; treat it as one segment.
        text = str(payload.get("text") or "").strip()
        if text:
            duration = _as_float(payload.get("duration")) or 0.0
            segments = [TranscriptionSegment(start=0.0, end=duration, text=text)]

    if normalize:
        segments = [replace(segment, text=normalize_doses(segment.text)) for segment in segments]

    result = TranscriptionResult(
        segments=tuple(segments),
        language=str(payload["language"]) if payload.get("language") else None,
        duration_seconds=_as_float(payload.get("duration")),
        model=str(payload["model"]) if payload.get("model") else None,
        provider=provider,
        latency_ms=latency_ms,
    )
    return result.shifted(offset_seconds)


class RemoteSTTProvider(STTProvider):
    """Calls a remote/Colab transcription endpoint over HTTP."""

    name: ClassVar[str] = "remote_gpu"

    def __init__(
        self,
        base_url: str,
        *,
        api_key: str | None = None,
        transcribe_path: str = "/transcribe",
        timeout_seconds: float = 300.0,
        verify_ssl: bool = True,
        default_language: str | None = "ar",
        hotwords: Sequence[str] = (),
        normalize: bool = True,
        max_audio_bytes: int | None = None,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        if not base_url or not base_url.strip():
            raise STTConfigurationError(
                "RemoteSTTProvider requires a base URL. Set REMOTE_STT_URL in .env "
                "to the public URL of the Colab STT server."
            )
        self._endpoint: str = f"{base_url.strip().rstrip('/')}/{transcribe_path.strip().lstrip('/')}"
        self._api_key = api_key
        self._timeout = timeout_seconds
        self._verify_ssl = verify_ssl
        self._default_language = default_language
        self._hotwords = tuple(hotwords)
        self._normalize = normalize
        self._max_audio_bytes = max_audio_bytes
        self._client = client
        self._owns_client = client is None

    # ------------------------------------------------------------------ #
    # Properties
    # ------------------------------------------------------------------ #
    @property
    def endpoint(self) -> str:
        return self._endpoint

    @property
    def _request_headers(self) -> dict[str, str]:
        return {"X-API-Key": self._api_key} if self._api_key else {}

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(self._timeout),
                verify=self._verify_ssl,
            )
            self._owns_client = True
        return self._client

    # ------------------------------------------------------------------ #
    # STTProvider
    # ------------------------------------------------------------------ #
    async def transcribe(
        self,
        audio: AudioSource,
        *,
        language: str | None = None,
        hotwords: Sequence[str] | None = None,
        offset_seconds: float = 0.0,
    ) -> TranscriptionResult:
        payload = prepare_audio(audio, max_bytes=self._max_audio_bytes)
        selected_language = language or self._default_language
        selected_hotwords = list(self._hotwords if hotwords is None else hotwords)

        form = {
            "language": selected_language or "",
            "hotwords": ",".join(selected_hotwords),
            "word_timestamps": "true",
            "vad_filter": "true",
            "offset_seconds": f"{offset_seconds:.2f}",
        }
        files = {"file": (payload.filename, payload.data, payload.content_type)}

        client = self._get_client()
        started = time.perf_counter()
        try:
            response = await client.post(
                self._endpoint,
                data=form,
                files=files,
                headers=self._request_headers,
            )
        except httpx.TimeoutException as exc:
            raise STTTimeoutError(
                f"Remote STT timed out after {self._timeout:g}s "
                f"(the Colab model may still be loading)."
            ) from exc
        except httpx.HTTPError as exc:
            raise STTConnectionError(
                f"Could not reach the remote STT server at {self._endpoint}: {exc}"
            ) from exc

        latency_ms = int((time.perf_counter() - started) * 1000)

        if response.status_code >= 400:
            raise STTResponseError(
                f"Remote STT returned HTTP {response.status_code}.",
                status_code=response.status_code,
                detail=_body_snippet(response),
            )

        try:
            body = response.json()
        except ValueError as exc:
            raise STTResponseError(
                "Remote STT returned a body that is not valid JSON.",
                status_code=response.status_code,
                detail=_body_snippet(response),
            ) from exc

        return parse_transcription(
            body,
            provider=self.name,
            latency_ms=latency_ms,
            offset_seconds=offset_seconds,
            normalize=self._normalize,
        )

    async def aclose(self) -> None:
        client, owns = self._client, self._owns_client
        self._client = None
        if owns and client is not None and not client.is_closed:
            await client.aclose()

    # ------------------------------------------------------------------ #
    # Construction from settings
    # ------------------------------------------------------------------ #
    @classmethod
    def from_settings(cls, settings: Settings) -> RemoteSTTProvider:
        """Build a provider from validated settings, failing clearly if unset."""
        try:
            base_url = settings.require_remote_stt_configured()
        except ValueError as exc:
            raise STTConfigurationError(str(exc)) from exc
        return cls(
            base_url,
            api_key=settings.remote_stt_api_key,
            transcribe_path=settings.remote_stt_transcribe_path,
            timeout_seconds=settings.remote_stt_timeout_seconds,
            verify_ssl=settings.remote_stt_verify_ssl,
            default_language=settings.stt_language,
            hotwords=settings.hotword_list,
            normalize=settings.stt_normalize_doses,
            max_audio_bytes=settings.max_audio_size_mb * 1024 * 1024,
        )


__all__ = [
    "RemoteSTTProvider",
    "parse_transcription",
]
