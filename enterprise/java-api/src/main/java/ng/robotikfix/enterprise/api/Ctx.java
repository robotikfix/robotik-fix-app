package ng.robotikfix.enterprise.api;

import ng.robotikfix.enterprise.Config;
import ng.robotikfix.enterprise.auth.Jwt;
import ng.robotikfix.enterprise.auth.Principal;
import ng.robotikfix.enterprise.db.Db;
import ng.robotikfix.enterprise.http.ApiException;
import ng.robotikfix.enterprise.licence.LicenceService;

import java.math.BigDecimal;
import java.sql.SQLException;
import java.time.Clock;
import java.util.Map;

/** Shared services for the API classes, plus edition / currency rules used by several tables. */
public record Ctx(Db db, LicenceService licences, Jwt jwt, Clock clock, Config cfg) {

  public static Map<String, Object> org(Db.Tx tx) throws SQLException {
    return tx.one("SELECT id, code, name, product, edition, base_currency, robotik_link, modules, settings FROM organisations");
  }

  /**
   * Money rules. Nigeria editions: amounts are in NGN only. Global editions: any ISO currency; a foreign currency needs
   * fx_to_base (the rate to the organisation's base currency on that day).
   */
  public static Crud.Hook currency(){
    return (tx, p, v, old) -> {
      if(old != null && !v.containsKey("currency") && !v.containsKey("fx_to_base")) return;
      Map<String, Object> o = org(tx); String base = (String) o.get("base_currency");
      String cur = v.get("currency") != null ? v.get("currency").toString().toUpperCase() : old != null ? (String) old.get("currency") : base;
      if(!cur.matches("[A-Z]{3}")) throw ApiException.bad("Currency must be a 3-letter ISO code such as NGN, USD, KES.");
      if("nigeria".equals(o.get("edition")) && !"NGN".equals(cur)) throw ApiException.bad("The Nigeria edition records amounts in NGN only. Use the Global edition for other currencies.");
      v.put("currency", cur);
      if(cur.equals(base)) v.put("fx_to_base", 1);
      else{
        Object fx = v.get("fx_to_base") != null ? v.get("fx_to_base") : old != null && cur.equals(old.get("currency")) ? old.get("fx_to_base") : null;
        if(fx == null || new BigDecimal(fx.toString()).signum() <= 0) throw ApiException.bad("Enter fx_to_base: the exchange rate from " + cur + " to " + base + ".");
        v.put("fx_to_base", fx);
      }
    };
  }
  public static Crud.Hook all(Crud.Hook... hooks){ return (tx, p, v, old) -> { for(Crud.Hook h : hooks) if(h != null) h.apply(tx, p, v, old); }; }

  /** Drivers may only record for themselves. */
  public static Crud.Hook ownDriver(){
    return (tx, p, v, old) -> {
      if(!p.is("driver")) return;
      Object d = tx.scalar("SELECT driver_id FROM app_users WHERE id = ?::uuid", p.userId());
      if(d == null) throw ApiException.forbidden("This sign-in is not linked to a driver record. Ask your fleet manager.");
      if(old != null) throw ApiException.forbidden("Drivers cannot change saved records.");
      v.put("driver_id", d);
    };
  }
  public static void audit(Db.Tx tx, Principal p, String action, String entity, Object id, Map<String, Object> detail) throws SQLException {
    tx.exec("INSERT INTO audit_log (org_id, actor_user_id, action, entity, entity_id, detail) VALUES (?::uuid, ?::uuid, ?, ?, ?, ?::jsonb)",
        p.orgId(), p.userId(), action, entity, id == null ? null : id.toString(), detail);
  }
}
