-- UNDO AikiBridge SME self-joining (HQ): garages need a code from HQ again. Codes, names and phone numbers already saved are kept. Run only through: robotik-migrate.sh undo
begin;
set local lock_timeout = '15s';
drop trigger if exists rf_partner_order_z_sme on public.rf_partner_orders;
drop function if exists public.rf_partner_order_z_sme();
drop function if exists public.rf_sme_join(uuid, text, text, text, text[], boolean, text, text);
drop function if exists public.rf_sme_open(uuid, text);
notify pgrst, 'reload schema';
commit;
