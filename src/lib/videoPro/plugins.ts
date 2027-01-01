// MODUS Video Studio Pro — client Plugin Manager API and manifest runtime helpers.
import { api } from '../api';
import type { EffectDef, ParamDef, TransitionDef } from './catalog';

export type PluginCatalog = {
  generatedAt: string;
  engine: { ffmpeg: string; filterCount: number; encoderCount: number; encoders: string[]; bridges: Record<string, boolean>; hardware: { h264_nvenc: boolean; libx265: boolean; libvpx_vp9: boolean; libaom_av1: boolean }; binaryHosting: boolean; hostingNote: string };
  directories: { pluginDir: string; custom: string[]; system: { path: string; exists: boolean }[] };
  categories: { id: string; label: string }[];
  installed: any[]; marketplace: any[]; external: any[]; ffmpegFilters: { id: string; name: string; kind: string; supported: boolean; note: string }[];
  validationErrors: { plugin: string; error: string }[]; logs: { at: string; level: string; plugin?: string; text: string }[];
  security: { sandbox: string; permissions: string[]; crashIsolation: string };
  resources: { rssMb: number; installedNative: number; externalDetected: number; logCount: number };
};

export async function fetchPluginCatalog(): Promise<PluginCatalog> {
  return await api<PluginCatalog>('/api/videopro/plugins');
}
export async function pluginAction<T = any>(action: 'scan' | 'validate' | 'install' | 'uninstall' | 'toggle' | 'settings' | 'dirs' | 'update', body: Record<string, any> = {}): Promise<T> {
  return await api<T>(`/api/videopro/plugins/${action}`, { body });
}
export async function fetchPluginSdk(): Promise<any> { return await api('/api/videopro/sdk'); }

const num = (v: any) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
export function compilePluginTemplate(template: string, paramsDef: ParamDef[], values: Record<string, any>): string {
  return String(template || '').replace(/\{\{\s*([A-Za-z0-9_]+)\s*\}\}/g, (_m, key: string) => {
    const dm = key.match(/^([A-Za-z0-9_]+?)(Dec|Small|Half|Ms|100|Neg|Bright)$/);
    const base = dm ? paramsDef.find((d) => d.key === dm[1]) : undefined;
    const def = base || paramsDef.find((d) => d.key === key);
    if (!def) return '0';
    const raw = values[def.key] ?? def.default;
    if (!base && def.kind === 'color') return /^#[0-9a-fA-F]{6}$/.test(String(raw)) ? String(raw) : '#000000';
    if (!base && def.kind === 'check') return raw ? '1' : '0';
    if (!base && def.kind === 'select') return String(raw).replace(/[^A-Za-z0-9_.-]/g, '');
    let v = num(raw); const min = def.min ?? -1e9, max = def.max ?? 1e9; v = Math.max(min, Math.min(max, v));
    if (!base) return String(Number(v.toFixed(4)));
    switch (dm![2]) {
      case 'Dec': case 'Small': return (v / 100).toFixed(3);
      case 'Half': return (v / 2).toFixed(3);
      case 'Ms': return String(Math.round(v * 500));
      case '100': return String(Math.round(v));
      case 'Neg': return (-v / 100).toFixed(3);
      case 'Bright': return String(Math.round(Math.max(50, Math.min(200, 100 + v / 2))));
      default: return '0';
    }
  });
}
function toParamDefs(params: any[]): ParamDef[] {
  return (params || []).map((p) => ({ key: p.key, label: p.label, min: p.min, max: p.max, step: p.step ?? 1, default: p.default ?? p.def ?? 0, unit: p.unit, kind: p.kind || 'range', options: p.options }));
}
/** Convert installed native MODUS plugins into editor effects. */
export function pluginEffectDefs(catalog: PluginCatalog | null): EffectDef[] {
  if (!catalog) return [];
  const out: EffectDef[] = [];
  for (const m of catalog.installed || []) {
    if (!m.enabled || !m.supported) continue;
    if (!['video-effect', 'generator', 'audio-effect'].includes(m.kind)) continue;
    const isAudio = m.kind === 'audio-effect' || m.category === 'audio-effects';
    const pdefs = toParamDefs(m.params);
    const cssT = m.preview?.css || '';
    out.push({
      id: `plugin:${m.id}`, pluginId: m.id, plugin: true, label: m.name, audio: isAudio,
      category: isAudio ? 'Audio effects' : (m.category === 'color-grading' ? 'Color grading' : m.category === 'visual-effects' ? 'Glow' : m.category === 'generators' ? 'Compositing' : 'Stylization'),
      description: `${m.description} — ${m.developer} v${m.version} (MODUS native plugin)`,
      params: pdefs,
      css: cssT && !isAudio ? (p) => compilePluginTemplate(cssT, pdefs, p) : undefined,
      ffmpeg: m.videoChain && !isAudio ? (p) => compilePluginTemplate(m.videoChain!, pdefs, p) : undefined,
      audioFfmpeg: (m.audioChain || (!isAudio ? m.videoChain : '')) && (isAudio || m.runtime === 'modus-native') ? (p) => compilePluginTemplate(m.audioChain || '', pdefs, p) : undefined,
      overlayStyle: m.preview?.blend && !isAudio ? () => ({ mixBlendMode: m.preview.blend }) : undefined,
      note: m.preview?.note,
    });
  }
  return out;
}
export function pluginTransitionDefs(catalog: PluginCatalog | null): TransitionDef[] {
  if (!catalog) return [];
  return (catalog.installed || []).filter((m) => m.enabled && m.supported && m.kind === 'transition' && m.transition).map((m) => ({
    id: `plugin:${m.id}`, plugin: true, pluginId: m.id, label: m.name, xfade: m.transition, duration: Math.max(0.1, Math.min(3, Number(m.params?.find((p: any) => p.key === 'duration')?.default) || 0.6)), description: `${m.description} — ${m.developer} v${m.version}`,
  }));
}

export function defaultPluginParams(m: any): Record<string, any> { return Object.fromEntries((m.params || []).map((p: any) => [p.key, p.default ?? p.def ?? 0])); }
export function pluginById(catalog: PluginCatalog | null, pluginId: string) { return (catalog?.installed || []).find((m) => m.id === pluginId); }
