MODUS Windows launcher (packaging/MODUS.cs)
============================================

Build script step (Windows build host only):
1. Copy packaging/MODUS.cs and packaging/MODUS.ico (optional) to a temp folder.
2. Compile with the .NET Framework 4 C# compiler that ships with Windows:

   MSYS2_ARG_CONV_EXCL='*' /c/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe \
     /nologo /target:winexe /optimize+ /out:MODUS.exe \
     /r:System.Windows.Forms.dll /r:System.Drawing.dll \
     /win32icon:MODUS.ico MODUS.cs

   (csc.exe cannot read options or source paths after Git Bash path conversion,
   so run it from the folder that holds MODUS.cs with relative names.)
3. Put MODUS.exe in the root of the staged Windows package. It is not needed
   in the Linux package.

Runtime protocol with the updater server:
- The launcher sets MODUS_LAUNCHED_BY=MODUS.exe on the server child.
- Pending update: data/updates/pending.json
  { "version": "...", "filename": "update.zip", "size": 0,
    "sha256": "<hex>", "downloadedAt": "<iso>" }
  and data/updates/<filename> (full package ZIP, at least 1 MB).
- Before starting the server, the launcher verifies SHA-256, extracts the ZIP
  with %SystemRoot%\System32\tar.exe, then replaces only:
  folders server, dist, node_modules, seed, plugins, src;
  files package.json, README.md, README.txt, VERSION, .env.example.
  It never touches data/, runtime/, .env, MODUS.exe or the start scripts.
- When the server exits and data/updates/restart.flag exists, the launcher
  applies the pending update, starts the server again and reopens the app
  window. Otherwise it shows a tray balloon and quits.
- Flags: --apply-update-only (headless update apply, exit code 0/1),
  --headless / --no-browser (start server, no tray, no browser; used for tests).
