"""Provider-agnostic speech-to-text contract for CareOS.

Nothing here imports a heavy ML dependency. This module is safe to import with
only the lightweight ``requirements.txt`` installed - which matters because the
default provider is ``remote_gpu`` and the model lives on Colab.

Three pieces:

* :class:`TranscriptionSegment` / :class:`TranscriptionResult` - the single
  return shape every provider must produce, so callers never branch on provider.
* :class:`STTProvider` - the async interface both providers implement.
* :func:`normalize_doses` - the post-processing step that turns dictated
  numbers into the clinical form the RAG expects (``"amlodipine five mg"`` ->
  ``"Amlodipine 5 mg"``).
"""

from __future__ import annotations

import re
from abc import ABC, abstractmethod
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any, ClassVar, Final, Self

# --------------------------------------------------------------------------- #
# Audio input helpers
# --------------------------------------------------------------------------- #
AudioSource = str | Path | bytes

AUDIO_CONTENT_TYPES: Final[dict[str, str]] = {
    ".wav": "audio/wav",
    ".webm": "audio/webm",
    ".ogg": "audio/ogg",
    ".oga": "audio/ogg",
    ".mp3": "audio/mpeg",
    ".m4a": "audio/mp4",
    ".mp4": "audio/mp4",
    ".flac": "audio/flac",
}

DEFAULT_AUDIO_FILENAME: Final[str] = "consultation.wav"
DEFAULT_AUDIO_CONTENT_TYPE: Final[str] = "audio/wav"


@dataclass(frozen=True, slots=True)
class AudioPayload:
    """Bytes ready to be posted to a remote provider."""

    data: bytes
    filename: str = DEFAULT_AUDIO_FILENAME
    content_type: str = DEFAULT_AUDIO_CONTENT_TYPE

    @property
    def size_bytes(self) -> int:
        return len(self.data)


def prepare_audio(
    audio: AudioSource,
    *,
    filename: str | None = None,
    content_type: str | None = None,
    max_bytes: int | None = None,
) -> AudioPayload:
    """Normalise a path or raw bytes into an :class:`AudioPayload`.

    Raises :class:`STTError` for a missing/empty/unreadable source or one that
    exceeds ``max_bytes``.
    """
    if isinstance(audio, bytes | bytearray):
        data = bytes(audio)
        resolved_name = filename or DEFAULT_AUDIO_FILENAME
        resolved_type = content_type or DEFAULT_AUDIO_CONTENT_TYPE
    else:
        path = Path(audio).expanduser()
        if not path.is_file():
            raise STTError(f"Audio file not found: {path.name}")
        try:
            data = path.read_bytes()
        except OSError as exc:  # pragma: no cover - depends on the filesystem
            raise STTError(f"Could not read audio file {path.name}: {exc}") from exc
        resolved_name = filename or path.name
        resolved_type = content_type or AUDIO_CONTENT_TYPES.get(
            path.suffix.lower(), DEFAULT_AUDIO_CONTENT_TYPE
        )

    if not data:
        raise STTError("Audio payload is empty.")
    if max_bytes is not None and len(data) > max_bytes:
        raise STTError(
            f"Audio payload is {len(data)} bytes, above the {max_bytes} byte limit."
        )
    return AudioPayload(data=data, filename=resolved_name, content_type=resolved_type)


# --------------------------------------------------------------------------- #
# Errors
# --------------------------------------------------------------------------- #
class STTError(RuntimeError):
    """Base class for every speech-to-text failure surfaced to the caller."""

    code: ClassVar[str] = "STT_ERROR"
    retryable: ClassVar[bool] = False

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class STTConfigurationError(STTError):
    """The provider is selected but not configured (e.g. no remote URL)."""

    code = "STT_MISCONFIGURED"


class STTTimeoutError(STTError):
    """The provider did not answer in time. Safe to retry."""

    code = "STT_TIMEOUT"
    retryable = True


class STTConnectionError(STTError):
    """The provider could not be reached (tunnel down, DNS, TLS). Safe to retry."""

    code = "STT_UNREACHABLE"
    retryable = True


class STTResponseError(STTError):
    """The provider answered, but not with something we can use."""

    code = "STT_BAD_RESPONSE"

    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        detail: str | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.detail = detail
        # 5xx is the server's problem (retry); 4xx means our request was wrong.
        self.retryable = status_code is None or status_code >= 500


class STTProviderUnavailableError(STTError):
    """The selected provider cannot run here (e.g. faster-whisper not installed)."""

    code = "STT_PROVIDER_UNAVAILABLE"


# --------------------------------------------------------------------------- #
# Result shapes
# --------------------------------------------------------------------------- #
@dataclass(frozen=True, slots=True)
class TranscriptionSegment:
    """One timestamped chunk of speech."""

    start: float
    end: float
    text: str
    speaker: str | None = None

    def __post_init__(self) -> None:
        if self.start < 0 or self.end < 0:
            raise ValueError("segment timestamps must be non-negative")
        if self.end < self.start:
            raise ValueError("segment end must not precede its start")

    def to_dict(self) -> dict[str, Any]:
        """Shape stored in ``transcripts.segments`` (JSON column)."""
        payload: dict[str, Any] = {
            "start": round(self.start, 2),
            "end": round(self.end, 2),
            "text": self.text,
        }
        if self.speaker:
            payload["speaker"] = self.speaker
        return payload

    @classmethod
    def from_mapping(cls, raw: Mapping[str, Any]) -> TranscriptionSegment:
        """Build a segment from a provider's JSON, tolerating missing fields."""
        start = max(float(raw.get("start") or 0.0), 0.0)
        end = max(float(raw.get("end") or start), start)
        speaker = raw.get("speaker")
        return cls(
            start=start,
            end=end,
            text=str(raw.get("text") or "").strip(),
            speaker=str(speaker) if speaker else None,
        )


@dataclass(frozen=True, slots=True)
class TranscriptionResult:
    """What every provider returns, regardless of how it got there."""

    segments: tuple[TranscriptionSegment, ...] = ()
    language: str | None = None
    duration_seconds: float | None = None
    model: str | None = None
    provider: str | None = None
    latency_ms: int | None = None

    @property
    def text(self) -> str:
        """Segments joined one per line - the transcript draft shown to the doctor."""
        return "\n".join(segment.text for segment in self.segments if segment.text)

    @property
    def is_empty(self) -> bool:
        return not self.text.strip()

    @property
    def word_count(self) -> int:
        return len(self.text.split())

    def to_segments(self) -> list[dict[str, Any]]:
        """JSON-ready list for the ``transcripts.segments`` column."""
        return [segment.to_dict() for segment in self.segments]

    def shifted(self, offset_seconds: float) -> TranscriptionResult:
        """Copy with all timestamps moved by ``offset_seconds``.

        Used when a consultation is transcribed in chunks: each chunk's local
        timestamps are shifted onto the session timeline.
        """
        if offset_seconds == 0:
            return self
        return replace(
            self,
            segments=tuple(
                replace(
                    segment,
                    start=segment.start + offset_seconds,
                    end=segment.end + offset_seconds,
                )
                for segment in self.segments
            ),
        )


# --------------------------------------------------------------------------- #
# Provider interface
# --------------------------------------------------------------------------- #
class STTProvider(ABC):
    """Async speech-to-text backend.

    Implementations must be safe to keep alive across requests and must raise
    a subclass of :class:`STTError` rather than leaking transport exceptions.
    """

    name: ClassVar[str] = "base"

    @abstractmethod
    async def transcribe(
        self,
        audio: AudioSource,
        *,
        language: str | None = None,
        hotwords: Sequence[str] | None = None,
        offset_seconds: float = 0.0,
    ) -> TranscriptionResult:
        """Transcribe one audio chunk.

        ``offset_seconds`` is the chunk's position on the session timeline; the
        provider is responsible for returning absolute timestamps.
        """

    async def aclose(self) -> None:
        """Release any held resources. Safe to call more than once."""
        return

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(self, exc_type: object, exc: object, tb: object) -> None:
        await self.aclose()

    def __repr__(self) -> str:
        return f"<{type(self).__name__} name={self.name}>"


# --------------------------------------------------------------------------- #
# Dose / terminology normalisation
# --------------------------------------------------------------------------- #
_NUMBER_WORDS: Final[dict[str, str]] = {
    "zero": "0",
    "one": "1",
    "two": "2",
    "three": "3",
    "four": "4",
    "five": "5",
    "six": "6",
    "seven": "7",
    "eight": "8",
    "nine": "9",
    "ten": "10",
    "eleven": "11",
    "twelve": "12",
    "thirteen": "13",
    "fourteen": "14",
    "fifteen": "15",
    "sixteen": "16",
    "seventeen": "17",
    "eighteen": "18",
    "nineteen": "19",
    "twenty": "20",
    "thirty": "30",
    "forty": "40",
    "fifty": "50",
    "sixty": "60",
    "seventy": "70",
    "eighty": "80",
    "ninety": "90",
    "hundred": "100",
    "thousand": "1000",
    "half": "0.5",
    "quarter": "0.25",
}

#: Compound-number building blocks, so "twenty five mg" and "five hundred mg"
#: collapse before the unit rules run.
_TENS: Final[dict[str, int]] = {
    "twenty": 20,
    "thirty": 30,
    "forty": 40,
    "fifty": 50,
    "sixty": 60,
    "seventy": 70,
    "eighty": 80,
    "ninety": 90,
}
_ONES: Final[dict[str, int]] = {
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
}

#: Every alias maps to the single canonical spelling the RAG indexes.
_UNIT_ALIASES: Final[dict[str, str]] = {
    "mg": "mg",
    "milligram": "mg",
    "milligrams": "mg",
    "milligramme": "mg",
    "milligrammes": "mg",
    "mcg": "mcg",
    "microgram": "mcg",
    "micrograms": "mcg",
    "ug": "mcg",
    "gram": "g",
    "grams": "g",
    "gm": "g",
    "g": "g",
    "ml": "ml",
    "milliliter": "ml",
    "milliliters": "ml",
    "millilitre": "ml",
    "millilitres": "ml",
    "iu": "IU",
    "unit": "IU",
    "units": "IU",
    "tab": "tab",
    "tabs": "tab",
    "tablet": "tab",
    "tablets": "tab",
    "cap": "cap",
    "caps": "cap",
    "capsule": "cap",
    "capsules": "cap",
}

#: Canonical spelling for the drug names most likely to be dictated.
_DEFAULT_DRUGS: Final[tuple[str, ...]] = (
    "Amlodipine",
    "Amoxicillin",
    "Aspirin",
    "Atorvastatin",
    "Bisoprolol",
    "Ceftriaxone",
    "Clopidogrel",
    "Diclofenac",
    "Furosemide",
    "Ibuprofen",
    "Insulin",
    "Levothyroxine",
    "Losartan",
    "Metformin",
    "Omeprazole",
    "Paracetamol",
    "Prednisolone",
    "Salbutamol",
    "Warfarin",
)


def _alternation(terms: Iterable[str]) -> str:
    """Regex alternation, longest first so ``milligrams`` wins over ``mg``."""
    return "|".join(re.escape(term) for term in sorted(terms, key=len, reverse=True))


_UNIT_ALTERNATION: Final[str] = _alternation(_UNIT_ALIASES)
_NUMBER_ALTERNATION: Final[str] = _alternation(_NUMBER_WORDS)

# A run of number words, optionally joined by "and": "five", "twenty five",
# "five hundred and fifty", "one thousand".
_NUMBER_SEQUENCE: Final[str] = (
    rf"(?:{_NUMBER_ALTERNATION})"
    rf"(?:(?:\s+and\b)?[\s-]+(?:{_NUMBER_ALTERNATION}))*"
)

# "five mg" / "twenty-five milligrams." / "one thousand mg" -> "5 mg" / "25 mg"
_NUMBER_UNIT_RE: Final[re.Pattern[str]] = re.compile(
    rf"(?<![A-Za-z])({_NUMBER_SEQUENCE})\s+({_UNIT_ALTERNATION})\.?(?![A-Za-z])",
    re.IGNORECASE,
)


def parse_number_words(phrase: str) -> str | None:
    """Turn a spelled-out number into digits; ``None`` if it is not one.

    ``"five"`` -> ``"5"``, ``"twenty five"`` -> ``"25"``,
    ``"five hundred and fifty"`` -> ``"550"``, ``"two thousand"`` -> ``"2000"``.
    """
    total = 0
    current = 0
    for token in re.split(r"[\s-]+", phrase.strip().lower()):
        if not token or token == "and":
            continue
        if token == "thousand":
            total += (current or 1) * 1000
            current = 0
        elif token == "hundred":
            current = (current or 1) * 100
        elif token in _NUMBER_WORDS:
            current += float(_NUMBER_WORDS[token])
        else:
            return None
    value = total + current
    if value == int(value):
        return str(int(value))
    return f"{value:g}"


def _expand_number_unit(match: re.Match[str]) -> str:
    number = parse_number_words(match.group(1))
    if number is None:  # pragma: no cover - guarded by the regex
        return match.group(0)
    return f"{number} {_UNIT_ALIASES[match.group(2).lower()]}"


# "5mg" / "2.5milligrams" -> "5 mg"
_DIGIT_UNIT_RE: Final[re.Pattern[str]] = re.compile(
    rf"(\d+(?:[.,]\d+)?)\s*({_UNIT_ALTERNATION})\.?(?![A-Za-z])",
    re.IGNORECASE,
)

# Standalone spelled-out units, single-letter aliases excluded to stay safe.
_UNIT_WORD_RE: Final[re.Pattern[str]] = re.compile(
    r"(?<![A-Za-z])("
    + _alternation(alias for alias in _UNIT_ALIASES if len(alias) > 1)
    + r")\.?(?![A-Za-z])",
    re.IGNORECASE,
)

# "50%" -> "50 %"
_PERCENT_RE: Final[re.Pattern[str]] = re.compile(r"(\d+(?:[.,]\d+)?)\s*%")

_WHITESPACE_RE: Final[re.Pattern[str]] = re.compile(r"[ \t]{2,}")


def _canonical_unit(match: re.Match[str]) -> str:
    return _UNIT_ALIASES[match.group(0).lower().rstrip(".")]


def _canonical_digit_unit(match: re.Match[str]) -> str:
    number = match.group(1).replace(",", ".")
    unit = _UNIT_ALIASES[match.group(2).lower()]
    return f"{number} {unit}"


def normalize_doses(text: str, *, extra_drugs: Iterable[str] = ()) -> str:
    """Normalise dictated doses and drug names into clinical form.

    ``"amlodipine five mg"`` -> ``"Amlodipine 5 mg"``
    ``"atorvastatin 20milligrams"`` -> ``"Atorvastatin 20 mg"``

    Rules, applied in order:
        0. spelled-out numbers collapse, including compounds ("five hundred
           and fifty" -> "550", "twenty five" -> "25")
        1. spelled-out number + unit -> digits + canonical unit
        2. digits glued to a unit -> a space between them
        3. spelled-out units -> canonical abbreviations
        4. ``%`` gets a leading space
        5. known drug names get their canonical capitalisation

    Anything not recognised is left untouched - this must never invent text.
    """
    if not text:
        return text

    cleaned = _NUMBER_UNIT_RE.sub(_expand_number_unit, text)
    cleaned = _DIGIT_UNIT_RE.sub(_canonical_digit_unit, cleaned)
    cleaned = _UNIT_WORD_RE.sub(_canonical_unit, cleaned)
    cleaned = _PERCENT_RE.sub(r"\1 %", cleaned)

    drugs = {drug.lower(): drug for drug in (*_DEFAULT_DRUGS, *extra_drugs)}
    if drugs:
        drug_re = re.compile(
            rf"(?<![A-Za-z])({_alternation(drugs.values())})(?![A-Za-z])",
            re.IGNORECASE,
        )
        cleaned = drug_re.sub(lambda m: drugs[m.group(0).lower()], cleaned)

    return _WHITESPACE_RE.sub(" ", cleaned).strip()


__all__ = [
    "AUDIO_CONTENT_TYPES",
    "DEFAULT_AUDIO_CONTENT_TYPE",
    "DEFAULT_AUDIO_FILENAME",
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
    "normalize_doses",
    "prepare_audio",
]
