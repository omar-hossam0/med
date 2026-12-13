"""Agent 1 - report generation (Report 1 + Report 2) and the RAG hand-off preview.

Public surface::

    from agent_1_reports import generate_agent_1_reports
    from rag_ingest_preview import build_agent_1_result

    out = generate_agent_1_reports(approved_transcript)
    out["report_1"]      # patient_friendly
    out["report_2"]      # session_report_data

    handoff = build_agent_1_result(out, patient_id="patient_0001")
    handoff["rag_ingest"]["payload"]   # the POST /rag/ingest body

Agent 1 produces exactly TWO reports. Report 3 was removed and does not exist.
"""

from __future__ import annotations

from .agent_1_reports import (
    AGENT_1_MODEL,
    AGENT_1_SYSTEM_PROMPT,
    Agent1Error,
    build_full_report_text,
    generate_agent_1_reports,
    normalize_report_1,
    normalize_report_2,
    validate_reports,
)
from .rag_ingest_preview import (
    RAG_DOCUMENT_TYPE,
    RAG_INGEST_PATH,
    RagPayloadError,
    assert_valid_payload,
    build_agent_1_result,
    build_document_id,
    build_rag_ingest_payload,
)

__all__ = [
    "AGENT_1_MODEL",
    "AGENT_1_SYSTEM_PROMPT",
    "RAG_DOCUMENT_TYPE",
    "RAG_INGEST_PATH",
    "Agent1Error",
    "RagPayloadError",
    "assert_valid_payload",
    "build_agent_1_result",
    "build_document_id",
    "build_full_report_text",
    "build_rag_ingest_payload",
    "generate_agent_1_reports",
    "normalize_report_1",
    "normalize_report_2",
    "validate_reports",
]
