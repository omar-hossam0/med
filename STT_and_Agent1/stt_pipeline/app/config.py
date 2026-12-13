"""CareOS - Agent 1 (medical report generation) - runtime configuration.

Single source of truth for every knob in this slice of the project. Values are
read from environment variables, optionally seeded from a local ``.env`` file,
so the exact same module serves:

* the standalone demo in ``demo_tester/``, and
* the integration copy in ``app/`` handed to the Frontend / Backend / RAG teams.

Three deliberate design rules:

1. No machine-specific paths. Every path here is relative to the project root,
   which is derived from this file's own location.
2. Consent is *not* configurable. The "no recording without consent" rule is a
   hard guard in :mod:`app.state_guard`; there is no env flag that can switch
   it off.
3. This module must import with only the lightweight requirements installed.
   Nothing here touches ``faster_whisper`` / ``torch`` / ``soundfile``: the
   default provider is ``remote_gpu``, which is pure HTTP. The optional local
   provider is imported lazily, only when it is actually selected.

Importing this module never fails because of a missing ``.env``; configuration
that is only required at runtime is enforced by
:meth:`Settings.require_remote_stt_configured`, called by the STT factory.
"""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

# --------------------------------------------------------------------------- #
# Paths
# --------------------------------------------------------------------------- #
PROJECT_ROOT: Path = Path(__file__).resolve().parent.parent
DEFAULT_ENV_FILE: Path = PROJECT_ROOT / ".env"

# --------------------------------------------------------------------------- #
# Literal aliases (keep the config self-documenting)
# --------------------------------------------------------------------------- #
AppEnv = Literal["development", "test", "production"]
SttProvider = Literal["local", "remote_gpu"]
RagDocumentType = Literal["session_report"]

STT_PROVIDERS: tuple[str, ...] = ("local", "remote_gpu")


class Settings(BaseSettings):
    """Typed, validated view over the process environment."""

    model_config = SettingsConfigDict(
        env_file=DEFAULT_ENV_FILE,
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
        validate_default=True,
    )

    # ----------------------------------------------------------------- app --
    app_name: str = "CareOS Agent 1 - Report Generation"
    app_env: AppEnv = "development"
    debug: bool = False
    host: str = "127.0.0.1"
    port: int = Field(default=8000, ge=1, le=65_535)
    api_prefix: str = "/api/v1"
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # ------------------------------------------------------------------ db --
    database_url: str = "sqlite:///./careos_agent1.db"
    db_echo: bool = False

    # ------------------------------------------------------------- session --
    consent_version: str = "v1.2"
    document_id_prefix: str = "session"

    # ----------------------------------------------------------------- stt --
    # Default is remote_gpu: the heavy model runs on Colab, this process only
    # speaks HTTP, so the lightweight requirements.txt is enough.
    stt_provider: SttProvider = "remote_gpu"
    stt_language: str = "ar"
    stt_normalize_doses: bool = True
    stt_hotwords: str = (
        "Amlodipine,Atorvastatin,Metformin,HbA1c,CBC,Creatinine,"
        "hypertension,dyspnea,epigastric pain"
    )

    # Remote GPU STT (required when stt_provider == "remote_gpu").
    remote_stt_url: str | None = None
    remote_stt_api_key: str | None = None
    remote_stt_transcribe_path: str = "/transcribe"
    remote_stt_timeout_seconds: float = Field(default=300.0, gt=0.0)
    remote_stt_verify_ssl: bool = True

    # Optional local provider (needs the heavy extras). Unused by default.
    stt_model_size: str = "large-v3-turbo"
    stt_device: str = "cpu"
    stt_compute_type: str = "int8"
    stt_beam_size: int = Field(default=5, ge=1, le=10)
    stt_cpu_threads: int = Field(default=8, ge=1, le=64)
    stt_num_workers: int = Field(default=1, ge=1, le=8)
    stt_vad_enabled: bool = True
    stt_vad_min_silence_ms: int = Field(default=400, ge=100, le=5_000)
    stt_vad_threshold: float = Field(default=0.5, gt=0.0, lt=1.0)

    # ------------------------------------------------------ llm (agent 1) --
    llm_base_url: str = "https://api.groq.com/openai/v1"
    llm_api_key: str | None = None
    llm_model: str = "llama-3.3-70b-versatile"
    llm_temperature: float = Field(default=0.2, ge=0.0, le=2.0)
    llm_timeout_seconds: float = Field(default=120.0, gt=0.0)
    llm_max_concurrency: int = Field(default=3, ge=1, le=8)
    llm_max_retries: int = Field(default=1, ge=0, le=5)

    # ---------------------------------------------------------------- rag --
    rag_base_url: str = "http://127.0.0.1:8001"
    rag_ingest_path: str = "/rag/ingest"
    rag_api_key: str | None = None
    rag_timeout_seconds: float = Field(default=60.0, gt=0.0)
    rag_max_text_chars: int = Field(default=100_000, ge=1)
    rag_user_selected_type: RagDocumentType = "session_report"

    # ------------------------------------------------------------ storage --
    storage_dir: Path = Path("./storage")
    max_audio_size_mb: int = Field(default=200, ge=1)

    # ----------------------------------------------------------------- #
    # Validators
    # ----------------------------------------------------------------- #
    @field_validator(
        "remote_stt_url",
        "remote_stt_api_key",
        "llm_api_key",
        "rag_api_key",
        mode="before",
    )
    @classmethod
    def _blank_secret_to_none(cls, value: object) -> object:
        """An empty env var means "not configured", not "empty string"."""
        if isinstance(value, str):
            stripped = value.strip()
            return stripped.rstrip("/") or None
        return value

    @field_validator("llm_base_url", "rag_base_url", mode="before")
    @classmethod
    def _trim_base_url(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip().rstrip("/")
        return value

    @field_validator("rag_ingest_path", "remote_stt_transcribe_path", mode="after")
    @classmethod
    def _require_leading_slash(cls, value: str) -> str:
        path = value.strip()
        if not path.startswith("/"):
            path = f"/{path}"
        return path

    @field_validator("api_prefix", mode="after")
    @classmethod
    def _normalise_api_prefix(cls, value: str) -> str:
        prefix = "/" + value.strip().strip("/")
        return "" if prefix == "/" else prefix

    @field_validator("stt_provider", mode="before")
    @classmethod
    def _normalise_stt_provider(cls, value: object) -> object:
        if isinstance(value, str):
            normalised = value.strip().lower()
            if normalised not in STT_PROVIDERS:
                raise ValueError(
                    f"STT_PROVIDER must be one of {STT_PROVIDERS}, got {value!r}"
                )
            return normalised
        return value

    @model_validator(mode="after")
    def _check_cross_field_consistency(self) -> Settings:
        # A missing REMOTE_STT_URL is tolerated outside production so that the
        # package still imports (tests, CI, demo without a .env). The STT
        # factory calls require_remote_stt_configured() and fails loudly there.
        if (
            self.app_env == "production"
            and self.stt_provider == "remote_gpu"
            and not self.remote_stt_url
        ):
            raise ValueError(
                "STT_PROVIDER=remote_gpu requires REMOTE_STT_URL in production "
                "(e.g. the cloudflared/ngrok URL of the Colab GPU endpoint)."
            )
        if self.app_env == "production" and self.debug:
            raise ValueError("DEBUG must be false when APP_ENV=production.")
        if self.app_env == "production" and not self.llm_api_key:
            raise ValueError("LLM_API_KEY is required when APP_ENV=production.")
        return self

    def require_remote_stt_configured(self) -> str:
        """Return the remote STT base URL, or raise a clear configuration error."""
        if not self.remote_stt_url:
            raise ValueError(
                "STT_PROVIDER=remote_gpu requires REMOTE_STT_URL. Set it in .env "
                "to the public URL of the Colab STT server "
                "(e.g. https://<subdomain>.trycloudflare.com), or switch to "
                "STT_PROVIDER=local and install the optional STT extras."
            )
        return self.remote_stt_url

    # ----------------------------------------------------------------- #
    # Derived values
    # ----------------------------------------------------------------- #
    @property
    def cors_origin_list(self) -> list[str]:
        """Allowed browser origins as a list."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def hotword_list(self) -> list[str]:
        """STT hotwords as a list (fed to whisper's ``initial_prompt``)."""
        return [word.strip() for word in self.stt_hotwords.split(",") if word.strip()]

    @property
    def is_remote_stt(self) -> bool:
        return self.stt_provider == "remote_gpu"

    @property
    def rag_ingest_url(self) -> str:
        """Fully qualified URL of the RAG ingestion endpoint."""
        return f"{self.rag_base_url}{self.rag_ingest_path}"

    @property
    def remote_stt_endpoint(self) -> str | None:
        """Fully qualified URL of the remote STT transcribe endpoint."""
        if not self.remote_stt_url:
            return None
        return f"{self.remote_stt_url}{self.remote_stt_transcribe_path}"

    @property
    def storage_path(self) -> Path:
        """Absolute storage directory, resolved against the project root."""
        return self.storage_dir if self.storage_dir.is_absolute() else PROJECT_ROOT / self.storage_dir

    @property
    def audio_dir(self) -> Path:
        """Where consultation audio is written (never sent to an LLM)."""
        return self.storage_path / "audio"

    def ensure_storage_dirs(self) -> None:
        """Create the storage tree on first use (safe to call repeatedly)."""
        self.audio_dir.mkdir(parents=True, exist_ok=True)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return the process-wide settings singleton."""
    return Settings()


def reset_settings_cache() -> None:
    """Clear the cached settings - used by tests that patch the environment."""
    get_settings.cache_clear()


__all__ = [
    "DEFAULT_ENV_FILE",
    "PROJECT_ROOT",
    "STT_PROVIDERS",
    "Settings",
    "get_settings",
    "reset_settings_cache",
]
