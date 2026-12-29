#!/usr/bin/env bash
# =============================================================================
# Medora — remote deploy (runs ON the deployment host, over SSH from deploy.yml)
#
#   bash remote-deploy.sh <commit-sha> [app-dir]
#
# Pull-only: images were built and published by CI. This script updates the
# checkout (compose/env files only), pins the immutable image tag, pulls it,
# restarts the stack, waits for readiness and rolls the tag back on failure.
# =============================================================================
set -euo pipefail

RELEASE_SHA="${1:?usage: remote-deploy.sh <commit-sha> [app-dir]}"
APP_DIR="${2:-/opt/medora}"
IMAGE_TAG="sha-${RELEASE_SHA}"

cd "$APP_DIR"

if [ ! -f .env ]; then
  echo "Missing $APP_DIR/.env (see .env.docker.example). Aborting." >&2
  exit 1
fi

if [ -f .env.deploy ] && grep -q '^IMAGE_TAG=' .env.deploy; then
  cp .env.deploy .env.deploy.prev
fi

# Compose files and env template only — never build here.
git fetch --prune origin
git checkout -q main
git merge --ff-only origin/main

# Provider/service credentials live in GitHub Secrets and are synced on every
# deploy (the workflow uploads them to $MEDORA_SECRETS_FILE). Only keys listed
# here are touched; POSTGRES_PASSWORD is deliberately excluded because it must
# keep matching the already-initialised database volume.
SECRETS_FILE="${MEDORA_SECRETS_FILE:-/tmp/medora-secrets.env}"
if [ -f "$SECRETS_FILE" ]; then
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    key="${line%%=*}"
    value="${line#*=}"
    [ -n "$value" ] || continue
    case "$key" in
      GROQ_API_KEY|GEMINI_API_KEY|OPENROUTER_API_KEY|QDRANT_API_KEY|OCR_SERVICE_API_KEY|SCHEDULER_API_KEY|AGENT_SERVICE_TOKEN|AUDIT_HASH_SALT|FIREBASE_PROJECT_ID|FIREBASE_CLIENT_EMAIL|FIREBASE_PRIVATE_KEY|MAIL_PROVIDER|MAIL_FROM|RESEND_API_KEY|SMTP_HOST|SMTP_PORT|SMTP_USER|SMTP_PASS) ;;
      *) continue ;;
    esac
    if grep -q "^${key}=" .env; then
      # ENVIRON keeps the value verbatim (awk -v would expand \n in the PEM key).
      KEY="$key" VALUE="$value" awk 'BEGIN{FS=OFS="="; k=ENVIRON["KEY"]; v=ENVIRON["VALUE"]} $1==k{print k"="v; next} {print}' .env > .env.tmp
      mv .env.tmp .env
    else
      printf '%s=%s\n' "$key" "$value" >> .env
    fi
    echo "Synced ${key} from deployment secrets."
  done < "$SECRETS_FILE"
  rm -f "$SECRETS_FILE"
  chmod 600 .env
fi

printf 'IMAGE_TAG=%s\n' "$IMAGE_TAG" > .env.deploy

COMPOSE=(docker compose --env-file .env --env-file .env.deploy -f compose.yaml -f compose.deploy.yaml)

echo "Pulling images for ${IMAGE_TAG}..."
"${COMPOSE[@]}" pull

echo "Starting stack..."
"${COMPOSE[@]}" up -d --remove-orphans

# The one-shot `migrate` service runs before the backend starts. The first boot
# also downloads the RAG embedding model (healthcheck start-period 90s), so
# allow up to ~4 minutes before declaring the release unhealthy.
ready=0
for _ in $(seq 1 80); do
  if curl -fsS http://127.0.0.1:5000/ready >/dev/null 2>&1 \
    && curl -fsS -o /dev/null http://127.0.0.1:3000/login; then
    ready=1
    break
  fi
  sleep 3
done

if [ "$ready" != "1" ]; then
  echo "Deployment ${IMAGE_TAG} failed health checks." >&2
  "${COMPOSE[@]}" ps -a || true
  "${COMPOSE[@]}" logs --no-color --tail=80 backend frontend migrate || true
  if [ -f .env.deploy.prev ]; then
    previous="$(grep '^IMAGE_TAG=' .env.deploy.prev | cut -d= -f2-)"
    if [ -n "$previous" ]; then
      echo "Rolling back to ${previous} (database migrations are not reverted)." >&2
      cp .env.deploy.prev .env.deploy
      "${COMPOSE[@]}" pull || true
      "${COMPOSE[@]}" up -d --remove-orphans || true
    fi
  fi
  exit 1
fi

echo "Deployment ${IMAGE_TAG} is live."
docker image prune -f >/dev/null || true
