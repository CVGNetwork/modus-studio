// MODUS Music Studio Pro — Mastering & Export panel.
// Every measurement is calculated from the rendered audio buffer. Nothing here
// claims certified loudness compliance; the UI states the measurement method.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { MusicProApi } from './shared';
import type { MPEffectInstance, MPMasterState } from '../../lib/musicPro/types';
import { mpUid } from '../../lib/musicPro/types';
import { BUILTIN_PLUGINS, type MusicPluginManifest, type MusicParamDef } from '../../lib/musicPro/effects';
import {
  analyzeAudio, computeSpectrum, computeWaveformPeaks, fmtDb, fmtLufs, type AudioAnalysis,
} from '../../lib/musicPro/analysis';
import { encodeWav } from '../../lib/music';
import { uploadAsset } from '../../lib/api';
import '../../styles/musicpro-mastering.css';

const EQ_ID = 'com.modus.music.eq3';
const COMP_ID = 'com.modus.music.compressor';
const LIMITER_ID = 'com.modus.music.limiter';
const HISTORY_KEY = 'modus.music.pro.mastering.history.v1';

type LoudnessTarget = { id: string; name: string; lufs: number; note: string };
const TARGETS: LoudnessTarget[] = [
  { id: 'streaming', name: 'Streaming', lufs: -14, note: 'Common streaming platform target' },
  { id: 'club', name: 'Club', lufs: -9, note: 'Loud, dense club master' },
  { id: 'youtube', name: 'YouTube', lufs: -14, note: 'Video platform target' },
  { id: 'broadcast', name: 'Broadcast', lufs: -23, note: 'EBU R128 style broadcast target' },
  { id: 'podcast', name: 'Podcast', lufs: -16, note: 'Spoken-word friendly target' },
];

type HistoryEntry = {
  id: string;
  name: string;
  at: string;
  lufs: number;
  truePeakDb: number;
  kind: 'download' | 'library';
  assetId?: string;
};

type RenderedMix = {
  buffer: AudioBuffer;
  analysis: AudioAnalysis;
  peaks: { min: Float32Array; max: Float32Array };
  spectrum: { freqs: number[]; db: number[] };
  at: string;
  projectName: string;
};

type StemResult = { trackId: string; trackName: string; buffer: AudioBuffer; analysis: AudioAnalysis };

function readHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x) => x && typeof x === 'object').slice(0, 20);
  } catch { return []; }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function fmtTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = sec - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

function safeFileName(name: string): string {
  return (name || 'project').replace(/[\\/:*?"<>|]+/g, '_').replace(/\s+/g, ' ').trim().slice(0, 70) || 'project';
}

function paramsToDefaults(plugin: MusicPluginManifest): Record<string, any> {
  const out: Record<string, any> = {};
  for (const p of plugin.params || []) out[p.key] = p.default;
  return out;
}

function makeInstance(plugin: MusicPluginManifest, overrides: Record<string, any> = {}): MPEffectInstance {
  return {
    id: mpUid('fx'),
    pluginId: plugin.id,
    name: plugin.name,
    enabled: true,
    params: { ...paramsToDefaults(plugin), ...overrides },
  };
}

function blobForBuffer(buffer: AudioBuffer): Blob {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c));
  return encodeWav(channels, buffer.sampleRate);
}

function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function stepDecimals(step: number | undefined): number {
  if (!step || step >= 1) return 0;
  if (step >= 0.1) return 1;
  return 2;
}

// ---------- Canvas charts ----------

function WaveformCanvas({ peaks }: { peaks: { min: Float32Array; max: Float32Array } | null }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0b0d12';
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, H / 2 + 0.5);
    ctx.lineTo(W, H / 2 + 0.5);
    ctx.stroke();
    if (!peaks || !peaks.min.length) return;
    const n = peaks.min.length;
    const mid = H / 2;
    ctx.fillStyle = '#ff3b49';
    for (let i = 0; i < n; i++) {
      const x = (i / n) * W;
      const w = Math.max(1, W / n + 0.4);
      const yMax = mid - clamp(peaks.max[i], -1, 1) * (mid - 4);
      const yMin = mid - clamp(peaks.min[i], -1, 1) * (mid - 4);
      ctx.fillRect(x, Math.min(yMax, yMin), w, Math.max(1.2, Math.abs(yMin - yMax)));
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.moveTo(0, mid + 0.5);
    ctx.lineTo(W, mid + 0.5);
    ctx.stroke();
  }, [peaks]);
  return <canvas ref={ref} width={900} height={120} className="mst-canvas mst-wave" aria-label="Rendered mix waveform" />;
}

function SpectrumCanvas({ spectrum }: { spectrum: { freqs: number[]; db: number[] } | null }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width, H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#0b0d12';
    ctx.fillRect(0, 0, W, H);
    const fMin = 20, fMax = 20000;
    const xFor = (f: number) => (Math.log10(Math.max(fMin, Math.min(fMax, f))) - Math.log10(fMin)) / (Math.log10(fMax) - Math.log10(fMin)) * W;
    // Grid + axis labels.
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.fillStyle = 'rgba(200,205,220,0.55)';
    ctx.font = '10px system-ui, sans-serif';
    ctx.lineWidth = 1;
    for (const f of [100, 1000, 10000]) {
      const x = xFor(f);
      ctx.beginPath(); ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H - 14); ctx.stroke();
      ctx.fillText(f >= 1000 ? `${f / 1000}k` : `${f}`, x + 4, H - 3);
    }
    for (const db of [-20, -40, -60, -80]) {
      const y = (db / -100) * (H - 18) + 2;
      ctx.beginPath(); ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); ctx.stroke();
    }
    if (!spectrum || !spectrum.freqs.length) return;
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, 'rgba(255,59,73,0.45)');
    grad.addColorStop(1, 'rgba(255,59,73,0.02)');
    ctx.beginPath();
    let first = true;
    for (let i = 0; i < spectrum.freqs.length; i++) {
      const f = spectrum.freqs[i];
      if (f < fMin || f > fMax) continue;
      const x = xFor(f);
      const db = clamp(spectrum.db[i], -100, 0);
      const y = (db / -100) * (H - 18) + 2;
      if (first) { ctx.moveTo(x, y); first = false; } else ctx.lineTo(x, y);
    }
    if (first) return;
    ctx.strokeStyle = '#ff5964';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.lineTo(W, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();
  }, [spectrum]);
  return <canvas ref={ref} width={900} height={140} className="mst-canvas mst-spectrum" aria-label="Central-window spectrum of the rendered mix" />;
}

// ---------- Param control ----------

function ParamControl({ def, value, onChange }: { def: MusicParamDef; value: any; onChange: (key: string, value: any) => void }) {
  const v = value ?? def.default;
  if (def.kind === 'select' && def.options?.length) {
    return (
      <label className="mst-param">
        <span className="mst-param-label">{def.label}</span>
        <select value={String(v)} onChange={(e) => onChange(def.key, e.target.value)}>
          {def.options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </label>
    );
  }
  if (def.kind === 'toggle') {
    return (
      <label className="mst-param mst-param-toggle">
        <input type="checkbox" checked={Boolean(v)} onChange={(e) => onChange(def.key, e.target.checked)} />
        <span className="mst-param-label">{def.label}</span>
      </label>
    );
  }
  if (typeof def.default === 'number') {
    const min = def.min ?? 0, max = def.max ?? 1, step = def.step ?? 0.01;
    const num = Number.isFinite(Number(v)) ? Number(v) : Number(def.default);
    return (
      <label className="mst-param">
        <span className="mst-param-label">{def.label}</span>
        <input type="range" min={min} max={max} step={step} value={num} onChange={(e) => onChange(def.key, Number(e.target.value))} />
        <span className="mst-param-val">{num.toFixed(stepDecimals(step))}{def.unit || ''}</span>
      </label>
    );
  }
  return (
    <label className="mst-param">
      <span className="mst-param-label">{def.label}</span>
      <input type="text" value={String(v)} onChange={(e) => onChange(def.key, e.target.value)} />
    </label>
  );
}

// ---------- Main panel ----------

export default function MasteringPanel({ api }: { api: MusicProApi }) {
  const [rendered, setRendered] = useState<RenderedMix | null>(null);
  const [rendering, setRendering] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [stale, setStale] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [targetId, setTargetId] = useState('streaming');
  const [addPluginId, setAddPluginId] = useState(EQ_ID);
  const [exporting, setExporting] = useState(false);
  const [savingLib, setSavingLib] = useState(false);
  const [uploadPct, setUploadPct] = useState(0);
  const [stems, setStems] = useState<StemResult[]>([]);
  const [stemsBusy, setStemsBusy] = useState(false);
  const [stemsNote, setStemsNote] = useState('');
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const previewTimer = useRef<number | null>(null);

  const project = api.project;
  const master = project.master;

  const allPlugins = useMemo(() => {
    const map = new Map<string, MusicPluginManifest>();
    for (const p of BUILTIN_PLUGINS) map.set(p.id, p);
    for (const p of api.plugins || []) map.set(p.id, p);
    for (const p of api.installedPlugins || []) map.set(p.id, p);
    return [...map.values()];
  }, [api.plugins, api.installedPlugins]);

  const fxPlugins = useMemo(() => allPlugins.filter((p) => p.kind !== 'midi' && p.kind !== 'instrument'), [allPlugins]);
  const pluginOf = useCallback((pluginId: string) => allPlugins.find((p) => p.id === pluginId) || BUILTIN_PLUGINS.find((p) => p.id === pluginId) || null, [allPlugins]);

  useEffect(() => { setHistory(readHistory()); }, []);

  // Leaving the panel stops any preview started here.
  useEffect(() => () => {
    if (previewTimer.current !== null) window.clearTimeout(previewTimer.current);
    try { api.engine.stopPreview(); } catch { /* ignore */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Any project change after a render makes the old measurements out of date.
  useEffect(() => {
    if (rendered) setStale(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api.project]);

  // Keep the add-effect select valid when installed plugins change.
  useEffect(() => {
    if (!fxPlugins.some((p) => p.id === addPluginId) && fxPlugins.length) setAddPluginId(fxPlugins[0].id);
  }, [fxPlugins, addPluginId]);

  const stopPreview = useCallback(() => {
    if (previewTimer.current !== null) { window.clearTimeout(previewTimer.current); previewTimer.current = null; }
    try { api.engine.stopPreview(); } catch { /* ignore */ }
    setPreviewing(false);
  }, [api.engine]);

  const togglePreview = useCallback(() => {
    if (!rendered) return;
    if (previewing) { stopPreview(); return; }
    try {
      api.engine.previewBuffer(rendered.buffer);
      setPreviewing(true);
      previewTimer.current = window.setTimeout(() => { setPreviewing(false); previewTimer.current = null; }, rendered.buffer.duration * 1000 + 250);
    } catch (e: any) {
      setError(e?.message || 'Could not start audio preview.');
    }
  }, [api.engine, previewing, rendered, stopPreview]);

  const addHistory = useCallback((entry: HistoryEntry) => {
    setHistory((prev) => {
      const next = [entry, ...prev].slice(0, 20);
      try { localStorage.setItem(HISTORY_KEY, JSON.stringify(next)); } catch { /* storage can be full or blocked */ }
      return next;
    });
  }, []);

  // ---------- Render ----------

  const renderMix = useCallback(async () => {
    if (rendering) return;
    stopPreview();
    setRendering(true);
    setError('');
    setNotice('');
    try {
      if (!api.project.tracks.some((t) => t.kind !== 'bus')) {
        throw new Error('The project has no tracks to render. Add a track or load a template first.');
      }
      const buffer = await api.engine.renderMixdown(api.project, { sampleRate: 44100 });
      const analysis = analyzeAudio(buffer);
      const peaks = computeWaveformPeaks(buffer, 900);
      const spectrum = computeSpectrum(buffer, 2048);
      setRendered({
        buffer, analysis, peaks, spectrum,
        at: new Date().toISOString(),
        projectName: api.project.name || 'Untitled project',
      });
      setStale(false);
      setNotice('Mix rendered at 44.1 kHz stereo. All measurements below come from this rendered audio.');
    } catch (e: any) {
      setError(e?.message || 'The mix could not be rendered.');
    } finally {
      setRendering(false);
    }
  }, [api.engine, api.project, rendering, stopPreview]);

  // ---------- Master state helpers ----------

  const updateMaster = useCallback((patch: Partial<MPMasterState>, label = 'Master settings') => {
    api.updateProject((p) => ({ ...p, master: { ...p.master, ...patch } }), label);
  }, [api]);

  const updateEffect = useCallback((effectId: string, updater: (fx: MPEffectInstance) => MPEffectInstance, label = 'Master effect') => {
    api.updateProject((p) => ({
      ...p,
      master: { ...p.master, effects: p.master.effects.map((fx) => fx.id === effectId ? updater(fx) : fx) },
    }), label);
  }, [api]);

  const removeEffect = useCallback((effectId: string) => {
    const fx = master.effects.find((x) => x.id === effectId);
    api.updateProject((p) => ({
      ...p,
      master: { ...p.master, effects: p.master.effects.filter((x) => x.id !== effectId) },
    }), 'Remove master effect');
    if (fx) api.toast(`Removed ${fx.name} from the master chain.`, 'info');
  }, [api, master.effects]);

  const addEffect = useCallback(() => {
    const plugin = pluginOf(addPluginId);
    if (!plugin) { setError('Select an effect to add.'); return; }
    updateMaster({ effects: [...master.effects, makeInstance(plugin)] }, `Add ${plugin.name}`);
    api.toast(`Added ${plugin.name} to the master chain.`, 'success');
  }, [addPluginId, api, master.effects, pluginOf, updateMaster]);

  /** Return a master effects array with a real limiter added (or updated) at the chosen ceiling. */
  const withLimiter = useCallback((effects: MPEffectInstance[], ceiling = -1): MPEffectInstance[] => {
    const limiter = pluginOf(LIMITER_ID);
    const existing = effects.find((fx) => fx.pluginId === LIMITER_ID);
    if (limiter) {
      if (existing) {
        return effects.map((fx) => fx.id === existing.id
          ? { ...fx, enabled: true, params: { ...paramsToDefaults(limiter), ...fx.params, thresholdDb: Math.min(Number(fx.params.thresholdDb ?? ceiling), ceiling) } }
          : fx);
      }
      return [...effects, makeInstance(limiter, { thresholdDb: ceiling, releaseMs: 80, makeupDb: 0 })];
    }
    // Fallback if the built-in limiter is missing from a custom plugin list: use the bus compressor as a peak catcher.
    const comp = pluginOf(COMP_ID);
    if (!comp) return effects;
    const existingComp = effects.find((fx) => fx.pluginId === COMP_ID);
    if (existingComp) {
      return effects.map((fx) => fx.id === existingComp.id
        ? { ...fx, enabled: true, params: { ...paramsToDefaults(comp), ...fx.params, thresholdDb: Math.min(Number(fx.params.thresholdDb ?? -10), -10), ratio: Math.max(Number(fx.params.ratio ?? 4), 12), attackMs: 1, releaseMs: 80 } }
        : fx);
    }
    return [...effects, makeInstance(comp, { thresholdDb: -10, ratio: 12, attackMs: 1, releaseMs: 80, kneeDb: 2, makeupDb: 0, mix: 1 })];
  }, [pluginOf]);

  const quickChain = useCallback((kind: 'clean' | 'glue' | 'clear') => {
    if (kind === 'clear') {
      updateMaster({ effects: [] }, 'Clear master chain');
      setNotice('Master inserts cleared. Render again to measure the change.');
      api.toast('Master inserts cleared.', 'info');
      return;
    }
    const eq = pluginOf(EQ_ID);
    const comp = pluginOf(COMP_ID);
    const limiter = pluginOf(LIMITER_ID);
    if (!eq || !limiter) {
      setError('A required built-in master plugin is not available in this session.');
      return;
    }
    let effects: MPEffectInstance[];
    if (kind === 'clean') {
      effects = [
        makeInstance(eq, { lowDb: 0.5, midDb: 0, midHz: 1000, midQ: 0.9, highDb: 1.2 }),
        makeInstance(limiter, { thresholdDb: -1, releaseMs: 80, makeupDb: 0 }),
      ];
      updateMaster({ effects }, 'Master chain: Clean Master');
      setNotice('Clean Master chain applied (EQ + limiter). Render again to measure.');
    } else {
      if (!comp) {
        setError('The built-in bus compressor is not available in this session.');
        return;
      }
      effects = [
        makeInstance(eq, { lowDb: 1.5, midDb: -0.8, midHz: 420, midQ: 0.8, highDb: 1.8 }),
        makeInstance(comp, { thresholdDb: -14, ratio: 2.5, attackMs: 20, releaseMs: 160, kneeDb: 10, makeupDb: 1.5, mix: 1 }),
        makeInstance(limiter, { thresholdDb: -1, releaseMs: 60, makeupDb: 1.5 }),
      ];
      updateMaster({ effects }, 'Master chain: Glue & Loud');
      setNotice('Glue & Loud chain applied (EQ + compressor + limiter). Render again to measure.');
    }
    setError('');
    api.toast('Master chain replaced. Render the mix again to measure it.', 'success');
  }, [api, pluginOf, updateMaster]);

  // ---------- Loudness targets ----------

  const target = TARGETS.find((t) => t.id === targetId) || TARGETS[0];
  const gainInfo = useMemo(() => {
    if (!rendered) return null;
    const a = rendered.analysis;
    if (!Number.isFinite(a.lufs) || a.lufs <= -100) return { silent: true as const };
    const diff = target.lufs - a.lufs;
    return {
      silent: false as const,
      diff,
      predictedTruePeak: a.truePeakDb + diff,
    };
  }, [rendered, target]);

  const applyGain = useCallback(() => {
    if (!rendered || !gainInfo || gainInfo.silent) return;
    let applied = 0;
    let oldVol = 0, newVol = 0;
    api.updateProject((p) => {
      oldVol = p.master.volumeDb;
      newVol = round1(clamp(oldVol + gainInfo.diff, -24, 12));
      applied = round1(newVol - oldVol);
      return { ...p, master: { ...p.master, volumeDb: newVol } };
    }, 'Mastering gain trim');
    if (Math.abs(applied - gainInfo.diff) > 0.05) {
      setNotice(`Gain trim was limited to ${applied >= 0 ? '+' : ''}${applied.toFixed(1)} dB (master fader range −24 to +12 dB). Render again to measure.`);
    } else {
      setNotice(`Master fader set to ${newVol >= 0 ? '+' : ''}${newVol.toFixed(1)} dB (${applied >= 0 ? '+' : ''}${applied.toFixed(1)} dB trim). Render again to measure.`);
    }
    setError('');
    api.toast('Gain trim applied to the master fader. Render again to measure.', 'success');
  }, [api, gainInfo, rendered]);

  const applyLimiter = useCallback(() => {
    if (!rendered) return;
    const hasLimiter = pluginOf(LIMITER_ID) || pluginOf(COMP_ID);
    if (!hasLimiter) { setError('No limiter or compressor plugin is available.'); return; }
    api.updateProject((p) => ({
      ...p,
      master: { ...p.master, effects: withLimiter(p.master.effects, -1) },
    }), 'Add master limiter');
    setNotice('Master limiter set to a −1 dB ceiling. Render again to measure true peak and loudness.');
    setError('');
    api.toast('Master limiter added or updated (−1 dB ceiling). Render again to measure.', 'success');
  }, [api, pluginOf, rendered, withLimiter]);

  const applyBoth = useCallback(() => {
    if (!rendered || !gainInfo || gainInfo.silent) return;
    let applied = 0;
    let newVol = 0;
    api.updateProject((p) => {
      const oldVol = p.master.volumeDb;
      newVol = round1(clamp(oldVol + gainInfo.diff, -24, 12));
      applied = round1(newVol - oldVol);
      return {
        ...p,
        master: { ...p.master, volumeDb: newVol, effects: withLimiter(p.master.effects, -1) },
      };
    }, 'Mastering: gain + limiter');
    setNotice(`Gain trim ${applied >= 0 ? '+' : ''}${applied.toFixed(1)} dB applied (master at ${newVol >= 0 ? '+' : ''}${newVol.toFixed(1)} dB) and limiter set to −1 dB. Render again to measure.`);
    setError('');
    api.toast('Gain trim and limiter applied. Render again to measure.', 'success');
  }, [api, gainInfo, rendered, withLimiter]);

  // ---------- Export ----------

  const exportWav = useCallback(async () => {
    if (!rendered || exporting) return;
    setExporting(true);
    setError('');
    try {
      const blob = blobForBuffer(rendered.buffer);
      const fileName = `${safeFileName(rendered.projectName)}-master.wav`;
      triggerDownload(blob, fileName);
      addHistory({
        id: mpUid('mst'), name: fileName, at: new Date().toISOString(),
        lufs: rendered.analysis.lufs, truePeakDb: rendered.analysis.truePeakDb, kind: 'download',
      });
      setNotice(`WAV download started: ${fileName}.`);
      api.toast('Master WAV export started.', 'success');
    } catch (e: any) {
      setError(e?.message || 'WAV export failed.');
    } finally {
      setExporting(false);
    }
  }, [addHistory, api, exporting, rendered]);

  const saveMasterToLibrary = useCallback(async () => {
    if (!rendered || savingLib) return;
    setSavingLib(true);
    setUploadPct(0);
    setError('');
    try {
      const blob = blobForBuffer(rendered.buffer);
      const fileName = `${safeFileName(rendered.projectName)}-master.wav`;
      const { asset } = await uploadAsset(blob, {
        name: fileName,
        kind: 'audio',
        source: 'music-pro-mastering',
        tags: ['master', 'mastering'],
        meta: {
          lufs: Number(rendered.analysis.lufs.toFixed(2)),
          truePeakDb: Number(rendered.analysis.truePeakDb.toFixed(2)),
          sampleRate: rendered.analysis.sampleRate,
          source: 'MODUS Music Studio Pro — Mastering & Export',
        },
        onProgress: (p) => setUploadPct(p),
      });
      addHistory({
        id: mpUid('mst'), name: fileName, at: new Date().toISOString(),
        lufs: rendered.analysis.lufs, truePeakDb: rendered.analysis.truePeakDb, kind: 'library',
        assetId: asset?.id ? String(asset.id) : undefined,
      });
      try { await api.reloadLibrary(); } catch { /* library refresh is best effort */ }
      setNotice(`Master saved to the sound library as “${fileName}”.`);
      api.toast('Master saved to the sound library.', 'success');
    } catch (e: any) {
      setError(e?.message || 'Could not save the master to the sound library.');
    } finally {
      setSavingLib(false);
      setUploadPct(0);
    }
  }, [addHistory, api, rendered, savingLib]);

  // ---------- Stems ----------

  const renderStems = useCallback(async () => {
    if (stemsBusy) return;
    setStemsBusy(true);
    setStemsNote('');
    setError('');
    try {
      const hasArrangement = api.project.clips.some((c) => (c.sessionSlot === null || c.sessionSlot === undefined) && api.project.tracks.some((t) => t.id === c.trackId && t.kind !== 'bus'));
      if (!hasArrangement) {
        setStems([]);
        setStemsNote('No arrangement clips were found. Add clips to tracks before rendering stems.');
        return;
      }
      // Stems keep each track's inserts, level and pan. Master inserts, master gain and return buses are excluded.
      const stemProject = {
        ...api.project,
        master: { ...api.project.master, volumeDb: 0, returnReverb: 0, returnDelay: 0, effects: [] },
      };
      const results = await api.engine.renderStems(stemProject, { sampleRate: 44100 });
      const analyzed: StemResult[] = results.map((r) => ({
        trackId: r.track.id,
        trackName: r.track.name,
        buffer: r.buffer,
        analysis: analyzeAudio(r.buffer),
      }));
      setStems(analyzed);
      if (!analyzed.length) setStemsNote('No track had arrangement clips to render.');
      else setStemsNote(`Rendered ${analyzed.length} stem${analyzed.length === 1 ? '' : 's'} at 44.1 kHz. Stems include track inserts, volume and pan; master inserts, master gain and return buses are excluded.`);
    } catch (e: any) {
      setStemsNote(e?.message || 'Stems could not be rendered.');
    } finally {
      setStemsBusy(false);
    }
  }, [api.engine, api.project, stemsBusy]);

  const downloadStem = useCallback((stem: StemResult) => {
    try {
      const blob = blobForBuffer(stem.buffer);
      const fileName = `${safeFileName(rendered?.projectName || api.project.name)}-${safeFileName(stem.trackName)}-stem.wav`;
      triggerDownload(blob, fileName);
      setNotice(`Stem download started: ${fileName}.`);
    } catch (e: any) {
      setError(e?.message || 'Stem download failed.');
    }
  }, [api.project.name, rendered]);

  const clearHistory = useCallback(() => {
    setHistory([]);
    try { localStorage.removeItem(HISTORY_KEY); } catch { /* ignore */ }
  }, []);

  // ---------- Render helpers for effect rows ----------

  const renderEffectRow = (fx: MPEffectInstance) => {
    const plugin = pluginOf(fx.pluginId);
    const params = plugin?.params || [];
    return (
      <div key={fx.id} className={`mst-fx ${fx.enabled ? '' : 'is-off'}`}>
        <div className="mst-fx-head">
          <label className="mst-check" title="Enable or bypass this effect">
            <input
              type="checkbox"
              checked={fx.enabled}
              onChange={(e) => updateEffect(fx.id, (old) => ({ ...old, enabled: e.target.checked }), 'Toggle master effect')}
            />
            <span className="mst-fx-name">{plugin?.name || fx.name || fx.pluginId}</span>
          </label>
          <span className="mst-fx-tag">{plugin ? plugin.category : 'effect'}</span>
          <button type="button" className="mst-btn mst-btn-small mst-btn-ghost" onClick={() => removeEffect(fx.id)} title="Remove this effect from the master chain">Remove</button>
        </div>
        {!plugin && <div className="mst-hint">This effect is not in the current plugin catalog. It will be skipped during playback and render.</div>}
        {plugin && plugin.presets && plugin.presets.length > 0 && (
          <label className="mst-param">
            <span className="mst-param-label">Preset</span>
            <select
              value=""
              onChange={(e) => {
                const preset = plugin.presets?.find((pr) => pr.name === e.target.value);
                if (preset) {
                  updateEffect(fx.id, (old) => ({ ...old, params: { ...paramsToDefaults(plugin), ...preset.params } }), `Master effect preset: ${preset.name}`);
                }
              }}
            >
              <option value="">Load preset…</option>
              {plugin.presets.map((pr) => <option key={pr.name} value={pr.name}>{pr.name}</option>)}
            </select>
          </label>
        )}
        {params.length > 0 && (
          <div className="mst-param-grid">
            {params.map((def) => (
              <ParamControl
                key={def.key}
                def={def}
                value={fx.params?.[def.key]}
                onChange={(key, val) => updateEffect(fx.id, (old) => ({ ...old, params: { ...old.params, [key]: val } }), 'Adjust master effect')}
              />
            ))}
          </div>
        )}
      </div>
    );
  };

  const a = rendered?.analysis || null;

  return (
    <div className="mst-panel">
      <div className="mst-head">
        <div>
          <div className="mst-kicker">Mastering &amp; Export</div>
          <h2 className="mst-title">{project.name || 'Untitled project'}</h2>
          <p className="mst-sub">Render the real mix, measure it, shape the master chain, then export WAV files.</p>
        </div>
        <div className="mst-head-actions">
          <button type="button" className="mst-btn mst-btn-primary" onClick={renderMix} disabled={rendering}>
            {rendering ? 'Rendering…' : rendered ? 'Render mix again' : 'Render mix'}
          </button>
          {rendered && (
            <button type="button" className="mst-btn" onClick={togglePreview}>
              {previewing ? 'Stop preview' : 'Preview master'}
            </button>
          )}
        </div>
      </div>

      {error && <div className="mst-banner mst-banner-error" role="alert">{error}</div>}
      {notice && !error && <div className="mst-banner mst-banner-ok">{notice}</div>}
      {rendered && stale && (
        <div className="mst-banner mst-banner-warn">
          The project changed after this render. The measurements below are from the older render. Click “Render mix again” to measure the current project.
        </div>
      )}

      {!rendered && (
        <div className="mst-empty">
          <div className="mst-empty-title">No mix has been rendered yet</div>
          <p className="mst-empty-text">
            Mastering works on real rendered audio. Click “Render mix” to render the arrangement at 44.1 kHz stereo through the engine.
            Then this panel measures loudness, true peak, stereo image, waveform and spectrum from that audio buffer.
          </p>
          <button type="button" className="mst-btn mst-btn-primary" onClick={renderMix} disabled={rendering}>
            {rendering ? 'Rendering…' : 'Render mix'}
          </button>
        </div>
      )}

      {rendered && a && (
        <>
          <section className="mst-card">
            <div className="mst-card-head">
              <h3>Measured mix</h3>
              <span className="mst-muted">
                Rendered {new Date(rendered.at).toLocaleTimeString()} · {rendered.projectName} · {fmtTime(a.duration)} · {a.sampleRate} Hz · {a.channels === 1 ? 'mono' : `${a.channels} channels`}
              </span>
            </div>
            <div className="mst-metrics">
              <div className="mst-metric mst-metric-main">
                <span className="mst-metric-label">Integrated loudness</span>
                <span className="mst-metric-value">{fmtLufs(a.lufs)}</span>
                <span className="mst-metric-note">BS.1770-style K-weighted, gated</span>
              </div>
              <div className="mst-metric">
                <span className="mst-metric-label">True peak (est.)</span>
                <span className="mst-metric-value">{fmtDb(a.truePeakDb, 2)}</span>
                <span className="mst-metric-note">4× interpolation dBTP</span>
              </div>
              <div className="mst-metric">
                <span className="mst-metric-label">Sample peak</span>
                <span className="mst-metric-value">{fmtDb(a.peakDb, 2)}</span>
                <span className="mst-metric-note">Highest sample value</span>
              </div>
              <div className="mst-metric">
                <span className="mst-metric-label">RMS</span>
                <span className="mst-metric-value">{fmtDb(a.rmsDb, 2)}</span>
                <span className="mst-metric-note">Full-buffer RMS</span>
              </div>
              <div className="mst-metric">
                <span className="mst-metric-label">Crest factor</span>
                <span className="mst-metric-value">{a.crestDb.toFixed(1)} dB</span>
                <span className="mst-metric-note">Sample peak − RMS</span>
              </div>
              <div className="mst-metric">
                <span className="mst-metric-label">Stereo correlation</span>
                <span className="mst-metric-value">{a.channels >= 2 ? a.correlation.toFixed(2) : 'Mono'}</span>
                <span className="mst-metric-note">{a.channels >= 2 ? (a.correlation < 0 ? 'Possible phase issues' : a.correlation > 0.97 ? 'Nearly mono' : 'Some stereo width') : 'Single channel render'}</span>
              </div>
              <div className="mst-metric">
                <span className="mst-metric-label">Stereo balance</span>
                <span className="mst-metric-value">{a.channels >= 2 ? `${Math.abs(a.stereoBalance) < 0.01 ? 'Center' : (a.stereoBalance > 0 ? 'Right' : 'Left')}` : 'Mono'}</span>
                <span className="mst-metric-note">{a.channels >= 2 ? `${Math.abs(a.stereoBalance * 100).toFixed(0)}% energy offset` : '—'}</span>
              </div>
              <div className={`mst-metric ${a.clippingSamples > 0 ? 'mst-metric-bad' : ''}`}>
                <span className="mst-metric-label">Clipped samples</span>
                <span className="mst-metric-value">{a.clippingSamples.toLocaleString()}</span>
                <span className="mst-metric-note">Samples at or above 0.999 full scale</span>
              </div>
            </div>
            <div className="mst-charts">
              <div className="mst-chart">
                <div className="mst-chart-title">Waveform (mono mix)</div>
                <WaveformCanvas peaks={rendered.peaks} />
              </div>
              <div className="mst-chart">
                <div className="mst-chart-title">Spectrum (central window, Hann, log frequency)</div>
                <SpectrumCanvas spectrum={rendered.spectrum} />
              </div>
            </div>
            <p className="mst-footnote">
              Measurement notes: loudness uses an ITU-R BS.1770-style approximation (approximate K-weighting biquads, 400 ms blocks with 75% overlap, −70 LUFS absolute gate and −10 LU relative gate).
              True peak uses 4× Catmull-Rom interpolation and is an estimate of inter-sample peak. These meters are not certified and do not replace a calibrated broadcast meter.
            </p>
            {(a.lufs <= -100 || !Number.isFinite(a.lufs)) && (
              <div className="mst-banner mst-banner-warn">The rendered audio is silent (or has no measurable programme loudness). Check track mute/solo states and clip content.</div>
            )}
          </section>

          <section className="mst-card">
            <div className="mst-card-head">
              <h3>Loudness target</h3>
              <span className="mst-muted">Measure the gap, apply real master changes, then render again</span>
            </div>
            <div className="mst-targets" role="tablist" aria-label="Loudness targets">
              {TARGETS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={t.id === targetId}
                  className={`mst-target ${t.id === targetId ? 'is-active' : ''}`}
                  onClick={() => setTargetId(t.id)}
                >
                  <span className="mst-target-name">{t.name}</span>
                  <span className="mst-target-val">{t.lufs} LUFS</span>
                </button>
              ))}
            </div>
            <div className="mst-target-detail">
              <div className="mst-target-info">
                <strong>{target.name}: {target.lufs} LUFS</strong>
                <span className="mst-muted">{target.note}</span>
                {gainInfo && !gainInfo.silent && (
                  <>
                    <span className="mst-gain-line">
                      Current mix: <strong>{fmtLufs(a.lufs)}</strong> · Difference: <strong>{gainInfo.diff >= 0 ? '+' : ''}{gainInfo.diff.toFixed(1)} dB</strong>
                    </span>
                    <span className="mst-gain-line">
                      Predicted true peak at this gain: <strong>{fmtDb(gainInfo.predictedTruePeak, 2)}</strong>
                      {gainInfo.predictedTruePeak > -1 && <span className="mst-warn-inline"> — above −1 dBTP, so gain alone may clip or overshoot</span>}
                    </span>
                  </>
                )}
                {gainInfo && gainInfo.silent && (
                  <span className="mst-warn-inline">No gain can be calculated from a silent render.</span>
                )}
                <span className="mst-hint">
                  Predictions assume the master gain shifts loudness linearly. Adding a limiter also changes peaks and loudness, so always render again and read the measured values.
                </span>
              </div>
              <div className="mst-target-actions">
                <button type="button" className="mst-btn" onClick={applyGain} disabled={!gainInfo || gainInfo.silent}>
                  Apply gain trim
                </button>
                <button type="button" className="mst-btn" onClick={applyLimiter}>
                  {master.effects.some((fx) => fx.pluginId === LIMITER_ID) ? 'Update limiter (−1 dB ceiling)' : 'Add limiter (−1 dB ceiling)'}
                </button>
                <button type="button" className="mst-btn mst-btn-primary" onClick={applyBoth} disabled={!gainInfo || gainInfo.silent}>
                  Apply gain + limiter
                </button>
              </div>
            </div>
            <p className="mst-hint">
              “Apply gain trim” changes the master fader inside its −24 to +12 dB range. The limiter is the built-in brickwall limiter set to a −1 dB ceiling.
              No button here claims the target was reached; that is confirmed only by re-rendering and reading the measured LUFS.
            </p>
          </section>
        </>
      )}

      <section className="mst-card">
        <div className="mst-card-head">
          <h3>Master chain</h3>
          <span className="mst-muted">Real inserts on the master bus · {master.effects.length} effect{master.effects.length === 1 ? '' : 's'}</span>
        </div>
        <div className="mst-master-controls">
          <label className="mst-fader">
            <span>Master fader</span>
            <input
              type="range" min={-24} max={12} step={0.1}
              value={clamp(master.volumeDb, -24, 12)}
              onChange={(e) => updateMaster({ volumeDb: Number(e.target.value) }, 'Master volume')}
            />
            <span className="mst-param-val">{master.volumeDb >= 0 ? '+' : ''}{master.volumeDb.toFixed(1)} dB</span>
          </label>
          <label className="mst-fader">
            <span>Reverb return</span>
            <input type="range" min={0} max={1} step={0.01} value={clamp(master.returnReverb, 0, 1)} onChange={(e) => updateMaster({ returnReverb: Number(e.target.value) }, 'Reverb return level')} />
            <span className="mst-param-val">{Math.round(master.returnReverb * 100)}%</span>
          </label>
          <label className="mst-fader">
            <span>Delay return</span>
            <input type="range" min={0} max={1} step={0.01} value={clamp(master.returnDelay, 0, 1)} onChange={(e) => updateMaster({ returnDelay: Number(e.target.value) }, 'Delay return level')} />
            <span className="mst-param-val">{Math.round(master.returnDelay * 100)}%</span>
          </label>
        </div>

        <div className="mst-chain-presets">
          <span className="mst-muted">Replace master inserts with:</span>
          <button type="button" className="mst-btn mst-btn-small" onClick={() => quickChain('clean')} title="Replaces master inserts with EQ and limiter">Clean Master</button>
          <button type="button" className="mst-btn mst-btn-small" onClick={() => quickChain('glue')} title="Replaces master inserts with EQ, bus compressor and limiter">Glue &amp; Loud</button>
          <button type="button" className="mst-btn mst-btn-small mst-btn-ghost" onClick={() => quickChain('clear')} title="Removes every master insert">Clear chain</button>
        </div>
        <div className="mst-hint">These presets replace the master inserts. Track inserts and sends are not changed.</div>

        <div className="mst-fx-list">
          {master.effects.length === 0 && <div className="mst-empty-inline">The master chain is empty. Add an effect below or use a chain preset.</div>}
          {master.effects.map(renderEffectRow)}
        </div>

        <div className="mst-add-fx">
          <select value={addPluginId} onChange={(e) => setAddPluginId(e.target.value)} aria-label="Effect to add to the master chain">
            {fxPlugins.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.category}</option>)}
          </select>
          <button type="button" className="mst-btn" onClick={addEffect}>Add effect</button>
        </div>
      </section>

      <section className="mst-card">
        <div className="mst-card-head">
          <h3>Export</h3>
          <span className="mst-muted">44.1 kHz stereo WAV from the last render</span>
        </div>
        {!rendered && <div className="mst-empty-inline">Render the mix first to unlock WAV export, library save and history entries.</div>}
        {rendered && (
          <>
            <div className="mst-export-row">
              <button type="button" className="mst-btn mst-btn-primary" onClick={exportWav} disabled={exporting}>
                {exporting ? 'Encoding…' : 'Export WAV (download)'}
              </button>
              <button type="button" className="mst-btn" onClick={saveMasterToLibrary} disabled={savingLib}>
                {savingLib ? `Saving to library… ${uploadPct > 0 ? `${uploadPct}%` : ''}` : 'Save master to sound library'}
              </button>
              {stale && <span className="mst-warn-inline">This export uses the older render. Render again to export current changes.</span>}
            </div>
            <div className="mst-hint">
              Export uses the rendered buffer shown above, including the master chain settings that were active at render time. Saving to the library uploads the WAV to the server asset library as an audio asset.
            </div>
          </>
        )}

        <div className="mst-history">
          <div className="mst-card-head mst-card-head-sub">
            <h4>Export history</h4>
            {history.length > 0 && <button type="button" className="mst-btn mst-btn-small mst-btn-ghost" onClick={clearHistory}>Clear history</button>}
          </div>
          {history.length === 0 && <div className="mst-empty-inline">No exports yet. WAV downloads and library saves from this panel appear here.</div>}
          {history.length > 0 && (
            <div className="mst-history-list">
              {history.map((h) => (
                <div key={h.id} className="mst-history-row">
                  <span className="mst-history-name" title={h.name}>{h.name}</span>
                  <span className={`mst-badge ${h.kind === 'library' ? 'mst-badge-ok' : ''}`}>{h.kind === 'library' ? 'Library' : 'Download'}</span>
                  <span className="mst-history-stat">{fmtLufs(h.lufs)}</span>
                  <span className="mst-history-stat">TP {fmtDb(h.truePeakDb, 2)}</span>
                  <span className="mst-history-time">{new Date(h.at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="mst-card">
        <div className="mst-card-head">
          <h3>Stems</h3>
          <span className="mst-muted">One WAV per arrangement track</span>
        </div>
        <div className="mst-export-row">
          <button type="button" className="mst-btn" onClick={renderStems} disabled={stemsBusy}>
            {stemsBusy ? 'Rendering stems…' : 'Render stems (one WAV per track)'}
          </button>
        </div>
        <div className="mst-hint">
          Stems are rendered offline for each track that has arrangement clips. They include the track&apos;s inserts, volume and pan.
          Master inserts, master gain and the reverb/delay return buses are excluded.
        </div>
        {stemsNote && <div className="mst-banner mst-banner-ok mst-banner-tight">{stemsNote}</div>}
        {stems.length > 0 && (
          <div className="mst-stems">
            {stems.map((s) => (
              <div key={s.trackId} className="mst-stem-row">
                <span className="mst-stem-name">{s.trackName}</span>
                <span className="mst-history-stat">{fmtTime(s.buffer.duration)}</span>
                <span className="mst-history-stat">{fmtLufs(s.analysis.lufs)}</span>
                <span className="mst-history-stat">TP {fmtDb(s.analysis.truePeakDb, 2)}</span>
                <button type="button" className="mst-btn mst-btn-small" onClick={() => downloadStem(s)}>Download WAV</button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
