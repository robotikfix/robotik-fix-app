#!/usr/bin/env bash
# Robotik AI server — one-time install on a fresh Ubuntu 22.04/24.04 VPS (run as root):
#   bash install.sh ai.yourdomain.com
# Needs: DNS A record for that address pointing at this VPS; ports 80 and 443 open.
set -euo pipefail
DOMAIN="${1:-}"; [ -n "$DOMAIN" ] || { echo "Usage: bash install.sh ai.yourdomain.com"; exit 1; }
cd "$(dirname "$0")"
if ! command -v docker >/dev/null; then curl -fsSL https://get.docker.com | sh; fi
[ -f .env ] || cp .env.example .env
sed -i "s|^AI_DOMAIN=.*|AI_DOMAIN=$DOMAIN|" .env
if grep -q "YOUR-MYGARAGE-REF\|YOUR-ANON-KEY" .env; then echo "Edit .env first: set SUPABASE_PROJECTS to your MyGarage project URL=public anon key, then run this again."; exit 1; fi
if command -v ufw >/dev/null; then ufw allow 22/tcp >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null; ufw --force enable >/dev/null; fi
docker compose up -d
echo "Downloading the AI models (about 9 GB, once)…"
for m in $(grep '^ALLOWED_MODELS=' .env | cut -d= -f2 | tr ',' ' '); do docker compose exec -T ollama ollama pull "$m"; done
sleep 5
echo; echo "Check:  curl -s -H 'Origin: https://robotikfix.github.io' https://$DOMAIN/api/tags"
echo "Then send this address to be set in the apps:  https://$DOMAIN"
