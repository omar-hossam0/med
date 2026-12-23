"""FastAPI application for the CareOS Medical OCR Service + RAG Contract Tester.

Hardening changes (OCR_INTEGRATION_ACTION_PLAN.md P1):

* ``X-API-Key`` is **always** required on ``/ocr/extract`` and ``/rag/ingest``;
  the service will not start without ``CAREOS_API_KEY`` (S1).
* CORS uses an explicit allowlist with no credentials (S2).
* The browser test UI exists only when ``APP_ENV=development`` (S3).
* Per-caller sliding-window rate limiting (S4).
* Every request gets a sanitised ``X-Request-ID`` and one structured log line;
  document content is never logged (S5).
* Uploads are read in chunks and abort at the limit, and an oversize declared
  ``Content-Length`` is rejected before the multipart parser runs (S9).
* Errors return a generic message; the detail is logged server-side (S8).
"""

from __future__ import annotations

import secrets
import time
from pathlib import Path
from typing import Optional

import httpx
from fastapi import FastAPI, File, Form, Header, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.api.ratelimit import SlidingWindowLimiter, caller_key
from app.config import settings
from app.logging_config import (
    REQUEST_ID_HEADER,
    log_event,
    logger,
    sanitise_request_id,
    set_request_id,
)
from app.schemas import (
    IngestAcceptedResponse,
    IngestRequest,
    MAX_RAW_TEXT_CHARS,
    OcrOutput,
    dump_model,
)
from app.services.ocr_engine import (
    OcrEmptyTextError,
    OcrTextTooLargeError,
    OcrUnsupportedFileError,
    detect_file_kind,
    extract_document,
    get_available_tesseract_langs,
    missing_tesseract_langs,
)

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"

# Multipart framing is a few hundred bytes; allow a small margin so a
# legitimate 20 MB file is not rejected for its boundary overhead.
_MULTIPART_OVERHEAD_BYTES = 1024 * 1024
_CHUNK_SIZE = 1024 * 1024

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "Medical document OCR service strictly implementing the CareOS OCR <-> RAG "
        "integration contract (OcrOutput & IngestRequest)."
    ),
)

# S2: an explicit allowlist, and no credentials — the browser is not a client of
# this service; Backend/ is, and server-to-server calls send no Origin header.
if settings.cors_allow_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(settings.cors_allow_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["X-API-Key", REQUEST_ID_HEADER, "Content-Type"],
        expose_headers=[REQUEST_ID_HEADER, "X-OCR-Engine", "X-OCR-Pages", "X-OCR-Page-Lines"],
    )

limiter = SlidingWindowLimiter(settings.rate_limit_per_minute)


def _error(status_code: int, code: str, detail: str, headers: Optional[dict] = None) -> JSONResponse:
    return JSONResponse(status_code=status_code, content={"error": code, "detail": detail}, headers=headers)


def _safe_validation_errors(exc: RequestValidationError) -> list[dict]:
    """Strip submitted values from validation errors.

    Pydantic echoes the offending input in each error. For ``IngestRequest`` that
    input can be ``ocr_output.raw_text`` — clinical content — so only the
    location, message and type are returned.
    """
    safe: list[dict] = []
    for item in exc.errors():
        safe.append(
            {
                "loc": [str(part) for part in item.get("loc", ())],
                "msg": item.get("msg", "invalid value"),
                "type": item.get("type", "value_error"),
            }
        )
    return safe


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    """Return 400 invalid_request on contract schema violations (per CareOS spec)."""
    log_event("ocr.validation_failed", path=request.url.path, error_count=len(exc.errors()))
    return JSONResponse(
        status_code=400,
        content={"error": "invalid_request", "detail": _safe_validation_errors(exc)},
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Log the detail internally; return a generic message (S8).

    Returning ``str(exc)`` leaked filesystem paths, library versions and
    upstream response bodies to the caller.
    """
    logger.exception("ocr.unhandled_error", extra={"extra_fields": {"path": request.url.path}})
    return JSONResponse(
        status_code=500,
        content={"error": "internal_error", "detail": "An unexpected error occurred while processing the request."},
    )


def _unauthorized_response(detail: str) -> JSONResponse:
    return _error(401, "unauthorized", detail)


def _check_api_key(x_api_key: Optional[str]) -> Optional[JSONResponse]:
    """Enforce X-API-Key. Always required — there is no unauthenticated branch."""
    if not x_api_key or not secrets.compare_digest(x_api_key, settings.api_key):
        return _unauthorized_response("Missing or invalid X-API-Key header.")
    return None


@app.middleware("http")
async def request_context_middleware(request: Request, call_next):
    """Correlation id, early body-size rejection, rate limiting, authentication."""
    request_id = sanitise_request_id(request.headers.get(REQUEST_ID_HEADER))
    set_request_id(request_id)
    started = time.perf_counter()

    path = request.url.path

    # S9: reject a declared oversize body before Starlette parses the multipart
    # form. Without this the whole body is spooled before the endpoint can look
    # at its length.
    if request.method == "POST" and path == "/ocr/extract":
        declared = request.headers.get("content-length")
        if declared and declared.isdigit():
            if int(declared) > settings.max_upload_bytes + _MULTIPART_OVERHEAD_BYTES:
                log_event(
                    "ocr.rejected_oversize_declared",
                    path=path,
                    declared_bytes=int(declared),
                    limit_bytes=settings.max_upload_bytes,
                )
                return _error(
                    413,
                    "text_too_large",
                    f"File exceeds maximum allowed size of {settings.max_upload_mb} MB.",
                    headers={REQUEST_ID_HEADER: request_id},
                )

        decision = limiter.check(
            caller_key(request.headers.get("X-API-Key"), request.client.host if request.client else None)
        )
        if not decision.allowed:
            log_event("ocr.rate_limited", path=path, retry_after_seconds=decision.retry_after_seconds)
            return _error(
                429,
                "rate_limited",
                "Too many requests. Please retry shortly.",
                headers={
                    REQUEST_ID_HEADER: request_id,
                    "Retry-After": str(decision.retry_after_seconds),
                },
            )

    # Authentication is enforced here, before routing and therefore before any
    # body validation. Checking inside the handler instead meant a request with
    # no form fields returned 400 (validation) rather than 401 (unauthenticated),
    # so an anonymous caller could probe the endpoint without a key.
    if path.startswith(("/ocr/", "/rag/")):
        supplied = request.headers.get("X-API-Key")
        if not supplied or not secrets.compare_digest(supplied, settings.api_key):
            log_event("ocr.unauthorized", path=path)
            return _error(
                401,
                "unauthorized",
                "Missing or invalid X-API-Key header.",
                headers={REQUEST_ID_HEADER: request_id},
            )

    response = await call_next(request)
    duration_ms = round((time.perf_counter() - started) * 1000, 1)
    response.headers[REQUEST_ID_HEADER] = request_id

    # Metrics only. Never the body, the filename or any extracted text.
    log_event(
        "ocr.request",
        method=request.method,
        path=path,
        status=response.status_code,
        duration_ms=duration_ms,
    )
    return response


if settings.is_development:

    @app.get("/", include_in_schema=False)
    async def serve_frontend() -> FileResponse:
        return FileResponse(STATIC_DIR / "index.html")


@app.get("/health")
async def health() -> dict:
    missing_langs = missing_tesseract_langs()
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "app_env": settings.app_env,
        "default_engine": settings.ocr_engine,
        "gemini_configured": bool(settings.gemini_api_key),
        "tesseract_langs": get_available_tesseract_langs(),
        # A non-empty missing list means OCR is silently running with fewer
        # languages than configured — Arabic read by the English model produces
        # plausible garbage, so this must be visible without reading logs.
        "tesseract_langs_requested": [
            lang.strip() for lang in settings.tesseract_langs.split("+") if lang.strip()
        ],
        "tesseract_langs_missing": missing_langs,
        "tesseract_degraded": bool(missing_langs),
        "api_key_required": True,
        "rag_ingest_url_configured": bool(settings.rag_ingest_url),
        "max_upload_mb": settings.max_upload_mb,
        "max_pdf_pages": settings.max_pdf_pages,
    }


async def _read_upload_limited(upload: UploadFile, max_bytes: int) -> bytes:
    """Read at most ``max_bytes`` and abort as soon as the limit is crossed.

    ``await upload.read()`` buffered the entire body and only then compared its
    length, so concurrent 20 MB uploads multiplied peak memory (S9).
    """
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await upload.read(_CHUNK_SIZE)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise OcrTextTooLargeError(
                f"File exceeds maximum allowed size of {settings.max_upload_mb} MB."
            )
        chunks.append(chunk)
    return b"".join(chunks)


@app.post(
    "/ocr/extract",
    response_model=OcrOutput,
    summary="Extract structured OcrOutput from a medical image or PDF",
)
async def ocr_extract(
    file: UploadFile = File(..., description="Medical image (PNG/JPG/WEBP/TIFF) or PDF."),
    engine: Optional[str] = Form(default=None, description="Optional override: auto | tesseract | gemini"),
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
) -> JSONResponse:
    auth_err = _check_api_key(x_api_key)
    if auth_err is not None:
        return auth_err

    started = time.perf_counter()

    try:
        file_bytes = await _read_upload_limited(file, settings.max_upload_bytes)
    except OcrTextTooLargeError as exc:
        log_event("ocr.rejected_oversize_stream", declared_filename_present=bool(file.filename))
        return _error(413, "text_too_large", str(exc))

    # Validate the bytes, not the client's claim about them.
    try:
        kind = detect_file_kind(file_bytes)
    except OcrEmptyTextError as exc:
        return _error(400, "empty_text", str(exc))
    except OcrUnsupportedFileError as exc:
        log_event("ocr.rejected_format", byte_length=len(file_bytes))
        return _error(400, "invalid_request", str(exc))

    try:
        result = extract_document(
            file_bytes=file_bytes,
            filename=file.filename or "",
            content_type=file.content_type or "",
            engine=engine,
            max_pages=settings.max_pdf_pages,
        )
    except OcrEmptyTextError as exc:
        return _error(400, "empty_text", str(exc))
    except OcrTextTooLargeError as exc:
        return _error(413, "text_too_large", str(exc))
    except OcrUnsupportedFileError as exc:
        return _error(400, "invalid_request", str(exc))
    except RuntimeError as exc:
        # Engine-level failures (missing Tesseract, Gemini misconfiguration).
        # The message is safe to return: it names the missing dependency, not a
        # path or an upstream body.
        #
        # 503, not 400: the uploaded file is fine, the SERVICE cannot read it.
        # A 400/invalid_request made the Backend tell the patient their document
        # was damaged or unsupported, which is both false and non-retryable.
        log_event("ocr.engine_error", engine=engine or settings.ocr_engine, error_type=type(exc).__name__)
        return _error(503, "engine_unavailable", str(exc))

    log_event(
        "ocr.extracted",
        kind=kind,
        engine_used=result.engine_used,
        pages=result.pages_processed,
        raw_text_length=len(result.output.raw_text),
        duration_ms=round((time.perf_counter() - started) * 1000, 1),
    )

    return JSONResponse(
        status_code=200,
        content=dump_model(result.output),
        headers={
            "X-OCR-Engine": result.engine_used,
            "X-OCR-Pages": str(result.pages_processed),
            "X-OCR-Page-Lines": ",".join(str(count) for count in result.page_line_counts),
        },
    )


@app.post(
    "/rag/ingest",
    status_code=202,
    response_model=IngestAcceptedResponse,
    summary="CareOS RAG Ingest contract validator / local simulator (or forwarder)",
)
async def rag_ingest(
    payload: IngestRequest,
    x_api_key: Optional[str] = Header(default=None, alias="X-API-Key"),
) -> JSONResponse:
    """Validates the full IngestRequest contract exactly as specified in the CareOS PDF.

    - Requires X-API-Key (always, since the service refuses to start without one).
    - Validates raw_text non-empty (400 empty_text) and <= 100,000 chars (413 text_too_large).
    - Returns 202 Accepted {"document_id": "...", "status": "processing"}.
    - If RAG_INGEST_URL is configured, forwards the validated request to the real RAG service.

    NOTE: this endpoint cannot express ``session_report`` (F2). Report 2 must be
    sent to midecalRag directly by Backend/; this route is a contract tester only.
    """
    auth_err = _check_api_key(x_api_key)
    if auth_err is not None:
        return auth_err

    if payload.ocr_output is not None:
        raw = payload.ocr_output.raw_text
        if not raw or not raw.strip():
            return _error(400, "empty_text", "ocr_output.raw_text must not be empty or whitespace.")
        if len(raw) > MAX_RAW_TEXT_CHARS:
            return _error(
                413,
                "text_too_large",
                f"ocr_output.raw_text exceeds {MAX_RAW_TEXT_CHARS} characters.",
            )

    # Optional forwarding to the real RAG endpoint. Not a production hop: this
    # service is a contract tester, and forwarding here would put two services
    # between Backend/ and the source of truth.
    if settings.rag_ingest_url:
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                upstream = await client.post(
                    settings.rag_ingest_url,
                    json=dump_model(payload),
                    headers={"X-API-Key": x_api_key or ""},
                )
        except httpx.RequestError as exc:
            logger.warning(
                "ocr.rag_forward_unreachable",
                extra={"extra_fields": {"error_type": type(exc).__name__}},
            )
            return _error(502, "upstream_unreachable", "Could not reach the configured RAG ingest URL.")
        try:
            upstream_body = upstream.json()
        except ValueError:
            upstream_body = {
                "error": f"upstream_http_{upstream.status_code}",
                "detail": "Upstream returned a non-JSON response.",
            }
        return JSONResponse(status_code=upstream.status_code, content=upstream_body)

    return JSONResponse(
        status_code=202,
        content=dump_model(IngestAcceptedResponse(
            document_id=payload.document_id,
            status="processing",
        )),
    )


# S3: the unauthenticated upload UI must not exist outside local development.
if settings.is_development and STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
