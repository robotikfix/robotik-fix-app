-- Robotik 11.16.0 (HQ): MechSabi Technical Information Centre.
-- Documents, passages, specifications, workshop cases, source list and access log. Nothing here can be read by the apps
-- directly: only the MechSabi gateway (its own database role, mechsabi_gateway) may call the functions, and every
-- function works for one organisation, given by the gateway after it has checked the sign-in or the garage code.
-- No customer record is stored or read. Safe to run again.
begin;
set local lock_timeout = '15s';
set local client_min_messages = warning;
do $$ begin create role mechsabi_gateway nologin noinherit; exception when duplicate_object then null; end $$;
do $$ begin if exists (select 1 from pg_roles where rolname = 'authenticator') then grant mechsabi_gateway to authenticator; end if; end $$;
create schema if not exists extensions;
create extension if not exists vector schema extensions;
create schema if not exists mechsabi;
revoke all on schema mechsabi from public, anon, authenticated;

create table if not exists mechsabi.docs (
  id uuid primary key default gen_random_uuid(), org text not null, title text not null check (length(title) between 3 and 160),
  kind text not null check (kind in ('procedure','wiring','specs','bulletin','labour','maintenance','diagnosis','manual','ac')),
  rights text not null check (rights in ('own','licensed','public','permission')), rights_note text not null default '' check (length(rights_note) <= 400),
  may_share boolean not null default false, shared boolean not null default false,
  authority text not null check (authority in ('manufacturer','provider','government','workshop')),
  source text not null default '' check (length(source) <= 200), source_url text not null default '' check (source_url = '' or (length(source_url) <= 300 and source_url ~ '^https://[^[:space:]<>"]{4,}$')),
  applies jsonb not null default '[]' check (jsonb_typeof(applies) = 'array' and jsonb_array_length(applies) <= 40),
  status text not null default 'draft' check (status in ('draft','live','retired')), pages integer not null default 0, bytes bigint not null default 0,
  keep_until date, created_by text not null, created_name text, created_at timestamptz not null default now(), live_by text, live_at timestamptz,
  constraint docs_share_needs_right check (not shared or (may_share and rights <> 'licensed') or (may_share and rights_note <> '')));
create index if not exists docs_org on mechsabi.docs (org, status);
create index if not exists docs_shared on mechsabi.docs (status) where shared;
create table if not exists mechsabi.passages (
  id bigint generated always as identity primary key, doc uuid not null references mechsabi.docs on delete cascade, page integer not null, n integer not null,
  section text not null default '', body text not null check (length(body) between 1 and 4000), unsafe boolean not null default false,
  emb extensions.vector(768), tsv tsvector generated always as (setweight(to_tsvector('english', section), 'A') || setweight(to_tsvector('english', body), 'B')) stored,
  unique (doc, page, n));
create index if not exists passages_tsv on mechsabi.passages using gin (tsv);
create table if not exists mechsabi.pictures (doc uuid not null references mechsabi.docs on delete cascade, page integer not null, sealed text not null, primary key (doc, page));
comment on table mechsabi.pictures is 'Page pictures, locked by the gateway with AES-256-GCM. The key is not in this database.';
create table if not exists mechsabi.specs (
  id bigint generated always as identity primary key, org text not null, doc uuid not null references mechsabi.docs on delete cascade, page integer not null,
  item text not null check (length(item) between 3 and 120), item_key text not null, vmin numeric, vmax numeric, unit text not null check (length(unit) <= 12),
  condition text not null default '' check (length(condition) <= 160), applies jsonb, quote text not null check (length(quote) <= 600),
  verified_by text, verified_name text, verified_at timestamptz, created_by text not null, created_at timestamptz not null default now(),
  check (vmin is not null or vmax is not null), check (vmin is null or vmax is null or vmin <= vmax));
create index if not exists specs_doc on mechsabi.specs (doc);
create index if not exists specs_key on mechsabi.specs (item_key);
create table if not exists mechsabi.cases (
  id uuid primary key default gen_random_uuid(), org text not null, vehicle jsonb not null, codes text[] not null default '{}', complaint text not null, tests text not null,
  cause text not null, repair text not null, proof text not null, state text not null default 'waiting' check (state in ('waiting','approved','refused')),
  shared boolean not null default false, created_by text not null, created_name text, created_at timestamptz not null default now(), decided_by text, decided_name text, decided_at timestamptz, note text,
  emb extensions.vector(768), tsv tsvector generated always as (to_tsvector('english', complaint || ' ' || tests || ' ' || cause || ' ' || repair)) stored);
create index if not exists cases_org on mechsabi.cases (org, state);
create index if not exists cases_tsv on mechsabi.cases using gin (tsv);
create table if not exists mechsabi.people (org text not null, usr text not null, name text, contribute boolean not null default false, approve boolean not null default false, set_by text, set_at timestamptz not null default now(), primary key (org, usr));
create table if not exists mechsabi.sources (
  id text primary key, name text not null, what text not null, how text not null check (how in ('built-in','public','link','contract')), home text not null default '', makes text[] not null default '{}',
  enabled boolean not null default false, locked boolean not null default false, permission text not null check (permission in ('not needed','public data','none','requested','granted')),
  permission_ref text not null default '', note text not null default '', changed_by text, changed_at timestamptz, ok_at timestamptz, bad_at timestamptz, fails integer not null default 0,
  constraint sources_need_permission check (not enabled or permission in ('not needed','public data','granted') or how = 'link'),
  constraint sources_locked check (not locked or not enabled));
create table if not exists mechsabi.cache (source text not null, key text not null, value jsonb not null, at timestamptz not null default now(), until timestamptz not null, primary key (source, key));
create table if not exists mechsabi.log (id bigint generated always as identity primary key, at timestamptz not null default now(), org text not null, usr text not null, act text not null, doc uuid, detail jsonb not null default '{}');
create index if not exists log_org on mechsabi.log (org, at desc);
create index if not exists log_usr on mechsabi.log (usr, act, at desc);
do $$ declare t text; begin foreach t in array array['docs','passages','pictures','specs','cases','people','sources','cache','log'] loop
  execute format('alter table mechsabi.%I enable row level security', t); execute format('revoke all on mechsabi.%I from public, anon, authenticated, mechsabi_gateway', t); end loop; end $$;

insert into mechsabi.sources (id, name, what, how, home, makes, enabled, locked, permission, note) values
 ('documents','Workshop documents','Manuals, diagrams and specifications your organisation uploaded and has the right to use','built-in','','{}',true,false,'not needed',''),
 ('cases','Robotik knowledge base','Approved repair cases from workshops','built-in','','{}',true,false,'not needed',''),
 ('vpic','US government VIN decoder (NHTSA vPIC)','Make, model, year, engine and drive from the first 11 characters of the VIN','public','https://vpic.nhtsa.dot.gov/','{}',true,false,'public data','Vehicles made for the USA. The last 6 characters are never sent.'),
 ('recalls','US government recalls (NHTSA)','Safety recalls by make, model and year','public','https://www.nhtsa.gov/recalls','{}',true,false,'public data','Vehicles sold in the USA. A recall there may not apply to a car made for another market.'),
 ('lemon','LEMON Manuals','Copies of makers'' manuals','contract','','{}',false,true,'none','Switched off. No licence is shown on the site, and the site itself links to cease-and-desist letters from Toyota and Mitchell1. Not a partner.'),
 ('toyota','Toyota and Lexus TIS','Makers'' own portal, paid','link','https://techinfo.toyota.com/',array['toyota','lexus','scion'],true,false,'none','Opens the maker''s site. The workshop needs its own subscription. Not a partner.'),
 ('honda','Honda and Acura','Makers'' own portal, paid','link','https://techinfo.honda.com/',array['honda','acura'],true,false,'none','Opens the maker''s site. The workshop needs its own subscription. Not a partner.'),
 ('ford','Ford and Lincoln (Motorcraft)','Makers'' own portal, paid','link','https://www.motorcraftservice.com/',array['ford','lincoln','mercury'],true,false,'none','Opens the maker''s site. The workshop needs its own subscription. Not a partner.'),
 ('gm','General Motors (ACDelco TDS)','Makers'' own portal, paid','link','https://www.acdelcotds.com/',array['chevrolet','gmc','cadillac','buick'],true,false,'none','Opens the maker''s site. The workshop needs its own subscription. Not a partner.'),
 ('hyundai','Hyundai','Makers'' own portal','link','https://www.hyundaitechinfo.com/',array['hyundai'],true,false,'none','Opens the maker''s site. Not a partner.'),
 ('stellantis','Chrysler, Dodge, Jeep, Ram, Fiat (TechAuthority)','Makers'' own portal, paid','link','https://www.techauthority.com/',array['chrysler','dodge','jeep','ram','fiat'],true,false,'none','Opens the maker''s site. The workshop needs its own subscription. Not a partner.'),
 ('licensed','Licensed repair information provider','Manuals, wiring, labour times from a company such as Autodata, HaynesPro, ALLDATA or Mitchell 1','contract','','{}',false,false,'none','Needs a signed contract that allows this use, then its own connection.')
on conflict (id) do update set name = excluded.name, what = excluded.what, how = excluded.how, home = excluded.home, makes = excluded.makes, locked = excluded.locked,
  note = excluded.note, enabled = mechsabi.sources.enabled and not excluded.locked;

-- plain helpers -------------------------------------------------------------------------------------------------------
create or replace function mechsabi.norm(t text) returns text language sql immutable set search_path = '' as $$ select regexp_replace(lower(coalesce(t, '')), '[^a-z0-9]+', '', 'g') $$;
create or replace function mechsabi.make_key(t text) returns text language sql immutable set search_path = '' as $$
  select case k when 'vw' then 'volkswagen' when 'chevy' then 'chevrolet' when 'mercedes' then 'mercedesbenz' when 'benz' then 'mercedesbenz' when 'landrover' then 'landrover' when 'rangerover' then 'landrover' else k end
  from (select mechsabi.norm(t) k) x $$;
-- 2 = same, 1 = cannot tell, 0 = different
create or replace function mechsabi.model_fit(v text, a text) returns integer language plpgsql immutable set search_path = '' as $$
declare vt text[]; at text[]; extra text[]; trims constant text[] := array['le','xle','se','xse','sr','sr5','xrs','ce','s','l','ls','lt','ltz','lx','ex','exl','dx','limited','ltd','sport','touring','base','premium','platinum','gl','gls','glx','sv','sl','sedan','saloon','wagon','hatchback','suv','4dr','5dr','2dr','sdn','4matic'];
begin
  if a = '*' then return 2; end if;
  if mechsabi.norm(a) = '' or mechsabi.norm(v) = '' then return 1; end if;
  if mechsabi.norm(v) = mechsabi.norm(a) then return 2; end if;
  vt := regexp_split_to_array(btrim(regexp_replace(lower(v), '[^a-z0-9]+', ' ', 'g')), ' '); at := regexp_split_to_array(btrim(regexp_replace(lower(a), '[^a-z0-9]+', ' ', 'g')), ' ');
  if vt[1:cardinality(at)] = at then
    extra := vt[cardinality(at) + 1:];
    if extra && array['hybrid','cross','prado','evoque','velar','prime','type','allroad','plugin','phev','ev','electric','verso','sienta','athlete'] or (at @> array['range','rover'] and 'sport' = any(extra)) then return 0; end if;
    return case when extra <@ trims then 2 else 1 end;
  end if;
  if at[1:cardinality(vt)] = vt then return 1; end if;
  return 0;
end $$;
create or replace function mechsabi.engine_codes(t text) returns text[] language sql immutable set search_path = '' as $$
  select coalesce(array_agg(distinct regexp_replace(m[1], '[^a-z0-9]', '', 'g')), '{}') from regexp_matches(regexp_replace(lower(coalesce(t, '')), '\d\.\d\s*(l|litre|liter|t)?\M', ' ', 'g'), '((?:[a-z]*\d+[a-z]+|[a-z]+\d+)[a-z0-9]*(?:-[a-z0-9]+)*)', 'g') m
  where regexp_replace(m[1], '[^a-z0-9]', '', 'g') !~ '^(v|i|l|r|h|w)?\d{1,2}(v|cyl|valve|valves)?$' $$;
create or replace function mechsabi.engine_fit(v text, a text) returns integer language plpgsql immutable set search_path = '' as $$
declare vc text[] := mechsabi.engine_codes(v); ac text[] := mechsabi.engine_codes(a); vd text := substring(coalesce(v, '') from '\d\.\d'); ad text := substring(coalesce(a, '') from '\d\.\d'); x text; y text;
begin
  if a = '*' or (mechsabi.norm(v) <> '' and mechsabi.norm(v) = mechsabi.norm(a) and (cardinality(ac) > 0 or lower(a) ~ '[a-z]{4,}')) then return 2; end if;
  if vd is not null and ad is not null and vd <> ad then return 0; end if;
  if cardinality(vc) > 0 and cardinality(ac) > 0 then
    foreach x in array vc loop foreach y in array ac loop if x = y or (length(y) >= 3 and x like y || '%' and length(x) - length(y) <= 2 and right(y, 1) ~ '[a-z]') then return 2; end if; end loop; end loop;
    foreach x in array vc loop foreach y in array ac loop if x like y || '%' or y like x || '%' then return 1; end if; end loop; end loop; return 0; end if;
  return 1;
end $$;
create or replace function mechsabi.word_fit(v text, a text) returns integer language plpgsql immutable set search_path = '' as $$
declare x text; y text;
begin
  if a is null or btrim(a) in ('', '*') then return 2; end if;
  x := mechsabi.norm(v); y := mechsabi.norm(a);
  if x = '' then return 1; end if;
  if x ~ '^(at|auto)' then x := 'auto'; elsif x ~ '^(mt|man)' then x := 'manual'; elsif x in ('4x4','4wd') then x := '4wd'; elsif x in ('4x2','2wd') then x := '2wd'; end if;
  if y ~ '^(at|auto)' then y := 'auto'; elsif y ~ '^(mt|man)' then y := 'manual'; elsif y in ('4x4','4wd') then y := '4wd'; elsif y in ('4x2','2wd') then y := '2wd'; end if;
  if x = y then return 2; end if;
  if (x = '2wd' and y in ('fwd','rwd')) or (y = '2wd' and x in ('fwd','rwd')) or (x in ('awd','4wd') and y in ('awd','4wd')) then return 1; end if;
  return 0;
end $$;
create or replace function mechsabi.months(t text) returns integer language sql immutable set search_path = '' as $$ select case when t ~ '^\d{4}-(0[1-9]|1[0-2])' then left(t, 4)::integer * 12 + substr(t, 6, 2)::integer end $$;
-- 'exact' only when the technician confirmed the vehicle and make, model, year, engine and market all agree
create or replace function mechsabi.fit(v jsonb, ap jsonb) returns text language plpgsql immutable set search_path = '' as $$
declare r jsonb; best integer := 0; s integer; k integer; y integer; pm integer;
begin
  if ap is null or jsonb_typeof(ap) <> 'array' or jsonb_array_length(ap) = 0 then return 'check'; end if;
  y := case when v->>'year' ~ '^\d{4}$' then (v->>'year')::integer end; pm := mechsabi.months(v->>'made');
  for r in select * from jsonb_array_elements(ap) loop
    if (r->>'all')::boolean is true then return 'general'; end if;
    if mechsabi.make_key(v->>'make') = '' then k := 1; elsif mechsabi.make_key(v->>'make') = mechsabi.make_key(r->>'make') then k := 2; else k := 0; end if;
    s := least(k, mechsabi.model_fit(v->>'model', r->>'model'));
    if y is null then s := least(s, 1); elsif y < coalesce((r->>'y1')::integer, y) or y > coalesce((r->>'y2')::integer, y) then s := 0; end if;
    if coalesce(r->>'engine', '') = '' then s := least(s, 1); else s := least(s, mechsabi.engine_fit(v->>'engine', r->>'engine')); end if;
    if coalesce(r->>'market', '') = '' then s := least(s, 1); else s := least(s, mechsabi.word_fit(v->>'market', r->>'market')); end if;
    s := least(s, mechsabi.word_fit(v->>'gearbox', r->>'gearbox'), mechsabi.word_fit(v->>'drive', r->>'drive'));
    if mechsabi.months(r->>'m1') is not null or mechsabi.months(r->>'m2') is not null then
      if pm is null then s := least(s, 1); elsif pm < coalesce(mechsabi.months(r->>'m1'), pm) or pm > coalesce(mechsabi.months(r->>'m2'), pm) then s := 0; end if; end if;
    best := greatest(best, s);
  end loop;
  if best = 2 and (v->>'confirmed')::boolean is not true then best := 1; end if;
  return case best when 2 then 'exact' when 1 then 'check' else 'no' end;
end $$;
create or replace function mechsabi.personal(t text) returns boolean language sql immutable set search_path = '' as $$
  select t ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' or t ~ '(^|[^\d])(\+?234|0)[\s-]?[789][\s-]?[01](?:[\s-]?\d){8}([^\d]|$)' or t ~* '\m[a-z]{3}[\s-]?\d{2,3}[\s-]?[a-z]{2}\M' or t ~* '\m[a-hj-npr-z0-9]{17}\M' $$;
create or replace function mechsabi.note(p jsonb, a text, d uuid default null, x jsonb default '{}') returns void language sql set search_path = '' as $$
  insert into mechsabi.log(org, usr, act, doc, detail) values (p->>'org', p->>'user', a, d, x) $$;
create or replace function mechsabi.who(p jsonb) returns jsonb language plpgsql stable set search_path = '' as $$
declare m mechsabi.people; begin
  if coalesce(p->>'org', '') !~ '^(robotik|(tenant|garage):[A-Za-z0-9-]{6,64})$' or coalesce(p->>'user', '') = '' then raise exception 'no organisation' using errcode = '42501'; end if;
  select * into m from mechsabi.people where org = p->>'org' and usr = p->>'user';
  return p || jsonb_build_object('admin', coalesce(p->>'role', '') = 'admin', 'contribute', coalesce(p->>'role', '') = 'admin' or coalesce(m.contribute, false) or coalesce(m.approve, false), 'approve', coalesce(p->>'role', '') = 'admin' or coalesce(m.approve, false), 'hq', p->>'org' = 'robotik');
end $$;
create or replace function mechsabi.need(ok boolean, m text) returns void language plpgsql set search_path = '' as $$ begin if ok is not true then raise exception '%', m using errcode = '42501'; end if; end $$;

-- called by the gateway -------------------------------------------------------------------------------------------------
create or replace function public.ms_code_who(p_code text) returns jsonb language sql stable security definer set search_path = '' as $$
  -- an approved garage code opens the shared library only; the code itself is never kept in the log
  select jsonb_build_object('org', 'garage:' || left(encode(sha256(convert_to(code, 'UTF8')), 'hex'), 32), 'user', 'code', 'name', garage, 'role', 'code')
  from public.rf_partner_keys where code = upper(btrim(p_code)) and length(p_code) >= 11 and active and revoked_at is null and (not coalesce(joined_self, false) or verified_at is not null) and coalesce(kind, 'garage') = 'garage' $$;

create or replace function public.ms_search(p_who jsonb, p jsonb, p_emb text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare w jsonb := mechsabi.who(p_who); v jsonb := coalesce(p->'vehicle', '{}'); kinds text[]; terms text[]; q tsquery; e extensions.vector(768); lim integer := least(coalesce((p->>'limit')::integer, 8), 12); out jsonb; hidden integer; nterms integer; cs jsonb;
begin
  select array_agg(x) into kinds from jsonb_array_elements_text(coalesce(p->'kinds', '[]')) x;
  select array_agg(distinct l) into terms from unnest(tsvector_to_array(to_tsvector('english', left(coalesce(p->>'q', ''), 600)))) l where length(l) >= 2;
  nterms := coalesce(cardinality(terms), 0);
  if nterms = 0 and p_emb is null then return jsonb_build_object('hits', '[]'::jsonb, 'hidden', 0, 'cases', '[]'::jsonb); end if;
  if nterms > 0 then select to_tsquery('simple', string_agg(quote_literal(t), ' | ')) into q from unnest(terms) t; end if;
  if p_emb is not null then e := p_emb::extensions.vector(768); end if;
  create temp table if not exists _ms_d (id uuid, fit text) on commit drop; delete from _ms_d;
  insert into _ms_d select d.id, mechsabi.fit(v, d.applies) from mechsabi.docs d where d.status = 'live' and (d.org = w->>'org' or d.shared) and (kinds is null or d.kind = any(kinds) or d.kind = 'manual') and (d.keep_until is null or d.keep_until >= current_date);
  select count(*) into hidden from _ms_d where fit = 'no'; delete from _ms_d where fit = 'no';
  with kw as (select c.id, row_number() over (order by (select count(*) from unnest(terms) t where c.tsv @@ to_tsquery('simple', quote_literal(t))) desc, ts_rank_cd(c.tsv, q) desc) r
              from mechsabi.passages c join _ms_d d on d.id = c.doc where q is not null and c.tsv @@ q limit 60),
  sm as (select c.id, 1 - (c.emb operator(extensions.<=>) e) cos, row_number() over (order by c.emb operator(extensions.<=>) e) r from mechsabi.passages c join _ms_d d on d.id = c.doc where e is not null and c.emb is not null order by c.emb operator(extensions.<=>) e limit 60),
  mix as (select coalesce(kw.id, sm.id) id, coalesce(1.0 / (60 + kw.r), 0) + coalesce(1.0 / (60 + sm.r), 0) sc, sm.cos from kw full join sm on sm.id = kw.id)
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'doc', x.doc, 'title', x.title, 'page', x.page, 'section', x.section, 'text', x.body, 'kind', x.kind, 'authority', x.authority, 'source', x.source, 'url', x.source_url, 'fit', x.fit,
           'own', x.org = w->>'org', 'unsafe', x.unsafe, 'match', x.mt, 'near', x.cos, 'picture', x.pic) order by x.fo, x.sc desc), '[]') into out
  from (select c.*, d.title, d.kind, d.authority, d.source, d.source_url, d.org, m.sc, round(m.cos::numeric, 3) cos, f.fit, case f.fit when 'exact' then 0 when 'general' then 1 else 1 end fo,
          case when nterms > 0 then round((select count(*) from unnest(terms) t where c.tsv @@ to_tsquery('simple', quote_literal(t)))::numeric / nterms, 2) else 0 end mt,
          exists (select 1 from mechsabi.pictures i where i.doc = c.doc and i.page = c.page) pic
        from mix m join mechsabi.passages c on c.id = m.id join mechsabi.docs d on d.id = c.doc join _ms_d f on f.id = d.id order by m.sc desc limit lim) x;
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'vehicle', c.vehicle, 'codes', c.codes, 'complaint', c.complaint, 'tests', c.tests, 'cause', c.cause, 'repair', c.repair, 'by', coalesce(c.decided_name, ''), 'own', c.org = w->>'org')), '[]') into cs
  from (select c.*, (case when c.codes && array(select upper(x) from jsonb_array_elements_text(coalesce(p->'codes', '[]')) x) then 1 else 0 end) + (case when mechsabi.make_key(c.vehicle->>'make') = mechsabi.make_key(v->>'make') then 0.5 else 0 end) + coalesce(ts_rank(c.tsv, q), 0) sc
        from mechsabi.cases c where c.state = 'approved' and (c.org = w->>'org' or c.shared) and (c.codes && array(select upper(x) from jsonb_array_elements_text(coalesce(p->'codes', '[]')) x) or (q is not null and c.tsv @@ q)) order by sc desc limit 4) c;
  perform mechsabi.note(w, 'search', null, jsonb_build_object('docs', (select coalesce(jsonb_agg(distinct h->>'doc'), '[]') from jsonb_array_elements(out) h), 'make', v->>'make', 'year', v->>'year'));
  return jsonb_build_object('hits', out, 'hidden', hidden, 'cases', cs);
end $$;

create or replace function public.ms_specs(p_who jsonb, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare w jsonb := mechsabi.who(p_who); v jsonb := coalesce(p->'vehicle', '{}'); out jsonb;
begin
  with s as (select s.*, d.title, d.authority, mechsabi.fit(v, coalesce(s.applies, d.applies)) fit from mechsabi.specs s join mechsabi.docs d on d.id = s.doc
             where d.status = 'live' and (d.org = w->>'org' or d.shared) and (d.keep_until is null or d.keep_until >= current_date) and s.verified_at is not null and (p->>'item' is null or s.item_key = mechsabi.norm(p->>'item'))),
  t as (select s.*, (select count(distinct (o.vmin, o.vmax, lower(o.unit))) from s o where o.item_key = s.item_key and mechsabi.norm(o.condition) = mechsabi.norm(s.condition) and o.fit in ('exact','general') and s.fit in ('exact','general')) > 1 conflict from s where s.fit <> 'no')
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'item', item, 'min', vmin, 'max', vmax, 'unit', unit, 'condition', condition, 'quote', quote, 'doc', doc, 'title', title, 'page', page, 'authority', authority, 'fit', fit, 'conflict', conflict, 'by', verified_name) order by item, fit desc), '[]') into out from (select * from t order by item limit 200) z;
  return out;
end $$;

create or replace function public.ms_doc(p_who jsonb, p_do text, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare w jsonb := mechsabi.who(p_who); d mechsabi.docs; r jsonb; n integer; i uuid := nullif(p->>'id', '')::uuid; h jsonb;
begin
  if p_do = 'list' then
    select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]') into r from (select d1.id, d1.title, d1.kind, d1.rights, d1.rights_note, d1.may_share, d1.shared, d1.authority, d1.source, d1.source_url, d1.applies, d1.status, d1.pages, d1.bytes, d1.keep_until, d1.created_name, d1.created_at, d1.org = w->>'org' as own,
        (select count(*) from mechsabi.passages c where c.doc = d1.id) passages, (select count(*) from mechsabi.passages c where c.doc = d1.id and c.emb is null) waiting, (select count(*) from mechsabi.passages c where c.doc = d1.id and c.unsafe) flagged,
        (select count(*) from mechsabi.specs s where s.doc = d1.id) specs, (select count(*) from mechsabi.specs s where s.doc = d1.id and s.verified_at is null) unverified
      from mechsabi.docs d1 where (d1.org = w->>'org' and ((w->>'admin')::boolean or d1.status = 'live')) or (d1.shared and d1.status = 'live') order by d1.created_at desc limit 400) x;
    return r;
  end if;
  if p_do in ('view', 'picture') then
    select * into d from mechsabi.docs where id = i and ((org = w->>'org' and (status = 'live' or (w->>'admin')::boolean)) or (shared and status = 'live')) and (keep_until is null or keep_until >= current_date);
    perform mechsabi.need(d.id is not null, 'not found');
    select count(distinct (doc, detail->>'page')) into n from mechsabi.log where usr = w->>'user' and org = w->>'org' and act = 'page' and at > now() - interval '1 day';
    perform mechsabi.need(n < 80 or (w->>'admin')::boolean and d.org = w->>'org', 'You have opened many pages today. Try again tomorrow.');
    perform mechsabi.note(w, 'page', i, jsonb_build_object('page', (p->>'page')::integer));
    return jsonb_build_object('title', d.title, 'page', (p->>'page')::integer, 'pages', d.pages, 'text', (select string_agg(c.body, E'\n' order by c.n) from mechsabi.passages c where c.doc = i and c.page = (p->>'page')::integer),
      'sealed', case when p_do = 'picture' then (select sealed from mechsabi.pictures where doc = i and page = (p->>'page')::integer) end);
  end if;
  perform mechsabi.need((w->>'admin')::boolean and w->>'role' = 'admin', 'Only an administrator can manage documents.');
  if p_do = 'new' then
    perform mechsabi.need((p->>'declare')::boolean, 'Confirm that you have the right to use this document.');
    select count(*) into n from mechsabi.docs where org = w->>'org' and status <> 'retired'; perform mechsabi.need(n < 300, 'The library is full (300 documents). Remove one first.');
    if p->>'rights' = 'own' and p->>'authority' <> 'workshop' then raise exception 'A document from a maker or company is not your own work. Choose the licence or permission you have.' using errcode = '22023'; end if;
    if p->>'rights' in ('licensed', 'permission') and length(btrim(coalesce(p->>'rights_note', ''))) < 4 then raise exception 'Write which licence or permission allows this.' using errcode = '22023'; end if;
    if coalesce(p->>'source', '') || coalesce(p->>'source_url', '') || coalesce(p->>'title', '') ~* 'lemon-?\s?manuals|charm\.li|operation charm' then raise exception 'Documents from this website cannot be added: it shows no permission from the makers.' using errcode = '22023'; end if;
    for h in select * from jsonb_array_elements(coalesce(p->'applies', '[]')) loop
      if (h->>'all')::boolean is not true and (coalesce(h->>'make', '') = '' or coalesce(h->>'model', '') = '' or coalesce(h->>'engine', '') = '' or coalesce(h->>'market', '') = '') then raise exception 'Fill in make, model, engine and market. Use * when the document says it covers all.' using errcode = '22023'; end if; end loop;
    insert into mechsabi.docs(org, title, kind, rights, rights_note, may_share, authority, source, source_url, applies, keep_until, created_by, created_name)
    values (w->>'org', btrim(p->>'title'), p->>'kind', p->>'rights', coalesce(btrim(p->>'rights_note'), ''), coalesce((p->>'may_share')::boolean, false), p->>'authority', coalesce(p->>'source', ''), coalesce(p->>'source_url', ''), coalesce(p->'applies', '[]'), nullif(p->>'keep_until', '')::date, w->>'user', w->>'name') returning * into d;
    perform mechsabi.note(w, 'add', d.id, jsonb_build_object('title', d.title, 'rights', d.rights)); return jsonb_build_object('id', d.id);
  end if;
  select * into d from mechsabi.docs where id = i and org = w->>'org' for update; perform mechsabi.need(d.id is not null, 'not found');
  if p_do = 'pages' then
    perform mechsabi.need(d.status = 'draft', 'This document is already in use.');
    for h in select * from jsonb_array_elements(p->'rows') loop
      insert into mechsabi.passages(doc, page, n, section, body, unsafe, emb) values (i, (h->>'page')::integer, (h->>'n')::integer, left(coalesce(h->>'section', ''), 200), h->>'body', coalesce((h->>'unsafe')::boolean, false), (h->>'emb')::extensions.vector(768)) on conflict (doc, page, n) do nothing; end loop;
    update mechsabi.docs set pages = greatest(pages, (p->>'last')::integer), bytes = bytes + length(p::text) where id = i;
    select count(*) into n from mechsabi.passages where doc = i; perform mechsabi.need(n <= 12000, 'This document is too long. Split it by chapter.'); return jsonb_build_object('passages', n);
  elsif p_do = 'seal' then
    select coalesce(sum(bytes), 0) / 1048576 into n from mechsabi.docs where org = w->>'org'; perform mechsabi.need(n < 600, 'The picture space of your organisation is full (600 MB).');
    insert into mechsabi.pictures(doc, page, sealed) values (i, (p->>'page')::integer, p->>'sealed') on conflict (doc, page) do update set sealed = excluded.sealed;
    update mechsabi.docs set bytes = bytes + length(p->>'sealed') where id = i; return '{"ok":true}';
  elsif p_do = 'set' then
    if p ? 'status' then perform mechsabi.need(p->>'status' in ('live', 'retired', 'draft'), 'bad status'); perform mechsabi.need(p->>'status' <> 'live' or exists (select 1 from mechsabi.passages where doc = i), 'There is no readable text in this document yet.');
      update mechsabi.docs set status = p->>'status', live_by = case when p->>'status' = 'live' then w->>'user' else live_by end, live_at = case when p->>'status' = 'live' then now() else live_at end where id = i; end if;
    if p ? 'shared' then perform mechsabi.need((w->>'hq')::boolean, 'Only Robotik Fix can share a document with every garage.'); perform mechsabi.need(not (p->>'shared')::boolean or d.may_share, 'Its licence does not allow sharing with other businesses.'); update mechsabi.docs set shared = (p->>'shared')::boolean where id = i; end if;
    if p ? 'keep_until' then update mechsabi.docs set keep_until = nullif(p->>'keep_until', '')::date where id = i; end if;
    perform mechsabi.note(w, 'change', i, p - 'id'); return '{"ok":true}';
  elsif p_do = 'delete' then
    delete from mechsabi.docs where id = i; perform mechsabi.note(w, 'delete', i, jsonb_build_object('title', d.title)); return '{"ok":true}';
  end if;
  raise exception 'unknown action' using errcode = '22023';
end $$;

create or replace function public.ms_spec(p_who jsonb, p_do text, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare w jsonb := mechsabi.who(p_who); d mechsabi.docs; r jsonb; x text; nums text[];
begin
  if p_do = 'list' then select coalesce(jsonb_agg(to_jsonb(s) - 'org' - 'created_by' - 'verified_by' order by s.page, s.id), '[]') into r from mechsabi.specs s join mechsabi.docs q on q.id = s.doc where s.doc = (p->>'doc')::uuid and (q.org = w->>'org' or (q.shared and q.status = 'live')); return r; end if;
  if p_do = 'add' then
    perform mechsabi.need((w->>'contribute')::boolean, 'Your administrator has not allowed you to add specifications.');
    select * into d from mechsabi.docs where id = (p->>'doc')::uuid and org = w->>'org'; perform mechsabi.need(d.id is not null, 'not found');
    -- the quote must be in the document, and the numbers must be in the quote: a value nobody can point to is refused
    select string_agg(body, ' ') into x from mechsabi.passages where doc = d.id and page = (p->>'page')::integer;
    if position(regexp_replace(lower(p->>'quote'), '\s+', ' ', 'g') in regexp_replace(lower(coalesce(x, '')), '\s+', ' ', 'g')) = 0 then raise exception 'These words are not on that page.' using errcode = '22023'; end if;
    select array_agg(trim_scale(replace(m[1], ',', '')::numeric)::text) into nums from regexp_matches(p->>'quote', '(\d[\d,]*(?:\.\d+)?)', 'g') m;
    if (p->>'min' is not null and not trim_scale((p->>'min')::numeric)::text = any(coalesce(nums, '{}'))) or (p->>'max' is not null and not trim_scale((p->>'max')::numeric)::text = any(coalesce(nums, '{}'))) then raise exception 'That number is not in the words from the document.' using errcode = '22023'; end if;
    if position(mechsabi.norm(p->>'unit') in mechsabi.norm(p->>'quote')) = 0 then raise exception 'That unit is not in the words from the document.' using errcode = '22023'; end if;
    insert into mechsabi.specs(org, doc, page, item, item_key, vmin, vmax, unit, condition, applies, quote, created_by) values (w->>'org', d.id, (p->>'page')::integer, btrim(p->>'item'), mechsabi.norm(p->>'item'), (p->>'min')::numeric, (p->>'max')::numeric, btrim(p->>'unit'), coalesce(p->>'condition', ''), p->'applies', btrim(p->>'quote'), w->>'user');
    return '{"ok":true}';
  end if;
  perform mechsabi.need((w->>'approve')::boolean, 'Only an administrator or approved technician can do this.');
  if p_do = 'verify' then update mechsabi.specs set verified_by = w->>'user', verified_name = w->>'name', verified_at = now() where id = (p->>'id')::bigint and org = w->>'org'; perform mechsabi.need(found, 'not found'); perform mechsabi.note(w, 'verify', null, p); return '{"ok":true}';
  elsif p_do = 'delete' then delete from mechsabi.specs where id = (p->>'id')::bigint and org = w->>'org'; perform mechsabi.need(found, 'not found'); perform mechsabi.note(w, 'spec delete', null, p); return '{"ok":true}'; end if;
  raise exception 'unknown action' using errcode = '22023';
end $$;

create or replace function public.ms_case(p_who jsonb, p_do text, p jsonb, p_emb text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare w jsonb := mechsabi.who(p_who); r jsonb; k text; c mechsabi.cases;
begin
  if p_do = 'list' then select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc), '[]') into r from (select c1.id, c1.vehicle, c1.codes, c1.complaint, c1.tests, c1.cause, c1.repair, c1.proof, c1.state, c1.shared, c1.created_name, c1.created_at, c1.decided_name, c1.note, c1.org = w->>'org' own from mechsabi.cases c1
      where (c1.org = w->>'org' and (c1.state = 'approved' or (w->>'approve')::boolean or c1.created_by = w->>'user')) or (c1.shared and c1.state = 'approved') or ((w->>'hq')::boolean and (w->>'admin')::boolean and c1.org like 'garage:%') order by c1.created_at desc limit 300) x; return r; end if;
  if p_do = 'add' then
    perform mechsabi.need((w->>'contribute')::boolean or w->>'role' = 'code', 'Your administrator has not allowed you to add repair cases.');
    foreach k in array array['complaint', 'tests', 'cause', 'repair', 'proof'] loop
      if length(btrim(coalesce(p->>k, ''))) < 5 or length(p->>k) > 1500 then raise exception 'Fill in every box (5 to 1,500 letters).' using errcode = '22023'; end if;
      if mechsabi.personal(p->>k) then raise exception 'Remove names, phone numbers, plate numbers, VINs and emails first.' using errcode = '22023'; end if; end loop;
    if (select count(*) from mechsabi.cases where org = w->>'org' and created_at > now() - interval '1 day') >= 40 then raise exception 'Too many cases today.' using errcode = '22023'; end if;
    insert into mechsabi.cases(org, vehicle, codes, complaint, tests, cause, repair, proof, created_by, created_name, emb)
    values (w->>'org', jsonb_strip_nulls(jsonb_build_object('make', left(p->'vehicle'->>'make', 40), 'model', left(p->'vehicle'->>'model', 40), 'year', left(p->'vehicle'->>'year', 4), 'engine', left(p->'vehicle'->>'engine', 40), 'market', left(p->'vehicle'->>'market', 20))),
      coalesce(array(select upper(x) from jsonb_array_elements_text(coalesce(p->'codes', '[]')) x where upper(x) ~ '^[PCBU][0-3][0-9A-F]{3}$' limit 12), '{}'), btrim(p->>'complaint'), btrim(p->>'tests'), btrim(p->>'cause'), btrim(p->>'repair'), btrim(p->>'proof'), w->>'user', w->>'name', p_emb::extensions.vector(768)) returning * into c;
    perform mechsabi.note(w, 'case', null, jsonb_build_object('case', c.id)); return jsonb_build_object('id', c.id);
  end if;
  perform mechsabi.need((w->>'approve')::boolean, 'Only an administrator or approved technician can do this.');
  select * into c from mechsabi.cases where id = (p->>'id')::uuid and (org = w->>'org' or ((w->>'hq')::boolean and (w->>'admin')::boolean and org like 'garage:%')) for update; perform mechsabi.need(c.id is not null, 'not found');
  if p_do = 'decide' then
    perform mechsabi.need(p->>'state' in ('approved', 'refused'), 'bad state');
    perform mechsabi.need(c.created_by <> w->>'user' or c.org <> w->>'org' or (w->>'admin')::boolean, 'Another approved technician must check your own case.');
    update mechsabi.cases set state = p->>'state', note = left(p->>'note', 300), decided_by = w->>'user', decided_name = w->>'name', decided_at = now(), shared = shared and p->>'state' = 'approved' where id = c.id;
  elsif p_do = 'share' then perform mechsabi.need((w->>'hq')::boolean and (w->>'admin')::boolean and c.state = 'approved', 'Only Robotik Fix can share an approved case with every garage.'); update mechsabi.cases set shared = (p->>'shared')::boolean where id = c.id;
  elsif p_do = 'delete' then delete from mechsabi.cases where id = c.id;
  else raise exception 'unknown action' using errcode = '22023'; end if;
  perform mechsabi.note(w, 'case ' || p_do, null, p - 'note'); return '{"ok":true}';
end $$;

create or replace function public.ms_admin(p_who jsonb, p_do text, p jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare w jsonb := mechsabi.who(p_who); r jsonb;
begin
  if p_do = 'sources' then select jsonb_agg(to_jsonb(s) - 'changed_by' order by case s.how when 'built-in' then 0 when 'public' then 1 when 'link' then 2 else 3 end, s.name) into r from mechsabi.sources s; return r; end if;
  if p_do = 'me' then return w - 'user'; end if;
  perform mechsabi.need(w->>'role' = 'admin', 'Only an administrator can do this.');
  if p_do = 'people' then select coalesce(jsonb_agg(to_jsonb(x) - 'org' - 'set_by'), '[]') into r from mechsabi.people x where org = w->>'org'; return r;
  elsif p_do = 'person' then insert into mechsabi.people(org, usr, name, contribute, approve, set_by) values (w->>'org', p->>'usr', left(p->>'name', 80), (p->>'contribute')::boolean, (p->>'approve')::boolean, w->>'user')
      on conflict (org, usr) do update set name = excluded.name, contribute = excluded.contribute, approve = excluded.approve, set_by = excluded.set_by, set_at = now(); perform mechsabi.note(w, 'person', null, p); return '{"ok":true}';
  elsif p_do = 'log' then select coalesce(jsonb_agg(jsonb_build_object('at', x.at, 'act', x.act, 'title', x.title, 'who', x.who, 'detail', x.detail) order by x.at desc), '[]') into r from (select l.at, l.act, l.detail, d.title, left(l.usr, 8) who from mechsabi.log l left join mechsabi.docs d on d.id = l.doc and d.org = w->>'org' where l.org = w->>'org' order by l.at desc limit 200) x; return r;
  elsif p_do = 'source' then perform mechsabi.need((w->>'hq')::boolean, 'Only Robotik Fix can change the sources.');
    if p->>'id' = 'lemon' and (p->>'enabled')::boolean then raise exception 'This source stays off. It has shown no permission from the makers.' using errcode = '42501'; end if;
    if (p->>'permission') = 'granted' and length(btrim(coalesce(p->>'permission_ref', ''))) < 6 then raise exception 'Write the contract or letter that gives the permission.' using errcode = '22023'; end if;
    update mechsabi.sources set enabled = coalesce((p->>'enabled')::boolean, enabled), permission = case when how in ('link', 'contract') then coalesce(p->>'permission', permission) else permission end, permission_ref = coalesce(p->>'permission_ref', permission_ref), changed_by = w->>'user', changed_at = now() where id = p->>'id'; perform mechsabi.need(found, 'not found');
    perform mechsabi.note(w, 'source', null, p); return '{"ok":true}'; end if;
  raise exception 'unknown action' using errcode = '22023';
end $$;

-- answers kept from public sources, and how each source is doing (no organisation involved)
create or replace function public.ms_source(p_do text, p_id text, p_key text default null, p_value jsonb default null, p_days integer default 30) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if p_do = 'get' then return (select value from mechsabi.cache where source = p_id and key = p_key and until > now());
  elsif p_do = 'old' then return (select value || jsonb_build_object('_old', at::date) from mechsabi.cache where source = p_id and key = p_key);
  elsif p_do = 'on' then return (select to_jsonb(enabled) from mechsabi.sources where id = p_id);
  elsif p_do = 'put' then insert into mechsabi.cache(source, key, value, until) select p_id, left(p_key, 200), p_value, now() + make_interval(days => least(p_days, 180)) from mechsabi.sources where id = p_id and how = 'public' and length(p_value::text) < 200000 on conflict (source, key) do update set value = excluded.value, at = now(), until = excluded.until;
  elsif p_do = 'ok' then update mechsabi.sources set ok_at = now(), fails = 0 where id = p_id;
  elsif p_do = 'bad' then update mechsabi.sources set bad_at = now(), fails = fails + 1 where id = p_id; end if;
  return '{"ok":true}';
end $$;
create or replace function public.ms_waiting(p_limit integer default 16) returns jsonb language sql stable security definer set search_path = '' as $$ select coalesce(jsonb_agg(jsonb_build_object('id', id, 't', section || E'\n' || body)), '[]') from (select id, section, body from mechsabi.passages where emb is null order by id limit least(p_limit, 32)) x $$;
create or replace function public.ms_fill(p jsonb) returns integer language plpgsql security definer set search_path = '' as $$ declare h jsonb; n integer := 0; begin for h in select * from jsonb_array_elements(p) loop update mechsabi.passages set emb = (h->>'emb')::extensions.vector(768) where id = (h->>'id')::bigint and emb is null; n := n + 1; end loop; return n; end $$;
create or replace function public.ms_tidy() returns jsonb language plpgsql security definer set search_path = '' as $$ declare a integer; b integer; c integer; begin
  delete from mechsabi.docs where keep_until < current_date; get diagnostics a = row_count; delete from mechsabi.log where at < now() - interval '1 year'; get diagnostics b = row_count; delete from mechsabi.cache where until < now() - interval '1 year'; get diagnostics c = row_count;
  delete from mechsabi.docs where status = 'draft' and created_at < now() - interval '30 days'; return jsonb_build_object('documents', a, 'log', b, 'cache', c); end $$;
do $$ declare f record; begin
  for f in select p.oid::regprocedure s, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'mechsabi' or (n.nspname = 'public' and p.proname like 'ms\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.s); if f.nspname = 'public' then execute format('grant execute on function %s to mechsabi_gateway', f.s); end if; end loop; end $$;
grant usage on schema public to mechsabi_gateway;
notify pgrst, 'reload schema';
commit;
