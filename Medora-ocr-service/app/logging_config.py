"""Structured logging and request correlation for the OCR service.

Two rules are non-negotiable here (OCR_INTEGRATION_ACTION_PLAN.md §1.4 S5 and
§R15):

1. **No clinical content is ever logged.** Only identifiers and metrics —
   method, path, status, duration, request id, page count, character count.
   Never ``raw_text``, ``lines``, or file bytes.
2. A request id is echoed back so a failure can be followed across
   ``Backend/`` -> OCR -> RAG. The inbound value is untrusted and is sanitised
   before it is stored or echoed.
"""

from __future__ import annotations

import json
import logging
import re
import time
import uuid
from contextvars import ContextVar
from typing import Any, Optional

REQUEST_ID_HEADER = "X-Request-ID"

_ALLOWED_REQUEST_ID = re.compile(r"^[A-Za-z0-9._:-]{1,64}$")

_request_id_ctx: ContextVar[Optional[str]] = ContextVar("ocr_request_id", default=None)


def new_request_id() -> str:
    return uuid.uuid4().hex


def sanitise_request_id(raw: Optional[str]) -> str:
    """Accept a caller-supplied id only if it is short and boring.

    Anything else is replaced, so a hostile header cannot inject newlines into
    logs or forge a different correlation id.
    """
    if raw is None:
        return new_request_id()
    candidate = raw.strip()
    if _ALLOWED_REQUEST_ID.match(candidate):
        return candidate
    return new_request_id()


def set_request_id(request_id: str) -> None:
    _request_id_ctx.set(request_id)


def current_request_id() -> Optional[str]:
    return _request_id_ctx.get()


class JsonFormatter(logging.Formatter):
    """One JSON object per line — greppable and machine-parseable."""

    def format(self, record: logging.LogRecord) -> str:
        payload: dict[str, Any] = {
            "ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(record.created)),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        request_id = current_request_id()
        if request_id:
            payload["request_id"] = request_id

        extra = getattr(record, "extra_fields", None)
        if isinstance(extra, dict):
            payload.update(extra)

        if record.exc_info:
            # Exception *type* only. The message may contain a path or an
            # upstream body, which is what S8 is about — it stays in the
            # internal log, never in the HTTP response.
            payload["error_type"] = record.exc_info[0].__name__ if record.exc_info[0] else None

        return json.dumps(payload, ensure_ascii=False, default=str)


def configure_logging(level: str = "INFO") -> logging.Logger:
    """Install the JSON formatter once and return the service logger."""
    logger = logging.getLogger("medora.ocr")
    if not logger.handlers:
        handler = logging.StreamHandler()
        handler.setFormatter(JsonFormatter())
        logger.addHandler(handler)
        logger.setLevel(level.upper())
        logger.propagate = False
    return logger


logger = configure_logging()


def log_event(message: str, **fields: Any) -> None:
    """Emit one structured event. Callers pass metrics, never document content."""
    logger.info(message, extra={"extra_fields": fields})
