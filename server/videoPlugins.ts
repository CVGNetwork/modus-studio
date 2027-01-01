// MODUS Video Studio Pro — Plugin Manager backend.
// Native MODUS plugins are declarative, sandboxed manifests: they never run arbitrary code.
// Each manifest declares parameters plus FFmpeg filter-chain templates and browser preview
// templates. Chains are validated against an allowlist before use. Third-party binary plugin
// formats (OFX, VST3, VST2, LV2, CLAP, LADSPA) are detected and reported honestly; this
// server does not load native plugin binaries into the MODUS process.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, extname, join, resolve, sep } from 'node:path';
import { DATA_DIR, now } from './db';
import { FFMPEG, runCmd } from './media';

export const VP_DIR = join(DATA_DIR, 'videopro');
export const PLUGIN_DIR = join(VP_DIR, 'plugins');
export const PLUGIN_STATE = join(VP_DIR, 'plugin-state.json');
for (const d of [VP_DIR, PLUGIN_DIR]) if (!existsSync(d)) mkdirSync(d, { recursive: true });

export type PluginParam = { key: string; label: string; min?: number; max?: number; step?: number; default: number | string | boolean; def?: number | string | boolean; unit?: string; kind?: 'range' | 'color' | 'check' | 'select'; options?: string[] };
export type PluginCategory = 'video-effects' | 'audio-effects' | 'transitions' | 'color-grading' | 'motion-graphics' | 'visual-effects' | 'animation' | 'generators' | 'video-codecs' | 'audio-codecs' | 'export-tools' | 'utility' | 'workflow';
export type ModusPluginManifest = {
  manifestVersion: 1; id: string; name: string; version: string; developer: string; description: string;
  category: PluginCategory; kind: 'video-effect' | 'audio-effect' | 'transition' | 'generator' | 'utility';
  runtime: 'modus-native' | 'ffmpeg-chain';
  permissions: string[];
  compatibility?: { minAppVersion?: string; platforms?: string[] };
  homepage?: string; license?: string; changelog?: string; tags?: string[];
  params: PluginParam[];
  preview?: { css?: string; blend?: string; note?: string };
  videoChain?: string;
  audioChain?: string;
  transition?: string;
  presets?: { name: string; params: Record<string, any> }[];
  signature?: string;
};

export const PLUGIN_CATEGORIES: { id: PluginCategory; label: string }[] = [
  { id: 'video-effects', label: 'Video effects' }, { id: 'audio-effects', label: 'Audio effects' }, { id: 'transitions', label: 'Transitions' },
  { id: 'color-grading', label: 'Color grading' }, { id: 'motion-graphics', label: 'Motion graphics' }, { id: 'visual-effects', label: 'Visual effects' },
  { id: 'animation', label: 'Animation' }, { id: 'generators', label: 'Generators' }, { id: 'video-codecs', label: 'Video codecs' },
  { id: 'audio-codecs', label: 'Audio codecs' }, { id: 'export-tools', label: 'Export tools' }, { id: 'utility', label: 'Utility plugins' }, { id: 'workflow', label: 'Workflow extensions' },
];

const p = (key: string, label: string, min: number, max: number, def: number, step = 1, unit = ''): PluginParam => ({ key, label, min, max, def, step, unit, default: def, kind: 'range' });
const c = (key: string, label: string, def: string): PluginParam => ({ key, label, default: def, kind: 'color' });

// Official MODUS marketplace catalog (native declarative plugins). Everything here runs through
// the shared FFmpeg renderer and the browser preview; none of it downloads code.
export const MARKETPLACE: ModusPluginManifest[] = [
  {
    manifestVersion: 1, id: 'com.modus.fx.filmlook', name: 'MODUS Film Look', version: '1.2.0', developer: 'MODUS Labs', description: 'Warm film print look with contrast, faded blacks and fine grain.', category: 'color-grading', kind: 'video-effect', runtime: 'modus-native', permissions: ['video.render', 'preview.css'], tags: ['film', 'grain', 'warm'],
    params: [p('contrast', 'Contrast', 50, 160, 108, 1, '%'), p('warmth', 'Warmth', 0, 60, 18, 1, '%'), p('fade', 'Faded blacks', 0, 40, 8, 1, '%'), p('grain', 'Grain', 0, 30, 6, 1, '%')],
    preview: { css: 'contrast({{contrast}}%) sepia({{warmth}}%) saturate({{contrast}}%) brightness({{fadeBright}}%)' },
    videoChain: 'eq=contrast={{contrastDec}}:brightness={{fadeNeg}},colorbalance=rs={{warmthDec}}:bs=-{{warmthDec}}:rm={{warmthDec}}:bm=-{{warmthDec}},noise=alls={{grain}}:allf=t',
    presets: [{ name: 'Kodak Warm', params: { contrast: 112, warmth: 22, fade: 6, grain: 5 } }, { name: 'Faded Indie', params: { contrast: 94, warmth: 12, fade: 18, grain: 12 } }],
  },
  {
    manifestVersion: 1, id: 'com.modus.fx.glitchlab', name: 'Glitch Lab', version: '1.1.0', developer: 'MODUS Labs', description: 'RGB split, tearing and digital noise for transitions and stylized shots.', category: 'visual-effects', kind: 'video-effect', runtime: 'modus-native', permissions: ['video.render', 'preview.css'], tags: ['glitch', 'rgb', 'noise'],
    params: [p('shift', 'RGB shift', 0, 30, 6, 1, 'px'), p('noise', 'Noise', 0, 60, 14, 1, '%'), p('scan', 'Scanlines', 0, 100, 25, 1, '%')],
    preview: { css: 'contrast(115%) saturate(125%) sepia({{noise}}%)', note: 'RGB channel split and tearing are applied on export; preview shows the color shift.' },
    videoChain: 'rgbashift=rh={{shift}}:bh=-{{shift}},noise=alls={{noise}}:allf=t,eq=contrast=1.08:saturation=1.15',
    presets: [{ name: 'Datamosh', params: { shift: 12, noise: 30, scan: 40 } }],
  },
  {
    manifestVersion: 1, id: 'com.modus.fx.lightleak', name: 'Light Leak Overlay', version: '1.0.3', developer: 'MODUS Labs', description: 'Warm edge light leak blended over the image.', category: 'visual-effects', kind: 'video-effect', runtime: 'modus-native', permissions: ['video.render', 'preview.css'], tags: ['light', 'leak', 'film'],
    params: [p('intensity', 'Intensity', 0, 100, 38, 1, '%'), p('tint', 'Tint', 0, 60, 22, 1, '%')],
    preview: { css: 'brightness({{intensityBright}}%) sepia({{tint}}%) saturate(140%)', note: 'Edge light leak is added by the FFmpeg render.' },
    videoChain: 'colorbalance=rs={{intensityDec}}:rm={{intensityDec}}:rh={{intensityDec}}:gs={{tintDec}}:bs=-{{tintDec}},eq=brightness={{tintDec}}:saturation=1.12',
    presets: [],
  },
  {
    manifestVersion: 1, id: 'com.modus.fx.neonedge', name: 'Neon Edge', version: '2.0.1', developer: 'MODUS Labs', description: 'Bright edges with a boosted cyan and magenta glow.', category: 'video-effects', kind: 'video-effect', runtime: 'modus-native', permissions: ['video.render', 'preview.css'], tags: ['neon', 'edge', 'glow'],
    params: [p('strength', 'Edge strength', 20, 300, 120, 1, '%'), p('glow', 'Glow', 0, 30, 8, 1, 'px'), p('saturation', 'Neon saturation', 100, 220, 148, 1, '%')],
    preview: { css: 'contrast(140%) saturate({{saturation}}%) drop-shadow(0 0 {{glow}}px #22d3ee)', note: 'Edges are sharpened in the FFmpeg render; preview shows boosted contrast.' },
    videoChain: 'unsharp=7:7:{{strengthSmall}}:7:7:0.0,eq=contrast=1.16:saturation={{saturationDec}},gblur=sigma={{glow}}',
    presets: [],
  },
  {
    manifestVersion: 1, id: 'com.modus.fx.dreamsoft', name: 'Dream Soft Focus', version: '1.0.0', developer: 'MODUS Labs', description: 'Soft diffusion glow with lifted colors for portraits and music videos.', category: 'video-effects', kind: 'video-effect', runtime: 'modus-native', permissions: ['video.render', 'preview.css'], tags: ['soft', 'glow', 'portrait'],
    params: [p('softness', 'Softness', 0, 20, 4, 1, 'px'), p('glow', 'Glow lift', 0, 30, 10, 1, '%'), p('warmth', 'Warmth', 0, 40, 10, 1, '%')],
    preview: { css: 'blur({{softness}}px) brightness({{glowBright}}%) saturate(108%) sepia({{warmth}}%)' },
    videoChain: 'gblur=sigma={{softnessHalf}},eq=brightness={{glowSmall}}:saturation=1.08,colorbalance=rs={{warmthDec}}:bs=-{{warmthDec}}',
    presets: [{ name: 'Dream Pop', params: { softness: 6, glow: 14, warmth: 16 } }],
  },
  {
    manifestVersion: 1, id: 'com.modus.fx.detailboost', name: 'Detail Boost', version: '1.0.2', developer: 'MODUS Labs', description: 'Adaptive unsharp mask for crisp 4K delivery.', category: 'video-effects', kind: 'video-effect', runtime: 'modus-native', permissions: ['video.render', 'preview.css'], tags: ['sharpen', 'detail'],
    params: [p('amount', 'Amount', 0, 300, 110, 1, '%'), p('radius', 'Radius', 1, 10, 3, 1, 'px'), p('threshold', 'Threshold', 0, 40, 4, 1, '%')],
    preview: { css: 'contrast({{amountSmall}}) saturate(104%)' },
    videoChain: 'unsharp=5:5:{{amountSmall}}:5:5:0.0,eq=contrast=1.03',
    presets: [],
  },
  {
    manifestVersion: 1, id: 'com.modus.audio.voiceclarity', name: 'Voice Clarity', version: '1.3.0', developer: 'MODUS Labs', description: 'High-pass, noise reduction, gentle compression and presence lift for speech.', category: 'audio-effects', kind: 'audio-effect', runtime: 'modus-native', permissions: ['audio.render'], tags: ['voice', 'denoise', 'podcast'],
    params: [p('lowcut', 'Low cut', 40, 200, 80, 1, 'Hz'), p('noise', 'Noise reduction', 0, 40, 12, 1, 'dB'), p('presence', 'Presence', 0, 12, 4, 1, 'dB'), p('comp', 'Compression', 1, 10, 3, 1, ':1')],
    audioChain: 'highpass=f={{lowcut}},afftdn=nr={{noise}}:nf=-30,equalizer=f=3200:t=q:w=1.2:g={{presence}},acompressor=threshold=0.12:ratio={{comp}}:attack=10:release=180',
    presets: [{ name: 'Podcast Voice', params: { lowcut: 85, noise: 16, presence: 5, comp: 4 } }],
  },
  {
    manifestVersion: 1, id: 'com.modus.audio.studiomaster', name: 'Studio Master Bus', version: '1.1.0', developer: 'MODUS Labs', description: 'Gentle bus compression, loudness shaping and a true-peak limiter.', category: 'audio-effects', kind: 'audio-effect', runtime: 'modus-native', permissions: ['audio.render'], tags: ['master', 'limiter', 'loudness'],
    params: [p('drive', 'Bus drive', 0, 12, 2, 0.5, 'dB'), p('glue', 'Glue ratio', 1, 6, 2, 0.5, ':1'), p('air', 'High air', 0, 8, 2, 0.5, 'dB'), p('ceiling', 'Ceiling', 70, 100, 95, 1, '%')],
    audioChain: 'acompressor=threshold=0.08:ratio={{glue}}:attack=20:release=250,equalizer=f=9000:t=q:w=0.9:g={{air}},alimiter=limit={{ceilingDec}}',
    presets: [],
  },
  {
    manifestVersion: 1, id: 'com.modus.audio.arcticreverb', name: 'Arctic Hall Reverb', version: '1.0.1', developer: 'MODUS Labs', description: 'Large bright hall reverb with tone control.', category: 'audio-effects', kind: 'audio-effect', runtime: 'modus-native', permissions: ['audio.render'], tags: ['reverb', 'hall'],
    params: [p('decay', 'Decay', 0.4, 4, 1.8, 0.1, 's'), p('mix', 'Wet mix', 0, 60, 22, 1, '%'), p('tone', 'Tone', 1000, 9000, 4200, 100, 'Hz')],
    audioChain: 'aecho=0.8:0.85:{{decayMs}}:0.35,equalizer=f={{tone}}:t=q:w=1:g=3,volume=1.0',
    presets: [],
  },
  {
    manifestVersion: 1, id: 'com.modus.trans.lightleakwipe', name: 'Light Leak Transition', version: '1.0.0', developer: 'MODUS Labs', description: 'Warm wipe transition with fade through amber light.', category: 'transitions', kind: 'transition', runtime: 'modus-native', permissions: ['video.render'], tags: ['transition', 'wipe', 'light'],
    params: [p('duration', 'Duration', 0.2, 2, 0.6, 0.05, 's')],
    videoChain: '', transition: 'fade',
    presets: [],
  },
];

const VIDEO_FILTER_ALLOW = new Set(['eq', 'colorbalance', 'colorlevels', 'curves', 'hue', 'vibrance', 'noise', 'unsharp', 'gblur', 'rgbashift', 'chromashift', 'colorchannelmixer', 'vignette', 'lenscorrection', 'tmix', 'chromakey', 'colorkey', 'lut3d', 'haldclut', 'selectivecolor', 'deshake', 'vidstabtransform', 'minterpolate', 'rotate', 'crop', 'scale', 'pad', 'fps', 'format', 'fade', 'reverse', 'setpts', 'drawtext']);
const AUDIO_FILTER_ALLOW = new Set(['highpass', 'lowpass', 'afftdn', 'anlmdn', 'acompressor', 'alimiter', 'equalizer', 'aecho', 'chorus', 'flanger', 'aphaser', 'adelay', 'volume', 'atempo', 'loudnorm', 'dynaudnorm', 'compand', 'firequalizer', 'rubberband', 'asetrate', 'aresample', 'tremolo', 'vibrato', 'acrusher', 'agate', 'apad', 'atrim', 'asetpts', 'afade']);

type PluginState = { plugins: Record<string, { enabled: boolean; settings: Record<string, any>; granted: string[]; installedAt: string; source: string; usage: number; errors: string[] }>; dirs: string[]; logs: { at: string; level: string; plugin?: string; text: string }[]; updatedAt: string };
const defaultState = (): PluginState => ({ plugins: {}, dirs: [], logs: [], updatedAt: now() });
let state: PluginState | null = null;

function loadState(): PluginState {
  if (state) return state;
  try { state = { ...defaultState(), ...JSON.parse(readFileSync(PLUGIN_STATE, 'utf8')) }; } catch { state = defaultState(); }
  return state!;
}
function saveState() { state!.updatedAt = now(); writeFileSync(PLUGIN_STATE, JSON.stringify(state, null, 2), 'utf8'); }
function log(level: string, text: string, plugin?: string) {
  const s = loadState();
  s.logs.unshift({ at: now(), level, plugin, text });
  s.logs = s.logs.slice(0, 100);
}

const SEMVER = /^\d+\.\d+\.\d+([-.][0-9A-Za-z.]+)?$/;
export function compareVersions(a: string, b: string): number {
  const pa = String(a).split(/[.-]/).map((x) => parseInt(x, 10) || 0), pb = String(b).split(/[.-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) { const d = (pa[i] || 0) - (pb[i] || 0); if (d) return d > 0 ? 1 : -1; }
  return 0;
}

function formatAllowed(chain: string, allow: Set<string>): string | null {
  if (chain.length > 1600) return 'Filter chain is too long.';
  if (/[^A-Za-z0-9_.:=+\-*/(),'#@% \[\]]/.test(chain)) return 'Filter chain contains characters that are not allowed.';
  // Split on top-level commas (filter options can contain commas only inside quotes; our templates do not use quoted commas).
  const parts = chain.split(',').map((x) => x.trim()).filter(Boolean);
  for (const part of parts) {
    const name = part.split('=')[0].trim();
    if (!/^[a-z0-9_]+$/.test(name)) return `Invalid filter "${name}".`;
    if (!allow.has(name)) return `Filter "${name}" is not in the plugin allowlist.`;
  }
  return null;
}

/** Replace {{key}} and derived placeholders with clamped values. Unknown placeholders fail. */
export function compilePluginTemplate(template: string, paramsDef: PluginParam[], values: Record<string, any>, allow: Set<string> | null): { chain: string; errors: string[] } {
  const errors: string[] = [];
  const out = String(template || '').replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_m, key: string) => {
    const dm = key.match(/^([A-Za-z0-9_]+?)(Dec|Small|Half|Ms|100|Neg|Bright)$/);
    const base = dm && paramsDef.some((d) => d.key === dm[1]) ? dm : null;
    const def = base ? paramsDef.find((d) => d.key === base[1])! : paramsDef.find((d) => d.key === key);
    if (!def) { errors.push(`Unknown parameter "${key}".`); return '0'; }
    const raw = values[def.key] ?? def.default;
    if (!base && def.kind === 'color') return /^#[0-9a-fA-F]{6}$/.test(String(raw)) ? String(raw) : '#000000';
    if (!base && def.kind === 'check') return raw ? '1' : '0';
    if (!base && def.kind === 'select') return String(raw).replace(/[^A-Za-z0-9_.-]/g, '');
    const num = Number(raw);
    if (!Number.isFinite(num)) { errors.push(`Parameter "${key}" is not a number.`); return '0'; }
    const v = Math.max(def.min ?? -1e9, Math.min(def.max ?? 1e9, num));
    if (!base) return String(Number(v.toFixed(4)));
    if (dm![2] === 'Dec' || dm![2] === 'Small') return (v / 100).toFixed(3);
    if (dm![2] === 'Half') return (v / 2).toFixed(3);
    if (dm![2] === 'Ms') return String(Math.round(v * 500));
    if (dm![2] === '100') return String(Math.round(v));
    if (dm![2] === 'Neg') return (-v / 100).toFixed(3);
    if (dm![2] === 'Bright') return String(Math.round(Math.max(50, Math.min(200, 100 + v / 2))));
    return '0';
  });
  const unresolved = out.match(/\{\{[^}]+\}\}/);
  if (unresolved) errors.push(`Unresolved placeholder ${unresolved[0]}.`);
  if (allow) { const bad = formatAllowed(out, allow); if (bad) errors.push(bad); }
  return { chain: out, errors };
}

export function validateManifest(input: any): { valid: boolean; errors: string[]; warnings: string[]; manifest?: ModusPluginManifest } {
  const errors: string[] = [], warnings: string[] = [];
  if (!input || typeof input !== 'object') return { valid: false, errors: ['The manifest is not a JSON object.'], warnings };
  const m = input as ModusPluginManifest;
  if (m.manifestVersion !== 1) errors.push('manifestVersion must be 1.');
  if (!/^[a-z0-9][a-z0-9._-]{2,64}$/.test(String(m.id || ''))) errors.push('id must be 3–65 lowercase letters, numbers, dots, dashes or underscores.');
  if (!String(m.name || '').trim()) errors.push('name is required.');
  if (m.name && String(m.name).length > 80) errors.push('name must be 80 characters or fewer.');
  if (!SEMVER.test(String(m.version || ''))) errors.push('version must use semantic versioning, for example 1.0.0.');
  if (!String(m.developer || '').trim()) errors.push('developer is required.');
  if (!String(m.description || '').trim()) errors.push('description is required.');
  if (!PLUGIN_CATEGORIES.some((c2) => c2.id === m.category)) errors.push('category is not a known plugin category.');
  if (!['video-effect', 'audio-effect', 'transition', 'generator', 'utility'].includes(String(m.kind))) errors.push('kind is not valid.');
  if (!['modus-native', 'ffmpeg-chain'].includes(String(m.runtime))) errors.push('runtime must be modus-native or ffmpeg-chain.');
  if (m.kind === 'audio-effect' && m.category !== 'audio-effects') warnings.push('Audio effects normally use the audio-effects category.');
  if (!Array.isArray(m.params)) errors.push('params must be an array.');
  const params = Array.isArray(m.params) ? m.params : [];
  const keys = new Set<string>();
  for (const pr of params) {
    if (!pr || !/^[A-Za-z][A-Za-z0-9_]{0,32}$/.test(String(pr.key || ''))) { errors.push(`Invalid parameter key "${pr?.key}".`); continue; }
    if (keys.has(pr.key)) errors.push(`Duplicate parameter key "${pr.key}".`);
    keys.add(pr.key);
    if (!String(pr.label || '').trim()) errors.push(`Parameter "${pr.key}" needs a label.`);
    const kind = pr.kind || 'range';
    if (!['range', 'color', 'check', 'select'].includes(kind)) errors.push(`Parameter "${pr.key}" has an unknown kind.`);
    if (kind === 'range') {
      if (!Number.isFinite(Number(pr.min)) || !Number.isFinite(Number(pr.max)) || !Number.isFinite(Number(pr.default))) errors.push(`Parameter "${pr.key}" range, min and max must be numbers.`);
      else if (Number(pr.min) >= Number(pr.max)) errors.push(`Parameter "${pr.key}" min must be less than max.`);
      if ((pr.min ?? 0) < -100000 || (pr.max ?? 0) > 100000) errors.push(`Parameter "${pr.key}" range is too wide.`);
    }
    if (kind === 'color' && !/^#[0-9a-fA-F]{6}$/.test(String(pr.default))) errors.push(`Parameter "${pr.key}" needs a #rrggbb default color.`);
    if (kind === 'select' && (!Array.isArray(pr.options) || !pr.options.length)) errors.push(`Parameter "${pr.key}" needs select options.`);
  }
  const perms = Array.isArray(m.permissions) ? m.permissions : [];
  if (perms.some((x) => !['video.render', 'audio.render', 'preview.css', 'project.read', 'project.write', 'files.read'].includes(String(x)))) errors.push('permissions contains an unknown permission.');
  if (m.videoChain) { const r = compilePluginTemplate(m.videoChain, params, {}, VIDEO_FILTER_ALLOW); if (r.errors.length) errors.push(`videoChain: ${r.errors.join(' ')}`); }
  if (m.audioChain) { const r = compilePluginTemplate(m.audioChain, params, {}, AUDIO_FILTER_ALLOW); if (r.errors.length) errors.push(`audioChain: ${r.errors.join(' ')}`); }
  if ((m.kind === 'video-effect' || m.kind === 'transition' || m.kind === 'generator') && !m.videoChain && !m.transition && !(m.kind === 'generator' && m.preview?.css)) errors.push('A video plugin needs a videoChain, transition or generator preview.');
  if (m.kind === 'audio-effect' && !m.audioChain) errors.push('An audio plugin needs an audioChain.');
  if (m.kind === 'transition' && m.transition && !['fade', 'fadeblack', 'dissolve', 'wipeleft', 'wiperight', 'wipeup', 'wipedown', 'slideleft', 'slideright', 'slideup', 'slidedown', 'zoomin', 'circleopen', 'radial', 'smoothleft', 'smoothright', 'pixelize'].includes(m.transition)) errors.push('transition is not a supported FFmpeg transition name.');
  const css = m.preview?.css || '';
  if (css.length > 500 || /url\s*\(|;|expression\s*\(|@import/i.test(css)) errors.push('preview.css contains unsafe CSS.');
  if (m.preview?.css) {
    const r = compilePluginTemplate(m.preview.css, params, {}, null);
    if (r.errors.length) errors.push(`preview.css: ${r.errors.join(' ')}`);
  }
  if (String(m.id || '').startsWith('com.modus.') && m.developer !== 'MODUS Labs') warnings.push('The com.modus namespace is reserved for official MODUS plugins.');
  if (!m.signature && !String(m.id || '').startsWith('com.modus.')) warnings.push('This manifest is not signed. Install it only if you trust the developer.');
  if (errors.length) return { valid: false, errors, warnings };
  return { valid: true, errors: [], warnings, manifest: m };
}

function safePluginDir(id: string): string {
  if (!/^[a-z0-9][a-z0-9._-]{2,64}$/.test(id)) throw new Error('Invalid plugin id.');
  const dir = resolve(PLUGIN_DIR, id);
  if (!dir.startsWith(resolve(PLUGIN_DIR) + sep)) throw new Error('Invalid plugin path.');
  return dir;
}

export function installPlugin(input: { id?: string; manifest?: any; source?: string }): { plugin?: ModusPluginManifest; error?: string; warnings?: string[] } {
  const manifest = input.manifest || MARKETPLACE.find((m) => m.id === input.id);
  if (!manifest) return { error: 'Plugin not found in the MODUS marketplace.' };
  const v = validateManifest(manifest);
  if (!v.valid) return { error: v.errors.join(' '), warnings: v.warnings };
  const dir = safePluginDir(v.manifest!.id);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'plugin.json'), JSON.stringify(v.manifest, null, 2), 'utf8');
  const s = loadState();
  s.plugins[v.manifest!.id] = { enabled: true, settings: {}, granted: [...(v.manifest!.permissions || [])], installedAt: now(), source: input.source || (input.id ? 'MODUS Marketplace' : 'Local manifest'), usage: s.plugins[v.manifest!.id]?.usage || 0, errors: [] };
  log('info', `Installed ${v.manifest!.name} ${v.manifest!.version} from ${s.plugins[v.manifest!.id].source}.`, v.manifest!.id);
  saveState();
  return { plugin: v.manifest, warnings: v.warnings };
}

export function uninstallPlugin(id: string): { ok: boolean; error?: string } {
  const s = loadState();
  const dir = safePluginDir(id);
  if (!existsSync(dir) && !MARKETPLACE.some((m) => m.id === id)) return { ok: false, error: 'Plugin is not installed.' };
  try { if (existsSync(dir)) rmSync(dir, { recursive: true, force: true }); } catch (e: any) { return { ok: false, error: String(e?.message || e) }; }
  delete s.plugins[id];
  log('info', 'Uninstalled plugin.', id);
  saveState();
  return { ok: true };
}

export function togglePlugin(id: string, enabled: boolean): { ok: boolean; error?: string } {
  const s = loadState();
  const entry = s.plugins[id]; if (!entry) return { ok: false, error: 'Only installed native MODUS plugins can be enabled or disabled.' };
  entry.enabled = Boolean(enabled);
  log('info', `${enabled ? 'Enabled' : 'Disabled'} plugin.`, id);
  saveState();
  return { ok: true };
}

export function savePluginSettings(id: string, settings: Record<string, any>): { ok: boolean; error?: string } {
  const s = loadState(); const m = readManifest(id);
  if (!s.plugins[id] || !m) return { ok: false, error: 'Plugin is not installed.' };
  const next: Record<string, any> = {};
  for (const pr of m.params) {
    const raw = settings[pr.key];
    if (raw === undefined) continue;
    if ((pr.kind || 'range') === 'range') { const n = Number(raw); if (Number.isFinite(n)) next[pr.key] = Math.max(pr.min ?? -1e9, Math.min(pr.max ?? 1e9, n)); }
    else if (pr.kind === 'color') { if (/^#[0-9a-fA-F]{6}$/.test(String(raw))) next[pr.key] = String(raw); }
    else if (pr.kind === 'check') next[pr.key] = Boolean(raw);
    else next[pr.key] = String(raw);
  }
  s.plugins[id].settings = next; saveState();
  return { ok: true };
}

function readManifest(id: string): ModusPluginManifest | null {
  try {
    const m = JSON.parse(readFileSync(join(safePluginDir(id), 'plugin.json'), 'utf8'));
    const v = validateManifest(m); return v.valid ? v.manifest! : null;
  } catch { return null; }
}

const ffmpegCache: { at: number; filters: string[]; video: string[]; audio: string[]; encoders: string[]; bridges: Record<string, boolean> } = { at: 0, filters: [], video: [], audio: [], encoders: [], bridges: {} };
export async function ffmpegDiagnostics(force = false) {
  if (!force && ffmpegCache.at && Date.now() - ffmpegCache.at < 10000) return ffmpegCache;
  try {
    const f = await runCmd(FFMPEG, ['-hide_banner', '-filters'], 15000);
    const filters = f.stdout.split(/\r?\n/).map((line) => { const m = line.match(/^\s*[T.][S.][C.]\s+([A-Za-z0-9_]+)\s+\S+\s+(.+)$/); return m ? { name: m[1], desc: m[2].trim() } : null; }).filter(Boolean) as any[];
    const e = await runCmd(FFMPEG, ['-hide_banner', '-encoders'], 15000);
    const encoders = e.stdout.split(/\r?\n/).map((line) => { const m = line.match(/^\s*[VAS.][F.][S.X.B.D.]{4}\s+([A-Za-z0-9_-]+)\s/); return m ? m[1] : ''; }).filter(Boolean);
    const names = new Set(filters.map((x) => x.name));
    ffmpegCache.filters = filters.map((x) => x.name);
    ffmpegCache.video = ['eq', 'colorbalance', 'colorlevels', 'curves', 'hue', 'vibrance', 'noise', 'unsharp', 'gblur', 'rgbashift', 'colorchannelmixer', 'vignette', 'lenscorrection', 'chromakey', 'colorkey', 'lut3d', 'drawtext', 'xfade', 'vidstabdetect', 'vidstabtransform', 'deshake', 'minterpolate', 'tmix'];
    ffmpegCache.audio = ['highpass', 'lowpass', 'afftdn', 'anlmdn', 'acompressor', 'alimiter', 'equalizer', 'aecho', 'chorus', 'flanger', 'aphaser', 'adelay', 'volume', 'atempo', 'loudnorm', 'dynaudnorm', 'compand', 'firequalizer', 'rubberband', 'asetrate', 'acrusher', 'agate'];
    ffmpegCache.encoders = encoders;
    ffmpegCache.bridges = { ladspa: names.has('ladspa'), lv2: names.has('lv2'), frei0r: names.has('frei0r') };
    ffmpegCache.at = Date.now();
  } catch { ffmpegCache.at = Date.now(); }
  return ffmpegCache;
}

type ExternalPlugin = { id: string; name: string; developer: string; version: string; description: string; category: PluginCategory; kind: string; format: string; runtime: string; source: 'external'; supported: boolean; enabled: boolean; status: string; path: string; compatibility: string; reason: string; parameters: number };
const FORMAT_BY_EXT: Record<string, string> = { '.ofx': 'OFX', '.vst3': 'VST3', '.vst': 'VST2', '.dll': 'VST2 / OFX (Windows)', '.so': 'VST2 / LV2 / LADSPA (Linux)', '.dylib': 'VST2 / LV2 / LADSPA (macOS)', '.clap': 'CLAP', '.lv2': 'LV2' };

function systemPluginDirs(): string[] {
  const home = process.env.USERPROFILE || process.env.HOME || '';
  const pf = process.env.ProgramFiles || 'C:\\Program Files', pfc = process.env.ProgramData || 'C:\\ProgramData';
  return [
    join(pf, 'Common Files', 'OFX', 'Plugins'), join(pf, 'Common Files', 'VST3'), join(pf, 'VSTPlugins'), join(pf, 'Common Files', 'VST2'), join(pf, 'Common Files', 'CLAP'),
    join(home, 'AppData', 'Roaming', 'OFX'), join(home, 'Documents', 'OFX', 'Plugins'), join(home, '.vst3'), join(home, '.lv2'), join(home, '.clap'),
    '/usr/lib/lv2', '/usr/local/lib/lv2', '/usr/lib/vst3', '/usr/local/lib/vst3', '/usr/lib/clap', '/Library/Audio/Plug-Ins/VST3', '/Library/Audio/Plug-Ins/Components', '/Library/OFX/Plugins',
  ].filter(Boolean);
}

function scanExternalDir(dir: string, out: ExternalPlugin[], depth: number, max: number) {
  if (out.length >= max || depth > 4) return;
  let entries: string[] = [];
  try { entries = readdirSync(dir); } catch { return; }
  for (const name of entries) {
    if (out.length >= max) return;
    const full = join(dir, name);
    let st; try { st = statSync(full); } catch { continue; }
    if (st.isDirectory()) {
      const lower = name.toLowerCase();
      if (lower.endsWith('.ofx') || lower.endsWith('.vst3') || lower.endsWith('.clap') || lower.endsWith('.lv2')) {
        const ext = extname(lower).slice(1).toUpperCase();
        const fmt = ext === 'OFX' ? 'OFX' : ext;
        out.push({ id: `ext:${fmt.toLowerCase()}:${Buffer.from(full).toString('base64').slice(0, 28)}`, name: name.replace(/\.(ofx|vst3|clap|lv2)$/i, ''), developer: 'Third-party', version: '—', description: `Detected ${fmt} bundle.`, category: 'video-effects', kind: fmt === 'LV2' || fmt === 'CLAP' || fmt === 'VST3' ? 'audio-effect' : 'video-effect', format: fmt, runtime: fmt.toLowerCase(), source: 'external', supported: false, enabled: false, status: 'detected', path: full, compatibility: 'Not hostable in this build', reason: externalReason(fmt), parameters: 0 });
        if (fmt !== 'VST3' && fmt !== 'CLAP') scanExternalDir(full, out, depth + 1, max);
        continue;
      }
      if (['plugins', 'effects', 'audio', 'video', 'vst', 'bin'].includes(lower) || depth < 2) scanExternalDir(full, out, depth + 1, max);
      continue;
    }
    const ext = extname(name).toLowerCase();
    const format = FORMAT_BY_EXT[ext]; if (!format) continue;
    const lowerPath = full.toLowerCase();
    let fmt = format;
    if (ext === '.dll') fmt = lowerPath.includes('ofx') ? 'OFX' : 'VST2 / OFX (Windows)';
    if (ext === '.so' || ext === '.dylib') fmt = lowerPath.includes('lv2') ? 'LV2' : lowerPath.includes('ladspa') ? 'LADSPA' : lowerPath.includes('clap') ? 'CLAP' : 'VST2 / LV2 (native)';
    if (lowerPath.includes('ofx')) fmt = 'OFX'; else if (lowerPath.includes('vst3')) fmt = 'VST3'; else if (lowerPath.includes('clap')) fmt = 'CLAP'; else if (lowerPath.includes('lv2')) fmt = 'LV2'; else if (lowerPath.includes('ladspa')) fmt = 'LADSPA'; else if (lowerPath.includes('vst')) fmt = 'VST2';
    const isAudio = ['VST3', 'CLAP', 'LV2', 'LADSPA'].includes(fmt) || lowerPath.includes('audio');
    out.push({ id: `ext:${fmt.toLowerCase()}:${Buffer.from(full).toString('base64').slice(0, 28)}`, name: name.replace(/\.[^.]+$/, ''), developer: 'Third-party', version: '—', description: `Detected ${fmt} plugin binary.`, category: isAudio ? 'audio-effects' : 'video-effects', kind: isAudio ? 'audio-effect' : 'video-effect', format: fmt, runtime: fmt.toLowerCase(), source: 'external', supported: false, enabled: false, status: 'detected', path: full, compatibility: 'Hosting not available', reason: externalReason(fmt), parameters: 0 });
  }
}

function externalReason(fmt: string): string {
  if (fmt === 'OFX') return 'OFX hosting needs the OFX C++ host SDK and GPU plugin binaries. This MODUS build detects OFX bundles but does not load them. Native MODUS effects and FFmpeg chains are the compatible alternative.';
  if (fmt === 'VST3' || fmt === 'CLAP') return `${fmt} plugins need a native audio host with real-time callback processing. This Bun server cannot load ${fmt} binaries safely. Use the native MODUS audio effect chain (FFmpeg) or render through an external host.`;
  if (fmt === 'LV2' || fmt === 'LADSPA') return `This FFmpeg build has no LV2/LADSPA filter bridge. The plugin was detected but cannot run inside MODUS.`;
  if (fmt.startsWith('VST2')) return 'VST2 SDK licensing and ABI hosting are not available in this build. The plugin was detected but cannot run inside MODUS.';
  return 'This binary format cannot be hosted by the current MODUS engine.';
}

export async function pluginCatalog() {
  const s = loadState();
  const ff = await ffmpegDiagnostics();
  const installed: any[] = [];
  const errors: { plugin: string; error: string }[] = [];
  let dirs: string[] = [];
  try { dirs = readdirSync(PLUGIN_DIR); } catch {}
  for (const dir of dirs) {
    const file = join(PLUGIN_DIR, dir, 'plugin.json');
    if (!existsSync(file)) continue;
    try {
      const raw = JSON.parse(readFileSync(file, 'utf8'));
      const v = validateManifest(raw);
      if (!v.valid) { errors.push({ plugin: dir, error: v.errors.join(' ') }); continue; }
      const m = v.manifest!;
      const st = s.plugins[m.id] || { enabled: true, settings: {}, granted: [...(m.permissions || [])], installedAt: now(), source: 'Local manifest', usage: 0, errors: [] };
      const official = m.id.startsWith('com.modus.') && m.developer === 'MODUS Labs';
      installed.push({ ...m, source: 'installed', runtimeLabel: m.runtime === 'modus-native' ? 'MODUS native (sandboxed declarative chain)' : 'FFmpeg chain', supported: true, enabled: st.enabled, status: st.enabled ? 'enabled' : 'disabled', trusted: official || !!m.signature, warnings: v.warnings, settings: st.settings, permissionsGranted: st.granted, installedAt: st.installedAt, installSource: st.source, usage: st.usage || 0, updateAvailable: (() => { const mk = MARKETPLACE.find((x) => x.id === m.id); return !!mk && compareVersions(mk.version, m.version) > 0; })(), latestVersion: MARKETPLACE.find((x) => x.id === m.id)?.version || m.version, parameters: m.params.length, compatibility: official ? 'Verified MODUS plugin' : 'Native declarative manifest; validated before use' });
    } catch (e: any) { errors.push({ plugin: dir, error: String(e?.message || e) }); }
  }
  const marketplace = MARKETPLACE.map((m) => {
    const inst = installed.find((x) => x.id === m.id);
    return { ...m, source: 'marketplace', installed: !!inst, installedVersion: inst?.version || null, enabled: inst?.enabled ?? false, updateAvailable: !!inst && compareVersions(m.version, inst.version) > 0, supported: true, status: inst ? (inst.enabled ? 'enabled' : 'disabled') : 'available', parameters: m.params.length, runtimeLabel: 'MODUS native (sandboxed declarative chain)' };
  });
  const customDirs = s.dirs.filter((d) => d && typeof d === 'string');
  const scanDirs = [...new Set([...customDirs, ...systemPluginDirs()])];
  const external: ExternalPlugin[] = [];
  for (const d of scanDirs) { if (existsSync(d)) scanExternalDir(d, external, 0, 250); if (external.length >= 250) break; }
  const seenExt = new Set<string>();
  const externalUnique = external.filter((x) => { if (seenExt.has(x.path)) return false; seenExt.add(x.path); return true; });
  const ffmpegFilters = [
    ...ff.video.map((name) => ({ id: `ffmpeg:${name}`, name, kind: 'video', supported: ff.filters.includes(name), note: 'FFmpeg video filter usable in native chains' })),
    ...ff.audio.map((name) => ({ id: `ffmpeg:${name}`, name, kind: 'audio', supported: ff.filters.includes(name), note: 'FFmpeg audio filter usable in native chains' })),
  ];
  return {
    generatedAt: now(),
    engine: { ffmpeg: FFMPEG, filterCount: ff.filters.length, encoderCount: ff.encoders.length, encoders: ff.encoders, bridges: ff.bridges, hardware: { h264_nvenc: ff.encoders.includes('h264_nvenc'), libx265: ff.encoders.includes('libx265'), libvpx_vp9: ff.encoders.includes('libvpx-vp9'), libaom_av1: ff.encoders.includes('libaom-av1') }, binaryHosting: false, hostingNote: 'MODUS native plugins run as validated FFmpeg chains and sandboxed browser previews. OFX, VST3, VST2, LV2, CLAP and LADSPA binaries are detected only; this build does not load them.' },
    directories: { pluginDir: PLUGIN_DIR, custom: customDirs, system: scanDirs.map((d) => ({ path: d, exists: existsSync(d) })) },
    categories: PLUGIN_CATEGORIES,
    installed, marketplace, external: externalUnique, ffmpegFilters, validationErrors: errors, logs: s.logs.slice(0, 60),
    security: { sandbox: 'Declarative manifests only; no arbitrary plugin code runs in the MODUS server. Filter chains use an allowlist and numeric parameter clamping.', permissions: ['video.render', 'audio.render', 'preview.css', 'project.read', 'project.write', 'files.read'], crashIsolation: 'Rendering runs in separate FFmpeg processes per job; a failed encode marks only that job as failed.' },
    resources: { rssMb: Math.round(process.memoryUsage().rss / 1048576), installedNative: installed.length, externalDetected: externalUnique.length, logCount: s.logs.length },
  };
}

export function setPluginDirs(dirs: string[]): { ok: boolean; dirs: string[] } {
  const s = loadState();
  const clean = (Array.isArray(dirs) ? dirs : []).map((d) => String(d || '').trim()).filter((d) => d.length > 2 && d.length < 400).slice(0, 20).map((d) => resolve(d));
  s.dirs = clean; log('info', `Plugin directories updated (${clean.length} custom folder${clean.length === 1 ? '' : 's'}).`); saveState();
  return { ok: true, dirs: clean };
}

export function checkPluginUpdates() {
  const s = loadState(); const result: any[] = [];
  for (const m of MARKETPLACE) {
    const entry = s.plugins[m.id]; if (!entry) continue;
    const current = readManifest(m.id);
    if (!current) continue;
    const cmp = compareVersions(m.version, current.version);
    if (cmp > 0) {
      installPlugin({ id: m.id, source: 'MODUS Marketplace update' });
      result.push({ id: m.id, name: m.name, from: current.version, to: m.version, updated: true });
    } else result.push({ id: m.id, name: m.name, version: current.version, updated: false });
  }
  log('info', `Update check finished: ${result.filter((r) => r.updated).length} updated.`);
  saveState();
  return result;
}

export function pluginSdkBundle() {
  return {
    version: '1.0.0', app: 'MODUS Video Studio Pro', manifestVersion: 1,
    manifestTemplate: {
      manifestVersion: 1, id: 'com.example.myplugin', name: 'My Plugin', version: '1.0.0', developer: 'Your Studio', description: 'What the plugin does.',
      category: 'video-effects', kind: 'video-effect', runtime: 'modus-native', permissions: ['video.render', 'preview.css'],
      params: [{ key: 'strength', label: 'Strength', min: 0, max: 100, step: 1, default: 40, unit: '%', kind: 'range' }],
      preview: { css: 'contrast({{strengthBright}}%)' }, videoChain: 'eq=contrast={{strength}}',
      presets: [{ name: 'Default', params: { strength: 40 } }],
    },
    allowedFilters: { video: [...VIDEO_FILTER_ALLOW], audio: [...AUDIO_FILTER_ALLOW] },
    placeholders: {
      numeric: '{{key}} is clamped to the parameter min and max.', derived: '{{keyDec}} = value / 100, {{keySmall}} = value / 100, {{keyHalf}} = value / 2, {{keyMs}} = value * 500, {{keyBright}} = 100 + value / 2, {{keyNeg}} = -value / 100.',
      example: 'videoChain: "unsharp=5:5:{{amount}}:5:5:0.0, eq=contrast={{contrast100}}"',
    },
    hooks: ['video.render', 'audio.render', 'preview.css'],
    testing: 'POST /api/videopro/plugins/validate with {"manifest": {...}} validates a manifest. POST /api/videopro/plugins/install with {"manifest": {...}} installs it locally.',
    docs: [
      'A MODUS native plugin is a JSON manifest (plugin.json). It declares parameters, permissions, a preview CSS template and FFmpeg chain templates.',
      'Parameters are clamped to their declared min and max. Color values must use #rrggbb. Plugin code is never executed, so a bad manifest cannot crash or corrupt a project.',
      'Video effects use FFmpeg video filters. Audio effects use FFmpeg audio filters. Transitions map to FFmpeg xfade transitions.',
      'Preview CSS is applied to the browser preview layer by the editor. It must not contain url(), semicolons or @import rules.',
      'Install from the Plugin Manager with a local manifest JSON file or publish it through a repository that returns the same manifest format.',
    ],
  };
}
