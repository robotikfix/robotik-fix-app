-- UNDO automatic codes for AikiBridge and WakaFleet (HQ): new phones ask Robotik Fix for a code again. Codes, names and phone numbers already saved are kept. Run only through: robotik-migrate.sh undo
begin;
set local lock_timeout = '15s';
drop function if exists public.rf_join_code(uuid, text, text, text, text, text, text, boolean, text);
drop function if exists public.rf_join_status(text);
notify pgrst, 'reload schema';
commit;
