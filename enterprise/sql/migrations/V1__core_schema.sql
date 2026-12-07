-- Robotik Enterprise — V1 core schema
-- Runs as robotik_owner (Flyway). Every business table carries org_id and is fenced by row-level security (V2).
-- Money: numeric(14,2) + ISO currency; fx_to_base converts to the organisation's base currency (Global edition).
-- legacy_id: the record id from the present apps (JSON backup / Supabase), so a migration can be re-run safely.

CREATE SCHEMA IF NOT EXISTS rf;
SET search_path = rf, public;

-- ---------- organisations, users ----------
CREATE TABLE organisations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code            text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9][A-Z0-9-]{1,31}$'),   -- company login code, e.g. ACME
  name            text NOT NULL,
  product         text NOT NULL DEFAULT 'fleet' CHECK (product IN ('fleet','workshop')),
  edition         text NOT NULL DEFAULT 'nigeria' CHECK (edition IN ('nigeria','global')),
  -- fleet/nigeria = Fleet Manager Nigeria (Robotik Fix send-a-job link), fleet/global = Fleet Manager Global (no link, multi-currency)
  -- workshop/nigeria = Robotik Fix workshop app, workshop/global = Robotik Garage Manager
  base_currency   char(3) NOT NULL DEFAULT 'NGN',
  country         char(2) NOT NULL DEFAULT 'NG',
  timezone        text NOT NULL DEFAULT 'Africa/Lagos',
  robotik_link    boolean NOT NULL DEFAULT false,      -- Nigeria fleet edition only: may send jobs to Robotik Fix
  modules         jsonb NOT NULL DEFAULT '{}'::jsonb,  -- per-organisation switches: {"in_house_workshop":true,"tracking":false,"ai":false}
  settings        jsonb NOT NULL DEFAULT '{}'::jsonb,  -- in-house rate/overhead/bays, tracking level, reminder lead days ...
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT global_has_no_robotik_link CHECK (NOT (edition = 'global' AND robotik_link))
);

CREATE TABLE app_users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  email           text NOT NULL,
  name            text NOT NULL,
  phone           text,
  role            text NOT NULL CHECK (role IN ('admin','manager','finance','mechanic','driver','viewer')),
  password_hash   text NOT NULL,
  active          boolean NOT NULL DEFAULT true,
  failed_logins   int NOT NULL DEFAULT 0,
  locked_until    timestamptz,
  last_login_at   timestamptz,
  driver_id       uuid,     -- a driver who signs in
  mechanic_id     uuid,     -- a mechanic who signs in
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX app_users_org_email ON app_users (org_id, lower(email));

-- ---------- licences ----------
CREATE TABLE licences (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  licence_id      text NOT NULL,          -- "lid" inside the signed licence
  token           text NOT NULL,          -- the signed licence exactly as issued (RFL1.<payload>.<signature>)
  payload         jsonb NOT NULL,
  issued_at       timestamptz NOT NULL,
  expires_at      timestamptz NOT NULL,
  installed_at    timestamptz NOT NULL DEFAULT now(),
  installed_by    uuid,
  active          boolean NOT NULL DEFAULT true,
  UNIQUE (org_id, licence_id)
);
CREATE TABLE licence_state (           -- one row per organisation: clock and check-in facts used for the grace period
  org_id            uuid PRIMARY KEY REFERENCES organisations(id) ON DELETE CASCADE,
  last_seen_at      timestamptz NOT NULL DEFAULT now(),  -- highest server time seen (clock roll-back guard)
  last_checkin_at   timestamptz,                         -- last successful check-in with the Robotik licence server
  revoked           boolean NOT NULL DEFAULT false,
  revoked_reason    text
);
CREATE TABLE licence_revocations (     -- from a signed revocation list (no org data; not tenant-scoped)
  licence_id      text PRIMARY KEY,
  revoked_at      timestamptz NOT NULL DEFAULT now(),
  reason          text
);

-- ---------- fleet core ----------
CREATE TABLE drivers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  name            text NOT NULL,
  phone           text,
  email           text,
  licence_no      text,
  licence_class   text,
  licence_expiry  date,
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','left')),
  phone_tracker_id text,           -- Traccar Client device id (tracking module)
  left_on         date,
  anonymised_at   timestamptz,     -- NDPA erasure: personal fields blanked, history kept
  notes           text,
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE vehicles (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  plate           text NOT NULL,
  fleet_no        text,
  make            text,
  model           text,
  year            int,
  vtype           text,
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active','workshop','offroad','sold')),
  driver_id       uuid REFERENCES drivers(id) ON DELETE SET NULL,
  odometer_km     numeric(12,1),
  odometer_at     date,
  ins_exp date, lic_exp date, rw_exp date, permit_exp date, ext_exp date,   -- papers (insurance, licence, roadworthiness, permit, extinguisher)
  service_every_km     int,
  service_every_months int,
  branch          text,
  cost_centre     text,
  tracked         boolean NOT NULL DEFAULT false,
  tracker_imei    text,
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX vehicles_org_plate ON vehicles (org_id, upper(regexp_replace(plate, '[^A-Za-z0-9]', '', 'g')));

CREATE TABLE daily_checks (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  vehicle_id      uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  driver_id       uuid REFERENCES drivers(id) ON DELETE SET NULL,
  check_date      date NOT NULL DEFAULT current_date,
  checked_at      timestamptz NOT NULL DEFAULT now(),
  km              numeric(12,1),
  items           jsonb NOT NULL DEFAULT '{}'::jsonb,   -- {"Brakes":"OK","Tyres & wheel nuts":"Not OK"}
  defects         text,
  ok              boolean NOT NULL DEFAULT true,
  safety          boolean NOT NULL DEFAULT false,       -- a safety defect GROUNDS the vehicle until cleared
  cleared_at      timestamptz,
  cleared_by      uuid,
  cleared_note    text,
  work_order_id   uuid,
  by_user         uuid,
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE fuel_entries (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  vehicle_id      uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  driver_id       uuid REFERENCES drivers(id) ON DELETE SET NULL,
  entry_date      date NOT NULL,
  litres          numeric(10,2) NOT NULL CHECK (litres >= 0),
  amount          numeric(14,2) NOT NULL CHECK (amount >= 0),
  currency        char(3) NOT NULL,
  fx_to_base      numeric(18,8) NOT NULL DEFAULT 1,
  km              numeric(12,1),
  station         text,
  payment_ref     text,             -- fuel card / receipt / transfer reference (reconciliation)
  reconciled_payment_id uuid,
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE trips (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  vehicle_id      uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  driver_id       uuid REFERENCES drivers(id) ON DELETE SET NULL,
  trip_date       date NOT NULL,
  from_place      text, to_place text,
  start_km        numeric(12,1), end_km numeric(12,1),
  purpose         text,
  income          numeric(14,2) NOT NULL DEFAULT 0,
  currency        char(3) NOT NULL,
  fx_to_base      numeric(18,8) NOT NULL DEFAULT 1,
  source          text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','traccar')),
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE service_records (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  vehicle_id      uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  service_date    date NOT NULL,
  km              numeric(12,1),
  stype           text NOT NULL DEFAULT 'Repair',
  vendor          text,              -- 'In-house', 'Robotik Fix' (Nigeria edition only), or another garage
  description     text,
  cost            numeric(14,2) NOT NULL DEFAULT 0,
  currency        char(3) NOT NULL,
  fx_to_base      numeric(18,8) NOT NULL DEFAULT 1,
  downtime_days   numeric(6,1),
  ref             text,
  work_order_id   uuid,
  cost_parts      numeric(14,2), cost_labour numeric(14,2), cost_overhead numeric(14,2), cost_outside numeric(14,2),
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE other_costs (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  vehicle_id      uuid REFERENCES vehicles(id) ON DELETE CASCADE,
  cost_date       date NOT NULL,
  category        text NOT NULL,
  amount          numeric(14,2) NOT NULL,
  currency        char(3) NOT NULL,
  fx_to_base      numeric(18,8) NOT NULL DEFAULT 1,
  note            text,
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE maintenance_plans (       -- what is due on a vehicle, by km and/or months (reminders job reads this)
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  vehicle_id      uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  item            text NOT NULL,         -- 'Routine service', 'Brake pads', 'Gearbox oil' ...
  every_km        int,
  every_months    int,
  last_km         numeric(12,1),
  last_date       date,
  active          boolean NOT NULL DEFAULT true,
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (every_km IS NOT NULL OR every_months IS NOT NULL)
);

CREATE TABLE budgets (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  year            int NOT NULL,
  month           int CHECK (month BETWEEN 1 AND 12),     -- null = whole year
  category        text NOT NULL,                          -- Fuel, Maintenance, Tyres, Other
  cost_centre     text,
  amount          numeric(14,2) NOT NULL,                 -- in base currency
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ---------- in-house workshop (optional module "in_house_workshop") ----------
CREATE TABLE mechanics (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  name            text NOT NULL,
  phone           text,
  skill           text,
  hourly_rate     numeric(12,2),        -- null = organisation default rate
  active          boolean NOT NULL DEFAULT true,
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE parts (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  part_no         text,
  name            text NOT NULL,
  unit            text NOT NULL DEFAULT 'pcs',
  qty_on_hand     numeric(12,2) NOT NULL DEFAULT 0,
  avg_unit_cost   numeric(14,2) NOT NULL DEFAULT 0,     -- weighted average, base currency
  reorder_level   numeric(12,2) NOT NULL DEFAULT 0,
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE work_orders (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  wo_no           text NOT NULL,
  vehicle_id      uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  source          text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','check','reminder','incident','request')),
  check_id        uuid REFERENCES daily_checks(id) ON DELETE SET NULL,     -- the failed check it repairs (grounding)
  plan_id         uuid REFERENCES maintenance_plans(id) ON DELETE SET NULL,
  wtype           text NOT NULL DEFAULT 'Repair',
  complaint       text,
  diagnosis       text,
  tasks           jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{"text":"Replace pads","done":true}]
  bay             text,
  planned_date    date,
  mechanic_ids    uuid[] NOT NULL DEFAULT '{}',
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open','parts','progress','done','closed','cancelled')),
  offroad_from    timestamptz,          -- downtime starts
  back_in_service_at timestamptz,       -- downtime ends (sign-off)
  approved_amount numeric(14,2),
  km              numeric(12,1),
  work_done       text,
  opened_at       timestamptz NOT NULL DEFAULT now(),
  done_at         timestamptz,
  signed_off_at   timestamptz,
  signed_off_by   uuid,
  reinspection    jsonb,                -- {"passed":true,"by":"...","at":"..."} for jobs opened from a defect
  service_record_id uuid,
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, wo_no)
);

CREATE TABLE labour_entries (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  work_order_id   uuid NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  mechanic_id     uuid NOT NULL REFERENCES mechanics(id),
  started_at      timestamptz,
  ended_at        timestamptz,
  hours           numeric(6,2),          -- typed hours (instead of clock)
  note            text,
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (hours IS NOT NULL OR started_at IS NOT NULL)
);

CREATE TABLE part_movements (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  part_id         uuid NOT NULL REFERENCES parts(id),
  work_order_id   uuid REFERENCES work_orders(id) ON DELETE SET NULL,
  qty             numeric(12,2) NOT NULL,           -- + stock in, - issued to a job
  unit_cost       numeric(14,2) NOT NULL,
  moved_at        timestamptz NOT NULL DEFAULT now(),
  note            text,
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE work_order_outside (       -- outside work added to a job (another garage; Robotik Fix in Nigeria edition)
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  work_order_id   uuid NOT NULL REFERENCES work_orders(id) ON DELETE CASCADE,
  vendor          text NOT NULL,
  description     text,
  cost            numeric(14,2) NOT NULL,
  ref             text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ---------- tracking (optional module "tracking"): one summary row per vehicle per day, like kind ftrack ----------
CREATE TABLE tracking_daily (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  vehicle_id      uuid NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  day             date NOT NULL,
  km              numeric(10,1) NOT NULL DEFAULT 0,
  odometer_km     numeric(12,1),
  max_speed       numeric(6,1),
  speeding_count  int NOT NULL DEFAULT 0,
  last_seen_at    timestamptz,
  last_lat        numeric(9,6), last_lon numeric(9,6),   -- Full level only; cleared by retention
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, vehicle_id, day)
);

-- ---------- Robotik Fix link (Nigeria edition): exactly what was shared, nothing more ----------
CREATE TABLE robotik_job_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  vehicle_id      uuid REFERENCES vehicles(id) ON DELETE SET NULL,
  work_order_id   uuid REFERENCES work_orders(id) ON DELETE SET NULL,
  shared          jsonb NOT NULL,       -- the minimal payload sent: plate, make/model, km, complaint, contact name/phone
  status          text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed')),
  sent_at         timestamptz,
  robotik_ref     text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ---------- workshop editions (Robotik Fix workshop app / Robotik Garage Manager) ----------
CREATE TABLE customers (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  name            text NOT NULL,
  company         text,
  phone           text,
  email           text,
  address         text,
  anonymised_at   timestamptz,
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE job_cards (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  doc_no          text NOT NULL,
  customer_id     uuid REFERENCES customers(id) ON DELETE SET NULL,
  vehicle_reg     text,
  vehicle_make_model text,
  complaint       text,
  stage           text NOT NULL DEFAULT 'Received',
  promised_date   date,
  delivered_at    timestamptz,
  total           numeric(14,2) NOT NULL DEFAULT 0,
  currency        char(3) NOT NULL,
  data            jsonb NOT NULL DEFAULT '{}'::jsonb,   -- remaining fields from the present app's JOB CARD document
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, doc_no)
);
CREATE TABLE invoices (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  doc_no          text NOT NULL,
  customer_id     uuid REFERENCES customers(id) ON DELETE SET NULL,
  job_card_id     uuid REFERENCES job_cards(id) ON DELETE SET NULL,
  issue_date      date NOT NULL,
  due_date        date,
  subtotal        numeric(14,2) NOT NULL DEFAULT 0,
  vat             numeric(14,2) NOT NULL DEFAULT 0,
  total           numeric(14,2) NOT NULL DEFAULT 0,
  paid            numeric(14,2) NOT NULL DEFAULT 0,
  currency        char(3) NOT NULL,
  fx_to_base      numeric(18,8) NOT NULL DEFAULT 1,
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('draft','open','paid','cancelled')),
  data            jsonb NOT NULL DEFAULT '{}'::jsonb,
  legacy_id       text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, doc_no)
);

-- ---------- money in: payments to reconcile (bank / fuel-card / Paystack statement lines) ----------
CREATE TABLE payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  source          text NOT NULL,          -- 'bank-csv', 'fuel-card', 'paystack', 'manual'
  direction       text NOT NULL DEFAULT 'out' CHECK (direction IN ('in','out')),
  reference       text,
  amount          numeric(14,2) NOT NULL,
  currency        char(3) NOT NULL,
  paid_on         date NOT NULL,
  counterparty    text,
  matched_table   text,                   -- fuel_entries / service_records / other_costs / invoices
  matched_id      uuid,
  match_rule      text,
  status          text NOT NULL DEFAULT 'unmatched' CHECK (status IN ('unmatched','matched','ignored')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ---------- outbox (email via Resend, WhatsApp Cloud API) written by jobs and API, sent by the Python sender ----------
CREATE TABLE notifications (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  channel         text NOT NULL CHECK (channel IN ('email','whatsapp')),
  recipient       text NOT NULL,
  subject         text,
  body            text NOT NULL,
  template        text,                  -- WhatsApp approved template name, when used
  dedupe_key      text NOT NULL,         -- the same reminder is never queued twice
  status          text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','failed','skipped')),
  attempts        int NOT NULL DEFAULT 0,
  last_error      text,
  provider_id     text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  sent_at         timestamptz,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, dedupe_key)
);

CREATE TABLE report_schedules (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  report          text NOT NULL CHECK (report IN ('fleet_costs','maintenance_due','fuel','workshop')),
  frequency       text NOT NULL CHECK (frequency IN ('daily','weekly','monthly')),
  recipients      text[] NOT NULL,
  last_run_at     timestamptz,
  active          boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ---------- ERPNext connector (module "erp_connector") ----------
CREATE TABLE erp_settings (
  org_id          uuid PRIMARY KEY REFERENCES organisations(id) ON DELETE CASCADE,
  url             text NOT NULL CHECK (url ~ '^https://'),
  api_key         text NOT NULL,
  api_secret_ref  text NOT NULL,         -- NAME of an environment variable / secret holding the secret, never the secret
  company         text NOT NULL,
  cost_center     text,
  payable_account text,
  account_map     jsonb NOT NULL DEFAULT '{}'::jsonb,   -- {"Fuel":"Fuel Expenses - ACME", ...}
  start_date      date NOT NULL DEFAULT current_date,
  auto            boolean NOT NULL DEFAULT true,
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE erp_postings (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  src             text NOT NULL,         -- e.g. 'fuel_entries:<uuid>'
  hash            text NOT NULL,         -- content hash; changed source => re-post
  erp_name        text,
  status          text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','posted','failed','cancelled')),
  error           text,
  posted_at       timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, src)
);

-- ---------- AI engine extension point (module "ai"); see docs/ai-agent-design.html ----------
CREATE TABLE ai_proposals (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  skill           text NOT NULL,
  summary         text NOT NULL,
  change          jsonb NOT NULL,         -- the exact change it would make, as data
  evidence        jsonb NOT NULL DEFAULT '[]'::jsonb,
  model           text,
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','expired')),
  decided_by      uuid,
  decided_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- ---------- NDPA 2023 ----------
CREATE TABLE consents (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  subject_type    text NOT NULL CHECK (subject_type IN ('driver','user','customer','mechanic')),
  subject_id      uuid NOT NULL,
  purpose         text NOT NULL,          -- 'tracking', 'whatsapp_alerts', 'email_alerts', 'share_with_robotik_fix'
  lawful_basis    text NOT NULL DEFAULT 'consent' CHECK (lawful_basis IN ('consent','contract','legal_obligation','legitimate_interest','vital_interest','public_task')),
  granted         boolean NOT NULL,
  notice_version  text,
  recorded_by     uuid,
  recorded_at     timestamptz NOT NULL DEFAULT now(),
  withdrawn_at    timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE retention_policies (
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  data_class      text NOT NULL CHECK (data_class IN ('tracking_positions','tracking_daily','audit_log','notifications','daily_checks','fuel_entries','left_drivers')),
  keep_days       int NOT NULL CHECK (keep_days > 0),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, data_class)
);
CREATE TABLE data_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id          uuid NOT NULL REFERENCES organisations(id) ON DELETE CASCADE,
  subject_type    text NOT NULL CHECK (subject_type IN ('driver','user','customer','mechanic')),
  subject_id      uuid NOT NULL,
  kind            text NOT NULL CHECK (kind IN ('export','erasure','rectification')),
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','refused')),
  requested_at    timestamptz NOT NULL DEFAULT now(),
  due_at          timestamptz NOT NULL DEFAULT now() + interval '30 days',
  completed_at    timestamptz,
  result          jsonb,
  handled_by      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

-- append-only audit log: who did what to which record (changed field NAMES only — no personal values)
CREATE TABLE audit_log (
  id              bigserial PRIMARY KEY,
  org_id          uuid NOT NULL,
  at              timestamptz NOT NULL DEFAULT now(),
  actor_user_id   uuid,
  actor           text NOT NULL DEFAULT 'user',   -- user / job / migration / system
  action          text NOT NULL,                  -- INSERT / UPDATE / DELETE / LOGIN / LICENCE_INSTALL / EXPORT ...
  entity          text NOT NULL,
  entity_id       text,
  fields          text[],
  detail          jsonb
);
CREATE INDEX audit_log_org_at ON audit_log (org_id, at DESC);

-- legacy-id uniqueness (re-runnable migration)
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['app_users','drivers','vehicles','daily_checks','fuel_entries','trips','service_records','other_costs',
    'maintenance_plans','mechanics','parts','work_orders','labour_entries','part_movements','customers','job_cards','invoices'] LOOP
    EXECUTE format('CREATE UNIQUE INDEX %I ON %I (org_id, legacy_id) WHERE legacy_id IS NOT NULL', t || '_legacy', t);
    EXECUTE format('CREATE INDEX %I ON %I (org_id)', t || '_org', t);
  END LOOP;
END $$;
CREATE INDEX fuel_vehicle_date ON fuel_entries (vehicle_id, entry_date);
CREATE INDEX checks_vehicle_open ON daily_checks (vehicle_id) WHERE safety AND NOT ok AND cleared_at IS NULL;
CREATE INDEX wo_vehicle_status ON work_orders (vehicle_id, status);
