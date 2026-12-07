package ng.robotikfix.enterprise.api;

import ng.robotikfix.enterprise.Json;
import ng.robotikfix.enterprise.http.ApiException;
import ng.robotikfix.enterprise.http.Req;
import ng.robotikfix.enterprise.http.Server;

import java.util.*;

/**
 * Optional module "tracking" (Traccar). Positions stay on the organisation's Traccar server; this database keeps ONE
 * summary row per vehicle per day (distance, odometer, top speed, speeding count, last signal) — like kind "ftrack" in
 * Fleet Manager 10.3. The last position is kept only at the Full level. Drivers never see tracking data.
 * Rows arrive from the Python job traccar_sync (MANUAL.md) or from POST /api/tracking/daily.
 */
public final class TrackingApi {
  private static final String M = "tracking";
  private final Ctx x;
  public TrackingApi(Ctx x){ this.x = x; }

  public void register(Server s){
    s.get("/api/tracking/daily", r -> x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> tx.list("""
        SELECT t.*, v.plate, v.fleet_no FROM tracking_daily t JOIN vehicles v ON v.id = t.vehicle_id
        WHERE t.day BETWEEN coalesce(?::date, current_date - 7) AND coalesce(?::date, current_date) AND (?::uuid IS NULL OR t.vehicle_id = ?::uuid)
        ORDER BY t.day DESC, v.plate""", r.query.get("from"), r.query.get("to"), r.query.get("vehicle_id"), r.query.get("vehicle_id"))))
        .roles("admin", "manager", "viewer").module(M);
    s.post("/api/tracking/daily", this::ingest).roles("admin", "manager").module(M);
  }

  @SuppressWarnings("unchecked")
  Object ingest(Req r){
    Object rows = r.body().get("rows"); if(!(rows instanceof List<?> list)) throw ApiException.bad("Send {\"rows\": [...]}.");
    return x.db().inOrg(r.user.orgId(), r.user.userId(), "user", tx -> {
      Map<String, Object> o = Ctx.org(tx); Map<String, Object> st = (Map<String, Object>) o.get("settings");
      boolean full = st.get("tracking") instanceof Map<?, ?> t && "full".equals(t.get("level"));
      int n = 0;
      for(Object x0 : list){
        Map<String, Object> row = (Map<String, Object>) x0;
        Object vid = row.get("vehicle_id") != null ? tx.scalar("SELECT id FROM vehicles WHERE id = ?::uuid AND tracked", row.get("vehicle_id"))
            : tx.scalar("SELECT id FROM vehicles WHERE tracker_imei = ? AND tracked", row.get("imei"));
        if(vid == null) continue;   // only vehicles the admin ticked for tracking
        tx.exec("""
            INSERT INTO tracking_daily (org_id, vehicle_id, day, km, odometer_km, max_speed, speeding_count, last_seen_at, last_lat, last_lon)
            VALUES (?::uuid, ?::uuid, ?::date, coalesce(?::numeric, 0), ?::numeric, ?::numeric, coalesce(?::int, 0), ?::timestamptz, ?::numeric, ?::numeric)
            ON CONFLICT (org_id, vehicle_id, day) DO UPDATE SET km = EXCLUDED.km, odometer_km = EXCLUDED.odometer_km, max_speed = EXCLUDED.max_speed,
              speeding_count = EXCLUDED.speeding_count, last_seen_at = EXCLUDED.last_seen_at, last_lat = EXCLUDED.last_lat, last_lon = EXCLUDED.last_lon""",
            r.user.orgId(), vid, row.get("day"), row.get("km"), row.get("odometer_km"), row.get("max_speed"), row.get("speeding_count"), row.get("last_seen_at"),
            full ? row.get("last_lat") : null, full ? row.get("last_lon") : null);
        if(row.get("odometer_km") != null) tx.exec("UPDATE vehicles SET odometer_km = ?::numeric, odometer_at = ?::date WHERE id = ?::uuid AND coalesce(odometer_km, 0) < ?::numeric",
            row.get("odometer_km"), row.get("day"), vid, row.get("odometer_km"));
        n++;
      }
      return Json.obj("saved", n, "level", full ? "full" : "basic");
    });
  }
}
