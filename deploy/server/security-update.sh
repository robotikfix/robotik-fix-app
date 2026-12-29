#!/bin/sh
# Robotik server: apply the security fixes. Backs up first; safe to run again. Never prints a secret.
# Run on the server as root (Termius), after update-all.sh:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.16.0/deploy/server/security-update.sh -o /root/security-update.sh && sh /root/security-update.sh
# Later, at a quiet time (the apps pause for a few minutes while the server restarts):
#   sh /root/security-update.sh system && reboot
set -e
RAW="https://raw.githubusercontent.com/robotikfix/robotik-fix-app/${ROBOTIK_REF:-v11.16.0}/deploy/server"
CF=/srv/robotik/Caddyfile
say() { printf '\n==> %s\n' "$1"; }
fail() { echo; echo "STOPPED: $1"; echo "Send Claude a screenshot of this."; exit 1; }
[ "$(id -u)" = "0" ] || fail "please run as root."

say "Backing up every database first"
command -v robotik-backup >/dev/null || fail "robotik-backup is not installed."
robotik-backup || fail "the backup did not finish, so nothing was changed."

if [ "$1" = "system" ]; then
  say "Installing the waiting system updates"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq && apt-get -y -q -o Dpkg::Options::=--force-confold upgrade | tail -n 3
  apt-get install -y -qq unattended-upgrades fail2ban >/dev/null
  printf 'APT::Periodic::Update-Package-Lists "1";\nAPT::Periodic::Unattended-Upgrade "1";\n' > /etc/apt/apt.conf.d/20auto-upgrades
  systemctl enable --now unattended-upgrades fail2ban >/dev/null 2>&1 || true
  echo; echo "DONE. Now restart the server with:  reboot"; echo "Wait 5 minutes, open the apps, then run security-check.sh."; exit 0
fi

say "1/4 Workshop database: garage codes readable by active staff only"
if docker ps --format '{{.Names}}' | grep -qx hq-db; then
  PW=$(grep '^POSTGRES_PASSWORD=' /srv/supabase-hq/.env | head -n1 | cut -d= -f2-)
  if [ "$(docker exec -e PGPASSWORD="$PW" hq-db psql -h 127.0.0.1 -U supabase_admin -d postgres -qAt -c "select count(*) from information_schema.tables where table_schema='public' and table_name in ('rf_sme_consents','rf_sme_stats','rf_staff')")" = 3 ]; then
    T=$(mktemp); curl -fsSL "$RAW/security-1.sql" -o "$T" || fail "could not download security-1.sql."
    grep -q 'Robotik security update 1' "$T" || fail "security-1.sql does not look right."
    docker exec -i -e PGPASSWORD="$PW" hq-db psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -qAt < "$T" >/tmp/sec1.out 2>/tmp/sec1.err || { grep -v NOTICE /tmp/sec1.err; rm -f "$T"; fail "the database refused the change (nothing was saved)."; }
    rm -f "$T"; grep -qx 'sme-policies|2' /tmp/sec1.out && echo "Done." || fail "the check after the change did not match."
  else echo "The SME tables are not in this database yet; nothing to do."; fi
else echo "The workshop database is not running here; skipped."; fi

say "2/4 AI: only active members of a company database"
E2=$(ls /srv/robotik-ai/.env /srv/robotik/ai/.env /srv/ai/.env 2>/dev/null | head -n1)
if [ -n "$E2" ]; then
  cp -p "$E2" "$E2.bak"
  for n in hq fleet; do
    [ -f "/srv/supabase-$n/.env" ] || continue
    PW=$(grep '^POSTGRES_PASSWORD=' "/srv/supabase-$n/.env" | head -n1 | cut -d= -f2-)
    c=$(docker exec -e PGPASSWORD="$PW" "$n-db" psql -h 127.0.0.1 -U supabase_admin -d postgres -qAt -c "select count(*) from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname='rf_ai_allowed'" 2>/dev/null || echo 0)
    if [ "${c:-0}" -ge 1 ]; then
      sed -i "/^SUPABASE_PROJECTS=/s#\(https://api-$n\.robotikfix\.com=[^;|]*\)\(;\|\$\)#\1|rf_ai_allowed\2#" "$E2"; echo "api-$n: member check on"
    else echo "api-$n: this database has no member check function (tell Claude)"; fi
  done
  (cd "$(dirname "$E2")" && docker compose up -d --force-recreate gateway >/dev/null 2>&1) || { cp -p "$E2.bak" "$E2"; fail "the AI gateway did not restart; the old settings were put back."; }
else echo "The AI settings file was not found; skipped."; fi

say "3/4 Security headers on the database addresses"
if grep -q '^(secure) {' "$CF"; then
  cp "$CF" "$CF.bak-sec"
  for n in hq fleet; do
    for f in "$CF" "/srv/robotik/Caddyfile.api-$n"; do
      [ -f "$f" ] && grep -q "^api-$n\.robotikfix\.com {" "$f" || continue
      awk -v h="api-$n.robotikfix.com {" '{print} $0==h{getline l; if(l !~ /import secure/) print " import secure"; print l}' "$f" > /tmp/cf.new && cat /tmp/cf.new > "$f"
    done
  done
  if docker exec caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/tmp/caddy-sec.log 2>&1 && docker exec caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then echo "Done."
  else cat "$CF.bak-sec" > "$CF"; docker exec caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || true; tail -n 5 /tmp/caddy-sec.log; fail "the web-server settings did not pass the check; the old ones were put back."; fi
else echo "The web-server file is different from expected; skipped (tell Claude)."; fi

say "4/4 New passwords need at least 8 characters"
for d in /srv/supabase /srv/supabase-hq /srv/supabase-fleet; do
  [ -f "$d/.env" ] || continue
  cd "$d"; cp -p .env .env.bak-sec
  printf '# Robotik security: shortest password accepted for a new account or a changed password\nservices:\n  auth:\n    environment:\n      GOTRUE_PASSWORD_MIN_LENGTH: "8"\n' > docker-compose.security.yml
  cur=$(grep '^COMPOSE_FILE=' .env | head -n1 | cut -d= -f2- | tr -d "\"'"); old="$cur"
  if [ -z "$cur" ]; then cur=docker-compose.yml; [ -f docker-compose.override.yml ] && cur="$cur:docker-compose.override.yml"; fi
  case ":$cur:" in *:docker-compose.security.yml:*) ;; *) cur="$cur:docker-compose.security.yml"
    if grep -q '^COMPOSE_FILE=' .env; then sed -i "s|^COMPOSE_FILE=.*$|COMPOSE_FILE=$cur|" .env; else echo "COMPOSE_FILE=$cur" >> .env; fi ;; esac
  if docker compose config -q 2>/tmp/sec-compose.err && docker compose up -d --no-deps auth >/dev/null 2>&1; then
    u=$(grep '^SUPABASE_PUBLIC_URL=' .env | head -n1 | cut -d= -f2- | tr -d "\"'"); k=$(grep '^ANON_KEY=' .env | head -n1 | cut -d= -f2- | tr -d "\"'")
    h() { for i in 1 2 3 4 5 6 7 8 9 10; do s=$(curl -s -o /dev/null -w '%{http_code}' --max-time 8 -H "apikey: $k" "$u/auth/v1/health"); [ "$s" = 200 ] && return 0; sleep 3; done; return 1; }
    h || { docker compose restart api-gw >/dev/null 2>&1 || true; h; } && echo "${u#https://}: done, sign-in is working" || { cp -p .env.bak-sec .env; docker compose up -d --no-deps auth >/dev/null 2>&1; fail "sign-in on ${u#https://} did not come back, so the old settings were restored."; }
  else cp -p .env.bak-sec .env; cat /tmp/sec-compose.err; fail "the settings in $d did not pass the check; the old ones were put back."; fi
done
echo; echo "DONE. Now run the security check:"; echo "  curl -fsSL $RAW/security-check.sh | sh"
