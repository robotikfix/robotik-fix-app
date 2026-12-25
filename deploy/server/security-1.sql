-- Robotik security update 1 (HQ database). Safe to run again. Changes who can READ two tables; no data is changed.
-- Before: any person who created an account could list every AikiBridge SME garage code and its totals.
-- After:  only active Robotik staff can.
begin;
create or replace function public.rf_sme_staff() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.rf_staff s where s.user_id = auth.uid() and s.active is true) $$;
revoke all on function public.rf_sme_staff() from public, anon;
grant execute on function public.rf_sme_staff() to authenticated;
drop policy if exists rf_sme_consents_staff_read on public.rf_sme_consents;
create policy rf_sme_consents_staff_read on public.rf_sme_consents for select to authenticated using ((select public.rf_sme_staff()));
drop policy if exists rf_sme_stats_staff_read on public.rf_sme_stats;
create policy rf_sme_stats_staff_read on public.rf_sme_stats for select to authenticated using ((select public.rf_sme_staff()));
commit;
select 'sme-policies', count(*) from pg_policies where policyname in ('rf_sme_consents_staff_read','rf_sme_stats_staff_read') and qual like '%rf_sme_staff%';
