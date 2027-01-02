\set ON_ERROR_STOP 1
\set QUIET 1
-- releases 11.15.1, 11.16.0 and 11.16.1: install, install again, separation between companies, undo and install again
-- first, the parts of the HQ database they touch, as on the server
do $$ begin create role anon; exception when others then null; end $$; do $$ begin create role authenticated; exception when others then null; end $$;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid',true),'')::uuid $$; grant usage on schema auth,public to anon,authenticated;
create table rf_partner_keys(code text primary key, garage text not null, active boolean not null default true, created_at timestamptz not null default now(), created_by text, kind text not null default 'garage');
create table rf_partner_orders(id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), garage text not null, data jsonb not null default '{}', status text not null default 'new', handled_by text, code text, verified boolean not null default false);
create table rf_staff(user_id uuid, active boolean, name text); create table rf_public(key text primary key, value jsonb, updated_at timestamptz default now()); create table rf_records(id text primary key, kind text, data jsonb);
create table rf_rate(k text, win timestamptz, n integer, primary key(k,win));
create function rf_rate_hit(p_key text, p_win interval, p_delta integer default 1) returns integer language plpgsql security definer as $$ declare c integer; begin insert into rf_rate as r values(p_key, date_bin(p_win, now(), '2000-01-01+00'), p_delta) on conflict(k,win) do update set n=r.n+excluded.n returning n into c; return c; end $$;
create function rf_partner_key_guard() returns trigger language plpgsql as $$ begin if new.code !~ '^RF-[A-Z0-9]{8,37}$' then raise exception 'bad code'; end if; return new; end $$; create trigger rf_partner_keys_code_guard before insert or update on rf_partner_keys for each row execute function rf_partner_key_guard();
create function rf_partner_order_guard() returns trigger language plpgsql security definer as $$ begin if exists(select 1 from rf_partner_keys where code=new.code and active) then new.verified:=true; else new.verified:=false; new.code:=null; end if; return new; end $$; create trigger rf_partner_order_guard before insert on rf_partner_orders for each row execute function rf_partner_order_guard();
alter table rf_partner_keys enable row level security; alter table rf_partner_orders enable row level security; create policy i on rf_partner_orders for insert to anon with check(true); grant insert on rf_partner_orders to anon;
\ir ../../deploy/server/sme-day1.sql
\ir ../../deploy/server/sme-day2.sql
\ir ../../deploy/server/sme-day4.sql
\ir ../../deploy/server/sme-day6.sql
\ir ../../deploy/server/join-day1.sql
create function t(n text, ok boolean) returns void language plpgsql as $$ begin if ok is not true then raise exception 'FAILED: %', n; end if; raise notice 'ok %', n; end $$;
-- must(): the statement has to be refused
create function must(n text, q text) returns void language plpgsql as $$ begin begin execute q; exception when others then raise notice 'ok %', n; return; end; raise exception 'FAILED: % (it was allowed)', n; end $$;
\ir ../../deploy/server/release-11.15.1.sql
\ir ../../deploy/server/release-11.15.1.sql
\ir ../../deploy/server/release-11.16.0.sql
\ir ../../deploy/server/release-11.16.0.sql
\ir ../../deploy/server/release-11.16.1.sql
\ir ../../deploy/server/release-11.16.1.sql
select t('installed twice without an error', to_regprocedure('public.ms_search(jsonb,jsonb,text)') is not null);

-- nobody but the gateway can reach the Technical Centre
select t('no table of the Technical Centre is open to app users', not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(array['anon','authenticated']) r where n.nspname = 'mechsabi' and c.relkind = 'r' and has_table_privilege(r, c.oid, 'select,insert,update,delete')));
select t('every table of the Technical Centre has row rules on', not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'mechsabi' and c.relkind = 'r' and not c.relrowsecurity));
select t('app users cannot call its functions', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace, unnest(array['anon','authenticated']) r where n.nspname = 'public' and p.proname like 'ms\_%' and has_function_privilege(r, p.oid, 'execute')));
select t('powerful functions of these releases have a fixed search path', not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.prosecdef and (p.proname like 'ms\_%' or p.proname like 'rf\_join%') and not exists (select 1 from unnest(p.proconfig) c where c like 'search_path=%')));

-- two companies: A adds a document and a repair; B must see nothing of them
grant execute on function t(text, boolean), must(text, text) to mechsabi_gateway;
create table ids(k text primary key, v text); grant all on ids to mechsabi_gateway;
set role mechsabi_gateway;
do $$ declare a jsonb := '{"org":"tenant:company-a","user":"ua","name":"Ade","role":"admin"}'; b jsonb := '{"org":"tenant:company-b","user":"ub","name":"Bola","role":"admin"}'; s jsonb := '{"org":"tenant:company-a","user":"us","name":"Sani","role":"staff"}';
  q jsonb := '{"q":"wheel nut torque","vehicle":{"make":"Toyota","model":"Corolla"}}'; d text; c text; begin
  d := ms_doc(a, 'new', '{"title":"Wheel notes","kind":"specs","rights":"own","authority":"workshop","declare":true,"applies":[{"all":true}]}')->>'id'; insert into ids values ('doc', d);
  perform ms_doc(a, 'pages', jsonb_build_object('id', d, 'last', 1, 'rows', '[{"page":1,"n":1,"section":"Wheels","body":"Wheel nut torque 103 Nm after fitting"}]'::jsonb));
  perform t('a draft is not found by a search', jsonb_array_length(ms_search(a, q)->'hits') = 0);
  perform ms_doc(a, 'set', jsonb_build_object('id', d, 'status', 'live'));
  perform t('company A finds its own document', jsonb_array_length(ms_search(a, q)->'hits') = 1);
  perform t('company B does not find it', jsonb_array_length(ms_search(b, q)->'hits') = 0);
  perform t('company B does not see it in the list', ms_doc(b, 'list', '{}') = '[]');
  perform must('company B cannot open a page of it', format('select ms_doc(%L, ''view'', %L)', b, jsonb_build_object('id', d, 'page', 1)));
  perform must('company B cannot delete it', format('select ms_doc(%L, ''delete'', %L)', b, jsonb_build_object('id', d)));
  perform must('company A cannot share with every garage', format('select ms_doc(%L, ''set'', %L)', a, jsonb_build_object('id', d, 'shared', true)));
  perform must('ordinary staff cannot manage documents', format('select ms_doc(%L, ''delete'', %L)', s, jsonb_build_object('id', d)));
  perform must('a made-up organisation is refused', format('select ms_search(%L, %L)', '{"org":"x","user":"y"}', q));
  c := ms_case(a, 'add', '{"vehicle":{"make":"Toyota"},"codes":["P0301"],"complaint":"engine shakes","tests":"swapped the coil","cause":"weak coil","repair":"new coil fitted","proof":"no code after 50 km"}')->>'id';
  perform ms_case(a, 'decide', jsonb_build_object('id', c, 'state', 'approved'));
  perform t('company A sees its repair', jsonb_array_length(ms_case(a, 'list', '{}')) = 1); perform t('company B does not', ms_case(b, 'list', '{}') = '[]');
  perform t('nor in a search by fault code', ms_search(b, '{"q":"engine shakes","codes":["P0301"]}')->'cases' = '[]');
  perform must('a phone number in a repair is refused', format('select ms_case(%L, ''add'', %L)', a, '{"vehicle":{},"complaint":"call 08031112222","tests":"xxxxx","cause":"xxxxx","repair":"xxxxx","proof":"xxxxx"}'));
end $$;
do $$ begin perform 1 from mechsabi.docs; raise exception 'FAILED: the gateway reads tables directly'; exception when insufficient_privilege then raise notice 'ok the gateway cannot read the tables directly'; end $$;
reset role;

-- undo, newest first, then install again: nothing that people saved may be lost
\ir ../../deploy/server/undo/12-undo-release-11.16.1.sql
\ir ../../deploy/server/undo/11-undo-release-11.16.0.sql
select t('undo: the Technical Centre stops answering', not exists (select 1 from pg_proc where proname like 'ms\_%'));
select t('undo: documents and repairs are kept', (select count(*) from mechsabi.docs) = 1 and (select count(*) from mechsabi.passages) = 1 and (select count(*) from mechsabi.cases) = 1);
insert into rf_partner_keys(code, garage) values ('RF-KEEPME123456', 'Keep Me Garage');
\ir ../../deploy/server/undo/10-undo-release-11.15.1.sql
select t('undo 11.15.1: saved codes are kept', exists (select 1 from rf_partner_keys where code = 'RF-KEEPME123456'));
\ir ../../deploy/server/release-11.15.1.sql
\ir ../../deploy/server/release-11.16.0.sql
\ir ../../deploy/server/release-11.16.1.sql
set role mechsabi_gateway;
select t('installed again: the saved document answers', jsonb_array_length(ms_search('{"org":"tenant:company-a","user":"ua","role":"admin"}', '{"q":"wheel nut torque","vehicle":{}}')->'hits') = 1);
reset role;
