# Clicks through the setup like a person, takes a picture of every page
param([string]$Setup, [string]$Shots)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public class W {
  delegate bool CB(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumWindows(CB c, IntPtr l);
  [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr p, CB c, IntPtr l);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] static extern IntPtr SendMessageTimeout(IntPtr h, int m, IntPtr w, StringBuilder l, int f, int t, out IntPtr r);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, int m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  public static string Cls(IntPtr h) { var s = new StringBuilder(200); GetClassName(h, s, 200); return s.ToString(); }
  public static string Txt(IntPtr h) { var s = new StringBuilder(4000); IntPtr r; SendMessageTimeout(h, 0x000D, (IntPtr)4000, s, 2, 3000, out r); return s.ToString(); }
  public static IntPtr Wizard() { IntPtr f = IntPtr.Zero; EnumWindows((h, l) => { if (IsWindowVisible(h) && Cls(h) == "TWizardForm") { f = h; return false; } return true; }, IntPtr.Zero); return f; }
  public static List<IntPtr> Kids(IntPtr p) { var a = new List<IntPtr>(); EnumChildWindows(p, (h, l) => { if (IsWindowVisible(h)) a.Add(h); return true; }, IntPtr.Zero); return a; }
}
'@
function Shot($n) { $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object Drawing.Bitmap $b.Width, $b.Height; $g = [Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size); $i.Save("$Shots\$n.png"); $g.Dispose(); $i.Dispose() }
function Press($w, $re) { foreach ($h in [W]::Kids($w)) { if ([W]::Txt($h) -match $re) { [void][W]::PostMessage($h, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero); return $true } }; return $false }
Start-Process $Setup -ArgumentList '/CURRENTUSER'
$w = [IntPtr]::Zero; foreach ($i in 1..60) { Start-Sleep 1; $w = [W]::Wizard(); if ($w -ne [IntPtr]::Zero) { break } }; if ($w -eq [IntPtr]::Zero) { Shot 'no-window'; throw 'setup window did not open' }
$seen = @()
foreach ($n in 1..14) {
  Start-Sleep 3; $w = [W]::Wizard(); if ($w -eq [IntPtr]::Zero) { break }; [void][W]::SetForegroundWindow($w)
  foreach ($k in 1..40) { $txt = ([W]::Kids($w) | ForEach-Object { [W]::Txt($_) } | Where-Object { $_ }) -join ' | '; if ($txt -notmatch 'checking\.\.\.|Please wait while Setup installs|Extracting') { break }; Start-Sleep 2 }
  $one = $txt -replace '\s+', ' '; $seen += $one; Write-Host "PAGE $n : $($one.Substring(0, [Math]::Min(700, $one.Length)))"; Shot ("setup-{0:d2}" -f $n)
  if ($one -match 'Workshop is installed') { [void](Press $w '^&?Finish$'); break }
  if ($one -match 'I &?accept') { [void](Press $w '^I &?accept'); Start-Sleep 1 }
  if (-not (Press $w '^&?Install$')) { [void](Press $w '^&?Next') }
}
$all = $seen -join "`n"
foreach ($m in 'Welcome to Robotik Fix Workshop', 'I &?accept', 'How the program connects', 'Test the database connection', 'App server .* answered', 'Workshop database .* answered', 'Workshop is installed') { if ($all -notmatch $m) { throw "setup page missing: $m" } }
Write-Host 'WIZARD OK'
