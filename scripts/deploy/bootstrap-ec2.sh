#!/usr/bin/env bash
# =============================================================================
# Medora — one-time deployment host preparation (Ubuntu 24.04 on EC2).
#
#   sudo MEDORA_REPO_URL=git@github.com:<owner>/<repo>.git \
#        MEDORA_DOMAIN=medora.example.com \
#        bash scripts/deploy/bootstrap-ec2.sh
#
# Installs Docker Engine + Compose plugin, adds 2 GB swap, creates /opt/medora,
# optionally clones the repo and configures Caddy as the HTTPS front for
# 127.0.0.1:3000. Safe to re-run. Contains no secrets.
# =============================================================================
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Run as root (sudo)." >&2
  exit 1
fi

TARGET_USER="${SUDO_USER:-ubuntu}"
APP_DIR="${MEDORA_APP_DIR:-/opt/medora}"
REPO_URL="${MEDORA_REPO_URL:-}"

if ! command -v git >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y git
fi

if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker
usermod -aG docker "$TARGET_USER"

if ! swapon --show | grep -q .; then
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

mkdir -p "$APP_DIR"
chown "$TARGET_USER:$TARGET_USER" "$APP_DIR"

if [ -n "$REPO_URL" ] && [ ! -d "$APP_DIR/.git" ]; then
  sudo -u "$TARGET_USER" git clone "$REPO_URL" "$APP_DIR"
fi

if [ -n "${MEDORA_DOMAIN:-}" ] && ! command -v caddy >/dev/null 2>&1; then
  apt-get update -y
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key \
    | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt \
    > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
  cat > /etc/caddy/Caddyfile <<EOF
${MEDORA_DOMAIN} {
    encode zstd gzip
    reverse_proxy 127.0.0.1:3000
}
EOF
  systemctl reload caddy || systemctl restart caddy
fi

cat <<EOF
Bootstrap complete for ${TARGET_USER}.

Next steps:
  1. Re-login so the docker group applies, then: cd ${APP_DIR}
  2. cp .env.docker.example .env   # fill real values; APP_URL=https://<domain>
     echo 'MEDORA_IMAGE_PREFIX=ghcr.io/<owner>' >> .env
  3. docker login ghcr.io -u <owner>   # only if the packages are private (PAT: read:packages)
  4. Manual deploy:  bash scripts/deploy/remote-deploy.sh <commit-sha>
     Automatic:     push to main; CI publishes, Deploy workflow pulls.
EOF
