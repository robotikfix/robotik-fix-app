-- Robotik Enterprise — DEMO seed (two organisations, for trying the system and for tests). NOT for production data.
-- Run as robotik_owner AFTER the migrations:   psql "$OWNER_URL" -f seed_demo.sql
-- Demo sign-in (change or delete these users before going live):
--   company ACME   (Fleet Manager Nigeria, Robotik Fix link on)  admin@acme.test   / Demo-Password-1
--   company GLOBEX (Fleet Manager Global, USD, no Robotik link)   admin@globex.test / Demo-Password-1
-- Password hashes below are PBKDF2-SHA256 of Demo-Password-1 (same format the API writes).
-- No licence is seeded: install one issued by Robotik Fix (MANUAL.md section 6) to unlock the enterprise modules.
SET search_path = rf, public;

BEGIN;
SELECT set_config('app.actor', 'migration', true);
-- ---- ACME (Nigeria) ----
SELECT set_config('app.org_id', '11111111-1111-1111-1111-111111111111', true);
INSERT INTO organisations (id, code, name, product, edition, base_currency, country, robotik_link, modules, settings)
VALUES ('11111111-1111-1111-1111-111111111111', 'ACME', 'Acme Haulage Ltd (demo)', 'fleet', 'nigeria', 'NGN', 'NG', true,
        '{"in_house_workshop":true,"tracking":false,"ai":false}',
        '{"inhouse":{"rate":3500,"overhead":15,"bays":["Bay 1","Bay 2"]},"reminders":{"lead_days":14,"lead_km":1000}}')
ON CONFLICT (id) DO NOTHING;
INSERT INTO app_users (id, org_id, email, name, role, password_hash) VALUES
 ('11111111-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'admin@acme.test', 'Ada Admin', 'admin', 'pbkdf2_sha256$310000$cm9ib3Rpay1kZW1vLXNhbA==$U8j3ee3m8fJ5BW5NVO4xAhri+2tCOAOmu5RPcNclryM='),
 ('11111111-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'manager@acme.test', 'Musa Manager', 'manager', 'pbkdf2_sha256$310000$cm9ib3Rpay1kZW1vLXNhbA==$U8j3ee3m8fJ5BW5NVO4xAhri+2tCOAOmu5RPcNclryM=')
ON CONFLICT DO NOTHING;
INSERT INTO drivers (id, org_id, name, phone, licence_no, licence_class, licence_expiry) VALUES
 ('11111111-0000-0000-0001-000000000001', '11111111-1111-1111-1111-111111111111', 'Tunde Bakare', '+2348030000001', 'LAG-12345', 'E', current_date + 200)
ON CONFLICT DO NOTHING;
INSERT INTO vehicles (id, org_id, plate, fleet_no, make, model, year, vtype, driver_id, odometer_km, odometer_at, ins_exp, service_every_km, service_every_months) VALUES
 ('11111111-0000-0000-0002-000000000001', '11111111-1111-1111-1111-111111111111', 'KJA 123 XY', 'T-01', 'MAN', 'TGS 33.400', 2019, 'Truck', '11111111-0000-0000-0001-000000000001', 184500, current_date, current_date + 10, 10000, 6),
 ('11111111-0000-0000-0002-000000000002', '11111111-1111-1111-1111-111111111111', 'LND 456 AB', 'P-02', 'Toyota', 'Hilux', 2021, 'Pickup', NULL, 61200, current_date, current_date + 120, 5000, 3)
ON CONFLICT DO NOTHING;
INSERT INTO maintenance_plans (org_id, vehicle_id, item, every_km, every_months, last_km, last_date) VALUES
 ('11111111-1111-1111-1111-111111111111', '11111111-0000-0000-0002-000000000001', 'Routine service', 10000, 6, 175000, current_date - 170),
 ('11111111-1111-1111-1111-111111111111', '11111111-0000-0000-0002-000000000002', 'Routine service', 5000, 3, 59000, current_date - 40);
INSERT INTO mechanics (org_id, name, skill, hourly_rate) VALUES ('11111111-1111-1111-1111-111111111111', 'Emeka Obi', 'Heavy duty', 4000);
INSERT INTO parts (org_id, part_no, name, qty_on_hand, avg_unit_cost, reorder_level) VALUES
 ('11111111-1111-1111-1111-111111111111', 'BP-MAN-01', 'Brake pads (axle set)', 6, 45000, 2);
COMMIT;

BEGIN;
SELECT set_config('app.actor', 'migration', true);
-- ---- GLOBEX (Global) ----
SELECT set_config('app.org_id', '22222222-2222-2222-2222-222222222222', true);
INSERT INTO organisations (id, code, name, product, edition, base_currency, country, timezone, robotik_link, modules)
VALUES ('22222222-2222-2222-2222-222222222222', 'GLOBEX', 'Globex Logistics (demo)', 'fleet', 'global', 'USD', 'KE', 'Africa/Nairobi', false,
        '{"in_house_workshop":false,"tracking":false}')
ON CONFLICT (id) DO NOTHING;
INSERT INTO app_users (id, org_id, email, name, role, password_hash) VALUES
 ('22222222-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'admin@globex.test', 'Grace Admin', 'admin', 'pbkdf2_sha256$310000$cm9ib3Rpay1kZW1vLXNhbA==$U8j3ee3m8fJ5BW5NVO4xAhri+2tCOAOmu5RPcNclryM=')
ON CONFLICT DO NOTHING;
INSERT INTO vehicles (id, org_id, plate, fleet_no, make, model, vtype, odometer_km) VALUES
 ('22222222-0000-0000-0002-000000000001', '22222222-2222-2222-2222-222222222222', 'KDA 001A', 'G-1', 'Isuzu', 'FRR', 'Truck', 90210)
ON CONFLICT DO NOTHING;
COMMIT;
