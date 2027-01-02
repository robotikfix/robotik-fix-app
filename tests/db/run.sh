#!/usr/bin/env bash
# Runs the database tests on an EMPTY PostgreSQL (16 or newer, with pgvector). Never point it at a real database.
# Uses PGHOST, PGPORT, PGUSER, PGPASSWORD. Each test gets its own new database, which is deleted afterwards.
# What it cannot test: the base structure of the live databases is not in this repository, so only the updates in deploy/server are covered.
cd "$(dirname "$0")"; fail=0
case "${PGHOST:-/var/run}" in localhost|127.0.0.1|/*) ;; *) echo "::error::refusing to run: PGHOST is not this machine"; exit 1 ;; esac
python3 updates-list.py || fail=1
new() { dropdb --if-exists "$1" 2>/dev/null; createdb "$1"; }
for f in *.sql; do d="rft_${f%.sql}"; d=${d//[^a-z0-9_]/_}; new "$d" || { fail=1; continue; }
  out=$(psql -X -d "$d" -f "$f" 2>&1); code=$?; n=$(printf '%s\n' "$out" | grep -c 'NOTICE:  ok ')
  if [ "$code" -eq 0 ] && [ "$n" -gt 0 ]; then echo "✓ $f ($n checks)"; else echo "✗ $f"; echo "::error title=$f::$(printf '%s\n' "$out" | grep -m2 'ERROR\|FAILED\|FATAL')"; fail=1; fi
  [ "$f" = releases.sql ] && [ "$code" -eq 0 ] && { python3 tools/race.py "$d" || { echo "::error title=race.py::many requests at once gave a wrong result"; fail=1; }; }
  dropdb --if-exists "$d"; done
exit $fail
