#!/bin/sh
# Robotik server: create the first MyGarage staff admin account.
#
# Run on the server as root:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.15.1/deploy/server/setup-admin.sh | sh
#
# Asks for an email and a password (typed twice, hidden). Creates the account
# (already confirmed) through the server's own sign-in service on 127.0.0.1,
# then gives it every MyGarage staff role. The password is never shown,
# logged or saved anywhere except as a secure hash inside the sign-in service.
# Two-step sign-in (authenticator app) is set up on first login at admin.html.

set -e
say() { printf '\n==> %s\n' "$1"; }
[ "$(id -u)" = "0" ] || { echo "Please run as root."; exit 1; }
ENVF=/srv/supabase/.env
[ -f "$ENVF" ] || { echo "Install the database first."; exit 1; }
envval() { grep "^$1=" "$ENVF" | head -n1 | cut -d= -f2-; }
SRK=$(envval SERVICE_ROLE_KEY)
PGPW=$(envval POSTGRES_PASSWORD)
GW="http://127.0.0.1:8000"
ROLES='{admin,operations,finance,verification,support,privacy}'

psql_db() { docker exec -i -e PGPASSWORD="$PGPW" supabase-db psql -h 127.0.0.1 -U postgres -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }

say "Admin account details"
printf 'Email for the admin account: '
read -r EMAIL < /dev/tty
EMAIL=$(printf '%s' "$EMAIL" | tr -d ' \r' | tr 'A-Z' 'a-z')
case "$EMAIL" in *@*.*) ;; *) echo "That does not look like an email address."; exit 1 ;; esac

stty -echo < /dev/tty
printf 'Choose a password (at least 12 characters, hidden): '
read -r P1 < /dev/tty; echo
printf 'Type the same password again: '
read -r P2 < /dev/tty; echo
stty echo < /dev/tty
[ "$P1" = "$P2" ] || { echo "The two passwords are different. Nothing was changed."; exit 1; }
[ ${#P1} -ge 12 ] || { echo "Password is shorter than 12 characters. Nothing was changed."; exit 1; }

say "Creating the account"
BODY=$(jq -n --arg e "$EMAIL" --arg p "$P1" '{email:$e, password:$p, email_confirm:true}')
unset P1 P2
RESP=$(printf '%s' "$BODY" | curl -s -w '\n%{http_code}' -X POST "$GW/auth/v1/admin/users" \
  -H "apikey: $SRK" -H "Authorization: Bearer $SRK" -H 'Content-Type: application/json' --data-binary @-)
unset BODY
CODE=$(printf '%s' "$RESP" | tail -n1)
UID_=$(printf '%s' "$RESP" | sed '$d' | jq -r '.id // empty' 2>/dev/null || true)
if [ -z "$UID_" ]; then
  UID_=$(psql_db -c "select id from auth.users where lower(email) = lower('$(printf '%s' "$EMAIL" | sed "s/'/''/g")') limit 1")
  if [ -n "$UID_" ]; then
    echo "An account with this email already exists; using it (its password was NOT changed)."
  else
    echo "Could not create the account (HTTP $CODE):"
    printf '%s' "$RESP" | sed '$d' | jq -r '.msg // .message // .error_description // .' 2>/dev/null | head -n 3
    exit 1
  fi
else
  echo "Account created and confirmed."
fi

say "Giving it all MyGarage staff roles"
psql_db -c "insert into public.mg_staff(user_id, roles, display_name, active) values ('$UID_', '$ROLES', 'Owner', true)
            on conflict (user_id) do update set roles = excluded.roles, active = true;" >/dev/null
psql_db -c "select '  ' || u.email || '  roles: ' || array_to_string(s.roles, ', ') from public.mg_staff s join auth.users u on u.id = s.user_id where s.user_id = '$UID_'"

echo
echo "Done. Sign in at https://mygarage.robotikfix.com/admin.html"
echo "On first sign-in it will ask you to set up an authenticator app"
echo "(Google Authenticator or Microsoft Authenticator) for two-step sign-in."
