package ng.robotikfix.enterprise.licence;

import ng.robotikfix.enterprise.Json;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.*;

/**
 * Checks Robotik Fix signatures (Ed25519). Signed documents look like
 *     &lt;PREFIX&gt;.&lt;base64url(JSON payload)&gt;.&lt;base64url(signature over "PREFIX.payload")&gt;
 * PREFIX is RFL1 (licence), RFC1 (check-in answer) or RFV1 (revocation list). The payload names the key with "kid".
 * Only PUBLIC keys are here (classpath licence/public-keys.json). The private key stays with Robotik Fix, off this server.
 */
public final class LicenceVerifier {
  public static final class Invalid extends Exception { public Invalid(String m){ super(m); } }
  private static final byte[] ED25519_X509_PREFIX = HexFormat.of().parseHex("302a300506032b6570032100");
  private final Map<String, PublicKey> keys;

  public LicenceVerifier(Map<String, PublicKey> keys){ this.keys = Map.copyOf(keys); }
  public int keyCount(){ return keys.size(); }

  /** Loads the public keys built into the API (resource licence/public-keys.json). */
  public static LicenceVerifier fromClasspath(){
    try(InputStream in = LicenceVerifier.class.getResourceAsStream("/licence/public-keys.json")){
      if(in == null) return new LicenceVerifier(Map.of());
      return fromJson(new String(in.readAllBytes(), StandardCharsets.UTF_8));
    }catch(Exception e){ throw new IllegalStateException("Cannot read licence/public-keys.json: " + e.getMessage(), e); }
  }
  @SuppressWarnings("unchecked")
  public static LicenceVerifier fromJson(String json){
    Map<String, PublicKey> m = new LinkedHashMap<>();
    for(Object o : (List<Object>) Json.parseObject(json).getOrDefault("keys", List.of())){
      Map<String, Object> k = (Map<String, Object>) o;
      if(!"Ed25519".equals(k.get("alg"))) continue;
      m.put((String) k.get("kid"), publicKey(Base64.getDecoder().decode((String) k.get("x"))));
    }
    return new LicenceVerifier(m);
  }
  public static PublicKey publicKey(byte[] raw32){
    if(raw32.length != 32) throw new IllegalArgumentException("An Ed25519 public key is 32 bytes.");
    byte[] der = new byte[ED25519_X509_PREFIX.length + 32];
    System.arraycopy(ED25519_X509_PREFIX, 0, der, 0, ED25519_X509_PREFIX.length); System.arraycopy(raw32, 0, der, ED25519_X509_PREFIX.length, 32);
    try{ return KeyFactory.getInstance("Ed25519").generatePublic(new X509EncodedKeySpec(der)); }catch(Exception e){ throw new IllegalStateException(e); }
  }

  /** Verifies the signature and returns the payload. Does NOT judge dates or organisation (see LicenceStatus). */
  public Map<String, Object> verify(String token, String expectedPrefix) throws Invalid {
    if(token == null) throw new Invalid("No licence.");
    String t = token.trim(); String[] p = t.split("\\.");
    if(p.length != 3 || !expectedPrefix.equals(p[0])) throw new Invalid("This is not a Robotik Fix " + kind(expectedPrefix) + ".");
    Map<String, Object> payload;
    try{ payload = Json.parseObject(new String(Base64.getUrlDecoder().decode(p[1]), StandardCharsets.UTF_8)); }
    catch(RuntimeException e){ throw new Invalid("The " + kind(expectedPrefix) + " is damaged (cannot read it)."); }
    PublicKey key = keys.get(String.valueOf(payload.get("kid")));
    if(key == null) throw new Invalid(keys.isEmpty() ? "This server has no Robotik Fix public key built in, so it cannot accept any licence. See MANUAL.md section 6."
        : "The " + kind(expectedPrefix) + " was signed with a key this server does not know (kid " + payload.get("kid") + ").");
    try{
      Signature s = Signature.getInstance("Ed25519"); s.initVerify(key); s.update((p[0] + "." + p[1]).getBytes(StandardCharsets.US_ASCII));
      if(!s.verify(Base64.getUrlDecoder().decode(p[2]))) throw new Invalid("The " + kind(expectedPrefix) + " signature is not valid — it was changed or not issued by Robotik Fix.");
    }catch(Invalid e){ throw e; }
    catch(Exception e){ throw new Invalid("The " + kind(expectedPrefix) + " signature is not valid."); }
    return payload;
  }
  private static String kind(String prefix){ return switch(prefix){ case "RFL1" -> "licence"; case "RFC1" -> "licence check-in answer"; case "RFV1" -> "revocation list"; default -> "document"; }; }
}
