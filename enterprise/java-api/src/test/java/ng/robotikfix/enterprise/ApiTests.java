package ng.robotikfix.enterprise;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.*;
import java.time.*;
import java.util.*;

import static ng.robotikfix.enterprise.TestMain.*;

/**
 * End-to-end tests against a real PostgreSQL: company login, licence enforcement, strict tenant separation (API and
 * row-level security), in-house work orders, editions and currencies, NDPA hooks. Creates and drops its own database.
 * Connection (superuser, test cluster only): RF_TEST_PG_URL / RF_TEST_PG_USER / RF_TEST_PG_PASSWORD
 * (default jdbc:postgresql://localhost:5432/postgres, postgres / postgres). The robotik_* roles get test passwords.
 */
public final class ApiTests {
  static final String ACME = "11111111-1111-1111-1111-111111111111", GLOBEX = "22222222-2222-2222-2222-222222222222";
  static final String ACME_T1 = "11111111-0000-0000-0002-000000000001", GLOBEX_V1 = "22222222-0000-0000-0002-000000000001";
  static String adminUrl, adminUser, adminPw, dbName, testUrl; static App app; static String base; static MutableClock clock;
  static final HttpClient HTTP = HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY).build();
  static String acme, globex;   // admin tokens

  static final class MutableClock extends Clock {
    Instant now = Instant.now();
    public ZoneId getZone(){ return ZoneOffset.UTC; } public Clock withZone(ZoneId z){ return this; } public Instant instant(){ return now; }
  }

  public static void beforeAll() throws Exception {
    adminUrl = env("RF_TEST_PG_URL", "jdbc:postgresql://localhost:5432/postgres"); adminUser = env("RF_TEST_PG_USER", "postgres"); adminPw = env("RF_TEST_PG_PASSWORD", "postgres");
    dbName = "robotik_test_" + Long.toHexString(System.nanoTime());
    try(Connection c = DriverManager.getConnection(adminUrl, adminUser, adminPw); Statement s = c.createStatement()){
      for(String[] r : new String[][]{{"robotik_owner", "test-owner-pw"}, {"robotik_app", "test-app-pw"}, {"robotik_jobs", "test-jobs-pw"}}){
        s.execute("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '" + r[0] + "') THEN CREATE ROLE " + r[0] + " LOGIN NOSUPERUSER NOBYPASSRLS; END IF; END $$");
        s.execute("ALTER ROLE " + r[0] + " PASSWORD '" + r[1] + "'");
      }
      s.execute("CREATE DATABASE " + dbName + " OWNER robotik_owner");
    }
    testUrl = adminUrl.replaceAll("/[^/?]+(\\?.*)?$", "/" + dbName);
    try(Connection c = DriverManager.getConnection(testUrl, adminUser, adminPw); Statement s = c.createStatement()){
      s.execute("REVOKE ALL ON DATABASE " + dbName + " FROM PUBLIC"); s.execute("GRANT CONNECT ON DATABASE " + dbName + " TO robotik_owner, robotik_app, robotik_jobs");
      s.execute("REVOKE CREATE ON SCHEMA public FROM PUBLIC"); s.execute("GRANT ALL ON SCHEMA public TO robotik_owner");
    }
    String sqlDir = System.getProperty("rf.sql.dir", "../sql");
    Map<String, String> e = new HashMap<>(Map.of("ROBOTIK_PORT", "0", "ROBOTIK_DB_URL", testUrl, "ROBOTIK_DB_PASSWORD", "test-app-pw", "ROBOTIK_OWNER_DB_PASSWORD", "test-owner-pw",
        "ROBOTIK_SQL_DIR", sqlDir, "ROBOTIK_JWT_SECRET", "test-secret-test-secret-test-secret-123", "ROBOTIK_SETUP_TOKEN", "setup-test-token"));
    clock = new MutableClock();
    app = new App(Config.from(e), TestKeys.verifier(), clock);
    int port = app.start(); base = "http://127.0.0.1:" + port;
    try(Connection c = DriverManager.getConnection(testUrl, "robotik_owner", "test-owner-pw"); Statement s = c.createStatement()){
      s.execute(Files.readString(Path.of(sqlDir, "seed", "seed_demo.sql")));
    }
  }
  public static void afterAll() throws Exception {
    if(app != null) app.stop();
    try(Connection c = DriverManager.getConnection(adminUrl, adminUser, adminPw); Statement s = c.createStatement()){ s.execute("DROP DATABASE IF EXISTS " + dbName + " WITH (FORCE)"); }
  }
  static String env(String k, String d){ String v = System.getenv(k); return v == null || v.isBlank() ? d : v; }

  // ---------- HTTP helpers ----------
  record R(int status, Object body){
    @SuppressWarnings("unchecked") Map<String, Object> map(){ return (Map<String, Object>) body; }
    @SuppressWarnings("unchecked") List<Map<String, Object>> list(){ return (List<Map<String, Object>>) body; }
    Object get(String k){ return map().get(k); }
    String err(){ return body instanceof Map ? String.valueOf(map().get("error")) : "?"; }
  }
  static R call(String method, String path, String token, Object body) throws Exception {
    HttpRequest.Builder b = HttpRequest.newBuilder(URI.create(base + path)).method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(Json.write(body)));
    if(token != null) b.header("Authorization", "Bearer " + token);
    b.header("Content-Type", "application/json");
    HttpResponse<String> res = HTTP.send(b.build(), HttpResponse.BodyHandlers.ofString());
    Object parsed; try{ parsed = Json.parse(res.body()); }catch(RuntimeException ex){ parsed = res.body(); }
    return new R(res.statusCode(), parsed);
  }
  static R get(String p, String t) throws Exception { return call("GET", p, t, null); }
  static R post(String p, String t, Object b) throws Exception { return call("POST", p, t, b); }
  static String login(String company, String email) throws Exception {
    R r = post("/api/auth/login", null, Json.obj("company", company, "email", email, "password", "Demo-Password-1"));
    eq(200, r.status(), "login " + email + " " + r.body()); return (String) r.get("token");
  }
  static void status(int want, R r, String what){ if(r.status() != want) throw new AssertionError(what + ": expected HTTP " + want + " but got " + r.status() + " " + Json.write(r.body())); }
  static Map<String, Object> lic(String org, String edition, int days, List<String> mods){ return TestKeys.payload(org, edition, days, mods); }

  // ---------- tests (run in name order) ----------
  public static void test_01_companyLogin() throws Exception {
    R bad = post("/api/auth/login", null, Json.obj("company", "ACME", "email", "admin@acme.test", "password", "wrong-password-1"));
    status(401, bad, "wrong password"); eq("bad_login", bad.err(), "error code");
    status(401, post("/api/auth/login", null, Json.obj("company", "GLOBEX", "email", "admin@acme.test", "password", "Demo-Password-1")), "right password, wrong company");
    acme = login("acme", "admin@acme.test"); globex = login("GLOBEX", "admin@globex.test");
    status(401, get("/api/me", null), "no token"); status(401, get("/api/me", acme + "x"), "forged token");
    R me = get("/api/me", acme); status(200, me, "me");
    eq("ACME", ((Map<?, ?>) me.get("organisation")).get("code"), "org code"); eq("true", ((Map<?, ?>) me.get("organisation")).get("robotik_link"), "nigeria link");
    eq("false", ((Map<?, ?>) get("/api/me", globex).get("organisation")).get("robotik_link"), "global has no link");
  }

  public static void test_02_noLicenceBlocksModulesButNotExport() throws Exception {
    R r = get("/api/vehicles", acme); status(402, r, "no licence"); eq("licence_missing", r.err(), "code");
    R st = get("/api/licence", acme); status(200, st, "licence status"); eq("missing", st.get("state"), "state");
    eq("[]", get("/api/me", acme).get("modules"), "UI gets no modules");
    status(200, get("/api/privacy/org-export", acme), "org export still allowed without licence");
  }

  public static void test_03_installLicence() throws Exception {
    R wrong = call("PUT", "/api/licence", acme, Json.obj("licence", TestKeys.licence(lic("GLOBEX", "global", 30, List.of("core"))))); status(400, wrong, "other org's licence"); eq("licence_wrong_organisation", wrong.err(), "code");
    String forged = TestKeys.sign("RFL1", lic("ACME", "nigeria", 30, List.of("core")), TestKeys.OTHER.getPrivate());
    status(400, call("PUT", "/api/licence", acme, Json.obj("licence", forged)), "forged licence");
    Map<String, Object> exp = lic("ACME", "nigeria", 30, List.of("core")); exp.put("expires_at", Instant.now().minus(Duration.ofDays(60)).toString());
    R ex = call("PUT", "/api/licence", acme, Json.obj("licence", TestKeys.licence(exp))); status(400, ex, "expired licence"); eq("licence_expired", ex.err(), "code");
    Map<String, Object> p = lic("ACME", "nigeria", 365, List.of("core", "in_house_workshop")); p.put("max_vehicles", 3); p.put("max_users", 5);
    R ok = call("PUT", "/api/licence", acme, Json.obj("licence", TestKeys.licence(p))); status(200, ok, "install"); eq("valid", ok.get("state"), "state");
    status(403, call("PUT", "/api/licence", login("ACME", "manager@acme.test"), Json.obj("licence", TestKeys.licence(p))), "only admin installs");
    R me = get("/api/me", acme); eq("[core, in_house_workshop]", me.get("modules"), "UI modules");
    R g = call("PUT", "/api/licence", globex, Json.obj("licence", TestKeys.licence(lic("GLOBEX", "global", 365, List.of("core")))));
    status(200, g, "globex licence");
  }

  public static void test_04_tenantSeparationThroughApi() throws Exception {
    R mine = get("/api/vehicles", acme); status(200, mine, "list"); eq(2, mine.list().size(), "ACME sees only its 2 vehicles");
    yes(mine.list().stream().noneMatch(v -> GLOBEX.equals(v.get("org_id"))), "no GLOBEX rows");
    eq(1, get("/api/vehicles", globex).list().size(), "GLOBEX sees only its vehicle");
    status(404, get("/api/vehicles/" + GLOBEX_V1, acme), "read other org's vehicle by id");
    status(404, call("PATCH", "/api/vehicles/" + GLOBEX_V1, acme, Json.obj("plate", "HACKED")), "update other org's vehicle");
    status(404, call("DELETE", "/api/vehicles/" + GLOBEX_V1, acme, null), "delete other org's vehicle");
    status(404, get("/api/vehicles/" + ACME_T1, globex), "GLOBEX reads ACME vehicle");
    // org_id in the body is ignored: the row lands in the caller's organisation
    R made = post("/api/vehicles", acme, Json.obj("plate", "EKY 777 ZZ", "org_id", GLOBEX)); status(201, made, "create");
    eq(ACME, made.get("org_id"), "org from token, not body");
    eq("HACKED".equals(get("/api/vehicles/" + GLOBEX_V1, globex).get("plate")), false, "GLOBEX vehicle unchanged");
    // a child row cannot point at another organisation's vehicle
    status(400, post("/api/fuel", acme, Json.obj("vehicle_id", GLOBEX_V1, "entry_date", "2026-12-01", "litres", 10, "amount", 9000)), "fuel on other org's vehicle");
  }

  public static void test_05_rowLevelSecurityInDatabase() throws Exception {
    try(Connection c = DriverManager.getConnection(testUrl, "robotik_app", "test-app-pw")){
      c.setAutoCommit(false);
      try(Statement s = c.createStatement(); ResultSet rs = s.executeQuery("SELECT count(*) FROM rf.vehicles")){ rs.next(); eq(0, rs.getInt(1), "no organisation set -> no rows"); }
      try(Statement s = c.createStatement()){
        s.execute("SELECT set_config('app.org_id', '" + ACME + "', true)");
        try(ResultSet rs = s.executeQuery("SELECT count(*), count(*) FILTER (WHERE org_id <> '" + ACME + "') FROM rf.vehicles")){ rs.next(); eq(3, rs.getInt(1), "ACME rows"); eq(0, rs.getInt(2), "only ACME"); }
        try(ResultSet rs = s.executeQuery("SELECT count(*) FROM rf.vehicles WHERE id = '" + GLOBEX_V1 + "'")){ rs.next(); eq(0, rs.getInt(1), "GLOBEX row invisible even by id"); }
        eq(0, s.executeUpdate("UPDATE rf.vehicles SET plate = 'X' WHERE id = '" + GLOBEX_V1 + "'"), "cannot update GLOBEX row");
        try{ s.execute("INSERT INTO rf.vehicles (org_id, plate) VALUES ('" + GLOBEX + "', 'SMUGGLED')"); throw new AssertionError("inserted a row for another organisation"); }
        catch(SQLException ex){ yes(ex.getMessage().contains("row-level security"), "refused by RLS: " + ex.getMessage()); }
      }
      c.rollback();
      try(Statement s = c.createStatement()){ s.execute("SELECT set_config('app.org_id', '" + ACME + "', true)");
        try{ s.execute("DELETE FROM rf.audit_log"); throw new AssertionError("app could delete audit log"); }catch(SQLException ex){ yes(true, "audit log protected"); } }
      c.rollback();
      try(Statement s = c.createStatement(); ResultSet rs = s.executeQuery("SELECT rolbypassrls OR rolsuper FROM pg_roles WHERE rolname = current_user")){ rs.next(); yes(!rs.getBoolean(1), "app role cannot bypass RLS"); }
    }
  }

  public static void test_06_vehicleLimitFromLicence() throws Exception {
    R r = post("/api/vehicles", acme, Json.obj("plate", "LIMIT 1")); status(402, r, "4th vehicle over licence limit 3"); eq("licence_limit", r.err(), "code");
  }

  public static void test_07_moduleNotLicensed() throws Exception {
    R t = get("/api/tracking/daily", acme); status(402, t, "tracking"); eq("module_not_licensed", t.err(), "code");
    status(402, get("/api/ai/proposals", acme), "ai"); status(402, get("/api/erp/postings", acme), "erp");
    status(402, get("/api/work-orders", globex), "GLOBEX has no in-house licence");
    status(402, call("PUT", "/api/settings/modules", acme, Json.obj("tracking", true, "drivers_informed_in_writing", true)), "cannot switch on unlicensed module");
  }

  public static void test_08_moduleSwitch() throws Exception {
    status(200, call("PUT", "/api/settings/modules", acme, Json.obj("in_house_workshop", false)), "switch off");
    clock.now = clock.now.plusSeconds(61);   // licence cache is 60 s; switches also clear it
    R r = get("/api/work-orders", acme); status(409, r, "switched off"); eq("module_switched_off", r.err(), "code");
    eq("[core]", get("/api/me", acme).get("modules"), "UI hides it");
    status(200, call("PUT", "/api/settings/modules", acme, Json.obj("in_house_workshop", true)), "switch on");
    status(200, get("/api/work-orders", acme), "back on");
  }

  public static void test_09_inHouseWorkOrderClearsGrounding() throws Exception {
    R chk = post("/api/checks", acme, Json.obj("vehicle_id", ACME_T1, "km", 184600, "items", Json.obj("Brakes", "Not OK"), "defects", "Brakes pulling left", "safety", true));
    status(201, chk, "failed check"); String checkId = (String) chk.get("id");
    Map<String, Object> v = get("/api/vehicles/" + ACME_T1, acme).map(); eq(true, v.get("grounded"), "grounded"); eq("offroad", v.get("status"), "offroad");
    R wo = post("/api/work-orders", acme, Json.obj("vehicle_id", ACME_T1, "check_id", checkId, "wtype", "Brakes", "complaint", "Brakes pulling left")); status(201, wo, "open job");
    String id = (String) wo.get("id"); eq("check", wo.get("source"), "source"); yes(String.valueOf(wo.get("wo_no")).startsWith("IJ-"), "job number");
    String mech = (String) get("/api/mechanics", acme).list().get(0).get("id"), part = (String) get("/api/parts", acme).list().get(0).get("id");
    status(200, post("/api/work-orders/" + id + "/labour", acme, Json.obj("mechanic_id", mech, "hours", 2)), "labour");
    status(200, post("/api/work-orders/" + id + "/parts", acme, Json.obj("part_id", part, "qty", 1)), "issue part");
    status(400, post("/api/work-orders/" + id + "/parts", acme, Json.obj("part_id", part, "qty", 99)), "not enough stock");
    status(200, post("/api/work-orders/" + id + "/outside", acme, Json.obj("vendor", "Robotik Fix", "cost", 5000, "description", "Disc skimming")), "outside work (Nigeria may use Robotik Fix)");
    status(400, post("/api/work-orders/" + id + "/sign-off", acme, Json.obj("reinspection_passed", true, "reinspection_note", "ok")), "sign-off before done");
    status(200, call("PATCH", "/api/work-orders/" + id, acme, Json.obj("status", "done", "work_done", "Replaced pads, skimmed discs")), "done");
    status(400, post("/api/work-orders/" + id + "/sign-off", acme, Json.obj()), "needs re-inspection");
    R failed = post("/api/work-orders/" + id + "/sign-off", acme, Json.obj("reinspection_passed", false, "reinspection_note", "still pulling")); status(409, failed, "failed re-inspection");
    eq(true, get("/api/vehicles/" + ACME_T1, acme).map().get("grounded"), "still grounded after failed re-inspection");
    status(200, call("PATCH", "/api/work-orders/" + id, acme, Json.obj("status", "done")), "done again");
    R so = post("/api/work-orders/" + id + "/sign-off", acme, Json.obj("reinspection_passed", true, "reinspection_note", "Road test OK, brakes even"));
    status(200, so, "sign-off"); eq("closed", so.get("status"), "closed");
    Map<?, ?> cost = (Map<?, ?>) so.get("cost");
    // labour 2 h x 4000 = 8000; overhead 15% = 1200; part 45000; outside 5000 => 59200
    eq(0, new BigDecimal("59200").compareTo(new BigDecimal(cost.get("total").toString())), "total cost " + cost);
    Map<?, ?> veh = (Map<?, ?>) so.get("vehicle"); eq(false, veh.get("grounded"), "grounding cleared"); eq("active", veh.get("status"), "back in service");
    List<Map<String, Object>> sr = get("/api/service-records?vehicle_id=" + ACME_T1, acme).list();
    yes(sr.stream().anyMatch(s -> "In-house".equals(s.get("vendor")) && new BigDecimal(s.get("cost").toString()).compareTo(new BigDecimal("59200")) == 0), "one In-house service record with full cost");
    eq(0, new BigDecimal("5").compareTo(new BigDecimal(get("/api/parts/" + part, acme).get("qty_on_hand").toString())), "stock reduced");
    R rep = get("/api/reports/costs?from=2000-01-01&to=2100-01-01", acme); status(200, rep, "cost report includes in-house");
    status(400, call("PATCH", "/api/work-orders/" + id, acme, Json.obj("bay", "Bay 2")), "closed job is locked");
  }

  public static void test_10_editionsAndCurrencies() throws Exception {
    status(400, post("/api/fuel", acme, Json.obj("vehicle_id", ACME_T1, "entry_date", "2026-12-01", "litres", 50, "amount", 40, "currency", "USD")), "Nigeria: NGN only");
    R f = post("/api/fuel", acme, Json.obj("vehicle_id", ACME_T1, "entry_date", "2026-12-01", "litres", 50, "amount", 48500, "payment_ref", "CARD-001"));
    status(201, f, "NGN fuel"); eq("NGN", f.get("currency"), "defaults to base currency");
    status(400, post("/api/fuel", globex, Json.obj("vehicle_id", GLOBEX_V1, "entry_date", "2026-12-01", "litres", 40, "amount", 6000, "currency", "KES")), "Global: foreign currency needs fx");
    R g = post("/api/fuel", globex, Json.obj("vehicle_id", GLOBEX_V1, "entry_date", "2026-12-01", "litres", 40, "amount", 6000, "currency", "KES", "fx_to_base", "0.0077"));
    status(201, g, "KES with rate"); eq("KES", g.get("currency"), "currency kept");
    status(400, post("/api/service-records", globex, Json.obj("vehicle_id", GLOBEX_V1, "service_date", "2026-12-01", "vendor", "Robotik Fix", "cost", 10)), "Global: no Robotik Fix vendor");
    R nj = post("/api/robotik/jobs", globex, Json.obj("vehicle_id", GLOBEX_V1, "complaint", "x")); status(404, nj, "Global: no send-a-job"); eq("not_in_edition", nj.err(), "code");
    R j = post("/api/robotik/jobs", acme, Json.obj("vehicle_id", ACME_T1, "complaint", "Gearbox noise", "contact_phone", "+2348000000000")); status(201, j, "send to Robotik Fix");
    Map<?, ?> shared = (Map<?, ?>) j.get("shared");
    eq("[complaint, contact_name, contact_phone, fleet, km, plate, vehicle]", new TreeSet<>(shared.keySet().stream().map(String::valueOf).toList()), "only the minimum is shared");
  }

  public static void test_11_rolesAndUsers() throws Exception {
    R u = post("/api/users", acme, Json.obj("email", "viewer@acme.test", "name", "Vic Viewer", "role", "viewer", "password", "Viewer-Pass-1")); status(201, u, "add viewer");
    String viewer = (String) post("/api/auth/login", null, Json.obj("company", "ACME", "email", "viewer@acme.test", "password", "Viewer-Pass-1")).get("token");
    status(200, get("/api/vehicles", viewer), "viewer reads");
    status(403, post("/api/vehicles", viewer, Json.obj("plate", "V 1")), "viewer cannot write");
    status(403, get("/api/users", viewer), "viewer cannot list users");
    status(400, post("/api/users", acme, Json.obj("email", "weak@acme.test", "name", "W", "role", "viewer", "password", "short")), "weak password refused");
    status(200, call("PATCH", "/api/users/" + u.get("id"), acme, Json.obj("active", false)), "deactivate");
    status(401, get("/api/vehicles", viewer), "deactivated user's token stops working");
  }

  public static void test_12_ndpaExportErasureAudit() throws Exception {
    String drv = "11111111-0000-0000-0001-000000000001";
    status(201, post("/api/privacy/consents", acme, Json.obj("subject_type", "driver", "subject_id", drv, "purpose", "whatsapp_alerts", "granted", true, "notice_version", "2026-12")), "consent");
    R ex = get("/api/privacy/subject/driver/" + drv + "/export", acme); status(200, ex, "subject export");
    eq("Tunde Bakare", ((Map<?, ?>) ex.get("subject")).get("name"), "export has the person");
    status(404, get("/api/privacy/subject/driver/" + drv + "/export", globex), "other org cannot export ACME driver");
    status(200, post("/api/privacy/subject/driver/" + drv + "/erase", acme, Json.obj("reason", "Left company, asked for erasure")), "erase");
    Map<String, Object> d = get("/api/drivers/" + drv, acme).map();
    yes(String.valueOf(d.get("name")).startsWith("Former driver"), "name anonymised"); eq(null, d.get("phone"), "phone gone"); eq(null, d.get("licence_no"), "licence gone");
    List<Map<String, Object>> audit = get("/api/audit?entity=drivers&entity_id=" + drv, acme).list();
    yes(audit.stream().anyMatch(a -> "UPDATE".equals(a.get("action")) && String.valueOf(a.get("fields")).contains("phone")), "audit shows changed field names");
    yes(audit.stream().noneMatch(a -> String.valueOf(a).contains("+2348030000001")), "audit holds no personal values");
    status(400, call("PUT", "/api/privacy/retention", acme, Json.obj("audit_log", 30)), "audit kept at least a year");
    status(200, call("PUT", "/api/privacy/retention", acme, Json.obj("tracking_daily", 90, "notifications", 180)), "retention set");
  }

  public static void test_13_firstRunSetup() throws Exception {
    Map<String, Object> body = Json.obj("code", "NEWCO", "name", "New Co", "edition", "global", "base_currency", "EUR", "admin_email", "boss@newco.test", "admin_name", "Boss", "admin_password", "Newco-Pass-123");
    status(403, call("POST", "/api/setup/organisation", null, body), "no setup token");
    HttpResponse<String> r = HTTP.send(HttpRequest.newBuilder(URI.create(base + "/api/setup/organisation")).header("X-Setup-Token", "setup-test-token")
        .POST(HttpRequest.BodyPublishers.ofString(Json.write(body))).build(), HttpResponse.BodyHandlers.ofString());
    eq(201, r.statusCode(), "setup " + r.body());
    String t = (String) post("/api/auth/login", null, Json.obj("company", "NEWCO", "email", "boss@newco.test", "password", "Newco-Pass-123")).get("token");
    eq(0, get("/api/vehicles", t).status() == 402 ? 0 : 1, "new org has no licence yet");
    eq("NEWCO", ((Map<?, ?>) get("/api/me", t).get("organisation")).get("code"), "own org");
  }

  /** Runs last: moves the server clock forward. */
  public static void test_99_expiryGraceThenLocked() throws Exception {
    clock.now = clock.now.plus(Duration.ofDays(370));            // 365-day licence + 5 days: grace (14 days)
    acme = login("ACME", "admin@acme.test");
    status(200, get("/api/vehicles", acme), "grace period still works");
    eq("grace", get("/api/licence", acme).get("state"), "grace state");
    clock.now = clock.now.plus(Duration.ofDays(20));             // grace over
    acme = login("ACME", "admin@acme.test");
    R r = get("/api/vehicles", acme); status(402, r, "expired"); eq("licence_expired", r.err(), "code");
    status(402, get("/api/work-orders", acme), "modules locked too");
    status(200, get("/api/licence", acme), "admin still sees licence screen");
    status(200, get("/api/privacy/org-export", acme), "data export still works");
    Map<String, Object> p = lic("ACME", "nigeria", 365, List.of("core")); p.put("issued_at", clock.now.minus(Duration.ofDays(1)).toString()); p.put("expires_at", clock.now.plus(Duration.ofDays(365)).toString());
    status(200, call("PUT", "/api/licence", acme, Json.obj("licence", TestKeys.licence(p))), "renewal");
    status(200, get("/api/vehicles", acme), "renewed licence unlocks");
    status(402, get("/api/work-orders", acme), "renewal without in-house module locks it");
  }
}
