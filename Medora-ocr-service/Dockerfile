# syntax=docker/dockerfile:1
# =============================================================================
# Medora — Medical OCR service (FastAPI + Tesseract)
# Build context: Medora-ocr-service/    dockerfile: Dockerfile
# =============================================================================

FROM python:3.13-slim AS base

# Optional Debian mirror override for slow networks, e.g.
#   docker build --build-arg APT_MIRROR=mirrors.edge.kernel.org ...
ARG APT_MIRROR=
RUN if [ -n "$APT_MIRROR" ] && [ -f /etc/apt/sources.list.d/debian.sources ]; then \
      sed -i "s|^URIs: http://deb.debian.org/debian$|URIs: http://${APT_MIRROR}/debian|" /etc/apt/sources.list.d/debian.sources; \
    fi

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

# Tesseract with Arabic + English traineddata. libgl1 / libglib2.0-0 are
# required by opencv-python-headless and pypdfium2.
RUN apt-get update && apt-get install -y --no-install-recommends \
    tesseract-ocr \
    tesseract-ocr-ara \
    tesseract-ocr-eng \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

RUN useradd --uid 1001 --create-home --shell /usr/sbin/nologin medora \
    && chown -R medora:medora /app
USER medora

# 8001, not 8000: midecalRag binds 8000.
EXPOSE 8001

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD python -c "import sys,urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8001/health', timeout=4).status==200 else 1)"

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001"]

FROM base AS dev
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001", "--reload", "--reload-dir", "/app/app"]

FROM base AS production
