#!/bin/sh
# Robotik server: send sign-in and password-reset emails through Brevo.
#
# Run on the server as root:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.15.1/deploy/server/setup-email.sh | sh
#
# Asks on the server for the Brevo SMTP login and SMTP key (the key is hidden
# while you paste it) and stores them only in /srv/supabase/.env (root only).
# Then sends one test email to robotikfix@gmail.com.

set -e
say() { printf '\n==> %s\n' "$1"; }
[ "$(id -u)" = "0" ] || { echo "Please run as root."; exit 1; }
ENVF=/srv/supabase/.env
[ -f "$ENVF" ] || { echo "Install the database first."; exit 1; }

FROM="no-reply@robotikfix.com"
NAME="Robotik Fix"
TEST_TO="robotikfix@gmail.com"
HOST="smtp-relay.brevo.com"
PORT="587"

say "Brevo SMTP details (from Brevo: SMTP & API, SMTP tab)"
printf 'SMTP login (looks like an email address, often ending @smtp-brevo.com): '
read -r SUSER < /dev/tty
SUSER=$(printf '%s' "$SUSER" | tr -d ' \r')
printf 'SMTP key (hidden while you paste): '
stty -echo < /dev/tty
read -r SPASS < /dev/tty
stty echo < /dev/tty
echo
SPASS=$(printf '%s' "$SPASS" | tr -d ' \r')
[ -n "$SUSER" ] && [ -n "$SPASS" ] || { echo "Login or key was empty. Nothing was changed."; exit 1; }

say "Sending a test email to $TEST_TO"
MSG=$(mktemp); chmod 600 "$MSG"
cat > "$MSG" <<EOF
From: $NAME <$FROM>
To: $TEST_TO
Subject: Robotik server email test
Date: $(date -R)
Content-Type: text/plain; charset=utf-8

This is a test from the Robotik server (api.robotikfix.com).
If you can read this, sign-in and password-reset emails will work.
EOF
NETRC=$(mktemp); chmod 600 "$NETRC"
printf 'machine %s login %s password %s\n' "$HOST" "$SUSER" "$SPASS" > "$NETRC"
if ! curl -sS --url "smtp://$HOST:$PORT" --ssl-reqd --netrc-file "$NETRC" \
     --mail-from "$FROM" --mail-rcpt "$TEST_TO" -T "$MSG" 2>/tmp/smtp-test.log; then
  rm -f "$NETRC" "$MSG"
  echo "The test email was refused:"; tail -n 3 /tmp/smtp-test.log
  echo "Common causes: the SMTP key was pasted wrongly, or robotikfix.com is not yet"
  echo "verified as a sender domain in Brevo. Nothing was changed."
  exit 1
fi
rm -f "$NETRC" "$MSG"
echo "Accepted by Brevo. Check $TEST_TO (and the Spam folder) in a minute."

say "Saving the email settings for the sign-in service"
setenv() {
  v=$(printf '%s' "$2" | sed 's/[|&\\]/\\&/g')
  if grep -q "^$1=" "$ENVF"; then sed -i "s|^$1=.*$|$1=$v|" "$ENVF"; else echo "$1=$2" >> "$ENVF"; fi
}
setenv SMTP_HOST "$HOST"
setenv SMTP_PORT "$PORT"
setenv SMTP_USER "$SUSER"
setenv SMTP_PASS "$SPASS"
setenv SMTP_ADMIN_EMAIL "$FROM"
setenv SMTP_SENDER_NAME "$NAME"
unset SPASS
chmod 600 "$ENVF"

cd /srv/supabase
docker compose up -d auth >/dev/null 2>&1
sleep 8
docker compose ps auth --format '{{.Name}}: {{.Status}}'
echo
echo "Email sending is switched on (from $NAME <$FROM>)."
