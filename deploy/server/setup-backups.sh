#!/bin/sh
# Robotik server: daily encrypted backups (database, uploaded files, settings).
#
# Run on the server as root:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/main/deploy/server/setup-backups.sh | sh
#
# - Installs /usr/local/bin/robotik-backup and a daily schedule (02:30 Lagos).
# - Each backup is encrypted (AES-256) with a key created once on this server
#   at /root/.robotik-backup-key. Without that key the backups cannot be read.
# - Keeps the last 14 days in /srv/backups.
# - Runs one backup now and checks it can be decrypted and read back.
# It never prints the key.

set -e
say() { printf '\n==> %s\n' "$1"; }
[ "$(id -u)" = "0" ] || { echo "Please run as root."; exit 1; }
[ -f /srv/supabase/.env ] || { echo "Install the database first."; exit 1; }

say "Creating the backup key (once)"
if [ -f /root/.robotik-backup-key ]; then
  echo "Key already exists; keeping it."
else
  umask 077
  openssl rand -base64 48 > /root/.robotik-backup-key
  echo "Key created at /root/.robotik-backup-key (readable by root only)."
fi
chmod 600 /root/.robotik-backup-key
mkdir -p /srv/backups && chmod 700 /srv/backups

say "Installing the backup program"
cat > /usr/local/bin/robotik-backup <<'EOF'
#!/bin/sh
# Daily encrypted backup of the Robotik server. Usage: robotik-backup [--check]
set -e
KEY=/root/.robotik-backup-key
DEST=/srv/backups
KEEP_DAYS=14
STAMP=$(date +%Y-%m-%d_%H%M)
OUT="$DEST/robotik_$STAMP.tar.enc"
PGPW=$(grep '^POSTGRES_PASSWORD=' /srv/supabase/.env | cut -d= -f2-)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
umask 077

dump() { docker exec -e PGPASSWORD="$PGPW" supabase-db pg_dump -h 127.0.0.1 -U "$1" -d postgres -Fc; }
dump supabase_admin > "$TMP/database.dump" 2>"$TMP/err" || dump postgres > "$TMP/database.dump" 2>>"$TMP/err" || { cat "$TMP/err"; exit 1; }
[ -s "$TMP/database.dump" ] || { echo "Database dump is empty"; exit 1; }

tar -C /srv/supabase -czf "$TMP/storage-files.tgz" volumes/storage 2>/dev/null || true
tar -C / -czf "$TMP/settings.tgz" srv/supabase/.env srv/supabase/docker-compose.robotik.yml srv/robotik/Caddyfile srv/robotik/mgconfig srv/robotik/site 2>/dev/null || true
date -Is > "$TMP/created.txt"

tar -C "$TMP" -cf - database.dump storage-files.tgz settings.tgz created.txt \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass file:"$KEY" -out "$OUT"

find "$DEST" -name 'robotik_*.tar.enc' -mtime +$KEEP_DAYS -delete
echo "$(date -Is) OK $(basename "$OUT") $(du -h "$OUT" | cut -f1)" >> "$DEST/backup.log"

if [ "$1" = "--check" ]; then
  mkdir "$TMP/check"
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass file:"$KEY" -in "$OUT" | tar -C "$TMP/check" -xf -
  n=$(docker exec -i supabase-db pg_restore -l < "$TMP/check/database.dump" | grep -c ' TABLE ' || true)
  mg=$(docker exec -i supabase-db pg_restore -l < "$TMP/check/database.dump" | grep -c ' TABLE public mg_' || true)
  echo "Backup: $(basename "$OUT") ($(du -h "$OUT" | cut -f1))"
  echo "Decrypted and read back OK: $n tables in total, $mg MyGarage tables."
fi
EOF
chmod 700 /usr/local/bin/robotik-backup

say "Scheduling it daily at 02:30 (Lagos time)"
cat > /etc/cron.d/robotik-backup <<'EOF'
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 2 * * * root /usr/local/bin/robotik-backup >> /srv/backups/backup.log 2>&1
EOF
chmod 644 /etc/cron.d/robotik-backup

say "Running the first backup and checking it"
/usr/local/bin/robotik-backup --check

say "Backups on this server"
ls -lh /srv/backups | grep enc
echo
echo "Daily backups are switched on. Next: a copy off the server."
