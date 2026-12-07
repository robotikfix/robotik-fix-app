package ng.robotikfix.enterprise.auth;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;

/**
 * Password hashes: pbkdf2_sha256$&lt;iterations&gt;$&lt;salt b64&gt;$&lt;hash b64&gt; (same format as Django, so the Python tools
 * can create users too). Uses only the JDK.
 */
public final class Passwords {
  private static final SecureRandom RNG = new SecureRandom();
  public static final int ITERATIONS = 310_000;

  public static String hash(String password){
    byte[] salt = new byte[16]; RNG.nextBytes(salt);
    return "pbkdf2_sha256$" + ITERATIONS + "$" + Base64.getEncoder().encodeToString(salt) + "$" + Base64.getEncoder().encodeToString(derive(password, salt, ITERATIONS));
  }
  public static boolean verify(String password, String stored){
    if(password == null || stored == null) return false;
    String[] p = stored.split("\\$");
    if(p.length != 4 || !"pbkdf2_sha256".equals(p[0])) return false;
    try{
      int it = Integer.parseInt(p[1]); byte[] salt = Base64.getDecoder().decode(p[2]), want = Base64.getDecoder().decode(p[3]);
      return MessageDigest.isEqual(want, derive(password, salt, it));
    }catch(RuntimeException e){ return false; }
  }
  /** Rules for new passwords: at least 10 characters, not all one kind of character. */
  public static String weakness(String pw){
    if(pw == null || pw.length() < 10) return "Use at least 10 characters.";
    if(pw.chars().allMatch(Character::isDigit) || pw.chars().allMatch(Character::isLetter)) return "Mix letters with numbers or symbols.";
    return null;
  }
  private static byte[] derive(String pw, byte[] salt, int it){
    try{ return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(new PBEKeySpec(pw.toCharArray(), salt, it, 256)).getEncoded(); }
    catch(Exception e){ throw new IllegalStateException(e); }
  }
}
