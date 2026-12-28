#!/bin/sh
# AikiBridge SME updates are now part of robotik-migrate.sh, which keeps a history and checks every file. This only hands over.
set -e
REF="${ROBOTIK_REF:-v11.15.1}"; T=$(mktemp); trap 'rm -f "$T"' EXIT
curl -fsSL "https://raw.githubusercontent.com/robotikfix/robotik-fix-app/$REF/deploy/server/robotik-migrate.sh" -o "$T"
grep -q 'Robotik database updates with a history' "$T" || { echo "STOPPED: the download does not look right."; exit 1; }
ROBOTIK_REF="$REF" sh "$T" apply < /dev/null
