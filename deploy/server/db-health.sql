-- Robotik database health: the place where the server's speed report is kept, and the one door to read it. HQ database only.
-- Holds program text and counts only: no customer record, name or number. Safe to run again.
begin;
create table if not exists public.rf_db_health (db text primary key, at timestamptz not null default now(), data jsonb not null);
alter table public.rf_db_health enable row level security;
revoke all on public.rf_db_health from public, anon, authenticated;
create or replace function public.rf_db_health_view() returns jsonb language plpgsql stable security definer set search_path = '' as $f$
begin
  if public.rf_role() is distinct from 'admin' or public.rf_my_branches() is not null then raise exception 'Only a head-office admin can see this.'; end if;
  return (select coalesce(jsonb_agg(h.data || jsonb_build_object('db', h.db, 'at', h.at) order by h.db), '[]'::jsonb) from public.rf_db_health h);
end $f$;
revoke all on function public.rf_db_health_view() from public, anon;
grant execute on function public.rf_db_health_view() to authenticated;
notify pgrst, 'reload schema';
commit;
select 'health|1';
