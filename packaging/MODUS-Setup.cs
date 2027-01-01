// MODUS Studio — single-file Windows installer (no unzip step).
// C# 5 compatible (compiles with the .NET Framework 4.x csc.exe that ships with Windows).
//
// The MODUS package ZIP is embedded in this EXE. Running the EXE installs MODUS
// automatically to %LOCALAPPDATA%\Programs\MODUS (no admin rights), adds Desktop and
// Start Menu shortcuts, keeps an existing data folder and .env, and opens MODUS.
//
// Optional switches (used by tests and automation):
//   --install-dir=PATH   install to another folder
//   --silent             no progress window (errors still show a message box)
//   --no-shortcuts       do not create Desktop / Start Menu shortcuts
//   --no-launch          do not start MODUS.exe after install

using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

static class SetupProgram
{
    private const string PayloadResource = "MODUS.payload.zip";
    private static string installDir = "";
    private static bool silent = false;
    private static bool noLaunch = false;
    private static bool noShortcuts = false;
    private static Form progressForm;
    private static Label statusLabel;
    private static ProgressBar progressBar;
    private static int lastPercent = -1;

    [STAThread]
    static int Main(string[] args)
    {
        for (int i = 0; i < args.Length; i++)
        {
            string a = args[i] ?? "";
            if (string.Equals(a, "--silent", StringComparison.OrdinalIgnoreCase)) silent = true;
            else if (string.Equals(a, "--no-launch", StringComparison.OrdinalIgnoreCase)) noLaunch = true;
            else if (string.Equals(a, "--no-shortcuts", StringComparison.OrdinalIgnoreCase)) noShortcuts = true;
            else if (a.StartsWith("--install-dir=", StringComparison.OrdinalIgnoreCase)) installDir = a.Substring("--install-dir=".Length).Trim('"');
            else if (string.Equals(a, "--install-dir", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
            {
                i++;
                installDir = (args[i] ?? "").Trim('"');
            }
        }

        if (string.IsNullOrEmpty(installDir))
        {
            installDir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "MODUS");
        }
        try { installDir = Path.GetFullPath(installDir); }
        catch { }

        string stageDir = null;
        try
        {
            if (!silent) ShowProgress("Preparing MODUS Studio setup...", 0);
            Status("Reading the MODUS package...", 2);

            Stream payload = Assembly.GetExecutingAssembly().GetManifestResourceStream(PayloadResource);
            if (payload == null)
            {
                throw new Exception("The MODUS package is missing from this setup file. Download MODUS-Setup.exe again.");
            }

            stageDir = Path.Combine(Path.GetTempPath(), "modus-setup-" + DateTime.Now.Ticks.ToString());
            Directory.CreateDirectory(stageDir);

            int entryCount = 0;
            long totalBytes = 0;
            using (ZipArchive zip = new ZipArchive(payload, ZipArchiveMode.Read, true))
            {
                for (int i = 0; i < zip.Entries.Count; i++)
                {
                    ZipArchiveEntry entry = zip.Entries[i];
                    string name = (entry.FullName ?? "").Replace('\\', '/');
                    if (name.Length == 0) continue;
                    if (name.EndsWith("/"))
                    {
                        Directory.CreateDirectory(SafeCombine(stageDir, name.TrimEnd('/')));
                        continue;
                    }
                    entryCount++;
                    totalBytes += entry.Length;
                }
            }
            if (entryCount == 0 || totalBytes < 10 * 1024 * 1024)
            {
                throw new Exception("The MODUS package in this setup file is incomplete. Download MODUS-Setup.exe again.");
            }

            payload.Position = 0;
            using (ZipArchive zip = new ZipArchive(payload, ZipArchiveMode.Read, true))
            {
                long doneBytes = 0;
                for (int i = 0; i < zip.Entries.Count; i++)
                {
                    ZipArchiveEntry entry = zip.Entries[i];
                    string name = (entry.FullName ?? "").Replace('\\', '/');
                    if (name.Length == 0) continue;
                    string target = SafeCombine(stageDir, name);
                    if (name.EndsWith("/"))
                    {
                        Directory.CreateDirectory(target);
                        continue;
                    }
                    string parent = Path.GetDirectoryName(target);
                    if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
                    using (Stream input = entry.Open())
                    using (FileStream output = new FileStream(target, FileMode.Create, FileAccess.Write, FileShare.None))
                    {
                        byte[] buffer = new byte[1024 * 256];
                        int read;
                        while ((read = input.Read(buffer, 0, buffer.Length)) > 0)
                        {
                            output.Write(buffer, 0, read);
                            doneBytes += read;
                            int pct = totalBytes > 0 ? (int)Math.Min(55, 2 + (doneBytes * 53 / totalBytes)) : 5;
                            if (pct != lastPercent && silent == false)
                            {
                                Status("Unpacking MODUS Studio files...", pct);
                            }
                        }
                    }
                }
            }

            string root = stageDir;
            string nested = Path.Combine(stageDir, "MODUS");
            if (Directory.Exists(nested)) root = nested;
            if (!File.Exists(Path.Combine(root, "server", "index.ts")) ||
                !File.Exists(Path.Combine(root, "package.json")) ||
                !File.Exists(Path.Combine(root, "runtime", "bun.exe")) ||
                !File.Exists(Path.Combine(root, "MODUS.exe")))
            {
                throw new Exception("The MODUS package in this setup file is not complete. Download MODUS-Setup.exe again.");
            }

            Status("Installing MODUS Studio to " + installDir + "...", 58);
            Directory.CreateDirectory(installDir);
            Directory.CreateDirectory(Path.Combine(installDir, "data"));

            string[] rootDirs = Directory.GetDirectories(root);
            for (int i = 0; i < rootDirs.Length; i++)
            {
                string name = Path.GetFileName(rootDirs[i]);
                // Keep the installed data folder and .env on reinstall.
                if (string.Equals(name, "data", StringComparison.OrdinalIgnoreCase)) continue;
                CopyDirectory(rootDirs[i], Path.Combine(installDir, name));
                int pct = 58 + (int)((i + 1) * 28.0 / Math.Max(1, rootDirs.Length));
                Status("Installing " + name + "...", pct);
            }
            string[] rootFiles = Directory.GetFiles(root);
            for (int i = 0; i < rootFiles.Length; i++)
            {
                string name = Path.GetFileName(rootFiles[i]);
                if (string.Equals(name, ".env", StringComparison.OrdinalIgnoreCase)) continue;
                try
                {
                    File.Copy(rootFiles[i], Path.Combine(installDir, name), true);
                }
                catch (Exception ex)
                {
                    throw new Exception("Could not replace " + name + ". Close MODUS Studio, then run MODUS-Setup.exe again. " + ex.Message);
                }
                int pct = 86 + (int)((i + 1) * 8.0 / Math.Max(1, rootFiles.Length));
                Status("Installing " + name + "...", pct);
            }

            string exePath = Path.Combine(installDir, "MODUS.exe");
            if (!File.Exists(exePath)) throw new Exception("MODUS.exe was not installed correctly.");

            if (!noShortcuts)
            {
                Status("Adding Desktop and Start Menu shortcuts...", 95);
                try
                {
                    string desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
                    string programs = Environment.GetFolderPath(Environment.SpecialFolder.Programs);
                    if (!string.IsNullOrEmpty(desktop)) CreateShortcut(Path.Combine(desktop, "MODUS Studio.lnk"), exePath, installDir);
                    if (!string.IsNullOrEmpty(programs)) CreateShortcut(Path.Combine(programs, "MODUS Studio.lnk"), exePath, installDir);
                }
                catch
                {
                    // Shortcuts are a convenience. A failure must not stop the install.
                }
            }

            try { Directory.Delete(stageDir, true); } catch { }
            stageDir = null;
            Status("MODUS Studio is installed.", 100);
            CloseProgress();

            if (!noLaunch)
            {
                ProcessStartInfo start = new ProcessStartInfo();
                start.FileName = exePath;
                start.WorkingDirectory = installDir;
                start.UseShellExecute = true;
                Process.Start(start);
            }
            return 0;
        }
        catch (Exception ex)
        {
            CloseProgress();
            if (stageDir != null) { try { Directory.Delete(stageDir, true); } catch { } }
            string message = ex.Message + "\r\n\r\nInstall folder: " + installDir;
            try { File.WriteAllText(Path.Combine(Path.GetTempPath(), "modus-setup-error.log"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + " " + message + "\r\n"); } catch { }
            if (!silent)
            {
                try
                {
                    MessageBox.Show(message, "MODUS Studio Setup", MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                catch { }
            }
            try { Console.Error.WriteLine(message); } catch { }
            return 1;
        }
    }

    private static string SafeCombine(string root, string relative)
    {
        string rootFull = Path.GetFullPath(root).TrimEnd('\\') + "\\";
        string target = Path.GetFullPath(Path.Combine(rootFull, relative.Replace('/', Path.DirectorySeparatorChar)));
        if (!target.StartsWith(rootFull, StringComparison.OrdinalIgnoreCase))
        {
            throw new Exception("The setup package contains an invalid file path.");
        }
        return target;
    }

    private static void CopyDirectory(string src, string dst)
    {
        try { Directory.CreateDirectory(dst); }
        catch (Exception ex)
        {
            throw new Exception("Could not create " + dst + ". Close MODUS Studio, then run MODUS-Setup.exe again. " + ex.Message);
        }
        string[] dirs = Directory.GetDirectories(src);
        for (int i = 0; i < dirs.Length; i++)
        {
            CopyDirectory(dirs[i], Path.Combine(dst, Path.GetFileName(dirs[i])));
        }
        string[] files = Directory.GetFiles(src);
        for (int i = 0; i < files.Length; i++)
        {
            string target = Path.Combine(dst, Path.GetFileName(files[i]));
            try
            {
                File.Copy(files[i], target, true);
            }
            catch (Exception ex)
            {
                throw new Exception("Could not write " + target + ". Close MODUS Studio, then run MODUS-Setup.exe again. " + ex.Message);
            }
        }
    }

    private static void CreateShortcut(string linkPath, string targetPath, string workingDirectory)
    {
        Type shellType = Type.GetTypeFromProgID("WScript.Shell");
        if (shellType == null) return;
        object shell = Activator.CreateInstance(shellType);
        object shortcut = shellType.InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { linkPath });
        Type scType = shortcut.GetType();
        scType.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath });
        scType.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { workingDirectory });
        scType.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { targetPath + ",0" });
        scType.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { "MODUS Studio" });
        scType.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, null);
    }

    private static void ShowProgress(string text, int percent)
    {
        try
        {
            progressForm = new Form();
            progressForm.Text = "MODUS Studio Setup";
            progressForm.FormBorderStyle = FormBorderStyle.FixedDialog;
            progressForm.StartPosition = FormStartPosition.CenterScreen;
            progressForm.MaximizeBox = false;
            progressForm.MinimizeBox = false;
            progressForm.ControlBox = false;
            progressForm.ClientSize = new Size(460, 118);
            progressForm.BackColor = Color.FromArgb(18, 20, 26);
            progressForm.TopMost = true;

            Label title = new Label();
            title.Text = "MODUS Studio Setup";
            title.Font = new Font("Segoe UI", 12f, FontStyle.Bold);
            title.ForeColor = Color.White;
            title.AutoSize = true;
            title.Location = new Point(18, 16);
            progressForm.Controls.Add(title);

            statusLabel = new Label();
            statusLabel.Text = text;
            statusLabel.Font = new Font("Segoe UI", 9f);
            statusLabel.ForeColor = Color.FromArgb(200, 208, 222);
            statusLabel.AutoSize = false;
            statusLabel.AutoEllipsis = true;
            statusLabel.Location = new Point(18, 46);
            statusLabel.Size = new Size(424, 20);
            progressForm.Controls.Add(statusLabel);

            progressBar = new ProgressBar();
            progressBar.Minimum = 0;
            progressBar.Maximum = 100;
            progressBar.Value = Math.Max(0, Math.Min(100, percent));
            lastPercent = progressBar.Value;
            progressBar.Location = new Point(18, 74);
            progressBar.Size = new Size(424, 20);
            progressForm.Controls.Add(progressBar);

            progressForm.Show();
            Application.DoEvents();
        }
        catch { progressForm = null; statusLabel = null; progressBar = null; }
    }

    private static void Status(string text, int percent)
    {
        try
        {
            if (silent || progressForm == null) return;
            int p = Math.Max(0, Math.Min(100, percent));
            if (statusLabel != null) statusLabel.Text = text;
            if (progressBar != null) progressBar.Value = p;
            lastPercent = p;
            progressForm.Refresh();
            Application.DoEvents();
        }
        catch { }
    }

    private static void CloseProgress()
    {
        try
        {
            if (progressForm != null)
            {
                progressForm.Close();
                progressForm.Dispose();
            }
        }
        catch { }
        progressForm = null;
        statusLabel = null;
        progressBar = null;
    }
}
