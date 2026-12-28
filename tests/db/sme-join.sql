\set ON_ERROR_STOP 1
\set QUIET 1
-- the parts of the HQ database that self-joining touches, as on the server
do $$ begin create role anon; exception when others then null; end $$; do $$ begin create role authenticated; exception when others then null; end $$;
create schema auth; create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.uid',true),'')::uuid $$; grant usage on schema auth,public to anon,authenticated;
create table rf_partner_keys(code text primary key, garage text not null, active boolean not null default true, created_at timestamptz not null default now(), created_by text, kind text not null default 'garage');
create table rf_partner_orders(id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(), garage text not null, data jsonb not null default '{}', status text not null default 'new', handled_by text, code text, verified boolean not null default false);
create table rf_staff(user_id uuid, active boolean); create table rf_public(key text primary key, value jsonb, updated_at timestamptz default now()); create table rf_records(id text primary key, kind text, data jsonb);
create table rf_rate(k text, win timestamptz, n integer, primary key(k,win));
create function rf_rate_hit(p_key text, p_win interval, p_delta integer default 1) returns integer language plpgsql security definer as $$ declare c integer; begin insert into rf_rate as r values(p_key, date_bin(p_win, now(), '2000-01-01+00'), p_delta) on conflict(k,win) do update set n=r.n+excluded.n returning n into c; return c; end $$;
create function rf_partner_key_guard() returns trigger language plpgsql as $$ begin if new.code !~ '^RF-[A-Z0-9]{8,37}$' then raise exception 'bad code'; end if; return new; end $$; create trigger rf_partner_keys_code_guard before insert or update on rf_partner_keys for each row execute function rf_partner_key_guard();
create function rf_partner_order_guard() returns trigger language plpgsql security definer as $$ begin if exists(select 1 from rf_partner_keys where code=new.code and active) then new.verified:=true; else new.verified:=false; new.code:=null; end if; return new; end $$; create trigger rf_partner_order_guard before insert on rf_partner_orders for each row execute function rf_partner_order_guard();
alter table rf_partner_keys enable row level security; alter table rf_partner_orders enable row level security; create policy i on rf_partner_orders for insert to anon with check(true); grant insert on rf_partner_orders to anon;
\ir ../../deploy/server/sme-day1.sql
\ir ../../deploy/server/sme-day2.sql
\ir ../../deploy/server/sme-day4.sql
\ir ../../deploy/server/sme-day6.sql
\ir ../../deploy/server/sme-day6.sql
insert into rf_staff values('00000000-0000-0000-0000-000000000001',true),('00000000-0000-0000-0000-000000000002',false);
insert into rf_partner_keys(code,garage) values('RF-OLDGARAGE123','Mama Chidi Auto Works'); insert into rf_records values('p1','pcredit','{"garage":"Big Credit Motors"}');
create function t(n text, ok boolean) returns void language plpgsql as $$ begin if ok is not true then raise exception 'FAILED: %', n; end if; raise notice 'ok %', n; end $$;
grant execute on function t(text, boolean) to anon, authenticated;
set request.headers='{"x-forwarded-for":"1.2.3.4"}';
set role anon;
do $$ declare a uuid := '11111111-1111-1111-1111-111111111111'; b uuid := '22222222-2222-2222-2222-222222222222'; r jsonb; r2 jsonb; s jsonb; begin
  r := rf_sme_open(a,'flyer'); perform t('opening gives a code', r->>'code' ~ '^RF-[A-HJ-KM-NP-Z2-9]{12}$');
  perform t('same phone, same code', rf_sme_open(a)->>'code' = r->>'code');
  perform t('another phone, another code', rf_sme_open(b)->>'code' <> r->>'code');
  perform t('a code that only opened does not work yet', (rf_sme_status(r->>'code')->>'ok')::boolean is false);
  perform t('no consent, no join', rf_sme_join(a,'Sunny Auto','08031112222','Ajah',array['mech'],false)->>'error'='consent');
  perform t('name needed', rf_sme_join(a,' ','08031112222','',null,true)->>'error'='name');
  perform t('wrong phone refused', rf_sme_join(a,'Sunny','0803111','',null,true)->>'error'='phone');
  r2 := rf_sme_join(a,'  Sunny   <b>Auto','0803 111 2222','Ajah',array['mech','panel','hack'],true,'sme-test');
  perform t('joined with the code from the link', (r2->>'ok')::boolean and r2->>'code'=r->>'code' and r2->>'garage'='Sunny bAuto');
  perform t('Start tapped twice changes nothing', rf_sme_join(a,'Other name','08039999999','',null,true)->>'garage'='Sunny bAuto');
  s := rf_sme_status(r->>'code'); perform t('works, not verified, no credit', (s->>'ok')::boolean and not (s->>'verified')::boolean and (s->>'credit_limit')::int=0);
  r2 := rf_sme_join(b,'New Shop','+234 803 111 2222','',null,true); perform t('a used phone number never gives out the code', r2->>'error'='phone_used' and r2->>'code' is null);
  r2 := rf_sme_join(b,'mama chidi AUTO works','07011112222','Epe',array['vulc'],true); perform t('cannot take another garage''s name', r2->>'garage'='mama chidi AUTO works (Epe)');
  r2 := rf_sme_join(gen_random_uuid(),'Big Credit Motors','07011113333','',null,true); perform t('cannot take a name that has credit', r2->>'garage'='Big Credit Motors 2');
  insert into rf_partner_orders(garage,data,code) values('Mama Chidi Auto Works','{}',r->>'code');
end $$;
do $$ begin perform 1 from rf_sme_joins; raise exception 'FAILED: a stranger can list codes'; exception when insufficient_privilege then raise notice 'ok strangers cannot list the codes'; end $$;
do $$ begin perform rf_sme_new_code(); raise exception 'FAILED'; exception when insufficient_privilege then raise notice 'ok inner functions are closed'; end $$;
reset role;
select t('order: own name, not verified', garage='Sunny bAuto' and not verified) from rf_partner_orders;
select t('only known trades kept', trades='{mech,panel}' and phone='2348031112222' and joined_self) from rf_partner_keys where garage='Sunny bAuto';
update rf_partner_keys set verified_at=now() where garage='Sunny bAuto';
insert into rf_partner_orders(garage,code) select 'x', code from rf_partner_keys where garage='Sunny bAuto'; select t('after checking: verified', count(*)=1) from rf_partner_orders where verified and garage='Sunny bAuto';
insert into rf_partner_orders(garage,code) values('Mama Chidi Auto Works','RF-OLDGARAGE123'); select t('older garages unchanged', count(*)=1) from rf_partner_orders where verified and code='RF-OLDGARAGE123';
do $$ declare c text; n integer := 0; begin select code into c from rf_partner_keys where garage like 'mama chidi%'; begin for i in 1..12 loop insert into rf_partner_orders(garage,code) values('x',c); n := n+1; end loop; exception when others then null; end; raise notice 'ok'; perform t('unchecked garage: 10 orders an hour at most', n = 10); end $$;
set request.uid='00000000-0000-0000-0000-000000000001'; set role authenticated; select t('active staff see who opened', count(*)=3) from rf_sme_joins; set request.uid='00000000-0000-0000-0000-000000000002'; select t('others see nothing', count(*)=0) from rf_sme_joins; reset role;
insert into rf_public(key,value) values('sme_join','{"on":false}'); select t('HQ can close joining', rf_sme_open(gen_random_uuid())->>'error'='closed'); delete from rf_public where key='sme_join';
do $$ declare n integer := 0; begin for i in 1..320 loop if (rf_sme_open(gen_random_uuid())->>'ok')::boolean then n := n+1; end if; end loop; perform t('a machine is stopped', n between 200 and 300); end $$;
