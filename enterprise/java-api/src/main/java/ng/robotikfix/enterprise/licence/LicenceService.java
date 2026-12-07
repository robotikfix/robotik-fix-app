package ng.robotikfix.enterprise.licence;

import ng.robotikfix.enterprise.Json;
import ng.robotikfix.enterprise.auth.Principal;
import ng.robotikfix.enterprise.db.Db;
import ng.robotikfix.enterprise.http.ApiException;

import java.math.BigDecimal;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.logging.Logger;

/** Licence state per organisation, enforced on the server for every licensed endpoint. */
public final class LicenceService {
  private static final Logger LOG = Logger.getLogger("robotik.licence");
  private final Db db; private final LicenceVerifier verifier; private final Clock clock;
  private final Map<UUID, Cached> cache = new ConcurrentHashMap<>();
  private final Set<UUID> checkinRunning = ConcurrentHashMap.newKeySet();
  private final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(10)).build();
  private record Cached(LicenceStatus status, Map<String, Object> orgModules, Instant at){}
  public static final String VERSION = "enterprise-0.1.0";

  public LicenceService(Db db, LicenceVerifier verifier, Clock clock){ this.db = db; this.verifier = verifier; this.clock = clock; }
  public LicenceVerifier verifier(){ return verifier; }
  public void forget(UUID orgId){ cache.remove(orgId); }

  public LicenceStatus status(UUID orgId){ return load(orgId).status(); }
  @SuppressWarnings("unchecked")
  public Map<String, Object> orgModules(UUID orgId){ return load(orgId).orgModules(); }

  @SuppressWarnings("unchecked")
  private Cached load(UUID orgId){
    Instant now = clock.instant();
    Cached c = cache.get(orgId);
    if(c != null && Duration.between(c.at(), now).abs().getSeconds() < 60) return c;
    c = db.inOrg(orgId, null, "system", tx -> {
      Map<String, Object> org = tx.one("SELECT id, code, edition, product, modules FROM organisations WHERE id = ?::uuid", orgId);
      if(org == null) throw ApiException.forbidden("Organisation not found.");
      Map<String, Object> st = tx.one("SELECT last_seen_at, last_checkin_at, revoked FROM licence_state WHERE org_id = ?::uuid", orgId);
      if(st == null){ tx.exec("INSERT INTO licence_state (org_id, last_seen_at) VALUES (?::uuid, ?::timestamptz) ON CONFLICT DO NOTHING", orgId, now); st = Json.obj("last_seen_at", now.toString(), "revoked", false); }
      Map<String, Object> lic = tx.one("SELECT token FROM licences WHERE org_id = ?::uuid AND active ORDER BY installed_at DESC LIMIT 1", orgId);
      Licence l = null; String invalid = null; Set<String> revokedIds = new HashSet<>();
      if(lic != null){
        try{ l = Licence.of(verifier.verify((String) lic.get("token"), "RFL1")); }catch(LicenceVerifier.Invalid e){ invalid = e.getMessage(); }
        if(l != null && tx.scalar("SELECT 1 FROM licence_revocations WHERE licence_id = ?", l.lid()) != null) revokedIds.add(l.lid());
      }
      Instant lastSeen = Instant.parse((String) st.get("last_seen_at"));
      LicenceStatus s = LicenceStatus.evaluate(l, invalid, new LicenceStatus.Facts((String) org.get("code"), (String) org.get("id"), (String) org.get("edition"), (String) org.get("product"),
          lastSeen, st.get("last_checkin_at") == null ? null : Instant.parse((String) st.get("last_checkin_at")), Boolean.TRUE.equals(st.get("revoked")), revokedIds), now);
      if(now.isAfter(lastSeen.plus(Duration.ofHours(1)))) tx.exec("UPDATE licence_state SET last_seen_at = ?::timestamptz WHERE org_id = ?::uuid", now, orgId);
      Map<String, Object> mods = org.get("modules") instanceof Map ? (Map<String, Object>) org.get("modules") : Map.of();
      return new Cached(s, mods, now);
    });
    cache.put(orgId, c);
    LicenceStatus s = c.status();
    if(s.licence() != null && s.licence().checkinUrl() != null && (s.usable() || LicenceStatus.CHECKIN_OVERDUE.equals(s.state()))) maybeCheckin(orgId, s.licence(), LicenceStatus.CHECKIN_OVERDUE.equals(s.state()));
    return c;
  }

  /** Throws a clear error unless the organisation may use this module now. */
  public void requireModule(Principal p, String module){
    LicenceStatus s = status(p.orgId());
    if(!s.usable()) throw new ApiException(402, "licence_" + s.state(), s.message(), Json.obj("licence_state", s.state()));
    if(!s.entitled(module)) throw new ApiException(402, "module_not_licensed", "Your licence does not include the '" + module + "' module. Contact Robotik Fix to add it.", Json.obj("module", module));
    if(Licence.SWITCHABLE.contains(module) && !Boolean.TRUE.equals(orgModules(p.orgId()).get(module)))
      throw new ApiException(409, "module_switched_off", "The '" + module + "' module is licensed but switched off for this organisation. An admin can switch it on in Setup → Modules.", Json.obj("module", module));
  }
  /** Modules this organisation can use right now (licensed AND switched on) — the UI shows only these. */
  public List<String> activeModules(UUID orgId){
    LicenceStatus s = status(orgId); List<String> out = new ArrayList<>();
    if(!s.usable() || s.licence() == null || !s.licence().modules().contains("core")) return out;
    Map<String, Object> sw = orgModules(orgId);
    for(String m : s.licence().modules()) if(!Licence.SWITCHABLE.contains(m) || Boolean.TRUE.equals(sw.get(m))) out.add(m);
    return out;
  }

  /** Called in the same transaction that adds a user / vehicle. */
  public void checkLimit(Db.Tx tx, UUID orgId, String what) throws SQLException {
    LicenceStatus s = status(orgId); if(s.licence() == null) return;
    Integer max = "users".equals(what) ? s.licence().maxUsers() : s.licence().maxVehicles(); if(max == null) return;
    String sql = "users".equals(what) ? "SELECT count(*) FROM app_users WHERE active" : "SELECT count(*) FROM vehicles WHERE status <> 'sold'";
    long n = ((Number) tx.scalar(sql)).longValue();
    if(n >= max) throw new ApiException(402, "licence_limit", "Your licence allows " + max + " " + what + " and you have " + n + ". Ask Robotik Fix to raise the limit.", Json.obj("limit", max, "count", n, "what", what));
  }

  /** Installs a licence file for the signed-in admin's organisation. */
  public LicenceStatus install(Principal p, String token){
    Licence l;
    try{ l = Licence.of(verifier.verify(token, "RFL1")); }catch(LicenceVerifier.Invalid e){ throw new ApiException(400, "licence_invalid", e.getMessage()); }
    Instant now = clock.instant();
    final Licence lic = l;
    db.inOrg(p.orgId(), p.userId(), "user", tx -> {
      Map<String, Object> org = tx.one("SELECT id, code, edition, product FROM organisations WHERE id = ?::uuid", p.orgId());
      boolean revoked = tx.scalar("SELECT 1 FROM licence_revocations WHERE licence_id = ?", lic.lid()) != null;
      LicenceStatus s = LicenceStatus.evaluate(lic, null, new LicenceStatus.Facts((String) org.get("code"), (String) org.get("id"), (String) org.get("edition"), (String) org.get("product"),
          null, now, revoked, Set.of()), now);
      if(!s.usable()) throw new ApiException(400, "licence_" + s.state(), s.message());
      tx.exec("UPDATE licences SET active = false WHERE active");
      tx.exec("INSERT INTO licences (org_id, licence_id, token, payload, issued_at, expires_at, installed_by) VALUES (?::uuid, ?, ?, ?::jsonb, ?::timestamptz, ?::timestamptz, ?::uuid) "
          + "ON CONFLICT (org_id, licence_id) DO UPDATE SET token = EXCLUDED.token, payload = EXCLUDED.payload, active = true, installed_at = now(), installed_by = EXCLUDED.installed_by",
          p.orgId(), lic.lid(), token.trim(), lic.raw(), lic.issuedAt(), lic.expiresAt(), p.userId());
      tx.exec("INSERT INTO licence_state (org_id, last_seen_at, last_checkin_at) VALUES (?::uuid, ?::timestamptz, ?::timestamptz) ON CONFLICT (org_id) DO UPDATE SET revoked = false, revoked_reason = null, last_checkin_at = EXCLUDED.last_checkin_at",
          p.orgId(), now, now);
      tx.exec("INSERT INTO audit_log (org_id, actor_user_id, action, entity, entity_id, detail) VALUES (?::uuid, ?::uuid, 'LICENCE_INSTALL', 'licences', ?, ?::jsonb)",
          p.orgId(), p.userId(), lic.lid(), Json.obj("expires_at", lic.expiresAt().toString(), "modules", new ArrayList<>(lic.modules())));
      return null;
    });
    forget(p.orgId());
    return status(p.orgId());
  }

  /** Installs a signed revocation list (RFV1) from Robotik Fix. Applies to every organisation on this server. */
  @SuppressWarnings("unchecked")
  public int installRevocations(Principal p, String token){
    Map<String, Object> pl;
    try{ pl = verifier.verify(token, "RFV1"); }catch(LicenceVerifier.Invalid e){ throw new ApiException(400, "revocation_invalid", e.getMessage()); }
    List<Object> list = (List<Object>) pl.getOrDefault("revoked", List.of());
    int n = db.inOrg(p.orgId(), p.userId(), "user", tx -> {
      int k = 0;
      for(Object o : list){ Map<String, Object> r = (Map<String, Object>) o;
        k += tx.exec("INSERT INTO licence_revocations (licence_id, reason) VALUES (?, ?) ON CONFLICT DO NOTHING", r.get("lid"), r.get("reason")); }
      tx.exec("INSERT INTO audit_log (org_id, actor_user_id, action, entity, detail) VALUES (?::uuid, ?::uuid, 'LICENCE_REVOCATIONS', 'licence_revocations', ?::jsonb)", p.orgId(), p.userId(), Json.obj("entries", list.size()));
      return k;
    });
    cache.clear();
    return n;
  }

  // ---------- optional online check-in (only when the licence names a check-in URL) ----------
  private void maybeCheckin(UUID orgId, Licence l, boolean overdue){
    Instant last = lastCheckin(orgId);
    if(!overdue && last != null && Duration.between(last, clock.instant()).toHours() < 24) return;
    if(!checkinRunning.add(orgId)) return;
    Runnable r = () -> { try{ checkin(orgId, l); }catch(Exception e){ LOG.warning("Licence check-in failed: " + e.getMessage()); } finally{ checkinRunning.remove(orgId); } };
    if(overdue) r.run(); else Thread.ofVirtual().start(r);
  }
  private Instant lastCheckin(UUID orgId){
    Object v = db.inOrg(orgId, null, "system", tx -> tx.scalar("SELECT last_checkin_at FROM licence_state WHERE org_id = ?::uuid", orgId));
    return v == null ? null : Instant.parse((String) v);
  }
  /** Posts counts (no personal data) and accepts only an answer signed by Robotik Fix (RFC1). */
  public boolean checkin(UUID orgId, Licence l) throws Exception {
    Map<String, Object> counts = db.inOrg(orgId, null, "system", tx -> Json.obj(
        "users", tx.scalar("SELECT count(*) FROM app_users WHERE active"), "vehicles", tx.scalar("SELECT count(*) FROM vehicles WHERE status <> 'sold'")));
    Map<String, Object> body = Json.obj("lid", l.lid(), "org_code", l.orgCode(), "version", VERSION);
    body.putAll(counts);
    HttpResponse<String> res = http.send(HttpRequest.newBuilder(URI.create(l.checkinUrl())).timeout(Duration.ofSeconds(15))
        .header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofString(Json.write(body))).build(), HttpResponse.BodyHandlers.ofString());
    if(res.statusCode() != 200) throw new IllegalStateException("licence service answered " + res.statusCode());
    return applyCheckinAnswer(orgId, l, res.body().trim());
  }
  public boolean applyCheckinAnswer(UUID orgId, Licence l, String answer) throws LicenceVerifier.Invalid {
    Map<String, Object> a = verifier.verify(answer, "RFC1");
    if(!l.lid().equals(a.get("lid"))) throw new LicenceVerifier.Invalid("Check-in answer is for another licence.");
    Instant at = Instant.parse((String) a.get("at")), now = clock.instant();
    if(Duration.between(at, now).abs().toHours() > 48) throw new LicenceVerifier.Invalid("Check-in answer is too old or from the future.");
    boolean revoked = Boolean.TRUE.equals(a.get("revoked"));
    db.inOrg(orgId, null, "system", tx -> tx.exec("UPDATE licence_state SET last_checkin_at = ?::timestamptz, revoked = ?::boolean, revoked_reason = ? WHERE org_id = ?::uuid",
        now, revoked, a.get("reason"), orgId));
    forget(orgId);
    return !revoked;
  }
  public static int asInt(Object o){ return o instanceof BigDecimal b ? b.intValue() : o instanceof Number n ? n.intValue() : Integer.parseInt(String.valueOf(o)); }
}
