; Robotik Fix Workshop: Windows setup (Inno Setup 6). (c) 2026 Robotik Fix Automobile Services Ltd.
#define Ver "1.0.0"
#define AppUrl "https://app.robotikfix.com/"
#define DbUrl "https://api-hq.robotikfix.com"
[Setup]
AppId={{6E0B8F0B-0C55-4C0B-9C0E-7B2B6C1F1A01}
AppName=Robotik Fix Workshop
AppVersion={#Ver}
AppVerName=Robotik Fix Workshop {#Ver}
AppPublisher=Robotik Fix Automobile Services Ltd.
AppPublisherURL=https://robotikfix.com
AppSupportURL=https://app.robotikfix.com/legal/support.html
AppSupportPhone=0803 251 6258
AppCopyright=(c) 2026 Robotik Fix Automobile Services Ltd.
VersionInfoVersion={#Ver}
DefaultDirName={autopf}\Robotik Fix\Workshop
DefaultGroupName=Robotik Fix
DisableProgramGroupPage=yes
DisableDirPage=auto
DisableWelcomePage=no
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
MinVersion=10.0.17763
ArchitecturesInstallIn64BitMode=x64compatible arm64
WizardStyle=modern
WizardSizePercent=120
WizardImageFile=wizard-164.bmp,wizard-246.bmp,wizard-328.bmp
WizardSmallImageFile=small-55.bmp,small-83.bmp,small-110.bmp
SetupIconFile=..\robotik.ico
UninstallDisplayIcon={app}\RobotikWorkshop.exe
UninstallDisplayName=Robotik Fix Workshop
LicenseFile=terms.txt
InfoBeforeFile=connection.txt
Compression=lzma2/max
SolidCompression=yes
CloseApplications=yes
OutputDir=..\out
OutputBaseFilename=Robotik-Workshop-Setup-{#Ver}
[Messages]
WelcomeLabel1=Welcome to Robotik Fix Workshop
WelcomeLabel2=This will put [name] on your computer.%n%nJob cards, quotations, invoices, payments, stock, bookings and your team, in one program that shares its records with the workshop's phones.%n%nSetup will:%n   1.  show you the terms%n   2.  explain how the program connects%n   3.  test the connection to the database%n   4.  install the program%n%nIt takes about two minutes. Need help? 0803 251 6258
WizardInfoBefore=How the program connects
InfoBeforeLabel=Please read how this program reaches your records.
FinishedLabel=Robotik Fix Workshop is installed. When it opens, it checks the connection once more. Then sign in with your own email and password.
[Tasks]
Name: desktopicon; Description: "Put an icon on the &desktop"
Name: startup; Description: "&Open the program when Windows starts"; Flags: unchecked
[Files]
Source: "..\build\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\..\..\LICENSE"; DestDir: "{app}"; DestName: "LICENSE.txt"; Flags: ignoreversion
Source: "webview2.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall; Check: NeedsWebView
[Icons]
Name: "{autoprograms}\Robotik Fix Workshop"; Filename: "{app}\RobotikWorkshop.exe"; AppUserModelID: "RobotikFix.Workshop"
Name: "{autodesktop}\Robotik Fix Workshop"; Filename: "{app}\RobotikWorkshop.exe"; AppUserModelID: "RobotikFix.Workshop"; Tasks: desktopicon
Name: "{autostartup}\Robotik Fix Workshop"; Filename: "{app}\RobotikWorkshop.exe"; Tasks: startup
[Run]
Filename: "{tmp}\webview2.exe"; Parameters: "/silent /install"; StatusMsg: "Adding Microsoft Edge WebView2 (needs the internet)..."; Check: NeedsWebView; Flags: waituntilterminated
Filename: "{app}\RobotikWorkshop.exe"; Description: "Open Robotik Fix Workshop now"; Flags: nowait postinstall skipifsilent
[Code]
const WV = 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
var Page: TWizardPage; LApp, LDb, LRes: TNewStaticText; Again: TNewButton; Tested: Boolean;
function Has(Root: Integer; Key: String): Boolean;
var V: String;
begin
  Result := RegQueryStringValue(Root, Key, 'pv', V) and (V <> '') and (V <> '0.0.0.0');
end;
function NeedsWebView: Boolean;
begin
  Result := not (Has(HKLM32, WV) or Has(HKCU, WV));
  if IsWin64 then Result := Result and not Has(HKLM64, WV);
end;
function Reach(Url, Key: String): Boolean;
var H: Variant;
begin
  Result := False;
  try
    H := CreateOleObject('WinHttp.WinHttpRequest.5.1');
    H.SetTimeouts(8000, 8000, 8000, 12000);
    H.Open('GET', Url, False);
    if Key <> '' then H.SetRequestHeader('apikey', Key);
    H.Send('');
    { 401 also proves that the database server answered: the full check, with the app's public key, is done by the program }
    Result := (H.Status = 200) or (H.Status = 401);
  except
  end;
end;
procedure Mark(L: TNewStaticText; Name: String; Ok: Boolean);
begin
  if Ok then begin L.Caption := 'OK    ' + Name + ' answered'; L.Font.Color := $003A6B0B; end
  else begin L.Caption := 'NO    ' + Name + ' could not be reached'; L.Font.Color := $002018B2; end;
end;
procedure Test(Sender: TObject);
var A, D: Boolean;
begin
  Again.Enabled := False; LRes.Caption := '';
  LApp.Font.Color := clWindowText; LDb.Font.Color := clWindowText;
  LApp.Caption := 'App server: checking...'; LDb.Caption := 'Workshop database: checking...'; WizardForm.Refresh;
  A := Reach('{#AppUrl}version.json', ''); Mark(LApp, 'App server (app.robotikfix.com)', A); WizardForm.Refresh;
  D := Reach('{#DbUrl}/auth/v1/health', ''); Mark(LDb, 'Workshop database (api-hq.robotikfix.com)', D);
  if A and D then LRes.Caption := 'This PC can reach your records. Press Next to continue.'
  else LRes.Caption := 'You can still install the program. It needs the internet the first time it opens. If your internet is working, the office network may be blocking these addresses: call or WhatsApp 0803 251 6258.';
  Again.Enabled := True; Tested := True;
end;
function Txt(Top: Integer): TNewStaticText;
begin
  Result := TNewStaticText.Create(Page); Result.Parent := Page.Surface; Result.Top := ScaleY(Top); Result.Width := Page.SurfaceWidth; Result.AutoSize := True; Result.WordWrap := True;
end;
procedure InitializeWizard;
begin
  Page := CreateCustomPage(wpInfoBefore, 'Test the database connection', 'Setup checks that this PC can reach the workshop''s server and database.');
  LApp := Txt(8); LApp.Font.Style := [fsBold]; LDb := Txt(40); LDb.Font.Style := [fsBold]; LRes := Txt(80);
  Again := TNewButton.Create(Page); Again.Parent := Page.Surface; Again.Top := ScaleY(160); Again.Width := ScaleX(120); Again.Height := WizardForm.NextButton.Height; Again.Caption := '&Check again'; Again.OnClick := @Test;
end;
procedure CurPageChanged(Id: Integer);
begin
  if (Id = Page.ID) and not Tested then Test(nil);
end;
procedure CurUninstallStepChanged(S: TUninstallStep);
var P: String;
begin
  P := ExpandConstant('{localappdata}\Robotik Fix\Workshop');
  if (S = usPostUninstall) and DirExists(P) and not UninstallSilent then
    if MsgBox('Also remove the workshop records kept on this PC?' + #13#10 + #13#10 + 'Records on the server are not touched. Choose No if any change on this PC has not been sent yet.', mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then DelTree(P, True, True, True);
end;
