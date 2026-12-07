package ng.robotikfix.enterprise.db;

import ng.robotikfix.enterprise.Json;
import ng.robotikfix.enterprise.http.ApiException;

import java.math.BigDecimal;
import java.sql.*;
import java.time.OffsetDateTime;
import java.util.*;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.TimeUnit;

/**
 * Database access for the API. The API connects as robotik_app (no BYPASSRLS). Every piece of work runs through
 * {@link #inOrg}, which opens a transaction and sets app.org_id / app.user_id first, so PostgreSQL row-level security
 * limits every statement to that one organisation — even a query that forgot "WHERE org_id = ...".
 */
public final class Db {
  public interface Work<T> { T run(Tx tx) throws SQLException; }

  private final String url, user, password;
  private final BlockingQueue<Connection> pool;

  public Db(String url, String user, String password, int size){
    this.url = url; this.user = user; this.password = password; this.pool = new ArrayBlockingQueue<>(Math.max(1, size));
  }

  private Connection take() throws SQLException {
    Connection c = pool.poll();
    while(c != null){ if(c.isValid(2)) return c; try{ c.close(); }catch(SQLException ignored){} c = pool.poll(); }
    Properties p = new Properties(); p.setProperty("user", user); p.setProperty("password", password);
    p.setProperty("ApplicationName", "robotik-enterprise-api");
    return DriverManager.getConnection(url, p);
  }
  private void give(Connection c){
    try{ if(c.isClosed()) return; if(!c.getAutoCommit()) c.rollback(); c.setAutoCommit(true); }catch(SQLException e){ try{ c.close(); }catch(SQLException ignored){} return; }
    if(!pool.offer(c)) try{ c.close(); }catch(SQLException ignored){}
  }

  /** Runs work inside ONE organisation (row-level security on). */
  public <T> T inOrg(UUID orgId, UUID userId, String actor, Work<T> w){
    if(orgId == null) throw new IllegalArgumentException("organisation required");
    return tx(orgId, userId, actor, w);
  }
  /** Runs work with NO organisation set: only security-definer functions (login lookup) and non-tenant tables work. */
  public <T> T noOrg(Work<T> w){ return tx(null, null, "system", w); }

  private <T> T tx(UUID orgId, UUID userId, String actor, Work<T> w){
    Connection c = null;
    try{
      c = take(); c.setAutoCommit(false);
      try(PreparedStatement ps = c.prepareStatement("SELECT set_config('app.org_id', ?, true), set_config('app.user_id', ?, true), set_config('app.actor', ?, true), set_config('search_path', 'rf, public', true)")){
        ps.setString(1, orgId == null ? "" : orgId.toString()); ps.setString(2, userId == null ? "" : userId.toString()); ps.setString(3, actor == null ? "user" : actor);
        ps.execute();
      }
      T r = w.run(new Tx(c));
      c.commit();
      return r;
    }catch(ApiException e){ rollback(c); throw e; }
    catch(SQLException e){ rollback(c); throw translate(e); }
    catch(RuntimeException e){ rollback(c); throw e; }
    finally{ if(c != null) give(c); }
  }
  private static void rollback(Connection c){ if(c != null) try{ c.rollback(); }catch(SQLException ignored){} }

  static ApiException translate(SQLException e){
    String st = e.getSQLState() == null ? "" : e.getSQLState(), msg = e.getMessage() == null ? "" : e.getMessage();
    if(st.equals("42501") || msg.contains("row-level security")) return new ApiException(403, "forbidden", "That record belongs to another organisation or your role may not change it.");
    if(st.equals("23505")) return new ApiException(409, "duplicate", "A record with the same key already exists.");
    if(st.equals("23503")) return new ApiException(400, "not_found_reference", firstLine(msg));
    if(st.equals("23514") || st.equals("22P02") || st.equals("22007") || st.equals("22008") || st.equals("22003") || st.equals("23502"))
      return new ApiException(400, "invalid", firstLine(msg));
    if(st.equals("P0001")) return new ApiException(400, "rejected", firstLine(msg).replaceFirst("^ERROR: ", ""));
    return new ApiException(500, "database_error", "Database error (" + st + ").", e);
  }
  private static String firstLine(String m){ int n = m.indexOf('\n'); return (n < 0 ? m : m.substring(0, n)).replaceFirst("^ERROR: ", ""); }

  /** Thin helper over one connection inside a transaction. Parameters are passed as text and cast in SQL. */
  public static final class Tx {
    public final Connection c;
    Tx(Connection c){ this.c = c; }

    public List<Map<String, Object>> list(String sql, Object... args) throws SQLException {
      try(PreparedStatement ps = prep(sql, args); ResultSet rs = ps.executeQuery()){ return rows(rs); }
    }
    public Map<String, Object> one(String sql, Object... args) throws SQLException {
      List<Map<String, Object>> l = list(sql, args); return l.isEmpty() ? null : l.get(0);
    }
    public Object scalar(String sql, Object... args) throws SQLException {
      try(PreparedStatement ps = prep(sql, args); ResultSet rs = ps.executeQuery()){ return rs.next() ? conv(rs.getObject(1)) : null; }
    }
    public int exec(String sql, Object... args) throws SQLException { try(PreparedStatement ps = prep(sql, args)){ return ps.executeUpdate(); } }

    private PreparedStatement prep(String sql, Object... args) throws SQLException {
      PreparedStatement ps = c.prepareStatement(sql);
      for(int k = 0; k < args.length; k++){
        Object a = args[k];
        if(a == null) ps.setNull(k + 1, Types.VARCHAR);
        else if(a instanceof Map || a instanceof List) ps.setString(k + 1, Json.write(a));
        else ps.setString(k + 1, a.toString());
      }
      return ps;
    }
  }

  public static List<Map<String, Object>> rows(ResultSet rs) throws SQLException {
    ResultSetMetaData md = rs.getMetaData(); int n = md.getColumnCount(); List<Map<String, Object>> out = new ArrayList<>();
    while(rs.next()){ Map<String, Object> m = new LinkedHashMap<>(); for(int k = 1; k <= n; k++) m.put(md.getColumnLabel(k), conv(rs.getObject(k))); out.add(m); }
    return out;
  }
  static Object conv(Object o) throws SQLException {
    if(o == null) return null;
    if(o instanceof UUID || o instanceof String || o instanceof Boolean || o instanceof Integer || o instanceof Long) return o instanceof UUID ? o.toString() : o;
    if(o instanceof BigDecimal) return o;
    if(o instanceof Short s) return s.intValue();
    if(o instanceof Double || o instanceof Float) return new BigDecimal(o.toString());
    if(o instanceof java.sql.Date d) return d.toLocalDate().toString();
    if(o instanceof Timestamp t) return t.toInstant().toString();
    if(o instanceof OffsetDateTime t) return t.toInstant().toString();
    if(o instanceof Array a){ Object[] arr = (Object[]) a.getArray(); List<Object> l = new ArrayList<>(); for(Object x : arr) l.add(conv(x)); return l; }
    if(o.getClass().getName().equals("org.postgresql.util.PGobject")){
      String type, val;
      try{ type = (String) o.getClass().getMethod("getType").invoke(o); val = (String) o.getClass().getMethod("getValue").invoke(o); }
      catch(ReflectiveOperationException e){ return o.toString(); }
      if("json".equals(type) || "jsonb".equals(type)) return Json.parse(val);
      return val;
    }
    return o.toString();
  }
}
