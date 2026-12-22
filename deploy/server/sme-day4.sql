-- AikiBridge SME, Day 4 (HQ database): credit snapshot that the HQ app publishes for each SME garage,
-- so the garage's phone can show its balance, next due date and whether credit is paused.
-- Additive only, safe to run more than once.
begin;
alter table public.rf_partner_keys add column if not exists credit_limit numeric;
alter table public.rf_partner_keys add column if not exists credit_days integer;
alter table public.rf_partner_keys add column if not exists credit_owed numeric;
alter table public.rf_partner_keys add column if not exists credit_overdue numeric;
alter table public.rf_partner_keys add column if not exists credit_next_due date;
alter table public.rf_partner_keys add column if not exists credit_stopped boolean;
alter table public.rf_partner_keys add column if not exists credit_updated_at timestamptz;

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
revoke all on function public.rf_sme_status(text) from public;
grant execute on function public.rf_sme_status(text) to anon, authenticated;
commit;
select 'functions', count(*) from pg_proc where proname in ('rf_sme_consent','rf_sme_share_stats','rf_sme_status');
