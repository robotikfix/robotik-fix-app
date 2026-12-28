-- Robotik database check-up: indexes and cheaper access rules. Run by db-checkup.sh, once per database. Safe to run again.
-- No record is read out, changed or deleted, and nobody gains or loses access: the rules mean exactly the same as before.
begin;
set local lock_timeout = '15s';
set local search_path = public;

-- 1. Named indexes for what the apps really search and sort by. Skipped when the table, a column or an equal index is missing/present.
create or replace function pg_temp.want(t text, cols text, cond text default null, need text default null) returns void language plpgsql as $f$
declare nm text := left('rfx_' || t || '_' || substr(md5(cols || coalesce(cond, '')), 1, 8), 63); c text;
begin
  if to_regclass('public.' || quote_ident(t)) is null then return; end if;
  if (select relkind from pg_class where oid = to_regclass('public.' || quote_ident(t))) not in ('r', 'p') then return; end if;
  foreach c in array string_to_array(coalesce(need, regexp_replace(cols, ' (desc|asc)', '', 'gi')), ',') loop
    if not exists (select 1 from pg_attribute where attrelid = to_regclass('public.' || quote_ident(t)) and attname = btrim(c) and not attisdropped) then return; end if;
  end loop;
  if exists (select 1 from pg_indexes i where i.schemaname = 'public' and i.tablename = t and i.indexname <> nm
    and lower(replace(i.indexdef, ' ', '')) like '%(' || lower(replace(cols, ' ', '')) || case when cond is null then ')' else ')where(%' end
    and (cond is null) = (i.indexdef not like '% WHERE %')) and cond is null then return; end if;
  if to_regclass('public.' || quote_ident(nm)) is null then
    execute format('create index %I on public.%I (%s)%s', nm, t, cols, case when cond is null then '' else ' where ' || cond end);
    raise notice 'INDEX ADDED %: %', t, cols;
  end if;
end $f$;

do $d$ begin
  -- Workshop database (HQ)
  perform pg_temp.want('rf_history', 'kind, at desc');                                    -- System > Change log, one kind of record
  perform pg_temp.want('rf_partner_quotes', 'created_at desc');                           -- Fleet > Quotes
  perform pg_temp.want('rf_payment_intents', 'created_at desc');                          -- Online payments
  perform pg_temp.want('rf_payment_ledger', 'posted_at desc');
  perform pg_temp.want('rf_payment_review', 'created_at desc');
  perform pg_temp.want('rf_partner_keys', 'lower(garage)', null, 'garage');               -- "is this garage name taken?"
  perform pg_temp.want('rf_partner_keys', 'created_at desc');
  perform pg_temp.want('rf_partner_keys', 'code', 'joined_self and active and verified_at is null', 'code,joined_self,active,verified_at');   -- the "new" badge
  perform pg_temp.want('rf_sme_joins', 'opened_at desc');
  perform pg_temp.want('rf_sme_stats', 'month desc');
  if exists (select 1 from pg_attribute where attrelid = to_regclass('public.rf_records') and attname = 'fleet' and not attisdropped) then
    -- Fleet and partner database: every company reads only its own rows, newest change first
    perform pg_temp.want('rf_records', 'fleet, updated_at, id', $c$kind <> 'photo'$c$, 'fleet,updated_at,id,kind');
    perform pg_temp.want('rf_records', $c$fleet, (data->>'docId')$c$, $c$kind = 'photo'$c$, 'fleet,data,kind');
    perform pg_temp.want('rf_history', 'fleet, at desc');
    perform pg_temp.want('rf_conflicts', 'fleet, status, created_at desc');
  else
    perform pg_temp.want('rf_records', 'updated_at, id', $c$kind <> 'photo'$c$, 'updated_at,id,kind');   -- the check every phone makes for new records
    perform pg_temp.want('rf_records', $c$(data->>'rootId')$c$, $c$kind in ('jobupdate', 'wsheet')$c$, 'data,kind');   -- customer tracking page
  end if;
  -- MotaMi
  perform pg_temp.want('mg_requests', 'owner, created_at desc');
  perform pg_temp.want('mg_requests', 'created_at desc');
  perform pg_temp.want('mg_messages', 'request_id, created_at');
  perform pg_temp.want('mg_bookings', 'owner, slot_at desc');
  perform pg_temp.want('mg_bookings', 'provider_id, slot_at desc');
  perform pg_temp.want('mg_quotations', 'owner, created_at desc');
  perform pg_temp.want('mg_payments', 'owner, created_at desc');
  perform pg_temp.want('mg_payments', 'created_at desc');
  perform pg_temp.want('mg_deliveries', 'owner, created_at desc');
  perform pg_temp.want('mg_deliveries', 'status, created_at desc');
  perform pg_temp.want('mg_complaints', 'owner, created_at desc');
  perform pg_temp.want('mg_complaints', 'status, sla_due');
  perform pg_temp.want('mg_deliveries', 'created_at desc');
  perform pg_temp.want('mg_bookings', 'slot_at desc');
  perform pg_temp.want('mg_notification_outbox', 'created_at desc');
  perform pg_temp.want('rc_requests', 'created_at desc');
  perform pg_temp.want('mg_audit_log', 'owner');
  perform pg_temp.want('mg_documents', 'driver_user');
end $d$;

-- 2. Every link from one table to another gets an index on its own side, when no index starts with those columns yet.
do $d$
declare r record; nm text;
begin
  for r in select k.conrelid::regclass::text tab, c.relname, array_agg(a.attname order by u.o) cols, string_agg(quote_ident(a.attname), ', ' order by u.o) list
    from pg_constraint k join pg_class c on c.oid = k.conrelid cross join unnest(k.conkey) with ordinality u(n, o) join pg_attribute a on a.attrelid = k.conrelid and a.attnum = u.n
    where k.contype = 'f' and k.connamespace = 'public'::regnamespace and c.relkind = 'r'
      and not exists (select 1 from pg_index i where i.indrelid = k.conrelid and i.indpred is null and i.indisvalid
        and (string_to_array(i.indkey::text, ' ')::int2[])[1:array_length(k.conkey, 1)] @> k.conkey)
    group by k.oid, k.conrelid, c.relname loop
    nm := left('rfx_' || r.relname || '_' || array_to_string(r.cols, '_'), 63);
    if to_regclass('public.' || quote_ident(nm)) is null then execute format('create index %I on %s (%s)', nm, r.tab, r.list); raise notice 'INDEX ADDED %: %', r.relname, r.list; end if;
  end loop;
end $d$;

-- 3. Access rules asked "who is this person?" again for every row. Ask once per request instead. Same rule, same answer.
do $d$
declare p record; q text; w text; fn text; n int := 0; fns text; plain text;
  unwrap constant text := '\(\s*SELECT ([a-z0-9_.]+\((?:''[a-z_]+''::text)?\))(?: AS [a-z0-9_]+)?\s*\)';
begin
  -- only steady functions of the signed-in person: no input, or one fixed word such as 'finance'
  select string_agg(case when s.nspname = 'public' then '(?:public\.)?' else s.nspname || '\.' end || f.proname, '|') into fns
    from pg_proc f join pg_namespace s on s.oid = f.pronamespace
    where f.prokind = 'f' and not f.proretset and f.provolatile in ('s', 'i') and ((s.nspname = 'public' and f.pronargs - f.pronargdefaults <= 1) or (s.nspname = 'auth' and f.proname in ('uid', 'role', 'email', 'jwt') and f.pronargs = 0));
  if fns is null then return; end if;
  for p in select * from pg_policies where schemaname = 'public' loop
    fn := '(?<!SELECT )(?<![a-z0-9_.])((?:' || fns || ')\((?:''[a-z_]+''::text)?\))';
    q := regexp_replace(p.qual, fn, '(select \1)', 'g'); w := regexp_replace(p.with_check, fn, '(select \1)', 'g');
    continue when q is not distinct from p.qual and w is not distinct from p.with_check;
    execute format('alter policy %I on public.%I%s%s', p.policyname, p.tablename, case when q is null then '' else ' using (' || q || ')' end, case when w is null then '' else ' with check (' || w || ')' end);
    -- proof: read the new rule back, take the wrapping off both, and they must be the same text
    select regexp_replace(regexp_replace(coalesce(a.qual, '') || '//' || coalesce(a.with_check, ''), unwrap, '\1', 'g'), '\s', '', 'g') into plain from pg_policies a where a.schemaname = 'public' and a.tablename = p.tablename and a.policyname = p.policyname;
    if plain is distinct from regexp_replace(regexp_replace(coalesce(p.qual, '') || '//' || coalesce(p.with_check, ''), unwrap, '\1', 'g'), '\s', '', 'g') then
      raise exception 'rule % on % did not read back the same, nothing was changed', p.policyname, p.tablename; end if;
    n := n + 1;
  end loop;
  raise notice 'RULES MADE CHEAPER: %', n;
end $d$;
commit;
analyze;
select 'tuned|' || (select count(*) from pg_indexes where schemaname = 'public' and indexname like 'rfx\_%');
