-- AikiBridge SME, Day 1 (HQ database, api-hq.robotikfix.com)
-- Additive only: new columns are optional with safe defaults, new tables and
-- functions are separate. Existing AikiBridge, AikiPro and WakaFleet screens and
-- data keep working exactly as before. Safe to run more than once.

begin;

-- 1. SME tag and optional fields on the existing partner garage codes
alter table public.rf_partner_keys add column if not exists sme boolean not null default false;
alter table public.rf_partner_keys add column if not exists tin text;
alter table public.rf_partner_keys add column if not exists area text;
alter table public.rf_partner_keys add column if not exists verified_at timestamptz;
alter table public.rf_partner_keys add column if not exists verified_by text;
alter table public.rf_partner_keys add column if not exists consent_at timestamptz;
alter table public.rf_partner_keys add column if not exists consent_share boolean;

-- 2. Consent log: one row each time a garage accepts (or changes) its consent
create table if not exists public.rf_sme_consents (
  id bigserial primary key,
  code text not null,
  accepted_store boolean not null,
  accepted_share boolean not null,
  terms_version text not null default 'sme-1',
  app_version text,
  created_at timestamptz not null default now()
);
alter table public.rf_sme_consents enable row level security;

-- 3. Monthly totals each SME garage sends for the funder dashboard
--    (totals only: no customer names or phone numbers)
create table if not exists public.rf_sme_stats (
  code text not null,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  jobs integer not null default 0,
  receipts_sent integer not null default 0,
  revenue numeric not null default 0,
  expenses numeric not null default 0,
  digital_share numeric not null default 0 check (digital_share between 0 and 1),
  people integer not null default 0,
  women integer not null default 0,
  youth integer not null default 0,
  videos_watched integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (code, month)
);
alter table public.rf_sme_stats enable row level security;

-- Only ACTIVE Robotik staff can read both tables. Signing up alone gives no access (a garage code is that garage's key).
create or replace function public.rf_sme_staff() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rf_staff s where s.user_id = auth.uid() and s.active is true) $$;
revoke all on function public.rf_sme_staff() from public, anon;
grant execute on function public.rf_sme_staff() to authenticated;
drop policy if exists rf_sme_consents_staff_read on public.rf_sme_consents;
create policy rf_sme_consents_staff_read on public.rf_sme_consents for select to authenticated using ((select public.rf_sme_staff()));
drop policy if exists rf_sme_stats_staff_read on public.rf_sme_stats;
create policy rf_sme_stats_staff_read on public.rf_sme_stats for select to authenticated using ((select public.rf_sme_staff()));

-- 4. The SME app records consent through this function, using its partner code
create or replace function public.rf_sme_consent(p_code text, p_store boolean, p_share boolean, p_tin text default null, p_area text default null, p_app text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k record;
begin
  select * into k from rf_partner_keys where code = upper(trim(p_code)) and coalesce(active, true);
  if not found then return jsonb_build_object('ok', false, 'error', 'unknown or inactive code'); end if;
  if not p_store then return jsonb_build_object('ok', false, 'error', 'storage consent is required'); end if;
  insert into rf_sme_consents(code, accepted_store, accepted_share, app_version) values (k.code, p_store, p_share, left(p_app, 40));
  update rf_partner_keys set sme = true, consent_at = now(), consent_share = p_share,
    tin = coalesce(nullif(left(trim(p_tin), 20), ''), tin), area = coalesce(nullif(left(trim(p_area), 60), ''), area)
  where code = k.code;
  return jsonb_build_object('ok', true, 'garage', k.garage, 'verified', k.verified_at is not null,
    'credit_limit', coalesce(k.credit_limit, 0), 'credit_days', coalesce(k.credit_days, 0));
end $$;

-- 5. The SME app sends its monthly totals through this function
create or replace function public.rf_sme_share_stats(p_code text, p_month text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k record;
begin
  select * into k from rf_partner_keys where code = upper(trim(p_code)) and coalesce(active, true) and sme;
  if not found then return jsonb_build_object('ok', false, 'error', 'not an active SME garage'); end if;
  if k.consent_share is not true then return jsonb_build_object('ok', false, 'error', 'no consent to share totals'); end if;
  if p_month !~ '^\d{4}-\d{2}$' then return jsonb_build_object('ok', false, 'error', 'bad month'); end if;
  insert into rf_sme_stats(code, month, jobs, receipts_sent, revenue, expenses, digital_share, people, women, youth, videos_watched, updated_at)
  values (k.code, p_month,
    greatest(0, coalesce((p_data->>'jobs')::int, 0)), greatest(0, coalesce((p_data->>'receipts_sent')::int, 0)),
    greatest(0, coalesce((p_data->>'revenue')::numeric, 0)), greatest(0, coalesce((p_data->>'expenses')::numeric, 0)),
    least(1, greatest(0, coalesce((p_data->>'digital_share')::numeric, 0))),
    greatest(0, coalesce((p_data->>'people')::int, 0)), greatest(0, coalesce((p_data->>'women')::int, 0)),
    greatest(0, coalesce((p_data->>'youth')::int, 0)), greatest(0, coalesce((p_data->>'videos_watched')::int, 0)), now())
  on conflict (code, month) do update set jobs = excluded.jobs, receipts_sent = excluded.receipts_sent, revenue = excluded.revenue,
    expenses = excluded.expenses, digital_share = excluded.digital_share, people = excluded.people, women = excluded.women,
    youth = excluded.youth, videos_watched = excluded.videos_watched, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.rf_sme_consent(text, boolean, boolean, text, text, text) from public;
revoke all on function public.rf_sme_share_stats(text, text, jsonb) from public;
grant execute on function public.rf_sme_consent(text, boolean, boolean, text, text, text) to anon, authenticated;
grant execute on function public.rf_sme_share_stats(text, text, jsonb) to anon, authenticated;

-- 6. SME credit settings kept with the other public settings (cap 0 = not set yet; HQ admin sets it)
insert into public.rf_public(key, value, updated_at)
values ('sme_credit', jsonb_build_object('start_limit', 50000, 'days', 14, 'stop_after_days_overdue', 7, 'cap', 0), now())
on conflict (key) do nothing;

commit;

-- Check: should list the 7 new columns, 2 tables and 2 functions
select 'columns' as what, count(*) from information_schema.columns
  where table_schema = 'public' and table_name = 'rf_partner_keys'
  and column_name in ('sme','tin','area','verified_at','verified_by','consent_at','consent_share')
union all select 'tables', count(*) from information_schema.tables where table_schema = 'public' and table_name in ('rf_sme_consents','rf_sme_stats')
union all select 'functions', count(*) from pg_proc where proname in ('rf_sme_consent','rf_sme_share_stats');
