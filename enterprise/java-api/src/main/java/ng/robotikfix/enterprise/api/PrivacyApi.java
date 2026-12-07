package ng.robotikfix.enterprise.api;

import ng.robotikfix.enterprise.Json;
import ng.robotikfix.enterprise.api.Crud.T;
import ng.robotikfix.enterprise.db.Db;
import ng.robotikfix.enterprise.http.ApiException;
import ng.robotikfix.enterprise.http.Req;
import ng.robotikfix.enterprise.http.Server;

import java.nio.charset.StandardCharsets;
import java.sql.SQLException;
import java.util.*;

/**
 * NDPA 2023 hooks: consent records, retention periods, data-subject requests (export, erasure), the audit log, and a
 * whole-organisation export. These are NOT licence-gated: an organisation can always get its data out and honour its
 * people's rights, even when the licence has lapsed.
 */
public final class PrivacyApi {
  private final Ctx x;
  public PrivacyApi(Ctx x){ this.x = x; }

  /** Tables exported for a whole-organisation export (also the migration format back out). */
  public static final List<String> ORG_TABLES = List.of("organisations", "app_users", "drivers", "vehicles", "daily_checks", "fuel_entries", "trips", "service_records",
      "other_costs", "maintenance_plans", "budgets", "mechanics", "parts", "work_orders", "labour_entries", "part_movements", "work_order_outside", "tracking_daily",
      "robotik_job_requests", "customers", "job_cards", "invoices", "payments", "consents", "retention_policies", "data_requests", "licences");

  public void register(Server s){
    new Crud("privacy/consents", "consents", null).order("recorded_at DESC").read("admin", "manager").write("admin", "manager")
        .col("subject_type", T.TEXT).col("subject_id", T.UUID).col("purpose", T.TEXT).col("lawful_basis", T.TEXT).col("granted", T.BOOL)
        .col("notice_version", T.TEXT).col("withdrawn_at", T.TS).req("subject_type", "subject_id", "purpose", "granted")
        .before((tx, p, v, old) -> { if(old == null) v.put("recorded_by", p.userId()); }).col("recorded_by", T.UUID)
        .register(s, x.db());
    s.get("/api/privacy/retention", r -> x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> tx.list("SELECT * FROM retention_policies ORDER BY data_class"))).roles("admin");
    s.put("/api/privacy/retention", this::setRetention).roles("admin");
    new Crud("privacy/requests", "data_requests", null).order("requested_at DESC").read("admin").write("admin")
        .col("subject_type", T.TEXT).col("subject_id", T.UUID).col("kind", T.TEXT).col("status", T.TEXT).col("result", T.JSON).req("subject_type", "subject_id", "kind")
        .register(s, x.db());
    s.get("/api/privacy/subject/{type}/{id}/export", this::subjectExport).roles("admin");
    s.post("/api/privacy/subject/{type}/{id}/erase", this::erase).roles("admin");
    s.get("/api/privacy/org-export", this::orgExport).roles("admin");
    s.get("/api/audit", r -> x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> tx.list(
        "SELECT a.*, u.name AS actor_name FROM audit_log a LEFT JOIN app_users u ON u.id = a.actor_user_id WHERE (?::text IS NULL OR a.entity = ?) AND (?::text IS NULL OR a.entity_id = ?) ORDER BY a.id DESC LIMIT ?::int",
        r.query.get("entity"), r.query.get("entity"), r.query.get("entity_id"), r.query.get("entity_id"), r.qInt("limit", 200, 2000)))).roles("admin");
  }

  Object setRetention(Req r){
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      for(Map.Entry<String, Object> e : r.body().entrySet()){
        int d; try{ d = Integer.parseInt(String.valueOf(e.getValue())); }catch(NumberFormatException ex){ throw ApiException.bad("Days must be a whole number."); }
        if("audit_log".equals(e.getKey()) && d < 365) throw ApiException.bad("Audit entries are kept at least 365 days.");
        tx.exec("INSERT INTO retention_policies (org_id, data_class, keep_days) VALUES (?::uuid, ?, ?::int) ON CONFLICT (org_id, data_class) DO UPDATE SET keep_days = EXCLUDED.keep_days",
            r.user.orgId(), e.getKey(), d);
      }
      return tx.list("SELECT * FROM retention_policies ORDER BY data_class");
    });
  }

  private static final Map<String, String> SUBJECT_TABLE = Map.of("driver", "drivers", "user", "app_users", "customer", "customers", "mechanic", "mechanics");
  Object subjectExport(Req r){
    String type = r.params.get("type"); UUID id = r.id(); String table = SUBJECT_TABLE.get(type); if(table == null) throw ApiException.notFound();
    Map<String, Object> out = x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      Map<String, Object> subj = tx.one("SELECT * FROM " + table + " WHERE id = ?::uuid", id); if(subj == null) throw ApiException.notFound();
      subj.remove("password_hash");
      Map<String, Object> m = Json.obj("subject_type", type, "subject", subj, "consents", tx.list("SELECT * FROM consents WHERE subject_type = ? AND subject_id = ?::uuid", type, id));
      if("driver".equals(type)){
        m.put("daily_checks", tx.list("SELECT * FROM daily_checks WHERE driver_id = ?::uuid ORDER BY checked_at", id));
        m.put("fuel_entries", tx.list("SELECT * FROM fuel_entries WHERE driver_id = ?::uuid ORDER BY entry_date", id));
        m.put("trips", tx.list("SELECT * FROM trips WHERE driver_id = ?::uuid ORDER BY trip_date", id));
        m.put("vehicles_assigned", tx.list("SELECT id, plate, fleet_no FROM vehicles WHERE driver_id = ?::uuid", id));
      } else if("mechanic".equals(type)) m.put("labour", tx.list("SELECT * FROM labour_entries WHERE mechanic_id = ?::uuid", id));
      else if("customer".equals(type)){ m.put("job_cards", tx.list("SELECT * FROM job_cards WHERE customer_id = ?::uuid", id)); m.put("invoices", tx.list("SELECT * FROM invoices WHERE customer_id = ?::uuid", id)); }
      else if("user".equals(type)) m.put("activity", tx.list("SELECT at, action, entity, entity_id FROM audit_log WHERE actor_user_id = ?::uuid ORDER BY id DESC LIMIT 5000", id));
      Ctx.audit(tx, r.user, "EXPORT_SUBJECT", table, id, null);
      return m;
    });
    return new ng.robotikfix.enterprise.http.Server.Raw(200, "application/json", Json.write(out).getBytes(StandardCharsets.UTF_8),
        Map.of("Content-Disposition", "attachment; filename=\"" + type + "-" + id + ".json\""));
  }

  /** Erasure: personal fields are blanked; operational history (fuel, checks, costs) stays, no longer linked to a person. */
  Object erase(Req r){
    String type = r.params.get("type"); UUID id = r.id(); String table = SUBJECT_TABLE.get(type); if(table == null) throw ApiException.notFound();
    String reason = r.need("reason");
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      if(tx.scalar("SELECT 1 FROM " + table + " WHERE id = ?::uuid", id) == null) throw ApiException.notFound();
      String tag = id.toString().substring(0, 8);
      switch(type){
        case "driver" -> { tx.exec("UPDATE drivers SET name = ?, phone = NULL, email = NULL, licence_no = NULL, licence_class = NULL, licence_expiry = NULL, notes = NULL, phone_tracker_id = NULL, status = 'left', left_on = coalesce(left_on, current_date), anonymised_at = now() WHERE id = ?::uuid", "Former driver " + tag, id);
          tx.exec("UPDATE vehicles SET driver_id = NULL WHERE driver_id = ?::uuid", id); tx.exec("UPDATE app_users SET active = false, name = ?, email = ?, phone = NULL WHERE driver_id = ?::uuid", "Former driver " + tag, "erased-" + id + "@invalid", id); }
        case "customer" -> tx.exec("UPDATE customers SET name = ?, company = NULL, phone = NULL, email = NULL, address = NULL, anonymised_at = now() WHERE id = ?::uuid", "Former customer " + tag, id);
        case "mechanic" -> tx.exec("UPDATE mechanics SET name = ?, phone = NULL, active = false WHERE id = ?::uuid", "Former mechanic " + tag, id);
        case "user" -> { if(id.equals(r.user.userId())) throw ApiException.bad("You cannot erase your own account.");
          tx.exec("UPDATE app_users SET active = false, name = ?, email = ?, phone = NULL, password_hash = 'erased' WHERE id = ?::uuid", "Former user " + tag, "erased-" + id + "@invalid", id); }
        default -> throw ApiException.notFound();
      }
      tx.exec("UPDATE consents SET withdrawn_at = coalesce(withdrawn_at, now()) WHERE subject_type = ? AND subject_id = ?::uuid", type, id);
      tx.exec("INSERT INTO data_requests (org_id, subject_type, subject_id, kind, status, completed_at, result, handled_by) VALUES (?::uuid, ?, ?::uuid, 'erasure', 'done', now(), ?::jsonb, ?::uuid)",
          r.user.orgId(), type, id, Json.obj("reason", reason), r.user.userId());
      Ctx.audit(tx, r.user, "ERASE_SUBJECT", table, id, Json.obj("reason", reason));
      return Json.obj("ok", true, "erased", type, "id", id.toString());
    });
  }

  Object orgExport(Req r){
    Map<String, Object> out = x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> exportAll(tx, r));
    return Server.Raw.download("application/json", "robotik-enterprise-export-" + java.time.LocalDate.now(x.clock()) + ".json", Json.write(out).getBytes(StandardCharsets.UTF_8));
  }
  private Map<String, Object> exportAll(Db.Tx tx, Req r) throws SQLException {
    Map<String, Object> m = Json.obj("format", "robotik-enterprise-export-1", "exported_at", x.clock().instant().toString());
    Map<String, Object> tables = new LinkedHashMap<>();
    for(String t : ORG_TABLES){ List<Map<String, Object>> rows = tx.list("SELECT * FROM " + t); rows.forEach(row -> row.remove("password_hash")); tables.put(t, rows); }
    m.put("tables", tables);
    Ctx.audit(tx, r.user, "EXPORT_ORGANISATION", "organisations", r.user.orgId(), null);
    return m;
  }
}
