#!/usr/bin/env bash
# Robotik server: the Robotik AI at https://ai.robotikfix.com (Ollama + Robotik gateway).
#
# Run on the server as root:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.16.0/deploy/server/setup-ai.sh -o /root/setup-ai.sh
#   bash /root/setup-ai.sh
#
# What it does:
#   1. Checks that ai.robotikfix.com points at this server and that there is memory and disk.
#   2. Puts Ollama (private, no public port, memory-capped so the databases are never starved)
#      and the Robotik gateway (sign-in required) in /srv/robotik-ai.
#   3. The gateway accepts signed-in users of the MyGarage, workshop (HQ) and Fleet databases,
#      reading their PUBLIC anon keys from this server's own settings. It never prints a secret.
#   4. Adds ai.robotikfix.com to the web server (no logs) and downloads the AI models (about 9 GB, once).
#   5. Switches the AI on in the server copy of MyGarage and the apps.
# Safe to run again.
set -euo pipefail
say()  { printf '\n==> %s\n' "$1"; }
fail() { printf '\nSTOPPED: %s\nNothing else was changed. Send Claude a screenshot of this.\n' "$1"; exit 1; }
[ "$(id -u)" = 0 ] || fail "please run as root."
DOMAIN=ai.robotikfix.com
RAW=https://raw.githubusercontent.com/robotikfix/robotik-fix-app/${ROBOTIK_REF:-v11.16.0}/deploy/ai-server
DIR=/srv/robotik-ai

say "Checking the address and the server"
IP=$(curl -fsS4 --max-time 10 https://ifconfig.me 2>/dev/null || hostname -I | awk '{print $1}')
R=$(getent ahostsv4 "$DOMAIN" | awk 'NR==1{print $1}')
[ -n "$R" ] || fail "$DOMAIN has no DNS record yet. In Cloudflare add an A record: ai -> $IP (grey cloud)."
[ "$R" = "$IP" ] || fail "$DOMAIN points at $R, not this server ($IP). Fix the A record in Cloudflare."
echo "$DOMAIN -> $R (this server)"
MEMT=$(awk '/MemTotal/{print int($2/1048576+0.5)}' /proc/meminfo)
MEMA=$(awk '/MemAvailable/{print int($2/1048576)}' /proc/meminfo)
DISK=$(df -BG --output=avail / | tail -1 | tr -dc 0-9)
echo "Memory: ${MEMT} GB in total, ${MEMA} GB free.  Disk free: ${DISK} GB."
[ "$DISK" -ge 15 ] || fail "less than 15 GB of disk is free; the AI models need about 9 GB."
[ "$MEMA" -ge 4 ] || fail "less than 4 GB of memory is free; the AI would slow the databases down."
# photo checks need the bigger picture model: only when there is room for it
if [ "$MEMA" -ge 8 ]; then MODELS="phi4-mini,nomic-embed-text,qwen2.5vl:7b"; OLLAMA_MEM=8g
else MODELS="phi4-mini,nomic-embed-text"; OLLAMA_MEM=$(( MEMA - 1 ))g; fi
echo "AI models: $MODELS  (AI memory cap: $OLLAMA_MEM)"

say "Reading the public sign-in keys of this server's databases"
PROJ=""
for d in /srv/supabase /srv/supabase-*; do
  [ -f "$d/.env" ] || continue
  u=$(grep '^SUPABASE_PUBLIC_URL=' "$d/.env" | head -1 | cut -d= -f2- | tr -d '"' | sed 's#/*$##')
  k=$(grep '^ANON_KEY=' "$d/.env" | head -1 | cut -d= -f2- | tr -d '"')
  case "$u" in https://*.robotikfix.com) ;; *) continue ;; esac
  [ -n "$k" ] || continue
  # company databases: only active members may use the AI, not everyone who signed up
  case "$d" in */supabase) c=supabase-db ;; *) c="${d##*/supabase-}-db" ;; esac
  has=$(docker exec "$c" psql -h 127.0.0.1 -U postgres -d postgres -qAt -c "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='rf_ai_allowed'" 2>/dev/null || \
        docker exec -e PGPASSWORD="$(grep '^POSTGRES_PASSWORD=' "$d/.env" | head -1 | cut -d= -f2-)" "$c" psql -h 127.0.0.1 -U postgres -d postgres -qAt -c "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='rf_ai_allowed'" 2>/dev/null || echo 0)
  [ "${has:-0}" -ge 1 ] 2>/dev/null && k="$k|rf_ai_allowed"
  PROJ="${PROJ:+$PROJ;}$u=$k"; echo "  $u"
done
[ -n "$PROJ" ] || fail "could not read any database address from /srv/supabase*/.env."

say "Setting up the AI in $DIR"
mkdir -p "$DIR"; cd "$DIR"
curl -fsSL "$RAW/gateway.py" -o gateway.py.new || fail "could not download the AI gateway from GitHub."
grep -q "Robotik AI gateway" gateway.py.new || fail "the downloaded AI gateway looks wrong."
mv gateway.py.new gateway.py
umask 077
KEEP=$(grep '^TECH_' .env 2>/dev/null || true)      # the Technical Centre settings (setup-techcentre.sh) stay
MOUNT=""; if [ -n "$KEEP" ] && curl -fsSL "$RAW/tech.py" -o tech.py.new && grep -q 'MechSabi Technical Information Centre' tech.py.new; then mv tech.py.new tech.py; fi; [ -n "$KEEP" ] && [ -f tech.py ] && MOUNT=', "./tech.py:/app/tech.py:ro"'
cat > .env <<EOF
ALLOWED_ORIGINS=https://app.robotikfix.com,https://mygarage.robotikfix.com,https://robotikfix.github.io
ALLOWED_MODELS=$MODELS
LIMIT_PER_MINUTE=30
LIMIT_PER_DAY=600
MAX_PARALLEL=1
MAX_TOKENS=900
AUTH_MODE=supabase
SUPABASE_PROJECTS=$PROJ
USER_LIMIT_PER_MINUTE=10
USER_LIMIT_PER_DAY=100
MAX_ANSWER_CHARS=6000
EOF
[ -z "$KEEP" ] || printf '%s\n' "$KEEP" >> .env
umask 022
cat > docker-compose.yml <<EOF
# Robotik AI: Ollama (private, never on the internet) + Robotik gateway. Caddy reaches the gateway on supabase_default.
name: robotik-ai
services:
  ollama:
    image: ollama/ollama:latest
    container_name: robotik-ai-ollama
    restart: unless-stopped
    volumes: [ollama:/root/.ollama]
    environment: [OLLAMA_KEEP_ALIVE=15m, OLLAMA_NUM_PARALLEL=1, OLLAMA_MAX_LOADED_MODELS=1]
    mem_limit: $OLLAMA_MEM
  gateway:
    image: python:3.12-alpine
    container_name: robotik-ai-gateway
    restart: unless-stopped
    command: ["python", "-u", "/app/gateway.py"]
    volumes: ["./gateway.py:/app/gateway.py:ro"$MOUNT]
    env_file: .env
    environment: [OLLAMA_URL=http://robotik-ai-ollama:11434, PORT=8090]
    depends_on: [ollama]
    networks: [default, edge]
networks:
  edge: {external: true, name: supabase_default}
volumes: {ollama: {}}
EOF
docker network inspect supabase_default >/dev/null 2>&1 || fail "the main database network (supabase_default) is missing."
docker compose up -d >/dev/null 2>&1 || { docker compose ps; fail "the AI containers did not start."; }
docker compose restart gateway >/dev/null 2>&1 || true     # picks up a new gateway.py
sleep 5
docker ps --format '{{.Names}}' | grep -q '^robotik-ai-gateway$' || { docker compose logs --tail 20 gateway; fail "the AI gateway did not start."; }
docker port robotik-ai-ollama 2>/dev/null | grep -q . && fail "Ollama has a public port; it must not."
echo "Ollama and the gateway are running (no public ports)."

say "Adding $DOMAIN to the web server"
cat > /srv/robotik/Caddyfile.site-ai <<'EOF'

ai.robotikfix.com {
 encode gzip
 request_body {
  max_size 8MB
 }
 header {
  Strict-Transport-Security "max-age=31536000"
  X-Content-Type-Options nosniff
  Referrer-Policy no-referrer
  -Server
 }
 log {
  output discard
 }
 reverse_proxy robotik-ai-gateway:8090 {
  flush_interval -1
 }
}
EOF
cp /srv/robotik/Caddyfile /srv/robotik/Caddyfile.bak-ai
# replace any earlier ai.robotikfix.com block (keeps the file's inode, which the web server reads)
awk 'BEGIN{s=0} /^ai\.robotikfix\.com \{/{s=1} s==0{print} s==1 && /^\}/{s=0}' /srv/robotik/Caddyfile.bak-ai > /tmp/Caddyfile.noai
cat /tmp/Caddyfile.noai /srv/robotik/Caddyfile.site-ai > /srv/robotik/Caddyfile
[ -x /usr/local/bin/robotik-shield ] && /usr/local/bin/robotik-shield refit /srv/robotik/Caddyfile main || true
docker network connect supabase_default caddy 2>/dev/null || true
if ! docker exec caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/tmp/caddy-ai.log 2>&1; then
  [ -f /srv/robotik/Caddyfile.bak-ai ] && cp /srv/robotik/Caddyfile.bak-ai /srv/robotik/Caddyfile
  tail -n 5 /tmp/caddy-ai.log; fail "the web-server settings did not pass the check; the old ones were put back."
fi
docker exec caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || fail "the web server did not reload."
echo "Done. Waiting for the HTTPS certificate…"
for i in $(seq 1 20); do c=$(curl -s -o /dev/null -w '%{http_code}' -H 'Origin: https://app.robotikfix.com' "https://$DOMAIN/api/tags" || true); [ "$c" = 401 ] && break; sleep 3; done

say "Downloading the AI models (about 3–9 GB, once; this can take 10–30 minutes)"
for m in $(echo "$MODELS" | tr ',' ' '); do
  echo "-- $m"
  docker exec robotik-ai-ollama ollama pull "$m" >/tmp/ai-pull.log 2>&1 || { tail -3 /tmp/ai-pull.log; fail "could not download $m."; }
  echo "   downloaded"
done

say "Switching the AI on in MyGarage (server copy) and the apps"
if [ -d /srv/robotik/mygarage/.git ]; then (cd /srv/robotik/mygarage && git pull -q --ff-only) || echo "(MyGarage update skipped)"; fi
if [ -f /srv/robotik/mgconfig/config.js ]; then
  if grep -q "aiServer: ''" /srv/robotik/mgconfig/config.js; then sed -i "s#aiServer: ''#aiServer: 'https://$DOMAIN'#" /srv/robotik/mgconfig/config.js; fi
  grep -q "aiServer: 'https://$DOMAIN'" /srv/robotik/mgconfig/config.js && echo "MyGarage: AI on" || echo "MyGarage: could not set aiServer (tell Claude)"
fi
if [ -d /srv/robotik/apps/.git ]; then (cd /srv/robotik/apps && git pull -q --ff-only) && echo "Apps: updated" || echo "(apps update skipped)"; fi

say "Testing"
t() { printf '%-44s %s\n' "$1" "$2"; }
t "AI without sign-in is refused (401):" "$(curl -s -o /dev/null -w '%{http_code}' -H 'Origin: https://app.robotikfix.com' https://$DOMAIN/api/tags)"
t "Unknown web address is refused (403):" "$(curl -s -o /dev/null -w '%{http_code}' -H 'Origin: https://example.com' https://$DOMAIN/api/tags)"
t "Ollama not reachable from internet (000):" "$(curl -s -o /dev/null -w '%{http_code}' --max-time 5 http://$DOMAIN:11434/ || true)"
t "Models on the server:" "$(docker exec robotik-ai-ollama ollama list 2>/dev/null | awk 'NR>1{printf "%s ", $1}')"
t "Quick answer test (should say OK):" "$(docker exec robotik-ai-gateway python -c "
import json,urllib.request
b=json.dumps({'model':'phi4-mini','stream':False,'messages':[{'role':'user','content':'Reply with the single word OK'}],'options':{'num_predict':5}}).encode()
r=urllib.request.urlopen(urllib.request.Request('http://robotik-ai-ollama:11434/api/chat',b,{'Content-Type':'application/json'}),timeout=300)
print(json.loads(r.read())['message']['content'].strip()[:20])" 2>/dev/null || echo 'no answer')"
echo
echo "Robotik AI is ready at https://$DOMAIN. Tell Claude."
