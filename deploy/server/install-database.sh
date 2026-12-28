#!/bin/sh
# Robotik server: install self-hosted Supabase (database, sign-in, storage)
# at https://api.robotikfix.com, behind the existing Caddy web server.
#
# Run on the server as root:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.15.1/deploy/server/install-database.sh | sh
#
# Secrets are generated ON THE SERVER by Supabase's own setup script and stay
# in /srv/supabase/.env (readable by root only). Nothing secret is in this file.
#
# Security:
# - The database (5432/6543) and the API gateway (8000) listen on 127.0.0.1
#   only, never on the internet.
# - Caddy forwards only the public API paths (auth, rest, realtime, storage,
#   functions, graphql) from api.robotikfix.com. The Studio admin panel is not
#   reachable from the internet; open it through a Termius port forward.

set -e

DOMAIN_API="api.robotikfix.com"
APP_URL="https://mygarage.robotikfix.com"
DIR="/srv/supabase"
CADDYFILE="/srv/robotik/Caddyfile"

say() { printf '\n==> %s\n' "$1"; }

[ "$(id -u)" = "0" ] || { echo "Please run as root."; exit 1; }
command -v docker >/dev/null || { echo "Docker is not installed."; exit 1; }
[ -f "$CADDYFILE" ] || { echo "Caddy is not set up at $CADDYFILE."; exit 1; }

if [ -f "$DIR/.env" ]; then
  say "Supabase is already installed in $DIR. Nothing to do."
  echo "To see its status: cd $DIR && docker compose ps"
  exit 0
fi

apt-get install -y -qq openssl jq ca-certificates >/dev/null

say "Downloading Supabase's official self-hosting setup"
cd /srv
curl -fsSL https://raw.githubusercontent.com/supabase/supabase/master/docker/setup.sh -o /tmp/supabase-setup.sh
sh /tmp/supabase-setup.sh -y --skip-deps --project-dir supabase
rm -f /tmp/supabase-setup.sh
cd "$DIR"
chmod 600 .env

say "Setting the public addresses"
setenv() {
  if grep -q "^$1=" .env; then
    sed -i "s|^$1=.*$|$1=$2|" .env
  else
    echo "$1=$2" >> .env
  fi
}
setenv SUPABASE_PUBLIC_URL "https://$DOMAIN_API"
setenv API_EXTERNAL_URL "https://$DOMAIN_API/auth/v1"
setenv SITE_URL "$APP_URL"
setenv ADDITIONAL_REDIRECT_URLS "$APP_URL/**,https://robotikfix.github.io/**"
setenv PROXY_DOMAIN "$DOMAIN_API"
setenv STUDIO_DEFAULT_ORGANIZATION "Robotik Fix"
setenv STUDIO_DEFAULT_PROJECT "Robotik"

say "Keeping the database and gateway off the internet (localhost only)"
cat > docker-compose.robotik.yml <<'EOF'
# Robotik: publish the gateway and the database pooler on 127.0.0.1 only.
services:
  api-gw:
    ports: !override
      - "127.0.0.1:8000:8000/tcp"
  supavisor:
    ports: !override
      - "127.0.0.1:5432:5432"
      - "127.0.0.1:6543:6543"
EOF
current=$(grep '^COMPOSE_FILE=' .env | head -n1 | cut -d= -f2- | tr -d "\"'")
[ -z "$current" ] && current="docker-compose.yml"
case ":$current:" in
  *:docker-compose.robotik.yml:*) ;;
  *) setenv COMPOSE_FILE "$current:docker-compose.robotik.yml" ;;
esac

say "Starting Supabase (the first start takes a few minutes)"
docker compose pull -q
docker compose up -d --wait

say "Checking that nothing is exposed to the internet"
if ss -tlnH | awk '{print $4}' | grep -E '(^|[^0-9.])(0\.0\.0\.0|\*|\[::\]):(5432|6543|8000)$'; then
  echo "WARNING: a database or gateway port is open to the internet. Stopping Supabase."
  docker compose down
  exit 1
fi
echo "OK: database and gateway listen on 127.0.0.1 only."

say "Connecting the web server to Supabase"
docker network connect supabase_default caddy 2>/dev/null || true
if ! grep -q "^$DOMAIN_API" "$CADDYFILE"; then
  cat >> "$CADDYFILE" <<EOF
$DOMAIN_API {
 @api path /auth/v1/* /rest/v1/* /realtime/v1/* /storage/v1/* /functions/v1/* /graphql/v1/*
 handle @api {
  reverse_proxy supabase-envoy:8000
 }
 handle {
  respond "Not found" 404
 }
}
EOF
fi
docker exec caddy caddy reload --config /etc/caddy/Caddyfile
sleep 15

say "Testing https://$DOMAIN_API"
code=$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN_API/auth/v1/health" -H "apikey: $(grep '^ANON_KEY=' .env | cut -d= -f2-)" || true)
echo "Sign-in service health check: HTTP $code (200 means working)"
code2=$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN_API/" || true)
echo "Admin panel from the internet: HTTP $code2 (404 means safely hidden)"

PUB=$(grep '^SUPABASE_PUBLISHABLE_KEY=' .env | cut -d= -f2-)
ANON=$(grep '^ANON_KEY=' .env | cut -d= -f2-)
DUSER=$(grep '^DASHBOARD_USERNAME=' .env | cut -d= -f2-)
DPASS=$(grep '^DASHBOARD_PASSWORD=' .env | cut -d= -f2-)

cat <<EOF

=================================================================
 Robotik database is installed.

 Public API address:  https://$DOMAIN_API

 PUBLIC app keys (safe to share with Claude; they go inside the apps):
   Publishable key: ${PUB:-none}
   Anon key:        $ANON

 PRIVATE admin panel login (keep these to yourself, do NOT send them):
   Username: $DUSER
   Password: $DPASS
   Write these down now. They are also stored in $DIR/.env

 All other secrets stay in $DIR/.env on this server.
=================================================================
EOF
