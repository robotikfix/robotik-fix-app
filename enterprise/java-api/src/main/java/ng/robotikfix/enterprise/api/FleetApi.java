package ng.robotikfix.enterprise.api;

import ng.robotikfix.enterprise.Json;
import ng.robotikfix.enterprise.api.Crud.T;
import ng.robotikfix.enterprise.http.ApiException;
import ng.robotikfix.enterprise.http.Req;
import ng.robotikfix.enterprise.http.Server;

import java.util.*;

/** Core fleet module ("core"): vehicles, drivers, daily checks, fuel, trips, service records, costs, maintenance plans, budgets, reports. */
public final class FleetApi {
  private final Ctx x;
  public FleetApi(Ctx x){ this.x = x; }

  /** SQL for the maintenance due list (also used by the Python reminders job — keep the two in step). */
  public static final String DUE_SQL = """
      WITH s AS (SELECT coalesce((settings->'reminders'->>'lead_days')::int, 14) AS lead_days, coalesce((settings->'reminders'->>'lead_km')::int, 1000) AS lead_km FROM organisations)
      SELECT p.id AS plan_id, p.item, v.id AS vehicle_id, v.plate, v.fleet_no, v.odometer_km,
             p.last_km + p.every_km AS due_km,
             (p.last_date + make_interval(months => p.every_months))::date AS due_date,
             CASE WHEN (p.every_km IS NOT NULL AND v.odometer_km >= p.last_km + p.every_km)
                    OR (p.every_months IS NOT NULL AND current_date >= (p.last_date + make_interval(months => p.every_months))::date) THEN 'overdue'
                  WHEN (p.every_km IS NOT NULL AND v.odometer_km >= p.last_km + p.every_km - s.lead_km)
                    OR (p.every_months IS NOT NULL AND current_date >= (p.last_date + make_interval(months => p.every_months))::date - s.lead_days) THEN 'due_soon'
                  ELSE 'ok' END AS state
      FROM maintenance_plans p JOIN vehicles v ON v.id = p.vehicle_id CROSS JOIN s
      WHERE p.active AND v.status <> 'sold'
      """;

  public void register(Server s){
    Crud vehicles = new Crud("vehicles", "vehicles", "core").readFrom("vehicle_status_v").order("coalesce(fleet_no, plate)")
        .col("plate", T.TEXT).col("fleet_no", T.TEXT).col("make", T.TEXT).col("model", T.TEXT).col("year", T.INT).col("vtype", T.TEXT)
        .col("status", T.TEXT).col("driver_id", T.UUID).col("odometer_km", T.NUM).col("odometer_at", T.DATE)
        .col("ins_exp", T.DATE).col("lic_exp", T.DATE).col("rw_exp", T.DATE).col("permit_exp", T.DATE).col("ext_exp", T.DATE)
        .col("service_every_km", T.INT).col("service_every_months", T.INT).col("branch", T.TEXT).col("cost_centre", T.TEXT)
        .col("tracked", T.BOOL).col("tracker_imei", T.TEXT).req("plate")
        .before((tx, p, v, old) -> {
          boolean reactivating = old != null && "sold".equals(old.get("status")) && v.get("status") != null && !"sold".equals(v.get("status"));
          if(old == null || reactivating) x.licences().checkLimit(tx, p.orgId(), "vehicles");
          if((v.containsKey("tracked") || v.containsKey("tracker_imei")) && !x.licences().activeModules(p.orgId()).contains("tracking"))
            throw new ApiException(402, "module_not_licensed", "GPS tracking is not licensed or not switched on for this organisation.", Json.obj("module", "tracking"));
        });
    vehicles.register(s, x.db());

    new Crud("drivers", "drivers", "core").order("name").read("admin", "manager", "finance", "viewer")
        .col("name", T.TEXT).col("phone", T.TEXT).col("email", T.TEXT).col("licence_no", T.TEXT).col("licence_class", T.TEXT)
        .col("licence_expiry", T.DATE).col("status", T.TEXT).col("left_on", T.DATE).col("notes", T.TEXT).col("phone_tracker_id", T.TEXT).req("name")
        .register(s, x.db());

    new Crud("checks", "daily_checks", "core").order("checked_at DESC").write("admin", "manager", "driver")
        .col("vehicle_id", T.UUID).col("driver_id", T.UUID).col("check_date", T.DATE).col("km", T.NUM).col("items", T.JSON)
        .col("defects", T.TEXT).col("ok", T.BOOL).col("safety", T.BOOL).req("vehicle_id")
        .before(Ctx.all(Ctx.ownDriver(), (tx, p, v, old) -> {
          if(old != null && (v.containsKey("safety") || v.containsKey("ok")) && old.get("cleared_at") == null && Boolean.TRUE.equals(old.get("safety")))
            throw ApiException.bad("A safety defect is cleared with POST /api/checks/{id}/clear (re-inspection) or by signing off its work order.");
          if(old == null){ Object items = v.get("items"); boolean anyBad = items instanceof Map<?, ?> m && m.values().stream().anyMatch(o -> !"OK".equalsIgnoreCase(String.valueOf(o)));
            if(v.get("ok") == null) v.put("ok", !anyBad && (v.get("defects") == null) && !"true".equals(String.valueOf(v.get("safety"))));
            if("true".equals(String.valueOf(v.get("safety")))) v.put("ok", false); }
        }))
        .register(s, x.db());
    s.post("/api/checks/{id}/clear", this::clearDefect).roles("admin", "manager").module("core");

    Crud.Hook noRobotikInGlobal = (tx, p, v, old) -> {
      Object vendor = v.get("vendor"); if(vendor == null) return;
      Map<String, Object> o = Ctx.org(tx);
      if(String.valueOf(vendor).toLowerCase(Locale.ROOT).contains("robotik fix") && !"nigeria".equals(o.get("edition")))
        throw ApiException.bad("The Global edition has no Robotik Fix workshop link. Enter the workshop's own name.");
    };
    new Crud("fuel", "fuel_entries", "core").order("entry_date DESC, created_at DESC").write("admin", "manager", "finance", "driver")
        .col("vehicle_id", T.UUID).col("driver_id", T.UUID).col("entry_date", T.DATE).col("litres", T.NUM).col("amount", T.NUM)
        .col("currency", T.CUR).col("fx_to_base", T.NUM).col("km", T.NUM).col("station", T.TEXT).col("payment_ref", T.TEXT)
        .req("vehicle_id", "entry_date", "litres", "amount").before(Ctx.all(Ctx.ownDriver(), Ctx.currency())).register(s, x.db());
    new Crud("trips", "trips", "core").order("trip_date DESC").write("admin", "manager", "driver")
        .col("vehicle_id", T.UUID).col("driver_id", T.UUID).col("trip_date", T.DATE).col("from_place", T.TEXT).col("to_place", T.TEXT)
        .col("start_km", T.NUM).col("end_km", T.NUM).col("purpose", T.TEXT).col("income", T.NUM).col("currency", T.CUR).col("fx_to_base", T.NUM)
        .req("vehicle_id", "trip_date").before(Ctx.all(Ctx.ownDriver(), Ctx.currency())).register(s, x.db());
    new Crud("service-records", "service_records", "core").order("service_date DESC").write("admin", "manager", "finance")
        .col("vehicle_id", T.UUID).col("service_date", T.DATE).col("km", T.NUM).col("stype", T.TEXT).col("vendor", T.TEXT).col("description", T.TEXT)
        .col("cost", T.NUM).col("currency", T.CUR).col("fx_to_base", T.NUM).col("downtime_days", T.NUM).col("ref", T.TEXT)
        .req("vehicle_id", "service_date").before(Ctx.all(noRobotikInGlobal, Ctx.currency())).register(s, x.db());
    new Crud("costs", "other_costs", "core").order("cost_date DESC").write("admin", "manager", "finance")
        .col("vehicle_id", T.UUID).col("cost_date", T.DATE).col("category", T.TEXT).col("amount", T.NUM).col("currency", T.CUR).col("fx_to_base", T.NUM).col("note", T.TEXT)
        .req("cost_date", "category", "amount").before(Ctx.currency()).register(s, x.db());
    new Crud("maintenance-plans", "maintenance_plans", "core").order("item")
        .col("vehicle_id", T.UUID).col("item", T.TEXT).col("every_km", T.INT).col("every_months", T.INT).col("last_km", T.NUM).col("last_date", T.DATE).col("active", T.BOOL)
        .req("vehicle_id", "item").register(s, x.db());
    new Crud("budgets", "budgets", "core").order("year DESC, month NULLS FIRST, category").write("admin", "finance").read("admin", "manager", "finance", "viewer")
        .col("year", T.INT).col("month", T.INT).col("category", T.TEXT).col("cost_centre", T.TEXT).col("amount", T.NUM).req("year", "category", "amount").register(s, x.db());

    s.get("/api/maintenance/due", r -> x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx ->
        tx.list("SELECT * FROM (" + DUE_SQL + ") d WHERE state <> 'ok' OR ?::boolean ORDER BY state DESC, due_date NULLS LAST", "all".equals(r.query.get("show")))))
        .roles("admin", "manager", "finance", "viewer", "mechanic").module("core");
    s.get("/api/reports/costs", this::costReport).roles("admin", "manager", "finance", "viewer").module("core");
    s.get("/api/alerts", this::alerts).roles("admin", "manager", "viewer").module("core");

    // Nigeria edition only: send a job to Robotik Fix (the data shared is the minimum the workshop needs)
    s.post("/api/robotik/jobs", this::sendToRobotik).roles("admin", "manager").module("core");
    s.get("/api/robotik/jobs", r -> x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> tx.list("SELECT * FROM robotik_job_requests ORDER BY created_at DESC LIMIT 200")))
        .roles("admin", "manager", "viewer").module("core");
  }

  Object clearDefect(Req r){
    UUID id = r.id(); if(!r.bool("reinspection_passed")) throw ApiException.bad("A safety defect is cleared only after a passed re-inspection by an authorised person: send reinspection_passed = true and a note.");
    String note = r.need("note");
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      Map<String, Object> c = tx.one("SELECT id, vehicle_id, ok, cleared_at FROM daily_checks WHERE id = ?::uuid FOR UPDATE", id);
      if(c == null) throw ApiException.notFound();
      if(Boolean.TRUE.equals(c.get("ok")) || c.get("cleared_at") != null) throw ApiException.bad("This check has no open defect.");
      tx.exec("UPDATE daily_checks SET cleared_at = now(), cleared_by = ?::uuid, cleared_note = ? WHERE id = ?::uuid", r.user.userId(), note, id);
      tx.exec("UPDATE vehicles SET status = 'active' WHERE id = ?::uuid AND status = 'offroad' AND NOT EXISTS (SELECT 1 FROM daily_checks WHERE vehicle_id = vehicles.id AND safety AND NOT ok AND cleared_at IS NULL)", c.get("vehicle_id"));
      return tx.one("SELECT * FROM vehicle_status_v WHERE id = ?::uuid", c.get("vehicle_id"));
    });
  }

  Object costReport(Req r){
    String from = Optional.ofNullable(r.query.get("from")).orElse(java.time.LocalDate.now(x.clock()).withDayOfMonth(1).toString());
    String to = Optional.ofNullable(r.query.get("to")).orElse(java.time.LocalDate.now(x.clock()).toString());
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> Json.obj("from", from, "to", to, "currency", Ctx.org(tx).get("base_currency"),
        "by_category", tx.list("SELECT category, sum(amount_base) AS amount FROM cost_lines_v WHERE cost_date BETWEEN ?::date AND ?::date GROUP BY category ORDER BY 2 DESC", from, to),
        "by_vehicle", tx.list("""
            SELECT v.id AS vehicle_id, v.plate, v.fleet_no, sum(c.amount_base) AS amount,
                   (SELECT sum(t.km) FROM tracking_daily t WHERE t.vehicle_id = v.id AND t.day BETWEEN ?::date AND ?::date) AS gps_km
            FROM cost_lines_v c JOIN vehicles v ON v.id = c.vehicle_id WHERE c.cost_date BETWEEN ?::date AND ?::date GROUP BY v.id ORDER BY 4 DESC""", from, to, from, to),
        "budget", tx.list("""
            SELECT b.category, sum(b.amount) AS budget,
                   (SELECT coalesce(sum(amount_base), 0) FROM cost_lines_v c WHERE c.category = b.category AND c.cost_date BETWEEN ?::date AND ?::date) AS spent
            FROM budgets b WHERE make_date(b.year, coalesce(b.month, 1), 1) <= ?::date AND make_date(b.year, coalesce(b.month, 12), 1) >= date_trunc('month', ?::date)
            GROUP BY b.category ORDER BY b.category""", from, to, to, from)));
  }

  Object alerts(Req r){
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> Json.obj(
        "grounded", tx.list("SELECT v.id, v.plate, c.defects, c.checked_at FROM daily_checks c JOIN vehicles v ON v.id = c.vehicle_id WHERE c.safety AND NOT c.ok AND c.cleared_at IS NULL ORDER BY c.checked_at"),
        "papers_due", tx.list("SELECT id, plate, next_paper_expiry FROM vehicle_status_v WHERE status <> 'sold' AND next_paper_expiry <= current_date + 30 ORDER BY next_paper_expiry"),
        "licences_due", tx.list("SELECT id, name, licence_expiry FROM drivers WHERE status = 'active' AND licence_expiry <= current_date + 30 ORDER BY licence_expiry"),
        "maintenance", tx.list("SELECT * FROM (" + DUE_SQL + ") d WHERE state <> 'ok' ORDER BY state DESC")));
  }

  Object sendToRobotik(Req r){
    UUID vid = Req.uuid(r.need("vehicle_id")); String complaint = r.need("complaint");
    return new Server.Status(201, x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      Map<String, Object> o = Ctx.org(tx);
      if(!"fleet".equals(o.get("product")) || !"nigeria".equals(o.get("edition"))) throw new ApiException(404, "not_in_edition", "Sending jobs to Robotik Fix is part of Fleet Manager Nigeria only.");
      if(!Boolean.TRUE.equals(o.get("robotik_link"))) throw ApiException.forbidden("The Robotik Fix link is switched off for this organisation.");
      Map<String, Object> v = tx.one("SELECT id, plate, make, model, year, odometer_km FROM vehicles WHERE id = ?::uuid", vid);
      if(v == null) throw ApiException.notFound();
      // data minimisation: vehicle identity, km, the fault and a contact — no driver records, costs or other vehicles
      Map<String, Object> shared = Json.obj("fleet", o.get("name"), "plate", v.get("plate"), "vehicle", String.join(" ", Objects.toString(v.get("make"), ""), Objects.toString(v.get("model"), ""), Objects.toString(v.get("year"), "")).trim(),
          "km", v.get("odometer_km"), "complaint", complaint, "contact_name", r.user.name(), "contact_phone", r.str("contact_phone"));
      return tx.one("INSERT INTO robotik_job_requests (org_id, vehicle_id, work_order_id, shared) VALUES (?::uuid, ?::uuid, ?::uuid, ?::jsonb) RETURNING *",
          r.user.orgId(), vid, r.str("work_order_id"), shared);
    }));
  }
}
