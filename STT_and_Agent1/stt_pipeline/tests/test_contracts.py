"""Contract tests for the CareOS Agent 1 slice.

Grouped by contract rather than by module, because each group pins a promise the
team depends on:

1. the five-state machine and its 409s
2. consent before anything else (403)
3. no reports from an empty transcript (422)
4. Report 2 as the RAG expects it (422 / 413 / fixed constants)
5. Report 2 as the *only* thing that reaches the RAG, with a durable outbox
"""

from __future__ import annotations

import json
from datetime import date

import pytest
from pydantic import ValidationError
from sqlalchemy import select

from app.agent1 import (
    Report2ContractError,
    Report2EmptyError,
    Report2TooLargeError,
    build_rag_payload,
    validate_session_report_data,
)
from app.agent1.generator import ReportContext, generate_reports
from app.models import (
    CORE_REPORT2_FIELDS,
    RagIngestion,
    RagIngestionStatus,
    RagIngestPayload,
    ReportNo,
    SessionReportData,
    SessionStatus,
)
from app.rag_client import ingest_report2
from app.state_guard import (
    ALLOWED_TRANSITIONS,
    SESSION_STATUS_ORDER,
    EmptyTranscriptError,
    InvalidStateTransitionError,
    ReportGenerationBlockedError,
    approve_reports,
    approve_transcript,
    assert_transition,
    guard_report_generation,
    require_consent,
    require_non_empty_transcript,
    transition,
)

AUDIO = {"file": ("chunk.wav", b"RIFF" + b"\x00" * 512, "audio/wav")}
DOCTOR = {"doctor_id": "doctor_014"}

CONSENT = {"recording": True, "ai_processing": True, "consent_version": "v1.2"}


# --------------------------------------------------------------------------- #
# Helpers
# --------------------------------------------------------------------------- #
def create_session(client, prefix: str, **overrides) -> dict:
    payload = {"patient_id": "patient_0001", "doctor_id": "doctor_014", "consent": CONSENT}
    payload.update(overrides)
    response = client.post(f"{prefix}/sessions", json=payload)
    assert response.status_code == 201, response.text
    return response.json()


def transcribe(client, prefix: str, session_id: str) -> dict:
    response = client.post(f"{prefix}/sessions/{session_id}/transcribe", files=AUDIO)
    assert response.status_code == 200, response.text
    return response.json()


def approve_transcript_via_api(client, prefix: str, session_id: str) -> dict:
    response = client.post(f"{prefix}/sessions/{session_id}/transcript/approve", json=DOCTOR)
    assert response.status_code == 200, response.text
    return response.json()


def generate(client, prefix: str, session_id: str):
    return client.post(f"{prefix}/sessions/{session_id}/reports/generate")


def approve_reports_via_api(client, prefix: str, session_id: str):
    return client.post(f"{prefix}/sessions/{session_id}/reports/approve", json=DOCTOR)


def error_code(response) -> str:
    detail = response.json().get("detail")
    return detail.get("code", "") if isinstance(detail, dict) else ""


def outbox_rows(session_factory, session_id: str) -> list[RagIngestion]:
    with session_factory() as db:
        return list(
            db.scalars(
                select(RagIngestion)
                .where(RagIngestion.session_id == session_id)
                .order_by(RagIngestion.created_at)
            )
        )


# --------------------------------------------------------------------------- #
# 1. State machine
# --------------------------------------------------------------------------- #
class TestStateMachine:
    def test_pipeline_order_is_fixed(self) -> None:
        assert SESSION_STATUS_ORDER == (
            SessionStatus.RECORDING,
            SessionStatus.DRAFT_READY,
            SessionStatus.TRANSCRIPT_APPROVED,
            SessionStatus.REPORTS_GENERATED,
            SessionStatus.REPORTS_APPROVED,
        )

    @pytest.mark.parametrize(
        ("current", "target"),
        [
            (SessionStatus.RECORDING, SessionStatus.DRAFT_READY),
            (SessionStatus.DRAFT_READY, SessionStatus.TRANSCRIPT_APPROVED),
            (SessionStatus.TRANSCRIPT_APPROVED, SessionStatus.REPORTS_GENERATED),
            (SessionStatus.REPORTS_GENERATED, SessionStatus.REPORTS_APPROVED),
        ],
    )
    def test_forward_transitions_are_legal(self, current, target) -> None:
        assert_transition(current, target)  # must not raise

    @pytest.mark.parametrize(
        ("current", "target"),
        [
            (SessionStatus.DRAFT_READY, SessionStatus.DRAFT_READY),
            (SessionStatus.REPORTS_GENERATED, SessionStatus.REPORTS_GENERATED),
        ],
    )
    def test_documented_self_loops_are_legal(self, current, target) -> None:
        assert_transition(current, target)

    @pytest.mark.parametrize("current", list(SessionStatus))
    def test_every_illegal_transition_is_409(self, current: SessionStatus) -> None:
        for target in SessionStatus:
            if target in ALLOWED_TRANSITIONS[current]:
                continue
            with pytest.raises(InvalidStateTransitionError) as excinfo:
                assert_transition(current, target)
            assert excinfo.value.status_code == 409
            assert excinfo.value.detail["code"] == "INVALID_STATE_TRANSITION"

    def test_recording_cannot_skip_ahead(self) -> None:
        for target in (
            SessionStatus.TRANSCRIPT_APPROVED,
            SessionStatus.REPORTS_GENERATED,
            SessionStatus.REPORTS_APPROVED,
        ):
            with pytest.raises(InvalidStateTransitionError):
                assert_transition(SessionStatus.RECORDING, target)

    def test_approved_is_terminal(self) -> None:
        assert ALLOWED_TRANSITIONS[SessionStatus.REPORTS_APPROVED] == frozenset()
        with pytest.raises(InvalidStateTransitionError):
            assert_transition(SessionStatus.REPORTS_APPROVED, SessionStatus.REPORTS_GENERATED)

    def test_transition_updates_status_and_timestamp(self, make_session) -> None:
        session = make_session(status=SessionStatus.RECORDING)
        before = session.updated_at
        transition(session, SessionStatus.DRAFT_READY)
        assert session.status is SessionStatus.DRAFT_READY
        assert session.updated_at >= before

    def test_generate_at_recording_is_409(self, client, settings, make_session) -> None:
        session = make_session(status=SessionStatus.RECORDING)
        response = generate(client, settings.api_prefix, session.id)
        assert response.status_code == 409
        assert error_code(response) == "TRANSCRIPT_NOT_APPROVED"

    def test_generate_at_draft_ready_is_409(self, client, settings, make_session) -> None:
        session = make_session(status=SessionStatus.DRAFT_READY, transcript_text="some text")
        response = generate(client, settings.api_prefix, session.id)
        assert response.status_code == 409
        assert error_code(response) == "TRANSCRIPT_NOT_APPROVED"

    def test_approve_reports_before_generation_is_409(self, client, settings, make_session) -> None:
        session = make_session(
            status=SessionStatus.TRANSCRIPT_APPROVED, transcript_text="some text"
        )
        response = approve_reports_via_api(client, settings.api_prefix, session.id)
        assert response.status_code == 409
        assert error_code(response) == "REPORTS_NOT_GENERATED"

    def test_approve_transcript_from_recording_is_409(
        self, client, settings, make_session
    ) -> None:
        session = make_session(status=SessionStatus.RECORDING)
        response = client.post(
            f"{settings.api_prefix}/sessions/{session.id}/transcript/approve", json=DOCTOR
        )
        assert response.status_code == 409
        assert error_code(response) == "INVALID_STATE_TRANSITION"

    def test_approve_reports_marks_terminal(self, make_session) -> None:
        session = make_session(
            status=SessionStatus.REPORTS_GENERATED, transcript_text="some text"
        )
        approve_reports(session, doctor_id="doctor_014")
        assert session.status is SessionStatus.REPORTS_APPROVED
        assert session.reports_approved_at is not None
        assert session.is_terminal


# --------------------------------------------------------------------------- #
# 2. Consent
# --------------------------------------------------------------------------- #
class TestConsent:
    def test_missing_consent_is_403(self, client, settings) -> None:
        response = client.post(
            f"{settings.api_prefix}/sessions",
            json={"patient_id": "p", "doctor_id": "d"},
        )
        # The body is missing a required field -> schema 422, which is also a
        # valid rejection: nothing is created without a consent object.
        assert response.status_code in (403, 422)

    def test_consent_object_without_flags_is_403(self, client, settings) -> None:
        response = client.post(
            f"{settings.api_prefix}/sessions",
            json={"patient_id": "p", "doctor_id": "d", "consent": {}},
        )
        assert response.status_code == 403
        assert error_code(response) == "CONSENT_REQUIRED"

    @pytest.mark.parametrize(
        "consent",
        [
            {"recording": True, "ai_processing": False},
            {"recording": False, "ai_processing": True},
            {"recording": False, "ai_processing": False},
        ],
    )
    def test_partial_consent_is_403(self, client, settings, consent) -> None:
        response = client.post(
            f"{settings.api_prefix}/sessions",
            json={"patient_id": "p", "doctor_id": "d", "consent": consent},
        )
        assert response.status_code == 403
        assert error_code(response) == "CONSENT_REQUIRED"

    def test_consent_is_persisted_with_version_and_timestamp(
        self, client, settings, session_factory
    ) -> None:
        from app.models import ConsultationSession

        created = create_session(client, settings.api_prefix)
        with session_factory() as db:
            row = db.get(ConsultationSession, created["id"])
            assert row is not None
            assert row.consent_json["recording"] is True
            assert row.consent_json["ai_processing"] is True
            assert row.consent_version == "v1.2"
            assert row.consent_given_at is not None

    def test_require_consent_returns_a_plain_dict(self) -> None:
        stored = require_consent({"recording": True, "ai_processing": True})
        assert stored == {"recording": True, "ai_processing": True}

    def test_document_id_is_immutable(self, client, settings, session_factory) -> None:
        from app.models import ConsultationSession

        created = create_session(client, settings.api_prefix)
        with session_factory() as db:
            row = db.get(ConsultationSession, created["id"])
            assert row is not None
            with pytest.raises(ValueError, match="immutable"):
                row.document_id = "session_20991231_99"


# --------------------------------------------------------------------------- #
# 3. Empty transcript
# --------------------------------------------------------------------------- #
class TestTranscriptGuards:
    def test_whitespace_only_transcript_is_422(self) -> None:
        with pytest.raises(EmptyTranscriptError) as excinfo:
            require_non_empty_transcript("   \n\t  ")
        assert excinfo.value.status_code == 422
        assert excinfo.value.detail["code"] == "EMPTY_TRANSCRIPT"

    def test_none_transcript_is_422(self) -> None:
        with pytest.raises(EmptyTranscriptError):
            require_non_empty_transcript(None)

    def test_text_is_returned_stripped(self) -> None:
        assert require_non_empty_transcript("  chest pain  ") == "chest pain"

    def test_state_is_checked_before_content(self, make_session) -> None:
        """A blank transcript at the wrong status is a 409, not a 422."""
        session = make_session(status=SessionStatus.RECORDING)
        with pytest.raises(ReportGenerationBlockedError) as excinfo:
            guard_report_generation(session, "   ")
        assert excinfo.value.status_code == 409

    def test_generate_with_blank_approved_transcript_is_422(
        self, client, settings, make_session
    ) -> None:
        session = make_session(
            status=SessionStatus.TRANSCRIPT_APPROVED, transcript_text="   "
        )
        response = generate(client, settings.api_prefix, session.id)
        assert response.status_code == 422
        assert error_code(response) == "EMPTY_TRANSCRIPT"

    def test_approving_a_blank_transcript_is_422(self, make_session) -> None:
        session = make_session(status=SessionStatus.DRAFT_READY, transcript_text="   ")
        from app.models import Transcript

        transcript = Transcript(session_id=session.id, edited_text="   ")
        with pytest.raises(EmptyTranscriptError):
            approve_transcript(session, transcript, doctor_id="doctor_014")

    def test_empty_audio_upload_is_422(self, client, settings, make_session) -> None:
        session = make_session(status=SessionStatus.RECORDING)
        response = client.post(
            f"{settings.api_prefix}/sessions/{session.id}/transcribe",
            files={"file": ("empty.wav", b"", "audio/wav")},
        )
        assert response.status_code == 422
        assert error_code(response) == "EMPTY_AUDIO"


# --------------------------------------------------------------------------- #
# 4. Report 2 contract
# --------------------------------------------------------------------------- #
class TestReport2Contract:
    def test_treatment_plan_list_becomes_newline_joined(self) -> None:
        data = validate_session_report_data(
            {
                "chief_complaint": "Headache",
                "treatment_plan": ["Start Amlodipine 5 mg", " Order CBC ", ""],
            }
        )
        assert data.treatment_plan == "Start Amlodipine 5 mg\nOrder CBC"
        assert data.treatment_plan_items == ["Start Amlodipine 5 mg", "Order CBC"]

    def test_treatment_plan_crlf_string_is_normalised(self) -> None:
        data = validate_session_report_data(
            {"chief_complaint": "x", "treatment_plan": "A 5 mg\r\nB 10 mg\r\n"}
        )
        assert data.treatment_plan == "A 5 mg\nB 10 mg"
        assert "\r" not in (data.treatment_plan or "")

    def test_blank_fields_become_null(self) -> None:
        data = validate_session_report_data(
            {"chief_complaint": "Headache", "allergies": "   ", "full_report_text": ""}
        )
        assert data.allergies is None
        assert data.full_report_text is None

    @pytest.mark.parametrize("bad_date", ["04/12/2026", "2026-13-01", "yesterday", "2026/12/04"])
    def test_non_iso_dates_are_rejected(self, bad_date: str) -> None:
        with pytest.raises(Report2ContractError) as excinfo:
            validate_session_report_data(
                {"chief_complaint": "x", "consultation_date": bad_date}
            )
        assert excinfo.value.status_code == 422
        assert excinfo.value.detail["code"] == "INVALID_REPORT2"

    def test_non_iso_approved_at_is_rejected(self) -> None:
        with pytest.raises(Report2ContractError):
            validate_session_report_data(
                {"chief_complaint": "x", "approved_at": "4 Dec 2026"}
            )

    def test_empty_core_content_is_422(self) -> None:
        with pytest.raises(Report2EmptyError) as excinfo:
            validate_session_report_data({name: None for name in CORE_REPORT2_FIELDS})
        assert excinfo.value.status_code == 422
        assert excinfo.value.detail["code"] == "EMPTY_TEXT"

    def test_one_core_field_is_enough(self) -> None:
        data = validate_session_report_data({"assessment_and_diagnosis": "Hypertension"})
        assert data.has_core_content()

    def test_oversized_report2_is_413(self, settings) -> None:
        tiny = settings.model_copy(update={"rag_max_text_chars": 50})
        with pytest.raises(Report2TooLargeError) as excinfo:
            validate_session_report_data(
                {"chief_complaint": "a" * 200}, settings=tiny
            )
        assert excinfo.value.status_code == 413
        assert excinfo.value.detail["code"] == "TEXT_TOO_LARGE"

    def test_oversized_report2_is_413_over_http(self, client_factory, settings) -> None:
        tiny = settings.model_copy(update={"rag_max_text_chars": 10})
        tiny_client = client_factory(tiny)
        prefix = tiny.api_prefix

        created = create_session(tiny_client, prefix)
        session_id = created["id"]
        transcribe(tiny_client, prefix, session_id)
        approve_transcript_via_api(tiny_client, prefix, session_id)

        response = generate(tiny_client, prefix, session_id)
        assert response.status_code == 413
        assert error_code(response) == "TEXT_TOO_LARGE"

    def test_payload_pins_contract_constants(self, make_session) -> None:
        session = make_session(
            status=SessionStatus.TRANSCRIPT_APPROVED, transcript_text="x"
        )
        report2 = SessionReportData(
            chief_complaint="Headache",
            treatment_plan=["Start Amlodipine 5 mg", "Order CBC"],
        )
        payload = build_rag_payload(session, report2)

        assert payload.user_selected_type == "session_report"
        assert "ocr_output" not in payload.model_dump()
        assert payload.document_id == session.document_id
        assert payload.user_selected_date == "2026-12-04"

    def test_payload_dates_are_iso(self, make_session) -> None:
        session = make_session(
            status=SessionStatus.TRANSCRIPT_APPROVED, transcript_text="x"
        )
        payload = build_rag_payload(session, SessionReportData(chief_complaint="x"))
        assert payload.user_selected_date == date(2026, 12, 4).isoformat()
        assert payload.session_report_data.consultation_date == "2026-12-04"

    def test_payload_has_exactly_the_contract_keys(self, make_session) -> None:
        session = make_session(
            status=SessionStatus.TRANSCRIPT_APPROVED, transcript_text="x"
        )
        payload = build_rag_payload(session, SessionReportData(chief_complaint="x"))
        assert set(payload.model_dump()) == {
            "patient_id",
            "document_id",
            "uploaded_at",
            "user_selected_type",
            "user_selected_date",
            "session_report_data",
        }

    def test_extra_top_level_keys_are_forbidden(self, make_session) -> None:
        session = make_session(
            status=SessionStatus.TRANSCRIPT_APPROVED, transcript_text="x"
        )
        base = build_rag_payload(session, SessionReportData(chief_complaint="x"))
        with pytest.raises(ValidationError):
            RagIngestPayload(**{**base.model_dump(), "report1": "leak"})

    def test_ocr_output_is_rejected_even_when_null(self, make_session) -> None:
        """The RAG answers 400 invalid_request for any request carrying ocr_output.

        ``null`` is not an exception: the key must be absent entirely, so adding
        it back - even as ``None`` - must fail validation here, not at the RAG.
        """
        session = make_session(
            status=SessionStatus.TRANSCRIPT_APPROVED, transcript_text="x"
        )
        base = build_rag_payload(session, SessionReportData(chief_complaint="x"))
        with pytest.raises(ValidationError):
            RagIngestPayload(**{**base.model_dump(), "ocr_output": None})
        with pytest.raises(ValidationError):
            RagIngestPayload(**{**base.model_dump(), "ocr_output": "some ocr text"})

    def test_extra_clinical_fields_are_kept(self) -> None:
        data = validate_session_report_data(
            {"chief_complaint": "x", "allergies": "Penicillin", "smoker": "yes"}
        )
        dumped = data.model_dump()
        assert dumped["allergies"] == "Penicillin"
        assert dumped["smoker"] == "yes"

    def test_generator_emits_only_doses_present_in_the_transcript(self, settings) -> None:
        import asyncio

        transcript = "Patient reports epigastric pain. Take Omeprazole 20 mg daily."
        result = asyncio.run(
            generate_reports(
                transcript,
                context=ReportContext(consultation_date=date(2026, 12, 4)),
                settings=settings,
            )
        )
        assert result.mode == "mock"
        for item in result.session_report_data.treatment_plan_items:
            assert item.split()[0].lower() in transcript.lower()

    def test_allergy_capture_stops_at_the_sentence_boundary(self, settings) -> None:
        """A verbatim multi-sentence dictation must not glue sentences together.

        Regression: the allergen capture used to run past the full stop, turning
        "allergic to penicillin. Follow up in two weeks." into an allergy of
        "penicillin follow up in two weeks" - i.e. inventing clinical content.
        """
        import asyncio

        transcript = (
            "Patient reports a persistent headache.\n"
            "Blood pressure 150 over 95.\n"
            "Start Amlodipine 5 mg once daily.\n"
            "Allergic to penicillin.\n"
            "Follow up in two weeks."
        )
        result = asyncio.run(
            generate_reports(
                transcript,
                context=ReportContext(consultation_date=date(2026, 12, 4)),
                settings=settings,
            )
        )
        data = result.session_report_data
        assert data.allergies is not None
        assert data.allergies.lower().startswith("penicillin")
        assert "follow up" not in data.allergies.lower()
        assert len(data.allergies.split()) <= 4
        # Every plan item is still a verbatim slice of the transcript.
        for item in data.treatment_plan_items:
            assert item in transcript

    def test_arabic_allergy_is_captured_without_transliteration(self, settings) -> None:
        import asyncio

        transcript = "المريض يشكو من ألم في المعدة.\nلديه حساسية من البنسلين.\nمتابعة بعد أسبوعين."
        result = asyncio.run(
            generate_reports(
                transcript,
                context=ReportContext(consultation_date=date(2026, 12, 4)),
                settings=settings,
            )
        )
        allergies = result.session_report_data.allergies
        assert allergies is not None
        assert "البنسلين" in allergies
        assert "متابعة" not in allergies


# --------------------------------------------------------------------------- #
# 5. RAG ingestion boundary
# --------------------------------------------------------------------------- #
class TestRagBoundary:
    def test_only_report2_is_sent_and_outbox_is_sent(
        self, client, settings, fake_rag, session_factory
    ) -> None:
        prefix = settings.api_prefix
        created = create_session(client, prefix)
        session_id, document_id = created["id"], created["document_id"]

        transcribe(client, prefix, session_id)
        approve_transcript_via_api(client, prefix, session_id)
        assert generate(client, prefix, session_id).status_code == 200

        response = approve_reports_via_api(client, prefix, session_id)
        assert response.status_code == 200
        body = response.json()
        assert body["reports"]["status"] == "REPORTS_APPROVED"
        assert body["rag"]["accepted"] is True

        # exactly one delivery, of Report 2 only
        assert len(fake_rag.payloads) == 1
        payload = fake_rag.payloads[0]
        assert payload["document_id"] == document_id
        assert payload["user_selected_type"] == "session_report"
        assert "ocr_output" not in payload

        blob = json.dumps(payload, ensure_ascii=False)
        assert "ملخص الزيارة" not in blob  # Report 1 heading
        assert "S — Subjective" not in blob  # Report 3 heading (must not exist)
        assert "content_md" not in blob

        # outbox
        rows = outbox_rows(session_factory, session_id)
        assert len(rows) == 1
        assert rows[0].status is RagIngestionStatus.SENT
        assert rows[0].attempts == 1
        assert rows[0].response_status == 202
        assert rows[0].sent_at is not None
        assert rows[0].last_error is None

    def test_outbox_row_starts_pending(self, make_session, session_factory) -> None:
        session = make_session(status=SessionStatus.TRANSCRIPT_APPROVED, transcript_text="x")
        with session_factory() as db:
            row = RagIngestion(session_id=session.id, document_id=session.document_id)
            db.add(row)
            db.flush()
            assert row.status is RagIngestionStatus.PENDING
            assert row.attempts == 0

    async def test_outbox_marked_sent_after_delivery(
        self, make_session, session_factory, fake_rag, settings
    ) -> None:
        session = make_session(
            status=SessionStatus.REPORTS_APPROVED, transcript_text="x"
        )
        payload = build_rag_payload(session, SessionReportData(chief_complaint="Headache"))

        with session_factory() as db:
            outcome = await ingest_report2(db, session, payload, settings=settings)
            db.commit()

        assert outcome.accepted is True
        rows = outbox_rows(session_factory, session.id)
        assert rows[-1].status is RagIngestionStatus.SENT
        assert rows[-1].attempts == 1

    @pytest.mark.parametrize(
        ("status_code", "retryable"),
        [(413, False), (400, False), (500, True)],
    )
    async def test_outbox_marked_failed_with_reason(
        self, make_session, session_factory, fake_rag, settings, status_code, retryable
    ) -> None:
        fake_rag.status = status_code
        session = make_session(
            status=SessionStatus.REPORTS_APPROVED, transcript_text="x"
        )
        payload = build_rag_payload(session, SessionReportData(chief_complaint="Headache"))

        with session_factory() as db:
            outcome = await ingest_report2(db, session, payload, settings=settings)
            db.commit()

        assert outcome.accepted is False
        assert outcome.status_code == status_code
        assert outcome.retryable is retryable

        rows = outbox_rows(session_factory, session.id)
        assert rows[-1].status is RagIngestionStatus.FAILED
        assert rows[-1].attempts == 1
        assert rows[-1].last_error

    def test_approval_survives_a_rag_failure(
        self, client, settings, fake_rag, session_factory
    ) -> None:
        fake_rag.status = 500
        prefix = settings.api_prefix
        created = create_session(client, prefix)
        session_id = created["id"]

        transcribe(client, prefix, session_id)
        approve_transcript_via_api(client, prefix, session_id)
        assert generate(client, prefix, session_id).status_code == 200

        response = approve_reports_via_api(client, prefix, session_id)
        assert response.status_code == 200
        body = response.json()
        assert body["rag"]["accepted"] is False
        assert body["rag"]["retryable"] is True
        assert body["reports"]["status"] == "REPORTS_APPROVED"

        fetched = client.get(f"{prefix}/sessions/{session_id}").json()
        assert fetched["status"] == "REPORTS_APPROVED"

        rows = outbox_rows(session_factory, session_id)
        assert rows[-1].status is RagIngestionStatus.FAILED

    async def test_resending_reuses_the_same_document_id(
        self, make_session, session_factory, fake_rag, settings
    ) -> None:
        session = make_session(
            status=SessionStatus.REPORTS_APPROVED, transcript_text="x"
        )
        payload = build_rag_payload(session, SessionReportData(chief_complaint="Headache"))

        for _ in range(2):
            with session_factory() as db:
                await ingest_report2(db, session, payload, settings=settings)
                db.commit()

        assert len(fake_rag.payloads) == 2
        assert {p["document_id"] for p in fake_rag.payloads} == {session.document_id}

        rows = outbox_rows(session_factory, session.id)
        assert len(rows) == 2
        assert {row.document_id for row in rows} == {session.document_id}

    def test_reports_are_persisted_with_the_right_columns(
        self, client, settings, session_factory
    ) -> None:
        from app.models import Report

        prefix = settings.api_prefix
        created = create_session(client, prefix)
        session_id = created["id"]

        transcribe(client, prefix, session_id)
        approve_transcript_via_api(client, prefix, session_id)
        assert generate(client, prefix, session_id).status_code == 200

        with session_factory() as db:
            rows = list(
                db.scalars(
                    select(Report)
                    .where(Report.session_id == session_id)
                    .order_by(Report.report_no)
                )
            )
            assert [row.report_no for row in rows] == [
                int(ReportNo.PATIENT_FRIENDLY),
                int(ReportNo.SESSION_REPORT_DATA),
            ]
            # Both reports are structured JSON; there is no Report 3.
            assert rows[0].content is not None and rows[0].content_md is None
            assert rows[1].content is not None and rows[1].content_md is None
            assert rows[0].content["report_type"] == "patient_friendly"
