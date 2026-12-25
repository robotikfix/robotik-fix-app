-- Robotik security update 2. Run by security-update-2.sh, once per database, with these psql variables:
--   is_hq = true | false, names = the internal functions, base = https address of this database, secret = the server's own signing key (never printed)
-- Part A: photos. Part B: internal functions. No customer record is changed. Safe to run again.
begin;
create schema if not exists rf_private;
revoke all on schema rf_private from public;
create table if not exists rf_private.settings (key text primary key, value text not null);
revoke all on rf_private.settings from public;
insert into rf_private.settings values ('media_key', :'secret'), ('media_base', :'base') on conflict (key) do update set value = excluded.value;

-- A1. a link to one stored file that works for 1 to 2 hours (the same link within the hour, so a page that refreshes does not reload its photos)
create or replace function rf_private.media_token(p_path text) returns text language plpgsql stable security definer set search_path = '' as $f$
declare k text; h bigint := (floor(extract(epoch from now()) / 3600))::bigint * 3600; m text; s text; f regprocedure;
begin
  select value into k from rf_private.settings where key = 'media_key';
  m := translate(encode(convert_to('{"alg":"HS256","typ":"JWT"}', 'utf8'), 'base64'), E'+/=\n', '-_') || '.' ||
       translate(encode(convert_to(json_build_object('url', 'rf-media/' || p_path, 'iat', h, 'exp', h + 7200)::text, 'utf8'), 'base64'), E'+/=\n', '-_');
  select p.oid::regprocedure into f from pg_catalog.pg_proc p where p.proname = 'hmac' and p.proargtypes[0] = 'pg_catalog.text'::regtype limit 1;
  execute format('select translate(encode(%s($1, $2, ''sha256''), ''base64''), E''+/=\n'', ''-_'')', split_part(f::text, '(', 1)) into s using m, k;
  return m || '.' || s;
end $f$;
-- A2. every public photo address inside an answer becomes a short-lived one
create or replace function rf_private.sign_media(p jsonb) returns jsonb language plpgsql stable security definer set search_path = '' as $f$
declare t text := p::text; r text[]; b text; done text[] := '{}';
begin
  if t is null or position('/object/public/rf-media/' in t) = 0 then return p; end if;
  select value into b from rf_private.settings where key = 'media_base';
  for r in select regexp_matches(t, '"(https?://[^/"\s]+/storage/v1/object/public/rf-media/([A-Za-z0-9_./-]+))"', 'g') loop
    continue when r[1] = any(done); done := done || r[1];
    -- only when the address is the whole value: never one typed inside a note, and a.jpg never changes a.jpg2
    t := replace(t, '"' || r[1] || '"', '"' || b || '/storage/v1/object/sign/rf-media/' || r[2] || '?token=' || rf_private.media_token(r[2]) || '"');
  end loop;
  return t::jsonb;
end $f$;
revoke all on function rf_private.media_token(text) from public;
revoke all on function rf_private.sign_media(jsonb) from public;

-- A3. the functions that hand records to people without a sign-in (customer tracking page, partner and fleet codes) go through A2.
--     The original keeps doing all the checking; it is only renamed and closed to the outside.
do $d$
declare p record; a text;
begin
  for p in select f.oid, f.proname, f.prorettype::regtype::text rt, f.proowner, pg_get_function_arguments(f.oid) args, pg_get_function_identity_arguments(f.oid) idargs, f.proargnames names, f.pronargs n, f.proretset rs, f.prosrc src
    from pg_proc f join pg_namespace s on s.oid = f.pronamespace
    where s.nspname = 'public' and f.prokind = 'f' and f.proname in ('rf_portal_view', 'rf_partner_track', 'rf_fleet_feed') and f.prosrc !~ 'rf_private\.sign_media' loop
    if p.rt not in ('jsonb', 'json') or p.rs then raise exception 'unexpected answer type of % (%)', p.proname, p.rt; end if;
    if p.n > 0 and (p.names is null or array_length(p.names, 1) <> p.n) then raise exception 'unexpected inputs of %', p.proname; end if;
    execute format('drop function if exists rf_private.%I(%s)', p.proname, p.idargs);
    execute format('alter function public.%I(%s) set schema rf_private', p.proname, p.idargs);
    select coalesce(string_agg(quote_ident(x), ', ' order by o), '') into a from unnest(p.names) with ordinality u(x, o);
    execute format('create function public.%I(%s) returns %s language sql volatile security definer set search_path = '''' as $w$ select rf_private.sign_media(rf_private.%I(%s)::jsonb)::%s $w$', p.proname, p.args, p.rt, p.proname, a, p.rt);
    execute format('revoke all on function rf_private.%I(%s) from public, anon, authenticated', p.proname, p.idargs);
    execute format('grant execute on function public.%I(%s) to anon, authenticated, service_role', p.proname, p.idargs);
    raise notice 'wrapped %', p.proname;
  end loop;
end $d$;

-- A4. signed-in people: active staff of the workshop, or members of the same company for their own folder only
\if :is_hq
create or replace function public.rf_media_staff() returns boolean language sql stable security definer set search_path = '' as $f$
  select exists (select 1 from public.rf_staff s where s.user_id = auth.uid() and s.active is true) $f$;
revoke all on function public.rf_media_staff() from public, anon;
grant execute on function public.rf_media_staff() to authenticated;
drop policy if exists rf_media_private_read on storage.objects;
create policy rf_media_private_read on storage.objects for select to authenticated using (bucket_id = 'rf-media' and (select public.rf_media_staff()));
\else
drop policy if exists rf_media_private_read on storage.objects;
create policy rf_media_private_read on storage.objects for select to authenticated using (bucket_id = 'rf-media' and (storage.foldername(name))[1] = (select public.rf_my_fleet()::text));
\endif

-- B. internal jobs: only the server may start them. A function used by a table rule, a view, a column default or a function that
--    runs as the visitor is left alone (closing it would break the app) and listed.
select set_config('rf.names', :'names', true) as names \gset
create table if not exists rf_private.closed_functions (fn text primary key, was text, at timestamptz default now());
do $d$
declare p record; why text; keep text := ''; shut int := 0;
begin
  for p in select f.oid, f.oid::regprocedure::text sig, f.proname n, f.proowner o, f.proacl::text acl from pg_proc f join pg_namespace s on s.oid = f.pronamespace
    where s.nspname = 'public' and f.prokind = 'f' and f.proname = any(string_to_array(current_setting('rf.names'), ',')) loop
    why := null;
    if exists (select 1 from pg_policies where coalesce(qual, '') || ' ' || coalesce(with_check, '') ~ ('\m' || p.n || '\M')) then why := 'table rule';
    elsif exists (select 1 from pg_views where schemaname = 'public' and definition ~ ('\m' || p.n || '\M')) then why := 'view';
    elsif exists (select 1 from pg_attrdef where pg_get_expr(adbin, adrelid) ~ ('\m' || p.n || '\M')) then why := 'default';
    elsif exists (select 1 from pg_constraint where contype = 'c' and pg_get_constraintdef(oid) ~ ('\m' || p.n || '\M')) then why := 'constraint';
    elsif exists (select 1 from pg_proc g where g.oid <> p.oid and g.pronamespace in ('public'::regnamespace, 'rf_private'::regnamespace) and g.prosrc ~ ('\m' || p.n || '\M') and (not g.prosecdef or pg_get_userbyid(g.proowner) not in ('postgres', 'supabase_admin'))) then why := 'open function'; end if;
    if why is not null then keep := keep || ' ' || p.n || ' (' || why || ')'; continue; end if;
    if has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute') then
      insert into rf_private.closed_functions(fn, was) values (p.sig, p.acl) on conflict (fn) do nothing;
      execute format('revoke execute on function %s from public, anon, authenticated', p.sig);
      execute format('grant execute on function %s to service_role, postgres', p.sig); shut := shut + 1;
    end if;
  end loop;
  raise notice 'CLOSED % internal functions', shut;
  if keep <> '' then raise notice 'LEFT OPEN:%', keep; end if;
end $d$;
notify pgrst, 'reload schema';
commit;
