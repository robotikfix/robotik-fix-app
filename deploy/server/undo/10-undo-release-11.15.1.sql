-- UNDO release 11.15.1 (HQ): puts back the 11.15.0 functions; approval and phone rules stop being enforced by the database. Codes, names and phone numbers already saved are kept. Run only through: robotik-migrate.sh undo
begin;
set local lock_timeout = '15s';
drop trigger if exists rf_partner_key_rules on public.rf_partner_keys;
drop trigger if exists rf_approved_only on public.rf_partner_quotes;
drop trigger if exists rf_approved_only on public.rf_fleet_due;
drop index if exists public.rf_partner_keys_phone_once;
create or replace function public.rf_join_code(p_join uuid, p_kind text, p_name text, p_contact text, p_phone text, p_area text, p_size text, p_store boolean, p_app text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k rf_partner_keys%rowtype; g text; nm text; ph text; ar text; n integer := 1; ip text; c text;
begin
  if p_join is null or p_kind is null or p_kind not in ('garage', 'fleet') then return jsonb_build_object('ok', false, 'error', 'bad request'); end if;
  -- the same phone asking again (a lost answer, Start tapped twice) gets the same code
  select * into k from rf_partner_keys where join_id = p_join;
  if found then return jsonb_build_object('ok', k.active, 'code', k.code, 'name', k.garage, 'approved', k.active and k.verified_at is not null, 'error', case when k.active then null else 'closed' end); end if;
  if p_store is not true then return jsonb_build_object('ok', false, 'error', 'consent'); end if;
  g := left(btrim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]<>]', '', 'g'), '\s+', ' ', 'g')), 80);
  if char_length(g) < 2 then return jsonb_build_object('ok', false, 'error', 'name'); end if;
  ph := rf_sme_phone(p_phone); if ph is null then return jsonb_build_object('ok', false, 'error', 'phone'); end if;
  ar := nullif(left(btrim(regexp_replace(coalesce(p_area, ''), '[[:cntrl:]<>]', '', 'g')), 60), '');
  ip := coalesce(nullif(btrim(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json->>'x-forwarded-for', ''), ',', 1)), ''), 'unknown');
  if rf_rate_hit('joincode:' || md5(ip), interval '1 hour', 1) > 60 or rf_rate_hit('joincode:all', interval '1 day', 1) > 2000 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  perform pg_advisory_xact_lock(hashtext('rf_sme_join'));
  -- never hand a code to somebody who only knows its phone number
  if exists (select 1 from rf_partner_keys where phone = ph and active and kind = p_kind) then return jsonb_build_object('ok', false, 'error', 'phone_used'); end if;
  -- credit and orders are kept by name, so two of them may never have the same one
  nm := g;
  while exists (select 1 from rf_partner_keys x where lower(btrim(x.garage)) = lower(nm)) or exists (select 1 from rf_partner_orders o where lower(btrim(o.garage)) = lower(nm))
     or exists (select 1 from rf_records r where r.kind = 'pcredit' and lower(btrim(r.data->>'garage')) = lower(nm)) loop
    n := n + 1; nm := g || case when n = 2 and ar is not null then ' (' || ar || ')' else ' ' || n end;
  end loop;
  c := rf_sme_new_code();
  insert into rf_partner_keys(code, garage, active, created_by, kind, joined_self, join_id, phone, area, contact, fleet_size, consent_at)
  values (c, nm, true, 'by the app', p_kind, true, p_join, ph, ar, nullif(left(btrim(regexp_replace(coalesce(p_contact, ''), '[[:cntrl:]<>]', '', 'g')), 80), ''), nullif(left(regexp_replace(coalesce(p_size, ''), '[[:cntrl:]<>]', '', 'g'), 20), ''), now());
  return jsonb_build_object('ok', true, 'code', c, 'name', nm, 'approved', false);
end $$;
create or replace function public.rf_join_status(p_code text) returns jsonb language plpgsql security definer set search_path = public as $$
declare k rf_partner_keys%rowtype; ip text;
begin
  ip := coalesce(nullif(btrim(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json->>'x-forwarded-for', ''), ',', 1)), ''), 'unknown');
  if rf_rate_hit('joinstat:' || md5(ip), interval '10 minutes', 1) > 200 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  select * into k from rf_partner_keys where code = upper(btrim(coalesce(p_code, ''))) and active;
  if not found then return jsonb_build_object('ok', false, 'error', 'off'); end if;
  return jsonb_build_object('ok', true, 'approved', not k.joined_self or k.verified_at is not null);
end $$;
create or replace function public.rf_sme_open(p_join uuid, p_src text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare j rf_sme_joins%rowtype; ip text;
begin
  if p_join is null then return jsonb_build_object('ok', false, 'error', 'bad request'); end if;
  if coalesce((select (value->>'on')::boolean from rf_public where key = 'sme_join'), true) is false then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  select * into j from rf_sme_joins where join_id = p_join;
  if found then return jsonb_build_object('ok', true, 'code', j.code); end if;
  ip := coalesce(nullif(btrim(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json->>'x-forwarded-for', ''), ',', 1)), ''), 'unknown');
  -- wide enough for a hall full of mechanics on one connection, narrow enough to stop a machine
  if rf_rate_hit('smeopen:' || md5(ip), interval '1 hour', 1) > 300 or rf_rate_hit('smeopen:all', interval '1 day', 1) > 5000 then
    return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  delete from rf_sme_joins where done_at is null and opened_at < now() - interval '60 days';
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
  ip := coalesce(nullif(btrim(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json->>'x-forwarded-for', ''), ',', 1)), ''), 'unknown');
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
create or replace function public.rf_sme_status(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k record; v boolean;
begin
  select * into k from rf_partner_keys where code = upper(trim(p_code)) and coalesce(active, true) and sme;
  if not found then return jsonb_build_object('ok', false, 'error', 'not an active SME garage'); end if;
  v := k.verified_at is not null;
  return jsonb_build_object('ok', true, 'garage', k.garage, 'verified', v,
    'credit_limit', case when v then coalesce(k.credit_limit, 0) else 0 end,
    'credit_days', case when v then coalesce(k.credit_days, 0) else 0 end,
    'owed', coalesce(k.credit_owed, 0), 'overdue', coalesce(k.credit_overdue, 0),
    'next_due', k.credit_next_due, 'stopped', coalesce(k.credit_stopped, false), 'credit_at', k.credit_updated_at);
end $$;
create or replace function public.rf_req_ip() returns text language sql stable set search_path = '' as $s$
  select coalesce(nullif(btrim(split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for', ''), ',', 1)), ''), 'local') $s$;
drop function if exists public.rf_partner_key_rules(), public.rf_partner_approved_only(), public.rf_join_tidy(), public.rf_client_ip();
notify pgrst, 'reload schema';
commit;
