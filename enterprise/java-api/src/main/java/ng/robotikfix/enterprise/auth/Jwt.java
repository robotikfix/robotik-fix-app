package ng.robotikfix.enterprise.auth;

import ng.robotikfix.enterprise.Json;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Clock;
import java.util.Base64;
import java.util.Map;
import java.util.UUID;

/** Session tokens: HS256 JWT signed with ROBOTIK_JWT_SECRET. Claims: sub (user), org, code, role, name, iat, exp. */
public final class Jwt {
  private static final Base64.Encoder ENC = Base64.getUrlEncoder().withoutPadding();
  private static final Base64.Decoder DEC = Base64.getUrlDecoder();
  private final byte[] key; private final Clock clock; private final long ttlSeconds;

  public Jwt(String secret, int hours, Clock clock){ this.key = secret.getBytes(StandardCharsets.UTF_8); this.clock = clock; this.ttlSeconds = hours * 3600L; }

  public String issue(Principal p){
    long now = clock.instant().getEpochSecond();
    String h = ENC.encodeToString("{\"alg\":\"HS256\",\"typ\":\"JWT\"}".getBytes(StandardCharsets.UTF_8));
    String b = ENC.encodeToString(Json.write(Json.obj("sub", p.userId().toString(), "org", p.orgId().toString(), "code", p.orgCode(),
        "role", p.role(), "name", p.name(), "iat", now, "exp", now + ttlSeconds)).getBytes(StandardCharsets.UTF_8));
    return h + "." + b + "." + ENC.encodeToString(mac(h + "." + b));
  }
  public long ttlSeconds(){ return ttlSeconds; }

  /** Returns the principal, or null if the token is missing, forged or expired. */
  public Principal verify(String token){
    if(token == null) return null;
    String[] p = token.split("\\.");
    if(p.length != 3) return null;
    try{
      if(!MessageDigest.isEqual(mac(p[0] + "." + p[1]), DEC.decode(p[2]))) return null;
      Map<String, Object> h = Json.parseObject(new String(DEC.decode(p[0]), StandardCharsets.UTF_8));
      if(!"HS256".equals(h.get("alg"))) return null;
      Map<String, Object> c = Json.parseObject(new String(DEC.decode(p[1]), StandardCharsets.UTF_8));
      if(((BigDecimal) c.get("exp")).longValue() < clock.instant().getEpochSecond()) return null;
      return new Principal(UUID.fromString((String) c.get("sub")), UUID.fromString((String) c.get("org")), (String) c.get("code"), (String) c.get("role"), (String) c.get("name"));
    }catch(RuntimeException e){ return null; }
  }
  private byte[] mac(String s){
    try{ Mac m = Mac.getInstance("HmacSHA256"); m.init(new SecretKeySpec(key, "HmacSHA256")); return m.doFinal(s.getBytes(StandardCharsets.UTF_8)); }
    catch(Exception e){ throw new IllegalStateException(e); }
  }
}
