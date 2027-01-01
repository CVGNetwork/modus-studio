// MODUS Music Studio Pro — plugin folder scanner and Plugin SDK bundle.
// This scanner reports installed plugin binaries and bundles without loading or executing them.
// Browser-side native MODUS plugins are declarative manifests running on Web Audio DSP engines.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, resolve, isAbsolute } from 'node:path';
import { DATA_DIR, ROOT, now } from './db';
import { EFFECT_ENGINES, MIDI_ENGINES } from '../src/lib/musicPro/effects';

const MUSIC_DIR = join(DATA_DIR, 'music');
const PATHS_FILE = join(MUSIC_DIR, 'plugin-paths.json');
const SDK_DIR = join(ROOT, 'plugins', 'music-sdk');
if (!existsSync(MUSIC_DIR)) mkdirSync(MUSIC_DIR, { recursive: true });

export const MUSIC_FORMATS = ['VST3', 'VST2', 'AU', 'CLAP', 'LV2', 'LADSPA', 'DSSI'] as const;
export type MusicFormat = typeof MUSIC_FORMATS[number];

export type ScannedMusicPlugin = { name: string; format: MusicFormat | 'Other binary'; path: string; bundle: boolean };

export type MusicPluginDirScan = {
  path: string; exists: boolean; scanned: boolean; counts: Record<string, number>;
  files: ScannedMusicPlugin[]; truncated: boolean; error?: string;
};

const HOSTING_NOTE = 'Native MODUS plugins (declarative JSON manifests on Web Audio DSP) are hosted in Music Studio Pro. This scan reports VST3, VST2, AU, CLAP, LV2, LADSPA and DSSI binaries and bundles found in the folders below. It does not load or execute them, so every binary plugin is listed as detected and not hostable in this browser build.';

const FORMAT_REASONS: Record<MusicFormat, string> = {
  VST3: 'VST3 needs a native C++ host with real-time audio callbacks. This Bun browser build does not host VST3 binaries.',
  VST2: 'VST2 SDK licensing and ABI hosting are not available in this build.',
  AU: 'Audio Units need macOS and the Apple AU host runtime. This build does not host AU plugins.',
  CLAP: 'CLAP needs a native host library. This build detects CLAP bundles but does not load them.',
  LV2: 'LV2 plugins are detected. No LV2 host bridge is compiled into this build.',
  LADSPA: 'LADSPA plugins are detected. No LADSPA host bridge is compiled into this build.',
  DSSI: 'DSSI plugins are detected. No DSSI host bridge is compiled into this build.',
};

function defaultDirs(): string[] {
  const home = process.env.USERPROFILE || process.env.HOME || '';
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    return [
      join(pf, 'Common Files', 'VST3'), join(pf, 'Common Files', 'CLAP'), join(pf, 'Common Files', 'LV2'),
      join(pf, 'VSTPlugins'), join(pf, 'Steinberg', 'VSTPlugins'), join(pf, 'Common Files', 'VST2'),
      ...(home ? [join(home, '.vst3'), join(home, '.lv2'), join(home, '.clap')] : []),
    ];
  }
  if (process.platform === 'darwin') {
    const sys = ['/Library/Audio/Plug-Ins/VST3', '/Library/Audio/Plug-Ins/Components', '/Library/Audio/Plug-Ins/VST', '/Library/Audio/Plug-Ins/CLAP', '/Library/Audio/Plug-Ins/LV2'];
    const usr = home ? ['VST3', 'Components', 'VST', 'CLAP'].map((x) => join(home, 'Library', 'Audio', 'Plug-Ins', x)) : [];
    return [...sys, ...usr];
  }
  const sys = ['/usr/lib/vst3', '/usr/local/lib/vst3', '/usr/lib/lv2', '/usr/local/lib/lv2', '/usr/lib/clap', '/usr/local/lib/clap', '/usr/lib/vst', '/usr/local/lib/vst'];
  const usr = home ? [join(home, '.vst3'), join(home, '.lv2'), join(home, '.clap')] : [];
  return [...sys, ...usr];
}

type PathsFile = { paths: string[] };
function loadCustomPaths(): string[] {
  try {
    if (!existsSync(PATHS_FILE)) return [];
    const raw = JSON.parse(readFileSync(PATHS_FILE, 'utf8'));
    return Array.isArray(raw?.paths) ? raw.paths.filter((p: any) => typeof p === 'string' && p.trim()).slice(0, 24) : [];
  } catch {
    return [];
  }
}

function saveCustomPaths(paths: string[]) {
  writeFileSync(PATHS_FILE, JSON.stringify({ paths }, null, 2));
}

export function getMusicPluginPaths(): { custom: string[]; defaults: string[] } {
  return { custom: loadCustomPaths(), defaults: defaultDirs() };
}

export function setMusicPluginPaths(paths: any): { custom: string[]; defaults: string[] } {
  if (!Array.isArray(paths)) throw new Error('paths must be an array of folder paths.');
  const clean: string[] = [];
  for (const raw of paths.slice(0, 24)) {
    const value = String(raw ?? '').trim();
    if (!value) continue;
    if (value.length > 400) throw new Error('A plugin folder path is too long (maximum 400 characters).');
    if (!isAbsolute(value) && !/^[A-Za-z]:[\\/]/.test(value)) throw new Error(`Plugin folder must be a full path: ${value}`);
    const full = resolve(value);
    if (!clean.includes(full)) clean.push(full);
  }
  saveCustomPaths(clean);
  return { custom: clean, defaults: defaultDirs() };
}

function classifyExt(name: string, fullPath: string): MusicFormat | 'Other binary' | null {
  const lower = name.toLowerCase();
  const ext = extname(lower);
  if (ext === '.vst3') return 'VST3';
  if (ext === '.vst') return 'VST2';
  if (ext === '.clap') return 'CLAP';
  if (ext === '.dll') return 'VST2';
  if (ext === '.component' || ext === '.au') return 'AU';
  if (ext === '.dssi') return 'DSSI';
  if (ext === '.lv2') return 'LV2';
  if (ext === '.so' || ext === '.dylib') {
    const p = fullPath.toLowerCase();
    if (p.includes('lv2')) return 'LV2';
    if (p.includes('ladspa')) return 'LADSPA';
    if (p.includes('clap')) return 'CLAP';
    if (p.includes('dssi')) return 'DSSI';
    if (p.includes('vst')) return 'VST2';
    return 'Other binary';
  }
  return null;
}

function newCounts(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const f of MUSIC_FORMATS) counts[f] = 0;
  return counts;
}

function scanDir(rootDir: string, maxFiles = 250, maxDepth = 4): MusicPluginDirScan {
  const result: MusicPluginDirScan = { path: rootDir, exists: existsSync(rootDir), scanned: false, counts: newCounts(), files: [], truncated: false };
  if (!result.exists) return result;
  result.scanned = true;
  const visit = (dir: string, depth: number) => {
    if (result.files.length >= maxFiles) { result.truncated = true; return; }
    let names: string[] = [];
    try { names = readdirSync(dir); } catch { return; }
    names.sort((a, b) => a.localeCompare(b));
    for (const name of names) {
      if (result.files.length >= maxFiles) { result.truncated = true; return; }
      if (name === 'node_modules' || name === '.git' || name.startsWith('$')) continue;
      const full = join(dir, name);
      let st; try { st = statSync(full); } catch { continue; }
      const lower = name.toLowerCase();
      if (st.isDirectory()) {
        if (lower.endsWith('.vst3') || lower.endsWith('.component') || lower.endsWith('.lv2') || lower.endsWith('.dssi') || lower.endsWith('.vst') || lower.endsWith('.clap')) {
          const fmt = classifyExt(name, full);
          if (fmt && fmt !== 'Other binary') {
            result.files.push({ name: name.replace(/\.(vst3|component|lv2|dssi|vst|clap)$/i, ''), format: fmt, path: full, bundle: true });
            result.counts[fmt] = (result.counts[fmt] || 0) + 1;
          }
          continue;
        }
        if (depth < maxDepth) visit(full, depth + 1);
        continue;
      }
      const fmt = classifyExt(name, full);
      if (!fmt) continue;
      result.files.push({ name: name.replace(/\.[^.]+$/, ''), format: fmt, path: full, bundle: false });
      if (fmt !== 'Other binary') result.counts[fmt] = (result.counts[fmt] || 0) + 1;
    }
  };
  visit(rootDir, 0);
  return result;
}

export async function scanMusicPlugins(): Promise<{
  scannedAt: string; paths: MusicPluginDirScan[]; totals: Record<string, number>; totalFiles: number;
  formats: { format: MusicFormat; hostable: boolean; reason: string }[];
  nativeHosting: { formats: string[]; binaryHosting: boolean }; hostingNote: string;
  scannedFolders: number; missingFolders: number;
}> {
  const custom = loadCustomPaths();
  const allDirs: string[] = [];
  for (const d of [...custom, ...defaultDirs()]) if (!allDirs.includes(d)) allDirs.push(d);
  const paths: MusicPluginDirScan[] = [];
  const totals = newCounts();
  const seen = new Set<string>();
  let totalFiles = 0;
  for (const dir of allDirs.slice(0, 40)) {
    const scan = scanDir(dir);
    const uniqueFiles: ScannedMusicPlugin[] = [];
    for (const f of scan.files) {
      if (seen.has(f.path)) continue;
      seen.add(f.path);
      uniqueFiles.push(f);
    }
    scan.files = uniqueFiles;
    // Recalculate counts from unique files so an overlapping folder is not counted twice.
    scan.counts = newCounts();
    for (const f of uniqueFiles) {
      if (f.format !== 'Other binary') {
        scan.counts[f.format] = (scan.counts[f.format] || 0) + 1;
        totals[f.format] = (totals[f.format] || 0) + 1;
      }
    }
    totalFiles += uniqueFiles.length;
    paths.push(scan);
  }
  return {
    scannedAt: now(), paths, totals, totalFiles,
    formats: MUSIC_FORMATS.map((format) => ({ format, hostable: false, reason: FORMAT_REASONS[format] })),
    nativeHosting: { formats: ['MODUS Native (JSON manifest with Web Audio DSP)'], binaryHosting: false },
    hostingNote: HOSTING_NOTE,
    scannedFolders: paths.filter((p) => p.exists).length,
    missingFolders: paths.filter((p) => !p.exists).length,
  };
}

export function getMusicPluginSdk(): any {
  let docs = '';
  let template: any = null;
  let example: any = null;
  try { docs = readFileSync(join(SDK_DIR, 'README.md'), 'utf8'); } catch { docs = ''; }
  try { template = JSON.parse(readFileSync(join(SDK_DIR, 'template.modusplugin.json'), 'utf8')); } catch { template = null; }
  try { example = JSON.parse(readFileSync(join(SDK_DIR, 'example-eq.modusplugin.json'), 'utf8')); } catch { example = null; }
  return {
    version: '1.0.0', app: 'MODUS Music Studio Pro', manifestVersion: 1,
    docs: docs || 'The SDK docs file plugins/music-sdk/README.md was not found in this install.',
    template, example,
    allowedEngines: { effects: [...EFFECT_ENGINES], midi: [...MIDI_ENGINES] },
    hooks: ['audio.process', 'midi.process', 'preset.manage', 'parameters.declare'],
    installSteps: [
      'Create a JSON manifest using template.modusplugin.json.',
      'Allowed engines are processed by the built-in Web Audio DSP builders. Arbitrary code, scripts and binary libraries are not loaded.',
      'Install it in Music Studio Pro → Plugins → Install manifest, or drag the JSON file onto the Plugin Manager.',
      'After installing, add the plugin to a track insert chain or MIDI chain and adjust its parameters. Custom presets are stored in this browser.',
    ],
    security: {
      sandbox: 'Declarative manifests only. Engine names are checked against the allowlist on install and again when the audio graph is built.',
      parameters: 'Values are clamped to declared min/max ranges. Select options are checked against declared options.',
      crashIsolation: 'Binary plugins are never loaded into the server process. One broken manifest is rejected without touching project files.',
    },
    binaryHosting: { supported: false, detectedFormats: [...MUSIC_FORMATS], note: HOSTING_NOTE },
  };
}
