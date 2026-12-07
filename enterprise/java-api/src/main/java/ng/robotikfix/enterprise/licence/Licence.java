package ng.robotikfix.enterprise.licence;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.*;

/** A verified licence payload. */
public record Licence(String lid, String kid, String orgCode, String orgId, String orgName, String product, String edition,
                      Instant issuedAt, Instant notBefore, Instant expiresAt, int graceDays, Integer maxUsers, Integer maxVehicles,
                      Set<String> modules, String checkinUrl, int offlineGraceDays, Map<String, Object> raw) {

  /** Modules a licence can grant. "core" is the base Fleet / Workshop system. "logistics" is a placeholder (not built yet). */
  public static final List<String> ALL_MODULES = List.of("core", "in_house_workshop", "tracking", "ai", "logistics", "erp_connector");
  /** Optional modules also need the organisation's own switch (Setup) to be on. */
  public static final Set<String> SWITCHABLE = Set.of("in_house_workshop", "tracking", "ai", "logistics", "erp_connector");

  @SuppressWarnings("unchecked")
  public static Licence of(Map<String, Object> p) throws LicenceVerifier.Invalid {
    try{
      Object v = p.get("v"); if(v == null || ((BigDecimal) v).intValue() != 1) throw new LicenceVerifier.Invalid("Unsupported licence version.");
      Set<String> mods = new LinkedHashSet<>();
      for(Object m : (List<Object>) p.getOrDefault("modules", List.of())){ String s = String.valueOf(m); if(ALL_MODULES.contains(s)) mods.add(s); }
      Map<String, Object> ci = (Map<String, Object>) p.get("checkin");
      return new Licence(req(p, "lid"), req(p, "kid"), req(p, "org_code").toUpperCase(Locale.ROOT), (String) p.get("org_id"), (String) p.get("org_name"),
          String.valueOf(p.getOrDefault("product", "fleet")), req(p, "edition"),
          Instant.parse(req(p, "issued_at")), p.get("not_before") == null ? null : Instant.parse((String) p.get("not_before")),
          Instant.parse(req(p, "expires_at")), intOr(p.get("grace_days"), 14), intOrNull(p.get("max_users")), intOrNull(p.get("max_vehicles")),
          Collections.unmodifiableSet(mods), ci == null ? null : (String) ci.get("url"), ci == null ? 0 : intOr(ci.get("offline_grace_days"), 7), p);
    }catch(LicenceVerifier.Invalid e){ throw e; }
    catch(RuntimeException e){ throw new LicenceVerifier.Invalid("The licence is incomplete: " + e.getMessage()); }
  }
  private static String req(Map<String, Object> p, String k){ Object v = p.get(k); if(v == null || v.toString().isBlank()) throw new IllegalArgumentException("missing " + k); return v.toString(); }
  private static int intOr(Object o, int d){ return o == null ? d : ((BigDecimal) o).intValue(); }
  private static Integer intOrNull(Object o){ return o == null ? null : ((BigDecimal) o).intValue(); }
}
