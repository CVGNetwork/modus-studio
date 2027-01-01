// MODUS Studio — portable Windows launcher / desktop shell.
// C# 5 compatible (compiles with the .NET Framework 4 csc.exe that ships with Windows).
//
// Normal run: applies any pending update, starts the bundled Bun server hidden,
// opens MODUS in its own Edge/Chrome app window, and keeps a tray icon with
// Open / Check for updates / Open data folder / Quit.
// --apply-update-only : apply data\updates\pending.json and exit (0 ok, 1 failed).
// --headless          : start the bundled server without browser or tray UI.

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;

static class Program
{
    private static string AppDir;
    private static string DataDir;
    private static string LogDir;
    private static string UpdatesDir;
    private static string Port = "8787";
    private static Process serverProcess;
    private static bool externalServer = false;
    private static bool quitting = false;
    private static NotifyIcon tray;
    private static System.Windows.Forms.Timer exitTimer;
    private static Mutex instanceMutex;
    private static StreamWriter serverLogWriter;
    private static readonly object logLock = new object();
    private static string serverLogPath;

    [STAThread]
    static int Main(string[] args)
    {
        bool applyOnly = HasArg(args, "--apply-update-only");
        bool headless = HasArg(args, "--headless") || HasArg(args, "--no-browser");

        try
        {
            AppDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\', '/');
            Environment.CurrentDirectory = AppDir;
        }
        catch { AppDir = "."; }

        try { CopyEnvIfMissing(); } catch { }
        try { DataDir = ResolveDataDir(); } catch { DataDir = Path.Combine(AppDir, "data"); }
        LogDir = Path.Combine(DataDir, "logs");
        UpdatesDir = Path.Combine(DataDir, "updates");
        try { Directory.CreateDirectory(LogDir); } catch { }
        try { Port = ReadPort(); } catch { Port = "8787"; }

        if (applyOnly)
        {
            bool ok = ApplyPendingUpdate();
            return ok ? 0 : 1;
        }
        if (headless)
        {
            return RunHeadless();
        }
        return RunGui();
    }

    private static bool HasArg(string[] args, string name)
    {
        for (int i = 0; i < args.Length; i++)
        {
            if (string.Equals(args[i], name, StringComparison.OrdinalIgnoreCase)) return true;
        }
        return false;
    }

    // ---------- Paths, env, logging ----------

    private static string BaseUrl { get { return "http://127.0.0.1:" + Port + "/"; } }

    private static string ReadEnvValue(string name, string fallback)
    {
        try
        {
            string env = Path.Combine(AppDir, ".env");
            if (!File.Exists(env)) return fallback;
            string[] lines = File.ReadAllLines(env);
            for (int i = 0; i < lines.Length; i++)
            {
                string line = lines[i].Trim();
                if (line.Length == 0 || line.StartsWith("#")) continue;
                int eq = line.IndexOf('=');
                if (eq <= 0) continue;
                string key = line.Substring(0, eq).Trim();
                if (!string.Equals(key, name, StringComparison.Ordinal)) continue;
                string val = line.Substring(eq + 1).Trim();
                if (val.Length >= 2 && ((val.StartsWith("\"") && val.EndsWith("\"")) || (val.StartsWith("'") && val.EndsWith("'"))))
                {
                    val = val.Substring(1, val.Length - 2);
                }
                return val;
            }
        }
        catch { }
        return fallback;
    }

    private static void CopyEnvIfMissing()
    {
        string env = Path.Combine(AppDir, ".env");
        string example = Path.Combine(AppDir, ".env.example");
        if (!File.Exists(env) && File.Exists(example)) File.Copy(example, env, true);
    }

    private static string ResolveDataDir()
    {
        string custom = ReadEnvValue("MODUS_DATA_DIR", "");
        if (!string.IsNullOrEmpty(custom))
        {
            if (Path.IsPathRooted(custom)) return custom;
            return Path.GetFullPath(Path.Combine(AppDir, custom));
        }
        return Path.Combine(AppDir, "data");
    }

    private static string ReadPort()
    {
        string raw = ReadEnvValue("MODUS_PORT", "8787");
        int p;
        if (int.TryParse(raw, out p) && p > 0 && p < 65536) return p.ToString();
        return "8787";
    }

    private static void Log(string message)
    {
        try
        {
            Directory.CreateDirectory(LogDir);
            string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + message + Environment.NewLine;
            lock (logLock)
            {
                File.AppendAllText(Path.Combine(LogDir, "launcher.log"), line, new UTF8Encoding(false));
            }
        }
        catch { }
    }

    private static void LogUpdate(string message)
    {
        try
        {
            Directory.CreateDirectory(UpdatesDir);
            string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + message + Environment.NewLine;
            File.AppendAllText(Path.Combine(UpdatesDir, "apply.log"), line, new UTF8Encoding(false));
        }
        catch { }
        Log("[update] " + message);
    }

    // ---------- Pending update application ----------

    private static string ReadJsonString(string json, string key)
    {
        if (json == null) return "";
        Match m = Regex.Match(json, "\"" + Regex.Escape(key) + "\"\\s*:\\s*\"((?:\\\\.|[^\"\\\\])*)\"");
        if (!m.Success) return "";
        string v = m.Groups[1].Value;
        v = v.Replace("\\\\", "\\").Replace("\\\"", "\"").Replace("\\/", "/");
        return v;
    }

    private static string Sha256File(string path)
    {
        using (FileStream fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
        using (SHA256 sha = SHA256.Create())
        {
            byte[] hash = sha.ComputeHash(fs);
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < hash.Length; i++) sb.Append(hash[i].ToString("x2"));
            return sb.ToString();
        }
    }

    private static bool ApplyPendingUpdate()
    {
        string pendingFile = Path.Combine(UpdatesDir, "pending.json");
        if (!File.Exists(pendingFile))
        {
            LogUpdate("No pending update.");
            return true;
        }
        string stageDir = null;
        try
        {
            string json = File.ReadAllText(pendingFile, Encoding.UTF8);
            string version = ReadJsonString(json, "version");
            string filename = ReadJsonString(json, "filename");
            string sha256 = ReadJsonString(json, "sha256");
            if (string.IsNullOrEmpty(filename) || !Regex.IsMatch(filename, "^[A-Za-z0-9._-]+$"))
            {
                LogUpdate("Pending update has an invalid filename.");
                return false;
            }
            string zipPath = Path.Combine(UpdatesDir, filename);
            if (!File.Exists(zipPath))
            {
                LogUpdate("Pending package is missing: " + zipPath);
                return false;
            }
            FileInfo fi = new FileInfo(zipPath);
            if (fi.Length < 1024 * 1024)
            {
                LogUpdate("Pending package is too small (" + fi.Length + " bytes).");
                return false;
            }
            string actual = Sha256File(zipPath);
            if (string.IsNullOrEmpty(sha256) || !string.Equals(actual, sha256, StringComparison.OrdinalIgnoreCase))
            {
                LogUpdate("SHA-256 check failed for " + filename + " (got " + actual + ").");
                return false;
            }

            LogUpdate("Applying update " + version + " from " + filename + ".");
            stageDir = Path.Combine(UpdatesDir, "stage-" + DateTime.Now.Ticks.ToString());
            Directory.CreateDirectory(stageDir);

            string tar = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "System32", "tar.exe");
            if (!File.Exists(tar)) tar = "tar.exe";
            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = tar;
            psi.Arguments = "-xf " + QuoteArg(zipPath) + " -C " + QuoteArg(stageDir);
            psi.WorkingDirectory = AppDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardError = true;
            psi.RedirectStandardOutput = true;
            using (Process p = Process.Start(psi))
            {
                string err = p.StandardError.ReadToEnd();
                if (!p.WaitForExit(180000))
                {
                    try { p.Kill(); } catch { }
                    LogUpdate("Extracting the update timed out.");
                    return false;
                }
                if (p.ExitCode != 0)
                {
                    LogUpdate("Could not extract the update ZIP (exit " + p.ExitCode + "): " + Shorten(err, 400));
                    return false;
                }
            }

            string root = stageDir;
            string nested = Path.Combine(stageDir, "MODUS");
            if (Directory.Exists(nested)) root = nested;
            if (!Directory.Exists(Path.Combine(root, "server")) || !File.Exists(Path.Combine(root, "package.json")))
            {
                LogUpdate("The update package does not contain a MODUS app (server folder + package.json missing).");
                return false;
            }

            string[] dirs = new string[] { "server", "dist", "node_modules", "seed", "plugins", "src" };
            for (int i = 0; i < dirs.Length; i++)
            {
                string src = Path.Combine(root, dirs[i]);
                string dst = Path.Combine(AppDir, dirs[i]);
                if (!Directory.Exists(src)) continue;
                try
                {
                    if (Directory.Exists(dst)) Directory.Delete(dst, true);
                }
                catch (Exception ex)
                {
                    LogUpdate("Could not remove old " + dirs[i] + " folder: " + ex.Message);
                    return false;
                }
                CopyDirectory(src, dst);
                LogUpdate("Replaced " + dirs[i] + ".");
            }
            string[] files = new string[] { "package.json", "README.md", "README.txt", "VERSION", ".env.example", "update-defaults.json" };
            for (int i = 0; i < files.Length; i++)
            {
                string src = Path.Combine(root, files[i]);
                if (!File.Exists(src)) continue;
                File.Copy(src, Path.Combine(AppDir, files[i]), true);
                LogUpdate("Replaced " + files[i] + ".");
            }

            // Clean up only after every copy has succeeded.
            try { File.Delete(pendingFile); } catch { }
            try { File.Delete(Path.Combine(UpdatesDir, "restart.flag")); } catch { }
            SafeDeleteDir(stageDir);
            stageDir = null;
            try { File.Delete(zipPath); } catch { }
            LogUpdate("Update " + version + " applied.");
            return true;
        }
        catch (Exception ex)
        {
            LogUpdate("Update failed: " + ex.Message);
            if (stageDir != null) SafeDeleteDir(stageDir);
            return false;
        }
    }

    private static void CopyDirectory(string src, string dst)
    {
        Directory.CreateDirectory(dst);
        string[] dirs = Directory.GetDirectories(src);
        for (int i = 0; i < dirs.Length; i++)
        {
            string name = Path.GetFileName(dirs[i]);
            CopyDirectory(dirs[i], Path.Combine(dst, name));
        }
        string[] files = Directory.GetFiles(src);
        for (int i = 0; i < files.Length; i++)
        {
            File.Copy(files[i], Path.Combine(dst, Path.GetFileName(files[i])), true);
        }
    }

    private static void SafeDeleteDir(string dir)
    {
        try { if (dir != null && Directory.Exists(dir)) Directory.Delete(dir, true); } catch { }
    }

    private static string Shorten(string s, int max)
    {
        if (string.IsNullOrEmpty(s)) return "";
        s = s.Replace("\r", " ").Replace("\n", " ").Trim();
        if (s.Length <= max) return s;
        return s.Substring(0, max) + "…";
    }

    // ---------- Server process ----------

    private static string QuoteArg(string a)
    {
        if (a == null) return "\"\"";
        if (a.Length > 0 && a.IndexOfAny(new char[] { ' ', '\t', '"' }) < 0) return a;
        StringBuilder sb = new StringBuilder();
        sb.Append('"');
        int backslashes = 0;
        for (int i = 0; i < a.Length; i++)
        {
            char c = a[i];
            if (c == '\\')
            {
                backslashes++;
            }
            else if (c == '"')
            {
                sb.Append('\\', backslashes * 2 + 1);
                sb.Append('"');
                backslashes = 0;
            }
            else
            {
                if (backslashes > 0) { sb.Append('\\', backslashes); backslashes = 0; }
                sb.Append(c);
            }
        }
        if (backslashes > 0) sb.Append('\\', backslashes * 2);
        sb.Append('"');
        return sb.ToString();
    }

    private static bool HealthCheck()
    {
        try
        {
            HttpWebRequest req = (HttpWebRequest)WebRequest.Create(BaseUrl + "api/health");
            req.Method = "GET";
            req.Timeout = 800;
            req.ReadWriteTimeout = 800;
            req.Proxy = null;
            req.KeepAlive = false;
            using (HttpWebResponse res = (HttpWebResponse)req.GetResponse())
            {
                return res.StatusCode == HttpStatusCode.OK;
            }
        }
        catch { return false; }
    }

    private static void CloseServerLog()
    {
        lock (logLock)
        {
            try { if (serverLogWriter != null) { serverLogWriter.Flush(); serverLogWriter.Dispose(); } } catch { }
            serverLogWriter = null;
        }
    }

    private static void AppendServerLog(string line)
    {
        lock (logLock)
        {
            try { if (serverLogWriter != null) { serverLogWriter.WriteLine(line); serverLogWriter.Flush(); } } catch { }
        }
    }

    private static string TailServerLog(int lines)
    {
        try
        {
            if (string.IsNullOrEmpty(serverLogPath) || !File.Exists(serverLogPath)) return "(no server log yet)";
            using (FileStream fs = new FileStream(serverLogPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            using (StreamReader sr = new StreamReader(fs, Encoding.UTF8))
            {
                string text = sr.ReadToEnd();
                string[] all = text.Replace("\r\n", "\n").Split('\n');
                int start = Math.Max(0, all.Length - lines);
                StringBuilder sb = new StringBuilder();
                for (int i = start; i < all.Length; i++)
                {
                    if (all[i].Trim().Length == 0) continue;
                    sb.AppendLine(all[i]);
                }
                string outText = sb.ToString().Trim();
                return outText.Length > 3000 ? outText.Substring(outText.Length - 3000) : outText;
            }
        }
        catch { return "(could not read server log)"; }
    }

    private static bool StartServer()
    {
        externalServer = false;
        if (HealthCheck())
        {
            // Another MODUS server already serves this port (for example Start MODUS.cmd).
            externalServer = true;
            Log("A MODUS server is already answering on " + BaseUrl + " — reusing it.");
            return true;
        }
        string bunPath = Path.Combine(AppDir, "runtime", "bun.exe");
        if (!File.Exists(bunPath))
        {
            Log("runtime\\bun.exe is missing.");
            return false;
        }
        try
        {
            Directory.CreateDirectory(LogDir);
            serverLogPath = Path.Combine(LogDir, "modus-server.log");
            CloseServerLog();
            FileStream fs = new FileStream(serverLogPath, FileMode.Create, FileAccess.Write, FileShare.ReadWrite);
            serverLogWriter = new StreamWriter(fs, new UTF8Encoding(false));
            serverLogWriter.AutoFlush = true;

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = bunPath;
            psi.Arguments = "run server/index.ts";
            psi.WorkingDirectory = AppDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;
            psi.EnvironmentVariables["MODUS_LAUNCHED_BY"] = "MODUS.exe";
            if (psi.EnvironmentVariables.ContainsKey("BUN_INSTALL_CACHE_DIR") == false)
            {
                try { psi.EnvironmentVariables["BUN_INSTALL_CACHE_DIR"] = Path.Combine(Path.GetTempPath(), "modus-bun-cache"); } catch { }
            }

            Process proc = new Process();
            proc.StartInfo = psi;
            proc.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e) { if (e.Data != null) AppendServerLog(e.Data); };
            proc.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) { if (e.Data != null) AppendServerLog(e.Data); };
            proc.EnableRaisingEvents = true;
            if (!proc.Start())
            {
                Log("The bundled Bun runtime could not start.");
                CloseServerLog();
                return false;
            }
            proc.BeginOutputReadLine();
            proc.BeginErrorReadLine();
            serverProcess = proc;
            Log("Started server PID " + proc.Id + " on " + BaseUrl);
            return true;
        }
        catch (Exception ex)
        {
            Log("Could not start the server: " + ex.Message);
            CloseServerLog();
            return false;
        }
    }

    private static bool WaitForServer(int timeoutMs)
    {
        Stopwatch sw = Stopwatch.StartNew();
        while (sw.ElapsedMilliseconds < timeoutMs)
        {
            if (HealthCheck())
            {
                Log("Server is ready after " + sw.ElapsedMilliseconds + " ms.");
                return true;
            }
            if (!externalServer && serverProcess != null && serverProcess.HasExited)
            {
                Log("Server exited early with code " + serverProcess.ExitCode + ".");
                return false;
            }
            Thread.Sleep(300);
        }
        Log("Server did not answer within " + timeoutMs + " ms.");
        return false;
    }

    private static void KillServerTree()
    {
        Process proc = serverProcess;
        serverProcess = null;
        if (proc == null) return;
        try
        {
            if (!proc.HasExited)
            {
                Log("Stopping server PID " + proc.Id + ".");
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = "taskkill.exe";
                psi.Arguments = "/PID " + proc.Id.ToString() + " /T /F";
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                using (Process killer = Process.Start(psi))
                {
                    if (killer != null) killer.WaitForExit(5000);
                }
                if (!proc.HasExited)
                {
                    try { proc.Kill(); } catch { }
                }
            }
        }
        catch (Exception ex) { Log("Stop server: " + ex.Message); }
        finally
        {
            try { proc.Dispose(); } catch { }
            CloseServerLog();
        }
    }

    // ---------- Browser / projector window ----------

    private static string FindBrowser()
    {
        List<string> candidates = new List<string>();
        string pf = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
        string pf86 = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);
        string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        candidates.Add(Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"));
        candidates.Add(Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe"));
        candidates.Add(Path.Combine(local, @"Microsoft\Edge\Application\msedge.exe"));
        candidates.Add(Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"));
        candidates.Add(Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"));
        candidates.Add(Path.Combine(local, @"Google\Chrome\Application\chrome.exe"));
        for (int i = 0; i < candidates.Count; i++)
        {
            try { if (File.Exists(candidates[i])) return candidates[i]; } catch { }
        }
        return null;
    }

    private static void OpenUrl(string url, bool cacheBust)
    {
        try
        {
            if (cacheBust)
            {
                string sep = url.IndexOf('?') >= 0 ? "&" : "?";
                url = url + sep + "updated=" + DateTime.Now.Ticks.ToString();
            }
            string browser = FindBrowser();
            if (browser != null)
            {
                string profileDir = Path.Combine(DataDir, "browser-profile");
                try { Directory.CreateDirectory(profileDir); } catch { }
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = browser;
                psi.Arguments = "--app=" + QuoteArg(url) + " --window-size=1440,920 --user-data-dir=" + QuoteArg(profileDir);
                psi.WorkingDirectory = AppDir;
                psi.UseShellExecute = false;
                Process.Start(psi);
                Log("Opened app window: " + url);
                return;
            }
            ProcessStartInfo fallback = new ProcessStartInfo();
            fallback.FileName = url;
            fallback.UseShellExecute = true;
            Process.Start(fallback);
            Log("Opened default browser: " + url);
        }
        catch (Exception ex)
        {
            Log("Could not open the browser: " + ex.Message);
        }
    }

    private static void OpenApp(bool cacheBust)
    {
        OpenUrl(BaseUrl, cacheBust);
    }

    // ---------- Tray GUI ----------

    private static void ShowBalloon(string title, string text)
    {
        try
        {
            if (tray != null && tray.Visible) tray.ShowBalloonTip(3000, title, text, ToolTipIcon.Info);
        }
        catch { }
    }

    private static void QuitApplication()
    {
        if (quitting) return;
        quitting = true;
        Log("Quit requested.");
        try { if (exitTimer != null) { exitTimer.Stop(); exitTimer.Dispose(); exitTimer = null; } } catch { }
        try { if (tray != null) { tray.Visible = false; tray.Dispose(); tray = null; } } catch { }
        KillServerTree();
        try { if (instanceMutex != null) instanceMutex.ReleaseMutex(); } catch { }
        try { if (instanceMutex != null) instanceMutex.Dispose(); } catch { }
        Application.ExitThread();
    }

    private static void OnServerTimerTick(object sender, EventArgs e)
    {
        if (quitting) return;
        if (externalServer) return;
        Process proc = serverProcess;
        if (proc == null) return;
        bool exited;
        try { exited = proc.HasExited; } catch { exited = true; }
        if (!exited) return;

        int code = -1;
        try { code = proc.ExitCode; } catch { }
        Log("Server process exited with code " + code + ".");
        serverProcess = null;
        CloseServerLog();

        string restartFlag = Path.Combine(UpdatesDir, "restart.flag");
        if (File.Exists(restartFlag))
        {
            try { File.Delete(restartFlag); } catch { }
            Log("Restart requested after update install.");
            bool ok = ApplyPendingUpdate();
            if (!ok) Log("Update apply failed; starting the current version.");
            if (StartServer())
            {
                if (WaitForServer(90000))
                {
                    OpenApp(true);
                    ShowBalloon("MODUS Studio", ok ? "Update installed. MODUS restarted." : "MODUS restarted. The update could not be applied; check the log.");
                    return;
                }
                ShowBalloon("MODUS Studio", "The server did not start after the update. Open the data\\logs folder for details.");
                QuitApplication();
                return;
            }
            ShowBalloon("MODUS Studio", "The bundled runtime could not start.");
            QuitApplication();
            return;
        }

        ShowBalloon("MODUS Studio", "The MODUS server stopped. Open the data\\logs folder for details.");
        QuitApplication();
    }

    private static int RunGui()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);

        bool created = false;
        try
        {
            instanceMutex = new Mutex(true, "Global\\MODUSStudioLauncher", out created);
        }
        catch
        {
            try { instanceMutex = new Mutex(true, "Local\\MODUSStudioLauncher", out created); }
            catch { created = true; }
        }
        if (!created)
        {
            Log("Another MODUS launcher is already running — opening the existing app.");
            OpenApp(false);
            return 0;
        }

        Log("MODUS launcher starting. Version file: " + ReadVersionFile() + ".");
        ApplyPendingUpdate();

        if (!StartServer())
        {
            MessageBox.Show("MODUS could not start because runtime\\bun.exe is missing or failed.\r\n\r\nExtract the full MODUS ZIP again, or read data\\logs\\launcher.log.", "MODUS Studio", MessageBoxButtons.OK, MessageBoxIcon.Error);
            try { if (instanceMutex != null) instanceMutex.ReleaseMutex(); } catch { }
            return 1;
        }
        if (!WaitForServer(90000))
        {
            string tail = externalServer ? "(external server not ready)" : TailServerLog(24);
            Log("Startup failed. Log tail: " + Shorten(tail, 900));
            MessageBox.Show("MODUS did not answer on " + BaseUrl + "\r\n\r\nServer log:\r\n" + tail, "MODUS Studio", MessageBoxButtons.OK, MessageBoxIcon.Error);
            KillServerTree();
            try { if (instanceMutex != null) instanceMutex.ReleaseMutex(); } catch { }
            return 1;
        }

        OpenApp(false);

        Icon icon = null;
        try { icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        if (icon == null) icon = SystemIcons.Application;

        ContextMenuStrip menu = new ContextMenuStrip();
        menu.Items.Add("Open MODUS", null, delegate(object s, EventArgs e) { OpenApp(false); });
        menu.Items.Add("Check for updates", null, delegate(object s, EventArgs e) { OpenUrl(BaseUrl + "download#updates", false); });
        menu.Items.Add("Open data folder", null, delegate(object s, EventArgs e)
        {
            try
            {
                ProcessStartInfo psi = new ProcessStartInfo();
                psi.FileName = "explorer.exe";
                psi.Arguments = QuoteArg(Path.Combine(AppDir, "data"));
                psi.UseShellExecute = false;
                Process.Start(psi);
            }
            catch { }
        });
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add("Quit MODUS", null, delegate(object s, EventArgs e) { QuitApplication(); });

        tray = new NotifyIcon();
        tray.Icon = icon;
        tray.Text = "MODUS Studio";
        tray.ContextMenuStrip = menu;
        tray.Visible = true;
        tray.DoubleClick += delegate(object s, EventArgs e) { OpenApp(false); };
        tray.ShowBalloonTip(2500, "MODUS Studio", "MODUS is running. Use this tray icon to open it, check for updates or quit.", ToolTipIcon.Info);

        exitTimer = new System.Windows.Forms.Timer();
        exitTimer.Interval = 600;
        exitTimer.Tick += OnServerTimerTick;
        exitTimer.Start();

        Log("Tray started.");
        Application.Run(new ApplicationContext());
        Log("Launcher closed.");
        return 0;
    }

    private static string ReadVersionFile()
    {
        try
        {
            string v = Path.Combine(AppDir, "VERSION");
            if (File.Exists(v)) return File.ReadAllText(v).Trim();
        }
        catch { }
        return "unknown";
    }

    // ---------- Headless server mode (tests and automation) ----------

    private static int RunHeadless()
    {
        Log("Headless start.");
        ApplyPendingUpdate();
        if (!StartServer()) return 1;
        if (!WaitForServer(90000))
        {
            Log("Headless server did not become ready.");
            KillServerTree();
            return 1;
        }
        if (externalServer)
        {
            while (true) Thread.Sleep(1000);
        }
        Process proc = serverProcess;
        while (proc != null)
        {
            try { if (proc.HasExited) break; } catch { break; }
            Thread.Sleep(400);
        }
        int code = 0;
        try { if (proc != null) code = proc.ExitCode; } catch { }
        serverProcess = null;
        CloseServerLog();
        Log("Headless server exited with code " + code + ".");
        return code;
    }
}
