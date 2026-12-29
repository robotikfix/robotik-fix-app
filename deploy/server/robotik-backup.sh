#!/bin/sh
# Daily encrypted backup of the Robotik server. Usage: robotik-backup [--check]
# Installed as /usr/local/bin/robotik-backup. Backs up every database on the
# server: the main one (/srv/supabase, MyGarage) and each extra one
# (/srv/supabase-<name>, e.g. hq and fleet), their uploaded files and settings.
set -e
KEY=/root/.robotik-backup-key
DEST=/srv/backups
KEEP_DAYS=14
STAMP=$(date +%Y-%m-%d_%H%M)
OUT="$DEST/robotik_$STAMP.tar.enc"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
umask 077

# dump <dir> <container> <outfile>
dump() {
  pw=$(grep '^POSTGRES_PASSWORD=' "$1/.env" | cut -d= -f2-)
  docker exec -e PGPASSWORD="$pw" "$2" pg_dump -h 127.0.0.1 -U supabase_admin -d postgres -Fc > "$3" 2>"$TMP/err" \
    || docker exec -e PGPASSWORD="$pw" "$2" pg_dump -h 127.0.0.1 -U postgres -d postgres -Fc > "$3" 2>>"$TMP/err" \
    || { cat "$TMP/err"; exit 1; }
  [ -s "$3" ] || { echo "Database dump is empty: $2"; exit 1; }
}

FILES="database.dump storage-files.tgz"
dump /srv/supabase supabase-db "$TMP/database.dump"
tar -C /srv/supabase -czf "$TMP/storage-files.tgz" volumes/storage 2>/dev/null || true
SETTINGS="srv/supabase/.env srv/supabase/docker-compose.robotik.yml"

for d in /srv/supabase-*; do
  [ -f "$d/.env" ] || continue
  n=${d#/srv/supabase-}
  docker ps --format '{{.Names}}' | grep -qx "$n-db" || continue
  dump "$d" "$n-db" "$TMP/database-$n.dump"
  tar -C "$d" -czf "$TMP/storage-$n.tgz" volumes/storage 2>/dev/null || true
  FILES="$FILES database-$n.dump storage-$n.tgz"
  SETTINGS="$SETTINGS ${d#/}/.env ${d#/}/docker-compose.robotik.yml"
done

tar -C / -czf "$TMP/settings.tgz" $SETTINGS srv/robotik/Caddyfile srv/robotik/mgconfig srv/robotik/site srv/robotik-ai/.env 2>/dev/null || true
date -Is > "$TMP/created.txt"

tar -C "$TMP" -cf - $FILES settings.tgz created.txt \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass file:"$KEY" -out "$OUT"

find "$DEST" -name 'robotik_*.tar.enc' -mtime +$KEEP_DAYS -delete
echo "$(date -Is) OK $(basename "$OUT") $(du -h "$OUT" | cut -f1)" >> "$DEST/backup.log"

if [ "$1" = "--check" ]; then
  mkdir "$TMP/check"
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:"$KEY" -in "$OUT" | tar -C "$TMP/check" -xf -
  echo "Backup: $(basename "$OUT") ($(du -h "$OUT" | cut -f1))"
  for f in "$TMP"/check/database*.dump; do
    n=$(docker exec -i supabase-db pg_restore -l < "$f" | grep -c ' TABLE ' || true)
    docker exec -i supabase-db pg_restore -f /dev/null < "$f" 2>"$TMP/err" || { echo "DAMAGED: $(basename "$f") cannot be read to the end"; exit 1; }   # every byte, not only the list
    echo "Decrypted and read back OK: $(basename "$f"): $n tables"
  done
fi
