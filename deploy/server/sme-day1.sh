#!/bin/sh
# AikiBridge SME, Day 1: back up the HQ database, then add the SME fields.
# Run on the server as root (Termius):
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.15.1/deploy/server/sme-day1.sh | sh
#
# What it does:
#   1. Runs the normal encrypted backup (robotik-backup) and stops if it fails.
#   2. Applies sme-day1.sql to the HQ database (api-hq.robotikfix.com).
#      Additive only: existing apps and data are not changed. Safe to run twice.
# It never prints a secret.

set -e
DIR="/srv/supabase-hq"
RAW="https://raw.githubusercontent.com/robotikfix/robotik-fix-app/${ROBOTIK_REF:-v11.15.1}/deploy/server"
say() { printf '\n==> %s\n' "$1"; }
fail() { echo; echo "STOPPED: $1"; echo "Nothing was changed. Send Claude a screenshot of this."; exit 1; }

[ "$(id -u)" = "0" ] || fail "please run as root."
[ -f "$DIR/.env" ] || fail "the HQ database folder $DIR was not found."
docker ps --format '{{.Names}}' | grep -qx hq-db || fail "the HQ database (hq-db) is not running."
PGPW=$(grep '^POSTGRES_PASSWORD=' "$DIR/.env" | head -n1 | cut -d= -f2-)
[ -n "$PGPW" ] || fail "could not read the HQ database settings."

say "1/3 Backing up all databases first"
command -v robotik-backup >/dev/null || fail "robotik-backup is not installed (run setup-backups.sh first)."
robotik-backup || fail "the backup did not finish, so the SME changes were not applied."

say "2/3 Downloading the SME changes"
TMP=$(mktemp); trap 'rm -f "$TMP"' EXIT
curl -fsSL "$RAW/sme-day1.sql" -o "$TMP" || fail "could not download sme-day1.sql."
grep -q 'AikiBridge SME, Day 1' "$TMP" || fail "the downloaded file does not look right."

say "3/3 Applying them to the HQ database"
if ! docker exec -i -e PGPASSWORD="$PGPW" hq-db psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -qAt < "$TMP" >/tmp/sme-day1.out 2>/tmp/sme-day1.err; then
  grep -v NOTICE /tmp/sme-day1.err || true
  fail "the database refused the changes (nothing was saved)."
fi
cat /tmp/sme-day1.out

grep -qx 'columns|7' /tmp/sme-day1.out && grep -qx 'tables|2' /tmp/sme-day1.out && grep -qx 'functions|2' /tmp/sme-day1.out \
  || fail "the check at the end did not match. Send Claude a screenshot."
echo
echo "DONE: AikiBridge SME Day 1 changes are in the HQ database."
echo "Existing AikiBridge, AikiPro and WakaFleet data were not changed."
