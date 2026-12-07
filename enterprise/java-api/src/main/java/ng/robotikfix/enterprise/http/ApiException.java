package ng.robotikfix.enterprise.http;

import java.util.Map;

/** An error the client sees as {"error": code, "message": ...} with an HTTP status. */
public class ApiException extends RuntimeException {
  public final int status; public final String code; public final Map<String, Object> extra;
  public ApiException(int status, String code, String message){ this(status, code, message, (Map<String, Object>) null); }
  public ApiException(int status, String code, String message, Map<String, Object> extra){ super(message); this.status = status; this.code = code; this.extra = extra; }
  public ApiException(int status, String code, String message, Throwable cause){ super(message, cause); this.status = status; this.code = code; this.extra = null; }

  public static ApiException bad(String msg){ return new ApiException(400, "invalid", msg); }
  public static ApiException notFound(){ return new ApiException(404, "not_found", "Not found."); }
  public static ApiException forbidden(String msg){ return new ApiException(403, "forbidden", msg); }
}
