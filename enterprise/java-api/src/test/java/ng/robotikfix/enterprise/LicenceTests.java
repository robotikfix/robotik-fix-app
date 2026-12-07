package ng.robotikfix.enterprise;

import ng.robotikfix.enterprise.licence.Licence;
import ng.robotikfix.enterprise.licence.LicenceStatus;
import ng.robotikfix.enterprise.licence.LicenceVerifier;

import java.time.Duration;
import java.time.Instant;
import java.util.*;

import static ng.robotikfix.enterprise.TestMain.*;

/** Licence signature and state rules, without a database. */
public final class LicenceTests {
  static final LicenceVerifier V = TestKeys.verifier();
  static LicenceStatus.Facts facts(){ return new LicenceStatus.Facts("ACME", "11111111-1111-1111-1111-111111111111", "nigeria", "fleet", null, null, false, Set.of()); }
  static Licence parse(String token) throws Exception { return Licence.of(V.verify(token, "RFL1")); }

  public static void test_noLicence(){
    LicenceStatus s = LicenceStatus.evaluate(null, null, facts(), Instant.now());
    eq(LicenceStatus.MISSING, s.state(), "state"); yes(!s.usable(), "not usable"); yes(!s.entitled("core"), "no core");
  }
  public static void test_validLicence() throws Exception {
    Licence l = parse(TestKeys.licence(TestKeys.payload("ACME", "nigeria", 365, List.of("core", "in_house_workshop"))));
    LicenceStatus s = LicenceStatus.evaluate(l, null, facts(), Instant.now());
    eq(LicenceStatus.VALID, s.state(), "state"); yes(s.entitled("core"), "core"); yes(s.entitled("in_house_workshop"), "workshop");
    yes(!s.entitled("tracking"), "tracking not entitled"); yes(!s.entitled("ai"), "ai not entitled");
  }
  public static void test_moduleWithoutCoreIsNotEntitled() throws Exception {
    Licence l = parse(TestKeys.licence(TestKeys.payload("ACME", "nigeria", 30, List.of("tracking"))));
    yes(!LicenceStatus.evaluate(l, null, facts(), Instant.now()).entitled("tracking"), "tracking needs core");
  }
  public static void test_expiredThenGraceThenLocked() throws Exception {
    Licence l = parse(TestKeys.licence(TestKeys.payload("ACME", "nigeria", 10, List.of("core"))));
    Instant exp = l.expiresAt();
    eq(LicenceStatus.VALID, LicenceStatus.evaluate(l, null, facts(), exp.minusSeconds(60)).state(), "before expiry");
    LicenceStatus g = LicenceStatus.evaluate(l, null, facts(), exp.plus(Duration.ofDays(3)));
    eq(LicenceStatus.GRACE, g.state(), "in grace"); yes(g.usable(), "grace still usable");
    LicenceStatus e = LicenceStatus.evaluate(l, null, facts(), exp.plus(Duration.ofDays(15)));
    eq(LicenceStatus.EXPIRED, e.state(), "after grace"); yes(!e.usable(), "expired not usable"); yes(!e.entitled("core"), "no core when expired");
  }
  public static void test_tamperedPayloadRejected() throws Exception {
    String t = TestKeys.licence(TestKeys.payload("ACME", "nigeria", 30, List.of("core")));
    String[] p = t.split("\\.");
    Map<String, Object> pl = Json.parseObject(new String(Base64.getUrlDecoder().decode(p[1])));
    pl.put("modules", List.of("core", "ai", "tracking"));     // customer tries to add modules
    String forged = p[0] + "." + Base64.getUrlEncoder().withoutPadding().encodeToString(Json.write(pl).getBytes()) + "." + p[2];
    try{ V.verify(forged, "RFL1"); throw new AssertionError("forged licence accepted"); }catch(LicenceVerifier.Invalid expected){ yes(expected.getMessage().contains("signature"), "message mentions signature"); }
  }
  public static void test_wrongKeyRejected(){
    String t = TestKeys.sign("RFL1", TestKeys.payload("ACME", "nigeria", 30, List.of("core")), TestKeys.OTHER.getPrivate());
    try{ V.verify(t, "RFL1"); throw new AssertionError("licence signed by another key accepted"); }catch(LicenceVerifier.Invalid expected){}
  }
  public static void test_noKeysBuiltIn(){
    try{ new LicenceVerifier(Map.of()).verify(TestKeys.licence(TestKeys.payload("ACME", "nigeria", 30, List.of("core"))), "RFL1"); throw new AssertionError("accepted without keys"); }
    catch(LicenceVerifier.Invalid expected){ yes(expected.getMessage().contains("no Robotik Fix public key"), "clear message"); }
  }
  public static void test_wrongOrganisationAndEdition() throws Exception {
    Licence other = parse(TestKeys.licence(TestKeys.payload("GLOBEX", "nigeria", 30, List.of("core"))));
    eq(LicenceStatus.WRONG_ORG, LicenceStatus.evaluate(other, null, facts(), Instant.now()).state(), "other org");
    Licence global = parse(TestKeys.licence(TestKeys.payload("ACME", "global", 30, List.of("core"))));
    eq(LicenceStatus.WRONG_ORG, LicenceStatus.evaluate(global, null, facts(), Instant.now()).state(), "other edition");
  }
  public static void test_revoked() throws Exception {
    Licence l = parse(TestKeys.licence(TestKeys.payload("ACME", "nigeria", 30, List.of("core"))));
    LicenceStatus.Facts f = new LicenceStatus.Facts("ACME", "x", "nigeria", "fleet", null, null, false, Set.of(l.lid()));
    eq(LicenceStatus.REVOKED, LicenceStatus.evaluate(l, null, f, Instant.now()).state(), "revoked by list");
  }
  public static void test_clockRollback() throws Exception {
    Licence l = parse(TestKeys.licence(TestKeys.payload("ACME", "nigeria", 30, List.of("core"))));
    LicenceStatus.Facts f = new LicenceStatus.Facts("ACME", "x", "nigeria", "fleet", Instant.now().plus(Duration.ofDays(40)), null, false, Set.of());
    eq(LicenceStatus.CLOCK, LicenceStatus.evaluate(l, null, f, Instant.now()).state(), "clock set back");
  }
  public static void test_offlineGraceForCheckin() throws Exception {
    Map<String, Object> p = TestKeys.payload("ACME", "nigeria", 365, List.of("core"));
    p.put("checkin", Json.obj("url", "https://licence.example.invalid/v1/checkin", "offline_grace_days", 7));
    Licence l = parse(TestKeys.licence(p));
    Instant last = Instant.now().minus(Duration.ofDays(3));
    LicenceStatus.Facts f = new LicenceStatus.Facts("ACME", "x", "nigeria", "fleet", null, last, false, Set.of());
    eq(LicenceStatus.VALID, LicenceStatus.evaluate(l, null, f, Instant.now()).state(), "within offline grace");
    eq(LicenceStatus.CHECKIN_OVERDUE, LicenceStatus.evaluate(l, null, f, Instant.now().plus(Duration.ofDays(5))).state(), "offline grace over");
  }
}
