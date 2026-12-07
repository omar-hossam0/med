"""Application configuration loaded from environment variables."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path


def _load_dotenv() -> None:
    """Populate os.environ from a local .env file if present (without overriding existing vars)."""
    env_path = Path(__file__).resolve().parent.parent / ".env"
    if not env_path.is_file():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key:
            os.environ.setdefault(key, value)


_load_dotenv()


@dataclass(frozen=True)
class Settings:
    app_name: str = "CareOS Medical OCR Service"
    app_version: str = "1.0.0"
    # OCR engine: "auto" | "tesseract" | "gemini"
    ocr_engine: str = os.getenv("OCR_ENGINE", "auto").strip().lower()
    # Tesseract languages (tries ara+eng first, falls back to available langs)
    tesseract_langs: str = os.getenv("TESSERACT_LANGS", "ara+eng").strip()
    # Optional Gemini Vision API key for high-accuracy Arabic/handwritten medical OCR
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "").strip()
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()
    # Optional API key for X-API-Key header validation on /ocr/extract and /rag/ingest
    api_key: str = os.getenv("CAREOS_API_KEY", "").strip()
    # Optional downstream CareOS RAG ingest URL (if set, /rag/forward can forward real requests)
    rag_ingest_url: str = os.getenv("RAG_INGEST_URL", "").strip()
    # Contract limits
    max_text_length: int = 100_000
    max_upload_mb: int = int(os.getenv("MAX_UPLOAD_MB", "20"))
    pdf_render_dpi: int = int(os.getenv("PDF_RENDER_DPI", "220"))


settings = Settings()
