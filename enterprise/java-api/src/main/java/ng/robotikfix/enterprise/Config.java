package ng.robotikfix.enterprise;

import java.util.Map;

/** All settings come from environment variables (see enterprise/.env.example). No secrets in code or in the repo. */
public record Config(
    int port,
    String dbUrl, String dbUser, String dbPassword,             // robotik_app: every request
    String ownerDbUrl, String ownerUser, String ownerPassword,  // robotik_owner: migrations only
    String sqlDir,                                               // folder holding migrations/
    boolean migrateOnStart,
    String jwtSecret,
    int tokenHours,
    String setupToken,                                           // enables POST /api/setup/organisation when set
    String corsOrigin,
    int dbPoolSize) {

  public static Config fromEnv(){ return from(System.getenv()); }

  public static Config from(Map<String, String> e){
    String jwt = req(e, "ROBOTIK_JWT_SECRET");
    if(jwt.length() < 32) throw new IllegalStateException("ROBOTIK_JWT_SECRET must be at least 32 characters.");
    String dbUrl = req(e, "ROBOTIK_DB_URL");
    return new Config(
        Integer.parseInt(e.getOrDefault("ROBOTIK_PORT", "8080")),
        dbUrl, e.getOrDefault("ROBOTIK_DB_USER", "robotik_app"), req(e, "ROBOTIK_DB_PASSWORD"),
        e.getOrDefault("ROBOTIK_OWNER_DB_URL", dbUrl), e.getOrDefault("ROBOTIK_OWNER_DB_USER", "robotik_owner"), e.getOrDefault("ROBOTIK_OWNER_DB_PASSWORD", ""),
        e.getOrDefault("ROBOTIK_SQL_DIR", "/app/sql"),
        !"false".equalsIgnoreCase(e.getOrDefault("ROBOTIK_MIGRATE_ON_START", "true")),
        jwt,
        Integer.parseInt(e.getOrDefault("ROBOTIK_TOKEN_HOURS", "8")),
        e.getOrDefault("ROBOTIK_SETUP_TOKEN", ""),
        e.getOrDefault("ROBOTIK_CORS_ORIGIN", ""),
        Integer.parseInt(e.getOrDefault("ROBOTIK_DB_POOL", "16")));
  }
  private static String req(Map<String, String> e, String k){
    String v = e.get(k); if(v == null || v.isBlank()) throw new IllegalStateException("Missing environment variable " + k); return v;
  }
}
