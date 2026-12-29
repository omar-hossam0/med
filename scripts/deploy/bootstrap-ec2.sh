#!/usr/bin/env bash
# =============================================================================
# Medora — one-time deployment host preparation (Ubuntu 24.04 on EC2).
#
#   sudo MEDORA_REPO_URL=git@github.com:<owner>/<repo>.git \
#        MEDORA_DOMAIN=medora.example.com \
#        bash scripts/deploy/bootstrap-ec2.sh
#
# Installs Docker Engine + Compose plugin, adds 2 GB swap, creates /opt/medora,
# optionally clones the repo and configures nginx + certbot as the HTTPS front for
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

if [ -n "${MEDORA_DOMAIN:-}" ]; then
  apt-get update -y
  apt-get install -y nginx certbot python3-certbot-nginx
  cat > /etc/nginx/sites-available/medora.conf <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${MEDORA_DOMAIN};

    client_max_body_size 25m;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_read_timeout 120s;
        proxy_send_timeout 120s;
    }
}
EOF
  ln -sf /etc/nginx/sites-available/medora.conf /etc/nginx/sites-enabled/medora.conf
  rm -f /etc/nginx/sites-enabled/default
  nginx -t && systemctl reload nginx || systemctl restart nginx
  if [ ! -f "/etc/letsencrypt/live/${MEDORA_DOMAIN}/fullchain.pem" ]; then
    certbot --nginx -d "${MEDORA_DOMAIN}" --non-interactive --agree-tos \
      --register-unsafely-without-email --redirect
  fi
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
