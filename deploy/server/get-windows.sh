#!/bin/sh
# Robotik server: puts the tested Windows setup file in the apps' downloads folder, so people download it from app.robotikfix.com.
# Started by update-all.sh. The file is offered only if its fingerprint is exactly the one that was tested; otherwise the old one stays.
D="${D:-/srv/robotik/apps/downloads}"; J="$D/windows.json"
[ -f "$J" ] || exit 0
g() { sed -n "s/.*\"$1\": *\"\([^\"]*\)\".*/\1/p" "$J" | head -n1; }
F=$(g file); S=$(g sha256); U=$(g from)
case "$F" in *[!A-Za-z0-9._-]*|""|.*) echo "Windows setup: the list is not correct, nothing was changed."; exit 1;; esac
[ "${#S}" = 64 ] || { echo "Windows setup: no fingerprint in the list, nothing was changed."; exit 1; }
same() { [ -f "$1" ] && [ "$(sha256sum "$1" | cut -d' ' -f1)" = "$S" ]; }
if same "$D/$F"; then echo "$F is already here and correct"; else
  T="$D/$F.part"; rm -f "$T"
  curl -fsSL --retry 3 --max-time 300 "$U" -o "$T" || { rm -f "$T"; echo "Windows setup: the file could not be fetched. The rest is not affected; run this again later."; exit 1; }
  same "$T" || { rm -f "$T"; echo "Windows setup: the file is NOT the tested one, so it was thrown away. Send Claude a screenshot."; exit 1; }
  chmod 644 "$T"; mv "$T" "$D/$F"; echo "$F is ready (fingerprint correct)"
fi
for x in "$D"/*.exe; do [ -f "$x" ] && [ "$x" != "$D/$F" ] && rm -f "$x"; done
exit 0
