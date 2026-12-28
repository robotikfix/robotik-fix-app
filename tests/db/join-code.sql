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
\ir ../../deploy/server/join-day1.sql
\ir ../../deploy/server/join-day1.sql
insert into rf_partner_keys(code,garage) values('RF-OLDGARAGE123','Mama Chidi Auto Works'); insert into rf_records values('p1','pcredit','{"garage":"Big Credit Motors"}');
create function t(n text, ok boolean) returns void language plpgsql as $$ begin if ok is not true then raise exception 'FAILED: %', n; end if; raise notice 'ok %', n; end $$;
grant execute on function t(text, boolean) to anon, authenticated;
set request.headers='{"x-forwarded-for":"1.2.3.4"}'; set role anon;
do $$ declare a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); r jsonb; r2 jsonb; begin
  perform t('no consent, no code', rf_join_code(a,'fleet','Ikeja','Bola','08031112222',null,'6-20',false)->>'error'='consent');
  perform t('kind must be known', rf_join_code(a,'admin','Ikeja','Bola','08031112222',null,null,true)->>'error'='bad request');
  perform t('name needed', rf_join_code(a,'fleet',' ','Bola','08031112222',null,null,true)->>'error'='name');
  perform t('phone needed', rf_join_code(a,'fleet','Ikeja','Bola','123',null,null,true)->>'error'='phone');
  r := rf_join_code(a,'fleet',' Ikeja <b>  Logistics','Bola <i>','0803 111 2222','Ikeja','21-50',true,'fleet-x');
  perform t('code made, not approved', (r->>'ok')::boolean and r->>'code' ~ '^RF-[A-HJ-KM-NP-Z2-9]{12}$' and not (r->>'approved')::boolean and r->>'name'='Ikeja b Logistics');
  perform t('asking again gives the same code', rf_join_code(a,'fleet','Other','x','08039999999',null,null,true)->>'code' = r->>'code');
  r2 := rf_join_code(b,'fleet','Thief','x','+2348031112222',null,null,true); perform t('a known phone never gives out the code', r2->>'error'='phone_used' and r2->>'code' is null);
  perform t('same person may also have a garage', (rf_join_code(b,'garage','mama chidi AUTO works','x','08031112222','Epe',null,true)->>'name')='mama chidi AUTO works (Epe)');
  perform t('cannot take a name that has credit', rf_join_code(gen_random_uuid(),'garage','Big Credit Motors','x','07011113333',null,null,true)->>'name'='Big Credit Motors 2');
  perform t('status: waiting', rf_join_status(r->>'code')->>'approved'='false'); perform t('status: unknown code', rf_join_status('RF-NOTHING')->>'ok'='false'); perform t('status: codes made by HQ need no approval', rf_join_status('RF-OLDGARAGE123')->>'approved'='true');
  insert into rf_partner_orders(garage,data,code) values('Mama Chidi Auto Works','{}',r->>'code');
end $$;
do $$ begin perform 1 from rf_partner_keys; if found then raise exception 'FAILED: a stranger can list codes'; end if; raise notice 'ok strangers cannot list codes'; exception when insufficient_privilege then raise notice 'ok strangers cannot list codes'; end $$;
reset role;
select t('order: own name, not verified', garage='Ikeja b Logistics' and not verified) from rf_partner_orders;
select t('details kept for HQ', contact='Bola i' and fleet_size='21-50' and kind='fleet' and joined_self and not sme and coalesce(credit_limit,0)=0) from rf_partner_keys where phone='2348031112222' and kind='fleet';
update rf_partner_keys set verified_at=now() where kind='fleet'; set role anon; select t('status: approved', rf_join_status(code)->>'approved'='true') from (select 1) z, lateral (select rf_join_code(gen_random_uuid(),'x','','','','','',true)) y, (values('RF-OLDGARAGE123')) v(code); reset role;
select t('approved fleet', rf_join_status(code)->>'approved'='true') from rf_partner_keys where kind='fleet'; update rf_partner_keys set active=false where kind='fleet'; select t('switched off', rf_join_status(code)->>'error'='off') from rf_partner_keys where kind='fleet';
do $$ declare n integer := 0; begin for i in 1..90 loop if (rf_join_code(gen_random_uuid(),'garage','G'||i,'x','0803'||lpad(i::text,7,'0'),null,null,true)->>'ok')::boolean then n := n+1; end if; end loop; perform t('a machine is stopped', n between 40 and 60); end $$;
