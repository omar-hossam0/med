"""FastAPI application for the CareOS Medical OCR Service + RAG Contract Tester."""

from __future__ import annotations

from pathlib import Path
from typing import Optional

import httpx
from fastapi import FastAPI, File, Form, Header, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.config import settings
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
    extract_document,
    get_available_tesseract_langs,
)

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description=(
        "Medical document OCR service strictly implementing the CareOS OCR <-> RAG "
        "integration contract (OcrOutput & IngestRequest)."
    ),
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    """Return 400 invalid_request on contract schema violations (per CareOS spec)."""
    return JSONResponse(
        status_code=400,
        content={
            "error": "invalid_request",
            "detail": str(exc.errors()),
        },
    )


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Ensure unexpected server errors always return JSON instead of plain-text 500."""
    return JSONResponse(
        status_code=500,
        content={
            "error": "internal_error",
            "detail": str(exc) or exc.__class__.__name__,
        },
    )


def _unauthorized_response(detail: str) -> JSONResponse:
    return JSONResponse(
        status_code=401,
        content={"error": "unauthorized", "detail": detail},
    )


def _check_api_key(x_api_key: Optional[str]) -> Optional[JSONResponse]:
    """Enforce X-API-Key header when CAREOS_API_KEY is configured."""
    if settings.api_key and x_api_key != settings.api_key:
        return _unauthorized_response("Missing or invalid X-API-Key header.")
    return None


@app.get("/", include_in_schema=False)
async def serve_frontend() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/health")
async def health() -> dict:
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "default_engine": settings.ocr_engine,
        "gemini_configured": bool(settings.gemini_api_key),
        "tesseract_langs": get_available_tesseract_langs(),
        "api_key_required": bool(settings.api_key),
        "rag_ingest_url_configured": bool(settings.rag_ingest_url),
    }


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

    file_bytes = await file.read()
    max_bytes = settings.max_upload_mb * 1024 * 1024
    if len(file_bytes) > max_bytes:
        return JSONResponse(
            status_code=413,
            content={
                "error": "text_too_large",
                "detail": f"File exceeds maximum allowed size of {settings.max_upload_mb} MB.",
            },
        )

    try:
        result = extract_document(
            file_bytes=file_bytes,
            filename=file.filename or "",
            content_type=file.content_type or "",
            engine=engine,
        )
    except OcrEmptyTextError as exc:
        return JSONResponse(
            status_code=400,
            content={"error": "empty_text", "detail": str(exc)},
        )
    except OcrTextTooLargeError as exc:
        return JSONResponse(
            status_code=413,
            content={"error": "text_too_large", "detail": str(exc)},
        )
    except OcrUnsupportedFileError as exc:
        return JSONResponse(
            status_code=400,
            content={"error": "invalid_request", "detail": str(exc)},
        )
    except RuntimeError as exc:
        return JSONResponse(
            status_code=400,
            content={"error": "invalid_request", "detail": str(exc)},
        )

    return JSONResponse(
        status_code=200,
        content=dump_model(result.output),
        headers={
            "X-OCR-Engine": result.engine_used,
            "X-OCR-Pages": str(result.pages_processed),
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

    - Requires X-API-Key header (returns 401 unauthorized if missing when key is configured,
      or if header is completely absent).
    - Validates raw_text non-empty (400 empty_text) and <= 100,000 chars (413 text_too_large).
    - Returns 202 Accepted {"document_id": "...", "status": "processing"}.
    - If RAG_INGEST_URL is configured, forwards the validated request to the real RAG service.
    """
    expected_key = settings.api_key
    if expected_key:
        if x_api_key != expected_key:
            return JSONResponse(
                status_code=401,
                content={"error": "unauthorized", "detail": "Invalid or missing X-API-Key."},
            )
    elif not x_api_key or not x_api_key.strip():
        return JSONResponse(
            status_code=401,
            content={"error": "unauthorized", "detail": "X-API-Key header is required."},
        )

    if payload.ocr_output is not None:
        raw = payload.ocr_output.raw_text
        if not raw or not raw.strip():
            return JSONResponse(
                status_code=400,
                content={"error": "empty_text", "detail": "ocr_output.raw_text must not be empty or whitespace."},
            )
        if len(raw) > MAX_RAW_TEXT_CHARS:
            return JSONResponse(
                status_code=413,
                content={
                    "error": "text_too_large",
                    "detail": f"ocr_output.raw_text exceeds {MAX_RAW_TEXT_CHARS} characters.",
                },
            )

    # Optional forwarding to real CareOS RAG endpoint
    if settings.rag_ingest_url:
        try:
            async with httpx.AsyncClient(timeout=30.0) as client:
                upstream = await client.post(
                    settings.rag_ingest_url,
                    json=dump_model(payload),
                    headers={"X-API-Key": x_api_key or ""},
                )
        except httpx.RequestError as exc:
            return JSONResponse(
                status_code=502,
                content={"error": "upstream_unreachable", "detail": f"Could not reach RAG_INGEST_URL: {exc}"},
            )
        try:
            upstream_body = upstream.json()
        except ValueError:
            upstream_body = {"error": f"upstream_http_{upstream.status_code}", "detail": upstream.text[:500]}
        return JSONResponse(status_code=upstream.status_code, content=upstream_body)

    return JSONResponse(
        status_code=202,
        content=dump_model(IngestAcceptedResponse(
            document_id=payload.document_id,
            status="processing",
        )),
    )


if STATIC_DIR.exists():
    app.mount("/static", StaticFiles(directory=str(STATIC_DIR)), name="static")
