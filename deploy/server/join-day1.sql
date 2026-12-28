-- AikiBridge SME updates, last part: AikiBridge and WakaFleet get their code by themselves too (HQ database).
-- A garage (AikiBridge) or a fleet company (WakaFleet) types its name and phone number; the server makes the code and HQ sees it at once as "to check".
-- Until HQ approves: orders are not marked verified, no credit, WakaFleet stays in its test drive and no shared cloud account opens.
-- Needs sme-day6.sql first (sme-update.sh runs them in order). Additive only, safe to run more than once.
begin;
alter table public.rf_partner_keys add column if not exists join_id uuid;
alter table public.rf_partner_keys add column if not exists contact text;
alter table public.rf_partner_keys add column if not exists fleet_size text;
create unique index if not exists rf_partner_keys_join on public.rf_partner_keys(join_id) where join_id is not null;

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

-- "Has Robotik Fix approved my code yet?" Says nothing else about the code.
create or replace function public.rf_join_status(p_code text) returns jsonb language plpgsql security definer set search_path = public as $$
declare k rf_partner_keys%rowtype; ip text;
begin
  ip := coalesce(nullif(btrim(split_part(coalesce(nullif(current_setting('request.headers', true), '')::json->>'x-forwarded-for', ''), ',', 1)), ''), 'unknown');
  if rf_rate_hit('joinstat:' || md5(ip), interval '10 minutes', 1) > 200 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  select * into k from rf_partner_keys where code = upper(btrim(coalesce(p_code, ''))) and active;
  if not found then return jsonb_build_object('ok', false, 'error', 'off'); end if;
  return jsonb_build_object('ok', true, 'approved', not k.joined_self or k.verified_at is not null);
end $$;
revoke all on function public.rf_join_code(uuid, text, text, text, text, text, text, boolean, text) from public;
revoke all on function public.rf_join_status(text) from public;
grant execute on function public.rf_join_code(uuid, text, text, text, text, text, text, boolean, text) to anon, authenticated;
grant execute on function public.rf_join_status(text) to anon, authenticated;
notify pgrst, 'reload schema';
commit;
select 'autocode', count(*) from pg_proc where proname in ('rf_join_code', 'rf_join_status');
