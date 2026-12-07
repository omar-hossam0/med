"""Pluggable OCR extraction engine for medical images and PDFs.

Supports:
- Digital PDFs: direct layout-preserving text extraction via pdfplumber/pypdf.
- Scanned PDFs & Images:
  - Local Tesseract OCR (with OpenCV preprocessing & line-order reconstruction).
  - Optional Gemini Vision API (when GEMINI_API_KEY is configured) for superior
    Arabic handwritten prescriptions and complex Egyptian lab reports.
"""

from __future__ import annotations

import base64
import io
import json
import os
import shutil
import subprocess
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

import httpx
import pdfplumber
import pypdfium2 as pdfium
import pytesseract
from PIL import Image

from app.config import settings
from app.schemas import MAX_RAW_TEXT_CHARS, OcrOutput
from app.services.classifier import detect_document_type
from app.services.date_extractor import extract_document_date
from app.services.preprocessor import normalize_orientation, preprocess_for_ocr
from app.services.text_cleaner import clean_and_organize_lines


class OcrEmptyTextError(Exception):
    """Raised when OCR produces no readable text (maps to 400 empty_text)."""


class OcrTextTooLargeError(Exception):
    """Raised when extracted text exceeds 100,000 chars (maps to 413 text_too_large)."""


class OcrUnsupportedFileError(Exception):
    """Raised when file type is unsupported or unreadable."""


@dataclass
class ExtractionResult:
    output: OcrOutput
    engine_used: str
    pages_processed: int


def _find_tesseract_cmd() -> Optional[str]:
    """Locate the tesseract executable on PATH or common Windows install paths."""
    found = shutil.which("tesseract")
    if found:
        return found
    if os.name == "nt":
        candidates = [
            Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe"),
            Path(r"C:\Program Files (x86)\Tesseract-OCR\tesseract.exe"),
            Path.home() / "AppData" / "Local" / "Programs" / "Tesseract-OCR" / "tesseract.exe",
        ]
        for candidate in candidates:
            if candidate.is_file():
                pytesseract.pytesseract.tesseract_cmd = str(candidate)
                return str(candidate)
    return None


def get_available_tesseract_langs() -> list[str]:
    cmd = _find_tesseract_cmd()
    if not cmd:
        return []
    try:
        out = subprocess.check_output(
            [cmd, "--list-langs"],
            stderr=subprocess.STDOUT,
            text=True,
            timeout=5,
        )
        langs = [
            line.strip()
            for line in out.splitlines()[1:]
            if line.strip() and not line.startswith("List of")
        ]
        return langs
    except Exception:
        return []


def _resolve_tesseract_lang() -> str:
    available = set(get_available_tesseract_langs())
    requested = [l.strip() for l in settings.tesseract_langs.split("+") if l.strip()]
    usable = [l for l in requested if l in available]
    if usable:
        return "+".join(usable)
    if "eng" in available:
        return "eng"
    return next(iter(available), "eng")


def _tesseract_extract_lines(pil_img: Image.Image) -> list[str]:
    """Run Tesseract and reconstruct ordered lines (preserving table rows)."""
    if not _find_tesseract_cmd():
        raise RuntimeError(
            "Tesseract OCR غير مثبت على الجهاز أو غير موجود في PATH. "
            "ثبّت Tesseract OCR (مع حزمة اللغة العربية ara) أو أضف GEMINI_API_KEY في البيئة."
        )

    processed = preprocess_for_ocr(pil_img)
    lang = _resolve_tesseract_lang()
    config = "--oem 3 --psm 6"

    try:
        data = pytesseract.image_to_data(
            processed,
            lang=lang,
            config=config,
            output_type=pytesseract.Output.DICT,
        )
    except pytesseract.pytesseract.TesseractNotFoundError as exc:
        raise RuntimeError(
            "Tesseract OCR غير مثبت على الجهاز أو غير موجود في PATH. "
            "ثبّت Tesseract OCR (مع حزمة اللغة العربية ara) أو أضف GEMINI_API_KEY في البيئة."
        ) from exc

    # Group tokens by (block_num, par_num, line_num) to preserve reading & table order
    line_buckets: dict[tuple[int, int, int], list[tuple[int, str]]] = {}
    n = len(data.get("text", []))
    for i in range(n):
        word = (data["text"][i] or "").strip()
        if not word:
            continue
        conf_raw = data["conf"][i]
        try:
            conf = float(conf_raw)
        except (TypeError, ValueError):
            conf = -1.0
        if conf < 15:
            continue
        key = (data["block_num"][i], data["par_num"][i], data["line_num"][i])
        left = int(data["left"][i])
        line_buckets.setdefault(key, []).append((left, word))

    lines: list[str] = []
    for key in sorted(line_buckets.keys()):
        tokens = [w for _, w in sorted(line_buckets[key], key=lambda x: x[0])]
        line_text = " ".join(tokens).strip()
        if line_text:
            lines.append(line_text)

    # Fallback to image_to_string if structured data filtered too aggressively
    if not lines:
        raw = pytesseract.image_to_string(processed, lang=lang, config=config)
        lines = [ln.strip() for ln in raw.splitlines() if ln.strip()]

    return lines


def _gemini_extract_lines(pil_img: Image.Image) -> tuple[list[str], Optional[str], Optional[str]]:
    """Use Gemini Vision API for high-accuracy Arabic/English medical OCR."""
    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured.")

    img = normalize_orientation(pil_img)
    buf = io.BytesIO()
    img.save(buf, format="JPEG", quality=92)
    b64_img = base64.b64encode(buf.getvalue()).decode("utf-8")

    prompt = (
        "You are a clinical medical document extractor for CareOS Medical RAG.\n"
        "Extract ONLY medically useful information from this document (Arabic and/or English) "
        "and organize it into clean, structured, self-contained lines.\n\n"
        "STRICTLY EXCLUDE non-medical administrative clutter:\n"
        "- Clinic/lab street addresses, directions, landmarks, branch lists\n"
        "- Booking phone numbers, WhatsApp, hotlines, clinic working hours/days\n"
        "- Social media handles, websites, marketing slogans, university/academic filler, stamps/watermarks\n\n"
        "HOW TO ORGANIZE `lines` BY DOCUMENT TYPE:\n"
        "- prescription: concise Doctor/Specialty (1 line if shown), Patient/Age/Date (if shown), "
        "and combine each medication with its dosage/frequency/duration on ONE clear line "
        "(e.g. 'Rx: Drug Name — dosage/frequency/duration'), plus Diagnosis/Notes if shown.\n"
        "- lab_result: concise Lab/Patient/Date (if shown), and format each test on ONE line as "
        "'Test Name: Value Unit (Ref: Range)'.\n"
        "- radiology: Patient/Date/Study, then 'Findings: ...' and 'Impression: ...'.\n"
        "- medical_report: Patient/Date, then 'Diagnosis: ...', 'Summary: ...', 'Recommendations: ...'.\n"
        "Preserve exact medical names, numbers, units, and Arabic/English wording without inventing data.\n\n"
        "Return ONLY valid JSON with these exact keys:\n"
        '{"lines": ["line 1", "line 2"], '
        '"detected_doc_type": "lab_result" | "prescription" | "radiology" | "medical_report" | null, '
        '"extracted_date": "YYYY-MM-DD" | null}'
    )

    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.gemini_model}:generateContent?key={settings.gemini_api_key}"
    )
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": "image/jpeg", "data": b64_img}},
                ]
            }
        ],
        "generationConfig": {"responseMimeType": "application/json", "temperature": 0.0},
    }

    try:
        with httpx.Client(timeout=45.0) as client:
            resp = client.post(url, json=payload)
            resp.raise_for_status()
            body = resp.json()

        text_resp = body["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text_resp)
    except httpx.HTTPStatusError as exc:
        raise RuntimeError(
            f"Gemini API error ({exc.response.status_code}): {exc.response.text[:300]}"
        ) from exc
    except Exception as exc:
        raise RuntimeError(f"Gemini Vision request failed: {exc}") from exc
    if not isinstance(parsed, dict):
        raise RuntimeError("Gemini Vision returned unexpected JSON structure.")
    lines = [str(ln).strip() for ln in (parsed.get("lines") or []) if str(ln).strip()]
    doc_type = parsed.get("detected_doc_type")
    if doc_type not in {"lab_result", "prescription", "radiology", "medical_report"}:
        doc_type = None
    raw_date = parsed.get("extracted_date")
    extracted_date: Optional[str] = None
    if raw_date is not None:
        date_str = str(raw_date).strip()
        if date_str and date_str.lower() not in {"null", "none", "n/a"}:
            extracted_date = extract_document_date(date_str) or date_str
    return lines, doc_type, extracted_date


def _extract_digital_pdf_lines(file_bytes: bytes) -> tuple[list[str], int]:
    """Extract ordered text lines from a digital PDF using pdfplumber."""
    all_lines: list[str] = []
    with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
        page_count = len(pdf.pages)
        for page in pdf.pages:
            text = page.extract_text(layout=False) or ""
            for ln in text.splitlines():
                cleaned = ln.strip()
                if cleaned:
                    all_lines.append(cleaned)
    return all_lines, page_count


def _render_pdf_to_images(file_bytes: bytes, dpi: int = 220) -> list[Image.Image]:
    """Render PDF pages to PIL images using pypdfium2."""
    doc = pdfium.PdfDocument(file_bytes)
    scale = dpi / 72.0
    images: list[Image.Image] = []
    for i in range(len(doc)):
        page = doc[i]
        bitmap = page.render(scale=scale)
        images.append(bitmap.to_pil())
    return images


def _is_pdf(filename: str, content_type: str, file_bytes: bytes) -> bool:
    if file_bytes[:5] == b"%PDF-":
        return True
    if filename.lower().endswith(".pdf"):
        return True
    return "pdf" in (content_type or "").lower()


def extract_document(
    file_bytes: bytes,
    filename: str = "",
    content_type: str = "",
    engine: Optional[str] = None,
) -> ExtractionResult:
    """Main OCR entry point returning a contract-validated OcrOutput."""
    if not file_bytes:
        raise OcrEmptyTextError("Uploaded file is empty.")

    selected_engine = (engine or settings.ocr_engine or "auto").strip().lower()
    if selected_engine not in {"auto", "tesseract", "gemini"}:
        raise OcrUnsupportedFileError(
            f"Unsupported OCR engine '{selected_engine}'. Allowed values: auto, tesseract, gemini."
        )
    use_gemini = selected_engine == "gemini" or (
        selected_engine == "auto" and bool(settings.gemini_api_key)
    )

    all_lines: list[str] = []
    gemini_type: Optional[str] = None
    gemini_date: Optional[str] = None
    pages_processed = 1
    engine_used = "tesseract"

    if _is_pdf(filename, content_type, file_bytes):
        # Step 1: Try fast digital PDF extraction first (unless user forced gemini)
        try:
            digital_lines, pages_processed = _extract_digital_pdf_lines(file_bytes)
        except Exception as exc:
            raise OcrUnsupportedFileError(f"Could not read PDF file: {exc}") from exc

        if digital_lines and selected_engine != "gemini":
            all_lines = digital_lines
            engine_used = "pdfplumber_digital"
        else:
            # Step 2: Scanned PDF -> render pages and run image OCR
            try:
                images = _render_pdf_to_images(file_bytes, dpi=settings.pdf_render_dpi)
            except Exception as exc:
                raise OcrUnsupportedFileError(f"Could not render PDF pages: {exc}") from exc
            pages_processed = len(images)
            engine_used = "gemini_vision" if use_gemini else "tesseract_pdf_ocr"
            for img in images:
                if use_gemini:
                    lines, g_type, g_date = _gemini_extract_lines(img)
                    all_lines.extend(lines)
                    gemini_type = gemini_type or g_type
                    gemini_date = gemini_date or g_date
                else:
                    all_lines.extend(_tesseract_extract_lines(img))
    else:
        try:
            pil_img = Image.open(io.BytesIO(file_bytes))
            pil_img.load()
        except Exception as exc:
            raise OcrUnsupportedFileError(f"Unsupported or corrupted image file: {exc}") from exc

        if use_gemini:
            engine_used = "gemini_vision"
            all_lines, gemini_type, gemini_date = _gemini_extract_lines(pil_img)
        else:
            engine_used = "tesseract"
            all_lines = _tesseract_extract_lines(pil_img)

    raw_before_clean = "\n".join(all_lines).strip()

    # Contract validation: raw_text must be >= 1 non-whitespace char and <= 100,000 chars
    if not raw_before_clean:
        raise OcrEmptyTextError("No readable text could be extracted from the document.")

    detected_type = gemini_type or detect_document_type(raw_before_clean)
    extracted_date = gemini_date or extract_document_date(raw_before_clean, all_lines)

    cleaned_lines = clean_and_organize_lines(all_lines, doc_type=detected_type)
    raw_text = "\n".join(cleaned_lines).strip()

    if not raw_text:
        raise OcrEmptyTextError("No readable text could be extracted from the document.")
    if len(raw_text) > MAX_RAW_TEXT_CHARS:
        raise OcrTextTooLargeError(
            f"Extracted text length ({len(raw_text)}) exceeds maximum limit of {MAX_RAW_TEXT_CHARS} characters."
        )

    output = OcrOutput(
        raw_text=raw_text,
        lines=cleaned_lines,
        detected_doc_type=detected_type,
        extracted_date=extracted_date,
    )
    return ExtractionResult(
        output=output,
        engine_used=engine_used,
        pages_processed=pages_processed,
    )
