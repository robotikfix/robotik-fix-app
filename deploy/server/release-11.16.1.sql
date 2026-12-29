-- Robotik 11.16.1 (HQ): the Technical Centre search did not answer on the live server. The server refuses to empty a table without a
-- condition, and the search used one such command on its own temporary list. It now works without a temporary list. Nothing else changes.
begin;
set local lock_timeout = '15s';
create or replace function public.ms_search(p_who jsonb, p jsonb, p_emb text default null) returns jsonb language plpgsql security definer set search_path = '' as $$
declare w jsonb := mechsabi.who(p_who); v jsonb := coalesce(p->'vehicle', '{}'); kinds text[]; terms text[]; q tsquery; e extensions.vector(768); lim integer := least(coalesce((p->>'limit')::integer, 8), 12); out jsonb; hidden integer; nterms integer; cs jsonb; ids uuid[]; ex uuid[]; gen uuid[];
begin
  select array_agg(x) into kinds from jsonb_array_elements_text(coalesce(p->'kinds', '[]')) x;
  select array_agg(distinct l) into terms from unnest(tsvector_to_array(to_tsvector('english', left(coalesce(p->>'q', ''), 600)))) l where length(l) >= 2;
  nterms := coalesce(cardinality(terms), 0);
  if nterms = 0 and p_emb is null then return jsonb_build_object('hits', '[]'::jsonb, 'hidden', 0, 'cases', '[]'::jsonb); end if;
  if nterms > 0 then select to_tsquery('simple', string_agg(quote_literal(t), ' | ')) into q from unnest(terms) t; end if;
  if p_emb is not null then e := p_emb::extensions.vector(768); end if;
  -- which documents fit this car (kept in lists: no temporary table, nothing to empty)
  select array_agg(id) filter (where fit <> 'no'), array_agg(id) filter (where fit = 'exact'), array_agg(id) filter (where fit = 'general'), count(*) filter (where fit = 'no') into ids, ex, gen, hidden
  from (select d.id, mechsabi.fit(v, d.applies) fit from mechsabi.docs d where d.status = 'live' and (d.org = w->>'org' or d.shared) and (kinds is null or d.kind = any(kinds) or d.kind = 'manual') and (d.keep_until is null or d.keep_until >= current_date)) x;
  with kw as (select c.id, row_number() over (order by (select count(*) from unnest(terms) t where c.tsv @@ to_tsquery('simple', quote_literal(t))) desc, ts_rank_cd(c.tsv, q) desc) r
              from mechsabi.passages c where c.doc = any(ids) and q is not null and c.tsv @@ q limit 60),
  sm as (select c.id, 1 - (c.emb operator(extensions.<=>) e) cos, row_number() over (order by c.emb operator(extensions.<=>) e) r from mechsabi.passages c where c.doc = any(ids) and e is not null and c.emb is not null order by c.emb operator(extensions.<=>) e limit 60),
  mix as (select coalesce(kw.id, sm.id) id, coalesce(1.0 / (60 + kw.r), 0) + coalesce(1.0 / (60 + sm.r), 0) sc, sm.cos from kw full join sm on sm.id = kw.id)
  select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'doc', x.doc, 'title', x.title, 'page', x.page, 'section', x.section, 'text', x.body, 'kind', x.kind, 'authority', x.authority, 'source', x.source, 'url', x.source_url, 'fit', x.fit,
           'own', x.org = w->>'org', 'unsafe', x.unsafe, 'match', x.mt, 'near', x.cos, 'picture', x.pic) order by x.fo, x.sc desc), '[]') into out
  from (select c.*, k.fit, d.title, d.kind, d.authority, d.source, d.source_url, d.org, m.sc, round(m.cos::numeric, 3) cos, case k.fit when 'exact' then 0 else 1 end fo,
          case when nterms > 0 then round((select count(*) from unnest(terms) t where c.tsv @@ to_tsquery('simple', quote_literal(t)))::numeric / nterms, 2) else 0 end mt,
          exists (select 1 from mechsabi.pictures i where i.doc = c.doc and i.page = c.page) pic
        from mix m join mechsabi.passages c on c.id = m.id join mechsabi.docs d on d.id = c.doc cross join lateral (select case when d.id = any(ex) then 'exact' when d.id = any(gen) then 'general' else 'check' end fit) k order by m.sc desc limit lim) x;
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'vehicle', c.vehicle, 'codes', c.codes, 'complaint', c.complaint, 'tests', c.tests, 'cause', c.cause, 'repair', c.repair, 'by', coalesce(c.decided_name, ''), 'own', c.org = w->>'org')), '[]') into cs
  from (select c.*, (case when c.codes && array(select upper(x) from jsonb_array_elements_text(coalesce(p->'codes', '[]')) x) then 1 else 0 end) + (case when mechsabi.make_key(c.vehicle->>'make') = mechsabi.make_key(v->>'make') then 0.5 else 0 end) + coalesce(ts_rank(c.tsv, q), 0) sc
        from mechsabi.cases c where c.state = 'approved' and (c.org = w->>'org' or c.shared) and (c.codes && array(select upper(x) from jsonb_array_elements_text(coalesce(p->'codes', '[]')) x) or (q is not null and c.tsv @@ q)) order by sc desc limit 4) c;
  perform mechsabi.note(w, 'search', null, jsonb_build_object('docs', (select coalesce(jsonb_agg(distinct h->>'doc'), '[]') from jsonb_array_elements(out) h), 'make', v->>'make', 'year', v->>'year'));
  return jsonb_build_object('hits', out, 'hidden', hidden, 'cases', cs);
end $$;
revoke all on function public.ms_search(jsonb, jsonb, text) from public, anon, authenticated;
grant execute on function public.ms_search(jsonb, jsonb, text) to mechsabi_gateway;
notify pgrst, 'reload schema';
commit;
