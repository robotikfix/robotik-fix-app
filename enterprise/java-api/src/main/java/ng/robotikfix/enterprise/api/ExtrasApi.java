package ng.robotikfix.enterprise.api;

import ng.robotikfix.enterprise.Json;
import ng.robotikfix.enterprise.api.Crud.T;
import ng.robotikfix.enterprise.http.ApiException;
import ng.robotikfix.enterprise.http.Req;
import ng.robotikfix.enterprise.http.Server;

import java.util.*;

/**
 * Workshop editions (customers, job cards, invoices), money (payments to reconcile, report schedules, notifications),
 * the ERPNext connector settings, the AI engine extension point, and the logistics placeholder.
 */
public final class ExtrasApi {
  private final Ctx x;
  public ExtrasApi(Ctx x){ this.x = x; }

  public void register(Server s){
    // ---- workshop editions (Robotik Fix workshop app = workshop/nigeria, Robotik Garage Manager = workshop/global) ----
    Crud.Hook workshopOnly = (tx, p, v, old) -> { if(!"workshop".equals(Ctx.org(tx).get("product"))) throw new ApiException(404, "not_in_edition", "Customers, job cards and invoices belong to the workshop editions."); };
    new Crud("customers", "customers", "core").order("name").write("admin", "manager", "finance")
        .col("name", T.TEXT).col("company", T.TEXT).col("phone", T.TEXT).col("email", T.TEXT).col("address", T.TEXT).req("name").before(workshopOnly).register(s, x.db());
    new Crud("job-cards", "job_cards", "core").order("created_at DESC").write("admin", "manager", "mechanic")
        .col("doc_no", T.TEXT).col("customer_id", T.UUID).col("vehicle_reg", T.TEXT).col("vehicle_make_model", T.TEXT).col("complaint", T.TEXT).col("stage", T.TEXT)
        .col("promised_date", T.DATE).col("delivered_at", T.TS).col("total", T.NUM).col("currency", T.CUR).col("data", T.JSON).req("doc_no")
        .before(Ctx.all(workshopOnly, (tx, p, v, old) -> { if(old == null && v.get("currency") == null) v.put("currency", Ctx.org(tx).get("base_currency"));
          if(v.get("currency") != null && "nigeria".equals(Ctx.org(tx).get("edition")) && !"NGN".equals(String.valueOf(v.get("currency")).toUpperCase())) throw ApiException.bad("The Nigeria edition uses NGN."); }))
        .register(s, x.db());
    new Crud("invoices", "invoices", "core").order("issue_date DESC").write("admin", "finance")
        .col("doc_no", T.TEXT).col("customer_id", T.UUID).col("job_card_id", T.UUID).col("issue_date", T.DATE).col("due_date", T.DATE).col("subtotal", T.NUM).col("vat", T.NUM)
        .col("total", T.NUM).col("paid", T.NUM).col("currency", T.CUR).col("fx_to_base", T.NUM).col("status", T.TEXT).col("data", T.JSON).req("doc_no", "issue_date")
        .before(Ctx.all(workshopOnly, Ctx.currency())).register(s, x.db());

    // ---- money ----
    new Crud("payments", "payments", "core").order("paid_on DESC").read("admin", "finance", "manager").write("admin", "finance")
        .col("source", T.TEXT).col("direction", T.TEXT).col("reference", T.TEXT).col("amount", T.NUM).col("currency", T.CUR).col("paid_on", T.DATE).col("counterparty", T.TEXT)
        .col("status", T.TEXT).req("source", "amount", "currency", "paid_on").register(s, x.db());
    new Crud("report-schedules", "report_schedules", "core").order("report").read("admin", "manager", "finance").write("admin")
        .col("report", T.TEXT).col("frequency", T.TEXT).col("recipients", T.TEXTS).col("active", T.BOOL).req("report", "frequency", "recipients").register(s, x.db());
    s.get("/api/notifications", r -> x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> tx.list(
        "SELECT id, channel, recipient, subject, status, attempts, last_error, created_at, sent_at FROM notifications ORDER BY created_at DESC LIMIT 300"))).roles("admin").module("core");

    // ---- ERPNext connector (posting is done by the Python job erp_sync; the API key secret stays in the server environment) ----
    s.get("/api/erp/settings", r -> x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> tx.one(
        "SELECT url, api_key, api_secret_ref, company, cost_center, payable_account, account_map, start_date, auto FROM erp_settings"))).roles("admin", "finance").module("erp_connector");
    s.put("/api/erp/settings", this::erpSettings).roles("admin").module("erp_connector");
    s.get("/api/erp/postings", r -> x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> tx.list(
        "SELECT * FROM erp_postings ORDER BY updated_at DESC LIMIT 500"))).roles("admin", "finance").module("erp_connector");

    // ---- AI engine extension point (docs/ai-agent-design.html): read-only proposals; a person approves, then the change
    //      is carried out through the normal endpoints, as that person, with all the usual checks ----
    s.get("/api/ai/proposals", r -> x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> tx.list(
        "SELECT * FROM ai_proposals WHERE (?::text IS NULL OR status = ?) ORDER BY created_at DESC LIMIT 200", r.query.get("status"), r.query.get("status")))).roles("admin", "manager").module("ai");
    s.post("/api/ai/proposals/{id}/decide", this::decide).roles("admin", "manager").module("ai");
    s.get("/api/ai/tools", r -> Json.obj("read_tools", AI_READ_TOOLS, "note", "The AI engine reads only through these tools, as the signed-in user. It never holds a write key.")).roles("admin", "manager").module("ai");

    // ---- logistics: licensed module name reserved; the feature is not built in the enterprise server yet ----
    s.get("/api/logistics/status", r -> new Server.Status(501, Json.obj("error", "not_built", "message", "Logistics is licensed but not yet available in Robotik Enterprise. It is on the roadmap (MANUAL.md section 12)."))).module("logistics");
  }

  /** Read tools an AI engine may call (each maps to an existing GET endpoint and its role checks). */
  public static final List<Map<String, Object>> AI_READ_TOOLS = List.of(
      Json.obj("name", "alerts", "endpoint", "GET /api/alerts"),
      Json.obj("name", "maintenance_due", "endpoint", "GET /api/maintenance/due"),
      Json.obj("name", "cost_report", "endpoint", "GET /api/reports/costs"),
      Json.obj("name", "fuel_entries", "endpoint", "GET /api/fuel"),
      Json.obj("name", "work_orders", "endpoint", "GET /api/work-orders", "module", "in_house_workshop"),
      Json.obj("name", "tracking_daily", "endpoint", "GET /api/tracking/daily", "module", "tracking"));

  Object erpSettings(Req r){
    String url = r.need("url"); if(!url.startsWith("https://")) throw ApiException.bad("Enter the ERPNext address starting with https://");
    String ref = r.need("api_secret_ref"); if(!ref.matches("[A-Z][A-Z0-9_]{2,63}")) throw ApiException.bad("api_secret_ref is the NAME of an environment variable on the jobs server (e.g. ERP_SECRET_ACME), not the secret itself.");
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      tx.exec("""
          INSERT INTO erp_settings (org_id, url, api_key, api_secret_ref, company, cost_center, payable_account, account_map, start_date, auto)
          VALUES (?::uuid, ?, ?, ?, ?, ?, ?, coalesce(?::jsonb, '{}'), coalesce(?::date, current_date), coalesce(?::boolean, true))
          ON CONFLICT (org_id) DO UPDATE SET url = EXCLUDED.url, api_key = EXCLUDED.api_key, api_secret_ref = EXCLUDED.api_secret_ref, company = EXCLUDED.company,
            cost_center = EXCLUDED.cost_center, payable_account = EXCLUDED.payable_account, account_map = EXCLUDED.account_map, start_date = EXCLUDED.start_date, auto = EXCLUDED.auto""",
          r.user.orgId(), url.replaceAll("/+$", ""), r.need("api_key"), ref, r.need("company"), r.str("cost_center"), r.str("payable_account"), r.body().get("account_map"), r.str("start_date"),
          r.body().get("auto") == null ? null : r.bool("auto"));
      return tx.one("SELECT url, api_key, api_secret_ref, company, cost_center, payable_account, account_map, start_date, auto FROM erp_settings");
    });
  }

  Object decide(Req r){
    UUID id = r.id(); String d = r.need("decision"); if(!Set.of("approve", "reject").contains(d)) throw ApiException.bad("decision is approve or reject.");
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      Map<String, Object> p = tx.one("SELECT status FROM ai_proposals WHERE id = ?::uuid FOR UPDATE", id); if(p == null) throw ApiException.notFound();
      if(!"pending".equals(p.get("status"))) throw ApiException.bad("Already decided.");
      return tx.one("UPDATE ai_proposals SET status = ?, decided_by = ?::uuid, decided_at = now() WHERE id = ?::uuid RETURNING *", "approve".equals(d) ? "approved" : "rejected", r.user.userId(), id);
    });
  }
}
