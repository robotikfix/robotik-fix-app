package ng.robotikfix.enterprise;

import java.math.BigDecimal;
import java.util.*;

/** Small, strict JSON reader/writer (objects -> LinkedHashMap, arrays -> ArrayList, numbers -> BigDecimal). No dependencies. */
public final class Json {
  private final String s; private int i;
  private Json(String s){ this.s = s; }

  public static Object parse(String text){
    if(text == null || text.isBlank()) return null;
    Json p = new Json(text); p.ws(); Object v = p.value(); p.ws();
    if(p.i != p.s.length()) throw new IllegalArgumentException("Unexpected text after JSON at " + p.i);
    return v;
  }
  @SuppressWarnings("unchecked")
  public static Map<String, Object> parseObject(String text){
    Object o = parse(text);
    if(o == null) return new LinkedHashMap<>();
    if(!(o instanceof Map)) throw new IllegalArgumentException("A JSON object is expected.");
    return (Map<String, Object>) o;
  }

  private void ws(){ while(i < s.length() && Character.isWhitespace(s.charAt(i))) i++; }
  private Object value(){
    if(i >= s.length()) throw new IllegalArgumentException("Unexpected end of JSON");
    char c = s.charAt(i);
    switch(c){
      case '{': return obj();
      case '[': return arr();
      case '"': return str();
      case 't': lit("true"); return Boolean.TRUE;
      case 'f': lit("false"); return Boolean.FALSE;
      case 'n': lit("null"); return null;
      default: return num();
    }
  }
  private void lit(String w){ if(!s.startsWith(w, i)) throw new IllegalArgumentException("Bad JSON at " + i); i += w.length(); }
  private Map<String, Object> obj(){
    Map<String, Object> m = new LinkedHashMap<>(); i++; ws();
    if(peek() == '}'){ i++; return m; }
    while(true){ ws(); if(peek() != '"') throw new IllegalArgumentException("Expected a key at " + i);
      String k = str(); ws(); if(peek() != ':') throw new IllegalArgumentException("Expected : at " + i); i++; ws();
      m.put(k, value()); ws(); char c = peek(); i++;
      if(c == '}') return m; if(c != ',') throw new IllegalArgumentException("Expected , or } at " + (i - 1)); }
  }
  private List<Object> arr(){
    List<Object> a = new ArrayList<>(); i++; ws();
    if(peek() == ']'){ i++; return a; }
    while(true){ ws(); a.add(value()); ws(); char c = peek(); i++;
      if(c == ']') return a; if(c != ',') throw new IllegalArgumentException("Expected , or ] at " + (i - 1)); }
  }
  private char peek(){ if(i >= s.length()) throw new IllegalArgumentException("Unexpected end of JSON"); return s.charAt(i); }
  private String str(){
    StringBuilder b = new StringBuilder(); i++;
    while(true){ char c = peek(); i++;
      if(c == '"') return b.toString();
      if(c == '\\'){ char e = peek(); i++;
        switch(e){ case '"': b.append('"'); break; case '\\': b.append('\\'); break; case '/': b.append('/'); break;
          case 'b': b.append('\b'); break; case 'f': b.append('\f'); break; case 'n': b.append('\n'); break;
          case 'r': b.append('\r'); break; case 't': b.append('\t'); break;
          case 'u': b.append((char) Integer.parseInt(s.substring(i, i + 4), 16)); i += 4; break;
          default: throw new IllegalArgumentException("Bad escape at " + i); }
      } else if(c < 0x20) throw new IllegalArgumentException("Control character in string at " + i);
      else b.append(c); }
  }
  private Object num(){
    int st = i; while(i < s.length() && "+-0123456789.eE".indexOf(s.charAt(i)) >= 0) i++;
    if(st == i) throw new IllegalArgumentException("Bad JSON value at " + i);
    return new BigDecimal(s.substring(st, i));
  }

  // ---------- writer ----------
  public static String write(Object v){ StringBuilder b = new StringBuilder(); write(b, v); return b.toString(); }
  @SuppressWarnings("unchecked")
  private static void write(StringBuilder b, Object v){
    if(v == null) b.append("null");
    else if(v instanceof String x) quote(b, x);
    else if(v instanceof Boolean || v instanceof Integer || v instanceof Long || v instanceof Short) b.append(v);
    else if(v instanceof BigDecimal d) b.append(d.stripTrailingZeros().scale() < 0 ? d.setScale(0).toPlainString() : d.stripTrailingZeros().toPlainString());
    else if(v instanceof Number n){ double d = n.doubleValue(); if(Double.isFinite(d)) b.append(n); else b.append("null"); }
    else if(v instanceof Map<?, ?> m){ b.append('{'); boolean first = true;
      for(Map.Entry<?, ?> e : m.entrySet()){ if(!first) b.append(','); first = false; quote(b, String.valueOf(e.getKey())); b.append(':'); write(b, e.getValue()); }
      b.append('}'); }
    else if(v instanceof Collection<?> c){ b.append('['); boolean first = true; for(Object o : c){ if(!first) b.append(','); first = false; write(b, o); } b.append(']'); }
    else if(v instanceof Object[] a) write(b, Arrays.asList(a));
    else quote(b, v.toString());
  }
  private static void quote(StringBuilder b, String s){
    b.append('"');
    for(int k = 0; k < s.length(); k++){ char c = s.charAt(k);
      switch(c){ case '"': b.append("\\\""); break; case '\\': b.append("\\\\"); break; case '\n': b.append("\\n"); break;
        case '\r': b.append("\\r"); break; case '\t': b.append("\\t"); break;
        default: if(c < 0x20 || c == 0x2028 || c == 0x2029 || c == '<') b.append(String.format("\\u%04x", (int) c)); else b.append(c); } }
    b.append('"');
  }

  /** Ordered map literal helper: Json.obj("a", 1, "b", 2). */
  public static Map<String, Object> obj(Object... kv){
    Map<String, Object> m = new LinkedHashMap<>();
    for(int k = 0; k + 1 < kv.length; k += 2) m.put(String.valueOf(kv[k]), kv[k + 1]);
    return m;
  }
}
