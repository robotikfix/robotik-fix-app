package ng.robotikfix.enterprise.licence;

import ng.robotikfix.enterprise.Json;

import java.time.Duration;
import java.time.Instant;
import java.util.*;

/**
 * The licence state of one organisation at one moment. Pure logic (no database), so it is fully unit-tested.
 *  VALID / GRACE  -> licensed modules work (GRACE = expired, but within grace_days; every screen shows a warning)
 *  everything else -> licensed endpoints refuse with a clear error; sign-in, licence screens and data export still work.
 */
public record LicenceStatus(String state, String message, Licence licence, long daysLeft) {
  public static final String MISSING = "missing", INVALID = "invalid", WRONG_ORG = "wrong_organisation", NOT_YET = "not_yet_valid",
      VALID = "valid", GRACE = "grace", EXPIRED = "expired", REVOKED = "revoked", CHECKIN_OVERDUE = "checkin_overdue", CLOCK = "clock_problem";

  public boolean usable(){ return VALID.equals(state) || GRACE.equals(state); }
  public boolean entitled(String module){ return usable() && licence != null && licence.modules().contains("core") && licence.modules().contains(module); }

  public record Facts(String orgCode, String orgId, String edition, String product, Instant lastSeen, Instant lastCheckin, boolean revoked, Set<String> revokedIds){}

  public static LicenceStatus evaluate(Licence l, String invalidReason, Facts f, Instant now){
    if(invalidReason != null) return new LicenceStatus(INVALID, invalidReason, null, 0);
    if(l == null) return new LicenceStatus(MISSING, "No licence is installed. An admin can install the licence file from Robotik Fix in Setup → Licence.", null, 0);
    if(!l.orgCode().equalsIgnoreCase(f.orgCode()) || (l.orgId() != null && !l.orgId().equalsIgnoreCase(f.orgId())))
      return new LicenceStatus(WRONG_ORG, "This licence was issued for another organisation (" + l.orgCode() + ").", l, 0);
    if(!l.edition().equals(f.edition()) || !l.product().equals(f.product()))
      return new LicenceStatus(WRONG_ORG, "This licence is for the " + l.product() + "/" + l.edition() + " edition, but this organisation uses " + f.product() + "/" + f.edition() + ".", l, 0);
    if(f.revoked() || f.revokedIds().contains(l.lid())) return new LicenceStatus(REVOKED, "This licence (" + l.lid() + ") has been revoked by Robotik Fix. Contact Robotik Fix.", l, 0);
    if(f.lastSeen() != null && now.isBefore(f.lastSeen().minus(Duration.ofHours(24))))
      return new LicenceStatus(CLOCK, "The server clock is behind the last time this server was used (" + f.lastSeen() + "). Correct the date and time.", l, 0);
    if(l.notBefore() != null && now.isBefore(l.notBefore())) return new LicenceStatus(NOT_YET, "This licence starts on " + l.notBefore() + ".", l, 0);
    if(l.checkinUrl() != null && !l.checkinUrl().isBlank()){
      Instant since = f.lastCheckin() != null ? f.lastCheckin() : l.issuedAt();
      if(now.isAfter(since.plus(Duration.ofDays(l.offlineGraceDays()))))
        return new LicenceStatus(CHECKIN_OVERDUE, "This server has not reached the Robotik Fix licence service for more than " + l.offlineGraceDays()
            + " days. Allow outbound HTTPS to " + host(l.checkinUrl()) + " or ask Robotik Fix for an offline licence.", l, 0);
    }
    long left = Duration.between(now, l.expiresAt()).toDays();
    if(now.isBefore(l.expiresAt())) return new LicenceStatus(VALID, left <= 30 ? "Licence expires in " + left + " day(s) — renew with Robotik Fix." : "Licence valid.", l, left);
    Instant end = l.expiresAt().plus(Duration.ofDays(l.graceDays()));
    if(now.isBefore(end)){ long g = Duration.between(now, end).toDays();
      return new LicenceStatus(GRACE, "Licence expired on " + l.expiresAt().toString().substring(0, 10) + ". Grace period: " + g + " day(s) left. Renew with Robotik Fix.", l, -Duration.between(l.expiresAt(), now).toDays()); }
    return new LicenceStatus(EXPIRED, "Licence expired on " + l.expiresAt().toString().substring(0, 10) + " and the grace period has ended. Install a renewed licence.", l, -Duration.between(l.expiresAt(), now).toDays());
  }
  private static String host(String url){ try{ return java.net.URI.create(url).getHost(); }catch(RuntimeException e){ return url; } }

  public Map<String, Object> toJson(){
    Map<String, Object> m = Json.obj("state", state, "usable", usable(), "message", message);
    if(licence != null){
      m.put("licence_id", licence.lid()); m.put("organisation", licence.orgCode()); m.put("edition", licence.edition()); m.put("product", licence.product());
      m.put("issued_at", licence.issuedAt().toString()); m.put("expires_at", licence.expiresAt().toString()); m.put("grace_days", licence.graceDays());
      m.put("days_left", daysLeft); m.put("max_users", licence.maxUsers()); m.put("max_vehicles", licence.maxVehicles());
      m.put("modules", new ArrayList<>(licence.modules())); m.put("checkin_url", licence.checkinUrl());
    }
    return m;
  }
}
