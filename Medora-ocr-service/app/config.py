"""Application configuration loaded from environment variables.

Security posture (see OCR_INTEGRATION_ACTION_PLAN.md §1.4 / P1):

* ``CAREOS_API_KEY`` is **mandatory**. The service refuses to start without it.
  Before this change an empty key silently disabled authentication on
  ``POST /ocr/extract`` (defect S1), which meant anyone who could reach the port
  could OCR arbitrary documents.
* ``APP_ENV`` defaults to ``production``. The browser test UI and the ``/static``
  mount are only available when it is explicitly ``development`` (defect S3).
* ``OCR_ENGINE`` defaults to ``tesseract``. ``auto`` no longer selects Gemini,
  because that would send patient documents to a third party without an explicit
  per-request opt-in (decision D6, defect S7).
"""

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


class ConfigurationError(RuntimeError):
    """Raised at import time when the service cannot start safely."""


def _csv_tuple(raw: str) -> tuple[str, ...]:
    return tuple(part.strip() for part in raw.split(",") if part.strip())


@dataclass(frozen=True)
class Settings:
    app_name: str = "CareOS Medical OCR Service"
    app_version: str = "1.1.0"

    # "development" enables the browser test UI; anything else is production-safe.
    app_env: str = os.getenv("APP_ENV", "production").strip().lower()

    # OCR engine: "tesseract" | "gemini" | "auto".
    # "auto" resolves to tesseract. Gemini is only ever used when a request
    # explicitly asks for it — never implicitly (D6).
    ocr_engine: str = os.getenv("OCR_ENGINE", "tesseract").strip().lower()
    # Tesseract languages (tries ara+eng first, falls back to available langs)
    tesseract_langs: str = os.getenv("TESSERACT_LANGS", "ara+eng").strip()
    # Optional Gemini Vision API key. Only used for explicit engine=gemini.
    gemini_api_key: str = os.getenv("GEMINI_API_KEY", "").strip()
    gemini_model: str = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite").strip()

    # Mandatory shared secret for X-API-Key. Enforced by _validate().
    api_key: str = os.getenv("CAREOS_API_KEY", "").strip()

    # Optional downstream RAG ingest URL (contract tester only, not a production hop)
    rag_ingest_url: str = os.getenv("RAG_INGEST_URL", "").strip()

    # CORS: explicit allowlist. Empty means "no browser client is allowed",
    # which is correct because only Backend/ calls this service.
    cors_allow_origins: tuple[str, ...] = _csv_tuple(os.getenv("CORS_ALLOW_ORIGINS", ""))

    # Contract limits
    max_text_length: int = 100_000
    max_upload_mb: int = int(os.getenv("MAX_UPLOAD_MB", "20"))
    max_pdf_pages: int = int(os.getenv("MAX_PDF_PAGES", "50"))
    pdf_render_dpi: int = int(os.getenv("PDF_RENDER_DPI", "220"))

    # Per-caller sliding window. OCR is CPU-bound or credit-billed, so an
    # unthrottled endpoint is a resource-exhaustion vector (defect S4).
    rate_limit_per_minute: int = int(os.getenv("RATE_LIMIT_PER_MINUTE", "30"))

    @property
    def is_development(self) -> bool:
        return self.app_env == "development"

    @property
    def max_upload_bytes(self) -> int:
        return self.max_upload_mb * 1024 * 1024


def _validate(settings: Settings) -> None:
    """Fail fast, with an actionable message, on unsafe configuration."""
    problems: list[str] = []

    if not settings.api_key:
        problems.append(
            "CAREOS_API_KEY is required. Generate one (for example "
            "`python -c \"import secrets; print(secrets.token_urlsafe(32))\"`) "
            "and set it in Medora-ocr-service/.env. The service will not start "
            "without it because /ocr/extract would otherwise be unauthenticated."
        )

    if settings.ocr_engine not in {"auto", "tesseract", "gemini"}:
        problems.append(
            f"OCR_ENGINE must be one of auto, tesseract, gemini (got '{settings.ocr_engine}')."
        )

    if settings.max_upload_mb <= 0:
        problems.append("MAX_UPLOAD_MB must be greater than 0.")

    if settings.max_pdf_pages <= 0:
        problems.append("MAX_PDF_PAGES must be greater than 0.")

    if settings.rate_limit_per_minute <= 0:
        problems.append("RATE_LIMIT_PER_MINUTE must be greater than 0.")

    if settings.app_env not in {"development", "production"}:
        problems.append(
            f"APP_ENV must be 'development' or 'production' (got '{settings.app_env}')."
        )

    if problems:
        raise ConfigurationError(
            "Medora OCR service cannot start:\n  - " + "\n  - ".join(problems)
        )


settings = Settings()
_validate(settings)
