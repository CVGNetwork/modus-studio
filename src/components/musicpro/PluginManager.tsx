import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle, CheckCircle2, Code2, Copy, Download, FileJson, FolderSearch, Info, Loader2,
  Music2, Plus, Puzzle, RefreshCw, Search, ShieldCheck, SlidersHorizontal, Trash2, Upload, Volume2, X,
} from 'lucide-react';
import { api as apiFetch } from '../../lib/api';
import {
  BUILTIN_PLUGINS, EFFECT_ENGINES, MIDI_ENGINES, MusicParamDef, MusicPluginManifest,
  applyMidiEffects, buildEffectStage, defaultParams, validateMusicPluginManifest,
} from '../../lib/musicPro/effects';
import { NOTE_NAMES, mpUid } from '../../lib/musicPro/types';
import type { MusicProApi } from './shared';
import '../../styles/musicpro-plugins.css';

/** Installed native manifests share this browser storage key with the Music Studio Pro page. */
export const INSTALLED_PLUGINS_KEY = 'modus.music.pro.plugins.v1';

type TabId = 'native' | 'installed' | 'binary' | 'sdk';

type TestResult =
  | { kind: 'audio'; inputRms: number; outputRms: number; inputPeak: number; outputPeak: number; durationSec: number }
  | { kind: 'midi'; notes: { pitch: number; start: number; length: number; velocity: number }[] };

type ScannedFile = { name: string; format: string; path: string; bundle: boolean };
type ScannedPath = {
  path: string; exists: boolean; scanned: boolean; counts: Record<string, number>;
  files: ScannedFile[]; truncated: boolean; error?: string;
};
type ScanResult = {
  scannedAt: string; paths: ScannedPath[]; totals: Record<string, number>; totalFiles: number;
  formats: { format: string; hostable: boolean; reason: string }[];
  nativeHosting: { formats: string[]; binaryHosting: boolean }; hostingNote: string;
  scannedFolders: number; missingFolders: number;
};

function readInstalledPlugins(): MusicPluginManifest[] {
  try {
    const raw = JSON.parse(localStorage.getItem(INSTALLED_PLUGINS_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>(BUILTIN_PLUGINS.map((p) => p.id));
    const out: MusicPluginManifest[] = [];
    for (const item of raw) {
      const res = validateMusicPluginManifest(item);
      if (res.ok && res.plugin && !seen.has(res.plugin.id)) {
        seen.add(res.plugin.id);
        out.push({ ...res.plugin, builtIn: false });
      }
    }
    return out;
  } catch {
    return [];
  }
}

function persistInstalledPlugins(list: MusicPluginManifest[]): boolean {
  try {
    localStorage.setItem(INSTALLED_PLUGINS_KEY, JSON.stringify(list));
    try { window.dispatchEvent(new Event('modus:music-plugins')); } catch { /* ignore */ }
    return true;
  } catch {
    return false;
  }
}

function errText(e: any, fallback: string): string {
  return String(e?.message || e || fallback);
}

function downloadJsonText(fileName: string, text: string): void {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function paramKind(def: MusicParamDef): 'range' | 'select' | 'toggle' | 'text' {
  if (def.kind) return def.kind;
  if (typeof def.default === 'boolean') return 'toggle';
  if (typeof def.default === 'string') return def.options?.length ? 'select' : 'text';
  return 'range';
}

function noteLabel(pitch: number): string {
  const p = Math.max(0, Math.min(127, Math.round(pitch)));
  return `${NOTE_NAMES[p % 12]}${Math.floor(p / 12) - 1}`;
}

function toDb(v: number): string {
  if (!Number.isFinite(v) || v <= 1e-7) return '-∞ dB';
  return `${(20 * Math.log10(v)).toFixed(1)} dB`;
}

function fmtTime(iso: string): string {
  const d = new Date(iso);
  return Number.isFinite(d.getTime()) ? d.toLocaleString() : iso;
}

function ParamField({ def, value, onChange }: { def: MusicParamDef; value: any; onChange: (v: any) => void }) {
  const kind = paramKind(def);
  const current = value ?? def.default;
  if (kind === 'select' && def.options?.length) {
    return (
      <label className="mpp-param">
        <span className="mpp-param-label">{def.label}</span>
        <select className="mpp-input mpp-param-control" value={String(current)} onChange={(e) => onChange(e.target.value)}>
          {def.options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
        </select>
      </label>
    );
  }
  if (kind === 'toggle') {
    return (
      <label className="mpp-param mpp-param-toggle">
        <span className="mpp-param-label">{def.label}</span>
        <input type="checkbox" checked={Boolean(current)} onChange={(e) => onChange(e.target.checked)} />
      </label>
    );
  }
  if (kind === 'text') {
    return (
      <label className="mpp-param">
        <span className="mpp-param-label">{def.label}</span>
        <input className="mpp-input mpp-param-control" type="text" value={String(current)} onChange={(e) => onChange(e.target.value)} />
      </label>
    );
  }
  const min = Number.isFinite(Number(def.min)) ? Number(def.min) : 0;
  const maxRaw = Number.isFinite(Number(def.max)) ? Number(def.max) : Math.max(1, min + 1);
  const max = maxRaw > min ? maxRaw : min + 1;
  const step = Number.isFinite(Number(def.step)) && Number(def.step) > 0 ? Number(def.step) : (max - min) / 100;
  const num = Number.isFinite(Number(current)) ? Number(current) : Number(def.default) || 0;
  return (
    <label className="mpp-param">
      <span className="mpp-param-label">{def.label}{def.unit ? <em> ({def.unit})</em> : null}</span>
      <span className="mpp-param-range">
        <input
          type="range" min={min} max={max} step={step} value={Math.max(min, Math.min(max, num))}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        <input
          className="mpp-input mpp-param-num" type="number" min={min} max={max} step={step}
          value={num}
          onChange={(e) => { const v = Number(e.target.value); if (Number.isFinite(v)) onChange(Math.max(min, Math.min(max, v))); }}
        />
      </span>
    </label>
  );
}

function describeDefault(def: MusicParamDef): string {
  const kind = paramKind(def);
  if (kind === 'select') return `${String(def.default)} · ${(def.options || []).join(' / ')}`;
  if (kind === 'toggle') return def.default ? 'on' : 'off';
  if (kind === 'text') return `"${String(def.default)}"`;
  const min = def.min !== undefined ? def.min : '…';
  const max = def.max !== undefined ? def.max : '…';
  return `${def.default}${def.unit ? ` ${def.unit}` : ''} · range ${min}–${max}`;
}

// ---------- Test bench: real offline Web Audio render or real MIDI transform ----------

function connectTestTone(ctx: OfflineAudioContext, dest: AudioNode): void {
  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, 0);
  env.gain.exponentialRampToValueAtTime(0.36, 0.012);
  env.gain.setValueAtTime(0.36, 0.42);
  env.gain.exponentialRampToValueAtTime(0.0001, 0.52);
  const oscA = ctx.createOscillator();
  oscA.type = 'sawtooth'; oscA.frequency.value = 220;
  const gA = ctx.createGain(); gA.gain.value = 0.7;
  const oscB = ctx.createOscillator();
  oscB.type = 'sine'; oscB.frequency.value = 1760;
  const gB = ctx.createGain(); gB.gain.value = 0.16;
  oscA.connect(gA).connect(env);
  oscB.connect(gB).connect(env);
  env.connect(dest);
  oscA.start(0); oscB.start(0);
  oscA.stop(0.56); oscB.stop(0.56);
}

function measureBuffer(buf: AudioBuffer): { rms: number; peak: number } {
  const data = buf.getChannelData(0);
  let sum = 0;
  let peak = 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    sum += v * v;
    const a = Math.abs(v);
    if (a > peak) peak = a;
  }
  return { rms: Math.sqrt(sum / Math.max(1, data.length)), peak };
}

async function renderTestTone(plugin: MusicPluginManifest, params: Record<string, any>, withEffect: boolean): Promise<{ rms: number; peak: number; durationSec: number }> {
  const Ctor: typeof OfflineAudioContext | undefined = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  if (!Ctor) throw new Error('This browser does not support OfflineAudioContext, so the DSP test cannot run.');
  const sampleRate = 44100;
  const durationSec = 1.35;
  const ctx = new Ctor(1, Math.ceil(sampleRate * durationSec), sampleRate);
  if (withEffect) {
    const stage = buildEffectStage(ctx, plugin, params);
    if (!stage) throw new Error(`The allowlisted engine "${plugin.engine}" did not return an audio stage.`);
    connectTestTone(ctx, stage.input);
    stage.output.connect(ctx.destination);
  } else {
    connectTestTone(ctx, ctx.destination);
  }
  const rendered = await ctx.startRendering();
  const m = measureBuffer(rendered);
  return { ...m, durationSec };
}

// ---------- Binary folder scan types/helpers ----------

function formatCount(scan: ScanResult, format: string): number {
  return Number(scan.totals?.[format] || 0);
}

export default function PluginManager({ api }: { api: MusicProApi }) {
  const [tab, setTab] = useState<TabId>('native');
  const [installed, setInstalled] = useState<MusicPluginManifest[]>([]);

  // Native catalog state
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'effect' | 'midi'>('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [selectedId, setSelectedId] = useState<string>(BUILTIN_PLUGINS[0].id);
  const [testParams, setTestParams] = useState<Record<string, any>>({});
  const [presetName, setPresetName] = useState('Default');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [targetTrackId, setTargetTrackId] = useState('');
  const [lastAdded, setLastAdded] = useState('');
  const lastSelectedTrackRef = useRef<string | null>(null);

  // Installed tab state
  const [manifestText, setManifestText] = useState('');
  const [manifestErrors, setManifestErrors] = useState<string[]>([]);
  const [installBusy, setInstallBusy] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  // Binary scan state
  const [pluginPaths, setPluginPaths] = useState<{ custom: string[]; defaults: string[] } | null>(null);
  const [pathsText, setPathsText] = useState('');
  const [pathsLoading, setPathsLoading] = useState(false);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [savingPaths, setSavingPaths] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);
  const binaryInitRef = useRef(false);

  // SDK state
  const [sdkData, setSdkData] = useState<any>(null);
  const [sdkLoading, setSdkLoading] = useState(false);
  const [sdkError, setSdkError] = useState<string | null>(null);
  const sdkRequestedRef = useRef(false);

  // -------- lifecycle --------

  useEffect(() => {
    const stored = readInstalledPlugins();
    setInstalled(stored);
    api.engine.setPlugins([...BUILTIN_PLUGINS, ...stored]);
    ensureSdk();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the target track sensible: follow a new track selection, or fall back when tracks change.
  useEffect(() => {
    const tracks = api.project.tracks;
    const sel = api.selectedTrackId;
    let next = targetTrackId;
    if (!targetTrackId || !tracks.some((t) => t.id === targetTrackId)) {
      next = sel && tracks.some((t) => t.id === sel) ? sel : (tracks[0]?.id || '');
    } else if (sel && sel !== lastSelectedTrackRef.current && tracks.some((t) => t.id === sel)) {
      next = sel;
    }
    lastSelectedTrackRef.current = sel;
    if (next !== targetTrackId) setTargetTrackId(next);
  }, [api.selectedTrackId, api.project.tracks, targetTrackId]);

  const catalog = useMemo(() => [...BUILTIN_PLUGINS, ...installed], [installed]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of catalog) {
      if (kindFilter !== 'all' && p.kind !== kindFilter) continue;
      set.add(p.category || 'utility');
    }
    return [...set].sort();
  }, [catalog, kindFilter]);

  const effectiveCategory = categoryFilter !== 'all' && categories.includes(categoryFilter) ? categoryFilter : 'all';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((p) => {
      if (kindFilter !== 'all' && p.kind !== kindFilter) return false;
      if (effectiveCategory !== 'all' && (p.category || 'utility') !== effectiveCategory) return false;
      if (!q) return true;
      return [p.name, p.developer, p.description, p.category, p.engine, p.id, ...(p.tags || [])]
        .join(' ').toLowerCase().includes(q);
    });
  }, [catalog, kindFilter, effectiveCategory, search]);

  const selected = useMemo(
    () => catalog.find((p) => p.id === selectedId) || filtered[0] || catalog[0] || null,
    [catalog, selectedId, filtered],
  );
  const selectedKey = selected?.id || '';

  useEffect(() => {
    if (!selected) return;
    setTestParams(defaultParams(selected));
    setPresetName('Default');
    setTestResult(null);
    setTestError(null);
    if (selected.id !== selectedId) setSelectedId(selected.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedKey]);

  useEffect(() => {
    if (tab === 'binary' && !binaryInitRef.current) {
      binaryInitRef.current = true;
      void (async () => {
        await loadPaths();
        await runScan();
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  // -------- SDK --------

  async function loadSdk(): Promise<void> {
    setSdkLoading(true);
    setSdkError(null);
    try {
      const data = await apiFetch<any>('/api/music/plugins/sdk');
      setSdkData(data);
    } catch (e: any) {
      setSdkError(errText(e, 'Could not load the Plugin SDK information.'));
    } finally {
      setSdkLoading(false);
    }
  }

  function ensureSdk(): void {
    if (sdkRequestedRef.current) return;
    sdkRequestedRef.current = true;
    void loadSdk();
  }

  function retrySdk(): void {
    sdkRequestedRef.current = true;
    void loadSdk();
  }

  async function copyText(text: string, what: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      api.toast(`${what} copied to the clipboard.`, 'success');
    } catch {
      api.toast('Could not copy automatically. Select the text and copy it manually.', 'error');
    }
  }

  // -------- Installed manifests --------

  function applyInstalled(list: MusicPluginManifest[], toastMessage?: string): void {
    setInstalled(list);
    api.engine.setPlugins([...BUILTIN_PLUGINS, ...list]);
    const saved = persistInstalledPlugins(list);
    if (toastMessage) api.toast(saved ? toastMessage : `${toastMessage} Browser storage is full or blocked, so the plugin is active only until you close this page.`, saved ? 'success' : 'info');
  }

  function installRaw(raw: any): boolean {
    const result = validateMusicPluginManifest(raw);
    if (!result.ok || !result.plugin) {
      setManifestErrors(result.errors.length ? result.errors : ['The manifest is invalid.']);
      return false;
    }
    const plugin = result.plugin;
    if (BUILTIN_PLUGINS.some((p) => p.id === plugin.id)) {
      setManifestErrors([`The id "${plugin.id}" is already used by a built-in MODUS plugin. Choose a different id in your manifest.`]);
      return false;
    }
    if (installed.some((p) => p.id === plugin.id)) {
      setManifestErrors([`A plugin with the id "${plugin.id}" is already installed. Remove it first, or change the id and version in your manifest.`]);
      return false;
    }
    const next = [...installed, plugin];
    setManifestErrors([]);
    setManifestText('');
    applyInstalled(next, `Installed ${plugin.name}. It now appears in Native MODUS and runs on the "${plugin.engine}" engine.`);
    return true;
  }

  function installFromText(): void {
    setManifestErrors([]);
    const text = manifestText.trim();
    if (!text) {
      setManifestErrors(['Paste a plugin manifest JSON first, or choose a .json file.']);
      return;
    }
    let raw: any;
    try {
      raw = JSON.parse(text);
    } catch (e: any) {
      setManifestErrors([`The pasted text is not valid JSON: ${errText(e, 'syntax error')}`]);
      return;
    }
    installRaw(raw);
  }

  async function handleFile(file: File): Promise<void> {
    setTab('installed');
    setManifestErrors([]);
    if (!file.name.toLowerCase().endsWith('.json')) {
      setManifestErrors([`"${file.name}" is not a .json file. Choose a MODUS plugin manifest such as template.modusplugin.json.`]);
      return;
    }
    if (file.size > 512 * 1024) {
      setManifestErrors(['The file is larger than 512 KB. A MODUS plugin manifest is a small JSON file, not a binary plugin.']);
      return;
    }
    try {
      const text = await file.text();
      setManifestText(text);
      let raw: any;
      try {
        raw = JSON.parse(text);
      } catch (e: any) {
        setManifestErrors([`The file is not valid JSON: ${errText(e, 'syntax error')}`]);
        return;
      }
      installRaw(raw);
    } catch (e: any) {
      setManifestErrors([errText(e, 'Could not read the file.')]);
    }
  }

  async function installExample(): Promise<void> {
    setInstallBusy(true);
    setManifestErrors([]);
    try {
      let data = sdkData;
      if (!data) {
        data = await apiFetch<any>('/api/music/plugins/sdk');
        setSdkData(data);
      }
      if (!data?.example) throw new Error('The server did not return an example manifest. Check that plugins/music-sdk/example-eq.modusplugin.json exists.');
      const ok = installRaw(data.example);
      if (ok) setTab('installed');
    } catch (e: any) {
      setManifestErrors([errText(e, 'Could not load the example manifest.')]);
    } finally {
      setInstallBusy(false);
    }
  }

  function removeInstalled(id: string): void {
    const target = installed.find((p) => p.id === id);
    if (!target) return;
    const next = installed.filter((p) => p.id !== id);
    applyInstalled(next, `Removed ${target.name}. Tracks that used it keep their stored insert, but playback skips it until you reinstall the manifest.`);
    if (selectedId === id) setSelectedId(BUILTIN_PLUGINS[0].id);
  }

  // -------- Native test bench --------

  function setParam(key: string, value: any): void {
    setTestParams((prev) => ({ ...prev, [key]: value }));
    setTestResult(null);
    setTestError(null);
  }

  function applyPreset(name: string): void {
    if (!selected) return;
    setPresetName(name);
    setTestResult(null);
    setTestError(null);
    if (name === 'Default') {
      setTestParams(defaultParams(selected));
      return;
    }
    const preset = (selected.presets || []).find((p) => p.name === name);
    if (preset) setTestParams({ ...defaultParams(selected), ...preset.params });
  }

  async function runTest(): Promise<void> {
    if (!selected || testing) return;
    setTesting(true);
    setTestError(null);
    setTestResult(null);
    try {
      if (selected.kind === 'midi') {
        const input = [{ pitch: 60, start: 0, length: 0.5, velocity: 0.8 }];
        const out = applyMidiEffects(input, [{ plugin: selected, params: testParams }], 4);
        setTestResult({ kind: 'midi', notes: out.map((n) => ({ pitch: n.pitch, start: n.start, length: n.length, velocity: n.velocity })) });
      } else {
        // Let the button state paint before the offline render starts.
        await new Promise((resolve) => window.setTimeout(resolve, 20));
        const dry = await renderTestTone(selected, testParams, false);
        const wet = await renderTestTone(selected, testParams, true);
        setTestResult({ kind: 'audio', inputRms: dry.rms, outputRms: wet.rms, inputPeak: dry.peak, outputPeak: wet.peak, durationSec: wet.durationSec });
      }
    } catch (e: any) {
      setTestError(errText(e, 'The test render failed.'));
    } finally {
      setTesting(false);
    }
  }

  function addPluginToTrack(): void {
    if (!selected) return;
    const track = api.project.tracks.find((t) => t.id === targetTrackId);
    if (!track) {
      api.toast('Choose a target track first.', 'error');
      return;
    }
    const insert = {
      id: mpUid('fx'),
      pluginId: selected.id,
      name: selected.name,
      enabled: true,
      params: { ...defaultParams(selected) },
    };
    api.updateTrack(track.id, { inserts: [...(track.inserts || []), insert] });
    const msg = `Added ${selected.name} to ${track.name}.`;
    setLastAdded(msg);
    api.toast(msg, 'success');
    window.setTimeout(() => setLastAdded((cur) => (cur === msg ? '' : cur)), 3200);
  }

  function removeInsert(trackId: string, insertId: string): void {
    const track = api.project.tracks.find((t) => t.id === trackId);
    if (!track) return;
    api.updateTrack(trackId, { inserts: (track.inserts || []).filter((fx) => fx.id !== insertId) });
  }

  // -------- Binary scan --------

  async function loadPaths(): Promise<void> {
    setPathsLoading(true);
    try {
      const data = await apiFetch<{ custom: string[]; defaults: string[] }>('/api/music/plugins/paths');
      setPluginPaths({ custom: data.custom || [], defaults: data.defaults || [] });
      setPathsText((data.custom || []).join('\n'));
    } catch (e: any) {
      setScanError(errText(e, 'Could not load the plugin folders.'));
    } finally {
      setPathsLoading(false);
    }
  }

  async function runScan(): Promise<void> {
    setScanning(true);
    setScanError(null);
    try {
      const data = await apiFetch<ScanResult>('/api/music/plugins/scan');
      setScan(data);
    } catch (e: any) {
      setScanError(errText(e, 'The folder scan failed.'));
    } finally {
      setScanning(false);
    }
  }

  async function savePathsAndScan(): Promise<void> {
    if (savingPaths || scanning) return;
    setSavingPaths(true);
    setScanError(null);
    try {
      const paths = pathsText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const data = await apiFetch<any>('/api/music/plugins/paths', { method: 'PUT', body: { paths } });
      setPluginPaths({ custom: data.custom || [], defaults: data.defaults || [] });
      setPathsText((data.custom || []).join('\n'));
      if (data.scan) setScan(data.scan as ScanResult);
      else await runScan();
      api.toast('Plugin folders saved and scanned.', 'success');
    } catch (e: any) {
      setScanError(errText(e, 'Could not save the plugin folders.'));
    } finally {
      setSavingPaths(false);
    }
  }

  // -------- derived values for rendering --------

  const targetTrack = api.project.tracks.find((t) => t.id === targetTrackId) || null;
  const nativeCount = catalog.length;
  const tabs: { id: TabId; label: string; count?: number }[] = [
    { id: 'native', label: 'Native MODUS', count: nativeCount },
    { id: 'installed', label: 'Installed', count: installed.length },
    { id: 'binary', label: 'Binary scan' },
    { id: 'sdk', label: 'SDK / Build' },
  ];

  const isBuiltIn = selected ? Boolean(selected.builtIn) || BUILTIN_PLUGINS.some((p) => p.id === selected.id) : false;
  const selectedPresets = selected?.presets || [];
  const canAddMore = Boolean(targetTrack);

  return (
    <div
      className={`mpp-panel${dragOver ? ' mpp-dragover' : ''}`}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer.types || []).includes('Files')) { e.preventDefault(); setDragOver(true); }
      }}
      onDragEnter={(e) => {
        if (Array.from(e.dataTransfer.types || []).includes('Files')) { e.preventDefault(); setDragOver(true); }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) void handleFile(file);
      }}
    >
      {dragOver && (
        <div className="mpp-drop-overlay" aria-hidden="true">
          <FileJson size={26} />
          <strong>Drop a MODUS plugin manifest (.json)</strong>
          <span>Binary VST, AU or CLAP files cannot be loaded in this browser build.</span>
        </div>
      )}

      <div className="mpp-head">
        <div className="mpp-head-title">
          <span className="mpp-head-icon"><Puzzle size={18} /></span>
          <div>
            <h2>Plugin Manager</h2>
            <p>Native MODUS plugins use real Web Audio DSP. Binary VST3, VST2, AU, CLAP, LV2, LADSPA and DSSI plugins are detected and reported only — they are not hosted in this build.</p>
          </div>
        </div>
        <span className="mpp-sdk-pill"><ShieldCheck size={13} /> Native SDK 1.0</span>
      </div>

      <div className="mpp-tabs" role="tablist" aria-label="Plugin Manager sections">
        {tabs.map((t) => (
          <button
            key={t.id} type="button" role="tab" aria-selected={tab === t.id}
            className={`mpp-tab${tab === t.id ? ' is-active' : ''}`}
            onClick={() => { setTab(t.id); setManifestErrors([]); }}
          >
            {t.label}
            {t.count !== undefined && <span className="mpp-tab-count">{t.count}</span>}
          </button>
        ))}
      </div>

      {/* ================= NATIVE MODUS ================= */}
      {tab === 'native' && (
        <div className="mpp-native">
          <aside className="mpp-catalog">
            <div className="mpp-search">
              <Search size={14} />
              <input
                type="search" placeholder="Search plugins, tags, engines…" value={search}
                onChange={(e) => setSearch(e.target.value)} aria-label="Search plugins"
              />
            </div>
            <div className="mpp-chips">
              {(['all', 'effect', 'midi'] as const).map((k) => (
                <button
                  key={k} type="button"
                  className={`mpp-chip${kindFilter === k ? ' is-active' : ''}`}
                  onClick={() => { setKindFilter(k); setCategoryFilter('all'); }}
                >
                  {k === 'all' ? 'All' : k === 'effect' ? 'Audio FX' : 'MIDI tools'}
                </button>
              ))}
            </div>
            <select
              className="mpp-input mpp-cat-select" value={effectiveCategory}
              onChange={(e) => setCategoryFilter(e.target.value)} aria-label="Filter by category"
            >
              <option value="all">All categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
            <div className="mpp-list-meta">{filtered.length} of {catalog.length} plugins</div>
            <div className="mpp-list" role="listbox" aria-label="Native MODUS plugins">
              {filtered.map((p) => {
                const builtin = BUILTIN_PLUGINS.some((b) => b.id === p.id);
                return (
                  <button
                    key={p.id} type="button" role="option" aria-selected={selected?.id === p.id}
                    className={`mpp-list-item${selected?.id === p.id ? ' is-active' : ''}`}
                    onClick={() => setSelectedId(p.id)}
                  >
                    <span className={`mpp-kind-dot mpp-kind-${p.kind}`}><Music2 size={12} /></span>
                    <span className="mpp-list-text">
                      <strong>{p.name}</strong>
                      <em>{p.developer} · {p.category}{builtin ? '' : ' · installed'}</em>
                    </span>
                    <span className={`mpp-tag mpp-tag-${p.kind}`}>{p.kind === 'midi' ? 'MIDI' : p.kind === 'effect' ? 'FX' : p.kind}</span>
                  </button>
                );
              })}
              {!filtered.length && (
                <div className="mpp-empty mpp-empty-small">
                  No plugins match this filter. Clear the search or choose another category.
                </div>
              )}
            </div>
          </aside>

          <section className="mpp-detail">
            {!selected ? (
              <div className="mpp-empty">No plugin is selected.</div>
            ) : (
              <>
                <div className="mpp-detail-head">
                  <div>
                    <div className="mpp-detail-title">
                      <h3>{selected.name}</h3>
                      <span className="mpp-badge mpp-badge-native">MODUS Native</span>
                      <span className="mpp-badge">{isBuiltIn ? 'Built-in' : 'Installed manifest'}</span>
                    </div>
                    <p className="mpp-detail-sub">
                      {selected.developer} · v{selected.version} · {selected.category} · engine <code>{selected.engine}</code>
                    </p>
                  </div>
                </div>
                <p className="mpp-desc">{selected.description}</p>
                {selected.tags?.length > 0 && (
                  <div className="mpp-tags">{selected.tags.map((t) => <span key={t} className="mpp-tag">{t}</span>)}</div>
                )}
                <div className="mpp-note">
                  <Info size={14} />
                  <span>
                    {selected.kind === 'midi'
                      ? `This MIDI tool transforms notes before they reach the instrument using the allowlisted "${selected.engine}" MIDI engine. No binary code runs.`
                      : `This effect builds a real Web Audio graph from the allowlisted "${selected.engine}" engine. It works in live playback and in offline WAV renders.`}
                  </span>
                </div>

                <div className="mpp-section-title"><SlidersHorizontal size={14} /> Declared parameters</div>
                <div className="mpp-param-table">
                  {selected.params.map((def) => (
                    <div className="mpp-param-row" key={def.key}>
                      <span>{def.label}</span><code>{def.key}</code><em>{describeDefault(def)}</em>
                    </div>
                  ))}
                  {!selected.params.length && <div className="mpp-muted">This manifest declares no parameters.</div>}
                </div>

                <div className="mpp-section-title"><Volume2 size={14} /> Test bench</div>
                <div className="mpp-testbox">
                  <div className="mpp-test-controls">
                    {selectedPresets.length > 0 && (
                      <label className="mpp-param">
                        <span className="mpp-param-label">Preset</span>
                        <select className="mpp-input mpp-param-control" value={presetName} onChange={(e) => applyPreset(e.target.value)}>
                          <option value="Default">Default</option>
                          {selectedPresets.map((p) => <option key={p.name} value={p.name}>{p.name}</option>)}
                        </select>
                      </label>
                    )}
                    {selected.params.map((def) => (
                      <ParamField key={def.key} def={def} value={testParams[def.key]} onChange={(v) => setParam(def.key, v)} />
                    ))}
                    {!selected.params.length && (
                      <div className="mpp-muted">No parameters to adjust. The test uses the engine defaults.</div>
                    )}
                  </div>
                  <div className="mpp-test-actions">
                    <button type="button" className="mpp-btn mpp-btn-primary" onClick={() => void runTest()} disabled={testing}>
                      {testing ? <Loader2 size={14} className="mpp-spin" /> : <Volume2 size={14} />}
                      {testing ? 'Rendering…' : selected.kind === 'midi' ? 'Test MIDI transform' : 'Test DSP (render 1.35 s test tone)'}
                    </button>
                    <span className="mpp-muted">
                      {selected.kind === 'midi'
                        ? 'Feeds one C4 note at velocity 0.8 through the MIDI engine and lists the result.'
                        : 'Renders a dry reference tone and the same tone through this effect with OfflineAudioContext, then measures both.'}
                    </span>
                  </div>

                  {testError && (
                    <div className="mpp-alert mpp-alert-error"><AlertTriangle size={14} /><span>{testError}</span></div>
                  )}

                  {testResult?.kind === 'audio' && (
                    <div className="mpp-test-result">
                      <div className="mpp-test-result-head">
                        <CheckCircle2 size={14} /> Offline render complete · {testResult.durationSec.toFixed(2)} s at 44.1 kHz, mono
                      </div>
                      <div className="mpp-metrics">
                        <div><span>Dry RMS</span><strong>{toDb(testResult.inputRms)}</strong></div>
                        <div><span>Processed RMS</span><strong>{toDb(testResult.outputRms)}</strong></div>
                        <div><span>RMS change</span><strong>{toDb(testResult.outputRms) === '-∞ dB' ? 'silent' : `${(20 * Math.log10(Math.max(1e-9, testResult.outputRms) / Math.max(1e-9, testResult.inputRms))).toFixed(1)} dB`}</strong></div>
                        <div><span>Dry peak</span><strong>{toDb(testResult.inputPeak)}</strong></div>
                        <div><span>Processed peak</span><strong>{toDb(testResult.outputPeak)}</strong></div>
                      </div>
                      <p className="mpp-muted">Measured from the rendered sample data. Modulation, delay and reverb tails can change RMS across the 1.35 s window.</p>
                    </div>
                  )}

                  {testResult?.kind === 'midi' && (
                    <div className="mpp-test-result">
                      <div className="mpp-test-result-head">
                        <CheckCircle2 size={14} /> MIDI transform complete · 1 input note → {testResult.notes.length} output note{testResult.notes.length === 1 ? '' : 's'}
                      </div>
                      {testResult.notes.length ? (
                        <div className="mpp-midi-notes">
                          {testResult.notes.slice(0, 16).map((n, i) => (
                            <span key={i} className="mpp-midi-note">
                              {noteLabel(n.pitch)} · start {n.start.toFixed(3)} b · len {n.length.toFixed(3)} b · vel {n.velocity.toFixed(2)}
                            </span>
                          ))}
                          {testResult.notes.length > 16 && <span className="mpp-muted">+{testResult.notes.length - 16} more notes (trimmed to the 4-beat test clip).</span>}
                        </div>
                      ) : (
                        <p className="mpp-muted">The MIDI engine returned no notes inside the 4-beat test clip.</p>
                      )}
                    </div>
                  )}
                </div>

                <div className="mpp-section-title"><Plus size={14} /> Add to a track insert chain</div>
                <div className="mpp-addbox">
                  <div className="mpp-add-row">
                    <label className="mpp-param mpp-grow">
                      <span className="mpp-param-label">Target track</span>
                      <select
                        className="mpp-input mpp-param-control" value={targetTrackId}
                        onChange={(e) => { setTargetTrackId(e.target.value); lastSelectedTrackRef.current = api.selectedTrackId; }}
                      >
                        {api.project.tracks.map((t) => (
                          <option key={t.id} value={t.id}>{t.name} ({t.kind})</option>
                        ))}
                      </select>
                    </label>
                    <button type="button" className="mpp-btn mpp-btn-primary" onClick={addPluginToTrack} disabled={!canAddMore}>
                      <Plus size={14} /> Add to track
                    </button>
                  </div>
                  {!api.project.tracks.length && <div className="mpp-muted">This project has no tracks. Add a track in a DAW workspace first.</div>}
                  {lastAdded && <div className="mpp-ok-line"><CheckCircle2 size={13} /> {lastAdded} It is active in the chain when playback or render runs.</div>}
                  {targetTrack && (
                    <div className="mpp-chain">
                      <span className="mpp-chain-label">Current inserts on {targetTrack.name}:</span>
                      {targetTrack.inserts?.length ? targetTrack.inserts.map((fx, i) => (
                        <span key={fx.id} className={`mpp-chain-item${fx.enabled ? '' : ' is-off'}`}>
                          {i + 1}. {fx.name}
                          <button type="button" title={`Remove ${fx.name} from ${targetTrack.name}`} onClick={() => removeInsert(targetTrack.id, fx.id)}>
                            <X size={11} />
                          </button>
                        </span>
                      )) : <span className="mpp-muted">no inserts yet</span>}
                    </div>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}

      {/* ================= INSTALLED ================= */}
      {tab === 'installed' && (
        <div className="mpp-installed">
          <div className="mpp-note">
            <Info size={14} />
            <span>
              Installed native plugins are declarative manifests saved in this browser ({INSTALLED_PLUGINS_KEY}). They run only allowlisted Web Audio engines. They do not add new DSP code, and they are not shared with other computers unless you export and install them there.
            </span>
          </div>

          <div className="mpp-install-grid">
            <div className="mpp-card">
              <div className="mpp-card-title"><Upload size={15} /> Install manifest</div>
              <p className="mpp-muted">Choose a <code>.modusplugin.json</code> or <code>.json</code> manifest, or drop it anywhere on this panel.</p>
              <div className="mpp-file-row">
                <label className="mpp-btn">
                  <Upload size={14} /> Choose .json file
                  <input
                    type="file" accept=".json,application/json" className="mpp-hidden-input"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleFile(f); e.currentTarget.value = ''; }}
                  />
                </label>
                <button type="button" className="mpp-btn" onClick={() => void installExample()} disabled={installBusy}>
                  {installBusy ? <Loader2 size={14} className="mpp-spin" /> : <FileJson size={14} />} Load example EQ
                </button>
              </div>
              <div className="mpp-or">or paste manifest JSON</div>
              <textarea
                className="mpp-input mpp-textarea" rows={6} spellCheck={false}
                placeholder={'{\n  "manifestVersion": 1,\n  "id": "com.example.my-plugin",\n  …\n}'}
                value={manifestText} onChange={(e) => setManifestText(e.target.value)}
                aria-label="Paste plugin manifest JSON"
              />
              <div className="mpp-file-row">
                <button type="button" className="mpp-btn mpp-btn-primary" onClick={installFromText}>
                  <Plus size={14} /> Install manifest
                </button>
                <button type="button" className="mpp-btn" onClick={() => { setManifestText(''); setManifestErrors([]); }}>
                  Clear
                </button>
              </div>
              {manifestErrors.length > 0 && (
                <div className="mpp-alert mpp-alert-error mpp-alert-column">
                  <div className="mpp-alert-title"><AlertTriangle size={14} /> The manifest was not installed</div>
                  <ul>{manifestErrors.map((m, i) => <li key={i}>{m}</li>)}</ul>
                </div>
              )}
            </div>

            <div className="mpp-card">
              <div className="mpp-card-title"><Code2 size={15} /> How validation works</div>
              <ul className="mpp-rules">
                <li><code>manifestVersion</code> must be 1 and <code>id</code> must be unique (3–81 letters, numbers, dots, dashes or underscores).</li>
                <li><code>kind</code> must be <code>effect</code>, <code>midi</code> or <code>utility</code>.</li>
                <li><code>engine</code> must be on the allowlist: audio engines for effects, MIDI engines for MIDI tools.</li>
                <li>Every parameter needs a <code>key</code>, <code>label</code> and <code>default</code>; duplicate keys are rejected.</li>
                <li>No scripts, DLLs, network calls or native code are accepted. A manifest only renames and configures existing engines.</li>
              </ul>
              <p className="mpp-muted">The full field reference, template and engine list are in the <button type="button" className="mpp-link" onClick={() => setTab('sdk')}>SDK / Build</button> tab.</p>
            </div>
          </div>

          <div className="mpp-section-title"><Puzzle size={14} /> Your installed plugins ({installed.length})</div>
          {installed.length === 0 ? (
            <div className="mpp-empty">
              No native manifests are installed in this browser yet. Use <strong>Load example EQ</strong> above to install a real working example.
            </div>
          ) : (
            <div className="mpp-installed-list">
              {installed.map((p) => (
                <div className="mpp-installed-card" key={p.id}>
                  <div className="mpp-installed-info">
                    <div className="mpp-detail-title">
                      <h4>{p.name}</h4>
                      <span className="mpp-badge mpp-badge-native">MODUS Native</span>
                      <span className={`mpp-tag mpp-tag-${p.kind}`}>{p.kind === 'midi' ? 'MIDI' : p.kind === 'effect' ? 'FX' : p.kind}</span>
                    </div>
                    <p className="mpp-detail-sub">{p.developer} · v{p.version} · id <code>{p.id}</code> · engine <code>{p.engine}</code></p>
                    <p className="mpp-desc mpp-desc-tight">{p.description}</p>
                    <div className="mpp-meta-line">{p.params.length} parameters · {(p.presets || []).length} presets · {p.license || 'No license stated'}</div>
                  </div>
                  <div className="mpp-installed-actions">
                    <button type="button" className="mpp-btn" onClick={() => { setSelectedId(p.id); setTab('native'); }}>
                      Open in Native MODUS
                    </button>
                    <button type="button" className="mpp-btn" onClick={() => downloadJsonText(`${p.id}.modusplugin.json`, JSON.stringify(p, null, 2))}>
                      <Download size={14} /> Export
                    </button>
                    <button type="button" className="mpp-btn mpp-btn-danger" onClick={() => removeInstalled(p.id)}>
                      <Trash2 size={14} /> Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================= BINARY SCAN ================= */}
      {tab === 'binary' && (
        <div className="mpp-binary">
          <div className="mpp-alert mpp-alert-warn mpp-alert-roomy">
            <AlertTriangle size={16} />
            <span>
              <strong>Binary plugin hosting is not available in this browser build.</strong> The server can scan common folders and report VST3, VST2, AU, CLAP, LV2, LADSPA and DSSI files it finds. It cannot load, run or insert those files in the DAW. Native MODUS manifests (Native MODUS tab) are the plugins this build really hosts.
            </span>
          </div>

          {scanError && (
            <div className="mpp-alert mpp-alert-error">
              <AlertTriangle size={14} /><span>{scanError}</span>
              <button type="button" className="mpp-btn mpp-btn-small" onClick={() => void runScan()} disabled={scanning || savingPaths}>Retry scan</button>
            </div>
          )}

          <div className="mpp-card">
            <div className="mpp-card-title"><FolderSearch size={15} /> Scan folders</div>
            <p className="mpp-muted">
              Add full folder paths to scan in addition to the standard system and user plugin folders. Use one path per line.
              Example: <code>C:/Program Files/Common Files/VST3</code> or <code>/Library/Audio/Plug-Ins/VST3</code>.
            </p>
            {(pathsLoading || savingPaths) && <div className="mpp-muted"><Loader2 size={13} className="mpp-spin" /> Loading folders…</div>}
            <textarea
              className="mpp-input mpp-textarea" rows={3} spellCheck={false}
              placeholder={'C:/Program Files/Common Files/VST3\n/Users/you/Library/Audio/Plug-Ins/Components'}
              value={pathsText} onChange={(e) => setPathsText(e.target.value)}
              aria-label="Custom plugin folders, one per line"
            />
            <div className="mpp-file-row">
              <button type="button" className="mpp-btn mpp-btn-primary" onClick={() => void savePathsAndScan()} disabled={savingPaths || scanning}>
                {(savingPaths || scanning) ? <Loader2 size={14} className="mpp-spin" /> : <ShieldCheck size={14} />} Save folders &amp; scan
              </button>
              <button type="button" className="mpp-btn" onClick={() => void runScan()} disabled={scanning || savingPaths}>
                {scanning ? <Loader2 size={14} className="mpp-spin" /> : <RefreshCw size={14} />} Scan now
              </button>
            </div>
            {pluginPaths?.defaults?.length ? (
              <details className="mpp-details">
                <summary>Standard folders included in every scan ({pluginPaths.defaults.length})</summary>
                <ul className="mpp-path-list">{pluginPaths.defaults.map((p) => <li key={p}><code>{p}</code></li>)}</ul>
              </details>
            ) : null}
          </div>

          {scan && (
            <>
              <div className="mpp-scan-summary">
                <div>
                  <strong>Scanned {scan.scannedAt ? fmtTime(scan.scannedAt) : 'just now'}</strong>
                  <span>
                    {scan.scannedFolders} existing folder{scan.scannedFolders === 1 ? '' : 's'} scanned · {scan.missingFolders} missing · {scan.totalFiles} detected file{scan.totalFiles === 1 ? '' : 's'}
                  </span>
                </div>
                <span className="mpp-badge mpp-badge-warn">Detected only · not hostable</span>
              </div>

              <div className="mpp-format-grid">
                {(scan.formats || []).map((f) => (
                  <div className="mpp-format-card" key={f.format}>
                    <span className="mpp-format-name">{f.format}</span>
                    <strong>{formatCount(scan, f.format)}</strong>
                    <em>detected · not hosted</em>
                  </div>
                ))}
              </div>

              {(scan.formats || []).some((f) => f.reason) && (
                <details className="mpp-details">
                  <summary>Why binary formats are not hosted</summary>
                  <ul className="mpp-path-list">
                    {scan.formats.map((f) => <li key={f.format}><strong>{f.format}:</strong> {f.reason}</li>)}
                  </ul>
                </details>
              )}

              <div className="mpp-section-title"><FolderSearch size={14} /> Folder results</div>
              {scan.paths.length === 0 ? (
                <div className="mpp-empty">No folders are configured for scanning.</div>
              ) : (
                <div className="mpp-scan-paths">
                  {scan.paths.map((p) => (
                    <div className={`mpp-scan-folder${p.exists ? '' : ' is-missing'}`} key={p.path}>
                      <div className="mpp-scan-folder-head">
                        <code>{p.path}</code>
                        <span className={`mpp-badge${p.exists ? '' : ' mpp-badge-warn'}`}>
                          {p.exists ? `${p.files.length} found` : 'folder not found'}
                        </span>
                      </div>
                      {p.error && <div className="mpp-alert mpp-alert-error"><AlertTriangle size={14} /><span>{p.error}</span></div>}
                      {p.exists && p.files.length === 0 && <div className="mpp-muted mpp-folder-empty">No plugin binaries or bundles found in this folder.</div>}
                      {p.files.length > 0 && (
                        <div className="mpp-scan-table">
                          {p.files.map((f) => (
                            <div className="mpp-scan-row" key={f.path}>
                              <span className="mpp-tag">{f.format}</span>
                              <strong title={f.name}>{f.name}{f.bundle ? ' (bundle)' : ''}</strong>
                              <code title={f.path}>{f.path}</code>
                              <em>Detected · cannot be loaded</em>
                            </div>
                          ))}
                        </div>
                      )}
                      {p.truncated && <div className="mpp-muted">Only the first 250 files in this folder are shown.</div>}
                    </div>
                  ))}
                </div>
              )}

              {scan.totalFiles === 0 && scan.scannedFolders > 0 && (
                <div className="mpp-empty mpp-empty-small">
                  No VST3, VST2, AU, CLAP, LV2, LADSPA or DSSI files were found in the scanned folders. Add a folder path above if your plugins live somewhere else.
                </div>
              )}
              {scan.hostingNote && <p className="mpp-footnote">{scan.hostingNote}</p>}
            </>
          )}
          {!scan && scanning && (
            <div className="mpp-empty"><Loader2 size={16} className="mpp-spin" /> Scanning plugin folders…</div>
          )}
        </div>
      )}

      {/* ================= SDK / BUILD ================= */}
      {tab === 'sdk' && (
        <div className="mpp-sdk">
          {sdkLoading && !sdkData && (
            <div className="mpp-empty"><Loader2 size={16} className="mpp-spin" /> Loading the Plugin SDK…</div>
          )}
          {sdkError && !sdkData && (
            <div className="mpp-alert mpp-alert-error">
              <AlertTriangle size={14} /><span>{sdkError}</span>
              <button type="button" className="mpp-btn mpp-btn-small" onClick={retrySdk} disabled={sdkLoading}>Retry</button>
            </div>
          )}
          {sdkData && (
            <>
              <div className="mpp-card">
                <div className="mpp-card-title"><Code2 size={15} /> MODUS Native Plugin SDK {sdkData.version || '1.0.0'}</div>
                <p className="mpp-desc mpp-desc-tight">
                  {sdkData.app || 'MODUS Music Studio Pro'} · manifest version {sdkData.manifestVersion ?? 1}. Native MODUS plugins are small JSON manifests. They declare parameters, presets and an allowlisted DSP engine; the MODUS audio engine builds the real Web Audio graph.
                </p>
                <div className="mpp-alert mpp-alert-warn">
                  <AlertTriangle size={14} />
                  <span>
                    This SDK does not compile VST3, VST2, AU, CLAP or other binary plugins. Manifests cannot run scripts, WebAssembly, native libraries or network calls. They only configure the engines listed below.
                  </span>
                </div>
                <div className="mpp-engine-block">
                  <div className="mpp-engine-head">
                    <span>Allowlisted audio effect engines ({(sdkData.allowedEngines?.effects || EFFECT_ENGINES).length})</span>
                    <button type="button" className="mpp-btn mpp-btn-small" onClick={() => void copyText((sdkData.allowedEngines?.effects || EFFECT_ENGINES).join(', '), 'Audio engine list')}>
                      <Copy size={12} /> Copy
                    </button>
                  </div>
                  <div className="mpp-tags">
                    {(sdkData.allowedEngines?.effects || EFFECT_ENGINES).map((e: string) => <code key={e} className="mpp-engine-chip">{e}</code>)}
                  </div>
                </div>
                <div className="mpp-engine-block">
                  <div className="mpp-engine-head">
                    <span>Allowlisted MIDI engines ({(sdkData.allowedEngines?.midi || MIDI_ENGINES).length})</span>
                    <button type="button" className="mpp-btn mpp-btn-small" onClick={() => void copyText((sdkData.allowedEngines?.midi || MIDI_ENGINES).join(', '), 'MIDI engine list')}>
                      <Copy size={12} /> Copy
                    </button>
                  </div>
                  <div className="mpp-tags">
                    {(sdkData.allowedEngines?.midi || MIDI_ENGINES).map((e: string) => <code key={e} className="mpp-engine-chip">{e}</code>)}
                  </div>
                </div>
                {Array.isArray(sdkData.installSteps) && sdkData.installSteps.length > 0 && (
                  <>
                    <div className="mpp-section-title">Install steps</div>
                    <ol className="mpp-steps">{sdkData.installSteps.map((s: string, i: number) => <li key={i}>{s}</li>)}</ol>
                  </>
                )}
                {sdkData.security && (
                  <div className="mpp-security">
                    {Object.entries(sdkData.security).map(([k, v]) => (
                      <div key={k}><strong>{k}</strong><span>{String(v)}</span></div>
                    ))}
                  </div>
                )}
              </div>

              <div className="mpp-sdk-grid">
                <div className="mpp-card">
                  <div className="mpp-card-title"><FileJson size={15} /> Template manifest</div>
                  {sdkData.template ? (
                    <>
                      <pre className="mpp-code">{JSON.stringify(sdkData.template, null, 2)}</pre>
                      <div className="mpp-file-row">
                        <button type="button" className="mpp-btn" onClick={() => void copyText(JSON.stringify(sdkData.template, null, 2), 'Template manifest')}>
                          <Copy size={13} /> Copy
                        </button>
                        <button type="button" className="mpp-btn" onClick={() => downloadJsonText('template.modusplugin.json', JSON.stringify(sdkData.template, null, 2))}>
                          <Download size={13} /> Download
                        </button>
                        <button
                          type="button" className="mpp-btn mpp-btn-primary"
                          onClick={() => { setTab('installed'); installRaw(sdkData.template); }}
                        >
                          <Plus size={13} /> Install template
                        </button>
                      </div>
                      <p className="mpp-muted">The template uses id <code>com.example.my-plugin</code>. After install, edit a copy and change the id and defaults to make it yours.</p>
                    </>
                  ) : <div className="mpp-muted">The template file was not found on the server.</div>}
                </div>

                <div className="mpp-card">
                  <div className="mpp-card-title"><Puzzle size={15} /> Example plugin</div>
                  {sdkData.example ? (
                    <>
                      <p className="mpp-desc mpp-desc-tight">
                        <strong>{sdkData.example.name}</strong> — {sdkData.example.description}
                      </p>
                      <div className="mpp-meta-line">
                        id <code>{sdkData.example.id}</code> · engine <code>{sdkData.example.engine}</code> · {(sdkData.example.params || []).length} params · {(sdkData.example.presets || []).length} presets
                      </div>
                      <pre className="mpp-code mpp-code-small">{JSON.stringify(sdkData.example, null, 2)}</pre>
                      <div className="mpp-file-row">
                        <button type="button" className="mpp-btn" onClick={() => void copyText(JSON.stringify(sdkData.example, null, 2), 'Example manifest')}>
                          <Copy size={13} /> Copy
                        </button>
                        <button type="button" className="mpp-btn" onClick={() => downloadJsonText('example-eq.modusplugin.json', JSON.stringify(sdkData.example, null, 2))}>
                          <Download size={13} /> Download
                        </button>
                        <button type="button" className="mpp-btn mpp-btn-primary" onClick={() => void installExample()} disabled={installBusy}>
                          {installBusy ? <Loader2 size={13} className="mpp-spin" /> : <Plus size={13} />} Install example
                        </button>
                      </div>
                    </>
                  ) : <div className="mpp-muted">The example manifest was not found on the server.</div>}
                  {manifestErrors.length > 0 && (
                    <div className="mpp-alert mpp-alert-error mpp-alert-column">
                      <div className="mpp-alert-title"><AlertTriangle size={14} /> Install failed</div>
                      <ul>{manifestErrors.map((m, i) => <li key={i}>{m}</li>)}</ul>
                    </div>
                  )}
                </div>
              </div>

              <div className="mpp-card">
                <div className="mpp-card-title"><FileJson size={15} /> SDK documentation</div>
                {sdkData.docs ? (
                  <>
                    <div className="mpp-file-row">
                      <button type="button" className="mpp-btn mpp-btn-small" onClick={() => void copyText(String(sdkData.docs), 'SDK documentation')}>
                        <Copy size={12} /> Copy markdown
                      </button>
                      <button type="button" className="mpp-btn mpp-btn-small" onClick={() => {
                        const blob = new Blob([String(sdkData.docs)], { type: 'text/markdown' });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement('a'); a.href = url; a.download = 'MODUS-Music-Plugin-SDK-README.md'; a.click();
                        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
                      }}>
                        <Download size={12} /> Download README.md
                      </button>
                    </div>
                    <pre className="mpp-code mpp-docs">{String(sdkData.docs)}</pre>
                  </>
                ) : <div className="mpp-muted">No SDK documentation was returned by the server.</div>}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
