#!/bin/sh
# Robotik server: serve the Robotik apps (workshop, partner garage, Garage
# Manager, Fleet Manager, Fleet Global, AC Gauge Doctor) at
# https://app.robotikfix.com, from a copy of the GitHub repo.
#
# Run on the server as root:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.16.0/deploy/server/setup-apps.sh | sh
#
# The apps keep using their current databases for now (moving the data is a
# later step). The GitHub copy keeps working as before. No secrets are used.

set -e
say() { printf '\n==> %s\n' "$1"; }
[ "$(id -u)" = "0" ] || { echo "Please run as root."; exit 1; }
[ -f /srv/robotik/Caddyfile ] || { echo "Run setup-mygarage.sh first."; exit 1; }
IP=194.5.152.145

say "Checking the web address"
got=$(getent ahostsv4 app.robotikfix.com | awk 'NR==1{print $1}')
[ "$got" = "$IP" ] || [ -x /usr/local/bin/robotik-shield ] || { echo "app.robotikfix.com does not point to $IP yet (got: ${got:-nothing}). Add the Cloudflare A record, wait 2 minutes, run again."; exit 1; }
echo "app.robotikfix.com -> $IP"

say "Getting the apps from GitHub"
if [ -d /srv/robotik/apps/.git ]; then cd /srv/robotik/apps && git pull -q --ff-only
else git clone -q --depth 1 https://github.com/robotikfix/robotik-fix-app.git /srv/robotik/apps; cd /srv/robotik/apps; fi
grep -o '"version": "[^"]*"' version.json

say "Updating the web server"
cat > /srv/robotik/Caddyfile.apps <<'CADDY'

app.robotikfix.com {
 header {
  Strict-Transport-Security "max-age=31536000"
  X-Content-Type-Options "nosniff"
  Referrer-Policy "strict-origin-when-cross-origin"
  X-Frame-Options "SAMEORIGIN"
  -Server
 }
 @fresh path *.html *.webmanifest */sw.js /sw.js */version.json /version.json */ /
 header @fresh Cache-Control "no-cache"
 root * /srv/apps
 file_server {
  hide .git .github deploy tests marketing website
 }
}
CADDY
cp /srv/robotik/Caddyfile /srv/robotik/Caddyfile.bak
if ! grep -q "^app.robotikfix.com" /srv/robotik/Caddyfile; then cat /srv/robotik/Caddyfile.apps >> /srv/robotik/Caddyfile; fi
[ -x /usr/local/bin/robotik-shield ] && /usr/local/bin/robotik-shield refit /srv/robotik/Caddyfile main || true
if ! docker run --rm -v /srv/robotik/Caddyfile:/etc/caddy/Caddyfile:ro caddy:2 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/tmp/caddy-validate.log 2>&1; then
  cp /srv/robotik/Caddyfile.bak /srv/robotik/Caddyfile
  echo "The new web-server settings did not pass the check; the old ones were put back."
  tail -n 5 /tmp/caddy-validate.log; exit 1
fi
docker rm -f caddy >/dev/null
docker run -d --name caddy --restart unless-stopped -p 80:80 -p 443:443 \
  -v /srv/robotik/Caddyfile:/etc/caddy/Caddyfile:ro \
  -v /srv/robotik/site:/srv/site:ro \
  -v /srv/robotik/mygarage:/srv/mygarage:ro \
  -v /srv/robotik/mgconfig:/srv/mgconfig:ro \
  -v /srv/robotik/apps:/srv/apps:ro \
  -v caddy_data:/data -v caddy_config:/config caddy:2 >/dev/null
for n in $(docker network ls --format '{{.Name}}' | grep '^supabase.*_default$'); do docker network connect "$n" caddy 2>/dev/null || true; done
sleep 10

say "Testing"
t() { printf '%-32s %s\n' "$1" "$(curl -s -o /dev/null -w '%{http_code}' "$2")"; }
t "Workshop app (200):"          https://app.robotikfix.com/
t "Partner garage app (200):"    https://app.robotikfix.com/partner/
t "Garage Manager (200):"        https://app.robotikfix.com/garage/
t "Fleet Manager (200):"         https://app.robotikfix.com/fleet/
t "AC Gauge Doctor (200):"       https://app.robotikfix.com/ac/
t "Hidden folders (404):"        https://app.robotikfix.com/deploy/server/setup-apps.sh
t "MyGarage still (200):"        https://mygarage.robotikfix.com/
t "Website still (200):"         https://robotikfix.com/
echo; echo "The apps are now on your server at https://app.robotikfix.com. Done."
