package ng.robotikfix.enterprise.auth;

import java.util.UUID;

/** The signed-in user, taken from a verified token. orgId is the ONLY organisation this request can reach. */
public record Principal(UUID userId, UUID orgId, String orgCode, String role, String name) {
  public boolean is(String... roles){ for(String r : roles) if(r.equals(role)) return true; return false; }
  public boolean admin(){ return "admin".equals(role); }
}
