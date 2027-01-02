#!/bin/sh
# Robotik server: security check. READ ONLY: it changes nothing and never prints a secret or a customer record.
# Run on the server as root (Termius):
#   curl -fsSL https://raw.githubusercontent.com/robotikfix/robotik-fix-app/v11.16.0/deploy/server/security-check.sh | sh
# Every line starts with OK, CHECK (look at this) or INFO.
[ "$(id -u)" = "0" ] || { echo "Please run as root."; exit 1; }
ok() { echo "OK     $1"; }; bad() { echo "CHECK  $1"; }; info() { echo "INFO   $1"; }
head_() { printf '\n== %s\n' "$1"; }
echo "Robotik security check, $(date '+%d %b %Y %H:%M')"

head_ "Server"
n=$(apt list --upgradable 2>/dev/null | grep -c upgradable); [ "$n" = 0 ] && ok "no updates waiting" || bad "$n system update(s) waiting"
[ -f /var/run/reboot-required ] && bad "a restart is needed to finish earlier updates" || ok "no restart needed"
systemctl is-enabled unattended-upgrades >/dev/null 2>&1 && ok "automatic security updates are on" || bad "automatic security updates are off"
S=$(sshd -T 2>/dev/null)
if [ -z "$S" ]; then bad "could not read the SSH settings"; else
echo "$S" | grep -qi '^passwordauthentication yes' && bad "SSH accepts passwords (a key is safer; do not switch off before a key works)" || ok "SSH uses keys only"
echo "$S" | grep -qi '^permitrootlogin yes' && bad "SSH allows root with a password" || ok "root cannot sign in with a password"
fi
systemctl is-active fail2ban >/dev/null 2>&1 && ok "repeated sign-in guesses are blocked (fail2ban)" || bad "nothing blocks repeated SSH guesses (fail2ban is not running)"
f=$(lastb 2>/dev/null | grep -c .); info "failed SSH sign-ins on record: ${f:-0}"
P=$(ss -tlnH 2>/dev/null | awk '{print $4}' | grep -v '^127\.\|^\[::1\]\|^127' | sed 's/.*://' | sort -un | tr '\n' ' ')
tc=""; docker ps --format '{{.Names}}' 2>/dev/null | grep -qx robotik-traccar && tc=5027   # GPS trackers report here when Traccar is set up
x=$(for p in $P; do case $p in 22|80|443|$tc) ;; *) printf '%s ' "$p" ;; esac; done)
[ -z "$x" ] && ok "only 22, 80 and 443 are open${tc:+ (and 5027 for GPS trackers)}" || bad "other ports are open: $x"
info "load $(cut -d' ' -f1-3 /proc/loadavg), disk $(df -h / | awk 'NR==2{print $5}') used, stuck (zombie) processes: $(ps -eo stat= | grep -c '^Z')"
r=$(docker ps -a --format '{{.Names}} {{.Status}}' | grep -vi ' up ' | awk '{print $1}' | tr '\n' ' '); [ -z "$r" ] && ok "every container is running" || bad "containers not running: $r"
r=$(docker ps --format '{{.Names}} {{.Status}}' | grep -i 'unhealthy\|restarting' | awk '{print $1}' | tr '\n' ' '); [ -z "$r" ] && ok "no unhealthy container" || bad "unhealthy: $r"
r=$(find /srv -maxdepth 2 -name .env -perm /077 2>/dev/null | tr '\n' ' '); [ -z "$r" ] && ok "secret files are readable by root only" || bad "secret files others can read: $r"
command -v robotik-backup >/dev/null && ok "backup tool installed" || bad "robotik-backup is missing"

head_ "Web addresses"
for d in robotikfix.com app.robotikfix.com mygarage.robotikfix.com ecosystem.robotikfix.com api.robotikfix.com api-hq.robotikfix.com api-fleet.robotikfix.com ai.robotikfix.com; do
  h=$(curl -sI --max-time 15 "https://$d/" | tr 'A-Z' 'a-z'); m=""
  [ -z "$h" ] && { bad "$d did not answer"; continue; }
  echo "$h" | grep -q '^strict-transport-security' || m="$m HTTPS-only"; echo "$h" | grep -q '^x-content-type-options' || m="$m nosniff"
  [ -z "$m" ] && ok "$d headers" || bad "$d is missing:$m"
done
for u in https://app.robotikfix.com/.git/config https://mygarage.robotikfix.com/.git/config https://robotikfix.com/.git/config https://app.robotikfix.com/deploy/server/update-all.sh; do
  c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 15 "$u"); [ "$c" = 200 ] && bad "$u can be opened by anyone" || ok "hidden: ${u#https://}"
done

for d in /srv/supabase /srv/supabase-hq /srv/supabase-fleet; do
  [ -f "$d/.env" ] || continue
  case "$d" in */supabase) c=supabase-db; t="MotaMi database" ;; *-hq) c=hq-db; t="Workshop database" ;; *) c=fleet-db; t="Fleet database" ;; esac
  head_ "$t"
  PW=$(grep '^POSTGRES_PASSWORD=' "$d/.env" | head -1 | cut -d= -f2-)
  q() { docker exec -e PGPASSWORD="$PW" "$c" psql -h 127.0.0.1 -U supabase_admin -d postgres -qAt -c "$1" 2>/dev/null; }
  [ "$(q 'select 1')" = 1 ] || { bad "could not read this database"; continue; }
  one() { r=$(q "$2" | tr '\n' ' '); [ -z "$(echo "$r" | tr -d ' ')" ] && ok "$1: none" || bad "$1: $r"; }
  one "tables open to app users without row rules" "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','p') and not c.relrowsecurity and (has_table_privilege('anon',c.oid,'select,insert,update,delete') or has_table_privilege('authenticated',c.oid,'select,insert,update,delete')) order by 1"
  one "rules that let everyone who signs up read or write" "select tablename||'.'||policyname from pg_policies where schemaname in ('public','storage') and (coalesce(qual,'')='true' or coalesce(with_check,'')='true') and not (roles <@ array['service_role']::name[]) order by 1"
  one "powerful functions without a fixed search path" "select p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and not exists (select 1 from unnest(coalesce(p.proconfig,'{}')) x where x like 'search_path=%') order by 1"
  one "views that skip row rules" "select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='v' and has_table_privilege('anon',c.oid,'select') and not (coalesce(array_to_string(c.reloptions,','),'') ~ 'security_invoker=(true|on|1)') order by 1"
  one "file folders anyone with the link can open" "select id from storage.buckets where public order by 1"
  info "functions the public key can call: $(q "select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and has_function_privilege('anon',p.oid,'execute') and p.prorettype<>'trigger'::regtype")"
  info "accounts: $(q 'select count(*) from auth.users'), with two-step sign-in: $(q "select count(distinct user_id) from auth.mfa_factors where status='verified'")"
  m=$(docker inspect "$(docker ps --format '{{.Names}}' | grep -x "${c%-db}-auth")" --format '{{range .Config.Env}}{{println .}}{{end}}' 2>/dev/null | grep '^GOTRUE_PASSWORD_MIN_LENGTH=' | cut -d= -f2)
  [ "${m:-6}" -ge 8 ] && ok "passwords need at least $m characters" || bad "passwords may be as short as ${m:-6} characters"
done
echo; echo "Finished. Nothing was changed. Send Claude a screenshot of the CHECK lines."
