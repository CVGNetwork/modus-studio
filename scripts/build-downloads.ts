// Build portable MODUS packages for Windows 10/11 x64 and Linux x86_64.
// Output: downloads/modus-windows-x64.zip, downloads/modus-linux-x64.tar.gz, downloads/manifest.json
// Uses the official Bun runtime, production Sharp runtime modules, the built web app,
// server code, changelog, seed media and package READMEs. Never copies the real data folder.

import { cpSync, copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, chmodSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { APP_VERSION, CHANGELOG, CHANGE_KIND_LABEL } from '../src/lib/changelog';

const ROOT = resolve(import.meta.dir, '..');
const OUT_DIR = join(ROOT, 'downloads');
const CACHE_DIR = join(tmpdir(), 'modus-downloads-cache');
const STAGE_ROOT = join(tmpdir(), 'modus-downloads-stage');
const BUN_VERSION = process.env.MODUS_BUN_VERSION || '1.5.0';
const SHARP_VERSION = '0.33.5';

function run(cmd: string[], cwd = ROOT): string {
  const res = spawnSync(cmd[0], cmd.slice(1), { cwd, encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`Command failed: ${cmd.join(' ')}\n${res.stderr || res.stdout || ''}`);
  }
  return (res.stdout || '').trim();
}

function bsdtar(): string {
  if (process.platform === 'win32') {
    const p = join(process.env.SystemRoot || 'C:/Windows', 'System32', 'tar.exe');
    if (existsSync(p)) return p;
  }
  return 'tar';
}

function archiveTool(): string {
  if (process.platform === 'win32') return bsdtar();
  const zip = spawnSync('zip', ['-v'], { encoding: 'utf8' });
  if (zip.status === 0) return 'zip';
  return 'tar';
}

function makeZip(zipPath: string, parentDir: string, folder: string) {
  if (existsSync(zipPath)) rmSync(zipPath, { force: true });
  if (process.platform === 'win32') {
    run([bsdtar(), '-a', '-c', '-f', zipPath, '-C', parentDir, folder]);
  } else if (archiveTool() === 'zip') {
    run(['zip', '-r', '-q', zipPath, folder], parentDir);
  } else {
    run(['tar', '-a', '-c', '-f', zipPath, '-C', parentDir, folder]);
  }
}

function gnuTar(args: string[]): string[] {
  // Git Bash GNU tar treats "C:" as a remote host unless --force-local is set.
  return process.platform === 'win32' ? ['tar', '--force-local', ...args] : ['tar', ...args];
}

function makeTarGz(tarPath: string, parentDir: string, folder: string) {
  if (existsSync(tarPath)) rmSync(tarPath, { force: true });
  // Windows cannot store POSIX execute bits for the copied bun binary, so set
  // safe portable modes in the archive (files readable/executable, dirs traversable).
  run(gnuTar(['-czf', tarPath, '--mode=u+rwx,go+rx', '-C', parentDir, folder]));
}

function sha256File(path: string): string {
  const hash = createHash('sha256');
  hash.update(readFileSync(path));
  return hash.digest('hex');
}

async function fetchBunZip(platform: 'windows' | 'linux'): Promise<string> {
  mkdirSync(CACHE_DIR, { recursive: true });
  const tag = platform === 'windows' ? 'bun-windows-x64' : 'bun-linux-x64';
  const file = join(CACHE_DIR, `${tag}.zip`);
  if (existsSync(file) && statSync(file).size > 30 * 1024 * 1024) return file;
  const url = `https://github.com/oven-sh/bun/releases/download/bun-v${BUN_VERSION}/${tag}.zip`;
  console.log(`[downloads] Fetching ${url}`);
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`Could not download Bun runtime (${res.status}) from ${url}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.byteLength < 10 * 1024 * 1024) throw new Error('Bun runtime download is too small.');
  writeFileSync(file, buf);
  return file;
}

function extractBunZip(zipPath: string, dest: string, platform: 'windows' | 'linux'): string {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  run([bsdtar(), '-xf', zipPath, '-C', dest]);
  const bin = join(dest, `bun-${platform}-x64`, platform === 'windows' ? 'bun.exe' : 'bun');
  if (!existsSync(bin)) throw new Error(`Bun runtime missing after extraction: ${bin}`);
  return bin;
}

function buildRuntimeNodeModules(platform: 'windows' | 'linux'): string {
  const dir = join(STAGE_ROOT, `deps-${platform}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: `modus-${platform}-runtime`, private: true, dependencies: { sharp: SHARP_VERSION } }, null, 2));
  const os = platform === 'windows' ? 'win32' : 'linux';
  console.log(`[downloads] Installing Sharp runtime for ${platform}...`);
  run(['bun', 'install', '--production', `--os=${os}`, '--cpu=x64', '--backend=copyfile'], dir);
  return join(dir, 'node_modules');
}

async function writeIco(pngPath: string, icoPath: string) {
  // Single 48x48 32-bit BMP icon. Old .NET Framework csc.exe accepts this classic format.
  const sharpMod = (await import('sharp')).default as any;
  const w = 48, h = 48;
  const rgba: Buffer = await sharpMod(pngPath).resize(w, h, { fit: 'cover' }).ensureAlpha().raw().toBuffer();
  const pixels = Buffer.alloc(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      const d = ((h - 1 - y) * w + x) * 4;
      pixels[d] = rgba[s + 2];
      pixels[d + 1] = rgba[s + 1];
      pixels[d + 2] = rgba[s];
      pixels[d + 3] = rgba[s + 3];
    }
  }
  const mask = Buffer.alloc(Math.ceil(w / 32) * 4 * h);
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4);
  const entry = Buffer.alloc(16);
  entry[0] = w; entry[1] = h; entry.writeUInt16LE(1, 4); entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(40 + pixels.length + mask.length, 8); entry.writeUInt32LE(22, 12);
  const bih = Buffer.alloc(40);
  bih.writeUInt32LE(40, 0); bih.writeInt32LE(w, 4); bih.writeInt32LE(h * 2, 8);
  bih.writeUInt16LE(1, 12); bih.writeUInt16LE(32, 14);
  bih.writeUInt32LE(pixels.length + mask.length, 20);
  writeFileSync(icoPath, Buffer.concat([header, entry, bih, pixels, mask]));
}

async function buildWindowsLauncher(outExe: string): Promise<boolean> {
  if (process.platform !== 'win32') {
    console.warn('[downloads] Not on Windows: MODUS.exe launcher is skipped. Run the build on Windows to include it.');
    return false;
  }
  const csc = join(process.env.SystemRoot || 'C:/Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
  const src = join(ROOT, 'packaging', 'MODUS.cs');
  if (!existsSync(csc) || !existsSync(src)) throw new Error('Cannot build MODUS.exe: missing packaging/MODUS.cs or .NET Framework csc.exe.');
  const dir = join(STAGE_ROOT, 'launcher-build');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  copyFileSync(src, join(dir, 'MODUS.cs'));
  const args = ['/nologo', '/target:winexe', '/optimize+', `/out:${join(dir, 'MODUS.exe')}`, '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll'];
  const iconSrc = join(ROOT, 'public', 'modus-face.png');
  if (existsSync(iconSrc)) {
    try {
      await writeIco(iconSrc, join(dir, 'MODUS.ico'));
      args.push('/win32icon:MODUS.ico');
    } catch (e: any) {
      console.warn('[downloads] Launcher icon skipped:', e?.message || e);
    }
  }
  args.push('MODUS.cs');
  const res = spawnSync(csc, args, { cwd: dir, encoding: 'utf8' });
  if (res.status !== 0 || !existsSync(join(dir, 'MODUS.exe'))) {
    throw new Error(`Launcher compile failed: ${res.stderr || res.stdout || res.error || 'unknown error'}`);
  }
  copyFileSync(join(dir, 'MODUS.exe'), outExe);
  return true;
}

function packageReadme(platform: 'windows' | 'linux'): string {
  const start = platform === 'windows'
    ? 'Quick install: double-click Install MODUS.cmd. It copies MODUS to %LOCALAPPDATA%\\Programs\\MODUS, adds Desktop and Start Menu shortcuts and starts the app. No admin rights are needed. Or double-click MODUS.exe to run from this folder (recommended for a portable copy), or Start MODUS.cmd as a console fallback.'
    : 'Run: bash start-modus.sh   (or chmod +x start-modus.sh && ./start-modus.sh). MODUS opens your browser when xdg-open is available.';
  const dataPath = platform === 'windows' ? 'data\\' : 'data/';
  const envLine = platform === 'windows' ? 'notepad .env' : 'nano .env';
  return `MODUS ${APP_VERSION} — ${platform === 'windows' ? 'Windows 10 / 11 x64' : 'Linux x86_64'} portable package
=====================================================================

MODUS means Modular, Operations, Design, Utility, System. It is a local creative studio.
This package is complete: it includes the Bun runtime, MODUS server, built web app,
Sharp image engine, demo seed media and this launcher. No installer is needed.

START
-----
${start}
Open: http://modus-studio.localhost:8787/
(or http://127.0.0.1:8787/ if the .localhost name does not resolve)

On Windows, MODUS.exe starts the server hidden, opens MODUS in its own app
window and adds a tray icon. Use the tray menu (Quit MODUS) to stop it.
With Start MODUS.cmd or on Linux, keep the server window open; press Ctrl+C or
close the window to stop the server.
The first start creates the "${dataPath}" folder and the demo workspace.
Your projects, uploads, settings and backups are stored there.
${platform === 'windows' ? 'If you used Install MODUS.cmd, the app is in %LOCALAPPDATA%\\Programs\\MODUS (tray menu > Open data folder opens its data folder). To update an installed copy, extract the new package and run Install MODUS.cmd again; your data folder and .env stay in place.\n' : ''}
Windows SmartScreen may warn about MODUS.exe because it is a new unsigned app.
Choose More info > Run anyway if you trust the source of this package.

REQUIREMENTS
------------
- ${platform === 'windows' ? 'Windows 10 or Windows 11, 64-bit. No admin rights are needed.' : 'x86_64 Linux with glibc or musl (Ubuntu, Debian, Fedora, Arch, Alpine, etc.).'}
- A modern browser: Chrome, Edge, Firefox, Safari, Brave or Vivaldi.
- 300 MB free disk space plus room for your media.
- FFmpeg is NOT included. Video, audio, GIF, captions, render and streaming tools
  need FFmpeg installed on this computer (or set FFMPEG_PATH in .env). Libraries,
  Projects, Design Studio, Photo Studio, Image Studio and the server work without it.
- Optional external engines are separate: ComfyUI, local LLM/Whisper servers,
  Blender, yt-dlp and social platform API keys are not in this package.

OPEN MODUS ON OTHER DEVICES (SAME WI-FI / LAN)
----------------------------------------------
The address modus-studio.localhost works ONLY on this computer. Other devices
must use this computer's network address. Sharing is off by default.

1. In this package folder, create or edit a file named ".env" (${envLine}) and add:
     MODUS_HOST=0.0.0.0
     MODUS_ACCESS_KEY=replace-with-a-long-random-secret
   (You can copy .env.example to .env and edit it.)
2. Restart MODUS.
3. Open the Download page in the app. It lists the network addresses to use,
   for example http://192.168.1.20:8787/
4. On the other device, open that address in any modern browser. Enter the
   access key when asked. The browser remembers it for 30 days.

WARNING: With MODUS_HOST=0.0.0.0 and no MODUS_ACCESS_KEY, anyone on your network
can open your studio. Always set a long random MODUS_ACCESS_KEY. On Windows,
allow MODUS/Bun on Private networks if the firewall asks.

INTERNET ACCESS (OUTSIDE THIS NETWORK)
--------------------------------------
No public address is created automatically. To reach MODUS from the internet,
use a secure HTTPS tunnel (for example Cloudflare Tunnel or Tailscale) or a
reverse proxy on a VPS that points to port 8787 on this computer, and set:
     MODUS_PUBLIC_URL=https://your-https-address
Keep MODUS_ACCESS_KEY set. Do not open port 8787 directly without HTTPS and the
access key. Requests that arrive through a tunnel or from another device must
enter the access key. Requests on this computer stay keyless.

For social publishing OAuth callbacks, set MODUS_PUBLIC_URL to your HTTPS address.

DEDICATED DOWNLOAD LINKS (while MODUS runs)
-------------------------------------------
  http://127.0.0.1:8787/download      Download page and remote-access help
  http://127.0.0.1:8787/get/windows   Direct Windows ZIP download
  http://127.0.0.1:8787/get/linux     Direct Linux tar.gz download
  http://127.0.0.1:8787/api/downloads Manifest with sizes and SHA-256 hashes
When sharing is on, replace 127.0.0.1 with this computer's network address.
Other devices that open /get/windows or /get/linux can download MODUS for
themselves (after entering the access key, if it is set).

PUBLIC DOWNLOAD LINK (FOR THE PUBLISHER)
---------------------------------------
Upload the contents of the downloads folder to any HTTPS static host or GitHub
Releases: modus-windows-x64.zip, modus-linux-x64.tar.gz and latest.json.
Keep latest.json next to the package files. Then set in .env on your computer:
  MODUS_UPDATE_URL=https://your-host/latest.json
  MODUS_DOWNLOAD_BASE_URL=https://your-host
For GitHub Releases, use the latest/download folder of your repository as the base:
  MODUS_DOWNLOAD_BASE_URL=https://github.com/OWNER/REPO/releases/latest/download
  MODUS_UPDATE_URL=https://github.com/OWNER/REPO/releases/latest/download/latest.json
Restart MODUS. The Download page then shows the public link and update feed.
If you build the packages with MODUS_UPDATE_URL or MODUS_DOWNLOAD_BASE_URL set,
the packages carry that feed as their default and new installs check it without
any extra setup. Installed copies receive updates from latest.json.

ENVIRONMENT VARIABLES (.env)
----------------------------
  MODUS_PORT=8787              Server port
  MODUS_HOST=127.0.0.1         Bind address (0.0.0.0 shares on the LAN)
  MODUS_ACCESS_KEY=...         Access key for other devices and tunnels
  MODUS_DATA_DIR=...           Optional custom data folder (default: ./data)
  MODUS_PUBLIC_URL=...         Public HTTPS address for OAuth callbacks
  MODUS_UPDATE_URL=...         Update feed URL (https://.../latest.json)
  MODUS_DOWNLOAD_BASE_URL=...  Public HTTPS folder with release files
  FFMPEG_PATH=...              Optional path to ffmpeg if it is not on PATH

BACKUP AND MOVE
---------------
Stop MODUS, then copy the whole "${dataPath}" folder (or use Settings > Backups).
To move your studio to another computer, install MODUS there and copy this
data folder into the new MODUS folder before the first start. Do not copy over
a running studio.

UPDATES
-------
MODUS can update itself from an update feed named latest.json. The feed lists
the current version, release notes and each package SHA-256 hash. New packages
ship with the public MODUS update feed built in and automatic updates are on by
default. When the internet is available, MODUS checks the feed when it starts
and every 10 minutes, downloads a newer package, checks its size and SHA-256
hash, then installs it and restarts by itself. Automatic restarts wait for
active render jobs, recording imports, workflows and live streams to finish.
Your package ships with the built-in updater. An update feed is used from the
first of these that is set:
  - an update feed URL saved on the Download page (Updates section),
  - MODUS_UPDATE_URL in .env,
  - the default feed stored in this package when the publisher built it with a feed.
Remote feed URLs must use https. Local http addresses are accepted for testing.

Automatic updates are on by default. Turn them off or on in Download -> Updates.
If you discard a downloaded update, MODUS skips automatic install for that
version until a newer release appears or you press Download update.

Manual steps (also work when automatic updates are off):
1. Open Download (or the tray menu: Check for updates) and press Check for updates.
2. If a newer version exists, press Download update. MODUS downloads the package
   and verifies its size and SHA-256 hash.
3. Press Install and restart. With MODUS.exe, MODUS closes, applies the update and
   opens again. With Start MODUS.cmd or Linux, stop the server and start MODUS
   again; the pending update is applied before the server starts.
Updates replace app code and assets only (server, dist, node_modules, seed,
plugins, src and docs). They never overwrite data/, .env, runtime, MODUS.exe or
launchers. A package that fails verification is not applied.
Manual update: download the new package, stop MODUS and extract it to a new
folder. Copy your old "${dataPath}" folder into the new MODUS folder if you want
to keep your studio.

TROUBLESHOOTING
---------------
- Port 8787 already in use: set MODUS_PORT=8790 in .env and restart, then open
  http://modus-studio.localhost:8790/ (or http://127.0.0.1:8790/).
- Cannot open modus-studio.localhost: use http://127.0.0.1:8787/ instead. Some
  systems do not resolve .localhost names; the numeric loopback address works.
- Other device cannot connect: check both devices are on the same network, the
  server window is still open, MODUS_HOST=0.0.0.0 is set, and the firewall allows
  the app on private networks. Use the network address from the Download page.
- Forgot the access key: open .env on the host computer and read MODUS_ACCESS_KEY.
- The Linux launcher needs execute permission: chmod +x start-modus.sh runtime/bun

THIRD-PARTY COMPONENTS
----------------------
- Bun ${BUN_VERSION} runtime — MIT License (oven-sh/bun)
- Sharp ${SHARP_VERSION} and libvips — Apache-2.0 / LGPL-3.0 (lovell/sharp,
  libvips/libvips)
MODUS application code is part of this project. No Adobe, Microsoft, Google,
Meta, X, TikTok or YouTube software is included. Platform names are trademarks
of their owners.
`;
}

const WIN_START_CMD = `@echo off\r
setlocal\r
cd /d "%~dp0"\r
title MODUS Studio\r
if not exist "data" mkdir "data"\r
if not exist ".env" if exist ".env.example" copy /Y ".env.example" ".env" >nul\r
echo.\r
echo  MODUS Studio is starting... (for the app window and tray icon use MODUS.exe)\r
echo  Local address: http://modus-studio.localhost:8787/\r
echo  Press Ctrl+C to stop.\r
echo.\r
if not exist "runtime\\bun.exe" (\r
  echo ERROR: runtime\\bun.exe is missing. Extract the full ZIP again.\r
  pause\r
  exit /b 1\r
)\r
if exist "runtime\\apply-update.ts" (\r
  "runtime\\bun.exe" run "runtime\\apply-update.ts"\r
)\r
set "BUN_INSTALL_CACHE_DIR=%TEMP%\\modus-bun-cache"\r
"runtime\\bun.exe" run server\\index.ts\r
if errorlevel 1 pause\r
`;

const LINUX_START_SH = `#!/usr/bin/env bash
set -e
cd "$(dirname "$0")"
if [ ! -x "runtime/bun" ]; then
  chmod +x runtime/bun 2>/dev/null || true
fi
if [ ! -x "runtime/bun" ]; then
  echo "ERROR: runtime/bun is missing or not executable. Extract the full tar.gz again."
  exit 1
fi
if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  cp ".env.example" ".env"
fi
mkdir -p data
if [ -f "runtime/apply-update.ts" ]; then
  "./runtime/bun" run runtime/apply-update.ts || echo "[MODUS] Update was not applied. Starting the current version."
fi
MODUS_PORT_VALUE=8787
if [ -f ".env" ]; then
  PARSED_PORT=$(grep -E '^MODUS_PORT=' .env | tail -n 1 | cut -d= -f2 | tr -d '[:space:]' || true)
  if [ -n "$PARSED_PORT" ]; then MODUS_PORT_VALUE="$PARSED_PORT"; fi
fi
echo
echo " MODUS Studio is starting..."
echo " Local address: http://modus-studio.localhost:$MODUS_PORT_VALUE/"
echo " Press Ctrl+C to stop."
echo
if [ -z "\${MODUS_NO_BROWSER:-}" ] && command -v xdg-open >/dev/null 2>&1; then
  ( sleep 2; xdg-open "http://127.0.0.1:$MODUS_PORT_VALUE/" >/dev/null 2>&1 || true ) &
fi
exec "./runtime/bun" run server/index.ts
`;

const ENV_EXAMPLE = `# MODUS local studio settings. Copy this file to .env and edit as needed.
# Local address on this computer: http://modus-studio.localhost:8787/

# Server port
MODUS_PORT=8787

# Bind address. 127.0.0.1 = this computer only. 0.0.0.0 = other devices on your network can connect.
MODUS_HOST=127.0.0.1

# Access key for other devices and tunnel visitors. Set a long random value before enabling MODUS_HOST=0.0.0.0.
# Loopback requests on this computer do not need the key.
# MODUS_ACCESS_KEY=replace-with-a-long-random-secret

# Public HTTPS address (for example from Cloudflare Tunnel or a reverse proxy) for OAuth callbacks.
# MODUS_PUBLIC_URL=https://your-https-address

# Optional custom data folder. Default: ./data
# MODUS_DATA_DIR=

# Optional update feed override. Remote URLs must use https.
# Packages built for release already have the public update feed built in.
# MODUS_UPDATE_URL=https://github.com/CVGNetwork/modus-studio/releases/latest/download/latest.json

# Optional public folder that holds the release files (shown as the shareable download link).
# MODUS_DOWNLOAD_BASE_URL=https://github.com/CVGNetwork/modus-studio/releases/latest/download
`;

const WIN_INSTALL_CMD = `@echo off\r\nsetlocal\r\ntitle MODUS Studio Setup\r\npowershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-modus.ps1"\r\nif errorlevel 1 (\r\n  echo.\r\n  pause\r\n)\r\n`;

function copyProjectFiles(target: string) {
  for (const dir of ['dist', 'server', 'seed']) {
    const src = join(ROOT, dir);
    if (!existsSync(src)) throw new Error(`Missing ${dir}. Run bun run build first.`);
    cpSync(src, join(target, dir), { recursive: true });
  }
  // The server imports shared modules from src/lib (changelog, musicPro effects).
  // Copy the whole shared library so packaged servers start correctly.
  cpSync(join(ROOT, 'src', 'lib'), join(target, 'src', 'lib'), { recursive: true });
  writeFileSync(join(target, 'package.json'), JSON.stringify({
    name: 'modus-studio',
    private: true,
    version: APP_VERSION,
    type: 'module',
    scripts: { start: 'bun run server/index.ts' },
    dependencies: { sharp: SHARP_VERSION },
  }, null, 2));
  writeFileSync(join(target, '.env.example'), ENV_EXAMPLE);
  // If the publisher builds with a release host set, new installs get that feed
  // as their default and check for updates without extra setup.
  const buildFeed = String(process.env.MODUS_UPDATE_URL || '').trim();
  const buildBase = String(process.env.MODUS_DOWNLOAD_BASE_URL || '').trim().replace(/\/+$/, '');
  const defaults: Record<string, string> = {};
  if (buildFeed) defaults.feedUrl = buildFeed;
  if (buildBase) defaults.publicBaseUrl = buildBase;
  if (!defaults.feedUrl && defaults.publicBaseUrl) defaults.feedUrl = `${defaults.publicBaseUrl}/latest.json`;
  if (Object.keys(defaults).length > 0) writeFileSync(join(target, 'update-defaults.json'), JSON.stringify(defaults, null, 2) + '\n');
  mkdirSync(join(target, 'data'), { recursive: true });
}

function assertNoRealData(target: string) {
  // The package has only an empty data folder. Make sure nothing leaked from the host DB.
  const dataDir = join(target, 'data');
  if (existsSync(dataDir)) {
    const entries = readdirSync(dataDir);
    if (entries.length > 0) throw new Error(`Refusing to package non-empty data folder: ${entries.join(', ')}`);
  }
}

async function stagePackage(platform: 'windows' | 'linux'): Promise<string> {
  const name = platform === 'windows' ? 'MODUS' : 'MODUS';
  const pkgDir = join(STAGE_ROOT, platform, name);
  rmSync(join(STAGE_ROOT, platform), { recursive: true, force: true });
  mkdirSync(pkgDir, { recursive: true });

  console.log(`[downloads] Staging ${platform}...`);
  copyProjectFiles(pkgDir);
  cpSync(join(ROOT, 'README.md'), join(pkgDir, 'README.md'));
  writeFileSync(join(pkgDir, 'README.txt'), packageReadme(platform));

  // Runtime: pinned official Bun binary.
  const zip = await fetchBunZip(platform);
  const bunBin = extractBunZip(zip, join(STAGE_ROOT, `bun-${platform}`), platform);
  mkdirSync(join(pkgDir, 'runtime'), { recursive: true });
  const destBin = join(pkgDir, 'runtime', platform === 'windows' ? 'bun.exe' : 'bun');
  cpSync(bunBin, destBin);
  try { chmodSync(destBin, 0o755); } catch { /* Windows file modes */ }
  copyFileSync(join(ROOT, 'scripts', 'apply-update.ts'), join(pkgDir, 'runtime', 'apply-update.ts'));
  writeFileSync(join(pkgDir, 'VERSION'), `${APP_VERSION}\n`);

  // Production Sharp modules for the target OS.
  const deps = buildRuntimeNodeModules(platform);
  cpSync(deps, join(pkgDir, 'node_modules'), { recursive: true, dereference: true });

  if (platform === 'windows') {
    writeFileSync(join(pkgDir, 'Start MODUS.cmd'), WIN_START_CMD);
    writeFileSync(join(pkgDir, 'start-modus.cmd'), WIN_START_CMD);
    const installPs1 = join(ROOT, 'packaging', 'install-modus.ps1');
    if (!existsSync(installPs1)) throw new Error('Missing packaging/install-modus.ps1.');
    copyFileSync(installPs1, join(pkgDir, 'install-modus.ps1'));
    writeFileSync(join(pkgDir, 'Install MODUS.cmd'), WIN_INSTALL_CMD);
    await buildWindowsLauncher(join(pkgDir, 'MODUS.exe'));
  } else {
    const sh = join(pkgDir, 'start-modus.sh');
    writeFileSync(sh, LINUX_START_SH);
    try { chmodSync(sh, 0o755); } catch { /* Windows file modes */ }
  }

  assertNoRealData(pkgDir);
  return pkgDir;
}

function verifyLinuxArchive(tarPath: string) {
  // Confirm the Linux launcher and runtime carry execute bits in the archive listing.
  const list = run(gnuTar(['-tvzf', tarPath]));
  const bunLine = list.split(/\r?\n/).find((l) => /\/runtime\/bun$/.test(l));
  const shLine = list.split(/\r?\n/).find((l) => /\/start-modus\.sh$/.test(l));
  if (!bunLine || !/^-rwx/.test(bunLine)) throw new Error('Linux runtime/bun is missing execute permission in archive.');
  if (!shLine || !/^-rwx/.test(shLine)) throw new Error('Linux start-modus.sh is missing execute permission in archive.');
}

async function main() {
  mkdirSync(OUT_DIR, { recursive: true });
  const builtAt = new Date().toISOString();
  const files: any[] = [];

  const specs: Array<{ platform: 'windows' | 'linux'; filename: string; label: string; minOs: string; bundle: 'zip' | 'tar.gz' }> = [
    { platform: 'windows', filename: 'modus-windows-x64.zip', label: 'Windows 10 / 11 (64-bit)', minOs: 'Windows 10 or Windows 11, 64-bit', bundle: 'zip' },
    { platform: 'linux', filename: 'modus-linux-x64.tar.gz', label: 'Linux x86_64', minOs: 'x86_64 Linux with glibc or musl', bundle: 'tar.gz' },
  ];

  for (const spec of specs) {
    const pkgDir = await stagePackage(spec.platform);
    const outPath = join(OUT_DIR, spec.filename);
    if (spec.bundle === 'zip') makeZip(outPath, join(STAGE_ROOT, spec.platform), 'MODUS');
    else makeTarGz(outPath, join(STAGE_ROOT, spec.platform), 'MODUS');

    if (spec.platform === 'linux') verifyLinuxArchive(outPath);
    if (!existsSync(outPath) || statSync(outPath).size < 10 * 1024 * 1024) throw new Error(`Package looks incomplete: ${outPath}`);

    const size = statSync(outPath).size;
    const sha256 = sha256File(outPath);
    console.log(`[downloads] Built ${spec.filename} (${(size / 1024 / 1024).toFixed(1)} MB) sha256=${sha256.slice(0, 16)}…`);

    files.push({
      id: spec.platform,
      platformId: spec.platform,
      platform: spec.platform,
      label: spec.label,
      filename: spec.filename,
      size,
      sha256,
      minOs: spec.minOs,
      notes: spec.platform === 'windows'
        ? 'Standalone package with MODUS.exe (tray icon, own app window, background server, built-in updater), Install MODUS.cmd for Desktop and Start Menu shortcuts, the Bun runtime, MODUS server, built web app, Sharp image engine and demo seed media. No admin rights are needed.'
        : 'Standalone tar.gz package with a start script that opens the browser, the built-in updater, the Bun runtime, MODUS server, built web app, Sharp libvips libraries and demo seed media. Works on x86_64 Linux with glibc or musl.',
      requirements: spec.minOs,
      launch: spec.platform === 'windows' ? 'Install MODUS.cmd or MODUS.exe' : 'bash start-modus.sh',
      includes: spec.platform === 'windows'
        ? ['MODUS.exe launcher', 'Install MODUS.cmd shortcuts helper', 'Built-in updater', 'Bun runtime', 'MODUS server', 'Built web app', 'Sharp image engine', 'Demo seed media']
        : ['Auto-start script', 'Built-in updater', 'Bun runtime', 'MODUS server', 'Built web app', 'Sharp image engine', 'Demo seed media'],
    });
  }

  const manifest = {
    version: APP_VERSION,
    builtAt,
    bunVersion: BUN_VERSION,
    sharpVersion: SHARP_VERSION,
    files,
    feed: { schema: 'modus-update-feed/1', filename: 'latest.json' },
  };
  writeFileSync(join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');

  // Update feed: latest.json. Relative URLs work when all files sit in one folder
  // (for example GitHub Releases latest/download or any static HTTPS directory).
  const release = CHANGELOG.find((r) => r.version === APP_VERSION) || CHANGELOG[0];
  const notes = release ? [release.title, ...release.items.slice(0, 12).map((i) => `${CHANGE_KIND_LABEL[i.kind]}: ${i.text}`)] : [];
  const publicBase = (process.env.MODUS_DOWNLOAD_BASE_URL || '').replace(/\/+$/, '');
  const feedFiles = files.map((f) => ({
    platform: f.platform,
    platformId: f.platformId,
    label: f.label,
    filename: f.filename,
    url: publicBase ? `${publicBase}/${f.filename}` : f.filename,
    size: f.size,
    sha256: f.sha256,
    minOs: f.minOs,
  }));
  const feed = {
    schema: 'modus-update-feed/1',
    version: APP_VERSION,
    publishedAt: builtAt,
    notes,
    files: feedFiles,
  };
  writeFileSync(join(OUT_DIR, 'latest.json'), JSON.stringify(feed, null, 2) + '\n');

  const releaseNotes = [
    `MODUS ${APP_VERSION} release files`,
    '',
    'Upload these files together to one public HTTPS folder (for example GitHub Releases or any static host):',
    '  - modus-windows-x64.zip',
    '  - modus-linux-x64.tar.gz',
    '  - latest.json (update feed)',
    '',
    'Then set on your computer (in .env) and restart MODUS:',
    `  MODUS_UPDATE_URL=https://your-host/latest.json`,
    `  MODUS_DOWNLOAD_BASE_URL=https://your-host`,
    '',
    `Share link: https://your-host  (the folder page with the files) or the direct file URLs.`,
    `Update feed: https://your-host/latest.json`,
    '',
    'SHA-256:',
    ...files.map((f) => `  ${f.filename}  ${f.sha256}  (${f.size} bytes)`),
    '',
  ].join('\n');
  writeFileSync(join(OUT_DIR, 'RELEASE.txt'), releaseNotes);

  // Keep staging out of the project folder; temp staging can stay for faster rebuilds or be cleaned by the OS.
  console.log(`[downloads] Manifest written: ${join(OUT_DIR, 'manifest.json')}`);
  console.log(`[downloads] Update feed written: ${join(OUT_DIR, 'latest.json')}`);
  console.log(`[downloads] Done. Downloads are served at /download, /get/windows and /get/linux.`);
}

main().catch((err) => {
  console.error('[downloads] FAILED:', err?.message || err);
  process.exit(1);
});
