#!/bin/sh
# Robotik server: daily encrypted backups (database, uploaded files, settings).
#
# Run on the server as root:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.15.1/deploy/server/setup-backups.sh | sh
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
curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.15.1/deploy/server/robotik-backup.sh -o /usr/local/bin/robotik-backup
chmod 700 /usr/local/bin/robotik-backup

say "Scheduling it daily at 02:30 (Lagos time)"
OFF=""; [ -x /usr/local/bin/robotik-backup-offsite ] && OFF=" && /usr/local/bin/robotik-backup-offsite >> /srv/backups/backup.log 2>&1"
cat > /etc/cron.d/robotik-backup <<EOF
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 2 * * * root /usr/local/bin/robotik-backup >> /srv/backups/backup.log 2>&1$OFF
EOF
chmod 644 /etc/cron.d/robotik-backup

say "Running the first backup and checking it"
/usr/local/bin/robotik-backup --check

say "Backups on this server"
ls -lh /srv/backups | grep enc
echo
echo "Daily backups are switched on. Next: a copy off the server."
