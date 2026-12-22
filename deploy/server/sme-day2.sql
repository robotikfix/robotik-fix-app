-- AikiBridge SME, Day 2 (HQ database): status check for the SME app.
-- Additive only, safe to run more than once.
begin;
create or replace function public.rf_sme_status(p_code text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare k record;
begin
  select * into k from rf_partner_keys where code = upper(trim(p_code)) and coalesce(active, true) and sme;
  if not found then return jsonb_build_object('ok', false, 'error', 'not an active SME garage'); end if;
  return jsonb_build_object('ok', true, 'garage', k.garage, 'verified', k.verified_at is not null,
    'credit_limit', case when k.verified_at is not null then coalesce(k.credit_limit, 0) else 0 end,
    'credit_days', case when k.verified_at is not null then coalesce(k.credit_days, 0) else 0 end);
end $$;
revoke all on function public.rf_sme_status(text) from public;
grant execute on function public.rf_sme_status(text) to anon, authenticated;
commit;
select 'functions', count(*) from pg_proc where proname in ('rf_sme_consent','rf_sme_share_stats','rf_sme_status');
