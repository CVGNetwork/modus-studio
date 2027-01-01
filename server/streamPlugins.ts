// MODUS Broadcast Studio plugin capabilities (MODUS Plugin Manager).
// Native MODUS filters run in the browser. OBS / Streamlabs installs are scanned
// read-only and reported only: their binary plugins are never loaded or executed.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { homedir, platform } from 'node:os';
import { join } from 'node:path';
import { FFMPEG } from './media';
import { getStreamInfo } from './stream';

export type PluginFile = { name: string; bytes: number; format: 'dll' | 'so' | 'dylib' };
export type PluginRoot = { path: string; exists: boolean; files: PluginFile[] };
export type StreamPluginCatalog = {
  builtinFilters: { video: string[]; audio: string[] };
  obs: { installed: boolean; roots: PluginRoot[]; pluginCount: number; scannedAt: string };
  streamlabs: { installed: boolean; roots: PluginRoot[]; note: string };
  ffmpeg: { ready: boolean; tee: boolean };
  notes: string[];
};

let cache: StreamPluginCatalog | null = null;

export function clearStreamPluginCache() {
  cache = null;
}

function formatOf(name: string): PluginFile['format'] | null {
  const low = name.toLowerCase();
  if (low.endsWith('.dll')) return 'dll';
  if (low.endsWith('.so')) return 'so';
  if (low.endsWith('.dylib')) return 'dylib';
  return null;
}

function scanRoot(root: string): PluginRoot {
  const out: PluginRoot = { path: root, exists: false, files: [] };
  try {
    if (!existsSync(root)) return out;
    const st = statSync(root);
    if (!st.isDirectory()) return out;
    out.exists = true;
  } catch {
    return out;
  }
  const seen = new Set<string>();
  const walk = (dir: string, depth: number) => {
    if (depth > 2 || out.files.length >= 200) return;
    let entries: any[] = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true }) as any[];
    } catch {
      return;
    }
    for (const ent of entries) {
      if (out.files.length >= 200) break;
      const full = join(dir, String(ent.name));
      let isDir = Boolean(ent.isDirectory?.());
      let isFile = Boolean(ent.isFile?.());
      if (!isDir && !isFile) {
        try {
          const s = statSync(full);
          isDir = s.isDirectory();
          isFile = s.isFile();
        } catch { continue; }
      }
      if (isDir) {
        if (depth < 2) walk(full, depth + 1);
        continue;
      }
      if (!isFile) continue;
      const fmt = formatOf(String(ent.name));
      if (!fmt) continue;
      if (seen.has(full)) continue;
      seen.add(full);
      let bytes = 0;
      try { bytes = statSync(full).size; } catch { /* keep 0 */ }
      out.files.push({ name: String(ent.name), bytes, format: fmt });
    }
  };
  walk(root, 0);
  return out;
}

function obsRoots(): string[] {
  const home = homedir();
  const appData = process.env.APPDATA || join(home, 'AppData', 'Roaming');
  const localAppData = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local');
  const progFiles = process.env.PROGRAMFILES || process.env.ProgramFiles || 'C:\\Program Files';
  const plat = platform();
  if (plat === 'win32') {
    return [
      join(appData, 'obs-studio', 'plugins'),
      join(progFiles, 'obs-studio', 'obs-plugins', '64bit'),
      join(progFiles, 'obs-studio', 'obs-plugins'),
    ];
  }
  if (plat === 'darwin') {
    return [
      join(home, 'Library', 'Application Support', 'obs-studio', 'plugins'),
      '/Library/Application Support/obs-studio/plugins',
      '/Applications/OBS.app/Contents/PlugIns',
    ];
  }
  return [
    join(process.env.XDG_CONFIG_HOME || join(home, '.config'), 'obs-studio', 'plugins'),
    '/usr/lib/obs-plugins',
    '/usr/lib/x86_64-linux-gnu/obs-plugins',
  ];
}

function streamlabsRoots(): string[] {
  const home = homedir();
  const localAppData = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local');
  const progFiles = process.env.PROGRAMFILES || process.env.ProgramFiles || 'C:\\Program Files';
  const plat = platform();
  if (plat === 'win32') {
    return [
      join(progFiles, 'Streamlabs OBS'),
      join(localAppData, 'Programs', 'Streamlabs OBS'),
      join(progFiles, 'Streamlabs Desktop'),
      join(localAppData, 'Programs', 'Streamlabs Desktop'),
    ];
  }
  if (plat === 'darwin') {
    return ['/Applications/Streamlabs OBS.app', '/Applications/Streamlabs Desktop.app'];
  }
  return [];
}

function ffmpegTeeSupport(): boolean {
  try {
    const res = Bun.spawnSync([FFMPEG, '-hide_banner', '-muxers'], { stdout: 'pipe', stderr: 'pipe' });
    const text = new TextDecoder().decode(res.stdout || new Uint8Array());
    return /\btee\b/.test(text);
  } catch {
    return false;
  }
}

export async function getStreamPluginCatalog(): Promise<StreamPluginCatalog> {
  if (cache) return cache;
  const obsRootList = obsRoots().map(scanRoot);
  const obsPluginCount = obsRootList.reduce((sum, r) => sum + r.files.length, 0);
  const obsInstalled = obsRootList.some((r) => r.exists);
  const slRootList = streamlabsRoots().map((p) => ({ path: p, exists: existsSync(p), files: [] as PluginFile[] }));
  const slInstalled = slRootList.some((r) => r.exists);
  const info = getStreamInfo();
  const tee = ffmpegTeeSupport();
  cache = {
    builtinFilters: {
      video: ['Chroma Key', 'Color Correction', 'Crop / Pad', 'Sharpen', 'Scroll'],
      audio: ['Gain', 'Noise Gate', 'Compressor', 'Limiter', 'High-Pass', 'Low-Pass'],
    },
    obs: {
      installed: obsInstalled,
      roots: obsRootList,
      pluginCount: obsPluginCount,
      scannedAt: new Date().toISOString(),
    },
    streamlabs: {
      installed: slInstalled,
      roots: slRootList,
      note: 'Streamlabs Desktop / Streamlabs OBS is not loaded. Its themes, widgets and plugin binaries are not executed. The Alert Box, Goal Bar and Countdown Timer here are native MODUS canvas widgets.',
    },
    ffmpeg: { ready: Boolean(info.ready), tee },
    notes: [
      'Binary OBS plugins (DLL / SO / dylib) are built for the OBS process (libobs) and cannot be loaded into this browser + Bun build. OBS Studio is GPL-2.0-or-later; a native libobs host needs a separate desktop build and license review. Detected files are listed for information only and are never executed.',
      'The native MODUS filter pack (video and audio, listed above) runs for real in the browser through Canvas and Web Audio.',
      'Multistreaming uses the FFmpeg tee muxer with a single H.264/AAC encode to up to 6 enabled RTMP targets. The first enabled target is primary; secondary failures do not stop the other targets.',
      'Streamlabs-style Alert Box, Goal Bar and Countdown Timer widgets are local overlays. Twitch, YouTube and Streamlabs webhooks, donations, platform chat, VST3 audio plugins, NDI and a virtual camera output are not connected or implemented in this build.',
    ],
  };
  return cache;
}
