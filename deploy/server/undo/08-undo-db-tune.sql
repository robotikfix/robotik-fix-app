-- UNDO database tuning: removes the added indexes. The access rules keep their quicker wording, which means the same. Codes, names and phone numbers already saved are kept. Run only through: robotik-migrate.sh undo
begin;
set local lock_timeout = '15s';
do $d$ declare r record; begin for r in select indexname from pg_indexes where schemaname = 'public' and indexname like 'rfx\_%' loop execute format('drop index if exists public.%I', r.indexname); end loop; end $d$;
commit;
