"""Assert every guard the Agent 1 slice is responsible for.

    python -m demo_tester.check_guards
    python -m demo_tester.check_guards --verbose

Each case is a fresh session, so one failure cannot mask another. The script
prints a table of ``expected -> actual`` and exits non-zero if any case drifts,
which makes it usable as a pre-integration smoke test.

Covered:

===========  =========================================================
status       meaning
===========  =========================================================
403          no consent, or consent without both flags
404          unknown session / transcript row missing
409          illegal state transition, stale version, re-transcribe
422          empty transcript, empty audio, missing field
413          Report 2 larger than ``RAG_MAX_TEXT_CHARS``
===========  =========================================================
"""

from __future__ import annotations

import argparse
import sys
from datetime import date
from pathlib import Path
from typing import Any

if __package__ in (None, ""):  # allow `python demo_tester/check_guards.py`
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.db import get_session_factory
from app.models import (
    ConsultationSession,
    SessionStatus,
    Transcript,
    build_document_id,
)
from demo_tester._harness import (
    DEFAULT_DB,
    MockRagReceiver,
    Reporter,
    build_harness,
    cyan,
    demo_settings,
    describe,
    error_code_of,
    red,
)

DOCTOR = {"doctor_id": "doctor_014"}

#: Keeps seeded ``document_id``s unique - they are immutable and unique per date.
_SEED_SEQUENCE = {"n": 80}


def _expect(
    reporter: Reporter,
    label: str,
    response: Any,
    status: int,
    code: str | None = None,
) -> bool:
    """Check ``status`` (and ``code`` when given) and log the outcome."""
    actual_code = error_code_of(response)
    ok = response.status_code == status and (code is None or actual_code == code)
    wanted = f"{status}{' ' + code if code else ''}"
    if ok:
        reporter.pass_check(f"{label} -> {describe(response)}")
    else:
        reporter.fail_check(label, f"expected {wanted}, got {describe(response)}")
    return ok


def _seed(
    *,
    status: SessionStatus,
    transcript_text: str | None = None,
    segments: list[dict[str, Any]] | None = None,
) -> str:
    """Insert a session at an arbitrary state, bypassing the guards on purpose."""
    _SEED_SEQUENCE["n"] += 1
    with get_session_factory()() as db:
        session = ConsultationSession(
            patient_id="patient_seed",
            doctor_id="doctor_014",
            # ``seeded_`` keeps these rows out of the router's ``session_``
            # numbering, so seeding never steals a sequence number.
            document_id=build_document_id(
                date(2026, 12, 7), _SEED_SEQUENCE["n"], prefix="seeded"
            ),
            consent_json={"recording": True, "ai_processing": True},
            consent_version="v1.2",
            status=status,
        )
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
        return session.id


def run(args: argparse.Namespace) -> int:
    reporter = Reporter(verbose=args.verbose)
    settings = demo_settings(db_path=DEFAULT_DB, reset=True)
    harness = build_harness(settings)
    prefix = harness.prefix
    receiver = MockRagReceiver()

    with receiver.install():
        try:
            _consent_cases(reporter, harness)
            _state_cases(reporter, harness, prefix)
            _transcript_cases(reporter, harness, prefix)
            _report2_cases(reporter, harness, prefix)
        finally:
            harness.close()

    return reporter.summary()


# --------------------------------------------------------------------------- #
# 1. consent
# --------------------------------------------------------------------------- #
def _consent_cases(reporter: Reporter, harness: Any) -> None:
    reporter.section("1. consent (403)")

    _expect(
        reporter,
        "no consent object at all",
        harness.create_session(consent={}),
        403,
        "CONSENT_REQUIRED",
    )
    _expect(
        reporter,
        "recording declined",
        harness.create_session(consent={"recording": False, "ai_processing": True}),
        403,
        "CONSENT_REQUIRED",
    )
    _expect(
        reporter,
        "ai_processing declined",
        harness.create_session(consent={"recording": True, "ai_processing": False}),
        403,
        "CONSENT_REQUIRED",
    )
    # Missing field is a schema error, not a consent error - still a refusal.
    missing = harness.client.post(
        f"{harness.prefix}/sessions",
        json={"patient_id": "p", "doctor_id": "d"},
    )
    if missing.status_code in (403, 422):
        reporter.pass_check(f"consent field missing -> {describe(missing)}")
    else:
        reporter.fail_check("consent field missing", f"got {describe(missing)}")


# --------------------------------------------------------------------------- #
# 2. state machine
# --------------------------------------------------------------------------- #
def _state_cases(reporter: Reporter, harness: Any, prefix: str) -> None:
    reporter.section("2. state machine (404/409)")

    _expect(
        reporter,
        "unknown session",
        harness.get_session("00000000-0000-0000-0000-000000000000"),
        404,
        "SESSION_NOT_FOUND",
    )

    recording = harness.new_session()["id"]
    _expect(
        reporter,
        "generate at RECORDING",
        harness.generate_reports(recording),
        409,
        "TRANSCRIPT_NOT_APPROVED",
    )
    _expect(
        reporter,
        "approve transcript at RECORDING",
        harness.approve_transcript(recording),
        409,
        "INVALID_STATE_TRANSITION",
    )
    _expect(
        reporter,
        "approve reports at RECORDING",
        harness.approve_reports(recording),
        409,
        "REPORTS_NOT_GENERATED",
    )

    draft = harness.new_session()["id"]
    harness.transcribe(draft)
    _expect(
        reporter,
        "transcribe twice without force",
        harness.transcribe(draft),
        409,
        "TRANSCRIPT_ALREADY_READY",
    )
    _expect(
        reporter,
        "generate at DRAFT_READY",
        harness.generate_reports(draft),
        409,
        "TRANSCRIPT_NOT_APPROVED",
    )
    _expect(
        reporter,
        "approve reports at DRAFT_READY",
        harness.approve_reports(draft),
        409,
        "REPORTS_NOT_GENERATED",
    )

    # Approved transcript, reports not generated yet.
    seeded = _seed(status=SessionStatus.TRANSCRIPT_APPROVED, transcript_text="start Amlodipine 5 mg")
    _expect(
        reporter,
        "approve reports before generation",
        harness.approve_reports(seeded),
        409,
        "REPORTS_NOT_GENERATED",
    )

    # Fully approved session is terminal: reach it through the real flow.
    done = harness.new_session()["id"]
    harness.transcribe(done)
    harness.approve_transcript(done)
    harness.generate_reports(done)
    _expect(reporter, "reports approve once", harness.approve_reports(done), 200)
    _expect(
        reporter,
        "reports approve twice",
        harness.approve_reports(done),
        409,
        "REPORTS_NOT_GENERATED",
    )


# --------------------------------------------------------------------------- #
# 3. transcript editing
# --------------------------------------------------------------------------- #
def _transcript_cases(reporter: Reporter, harness: Any, prefix: str) -> None:
    reporter.section("3. transcript editing (409/422)")

    session_id = harness.new_session()["id"]
    harness.transcribe(session_id)
    current = harness.get_transcript(session_id).json()

    # A successful edit bumps the version; replaying the old one must be refused.
    first_version = current["version"]
    harness.patch_transcript(session_id, "edited once", first_version)
    _expect(
        reporter,
        "patch with a stale version",
        harness.patch_transcript(session_id, "edited twice", first_version),
        409,
        "VERSION_CONFLICT",
    )
    _expect(
        reporter,
        "patch after approval",
        _patch_after_approval(harness, session_id, first_version + 1),
        409,
        "TRANSCRIPT_NOT_EDITABLE",
    )
    _expect(
        reporter,
        "transcribe after approval",
        harness.transcribe(session_id),
        409,
        "INVALID_STATE_TRANSITION",
    )

    # Empty text: approve a DRAFT_READY transcript whose text is blank.
    empty_id = _seed(status=SessionStatus.DRAFT_READY, segments=[])
    _expect(
        reporter,
        "approve empty transcript",
        harness.approve_transcript(empty_id),
        422,
        "EMPTY_TRANSCRIPT",
    )

    # Empty audio upload.
    empty_audio = harness.client.post(
        f"{harness.prefix}/sessions/{_seed(status=SessionStatus.RECORDING)}/transcribe",
        files={"file": ("empty.wav", b"", "audio/wav")},
    )
    _expect(reporter, "empty audio upload", empty_audio, 422, "EMPTY_AUDIO")


def _patch_after_approval(harness: Any, session_id: str, version: int) -> Any:
    harness.approve_transcript(session_id)
    return harness.patch_transcript(session_id, "late edit", version)


# --------------------------------------------------------------------------- #
# 4. Report 2 contract
# --------------------------------------------------------------------------- #
def _report2_cases(reporter: Reporter, harness: Any, prefix: str) -> None:
    reporter.section("4. report 2 contract (413/422)")

    # Approved but blank transcript: generation must 422, not produce empty reports.
    blank = _seed(status=SessionStatus.TRANSCRIPT_APPROVED, segments=[])
    _expect(
        reporter,
        "generate from an empty approved transcript",
        harness.generate_reports(blank),
        422,
        "EMPTY_TRANSCRIPT",
    )

    # Oversized Report 2. Generation runs with the normal limit (it pre-flights
    # the same contract), then approval runs with a limit small enough that the
    # already-stored Report 2 no longer fits - which is exactly the 413 path.
    oversized_id = harness.new_session()["id"]
    harness.transcribe(oversized_id)
    harness.approve_transcript(oversized_id)
    generated = harness.generate_reports(oversized_id)
    if generated.status_code != 200:
        reporter.fail_check("generate for the 413 case", f"got {describe(generated)}")
        return

    tiny_settings = harness.settings.model_copy(update={"rag_max_text_chars": 40})
    tiny = build_harness(tiny_settings)
    try:
        _expect(
            reporter,
            "approve with an oversized report 2",
            tiny.approve_reports(oversized_id),
            413,
            "TEXT_TOO_LARGE",
        )
        # The session must NOT be half-approved: 413 happens before the transition.
        still_generated = harness.get_session(oversized_id).json()["status"]
        if still_generated == "REPORTS_GENERATED":
            reporter.pass_check(f"state untouched after 413 -> {still_generated}")
        else:
            reporter.fail_check("state untouched after 413", f"status is {still_generated}")
    finally:
        tiny.close()

    # A failing RAG must not roll back the approval.
    failing = MockRagReceiver(status=500, error_code="internal_error")
    with failing.install():
        session_id = harness.new_session()["id"]
        harness.transcribe(session_id)
        harness.approve_transcript(session_id)
        harness.generate_reports(session_id)
        delivered = harness.approve_reports(session_id)
        if delivered.status_code == 200 and delivered.json()["rag"]["accepted"] is False:
            reporter.pass_check(
                f"rag 500 recorded, approval kept -> {delivered.json()['reports']['status']}"
            )
        else:
            reporter.fail_check("rag 500 recorded", f"got {describe(delivered)}")


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Verify every CareOS Agent 1 guard.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    parser.add_argument("--verbose", action="store_true")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    print(cyan("CareOS Agent 1 - guard checks"))
    try:
        return run(args)
    except Exception as exc:
        print(red(f"\nunexpected failure: {type(exc).__name__}: {exc}"))
        if args.verbose:
            raise
        return 1


if __name__ == "__main__":
    sys.exit(main())
