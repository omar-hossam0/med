"""CareOS - Agent 1: consultation transcript to two medical reports.

Pipeline owned by this package::

    RECORDING -> DRAFT_READY -> TRANSCRIPT_APPROVED -> REPORTS_GENERATED -> REPORTS_APPROVED

Module map:
    config       typed settings, read from the environment
    models       SQLAlchemy tables + Pydantic v2 schemas (incl. the RAG contract)
    state_guard  the state machine and the 409 / 422 hard guards
    stt/         speech-to-text providers (local faster-whisper | remote_gpu)
    agent1/      the two parallel report generators (Report 1 + Report 2)
    rag_client   outbound client for POST /rag/ingest (Report 2 only)
    router       HTTP surface
"""

from __future__ import annotations

__version__ = "0.1.0"
__all__ = ["__version__"]
