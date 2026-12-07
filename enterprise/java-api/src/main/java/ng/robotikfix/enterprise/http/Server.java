package ng.robotikfix.enterprise.http;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import ng.robotikfix.enterprise.Json;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.Executors;
import java.util.logging.Level;
import java.util.logging.Logger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Minimal router on the JDK HTTP server (virtual threads). Routes declare who may call them; see Route. */
public final class Server {
  private static final Logger LOG = Logger.getLogger("robotik.http");
  public interface Handler { Object handle(Req r) throws Exception; }
  /** Runs before a handler: authentication, roles, licence. Throws ApiException to refuse. */
  public interface Guard { void check(Route route, Req r); }

  /** A raw response (file download, HTML). */
  public record Raw(int status, String contentType, byte[] body, Map<String, String> headers){
    public static Raw of(String type, byte[] b){ return new Raw(200, type, b, Map.of()); }
    public static Raw download(String type, String filename, byte[] b){ return new Raw(200, type, b, Map.of("Content-Disposition", "attachment; filename=\"" + filename + "\"")); }
  }
  public record Status(int status, Object body){}

  public static final class Route {
    public final String method; final Pattern pattern; final List<String> names; public final Handler h;
    public boolean pub; public Set<String> roles = Set.of(); public String module; public String template;
    Route(String method, String template, Handler h){
      this.method = method; this.h = h; this.template = template; this.names = new ArrayList<>();
      Matcher m = Pattern.compile("\\{(\\w+)}").matcher(template); StringBuilder re = new StringBuilder(); int last = 0;
      while(m.find()){ re.append(Pattern.quote(template.substring(last, m.start()))).append("([^/]+)"); names.add(m.group(1)); last = m.end(); }
      re.append(Pattern.quote(template.substring(last))); this.pattern = Pattern.compile(re.toString());
    }
    /** No sign-in needed. */
    public Route open(){ pub = true; return this; }
    /** Only these roles (admin always included). */
    public Route roles(String... r){ Set<String> s = new HashSet<>(Arrays.asList(r)); s.add("admin"); roles = s; return this; }
    /** Needs this licensed module (and the organisation's switch on, for optional modules). */
    public Route module(String m){ module = m; return this; }
  }

  private final List<Route> routes = new ArrayList<>();
  private final Guard guard; private final String corsOrigin;
  private HttpServer http;
  private final Map<String, byte[]> statics = new HashMap<>();

  public Server(Guard guard, String corsOrigin){ this.guard = guard; this.corsOrigin = corsOrigin; }

  public Route get(String p, Handler h){ return add("GET", p, h); }
  public Route post(String p, Handler h){ return add("POST", p, h); }
  public Route put(String p, Handler h){ return add("PUT", p, h); }
  public Route patch(String p, Handler h){ return add("PATCH", p, h); }
  public Route delete(String p, Handler h){ return add("DELETE", p, h); }
  private Route add(String m, String p, Handler h){ Route r = new Route(m, p, h); routes.add(r); return r; }
  public List<Route> routes(){ return routes; }
  public void staticFile(String path, byte[] body){ statics.put(path, body); }

  public int start(int port) throws IOException {
    http = HttpServer.create(new InetSocketAddress(port), 128);
    http.setExecutor(Executors.newVirtualThreadPerTaskExecutor());
    http.createContext("/", this::serve);
    http.start();
    return http.getAddress().getPort();
  }
  public void stop(){ if(http != null) http.stop(0); }

  private void serve(HttpExchange ex) throws IOException {
    String method = ex.getRequestMethod(), path = ex.getRequestURI().getPath();
    try{
      if(!corsOrigin.isEmpty()){
        ex.getResponseHeaders().set("Access-Control-Allow-Origin", corsOrigin);
        ex.getResponseHeaders().set("Access-Control-Allow-Headers", "Authorization, Content-Type, X-Setup-Token");
        ex.getResponseHeaders().set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
        ex.getResponseHeaders().set("Vary", "Origin");
      }
      if("OPTIONS".equals(method)){ send(ex, 204, null, null); return; }
      if(!path.startsWith("/api/")){
        String key = path.equals("/") ? "/index.html" : path; byte[] b = statics.get(key);
        if(b == null){ sendJson(ex, 404, Json.obj("error", "not_found", "message", "Not found.")); return; }
        ex.getResponseHeaders().set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'");
        send(ex, 200, key.endsWith(".js") ? "text/javascript; charset=utf-8" : "text/html; charset=utf-8", b); return;
      }
      Route found = null; Map<String, String> params = new HashMap<>(); boolean pathMatched = false;
      for(Route r : routes){ Matcher m = r.pattern.matcher(path); if(!m.matches()) continue; pathMatched = true;
        if(!r.method.equals(method)) continue; found = r; for(int k = 0; k < r.names.size(); k++) params.put(r.names.get(k), m.group(k + 1)); break; }
      if(found == null){ sendJson(ex, pathMatched ? 405 : 404, Json.obj("error", pathMatched ? "method_not_allowed" : "not_found", "message", pathMatched ? "Method not allowed." : "No such API endpoint.")); return; }
      byte[] in; try(InputStream is = ex.getRequestBody()){ in = is.readNBytes(5 * 1024 * 1024 + 1); }
      if(in.length > 5 * 1024 * 1024){ sendJson(ex, 413, Json.obj("error", "too_large", "message", "Request larger than 5 MB.")); return; }
      Map<String, String> headers = new HashMap<>(); ex.getRequestHeaders().forEach((k, v) -> { if(!v.isEmpty()) headers.put(k.toLowerCase(Locale.ROOT), v.get(0)); });
      String ip = headers.getOrDefault("x-forwarded-for", ex.getRemoteAddress().getAddress().getHostAddress()).split(",")[0].trim();
      Req req = new Req(method, path, params, ex.getRequestURI().getRawQuery(), new String(in, StandardCharsets.UTF_8), headers, ip);
      guard.check(found, req);
      Object out = found.h.handle(req);
      if(out instanceof Raw raw){ raw.headers().forEach((k, v) -> ex.getResponseHeaders().set(k, v)); send(ex, raw.status(), raw.contentType(), raw.body()); }
      else if(out instanceof Status s) sendJson(ex, s.status(), s.body());
      else sendJson(ex, 200, out == null ? Json.obj("ok", true) : out);
    }catch(ApiException e){
      if(e.status >= 500) LOG.log(Level.SEVERE, method + " " + path, e.getCause() != null ? e.getCause() : e);
      Map<String, Object> b = Json.obj("error", e.code, "message", e.getMessage()); if(e.extra != null) b.putAll(e.extra);
      sendJson(ex, e.status, b);
    }catch(Exception e){
      LOG.log(Level.SEVERE, method + " " + path, e);
      sendJson(ex, 500, Json.obj("error", "server_error", "message", "Something went wrong on the server. It has been logged."));
    }finally{ ex.close(); }
  }
  private static void sendJson(HttpExchange ex, int status, Object body) throws IOException {
    send(ex, status, "application/json; charset=utf-8", Json.write(body).getBytes(StandardCharsets.UTF_8));
  }
  private static void send(HttpExchange ex, int status, String type, byte[] body) throws IOException {
    if(type != null) ex.getResponseHeaders().set("Content-Type", type);
    ex.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
    ex.getResponseHeaders().set("Cache-Control", "no-store");
    if(body == null || status == 204){ ex.sendResponseHeaders(status, -1); return; }
    ex.sendResponseHeaders(status, body.length);
    try(OutputStream os = ex.getResponseBody()){ os.write(body); }
  }
}
