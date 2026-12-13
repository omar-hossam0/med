"""CareOS - Agent 1 data layer.

Two halves, one file, on purpose: the ORM entities and their API schemas must
never drift apart, so they live side by side and share the same enums.

ORM tables (mirrors section 11 of ``careos-workflow-architecture.md``):
    * ``consultation_sessions`` - one row per consultation, owns ``document_id``
    * ``transcripts``           - one row per session, versioned doctor-reviewed text
    * ``reports``               - two rows per session (report_no 1 / 2)
    * ``rag_ingestions``        - outbox log for ``POST /rag/ingest``

API schemas (Pydantic v2):
    * session / transcript lifecycle
    * Report 2 payload - ``SessionReportData`` (integration contract, section 8.4)
    * RAG envelope     - ``RagIngestPayload`` (section 9.1)

Locked invariants encoded here:
    * ``SessionStatus`` has exactly five members, in pipeline order.
    * ``document_id`` is assigned once and is immutable thereafter.
    * ``treatment_plan`` is always newline separated, one item per line.
    * Agent 1 produces exactly TWO reports (``report_no`` 1 and 2). There is no
      Report 3: it was removed from the contract and must not reappear.
    * ``ocr_output`` never appears in the RAG payload - not even as ``null``.
      Sending it together with ``session_report_data`` is answered with
      ``400 invalid_request``, so the key is absent by construction.
    * ``user_selected_type`` is always ``"session_report"``.
"""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from enum import Enum, IntEnum
from typing import Annotated, Any, Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    field_validator,
)
from sqlalchemy import (
    JSON,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Integer,
    SmallInteger,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
)
from sqlalchemy import (
    Enum as SAEnum,
)
from sqlalchemy.engine import Dialect
from sqlalchemy.orm import (
    DeclarativeBase,
    Mapped,
    mapped_column,
    relationship,
    validates,
)


# --------------------------------------------------------------------------- #
# Time helper
# --------------------------------------------------------------------------- #
def utcnow() -> datetime:
    """Timezone-aware UTC "now" (``datetime.utcnow`` is deprecated in 3.12+)."""
    return datetime.now(UTC)


class UTCDateTime(TypeDecorator[datetime]):
    """``DateTime`` column that always round-trips as timezone-aware UTC.

    SQLite (and a few other backends) silently drop ``tzinfo`` on storage, so a
    value written as ``2026-12-04T09:00:00+00:00`` is read back naive. That
    breaks naive/aware comparisons in ``state_guard`` and serialises API
    timestamps without the ``Z`` suffix. Normalising in both directions keeps
    the whole app on one convention: every timestamp is aware UTC.
    """

    impl = DateTime
    cache_ok = True

    def process_bind_param(
        self, value: datetime | None, dialect: Dialect
    ) -> datetime | None:
        if value is None:
            return None
        if not isinstance(value, datetime):
            raise TypeError(f"expected datetime, got {type(value).__name__}")
        if value.tzinfo is None:
            # Treat naive input as already-UTC rather than as local time.
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)

    def process_result_value(
        self, value: datetime | None, dialect: Dialect
    ) -> datetime | None:
        if value is None:
            return None
        if value.tzinfo is None:
            return value.replace(tzinfo=UTC)
        return value.astimezone(UTC)



# --------------------------------------------------------------------------- #
# Enums
# --------------------------------------------------------------------------- #
class SessionStatus(str, Enum):
    """The only five states a consultation session can be in."""

    RECORDING = "RECORDING"
    DRAFT_READY = "DRAFT_READY"
    TRANSCRIPT_APPROVED = "TRANSCRIPT_APPROVED"
    REPORTS_GENERATED = "REPORTS_GENERATED"
    REPORTS_APPROVED = "REPORTS_APPROVED"


SESSION_STATUS_ORDER: tuple[SessionStatus, ...] = (
    SessionStatus.RECORDING,
    SessionStatus.DRAFT_READY,
    SessionStatus.TRANSCRIPT_APPROVED,
    SessionStatus.REPORTS_GENERATED,
    SessionStatus.REPORTS_APPROVED,
)


class ReportStatus(str, Enum):
    """Draft lifecycle of a single generated report."""

    DRAFT = "DRAFT"
    APPROVED = "APPROVED"
    REGENERATED = "REGENERATED"


class ReportNo(IntEnum):
    """The two reports Agent 1 produces, keyed by their contract number.

    Report 3 (the clinical SOAP note) was removed from the contract. It is not
    merely unused - it must not exist, so there is no member for it here.
    """

    PATIENT_FRIENDLY = 1
    SESSION_REPORT_DATA = 2


_REPORT_SLUGS: dict[int, str] = {
    ReportNo.PATIENT_FRIENDLY: "patient_summary",
    ReportNo.SESSION_REPORT_DATA: "session_report",
}


def report_slug(report_no: int) -> str:
    """Human/API friendly name for a report number."""
    return _REPORT_SLUGS[ReportNo(report_no)]


class RagIngestionStatus(str, Enum):
    """Delivery state of the Report 2 outbox row."""

    PENDING = "PENDING"
    SENT = "SENT"
    FAILED = "FAILED"


def _str_enum(enum_cls: type[Enum], name: str) -> SAEnum:
    """Store enums as readable VARCHAR values (portable across SQLite/Postgres)."""
    return SAEnum(
        enum_cls,
        name=name,
        native_enum=False,
        length=32,
        values_callable=lambda members: [member.value for member in members],
        validate_strings=True,
    )


# --------------------------------------------------------------------------- #
# ORM base
# --------------------------------------------------------------------------- #
class Base(DeclarativeBase):
    """Declarative base for every CareOS table."""


class TimestampMixin:
    """``created_at`` / ``updated_at`` maintained in UTC."""

    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), default=utcnow, nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(), default=utcnow, onupdate=utcnow, nullable=False
    )


def build_document_id(consultation_date: date, sequence: int, *, prefix: str = "session") -> str:
    """Build the immutable per-session RAG document id.

    Format is fixed by the RAG contract: ``session_YYYYMMDD_NN``.
    """
    if sequence < 1:
        raise ValueError("sequence must be >= 1")
    return f"{prefix}_{consultation_date:%Y%m%d}_{sequence:02d}"


# --------------------------------------------------------------------------- #
# ORM entities
# --------------------------------------------------------------------------- #
class ConsultationSession(TimestampMixin, Base):
    """A single consultation, from consent to approved reports."""

    __tablename__ = "consultation_sessions"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    patient_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    doctor_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    appointment_id: Mapped[str | None] = mapped_column(String(64), nullable=True)

    # Immutable for the lifetime of the session - reused across edits and RAG ingest.
    document_id: Mapped[str] = mapped_column(
        String(64), nullable=False, unique=True, index=True
    )

    status: Mapped[SessionStatus] = mapped_column(
        _str_enum(SessionStatus, "session_status"),
        nullable=False,
        default=SessionStatus.RECORDING,
        index=True,
    )

    # Consent is stored as JSON so the wording/version is preserved verbatim.
    consent_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    consent_version: Mapped[str | None] = mapped_column(String(16), nullable=True)
    consent_given_at: Mapped[datetime | None] = mapped_column(
        UTCDateTime(), nullable=True
    )

    language_hint: Mapped[str | None] = mapped_column(String(32), nullable=True)
    stt_provider: Mapped[str] = mapped_column(String(16), nullable=False, default="local")

    # Audio is stored separately from the text and never sent to an LLM.
    audio_object_key: Mapped[str | None] = mapped_column(String(512), nullable=True)
    duration_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)

    consultation_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    reports_approved_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    reports_approved_at: Mapped[datetime | None] = mapped_column(
        UTCDateTime(), nullable=True
    )

    transcript: Mapped[Transcript | None] = relationship(
        back_populates="session", uselist=False, cascade="all, delete-orphan"
    )
    reports: Mapped[list[Report]] = relationship(
        back_populates="session", cascade="all, delete-orphan", order_by="Report.report_no"
    )
    rag_ingestions: Mapped[list[RagIngestion]] = relationship(
        back_populates="session", cascade="all, delete-orphan"
    )

    __table_args__ = (
        CheckConstraint("length(document_id) > 0", name="ck_session_document_id_not_empty"),
    )

    def __init__(self, **kwargs: Any) -> None:
        """Apply Python-side defaults immediately.

        Column ``default=`` only fires at INSERT, which would leave ``status``
        as ``None`` on a freshly built object - and the state guards run before
        the first flush. Setting them here keeps the in-memory object valid.
        """
        kwargs.setdefault("status", SessionStatus.RECORDING)
        kwargs.setdefault("consent_json", {})
        kwargs.setdefault("stt_provider", "local")
        super().__init__(**kwargs)

    @validates("document_id")
    def _document_id_is_immutable(self, _key: str, value: str) -> str:
        """``document_id`` may be set once and never changed afterwards."""
        existing = getattr(self, "document_id", None)
        if existing is not None and value != existing:
            raise ValueError(
                "document_id is immutable for the lifetime of a session "
                f"({existing!r} -> {value!r})"
            )
        return value

    @property
    def is_terminal(self) -> bool:
        return self.status is SessionStatus.REPORTS_APPROVED

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<ConsultationSession {self.document_id} status={self.status.value}>"


class Transcript(TimestampMixin, Base):
    """The single, versioned transcript belonging to a session."""

    __tablename__ = "transcripts"

    session_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("consultation_sessions.id", ondelete="CASCADE"),
        primary_key=True,
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    segments: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    edited_text: Mapped[str | None] = mapped_column(Text, nullable=True)

    approved_by: Mapped[str | None] = mapped_column(String(64), nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(
        UTCDateTime(), nullable=True
    )

    stt_model: Mapped[str | None] = mapped_column(String(64), nullable=True)
    stt_latency_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)

    session: Mapped[ConsultationSession] = relationship(back_populates="transcript")

    __table_args__ = (
        CheckConstraint("version >= 1", name="ck_transcript_version_positive"),
    )

    def __init__(self, **kwargs: Any) -> None:
        kwargs.setdefault("version", 1)
        kwargs.setdefault("segments", [])
        super().__init__(**kwargs)

    @property
    def text(self) -> str:
        """The text that would be sent to Agent 1 (edited wins over raw segments)."""
        if self.edited_text:
            return self.edited_text
        return "\n".join(
            str(segment.get("text", "")).strip()
            for segment in self.segments
            if str(segment.get("text", "")).strip()
        )

    @property
    def is_approved(self) -> bool:
        return self.approved_at is not None and bool(self.approved_by)


class Report(TimestampMixin, Base):
    """One of the two reports generated for a session."""

    __tablename__ = "reports"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    session_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("consultation_sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    report_no: Mapped[int] = mapped_column(SmallInteger, nullable=False)

    # Report 2 lives in `content` (structured JSON); Report 1 in `content_md`.
    content: Mapped[dict[str, Any] | None] = mapped_column(JSON, nullable=True)
    content_md: Mapped[str | None] = mapped_column(Text, nullable=True)

    status: Mapped[ReportStatus] = mapped_column(
        _str_enum(ReportStatus, "report_status"),
        nullable=False,
        default=ReportStatus.DRAFT,
    )
    latency_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    approved_at: Mapped[datetime | None] = mapped_column(
        UTCDateTime(), nullable=True
    )

    session: Mapped[ConsultationSession] = relationship(back_populates="reports")

    __table_args__ = (
        UniqueConstraint("session_id", "report_no", name="uq_report_session_no"),
        CheckConstraint("report_no IN (1, 2)", name="ck_report_no_range"),
    )

    def __init__(self, **kwargs: Any) -> None:
        kwargs.setdefault("status", ReportStatus.DRAFT)
        super().__init__(**kwargs)

    @property
    def is_session_report_data(self) -> bool:
        """True only for Report 2 - the sole report allowed into the RAG."""
        return self.report_no == ReportNo.SESSION_REPORT_DATA

    def __repr__(self) -> str:  # pragma: no cover - debugging aid
        return f"<Report session={self.session_id} no={self.report_no} status={self.status.value}>"


class RagIngestion(TimestampMixin, Base):
    """Outbox row: one delivery attempt log per RAG ingestion of Report 2."""

    __tablename__ = "rag_ingestions"

    id: Mapped[str] = mapped_column(
        String(36), primary_key=True, default=lambda: str(uuid.uuid4())
    )
    session_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("consultation_sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    document_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    payload: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    status: Mapped[RagIngestionStatus] = mapped_column(
        _str_enum(RagIngestionStatus, "rag_ingestion_status"),
        nullable=False,
        default=RagIngestionStatus.PENDING,
    )
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    response_status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    sent_at: Mapped[datetime | None] = mapped_column(UTCDateTime(), nullable=True)

    session: Mapped[ConsultationSession] = relationship(back_populates="rag_ingestions")

    def __init__(self, **kwargs: Any) -> None:
        kwargs.setdefault("status", RagIngestionStatus.PENDING)
        kwargs.setdefault("attempts", 0)
        kwargs.setdefault("payload", {})
        super().__init__(**kwargs)


# --------------------------------------------------------------------------- #
# Pydantic helpers
# --------------------------------------------------------------------------- #
NonEmptyStr = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]

_ISO_DATE_FORMAT = "%Y-%m-%d"


def _validate_iso_date(value: str, *, field_name: str) -> str:
    try:
        datetime.strptime(value, _ISO_DATE_FORMAT)
    except ValueError as exc:
        raise ValueError(f"{field_name} must be in YYYY-MM-DD format, got {value!r}") from exc
    return value


def coerce_iso_date(value: date | datetime | str | None) -> str | None:
    """Normalise any date-ish value to ``YYYY-MM-DD``; ``None`` when unusable.

    ``datetime`` is checked before ``date`` because it is a subclass of it.
    """
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    text = str(value).strip()
    return text or None


# --------------------------------------------------------------------------- #
# Session schemas
# --------------------------------------------------------------------------- #
class ConsentPayload(BaseModel):
    """What the doctor/frontend sends to prove consent was captured."""

    model_config = ConfigDict(extra="allow")

    recording: bool = False
    ai_processing: bool = False
    consent_version: str = "v1.2"

    @property
    def granted(self) -> bool:
        """Both consents are mandatory; one is not enough."""
        return self.recording and self.ai_processing


class SessionCreate(BaseModel):
    """``POST /sessions`` request body."""

    model_config = ConfigDict(extra="forbid")

    patient_id: NonEmptyStr
    doctor_id: NonEmptyStr
    appointment_id: str | None = None
    consent: ConsentPayload
    language_hint: str | None = "ar-EG+en"


class SessionRead(BaseModel):
    """``GET /sessions/{id}`` response body."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    document_id: str
    patient_id: str
    doctor_id: str
    appointment_id: str | None = None
    status: SessionStatus
    consent_version: str | None = None
    consent_given_at: datetime | None = None
    language_hint: str | None = None
    stt_provider: str = "local"
    duration_ms: int | None = None
    consultation_date: date | None = None
    reports_approved_by: str | None = None
    reports_approved_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


# --------------------------------------------------------------------------- #
# Transcript schemas
# --------------------------------------------------------------------------- #
class TranscriptSegment(BaseModel):
    """One timestamped chunk of speech (used for audio/transcript sync)."""

    model_config = ConfigDict(extra="allow")

    start: float = Field(ge=0.0)
    end: float = Field(ge=0.0)
    text: str
    speaker: str | None = None

    @field_validator("text", mode="before")
    @classmethod
    def _clean_text(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class TranscriptPatch(BaseModel):
    """``PATCH /sessions/{id}/transcript`` - the doctor's corrections."""

    model_config = ConfigDict(extra="forbid")

    edited_text: str
    expected_version: int | None = Field(default=None, ge=1)


class TranscriptApproveRequest(BaseModel):
    """``POST /sessions/{id}/transcript/approve``."""

    model_config = ConfigDict(extra="forbid")

    doctor_id: NonEmptyStr
    signature: str | None = None


class TranscriptRead(BaseModel):
    """``GET /sessions/{id}/transcript`` response body."""

    model_config = ConfigDict(from_attributes=True)

    session_id: str
    version: int
    segments: list[TranscriptSegment] = Field(default_factory=list)
    edited_text: str | None = None
    approved_by: str | None = None
    approved_at: datetime | None = None
    stt_model: str | None = None
    stt_latency_ms: int | None = None
    created_at: datetime
    updated_at: datetime


# --------------------------------------------------------------------------- #
# Report 2 - the integration contract (section 8.4)
# --------------------------------------------------------------------------- #
CORE_REPORT2_FIELDS: tuple[str, ...] = (
    "chief_complaint",
    "history_of_present_illness",
    "assessment_and_diagnosis",
    "treatment_plan",
)


class SessionReportData(BaseModel):
    """Report 2: the structured patient profile sent to Agent 2 / RAG.

    Rules enforced here (not left to the prompt):
        * blank strings collapse to ``null`` - the contract forbids "N/A";
        * ``treatment_plan`` is normalised to one item per line (``\\n``);
        * dates are ``YYYY-MM-DD``;
        * unknown-but-stated facts (e.g. ``allergies``) are allowed.
    """

    model_config = ConfigDict(extra="allow")

    chief_complaint: str | None = None
    history_of_present_illness: str | None = None
    assessment_and_diagnosis: str | None = None
    treatment_plan: str | None = None
    full_report_text: str | None = None
    allergies: str | None = None
    consultation_date: str | None = None
    approved_at: str | None = None

    @field_validator(
        "chief_complaint",
        "history_of_present_illness",
        "assessment_and_diagnosis",
        "full_report_text",
        "allergies",
        mode="before",
    )
    @classmethod
    def _blank_to_none(cls, value: object) -> object:
        if value is None:
            return None
        if isinstance(value, str):
            cleaned = value.strip()
            return cleaned or None
        return value

    @field_validator("treatment_plan", mode="before")
    @classmethod
    def _normalise_treatment_plan(cls, value: object) -> object:
        """Accept a list or a string; always store newline-separated items."""
        if value is None:
            return None
        if isinstance(value, (list, tuple)):
            items = [str(item).strip() for item in value]
        elif isinstance(value, str):
            normalised = value.replace("\r\n", "\n").replace("\r", "\n")
            items = [line.strip() for line in normalised.split("\n")]
        else:
            # ValueError (not TypeError) is what Pydantic turns into a 422 field error.
            raise ValueError(  # noqa: TRY004
                "treatment_plan must be a string or a list of strings"
            )
        items = [item for item in items if item]
        return "\n".join(items) or None

    @field_validator("consultation_date")
    @classmethod
    def _check_consultation_date(cls, value: str | None) -> str | None:
        return None if value is None else _validate_iso_date(value, field_name="consultation_date")

    @field_validator("approved_at")
    @classmethod
    def _check_approved_at(cls, value: str | None) -> str | None:
        if value is None:
            return None
        try:
            # Python 3.11+ parses a trailing "Z" natively.
            datetime.fromisoformat(value)
        except ValueError as exc:
            raise ValueError(
                f"approved_at must be ISO-8601, got {value!r}"
            ) from exc
        return value

    @property
    def treatment_plan_items(self) -> list[str]:
        """``treatment_plan`` split into the one-child-per-line items the RAG builds."""
        return [line for line in (self.treatment_plan or "").split("\n") if line.strip()]

    def has_core_content(self) -> bool:
        """Contract rule: at least one core field must be non-empty."""
        return any((getattr(self, name) or "").strip() for name in CORE_REPORT2_FIELDS)

    def text_size(self) -> int:
        """Character count used by the ``413 text_too_large`` pre-flight check."""
        return sum(
            len(str(value))
            for value in self.model_dump().values()
            if isinstance(value, str)
        )


class RagIngestPayload(BaseModel):
    """The exact envelope of ``POST /rag/ingest`` (section 9.1).

    ``extra="forbid"`` on purpose: the RAG rejects unknown top-level keys, so we
    fail here rather than shipping a 400 to Agent 2.

    ``ocr_output`` is deliberately ABSENT. The RAG answers ``400 invalid_request``
    when a request carries ``ocr_output`` together with ``session_report_data`` -
    and that includes ``"ocr_output": null``. Because the field does not exist on
    this model, it cannot be emitted by accident; ``extra="forbid"`` also means a
    caller who tries to add it back gets a validation error instead of a 400.
    """

    model_config = ConfigDict(extra="forbid")

    patient_id: NonEmptyStr
    document_id: NonEmptyStr
    uploaded_at: datetime
    user_selected_type: Literal["session_report"] = "session_report"
    user_selected_date: str
    session_report_data: SessionReportData

    @field_validator("user_selected_date")
    @classmethod
    def _check_user_selected_date(cls, value: str) -> str:
        return _validate_iso_date(value, field_name="user_selected_date")

    @field_validator("document_id")
    @classmethod
    def _document_id_has_no_spaces(cls, value: str) -> str:
        if any(char.isspace() for char in value):
            raise ValueError("document_id must not contain whitespace")
        return value

    @classmethod
    def from_report2(
        cls,
        *,
        patient_id: str,
        document_id: str,
        session_report_data: SessionReportData,
        user_selected_date: date | datetime | str | None = None,
        uploaded_at: datetime | None = None,
    ) -> RagIngestPayload:
        """Build the payload from Report 2, with the fixed contract constants.

        ``user_selected_date`` is resolved in this order, so callers never have
        to repeat the consultation date:

        1. the value passed in (a ``date``, ``datetime`` or ``YYYY-MM-DD`` str);
        2. ``session_report_data.consultation_date``;
        3. today's UTC date.
        """
        resolved_date = (
            coerce_iso_date(user_selected_date)
            or coerce_iso_date(session_report_data.consultation_date)
            or utcnow().date().isoformat()
        )
        return cls(
            patient_id=patient_id,
            document_id=document_id,
            uploaded_at=uploaded_at or utcnow(),
            user_selected_type="session_report",
            user_selected_date=resolved_date,
            session_report_data=session_report_data,
        )


# --------------------------------------------------------------------------- #
# Report read schemas
# --------------------------------------------------------------------------- #
class ReportRead(BaseModel):
    """A single report as returned to the doctor's review screen."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    session_id: str
    report_no: int
    content: dict[str, Any] | None = None
    content_md: str | None = None
    status: ReportStatus
    latency_ms: int | None = None
    approved_at: datetime | None = None
    created_at: datetime
    updated_at: datetime

    @property
    def slug(self) -> str:
        return report_slug(self.report_no)


class ReportBundle(BaseModel):
    """Both reports for a session."""

    session_id: str
    document_id: str
    status: SessionStatus
    reports: list[ReportRead] = Field(default_factory=list)

    def by_no(self, report_no: int) -> ReportRead | None:
        for report in self.reports:
            if report.report_no == report_no:
                return report
        return None

    @property
    def session_report_data(self) -> dict[str, Any] | None:
        """Report 2's structured content, ready for the RAG payload."""
        report = self.by_no(ReportNo.SESSION_REPORT_DATA)
        return report.content if report else None


# --------------------------------------------------------------------------- #
# Error envelope (shared by every 4xx raised by state_guard)
# --------------------------------------------------------------------------- #
class ErrorDetail(BaseModel):
    """Shape of ``HTTPException.detail`` for CareOS guard failures."""

    code: str
    message: str
    current_status: SessionStatus | None = None
    target_status: SessionStatus | None = None


__all__ = [
    "CORE_REPORT2_FIELDS",
    "SESSION_STATUS_ORDER",
    "Base",
    "ConsentPayload",
    "ConsultationSession",
    "ErrorDetail",
    "RagIngestPayload",
    "RagIngestion",
    "RagIngestionStatus",
    "Report",
    "ReportBundle",
    "ReportNo",
    "ReportRead",
    "ReportStatus",
    "SessionCreate",
    "SessionRead",
    "SessionReportData",
    "SessionStatus",
    "Transcript",
    "TranscriptApproveRequest",
    "TranscriptPatch",
    "TranscriptRead",
    "TranscriptSegment",
    "UTCDateTime",
    "build_document_id",
    "coerce_iso_date",
    "report_slug",
    "utcnow",
]
