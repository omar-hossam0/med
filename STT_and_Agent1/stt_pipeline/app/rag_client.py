"""Outbound client for the Agent 2 / RAG ingestion contract.

Wire contract (fixed, do not change without updating the architecture doc)::

    POST {RAG_BASE_URL}{RAG_INGEST_PATH}      # /rag/ingest
    X-API-Key: {RAG_API_KEY}
    Content-Type: application/json

    {
      "patient_id": "...",
      "document_id": "session_YYYYMMDD_NN",   # immutable, per session
      "uploaded_at": "2026-12-04T18:35:00Z",
      "user_selected_type": "session_report", # never anything else
      "user_selected_date": "2026-12-04",
      "session_report_data": { ... }          # Report 2
    }

    NOTE: ``ocr_output`` is deliberately absent - not even as ``null``. The RAG
    rejects a request carrying both ``ocr_output`` and ``session_report_data``
    with ``400 invalid_request``.

    -> 202 Accepted (chunking happens in the background)
    -> 400 invalid_request | 400 empty_text | 413 text_too_large

Only Report 2 ever reaches this module. Report 1 and the raw audio have no path
here: the only accepted argument is a
:class:`~app.models.RagIngestPayload`, which can only be built from Report 2 by
:func:`app.agent1.report2_contract.build_rag_payload`.

Delivery is recorded in the ``rag_ingestions`` outbox table - status, attempts,
response code and the last error - so a failed delivery can be retried later
without losing the payload. Re-sending the same ``document_id`` replaces the
previous version in Qdrant rather than duplicating it.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, Final, Self

import httpx
from sqlalchemy.orm import Session

from .config import Settings, get_settings
from .models import (
    ConsultationSession,
    RagIngestion,
    RagIngestionStatus,
    RagIngestPayload,
    utcnow,
)
from .state_guard import CareOSError

logger = logging.getLogger(__name__)

#: The RAG answers 202 when the document is queued for chunking.
ACCEPTED_STATUS: Final[int] = 202

#: RAG responses that must not be retried - the payload itself is wrong.
NON_RETRYABLE_STATUSES: Final[frozenset[int]] = frozenset({400, 413, 422})

_ERROR_SNIPPET_CHARS: Final[int] = 300


class RagConfigurationError(CareOSError):
    """503 - the RAG endpoint is not configured, so nothing can be delivered."""

    code = "RAG_NOT_CONFIGURED"
    status_code = 503
    default_message = "The RAG ingestion endpoint is not configured."


@dataclass(frozen=True, slots=True)
class RagIngestOutcome:
    """Outcome of one ``POST /rag/ingest`` attempt."""

    accepted: bool
    document_id: str
    status_code: int | None = None
    error_code: str | None = None
    detail: str | None = None
    retryable: bool = False

    def as_dict(self) -> dict[str, Any]:
        return {
            "accepted": self.accepted,
            "document_id": self.document_id,
            "status_code": self.status_code,
            "error_code": self.error_code,
            "retryable": self.retryable,
        }


def build_ingest_payload(payload: RagIngestPayload) -> dict[str, Any]:
    """Serialise the payload exactly as the RAG expects it (JSON-safe)."""
    return payload.model_dump(mode="json")


def _snippet(response: httpx.Response) -> str:
    return response.content[:_ERROR_SNIPPET_CHARS].decode("utf-8", errors="replace")


def _error_code_from_body(response: httpx.Response) -> str | None:
    """Read the RAG's machine code (``{"code": ...}`` or ``{"error": ...}``)."""
    try:
        body = response.json()
    except ValueError:
        return None
    if not isinstance(body, dict):
        return None
    for key in ("code", "error", "detail", "error_code"):
        value = body.get(key)
        if isinstance(value, str) and value:
            return value
    return None


class RagClient:
    """Async HTTP client for ``POST /rag/ingest``. Stateless apart from the socket."""

    def __init__(
        self,
        settings: Settings | None = None,
        *,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self._settings = settings or get_settings()
        self._client = client
        self._owns_client = client is None

    @property
    def endpoint(self) -> str:
        return self._settings.rag_ingest_url

    @property
    def _headers(self) -> dict[str, str]:
        headers = {"Content-Type": "application/json"}
        if self._settings.rag_api_key:
            headers["X-API-Key"] = self._settings.rag_api_key
        return headers

    def _get_client(self) -> httpx.AsyncClient:
        if self._client is None or self._client.is_closed:
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(self._settings.rag_timeout_seconds)
            )
            self._owns_client = True
        return self._client

    async def ingest(self, payload: RagIngestPayload) -> RagIngestOutcome:
        """Send Report 2 to the RAG and classify the answer.

        Never raises for a delivery failure - the caller records the outcome and
        the doctor still keeps the approved reports. Configuration problems do
        raise, because they are a deployment bug rather than a transient fault.
        """
        if not self._settings.rag_base_url:
            raise RagConfigurationError("RAG_BASE_URL is empty.")

        body = build_ingest_payload(payload)

        try:
            response = await self._get_client().post(
                self.endpoint, json=body, headers=self._headers
            )
        except httpx.TimeoutException:
            return RagIngestOutcome(
                accepted=False,
                document_id=payload.document_id,
                error_code="RAG_TIMEOUT",
                detail=f"No response within {self._settings.rag_timeout_seconds:g}s.",
                retryable=True,
            )
        except httpx.HTTPError as exc:
            return RagIngestOutcome(
                accepted=False,
                document_id=payload.document_id,
                error_code="RAG_UNREACHABLE",
                detail=str(exc),
                retryable=True,
            )

        if response.status_code == ACCEPTED_STATUS or 200 <= response.status_code < 300:
            logger.info(
                "rag_ingest accepted: document_id=%s status=%s",
                payload.document_id,
                response.status_code,
            )
            return RagIngestOutcome(
                accepted=True,
                document_id=payload.document_id,
                status_code=response.status_code,
            )

        retryable = response.status_code not in NON_RETRYABLE_STATUSES
        outcome = RagIngestOutcome(
            accepted=False,
            document_id=payload.document_id,
            status_code=response.status_code,
            error_code=_error_code_from_body(response) or f"HTTP_{response.status_code}",
            detail=_snippet(response),
            retryable=retryable,
        )
        logger.warning(
            "rag_ingest rejected: document_id=%s status=%s retryable=%s",
            payload.document_id,
            response.status_code,
            retryable,
        )
        return outcome

    async def aclose(self) -> None:
        client, owns = self._client, self._owns_client
        self._client = None
        if owns and client is not None and not client.is_closed:
            await client.aclose()

    async def __aenter__(self) -> Self:
        return self

    async def __aexit__(self, exc_type: object, exc: object, tb: object) -> None:
        await self.aclose()


async def ingest_report2(
    db: Session,
    session: ConsultationSession,
    payload: RagIngestPayload,
    *,
    client: RagClient | None = None,
    settings: Settings | None = None,
) -> RagIngestOutcome:
    """Record an outbox row, deliver it, then update the row with the result.

    The caller owns the transaction: call ``db.commit()`` afterwards. The row is
    written before the network call so a crash mid-delivery still leaves a
    ``PENDING`` record instead of losing the payload.
    """
    config = settings or get_settings()
    record = RagIngestion(
        session_id=session.id,
        document_id=payload.document_id,
        payload=build_ingest_payload(payload),
        status=RagIngestionStatus.PENDING,
        attempts=0,
    )
    db.add(record)
    db.flush()

    owns_client = client is None
    rag = client or RagClient(config)
    try:
        outcome = await rag.ingest(payload)
    finally:
        if owns_client:
            await rag.aclose()

    record.attempts += 1
    record.response_status = outcome.status_code
    if outcome.accepted:
        record.status = RagIngestionStatus.SENT
        record.sent_at = utcnow()
        record.last_error = None
    else:
        record.status = RagIngestionStatus.FAILED
        record.last_error = outcome.detail or outcome.error_code or "delivery failed"
    db.flush()

    return outcome


__all__ = [
    "ACCEPTED_STATUS",
    "NON_RETRYABLE_STATUSES",
    "RagClient",
    "RagConfigurationError",
    "RagIngestOutcome",
    "build_ingest_payload",
    "ingest_report2",
]
