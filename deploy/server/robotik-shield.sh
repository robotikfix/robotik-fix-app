#!/bin/sh
# Robotik server: get ready for Cloudflare's protection in front of every web address, check it, then close the side door.
#   sh robotik-shield.sh prepare   step 1. The web server learns to read each visitor's real address. Safe while the clouds are grey.
#   sh robotik-shield.sh check     changes nothing. Shows which addresses are protected (orange) and whether each one works.
#   sh robotik-shield.sh lock      last step. Web traffic that does not come through Cloudflare is dropped. Refused until every address is orange.
#   sh robotik-shield.sh unlock    opens the side door again (use this first if anything goes wrong).
#   sh robotik-shield.sh undo      puts the web server settings back as they were. Only with every cloud grey.
# SSH (port 22) is never touched. No database is touched. Never prints a secret.
set -e
CF="${RB_CADDYFILE:-/srv/robotik/Caddyfile}"; PARTS="$(dirname "$CF")"; BIN="${RB_BIN:-/usr/local/bin/robotik-shield}"; KEEP="${RB_KEEP:-/srv/robotik/shield-before}"
MYIP="${RB_IP:-194.5.152.145}"; REF="${ROBOTIK_REF:-main}"; RAW="${RB_RAW:-https://raw.githubusercontent.com/robotikfix/robotik-fix-app/$REF/deploy}"; AI="${RB_AI:-/srv/robotik-ai}"; UNIT="${RB_UNIT:-/etc/systemd/system/robotik-shield.service}"
CURL="curl -s --max-time 20 ${RB_CURL:-}"
V4="173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18 108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17 162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22"
V6="2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32 2a06:98c0::/29 2c0f:f248::/32"
say() { printf '\n==> %s\n' "$1"; }
fail() { echo; echo "STOPPED: $1"; echo "Send Claude a screenshot of this."; exit 1; }
[ "$(id -u)" = "0" ] || fail "please run as root."

# ---- adds the Cloudflare lines to a web-server file. Running it twice changes nothing more.
refit() { V4="$V4" V6="$V6" python3 - "$@" <<'PY'
import os, re, sys
main = len(sys.argv) > 2 and sys.argv[2] == 'main'; f = sys.argv[1]; s = open(f, encoding='utf8').read()
G = '# robotik-shield: only Cloudflare may say who the visitor is'
if main and G not in s:
    first = next((l.strip() for l in s.split('\n') if l.strip() and not l.strip().startswith('#')), '')
    if first == '{': sys.exit('this file already has its own general settings')
    s = G + '\n{\n servers {\n  trusted_proxies static ' + os.environ['V4'] + ' ' + os.environ['V6'] + '\n  client_ip_headers CF-Connecting-IP\n  timeouts {\n   read_header 10s\n  }\n }\n}\n\n' + s.lstrip('\n')
UP = ['header_up X-Forwarded-For {client_ip}', 'header_up X-Real-IP {client_ip}', 'header_up CF-Connecting-IP {client_ip}']
out, lines, i = [], s.split('\n'), 0
while i < len(lines):
    l = lines[i]; m = re.match(r'^(\s*)reverse_proxy (.+?)(\s*\{)?\s*$', l)
    if m and UP[2] not in '\n'.join(lines[i:i+5]):
        p = m[1]; out.append(p + 'reverse_proxy ' + m[2] + ' {'); out += [p + ' ' + u for u in UP]
        if not m[3]: out.append(p + '}')
    else: out.append(l)
    i += 1
s = '\n'.join(out)
def site(m):                                                    # one web address with everything inside its braces
    head, body = m[1], m[2]
    if 'CDN-Cache-Control' not in body: head += ' header CDN-Cache-Control "%s"\n' % ('no-store' if 'reverse_proxy' in body else 'max-age=60')
    if m[1].startswith('ecosystem.') and '/visitor-address' not in body: head += ' handle /visitor-address {\n  header Cache-Control "no-store"\n  respond "{client_ip}"\n }\n'
    return head + body + '}'
s = re.sub(r'(?ms)^([a-z0-9][^\n{]*\.[a-z][^\n{]*\{\n)(.*?)^\}', site, s)
open(f, 'w', encoding='utf8').write(s)                          # same file on the disk: the web server is watching it
PY
}
hosts() { grep -E '^[a-z0-9][a-z0-9.-]*\.[a-z]+[ ,].*\{ *$|^[a-z0-9][a-z0-9.-]*\.[a-z]+ *\{ *$' "$CF" | tr -d '{' | tr ',' '\n' | awk 'NF{print $1}'; }
codes() { for h in $(hosts); do printf '%s %s\n' "$h" "$($CURL -o /dev/null -w '%{http_code}' "https://$h/" || true)"; done; }
via() { $CURL -o /dev/null -D - "https://$1/" | tr 'A-Z' 'a-z' | grep -q '^cf-ray:'; }
reload() { docker exec caddy caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile >/tmp/shield.log 2>&1 && docker exec caddy caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >>/tmp/shield.log 2>&1; }
back() { cat "$KEEP/Caddyfile" > "$CF"; for f in "$KEEP"/Caddyfile.*; do if [ -f "$f" ]; then cat "$f" > "$PARTS/$(basename "$f")"; fi; done; reload || true; }

fw_off() { for p in 80 443; do
    while iptables -D DOCKER-USER -p tcp -m conntrack --ctorigdstport $p --ctdir ORIGINAL -j ROBOTIK-WEB 2>/dev/null; do :; done
    while ip6tables -D INPUT -p tcp --dport $p ! -i lo -j DROP 2>/dev/null; do :; done; done
  iptables -F ROBOTIK-WEB 2>/dev/null || true; iptables -X ROBOTIK-WEB 2>/dev/null || true; }
fw_on() { fw_off; iptables -N ROBOTIK-WEB
  for r in $V4 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 127.0.0.0/8 $MYIP/32; do iptables -A ROBOTIK-WEB -s "$r" -j RETURN; done; iptables -A ROBOTIK-WEB -j DROP
  for p in 80 443; do iptables -I DOCKER-USER 1 -p tcp -m conntrack --ctorigdstport $p --ctdir ORIGINAL -j ROBOTIK-WEB; ip6tables -I INPUT 1 -p tcp --dport $p ! -i lo -j DROP 2>/dev/null || true; done; }
locked() { iptables -nL ROBOTIK-WEB >/dev/null 2>&1; }

case "${1:-check}" in
refit) shift; refit "$@" ;;
fw-on) fw_on ;;
prepare)
  [ -f "$CF" ] || fail "the web-server file was not found."
  docker ps --format '{{.Names}}' | grep -qx caddy || fail "the web server is not running."
  command -v python3 >/dev/null || fail "python3 is missing."
  exec 9>"${RB_LOCK:-/var/lock/robotik-shield}"; flock -n 9 || fail "this is already running in another window."
  say "1/4 How every address answers now"; codes > /tmp/shield.before; cat /tmp/shield.before; [ -s /tmp/shield.before ] || fail "no web address was found in the web-server file."
  say "2/4 Keeping a copy of the present settings"
  if [ ! -d "$KEEP" ]; then mkdir -p "$KEEP"; chmod 700 "$KEEP"; cp -p "$CF" "$KEEP/Caddyfile"; for f in "$PARTS"/Caddyfile.apps "$PARTS"/Caddyfile.api-* "$PARTS"/Caddyfile.site-*; do if [ -f "$f" ]; then cp -p "$f" "$KEEP/"; fi; done; fi
  D=$(mktemp -d); cp -p "$CF" "$D/Caddyfile"; echo "Kept in $KEEP"
  say "3/4 Teaching the web server to read each visitor's real address"
  refit "$CF" main || { cat "$D/Caddyfile" > "$CF"; fail "the web-server file is different from expected; nothing was changed."; }
  if ! reload; then cat "$D/Caddyfile" > "$CF"; reload || true; tail -n 5 /tmp/shield.log; fail "the web server did not accept the new settings; the old ones were put back."; fi
  sleep "${RB_WAIT:-5}"; codes > /tmp/shield.after
  if ! cmp -s /tmp/shield.before /tmp/shield.after; then sleep "${RB_WAIT:-10}"; codes > /tmp/shield.after; fi
  if ! cmp -s /tmp/shield.before /tmp/shield.after; then cat "$D/Caddyfile" > "$CF"; reload || true; diff /tmp/shield.before /tmp/shield.after || true; fail "an address answered differently after the change; the old settings were put back."; fi
  for f in "$PARTS"/Caddyfile.apps "$PARTS"/Caddyfile.api-* "$PARTS"/Caddyfile.site-*; do if [ -f "$f" ]; then refit "$f"; fi; done
  if [ "$(readlink -f "$0" 2>/dev/null)" != "$(readlink -f "$BIN" 2>/dev/null)" ]; then cp "$0" "$BIN"; chmod 700 "$BIN"; fi
  echo "Done. Every address answers as before."
  say "4/4 AI: slow answers keep the line open"
  if [ -f "$AI/gateway.py" ] && docker ps --format '{{.Names}}' | grep -qx robotik-ai-gateway; then
    curl -fsSL "$RAW/ai-server/gateway.py" -o "$D/gateway.py" || fail "could not download the AI gateway. The web server part is finished; run this again later."
    python3 -m py_compile "$D/gateway.py" 2>/dev/null && grep -q 'Robotik AI gateway' "$D/gateway.py" || fail "the AI gateway file does not look right; the old one is still running."
    if cmp -s "$D/gateway.py" "$AI/gateway.py"; then echo "Already up to date."
    else cp -p "$AI/gateway.py" "$AI/gateway.py.bak-shield"; cat "$D/gateway.py" > "$AI/gateway.py"; docker restart robotik-ai-gateway >/dev/null; c=000
      for i in 1 2 3 4 5 6 7 8 9 10; do sleep 2; c=$($CURL -o /dev/null -w '%{http_code}' -H 'Origin: https://app.robotikfix.com' https://ai.robotikfix.com/api/tags || true); [ "$c" = 401 ] && break; done
      if [ "$c" = 401 ]; then echo "Done."; else cat "$AI/gateway.py.bak-shield" > "$AI/gateway.py"; docker restart robotik-ai-gateway >/dev/null; fail "the AI did not answer ($c); the old file was put back."; fi; fi
  else echo "The AI is not running here; skipped."; fi
  rm -rf "$D"; echo; echo "DONE. You can now turn the clouds orange in Cloudflare, one address at a time. After each one:  robotik-shield check" ;;
check)
  n=0; g=0
  for h in $(hosts); do n=$((n+1)); c=$($CURL -o /dev/null -w '%{http_code}' "https://$h/" || true); e=OK; case "$c" in 2*|3*|401|403|404) ;; *) e=CHECK ;; esac
    if via "$h"; then printf '%-6s %-30s orange  %s\n' $e "$h" "$c"; else g=$((g+1)); printf '%-6s %-30s GREY    %s\n' $e "$h" "$c"; fi; done
  echo; [ $g = 0 ] && echo "OK     all $n addresses go through Cloudflare" || echo "INFO   $g of $n addresses still go straight to the server"
  if via ecosystem.robotikfix.com; then a=$($CURL -4 https://ecosystem.robotikfix.com/visitor-address || true); [ "$a" = "$MYIP" ] && echo "OK     the server sees the visitor's real address" || echo "CHECK  the server sees $a instead of the real address"; fi
  if via app.robotikfix.com; then $CURL -o /dev/null -D - https://app.robotikfix.com/app/rf-wire.js | tr 'A-Z' 'a-z' | grep '^cache-control' | grep -q 'max-age=14400' && echo "CHECK  Cloudflare > Caching > Configuration > Browser Cache TTL must be: Respect Existing Headers" || echo "OK     updates reach phones at once"; fi
  L=$($CURL https://www.cloudflare.com/ips-v4 | tr -s '\r\n ' '\n' | grep '/' | sort | tr '\n' ' ' || true); O=$(echo "$V4" | tr ' ' '\n' | sort | tr '\n' ' ')
  if [ -z "$L" ]; then echo "INFO   could not read Cloudflare's address list now"; elif [ "$L" = "$O" ]; then echo "OK     Cloudflare's address list is the one used here"; else echo "CHECK  Cloudflare has changed its address list. Tell Claude."; fi
  locked && echo "OK     the side door is closed: only Cloudflare can reach the web server" || echo "INFO   the side door is open (normal until the last step)"
  echo; echo "Nothing was changed." ;;
lock)
  [ -x "$BIN" ] && grep -q 'robotik-shield: only Cloudflare' "$CF" || fail "run prepare first."
  say "Every address must be orange and working first"
  for h in $(hosts); do c=$($CURL -o /dev/null -w '%{http_code}' "https://$h/" || true); via "$h" || fail "$h is still grey. Turn it orange first. Nothing was changed."; case "$c" in 2*|3*|401|403|404) echo "$h $c" ;; *) fail "$h answers $c. Nothing was changed." ;; esac; done
  iptables -nL DOCKER-USER >/dev/null 2>&1 || fail "Docker's own firewall list was not found. Nothing was changed."
  say "Closing the side door"; fw_on; sleep 2
  for h in $(hosts); do c=$($CURL -o /dev/null -w '%{http_code}' "https://$h/" || true); case "$c" in 2*|3*|401|403|404) echo "$h $c" ;; *) fw_off; fail "$h answered $c, so the side door was opened again." ;; esac; done
  printf '[Unit]\nDescription=Robotik: web traffic only through Cloudflare\nAfter=docker.service\nRequires=docker.service\nPartOf=docker.service\n[Service]\nType=oneshot\nRemainAfterExit=yes\nExecStart=%s fw-on\n[Install]\nWantedBy=multi-user.target docker.service\n' "$BIN" > "$UNIT"
  systemctl daemon-reload && systemctl enable --now robotik-shield.service >/dev/null 2>&1 || echo "CHECK  it will not stay closed after a restart; tell Claude."
  if locked; then echo; echo "DONE. Only Cloudflare can reach the web server. To open it again:  robotik-shield unlock"; else fail "the side door did not close."; fi ;;
unlock) systemctl disable --now robotik-shield.service >/dev/null 2>&1 || true; rm -f "$UNIT"; systemctl daemon-reload 2>/dev/null || true; fw_off; if locked; then fail "it is still closed."; fi; echo "DONE. The side door is open. The clouds can be grey or orange." ;;
undo)
  [ -d "$KEEP" ] || fail "there is nothing to undo."
  for h in $(hosts); do if via "$h"; then fail "$h is still orange. Turn every cloud grey first. Nothing was changed."; fi; done
  if locked; then fail "run unlock first."; fi; back; if grep -q 'robotik-shield: only' "$CF"; then fail "the old settings did not come back."; fi; rm -rf "$KEEP" "$BIN"; echo "DONE. The web server settings are as they were." ;;
*) fail "use: prepare, check, lock, unlock or undo." ;;
esac
