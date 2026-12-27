# Presses a button of the installed program by its words
param([string]$Name)
Add-Type @'
using System; using System.Runtime.InteropServices; using System.Text;
public class P {
  delegate bool CB(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, CB c, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, StringBuilder l);
  [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, int m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  public static string Go(IntPtr w, string n) { string r = "missing"; EnumChildWindows(w, (h, l) => { var s = new StringBuilder(300); SendMessage(h, 0x000D, (IntPtr)300, s); if (s.ToString() == n && IsWindowVisible(h)) { if (!IsWindowEnabled(h)) r = "disabled"; else { PostMessage(h, 0x00F5, IntPtr.Zero, IntPtr.Zero); r = "pressed"; } return false; } return true; }, IntPtr.Zero); return r; }
}
'@
$p = Get-Process RobotikWorkshop | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
[P]::Go($p.MainWindowHandle, $Name)
