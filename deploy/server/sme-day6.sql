-- AikiBridge SME, Day 6 (HQ database): a garage joins by itself.
-- Opening the link or QR code gives the phone its own garage code at once (listed on the HQ dashboard as "opened").
-- Typing the garage name and phone number finishes it (listed as "to check").
-- A garage that joined by itself gets no credit and no "verified" mark until Robotik Fix checks it.
-- Additive only, safe to run more than once.
begin;

alter table public.rf_partner_keys add column if not exists phone text;
alter table public.rf_partner_keys add column if not exists trades text[];
alter table public.rf_partner_keys add column if not exists joined_self boolean not null default false;

-- one row for each phone that opened the link: a random number and its code, nothing about the person
create table if not exists public.rf_sme_joins (
  join_id uuid primary key,
  code text not null unique,
  src text,
  opened_at timestamptz not null default now(),
  done_at timestamptz
);
create index if not exists rf_sme_joins_opened on public.rf_sme_joins(opened_at);
alter table public.rf_sme_joins enable row level security;
revoke all on public.rf_sme_joins from public, anon, authenticated;
grant select on public.rf_sme_joins to authenticated;
drop policy if exists rf_sme_joins_staff_read on public.rf_sme_joins;
create policy rf_sme_joins_staff_read on public.rf_sme_joins for select to authenticated using ((select public.rf_sme_staff()));

-- 12 random letters and numbers, without the ones people mix up (0 O 1 I L)
create or replace function public.rf_sme_new_code() returns text language plpgsql volatile set search_path = public as $$
declare a constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; b bytea; r text; i integer;
begin
  loop
    r := 'RF-';
    for i in 1..12 loop
      if i % 4 = 1 then b := decode(replace(gen_random_uuid()::text, '-', ''), 'hex'); end if;
      r := r || substr(a, 1 + get_byte(b, 10 + (i % 4)) % 31, 1);
    end loop;
    exit when not exists (select 1 from rf_partner_keys where code = r) and not exists (select 1 from rf_sme_joins where code = r);
  end loop;
  return r;
end $$;
revoke all on function public.rf_sme_new_code() from public, anon, authenticated;

create or replace function public.rf_sme_phone(p text) returns text language sql immutable set search_path = public as $$
  select case when d ~ '^0[789][0-9]{9}$' then '234' || substr(d, 2)
              when d ~ '^[789][0-9]{9}$' then '234' || d
              when d ~ '^2340[789][0-9]{9}$' then '234' || substr(d, 5)
              when d ~ '^234[789][0-9]{9}$' then d end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') d) x $$;
revoke all on function public.rf_sme_phone(text) from public, anon, authenticated;

-- 1. The link was opened: give this phone its code. The same phone always gets the same code back.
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

-- 2. The garage typed its name and phone number and agreed: the code starts to work.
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

revoke all on function public.rf_sme_open(uuid, text) from public;
revoke all on function public.rf_sme_join(uuid, text, text, text, text[], boolean, text, text) from public;
grant execute on function public.rf_sme_open(uuid, text) to anon, authenticated;
grant execute on function public.rf_sme_join(uuid, text, text, text, text[], boolean, text, text) to anon, authenticated;

-- 3. Orders from a garage nobody has checked yet: not marked verified, always under its own name, and at most 10 an hour.
--    (runs after the existing order checks: Postgres runs them in alphabetical order)
create or replace function public.rf_partner_order_z_sme() returns trigger language plpgsql security definer set search_path = public as $$
declare k rf_partner_keys%rowtype;
begin
  if new.code is null then return new; end if;
  select * into k from rf_partner_keys where code = new.code and joined_self;
  if not found then return new; end if;
  new.garage := k.garage;
  if k.verified_at is null then
    if (select count(*) from rf_partner_orders where code = new.code and created_at > now() - interval '1 hour') >= 10 then
      raise exception 'Too many orders in one hour. Please call or WhatsApp Robotik Fix.'; end if;
    new.verified := false;
  end if;
  return new;
end $$;
revoke all on function public.rf_partner_order_z_sme() from public, anon, authenticated;
drop trigger if exists rf_partner_order_z_sme on public.rf_partner_orders;
create trigger rf_partner_order_z_sme before insert on public.rf_partner_orders for each row execute function public.rf_partner_order_z_sme();

commit;
select 'join', count(*) from pg_proc where proname in ('rf_sme_open','rf_sme_join','rf_partner_order_z_sme');
