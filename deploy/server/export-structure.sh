#!/bin/sh
# Robotik server: write down the STRUCTURE of every database (tables, rules, functions, permissions). READ ONLY.
# No customer record, password or key is written: records are never read, and any function text that looks like a key stops the export.
# Run as root:   sh export-structure.sh
# Result: /root/robotik-structure.tgz . Download it with Termius (SFTP) and attach it to the chat with Claude.
set -e
ROOT="${RB_ROOT:-/srv}"; OUT="${RB_OUT:-/root/robotik-structure.tgz}"
[ "$(id -u)" = "0" ] || { echo "Please run as root."; exit 1; }
umask 077; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; mkdir "$T/robotik-structure"
for D in "$ROOT"/supabase "$ROOT"/supabase-*; do
  [ -f "$D/.env" ] || continue; N=${D##*/supabase}; N=${N#-}; C="${N:-supabase}-db"; N=${N:-motami}
  docker ps --format '{{.Names}}' | grep -qx "$C" || { echo "$C is not running: skipped"; continue; }
  PW=$(grep '^POSTGRES_PASSWORD=' "$D/.env" | head -n1 | cut -d= -f2- | tr -d "\"'"); F="$T/robotik-structure/$N.sql"
  docker exec -e PGPASSWORD="$PW" "$C" pg_dump -h 127.0.0.1 -U supabase_admin -d postgres --schema-only --no-owner --schema=public > "$F" < /dev/null || { echo "STOPPED: $N could not be read."; exit 1; }
  if grep -Eq 'eyJ[A-Za-z0-9_-]{30,}|sb_secret_[A-Za-z0-9]{8,}|sk_(live|test)_[A-Za-z0-9]{8,}|RFC-[0-9A-F]{24}|PRIVATE KEY' "$F"; then echo "STOPPED: something in $N looks like a key, so nothing was written. Tell Claude."; exit 1; fi
  grep -Eq '^COPY .* FROM stdin|^INSERT INTO ' "$F" && { echo "STOPPED: unexpected records in $N."; exit 1; }
  echo "$N: $(grep -c '^CREATE TABLE' "$F") tables, $(grep -c '^CREATE FUNCTION' "$F") functions, $(grep -c '^CREATE POLICY' "$F") rules"
done
tar -C "$T" -czf "$OUT" robotik-structure; echo "DONE: $OUT ($(du -h "$OUT" | cut -f1)). Nothing was changed."
