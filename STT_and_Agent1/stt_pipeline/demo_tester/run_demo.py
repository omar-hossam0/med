"""Drive one consultation through the whole Agent 1 pipeline.

    python -m demo_tester.run_demo                 # STT + RAG stubbed in-process
    python -m demo_tester.run_demo --verbose       # also print payload details
    python -m demo_tester.run_demo --fail-rag      # prove the outbox records failures
    python -m demo_tester.run_demo --rag-url http://127.0.0.1:8001   # real HTTP hop

What it proves, in order:

1. a session cannot be created without consent (403);
2. audio -> transcript moves ``RECORDING -> DRAFT_READY``;
3. the doctor edits the draft (``version`` increments) and approves it
   (``DRAFT_READY -> TRANSCRIPT_APPROVED``);
4. all three reports are generated in parallel, deterministically when no
   ``LLM_API_KEY`` is configured;
5. approving the reports moves the session to the terminal ``REPORTS_APPROVED``
   and ships *only* Report 2 to the RAG.

Exit code is 0 when every step behaved as expected, 1 otherwise, so it can be
used as a smoke test in CI.
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from contextlib import nullcontext
from pathlib import Path
from typing import Any

if __package__ in (None, ""):  # allow `python demo_tester/run_demo.py`
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app.models import report_slug
from demo_tester._harness import (
    DEFAULT_DB,
    MockRagReceiver,
    Reporter,
    build_harness,
    cyan,
    demo_settings,
    describe,
    dim,
    elapsed_ms,
    green,
    outbox_rows,
    red,
    yellow,
)

PIPELINE = (
    "RECORDING",
    "DRAFT_READY",
    "TRANSCRIPT_APPROVED",
    "REPORTS_GENERATED",
    "REPORTS_APPROVED",
)


def _preview(text: str, limit: int = 240) -> str:
    flat = " ".join(str(text).split())
    return flat if len(flat) <= limit else flat[: limit - 1] + "..."


def run(args: argparse.Namespace) -> int:
    reporter = Reporter(verbose=args.verbose)
    reporter.section("setup")

    settings = demo_settings(
        db_path=DEFAULT_DB,
        rag_base_url=args.rag_url,
        reset=not args.keep,
    )
    harness = build_harness(settings, fake_stt=not args.real_stt)
    reporter.step(f"database      {settings.database_url}")
    reporter.step(f"stt provider  {'demo (in-process)' if not args.real_stt else settings.stt_provider}")
    if args.rag_url:
        reporter.step(f"rag           {settings.rag_ingest_url} (real HTTP)")
    else:
        reporter.step("rag           mock receiver (in-process, no network)")
    reporter.step(f"generator     {'llm ' + settings.llm_model if settings.llm_api_key else 'deterministic mock'}")

    receiver = MockRagReceiver(
        status=args.fail_rag_status if args.fail_rag else 202,
        error_code="text_too_large" if args.fail_rag_status == 413 else "internal_error",
    )
    context = receiver.install() if not args.rag_url else nullcontext()

    try:
        with context:
            return _flow(args, reporter, harness, receiver)
    finally:
        harness.close()


def _flow(
    args: argparse.Namespace,
    reporter: Reporter,
    harness: Any,
    receiver: MockRagReceiver,
) -> int:
    prefix = harness.prefix

    # -- 1. consent gate ---------------------------------------------------- #
    reporter.section("1. consent is mandatory")
    blocked = harness.create_session(consent={"recording": False, "ai_processing": True})
    if blocked.status_code == 403:
        reporter.pass_check(f"session without consent rejected {describe(blocked)}")
    else:
        reporter.fail_check("session without consent rejected", f"got {describe(blocked)}")

    created = harness.create_session()
    if created.status_code != 201:
        reporter.fail_check("session created", f"got {describe(created)}: {created.text[:200]}")
        return reporter.summary()
    session = created.json()
    session_id = session["id"]
    reporter.pass_check(
        f"session created {describe(created)} document_id={session['document_id']} "
        f"status={session['status']}"
    )

    # -- 2. transcription --------------------------------------------------- #
    reporter.section("2. audio -> transcript")
    started = time.perf_counter()
    transcribed = harness.transcribe(session_id)
    took = elapsed_ms(started)
    if transcribed.status_code != 200:
        reporter.fail_check("transcribe", f"got {describe(transcribed)}: {transcribed.text[:300]}")
        return reporter.summary()
    body = transcribed.json()
    transcript = body["transcript"]
    # ``edited_text`` stays null until the doctor types something; the draft the
    # review screen shows is the joined STT segments (same fallback the state
    # guard uses when approving).
    draft_text = transcript.get("edited_text") or "\n".join(
        str(segment.get("text", "")).strip()
        for segment in transcript.get("segments") or []
        if str(segment.get("text", "")).strip()
    )
    version = transcript["version"]
    reporter.pass_check(
        f"transcribed in {took} ms -> status={body['status']} "
        f"segments={body['segment_count']} provider={body['provider']}"
    )
    reporter.detail("text", _preview(draft_text, 400))

    # -- 3. doctor edits + approval ----------------------------------------- #
    reporter.section("3. doctor review")
    edited_text = f"{draft_text.strip()}\nPatient advised to reduce salt intake.".strip()
    patched = harness.patch_transcript(session_id, edited_text, version)
    if patched.status_code == 200:
        new_version = patched.json()["version"]
        reporter.pass_check(f"draft edited {describe(patched)} version {version} -> {new_version}")
        version = new_version
    else:
        reporter.fail_check("draft edited", f"got {describe(patched)}: {patched.text[:200]}")

    stale = harness.patch_transcript(session_id, "stale write", version - 1)
    if stale.status_code == 409:
        reporter.pass_check(f"stale version rejected {describe(stale)}")
    else:
        reporter.fail_check("stale version rejected", f"got {describe(stale)}")

    approved = harness.approve_transcript(session_id)
    if approved.status_code == 200:
        reporter.pass_check(f"transcript approved {describe(approved)}")
    else:
        reporter.fail_check("transcript approved", f"got {describe(approved)}: {approved.text[:200]}")
        return reporter.summary()

    # -- 4. report generation ------------------------------------------------ #
    reporter.section("4. three reports in parallel")
    started = time.perf_counter()
    generated = harness.generate_reports(session_id)
    took = elapsed_ms(started)
    if generated.status_code != 200:
        reporter.fail_check("generate reports", f"got {describe(generated)}: {generated.text[:400]}")
        return reporter.summary()
    body = generated.json()
    reporter.pass_check(
        f"3 reports generated in {took} ms "
        f"(mode={body['generation_mode']}, model={body['model']})"
    )
    for report in body["reports"]["reports"]:
        slug = report_slug(report["report_no"])
        reporter.step(f"report {report['report_no']}: {slug} ({report['status']})")

    report2 = next(
        (r for r in body["reports"]["reports"] if r["report_no"] == 2), None
    )
    if report2 is not None:
        content = report2.get("content") or {}
        reporter.detail("report 2 keys", sorted(content))
        reporter.detail("chief_complaint", content.get("chief_complaint"))
        reporter.detail("assessment", content.get("assessment_and_diagnosis"))
        reporter.detail("allergies", content.get("allergies"))
        reporter.detail("treatment_plan", content.get("treatment_plan"))

    # -- 5. approval + RAG hand-off ------------------------------------------ #
    reporter.section("5. approval and RAG hand-off")
    approved_reports = harness.approve_reports(session_id)
    if approved_reports.status_code != 200:
        reporter.fail_check(
            "reports approved", f"got {describe(approved_reports)}: {approved_reports.text[:400]}"
        )
        return reporter.summary()
    result = approved_reports.json()
    rag = result["rag"]
    reporter.pass_check(
        f"reports approved {describe(approved_reports)} -> status={result['reports']['status']}"
    )

    if args.fail_rag:
        if rag["accepted"] is False:
            reporter.pass_check(
                f"rag failure surfaced accepted=false status_code={rag['status_code']} "
                f"error={rag['error_code']}"
            )
        else:
            reporter.fail_check("rag failure surfaced", "delivery reported as accepted")
    elif rag["accepted"]:
        reporter.pass_check(
            f"report 2 delivered {describe(approved_reports)} "
            f"status_code={rag['status_code']} document_id={rag['document_id']}"
        )
    else:
        reporter.fail_check(
            "report 2 delivered", f"error={rag['error_code']} status_code={rag['status_code']}"
        )

    # -- 6. what actually crossed the wire ----------------------------------- #
    reporter.section("6. wire check")
    payloads = receiver.payloads
    if args.rag_url:
        reporter.step("payload inspection skipped for a real HTTP hop")
    else:
        if len(payloads) == 1:
            reporter.pass_check(f"exactly one ingest call (report 2 only), got {len(payloads)}")
        else:
            reporter.fail_check("exactly one ingest call", f"got {len(payloads)}")

        if payloads:
            payload = payloads[0]
            report2 = payload.get("session_report_data") or {}
            reporter.step(f"document_id        {payload.get('document_id')}")
            reporter.step(f"user_selected_type {payload.get('user_selected_type')}")
            reporter.step(f"user_selected_date {payload.get('user_selected_date')}")
            reporter.step(f"ocr_output         {'ABSENT (correct)' if 'ocr_output' not in payload else 'PRESENT (wrong!)'}")
            reporter.step(f"uploaded_at        {payload.get('uploaded_at')}")
            reporter.step(f"report 2 sections  {', '.join(sorted(report2)) or '-'}")
            if args.verbose:
                print(dim(json.dumps(payload, ensure_ascii=False, indent=2)[:2000]))

            problems = []
            expected_keys = {
                "patient_id",
                "document_id",
                "uploaded_at",
                "user_selected_type",
                "user_selected_date",
                "session_report_data",
            }
            if set(payload) != expected_keys:
                problems.append(f"unexpected top-level keys {sorted(set(payload) ^ expected_keys)}")
            if payload.get("user_selected_type") != "session_report":
                problems.append("user_selected_type is not session_report")
            if "ocr_output" in payload:
                problems.append("ocr_output must be absent entirely, not null")
            if not any(report2.get(key) for key in ("chief_complaint", "history_of_present_illness")):
                problems.append("report 2 core content is empty")
            plan = report2.get("treatment_plan")
            if plan is not None and not isinstance(plan, str):
                problems.append("treatment_plan is not newline-separated text")
            blob = json.dumps(report2).lower()
            if "soap note" in blob or "patient summary" in blob:
                problems.append("report 1 leaked into the session_report_data payload")
            if problems:
                reporter.fail_check("payload follows the report 2 contract", "; ".join(problems))
            else:
                reporter.pass_check("payload follows the report 2 contract")

    # -- 7. outbox + terminal state ------------------------------------------ #
    reporter.section("7. outbox and terminal state")
    rows = outbox_rows(session_id)
    expected = "FAILED" if args.fail_rag else "SENT"
    if rows and rows[0].status.value == expected:
        reporter.pass_check(
            f"outbox row {rows[0].status.value} attempts={rows[0].attempts} "
            f"response_status={rows[0].response_status}"
        )
    elif rows:
        reporter.fail_check("outbox row", f"expected {expected}, got {rows[0].status.value}")
    else:
        reporter.fail_check("outbox row", "no rag_ingestions row written")

    final = harness.get_session(session_id)
    final_status = final.json().get("status") if final.status_code == 200 else "?"
    if final_status == "REPORTS_APPROVED":
        reporter.pass_check(f"session is terminal: {final_status}")
    else:
        reporter.fail_check("session is terminal", f"got {final_status}")

    reporter.section("summary")
    reporter.step(f"document_id  {session['document_id']}")
    reporter.step(f"session_id   {session_id}")
    reporter.step(f"pipeline     {' -> '.join(PIPELINE)}")
    print(f"\n  {green('full pipeline exercised')} {dim(prefix + '/sessions')}")
    return reporter.summary()


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Run one consultation through the CareOS Agent 1 pipeline.",
        formatter_class=argparse.ArgumentDefaultsHelpFormatter,
    )
    parser.add_argument("--verbose", action="store_true", help="print payload details")
    parser.add_argument(
        "--real-stt",
        action="store_true",
        help="use the configured STT provider instead of the in-process stub",
    )
    parser.add_argument(
        "--rag-url",
        default=None,
        help="send Report 2 over real HTTP to this base URL (e.g. the mock RAG server)",
    )
    parser.add_argument(
        "--fail-rag",
        action="store_true",
        help="make the RAG answer with an error to show the outbox FAILED path",
    )
    parser.add_argument(
        "--fail-rag-status",
        type=int,
        default=500,
        help="status code the RAG returns when --fail-rag is used",
    )
    parser.add_argument(
        "--keep",
        action="store_true",
        help="reuse the existing demo database instead of wiping it",
    )
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    print(cyan("CareOS Agent 1 - end-to-end demo"))
    try:
        return run(args)
    except KeyboardInterrupt:
        print(yellow("\ninterrupted"))
        return 130
    except Exception as exc:
        print(red(f"\nunexpected failure: {type(exc).__name__}: {exc}"))
        if args.verbose:
            raise
        return 1


if __name__ == "__main__":
    sys.exit(main())
