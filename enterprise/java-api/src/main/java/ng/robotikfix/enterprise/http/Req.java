package ng.robotikfix.enterprise.http;

import ng.robotikfix.enterprise.Json;
import ng.robotikfix.enterprise.auth.Principal;

import java.math.BigDecimal;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** One API request: path parameters, query string, JSON body and the signed-in user. */
public final class Req {
  public final String method, path, ip; public final Map<String, String> params, query; public final String rawBody;
  public final Map<String, String> headers;
  public Principal user;
  private Map<String, Object> body;

  public Req(String method, String path, Map<String, String> params, String rawQuery, String rawBody, Map<String, String> headers, String ip){
    this.method = method; this.path = path; this.params = params; this.rawBody = rawBody; this.headers = headers; this.ip = ip;
    this.query = new LinkedHashMap<>();
    if(rawQuery != null) for(String kv : rawQuery.split("&")){ if(kv.isEmpty()) continue; int e = kv.indexOf('=');
      String k = URLDecoder.decode(e < 0 ? kv : kv.substring(0, e), StandardCharsets.UTF_8), v = e < 0 ? "" : URLDecoder.decode(kv.substring(e + 1), StandardCharsets.UTF_8); query.put(k, v); }
  }

  public Map<String, Object> body(){
    if(body == null){ try{ body = Json.parseObject(rawBody); }catch(IllegalArgumentException e){ throw ApiException.bad("The request body is not valid JSON: " + e.getMessage()); } }
    return body;
  }
  public String header(String name){ return headers.get(name.toLowerCase(Locale.ROOT)); }
  public UUID id(){ return uuid(params.get("id")); }
  public UUID param(String k){ return uuid(params.get(k)); }
  public static UUID uuid(String s){ try{ return UUID.fromString(s); }catch(Exception e){ throw ApiException.notFound(); } }

  public String str(String k){ Object v = body().get(k); return v == null ? null : v.toString().trim(); }
  public String need(String k){ String v = str(k); if(v == null || v.isEmpty()) throw ApiException.bad("'" + k + "' is required."); return v; }
  public BigDecimal num(String k){ Object v = body().get(k); if(v == null || "".equals(v)) return null;
    try{ return v instanceof BigDecimal b ? b : new BigDecimal(v.toString().trim()); }catch(NumberFormatException e){ throw ApiException.bad("'" + k + "' must be a number."); } }
  public boolean bool(String k){ Object v = body().get(k); return v instanceof Boolean b ? b : "true".equals(String.valueOf(v)); }
  public int qInt(String k, int def, int max){ try{ return Math.min(max, Math.max(0, Integer.parseInt(query.getOrDefault(k, String.valueOf(def))))); }catch(NumberFormatException e){ return def; } }
}
