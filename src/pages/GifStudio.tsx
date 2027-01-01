import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ImagePlay, Film, Upload, Download, RefreshCw, Repeat, ArrowRight, ExternalLink, AlertTriangle, Sparkles, Clock, Layers,
  Scissors, Play, Trash2, Pencil, ListPlus, Save, RotateCcw, X,
} from 'lucide-react';
import { PageHeader, Badge, Spinner, InfoNote, EmptyState, AssetPicker, AssetThumb, ProgressBar } from '../components/ui';
import { api, runJob, fmtTime, formatBytes, timeAgo } from '../lib/api';
import { useAuth, useWorkspace, useToast } from '../lib/store';
import type { Asset } from '../lib/types';
import '../styles/clipper.css';
import '../styles/pro-gif.css';

type GifSettings = {
  fps: number;
  width: number;
  start: number;
  duration: number;
  speed: number;
  loop: number;
  reverse: boolean;
  boomerang: boolean;
};

type CustomPreset = { id: string; name: string; settings: GifSettings };

type QueueStatus = 'queued' | 'running' | 'done' | 'error';

type GifQueueItem = {
  id: string;
  name: string;
  settings: GifSettings;
  source: Asset;
  sourceDur: number;
  summary: string;
  status: QueueStatus;
  progress: number;
  jobId?: string;
  result?: Asset;
  error?: string;
};

const DEFAULTS: GifSettings = { fps: 14, width: 560, start: 0, duration: 0, speed: 1, loop: 0, reverse: false, boomerang: false };
const PRESET_KEY = 'modus.gif.presets.v1';

const PRESETS: { id: string; label: string; hint: string; settings: Partial<GifSettings> }[] = [
  { id: 'reaction', label: 'Reaction clip', hint: '480px · 15 fps · first 4 s', settings: { fps: 15, width: 480, start: 0, duration: 4, speed: 1, loop: 0, reverse: false, boomerang: false } },
  { id: 'sticker', label: 'Sticker loop', hint: '360px · 12 fps · 2.5 s boomerang', settings: { fps: 12, width: 360, start: 0, duration: 2.5, speed: 1, loop: 0, reverse: false, boomerang: true } },
  { id: 'full', label: 'Full clip', hint: '640px · 12 fps · whole video', settings: { fps: 12, width: 640, start: 0, duration: 0, speed: 1, loop: 0, reverse: false, boomerang: false } },
  { id: 'reverse', label: 'Reverse loop', hint: '480px · 14 fps · 3 s backwards', settings: { fps: 14, width: 480, start: 0, duration: 3, speed: 1, loop: 0, reverse: true, boomerang: false } },
];

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function normalizeGifSettings(raw: any): GifSettings {
  const s = raw && typeof raw === 'object' ? raw : {};
  const num = (v: any, d: number, min: number, max: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : d;
  };
  const speed = Number(s.speed);
  const loop = Number(s.loop);
  return {
    fps: Math.round(num(s.fps, DEFAULTS.fps, 6, 24)),
    width: Math.round(num(s.width, DEFAULTS.width, 240, 960)),
    start: Math.max(0, Number.isFinite(Number(s.start)) ? Number(s.start) : DEFAULTS.start),
    duration: Math.max(0, Number.isFinite(Number(s.duration)) ? Number(s.duration) : DEFAULTS.duration),
    speed: [0.5, 0.75, 1, 1.5, 2].includes(speed) ? speed : DEFAULTS.speed,
    loop: [-1, 0, 3, 5].includes(loop) ? loop : DEFAULTS.loop,
    reverse: Boolean(s.reverse),
    boomerang: Boolean(s.boomerang),
  };
}

function loadCustomPresets(): CustomPreset[] {
  try {
    const raw = localStorage.getItem(PRESET_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p: any) => p && typeof p.name === 'string' && p.name.trim() && p.settings)
      .map((p: any, i: number) => ({
        id: typeof p.id === 'string' && p.id ? p.id : `gp_restored_${i}`,
        name: String(p.name).trim().slice(0, 40),
        settings: normalizeGifSettings(p.settings),
      }))
      .slice(0, 30);
  } catch {
    return [];
  }
}

function summarizeGifSettings(s: GifSettings, total: number): string {
  const parts = [`${s.width}px`, `${s.fps} fps`, `${s.speed}×`];
  if (total > 0) {
    const end = s.duration > 0 ? Math.min(total, s.start + s.duration) : total;
    parts.push(`${fmtTime(s.start)}–${fmtTime(end)}${s.duration === 0 ? ' (to end)' : ''}`);
  } else {
    parts.push(`start ${fmtTime(s.start)}`);
    parts.push(s.duration > 0 ? `${fmtTime(s.duration)} long` : 'to end');
  }
  if (s.boomerang) parts.push('boomerang');
  if (s.reverse) parts.push('reverse');
  parts.push(s.loop === -1 ? 'play once' : s.loop === 0 ? 'loop forever' : `loop ×${s.loop}`);
  return parts.join(' · ');
}

function queueTone(status: QueueStatus): 'neutral' | 'green' | 'amber' | 'red' {
  return status === 'done' ? 'green' : status === 'error' ? 'red' : status === 'running' ? 'amber' : 'neutral';
}

function queueLabel(status: QueueStatus): string {
  return status === 'done' ? 'Done' : status === 'error' ? 'Failed' : status === 'running' ? 'Rendering' : 'Queued';
}

export default function GifStudio() {
  const { activeProjectId } = useWorkspace();
  const { canWrite } = useAuth();
  const toast = useToast();
  const projectId = activeProjectId || '';

  const [source, setSource] = useState<Asset | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [settings, setSettings] = useState<GifSettings>({ ...DEFAULTS });
  const [sourceDuration, setSourceDuration] = useState(0);
  const [activePreset, setActivePreset] = useState('');
  const videoRef = useRef<HTMLVideoElement>(null);

  const [generating, setGenerating] = useState(false);
  const [job, setJob] = useState<any>(null);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Asset | null>(null);
  const [recent, setRecent] = useState<Asset[]>([]);
  const [recentLoading, setRecentLoading] = useState(true);

  const [customPresets, setCustomPresets] = useState<CustomPreset[]>(() => loadCustomPresets());
  const [presetName, setPresetName] = useState('');

  const [queue, setQueue] = useState<GifQueueItem[]>([]);
  const queueRef = useRef<GifQueueItem[]>([]);
  const [queueBusy, setQueueBusy] = useState(false);
  const queueBusyRef = useRef(false);
  const generatingRef = useRef(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [playhead, setPlayhead] = useState(0);
  const [previewLoop, setPreviewLoop] = useState(true);
  const [dragMode, setDragMode] = useState<'start' | 'end' | null>(null);
  const trimRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    api('/api/assets?kind=gif&limit=12')
      .then((d) => { if (!cancelled) setRecent(d.assets || []); })
      .catch(() => {})
      .finally(() => { if (!cancelled) setRecentLoading(false); });
    return () => { cancelled = true; };
  }, []);

  const isVideo = source ? source.ext !== 'gif' && source.kind === 'video' : false;
  const isGifSource = source ? source.kind === 'gif' || source.ext === 'gif' : false;
  const sourceUnsupported = Boolean(source && !isVideo && !isGifSource);

  // Timeline range derived from Start and Duration. Duration 0 means "to the end".
  const totalDur = sourceDuration > 0 ? sourceDuration : 0;
  const rangeStart = totalDur > 0 ? Math.max(0, Math.min(settings.start, Math.max(0, totalDur - 0.1))) : Math.max(0, settings.start);
  const rangeEnd = totalDur > 0
    ? (settings.duration > 0 ? Math.min(totalDur, rangeStart + Math.max(0.1, settings.duration)) : totalDur)
    : rangeStart;
  const rangeDur = Math.max(0, rangeEnd - rangeStart);
  const pctStart = totalDur > 0 ? Math.max(0, Math.min(100, (rangeStart / totalDur) * 100)) : 0;
  const pctEnd = totalDur > 0 ? Math.max(0, Math.min(100, (rangeEnd / totalDur) * 100)) : 0;
  const playPct = totalDur > 0 ? Math.max(0, Math.min(100, (playhead / totalDur) * 100)) : 0;

  const srcDurRef = useRef(0);
  const rangeRef = useRef({ start: 0, end: 0 });
  srcDurRef.current = sourceDuration;
  rangeRef.current = { start: rangeStart, end: rangeEnd };

  const update = <K extends keyof GifSettings>(key: K, value: GifSettings[K]) => {
    setSettings((s) => ({ ...s, [key]: value }));
    setActivePreset('');
  };

  const pickSource = (assets: Asset[]) => {
    const a = assets[0];
    if (!a) return;
    setSource(a);
    setResult(null);
    setError('');
    setSettings({ ...DEFAULTS });
    setActivePreset('');
    setSourceDuration(Number(a.meta?.duration) || 0);
    setPlayhead(0);
  };

  const applyPreset = (p: (typeof PRESETS)[number]) => {
    setSettings((s) => ({ ...s, ...p.settings }));
    setActivePreset(p.id);
    setError('');
  };

  const persistCustomPresets = (next: CustomPreset[]) => {
    setCustomPresets(next);
    try { localStorage.setItem(PRESET_KEY, JSON.stringify(next)); } catch { /* storage full or blocked */ }
  };

  const saveCustomPreset = () => {
    const name = presetName.trim().slice(0, 40);
    if (!name) { toast.info('Type a preset name first.'); return; }
    const existing = customPresets.find((p) => p.name.toLowerCase() === name.toLowerCase());
    const id = existing?.id || `gp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    const item: CustomPreset = { id, name, settings: normalizeGifSettings(settings) };
    const next = existing ? customPresets.map((p) => (p.id === id ? item : p)) : [item, ...customPresets].slice(0, 30);
    persistCustomPresets(next);
    setActivePreset(`custom:${id}`);
    setPresetName('');
    toast.success(existing ? `Preset “${name}” updated.` : `Preset “${name}” saved in this browser.`);
  };

  const applyCustomPreset = (p: CustomPreset) => {
    setSettings(normalizeGifSettings(p.settings));
    setActivePreset(`custom:${p.id}`);
    setError('');
  };

  const deleteCustomPreset = (p: CustomPreset) => {
    persistCustomPresets(customPresets.filter((x) => x.id !== p.id));
    if (activePreset === `custom:${p.id}`) setActivePreset('');
    toast.info(`Preset “${p.name}” deleted.`);
  };

  // ---------- Trim timeline ----------

  const applyTrim = (s: number, e: number) => {
    const total = srcDurRef.current;
    if (total <= 0) return;
    const minGap = Math.min(0.3, total);
    let ns = Math.max(0, Math.min(total, s));
    let ne = Math.max(0, Math.min(total, e));
    if (ne < ns + minGap) {
      ne = Math.min(total, ns + minGap);
      ns = Math.max(0, ne - minGap);
    }
    const rs = round1(ns);
    const re = round1(ne);
    const duration = re >= total - 0.05 ? 0 : Math.max(0.1, round1(re - rs));
    setSettings((prev) => ({ ...prev, start: rs, duration }));
    setActivePreset('');
  };

  const nudgeHandle = (which: 'start' | 'end', delta: number) => {
    const total = srcDurRef.current;
    if (total <= 0) return;
    const cur = rangeRef.current;
    const minGap = Math.min(0.3, total);
    if (which === 'start') applyTrim(Math.min(cur.start + delta, cur.end - minGap), cur.end);
    else applyTrim(cur.start, Math.max(cur.start + minGap, cur.end + delta));
  };

  const previewRange = () => {
    const v = videoRef.current;
    if (!v) return;
    const cur = rangeRef.current;
    try { v.currentTime = cur.start + 0.01; } catch { /* ignore */ }
    setPlayhead(cur.start);
    v.play().catch(() => {});
  };

  const seekFromEvent = (clientX: number) => {
    const el = trimRef.current;
    const total = srcDurRef.current;
    if (!el || total <= 0) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const raw = ((clientX - rect.left) / rect.width) * total;
    const cur = rangeRef.current;
    const t = Math.max(cur.start, Math.min(cur.end, raw));
    const v = videoRef.current;
    if (v) { try { v.currentTime = t; } catch { /* ignore */ } }
    setPlayhead(t);
  };

  useEffect(() => {
    if (!dragMode) return;
    const onMove = (ev: PointerEvent) => {
      const el = trimRef.current;
      const total = srcDurRef.current;
      if (!el || total <= 0) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const t = Math.max(0, Math.min(total, ((ev.clientX - rect.left) / rect.width) * total));
      const cur = rangeRef.current;
      const minGap = Math.min(0.3, total);
      if (dragMode === 'start') applyTrim(Math.min(t, cur.end - minGap), cur.end);
      else applyTrim(cur.start, Math.max(t, cur.start + minGap));
    };
    const onUp = () => setDragMode(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    // applyTrim only uses refs and state setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dragMode]);

  // Playhead tracking + loop preview inside the selected range.
  useEffect(() => {
    if (!isVideo || result) return;
    const v = videoRef.current;
    if (!v) return;
    let raf = 0;
    let last = -1;
    const tick = () => {
      const t = v.currentTime || 0;
      if (Math.abs(t - last) > 0.02) { last = t; setPlayhead(t); }
      const r = rangeRef.current;
      if (previewLoop && !v.paused && r.end - r.start > 0.05) {
        if (t >= r.end - 0.02) {
          try { v.currentTime = r.start; } catch { /* ignore */ }
        } else if (t < r.start - 0.05) {
          try { v.currentTime = r.start; } catch { /* ignore */ }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isVideo, result, source?.id, previewLoop]);

  // Keep the paused video inside a changed range.
  useEffect(() => {
    if (!isVideo || result) return;
    const v = videoRef.current;
    if (!v) return;
    const t = v.currentTime || 0;
    if (rangeDur > 0.05 && (t < rangeStart - 0.05 || t >= rangeEnd - 0.02)) {
      try { v.currentTime = rangeStart; } catch { /* ignore */ }
      setPlayhead(rangeStart);
    }
  }, [rangeStart, rangeEnd, rangeDur, isVideo, result]);

  // ---------- Export queue ----------

  const mutateQueue = (fn: (q: GifQueueItem[]) => GifQueueItem[]) => {
    const next = fn(queueRef.current);
    queueRef.current = next;
    setQueue(next);
  };

  const addToQueue = () => {
    if (!source) return;
    if (!canWrite) { toast.error('Your role cannot render GIFs.'); return; }
    if (sourceUnsupported) { setError('GIF Studio needs a video or GIF source.'); return; }
    if (queueBusyRef.current) { toast.info('Wait for the export queue to finish.'); return; }
    if (generatingRef.current) { toast.info('Wait for the current GIF render to finish.'); return; }
    const summary = summarizeGifSettings(settings, sourceDuration);
    if (editingId && queueRef.current.some((i) => i.id === editingId)) {
      mutateQueue((q) => q.map((i) => (i.id === editingId
        ? { ...i, settings: { ...settings }, source, sourceDur: sourceDuration, summary, status: 'queued', progress: 0, jobId: undefined, result: undefined, error: undefined }
        : i)));
      const name = queueRef.current.find((i) => i.id === editingId)?.name || 'Queue item';
      setEditingId(null);
      toast.success(`Updated “${name}” in the export queue.`);
      return;
    }
    const maxN = queueRef.current.reduce((m, i) => {
      const found = /^Variation (\d+)/.exec(i.name);
      return found ? Math.max(m, Number(found[1])) : m;
    }, 0);
    const n = maxN + 1;
    const item: GifQueueItem = {
      id: `gq_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      name: `Variation ${n}`,
      settings: { ...settings },
      source,
      sourceDur: sourceDuration,
      summary,
      status: 'queued',
      progress: 0,
    };
    mutateQueue((q) => [...q, item]);
    toast.success(`Added Variation ${n} to the export queue. Press Start queue to render all queued GIFs.`);
  };

  const removeQueueItem = (id: string) => {
    if (queueBusyRef.current) return;
    mutateQueue((q) => q.filter((i) => i.id !== id));
    if (editingId === id) setEditingId(null);
  };

  const editQueueItem = (item: GifQueueItem) => {
    if (queueBusyRef.current) return;
    setEditingId(item.id);
    setSource(item.source);
    setSettings(normalizeGifSettings(item.settings));
    setSourceDuration(item.sourceDur || Number(item.source.meta?.duration) || 0);
    setActivePreset('');
    setResult(null);
    setError('');
    setPlayhead(0);
    toast.info(`Editing “${item.name}”. Change the settings, then press Update queue item.`);
  };

  const clearDone = () => {
    if (queueBusyRef.current) return;
    const doneIds = queueRef.current.filter((i) => i.status === 'done').map((i) => i.id);
    if (!doneIds.length) return;
    mutateQueue((q) => q.filter((i) => i.status !== 'done'));
    if (editingId && doneIds.includes(editingId)) setEditingId(null);
    toast.info(`Removed ${doneIds.length} finished ${doneIds.length === 1 ? 'item' : 'items'} from the queue.`);
  };

  const runQueueItem = async (id: string) => {
    const item = queueRef.current.find((i) => i.id === id);
    if (!item) return;
    mutateQueue((q) => q.map((i) => (i.id === id ? { ...i, status: 'running', progress: 0, error: undefined, jobId: undefined } : i)));
    try {
      const payload = {
        assetId: item.source.id,
        fps: item.settings.fps,
        width: item.settings.width,
        start: item.settings.start,
        duration: item.settings.duration,
        loop: item.settings.loop,
        reverse: item.settings.reverse,
        boomerang: item.settings.boomerang,
        speed: item.settings.speed,
        projectId: projectId || undefined,
      };
      const done = await runJob('gif', payload, (j) => {
        const pct = Math.min(100, Math.max(0, Math.round(Number(j?.progress) || 0)));
        mutateQueue((q) => q.map((i) => (i.id === id ? { ...i, progress: pct, jobId: j?.id } : i)));
      });
      const asset: Asset | undefined = done.asset || done.output?.asset;
      if (!asset) throw new Error('The GIF job finished without an output asset.');
      mutateQueue((q) => q.map((i) => (i.id === id ? { ...i, status: 'done', progress: 100, result: asset } : i)));
      setRecent((r) => [asset, ...r.filter((x) => x.id !== asset.id)].slice(0, 12));
      toast.success(`Queue: “${asset.name}” saved to the library.`);
    } catch (e: any) {
      const msg = e?.message || 'GIF creation failed.';
      mutateQueue((q) => q.map((i) => (i.id === id ? { ...i, status: 'error', error: msg } : i)));
      toast.error(`Queue: ${msg}`);
    }
  };

  const runQueue = async (onlyId?: string) => {
    if (queueBusyRef.current) return;
    if (generatingRef.current) { toast.info('Wait for the current GIF render to finish.'); return; }
    if (!onlyId && editingId && queueRef.current.some((i) => i.id === editingId)) { toast.info('Update or cancel your queue edit first.'); return; }
    const ids = onlyId ? [onlyId] : queueRef.current.filter((i) => i.status === 'queued').map((i) => i.id);
    if (!ids.length) { toast.info('Queue a variation first, then press Start queue.'); return; }
    queueBusyRef.current = true;
    setQueueBusy(true);
    try {
      for (const id of ids) {
        const item = queueRef.current.find((i) => i.id === id);
        if (!item) continue;
        if (!onlyId && item.status !== 'queued') continue;
        if (onlyId && item.status === 'running') continue;
        await runQueueItem(id);
      }
    } finally {
      queueBusyRef.current = false;
      setQueueBusy(false);
    }
  };

  // ---------- Single render ----------

  const generate = async () => {
    if (!source) return;
    if (!canWrite) { toast.error('Your role cannot render GIFs.'); return; }
    if (sourceUnsupported) {
      setError('GIF Studio needs a video or GIF source. For a still image, open Media Converter and convert it to GIF.');
      return;
    }
    if (generatingRef.current) return;
    if (queueBusyRef.current) { toast.info('Wait for the export queue to finish.'); return; }
    if (settings.start > 0 && sourceDuration > 0 && settings.start >= sourceDuration - 0.2) {
      setError(`The start time must be less than the source length (${fmtTime(sourceDuration)}).`);
      return;
    }
    setError('');
    generatingRef.current = true;
    setGenerating(true);
    setJob(null);
    setResult(null);
    const payload = {
      assetId: source.id,
      fps: settings.fps,
      width: settings.width,
      start: settings.start,
      duration: settings.duration,
      loop: settings.loop,
      reverse: settings.reverse,
      boomerang: settings.boomerang,
      speed: settings.speed,
      projectId: projectId || undefined,
    };
    try {
      const done = await runJob('gif', payload, (j) => setJob(j));
      const asset: Asset | undefined = done.asset || done.output?.asset;
      if (!asset) throw new Error('The GIF job finished without an output asset.');
      setResult(asset);
      setRecent((r) => [asset, ...r.filter((x) => x.id !== asset.id)].slice(0, 12));
      toast.success('GIF created and saved to the library.');
    } catch (e: any) {
      setError(e?.message || 'GIF creation failed.');
      toast.error(e?.message || 'GIF creation failed.');
    } finally {
      generatingRef.current = false;
      setGenerating(false);
    }
  };

  const useAgain = (asset: Asset) => {
    setSource(asset);
    setResult(null);
    setError('');
    setSettings({ ...DEFAULTS });
    setActivePreset('');
    setSourceDuration(Number(asset.meta?.duration) || 0);
    setPlayhead(0);
    toast.info('Loaded as the source. Adjust the settings and render again.');
  };

  const jobActive = job && (job.status === 'queued' || job.status === 'running');
  const queuedCount = queue.filter((i) => i.status === 'queued').length;
  const doneCount = queue.filter((i) => i.status === 'done').length;
  const errorCount = queue.filter((i) => i.status === 'error').length;
  const editingItem = editingId ? queue.find((i) => i.id === editingId) || null : null;

  return (
    <div className="page gif-page">
      <PageHeader
        eyebrow="PRODUCE · GIF STUDIO"
        title="GIF Studio"
        icon={<ImagePlay size={20} />}
        subtitle="Turn a video moment into a palette-optimized GIF. Trim on a visual timeline, save your own presets, queue several variations and render locally with FFmpeg."
        actions={
          <>
            <Badge tone="green" dot>FFmpeg palettegen</Badge>
            <Link to="/converter" className="btn"><RefreshCw size={15} />Media Converter</Link>
            <Link to="/renders" className="btn"><Clock size={15} />Render Center</Link>
          </>
        }
      />

      <div className="studio-layout">
        <aside className="studio-panel gif-controls">
          <div className="studio-panel-title"><span><Layers size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Source</span><span className="eyebrow">VIDEO / GIF</span></div>

          {source ? (
            <div className="gif-source-card">
              <AssetThumb asset={source} className="gif-source-thumb" />
              <div className="grow">
                <div className="gif-source-name truncate" title={source.name}>{source.name}</div>
                <div className="mono-small">{source.ext?.toUpperCase()} · {formatBytes(source.size)}{sourceDuration ? ` · ${fmtTime(sourceDuration)}` : ''}</div>
              </div>
              <button className="btn btn-sm btn-icon" onClick={() => setPickerOpen(true)} title="Change source" aria-label="Change source" disabled={generating}>
                <RefreshCw size={13} />
              </button>
            </div>
          ) : (
            <button className="gif-upload-box" onClick={() => setPickerOpen(true)} disabled={!canWrite}>
              <Upload size={17} />
              <span>Choose a video or GIF</span>
            </button>
          )}

          <div className="field">
            <span className="label">QUICK PRESETS</span>
            <div className="preset-grid">
              {PRESETS.map((p) => (
                <button key={p.id} type="button" className={`preset-card ${activePreset === p.id ? 'active' : ''}`} onClick={() => applyPreset(p)} disabled={generating}>
                  <strong>{p.label}</strong>
                  <span>{p.hint}</span>
                </button>
              ))}
            </div>

            {customPresets.length > 0 && (
              <div className="field" style={{ marginTop: 8 }}>
                <span className="label">MY PRESETS</span>
                <div className="preset-grid">
                  {customPresets.map((p) => (
                    <div key={p.id} className={`preset-card gif-pro-preset ${activePreset === `custom:${p.id}` ? 'active' : ''}`}>
                      <button type="button" className="gif-pro-preset-apply" onClick={() => applyCustomPreset(p)} disabled={generating} title={`Apply preset ${p.name}`}>
                        <strong>{p.name}</strong>
                        <span>{p.settings.width}px · {p.settings.fps} fps · {p.settings.duration > 0 ? `${p.settings.duration}s` : 'full'} · {p.settings.speed}×{p.settings.boomerang ? ' · boomerang' : p.settings.reverse ? ' · reverse' : ''}</span>
                      </button>
                      <button type="button" className="gif-pro-preset-del" onClick={() => deleteCustomPreset(p)} disabled={generating} title={`Delete preset ${p.name}`} aria-label={`Delete preset ${p.name}`}>
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="gif-pro-preset-save">
              <input
                className="input input-sm"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveCustomPreset(); } }}
                placeholder="Name this preset…"
                maxLength={40}
                disabled={generating}
                aria-label="Custom preset name"
              />
              <button type="button" className="btn btn-sm" onClick={saveCustomPreset} disabled={generating || !presetName.trim()} title="Save the current settings as a preset in this browser">
                <Save size={13} />Save preset
              </button>
            </div>
          </div>

          <div className="divider" />

          <div className="form-grid">
            <label className="field">
              <span className="label">FRAME RATE</span>
              <div className="range-head"><span className="fs-12 mono">{settings.fps} fps</span></div>
              <input className="range" type="range" min={6} max={24} step={1} value={settings.fps} onChange={(e) => update('fps', Number(e.target.value))} disabled={generating} />
            </label>
            <label className="field">
              <span className="label">WIDTH</span>
              <div className="range-head"><span className="fs-12 mono">{settings.width} px</span></div>
              <input className="range" type="range" min={240} max={960} step={20} value={settings.width} onChange={(e) => update('width', Number(e.target.value))} disabled={generating} />
            </label>
            <label className="field">
              <span className="label">START (S)</span>
              <input className="input input-sm mono" type="number" min={0} step={0.1} value={settings.start} onChange={(e) => update('start', Math.max(0, Number(e.target.value) || 0))} disabled={generating} />
            </label>
            <label className="field">
              <span className="label">DURATION (S · 0 = FULL)</span>
              <input className="input input-sm mono" type="number" min={0} step={0.5} value={settings.duration} onChange={(e) => update('duration', Math.max(0, Number(e.target.value) || 0))} disabled={generating} />
            </label>
            <label className="field">
              <span className="label">SPEED</span>
              <select className="select input-sm" value={settings.speed} onChange={(e) => update('speed', Number(e.target.value))} disabled={generating}>
                <option value={0.5}>0.5× slow motion</option>
                <option value={0.75}>0.75×</option>
                <option value={1}>1× normal</option>
                <option value={1.5}>1.5× faster</option>
                <option value={2}>2× fast</option>
              </select>
            </label>
            <label className="field">
              <span className="label">LOOP</span>
              <select className="select input-sm" value={settings.loop} onChange={(e) => update('loop', Number(e.target.value))} disabled={generating}>
                <option value={0}>Infinite loop</option>
                <option value={-1}>Play once (no loop)</option>
                <option value={3}>Loop 3 times</option>
                <option value={5}>Loop 5 times</option>
              </select>
            </label>
          </div>

          <div className="gif-toggles">
            <label className="toggle-row">
              <button type="button" role="switch" aria-checked={settings.boomerang} className={`toggle ${settings.boomerang ? 'on' : ''}`} onClick={() => update('boomerang', !settings.boomerang)} disabled={generating}>
                <span className="toggle-knob" />
              </button>
              <span><span className="toggle-label">Boomerang</span><span className="toggle-hint">Plays forward then reverses into a seamless loop.</span></span>
            </label>
            <label className="toggle-row">
              <button type="button" role="switch" aria-checked={settings.reverse} className={`toggle ${settings.reverse ? 'on' : ''}`} onClick={() => update('reverse', !settings.reverse)} disabled={generating}>
                <span className="toggle-knob" />
              </button>
              <span><span className="toggle-label">Reverse</span><span className="toggle-hint">Plays the selected range backwards. It can be combined with Boomerang.</span></span>
            </label>
          </div>

          {sourceUnsupported && <div className="field-hint">This source is neither a video nor a GIF. Use <Link to="/converter" className="accent">Media Converter</Link> to turn still images into GIFs.</div>}

          {editingItem && (
            <div className="gif-pro-editing">
              <span><Pencil size={12} /> Editing “{editingItem.name}”. Change the settings, then press Update queue item.</span>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditingId(null)} disabled={queueBusy}>Cancel</button>
            </div>
          )}

          <div className="gif-pro-create-row">
            <button className="btn btn-primary" onClick={generate} disabled={!source || sourceUnsupported || !canWrite || generating || queueBusy}>
              {generating ? <Spinner size={15} /> : <Sparkles size={15} />}
              {generating ? 'Rendering GIF…' : 'Create GIF'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={addToQueue}
              disabled={!source || sourceUnsupported || !canWrite || generating || queueBusy}
              title={editingItem ? 'Save the changed settings into the queue item being edited' : 'Add the current settings to the export queue'}
            >
              {editingItem ? <Save size={14} /> : <ListPlus size={14} />}
              {editingItem ? 'Update item' : 'Add to queue'}
            </button>
          </div>
          {!canWrite && <div className="field-hint">Your role can view GIFs but cannot render new ones.</div>}

          {generating && job && (
            <div className="gif-job">
              <div className="row between gap-8"><span className="fs-12 muted">{job.status === 'queued' ? 'Queued…' : 'Rendering frames…'}</span><span className="mono-small">{Math.round(job.progress || 0)}%</span></div>
              <ProgressBar value={job.progress || 0} />
            </div>
          )}
          {error && <div className="inline-error"><AlertTriangle size={14} /><span>{error}</span></div>}
          <div className="field-hint">Output: palette-optimized GIF, up to 192 colors. Transparency is not supported by this encoder path. Large, high-fps GIFs make big files — lower the width or fps to shrink them.</div>
        </aside>

        {/* Stage */}
        <div className="col gap-14" style={{ minWidth: 0 }}>
          <section className="studio-stage gif-stage">
            <div className="studio-panel-title" style={{ marginBottom: 10 }}>
              <span>{result ? 'Rendered GIF' : source ? 'Source preview' : 'Preview'}</span>
              {result && <Badge tone="green" dot>{formatBytes(result.size)}</Badge>}
            </div>

            {result ? (
              <div className="gif-result-wrap">
                <div className="gif-result-frame stage-checker">
                  <img key={result.id} src={result.fileUrl} alt={result.name} className="gif-result-img" />
                </div>
                <div className="gif-result-bar">
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="fs-13 fw-600 truncate" title={result.name}>{result.name}</div>
                    <div className="mono-small mt-4">
                      {result.meta?.width ? `${result.meta.width}px wide` : `${settings.width}px`} · {result.meta?.fps || settings.fps} fps · {formatBytes(result.size)} · saved {timeAgo(result.created_at)}
                    </div>
                  </div>
                  <a className="btn btn-primary btn-sm" href={`/api/assets/${result.id}/download`}><Download size={13} />Download GIF</a>
                  <a className="btn btn-sm" href={result.fileUrl} target="_blank" rel="noreferrer"><ExternalLink size={13} />Open full size</a>
                  {isVideo && <button type="button" className="btn btn-sm" onClick={() => setResult(null)} title="Show the source preview and trim timeline"><Scissors size={13} />Edit trim</button>}
                  <button className="btn btn-sm" onClick={() => useAgain(result)}><Repeat size={13} />Use as source</button>
                </div>
                {result.meta?.derivedFrom && source && result.meta.derivedFrom !== source.id && (
                  <div className="field-hint mt-8">Made from “{source.name}”. Adjust the controls and render again for a new variant.</div>
                )}
              </div>
            ) : source ? (
              <div className="gif-source-preview">
                {isVideo ? (
                  <video
                    ref={videoRef}
                    key={source.id}
                    className="gif-source-video"
                    src={source.fileUrl}
                    controls
                    preload="metadata"
                    onLoadedMetadata={(e) => {
                      const v = e.currentTarget;
                      const d = Number.isFinite(v.duration) ? v.duration : (Number(source.meta?.duration) || 0);
                      if (d > 0) setSourceDuration(d);
                      const startAt = rangeRef.current.start;
                      if (startAt > 0 && d > startAt) { try { v.currentTime = startAt; } catch { /* ignore */ } setPlayhead(startAt); }
                    }}
                    onPlay={(e) => {
                      const v = e.currentTarget;
                      const r = rangeRef.current;
                      if (!previewLoop || r.end - r.start <= 0.05) return;
                      if (v.currentTime < r.start - 0.05 || v.currentTime >= r.end - 0.02) {
                        try { v.currentTime = r.start; } catch { /* ignore */ }
                      }
                    }}
                  />
                ) : (
                  <div className="gif-result-frame stage-checker">
                    <img src={source.fileUrl} alt={source.name} className="gif-result-img" />
                  </div>
                )}

                {isVideo && sourceDuration > 0 && (
                  <div className="gif-pro-trim">
                    <div className="gif-pro-trim-head">
                      <div>
                        <span className="label">TRIM RANGE</span>
                        <div className="mono-small">{fmtTime(rangeStart)} – {fmtTime(rangeEnd)} · {rangeDur.toFixed(1)}s selected</div>
                      </div>
                      <div className="gif-pro-trim-actions">
                        <label className="gif-pro-loop" title="When playback reaches the range end, it jumps back to the range start">
                          <input type="checkbox" checked={previewLoop} onChange={(e) => setPreviewLoop(e.target.checked)} />
                          Loop preview
                        </label>
                        <button type="button" className="btn btn-sm" onClick={previewRange} title="Seek to the range start and play inside the selected range"><Play size={12} />Play range</button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => { setSettings((prev) => ({ ...prev, start: 0, duration: 0 })); setActivePreset(''); }}
                          disabled={rangeStart === 0 && settings.duration === 0}
                          title="Select the whole video"
                        >Full clip</button>
                      </div>
                    </div>
                    <div
                      ref={trimRef}
                      className="gif-pro-track"
                      onClick={(e) => {
                        const target = e.target as HTMLElement;
                        if (target.closest('.gif-pro-handle') || target.closest('button')) return;
                        seekFromEvent(e.clientX);
                      }}
                      title="Click to seek inside the selected range"
                    >
                      <div className="gif-pro-ticks" aria-hidden="true">
                        {[0, 25, 50, 75, 100].map((p) => (
                          <span key={p} style={{ left: `${p}%` }}>{fmtTime(sourceDuration * p / 100)}</span>
                        ))}
                      </div>
                      {pctStart > 0 && <div className="gif-pro-outside" style={{ width: `${pctStart}%` }} />}
                      {pctEnd < 100 && <div className="gif-pro-outside right" style={{ left: `${pctEnd}%`, width: `${Math.max(0, 100 - pctEnd)}%` }} />}
                      <div className="gif-pro-range" style={{ left: `${pctStart}%`, width: `${Math.max(0, pctEnd - pctStart)}%` }} />
                      <div className="gif-pro-playhead" style={{ left: `${playPct}%` }} />
                      <button
                        type="button"
                        role="slider"
                        aria-label="Trim start"
                        aria-valuemin={0}
                        aria-valuemax={sourceDuration}
                        aria-valuenow={rangeStart}
                        aria-valuetext={`Start ${fmtTime(rangeStart)}`}
                        className="gif-pro-handle start"
                        style={{ left: `${pctStart}%` }}
                        title="Drag to move the start. Arrow keys nudge by 0.1 s (Shift: 0.5 s)."
                        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); setDragMode('start'); }}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                            e.preventDefault();
                            nudgeHandle('start', (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.5 : 0.1));
                          }
                        }}
                      ><span /></button>
                      <button
                        type="button"
                        role="slider"
                        aria-label="Trim end"
                        aria-valuemin={0}
                        aria-valuemax={sourceDuration}
                        aria-valuenow={rangeEnd}
                        aria-valuetext={`End ${fmtTime(rangeEnd)}`}
                        className="gif-pro-handle end"
                        style={{ left: `${pctEnd}%` }}
                        title="Drag to move the end. Arrow keys nudge by 0.1 s (Shift: 0.5 s)."
                        onPointerDown={(e) => { e.preventDefault(); e.stopPropagation(); setDragMode('end'); }}
                        onKeyDown={(e) => {
                          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                            e.preventDefault();
                            nudgeHandle('end', (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 0.5 : 0.1));
                          }
                        }}
                      ><span /></button>
                    </div>
                    <div className="field-hint">Drag the handles to set Start and Duration; click the bar to seek. Values stay in sync with the numeric Start and Duration fields. Play range loops inside the selected range when Loop preview is on.</div>
                  </div>
                )}

                <div className="gif-source-tip">
                  <div className="mono-small">
                    {isVideo ? `Play the video to find the moment. Start time applies to the source timeline.` : isGifSource ? 'GIF source detected. Re-encoding trims and loops the existing animation.' : 'This source is not a video or GIF. Choose another source to render a GIF.'}
                  </div>
                </div>
              </div>
            ) : (
              <EmptyState
                icon={<ImagePlay size={24} />}
                title="No source selected"
                text="Choose a video or GIF from your library, or upload one. For a still image, open the Media Converter and convert it to GIF (creates a short animated GIF with a gentle zoom)."
                action={
                  <div className="tool-row" style={{ justifyContent: 'center' }}>
                    <button className="btn btn-primary" onClick={() => setPickerOpen(true)} disabled={!canWrite}><Film size={15} />Choose video or GIF</button>
                    <Link to="/converter" className="btn">Open Media Converter<ArrowRight size={14} /></Link>
                  </div>
                }
              />
            )}
          </section>

          <InfoNote tone="neutral">
            <strong>Images to GIF:</strong> the GIF Studio encoder needs a video or GIF timeline. The <Link to="/converter" className="accent">Media Converter</Link> turns still images into short GIFs. To make a GIF from a clip, drag the trim handles in the preview, or click Play range to preview the selected part.
          </InfoNote>

          <section className="studio-panel gif-pro-queue-panel">
            <div className="studio-panel-title">
              <span className="gif-pro-queue-title">
                <ListPlus size={14} style={{ color: 'var(--accent)' }} />
                Export queue
                {queue.length > 0 && (
                  <Badge tone="neutral">{queuedCount} queued · {doneCount} done{errorCount ? ` · ${errorCount} failed` : ''}</Badge>
                )}
              </span>
              <div className="gif-pro-queue-head-actions">
                <button
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => runQueue()}
                  disabled={queueBusy || generating || queuedCount === 0 || Boolean(editingItem)}
                  title={editingItem ? 'Update or cancel your queue edit first' : 'Render every queued variation one after another'}
                >
                  {queueBusy ? <Spinner size={13} /> : <Play size={13} />}
                  {queueBusy ? 'Rendering queue…' : 'Start queue'}
                </button>
                <button type="button" className="btn btn-sm" onClick={clearDone} disabled={queueBusy || doneCount === 0}>Clear done</button>
              </div>
            </div>

            {queue.length === 0 ? (
              <div className="field-hint">
                Queue several variants of the current source. Set the trim range and options, press <strong>Add to queue</strong>, repeat for other sizes or speeds, then press <strong>Start queue</strong> to render them one after another. Queue items stay in this tab until you reload the page.
              </div>
            ) : (
              <div className="gif-pro-qlist">
                {queue.map((item) => (
                  <div key={item.id} className={`gif-pro-qrow ${item.status} ${editingId === item.id ? 'active' : ''}`}>
                    <div className="gif-pro-qthumb">
                      {item.result ? <img src={item.result.thumbUrl || item.result.fileUrl} alt="" loading="lazy" /> : <ImagePlay size={17} />}
                    </div>
                    <div className="gif-pro-qmain">
                      <div className="gif-pro-qtop">
                        <strong title={item.name}>{item.name}{editingId === item.id ? ' · editing' : ''}</strong>
                        <Badge tone={queueTone(item.status)} dot={item.status === 'running' || item.status === 'done'}>{queueLabel(item.status)}</Badge>
                      </div>
                      <div className="mono-small" style={{ lineHeight: 1.5 }}>{item.summary}</div>
                      <div className="fs-11 dim truncate" title={item.source.name}>Source: {item.source.name}</div>
                      {item.status === 'running' && (
                        <div style={{ marginTop: 2 }}>
                          <ProgressBar value={item.progress || 0} />
                        </div>
                      )}
                      {item.status === 'done' && item.result && (
                        <div className="fs-11 dim">Saved “{item.result.name}” · {formatBytes(item.result.size)}</div>
                      )}
                      {item.status === 'error' && item.error && (
                        <div className="inline-error"><AlertTriangle size={12} /><span>{item.error}</span></div>
                      )}
                    </div>
                    <div className="gif-pro-qactions">
                      {item.status === 'done' && item.result && (
                        <>
                          <a className="btn btn-sm btn-icon" href={`/api/assets/${item.result.id}/download`} title="Download GIF" aria-label={`Download ${item.result.name}`}><Download size={13} /></a>
                          <button type="button" className="btn btn-sm btn-icon" onClick={() => useAgain(item.result!)} title="Use the rendered GIF as the new source" aria-label="Use result as source"><Repeat size={13} /></button>
                        </>
                      )}
                      {item.status === 'error' && (
                        <button type="button" className="btn btn-sm btn-icon" onClick={() => runQueue(item.id)} disabled={queueBusy || generating} title="Retry this item" aria-label={`Retry ${item.name}`}><RotateCcw size={13} /></button>
                      )}
                      <button
                        type="button"
                        className="btn btn-sm btn-icon"
                        onClick={() => editQueueItem(item)}
                        disabled={queueBusy || item.status === 'running'}
                        title="Load this item into the controls to edit its settings"
                        aria-label={`Edit ${item.name}`}
                      ><Pencil size={13} /></button>
                      <button
                        type="button"
                        className="btn btn-sm btn-icon"
                        onClick={() => removeQueueItem(item.id)}
                        disabled={queueBusy || item.status === 'running'}
                        title="Remove from queue"
                        aria-label={`Remove ${item.name}`}
                      ><X size={13} /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="studio-panel">
            <div className="studio-panel-title"><span><ImagePlay size={14} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Recent GIFs in the library</span><span className="eyebrow">LATEST 12</span></div>
            {recentLoading ? (
              <div className="loading-block"><Spinner size={16} /><span>Loading GIFs…</span></div>
            ) : recent.length === 0 ? (
              <div className="field-hint">No GIFs yet. Your rendered GIFs appear here and in the Asset Library.</div>
            ) : (
              <div className="gif-recent-grid">
                {recent.map((g) => (
                  <button key={g.id} className={`gif-recent-card ${result?.id === g.id ? 'active' : ''} ${source?.id === g.id ? 'active' : ''}`} onClick={() => useAgain(g)} title={`Use “${g.name}” as the source`}>
                    <div className="gif-recent-thumb">
                      <img src={g.thumbUrl || g.fileUrl} alt={g.name} loading="lazy" />
                    </div>
                    <div className="gif-recent-meta">
                      <div className="gif-recent-name truncate">{g.name}</div>
                      <div className="mono-small">{formatBytes(g.size)} · {timeAgo(g.created_at)}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      <AssetPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={pickSource}
        kinds={['video', 'gif']}
        title="Choose a video or GIF"
        projectId={projectId || null}
      />
    </div>
  );
}
