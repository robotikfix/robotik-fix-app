#!/usr/bin/env bash
# Robotik server: switch on the MechSabi Technical Centre (part of the AI gateway at https://ai.robotikfix.com).
# First run robotik-migrate.sh apply (number 11 must be in place) and have the AI set up (setup-ai.sh). Then, as root:
#   bash setup-techcentre.sh          switch on, or update
#   bash setup-techcentre.sh off      switch off (documents stay)
# It gives the gateway its own small key to the HQ database: that key can call the library functions and nothing else.
# It also makes the key that locks page pictures. No secret is printed. If a test fails, the old gateway is put back.
set -euo pipefail
ROOT="${RB_ROOT:-/srv}"; DIR="$ROOT/robotik-ai"; HQ="$ROOT/supabase-hq"; REF="${ROBOTIK_REF:-v11.16.0}"
RAW="${RB_RAW_AI:-https://raw.githubusercontent.com/robotikfix/robotik-fix-app/$REF/deploy/ai-server}"
say() { printf '\n==> %s\n' "$1"; }
fail() { printf '\nSTOPPED: %s\nSend Claude a screenshot of this.\n' "$1"; exit 1; }
[ "$(id -u)" = 0 ] || fail "please run as root."
[ -f "$DIR/gateway.py" ] && [ -f "$DIR/.env" ] && [ -f "$DIR/docker-compose.yml" ] || fail "the MechSabi AI is not installed yet. Run setup-ai.sh first."
[ -f "$HQ/.env" ] || fail "the HQ database was not found."
cd "$DIR"; umask 077
B="$DIR/before-techcentre"; rm -rf "$B"; mkdir "$B"; cp -p gateway.py .env docker-compose.yml "$B/"; [ -f tech.py ] && cp -p tech.py "$B/" || true
back() { cp -p "$B"/* "$B"/.env "$DIR/" 2>/dev/null || true; [ -f "$B/tech.py" ] || rm -f "$DIR/tech.py"; docker compose up -d --force-recreate gateway >/dev/null 2>&1 || true; }
val() { { grep "^$2=" "$1" || true; } | head -1 | cut -d= -f2- | tr -d "\"'"; }
if [ "${1:-}" = off ]; then sed -i '/^TECH_/d' .env; docker compose up -d --force-recreate gateway >/dev/null; echo "The Technical Centre is off. The documents are kept."; exit 0; fi

say "Checking the HQ database"
PW=$(val "$HQ/.env" POSTGRES_PASSWORD); JS=$(val "$HQ/.env" JWT_SECRET); AK=$(val "$HQ/.env" ANON_KEY); U=$(val "$HQ/.env" SUPABASE_PUBLIC_URL); U=${U%/}
[ -n "$JS" ] && [ -n "$AK" ] && [ -n "$U" ] || fail "a setting is missing in the HQ database folder."
N=$(docker exec -e PGPASSWORD="$PW" hq-db psql -h 127.0.0.1 -U supabase_admin -d postgres -qAt -c "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'ms\_%'" < /dev/null || echo 0)
[ "$N" -ge 11 ] 2>/dev/null || fail "database update number 11 is not in place. Run: sh robotik-migrate.sh apply"
echo "Library functions: $N"

say "Downloading the gateway"
for f in gateway.py tech.py; do curl -fsSL "$RAW/$f" -o "$f.new" || fail "could not download $f."; done
grep -q "Robotik AI gateway" gateway.py.new && grep -q "MechSabi Technical Information Centre" tech.py.new || fail "the download looks wrong."
docker run --rm -v "$DIR:/t:ro" python:3.12-alpine python -c "import ast; [ast.parse(open('/t/'+f).read()) for f in ('gateway.py.new','tech.py.new')]" || fail "the download is damaged."
mv gateway.py.new gateway.py; mv tech.py.new tech.py; chmod 644 gateway.py tech.py

say "Making its keys"
b64() { openssl base64 -A | tr '+/' '-_' | tr -d '='; }
H=$(printf '{"alg":"HS256","typ":"JWT"}' | b64); P=$(printf '{"role":"mechsabi_gateway","iss":"robotik-hq","iat":%s,"exp":%s}' "$(date +%s)" "$(( $(date +%s) + 63072000 ))" | b64)
S=$(printf '%s.%s' "$H" "$P" | openssl dgst -sha256 -mac HMAC -macopt "hexkey:$(printf '%s' "$JS" | od -An -tx1 | tr -d ' \n')" -binary | b64)
SEAL=$(val .env TECH_SEAL_KEY); [ -n "$SEAL" ] || SEAL=$(openssl rand -hex 32)      # kept for ever: without it the page pictures cannot be opened
sed -i '/^TECH_/d' .env; printf 'TECH_HQ_URL=%s\nTECH_HQ_KEY=%s\nTECH_JWT=%s\nTECH_SEAL_KEY=%s\n' "$U" "$AK" "$H.$P.$S" "$SEAL" >> .env
grep -q 'tech.py:/app/tech.py' docker-compose.yml || sed -i 's#"./gateway.py:/app/gateway.py:ro"#"./gateway.py:/app/gateway.py:ro", "./tech.py:/app/tech.py:ro"#' docker-compose.yml
echo "Done (nothing is shown). The next daily backup includes them, encrypted."

say "Starting"
docker compose up -d --force-recreate gateway >/dev/null 2>&1 || { back; fail "the gateway did not start. The old one was put back."; }
sleep "${RB_WAIT:-6}"
A="${RB_AI:-https://ai.robotikfix.com}"; O='Origin: https://app.robotikfix.com'
c() { curl -s -o "$DIR/.t" -w '%{http_code}' -H "$O" -H 'Content-Type: application/json' "$@" "$A/tech" || true; }
R1=$(c -d '{"a":"me"}'); R2=$(c -H 'X-Robotik-Code: RF-NOSUCHCODE00' -d '{"a":"me"}'); T2=$(cat "$DIR/.t" 2>/dev/null || true); rm -f "$DIR/.t"
G=$(docker exec robotik-ai-gateway python -c "
import sys; sys.path.insert(0, '/app')
import tech
r = tech.rpc('ms_source', {'p_do': 'on', 'p_id': 'documents'}); w = tech.rpc('ms_source', {'p_do': 'on', 'p_id': 'lemon'})
z = tech.rpc('ms_search', {'p_who': {'org': 'robotik', 'user': 'server-test', 'role': 'technician'}, 'p': {'q': 'engine oil capacity', 'vehicle': {}}, 'p_emb': None})
x = tech.seal(b'test', 'a:1'); print('ok' if r is True and w is False and isinstance(z.get('hits'), list) and tech.unseal(x, 'a:1') == b'test' else 'bad')" 2>/dev/null || echo "no answer")
printf '%-46s %s\n' "Without a sign-in it is refused (401):" "$R1" "A wrong garage code is refused (401):" "$R2" "Library, search and picture lock (ok):" "$G"
[ "$R1" = 401 ] && [ "$R2" = 401 ] && [ "$G" = ok ] || { back; fail "a test failed, so the old gateway was put back."; }
echo; echo "DONE: the MechSabi Technical Centre is on. In the app: open a job card, then MechSabi Technical Centre, then Library."
