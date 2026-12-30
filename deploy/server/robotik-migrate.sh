#!/bin/sh
# Robotik database updates with a history, checksums and undo. Run on the server as root:
#   sh robotik-migrate.sh status        what is in each database (changes nothing)
#   sh robotik-migrate.sh apply         back up, then apply what is missing, in order
#   sh robotik-migrate.sh undo hq 10    back up, then undo the LAST update of one database
# Every file is checked against the fingerprint written below before it runs. A file that differs is refused.
# The history is kept inside each database: rf_private.migrations. Never prints a secret.
set -e
REF="${ROBOTIK_REF:-v11.16.0}"
ROOT="${RB_ROOT:-/srv}"; RAW="${RB_RAW:-https://raw.githubusercontent.com/robotikfix/robotik-fix-app/$REF/deploy/server}"
say() { printf '\n==> %s\n' "$1"; }
fail() { echo; echo "STOPPED: $1"; echo "Send Claude a screenshot of this."; exit 1; }
CMD="${1:-status}"
[ "$(id -u)" = "0" ] || fail "please run as root."
case "$CMD" in status|apply|undo) ;; *) fail "use: status, apply or undo <database> <number>." ;; esac
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
if [ "$CMD" != status ]; then exec 9>"${RB_LOCK:-/var/lock/robotik-migrate}"; flock -n 9 || fail "another update is running."; fi
cat > "$T/list" <<'LIST'
01|hq|sme-day1.sql|8c9f5927e4ed53023298c81ff569dd2fd2106500d89f0c8aeab1e2085ecb73b6|-|-|11.3.0
02|hq|sme-day2.sql|14bffecc9eb010d3f170412fc8c741c2239bd4ab79391e45c4687d39f77bfe85|-|-|11.3.1
03|hq|sme-day4.sql|112636fcafebc0e071591fc03f9aeb7634f83eb6ff5bf65ee50cba9e1ca77afb|-|-|11.4.0
04|hq|security-1.sql|011d46092c80fa8a0b3b13a037093991331214b264de14679b6ebe293ff9ebb8|-|-|11.8.0
05|hq fleet|security-2.sql|634c97ced9a68c7ad98974598a0d7c6a5a62ce7a7611babec678d83959bb83a9|-|-|11.9.0
06|hq|sme-day6.sql|0ccd3cc738a7cf5182b7badde1932b05d8ec9333c969a24313673e5ef780070d|undo/06-undo-sme-day6.sql|55be93f5b50f3a001b7370373ac4a8f7e7b534fed5f106df2036939a18bba7c4|11.13.0
07|hq|join-day1.sql|441cab7d2dd8345fa0ecff7675d8e9365a39bb99580a6709ad272b577fda6c12|undo/07-undo-join-day1.sql|9dce9beb1539d5dd2a8346ffbaf39624cf53f4b9eb5c89455d4c3fb4915254dc|11.15.0
08|hq fleet motami|db-tune.sql|0f16e05217ddcd6d8257016c8469cbee5c6a0f0856638694cea2cfcce88502cb|undo/08-undo-db-tune.sql|bf23313a16666e2d6609dcba23fa67c94e89b3d2b3afba5aa13b17f9af468def|11.14.0
09|hq|db-health.sql|5fdec4de8f3bcb78bde2733055e7ea96f0b6e56b68fe9967866c79897cf435e0|undo/09-undo-db-health.sql|1e84a75590d70f31823e801c8e696f43b2c51dff57035d27ad2508929a05999e|11.14.0
10|hq|release-11.15.1.sql|893ead1b7a73186914364b1501f451c731881a5d558e7e55d1cacde3dd05646e|undo/10-undo-release-11.15.1.sql|4f406e279d4a0dfeb5c2e91758545d8c732117f051bc5db2b6e75a6fa54a923d|11.15.1
11|hq|release-11.16.0.sql|baf118a4cc0963c0fa4a3aedf360f7a2943068943025896699a55beddf589d58|undo/11-undo-release-11.16.0.sql|4ff9534098f0a7f50531527ad3d71e235450246c686980cebfcc162af6920cd0|11.16.0
12|hq|release-11.16.1.sql|767fb2ffe6a5589c4f39ed3ce367f08688e9754ed35b04f165483cdde73a75fa|undo/12-undo-release-11.16.1.sql|d4c301a47641c08296697cbbb1ca7402e5da1ecaf51e8645339d31f7730cabe2|11.16.1
LIST
# RB_BOX=stg- (set by robotik-staging migrate): the staging databases in RB_ROOT, named stg-hq-db, stg-fleet-db, stg-motami-db
folder() { case "$1" in motami) if [ -n "${RB_BOX:-}" ]; then echo "$ROOT/supabase-motami"; else echo "$ROOT/supabase"; fi ;; *) echo "$ROOT/supabase-$1" ;; esac; }
box() { case "$1" in motami) if [ -n "${RB_BOX:-}" ]; then echo "${RB_BOX}motami-db"; else echo supabase-db; fi ;; *) echo "${RB_BOX:-}$1-db" ;; esac; }
here() { [ -f "$(folder "$1")/.env" ] && docker ps --format '{{.Names}}' | grep -qx "$(box "$1")"; }
db() { n=$1; shift; pw=$(grep '^POSTGRES_PASSWORD=' "$(folder "$n")/.env" | head -n1 | cut -d= -f2- | tr -d "\"'"); docker exec -i -e PGPASSWORD="$pw" "$(box "$n")" psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
get() { curl -fsSL "$RAW/$1" -o "$T/f" < /dev/null || fail "could not download $1."; [ "$(sha256sum "$T/f" | cut -d' ' -f1)" = "$2" ] || fail "$1 is not the file this release was tested with (fingerprint differs). Nothing was run."; }
hist() { db "$1" -c "set client_min_messages = warning; create schema if not exists rf_private; revoke all on schema rf_private from public; create table if not exists rf_private.migrations (id text primary key, file text not null, sha256 text not null, release text, applied_at timestamptz not null default now(), undone_at timestamptz); revoke all on rf_private.migrations from public" < /dev/null; }
seen() { db "$1" -c "select case when to_regclass('rf_private.migrations') is null then '' else 'x' end" < /dev/null | grep -q x || return 0; db "$1" -c "select sha256 from rf_private.migrations where id = '$2' and undone_at is null" < /dev/null; }
backup() { if [ -n "${RB_BOX:-}" ]; then say "Staging databases: test records only, no backup needed"; return 0; fi; say "Backing up every database first"; command -v robotik-backup >/dev/null || fail "robotik-backup is not installed."; robotik-backup --check < /dev/null || fail "the backup did not finish or could not be read back, so nothing was changed."; }

if [ "$CMD" = undo ]; then
  N="$2"; I="$3"; here "$N" || fail "database '$N' was not found."
  L=$(db "$N" -c "select max(id) from rf_private.migrations where undone_at is null" < /dev/null); [ "$L" = "$I" ] || fail "only the last update can be undone. In $N that is number ${L:-none}."
  ROW=$(grep "^$I|" "$T/list"); U=$(echo "$ROW" | cut -d'|' -f5); [ "$U" != "-" ] || fail "number $I has no undo file. Restore the backup instead (see the manual)."
  get "$U" "$(echo "$ROW" | cut -d'|' -f6)"; backup
  say "Undoing number $I in $N"; db "$N" < "$T/f" > "$T/o" 2> "$T/e" || { grep -v NOTICE "$T/e" || true; fail "the database refused it (nothing was changed)."; }
  db "$N" -c "update rf_private.migrations set undone_at = now() where id = '$I'" < /dev/null; echo "Undone. Nobody's records were removed."; exit 0
fi

[ "$CMD" = apply ] && backup
for N in hq fleet motami; do
  here "$N" || { [ "$N" = hq ] && fail "the HQ database was not found."; echo; echo "$N: not on this server"; continue; }
  say "$N database"; [ "$CMD" = apply ] && hist "$N"
  while IFS='|' read -r i dbs f sum u usum rel; do
    case " $dbs " in *" $N "*) ;; *) continue ;; esac
    s=$(seen "$N" "$i")
    if [ -n "$s" ]; then [ "$s" = "$sum" ] && { printf '%s  %-22s in place\n' "$i" "$f"; continue; }; printf '%s  %-22s DIFFERENT FILE was used\n' "$i" "$f"; [ "$CMD" = apply ] && fail "$f in $N was applied from a different file. Ask Claude before going on."; continue; fi
    if [ "$f" = security-2.sql ]; then   # needs the server's own key, so its own script runs it; here it is only checked and noted
      if db "$N" -c "select 'yes' where to_regprocedure('rf_private.media_token(text)') is not null" < /dev/null | grep -q yes; then
        [ "$CMD" = apply ] && db "$N" -c "insert into rf_private.migrations(id, file, sha256, release) values ('$i', '$f', '$sum', '$rel') on conflict (id) do update set undone_at = null, applied_at = now()" < /dev/null
        printf '%s  %-22s in place (found)\n' "$i" "$f"
      else printf '%s  %-22s MISSING: run security-update-2.sh, then this again\n' "$i" "$f"; echo x > "$T/miss"; fi; continue; fi
    if [ "$CMD" = status ]; then printf '%s  %-22s not in the history yet\n' "$i" "$f"; continue; fi
    get "$f" "$sum"
    db "$N" < "$T/f" > "$T/o" 2> "$T/e" || { grep -v NOTICE "$T/e" || true; fail "$N refused $f. Nothing from that file was saved; the earlier ones are in."; }
    grep -i "NOT ADDED" "$T/e" || true
    db "$N" -c "insert into rf_private.migrations(id, file, sha256, release) values ('$i', '$f', '$sum', '$rel') on conflict (id) do update set sha256 = excluded.sha256, applied_at = now(), undone_at = null" < /dev/null
    printf '%s  %-22s applied\n' "$i" "$f"
  done < "$T/list"
done
echo; if [ "$CMD" != apply ]; then echo "Nothing was changed."; elif [ -f "$T/miss" ]; then echo "DONE, but one security file is missing (see MISSING above)."; else echo "DONE: every database is up to date with release 11.16.1."; fi
