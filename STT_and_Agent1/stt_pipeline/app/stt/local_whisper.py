"""Optional local faster-whisper provider.

This module is **import-safe without any ML dependency installed**: nothing here
imports ``faster_whisper`` at module level. The import happens inside
:meth:`LocalWhisperProvider._ensure_model`, and if it fails the provider raises
:class:`~app.stt.base.STTProviderUnavailableError` with an actionable message
instead of breaking the whole application.

That matters because the shipped ``requirements.txt`` is deliberately
lightweight - the default path is ``STT_PROVIDER=remote_gpu`` (Colab). This
provider is the offline / no-internet fallback:

    pip install -r requirements-stt.txt      # faster-whisper + silero-vad
    STT_PROVIDER=local
"""

from __future__ import annotations

import asyncio
import importlib.util
import tempfile
import time
from collections.abc import Sequence
from dataclasses import replace
from pathlib import Path
from typing import Any, ClassVar, Final

from ..config import Settings
from .base import (
    AudioPayload,
    AudioSource,
    STTError,
    STTProvider,
    STTProviderUnavailableError,
    TranscriptionResult,
    TranscriptionSegment,
    normalize_doses,
    prepare_audio,
)

INSTALL_HINT: Final[str] = (
    "faster-whisper is not installed. Either install the optional extras "
    "(`pip install -r requirements-stt.txt`) or switch to the HTTP provider by "
    "setting STT_PROVIDER=remote_gpu with REMOTE_STT_URL."
)


def is_available() -> bool:
    """True when ``faster_whisper`` can be imported in this environment."""
    return importlib.util.find_spec("faster_whisper") is not None


class LocalWhisperProvider(STTProvider):
    """Runs faster-whisper in-process. Requires the heavy extras."""

    name: ClassVar[str] = "local"

    def __init__(
        self,
        *,
        model_size: str = "large-v3-turbo",
        device: str = "cpu",
        compute_type: str = "int8",
        beam_size: int = 5,
        cpu_threads: int = 8,
        num_workers: int = 1,
        default_language: str | None = "ar",
        hotwords: Sequence[str] = (),
        vad_enabled: bool = True,
        vad_min_silence_ms: int = 400,
        vad_threshold: float = 0.5,
        normalize: bool = True,
        model: Any | None = None,
    ) -> None:
        self._model_size = model_size
        self._device = device
        self._compute_type = compute_type
        self._beam_size = beam_size
        self._cpu_threads = cpu_threads
        self._num_workers = num_workers
        self._default_language = default_language
        self._hotwords = tuple(hotwords)
        self._vad_enabled = vad_enabled
        self._vad_min_silence_ms = vad_min_silence_ms
        self._vad_threshold = vad_threshold
        self._normalize = normalize
        self._model = model

    # ------------------------------------------------------------------ #
    # Lazy model loading
    # ------------------------------------------------------------------ #
    def _ensure_model(self) -> Any:
        """Import and load the model on first use. Blocking - call in a thread."""
        if self._model is not None:
            return self._model
        try:
            from faster_whisper import WhisperModel
        except ImportError as exc:
            raise STTProviderUnavailableError(INSTALL_HINT) from exc

        try:
            self._model = WhisperModel(
                self._model_size,
                device=self._device,
                compute_type=self._compute_type,
                cpu_threads=self._cpu_threads,
                num_workers=self._num_workers,
            )
        except Exception as exc:
            raise STTError(
                f"Could not load faster-whisper model {self._model_size!r} "
                f"on {self._device}: {exc}"
            ) from exc
        return self._model

    # ------------------------------------------------------------------ #
    # Blocking transcription, executed off the event loop
    # ------------------------------------------------------------------ #
    def _run_blocking(
        self,
        model: Any,
        payload: AudioPayload,
        language: str | None,
        hotwords: Sequence[str],
    ) -> tuple[list[TranscriptionSegment], Any]:
        suffix = Path(payload.filename).suffix or ".wav"
        temp_path: Path | None = None
        try:
            with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as handle:
                handle.write(payload.data)
                temp_path = Path(handle.name)

            vad_parameters = (
                {
                    "min_silence_duration_ms": self._vad_min_silence_ms,
                    "threshold": self._vad_threshold,
                }
                if self._vad_enabled
                else None
            )
            raw_segments, info = model.transcribe(
                str(temp_path),
                language=language,
                beam_size=self._beam_size,
                vad_filter=self._vad_enabled,
                vad_parameters=vad_parameters,
                initial_prompt=", ".join(hotwords) or None,
                word_timestamps=True,
                # Prevents error accumulation across short chunks.
                condition_on_previous_text=False,
            )
            segments = [
                TranscriptionSegment(
                    start=float(segment.start),
                    end=float(segment.end),
                    text=str(segment.text).strip(),
                )
                for segment in raw_segments
            ]
            return segments, info
        finally:
            if temp_path is not None:
                temp_path.unlink(missing_ok=True)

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
        payload = prepare_audio(audio)
        selected_language = language or self._default_language
        selected_hotwords = list(self._hotwords if hotwords is None else hotwords)

        # Model load and inference are CPU/GPU bound: keep the loop responsive.
        model = await asyncio.to_thread(self._ensure_model)
        started = time.perf_counter()
        segments, info = await asyncio.to_thread(
            self._run_blocking, model, payload, selected_language, selected_hotwords
        )
        latency_ms = int((time.perf_counter() - started) * 1000)

        if self._normalize:
            segments = [replace(segment, text=normalize_doses(segment.text)) for segment in segments]

        result = TranscriptionResult(
            segments=tuple(segments),
            language=getattr(info, "language", None) or selected_language,
            duration_seconds=float(getattr(info, "duration", 0.0) or 0.0) or None,
            model=self._model_size,
            provider=self.name,
            latency_ms=latency_ms,
        )
        return result.shifted(offset_seconds)

    async def aclose(self) -> None:
        """Drop the model reference so the GPU/CPU memory can be reclaimed."""
        self._model = None

    # ------------------------------------------------------------------ #
    # Construction from settings
    # ------------------------------------------------------------------ #
    @classmethod
    def from_settings(cls, settings: Settings) -> LocalWhisperProvider:
        return cls(
            model_size=settings.stt_model_size,
            device=settings.stt_device,
            compute_type=settings.stt_compute_type,
            beam_size=settings.stt_beam_size,
            cpu_threads=settings.stt_cpu_threads,
            num_workers=settings.stt_num_workers,
            default_language=settings.stt_language,
            hotwords=settings.hotword_list,
            vad_enabled=settings.stt_vad_enabled,
            vad_min_silence_ms=settings.stt_vad_min_silence_ms,
            vad_threshold=settings.stt_vad_threshold,
            normalize=settings.stt_normalize_doses,
        )


__all__ = ["INSTALL_HINT", "LocalWhisperProvider", "is_available"]
