# syntax=docker/dockerfile:1
# =============================================================================
# Medora — Medical RAG service (FastAPI + FastEmbed + Qdrant)
# Build context: midecalRag/    dockerfile: Dockerfile
# =============================================================================

FROM python:3.12-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# libgomp1 is needed by onnxruntime (FastEmbed's inference runtime).
RUN apt-get update && apt-get install -y --no-install-recommends \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

# Pre-create the cache directory owned by the runtime user: Docker copies the
# ownership of a mount point into a fresh named volume, so the non-root user can
# write the downloaded embedding models into rag_model_cache.
RUN useradd --uid 1001 --create-home --shell /usr/sbin/nologin medora \
    && mkdir -p /app/data /home/medora/.cache \
    && chown -R medora:medora /app /home/medora

ENV HOME=/home/medora \
    DB_URL=sqlite:////app/data/rag_manifest.db

USER medora
EXPOSE 8000

# Embedding models may download on first start; a generous start period keeps
# Docker from restarting the container while it is still loading them.
HEALTHCHECK --interval=15s --timeout=5s --start-period=90s --retries=10 \
  CMD python -c "import sys,urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4).status==200 else 1)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

FROM base AS dev
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload", "--reload-dir", "/app/app"]

FROM base AS production
