#!/bin/sh
# Robotik server: connect the server copy of MyGarage to the server's own
# database (https://api.robotikfix.com).
#
# Run on the server as root:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.16.0/deploy/server/setup-mygarage.sh | sh
#
# What it does:
#   1. Updates /srv/mygarage from GitHub.
#   2. Creates the MyGarage tables (sql/install.sql) once, if not there yet.
#   3. Writes a server-only config.js with the API address and the PUBLIC
#      anon key, read straight from /srv/supabase/.env (never typed by hand).
#   4. Rewrites the Caddy web-server setup and restarts it with security
#      headers. Certificates are kept.
# It never prints a secret.

set -e
say() { printf '\n==> %s\n' "$1"; }
[ "$(id -u)" = "0" ] || { echo "Please run as root."; exit 1; }
[ -f /srv/supabase/.env ] || { echo "Install the database first (install-database.sh)."; exit 1; }

API="https://api.robotikfix.com"
envval() { grep "^$1=" /srv/supabase/.env | head -n1 | cut -d= -f2-; }
ANON=$(envval ANON_KEY)
PGPW=$(envval POSTGRES_PASSWORD)
[ -n "$ANON" ] && [ -n "$PGPW" ] || { echo "Could not read keys from /srv/supabase/.env"; exit 1; }

say "Updating MyGarage from GitHub"
cd /srv/robotik/mygarage
git pull -q --ff-only
grep -o "const V = '[^']*'" sw.js

psql_db() { docker exec -i -e PGPASSWORD="$PGPW" supabase-db psql -h 127.0.0.1 -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }

say "Creating the MyGarage tables"
if [ "$(psql_db -c "select to_regclass('public.mg_garages') is not null")" = "t" ]; then
  echo "Tables already exist; leaving them unchanged."
else
  psql_db < sql/install.sql > /tmp/mg-install.log 2>&1 || {
    echo "The table install stopped with an error. Last lines:"
    tail -n 15 /tmp/mg-install.log
    echo "Send Claude a screenshot of this. Nothing else was changed."
    exit 1
  }
  echo "Done."
fi
echo "MyGarage tables: $(psql_db -c "select count(*) from information_schema.tables where table_schema='public' and table_name like 'mg\_%'")"

say "Writing the server copy's settings (public key only)"
mkdir -p /srv/robotik/mgconfig
sed -e "s|url: ''|url: '$API'|" -e "s|key: ''|key: '$ANON'|" config.js > /srv/robotik/mgconfig/config.js
grep -q "url: '$API'" /srv/robotik/mgconfig/config.js && echo "config.js points to $API"

say "Updating the web server"
cat > /srv/robotik/Caddyfile.new <<'EOF'
(secure) {
 header {
  Strict-Transport-Security "max-age=31536000"
  X-Content-Type-Options "nosniff"
  Referrer-Policy "strict-origin-when-cross-origin"
  X-Frame-Options "DENY"
  -Server
 }
}

robotikfix.com, www.robotikfix.com, robotikfix.com.ng, www.robotikfix.com.ng {
 import secure
 root * /srv/site
 file_server
}

mygarage.robotikfix.com {
 import secure
 handle /config.js {
  header Cache-Control "no-cache"
  root * /srv/mgconfig
  file_server
 }
 handle {
  root * /srv/mygarage
  file_server {
   hide .git deploy simlab docs sql supabase
  }
 }
}

api.robotikfix.com {
 import secure
 @api path /auth/v1/* /rest/v1/* /realtime/v1/* /storage/v1/* /functions/v1/* /graphql/v1/*
 handle @api {
  reverse_proxy supabase-envoy:8000
 }
 handle {
  respond "Not found" 404
 }
}
EOF
for f in /srv/robotik/Caddyfile.apps /srv/robotik/Caddyfile.api-* /srv/robotik/Caddyfile.site-*; do [ -f "$f" ] && cat "$f" >> /srv/robotik/Caddyfile.new; done
[ -x /usr/local/bin/robotik-shield ] && /usr/local/bin/robotik-shield refit /srv/robotik/Caddyfile.new main || true
if ! docker run --rm -v /srv/robotik/Caddyfile.new:/etc/caddy/Caddyfile:ro caddy:2 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/tmp/caddy-validate.log 2>&1; then
  echo "The new web-server settings did not pass the check; keeping the current ones."
  tail -n 5 /tmp/caddy-validate.log
  exit 1
fi
cp /srv/robotik/Caddyfile /srv/robotik/Caddyfile.bak
mv /srv/robotik/Caddyfile.new /srv/robotik/Caddyfile
docker rm -f caddy >/dev/null
docker run -d --name caddy --restart unless-stopped -p 80:80 -p 443:443 \
  -v /srv/robotik/Caddyfile:/etc/caddy/Caddyfile:ro \
  -v /srv/robotik/site:/srv/site:ro \
  -v /srv/robotik/mygarage:/srv/mygarage:ro \
  -v /srv/robotik/mgconfig:/srv/mgconfig:ro \
  $( [ -d /srv/robotik/apps ] && echo "-v /srv/robotik/apps:/srv/apps:ro" ) \
  -v caddy_data:/data -v caddy_config:/config caddy:2 >/dev/null
for n in $(docker network ls --format '{{.Name}}' | grep '^supabase.*_default$'); do docker network connect "$n" caddy 2>/dev/null || true; done
sleep 8

say "Testing"
t() {
  if [ -n "$3" ]; then c=$(curl -s -o /dev/null -w '%{http_code}' -H "$3" "$2"); else c=$(curl -s -o /dev/null -w '%{http_code}' "$2"); fi
  printf '%-34s %s\n' "$1" "$c"
}
t "MyGarage page (200):"           https://mygarage.robotikfix.com/
t "MyGarage settings file (200):"  https://mygarage.robotikfix.com/config.js
t "Hidden folders (404):"          https://mygarage.robotikfix.com/sql/install.sql
t "Database API (200):"            "$API/rest/v1/" "apikey: $ANON"
t "Sign-in service (200):"         "$API/auth/v1/health" "apikey: $ANON"
t "Admin panel from internet (404):" "$API/"
printf '%-34s %s\n' "Website (200):" "$(curl -s -o /dev/null -w '%{http_code}' https://robotikfix.com/)"

echo
echo "MyGarage on this server now uses its own database. Done."
