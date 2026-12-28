#!/bin/sh
# AikiBridge SME: back up, then apply every SME database update in order.
# Run on the server as root (Termius):
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/main/deploy/server/sme-update.sh | sh
# Additive only and safe to run again: updates already applied are simply re-checked.
# It never prints a secret.

set -e
DIR="/srv/supabase-hq"
RAW="https://raw.githubusercontent.com/robotikfix/robotik-fix-app/main/deploy/server"
FILES="sme-day1.sql sme-day2.sql sme-day4.sql sme-day6.sql join-day1.sql"
say() { printf '\n==> %s\n' "$1"; }
fail() { echo; echo "STOPPED: $1"; echo "Send Claude a screenshot of this."; exit 1; }

[ "$(id -u)" = "0" ] || fail "please run as root."
[ -f "$DIR/.env" ] || fail "the HQ database folder $DIR was not found."
docker ps --format '{{.Names}}' | grep -qx hq-db || fail "the HQ database (hq-db) is not running."
PGPW=$(grep '^POSTGRES_PASSWORD=' "$DIR/.env" | head -n1 | cut -d= -f2-)
[ -n "$PGPW" ] || fail "could not read the HQ database settings."

say "Backing up all databases first"
command -v robotik-backup >/dev/null || fail "robotik-backup is not installed."
robotik-backup || fail "the backup did not finish, so no changes were applied."

TMP=$(mktemp); trap 'rm -f "$TMP"' EXIT
for f in $FILES; do
  say "Applying $f"
  curl -fsSL "$RAW/$f" -o "$TMP" || fail "could not download $f."
  grep -q 'AikiBridge SME' "$TMP" || fail "$f does not look right."
  if ! docker exec -i -e PGPASSWORD="$PGPW" hq-db psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -qAt < "$TMP" >/tmp/sme-update.out 2>/tmp/sme-update.err; then
    grep -v NOTICE /tmp/sme-update.err || true
    fail "the database refused $f (nothing from that file was saved)."
  fi
  cat /tmp/sme-update.out
done
grep -qx 'autocode|2' /tmp/sme-update.out || fail "the final check did not match."
echo
echo "DONE: all AikiBridge SME updates are in the HQ database."
echo "Existing AikiBridge, AikiPro and WakaFleet data were not changed."
