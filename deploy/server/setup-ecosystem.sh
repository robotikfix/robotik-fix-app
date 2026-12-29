#!/bin/sh
# Robotik server: put the ROBOTIK Ecosystem website live at https://ecosystem.robotikfix.com
# Run on the server as root:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.16.0/deploy/server/setup-ecosystem.sh -o /root/setup-ecosystem.sh && sh /root/setup-ecosystem.sh
# The site files come from the apps copy (/srv/robotik/apps/ecosystem), which the web server already
# reads, so only the web-server settings change. No secrets, no database.
set -e
DOMAIN=ecosystem.robotikfix.com; IP=194.5.152.145; CADDYFILE=/srv/robotik/Caddyfile
say() { printf '\n==> %s\n' "$1"; }
[ "$(id -u)" = "0" ] || { echo "Please run as root."; exit 1; }
[ -d /srv/robotik/apps/.git ] || { echo "Run setup-apps.sh first."; exit 1; }

say "Checking the web address"
got=$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}')
[ "$got" = "$IP" ] || [ -x /usr/local/bin/robotik-shield ] || { echo "$DOMAIN does not point to $IP yet (got: ${got:-nothing}). Add the Cloudflare A record, wait 2 minutes, run again."; exit 1; }
echo "$DOMAIN -> $IP"

say "Getting the latest website files"
cd /srv/robotik/apps && git pull -q --ff-only
[ -f /srv/robotik/apps/ecosystem/index.html ] || { echo "The ecosystem files are missing from the apps copy."; exit 1; }

say "Updating the web server"
cat > /srv/robotik/Caddyfile.site-ecosystem <<CADDY

$DOMAIN {
 header {
  Strict-Transport-Security "max-age=31536000"
  X-Content-Type-Options "nosniff"
  Referrer-Policy "strict-origin-when-cross-origin"
  X-Frame-Options "DENY"
  Content-Security-Policy "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  -Server
 }
 @fresh path *.html /
 header @fresh Cache-Control "no-cache"
 root * /srv/apps/ecosystem
 file_server
}
CADDY
cp "$CADDYFILE" "$CADDYFILE.bak"
grep -q "^$DOMAIN" "$CADDYFILE" || cat /srv/robotik/Caddyfile.site-ecosystem >> "$CADDYFILE"
[ -x /usr/local/bin/robotik-shield ] && /usr/local/bin/robotik-shield refit "$CADDYFILE" main || true
if ! docker exec caddy caddy reload --config /etc/caddy/Caddyfile >/tmp/caddy-reload.log 2>&1; then
  cp "$CADDYFILE.bak" "$CADDYFILE"; docker exec caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 || true
  echo "The web server did not accept the new settings; the old ones were put back."; tail -n 5 /tmp/caddy-reload.log; exit 1
fi
sleep 15

say "Testing"
t() { printf '%-30s %s\n' "$1" "$(curl -s -o /dev/null -w '%{http_code}' "$2")"; }
t "Ecosystem home (200):"       "https://$DOMAIN/"
t "AC Gauge Doctor page (200):" "https://$DOMAIN/ac.html"
t "Company website still (200):" "https://robotikfix.com/"
t "Apps still (200):"           "https://app.robotikfix.com/"
echo; echo "The ecosystem website is live at https://$DOMAIN. Done."
