package ng.robotikfix.enterprise;

import ng.robotikfix.enterprise.licence.LicenceVerifier;

import java.nio.charset.StandardCharsets;
import java.security.*;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.*;

/** A throw-away Ed25519 key pair made at test time, standing in for Robotik Fix's real (offline) key. */
public final class TestKeys {
  public static final String KID = "test-key-1";
  public static final KeyPair PAIR; public static final KeyPair OTHER;
  static { try{ KeyPairGenerator g = KeyPairGenerator.getInstance("Ed25519"); PAIR = g.generateKeyPair(); OTHER = g.generateKeyPair(); }catch(Exception e){ throw new IllegalStateException(e); } }

  public static LicenceVerifier verifier(){
    byte[] enc = PAIR.getPublic().getEncoded(); byte[] raw = Arrays.copyOfRange(enc, enc.length - 32, enc.length);
    return new LicenceVerifier(Map.of(KID, LicenceVerifier.publicKey(raw)));
  }
  public static String sign(String prefix, Map<String, Object> payload, PrivateKey key){
    try{
      String p = Base64.getUrlEncoder().withoutPadding().encodeToString(Json.write(payload).getBytes(StandardCharsets.UTF_8));
      Signature s = Signature.getInstance("Ed25519"); s.initSign(key); s.update((prefix + "." + p).getBytes(StandardCharsets.US_ASCII));
      return prefix + "." + p + "." + Base64.getUrlEncoder().withoutPadding().encodeToString(s.sign());
    }catch(Exception e){ throw new IllegalStateException(e); }
  }
  /** A licence payload; tests change fields as needed. */
  public static Map<String, Object> payload(String org, String edition, int daysValid, List<String> modules){
    Instant now = Instant.now();
    return Json.obj("v", 1, "lid", "RFL-TEST-" + UUID.randomUUID().toString().substring(0, 8), "kid", KID, "org_code", org, "org_name", org + " Ltd",
        "product", "fleet", "edition", edition, "issued_at", now.minus(1, ChronoUnit.DAYS).truncatedTo(ChronoUnit.SECONDS).toString(),
        "expires_at", now.plus(daysValid, ChronoUnit.DAYS).truncatedTo(ChronoUnit.SECONDS).toString(), "grace_days", 14, "modules", modules);
  }
  public static String licence(Map<String, Object> payload){ return sign("RFL1", payload, PAIR.getPrivate()); }
}
