package ng.robotikfix.enterprise;

import java.util.List;
import java.util.Map;

import static ng.robotikfix.enterprise.TestMain.*;

public final class JsonTests {
  public static void test_roundTrip(){
    Map<String, Object> m = Json.parseObject("{\"a\":1,\"b\":[true,null,\"x\\\"y\"],\"c\":{\"d\":-2.50e1}}");
    eq("1", m.get("a"), "number"); eq("[true, null, x\"y]", m.get("b"), "array");
    eq("{\"a\":1,\"b\":[true,null,\"x\\\"y\"],\"c\":{\"d\":-25}}", Json.write(m), "write");
  }
  public static void test_escapesHtml(){ eq("\"\\u003cscript>\"", Json.write("<script>"), "html-safe"); }
  public static void test_rejectsGarbage(){
    for(String bad : List.of("{", "{\"a\":}", "[1,]", "{\"a\":1} x", "tru")){
      try{ Json.parse(bad); throw new AssertionError("accepted " + bad); }catch(IllegalArgumentException expected){}
    }
  }
}
