#!/bin/sh
# Robotik server: bring every website and app up to the version on GitHub, in one step.
# Run on the server as root:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.16.0/deploy/server/update-all.sh -o /root/update-all.sh && sh /root/update-all.sh
# Updates program files only. No database, no settings, no secrets. The website's previous files are kept in /srv/robotik/site.bak.
set -e
[ "$(id -u)" = "0" ] || { echo "Please run as root."; exit 1; }
A=/srv/robotik/apps; M=/srv/robotik/mygarage; S=/srv/robotik/site
[ -d "$A/.git" ] && [ -d "$M/.git" ] && [ -d "$S" ] || { echo "The server folders were not found. Nothing was changed."; exit 1; }
# Give the two exact version numbers (commit) of a release to install just that and nothing newer:  sh update-all.sh <apps> <motami>
want() { cd "$1"; git fetch -q origin main; if [ -n "$2" ]; then echo "$2" | grep -Eq '^[0-9a-f]{40}$' || { echo "STOPPED: the version must be the full 40-character number."; exit 1; }
    git merge-base --is-ancestor "$2" origin/main || { echo "STOPPED: that version is not part of the published history."; exit 1; }; git checkout -q --detach "$2"; else git checkout -q -B main origin/main; fi; echo "version $(git rev-parse --short HEAD)"; }
echo "==> Apps";    want "$A" "$1"; grep -o '"version": "[^"]*"' version.json
echo "==> MotaMi";  want "$M" "$2"; grep -o "const V = '[^']*'" sw.js
echo "==> Website"; rm -rf "$S.bak"; cp -a "$S" "$S.bak"
mkdir -p "$S/fonts"; cp "$A"/website/fonts/* "$S/fonts/"; cp "$A/website/index.html" "$A/website/business.html" "$S/"
echo "==> Checking"
t() { printf '%-28s %s\n' "$1" "$(curl -s -o /dev/null -w '%{http_code}' "$2")"; }
t "Website (200):"           https://robotikfix.com/
t "Website fonts (200):"     https://robotikfix.com/fonts/source-sans-3-latin-400-normal.woff2
t "Apps (200):"              https://app.robotikfix.com/fleet/
t "Privacy policy (200):"    https://app.robotikfix.com/legal/privacy.html
t "Cookie notice (200):"     https://app.robotikfix.com/legal/cookies.html
t "Refund policy (200):"     https://app.robotikfix.com/legal/refunds.html
t "Support page (200):"      https://app.robotikfix.com/legal/support.html
t "New password page (200):" https://app.robotikfix.com/reset.html
t "Ecosystem (200):"         https://ecosystem.robotikfix.com/
t "MotaMi (200):"            https://mygarage.robotikfix.com/
t "MotaMi cookies (200):"    https://mygarage.robotikfix.com/cookies.html
t "MotaMi password (200):"   https://mygarage.robotikfix.com/reset.html
echo; echo "Done. Every line above should show 200."
echo "Next, private photos and closed internal jobs:  curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.16.0/deploy/server/security-update-2.sh -o /root/security-update-2.sh && sh /root/security-update-2.sh"
