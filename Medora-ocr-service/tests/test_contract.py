"""Automated contract and integration tests for the Medora OCR Service.

Two classes of test live here:

* **Always runnable** — classifier, date extractor, cleaner, schema validation,
  magic-byte rejection, the digital-PDF OCR path, auth and error shape.
* **Needs the Tesseract binary** — live image OCR. Those are skipped with a
  reason rather than silently passing, because a skipped test that reports
  success is worse than an honest skip.

Run: ``python -m pytest -v`` from ``Medora-ocr-service/``.
"""

from __future__ import annotations

import io
from types import SimpleNamespace

import pytest
from PIL import Image, ImageDraw, ImageFont
from fastapi.testclient import TestClient

from app.api.ratelimit import SlidingWindowLimiter
from app.main import app
from app.schemas import OcrOutput, normalise_iso_date
from app.services.classifier import detect_document_type
from app.services.date_extractor import extract_document_date
from app.services.ocr_engine import (
    OcrTextTooLargeError,
    OcrUnsupportedFileError,
    _assert_page_budget,
    detect_file_kind,
    extract_document,
    get_available_tesseract_langs,
)
from app.services.text_cleaner import clean_and_organize_lines
from tests.pdf_factory import make_pdf

client = TestClient(app)

API_KEY = "test-key"
AUTH = {"X-API-Key": API_KEY}

TESSERACT_AVAILABLE = bool(get_available_tesseract_langs())
requires_tesseract = pytest.mark.skipif(
    not TESSERACT_AVAILABLE,
    reason="Tesseract binary not installed; live image OCR cannot run on this machine.",
)

LAB_PDF_PAGES = [
    [
        "AL-MOKHTABAR MEDICAL LABORATORY",
        "Report Date: 15/10/2026",
        "Patient: Ahmed Hassan",
        "CBC and Glucose Reference Range",
        "Hemoglobin: 13.8 g/dL (13.0 - 17.0)",
        "Fasting Glucose: 94 mg/dL (70 - 100)",
        "Platelets: 245 x10^3/uL (150 - 400)",
    ]
]


def _make_sample_lab_image() -> bytes:
    """Render a crisp synthetic medical lab report PNG for live OCR testing."""
    img = Image.new("RGB", (900, 420), color="white")
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 22)
    except Exception:
        font = ImageFont.load_default()

    lines = [
        "AL-MOKHTABAR MEDICAL LABORATORY",
        "Report Date: 15/10/2026",
        "Patient: Ahmed Hassan   DOB: 03/04/1988",
        "CBC & Glucose Reference Range",
        "Hemoglobin: 13.8 g/dL   (13.0 - 17.0)",
        "Fasting Glucose: 94 mg/dL   (70 - 100)",
        "Platelets: 245 x10^3/uL   (150 - 400)",
    ]
    y = 30
    for ln in lines:
        draw.text((35, y), ln, fill="black", font=font)
        y += 48

    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _make_blank_image() -> bytes:
    img = Image.new("RGB", (400, 200), color="white")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Health and the development-only UI
# ---------------------------------------------------------------------------


def test_health_reports_enforced_auth():
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    # S1: auth is no longer optional, and the endpoint says so.
    assert body["api_key_required"] is True
    assert body["max_pdf_pages"] >= 1


def test_frontend_served_in_development():
    ui = client.get("/")
    assert ui.status_code == 200
    assert "CareOS" in ui.text


# ---------------------------------------------------------------------------
# Authentication (S1)
# ---------------------------------------------------------------------------


def test_ocr_extract_requires_api_key():
    pdf = make_pdf(LAB_PDF_PAGES)

    missing = client.post("/ocr/extract", files={"file": ("r.pdf", pdf, "application/pdf")})
    assert missing.status_code == 401
    assert missing.json()["error"] == "unauthorized"

    # Auth must be the first gate: a request with no body at all is 401, not a
    # 400 from body validation. Otherwise an anonymous caller can probe the
    # endpoint without a key.
    empty = client.post("/ocr/extract")
    assert empty.status_code == 401
    assert empty.json()["error"] == "unauthorized"

    wrong = client.post(
        "/ocr/extract",
        files={"file": ("r.pdf", pdf, "application/pdf")},
        headers={"X-API-Key": "not-the-key"},
    )
    assert wrong.status_code == 401

    ok = client.post("/ocr/extract", files={"file": ("r.pdf", pdf, "application/pdf")}, headers=AUTH)
    assert ok.status_code == 200


def test_rag_ingest_requires_api_key():
    payload = {
        "patient_id": "p_1",
        "document_id": "d_1",
        "uploaded_at": "2026-10-15T12:00:00Z",
        "user_selected_type": "lab_result",
        "ocr_output": {"raw_text": "Hemoglobin 13.8 g/dL"},
    }
    assert client.post("/rag/ingest", json=payload).status_code == 401
    assert client.post("/rag/ingest", json=payload, headers=AUTH).status_code == 202


# ---------------------------------------------------------------------------
# File-type validation (magic bytes, not the client's claim)
# ---------------------------------------------------------------------------


def test_detect_file_kind_uses_magic_bytes():
    assert detect_file_kind(make_pdf(LAB_PDF_PAGES)) == "pdf"
    assert detect_file_kind(_make_blank_image()) == "png"
    assert detect_file_kind(b"\xff\xd8\xff\xe0" + b"\x00" * 32) == "jpeg"
    assert detect_file_kind(b"RIFF\x00\x00\x00\x00WEBPVP8 ") == "webp"
    assert detect_file_kind(b"II*\x00" + b"\x00" * 32) == "tiff"


def test_executable_renamed_as_pdf_is_rejected():
    disguised = b"MZ\x90\x00" + b"\x00" * 128
    with pytest.raises(OcrUnsupportedFileError):
        detect_file_kind(disguised)

    r = client.post(
        "/ocr/extract",
        files={"file": ("invoice.pdf", disguised, "application/pdf")},
        headers=AUTH,
    )
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_request"


# ---------------------------------------------------------------------------
# Digital PDF path — the whole contract without Tesseract
# ---------------------------------------------------------------------------


def test_digital_pdf_extracts_contract_valid_output():
    r = client.post(
        "/ocr/extract",
        files={"file": ("lab.pdf", make_pdf(LAB_PDF_PAGES), "application/pdf")},
        headers=AUTH,
    )
    assert r.status_code == 200, r.text

    body = r.json()
    assert set(body.keys()) == {"raw_text", "lines", "detected_doc_type", "extracted_date"}
    assert len(body["raw_text"]) > 20
    assert isinstance(body["lines"], list) and len(body["lines"]) >= 3
    assert body["detected_doc_type"] == "lab_result"
    assert body["extracted_date"] == "2026-10-15"
    assert r.headers["X-OCR-Engine"] == "pdfplumber_digital"
    assert r.headers["X-OCR-Pages"] == "1"


def test_mixed_pdf_recovers_non_digital_page_and_preserves_provenance(monkeypatch):
    from app.services import ocr_engine as engine_module

    monkeypatch.setattr(engine_module, "_extract_digital_pdf_pages", lambda *_: [["Report Date: 2026-10-15", "Hemoglobin: 13.8 g/dL"], []])
    monkeypatch.setattr(engine_module, "_render_pdf_to_images", lambda *args, **kwargs: [Image.new("RGB", (100, 100)), Image.new("RGB", (100, 100))])
    monkeypatch.setattr(engine_module, "_tesseract_extract_lines", lambda image: ["Blood pressure: 120/80"])
    result = extract_document(make_pdf([["synthetic"], ["synthetic"]]), engine="tesseract")
    assert result.page_line_counts == [2, 1]
    assert result.output.lines == ["Report Date: 2026-10-15", "Hemoglobin: 13.8 g/dL", "Blood pressure: 120/80"]
    assert result.pages_processed == 2
    assert result.engine_used == "tesseract_pdf_ocr"


def test_extracted_date_is_normalised_to_iso():
    """F3: a day-first date must leave the service as ISO, never verbatim."""
    output = OcrOutput(raw_text="Report Date: 15/10/2026", extracted_date="15/10/2026")
    assert output.extracted_date == "2026-10-15"

    assert OcrOutput(raw_text="x", extracted_date="15-10-2026").extracted_date == "2026-10-15"
    assert OcrOutput(raw_text="x", extracted_date="2026-10-15").extracted_date == "2026-10-15"
    # Unparseable or impossible values must not survive.
    assert OcrOutput(raw_text="x", extracted_date="not-a-date").extracted_date is None
    assert OcrOutput(raw_text="x", extracted_date="31/02/2026").extracted_date is None
    assert OcrOutput(raw_text="x", extracted_date="15/10/1800").extracted_date is None


def test_normalise_iso_date_table():
    assert normalise_iso_date("2026-10-15") == "2026-10-15"
    assert normalise_iso_date("15/10/2026") == "2026-10-15"
    assert normalise_iso_date("1-2-2026") == "2026-02-01"
    assert normalise_iso_date("  ") is None
    assert normalise_iso_date(None) is None
    assert normalise_iso_date("October 15, 2026") is None


def test_contrast_enhancement_is_skipped_on_normal_photos():
    """Regression: unconditional CLAHE destroyed text on a real prescription.

    Measured on a 461x665 phone photo (tonal spread 202), CLAHE at clipLimit 2.0
    dropped key-token recovery from 4/5 to 1/5 — "Efemyo Eye Drop" became
    unreadable. The enhancement must therefore be gated on measured contrast.
    """
    import numpy as np
    from app.services.preprocessor import FLAT_CONTRAST_THRESHOLD, _apply_contrast_enhancement

    # Full tonal range: must be returned untouched.
    wide = np.tile(np.linspace(10, 250, 256, dtype=np.uint8), (64, 1))
    assert np.array_equal(_apply_contrast_enhancement(wide), wide), (
        "a high-contrast image must not be contrast-enhanced"
    )

    # Flat scan: enhancement must actually widen the tonal range.
    flat = np.tile(np.linspace(118, 138, 256, dtype=np.uint8), (64, 1))
    enhanced = _apply_contrast_enhancement(flat)
    assert enhanced.std() > flat.std(), "a flat image should gain contrast"

    # The threshold itself must separate the two cases.
    assert np.percentile(wide, 95) - np.percentile(wide, 5) >= FLAT_CONTRAST_THRESHOLD
    assert np.percentile(flat, 95) - np.percentile(flat, 5) < FLAT_CONTRAST_THRESHOLD


# ---------------------------------------------------------------------------
# Page budget and engine selection (S9, D6)
# ---------------------------------------------------------------------------


def test_page_budget_rejects_over_long_documents():
    _assert_page_budget(50, 50)
    with pytest.raises(OcrTextTooLargeError):
        _assert_page_budget(51, 50)


def test_page_budget_applies_to_digital_pdfs():
    two_pages = make_pdf([["Page one text"], ["Page two text"]])
    with pytest.raises(OcrTextTooLargeError):
        extract_document(two_pages, engine="tesseract", max_pages=1)


def _engine_settings(**overrides):
    base = dict(
        gemini_api_key="fake-key",
        ocr_engine="auto",
        max_pdf_pages=50,
        pdf_render_dpi=220,
        tesseract_langs="eng",
    )
    base.update(overrides)
    return SimpleNamespace(**base)


def test_auto_engine_never_selects_gemini(monkeypatch):
    """D6: 'auto' must resolve to Tesseract even when a Gemini key is present."""
    from app.services import ocr_engine as engine_module

    monkeypatch.setattr(engine_module, "settings", _engine_settings(gemini_api_key="fake-key"))
    result = extract_document(make_pdf(LAB_PDF_PAGES), engine="auto")
    assert result.engine_used == "pdfplumber_digital"


def test_gemini_request_without_key_is_rejected(monkeypatch):
    from app.services import ocr_engine as engine_module

    monkeypatch.setattr(engine_module, "settings", _engine_settings(gemini_api_key=""))
    with pytest.raises(RuntimeError):
        extract_document(make_pdf(LAB_PDF_PAGES), engine="gemini")


def test_tesseract_preserves_arabic_and_english_word_order(monkeypatch):
    from app.services import ocr_engine as engine_module

    # Tesseract emits logical reading order even when x positions decrease.
    data = {
        "text": ["الرقم", "المرجعي", "12345", "للمقارنة", "Sample", "volume", "12.5"],
        "conf": [95] * 7,
        "block_num": [1] * 7,
        "par_num": [1] * 7,
        "line_num": [1, 1, 1, 1, 2, 2, 2],
        "left": [1861, 1415, 999, 607, 494, 882, 1273],
    }
    monkeypatch.setattr(engine_module, "_find_tesseract_cmd", lambda: "tesseract")
    monkeypatch.setattr(engine_module, "_resolve_tesseract_lang", lambda: "ara+eng")
    monkeypatch.setattr(engine_module.pytesseract, "image_to_data", lambda *args, **kwargs: data)

    assert engine_module._tesseract_extract_lines(Image.new("RGB", (300, 100))) == [
        "الرقم المرجعي 12345 للمقارنة",
        "Sample volume 12.5",
    ]


# ---------------------------------------------------------------------------
# Size limits (S9)
# ---------------------------------------------------------------------------


def test_oversize_declared_body_is_rejected_before_parsing():
    payload = b"\x89PNG\r\n\x1a\n" + b"\x00" * (22 * 1024 * 1024)
    r = client.post("/ocr/extract", files={"file": ("big.png", payload, "image/png")}, headers=AUTH)
    assert r.status_code == 413
    assert r.json()["error"] == "text_too_large"


def test_oversize_streamed_body_is_rejected_at_the_limit():
    payload = b"\x89PNG\r\n\x1a\n" + b"\x00" * (int(20.5 * 1024 * 1024))
    r = client.post("/ocr/extract", files={"file": ("big.png", payload, "image/png")}, headers=AUTH)
    assert r.status_code == 413
    assert r.json()["error"] == "text_too_large"


# ---------------------------------------------------------------------------
# Rate limiting (S4)
# ---------------------------------------------------------------------------


def test_sliding_window_limiter_blocks_then_allows():
    limiter = SlidingWindowLimiter(limit=2, window_seconds=60)
    assert limiter.check("caller").allowed is True
    assert limiter.check("caller").allowed is True

    blocked = limiter.check("caller")
    assert blocked.allowed is False
    assert blocked.retry_after_seconds >= 1

    # A different caller is unaffected.
    assert limiter.check("other").allowed is True


# ---------------------------------------------------------------------------
# Error responses must not leak (S8) or echo clinical text
# ---------------------------------------------------------------------------


def test_validation_error_does_not_echo_submitted_text():
    payload = {
        "patient_id": "p_1",
        "document_id": "d_1",
        "uploaded_at": "2026-10-15T12:00:00Z",
        "user_selected_type": "session_report",
        "ocr_output": {"raw_text": "PATIENT-SECRET-CLINICAL-TEXT"},
    }
    r = client.post("/rag/ingest", json=payload, headers=AUTH)
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_request"
    assert "PATIENT-SECRET-CLINICAL-TEXT" not in r.text


# ---------------------------------------------------------------------------
# Pure functions
# ---------------------------------------------------------------------------


def test_classifier_all_four_types_and_null():
    assert detect_document_type("CBC Hemoglobin 13.5 g/dL Reference Range 13-17") == "lab_result"
    assert detect_document_type("نتيجة تحليل صورة دم كاملة - معمل المختبر - النسبة الطبيعية") == "lab_result"
    assert detect_document_type("Rx: Augmentin 1g Tab twice daily after meals") == "prescription"
    assert detect_document_type("روشتة طبية - قرص واحد بعد الأكل صباحاً ومساءً") == "prescription"
    assert detect_document_type("MRI Brain Findings: Normal parenchyma. Impression: Unremarkable.") == "radiology"
    assert detect_document_type("تقرير أشعة مقطعية على الصدر - الاستنتاج سليم") == "radiology"
    assert detect_document_type("Medical Report - Discharge Summary - Diagnosis: Acute bronchitis") == "medical_report"
    assert detect_document_type("تقرير طبي - التشخيص والتوصيات - ملخص خروج") == "medical_report"
    assert detect_document_type("Hello world random note") is None


def test_date_extractor_iso_egyptian_and_arabic_digits():
    assert extract_document_date("Report Date: 15/10/2026\nDOB: 01/02/1990") == "2026-10-15"
    assert extract_document_date("التاريخ: ١٥-١٠-٢٠٢٦") == "2026-10-15"
    assert extract_document_date("Date: 2026-08-22") == "2026-08-22"
    assert extract_document_date("No date in this text") is None


def test_text_cleaner_removes_clinic_noise_and_keeps_medical_lines():
    noisy_lines = [
        "الاسم: أشرف أدهم سيف",
        "السن: ١٦",
        "التاريخ: ٢٤ / ١١ / ٢٠٢٢م",
        "R/ Lubricant Eye Drops E.D.",
        "قطرة ٣ مرات يومياً لمدة أسبوعين",
        "R/ Analgesic Drug TAB. — قرص بعد الأكل مرتين يومياً",
        "الأقصر - البعيرات بجوار كمين القرنة - أعلي صيدلية د. طارق الجديدة",
        "للحجز والاستفسار 01029914596",
        "مواعيد العيادة : الأحد - الثلاثاء - الخميس",
        "https://facebook.com/clinic",
        "---",
    ]
    cleaned = clean_and_organize_lines(noisy_lines, doc_type="prescription")
    joined = "\n".join(cleaned)
    assert "أشرف أدهم سيف" in joined
    assert "Lubricant Eye Drops E.D." in joined
    assert "Analgesic Drug TAB." in joined
    assert "للحجز" not in joined
    assert "01029914596" not in joined
    assert "مواعيد العيادة" not in joined
    assert "بجوار كمين" not in joined
    assert "facebook.com" not in joined


# ---------------------------------------------------------------------------
# Live image OCR — requires the Tesseract binary
# ---------------------------------------------------------------------------


@requires_tesseract
def test_ocr_extract_live_lab_image():
    r = client.post(
        "/ocr/extract",
        files={"file": ("lab_sample.png", _make_sample_lab_image(), "image/png")},
        data={"engine": "tesseract"},
        headers=AUTH,
    )
    assert r.status_code == 200
    body = r.json()
    assert set(body.keys()) == {"raw_text", "lines", "detected_doc_type", "extracted_date"}
    assert len(body["raw_text"]) > 20
    assert isinstance(body["lines"], list) and len(body["lines"]) >= 3
    assert body["detected_doc_type"] == "lab_result"
    assert body["extracted_date"] == "2026-10-15"


@requires_tesseract
def test_ocr_extract_blank_image_returns_400_empty_text():
    r = client.post(
        "/ocr/extract",
        files={"file": ("blank.png", _make_blank_image(), "image/png")},
        data={"engine": "tesseract"},
        headers=AUTH,
    )
    assert r.status_code == 400
    assert r.json()["error"] == "empty_text"


# ---------------------------------------------------------------------------
# RAG contract tester (unchanged contract; auth now mandatory)
# ---------------------------------------------------------------------------


def test_rag_ingest_contract_acceptance_and_rejection_rules():
    base_payload = {
        "patient_id": "p_123",
        "document_id": "doc_456",
        "uploaded_at": "2026-10-15T12:00:00Z",
        "user_selected_type": "lab_result",
        "user_selected_date": "2026-10-15",
        "ocr_output": {
            "raw_text": "Hemoglobin 13.8 g/dL",
            "lines": ["Hemoglobin 13.8 g/dL"],
            "detected_doc_type": "lab_result",
            "extracted_date": "15/10/2026",
            "extra_ignored_field": "should_not_fail",
        },
        "extra_root_field": "ignored",
    }

    # 1. Missing X-API-Key -> 401 unauthorized
    r = client.post("/rag/ingest", json=base_payload)
    assert r.status_code == 401
    assert r.json()["error"] == "unauthorized"

    # 2. Valid request with extra fields -> 202 Accepted
    r = client.post("/rag/ingest", json=base_payload, headers=AUTH)
    assert r.status_code == 202
    assert r.json() == {"document_id": "doc_456", "status": "processing"}

    # 3. Missing user_selected_date & extracted_date -> 202 Accepted
    p_no_dates = {**base_payload, "user_selected_date": None, "ocr_output": {"raw_text": "CBC OK"}}
    assert client.post("/rag/ingest", json=p_no_dates, headers=AUTH).status_code == 202

    # 4. Invalid user_selected_type ("session_report") -> 400 invalid_request
    p_bad_type = {**base_payload, "user_selected_type": "session_report"}
    r = client.post("/rag/ingest", json=p_bad_type, headers=AUTH)
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_request"

    # 5. Non-ISO user_selected_date (15/10/2026) -> 400 invalid_request
    p_bad_date = {**base_payload, "user_selected_date": "15/10/2026"}
    r = client.post("/rag/ingest", json=p_bad_date, headers=AUTH)
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_request"

    # 6. Whitespace-only raw_text -> 400 empty_text
    p_empty = {**base_payload, "ocr_output": {"raw_text": "   \n  "}}
    r = client.post("/rag/ingest", json=p_empty, headers=AUTH)
    assert r.status_code == 400
    assert r.json()["error"] == "empty_text"

    # 7. raw_text > 100,000 chars -> 413 text_too_large
    p_huge = {**base_payload, "ocr_output": {"raw_text": "A" * 100_001}}
    r = client.post("/rag/ingest", json=p_huge, headers=AUTH)
    assert r.status_code == 413
    assert r.json()["error"] == "text_too_large"

    # 8. Both ocr_output and session_report_data -> 400 invalid_request
    p_both = {**base_payload, "session_report_data": {"notes": "conflict"}}
    r = client.post("/rag/ingest", json=p_both, headers=AUTH)
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_request"

    # 9. Neither ocr_output nor session_report_data -> 400 invalid_request
    p_neither = {k: v for k, v in base_payload.items() if k != "ocr_output"}
    r = client.post("/rag/ingest", json=p_neither, headers=AUTH)
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_request"

    # 10. Mandatory fields only with null optional fields -> 202
    p_min = {
        "patient_id": "p_123",
        "document_id": "doc_456",
        "uploaded_at": "2026-10-15T12:00:00Z",
        "user_selected_type": "prescription",
        "user_selected_date": None,
        "ocr_output": {
            "raw_text": "Rx: Amoxicillin 500mg",
            "lines": None,
            "detected_doc_type": None,
            "extracted_date": None,
        },
    }
    assert client.post("/rag/ingest", json=p_min, headers=AUTH).status_code == 202

    # 11. Unknown detected_doc_type and unparseable extracted_date -> 202
    p_mismatch = {
        **base_payload,
        "user_selected_type": "medical_report",
        "ocr_output": {
            "raw_text": "Diagnosis: Stable",
            "lines": ["Diagnosis: Stable"],
            "detected_doc_type": "unknown_custom_type",
            "extracted_date": "not-a-date",
        },
    }
    assert client.post("/rag/ingest", json=p_mismatch, headers=AUTH).status_code == 202
