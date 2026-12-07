package ng.robotikfix.enterprise.api;

import ng.robotikfix.enterprise.auth.Principal;
import ng.robotikfix.enterprise.db.Db;
import ng.robotikfix.enterprise.http.ApiException;
import ng.robotikfix.enterprise.http.Req;
import ng.robotikfix.enterprise.http.Server;

import java.math.BigDecimal;
import java.sql.SQLException;
import java.util.*;

/**
 * Generic list / read / create / update / delete for one table, with a column whitelist and SQL casts per column.
 * org_id always comes from the signed-in user (never from the request body); row-level security double-checks it.
 */
public final class Crud {
  public enum T { TEXT("text"), INT("int"), NUM("numeric"), DATE("date"), TS("timestamptz"), BOOL("boolean"), UUID("uuid"), JSON("jsonb"), UUIDS("uuid[]"), TEXTS("text[]"), CUR("char(3)");
    final String cast; T(String c){ cast = c; } }
  public interface Hook { void apply(Db.Tx tx, Principal p, Map<String, Object> values, Map<String, Object> existing) throws SQLException; }

  final String table, path, module; final LinkedHashMap<String, T> cols = new LinkedHashMap<>();
  final Set<String> required = new HashSet<>(), hidden = new HashSet<>(); String order = "created_at DESC";
  String[] readRoles = {"admin", "manager", "finance", "viewer", "mechanic", "driver"}, writeRoles = {"admin", "manager"};
  Hook before; String readFrom;

  public Crud(String path, String table, String module){ this.path = path; this.table = table; this.module = module; this.readFrom = table; }
  public Crud col(String name, T type){ cols.put(name, type); return this; }
  public Crud req(String... names){ required.addAll(Arrays.asList(names)); return this; }
  public Crud hide(String... names){ hidden.addAll(Arrays.asList(names)); return this; }
  public Crud order(String o){ order = o; return this; }
  public Crud read(String... r){ readRoles = r; return this; }
  public Crud write(String... r){ writeRoles = r; return this; }
  public Crud before(Hook h){ before = h; return this; }
  /** Read rows from a view (e.g. vehicle_status_v) instead of the table. */
  public Crud readFrom(String view){ readFrom = view; return this; }

  public void register(Server s, Db db){
    s.get("/api/" + path, r -> list(db, r)).roles(readRoles).module(module);
    s.get("/api/" + path + "/{id}", r -> get(db, r)).roles(readRoles).module(module);
    s.post("/api/" + path, r -> create(db, r)).roles(writeRoles).module(module);
    s.patch("/api/" + path + "/{id}", r -> update(db, r)).roles(writeRoles).module(module);
    s.delete("/api/" + path + "/{id}", r -> remove(db, r)).roles(writeRoles).module(module);
  }

  Object list(Db db, Req r){
    int limit = r.qInt("limit", 200, 1000), offset = r.qInt("offset", 0, Integer.MAX_VALUE);
    List<String> where = new ArrayList<>(); List<Object> args = new ArrayList<>();
    for(String f : List.of("vehicle_id", "driver_id", "work_order_id", "status", "mechanic_id", "customer_id")){
      String v = r.query.get(f); if(v != null && !v.isEmpty() && (cols.containsKey(f) || "status".equals(f) && cols.containsKey("status"))){
        where.add(f + " = ?" + (f.endsWith("_id") ? "::uuid" : "")); args.add(f.endsWith("_id") ? Req.uuid(v) : v); } }
    String from = r.query.get("from"), to = r.query.get("to"), dcol = dateCol();
    if(dcol != null && from != null && !from.isEmpty()){ where.add(dcol + " >= ?::date"); args.add(from); }
    if(dcol != null && to != null && !to.isEmpty()){ where.add(dcol + " <= ?::date"); args.add(to); }
    String sql = "SELECT * FROM " + readFrom + (where.isEmpty() ? "" : " WHERE " + String.join(" AND ", where)) + " ORDER BY " + order + " LIMIT " + limit + " OFFSET " + offset;
    return db.inOrg(r.user.orgId(), r.user.userId(), "user", tx -> strip(tx.list(sql, args.toArray())));
  }
  private String dateCol(){ for(Map.Entry<String, T> e : cols.entrySet()) if(e.getValue() == T.DATE && !e.getKey().endsWith("_exp") && !e.getKey().contains("expiry")) return e.getKey(); return null; }

  Object get(Db db, Req r){
    UUID id = r.id();
    Map<String, Object> row = db.inOrg(r.user.orgId(), r.user.userId(), "user", tx -> tx.one("SELECT * FROM " + readFrom + " WHERE id = ?::uuid", id));
    if(row == null) throw ApiException.notFound();
    return strip(row);
  }

  Object create(Db db, Req r){
    Map<String, Object> v = pick(r.body(), true);
    return new Server.Status(201, db.inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      if(before != null) before.apply(tx, r.user, v, null);
      for(String k : required) if(v.get(k) == null || "".equals(v.get(k))) throw ApiException.bad("'" + k + "' is required.");
      List<String> names = new ArrayList<>(List.of("org_id")), marks = new ArrayList<>(List.of("?::uuid")); List<Object> args = new ArrayList<>(List.of(r.user.orgId()));
      for(Map.Entry<String, Object> e : v.entrySet()){ names.add(e.getKey()); marks.add(mark(e.getKey())); args.add(arg(e.getKey(), e.getValue())); }
      Map<String, Object> row = tx.one("INSERT INTO " + table + " (" + String.join(", ", names) + ") VALUES (" + String.join(", ", marks) + ") RETURNING id", args.toArray());
      return strip(tx.one("SELECT * FROM " + readFrom + " WHERE id = ?::uuid", row.get("id")));
    }));
  }

  Object update(Db db, Req r){
    UUID id = r.id(); Map<String, Object> v = pick(r.body(), false);
    return db.inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      Map<String, Object> old = tx.one("SELECT * FROM " + table + " WHERE id = ?::uuid FOR UPDATE", id);
      if(old == null) throw ApiException.notFound();
      if(before != null) before.apply(tx, r.user, v, old);
      for(String k : required) if(v.containsKey(k) && (v.get(k) == null || "".equals(v.get(k)))) throw ApiException.bad("'" + k + "' cannot be empty.");
      if(v.isEmpty()) return strip(tx.one("SELECT * FROM " + readFrom + " WHERE id = ?::uuid", id));
      List<String> sets = new ArrayList<>(); List<Object> args = new ArrayList<>();
      for(Map.Entry<String, Object> e : v.entrySet()){ sets.add(e.getKey() + " = " + mark(e.getKey())); args.add(arg(e.getKey(), e.getValue())); }
      args.add(id);
      tx.exec("UPDATE " + table + " SET " + String.join(", ", sets) + " WHERE id = ?::uuid", args.toArray());
      return strip(tx.one("SELECT * FROM " + readFrom + " WHERE id = ?::uuid", id));
    });
  }

  Object remove(Db db, Req r){
    UUID id = r.id();
    int n = db.inOrg(r.user.orgId(), r.user.userId(), "user", tx -> tx.exec("DELETE FROM " + table + " WHERE id = ?::uuid", id));
    if(n == 0) throw ApiException.notFound();
    return null;
  }

  /** Keeps only whitelisted columns from the request body. */
  Map<String, Object> pick(Map<String, Object> body, boolean create){
    Map<String, Object> v = new LinkedHashMap<>();
    for(Map.Entry<String, Object> e : body.entrySet()){
      if(!cols.containsKey(e.getKey())) continue;
      Object x = e.getValue(); if(x instanceof String s){ s = s.trim(); x = s.isEmpty() ? null : s; }
      v.put(e.getKey(), x);
    }
    return v;
  }
  String mark(String col){ T t = cols.get(col); return "CAST(? AS " + t.cast + ")"; }
  Object arg(String col, Object val){
    if(val == null) return null; T t = cols.get(col);
    if(t == T.UUIDS || t == T.TEXTS){ if(!(val instanceof List<?> l)) throw ApiException.bad("'" + col + "' must be a list.");
      StringBuilder b = new StringBuilder("{"); for(Object o : l){ if(b.length() > 1) b.append(','); b.append('"').append(String.valueOf(o).replace("\\", "\\\\").replace("\"", "\\\"")).append('"'); } return b.append('}').toString(); }
    if(t == T.JSON) return val instanceof Map || val instanceof List ? val : ng.robotikfix.enterprise.Json.write(val);
    if(t == T.CUR) return val.toString().toUpperCase(Locale.ROOT);
    if(t == T.NUM && val instanceof BigDecimal b) return b.toPlainString();
    if((t == T.NUM || t == T.INT || t == T.BOOL || t == T.UUID || t == T.DATE || t == T.TS) && (val instanceof Map || val instanceof List)) throw ApiException.bad("'" + col + "' has the wrong type.");
    return val;
  }
  List<Map<String, Object>> strip(List<Map<String, Object>> rows){ rows.forEach(this::strip); return rows; }
  Map<String, Object> strip(Map<String, Object> row){ if(row != null) hidden.forEach(row::remove); return row; }
}
