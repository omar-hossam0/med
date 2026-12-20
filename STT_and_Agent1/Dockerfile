# syntax=docker/dockerfile:1
# =============================================================================
# Medora — Agent 1 / Transcription pipeline (FastAPI)
# Build context: STT_and_Agent1/    dockerfile: Dockerfile
#
# Default STT_PROVIDER=remote_gpu expects a Colab/cloud Whisper endpoint via
# REMOTE_STT_URL; transcription is blocked until that URL is configured. The
# local model (faster-whisper) is an optional extra and is not baked in.
# =============================================================================

FROM python:3.12-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /app

COPY requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt

# agent_1/ sits next to stt_pipeline/ and is imported via the repo-root path.
COPY . .

RUN useradd --uid 1001 --create-home --shell /usr/sbin/nologin medora \
    && mkdir -p /app/data \
    && chown -R medora:medora /app

ENV HOME=/home/medora \
    DATABASE_URL=sqlite:////app/data/careos_agent1.db

WORKDIR /app/stt_pipeline
USER medora

EXPOSE 8003

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=5 \
  CMD python -c "import sys,urllib.request; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8003/health', timeout=4).status==200 else 1)"

CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8003"]

FROM base AS dev
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8003", "--reload", "--reload-dir", "/app/stt_pipeline", "--reload-dir", "/app/agent_1"]

FROM base AS production
