#!/bin/sh
# Robotik database check-up: back up, add the missing indexes, make the access rules cheaper, switch on the slow-search log
# and start the report behind System > Database speed in the Workshop App.
# Run on the server as root (Termius):
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.15.1/deploy/server/db-checkup.sh | sh
# No record is changed or deleted. Safe to run again. It never prints a secret.
set -e
ROOT="${RB_ROOT:-/srv}"; RAW="${RB_RAW:-https://raw.githubusercontent.com/robotikfix/robotik-fix-app/${ROBOTIK_REF:-v11.15.1}/deploy/server}"; BIN="${RB_BIN:-/usr/local/bin/robotik-db-watch}"; CRON="${RB_CRON:-/etc/cron.d/robotik-db-watch}"
say() { printf '\n==> %s\n' "$1"; }
fail() { echo; echo "STOPPED: $1"; echo "Send Claude a screenshot of this."; exit 1; }
[ "$(id -u)" = "0" ] || fail "please run as root."
[ -f "$ROOT/supabase-hq/.env" ] || fail "the HQ database was not found."
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
cat > "$T/sums" <<'SUMS'
0f16e05217ddcd6d8257016c8469cbee5c6a0f0856638694cea2cfcce88502cb  db-tune.sql
5fdec4de8f3bcb78bde2733055e7ea96f0b6e56b68fe9967866c79897cf435e0  db-health.sql
bdb69487bb328890f1818b3959c40c211b6b15d98eb73379c79be22a9ab51b4d  db-watch.sh
SUMS
for f in db-tune.sql db-health.sql db-watch.sh; do curl -fsSL "$RAW/$f" -o "$T/$f" < /dev/null || fail "could not download $f."; done
(cd "$T" && sha256sum -c --quiet sums) || fail "a file is not the one this release was tested with. Nothing was run."

say "Backing up all databases first"
command -v robotik-backup >/dev/null || fail "robotik-backup is not installed."
robotik-backup || fail "the backup did not finish, so nothing was changed."

for D in "$ROOT"/supabase "$ROOT"/supabase-*; do
  [ -f "$D/.env" ] || continue
  N=${D##*/supabase}; N=${N#-}; C="${N:-supabase}-db"
  docker ps --format '{{.Names}}' | grep -qx "$C" || { echo "$C is not running: skipped"; continue; }
  PW=$(grep '^POSTGRES_PASSWORD=' "$D/.env" | head -n1 | cut -d= -f2- | tr -d "\"'")
  db() { docker exec -i -e PGPASSWORD="$PW" "$C" psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
  say "$C: indexes"
  db < "$T/db-tune.sql" > "$T/out" 2> "$T/err" || { grep -v NOTICE "$T/err" || true; fail "$C refused the update (nothing was changed in it)."; }
  printf 'Indexes added now: %s. ' "$(grep -c 'INDEX ADDED' "$T/err" || true)"; echo "Rules made cheaper now: $(sed -n 's/.*RULES MADE CHEAPER: //p' "$T/err")"
  # Slow searches by the apps are noted from half a second. What was searched for is never written down (log_parameter_max_length 0).
  db > /dev/null 2> "$T/err" <<'S' || { cat "$T/err"; fail "$C: the slow-search log could not be switched on (the indexes are in)."; }
create schema if not exists extensions;
create extension if not exists pg_stat_statements with schema extensions;
alter role authenticator set log_min_messages = 'log';
alter role authenticator set log_min_duration_statement = '500ms';
alter role authenticator set log_parameter_max_length = 0;
alter role authenticator set log_error_verbosity = 'terse';
select case when current_setting('log_line_prefix') like '%q=\%Q%' then 'select 1' else 'alter system set log_line_prefix = ' || quote_literal(current_setting('log_line_prefix') || 'q=%Q ') end \gexec
select pg_reload_conf();
set search_path = extensions, public;
select pg_stat_statements_reset();
notify pgrst, 'reload schema';
S
  # the apps' connections pick the new settings up when they reconnect
  R="${N:-supabase}-rest"; docker ps --format '{{.Names}}' | grep -qx "$R" && docker restart "$R" > /dev/null && echo "Slow-search log is on."
  if [ "$C" = hq-db ]; then db < "$T/db-health.sql" | grep -qx 'health|1' || fail "the report table could not be made."; echo "Report table is ready."; fi
done

say "Starting the 15-minute report"
install -m 755 "$T/db-watch.sh" "$BIN"
printf '*/15 * * * * root %s >/dev/null 2>&1\n' "$BIN" > "$CRON"; chmod 644 "$CRON"
"$BIN" < /dev/null || fail "the first report did not finish."
echo
echo "DONE. In the Workshop App (version 11.14.0 or later) open System > Database speed."
