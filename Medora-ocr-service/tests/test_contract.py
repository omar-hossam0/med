"""Automated contract and integration tests for CareOS Medical OCR Service."""

from __future__ import annotations

import io
from PIL import Image, ImageDraw, ImageFont
from fastapi.testclient import TestClient

from app.main import app
from app.services.classifier import detect_document_type
from app.services.date_extractor import extract_document_date
from app.services.text_cleaner import clean_and_organize_lines

client = TestClient(app)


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


def test_health_and_frontend():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    ui = client.get("/")
    assert ui.status_code == 200
    assert "CareOS" in ui.text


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


def test_ocr_extract_live_lab_image():
    png_bytes = _make_sample_lab_image()
    r = client.post(
        "/ocr/extract",
        files={"file": ("lab_sample.png", png_bytes, "image/png")},
        data={"engine": "tesseract"},
    )
    assert r.status_code == 200
    body = r.json()
    assert set(body.keys()) == {"raw_text", "lines", "detected_doc_type", "extracted_date"}
    assert len(body["raw_text"]) > 20
    assert isinstance(body["lines"], list) and len(body["lines"]) >= 3
    assert body["detected_doc_type"] == "lab_result"
    assert body["extracted_date"] == "2026-10-15"


def test_ocr_extract_blank_image_returns_400_empty_text():
    r = client.post(
        "/ocr/extract",
        files={"file": ("blank.png", _make_blank_image(), "image/png")},
        data={"engine": "tesseract"},
    )
    assert r.status_code == 400
    assert r.json()["error"] == "empty_text"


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
    r = client.post("/rag/ingest", json=base_payload, headers={"X-API-Key": "test-key"})
    assert r.status_code == 202
    assert r.json() == {"document_id": "doc_456", "status": "processing"}

    # 3. Missing user_selected_date & extracted_date -> 202 Accepted
    p_no_dates = {**base_payload, "user_selected_date": None, "ocr_output": {"raw_text": "CBC OK"}}
    r = client.post("/rag/ingest", json=p_no_dates, headers={"X-API-Key": "test-key"})
    assert r.status_code == 202

    # 4. Invalid user_selected_type ("session_report") -> 400 invalid_request
    p_bad_type = {**base_payload, "user_selected_type": "session_report"}
    r = client.post("/rag/ingest", json=p_bad_type, headers={"X-API-Key": "test-key"})
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_request"

    # 5. Non-ISO user_selected_date (15/10/2026) -> 400 invalid_request
    p_bad_date = {**base_payload, "user_selected_date": "15/10/2026"}
    r = client.post("/rag/ingest", json=p_bad_date, headers={"X-API-Key": "test-key"})
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_request"

    # 6. Whitespace-only raw_text -> 400 empty_text
    p_empty = {**base_payload, "ocr_output": {"raw_text": "   \n  "}}
    r = client.post("/rag/ingest", json=p_empty, headers={"X-API-Key": "test-key"})
    assert r.status_code == 400
    assert r.json()["error"] == "empty_text"

    # 7. raw_text > 100,000 chars -> 413 text_too_large
    p_huge = {**base_payload, "ocr_output": {"raw_text": "A" * 100_001}}
    r = client.post("/rag/ingest", json=p_huge, headers={"X-API-Key": "test-key"})
    assert r.status_code == 413
    assert r.json()["error"] == "text_too_large"

    # 8. Both ocr_output and session_report_data -> 400 invalid_request
    p_both = {**base_payload, "session_report_data": {"notes": "conflict"}}
    r = client.post("/rag/ingest", json=p_both, headers={"X-API-Key": "test-key"})
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_request"

    # 9. Neither ocr_output nor session_report_data -> 400 invalid_request
    p_neither = {k: v for k, v in base_payload.items() if k != "ocr_output"}
    r = client.post("/rag/ingest", json=p_neither, headers={"X-API-Key": "test-key"})
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_request"

    # 10. Mandatory fields only with null optional fields (lines=null, dates=null, doc_type=null) -> 202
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
    r = client.post("/rag/ingest", json=p_min, headers={"X-API-Key": "test-key"})
    assert r.status_code == 202

    # 11. Unknown/mismatched detected_doc_type and unparseable extracted_date -> 202 Accepted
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
    r = client.post("/rag/ingest", json=p_mismatch, headers={"X-API-Key": "test-key"})
    assert r.status_code == 202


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


def test_ocr_extract_invalid_engine_and_api_key_error_shape(monkeypatch):
    from app import main as main_mod

    # Invalid engine -> 400 invalid_request JSON
    r = client.post(
        "/ocr/extract",
        files={"file": ("blank.png", _make_blank_image(), "image/png")},
        data={"engine": "unknown_engine"},
    )
    assert r.status_code == 400
    assert r.json()["error"] == "invalid_request"

    # Enforced CAREOS_API_KEY -> top-level 401 unauthorized JSON on /ocr/extract
    monkeypatch.setattr(main_mod, "settings", type("S", (), {
        "api_key": "secret-123",
        "max_upload_mb": 20,
        "rag_ingest_url": "",
    })())
    r_auth = client.post(
        "/ocr/extract",
        files={"file": ("blank.png", _make_blank_image(), "image/png")},
    )
    assert r_auth.status_code == 401
    assert r_auth.json()["error"] == "unauthorized"
