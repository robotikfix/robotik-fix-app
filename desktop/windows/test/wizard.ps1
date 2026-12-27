# Clicks through the setup like a person, takes a picture of every page
param([string]$Setup, [string]$Shots)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
$A = [System.Windows.Automation.AutomationElement]; $T = [System.Windows.Automation.TreeScope]; $PC = [System.Windows.Automation.PropertyCondition]
function Shot($n) { $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object Drawing.Bitmap $b.Width, $b.Height; $g = [Drawing.Graphics]::FromImage($i); $g.CopyFromScreen($b.Location, [Drawing.Point]::Empty, $b.Size); $i.Save("$Shots\$n.png"); $g.Dispose(); $i.Dispose() }
function Win { $A::RootElement.FindAll($T::Children, [System.Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.ClassName -in 'TWizardForm', 'TSelectLanguageForm', '#32770', 'TSetupForm' -or $_.Current.Name -match '^(Setup -|Select Setup)' } | Select-Object -First 1 }
function Find($w, $re) { $w.FindAll($T::Descendants, [System.Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.Name -match $re -and -not $_.Current.IsOffscreen } | Select-Object -First 1 }
function Press($w, $re) { $e = Find $w $re; if (-not $e) { return $false }; $p = $null
  foreach ($k in [System.Windows.Automation.InvokePattern]::Pattern, [System.Windows.Automation.SelectionItemPattern]::Pattern, [System.Windows.Automation.TogglePattern]::Pattern) { if ($e.TryGetCurrentPattern($k, [ref]$p)) { if ($p -is [System.Windows.Automation.InvokePattern]) { $p.Invoke() } elseif ($p -is [System.Windows.Automation.SelectionItemPattern]) { $p.Select() } else { $p.Toggle() }; return $true } }
  $r = $e.Current.BoundingRectangle; [System.Windows.Forms.Cursor]::Position = New-Object Drawing.Point ([int]($r.X + $r.Width / 2)), ([int]($r.Y + $r.Height / 2)); return $false }
Start-Process $Setup -ArgumentList '/CURRENTUSER'
$w = $null; foreach ($i in 1..60) { Start-Sleep 1; $w = Win; if ($w) { break } }; if (-not $w) { Shot 'no-window'; throw 'setup window did not open' }
$seen = @()
foreach ($n in 1..12) {
  Start-Sleep 3; $w = Win; if (-not $w) { break }
  if ($n -ge 4) { Start-Sleep 5 }
  $txt = ($w.FindAll($T::Descendants, [System.Windows.Automation.Condition]::TrueCondition) | Where-Object { -not $_.Current.IsOffscreen } | ForEach-Object { $_.Current.Name }) -join ' | '
  $seen += $txt; Write-Host "PAGE $n : $($txt.Substring(0, [Math]::Min(420, $txt.Length)))"; Shot ("setup-{0:d2}" -f $n)
  if ($txt -match 'is installed') { [void](Press $w '^Open Robotik Fix'); [void](Press $w '^&?Finish$'); break }
  if ($txt -match 'I accept|I &accept') { [void](Press $w '^I &?accept'); Start-Sleep 1 }
  if (-not (Press $w '^&?Install$')) { [void](Press $w '^&?Next') }
}
$all = $seen -join "`n"
foreach ($m in 'Welcome to Robotik Fix Workshop', 'accept', 'How the program connects', 'Test the database connection', 'App server .* answered', 'Workshop database .* answered', 'is installed') { if ($all -notmatch $m) { throw "setup page missing: $m" } }
Write-Host 'WIZARD OK'
