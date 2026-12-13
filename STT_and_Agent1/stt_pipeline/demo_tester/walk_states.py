"""Walk one session through all five statuses, one legal step at a time.

    python -m demo_tester.walk_states

Unlike ``run_demo`` this is about the *state machine*, not the payloads: for
every state it prints which transitions are legal, proves that skipping ahead is
refused with 409, then takes the legal step and shows the resulting status plus
the ``updated_at`` bump.

It also prints the transition table straight from
``app.state_guard.ALLOWED_TRANSITIONS``, so the doc and the code cannot drift
apart unnoticed.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

if __package__ in (None, ""):  # allow `python demo_tester/walk_states.py`
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.models import SESSION_STATUS_ORDER, SessionStatus
from app.state_guard import ALLOWED_TRANSITIONS
from demo_tester._harness import (
    DEFAULT_DB,
    MockRagReceiver,
    Reporter,
    build_harness,
    cyan,
    demo_settings,
    describe,
    dim,
    error_code_of,
    green,
    red,
)

#: The one route that performs each forward transition.
STEP_LABELS = {
    SessionStatus.DRAFT_READY: "POST /transcribe",
    SessionStatus.TRANSCRIPT_APPROVED: "POST /transcript/approve",
    SessionStatus.REPORTS_GENERATED: "POST /reports/generate",
    SessionStatus.REPORTS_APPROVED: "POST /reports/approve",
}


def print_table() -> None:
    print(f"\n{cyan('transition table')} {dim('(from app.state_guard)')}")
    width = max(len(status.value) for status in SessionStatus) + 2
    for status in SESSION_STATUS_ORDER:
        targets = ALLOWED_TRANSITIONS[status]
        rendered = ", ".join(sorted(target.value for target in targets)) or dim("(terminal)")
        print(f"  {status.value:<{width}} -> {rendered}")


def step(harness: Any, session_id: str, target: SessionStatus) -> Any:
    """Fire the route that should move the session into ``target``."""
    if target is SessionStatus.DRAFT_READY:
        return harness.transcribe(session_id)
    if target is SessionStatus.TRANSCRIPT_APPROVED:
        return harness.approve_transcript(session_id)
    if target is SessionStatus.REPORTS_GENERATED:
        return harness.generate_reports(session_id)
    if target is SessionStatus.REPORTS_APPROVED:
        return harness.approve_reports(session_id)
    raise AssertionError(f"no route for {target}")


def try_skip(harness: Any, session_id: str, target: SessionStatus) -> Any:
    """Attempt the next-next transition, which must always be refused."""
    if target is SessionStatus.REPORTS_APPROVED:
        return harness.approve_reports(session_id)
    if target is SessionStatus.REPORTS_GENERATED:
        return harness.generate_reports(session_id)
    return harness.approve_transcript(session_id)


def run(args: argparse.Namespace) -> int:
    reporter = Reporter(verbose=args.verbose)
    print_table()

    settings = demo_settings(db_path=DEFAULT_DB, reset=True)
    harness = build_harness(settings)
    receiver = MockRagReceiver()

    try:
        with receiver.install():
            session = harness.new_session()
            session_id = session["id"]
            reporter.section("walk")
            reporter.step(
                f"{green('RECORDING'):<20} session {session['document_id']} "
                f"created ({session['status']})"
            )
            previous_updated = session["updated_at"]

            for target in SESSION_STATUS_ORDER[1:]:
                reporter.step(f"{STEP_LABELS[target]}")

                # 1. prove the machine cannot skip a state
                after_target = SESSION_STATUS_ORDER[SESSION_STATUS_ORDER.index(target) + 1 :]
                if after_target:
                    skipped = try_skip(harness, session_id, after_target[0])
                    if skipped.status_code == 409:
                        reporter.pass_check(
                            f"skipping to {after_target[0].value} refused "
                            f"({error_code_of(skipped)})"
                        )
                    else:
                        reporter.fail_check(
                            f"skipping to {after_target[0].value} refused",
                            f"got {describe(skipped)}",
                        )

                # 2. take the legal step
                response = step(harness, session_id, target)
                if response.status_code != 200:
                    reporter.fail_check(
                        f"transition to {target.value}",
                        f"got {describe(response)}: {response.text[:200]}",
                    )
                    return reporter.summary()

                body = response.json()
                current = harness.get_session(session_id).json()
                moved = current["updated_at"] != previous_updated
                previous_updated = current["updated_at"]
                reporter.pass_check(
                    f"{target.value:<20} via {describe(response)}"
                    f"{'' if moved else dim(' (timestamp unchanged)')}"
                )
                reporter.detail("updated_at", body.get("updated_at", current["updated_at"]))

            reporter.section("result")
            final = harness.get_session(session_id).json()
            reporter.step(f"final status {final['status']}")
            if final["status"] == SessionStatus.REPORTS_APPROVED.value:
                reporter.pass_check("session reached the terminal state")
            else:
                reporter.fail_check("session reached the terminal state", final["status"])

            terminal = harness.approve_reports(session_id)
            if terminal.status_code == 409:
                reporter.pass_check("terminal state rejects further transitions (409)")
            else:
                reporter.fail_check(
                    "terminal state rejects further transitions", f"got {describe(terminal)}"
                )
    finally:
        harness.close()

    return reporter.summary()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Walk a session through all five CareOS statuses.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    parser.add_argument("--verbose", action="store_true")
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    print(cyan("CareOS Agent 1 - state walk"))
    try:
        return run(args)
    except Exception as exc:
        print(red(f"\nunexpected failure: {type(exc).__name__}: {exc}"))
        if args.verbose:
            raise
        return 1


if __name__ == "__main__":
    sys.exit(main())
