-- Robotik release 11.15.1, workshop database (HQ). Corrective only: no new product feature, no record deleted.
-- 1 one phone asking twice gets one code    2 a faked address no longer dodges the limits    3 phone number confirmed before approval
-- 4 approval, suspension and cancelling enforced by the database itself    5 only what is needed is kept    6 safer inner functions
-- Needs join-day1.sql. Run by robotik-migrate.sh. Safe to run more than once.
begin;
set local lock_timeout = '15s';
do $g$ begin if to_regprocedure('public.rf_join_status(text)') is null then raise exception 'join-day1.sql must be applied first'; end if; end $g$;

alter table public.rf_partner_keys add column if not exists phone_word text;          -- 4 numbers the person sends us on WhatsApp from that phone
alter table public.rf_partner_keys add column if not exists phone_verified_at timestamptz;
alter table public.rf_partner_keys add column if not exists phone_verified_by text;
alter table public.rf_partner_keys add column if not exists revoked_at timestamptz;    -- cancelled for good
alter table public.rf_partner_keys add column if not exists revoked_by text;
alter table public.rf_partner_keys add column if not exists last_seen_at timestamptz;

-- The visitor's real address. A visitor can write anything at the START of x-forwarded-for; our own web server adds the true address at the END.
-- So read from the end, step over our own machines and Cloudflare, and take the first address that is left. IPv6: the whole /64 counts as one.
create or replace function public.rf_client_ip() returns text language plpgsql stable set search_path = '' as $$
declare h text; v text; a inet; best inet; i integer; parts text[];
  own constant cidr[] := array['10.0.0.0/8','172.16.0.0/12','192.168.0.0/16','127.0.0.0/8','169.254.0.0/16','100.64.0.0/10','::1/128','fc00::/7','fe80::/10'];
  edge constant cidr[] := array['173.245.48.0/20','103.21.244.0/22','103.22.200.0/22','103.31.4.0/22','141.101.64.0/18','108.162.192.0/18','190.93.240.0/20','188.114.96.0/20','197.234.240.0/22','198.41.128.0/17','162.158.0.0/15','104.16.0.0/13','104.24.0.0/14','172.64.0.0/13','131.0.72.0/22','2400:cb00::/32','2606:4700::/32','2803:f800::/32','2405:b500::/32','2405:8100::/32','2a06:98c0::/29','2c0f:f248::/32'];
begin
  begin h := nullif(pg_catalog.current_setting('request.headers', true), '')::json->>'x-forwarded-for'; exception when others then h := null; end;
  if h is null then return 'local'; end if;
  parts := pg_catalog.string_to_array(pg_catalog.right(h, 1000), ',');
  for i in reverse coalesce(pg_catalog.array_length(parts, 1), 0) .. 1 loop
    v := pg_catalog.btrim(parts[i]);
    begin a := v::inet; exception when others then exit; end;          -- something odd was typed in: trust nothing before it
    if pg_catalog.masklen(a) <> (case when pg_catalog.family(a) = 4 then 32 else 128 end) then exit; end if;
    if a <<= any (own::inet[]) then continue; end if;
    best := a; if a <<= any (edge::inet[]) then continue; end if; exit;
  end loop;
  if best is null then return 'local'; end if;
  return case when pg_catalog.family(best) = 6 then pg_catalog.host(pg_catalog.network(pg_catalog.set_masklen(best, 64))) else pg_catalog.host(best) end;
end $$;
revoke all on function public.rf_client_ip() from public, anon, authenticated;
do $g$ begin if to_regprocedure('public.rf_req_ip()') is not null then
  execute $q$create or replace function public.rf_req_ip() returns text language sql stable security definer set search_path = '' as $s$ select public.rf_client_ip() $s$ $q$; end if; end $g$;

-- Sign-ups nobody approved, never used for an order and not opened for 180 days: name, phone and code go away.
create or replace function public.rf_join_tidy() returns integer language plpgsql security definer set search_path = public, pg_temp as $$
declare n integer;
begin
  if random() > 0.02 then return 0; end if;
  delete from rf_partner_keys k where k.joined_self and k.verified_at is null and coalesce(k.last_seen_at, k.created_at) < now() - interval '180 days'
    and not exists (select 1 from rf_partner_orders o where o.code = k.code);
  get diagnostics n = row_count; return n;
end $$;
revoke all on function public.rf_join_tidy() from public, anon, authenticated;

create or replace function public.rf_join_code(p_join uuid, p_kind text, p_name text, p_contact text, p_phone text, p_area text, p_size text, p_store boolean, p_app text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k rf_partner_keys%rowtype; g text; nm text; ph text; ar text; n integer := 1; ip text; c text; w text;
begin
  if p_join is null or p_kind is null or p_kind not in ('garage', 'fleet') then return jsonb_build_object('ok', false, 'error', 'bad request'); end if;
  -- the same phone asking again (a lost answer, Start tapped twice) gets the same code
  select * into k from rf_partner_keys where join_id = p_join;
  if found then return jsonb_build_object('ok', k.active, 'code', k.code, 'name', k.garage, 'approved', k.active and k.verified_at is not null, 'word', case when k.phone_verified_at is null then k.phone_word end, 'error', case when k.active then null else 'closed' end); end if;
  if p_store is not true then return jsonb_build_object('ok', false, 'error', 'consent'); end if;
  g := left(btrim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]<>]', '', 'g'), '\s+', ' ', 'g')), 80);
  if char_length(g) < 2 then return jsonb_build_object('ok', false, 'error', 'name'); end if;
  ph := rf_sme_phone(p_phone); if ph is null then return jsonb_build_object('ok', false, 'error', 'phone'); end if;
  ar := nullif(left(btrim(regexp_replace(coalesce(p_area, ''), '[[:cntrl:]<>]', '', 'g')), 60), '');
  ip := rf_client_ip();
  if rf_rate_hit('joincode:' || md5(ip), interval '1 hour', 1) > 60 or rf_rate_hit('joincode:all', interval '1 day', 1) > 2000 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  perform pg_advisory_xact_lock(hashtext('rf_sme_join'));
  -- asked twice at the same moment: the first one has just made the code, so give that one back
  select * into k from rf_partner_keys where join_id = p_join;
  if found then return jsonb_build_object('ok', k.active, 'code', k.code, 'name', k.garage, 'approved', k.active and k.verified_at is not null, 'word', case when k.phone_verified_at is null then k.phone_word end, 'error', case when k.active then null else 'closed' end); end if;
  -- never hand a code to somebody who only knows its phone number
  if exists (select 1 from rf_partner_keys where phone = ph and active and kind = p_kind) then return jsonb_build_object('ok', false, 'error', 'phone_used'); end if;
  -- credit and orders are kept by name, so two of them may never have the same one
  nm := g;
  while exists (select 1 from rf_partner_keys x where lower(btrim(x.garage)) = lower(nm)) or exists (select 1 from rf_partner_orders o where lower(btrim(o.garage)) = lower(nm))
     or exists (select 1 from rf_records r where r.kind = 'pcredit' and lower(btrim(r.data->>'garage')) = lower(nm)) loop
    n := n + 1; nm := g || case when n = 2 and ar is not null then ' (' || ar || ')' else ' ' || n end;
  end loop;
  c := rf_sme_new_code(); w := lpad((('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 7))::bit(28)::int % 10000)::text, 4, '0');
  insert into rf_partner_keys(code, garage, active, created_by, kind, joined_self, join_id, phone, area, contact, fleet_size, consent_at, phone_word, last_seen_at)
  values (c, nm, true, 'by the app', p_kind, true, p_join, ph, ar, nullif(left(btrim(regexp_replace(coalesce(p_contact, ''), '[[:cntrl:]<>]', '', 'g')), 80), ''), nullif(left(regexp_replace(coalesce(p_size, ''), '[[:cntrl:]<>]', '', 'g'), 20), ''), now(), w, now());
  return jsonb_build_object('ok', true, 'code', c, 'name', nm, 'approved', false, 'word', w);
end $$;

create or replace function public.rf_join_status(p_code text) returns jsonb language plpgsql security definer set search_path = public as $$
declare k rf_partner_keys%rowtype; ip text;
begin
  ip := rf_client_ip();
  if rf_rate_hit('joinstat:' || md5(ip), interval '10 minutes', 1) > 200 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  select * into k from rf_partner_keys where code = upper(btrim(coalesce(p_code, ''))) and active;
  if not found then return jsonb_build_object('ok', false, 'error', 'off'); end if;
  if k.last_seen_at is null or k.last_seen_at < now() - interval '1 day' then update rf_partner_keys set last_seen_at = now() where code = k.code; end if;
  return jsonb_build_object('ok', true, 'approved', not k.joined_self or k.verified_at is not null);
end $$;

create or replace function public.rf_sme_status(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k record; v boolean;
begin
  select * into k from rf_partner_keys where code = upper(trim(p_code)) and coalesce(active, true) and sme;
  if not found then return jsonb_build_object('ok', false, 'error', 'not an active SME garage'); end if;
  if k.last_seen_at is null or k.last_seen_at < now() - interval '1 day' then update rf_partner_keys set last_seen_at = now() where code = k.code; end if;
  v := k.verified_at is not null;
  return jsonb_build_object('ok', true, 'garage', k.garage, 'verified', v,
    'credit_limit', case when v then coalesce(k.credit_limit, 0) else 0 end,
    'credit_days', case when v then coalesce(k.credit_days, 0) else 0 end,
    'owed', coalesce(k.credit_owed, 0), 'overdue', coalesce(k.credit_overdue, 0),
    'next_due', k.credit_next_due, 'stopped', coalesce(k.credit_stopped, false), 'credit_at', k.credit_updated_at);
end $$;

create or replace function public.rf_sme_open(p_join uuid, p_src text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare j rf_sme_joins%rowtype; ip text;
begin
  if p_join is null then return jsonb_build_object('ok', false, 'error', 'bad request'); end if;
  if coalesce((select (value->>'on')::boolean from rf_public where key = 'sme_join'), true) is false then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  select * into j from rf_sme_joins where join_id = p_join;
  if found then return jsonb_build_object('ok', true, 'code', j.code); end if;
  ip := rf_client_ip();
  -- wide enough for a hall full of mechanics on one connection, narrow enough to stop a machine
  if rf_rate_hit('smeopen:' || md5(ip), interval '1 hour', 1) > 300 or rf_rate_hit('smeopen:all', interval '1 day', 1) > 5000 then
    return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  delete from rf_sme_joins where done_at is null and opened_at < now() - interval '60 days';
  perform rf_join_tidy();
  insert into rf_sme_joins(join_id, code, src) values (p_join, rf_sme_new_code(), nullif(left(regexp_replace(coalesce(p_src, ''), '[^A-Za-z0-9_-]', '', 'g'), 30), ''))
    on conflict (join_id) do nothing;
  select * into j from rf_sme_joins where join_id = p_join;
  return jsonb_build_object('ok', true, 'code', j.code);
end $$;

create or replace function public.rf_sme_join(p_join uuid, p_garage text, p_phone text, p_area text, p_trades text[], p_store boolean, p_app text default null, p_src text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb; j rf_sme_joins%rowtype; k rf_partner_keys%rowtype; g text; nm text; ph text; ar text; n integer := 1; ip text;
begin
  r := rf_sme_open(p_join, p_src); if (r->>'ok')::boolean is not true then return r; end if;
  select * into j from rf_sme_joins where join_id = p_join for update;
  select * into k from rf_partner_keys where code = j.code;
  if found then return jsonb_build_object('ok', k.active, 'code', k.code, 'garage', k.garage, 'verified', k.verified_at is not null, 'error', case when k.active then null else 'closed' end); end if;
  if p_store is not true then return jsonb_build_object('ok', false, 'error', 'consent'); end if;
  g := left(btrim(regexp_replace(regexp_replace(coalesce(p_garage, ''), '[[:cntrl:]<>]', '', 'g'), '\s+', ' ', 'g')), 80);
  if char_length(g) < 2 then return jsonb_build_object('ok', false, 'error', 'name'); end if;
  ph := rf_sme_phone(p_phone); if ph is null then return jsonb_build_object('ok', false, 'error', 'phone'); end if;
  ar := nullif(left(btrim(regexp_replace(coalesce(p_area, ''), '[[:cntrl:]<>]', '', 'g')), 60), '');
  ip := rf_client_ip();
  if rf_rate_hit('smejoin:' || md5(ip), interval '1 hour', 1) > 200 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  perform pg_advisory_xact_lock(hashtext('rf_sme_join'));
  -- never hand an existing garage's code to somebody who only knows its phone number
  if exists (select 1 from rf_partner_keys where phone = ph and active) then return jsonb_build_object('ok', false, 'error', 'phone_used'); end if;
  -- credit and orders are kept by garage name, so two garages may never have the same one
  nm := g;
  while exists (select 1 from rf_partner_keys x where lower(btrim(x.garage)) = lower(nm)) or exists (select 1 from rf_partner_orders o where lower(btrim(o.garage)) = lower(nm))
     or exists (select 1 from rf_records c where c.kind = 'pcredit' and lower(btrim(c.data->>'garage')) = lower(nm)) loop
    n := n + 1; nm := g || case when n = 2 and ar is not null then ' (' || ar || ')' else ' ' || n end;
  end loop;
  insert into rf_partner_keys(code, garage, active, created_by, kind, sme, joined_self, phone, area, trades, consent_at, consent_share)
  values (j.code, nm, true, 'joined by link', 'garage', true, true, ph, ar,
    (select array_agg(distinct t) from unnest(p_trades) t where t in ('mech','panel','paint','elec','ac','vulc')), now(), false);
  insert into rf_sme_consents(code, accepted_store, accepted_share, terms_version, app_version) values (j.code, true, false, 'sme-2', left(p_app, 40));
  update rf_sme_joins set done_at = now() where join_id = p_join;
  return jsonb_build_object('ok', true, 'code', j.code, 'garage', nm, 'verified', false);
end $$;

-- Garage codes: what the database itself insists on, whoever asks (the app, a changed app, or a direct call)
create or replace function public.rf_partner_key_rules() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare who text;
begin
  who := (select s.name from rf_staff s where s.user_id = auth.uid() and s.active);
  if tg_op = 'UPDATE' then
    if old.revoked_at is not null then
      if new.active or new.revoked_at is null then raise exception 'This code was cancelled for good. Make a new one.'; end if;
      new.revoked_at := old.revoked_at; new.revoked_by := old.revoked_by; new.verified_at := null; end if;
    if new.revoked_at is not null and old.revoked_at is null then new.revoked_at := now(); new.revoked_by := coalesce(who, new.revoked_by); new.active := false; new.verified_at := null; new.phone_word := null; end if;
    if new.join_id is distinct from old.join_id or new.joined_self is distinct from old.joined_self then raise exception 'How a code was made cannot be changed.'; end if;
    if new.phone is distinct from old.phone then new.phone_verified_at := null; new.phone_verified_by := null; end if;
    if new.phone_verified_at is not null and old.phone_verified_at is null then new.phone_verified_at := now(); new.phone_verified_by := coalesce(who, new.phone_verified_by); new.phone_word := null; end if;
    if new.verified_at is not null and old.verified_at is null then
      if new.joined_self and new.phone_verified_at is null then raise exception 'Confirm the phone number first, then approve.'; end if;
      if not new.active then raise exception 'Switch the code on first, then approve.'; end if;
      new.verified_at := now(); new.verified_by := coalesce(who, new.verified_by); end if;
  end if;
  if new.joined_self and new.verified_at is null then new.credit_limit := 0; new.credit_days := 0; end if;
  return new;
end $$;
revoke all on function public.rf_partner_key_rules() from public, anon, authenticated;
drop trigger if exists rf_partner_key_rules on public.rf_partner_keys;
create trigger rf_partner_key_rules before insert or update on public.rf_partner_keys for each row execute function public.rf_partner_key_rules();
-- the same rule for codes that were already waiting
update public.rf_partner_keys set credit_limit = 0, credit_days = 0 where joined_self and verified_at is null and (coalesce(credit_limit, 0) <> 0 or coalesce(credit_days, 0) <> 0);

-- Quotes and shared service reminders are only for approved, active codes
create or replace function public.rf_partner_approved_only() returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if exists (select 1 from rf_partner_keys k where k.code = new.code and (not k.active or (k.joined_self and k.verified_at is null))) then
    raise exception 'This code is not approved. Approve it first.'; end if;
  return new;
end $$;
revoke all on function public.rf_partner_approved_only() from public, anon, authenticated;
do $g$ declare t text; begin foreach t in array array['rf_partner_quotes', 'rf_fleet_due'] loop
  if to_regclass('public.' || t) is not null then execute format('drop trigger if exists rf_approved_only on public.%I', t);
    execute format('create trigger rf_approved_only before insert or update on public.%I for each row execute function public.rf_partner_approved_only()', t); end if; end loop; end $g$;

-- One active self-made code for each phone number and kind, also when two requests race or staff type a number twice
do $g$ begin
  if exists (select 1 from rf_partner_keys where joined_self and active and phone is not null group by kind, coalesce(sme, false), phone having count(*) > 1) then
    raise notice 'NOT ADDED: some phone numbers already have two active codes. Switch one of each off, then run this file again.';
  else create unique index if not exists rf_partner_keys_phone_once on public.rf_partner_keys (kind, coalesce(sme, false), phone) where joined_self and active and phone is not null; end if;
end $g$;

-- Inner functions that run with the owner's rights: a visitor's own temporary table can never be used in place of a real one
do $g$ declare f record; n integer := 0; begin
  for f in select p.oid::regprocedure sig from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef and p.prokind = 'f' and p.proconfig is not null
    and exists (select 1 from unnest(p.proconfig) c where replace(replace(c, '"', ''), ' ', '') in ('search_path=public', 'search_path=public,extensions')) loop
    execute format('alter function %s set search_path = %s', f.sig, case when (select array_to_string(proconfig, ',') from pg_proc where oid = f.sig) like '%extensions%' then 'public, extensions, pg_temp' else 'public, pg_temp' end); n := n + 1; end loop;
  raise notice 'SAFER SEARCH PATH: % functions', n; end $g$;
-- nobody needs to empty a whole table or add triggers through the app address
do $g$ declare t record; begin for t in select c.oid::regclass r from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' loop execute format('revoke truncate, trigger, references on %s from anon, authenticated', t.r); end loop; end $g$;
notify pgrst, 'reload schema';
commit;
select 'release-11.15.1', count(*) from pg_proc where pronamespace = 'public'::regnamespace and proname in ('rf_client_ip', 'rf_join_tidy', 'rf_partner_key_rules', 'rf_partner_approved_only');
