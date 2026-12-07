-- Robotik Enterprise — V2 strict multi-tenant separation, audit, helper views
-- Every request of the API (and every job step) runs in a transaction that first sets
--     SELECT set_config('app.org_id', '<organisation uuid>', true);
--     SELECT set_config('app.user_id', '<user uuid>', true);
-- Row-level security then shows and accepts ONLY that organisation's rows. With no organisation set, nothing is visible.
-- FORCE ROW LEVEL SECURITY applies the rules to the table owner too, so even migrations and seeds must set an organisation.
SET search_path = rf, public;

CREATE OR REPLACE FUNCTION rf.current_org() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.org_id', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION rf.current_actor() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

-- organisations: an organisation sees only itself
ALTER TABLE organisations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organisations FORCE ROW LEVEL SECURITY;
CREATE POLICY org_self ON organisations USING (id = rf.current_org()) WITH CHECK (id = rf.current_org());

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['app_users','licences','licence_state','drivers','vehicles','daily_checks','fuel_entries','trips',
    'service_records','other_costs','maintenance_plans','budgets','mechanics','parts','work_orders','labour_entries',
    'part_movements','work_order_outside','tracking_daily','robotik_job_requests','customers','job_cards','invoices',
    'payments','notifications','report_schedules','erp_settings','erp_postings','ai_proposals','consents',
    'retention_policies','data_requests'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_only ON %I USING (org_id = rf.current_org()) WITH CHECK (org_id = rf.current_org())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO robotik_app, robotik_jobs', t);
  END LOOP;
END $$;
GRANT SELECT, UPDATE ON organisations TO robotik_app, robotik_jobs;
GRANT INSERT ON organisations TO robotik_app;           -- first-run setup only (needs the setup token in the API)
GRANT SELECT, INSERT ON licence_revocations TO robotik_app, robotik_jobs;
GRANT USAGE ON SCHEMA rf TO robotik_app, robotik_jobs;

-- audit log: readable by the organisation, written only by the trigger below, never updated or deleted by the apps
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;            -- not FORCE: the owner-run trigger writes it
CREATE POLICY audit_read ON audit_log FOR SELECT USING (org_id = rf.current_org());
CREATE POLICY audit_insert ON audit_log FOR INSERT WITH CHECK (org_id = rf.current_org());
GRANT SELECT, INSERT ON audit_log TO robotik_app, robotik_jobs;   -- INSERT for LOGIN / EXPORT events written by the apps
GRANT USAGE ON SEQUENCE audit_log_id_seq TO robotik_app, robotik_jobs;

CREATE OR REPLACE FUNCTION rf.audit_no_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('rf.audit_purge', true) = 'on' AND TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RAISE EXCEPTION 'The audit log is append-only.';
END $$;
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION rf.audit_no_change();

-- retention: the only way rows leave the audit log (called by the retention job, for one organisation)
CREATE OR REPLACE FUNCTION rf.purge_audit(p_before timestamptz) RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = rf, public AS $$
DECLARE n int; BEGIN
  IF rf.current_org() IS NULL THEN RAISE EXCEPTION 'No organisation set.'; END IF;
  IF p_before > now() - interval '365 days' THEN RAISE EXCEPTION 'Audit entries are kept at least one year.'; END IF;
  PERFORM set_config('rf.audit_purge', 'on', true);
  DELETE FROM audit_log WHERE org_id = rf.current_org() AND at < p_before; GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('rf.audit_purge', 'off', true);
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION rf.purge_audit(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rf.purge_audit(timestamptz) TO robotik_jobs;

-- generic audit trigger: field NAMES only, so the log itself holds no personal values
CREATE OR REPLACE FUNCTION rf.audit_row() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = rf, public AS $$
DECLARE o jsonb; n jsonb; f text[]; rid text; oid uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN n := to_jsonb(NEW); rid := n->>'id'; oid := (n->>'org_id')::uuid;
  ELSIF TG_OP = 'DELETE' THEN o := to_jsonb(OLD); rid := o->>'id'; oid := (o->>'org_id')::uuid;
  ELSE o := to_jsonb(OLD); n := to_jsonb(NEW); rid := n->>'id'; oid := (n->>'org_id')::uuid;
    SELECT array_agg(k ORDER BY k) INTO f FROM jsonb_object_keys(n) k WHERE k NOT IN ('updated_at') AND (o->k) IS DISTINCT FROM (n->k);
    IF f IS NULL THEN RETURN NEW; END IF;
  END IF;
  INSERT INTO audit_log (org_id, actor_user_id, actor, action, entity, entity_id, fields)
  VALUES (oid, rf.current_actor(), COALESCE(NULLIF(current_setting('app.actor', true), ''), 'user'), TG_OP, TG_TABLE_NAME, rid, f);
  RETURN COALESCE(NEW, OLD);
END $$;

CREATE OR REPLACE FUNCTION rf.touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['app_users','licences','drivers','vehicles','daily_checks','fuel_entries','trips','service_records',
    'other_costs','maintenance_plans','budgets','mechanics','parts','work_orders','labour_entries','part_movements',
    'work_order_outside','robotik_job_requests','customers','job_cards','invoices','payments','report_schedules',
    'erp_settings','ai_proposals','consents','retention_policies','data_requests'] LOOP
    EXECUTE format('CREATE TRIGGER audit AFTER INSERT OR UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION rf.audit_row()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['app_users','drivers','vehicles','daily_checks','fuel_entries','trips','service_records',
    'other_costs','maintenance_plans','budgets','mechanics','parts','work_orders','labour_entries','part_movements',
    'work_order_outside','tracking_daily','robotik_job_requests','customers','job_cards','invoices','payments','notifications',
    'report_schedules','erp_settings','erp_postings','ai_proposals','consents','retention_policies','data_requests'] LOOP
    EXECUTE format('CREATE TRIGGER touch BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION rf.touch_updated_at()', t);
  END LOOP;
END $$;

-- a child row must belong to the same organisation as the parent it points at (defence in depth on top of RLS)
CREATE OR REPLACE FUNCTION rf.same_org_vehicle() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.vehicle_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM vehicles v WHERE v.id = NEW.vehicle_id AND v.org_id = NEW.org_id) THEN
    RAISE EXCEPTION 'Vehicle not found in this organisation.' USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['daily_checks','fuel_entries','trips','service_records','other_costs','maintenance_plans','work_orders','tracking_daily','robotik_job_requests'] LOOP
    EXECUTE format('CREATE TRIGGER same_org_vehicle BEFORE INSERT OR UPDATE OF vehicle_id, org_id ON %I FOR EACH ROW EXECUTE FUNCTION rf.same_org_vehicle()', t);
  END LOOP;
END $$;

-- The security-definer functions below run as robotik_owner. FORCE RLS applies to the owner too, so the owner gets a
-- READ-ONLY bypass on exactly the two tables those functions need. robotik_owner is used only for migrations and is
-- never given to the API or the jobs.
CREATE POLICY owner_directory_read ON organisations FOR SELECT TO robotik_owner USING (true);
CREATE POLICY owner_login_read ON app_users FOR SELECT TO robotik_owner USING (true);

-- company login: find the user for <company code, email> BEFORE an organisation is set (the only cross-organisation read)
CREATE OR REPLACE FUNCTION rf.auth_lookup(p_code text, p_email text)
RETURNS TABLE (user_id uuid, org_id uuid, org_status text, password_hash text, role text, active boolean, locked_until timestamptz, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = rf, public AS $$
  SELECT u.id, o.id, o.status, u.password_hash, u.role, u.active, u.locked_until, u.name
  FROM organisations o JOIN app_users u ON u.org_id = o.id
  WHERE o.code = upper(trim(p_code)) AND lower(u.email) = lower(trim(p_email))
$$;
REVOKE ALL ON FUNCTION rf.auth_lookup(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rf.auth_lookup(text, text) TO robotik_app;

-- the background jobs need the list of organisations to loop over (one organisation at a time); nothing else
CREATE OR REPLACE FUNCTION rf.job_org_directory()
RETURNS TABLE (id uuid, code text, name text, product text, edition text, base_currency char(3), timezone text, modules jsonb, settings jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = rf, public AS $$
  SELECT id, code, name, product, edition, base_currency, timezone, modules, settings FROM organisations WHERE status = 'active' ORDER BY code
$$;
REVOKE ALL ON FUNCTION rf.job_org_directory() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION rf.job_org_directory() TO robotik_jobs;

-- ---------- views (security_invoker: the reader's row-level security applies) ----------
CREATE VIEW vehicle_status_v WITH (security_invoker = true) AS
SELECT v.*,
  EXISTS (SELECT 1 FROM daily_checks c WHERE c.vehicle_id = v.id AND c.safety AND NOT c.ok AND c.cleared_at IS NULL) AS grounded,
  (SELECT count(*) FROM work_orders w WHERE w.vehicle_id = v.id AND w.status IN ('open','parts','progress','done')) AS open_work_orders,
  LEAST(v.ins_exp, v.lic_exp, v.rw_exp, v.permit_exp, v.ext_exp) AS next_paper_expiry
FROM vehicles v;

CREATE VIEW cost_lines_v WITH (security_invoker = true) AS
  SELECT org_id, 'fuel_entries'::text AS src_table, id AS src_id, vehicle_id, entry_date AS cost_date, 'Fuel'::text AS category,
         coalesce(station, 'Fuel') AS description, amount, currency, round(amount * fx_to_base, 2) AS amount_base, payment_ref AS ref
  FROM fuel_entries
  UNION ALL
  SELECT org_id, 'service_records', id, vehicle_id, service_date, CASE WHEN stype = 'Tyres' THEN 'Tyres' ELSE 'Maintenance' END,
         coalesce(vendor, '') || ': ' || coalesce(description, stype), cost, currency, round(cost * fx_to_base, 2), ref
  FROM service_records
  UNION ALL
  SELECT org_id, 'other_costs', id, vehicle_id, cost_date, 'Other', category || coalesce(': ' || note, ''), amount, currency, round(amount * fx_to_base, 2), NULL
  FROM other_costs;

GRANT SELECT ON vehicle_status_v, cost_lines_v TO robotik_app, robotik_jobs;

-- a safety defect in a daily check grounds the vehicle at once (status offroad) until it is cleared
CREATE OR REPLACE FUNCTION rf.ground_on_safety_defect() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.safety AND NOT NEW.ok AND NEW.cleared_at IS NULL THEN
    UPDATE vehicles SET status = 'offroad' WHERE id = NEW.vehicle_id AND status <> 'sold';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER ground_on_safety_defect AFTER INSERT ON daily_checks FOR EACH ROW EXECUTE FUNCTION rf.ground_on_safety_defect();
