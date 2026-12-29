-- UNDO Database speed page (HQ). Codes, names and phone numbers already saved are kept. Run only through: robotik-migrate.sh undo
begin;
set local lock_timeout = '15s';
drop function if exists public.rf_db_health_view();
drop table if exists public.rf_db_health;
notify pgrst, 'reload schema';
commit;
