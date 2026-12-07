package ng.robotikfix.enterprise;

import java.lang.reflect.Method;
import java.lang.reflect.Modifier;
import java.util.*;

/**
 * Tiny test runner (JDK only, so the build needs no Maven Central): runs every public static void test_*() method of the
 * listed classes and prints PASS / FAIL. Exit code 1 if any test fails.
 */
public final class TestMain {
  public static void main(String[] args) throws Exception {
    List<Class<?>> suites = List.of(JsonTests.class, LicenceTests.class, ApiTests.class);
    int pass = 0, fail = 0; List<String> failed = new ArrayList<>();
    for(Class<?> c : suites){
      Method before = find(c, "beforeAll"), after = find(c, "afterAll");
      if(before != null){ try{ before.invoke(null); }catch(Exception e){ Throwable t = e.getCause() != null ? e.getCause() : e;
        System.out.println("SKIP/FAIL " + c.getSimpleName() + ": set-up failed: " + t); failed.add(c.getSimpleName() + " (set-up)"); fail++; continue; } }
      Method[] ms = c.getDeclaredMethods(); Arrays.sort(ms, Comparator.comparing(Method::getName));
      for(Method m : ms){
        if(!m.getName().startsWith("test_") || !Modifier.isStatic(m.getModifiers())) continue;
        String name = c.getSimpleName() + "." + m.getName();
        try{ m.invoke(null); System.out.println("PASS " + name); pass++; }
        catch(Exception e){ Throwable t = e.getCause() != null ? e.getCause() : e; System.out.println("FAIL " + name + ": " + t); if(!(t instanceof AssertionError)) t.printStackTrace(System.out); failed.add(name); fail++; }
      }
      if(after != null) try{ after.invoke(null); }catch(Exception e){ System.out.println("afterAll " + c.getSimpleName() + ": " + e.getCause()); }
    }
    System.out.println();
    System.out.println(pass + " passed, " + fail + " failed" + (failed.isEmpty() ? "" : ": " + failed));
    System.exit(fail == 0 ? 0 : 1);
  }
  private static Method find(Class<?> c, String n){ try{ return c.getDeclaredMethod(n); }catch(NoSuchMethodException e){ return null; } }

  // ---- assertions ----
  public static void eq(Object want, Object got, String what){ if(!Objects.equals(String.valueOf(want), String.valueOf(got))) throw new AssertionError(what + ": expected <" + want + "> but got <" + got + ">"); }
  public static void yes(boolean b, String what){ if(!b) throw new AssertionError(what); }
}
