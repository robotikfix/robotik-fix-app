package ng.robotikfix.enterprise.api;

import ng.robotikfix.enterprise.Json;
import ng.robotikfix.enterprise.api.Crud.T;
import ng.robotikfix.enterprise.db.Db;
import ng.robotikfix.enterprise.http.ApiException;
import ng.robotikfix.enterprise.http.Req;
import ng.robotikfix.enterprise.http.Server;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.sql.SQLException;
import java.util.*;

/**
 * Optional module "in_house_workshop" — same behaviour as Fleet Manager 10.1 (In-house Workshop work orders):
 * a job opens from a failed daily check, a maintenance reminder, an incident or by hand; status open → parts → progress →
 * done → closed (signed off). Sign-off writes ONE "In-house" service record (parts + labour + overhead + outside work) so
 * every cost report and budget includes it; a job opened from a safety defect needs a passed re-inspection, which clears
 * the grounding.
 */
public final class InHouseWorkshopApi {
  private static final String M = "in_house_workshop";
  private final Ctx x;
  public InHouseWorkshopApi(Ctx x){ this.x = x; }

  public void register(Server s){
    new Crud("mechanics", "mechanics", M).order("name").write("admin", "manager")
        .col("name", T.TEXT).col("phone", T.TEXT).col("skill", T.TEXT).col("hourly_rate", T.NUM).col("active", T.BOOL).req("name").register(s, x.db());
    new Crud("parts", "parts", M).order("name").write("admin", "manager")
        .col("part_no", T.TEXT).col("name", T.TEXT).col("unit", T.TEXT).col("reorder_level", T.NUM).req("name").register(s, x.db());
    s.post("/api/parts/{id}/stock-in", this::stockIn).roles("admin", "manager").module(M);

    s.get("/api/work-orders", r -> x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> tx.list(
        "SELECT w.*, v.plate, v.fleet_no FROM work_orders w JOIN vehicles v ON v.id = w.vehicle_id WHERE (?::text IS NULL OR w.status = ?) AND (?::uuid IS NULL OR w.vehicle_id = ?::uuid) ORDER BY w.opened_at DESC LIMIT 500",
        r.query.get("status"), r.query.get("status"), r.query.get("vehicle_id"), r.query.get("vehicle_id")))).roles("admin", "manager", "finance", "viewer", "mechanic").module(M);
    s.get("/api/work-orders/{id}", this::getWo).roles("admin", "manager", "finance", "viewer", "mechanic").module(M);
    s.post("/api/work-orders", this::open).roles("admin", "manager").module(M);
    s.patch("/api/work-orders/{id}", this::edit).roles("admin", "manager", "mechanic").module(M);
    s.post("/api/work-orders/{id}/labour", this::labour).roles("admin", "manager", "mechanic").module(M);
    s.post("/api/work-orders/{id}/parts", this::issuePart).roles("admin", "manager").module(M);
    s.post("/api/work-orders/{id}/outside", this::outside).roles("admin", "manager").module(M);
    s.post("/api/work-orders/{id}/sign-off", this::signOff).roles("admin", "manager").module(M);
    s.get("/api/reports/workshop", this::report).roles("admin", "manager", "finance", "viewer").module(M);
  }

  Object stockIn(Req r){
    UUID id = r.id(); BigDecimal qty = r.num("qty"), cost = r.num("unit_cost");
    if(qty == null || qty.signum() <= 0 || cost == null || cost.signum() < 0) throw ApiException.bad("Enter qty (more than 0) and unit_cost.");
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      Map<String, Object> p = tx.one("SELECT qty_on_hand, avg_unit_cost FROM parts WHERE id = ?::uuid FOR UPDATE", id); if(p == null) throw ApiException.notFound();
      BigDecimal q0 = (BigDecimal) p.get("qty_on_hand"), c0 = (BigDecimal) p.get("avg_unit_cost"), q1 = q0.max(BigDecimal.ZERO).add(qty);
      BigDecimal avg = q0.max(BigDecimal.ZERO).multiply(c0).add(qty.multiply(cost)).divide(q1, 2, RoundingMode.HALF_UP);   // weighted average cost
      tx.exec("UPDATE parts SET qty_on_hand = qty_on_hand + ?::numeric, avg_unit_cost = ?::numeric WHERE id = ?::uuid", qty, avg, id);
      tx.exec("INSERT INTO part_movements (org_id, part_id, qty, unit_cost, note) VALUES (?::uuid, ?::uuid, ?::numeric, ?::numeric, ?)", r.user.orgId(), id, qty, cost, r.str("note"));
      return tx.one("SELECT * FROM parts WHERE id = ?::uuid", id);
    });
  }

  Object getWo(Req r){
    UUID id = r.id();
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      Map<String, Object> w = tx.one("SELECT w.*, v.plate, v.fleet_no FROM work_orders w JOIN vehicles v ON v.id = w.vehicle_id WHERE w.id = ?::uuid", id);
      if(w == null) throw ApiException.notFound();
      w.put("labour", tx.list("SELECT l.*, m.name AS mechanic FROM labour_entries l JOIN mechanics m ON m.id = l.mechanic_id WHERE l.work_order_id = ?::uuid ORDER BY l.created_at", id));
      w.put("parts", tx.list("SELECT pm.*, p.name, p.part_no FROM part_movements pm JOIN parts p ON p.id = pm.part_id WHERE pm.work_order_id = ?::uuid ORDER BY pm.moved_at", id));
      w.put("outside", tx.list("SELECT * FROM work_order_outside WHERE work_order_id = ?::uuid ORDER BY created_at", id));
      w.put("cost", cost(tx, id));
      return w;
    });
  }

  Object open(Req r){
    UUID vid = Req.uuid(r.need("vehicle_id")); String source0 = Optional.ofNullable(r.str("source")).orElse("manual");
    if(!Set.of("manual", "check", "reminder", "incident", "request").contains(source0)) throw ApiException.bad("Unknown source.");
    return new Server.Status(201, x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      if(tx.scalar("SELECT 1 FROM vehicles WHERE id = ?::uuid", vid) == null) throw ApiException.notFound();
      String checkId = r.str("check_id"), planId = r.str("plan_id"); boolean offroad = r.bool("offroad"); String source = source0;
      if(checkId != null){
        Map<String, Object> c = tx.one("SELECT vehicle_id, ok, safety, cleared_at, defects FROM daily_checks WHERE id = ?::uuid FOR UPDATE", Req.uuid(checkId));
        if(c == null || !vid.toString().equals(c.get("vehicle_id"))) throw ApiException.bad("That check is not for this vehicle.");
        if(Boolean.TRUE.equals(c.get("ok")) || c.get("cleared_at") != null) throw ApiException.bad("That check has no open defect.");
        source = "check"; if(Boolean.TRUE.equals(c.get("safety"))) offroad = true;
      }
      if(planId != null) source = "reminder";
      String no = (String) tx.scalar("SELECT 'IJ-' || to_char(now(), 'YY') || lpad((count(*) + 1)::text, 4, '0') FROM work_orders WHERE wo_no LIKE 'IJ-' || to_char(now(), 'YY') || '%'");
      Map<String, Object> w = tx.one("""
          INSERT INTO work_orders (org_id, wo_no, vehicle_id, source, check_id, plan_id, wtype, complaint, bay, planned_date, offroad_from, km, tasks, mechanic_ids)
          VALUES (?::uuid, ?, ?::uuid, ?, ?::uuid, ?::uuid, ?, ?, ?, ?::date, CASE WHEN ?::boolean THEN now() END, ?::numeric, coalesce(?::jsonb, '[]'), coalesce(?::uuid[], '{}')) RETURNING *""",
          r.user.orgId(), no, vid, source, checkId, planId, Optional.ofNullable(r.str("wtype")).orElse("Repair"), r.str("complaint"), r.str("bay"), r.str("planned_date"),
          offroad, r.num("km"), r.body().get("tasks"), new Crud("x", "x", null).col("m", T.UUIDS).arg("m", r.body().get("mechanic_ids")));
      if(checkId != null) tx.exec("UPDATE daily_checks SET work_order_id = ?::uuid WHERE id = ?::uuid", w.get("id"), checkId);
      tx.exec("UPDATE vehicles SET status = CASE WHEN ?::boolean THEN 'offroad' ELSE 'workshop' END WHERE id = ?::uuid AND status <> 'sold'", offroad, vid);
      return w;
    }));
  }

  static final Map<String, Set<String>> NEXT = Map.of("open", Set.of("parts", "progress", "done", "cancelled"), "parts", Set.of("open", "progress", "done", "cancelled"),
      "progress", Set.of("parts", "done", "cancelled"), "done", Set.of("progress"), "closed", Set.of(), "cancelled", Set.of());
  Object edit(Req r){
    UUID id = r.id(); Map<String, Object> b = r.body();
    Set<String> allowed = r.user.is("mechanic") ? Set.of("tasks", "status", "work_done", "diagnosis") : Set.of("diagnosis", "tasks", "bay", "planned_date", "mechanic_ids", "approved_amount", "km", "work_done", "status", "complaint", "wtype");
    for(String k : b.keySet()) if(!allowed.contains(k)) throw ApiException.bad("'" + k + "' cannot be changed here" + (r.user.is("mechanic") ? " by a mechanic." : "."));
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      Map<String, Object> w = tx.one("SELECT status FROM work_orders WHERE id = ?::uuid FOR UPDATE", id); if(w == null) throw ApiException.notFound();
      String st = (String) w.get("status");
      if(Set.of("closed", "cancelled").contains(st)) throw ApiException.bad("This job is " + st + " and cannot be changed.");
      if(b.containsKey("status")){ String to = r.need("status");
        if("closed".equals(to)) throw ApiException.bad("A job is closed by signing it off (POST /api/work-orders/{id}/sign-off).");
        if(!NEXT.getOrDefault(st, Set.of()).contains(to)) throw ApiException.bad("Cannot move a job from '" + st + "' to '" + to + "'.");
        if(r.user.is("mechanic") && !Set.of("progress", "done").contains(to)) throw ApiException.forbidden("A mechanic can only mark work in progress or done.");
        tx.exec("UPDATE work_orders SET status = ?, done_at = CASE WHEN ? = 'done' THEN now() ELSE done_at END WHERE id = ?::uuid", to, to, id);
        if("cancelled".equals(to)){ tx.exec("UPDATE daily_checks SET work_order_id = NULL WHERE work_order_id = ?::uuid", id); releaseVehicle(tx, id); }
      }
      Crud c = new Crud("x", "work_orders", null).col("diagnosis", T.TEXT).col("tasks", T.JSON).col("bay", T.TEXT).col("planned_date", T.DATE).col("mechanic_ids", T.UUIDS)
          .col("approved_amount", T.NUM).col("km", T.NUM).col("work_done", T.TEXT).col("complaint", T.TEXT).col("wtype", T.TEXT);
      for(String k : b.keySet()) if(c.cols.containsKey(k)) tx.exec("UPDATE work_orders SET " + k + " = " + c.mark(k) + " WHERE id = ?::uuid", c.arg(k, b.get(k)), id);
      return tx.one("SELECT * FROM work_orders WHERE id = ?::uuid", id);
    });
  }

  Object labour(Req r){
    UUID id = r.id(); UUID mid = Req.uuid(r.need("mechanic_id")); String action = Optional.ofNullable(r.str("action")).orElse("hours");
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      liveJob(tx, id);
      if(tx.scalar("SELECT 1 FROM mechanics WHERE id = ?::uuid AND active", mid) == null) throw ApiException.bad("Unknown or inactive mechanic.");
      if(r.user.is("mechanic") && !mid.toString().equals(String.valueOf(tx.scalar("SELECT mechanic_id FROM app_users WHERE id = ?::uuid", r.user.userId()))))
        throw ApiException.forbidden("A mechanic records only their own time.");
      switch(action){
        case "start" -> { if(tx.scalar("SELECT 1 FROM labour_entries WHERE work_order_id = ?::uuid AND mechanic_id = ?::uuid AND started_at IS NOT NULL AND ended_at IS NULL AND hours IS NULL", id, mid) != null) throw ApiException.bad("The clock is already running.");
          tx.exec("INSERT INTO labour_entries (org_id, work_order_id, mechanic_id, started_at, note) VALUES (?::uuid, ?::uuid, ?::uuid, now(), ?)", r.user.orgId(), id, mid, r.str("note"));
          tx.exec("UPDATE work_orders SET status = 'progress' WHERE id = ?::uuid AND status IN ('open', 'parts')", id); }
        case "stop" -> { if(tx.exec("UPDATE labour_entries SET ended_at = now() WHERE work_order_id = ?::uuid AND mechanic_id = ?::uuid AND started_at IS NOT NULL AND ended_at IS NULL AND hours IS NULL", id, mid) == 0) throw ApiException.bad("No clock running."); }
        default -> { BigDecimal h = r.num("hours"); if(h == null || h.signum() <= 0 || h.compareTo(BigDecimal.valueOf(24)) > 0) throw ApiException.bad("Enter hours between 0 and 24.");
          tx.exec("INSERT INTO labour_entries (org_id, work_order_id, mechanic_id, hours, note) VALUES (?::uuid, ?::uuid, ?::uuid, ?::numeric, ?)", r.user.orgId(), id, mid, h, r.str("note")); }
      }
      return cost(tx, id);
    });
  }

  Object issuePart(Req r){
    UUID id = r.id(); UUID pid = Req.uuid(r.need("part_id")); BigDecimal qty = r.num("qty");
    if(qty == null || qty.signum() <= 0) throw ApiException.bad("Enter qty (more than 0).");
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      liveJob(tx, id);
      Map<String, Object> p = tx.one("SELECT name, qty_on_hand, avg_unit_cost FROM parts WHERE id = ?::uuid FOR UPDATE", pid); if(p == null) throw ApiException.notFound();
      if(((BigDecimal) p.get("qty_on_hand")).compareTo(qty) < 0) throw ApiException.bad("Only " + p.get("qty_on_hand") + " of " + p.get("name") + " in the store.");
      tx.exec("UPDATE parts SET qty_on_hand = qty_on_hand - ?::numeric WHERE id = ?::uuid", qty, pid);
      tx.exec("INSERT INTO part_movements (org_id, part_id, work_order_id, qty, unit_cost, note) VALUES (?::uuid, ?::uuid, ?::uuid, ?::numeric, ?::numeric, ?)",
          r.user.orgId(), pid, id, qty.negate(), p.get("avg_unit_cost"), r.str("note"));
      return cost(tx, id);
    });
  }

  Object outside(Req r){
    UUID id = r.id(); String vendor = r.need("vendor"); BigDecimal c = r.num("cost"); if(c == null || c.signum() < 0) throw ApiException.bad("Enter the cost.");
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      liveJob(tx, id);
      if(vendor.toLowerCase(Locale.ROOT).contains("robotik fix") && !"nigeria".equals(Ctx.org(tx).get("edition"))) throw ApiException.bad("The Global edition has no Robotik Fix link.");
      tx.exec("INSERT INTO work_order_outside (org_id, work_order_id, vendor, description, cost, ref) VALUES (?::uuid, ?::uuid, ?, ?, ?::numeric, ?)", r.user.orgId(), id, vendor, r.str("description"), c, r.str("ref"));
      return cost(tx, id);
    });
  }

  @SuppressWarnings("unchecked")
  Object signOff(Req r){
    UUID id = r.id();
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      Map<String, Object> w = tx.one("SELECT * FROM work_orders WHERE id = ?::uuid FOR UPDATE", id); if(w == null) throw ApiException.notFound();
      if(!"done".equals(w.get("status"))) throw ApiException.bad("Only a job marked 'work done' can be signed off (it is '" + w.get("status") + "').");
      Map<String, Object> check = w.get("check_id") == null ? null : tx.one("SELECT safety, ok, cleared_at FROM daily_checks WHERE id = ?::uuid", w.get("check_id"));
      boolean defectJob = check != null && check.get("cleared_at") == null && !Boolean.TRUE.equals(check.get("ok"));
      Map<String, Object> reinsp = null;
      if(defectJob){
        if(!r.bool("reinspection_passed")){
          if(r.body().containsKey("reinspection_passed")){   // failed re-inspection: back to work, vehicle stays grounded
            tx.exec("UPDATE work_orders SET status = 'progress', reinspection = ?::jsonb WHERE id = ?::uuid", Json.obj("passed", false, "by", r.user.name(), "note", r.str("reinspection_note")), id);
            // returned (not thrown) so the transaction commits the failed re-inspection
            return new Server.Status(409, Json.obj("error", "reinspection_failed", "message", "Re-inspection failed: the job is back in progress and the vehicle stays grounded."));
          }
          throw ApiException.bad("This job repairs a defect from a daily check. Sign-off needs a passed re-inspection by an authorised person: send reinspection_passed = true and reinspection_note.");
        }
        reinsp = Json.obj("passed", true, "by", r.user.name(), "by_user", r.user.userId().toString(), "note", r.need("reinspection_note"));
      }
      Map<String, Object> c = cost(tx, id); BigDecimal total = (BigDecimal) c.get("total");
      // approval policy: above the organisation's sign-off limit, the cost must be covered by an approved amount (+ tolerance) or an admin signs off
      Map<String, Object> settings = (Map<String, Object>) Ctx.org(tx).get("settings"); Map<String, Object> ap = settings.get("approvals") instanceof Map ? (Map<String, Object>) settings.get("approvals") : Map.of();
      if(ap.get("sign_off_limit") != null && total.compareTo(new BigDecimal(ap.get("sign_off_limit").toString())) > 0 && !r.user.admin()){
        BigDecimal approved = (BigDecimal) w.get("approved_amount"), tol = new BigDecimal(String.valueOf(ap.getOrDefault("tolerance_pct", "10")));
        if(approved == null || total.compareTo(approved.multiply(BigDecimal.ONE.add(tol.movePointLeft(2)))) > 0)
          throw new ApiException(403, "needs_approval", "This job costs " + total + ", above the sign-off limit and not covered by an approved amount. An admin must approve and sign off.", Json.obj("cost", c));
      }
      tx.exec("UPDATE labour_entries SET ended_at = now() WHERE work_order_id = ?::uuid AND started_at IS NOT NULL AND ended_at IS NULL AND hours IS NULL", id);
      String base = (String) Ctx.org(tx).get("base_currency");
      String vehicle = (String) w.get("vehicle_id");
      Object km = w.get("km") != null ? w.get("km") : tx.scalar("SELECT odometer_km FROM vehicles WHERE id = ?::uuid", vehicle);
      Object downtime = w.get("offroad_from") == null ? null : tx.scalar("SELECT round(extract(epoch FROM now() - ?::timestamptz) / 86400.0, 1)", w.get("offroad_from"));
      Map<String, Object> sr = tx.one("""
          INSERT INTO service_records (org_id, vehicle_id, service_date, km, stype, vendor, description, cost, currency, downtime_days, ref, work_order_id, cost_parts, cost_labour, cost_overhead, cost_outside)
          VALUES (?::uuid, ?::uuid, current_date, ?::numeric, ?, 'In-house', ?, ?::numeric, ?, ?::numeric, ?, ?::uuid, ?::numeric, ?::numeric, ?::numeric, ?::numeric) RETURNING id""",
          r.user.orgId(), vehicle, km, w.get("wtype"), w.get("wo_no") + ": " + Objects.toString(w.get("work_done") != null ? w.get("work_done") : w.get("complaint"), ""),
          total, base, downtime, w.get("wo_no"), id, c.get("parts"), c.get("labour"), c.get("overhead"), c.get("outside"));
      tx.exec("UPDATE work_orders SET status = 'closed', signed_off_at = now(), signed_off_by = ?::uuid, back_in_service_at = CASE WHEN offroad_from IS NOT NULL THEN now() END, reinspection = coalesce(?::jsonb, reinspection), service_record_id = ?::uuid WHERE id = ?::uuid",
          r.user.userId(), reinsp, sr.get("id"), id);
      if(defectJob) tx.exec("UPDATE daily_checks SET cleared_at = now(), cleared_by = ?::uuid, cleared_note = ? WHERE id = ?::uuid", r.user.userId(), "Signed off " + w.get("wo_no") + " after re-inspection: " + reinsp.get("note"), w.get("check_id"));
      if(w.get("plan_id") != null) tx.exec("UPDATE maintenance_plans SET last_km = coalesce(?::numeric, last_km), last_date = current_date WHERE id = ?::uuid", km, w.get("plan_id"));
      releaseVehicle(tx, id);
      Map<String, Object> out = tx.one("SELECT * FROM work_orders WHERE id = ?::uuid", id); out.put("cost", c);
      out.put("vehicle", tx.one("SELECT id, plate, status, grounded FROM vehicle_status_v WHERE id = ?::uuid", vehicle));
      return out;
    });
  }

  /** The vehicle goes back to active when nothing else holds it (no open grounding, no other live job). */
  private static void releaseVehicle(Db.Tx tx, UUID woId) throws SQLException {
    tx.exec("""
        UPDATE vehicles v SET status = 'active' FROM work_orders w WHERE w.id = ?::uuid AND v.id = w.vehicle_id AND v.status IN ('workshop', 'offroad')
          AND NOT EXISTS (SELECT 1 FROM daily_checks c WHERE c.vehicle_id = v.id AND c.safety AND NOT c.ok AND c.cleared_at IS NULL)
          AND NOT EXISTS (SELECT 1 FROM work_orders o WHERE o.vehicle_id = v.id AND o.id <> w.id AND o.status IN ('open', 'parts', 'progress', 'done'))""", woId);
  }
  private static void liveJob(Db.Tx tx, UUID id) throws SQLException {
    Object st = tx.scalar("SELECT status FROM work_orders WHERE id = ?::uuid", id);
    if(st == null) throw ApiException.notFound();
    if(Set.of("closed", "cancelled").contains(st)) throw ApiException.bad("This job is " + st + ".");
  }

  /** Parts at store cost, labour at each mechanic's rate (or the organisation's rate), overhead % on labour, outside work. */
  static Map<String, Object> cost(Db.Tx tx, UUID id) throws SQLException {
    return tx.one("""
        WITH s AS (SELECT coalesce((settings->'inhouse'->>'rate')::numeric, 0) AS rate, coalesce((settings->'inhouse'->>'overhead')::numeric, 0) AS overhead FROM organisations),
        lab AS (SELECT coalesce(sum(coalesce(l.hours, extract(epoch FROM coalesce(l.ended_at, now()) - l.started_at) / 3600.0)), 0) AS hours,
                       coalesce(sum(coalesce(l.hours, extract(epoch FROM coalesce(l.ended_at, now()) - l.started_at) / 3600.0) * coalesce(m.hourly_rate, s.rate)), 0) AS labour
                FROM labour_entries l JOIN mechanics m ON m.id = l.mechanic_id CROSS JOIN s WHERE l.work_order_id = ?::uuid),
        prt AS (SELECT coalesce(sum(-qty * unit_cost), 0) AS parts FROM part_movements WHERE work_order_id = ?::uuid),
        out AS (SELECT coalesce(sum(cost), 0) AS outside FROM work_order_outside WHERE work_order_id = ?::uuid)
        SELECT round(lab.hours, 2) AS hours, round(prt.parts, 2) AS parts, round(lab.labour, 2) AS labour, round(lab.labour * s.overhead / 100, 2) AS overhead,
               round(out.outside, 2) AS outside, round(prt.parts + lab.labour + lab.labour * s.overhead / 100 + out.outside, 2) AS total
        FROM lab, prt, out, s""", id, id, id);
  }

  Object report(Req r){
    String from = Optional.ofNullable(r.query.get("from")).orElse(java.time.LocalDate.now(x.clock()).withDayOfYear(1).toString());
    String to = Optional.ofNullable(r.query.get("to")).orElse(java.time.LocalDate.now(x.clock()).toString());
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> Json.obj("from", from, "to", to,
        "by_vehicle", tx.list("""
            SELECT v.plate, count(*) AS jobs, sum(s.cost) AS cost, sum(s.cost_parts) AS parts, sum(s.cost_labour + s.cost_overhead) AS labour, sum(s.cost_outside) AS outside, sum(coalesce(s.downtime_days, 0)) AS downtime_days
            FROM service_records s JOIN vehicles v ON v.id = s.vehicle_id WHERE s.work_order_id IS NOT NULL AND s.service_date BETWEEN ?::date AND ?::date GROUP BY v.plate ORDER BY 3 DESC""", from, to),
        "mechanic_hours", tx.list("""
            SELECT m.name, round(sum(coalesce(l.hours, extract(epoch FROM coalesce(l.ended_at, now()) - l.started_at) / 3600.0)), 2) AS hours
            FROM labour_entries l JOIN mechanics m ON m.id = l.mechanic_id WHERE l.created_at::date BETWEEN ?::date AND ?::date GROUP BY m.name ORDER BY 2 DESC""", from, to),
        "in_house_vs_outside", tx.list("""
            SELECT stype, CASE WHEN vendor = 'In-house' THEN 'in_house' ELSE 'outside' END AS who, count(*) AS jobs, round(avg(cost * fx_to_base), 2) AS avg_cost
            FROM service_records WHERE service_date BETWEEN ?::date AND ?::date GROUP BY 1, 2 ORDER BY 1, 2""", from, to),
        "low_stock", tx.list("SELECT id, part_no, name, qty_on_hand, reorder_level FROM parts WHERE qty_on_hand <= reorder_level ORDER BY name")));
  }
}
