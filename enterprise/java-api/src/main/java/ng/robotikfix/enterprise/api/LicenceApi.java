package ng.robotikfix.enterprise.api;

import ng.robotikfix.enterprise.Json;
import ng.robotikfix.enterprise.http.Req;
import ng.robotikfix.enterprise.http.Server;
import ng.robotikfix.enterprise.licence.Licence;
import ng.robotikfix.enterprise.licence.LicenceStatus;

import java.util.*;

/** Licence status (admin screen), install / renew, and Robotik Fix revocation lists. Works even when the licence has lapsed. */
public final class LicenceApi {
  private final Ctx x;
  public LicenceApi(Ctx x){ this.x = x; }

  public void register(Server s){
    s.get("/api/licence", this::status).roles("admin", "manager", "finance", "viewer");
    s.put("/api/licence", r -> x.licences().install(r.user, r.need("licence")).toJson()).roles("admin");
    s.put("/api/licence/revocations", r -> Json.obj("added", x.licences().installRevocations(r.user, r.need("revocations")))).roles("admin");
    s.get("/api/licence/history", r -> x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> tx.list(
        "SELECT licence_id, issued_at, expires_at, installed_at, active, payload->'modules' AS modules FROM licences ORDER BY installed_at DESC"))).roles("admin");
  }

  Object status(Req r){
    LicenceStatus st = x.licences().status(r.user.orgId());
    Map<String, Object> out = st.toJson();
    Map<String, Object> usage = x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> Json.obj(
        "users", tx.scalar("SELECT count(*) FROM app_users WHERE active"),
        "vehicles", tx.scalar("SELECT count(*) FROM vehicles WHERE status <> 'sold'"),
        "last_checkin_at", tx.scalar("SELECT last_checkin_at FROM licence_state")));
    out.put("usage", usage);
    List<Map<String, Object>> mods = new ArrayList<>(); Map<String, Object> sw = x.licences().orgModules(r.user.orgId());
    for(String m : Licence.ALL_MODULES) mods.add(Json.obj("module", m, "licensed", st.entitled(m), "switchable", Licence.SWITCHABLE.contains(m),
        "switched_on", !Licence.SWITCHABLE.contains(m) || Boolean.TRUE.equals(sw.get(m))));
    out.put("module_list", mods);
    out.put("server_public_keys", x.licences().verifier().keyCount());
    return out;
  }
}
