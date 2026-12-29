#!/usr/bin/env bash
# =============================================================================
# Medora — switch the public domain on the deployment host (nginx + certbot).
#
#   sudo bash scripts/deploy/set-domain.sh <domain> [duckdns-token]
#
# What it does:
#   1. When a DuckDNS token is given, points <name>.duckdns.org at this host.
#   2. Rewrites the nginx site for the new server_name (HTTP first) and reloads.
#   3. Issues a Let's Encrypt certificate for the new domain (certbot --nginx
#      --redirect) when it does not exist yet.
#   4. Sets APP_URL=https://<domain> in the host .env and recreates backend and
#      frontend so CORS / cookies use the new origin.
#   5. Verifies https://<domain>/login answers 200.
# =============================================================================
set -euo pipefail

DOMAIN="${1:?usage: set-domain.sh <domain> [duckdns-token]}"
DUCK_TOKEN="${2:-}"
APP_DIR="${MEDORA_APP_DIR:-/opt/medora}"
SITE=/etc/nginx/sites-available/medora.conf

[ "$(id -u)" -eq 0 ] || { echo "Run as root (sudo)." >&2; exit 1; }
[ -f "$APP_DIR/.env" ] || { echo "Missing $APP_DIR/.env" >&2; exit 1; }

# --- 1. DuckDNS record --------------------------------------------------------
if [ -n "$DUCK_TOKEN" ]; then
  case "$DOMAIN" in
    *.duckdns.org)
      name="${DOMAIN%.duckdns.org}"
      ip="$(curl -fsS -m 10 https://ifconfig.me)"
      answer="$(curl -fsS -m 15 "https://www.duckdns.org/update?domains=${name}&token=${DUCK_TOKEN}&ip=${ip}")"
      [ "$answer" = "OK" ] || { echo "DuckDNS update failed: $answer" >&2; exit 1; }
      echo "DuckDNS: ${DOMAIN} -> ${ip}"
      ;;
    *) echo "Not a duckdns.org domain; skipping DuckDNS update." ;;
  esac
fi

# --- 2. Wait for DNS to point at this host -----------------------------------
public_ip="$(curl -fsS -m 10 https://ifconfig.me)"
resolved=""
for _ in $(seq 1 30); do
  resolved="$(getent ahostsv4 "$DOMAIN" 2>/dev/null | awk 'NR==1{print $1}')"
  [ "$resolved" = "$public_ip" ] && break
  sleep 5
done
if [ "$resolved" != "$public_ip" ]; then
  echo "DNS for ${DOMAIN} resolves to '${resolved:-nothing}', expected ${public_ip}." >&2
  echo "Create the DuckDNS record first (or pass the token)." >&2
  exit 1
fi

# --- 3. nginx site (HTTP) ----------------------------------------------------
# Keep the previous domain as an alias so links already shared keep working
# while the new name takes over.
OLD_DOMAIN=""
if [ -f "$SITE" ]; then
  OLD_DOMAIN="$(awk '/^[[:space:]]*server_name /{for(i=2;i<=NF;i++){gsub(";","",$i); print $i}}' "$SITE" \
    | grep -v "^${DOMAIN}$" | head -n1 || true)"
fi
ALIAS=""
if [ -n "$OLD_DOMAIN" ]; then ALIAS=" ${OLD_DOMAIN}"; fi

cat > "$SITE" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${DOMAIN}${ALIAS};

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
ln -sf "$SITE" /etc/nginx/sites-enabled/medora.conf
rm -f /etc/nginx/sites-enabled/default
nginx -t
systemctl reload nginx

# --- 4. TLS certificate ------------------------------------------------------
if [ ! -f "/etc/letsencrypt/live/${DOMAIN}/fullchain.pem" ]; then
  CERT_ARGS=(-d "$DOMAIN")
  if [ -n "$OLD_DOMAIN" ]; then CERT_ARGS+=(-d "$OLD_DOMAIN"); fi
  certbot --nginx "${CERT_ARGS[@]}" --non-interactive --agree-tos \
    --register-unsafely-without-email --redirect
fi
systemctl reload nginx

# --- 5. APP_URL + recreate backend/frontend ----------------------------------
if grep -q '^APP_URL=' "$APP_DIR/.env"; then
  sed -i "s|^APP_URL=.*|APP_URL=https://${DOMAIN}|" "$APP_DIR/.env"
else
  printf 'APP_URL=https://%s\n' "$DOMAIN" >> "$APP_DIR/.env"
fi

cd "$APP_DIR"
COMPOSE=(docker compose --env-file .env --env-file .env.deploy -f compose.yaml -f compose.deploy.yaml)
"${COMPOSE[@]}" up -d --no-deps backend frontend

# --- 6. Verify ---------------------------------------------------------------
for _ in $(seq 1 20); do
  if curl -fsS -m 10 -o /dev/null "https://${DOMAIN}/login"; then
    echo "Live on https://${DOMAIN}"
    exit 0
  fi
  sleep 3
done
echo "https://${DOMAIN}/login did not answer 200." >&2
exit 1
