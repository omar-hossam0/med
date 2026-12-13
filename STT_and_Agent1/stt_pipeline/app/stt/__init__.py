"""Speech-to-text providers for CareOS.

Importing this package never pulls in an ML dependency. ``faster_whisper``,
``torch``, ``silero_vad`` and ``soundfile`` are all absent from the module
graph until - and unless - the local provider is actually built and used. That
keeps the lightweight ``requirements.txt`` sufficient for the default
``STT_PROVIDER=remote_gpu`` deployment.

Both providers return the same :class:`~app.stt.base.TranscriptionResult`, so
calling code never branches on which one is active::

    provider = build_stt_provider()
    async with provider:
        result = await provider.transcribe("chunk.webm", language="ar")
    transcript_text = result.text
"""

from __future__ import annotations

from ..config import Settings, get_settings
from .base import (
    AudioPayload,
    AudioSource,
    STTConfigurationError,
    STTConnectionError,
    STTError,
    STTProvider,
    STTProviderUnavailableError,
    STTResponseError,
    STTTimeoutError,
    TranscriptionResult,
    TranscriptionSegment,
    normalize_doses,
    prepare_audio,
)


def build_stt_provider(settings: Settings | None = None) -> STTProvider:
    """Return the provider selected by ``STT_PROVIDER``.

    Providers are imported lazily, so choosing ``remote_gpu`` never touches the
    local ML stack and vice versa.

    Raises:
        STTConfigurationError: the selected provider is not configured
            (e.g. ``remote_gpu`` without ``REMOTE_STT_URL``).
    """
    config = settings or get_settings()

    if config.stt_provider == "remote_gpu":
        from .remote_client import RemoteSTTProvider

        return RemoteSTTProvider.from_settings(config)

    from .local_whisper import LocalWhisperProvider

    return LocalWhisperProvider.from_settings(config)


__all__ = [
    "AudioPayload",
    "AudioSource",
    "STTConfigurationError",
    "STTConnectionError",
    "STTError",
    "STTProvider",
    "STTProviderUnavailableError",
    "STTResponseError",
    "STTTimeoutError",
    "TranscriptionResult",
    "TranscriptionSegment",
    "build_stt_provider",
    "normalize_doses",
    "prepare_audio",
]
