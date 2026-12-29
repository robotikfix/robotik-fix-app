#!/bin/sh
# Robotik server: install an extra, separate database (self-hosted Supabase)
# for one of the Supabase cloud projects that is moving to this server.
#
#   hq    -> https://api-hq.robotikfix.com     (workshop / partner apps)
#   fleet -> https://api-fleet.robotikfix.com  (Fleet Manager cloud)
#
# Run on the server as root, for example:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.16.0/deploy/server/install-extra-database.sh | sh -s hq
#
# Each database is fully separate (own folder /srv/supabase-<name>, own
# containers, own secrets). Nothing listens on the internet except through
# Caddy, which forwards only the public API paths. Secrets are generated here
# and stay in /srv/supabase-<name>/.env (root only). Email sending reuses the
# Brevo settings already on this server. It never prints a secret.

set -e
NAME="$1"
case "$NAME" in
  hq)    DOMAIN="api-hq.robotikfix.com" ;;
  fleet) DOMAIN="api-fleet.robotikfix.com" ;;
  *) echo "Usage: sh install-extra-database.sh hq|fleet"; exit 1 ;;
esac
DIR="/srv/supabase-$NAME"
APP_URL="https://app.robotikfix.com"
CADDYFILE="/srv/robotik/Caddyfile"
IP=194.5.152.145
RAW="https://raw.githubusercontent.com/robotikfix/robotik-fix-app/${ROBOTIK_REF:-v11.16.0}/deploy/server"

say() { printf '\n==> %s\n' "$1"; }
[ "$(id -u)" = "0" ] || { echo "Please run as root."; exit 1; }
command -v docker >/dev/null || { echo "Docker is not installed."; exit 1; }
[ -f "$CADDYFILE" ] || { echo "Caddy is not set up yet."; exit 1; }
[ -f /srv/supabase/.env ] || { echo "Install the main database first (install-database.sh)."; exit 1; }

say "Checking the web address"
got=$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}')
[ "$got" = "$IP" ] || [ -x /usr/local/bin/robotik-shield ] || { echo "$DOMAIN does not point to $IP yet (got: ${got:-nothing}). Add the Cloudflare A record, wait 2 minutes, run again."; exit 1; }
echo "$DOMAIN -> $IP"

if [ -f "$DIR/.env" ]; then
  echo "The $NAME database is already installed in $DIR; checking it is running."
  cd "$DIR"
else
  apt-get install -y -qq openssl jq ca-certificates >/dev/null
  say "Downloading Supabase's official self-hosting setup"
  cd /srv
  curl -fsSL https://raw.githubusercontent.com/supabase/supabase/master/docker/setup.sh -o /tmp/supabase-setup.sh
  sh /tmp/supabase-setup.sh -y --skip-deps --project-dir "supabase-$NAME" >/tmp/supabase-setup-$NAME.log 2>&1 || {
    tail -n 15 /tmp/supabase-setup-$NAME.log; echo "Setup stopped. Send Claude a screenshot."; exit 1; }
  rm -f /tmp/supabase-setup.sh
  cd "$DIR"
  chmod 600 .env

  say "Setting the addresses and email"
  setenv() { if grep -q "^$1=" .env; then sed -i "s|^$1=.*$|$1=$2|" .env; else echo "$1=$2" >> .env; fi; }
  mainval() { grep "^$1=" /srv/supabase/.env | head -n1 | cut -d= -f2-; }
  setenv COMPOSE_PROJECT_NAME "supabase-$NAME"
  setenv SUPABASE_PUBLIC_URL "https://$DOMAIN"
  setenv API_EXTERNAL_URL "https://$DOMAIN/auth/v1"
  setenv SITE_URL "$APP_URL/"
  setenv ADDITIONAL_REDIRECT_URLS "$APP_URL/**,https://robotikfix.github.io/robotik-fix-app/**"
  setenv PROXY_DOMAIN "$DOMAIN"
  setenv STUDIO_DEFAULT_ORGANIZATION "Robotik Fix"
  setenv STUDIO_DEFAULT_PROJECT "Robotik $NAME"
  setenv ENABLE_PHONE_SIGNUP false
  setenv ENABLE_PHONE_AUTOCONFIRM false
  setenv ENABLE_EMAIL_AUTOCONFIRM false
  for k in SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS SMTP_ADMIN_EMAIL SMTP_SENDER_NAME; do
    v=$(mainval $k); [ -n "$v" ] && setenv $k "$v"
  done

  say "Giving this database its own containers (no open ports)"
  cat > docker-compose.robotik.yml <<EOF
# Robotik: separate container names and no host ports; Caddy reaches the
# gateway over the private Docker network as $NAME-envoy:8000.
services:
  studio:    { container_name: $NAME-studio }
  api-gw:    { container_name: $NAME-envoy, ports: !reset [] }
  auth:      { container_name: $NAME-auth }
  rest:      { container_name: $NAME-rest }
  realtime:  { container_name: $NAME-realtime }
  storage:   { container_name: $NAME-storage }
  imgproxy:  { container_name: $NAME-imgproxy }
  meta:      { container_name: $NAME-meta }
  functions: { container_name: $NAME-functions }
  db:        { container_name: $NAME-db }
  supavisor: { container_name: $NAME-pooler, ports: !reset [] }
EOF
  current=$(grep '^COMPOSE_FILE=' .env | head -n1 | cut -d= -f2- | tr -d "\"'")
  [ -z "$current" ] && current="docker-compose.yml"
  case ":$current:" in *:docker-compose.robotik.yml:*) ;; *) setenv COMPOSE_FILE "$current:docker-compose.robotik.yml" ;; esac
fi

say "Starting the $NAME database (the first start takes a few minutes)"
docker compose pull -q
docker compose up -d --wait

say "Checking that nothing new is exposed to the internet"
if docker ps --filter "name=^$NAME-" --format '{{.Ports}}' | grep -q '0.0.0.0\|:::'; then
  echo "WARNING: a $NAME container has an open port. Stopping it."; docker compose down; exit 1
fi
echo "OK: no open ports."

say "Connecting the web server"
docker network connect "supabase-${NAME}_default" caddy 2>/dev/null || true
cat > "/srv/robotik/Caddyfile.api-$NAME" <<EOF

$DOMAIN {
 import secure
 @api path /auth/v1/* /rest/v1/* /realtime/v1/* /storage/v1/* /functions/v1/* /graphql/v1/*
 handle @api {
  reverse_proxy $NAME-envoy:8000
 }
 handle {
  respond "Not found" 404
 }
}
EOF
cp "$CADDYFILE" "$CADDYFILE.bak"
grep -q "^$DOMAIN" "$CADDYFILE" || cat "/srv/robotik/Caddyfile.api-$NAME" >> "$CADDYFILE"
[ -x /usr/local/bin/robotik-shield ] && /usr/local/bin/robotik-shield refit "$CADDYFILE" main || true
if ! docker exec caddy caddy reload --config /etc/caddy/Caddyfile >/tmp/caddy-reload.log 2>&1; then
  cp "$CADDYFILE.bak" "$CADDYFILE"; docker exec caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 || true
  echo "The web server did not accept the new settings; the old ones were put back."; tail -n 5 /tmp/caddy-reload.log; exit 1
fi
sleep 15

say "Making the daily backup include this database"
curl -fsSL "$RAW/robotik-backup.sh" -o /usr/local/bin/robotik-backup && chmod 700 /usr/local/bin/robotik-backup

say "Testing https://$DOMAIN"
ANON=$(grep '^ANON_KEY=' .env | cut -d= -f2-)
t() { printf '%-36s %s\n' "$1" "$(curl -s -o /dev/null -w '%{http_code}' $3 "$2")"; }
t "Sign-in service (200):"            "https://$DOMAIN/auth/v1/health" "-H apikey:$ANON"
t "Admin panel from internet (404):"  "https://$DOMAIN/"
t "MyGarage database still (200):"    "https://api.robotikfix.com/auth/v1/health" "-H apikey:$(grep '^ANON_KEY=' /srv/supabase/.env | cut -d= -f2-)"
t "Workshop app still (200):"         "https://app.robotikfix.com/"

if [ -d /srv/robotik/apps ]; then
  mkdir -p /srv/robotik/apps/cloud
  printf '{"name":"%s","url":"https://%s","anon":"%s"}\n' "$NAME" "$DOMAIN" "$ANON" > "/srv/robotik/apps/cloud/$NAME.json"
  echo "Public settings published for the apps: https://app.robotikfix.com/cloud/$NAME.json"
fi

cat <<EOF

=================================================================
 The $NAME database is ready (empty) at https://$DOMAIN

 Claude reads the PUBLIC app key from https://app.robotikfix.com/cloud/$NAME.json
 (it is not a secret; it goes inside the apps).

 Everything secret stays in $DIR/.env on this server.
 Next: copy the data across with move-cloud.sh $NAME
=================================================================
EOF
