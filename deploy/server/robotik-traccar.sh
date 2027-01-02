#!/bin/sh
# Robotik server: Traccar, the service that GPS trackers report to. For WakaFleet's tracking and live map.
#
# Run on the server as root (Termius). Get it once:
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/live/deploy/server/robotik-traccar.sh -o /usr/local/bin/robotik-traccar && chmod 700 /usr/local/bin/robotik-traccar
# Then:
#   robotik-traccar setup                     install and start it. Safe to run again.
#   robotik-traccar add <IMEI> <plate>        allow one tracker, e.g.  robotik-traccar add 356307042441013 KJA-111-AA
#   robotik-traccar list                      every tracker and when it last reported
#   robotik-traccar drop <IMEI>               stop accepting a tracker and delete its positions here
#   robotik-traccar status                    is it running, memory, trackers online (changes nothing)
#   robotik-traccar database                  which tracking parts the fleet database has (reads only)
#   robotik-traccar tidy                      delete positions older than 7 days here (runs by itself every night)
#   robotik-traccar remove                    take Traccar away completely
#
# Safety:
# - Only port 5027 (Teltonika trackers) is opened to the internet. The admin page answers only on the server itself.
# - A tracker that was not added with "add" is refused.
# - The admin password is made on the server and kept in /srv/traccar/admin.env (root only). It is never printed.
# - No app, website or Robotik database is changed. Positions stay here at most 7 days.
# - NOT included yet: passing positions on to WakaFleet. That needs the tracking part of the fleet database ("database" shows it).
set -e
D="${RB_TC_DIR:-/srv/traccar}"; URL="${RB_TC_URL:-http://127.0.0.1:8082}"; BOX=robotik-traccar; IP=194.5.152.145; PORT=5027; DAYS=7
IMAGE="traccar/traccar:6.18.1@sha256:8fb8b477131f9f46987c53e10cc67be98e9d9757acb11402421feaeb39be8b34"
say() { printf '\n==> %s\n' "$1"; }
fail() { echo; echo "STOPPED: $1"; echo "Send Claude a screenshot of this."; exit 1; }
[ "$(id -u)" = "0" ] || fail "please run as root."
CMD="${1:-status}"
case "$CMD" in setup|add|list|drop|status|database|tidy|remove) ;; *) fail "use: setup, add, list, drop, status, database, tidy or remove." ;; esac
command -v python3 >/dev/null || fail "python3 is missing."

# ---- talks to Traccar on this server only
api() { RB_U="$URL" RB_F="$D/admin.env" RB_DAYS="$DAYS" python3 - "$@" <<'PY'
import base64, datetime, json, os, re, sys, urllib.error, urllib.parse, urllib.request
U, F, now = os.environ['RB_U'], os.environ['RB_F'], datetime.datetime.now(datetime.timezone.utc)
def stop(m): print('STOPPED: ' + m); sys.exit(1)
E = dict(l.strip().split('=', 1) for l in open(F) if '=' in l)
def call(method, path, body=None, auth=True):
    r = urllib.request.Request(U + '/api' + path, method=method, data=None if body is None else json.dumps(body).encode(), headers={'Content-Type': 'application/json', 'Accept': 'application/json'})
    if auth: r.add_header('Authorization', 'Basic ' + base64.b64encode((E['TC_USER'] + ':' + E['TC_PASS']).encode()).decode())
    b = urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r, timeout=30).read(); return json.loads(b) if b else None
iso = lambda d: urllib.parse.quote(d.strftime('%Y-%m-%dT%H:%M:%SZ'))
def imei(s):
    s = re.sub(r'\D', '', s)
    if len(s) != 15: stop('an IMEI has 15 digits; this has %d.' % len(s))
    if sum(sum(divmod(int(c) * 2, 10)) if i % 2 else int(c) for i, c in enumerate(s)) % 10: stop('this IMEI has a wrong digit. Check the label on the tracker again.')
    return s
def wipe(i, upto): call('DELETE', '/positions?deviceId=%d&from=%s&to=%s' % (i, iso(datetime.datetime(2020, 1, 1)), iso(upto)))
a = sys.argv[1]
try:
    if a == 'first':
        s = call('GET', '/server', auth=False)
        if s.get('newServer'): call('POST', '/users', {'name': 'Robotik', 'email': E['TC_USER'], 'password': E['TC_PASS']}, auth=False)
        s = call('GET', '/server'); me = [u for u in call('GET', '/users') if u['email'] == E['TC_USER']]
        if not me or not me[0].get('administrator'): stop('the admin account could not be made.')
        if s.get('registration') is not False: s['registration'] = False; call('PUT', '/server', s)
        if call('GET', '/server').get('registration') is not False: stop('sign-up could not be closed.')
        print('Admin account ready, sign-up closed.')
    elif a == 'add':
        i, name = imei(sys.argv[2]), ' '.join(sys.argv[3].split())[:40]
        if not re.search(r'[A-Za-z0-9]', name): stop('give the plate after the IMEI.')
        old = [d for d in call('GET', '/devices?all=true') if d['uniqueId'] == i]
        if old: d = old[0]; d['name'] = name; call('PUT', '/devices/%d' % d['id'], d); print('Already there. The plate is now ' + name + '.')
        else: call('POST', '/devices', {'name': name, 'uniqueId': i}); print('Added: ' + name + '  IMEI ' + i)
    elif a == 'list':
        L = sorted(call('GET', '/devices?all=true'), key=lambda d: d['name'])
        for d in L:
            t = d.get('lastUpdate'); ago = 'never reported'
            if t: m = int((now - datetime.datetime.fromisoformat(t.replace('Z', '+00:00'))).total_seconds() // 60); ago = ('%d min ago' % m) if m < 120 else ('%d h ago' % (m // 60)) if m < 2880 else ('%d days ago' % (m // 1440))
            print('%-20s %s   %-8s %s' % (d['name'], d['uniqueId'], d.get('status') or '', ago))
        print('%d tracker(s)' % len(L))
    elif a == 'drop':
        i = imei(sys.argv[2]); L = [d for d in call('GET', '/devices?all=true') if d['uniqueId'] == i]
        if not L: stop('no tracker with this IMEI.')
        wipe(L[0]['id'], now + datetime.timedelta(days=2)); call('DELETE', '/devices/%d' % L[0]['id']); print('Removed: ' + L[0]['name'])
    elif a == 'tidy':
        L = call('GET', '/devices?all=true'); cut = now - datetime.timedelta(days=int(os.environ['RB_DAYS']))
        for d in L: wipe(d['id'], cut)
        print('Positions older than %s days deleted for %d tracker(s).' % (os.environ['RB_DAYS'], len(L)))
except urllib.error.HTTPError as e: stop('Traccar answered %d.' % e.code)
except (urllib.error.URLError, OSError): stop('Traccar does not answer.')
PY
}
ready() { [ -f "$D/admin.env" ] || fail "Traccar is not set up yet. Run:  robotik-traccar setup"; }
config() { mkdir -p "$D/conf" "$D/data" "$D/logs"; chmod 700 "$D"; cat > "$D/conf/traccar.xml" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE properties SYSTEM 'http://java.sun.com/dtd/properties.dtd'>
<properties>
    <entry key='database.driver'>org.h2.Driver</entry>
    <entry key='database.url'>jdbc:h2:./data/database</entry>
    <entry key='database.user'>sa</entry>
    <entry key='database.password'></entry>
    <entry key='web.port'>8082</entry>
    <entry key='protocols.enable'>teltonika</entry>
    <entry key='teltonika.port'>$PORT</entry>
    <entry key='database.registerUnknown'>false</entry>
    <entry key='filter.enable'>true</entry>
    <entry key='filter.invalid'>true</entry>
    <entry key='filter.zero'>true</entry>
    <entry key='filter.duplicate'>true</entry>
    <entry key='filter.future'>86400</entry>
    <entry key='geocoder.enable'>false</entry>
    <entry key='logger.level'>warning</entry>
    <entry key='logger.rotate'>true</entry>
</properties>
EOF
}
secret() { [ -f "$D/admin.env" ] && return 0; umask 077; mkdir -p "$D"; printf 'TC_USER=admin@robotikfix.local\nTC_PASS=%s\n' "$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')" > "$D/admin.env"; }
running() { docker ps --format '{{.Names}}' | grep -qx "$BOX"; }

case "$CMD" in
setup)
  exec 9>/var/lock/robotik-traccar; flock -n 9 || fail "this is already running in another window."
  say "1/4 Checking the server"
  mem=$(awk '/MemAvailable/ {print int($2/1024)}' /proc/meminfo); disk=$(df -Pm /srv | awk 'NR==2{print $4}'); echo "Free memory: $mem MB, free disk: $disk MB"
  if ! running; then
    [ "$mem" -ge 1200 ] || fail "Traccar needs about 1.2 GB of free memory and the server has $mem MB. Nothing was changed."
    [ "$disk" -ge 5000 ] || fail "Traccar needs about 5 GB of free disk. Nothing was changed."
    for p in $PORT 8082; do [ -z "$(ss -tlnH "sport = :$p" 2>/dev/null)" ] || fail "port $p is already used by another program. Nothing was changed."; done
  fi
  docker pull -q "$IMAGE" >/dev/null || fail "Traccar could not be downloaded. Nothing was changed."
  say "2/4 Starting Traccar"; secret; config
  docker rm -f "$BOX" >/dev/null 2>&1 || true
  docker run -d --name "$BOX" --restart unless-stopped --memory 900m --pids-limit 512 --cap-drop ALL --security-opt no-new-privileges --log-opt max-size=5m --log-opt max-file=2 \
    -p "$PORT:$PORT/tcp" -p 127.0.0.1:8082:8082 -v "$D/conf/traccar.xml:/opt/traccar/conf/traccar.xml:ro" -v "$D/data:/opt/traccar/data" -v "$D/logs:/opt/traccar/logs" \
    "$IMAGE" -Xms128m -Xmx512m -jar tracker-server.jar conf/traccar.xml >/dev/null || fail "Traccar did not start."
  i=0; until curl -fsS --max-time 5 "$URL/api/server" >/dev/null 2>&1; do i=$((i+1)); [ $i -gt 60 ] && { docker logs --tail 8 "$BOX" 2>&1 | cut -c1-200; fail "Traccar did not answer within 3 minutes."; }; sleep 3; done
  say "3/4 Closing the admin side"; api first
  docker port "$BOX" 8082 | grep -qv '^127\.0\.0\.1:' && fail "the admin page is open to the internet; it must not be. Run:  robotik-traccar remove"
  cp "$0" /usr/local/bin/robotik-traccar 2>/dev/null || true; chmod 700 /usr/local/bin/robotik-traccar 2>/dev/null || true
  printf '17 2 * * * root /usr/local/bin/robotik-traccar tidy >/dev/null 2>&1\n' > /etc/cron.d/robotik-traccar; chmod 644 /etc/cron.d/robotik-traccar
  say "4/4 Done"
  echo "Trackers report to:   $IP   port $PORT   TCP"
  echo "Allow a tracker:      robotik-traccar add <IMEI> <plate>"
  echo "Send Claude the result of:  robotik-traccar database" ;;
add) ready; [ -n "$3" ] || fail "use:  robotik-traccar add <IMEI> <plate>"; i="$2"; shift 2; api add "$i" "$*"; echo "Point the tracker to $IP, port $PORT, TCP. Then run:  robotik-traccar list" ;;
list) ready; api list ;;
drop) ready; [ -n "$2" ] || fail "use:  robotik-traccar drop <IMEI>"; api drop "$2" ;;
tidy) ready; api tidy ;;
status)
  [ -f "$D/admin.env" ] || { echo "Traccar is not set up."; exit 0; }
  running && echo "Traccar: running ($(docker stats --no-stream --format '{{.MemUsage}}' "$BOX"))" || echo "Traccar: NOT running"
  echo "Disk used: $(du -sh "$D" | cut -f1)"; api list ;;
database)
  c=fleet-db; docker ps --format '{{.Names}}' | grep -qx "$c" || fail "the fleet database is not running."
  PW=$(grep '^POSTGRES_PASSWORD=' /srv/supabase-fleet/.env | head -1 | cut -d= -f2-)
  echo "Tracking parts of the fleet database:"
  docker exec -e PGPASSWORD="$PW" "$c" psql -h 127.0.0.1 -U supabase_admin -d postgres -qAt -c "select coalesce((select string_agg('function  ' || p.proname || '(' || pg_get_function_arguments(p.oid) || ') -> ' || pg_get_function_result(p.oid), E'\n' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'fc\_track%'), 'function  NONE: the tracking part is not installed') || E'\n' || coalesce((select string_agg('table     ' || c.relname || ': ' || (select string_agg(a.attname || ' ' || format_type(a.atttypid, a.atttypmod), ', ' order by a.attnum) from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped), E'\n') from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','p') and c.relname like 'fc\_track%'), 'table     NONE')" < /dev/null || fail "the fleet database could not be read."
  echo; echo "Nothing was changed." ;;
remove)
  printf 'This removes Traccar, its trackers and positions from this server. WakaFleet and its database are not touched. Type YES: '; read -r ok; [ "$ok" = YES ] || { echo "Nothing was changed."; exit 0; }
  docker rm -f "$BOX" >/dev/null 2>&1 || true; rm -f /etc/cron.d/robotik-traccar; rm -rf "${D:?}"; echo "Removed." ;;
esac
