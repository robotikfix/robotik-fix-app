#!/bin/sh
# Robotik server: copy the daily encrypted backups to Cloudflare R2 (off the server).
#
# Run on the server as root:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.16.0/deploy/server/setup-offsite.sh | sh
#
# It asks for the R2 endpoint, Access Key ID and Secret Access Key on the
# server itself (the secret is not shown while you paste it) and stores them in
# /root/.config/rclone/rclone.conf (root only). They never leave the server.
# Backups are already encrypted before upload; R2 only ever sees scrambled files.
# Keeps 30 days of copies in R2.

set -e
say() { printf '\n==> %s\n' "$1"; }
[ "$(id -u)" = "0" ] || { echo "Please run as root."; exit 1; }
[ -x /usr/local/bin/robotik-backup ] || { echo "Set up daily backups first (setup-backups.sh)."; exit 1; }

BUCKET="robotik-backups"

say "Installing rclone (the copy tool)"
apt-get install -y -qq rclone >/dev/null
rclone version | head -n1

say "Cloudflare R2 details (paste each one, then press Enter)"
printf 'S3 API endpoint (starts with https:// and ends with r2.cloudflarestorage.com): '
read -r ENDPOINT < /dev/tty
ENDPOINT=$(printf '%s' "$ENDPOINT" | tr -d ' \r' | sed "s|/$BUCKET/*$||; s|/*$||")
case "$ENDPOINT" in
  https://*.r2.cloudflarestorage.com) ;;
  *) echo "That does not look like an R2 endpoint. Nothing was saved."; exit 1 ;;
esac
printf 'Access Key ID: '
read -r KEYID < /dev/tty
KEYID=$(printf '%s' "$KEYID" | tr -d ' \r')
printf 'Secret Access Key (hidden while you paste): '
stty -echo < /dev/tty
read -r SECRET < /dev/tty
stty echo < /dev/tty
echo
SECRET=$(printf '%s' "$SECRET" | tr -d ' \r')
[ -n "$KEYID" ] && [ -n "$SECRET" ] || { echo "Key ID or secret was empty. Nothing was saved."; exit 1; }

mkdir -p /root/.config/rclone && chmod 700 /root/.config/rclone
umask 077
cat > /root/.config/rclone/rclone.conf <<EOF
[r2]
type = s3
provider = Cloudflare
access_key_id = $KEYID
secret_access_key = $SECRET
endpoint = $ENDPOINT
acl = private
no_check_bucket = true
EOF
chmod 600 /root/.config/rclone/rclone.conf
unset SECRET

say "Installing the off-server copy program"
cat > /usr/local/bin/robotik-backup-offsite <<EOF
#!/bin/sh
# Copy encrypted Robotik backups to Cloudflare R2 and keep 30 days there.
set -e
rclone copy /srv/backups r2:$BUCKET/daily --include 'robotik_*.tar.enc' --s3-no-check-bucket
rclone delete r2:$BUCKET/daily --min-age 30d --include 'robotik_*.tar.enc' --s3-no-check-bucket
echo "\$(date -Is) OFFSITE OK \$(rclone lsf r2:$BUCKET/daily --include 'robotik_*.tar.enc' | wc -l) copies in R2" >> /srv/backups/backup.log
EOF
chmod 700 /usr/local/bin/robotik-backup-offsite

say "Updating the daily schedule (backup at 02:30, then copy to R2)"
cat > /etc/cron.d/robotik-backup <<'EOF'
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
30 2 * * * root /usr/local/bin/robotik-backup >> /srv/backups/backup.log 2>&1 && /usr/local/bin/robotik-backup-offsite >> /srv/backups/backup.log 2>&1
EOF
chmod 644 /etc/cron.d/robotik-backup

say "Copying today's backup to R2 now"
if /usr/local/bin/robotik-backup-offsite; then
  echo "Files in R2:"
  rclone lsl r2:$BUCKET/daily --s3-no-check-bucket
  say "Checking the copy matches the original"
  rclone check /srv/backups r2:$BUCKET/daily --include 'robotik_*.tar.enc' --one-way --s3-no-check-bucket 2>&1 | tail -n 2
  echo
  echo "Off-server backups are switched on."
else
  echo
  echo "The copy to R2 failed. Usually this means the token is 'Read only' or the"
  echo "key was pasted wrongly. Check the token in Cloudflare, then run this again."
  exit 1
fi
