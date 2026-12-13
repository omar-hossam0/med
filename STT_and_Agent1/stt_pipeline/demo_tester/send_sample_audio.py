"""Push one audio clip through the configured STT provider.

    python -m demo_tester.send_sample_audio                       # generated WAV, demo STT
    python -m demo_tester.send_sample_audio --real-stt            # uses STT_PROVIDER
    python -m demo_tester.send_sample_audio --file clinic.wav --real-stt
    python -m demo_tester.send_sample_audio --url http://127.0.0.1:8000   # live server

This is the fastest way to answer "is the Colab GPU endpoint actually reachable
and returning segments?" without going through the whole pipeline. A generated
WAV is a quiet tone, so a real model will legitimately return little or no
speech - the useful output here is the transport result: provider, model,
latency and the error code when it fails.
"""

from __future__ import annotations

import argparse
import math
import struct
import sys
import wave
from pathlib import Path
from typing import Any

if __package__ in (None, ""):  # allow `python demo_tester/send_sample_audio.py`
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import httpx

from demo_tester._harness import (
    DEFAULT_DB,
    DEMO_DIR,
    Reporter,
    build_harness,
    cyan,
    demo_settings,
    describe,
    dim,
    error_code_of,
    red,
    yellow,
)

SAMPLE_PATH = DEMO_DIR / "sample.wav"

#: What each STT failure code means in practice - printed as a hint on failure.
HINTS = {
    "STT_MISCONFIGURED": "Set REMOTE_STT_URL in .env, or switch to STT_PROVIDER=local.",
    "STT_UNREACHABLE": "REMOTE_STT_URL is wrong, or the Colab tunnel has expired.",
    "STT_TIMEOUT": "The GPU box is up but slow; raise REMOTE_STT_TIMEOUT_SECONDS.",
    "STT_UNAUTHORIZED": "REMOTE_STT_API_KEY does not match the endpoint's key.",
    "STT_BAD_RESPONSE": "The endpoint answered, but not with the agreed JSON shape.",
    "STT_EMPTY_AUDIO": "The clip decoded to nothing - check the file.",
    "STT_PROVIDER_UNAVAILABLE": "STT_PROVIDER=local but the ML extras are not installed.",
    "EMPTY_AUDIO": "The upload was zero bytes.",
    "EMPTY_TRANSCRIPT": "The provider heard no speech in this clip.",
    "STT_FAILED": "The provider raised; see the message for the underlying cause.",
}


def write_sample(path: Path, *, seconds: float = 1.5, rate: int = 16_000) -> Path:
    """Write a small mono 16-bit WAV so the demo never needs a real recording."""
    path.parent.mkdir(parents=True, exist_ok=True)
    frames = bytearray()
    total = int(rate * seconds)
    for index in range(total):
        # 220 Hz at low amplitude: audible, not clipping, tiny on disk.
        value = int(3000 * math.sin(2 * math.pi * 220 * index / rate))
        frames += struct.pack("<h", value)
    with wave.open(str(path), "wb") as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(rate)
        handle.writeframes(bytes(frames))
    return path


def post_to_server(url: str, audio: bytes, name: str) -> httpx.Response:
    endpoint = f"{url.rstrip('/')}/api/v1/sessions"
    with httpx.Client(timeout=60.0) as client:
        created = client.post(
            endpoint,
            json={
                "patient_id": "patient_audio",
                "doctor_id": "doctor_014",
                "consent": {"recording": True, "ai_processing": True, "consent_version": "v1.2"},
            },
        )
        if created.status_code != 201:
            return created
        session_id = created.json()["id"]
        return client.post(
            f"{endpoint}/{session_id}/transcribe",
            files={"file": (name, audio, "audio/wav")},
        )


def summarise(reporter: Reporter, response: Any, audio_size: int) -> None:
    reporter.step(f"uploaded {audio_size} bytes")
    if response.status_code != 200:
        code = error_code_of(response)
        provider_code = ""
        try:
            detail = response.json().get("detail") or {}
            provider_code = detail.get("provider_code") or ""
        except ValueError:  # pragma: no cover
            pass
        reporter.fail_check(
            "transcription", f"{describe(response)} {response.text[:300]}"
        )
        hint = HINTS.get(provider_code) or HINTS.get(code)
        if hint:
            print(f"     {yellow('hint')} {hint}")
        return

    body = response.json()
    transcript = body.get("transcript") or {}
    segments = transcript.get("segments") or []
    text = transcript.get("edited_text") or "\n".join(
        str(segment.get("text", "")).strip() for segment in segments
    )
    reporter.pass_check(
        f"transcribed {describe(response)} provider={body.get('provider')} "
        f"model={body.get('model')} latency={body.get('latency_ms')} ms"
    )
    reporter.step(f"status {body.get('status')} segments {body.get('segment_count')}")
    if text.strip():
        preview = " ".join(text.split())
        print(f"     {dim('text')} {preview[:400]}")
    else:
        print(f"     {yellow('no speech')} the clip produced an empty transcript")


def run(args: argparse.Namespace) -> int:
    reporter = Reporter(verbose=args.verbose)

    if args.file:
        audio_path = Path(args.file)
        if not audio_path.exists():
            print(red(f"file not found: {audio_path}"))
            return 1
    else:
        audio_path = write_sample(SAMPLE_PATH)
        reporter.step(f"generated {audio_path}")

    audio = audio_path.read_bytes()

    if args.url:
        reporter.section(f"live server {args.url}")
        summarise(reporter, post_to_server(args.url, audio, audio_path.name), len(audio))
        return reporter.summary()

    reporter.section("in-process")
    settings = demo_settings(db_path=DEFAULT_DB, reset=True)
    harness = build_harness(settings, fake_stt=not args.real_stt)
    try:
        reporter.step(
            "provider "
            + ("demo (in-process stub)" if not args.real_stt else settings.stt_provider)
        )
        if args.real_stt:
            reporter.step(f"endpoint {settings.remote_stt_endpoint or '(not configured)'}")
        session_id = harness.new_session()["id"]
        response = harness.client.post(
            f"{harness.prefix}/sessions/{session_id}/transcribe",
            files={"file": (audio_path.name, audio, "audio/wav")},
        )
        summarise(reporter, response, len(audio))
    finally:
        harness.close()
    return reporter.summary()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Send one audio clip through the configured STT provider.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    parser.add_argument("--file", default=None, help="audio file to send")
    parser.add_argument(
        "--real-stt",
        action="store_true",
        help="use the configured provider instead of the in-process stub",
    )
    parser.add_argument(
        "--url",
        default=None,
        help="post to a running API instead of the in-process app",
    )
    parser.add_argument("--verbose", action="store_true")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    print(cyan("CareOS Agent 1 - STT smoke test"))
    try:
        return run(args)
    except Exception as exc:
        print(red(f"\nunexpected failure: {type(exc).__name__}: {exc}"))
        if args.verbose:
            raise
        return 1


if __name__ == "__main__":
    sys.exit(main())
