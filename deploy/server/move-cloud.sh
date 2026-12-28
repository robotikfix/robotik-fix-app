#!/bin/bash
# Robotik server: copy a Supabase cloud project into its own database on this
# server (installed first with install-extra-database.sh).
#
#   hq    = Robotik Fix workshop project  -> https://api-hq.robotikfix.com
#   fleet = Robotik Fleet Cloud           -> https://api-fleet.robotikfix.com
#
# Run on the server as root:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.15.1/deploy/server/move-cloud.sh -o /root/move-cloud.sh
#   bash /root/move-cloud.sh hq          (test copy)
#   bash /root/move-cloud.sh hq final    (the real move)
#
# test  (default): copies everything into the server database so it can be
#       checked. The cloud project is only READ, never changed, and the apps
#       keep using the cloud. Timed jobs are copied but left switched OFF.
#       Can be run as many times as needed (each run starts from empty).
# final: the real move, with staff stopped. Copies again from empty, checks
#       the counts, switches the timed jobs ON here and OFF in the cloud (so
#       nothing runs twice), then locks the server copy against re-running.
#
# You type the cloud database password into a hidden prompt here on the
# server. It is kept in a root-only temporary file for the run and deleted at
# the end. It is never printed or sent anywhere except to Supabase.

set -euo pipefail
trap 'echo; echo "STOPPED unexpectedly at line $LINENO. Nothing in the cloud was changed. Send Claude a screenshot."' ERR
NAME="${1:-}"; MODE="${2:-test}"
case "$NAME" in
  hq)    REF="pispfmbqjxewonqswcmr"; DOMAIN="api-hq.robotikfix.com";    TITLE="Robotik Fix (workshop)" ;;
  fleet) REF="privpquzaadatfhbwsic"; DOMAIN="api-fleet.robotikfix.com"; TITLE="Robotik Fleet Cloud" ;;
  *) echo "Usage: bash move-cloud.sh hq|fleet [test|final]"; exit 1 ;;
esac
case "$MODE" in test|final) ;; *) echo "Mode must be test or final."; exit 1 ;; esac
DIR="/srv/supabase-$NAME"
WORK="/srv/move/$NAME"

say() { printf '\n==> %s\n' "$1"; }
fail() { echo; echo "STOPPED: $1"; echo "Nothing in the cloud was changed. Send Claude a screenshot of this."; exit 1; }
[ "$(id -u)" = "0" ] || fail "please run as root."
[ -f "$DIR/.env" ] || fail "the $NAME database is not installed yet (install-extra-database.sh $NAME)."
[ -f "$DIR/.moved" ] && fail "the $NAME move was already finished on $(cat "$DIR/.moved"). Running it again would overwrite live data."
[ -e /dev/tty ] || fail "this needs to be run in a Termius window (it asks for a password)."
[ -t 0 ] || fail "run it from the downloaded file: bash /root/move-cloud.sh $NAME"

envval() { grep "^$1=" "$DIR/.env" | head -n1 | cut -d= -f2-; }
PGPW=$(envval POSTGRES_PASSWORD); SRK=$(envval SERVICE_ROLE_KEY)
[ -n "$PGPW" ] && [ -n "$SRK" ] || fail "could not read the server database settings."

rm -rf "$WORK"; mkdir -p "$WORK"; chmod 700 "$WORK"
ENVF="$WORK/src.env"
cleanup() { rm -f "$ENVF"; }
trap cleanup EXIT

echo
echo "Moving: $TITLE  ->  https://$DOMAIN   (mode: $MODE)"
if [ "$MODE" = "final" ]; then
  echo
  echo "FINAL MOVE. All staff and fleet users must have stopped entering work."
  printf 'Type YES to continue: ' > /dev/tty; read -r ok < /dev/tty
  [ "$ok" = "YES" ] || fail "not confirmed."
fi

say "Connecting to the cloud database"
echo "Type the DATABASE password of the Supabase project \"$TITLE\"."
echo "(Supabase > Project Settings > Database. If you don't know it, reset it there;"
echo " that does not affect the apps.) Nothing is shown while you type."
printf 'Password: ' > /dev/tty; stty -echo < /dev/tty; read -r PW < /dev/tty; stty echo < /dev/tty; echo > /dev/tty
[ -n "$PW" ] || fail "no password typed."
umask 077; printf 'PGPASSWORD=%s\n' "$PW" > "$ENVF"; unset PW

IMG=$(docker inspect "$NAME-db" --format '{{.Config.Image}}' 2>/dev/null) || fail "the $NAME database is not running."
SH=""; SU=""
for cand in "db.$REF.supabase.co postgres" "aws-0-eu-west-3.pooler.supabase.com postgres.$REF" "aws-1-eu-west-3.pooler.supabase.com postgres.$REF"; do
  set -- $cand
  if docker run --rm --network host --env-file "$ENVF" -e PGSSLMODE=require -e PGCONNECT_TIMEOUT=15 --entrypoint psql "$IMG" \
       -h "$1" -p 5432 -U "$2" -d postgres -tAc 'select 1' >/dev/null 2>"$WORK/conn.err"; then SH="$1"; SU="$2"; break; fi
done
if [ -z "$SH" ]; then
  grep -qi "password authentication failed" "$WORK/conn.err" && fail "the cloud database password was not accepted."
  tail -n 3 "$WORK/conn.err"; fail "could not reach the cloud database."
fi
echo "Connected to the cloud ($SH)."

SRCQ() { docker run --rm --network host --env-file "$ENVF" -e PGSSLMODE=require --entrypoint psql "$IMG" -h "$SH" -p 5432 -U "$SU" -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
SRCDUMP() { docker run --rm --network host --env-file "$ENVF" -e PGSSLMODE=require --entrypoint pg_dump "$IMG" -h "$SH" -p 5432 -U "$SU" -d postgres "$@"; }
DST() { docker exec -e PGPASSWORD="$PGPW" "$NAME-db" psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
DSTIN() { docker exec -i -e PGPASSWORD="$PGPW" "$NAME-db" psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }

say "Emptying the server copy (start from clean)"
cd "$DIR"
docker compose down >/dev/null 2>&1 || true
rm -rf volumes/db/data
find volumes/storage -mindepth 1 -delete 2>/dev/null || true
docker compose up -d >/dev/null 2>&1 || true
# Wait for every service to be healthy (storage can take a few minutes on a fresh start).
ok=""; for i in $(seq 1 60); do
  st=$(docker compose ps --format '{{.Name}} {{.Health}}' 2>/dev/null)
  if [ -n "$st" ] && ! echo "$st" | grep -qE ' (starting|unhealthy)$'; then ok=1; break; fi
  [ "$i" = 30 ] && docker compose restart storage >/dev/null 2>&1 || true
  sleep 5
done
[ "$(docker inspect -f '{{.State.Health.Status}}' "$NAME-db" 2>/dev/null)" = healthy ] || { docker compose ps; fail "the $NAME database did not start again."; }
[ -n "$ok" ] || { docker compose ps; fail "some $NAME services did not become healthy after 5 minutes."; }
echo "All $NAME services are healthy."
docker network connect "supabase-${NAME}_default" caddy 2>/dev/null || true
for i in $(seq 1 30); do DST -c 'select 1' >/dev/null 2>&1 && break; sleep 2; done
DST -c "select count(*) from auth.users" >/dev/null 2>&1 || fail "the sign-in tables are not ready on the server."
DST -c "create extension if not exists pg_cron; create extension if not exists pg_net;" >/dev/null || fail "could not prepare the timed-jobs feature."
echo "Empty and ready."

say "Reading the cloud project"
INTERNAL="'information_schema','auth','storage','realtime','_realtime','extensions','graphql','graphql_public','vault','pgsodium','pgsodium_masks','net','cron','supabase_functions','supabase_migrations','pgbouncer','_analytics','_supavisor','pgtle','repack'"
SCHEMAS=$(SRCQ -c "select string_agg(nspname, ' ' order by nspname) from pg_namespace where nspname not like 'pg\_%' and nspname not in ($INTERNAL)")
[ -n "$SCHEMAS" ] || fail "no app tables found in the cloud project."
NS=""; INLIST=""
for s in $SCHEMAS; do NS="$NS -n $s"; INLIST="$INLIST,'$s'"; done; INLIST=${INLIST#,}
echo "App sections: $SCHEMAS"

say "Copying the table structure, functions and security rules"
SRCDUMP --schema-only --quote-all-identifiers $NS > "$WORK/schema.sql" 2>"$WORK/dump.err" || { tail -n 5 "$WORK/dump.err"; fail "could not read the structure."; }
sed -i -e '/^CREATE SCHEMA "public";$/d' -e '/^COMMENT ON SCHEMA "public" IS /d' -e '/pg_attver/d' "$WORK/schema.sql"
# (pg_attver is a Supabase-cloud-only column setting; it has no meaning on this server)
DST -c "select rolname from pg_roles" > "$WORK/roles.txt"
python3 - "$WORK/schema.sql" "$WORK/roles.txt" <<'PY'
import re, sys
path, rolesf = sys.argv[1], sys.argv[2]
roles = set(open(rolesf).read().split()) | {'PUBLIC'}
out, dropped = [], 0
for line in open(path).read().split('\n'):
    if re.match(r'^(GRANT|REVOKE|ALTER DEFAULT PRIVILEGES)\b', line):
        named = re.findall(r'(?:\bTO|\bFROM|FOR ROLE)\s+"([^"]+)"', line)
        if any(r not in roles for r in named):
            dropped += 1; continue
    m = re.search(r' OWNER TO "([^"]+)";$', line)
    if m and m.group(1) not in roles:
        line = line.replace('OWNER TO "%s"' % m.group(1), 'OWNER TO "postgres"')
    out.append(line)
open(path, 'w').write('\n'.join(out))
print('Permission lines for roles that do not exist here (skipped):', dropped)
PY
DSTIN -1 < "$WORK/schema.sql" > "$WORK/schema.log" 2>&1 || { tail -n 8 "$WORK/schema.log"; fail "the structure did not load on the server."; }
echo "Done."

say "Copying the records"
SRCDUMP --data-only --quote-all-identifiers $NS > "$WORK/data.sql" 2>"$WORK/dump.err" || { tail -n 5 "$WORK/dump.err"; fail "could not read the records."; }
{ echo "SET session_replication_role = replica;"; cat "$WORK/data.sql"; } | DSTIN -1 > "$WORK/data.log" 2>&1 || { tail -n 8 "$WORK/data.log"; fail "the records did not load on the server."; }
echo "Done."

say "Copying the logins (passwords stay the same) and file folders"
cols() { "$1" -c "select string_agg(quote_ident(attname), ',' order by attnum) from pg_attribute where attrelid = '$2'::regclass and attnum > 0 and not attisdropped and attgenerated = ''"; }
for t in auth.users auth.identities storage.buckets; do
  sc=$(cols SRCQ "$t"); dc=$(cols DST "$t")
  common=$(printf '%s\n' "$sc" | tr ',' '\n' | grep -Fx -f <(printf '%s\n' "$dc" | tr ',' '\n') | paste -sd, - || true)
  [ -n "$common" ] || fail "could not match the columns of $t."
  SRCQ -c "\\copy (select $common from $t) to stdout" \
    | DSTIN -c "set session_replication_role = replica" -c "\\copy $t($common) from stdin" > "$WORK/copy.log" 2>&1 \
    || { tail -n 5 "$WORK/copy.log"; fail "could not copy $t."; }
done
echo "Logins: $(DST -c 'select count(*) from auth.users')"

say "Copying the extra security rules for logins and files"
SRCQ -c "
select 'set search_path = public, extensions;';
select format('drop policy if exists %I on %I.%I; create policy %I on %I.%I as %s for %s to %s%s%s;',
  policyname, schemaname, tablename, policyname, schemaname, tablename, permissive, cmd,
  array_to_string(array(select quote_ident(r) from unnest(roles) r), ','),
  case when qual is not null then ' using (' || qual || ')' else '' end,
  case when with_check is not null then ' with check (' || with_check || ')' else '' end)
from pg_policies where schemaname in ('auth','storage');
select pg_get_triggerdef(t.oid) || ';'
from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
  join pg_proc p on p.oid = t.tgfoid join pg_namespace pn on pn.oid = p.pronamespace
where n.nspname in ('auth','storage') and not t.tgisinternal and pn.nspname not in ('auth','storage');
" > "$WORK/extras.sql"
DSTIN < "$WORK/extras.sql" > "$WORK/extras.log" 2>&1 || { tail -n 5 "$WORK/extras.log"; fail "the extra security rules did not load."; }
echo "Rules: $(grep -c 'create policy' "$WORK/extras.sql" || true), sign-up hooks: $(grep -ci 'CREATE TRIGGER' "$WORK/extras.sql" || true)"

say "Copying saved secret keys (encrypted again with this server's key)"
nsec=0
while IFS= read -r sname; do
  [ -n "$sname" ] || continue
  SECRETVAL=$(SRCQ -c "select decrypted_secret from vault.decrypted_secrets where name = '$sname'")
  SECRETDESC=$(SRCQ -c "select coalesce(description, '') from vault.secrets where name = '$sname'")
  export SECRETVAL SECRETDESC SECRETNAME="$sname"
  printf '%s\n' '\getenv v SECRETVAL' '\getenv d SECRETDESC' '\getenv n SECRETNAME' "select vault.create_secret(:'v', :'n', :'d');" \
    | docker exec -i -e PGPASSWORD="$PGPW" -e SECRETVAL -e SECRETDESC -e SECRETNAME "$NAME-db" \
        psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -qAt >/dev/null || fail "could not copy the secret key $sname."
  unset SECRETVAL SECRETDESC SECRETNAME; nsec=$((nsec + 1))
done < <(SRCQ -c "select name from vault.secrets where name is not null order by name")
echo "Secret keys copied: $nsec"

say "Copying the timed jobs"
SRCQ -c "select format('select cron.schedule(%L, %L, %L);', jobname, schedule, command) from cron.job where active order by jobid" > "$WORK/cron.sql"
{ echo 'set role postgres;'; cat "$WORK/cron.sql"; } | DSTIN >/dev/null 2>"$WORK/cron.log" \
  || DSTIN < "$WORK/cron.sql" >/dev/null 2>>"$WORK/cron.log" || { tail -n 5 "$WORK/cron.log"; fail "could not copy the timed jobs."; }
if [ "$MODE" = "final" ]; then
  echo "Timed jobs: $(DST -c 'select count(*) from cron.job where active') switched ON here."
else
  DST -c "select cron.alter_job(jobid, active := false) from cron.job" >/dev/null
  echo "Timed jobs: $(DST -c 'select count(*) from cron.job') copied and left OFF (test run, so nothing is sent twice)."
fi

say "Copying the photos and files"
nf=0; nbad=0
while IFS=$'\t' read -r bucket path mime; do
  [ -n "$path" ] || continue
  enc=$(python3 -c 'import sys, urllib.parse; print(urllib.parse.quote(sys.argv[1]))' "$path")
  if curl -sf -o "$WORK/file.bin" "https://$REF.supabase.co/storage/v1/object/public/$bucket/$enc" \
     && curl -sf -o /dev/null -X POST "https://$DOMAIN/storage/v1/object/$bucket/$enc" \
          -H "Authorization: Bearer $SRK" -H "apikey: $SRK" -H "x-upsert: true" -H "Content-Type: $mime" --data-binary @"$WORK/file.bin"; then
    nf=$((nf + 1)); [ -n "${FIRSTFILE:-}" ] || FIRSTFILE="$bucket/$enc"
  else
    nbad=$((nbad + 1)); echo "  could not copy: $bucket/$path"
  fi
done < <(SRCQ -F $'\t' -c "select bucket_id, name, coalesce(metadata->>'mimetype', 'application/octet-stream') from storage.objects order by 1, 2")
rm -f "$WORK/file.bin"
echo "Files copied: $nf  (failed: $nbad)"

say "Pointing saved links at this server"
# photo links saved inside records (bumped so every phone picks up the new link)
DST -c "set session_replication_role = replica;
  update public.rf_records set
    data = jsonb_set(replace(data::text, 'https://$REF.supabase.co/storage/', 'https://$DOMAIN/storage/')::jsonb, '{_rev}', to_jsonb(rev + 1)),
    rev = rev + 1, updated_at = clock_timestamp()
  where data::text like '%$REF.supabase.co/storage/%';" >/dev/null 2>&1 || true
echo "Records with photo links updated: $(DST -c "select count(*) from public.rf_records where data::text like '%$DOMAIN/storage/%'" 2>/dev/null || echo 0)"
# the workshop database tells the Fleet apps where the Fleet Cloud is
if [ "$NAME" = "hq" ] && [ -f /srv/robotik/apps/cloud/fleet.json ]; then
  FURL=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["url"])' /srv/robotik/apps/cloud/fleet.json)
  FKEY=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["anon"])' /srv/robotik/apps/cloud/fleet.json)
  DST -c "update public.rf_public set value = value || jsonb_build_object('url', '$FURL', 'key', '$FKEY') where key = 'fleet_cloud';" >/dev/null
  echo "Fleet Cloud address for the apps: $(DST -c "select value->>'url' from public.rf_public where key = 'fleet_cloud'")"
fi

say "Checking every table: cloud vs server"
Q=$(SRCQ -c "select string_agg(format('select %L as t, count(*) as n from %I.%I', table_schema || '.' || table_name, table_schema, table_name), ' union all ' order by table_schema, table_name) from information_schema.tables where table_type = 'BASE TABLE' and table_schema in ($INLIST)")
Q="$Q union all select 'auth.users', count(*) from auth.users union all select 'storage.objects', count(*) from storage.objects order by 1"
SRCQ -F ' ' -c "$Q" > "$WORK/src.counts"
DST -F ' ' -c "$Q" > "$WORK/dst.counts"
bad=0; ntab=0
while read -r tname n1; do
  n2=$(awk -v t="$tname" '$1 == t {print $2}' "$WORK/dst.counts"); ntab=$((ntab + 1))
  if [ "$n1" != "${n2:-missing}" ]; then bad=$((bad + 1)); printf '  DIFFERENT  %-34s cloud %s  server %s\n' "$tname" "$n1" "${n2:-missing}"; fi
done < "$WORK/src.counts"
total=$(awk '{s += $2} END {print s}' "$WORK/src.counts")
if [ "$bad" = "0" ]; then echo "All $ntab tables match ($total rows in total)."
elif [ "$MODE" = "final" ]; then fail "$bad of $ntab tables do not match (see above)."
else echo "Note: $bad of $ntab tables differ. In a test run this is normal if someone was entering work during the copy."; fi

say "Checking the server API"
ANON=$(envval ANON_KEY)
echo "App key fingerprint (for Claude): $(printf '%s' "$ANON" | sha256sum | cut -c1-8)"
printf '%-30s %s\n' "Sign-in service (200):" "$(curl -s -o /dev/null -w '%{http_code}' -H "apikey: $ANON" "https://$DOMAIN/auth/v1/health")"
[ -n "${FIRSTFILE:-}" ] && printf '%-30s %s\n' "A copied photo opens (200):" "$(curl -s -o /dev/null -w '%{http_code}' "https://$DOMAIN/storage/v1/object/public/$FIRSTFILE")"

if [ "$MODE" = "final" ]; then
  say "Switching OFF the timed jobs in the cloud (so nothing runs twice)"
  SRCQ -c "select cron.alter_job(jobid, active := false) from cron.job where active" >/dev/null || echo "  (could not switch them off; do it in the Supabase dashboard: Integrations > Cron)"
  echo "Cloud timed jobs still on: $(SRCQ -c 'select count(*) from cron.job where active')"
  date -Is > "$DIR/.moved"
  /usr/local/bin/robotik-backup >/dev/null 2>&1 && echo "Fresh backup taken." || echo "Note: the backup did not run; run robotik-backup --check later."
  echo
  echo "FINAL MOVE DONE for $TITLE. Tell Claude so the apps can be switched to https://$DOMAIN."
else
  echo
  echo "TEST COPY DONE for $TITLE. The cloud was not changed and the apps still use it."
fi
