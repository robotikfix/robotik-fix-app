#!/bin/sh
# Robotik server: a STAGING (test) copy of every app, beside the live apps, on the same server.
#
#   Live (customers and staff)        Staging (test only, test records)
#   app.robotikfix.com            ->  staging.robotikfix.com
#   mygarage.robotikfix.com       ->  staging-motami.robotikfix.com
#   api-hq.robotikfix.com         ->  api-stg-hq.robotikfix.com
#   api-fleet.robotikfix.com      ->  api-stg-fleet.robotikfix.com
#   api.robotikfix.com            ->  api-stg-motami.robotikfix.com
#
# Run on the server as root (Termius). Get it once:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/main/deploy/server/robotik-staging.sh -o /usr/local/bin/robotik-staging && chmod 700 /usr/local/bin/robotik-staging
# Then:
#   robotik-staging setup        build staging (first time). Safe to run again.
#   robotik-staging update       put the newest version from GitHub on staging (live is NOT touched)
#   robotik-staging promote      put exactly the version you tested on staging onto the live apps
#   robotik-staging migrate      apply waiting database updates to the staging databases only
#   robotik-staging reset        empty the staging databases and start again with test records
#   robotik-staging status       what is on staging and live (changes nothing)
#   robotik-staging remove       take staging away completely (live is not touched)
#
# Safety:
# - Staging has its OWN databases. No customer record is ever copied: only the structure (tables, rules, functions,
#   permissions), the list of database updates already applied, and the photo-folder settings.
# - Live apps, live databases and backups are never changed, except by "promote", which asks first.
# - Staging cannot send WhatsApp, email alerts or run scheduled jobs: their settings are records, and none are copied.
# - Never prints a secret. Every secret stays in /srv/staging/supabase-*/.env (root only).
set -e
ROOT="${RB_STAGE_ROOT:-/srv/staging}"; WEB="${RB_STAGE_WEB:-/srv/robotik/staging}"; CF="${RB_CADDYFILE:-/srv/robotik/Caddyfile}"; PARTS="$(dirname "$CF")"
IP=194.5.152.145; REPO=https://github.com/robotikfix; RAW="https://raw.githubusercontent.com/robotikfix/robotik-fix-app/${ROBOTIK_REF:-main}/deploy/server"
APPS_HOST=staging.robotikfix.com; MG_HOST=staging-motami.robotikfix.com
DBS="hq fleet motami"
say() { printf '\n==> %s\n' "$1"; }
fail() { echo; echo "STOPPED: $1"; echo "Send Claude a screenshot of this."; exit 1; }
[ "$(id -u)" = "0" ] || fail "please run as root."
CMD="${1:-status}"
case "$CMD" in setup|update|promote|migrate|reset|status|remove) ;; *) fail "use: setup, update, promote, migrate, reset, status or remove." ;; esac
if [ "$CMD" != status ]; then exec 9>/var/lock/robotik-staging; flock -n 9 || fail "robotik-staging is already running in another window."; fi
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; umask 077

# ---------- names ----------
host() { case "$1" in hq) echo api-stg-hq.robotikfix.com ;; fleet) echo api-stg-fleet.robotikfix.com ;; motami) echo api-stg-motami.robotikfix.com ;; esac; }
livehost() { case "$1" in hq) echo api-hq.robotikfix.com ;; fleet) echo api-fleet.robotikfix.com ;; motami) echo api.robotikfix.com ;; esac; }
livedir() { case "$1" in motami) echo /srv/supabase ;; *) echo "/srv/supabase-$1" ;; esac; }
livebox() { case "$1" in motami) echo supabase-db ;; *) echo "$1-db" ;; esac; }
sdir() { echo "$ROOT/supabase-$1"; }
sbox() { echo "stg-$1-db"; }
siteurl() { [ "$1" = motami ] && echo "https://$MG_HOST" || echo "https://$APPS_HOST"; }
val() { grep "^$2=" "$1/.env" | head -n1 | cut -d= -f2- | tr -d "\"'"; }
running() { docker ps --format '{{.Names}}' | grep -qx "$1"; }
# psql on a database: q <folder> <container> [psql args]
q() { d=$1; b=$2; shift 2; docker exec -i -e PGPASSWORD="$(val "$d" POSTGRES_PASSWORD)" "$b" psql -h 127.0.0.1 -U supabase_admin -d postgres -qAt "$@"; }
code() { curl -s -o /dev/null -w '%{http_code}' --max-time 20 "$@" || true; }

# ---------- 1. the staging databases ----------
install_db() {
  n=$1; D=$(sdir "$n"); H=$(host "$n"); LD=$(livedir "$n")
  if [ ! -f "$D/.env" ]; then
    say "$n: installing its staging database"
    mkdir -p "$ROOT"; chmod 700 "$ROOT"; cd "$ROOT"
    curl -fsSL https://raw.githubusercontent.com/supabase/supabase/master/docker/setup.sh -o "$T/sb.sh" || fail "could not download the database setup."
    (umask 022; sh "$T/sb.sh" -y --skip-deps --project-dir "supabase-$n") > "$T/sb-$n.log" 2>&1 || { tail -n 15 "$T/sb-$n.log"; fail "the $n staging database setup stopped."; }
    cd "$D"; chmod 600 .env
    setenv() { if grep -q "^$1=" .env; then sed -i "s|^$1=.*$|$1=$2|" .env; else echo "$1=$2" >> .env; fi; }
    setenv COMPOSE_PROJECT_NAME "stg-$n"
    setenv SUPABASE_PUBLIC_URL "https://$H"
    setenv API_EXTERNAL_URL "https://$H/auth/v1"
    setenv SITE_URL "$(siteurl "$n")/"
    setenv ADDITIONAL_REDIRECT_URLS "$(siteurl "$n")/**"
    setenv PROXY_DOMAIN "$H"
    setenv STUDIO_DEFAULT_ORGANIZATION "Robotik Fix STAGING"
    setenv STUDIO_DEFAULT_PROJECT "Robotik $n STAGING"
    setenv ENABLE_PHONE_SIGNUP false
    setenv ENABLE_PHONE_AUTOCONFIRM false
    v=$(val "$LD" ENABLE_EMAIL_AUTOCONFIRM); setenv ENABLE_EMAIL_AUTOCONFIRM "${v:-false}"
    for k in SMTP_HOST SMTP_PORT SMTP_USER SMTP_PASS SMTP_ADMIN_EMAIL SMTP_SENDER_NAME; do v=$(val /srv/supabase "$k"); [ -n "$v" ] && setenv "$k" "$v"; done
    v=$(val /srv/supabase SMTP_SENDER_NAME); [ -n "$v" ] && setenv SMTP_SENDER_NAME "$v STAGING"
    cur=$(grep '^COMPOSE_FILE=' .env | head -n1 | cut -d= -f2- | tr -d "\"'"); [ -z "$cur" ] && cur=docker-compose.yml
    case ":$cur:" in *:docker-compose.robotik.yml:*) ;; *) setenv COMPOSE_FILE "$cur:docker-compose.robotik.yml" ;; esac
    # the live database's server functions (program code only, no secrets) so staging runs the same code
    if [ -d "$LD/volumes/functions" ]; then rm -rf "$D/volumes/functions"; cp -a "$LD/volumes/functions" "$D/volumes/functions"; fi
  fi
  cd "$D"
  cat > docker-compose.robotik.yml <<EOF
# Robotik STAGING: own container names, no host ports. Caddy reaches the gateway as stg-$n-envoy:8000.
services:
  studio:    { container_name: stg-$n-studio }
  api-gw:    { container_name: stg-$n-envoy, ports: !reset [] }
  auth:      { container_name: stg-$n-auth, healthcheck: { start_period: 300s } }
  rest:      { container_name: stg-$n-rest, healthcheck: { start_period: 300s } }
  realtime:  { container_name: stg-$n-realtime, healthcheck: { start_period: 300s } }
  storage:   { container_name: stg-$n-storage, healthcheck: { start_period: 300s } }
  imgproxy:  { container_name: stg-$n-imgproxy }
  meta:      { container_name: stg-$n-meta, healthcheck: { start_period: 300s } }
  functions: { container_name: stg-$n-functions }
  # the first start of a new database can take longer than Supabase's 50 seconds: allow 10 minutes
  db:        { container_name: stg-$n-db, healthcheck: { start_period: 600s, interval: 5s, retries: 120 } }
  supavisor: { container_name: stg-$n-pooler, ports: !reset [] }
EOF
  say "$n: starting its staging database (the first start takes a few minutes)"
  cd "$D"
  # the database reads its start-up files as its own user, so they must be readable (never the .env with the secrets)
  find "$D/volumes" \( -path "$D/volumes/db/data" -o -path "$D/volumes/storage" \) -prune -o -type d -exec chmod a+rx {} + -o -type f -exec chmod a+r {} +
  # the admin panel and the connection pooler are left off on staging to save memory
  ok=0; for _ in 1 2 3; do if docker compose pull -q db auth rest realtime storage imgproxy meta functions api-gw > "$T/pull-$n.log" 2>&1; then ok=1; break; fi; sleep 15; done
  [ $ok = 1 ] || echo "Docker Hub did not answer; using the program copies already on this server."
  if ! docker compose up -d --wait --wait-timeout 900 db auth rest realtime storage imgproxy meta functions api-gw > "$T/up-$n.log" 2>&1; then
    tail -n 4 "$T/up-$n.log"; echo "What the database refused (first lines):"; docker logs "stg-$n-db" 2>&1 | grep -E 'FATAL|ERROR|PANIC' | grep -v 'pg_hba' | sort | uniq -c | sort -rn | head -n 8
    for c in storage rest auth; do echo "stg-$n-$c says:"; docker logs --tail 3 "stg-$n-$c" 2>&1 | cut -c1-200; done
    fail "the $n staging database did not start."; fi
  if docker ps --filter "name=^stg-$n-" --format '{{.Ports}}' | grep -q '0.0.0.0\|:::'; then docker compose down; fail "a $n staging container had an open port, so it was stopped."; fi
  echo "OK: running, no open ports."
}

# ---------- 2. copy the STRUCTURE (never the records) from live to staging ----------
EXCL="-N auth -N storage -N realtime -N _realtime -N extensions -N graphql -N graphql_public -N vault -N pgsodium -N pgsodium_masks -N net -N supabase_functions -N supabase_migrations -N pgbouncer -N cron -N _analytics -N _supavisor"
copy_structure() {
  n=$1; LD=$(livedir "$n"); LB=$(livebox "$n"); D=$(sdir "$n"); B=$(sbox "$n")
  running "$LB" || { echo "$n: the live database is not running here; skipped."; return 0; }
  say "$n: copying the structure (no records) from live to staging"
  # the live database's own extra roles (for example the MechSabi gateway), made on staging without any password or sign-in
  q "$LD" "$LB" -c "select rolname from pg_roles where rolname !~ '^pg_' and rolname not in (select unnest(array['postgres','supabase_admin','supabase_auth_admin','supabase_storage_admin','supabase_realtime_admin','supabase_replication_admin','supabase_read_only_user','supabase_functions_admin','supabase_etl_admin','supabase_privileged_role','authenticator','authenticated','anon','service_role','dashboard_user','pgbouncer','pgsodium_keyholder','pgsodium_keyiduser','pgsodium_keymaker','supabase_superuser']))" < /dev/null > "$T/roles" || true
  while read -r r; do [ -n "$r" ] || continue; echo "$r" | grep -Eq '^[a-z_][a-z0-9_]{0,62}$' || continue
    q "$D" "$B" -c "do \$\$ begin if not exists (select 1 from pg_roles where rolname = '$r') then create role $r nologin; end if; end \$\$" < /dev/null >/dev/null && echo "Role $r made on staging (no sign-in)."; done < "$T/roles"
  if [ "$(q "$D" "$B" -c "select count(*) from pg_tables where schemaname = 'public'")" != 0 ]; then
    # already copied: only bring the permissions up to date (they may have failed before a role existed)
    # shellcheck disable=SC2086
    docker exec -e PGPASSWORD="$(val "$LD" POSTGRES_PASSWORD)" "$LB" pg_dump -h 127.0.0.1 -U supabase_admin -d postgres --schema-only $EXCL < /dev/null 2>/dev/null | grep -E '^(GRANT|REVOKE|ALTER DEFAULT PRIVILEGES) ' > "$T/g.sql" || true
    q "$D" "$B" < "$T/g.sql" > "$T/g.log" 2>&1 || true
    echo "$n staging: structure already copied; permissions brought up to date ($(grep -c ERROR "$T/g.log" || true) lines not accepted). To start again:  robotik-staging reset"; return 0; fi
  # shellcheck disable=SC2086
  docker exec -e PGPASSWORD="$(val "$LD" POSTGRES_PASSWORD)" "$LB" pg_dump -h 127.0.0.1 -U supabase_admin -d postgres --schema-only $EXCL > "$T/s.sql" < /dev/null || fail "$n: the live structure could not be read. Nothing was changed."
  grep -Eq '^COPY .* FROM stdin|^INSERT INTO ' "$T/s.sql" && fail "$n: unexpected records in the structure. Nothing was changed."
  # the list of database updates already applied (so 'migrate' knows what staging has) - file names and dates only
  if [ "$(q "$LD" "$LB" -c "select to_regclass('rf_private.migrations') is not null")" = t ]; then
    docker exec -e PGPASSWORD="$(val "$LD" POSTGRES_PASSWORD)" "$LB" pg_dump -h 127.0.0.1 -U supabase_admin -d postgres --data-only -t rf_private.migrations > "$T/m.sql" < /dev/null
  else : > "$T/m.sql"; fi
  # app triggers on sign-in tables, photo-folder settings and photo-folder rules (Supabase's own schemas are not in the dump)
  q "$LD" "$LB" -v ON_ERROR_STOP=1 > "$T/x.sql" < /dev/null -c "
    select format('drop trigger if exists %I on %I.%I; %s;', t.tgname, n.nspname, c.relname, pg_get_triggerdef(t.oid))
      from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
      join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace
     where n.nspname in ('auth', 'storage') and not t.tgisinternal
       and pn.nspname not in ('auth', 'storage', 'realtime', 'extensions', 'supabase_functions', 'pg_catalog')
    union all
    select format('insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values (%L, %L, %L, %s, %s) on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;',
           id, name, public, coalesce(file_size_limit::text, 'null'), coalesce(quote_literal(allowed_mime_types::text) || '::text[]', 'null'))
      from storage.buckets
    union all
    select format('drop policy if exists %I on %I.%I; create policy %I on %I.%I as %s for %s to %s%s%s;', policyname, schemaname, tablename, policyname, schemaname, tablename,
           permissive, cmd, (select string_agg(quote_ident(r), ', ') from unnest(roles) r),
           coalesce(' using (' || qual || ')', ''), coalesce(' with check (' || with_check || ')', ''))
      from pg_policies where schemaname = 'storage'" || fail "$n: the photo-folder settings could not be read. Nothing was changed."
  if grep -Eq 'eyJ[A-Za-z0-9_-]{30,}|sb_secret_[A-Za-z0-9]{8,}|sk_(live|test)_[A-Za-z0-9]{8,}|PRIVATE KEY' "$T/s.sql" "$T/x.sql"; then fail "$n: something in the structure looks like a key, so nothing was copied. Tell Claude."; fi
  q "$D" "$B" < "$T/s.sql" > "$T/r.log" 2>&1 || true
  q "$D" "$B" < "$T/m.sql" >> "$T/r.log" 2>&1 || true
  q "$D" "$B" < "$T/x.sql" >> "$T/r.log" 2>&1 || true
  mkdir -p "$ROOT/logs"; cp "$T/r.log" "$ROOT/logs/structure-$n.log"
  bad=$(grep 'ERROR' "$T/r.log" | grep -vc 'already exists' || true)
  echo "$n staging: $(q "$D" "$B" -c "select count(*) from pg_tables where schemaname = 'public'") tables, $(q "$D" "$B" -c "select count(*) from pg_policies") rules, $(q "$D" "$B" -c "select count(*) from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname in ('public', 'rf_private')") functions (live: $(q "$LD" "$LB" -c "select count(*) from pg_tables where schemaname = 'public'") tables)"
  if [ "$bad" != 0 ]; then echo "Note: $bad lines were not accepted (kept in $ROOT/logs/structure-$n.log). First ones:"; grep 'ERROR' "$T/r.log" | grep -v 'already exists' | head -n 4; fi
  # private photo links on staging are signed with staging's own key
  if [ "$(q "$D" "$B" -c "select to_regclass('rf_private.settings') is not null")" = t ]; then
    { printf '%s\n' '\getenv k RFKEY' "insert into rf_private.settings values ('media_key', :'k'), ('media_base', :'b') on conflict (key) do update set value = excluded.value;"; } \
      | docker exec -i -e PGPASSWORD="$(val "$D" POSTGRES_PASSWORD)" -e RFKEY="$(val "$D" JWT_SECRET)" "$B" psql -h 127.0.0.1 -U supabase_admin -d postgres -qAt -v ON_ERROR_STOP=1 -v b="https://$(host "$n")" >/dev/null \
      && echo "Private photo links: signed with staging's own key."
  fi
  q "$D" "$B" -c "notify pgrst, 'reload schema'" >/dev/null 2>&1 || true
}

# ---------- 3. the staging copies of the apps, pointed at the staging databases ----------
cat > "$T/rewrite.py" <<'PY'
# Replaces live addresses and public keys with the staging ones in one folder, and keeps the pages' script
# fingerprints (Content-Security-Policy hashes, integrity="...") correct afterwards. Prints no key.
import base64, hashlib, os, re, sys
root, pairs = sys.argv[1], [l.rstrip('\n').split('\t') for l in open(sys.argv[2], encoding='utf8') if '\t' in l]
pairs = [(a, b) for a, b in pairs if a and a != b]
INL = re.compile(r'(<script(?![^>]*\bsrc=)[^>]*>)(.*?)(</script>)', re.S)
h = lambda s, alg='sha256': base64.b64encode(hashlib.new(alg, s.encode('utf8') if isinstance(s, str) else s).digest()).decode()
changed, fixed = set(), 0
for d, dirs, files in os.walk(root):
    dirs[:] = [x for x in dirs if x not in ('.git', 'node_modules', 'tests', 'simlab')]
    for f in files:
        if not f.endswith(('.html', '.js', '.json', '.webmanifest', '.css', '.txt')): continue
        p = os.path.join(d, f)
        try: s = open(p, encoding='utf8').read()
        except UnicodeDecodeError: continue
        old = [m.group(2) for m in INL.finditer(s)] if f.endswith('.html') else []
        t = s
        for a, b in pairs: t = t.replace(a, b)
        if t == s: continue
        if f.endswith('.html'):
            new = [m.group(2) for m in INL.finditer(t)]
            for o, n in zip(old, new):
                if o != n and ("'sha256-%s'" % h(o)) in t: t = t.replace("'sha256-%s'" % h(o), "'sha256-%s'" % h(n)); fixed += 1
        open(p, 'w', encoding='utf8').write(t); changed.add(os.path.abspath(p))
# integrity="..." on local script/style files that changed
for d, dirs, files in os.walk(root):
    dirs[:] = [x for x in dirs if x not in ('.git', 'node_modules', 'tests', 'simlab')]
    for f in files:
        if not f.endswith('.html'): continue
        p = os.path.join(d, f); s = open(p, encoding='utf8').read(); t = s
        for m in re.finditer(r'<(?:script|link)\b[^>]*?(?:src|href)="([^"?#:]+)[^"]*"[^>]*?integrity="(sha(256|384|512))-([^"]+)"', s):
            q = os.path.abspath(os.path.join(d, m.group(1)))
            if q in changed and os.path.isfile(q):
                t = t.replace('integrity="%s-%s"' % (m.group(2), m.group(4)), 'integrity="%s-%s"' % (m.group(2), h(open(q, 'rb').read(), m.group(2)))); fixed += 1
        if t != s: open(p, 'w', encoding='utf8').write(t)
left = [a for a, b in pairs for p in changed if a in open(p, encoding='utf8').read()]
print('%d files pointed at staging, %d fingerprints renewed' % (len(changed), fixed))
if left: print('CHECK: a live address was left in a file'); sys.exit(3)
PY

pairs() {   # live -> staging, one per line, tab between (public keys only; never a secret)
  : > "$T/pairs"
  for n in hq fleet motami; do
    [ -f "$(sdir "$n")/.env" ] || continue
    la=$(val "$(livedir "$n")" ANON_KEY); sa=$(val "$(sdir "$n")" ANON_KEY)
    lp=$(val "$(livedir "$n")" SUPABASE_PUBLISHABLE_KEY); sp=$(val "$(sdir "$n")" SUPABASE_PUBLISHABLE_KEY)
    printf 'https://%s\thttps://%s\nwss://%s\twss://%s\n' "$(livehost "$n")" "$(host "$n")" "$(livehost "$n")" "$(host "$n")" >> "$T/pairs"
    [ -n "$la" ] && [ -n "$sa" ] && printf '%s\t%s\n' "$la" "$sa" >> "$T/pairs"
    [ -n "$lp" ] && [ -n "$sp" ] && printf '%s\t%s\n' "$lp" "$sp" >> "$T/pairs"
  done
  # the apps' own links stay inside staging
  printf 'https://app.robotikfix.com\thttps://%s\nhttps://mygarage.robotikfix.com\thttps://%s\n' "$APPS_HOST" "$MG_HOST" >> "$T/pairs"
  # the old Supabase cloud addresses the apps still recognise are sent to staging too
  printf 'api-hq.robotikfix.com\t%s\napi-fleet.robotikfix.com\t%s\n' "$(host hq)" "$(host fleet)" >> "$T/pairs"
}

get_code() {   # get_code <folder> <repo> [commit]
  if [ -d "$1/.git" ]; then cd "$1"; git fetch -q origin main; git checkout -q -- . 2>/dev/null || true; git clean -qfd -e robots.txt 2>/dev/null || true
  else git clone -q "$REPO/$2.git" "$1"; cd "$1"; fi
  if [ -n "$3" ]; then echo "$3" | grep -Eq '^[0-9a-f]{40}$' || fail "the version must be the full 40-character number."
    git merge-base --is-ancestor "$3" origin/main || fail "that version is not part of the published history."; git checkout -q --detach "$3"
  else git checkout -q -B main origin/main; fi
  printf 'User-agent: *\nDisallow: /\n' > robots.txt
}

put_code() {   # put_code [apps-commit] [motami-commit]
  mkdir -p "$WEB"; chmod 755 "$WEB"
  say "Staging apps: getting the version from GitHub"
  get_code "$WEB/apps" robotik-fix-app "$1"; AV=$(git rev-parse HEAD); grep -o '"version": "[^"]*"' version.json
  get_code "$WEB/mygarage" mygarage "$2"; MV=$(git rev-parse HEAD); grep -o "const V = '[^']*'" sw.js
  say "Pointing the staging apps at the staging databases"
  pairs
  python3 "$T/rewrite.py" "$WEB/apps" "$T/pairs" || fail "the staging apps could not be pointed at staging safely. Live is not affected."
  python3 "$T/rewrite.py" "$WEB/mygarage" "$T/pairs" || fail "staging MotaMi could not be pointed at staging safely. Live is not affected."
  mkdir -p "$WEB/mgconfig"
  sed -e "s|url: ''|url: 'https://$(host motami)'|" -e "s|key: ''|key: '$(val "$(sdir motami)" ANON_KEY)'|" -e "s|moveTo: '[^']*'|moveTo: ''|" "$WEB/mygarage/config.js" > "$WEB/mgconfig/config.js"
  if [ -f /srv/robotik/mgconfig/config.js ]; then   # same AI and picture settings as the live copy, never its database
    for k in aiServer imaginKey vapidPublicKey; do v=$(grep -o "$k: '[^']*'" /srv/robotik/mgconfig/config.js | head -n1); [ -n "$v" ] && sed -i "s|$k: '[^']*'|$v|" "$WEB/mgconfig/config.js"; done
  fi
  chmod 644 "$WEB/mgconfig/config.js"; chmod -R a+rX "$WEB"
  printf 'apps=%s\nmotami=%s\nat=%s\n' "$AV" "$MV" "$(date -Is)" > "$ROOT/tested.txt"
}

# ---------- 4. the web server ----------
caddy_parts() {
  for n in hq fleet motami; do cat > "$PARTS/Caddyfile.api-stg-$n" <<EOF

$(host "$n") {
 import secure
 header X-Robots-Tag "noindex, nofollow"
 @api path /auth/v1/* /rest/v1/* /realtime/v1/* /storage/v1/* /functions/v1/* /graphql/v1/*
 handle @api {
  reverse_proxy stg-$n-envoy:8000
 }
 handle {
  respond "Not found" 404
 }
}
EOF
  done
  cat > "$PARTS/Caddyfile.site-staging" <<'EOF'

staging.robotikfix.com {
 header {
  Strict-Transport-Security "max-age=31536000"
  X-Content-Type-Options "nosniff"
  Referrer-Policy "strict-origin-when-cross-origin"
  X-Frame-Options "SAMEORIGIN"
  X-Robots-Tag "noindex, nofollow"
  -Server
 }
 @fresh path *.html *.webmanifest */sw.js /sw.js */version.json /version.json */ /
 header @fresh Cache-Control "no-cache"
 root * /srv/staging/apps
 file_server {
  hide .git .github deploy tests marketing website
 }
}

staging-motami.robotikfix.com {
 import secure
 header X-Robots-Tag "noindex, nofollow"
 handle /config.js {
  header Cache-Control "no-cache"
  root * /srv/staging/mgconfig
  file_server
 }
 handle {
  root * /srv/staging/mygarage
  file_server {
   hide .git deploy simlab docs sql supabase
  }
 }
}
EOF
  for f in "$PARTS"/Caddyfile.api-stg-* "$PARTS/Caddyfile.site-staging"; do [ -x /usr/local/bin/robotik-shield ] && /usr/local/bin/robotik-shield refit "$f" || true; done
}

web_server() {
  say "Web server: adding the staging addresses"
  grep -q '^(secure)' "$CF" || fail "the web-server file is not the expected one. Nothing was changed."
  caddy_parts
  cp "$CF" "$T/Caddyfile.before"
  for f in "$PARTS"/Caddyfile.api-stg-* "$PARTS/Caddyfile.site-staging"; do h=$(awk 'NF && $1 !~ /^#/ {print $1; exit}' "$f"); grep -q "^$h" "$CF" || cat "$f" >> "$CF"; done
  if ! docker run --rm -v "$CF":/etc/caddy/Caddyfile:ro caddy:2 caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile > "$T/v.log" 2>&1; then
    cat "$T/Caddyfile.before" > "$CF"; tail -n 5 "$T/v.log"; fail "the new web-server settings did not pass the check; the old ones were put back."; fi
  for n in hq fleet motami; do docker network connect "stg-${n}_default" caddy 2>/dev/null || true; done
  if docker inspect -f '{{range .Mounts}}{{.Destination}} {{end}}' caddy | tr ' ' '\n' | grep -qx /srv/staging; then
    docker exec caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile > "$T/r.log" 2>&1 || { cat "$T/Caddyfile.before" > "$CF"; docker exec caddy caddy reload --config /etc/caddy/Caddyfile >/dev/null 2>&1 || true; tail -n 5 "$T/r.log"; fail "the web server refused the settings; the old ones were put back."; }
  else
    # the web server must be restarted once so it can see the staging folder. Everything else it had stays the same.
    V=$(docker inspect -f '{{range .Mounts}}{{if eq .Type "bind"}}-v {{.Source}}:{{.Destination}}{{if not .RW}}:ro{{end}} {{else}}-v {{.Name}}:{{.Destination}} {{end}}{{end}}' caddy)
    N=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' caddy)
    P=$(docker inspect -f '{{range $p, $b := .HostConfig.PortBindings}}{{range $b}}-p {{if .HostIp}}{{.HostIp}}:{{end}}{{.HostPort}}:{{$p}} {{end}}{{end}}' caddy | sed 's#/tcp##g')
    I=$(docker inspect -f '{{.Config.Image}}' caddy)
    echo "$V" | grep -q '/etc/caddy/Caddyfile' && [ -n "$P" ] || { cat "$T/Caddyfile.before" > "$CF"; fail "the web server is set up differently from expected; nothing was changed."; }
    docker rename caddy caddy-before-staging
    docker stop caddy-before-staging >/dev/null
    # shellcheck disable=SC2086
    if docker run -d --name caddy --restart unless-stopped $P $V -v "$WEB":/srv/staging:ro "$I" > /dev/null 2>"$T/run.log"; then
      for net in $N; do [ "$net" = bridge ] || docker network connect "$net" caddy 2>/dev/null || true; done
      sleep 8
      if [ "$(code https://app.robotikfix.com/)" = 200 ]; then docker rm caddy-before-staging >/dev/null
      else docker rm -f caddy >/dev/null; cat "$T/Caddyfile.before" > "$CF"; docker rename caddy-before-staging caddy; docker start caddy >/dev/null; fail "the live apps did not answer after the restart, so the old web server was put back."; fi
    else
      docker rm -f caddy >/dev/null 2>&1 || true; cat "$T/Caddyfile.before" > "$CF"; docker rename caddy-before-staging caddy; docker start caddy >/dev/null; tail -n 3 "$T/run.log"; fail "the web server could not start with staging; the old one was put back."
    fi
  fi
  sleep 10
}

check_dns() {
  say "Checking the staging web addresses"
  miss=""
  for h in $APPS_HOST $MG_HOST $(host hq) $(host fleet) $(host motami); do
    got=$(getent ahostsv4 "$h" | awk 'NR==1{print $1}')
    if [ -z "$got" ]; then miss="$miss $h"; echo "MISSING  $h"; else echo "OK       $h"; fi
  done
  [ -z "$miss" ] || fail "add these in Cloudflare > DNS as A records to $IP (Proxied, orange cloud), wait 2 minutes, then run this again:$miss"
}

tests() {
  say "Testing staging"
  t() { l=$1; shift; printf '%-40s %s\n' "$l" "$(code "$@")"; }
  for _ in 1 2 3 4 5 6; do [ "$(code "https://$APPS_HOST/fleet/")" = 200 ] && break; sleep 10; done
  t "Staging workshop app (200):"          "https://$APPS_HOST/"
  t "Staging WakaFleet (200):"             "https://$APPS_HOST/fleet/"
  t "Staging AikiBridge (200):"            "https://$APPS_HOST/partner/"
  t "Staging AikiBridge SME (200):"        "https://$APPS_HOST/sme/"
  for _ in 1 2 3 4 5 6; do [ "$(code "https://$MG_HOST/")" = 200 ] && break; sleep 10; done
  t "Staging MotaMi (200):"                "https://$MG_HOST/"
  t "Staging hidden folders (404):"        "https://$APPS_HOST/deploy/server/robotik-staging.sh"
  for n in hq fleet motami; do t "Staging $n database (200):" "https://$(host "$n")/auth/v1/health" -H "apikey: $(val "$(sdir "$n")" ANON_KEY)"; done
  t "Live workshop app still (200):"       "https://app.robotikfix.com/"
  t "Live MotaMi still (200):"             "https://mygarage.robotikfix.com/"
  if grep -rqs 'api-hq\.robotikfix\.com\|api-fleet\.robotikfix\.com' "$WEB/apps" --include=*.js --include=*.html --exclude-dir=tests --exclude-dir=.git; then l="CHECK (a live address was left)"; else l=OK; fi
  printf '%-40s %s\n' "Staging points at staging only:" "$l"
}

show() {
  printf 'Staging:  apps %s   MotaMi %s\n' "$(grep -o '"version": "[^"]*"' "$WEB/apps/version.json" 2>/dev/null | cut -d'"' -f4)" "$(grep -o "const V = '[^']*'" "$WEB/mygarage/sw.js" 2>/dev/null | cut -d"'" -f2)"
  printf 'Live:     apps %s   MotaMi %s\n' "$(grep -o '"version": "[^"]*"' /srv/robotik/apps/version.json 2>/dev/null | cut -d'"' -f4)" "$(grep -o "const V = '[^']*'" /srv/robotik/mygarage/sw.js 2>/dev/null | cut -d"'" -f2)"
}

# ---------- commands ----------
case "$CMD" in
setup)
  command -v python3 >/dev/null || fail "python3 is missing."
  [ -d /srv/robotik/apps/.git ] && [ -f /srv/supabase/.env ] || fail "the live apps were not found on this server."
  avail=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo); disk=$(df -Pm /srv | awk 'NR==2{print $4}')
  echo "Free memory: ${avail} MB, free disk: ${disk} MB"
  if [ ! -f "$(sdir hq)/.env" ]; then [ "$avail" -ge 3000 ] || fail "staging needs about 3 GB of free memory and the server has ${avail} MB. Nothing was changed."; fi
  [ "$disk" -ge 15000 ] || fail "staging needs about 15 GB of free disk. Nothing was changed."
  check_dns
  for n in $DBS; do install_db "$n"; done
  for n in $DBS; do copy_structure "$n"; done
  put_code
  web_server
  tests
  echo; show
  echo; echo "Free memory now: $(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo) MB"
  echo; echo "DONE. Staging: https://$APPS_HOST (apps) and https://$MG_HOST (MotaMi). Use test records only." ;;
update)
  [ -d "$WEB/apps/.git" ] || fail "staging is not set up yet. Run:  robotik-staging setup"
  put_code "$2" "$3"; tests; echo; show
  echo; echo "DONE. Test on staging. When it is right:  robotik-staging promote" ;;
promote)
  [ -f "$ROOT/tested.txt" ] || fail "nothing has been put on staging yet."
  A=$(sed -n 's/^apps=//p' "$ROOT/tested.txt"); M=$(sed -n 's/^motami=//p' "$ROOT/tested.txt")
  show; echo; echo "This puts the staging version on the LIVE apps for everybody (apps $(echo "$A" | cut -c1-7), MotaMi $(echo "$M" | cut -c1-7))."
  echo "If this release has database updates, run them on live first (the release notes say so)."
  printf 'Type YES to go ahead: '; read -r ok; [ "$ok" = YES ] || { echo "Nothing was changed."; exit 0; }
  curl -fsSL "$RAW/update-all.sh" -o /root/update-all.sh || fail "could not download update-all.sh. Nothing was changed."
  sh /root/update-all.sh "$A" "$M" ;;
migrate)
  [ -f "$(sdir hq)/.env" ] || fail "staging is not set up yet."
  curl -fsSL "$RAW/robotik-migrate.sh" -o "$T/m.sh" || fail "could not download robotik-migrate.sh."
  RB_ROOT="$ROOT" RB_BOX=stg- RB_LOCK=/var/lock/robotik-migrate-staging sh "$T/m.sh" "${2:-apply}" ;;
reset)
  [ -f "$(sdir hq)/.env" ] || fail "staging is not set up yet."
  printf 'This empties the STAGING databases (test records only; live is not touched). Type YES: '; read -r ok; [ "$ok" = YES ] || { echo "Nothing was changed."; exit 0; }
  for n in $DBS; do D=$(sdir "$n"); [ -f "$D/.env" ] || continue; say "$n: emptying staging"; (cd "$D" && docker compose down -v >/dev/null 2>&1 || true); rm -rf "$D/volumes/db/data" "$D/volumes/storage"; install_db "$n"; copy_structure "$n"; done
  for n in $DBS; do docker network connect "stg-${n}_default" caddy 2>/dev/null || true; done
  tests ;;
status)
  show; echo
  for n in $DBS; do printf '%-8s staging database: %s\n' "$n" "$(running "$(sbox "$n")" && echo running || echo 'not running')"; done
  [ -f "$ROOT/tested.txt" ] && { echo; cat "$ROOT/tested.txt"; }
  echo; echo "Free memory: $(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo) MB" ;;
remove)
  printf 'This removes staging completely (its databases, test records and addresses). Live is not touched. Type YES: '; read -r ok; [ "$ok" = YES ] || { echo "Nothing was changed."; exit 0; }
  for n in $DBS; do D=$(sdir "$n"); [ -f "$D/.env" ] && (cd "$D" && docker compose down -v >/dev/null 2>&1 || true); done
  cp "$CF" "$T/Caddyfile.before"
  python3 - "$CF" <<'PY'
import re, sys
f = sys.argv[1]; s = open(f, encoding='utf8').read()
hosts = ('staging.robotikfix.com', 'staging-motami.robotikfix.com', 'api-stg-hq.robotikfix.com', 'api-stg-fleet.robotikfix.com', 'api-stg-motami.robotikfix.com')
out, depth, skip = [], 0, False
for l in s.split('\n'):
    if depth == 0 and l.split(' ')[0] in hosts and l.rstrip().endswith('{'): skip = True
    if skip:
        depth += l.count('{') - l.count('}')
        if depth == 0: skip = False
        continue
    out.append(l)
open(f, 'w', encoding='utf8').write(re.sub(r'\n{3,}', '\n\n', '\n'.join(out)))
PY
  if docker exec caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then rm -f "$PARTS"/Caddyfile.api-stg-* "$PARTS/Caddyfile.site-staging"
  else cat "$T/Caddyfile.before" > "$CF"; fail "the web server refused the change; staging addresses were left in place (databases are stopped)."; fi
  rm -rf "$ROOT" "$WEB/apps" "$WEB/mygarage" "$WEB/mgconfig"
  echo "DONE. Staging was removed. (You can also delete the 5 staging records in Cloudflare.)"
  printf '%-34s %s\n' "Live workshop app still (200):" "$(code https://app.robotikfix.com/)" ;;
esac
