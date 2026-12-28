#!/bin/sh
# Robotik database watch. Runs every 15 minutes (installed by db-checkup.sh as /usr/local/bin/robotik-db-watch).
# Reads how long the apps' searches take in every database and saves a short report for System > Database speed in the Workshop App.
# Keeps program text and counts only: never what somebody searched for, never a record.
# Files: /var/lib/robotik-db/slow-<name>.log = time, search number, milliseconds, for each search over the limit (last 7 days).
set -u
ROOT="${RB_ROOT:-/srv}"; VAR="${RB_VAR:-/var/lib/robotik-db}"; LIMIT=500
mkdir -p "$VAR"; chmod 700 "$VAR"
exec 9>"$VAR/lock"; flock -n 9 || exit 0
envval() { grep "^$2=" "$1/.env" | head -n1 | cut -d= -f2- | tr -d "\"'"; }
db() { docker exec -i -e PGPASSWORD="$PW" "$C" psql -h 127.0.0.1 -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
[ -f "$ROOT/supabase-hq/.env" ] || { echo "The HQ database was not found."; exit 1; }
RC=0
for D in "$ROOT"/supabase "$ROOT"/supabase-*; do
  [ -f "$D/.env" ] || continue
  N=${D##*/supabase}; N=${N#-}; C="${N:-supabase}-db"; N=${N:-motami}
  docker ps --format '{{.Names}}' | grep -qx "$C" || continue
  PW=$(envval "$D" POSTGRES_PASSWORD); L="$VAR/slow-$N.log"; S="$VAR/last-$N"
  NOW=$(date -u +%Y-%m-%dT%H:%M:%SZ); SINCE=$(cat "$S" 2>/dev/null || date -u -d '-15 min' +%Y-%m-%dT%H:%M:%SZ)
  # one short line for each slow search: when, which search (its number, not its content), how long
  docker logs --since "$SINCE" --until "$NOW" "$C" 2>&1 | sed -n 's/^.*q=\(-\{0,1\}[0-9][0-9]*\) .*duration: \([0-9][0-9]*\)[.0-9]* ms.*$/\1 \2/p' | while read -r q ms; do echo "$(date -u +%s) $q $ms"; done >> "$L"
  echo "$NOW" > "$S"
  # a new week: start counting again
  WEEK=$(db -c "set search_path = extensions, public; select extract(epoch from stats_reset)::bigint from pg_stat_statements_info" 2>/dev/null) || { RC=1; continue; }
  if [ $(( $(date +%s) - ${WEEK:-0} )) -gt 604800 ]; then db -c "set search_path = extensions, public; select 1 from pg_stat_statements_reset()" >/dev/null 2>&1; WEEK=$(date +%s); fi
  awk -v w="$WEEK" '$1 >= w - 900' "$L" > "$L.new" && mv "$L.new" "$L"
  COUNTS=$(awk '{n[$2]++} END {s="{"; for (q in n) {s = s sep "\"" q "\":" n[q]; sep=","} print s "}"}' "$L")
  J=$(db -v counts="$COUNTS" -v lim="$LIMIT" <<'S'
set search_path = extensions, public;
with cnt as (select key::bigint q, value::int n from jsonb_each_text(:'counts'::jsonb)),
s as (select p.queryid q, min(p.query) query, sum(p.calls) calls, sum(p.total_exec_time) total, max(p.max_exec_time) worst, sum(p.rows) rows, sum(p.shared_blks_hit + p.shared_blks_read) blocks, sum(p.shared_blks_read) disk
  from pg_stat_statements p join pg_roles r on r.oid = p.userid join pg_database d on d.oid = p.dbid and d.datname = current_database()
  where r.rolname in ('anon', 'authenticated', 'service_role', 'authenticator') and p.toplevel and p.query ~* '^\s*(with|select|insert|update|delete)\M' and p.query !~ '"?pg_catalog"?\.|set_config|pg_proc' group by p.queryid),
t as (select s.*, coalesce(cnt.n, 0) slow, sum(total) over () alltotal from s left join cnt on cnt.q = s.q),
pick as (select * from (select t.*, row_number() over (order by (worst >= :lim) desc, total desc) a, row_number() over (order by total desc) b from t) z where (worst >= :lim and a <= 30) or b <= 10)
select jsonb_build_object('limit_ms', :lim, 'since', (select stats_reset from pg_stat_statements_info), 'size_mb', round(pg_database_size(current_database()) / 1048576.0),
  'calls', coalesce((select sum(calls) from t), 0), 'slow_kinds', (select count(*) from t where worst >= :lim), 'slow_runs', coalesce((select sum(n) from cnt), 0),
  'queries', coalesce((select jsonb_agg(jsonb_build_object('id', q::text,
      'on', coalesce((regexp_match(query, '(?:FROM|INTO|UPDATE)\s+"public"\."(\w+)"', 'i'))[1], (regexp_match(query, '(?:from|into|update)\s+(?:only\s+)?(?:"?\w+"?\.)?"?(\w+)"?', 'i'))[1], '?'),
      'does', case when query ~* '\mINSERT INTO\M' then 'save' when query ~* '\mUPDATE "' then 'change' when query ~* '\mDELETE FROM\M' then 'delete' else 'read' end,
      'text', left(regexp_replace(regexp_replace(query, '''[^'']*''', '''…''', 'g'), '\s+', ' ', 'g'), 400),
      'calls', calls, 'avg_ms', round((total / greatest(calls, 1))::numeric, 1), 'worst_ms', round(worst::numeric), 'slow', slow, 'share', round((100 * total / nullif(alltotal, 0))::numeric, 1),
      'rows', round(rows::numeric / greatest(calls, 1), 1), 'read_kb', round(blocks * 8.0 / greatest(calls, 1)), 'disk_kb', round(disk * 8.0 / greatest(calls, 1))) order by (worst >= :lim) desc, total desc) from pick), '[]'::jsonb),
  'tables', coalesce((select jsonb_agg(x) from (select jsonb_build_object('name', relname, 'rows', n_live_tup, 'full_reads', seq_scan, 'index_reads', coalesce(idx_scan, 0), 'rows_per_full', round(seq_tup_read::numeric / greatest(seq_scan, 1)), 'mb', round(pg_total_relation_size(relid) / 1048576.0, 1)) x
      from pg_stat_user_tables where schemaname = 'public' and n_live_tup >= 1000 order by seq_tup_read desc limit 12) y), '[]'::jsonb),
  'no_index', (select count(*) from pg_constraint k where k.contype = 'f' and k.connamespace = 'public'::regnamespace and not exists (select 1 from pg_index i where i.indrelid = k.conrelid and i.indpred is null and i.indisvalid and (string_to_array(i.indkey::text, ' ')::int2[])[1:array_length(k.conkey, 1)] @> k.conkey)));
S
) || { echo "$N: could not be read"; RC=1; continue; }
  C=hq-db; PW=$(envval "$ROOT/supabase-hq" POSTGRES_PASSWORD)
  if db -v n="$N" -v j="$J" >/dev/null <<'S'
insert into public.rf_db_health(db, at, data) values (:'n', now(), :'j'::jsonb) on conflict (db) do update set at = now(), data = excluded.data;
S
  then echo "$N: saved"; else echo "$N: could not be saved"; RC=1; fi
done
exit $RC
