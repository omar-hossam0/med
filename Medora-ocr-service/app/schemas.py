"""Pydantic schemas strictly matching the CareOS OCR <-> RAG integration contract.

Compatible with both Pydantic v2 (recommended) and Pydantic v1.
"""

from __future__ import annotations

import re
from datetime import date, datetime
from typing import Any, Literal, Optional

import pydantic
from pydantic import BaseModel, Field

PYDANTIC_V2 = int(pydantic.__version__.split(".")[0]) >= 2

AllowedDocType = Literal[
    "lab_result",
    "prescription",
    "radiology",
    "medical_report",
]

ALLOWED_DOC_TYPES: tuple[str, ...] = (
    "lab_result",
    "prescription",
    "radiology",
    "medical_report",
)

MAX_RAW_TEXT_CHARS = 100_000
ISO_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

# ``extracted_date`` may arrive from a language model as a free string. The RAG
# resolver tolerates ISO and Egyptian day-first forms but treats anything else as
# a doc_date candidate, which silently produces wrong "latest document" answers.
# Accepting exactly those two shapes and dropping the rest is the only safe rule.
_ISO_DATE_PARTS_RE = re.compile(r"^(\d{4})-(\d{1,2})-(\d{1,2})$")
_DAY_FIRST_PARTS_RE = re.compile(r"^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$")

# Same clamp as app/services/date_extractor.py.
_MIN_YEAR = 1950
_MAX_YEAR = 2099


def normalise_iso_date(value: Any) -> Optional[str]:
    """Return ``YYYY-MM-DD`` for a recognisable date, otherwise ``None``.

    Accepted: ``YYYY-MM-DD``, ``dd/mm/yyyy``, ``dd-mm-yyyy`` (day first, the
    Egyptian convention). Everything else — including impossible dates such as
    ``31/02/2026`` and out-of-range years — becomes ``None`` rather than being
    passed downstream.
    """
    if value is None:
        return None

    text = str(value).strip()
    if not text:
        return None

    match = _ISO_DATE_PARTS_RE.match(text)
    if match:
        year, month, day = (int(part) for part in match.groups())
    else:
        match = _DAY_FIRST_PARTS_RE.match(text)
        if not match:
            return None
        day, month, year = (int(part) for part in match.groups())

    if not (_MIN_YEAR <= year <= _MAX_YEAR):
        return None

    try:
        resolved = date(year, month, day)
    except ValueError:
        return None

    return resolved.isoformat()


def dump_model(model: BaseModel) -> dict[str, Any]:
    """Serialize a Pydantic model to a JSON-compatible dict (v1 & v2 safe)."""
    if PYDANTIC_V2:
        return model.model_dump(mode="json")
    import json
    return json.loads(model.json())


if PYDANTIC_V2:
    from pydantic import ConfigDict, field_validator, model_validator

    class OcrOutput(BaseModel):
        """Exact OCR output contract required by CareOS Medical RAG (`ocr_output`)."""

        model_config = ConfigDict(extra="ignore")

        raw_text: str = Field(
            ...,
            description="Full extracted text (1 to 100,000 chars, not whitespace-only).",
        )
        lines: list[str] = Field(
            default_factory=list,
            description="Ordered list of document lines preserving table/reading order.",
        )
        detected_doc_type: Optional[str] = Field(
            default=None,
            description="Model guess: lab_result | prescription | radiology | medical_report | null.",
        )
        extracted_date: Optional[str] = Field(
            default=None,
            description="Date read from document, normalised to ISO YYYY-MM-DD, or null.",
        )

        @field_validator("lines", mode="before")
        @classmethod
        def _coerce_null_lines(cls, v: Any) -> list[str]:
            if v is None:
                return []
            return v

        @field_validator("extracted_date", mode="before")
        @classmethod
        def _normalise_extracted_date(cls, v: Any) -> Optional[str]:
            return normalise_iso_date(v)

    class IngestRequest(BaseModel):
        """Outer envelope sent by the Backend Service to POST /rag/ingest."""

        model_config = ConfigDict(extra="ignore")

        patient_id: str = Field(..., min_length=1, max_length=128)
        document_id: str = Field(..., min_length=1, max_length=128)
        uploaded_at: datetime = Field(
            ...,
            description="Upload timestamp in ISO-8601 format.",
        )
        user_selected_type: AllowedDocType = Field(
            ...,
            description="Human-in-the-Loop confirmed document type (one of the 4 allowed types).",
        )
        user_selected_date: Optional[str] = Field(
            default=None,
            description="Human-in-the-Loop confirmed date in strict YYYY-MM-DD format.",
        )
        ocr_output: Optional[OcrOutput] = None
        session_report_data: Optional[dict[str, Any]] = None

        @field_validator("patient_id", "document_id")
        @classmethod
        def _strip_non_empty(cls, v: str) -> str:
            stripped = v.strip()
            if not stripped:
                raise ValueError("must not be empty or whitespace")
            return stripped

        @field_validator("user_selected_date")
        @classmethod
        def _validate_iso_date(cls, v: Optional[str]) -> Optional[str]:
            if v is None or v == "":
                return None
            if not ISO_DATE_RE.match(v):
                raise ValueError("user_selected_date must be in YYYY-MM-DD format")
            datetime.strptime(v, "%Y-%m-%d")
            return v

        @model_validator(mode="after")
        def _validate_payload_exclusivity(self) -> "IngestRequest":
            has_ocr = self.ocr_output is not None
            has_session = self.session_report_data is not None
            if has_ocr == has_session:
                raise ValueError(
                    "Exactly one of 'ocr_output' or 'session_report_data' must be provided."
                )
            return self
else:
    from pydantic import root_validator, validator

    class OcrOutput(BaseModel):
        """Exact OCR output contract required by CareOS Medical RAG (`ocr_output`)."""

        class Config:
            extra = "ignore"

        raw_text: str = Field(
            ...,
            description="Full extracted text (1 to 100,000 chars, not whitespace-only).",
        )
        lines: list[str] = Field(
            default_factory=list,
            description="Ordered list of document lines preserving table/reading order.",
        )
        detected_doc_type: Optional[str] = Field(
            default=None,
            description="Model guess: lab_result | prescription | radiology | medical_report | null.",
        )
        extracted_date: Optional[str] = Field(
            default=None,
            description="Date read from document, normalised to ISO YYYY-MM-DD, or null.",
        )

        @validator("lines", pre=True)
        def _coerce_null_lines(cls, v: Any) -> list[str]:
            if v is None:
                return []
            return v

        @validator("extracted_date", pre=True)
        def _normalise_extracted_date(cls, v: Any) -> Optional[str]:
            return normalise_iso_date(v)

    class IngestRequest(BaseModel):
        """Outer envelope sent by the Backend Service to POST /rag/ingest."""

        class Config:
            extra = "ignore"

        patient_id: str = Field(..., min_length=1, max_length=128)
        document_id: str = Field(..., min_length=1, max_length=128)
        uploaded_at: datetime = Field(
            ...,
            description="Upload timestamp in ISO-8601 format.",
        )
        user_selected_type: AllowedDocType = Field(
            ...,
            description="Human-in-the-Loop confirmed document type (one of the 4 allowed types).",
        )
        user_selected_date: Optional[str] = Field(
            default=None,
            description="Human-in-the-Loop confirmed date in strict YYYY-MM-DD format.",
        )
        ocr_output: Optional[OcrOutput] = None
        session_report_data: Optional[dict[str, Any]] = None

        @validator("patient_id", "document_id")
        def _strip_non_empty(cls, v: str) -> str:
            stripped = v.strip()
            if not stripped:
                raise ValueError("must not be empty or whitespace")
            return stripped

        @validator("user_selected_date")
        def _validate_iso_date(cls, v: Optional[str]) -> Optional[str]:
            if v is None or v == "":
                return None
            if not ISO_DATE_RE.match(v):
                raise ValueError("user_selected_date must be in YYYY-MM-DD format")
            datetime.strptime(v, "%Y-%m-%d")
            return v

        @root_validator
        def _validate_payload_exclusivity(cls, values: dict[str, Any]) -> dict[str, Any]:
            has_ocr = values.get("ocr_output") is not None
            has_session = values.get("session_report_data") is not None
            if has_ocr == has_session:
                raise ValueError(
                    "Exactly one of 'ocr_output' or 'session_report_data' must be provided."
                )
            return values


class IngestAcceptedResponse(BaseModel):
    """Immediate 202 Accepted response from POST /rag/ingest."""

    document_id: str
    status: Literal["processing"] = "processing"


class ErrorResponse(BaseModel):
    error: str
    detail: str
