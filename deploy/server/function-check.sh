#!/bin/sh
# Robotik server: which powerful database functions can be called from outside, and what guards them. READ ONLY.
# Prints function names, sign-in addresses and program names only: no passwords, no customer records.
[ "$(id -u)" = "0" ] || { echo "Please run as root."; exit 1; }
Q=$(cat <<'S'
with f as (select p.oid, p.proname n, p.prosrc s, p.prosecdef d, p.prorettype r from pg_proc p join pg_namespace x on x.oid = p.pronamespace where x.nspname = 'public'),
g as (select distinct n from f where s ~* 'auth\.(uid|jwt|role|email)|request\.jwt|p_token|p_code|p_key|token_hash'),
o as (select f.* from f where d and r <> 'trigger'::regtype and s !~* 'auth\.(uid|jwt|role|email)|request\.jwt|p_token|p_code|p_key|token_hash'),
c as (select o.n, has_function_privilege('anon', o.oid, 'execute') a, has_function_privilege('authenticated', o.oid, 'execute') u,
  (select string_agg(g.n, '+' order by g.n) from g where g.n <> o.n and o.s ~ ('\m' || g.n || '\M\s*\(')) via from o)
select 'OPEN TO ' || case when a then 'ANYONE' else 'ANY SIGN-UP' end || ', NO GUARD SEEN: ' || string_agg(distinct n, ' ' order by n) from c where (a or u) and via is null group by a
union all select '  via ' || via || ': ' || string_agg(distinct n, ' ' order by n) from c where (a or u) and via is not null group by via
S
)
for n in hq fleet; do
  [ -f "/srv/supabase-$n/.env" ] || continue
  echo "== $n"
  P=$(grep '^POSTGRES_PASSWORD=' "/srv/supabase-$n/.env" | head -n1 | cut -d= -f2-)
  docker exec -e PGPASSWORD="$P" "$n-db" psql -h 127.0.0.1 -U supabase_admin -d postgres -qAt -c "$Q" 2>&1
done
echo "== who signed in to the server (times, address)"
journalctl -u ssh -u sshd --no-pager -q 2>/dev/null | grep 'Accepted ' | sed 's/.*Accepted \([a-z-]*\) for \([^ ]*\) from \([^ ]*\) .*/\1 \2 \3/' | sort | uniq -c | sort -rn | head -n 12
echo "== busiest programs ($(nproc) processor cores)"
ps -eo pcpu,etime,comm --sort=-pcpu | head -n 7
echo "FINISHED (nothing was changed)"
