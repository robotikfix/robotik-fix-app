#!/bin/sh
# Backup restore test: proves the latest backup can really be restored.
# Run on the server as root (Termius):
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.15.1/deploy/server/restore-test.sh | sh
#
# To test the copy kept outside the server (Cloudflare R2) instead:  add the word offsite  (... | sh -s offsite)
#
# What it does:
#   1. Unlocks the newest backup in /srv/backups (with the backup key on this server).
#   2. Starts a temporary, separate database (no network, no ports) and restores every database into it.
#   3. Compares the rows in every table with the live databases (read-only counts).
#   4. Deletes the temporary database and the unlocked files.
# The live databases are only read, never changed. It never prints a secret.

KEY=/root/.robotik-backup-key
DEST=/srv/backups
NAME=robotik-restore-test
say() { printf '\n==> %s\n' "$1"; }
fail() { echo; echo "STOPPED: $1"; echo "Nothing live was changed. Send Claude a screenshot of this."; exit 1; }

[ "$(id -u)" = "0" ] || fail "please run as root."
[ -f "$KEY" ] || fail "the backup key $KEY was not found."
OFF=""
if [ "$1" = offsite ]; then   # sh restore-test.sh offsite = fetch the newest copy back from Cloudflare R2 and test that one
  command -v rclone >/dev/null && [ -x /usr/local/bin/robotik-backup-offsite ] || fail "the off-server copy is not set up (setup-offsite.sh)."
  OFF=$(mktemp -d); trap 'rm -rf "$OFF"' EXIT INT TERM; F=$(rclone lsf r2:robotik-backups/daily --include 'robotik_*.tar.enc' --s3-no-check-bucket | sort | tail -n1); [ -n "$F" ] || fail "no copy was found in R2."
  echo "Fetching $F from Cloudflare R2"; rclone copy "r2:robotik-backups/daily/$F" "$OFF" --s3-no-check-bucket || fail "the copy could not be fetched from R2."; DEST="$OFF"
fi
LATEST=$(ls -t "$DEST"/robotik_*.tar.enc 2>/dev/null | head -n1)
[ -n "$LATEST" ] || fail "no backup found in $DEST (run robotik-backup first)."
docker ps --format '{{.Names}}' | grep -qx hq-db || fail "the HQ database (hq-db) is not running."

umask 077
TMP=$(mktemp -d)
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1; rm -rf "$TMP"; [ -n "$OFF" ] && rm -rf "$OFF"; return 0; }
trap cleanup EXIT INT TERM
docker rm -f "$NAME" >/dev/null 2>&1

say "1/4 Unlocking the newest backup: $(basename "$LATEST") ($(du -h "$LATEST" | cut -f1))"
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:"$KEY" -in "$LATEST" | tar -C "$TMP" -xf - \
  || fail "the backup could not be unlocked or read."
echo "Made on: $(cat "$TMP/created.txt" 2>/dev/null)"
ls "$TMP"/database*.dump >/dev/null 2>&1 || fail "the backup has no database files."

say "2/4 Starting a temporary database (separate from the live ones)"
IMAGE=$(docker inspect -f '{{.Config.Image}}' hq-db)
TPW=$(openssl rand -hex 16)
docker run -d --name "$NAME" --network none -e POSTGRES_PASSWORD="$TPW" "$IMAGE" >/dev/null || fail "could not start the temporary database."
i=0; until docker exec "$NAME" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do i=$((i+1)); [ $i -gt 90 ] && fail "the temporary database did not start."; sleep 2; done
sleep 5
T() { docker exec -i -e PGPASSWORD="$TPW" "$NAME" psql -h 127.0.0.1 -U supabase_admin -d "$1" -qAt -v ON_ERROR_STOP=1 -c "$2" 2>/dev/null \
   || docker exec -i -e PGPASSWORD="$TPW" "$NAME" psql -h 127.0.0.1 -U postgres -d "$1" -qAt -v ON_ERROR_STOP=1 -c "$2"; }
TU=supabase_admin
docker exec -e PGPASSWORD="$TPW" "$NAME" psql -h 127.0.0.1 -U supabase_admin -d postgres -qAt -c "select 1" >/dev/null 2>&1 || TU=postgres

TOTAL_BAD=0
say "3/4 Restoring and comparing each database"
for f in "$TMP"/database*.dump; do
  b=$(basename "$f" .dump); n=${b#database}; n=${n#-}; [ -z "$n" ] && n=main
  if [ "$n" = main ]; then LIVE=supabase-db; ENVF=/srv/supabase/.env; else LIVE="$n-db"; ENVF="/srv/supabase-$n/.env"; fi
  db="restore_$(echo "$n" | tr -c 'a-z0-9\n' '_')"
  echo; echo "--- $n database (live: $LIVE)"
  T postgres "create database $db" >/dev/null || { echo "could not create the test database"; TOTAL_BAD=$((TOTAL_BAD+1)); continue; }
  docker exec -i -e PGPASSWORD="$TPW" "$NAME" pg_restore -h 127.0.0.1 -U "$TU" -d "$db" --no-owner --no-privileges < "$f" >"$TMP/restore-$n.log" 2>&1
  warn=$(grep -c 'error:' "$TMP/restore-$n.log" 2>/dev/null); [ -n "$warn" ] || warn=0
  tables=$(T "$db" "select string_agg(table_name, ' ' order by table_name) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'")
  [ -n "$tables" ] || { echo "RESTORE FAILED: no tables came back"; TOTAL_BAD=$((TOTAL_BAD+1)); continue; }
  LPW=$(grep '^POSTGRES_PASSWORD=' "$ENVF" 2>/dev/null | head -n1 | cut -d= -f2-)
  live_ok=1; docker ps --format '{{.Names}}' | grep -qx "$LIVE" || live_ok=0
  bad=0; cnt=0
  printf '%-34s %10s %10s\n' "table" "backup" "live now"
  for t in $tables; do
    cnt=$((cnt+1))
    r=$(T "$db" "select count(*) from public.\"$t\"" 2>/dev/null || echo "?")
    l="-"
    if [ $live_ok = 1 ]; then
      l=$(docker exec -i -e PGPASSWORD="$LPW" "$LIVE" psql -h 127.0.0.1 -U supabase_admin -d postgres -qAt -c "select count(*) from public.\"$t\"" 2>/dev/null || echo "?")
    fi
    mark=""
    if [ "$r" = "?" ]; then mark="  <-- could not read"; bad=$((bad+1));
    elif [ "$l" != "-" ] && [ "$l" != "?" ] && [ "$l" -gt 0 ] && [ "$r" -eq 0 ]; then mark="  <-- EMPTY in backup"; bad=$((bad+1)); fi
    printf '%-34s %10s %10s%s\n' "$t" "$r" "$l" "$mark"
  done
  echo "$cnt tables restored; $bad problems; $warn restore warnings (warnings about built-in roles or extensions are normal)."
  TOTAL_BAD=$((TOTAL_BAD+bad))
done

say "4/4 Removing the temporary database"
cleanup; trap - EXIT INT TERM
echo
if [ "$TOTAL_BAD" -eq 0 ]; then
  echo "PASSED: the newest backup restores completely. Live counts can be a little higher than the backup"
  echo "(work done since the backup was made) — that is normal."
else
  echo "CHECK NEEDED: $TOTAL_BAD problem(s) above. The live databases were not touched. Send Claude a screenshot."
fi
