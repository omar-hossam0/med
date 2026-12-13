"""A local stand-in for the CareOS RAG service.

The real ``POST /rag/ingest`` belongs to another team. This module implements
just enough of it to run the Agent 1 slice end to end:

* accepts the Report 2 payload, writes it to ``demo_tester/.demo/rag_inbox/``
  and answers ``202 {"status": "accepted"}``;
* can be told to answer ``413``/``500`` instead, to exercise the outbox failure
  path (``RagIngestion.status == "FAILED"``) while the reports stay approved;
* serves ``GET /rag/inbox`` so a demo can show what actually crossed the wire.

Run it, then point the API at it::

    python -m demo_tester.mock_rag --port 8001
    RAG_BASE_URL=http://127.0.0.1:8001 python -m demo_tester.run_demo --rag-url http://127.0.0.1:8001

Nothing in ``app/`` imports this module.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

OUTBOX = Path(__file__).resolve().parent / ".demo" / "rag_inbox"

#: Set by ``--fail-status``; 0 means "always accept".
FAIL_STATUS: int = 0

app = FastAPI(title="CareOS mock RAG", version="0.1.0")


def _record(payload: dict[str, Any]) -> Path:
    OUTBOX.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%S%f")
    document_id = str(payload.get("document_id") or "unknown")
    path = OUTBOX / f"{stamp}_{document_id}.json"
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return path


@app.get("/health")
def health() -> dict[str, Any]:
    return {"status": "ok", "fail_status": FAIL_STATUS, "outbox": str(OUTBOX)}


@app.post("/rag/ingest")
async def ingest(request: Request) -> JSONResponse:
    """Mimic the contract the Agent 1 client expects."""
    if FAIL_STATUS:
        # 413 is what the real service returns for an oversized document; 500
        # stands in for any transient server error.
        return JSONResponse(
            status_code=FAIL_STATUS,
            content={"code": "text_too_large" if FAIL_STATUS == 413 else "internal_error"},
        )

    try:
        payload = await request.json()
    except ValueError:
        return JSONResponse(status_code=400, content={"code": "invalid_json"})

    if not isinstance(payload, dict):
        return JSONResponse(status_code=400, content={"code": "invalid_body"})

    missing = [
        key
        for key in (
            "document_id",
            "uploaded_at",
            "user_selected_type",
            "user_selected_date",
            "session_report_data",
        )
        if key not in payload
    ]
    if missing:
        return JSONResponse(
            status_code=422, content={"code": "invalid_body", "missing": missing}
        )

    path = _record(payload)
    sections = payload.get("session_report_data") or {}
    print(
        f"[mock-rag] accepted document_id={payload['document_id']} "
        f"type={payload['user_selected_type']} sections={len(sections)} "
        f"-> {path.name}",
        flush=True,
    )
    return JSONResponse(
        status_code=202,
        content={"status": "accepted", "document_id": payload["document_id"]},
    )


@app.get("/rag/inbox")
def inbox() -> dict[str, Any]:
    """List what has been ingested so far - handy in a live demo."""
    if not OUTBOX.exists():
        return {"count": 0, "documents": []}
    documents = sorted(OUTBOX.glob("*.json"))
    return {
        "count": len(documents),
        "documents": [
            {
                "file": path.name,
                "document_id": json.loads(path.read_text(encoding="utf-8")).get("document_id"),
            }
            for path in documents
        ],
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run the local mock RAG receiver.")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8001)
    parser.add_argument(
        "--fail-status",
        type=int,
        default=0,
        choices=(0, 400, 413, 422, 500, 503),
        help="Always answer with this status instead of 202.",
    )
    parser.add_argument("--outbox", type=Path, default=None)
    args = parser.parse_args(argv)

    global FAIL_STATUS, OUTBOX
    FAIL_STATUS = args.fail_status
    if args.outbox is not None:
        OUTBOX = args.outbox

    import uvicorn

    print(f"[mock-rag] listening on http://{args.host}:{args.port}/rag/ingest", flush=True)
    if FAIL_STATUS:
        print(f"[mock-rag] every request will fail with {FAIL_STATUS}", flush=True)
    uvicorn.run(app, host=args.host, port=args.port, log_level="warning")
    return 0


if __name__ == "__main__":
    sys.exit(main())
