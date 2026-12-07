package ng.robotikfix.enterprise.api;

import ng.robotikfix.enterprise.Json;
import ng.robotikfix.enterprise.auth.Passwords;
import ng.robotikfix.enterprise.auth.Principal;
import ng.robotikfix.enterprise.http.ApiException;
import ng.robotikfix.enterprise.http.Req;
import ng.robotikfix.enterprise.http.Server;
import ng.robotikfix.enterprise.licence.Licence;
import ng.robotikfix.enterprise.licence.LicenceStatus;

import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** Company login (company code + email + password), the signed-in user's profile, users, module switches, first-run setup. */
public final class AuthApi {
  private final Ctx x;
  public AuthApi(Ctx x){ this.x = x; }
  private static final String DUMMY = Passwords.hash("not-a-real-password-0");

  public void register(Server s){
    s.post("/api/auth/login", this::login).open();
    s.get("/api/me", this::me);
    s.post("/api/me/password", this::changePassword);
    s.post("/api/setup/organisation", this::setup).open();

    // users: admin only; adding one respects the licence's user limit
    s.get("/api/users", r -> x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> tx.list(
        "SELECT id, email, name, phone, role, active, driver_id, mechanic_id, last_login_at, locked_until, created_at FROM app_users ORDER BY name"))).roles("admin").module("core");
    s.post("/api/users", this::addUser).roles("admin").module("core");
    s.patch("/api/users/{id}", this::editUser).roles("admin").module("core");
    // module switches and settings (in-house rates, tracking level, reminder lead times)
    s.put("/api/settings/modules", this::setModules).roles("admin");
    s.put("/api/settings", this::setSettings).roles("admin").module("core");
  }

  Object login(Req r){
    String code = r.need("company"), email = r.need("email"), pw = r.need("password");
    Map<String, Object> u = x.db().noOrg(tx -> tx.one("SELECT * FROM rf.auth_lookup(?, ?)", code, email));
    Instant now = x.clock().instant();
    if(u == null){ Passwords.verify(pw, DUMMY); throw new ApiException(401, "bad_login", "Company code, email or password is wrong."); }
    UUID uid = UUID.fromString((String) u.get("user_id")), org = UUID.fromString((String) u.get("org_id"));
    if(u.get("locked_until") != null && Instant.parse((String) u.get("locked_until")).isAfter(now))
      throw new ApiException(429, "locked", "Too many wrong passwords. Try again after " + u.get("locked_until") + " or ask your admin to unlock the account.");
    boolean ok = Passwords.verify(pw, (String) u.get("password_hash"));
    if(!ok){
      x.db().inOrg(org, uid, "user", tx -> { tx.exec("UPDATE app_users SET failed_logins = failed_logins + 1, locked_until = CASE WHEN failed_logins + 1 >= 5 THEN ?::timestamptz ELSE locked_until END WHERE id = ?::uuid",
          now.plus(15, ChronoUnit.MINUTES), uid);
        tx.exec("UPDATE app_users SET failed_logins = 0 WHERE id = ?::uuid AND failed_logins >= 5", uid);
        tx.exec("INSERT INTO audit_log (org_id, actor_user_id, action, entity, entity_id, detail) VALUES (?::uuid, ?::uuid, 'LOGIN_FAILED', 'app_users', ?, ?::jsonb)", org, uid, uid.toString(), Json.obj("ip", r.ip));
        return null; });
      throw new ApiException(401, "bad_login", "Company code, email or password is wrong.");
    }
    if(!Boolean.TRUE.equals(u.get("active")) || !"active".equals(u.get("org_status"))) throw new ApiException(403, "inactive", "This account is not active. Ask your admin.");
    x.db().inOrg(org, uid, "user", tx -> { tx.exec("UPDATE app_users SET failed_logins = 0, locked_until = null, last_login_at = now() WHERE id = ?::uuid", uid);
      tx.exec("INSERT INTO audit_log (org_id, actor_user_id, action, entity, entity_id, detail) VALUES (?::uuid, ?::uuid, 'LOGIN', 'app_users', ?, ?::jsonb)", org, uid, uid.toString(), Json.obj("ip", r.ip));
      return null; });
    Principal p = new Principal(uid, org, code.trim().toUpperCase(Locale.ROOT), (String) u.get("role"), (String) u.get("name"));
    return Json.obj("token", x.jwt().issue(p), "expires_in", x.jwt().ttlSeconds(), "role", p.role(), "name", p.name());
  }

  Object me(Req r){
    Principal p = r.user;
    Map<String, Object> org = x.db().inOrg(p.orgId(), p.userId(), "user", Ctx::org);
    LicenceStatus st = x.licences().status(p.orgId());
    boolean nigeriaFleet = "fleet".equals(org.get("product")) && "nigeria".equals(org.get("edition"));
    return Json.obj("user", Json.obj("id", p.userId().toString(), "name", p.name(), "role", p.role()),
        "organisation", Json.obj("id", org.get("id"), "code", org.get("code"), "name", org.get("name"), "product", org.get("product"), "edition", org.get("edition"),
            "base_currency", org.get("base_currency"), "multi_currency", "global".equals(org.get("edition")),
            "robotik_link", nigeriaFleet && Boolean.TRUE.equals(org.get("robotik_link")), "module_switches", org.get("modules"), "settings", org.get("settings")),
        "licence", st.toJson(),
        "modules", x.licences().activeModules(p.orgId()));
  }

  Object changePassword(Req r){
    String old = r.need("old_password"), nw = r.need("new_password"); String weak = Passwords.weakness(nw); if(weak != null) throw ApiException.bad(weak);
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      String h = (String) tx.scalar("SELECT password_hash FROM app_users WHERE id = ?::uuid", r.user.userId());
      if(!Passwords.verify(old, h)) throw new ApiException(400, "bad_password", "The current password is wrong.");
      tx.exec("UPDATE app_users SET password_hash = ? WHERE id = ?::uuid", Passwords.hash(nw), r.user.userId()); return Json.obj("ok", true); });
  }

  /** First-run: creates an organisation and its first admin. Works only when ROBOTIK_SETUP_TOKEN is set and matches. */
  Object setup(Req r){
    String want = x.cfg().setupToken(), got = r.header("x-setup-token");
    if(want == null || want.isEmpty()) throw new ApiException(404, "not_found", "Setup is switched off on this server (ROBOTIK_SETUP_TOKEN is not set).");
    if(got == null || !MessageDigest.isEqual(want.getBytes(StandardCharsets.UTF_8), got.getBytes(StandardCharsets.UTF_8))) throw new ApiException(403, "forbidden", "Wrong setup token.");
    String code = r.need("code").toUpperCase(Locale.ROOT), name = r.need("name"), edition = Optional.ofNullable(r.str("edition")).orElse("nigeria"), product = Optional.ofNullable(r.str("product")).orElse("fleet");
    String email = r.need("admin_email"), adminName = r.need("admin_name"), pw = r.need("admin_password"); String weak = Passwords.weakness(pw); if(weak != null) throw ApiException.bad(weak);
    String cur = Optional.ofNullable(r.str("base_currency")).orElse("nigeria".equals(edition) ? "NGN" : "USD").toUpperCase(Locale.ROOT);
    if("nigeria".equals(edition) && !"NGN".equals(cur)) throw ApiException.bad("The Nigeria edition uses NGN.");
    UUID org = UUID.randomUUID(), admin = UUID.randomUUID();
    x.db().inOrg(org, admin, "system", tx -> {
      tx.exec("INSERT INTO organisations (id, code, name, product, edition, base_currency, country, timezone, robotik_link) VALUES (?::uuid, ?, ?, ?, ?, ?, ?, ?, ?::boolean)",
          org, code, name, product, edition, cur, Optional.ofNullable(r.str("country")).orElse("nigeria".equals(edition) ? "NG" : "GB"),
          Optional.ofNullable(r.str("timezone")).orElse("nigeria".equals(edition) ? "Africa/Lagos" : "UTC"), "nigeria".equals(edition) && "fleet".equals(product));
      tx.exec("INSERT INTO app_users (id, org_id, email, name, role, password_hash) VALUES (?::uuid, ?::uuid, ?, ?, 'admin', ?)", admin, org, email, adminName, Passwords.hash(pw));
      tx.exec("INSERT INTO licence_state (org_id) VALUES (?::uuid)", org);
      return null; });
    return new Server.Status(201, Json.obj("organisation_id", org.toString(), "code", code, "admin_user_id", admin.toString(),
        "next", "Sign in, then install the licence from Robotik Fix in Setup → Licence."));
  }

  static final Set<String> ROLES = Set.of("admin", "manager", "finance", "mechanic", "driver", "viewer");
  Object addUser(Req r){
    String email = r.need("email"), name = r.need("name"), role = r.need("role"), pw = r.need("password");
    if(!ROLES.contains(role)) throw ApiException.bad("Role must be one of " + ROLES + ".");
    String weak = Passwords.weakness(pw); if(weak != null) throw ApiException.bad(weak);
    return new Server.Status(201, x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      x.licences().checkLimit(tx, r.user.orgId(), "users");
      return tx.one("INSERT INTO app_users (org_id, email, name, phone, role, password_hash, driver_id, mechanic_id) VALUES (?::uuid, ?, ?, ?, ?, ?, ?::uuid, ?::uuid) RETURNING id, email, name, role, active",
          r.user.orgId(), email, name, r.str("phone"), role, Passwords.hash(pw), r.str("driver_id"), r.str("mechanic_id")); }));
  }
  Object editUser(Req r){
    UUID id = r.id();
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      Map<String, Object> u = tx.one("SELECT id, active FROM app_users WHERE id = ?::uuid", id); if(u == null) throw ApiException.notFound();
      Map<String, Object> b = r.body();
      if(b.containsKey("role")){ String role = r.need("role"); if(!ROLES.contains(role)) throw ApiException.bad("Unknown role."); if(id.equals(r.user.userId()) && !"admin".equals(role)) throw ApiException.bad("You cannot remove your own admin role.");
        tx.exec("UPDATE app_users SET role = ? WHERE id = ?::uuid", role, id); }
      if(b.containsKey("active")){ boolean a = r.bool("active"); if(!a && id.equals(r.user.userId())) throw ApiException.bad("You cannot switch off your own account.");
        if(a && !Boolean.TRUE.equals(u.get("active"))) x.licences().checkLimit(tx, r.user.orgId(), "users");
        tx.exec("UPDATE app_users SET active = ?::boolean WHERE id = ?::uuid", a, id); }
      if(b.containsKey("password")){ String pw = r.need("password"), weak = Passwords.weakness(pw); if(weak != null) throw ApiException.bad(weak);
        tx.exec("UPDATE app_users SET password_hash = ?, failed_logins = 0, locked_until = null WHERE id = ?::uuid", Passwords.hash(pw), id); }
      if(b.containsKey("unlock")) tx.exec("UPDATE app_users SET failed_logins = 0, locked_until = null WHERE id = ?::uuid", id);
      for(String f : List.of("name", "phone")) if(b.containsKey(f)) tx.exec("UPDATE app_users SET " + f + " = ? WHERE id = ?::uuid", r.str(f), id);
      for(String f : List.of("driver_id", "mechanic_id")) if(b.containsKey(f)) tx.exec("UPDATE app_users SET " + f + " = ?::uuid WHERE id = ?::uuid", r.str(f), id);
      return tx.one("SELECT id, email, name, phone, role, active, driver_id, mechanic_id FROM app_users WHERE id = ?::uuid", id);
    });
  }

  @SuppressWarnings("unchecked")
  Object setModules(Req r){
    LicenceStatus st = x.licences().status(r.user.orgId());
    Map<String, Object> want = r.body(); Map<String, Object> out = new LinkedHashMap<>();
    for(Map.Entry<String, Object> e : want.entrySet()){
      if(!Licence.SWITCHABLE.contains(e.getKey())) throw ApiException.bad("Unknown module '" + e.getKey() + "'. Switchable: " + Licence.SWITCHABLE);
      boolean on = Boolean.TRUE.equals(e.getValue());
      if(on && !st.entitled(e.getKey())) throw new ApiException(402, "module_not_licensed", "Your licence does not include '" + e.getKey() + "'.", Json.obj("module", e.getKey()));
      if(on && "tracking".equals(e.getKey()) && !Boolean.TRUE.equals(want.get("drivers_informed_in_writing")) && !"drivers_informed_in_writing".equals(e.getKey()))
        throw ApiException.bad("Before switching tracking on, confirm that drivers have been told in writing (NDPA): send \"drivers_informed_in_writing\": true.");
      out.put(e.getKey(), on);
    }
    out.remove("drivers_informed_in_writing");
    Object res = x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      tx.exec("UPDATE organisations SET modules = modules || ?::jsonb", out);
      Ctx.audit(tx, r.user, "MODULES", "organisations", r.user.orgId(), out);
      return tx.scalar("SELECT modules FROM organisations");
    });
    x.licences().forget(r.user.orgId());
    return Json.obj("module_switches", res, "modules", x.licences().activeModules(r.user.orgId()));
  }
  Object setSettings(Req r){
    Map<String, Object> b = r.body();
    for(String k : b.keySet()) if(!Set.of("inhouse", "tracking", "reminders", "approvals", "reports").contains(k)) throw ApiException.bad("Unknown setting group '" + k + "'.");
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> { tx.exec("UPDATE organisations SET settings = settings || ?::jsonb", b); return tx.scalar("SELECT settings FROM organisations"); });
  }
}
