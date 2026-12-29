-- UNDO release 11.16.0 (HQ): the Technical Centre stops answering. The documents, repairs and logs stay in the database and come back when it is applied again.
-- Run only through: robotik-migrate.sh undo
begin;
set local lock_timeout = '15s';
do $d$ declare r record; begin for r in select p.oid::regprocedure s from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like 'ms\_%' loop execute format('drop function if exists %s', r.s); end loop; end $d$;
revoke usage on schema public from mechsabi_gateway;
notify pgrst, 'reload schema';
commit;
