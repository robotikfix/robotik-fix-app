package ng.robotikfix.enterprise;

import ng.robotikfix.enterprise.api.*;
import ng.robotikfix.enterprise.auth.Jwt;
import ng.robotikfix.enterprise.auth.Principal;
import ng.robotikfix.enterprise.db.Db;
import ng.robotikfix.enterprise.db.Migrator;
import ng.robotikfix.enterprise.http.ApiException;
import ng.robotikfix.enterprise.http.Req;
import ng.robotikfix.enterprise.http.Server;
import ng.robotikfix.enterprise.licence.LicenceService;
import ng.robotikfix.enterprise.licence.LicenceVerifier;

import java.io.InputStream;
import java.nio.file.Path;
import java.time.Clock;
import java.util.List;
import java.util.Map;
import java.util.logging.Logger;

/** Robotik Enterprise API: company login, licence enforcement, fleet + workshop endpoints. Start: java -jar robotik-enterprise-api.jar */
public final class App {
  private static final Logger LOG = Logger.getLogger("robotik");
  public final Config cfg; public final Db db; public final LicenceService licences; public final Jwt jwt; public final Server server; public final Clock clock;
  private int port;

  public App(Config cfg, LicenceVerifier verifier, Clock clock){
    this.cfg = cfg; this.clock = clock;
    this.db = new Db(cfg.dbUrl(), cfg.dbUser(), cfg.dbPassword(), cfg.dbPoolSize());
    this.licences = new LicenceService(db, verifier, clock);
    this.jwt = new Jwt(cfg.jwtSecret(), cfg.tokenHours(), clock);
    this.server = new Server(this::guard, cfg.corsOrigin());
    Ctx ctx = new Ctx(db, licences, jwt, clock, cfg);
    new AuthApi(ctx).register(server);
    new LicenceApi(ctx).register(server);
    new FleetApi(ctx).register(server);
    new InHouseWorkshopApi(ctx).register(server);
    new TrackingApi(ctx).register(server);
    new PrivacyApi(ctx).register(server);
    new ExtrasApi(ctx).register(server);
    server.get("/api/health", r -> Json.obj("ok", true, "version", LicenceService.VERSION)).open();
    for(String f : List.of("index.html", "app.js")) try(InputStream in = App.class.getResourceAsStream("/web/" + f)){ if(in != null) server.staticFile("/" + f, in.readAllBytes()); }catch(Exception e){ throw new IllegalStateException(e); }
  }

  /** Authentication, role and licence checks for every route, on the server. */
  private void guard(Server.Route route, Req r){
    if(route.pub) return;
    String h = r.header("authorization");
    Principal p0 = h != null && h.startsWith("Bearer ") ? jwt.verify(h.substring(7).trim()) : null;
    if(p0 == null) throw new ApiException(401, "unauthorised", "Please sign in.");
    // the account and the organisation must still be active (a removed user's token stops working at once)
    Map<String, Object> u = db.inOrg(p0.orgId(), p0.userId(), "user", tx -> tx.one(
        "SELECT u.active, u.role, o.status FROM app_users u JOIN organisations o ON o.id = u.org_id WHERE u.id = ?::uuid", p0.userId()));
    Principal p = p0;
    if(u == null || !Boolean.TRUE.equals(u.get("active")) || !"active".equals(u.get("status"))) throw new ApiException(401, "unauthorised", "This account is not active. Please sign in again.");
    if(!p.role().equals(u.get("role"))) p = new Principal(p.userId(), p.orgId(), p.orgCode(), (String) u.get("role"), p.name());
    r.user = p;
    if(!route.roles.isEmpty() && !route.roles.contains(p.role())) throw ApiException.forbidden("Your role (" + p.role() + ") may not do this.");
    if(route.module != null) licences.requireModule(p, route.module);
  }

  public int start() throws Exception {
    if(cfg.migrateOnStart()){
      List<String> done = Migrator.migrate(cfg.ownerDbUrl(), cfg.ownerUser(), cfg.ownerPassword(), Path.of(cfg.sqlDir(), "migrations"));
      if(!done.isEmpty()) LOG.info("Applied migrations: " + done);
    }
    port = server.start(cfg.port());
    LOG.info("Robotik Enterprise API listening on port " + port + " (licence keys built in: " + licences.verifier().keyCount() + ")");
    return port;
  }
  public void stop(){ server.stop(); }

  public static void main(String[] args) throws Exception {
    System.setProperty("java.util.logging.SimpleFormatter.format", "%1$tFT%1$tT %4$s %3$s: %5$s%6$s%n");
    App app = new App(Config.fromEnv(), LicenceVerifier.fromClasspath(), Clock.systemUTC());
    app.start();
    Runtime.getRuntime().addShutdownHook(new Thread(app::stop));
  }
}
