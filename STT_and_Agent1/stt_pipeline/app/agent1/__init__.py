"""Agent 1 - medical report generation.

Produces exactly two reports from one doctor-approved transcript, in parallel::

    Report 1  patient_friendly      patient-friendly summary (Egyptian Arabic)
    Report 2  session_report_data   structured JSON (SessionReportData)

Report 3 (the clinical SOAP note) was removed from the contract and must not
exist anywhere in this package.

Only Report 2 is forwarded to the RAG, and only after the doctor approves the
reports - see :mod:`app.agent1.report2_contract` and :mod:`app.rag_client`.

Modules:
    generator          the two parallel generators (LLM or deterministic mock)
    report2_contract   pre-flight validation + RagIngestPayload construction
"""

from __future__ import annotations

from .generator import (
    MOCK_MODEL_NAME,
    GeneratedReports,
    GenerationMode,
    ReportContext,
    ReportGenerationError,
    ReportGenerator,
    generate_reports,
)
from .report2_contract import (
    RAG_DOCUMENT_TYPE,
    Report2ContractError,
    Report2EmptyError,
    Report2TooLargeError,
    assert_payload_invariants,
    build_rag_payload,
    enforce_contract,
    ensure_newline_separated,
    summarise_payload,
    validate_session_report_data,
)

__all__ = [
    "MOCK_MODEL_NAME",
    "RAG_DOCUMENT_TYPE",
    "GeneratedReports",
    "GenerationMode",
    "Report2ContractError",
    "Report2EmptyError",
    "Report2TooLargeError",
    "ReportContext",
    "ReportGenerationError",
    "ReportGenerator",
    "assert_payload_invariants",
    "build_rag_payload",
    "enforce_contract",
    "ensure_newline_separated",
    "generate_reports",
    "summarise_payload",
    "validate_session_report_data",
]
