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
from app.logging_config import log_event
from app.schemas import MAX_RAW_TEXT_CHARS, OcrOutput, normalise_iso_date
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


# Accepted document types. Validation is by magic bytes, never by the
# client-supplied Content-Type or filename — both are attacker-controlled and a
# `.exe` renamed to `.pdf` must be rejected before any parser touches it.
_PDF_MAGIC = b"%PDF-"
_PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
_JPEG_MAGIC = b"\xff\xd8\xff"
_TIFF_LE_MAGIC = b"II*\x00"
_TIFF_BE_MAGIC = b"MM\x00*"

SUPPORTED_KINDS = ("pdf", "png", "jpeg", "webp", "tiff")


def detect_file_kind(file_bytes: bytes) -> str:
    """Classify by magic bytes, raising for anything not on the allowlist.

    Returns one of ``SUPPORTED_KINDS``. The caller must not use the filename or
    Content-Type as evidence: they only describe what the client claims.
    """
    if not file_bytes:
        raise OcrEmptyTextError("Uploaded file is empty.")

    if file_bytes.startswith(_PDF_MAGIC):
        return "pdf"
    if file_bytes.startswith(_PNG_MAGIC):
        return "png"
    if file_bytes.startswith(_JPEG_MAGIC):
        return "jpeg"
    if file_bytes.startswith(_TIFF_LE_MAGIC) or file_bytes.startswith(_TIFF_BE_MAGIC):
        return "tiff"
    if len(file_bytes) >= 12 and file_bytes[:4] == b"RIFF" and file_bytes[8:12] == b"WEBP":
        return "webp"

    raise OcrUnsupportedFileError(
        "Unsupported file format. Upload a PDF, PNG, JPEG, WEBP or TIFF document."
    )


@dataclass
class ExtractionResult:
    output: OcrOutput
    engine_used: str
    pages_processed: int
    page_line_counts: list[int]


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


def missing_tesseract_langs() -> list[str]:
    """Requested languages that Tesseract cannot actually load.

    Empty is the only healthy value. A non-empty list means OCR will silently run
    with a reduced language set — an Arabic prescription read with the English
    model produces plausible-looking garbage, which is worse than an error.
    """
    available = set(get_available_tesseract_langs())
    requested = [l.strip() for l in settings.tesseract_langs.split("+") if l.strip()]
    return [lang for lang in requested if lang not in available]


_lang_warning_emitted = False


def warn_once_about_missing_langs() -> None:
    """Log the reduced-language condition once per process, not per document."""
    global _lang_warning_emitted
    if _lang_warning_emitted:
        return

    missing = missing_tesseract_langs()
    if not missing:
        return

    _lang_warning_emitted = True
    log_event(
        "ocr.language_unavailable",
        requested=settings.tesseract_langs,
        missing=missing,
        available=sorted(get_available_tesseract_langs()),
        resolved=_resolve_tesseract_lang(),
        hint="Set TESSDATA_PREFIX to a directory containing the traineddata files.",
    )


def _tesseract_extract_lines(pil_img: Image.Image) -> list[str]:
    """Run Tesseract and reconstruct ordered lines (preserving table rows)."""
    if not _find_tesseract_cmd():
        raise RuntimeError(
            "Tesseract OCR غير مثبت على الجهاز أو غير موجود في PATH. "
            "ثبّت Tesseract OCR (مع حزمة اللغة العربية ara)، "
            "أو اطلب صراحةً engine=gemini مع إعداد GEMINI_API_KEY."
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
            "ثبّت Tesseract OCR (مع حزمة اللغة العربية ara)، "
            "أو اطلب صراحةً engine=gemini مع إعداد GEMINI_API_KEY."
        ) from exc

    # Group tokens by line and keep Tesseract's logical order within each line.
    # Sorting by the x coordinate reverses Arabic and can shift embedded numbers.
    line_buckets: dict[tuple[int, int, int], list[str]] = {}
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
        line_buckets.setdefault(key, []).append(word)

    lines = [" ".join(line_buckets[key]) for key in sorted(line_buckets)]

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
        f"{settings.gemini_model}:generateContent"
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
            resp = client.post(url, json=payload, headers={"x-goog-api-key": settings.gemini_api_key})
            resp.raise_for_status()
            body = resp.json()

        text_resp = body["candidates"][0]["content"]["parts"][0]["text"]
        parsed = json.loads(text_resp)
    except httpx.HTTPStatusError as exc:
        raise RuntimeError(
            f"Gemini API error ({exc.response.status_code})."
        ) from exc
    except Exception as exc:
        raise RuntimeError("Gemini Vision request failed.") from exc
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
            # F3: the model's string is never forwarded verbatim. Try the
            # bilingual extractor first, then accept only ISO / day-first forms;
            # anything else becomes None so it cannot become a doc_date
            # candidate downstream.
            extracted_date = normalise_iso_date(extract_document_date(date_str) or date_str)
    return lines, doc_type, extracted_date


def _assert_page_budget(page_count: int, max_pages: int) -> None:
    """Reject an over-long document before any page is rendered or OCR'd.

    A 500-page PDF at 220 DPI is roughly 500 full-page RGB bitmaps resident at
    once; that exhausts memory long before the text-length check is reachable.
    """
    if page_count > max_pages:
        raise OcrTextTooLargeError(
            f"Document has {page_count} pages, which exceeds the {max_pages}-page limit. "
            "Split the document and upload the relevant pages."
        )


def _extract_digital_pdf_pages(file_bytes: bytes, max_pages: int) -> list[list[str]]:
    """Extract each page separately. Empty or visually ordered Arabic pages need OCR."""
    pages: list[list[str]] = []
    with pdfplumber.open(io.BytesIO(file_bytes)) as pdf:
        _assert_page_budget(len(pdf.pages), max_pages)
        for page in pdf.pages:
            text = page.extract_text(layout=False) or ""
            # Arabic presentation forms are visual glyph sequences, not reliable
            # logical reading order. Re-read the rendered page locally instead.
            visual_arabic = any("\ufb50" <= c <= "\ufdff" or "\ufe70" <= c <= "\ufeff" for c in text)
            pages.append([] if visual_arabic else [line.strip() for line in text.splitlines() if line.strip()])
    return pages


def _render_pdf_to_images(file_bytes: bytes, dpi: int, max_pages: int) -> list[Image.Image]:
    """Render PDF pages to PIL images using pypdfium2."""
    doc = pdfium.PdfDocument(file_bytes)
    # Check the budget before rendering: the cost is per page, so a limit
    # enforced afterwards would already have paid it.
    _assert_page_budget(len(doc), max_pages)
    scale = dpi / 72.0
    images: list[Image.Image] = []
    for i in range(len(doc)):
        page = doc[i]
        bitmap = page.render(scale=scale)
        images.append(bitmap.to_pil())
    return images


def extract_document(
    file_bytes: bytes,
    filename: str = "",
    content_type: str = "",
    engine: Optional[str] = None,
    max_pages: Optional[int] = None,
) -> ExtractionResult:
    """Main OCR entry point returning a contract-validated OcrOutput.

    ``filename`` and ``content_type`` are accepted for backwards compatibility
    but are **not** used to decide the file type; :func:`detect_file_kind`
    classifies by magic bytes.

    Multi-page semantics: ``detected_doc_type`` and ``extracted_date`` take the
    **first non-null value across pages**. That is deliberate — a report's date
    and type belong to the document, not to whichever page happened to be OCR'd
    last — but it means a later page cannot correct an earlier wrong guess.
    """
    if not file_bytes:
        raise OcrEmptyTextError("Uploaded file is empty.")

    kind = detect_file_kind(file_bytes)

    # A missing language pack is invisible in the output: Arabic read with the
    # English model yields plausible-looking garbage. Surface it once per process.
    warn_once_about_missing_langs()

    selected_engine = (engine or settings.ocr_engine or "tesseract").strip().lower()
    if selected_engine not in {"auto", "tesseract", "gemini"}:
        raise OcrUnsupportedFileError(
            f"Unsupported OCR engine '{selected_engine}'. Allowed values: auto, tesseract, gemini."
        )

    # D6: Gemini is opt-in per request only. "auto" resolves to Tesseract so a
    # stray GEMINI_API_KEY in the environment can never cause patient documents
    # to be uploaded to a third party implicitly.
    if selected_engine == "gemini":
        if not settings.gemini_api_key:
            raise RuntimeError(
                "engine=gemini was requested but GEMINI_API_KEY is not configured."
            )
        use_gemini = True
    else:
        use_gemini = False

    page_budget = max_pages if max_pages is not None else settings.max_pdf_pages

    extracted_pages: list[list[str]] = []
    gemini_type: Optional[str] = None
    gemini_date: Optional[str] = None
    pages_processed = 1
    engine_used = "tesseract"

    if kind == "pdf":
        # Step 1: Try fast digital PDF extraction first (unless gemini was forced)
        try:
            digital_pages = _extract_digital_pdf_pages(file_bytes, page_budget)
            pages_processed = len(digital_pages)
        except OcrTextTooLargeError:
            raise
        except Exception as exc:
            raise OcrUnsupportedFileError(f"Could not read PDF file: {exc}") from exc

        if digital_pages and all(digital_pages) and not use_gemini:
            extracted_pages = digital_pages
            engine_used = "pdfplumber_digital"
        else:
            # Step 2: Scanned PDF -> render pages and run image OCR
            try:
                images = _render_pdf_to_images(file_bytes, dpi=settings.pdf_render_dpi, max_pages=page_budget)
            except OcrTextTooLargeError:
                raise
            except Exception as exc:
                raise OcrUnsupportedFileError(f"Could not render PDF pages: {exc}") from exc
            pages_processed = len(images)
            engine_used = "gemini_vision" if use_gemini else "tesseract_pdf_ocr"
            for index, img in enumerate(images):
                if use_gemini:
                    lines, g_type, g_date = _gemini_extract_lines(img)
                    extracted_pages.append(lines)
                    # First non-null wins across pages (see docstring).
                    gemini_type = gemini_type or g_type
                    gemini_date = gemini_date or g_date
                elif digital_pages[index]:
                    extracted_pages.append(digital_pages[index])
                else:
                    extracted_pages.append(_tesseract_extract_lines(img))
    else:
        try:
            pil_img = Image.open(io.BytesIO(file_bytes))
            pil_img.load()
        except Exception as exc:
            raise OcrUnsupportedFileError(f"Unsupported or corrupted image file: {exc}") from exc

        if use_gemini:
            engine_used = "gemini_vision"
            lines, gemini_type, gemini_date = _gemini_extract_lines(pil_img)
            extracted_pages = [lines]
        else:
            engine_used = "tesseract"
            extracted_pages = [_tesseract_extract_lines(pil_img)]

    all_lines = [line for page in extracted_pages for line in page]
    raw_before_clean = "\n".join(all_lines).strip()

    # Contract validation: raw_text must be >= 1 non-whitespace char and <= 100,000 chars
    if not raw_before_clean:
        raise OcrEmptyTextError("No readable text could be extracted from the document.")

    detected_type = gemini_type or detect_document_type(raw_before_clean)
    extracted_date = gemini_date or extract_document_date(raw_before_clean, all_lines)

    cleaned_pages = [clean_and_organize_lines(page, doc_type=detected_type) for page in extracted_pages]
    cleaned_lines = [line for page in cleaned_pages for line in page]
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
        page_line_counts=[len(page) for page in cleaned_pages],
    )
