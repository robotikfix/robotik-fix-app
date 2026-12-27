// Robotik Fix Workshop for Windows. (c) 2026 Robotik Fix Automobile Services Ltd. All rights reserved.
// A small window around the web app: the same app, the same server and the same records as on the phones.
// Nothing secret is stored here. The key in app.json is the public one that every copy of the web app already carries;
// what a person can see is decided by the server after that person signs in.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Robotik
{
    static class Cfg
    {
        static readonly Dictionary<string, object> D = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(ReadText("app.json"));
        public static string Get(string k) { return Convert.ToString(D[k]); }
        public static Stream Open(string n) { return Assembly.GetExecutingAssembly().GetManifestResourceStream(n); }
        static string ReadText(string n) { using (var r = new StreamReader(Open(n))) return r.ReadToEnd(); }
        public static string Home { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Robotik Fix", "Workshop"); } }
        public static string Version { get { return Assembly.GetExecutingAssembly().GetName().Version.ToString(3); } }
    }

    static class Program
    {
        [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SetCurrentProcessExplicitAppUserModelID(string id);
        [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
        [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int c);

        [STAThread]
        static void Main()
        {
            bool first;
            using (var one = new Mutex(true, "Local\\" + Cfg.Get("id"), out first))
            {
                if (!first) { Front(); return; }
                ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12 | (SecurityProtocolType)12288;
                ServicePointManager.DnsRefreshTimeout = 0;   // “Check again” must not reuse an old address
                SetCurrentProcessExplicitAppUserModelID(Cfg.Get("id"));
                Application.EnableVisualStyles();
                Application.SetCompatibleTextRenderingDefault(false);
                Application.Run(new MainForm());
                GC.KeepAlive(one);
            }
        }
        static void Front()
        {
            var me = Process.GetCurrentProcess();
            foreach (var p in Process.GetProcessesByName(me.ProcessName))
                if (p.Id != me.Id && p.MainWindowHandle != IntPtr.Zero) { ShowWindow(p.MainWindowHandle, 9); SetForegroundWindow(p.MainWindowHandle); return; }
        }
    }

    class MainForm : Form
    {
        static readonly Color Navy = Color.FromArgb(31, 56, 100), Red = Color.FromArgb(178, 24, 32), Green = Color.FromArgb(11, 107, 58);
        readonly WebView2 web = new WebView2 { Dock = DockStyle.Fill, Visible = false };
        readonly Panel connect = new Panel { Dock = DockStyle.Fill, BackColor = Color.White, AutoScroll = true };
        readonly Label intro = L("", 11, FontStyle.Regular, Color.FromArgb(50, 56, 68)), sApp = L("", 12, FontStyle.Bold, Navy), sDb = L("", 12, FontStyle.Bold, Navy), result = L("", 11, FontStyle.Regular, Navy);
        readonly Button go = B("Continue to sign in", true), again = B("Check again", false);
        readonly string mark = Path.Combine(Cfg.Home, "connected.txt");
        bool ready, checking;

        static Label L(string t, float size, FontStyle st, Color c) { return new Label { Text = t, AutoSize = true, MaximumSize = new Size(620, 0), Font = new Font("Segoe UI", size, st), ForeColor = c, Margin = new Padding(0, 0, 0, 12) }; }
        static Button B(string t, bool main) { return new Button { Text = t, AutoSize = true, MinimumSize = new Size(190, 44), Font = new Font("Segoe UI", 11, FontStyle.Bold), FlatStyle = FlatStyle.Flat, BackColor = main ? Navy : Color.White, ForeColor = main ? Color.White : Navy, Margin = new Padding(0, 8, 12, 0), UseVisualStyleBackColor = false }; }

        public MainForm()
        {
            AutoScaleMode = AutoScaleMode.Dpi;
            Text = Cfg.Get("name"); MinimumSize = new Size(420, 560); StartPosition = FormStartPosition.CenterScreen; BackColor = Color.White;
            var area = Screen.PrimaryScreen.WorkingArea; ClientSize = new Size(Math.Min(1280, area.Width - 40), Math.Min(840, area.Height - 60));
            if (area.Width < 1400) WindowState = FormWindowState.Maximized;
            Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
            Controls.Add(web); Controls.Add(connect); BuildConnect(); BuildMenu();
            Shown += async (s, e) => await Start();
        }

        void BuildMenu()
        {
            var m = new MenuStrip { BackColor = Color.White, Font = new Font("Segoe UI", 9.5f), AccessibleName = "Main menu" };
            var app = new ToolStripMenuItem("&App");
            app.DropDownItems.Add(new ToolStripMenuItem("&Refresh", null, (s, e) => { if (ready && web.Visible) web.CoreWebView2.Reload(); }) { ShortcutKeys = Keys.F5 });
            app.DropDownItems.Add(new ToolStripMenuItem("&Print…", null, (s, e) => { if (ready && web.Visible) web.CoreWebView2.ShowPrintUI(CoreWebView2PrintDialogKind.Browser); }) { ShortcutKeys = Keys.Control | Keys.P });
            app.DropDownItems.Add(new ToolStripSeparator());
            app.DropDownItems.Add(new ToolStripMenuItem("E&xit", null, (s, e) => Close()));
            var con = new ToolStripMenuItem("&Connection"); con.DropDownItems.Add(new ToolStripMenuItem("&Check the connection", null, async (s, e) => { ShowConnect(true); await Check(); }));
            var help = new ToolStripMenuItem("&Help");
            help.DropDownItems.Add(new ToolStripMenuItem("&Support page", null, (s, e) => Out(Cfg.Get("url") + "legal/support.html")));
            help.DropDownItems.Add(new ToolStripMenuItem("&Privacy policy", null, (s, e) => Out(Cfg.Get("url") + "legal/privacy.html")));
            help.DropDownItems.Add(new ToolStripMenuItem("&About", null, (s, e) => MessageBox.Show(this, Cfg.Get("name") + " for Windows " + Cfg.Version + "\n\nRobotik Fix Automobile Services Ltd.\n142 Lekki-Epe Expressway, Ikate, Lekki, Lagos\nCall or WhatsApp " + Cfg.Get("phone") + "\n\nServer: " + Cfg.Get("host") + "\n(c) 2026. All rights reserved.", "About", MessageBoxButtons.OK, MessageBoxIcon.Information)));
            m.Items.AddRange(new ToolStripItem[] { app, con, help }); MainMenuStrip = m; Controls.Add(m);
        }

        void BuildConnect()
        {
            var box = new FlowLayoutPanel { FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoSize = true, Location = new Point(40, 30) };
            var pic = new PictureBox { Size = new Size(84, 84), SizeMode = PictureBoxSizeMode.Zoom, Margin = new Padding(0, 0, 0, 12), AccessibleName = "Robotik Fix logo" };
            using (var s = Cfg.Open("logo.png")) pic.Image = new Bitmap(s);
            box.Controls.Add(pic); box.Controls.Add(L("Connect to your workshop", 20, FontStyle.Bold, Navy)); box.Controls.Add(intro); box.Controls.Add(sApp); box.Controls.Add(sDb); box.Controls.Add(result);
            var row = new FlowLayoutPanel { AutoSize = true }; row.Controls.Add(go); row.Controls.Add(again); box.Controls.Add(row);
            box.Controls.Add(L("No password is kept in this program. Need help? Call or WhatsApp " + Cfg.Get("phone") + ".", 9.5f, FontStyle.Regular, Color.FromArgb(80, 88, 104)));
            connect.Controls.Add(box);
            go.Click += async (s, e) => await OpenApp(); again.Click += async (s, e) => await Check();
        }

        void ShowConnect(bool on) { connect.Visible = on; web.Visible = !on; if (on) { connect.BringToFront(); MainMenuStrip.SendToBack(); } }

        async Task Start()
        {
            bool before = File.Exists(mark);
            intro.Text = before ? "The program checks that it can reach the workshop's server and database." : "Welcome. This PC will use the same records as the workshop's phones. The program first checks that it can reach the server and the database. Then you sign in with your own email and password.";
            if (!await Prepare()) return;
            if (before) { await OpenApp(); return; }
            ShowConnect(true); await Check();
        }

        async Task<bool> Prepare()
        {
            try
            {
                Directory.CreateDirectory(Cfg.Home);
                CoreWebView2EnvironmentOptions opt = null;
#if TESTPORT    // only in the copy the automatic test uses, never in the setup file
                opt = new CoreWebView2EnvironmentOptions("--remote-debugging-port=9333");
#endif
                var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Cfg.Home, "Data"), opt);
                await web.EnsureCoreWebView2Async(env);
            }
            catch (Exception ex)
            {
                ShowConnect(true); go.Enabled = again.Enabled = false; result.ForeColor = Red;
                result.Text = "Microsoft Edge WebView2, a Windows part this program needs, is missing or damaged. Run the setup file again while connected to the internet.\n\n(" + ex.Message + ")"; return false;
            }
            var c = web.CoreWebView2; var st = c.Settings;
            st.AreDevToolsEnabled = false; st.IsStatusBarEnabled = false; st.IsPasswordAutosaveEnabled = false; st.IsGeneralAutofillEnabled = false; st.IsBuiltInErrorPageEnabled = false; st.AreHostObjectsAllowed = false; st.IsWebMessageEnabled = false;
            // the first time only: tell the web app which database this workshop uses, so nobody has to type an address
            var js = new JavaScriptSerializer(); string origin = new Uri(Cfg.Get("url")).GetLeftPart(UriPartial.Authority), k = js.Serialize(Cfg.Get("databaseSetting"));
            string v = js.Serialize(js.Serialize(new Dictionary<string, string> { { "url", Cfg.Get("database") }, { "key", Cfg.Get("publicKey") } }));
            await c.AddScriptToExecuteOnDocumentCreatedAsync("(function(){try{if(window.top!==window||location.origin!==" + js.Serialize(origin) + ")return;if(!localStorage.getItem('rf_windows_db')){if(!localStorage.getItem(" + k + "))localStorage.setItem(" + k + "," + v + ");localStorage.setItem('rf_windows_db','1');}}catch(e){}})();");
            c.NavigationStarting += (s, e) => { if (!Ours(e.Uri)) { e.Cancel = true; Out(e.Uri); } };
            c.NewWindowRequested += (s, e) => { if (!Ours(e.Uri)) { e.Handled = true; Out(e.Uri); } };
            c.PermissionRequested += (s, e) => { if (!Ours(e.Uri)) e.State = CoreWebView2PermissionState.Deny; };
            c.NavigationCompleted += (s, e) => { if (!e.IsSuccess && e.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled) { ShowConnect(true); var t = Check(); } };
            c.DocumentTitleChanged += (s, e) => Text = string.IsNullOrWhiteSpace(c.DocumentTitle) ? Cfg.Get("name") : c.DocumentTitle;
            c.ProcessFailed += (s, e) => { if (e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessExited || e.ProcessFailedKind == CoreWebView2ProcessFailedKind.RenderProcessUnresponsive) BeginInvoke((Action)(() => c.Reload())); };
            ready = true; return true;
        }

        // pages of this app, and the blank pages it writes its own print-outs into
        static bool Ours(string u)
        {
            if (string.IsNullOrEmpty(u) || u == "about:blank" || u.StartsWith("about:srcdoc")) return true;
            string own = new Uri(Cfg.Get("url")).GetLeftPart(UriPartial.Authority);
            if (u.StartsWith("blob:" + own + "/", StringComparison.OrdinalIgnoreCase)) return true;
            Uri x; return Uri.TryCreate(u, UriKind.Absolute, out x) && x.Scheme == "https" && x.IsDefaultPort && string.Equals(x.Host, Cfg.Get("host"), StringComparison.OrdinalIgnoreCase);
        }
        // everything else (WhatsApp, maps, email, phone) opens in the person's own browser or program
        static void Out(string u)
        {
            Uri x; if (!Uri.TryCreate(u, UriKind.Absolute, out x)) return;
            if (Array.IndexOf(new[] { "https", "http", "mailto", "tel", "sms", "whatsapp" }, x.Scheme) < 0) return;
            try { Process.Start(new ProcessStartInfo(x.AbsoluteUri) { UseShellExecute = true }); } catch { }
        }

        async Task OpenApp()
        {
            if (!ready) return;
            try { File.WriteAllText(mark, DateTime.Now.ToString("s")); } catch { }
            ShowConnect(false); web.CoreWebView2.Navigate(Cfg.Get("url")); web.Focus(); await Task.Yield();
        }

        async Task Check()
        {
            if (checking) return; checking = true; again.Enabled = false; result.Text = "";
            sApp.ForeColor = sDb.ForeColor = Navy; sApp.Text = "…  App server: checking"; sDb.Text = "…  Workshop database: checking";
            string a = await Reach(Cfg.Get("url") + "version.json", null), d = await Reach(Cfg.Get("database") + "/auth/v1/settings", Cfg.Get("publicKey"));
            Say(sApp, "App server", a); Say(sDb, "Workshop database", d);
            bool ok = a == "" && d == "", before = File.Exists(mark);
            result.ForeColor = ok ? Green : Red;
            result.Text = ok ? "Connected. Sign in with your own email and password." : before ? "You can still open the app and work with what is on this PC. Changes are sent when the connection returns." : "Check the internet on this PC, then press “Check again”. The first opening needs the internet.";
            go.Text = ok ? "Continue to sign in" : "Open without connection"; go.Enabled = ready && (ok || before); again.Enabled = true; checking = false; (go.Enabled ? go : again).Focus();
        }
        static void Say(Label l, string n, string err) { l.ForeColor = err == "" ? Green : Red; l.Text = err == "" ? "✓  " + n + ": connected" : "✗  " + n + ": " + err; }
        static async Task<string> Reach(string u, string key)
        {
            try
            {
                using (var h = new HttpClient { Timeout = TimeSpan.FromSeconds(15) }) using (var q = new HttpRequestMessage(HttpMethod.Get, u))
                {
                    if (key != null) q.Headers.Add("apikey", key);
                    using (var r = await h.SendAsync(q)) return r.IsSuccessStatusCode ? "" : "the server answered " + (int)r.StatusCode;
                }
            }
            catch (TaskCanceledException) { return "no answer in 15 seconds"; }
            catch (Exception ex) { var w = ex.InnerException as WebException; return w != null && w.Status == WebExceptionStatus.TrustFailure ? "the secure certificate was not accepted. Check this PC's date and time" : "could not be reached"; }
        }
    }
}
