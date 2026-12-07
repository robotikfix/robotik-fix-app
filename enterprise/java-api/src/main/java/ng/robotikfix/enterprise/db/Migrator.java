package ng.robotikfix.enterprise.db;

import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.sql.*;
import java.util.*;
import java.util.regex.*;
import java.util.stream.Stream;

/**
 * Applies enterprise/sql/migrations/V&lt;n&gt;__&lt;name&gt;.sql in order, once each, as robotik_owner.
 * File names follow the Flyway convention, so a site that prefers the Flyway CLI can use it on the same folder
 * (MANUAL.md). History is kept in public.rf_schema_history with a checksum; an edited, already-applied file stops start-up.
 */
public final class Migrator {
  private static final Pattern NAME = Pattern.compile("V(\\d+)__(.+)\\.sql");

  public static List<String> migrate(String url, String user, String password, Path dir) throws Exception {
    List<Path> files;
    try(Stream<Path> s = Files.list(dir)){ files = s.filter(p -> NAME.matcher(p.getFileName().toString()).matches())
        .sorted(Comparator.comparingInt(p -> Integer.parseInt(m(p).group(1)))).toList(); }
    List<String> applied = new ArrayList<>();
    try(Connection c = DriverManager.getConnection(url, user, password)){
      c.setAutoCommit(true);
      try(Statement st = c.createStatement()){
        st.execute("CREATE TABLE IF NOT EXISTS public.rf_schema_history (version int PRIMARY KEY, name text NOT NULL, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())");
        st.execute("SELECT pg_advisory_lock(424242)");
      }
      try{
        Map<Integer, String> done = new HashMap<>();
        try(Statement st = c.createStatement(); ResultSet rs = st.executeQuery("SELECT version, checksum FROM public.rf_schema_history")){
          while(rs.next()) done.put(rs.getInt(1), rs.getString(2)); }
        for(Path f : files){
          Matcher mm = m(f); int v = Integer.parseInt(mm.group(1)); String sql = Files.readString(f, StandardCharsets.UTF_8), sum = sha(sql);
          if(done.containsKey(v)){
            if(!done.get(v).equals(sum)) throw new IllegalStateException("Migration " + f.getFileName() + " was changed after it was applied. Add a new V file instead.");
            continue;
          }
          c.setAutoCommit(false);
          try(Statement st = c.createStatement()){
            st.execute(sql);
            try(PreparedStatement ps = c.prepareStatement("INSERT INTO public.rf_schema_history (version, name, checksum) VALUES (?, ?, ?)")){
              ps.setInt(1, v); ps.setString(2, mm.group(2)); ps.setString(3, sum); ps.executeUpdate(); }
            c.commit(); applied.add(f.getFileName().toString());
          }catch(SQLException e){ c.rollback(); throw new IllegalStateException("Migration " + f.getFileName() + " failed: " + e.getMessage(), e); }
          finally{ c.setAutoCommit(true); }
        }
      } finally {
        try(Statement st = c.createStatement()){ st.execute("SELECT pg_advisory_unlock(424242)"); }
      }
    }
    return applied;
  }
  private static Matcher m(Path p){ Matcher mm = NAME.matcher(p.getFileName().toString()); mm.matches(); return mm; }
  private static String sha(String s) throws Exception {
    byte[] d = MessageDigest.getInstance("SHA-256").digest(s.replace("\r\n", "\n").getBytes(StandardCharsets.UTF_8));
    return HexFormat.of().formatHex(d);
  }
}
