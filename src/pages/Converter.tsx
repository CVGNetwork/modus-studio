import { useMemo, useRef, useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  RefreshCw, Plus, X, Download, AlertTriangle, Check, Film, Music, Image as ImageIcon, FileText, Sparkles,
  MonitorPlay, ExternalLink, Layers, Info, ChevronRight, ArrowUp, ArrowDown, Pencil, Copy, Save, RotateCcw,
} from 'lucide-react';
import { PageHeader, Badge, Spinner, InfoNote, EmptyState, AssetPicker, AssetThumb, ProgressBar } from '../components/ui';
import { runJob, formatBytes, kindLabel } from '../lib/api';
import { useAuth, useWorkspace, useToast } from '../lib/store';
import type { Asset } from '../lib/types';
import '../styles/clipper.css';
import '../styles/pro-converter.css';

type SourceClass = 'video' | 'audio' | 'image' | 'gif' | 'subtitle' | 'other';
type TargetClass = 'video' | 'audio' | 'image' | 'subtitle';
type VideoPreset = 'high' | 'medium' | 'low';

const VIDEO_EXTS = ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v'];
const AUDIO_EXTS = ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'opus'];
const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'tiff'];
const SUB_EXTS = ['srt', 'vtt', 'ass'];
const BITRATES = ['128k', '192k', '256k', '320k'];

function classOfAsset(a: Asset): SourceClass {
  const ext = (a.ext || '').toLowerCase();
  if (a.kind === 'gif' || ext === 'gif') return 'gif';
  if (VIDEO_EXTS.includes(ext) || a.kind === 'video') return 'video';
  if (AUDIO_EXTS.includes(ext) || a.kind === 'audio') return 'audio';
  if (IMAGE_EXTS.includes(ext) || a.kind === 'image') return 'image';
  if (SUB_EXTS.includes(ext) || a.kind === 'subtitle') return 'subtitle';
  return 'other';
}

function classOfTarget(fmt: string): TargetClass {
  if (VIDEO_EXTS.includes(fmt)) return 'video';
  if (AUDIO_EXTS.includes(fmt)) return 'audio';
  if (IMAGE_EXTS.includes(fmt) || fmt === 'gif') return 'image';
  return 'subtitle';
}

function compatible(cls: SourceClass, fmt: string): boolean {
  switch (fmt) {
    case 'mp4': case 'webm': case 'mov': return cls === 'video' || cls === 'gif';
    case 'gif': return cls === 'video' || cls === 'gif' || cls === 'image';
    case 'mp3': case 'wav': case 'flac': case 'ogg': return cls === 'audio' || cls === 'video';
    case 'png': case 'jpg': case 'webp': case 'avif': return cls === 'image' || cls === 'gif';
    case 'srt': case 'vtt': return cls === 'subtitle';
    default: return false;
  }
}

const TARGET_GROUPS: { group: string; cls: TargetClass; items: { fmt: string; label: string; hint: string }[] }[] = [
  {
    group: 'Video', cls: 'video', items: [
      { fmt: 'mp4', label: 'MP4', hint: 'H.264 + AAC, plays everywhere' },
      { fmt: 'webm', label: 'WebM', hint: 'VP9 + Opus, web-friendly' },
      { fmt: 'mov', label: 'MOV', hint: 'QuickTime container' },
      { fmt: 'gif', label: 'GIF', hint: 'Looping animation (from video, GIF or image)' },
    ],
  },
  {
    group: 'Audio', cls: 'audio', items: [
      { fmt: 'mp3', label: 'MP3', hint: 'Universal lossy audio' },
      { fmt: 'wav', label: 'WAV', hint: 'Uncompressed PCM' },
      { fmt: 'flac', label: 'FLAC', hint: 'Lossless compressed' },
      { fmt: 'ogg', label: 'OGG', hint: 'Opus audio' },
    ],
  },
  {
    group: 'Image', cls: 'image', items: [
      { fmt: 'png', label: 'PNG', hint: 'Lossless with alpha' },
      { fmt: 'jpg', label: 'JPG', hint: 'Small photos, no alpha' },
      { fmt: 'webp', label: 'WebP', hint: 'Modern web image' },
      { fmt: 'avif', label: 'AVIF', hint: 'High-efficiency image' },
    ],
  },
  {
    group: 'Subtitles', cls: 'subtitle', items: [
      { fmt: 'srt', label: 'SRT', hint: 'SubRip subtitle file' },
      { fmt: 'vtt', label: 'VTT', hint: 'WebVTT subtitle file' },
    ],
  },
];

const TARGET_INFO: Record<string, { label: string; hint: string }> = Object.fromEntries(
  TARGET_GROUPS.flatMap((g) => g.items.map((i) => [i.fmt, { label: i.label, hint: i.hint }])),
);

const FILE_ICON: Record<SourceClass, any> = { video: Film, audio: Music, image: ImageIcon, gif: Sparkles, subtitle: FileText, other: Layers };

type ItemStatus = 'queued' | 'running' | 'done' | 'failed' | 'skipped';
type ConvSettings = {
  videoPreset: VideoPreset;
  crf: number;
  maxWidth: number;
  imgQuality: number;
  bitrate: string;
  gifFps: number;
  gifWidth: number;
  gifDuration: number;
  audioGainDb: number;
};
const DEFAULT_SETTINGS: ConvSettings = { videoPreset: 'medium', crf: 23, maxWidth: 0, imgQuality: 86, bitrate: '256k', gifFps: 12, gifWidth: 560, gifDuration: 0, audioGainDb: 0 };

type ConvItem = {
  assetId: string;
  name: string;
  srcCls: SourceClass;
  target: string;
  settings: ConvSettings;
  custom?: boolean;
  status: ItemStatus;
  progress: number;
  error?: string;
  result?: Asset;
};

type ConverterPreset = { id: string; name: string; target: string; settings: ConvSettings };
const PRESET_KEY = 'modus.converter.presets.v1';
const STATUS_LABEL: Record<ItemStatus, string> = { queued: 'queued', running: 'running', done: 'done', failed: 'failed', skipped: 'skipped' };

function incompatMsg(cls: SourceClass, fmt: string): string {
  return `A ${cls} file cannot be converted to ${fmt.toUpperCase()} here.`;
}

function normalizeSettings(raw: any, base: ConvSettings): ConvSettings {
  const r = raw && typeof raw === 'object' ? raw : {};
  const num = (v: any, fallback: number, min: number, max: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
  };
  return {
    videoPreset: ['high', 'medium', 'low'].includes(r.videoPreset) ? r.videoPreset : base.videoPreset,
    crf: Math.round(num(r.crf, base.crf, 14, 36)),
    maxWidth: Math.round(num(r.maxWidth, base.maxWidth, 0, 3840)),
    imgQuality: Math.round(num(r.imgQuality, base.imgQuality, 30, 100)),
    bitrate: BITRATES.includes(r.bitrate) ? r.bitrate : base.bitrate,
    gifFps: Math.round(num(r.gifFps, base.gifFps, 6, 24)),
    gifWidth: Math.round(num(r.gifWidth, base.gifWidth, 240, 960)),
    gifDuration: Math.max(0, Math.round(num(r.gifDuration, base.gifDuration, 0, 3600) * 2) / 2),
    audioGainDb: Math.round(num(r.audioGainDb, base.audioGainDb, -12, 12)),
  };
}

function loadSavedPresets(): ConverterPreset[] {
  try {
    const raw = JSON.parse(localStorage.getItem(PRESET_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, 24).map((p: any, i: number): ConverterPreset | null => {
      const target = typeof p?.target === 'string' && TARGET_INFO[p.target] ? p.target : 'mp4';
      const name = typeof p?.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 40) : '';
      if (!name) return null;
      return { id: typeof p?.id === 'string' ? p.id : `pc_${i}`, name, target, settings: normalizeSettings(p.settings, DEFAULT_SETTINGS) };
    }).filter((p): p is ConverterPreset => p !== null);
  } catch {
    return [];
  }
}

function gainFromDb(db: number): number {
  return Math.pow(10, Math.max(-12, Math.min(12, Number(db) || 0)) / 20);
}

// Only parameters honored by server/media.ts convertMedia are sent.
function buildParamsFor(fmt: string, srcCls: SourceClass, s: ConvSettings): Record<string, any> {
  if (fmt === 'gif') {
    const p: Record<string, any> = { fps: s.gifFps, maxWidth: s.gifWidth };
    if (srcCls !== 'image') p.duration = s.gifDuration;
    return p;
  }
  const cls = classOfTarget(fmt);
  if (cls === 'video') {
    const p: Record<string, any> = { quality: s.videoPreset, crf: s.crf };
    if (s.maxWidth > 0) p.maxWidth = s.maxWidth;
    return p;
  }
  if (cls === 'image') {
    const p: Record<string, any> = { quality: s.imgQuality };
    if (s.maxWidth > 0) p.maxWidth = s.maxWidth;
    return p;
  }
  if (cls === 'audio') {
    const p: Record<string, any> = {};
    if (fmt === 'mp3') p.bitrate = s.bitrate;
    const db = Math.max(-12, Math.min(12, Number(s.audioGainDb) || 0));
    if (Math.abs(db) > 0.01) p.volume = Number(gainFromDb(db).toFixed(4));
    return p;
  }
  return {};
}

function makeItem(asset: Asset, target: string, settings: ConvSettings): ConvItem {
  const cls = classOfAsset(asset);
  const ok = compatible(cls, target);
  return {
    assetId: asset.id,
    name: asset.name,
    srcCls: cls,
    target,
    settings: { ...settings },
    status: ok ? 'queued' : 'skipped',
    progress: 0,
    error: ok ? undefined : incompatMsg(cls, target),
  };
}

function srcExtOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

function itemWarnings(it: Pick<ConvItem, 'name' | 'srcCls' | 'target' | 'settings'>): string[] {
  if (!compatible(it.srcCls, it.target)) return [];
  const w: string[] = [];
  const cls = classOfTarget(it.target);
  const ext = srcExtOf(it.name);
  if (it.target === 'gif' && it.srcCls === 'image') {
    w.push('Still images make a fixed 1.5 s GIF at 10 fps. Only the GIF width is used (capped at 640 px).');
  }
  if (it.target === 'png') w.push('PNG is lossless. The quality value is not used for PNG output.');
  if (it.target === 'jpg' || it.target === 'jpeg') w.push('JPG has no transparency. Transparent pixels become black.');
  if (it.target === 'ogg' && cls === 'audio') w.push('OGG uses fixed 160 kbps Opus. The MP3 bitrate selector is not used.');
  if ((it.target === 'wav' || it.target === 'flac') && cls === 'audio') w.push('Lossless output ignores the MP3 bitrate selector.');
  if (it.target === 'mp3' && it.srcCls === 'video') w.push('The audio track is extracted from the video and encoded to MP3.');
  if (cls === 'audio' && Math.abs(it.settings.audioGainDb) > 0) w.push(`Audio gain ${it.settings.audioGainDb > 0 ? '+' : ''}${it.settings.audioGainDb} dB is applied by FFmpeg.`);
  const same = ext === it.target || (it.target === 'jpg' && ext === 'jpeg');
  if (same && it.target !== 'gif') w.push('Same format as the source. The converter re-encodes the file.');
  return w;
}

function fmtDuration(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h) return `${h}h ${m}m ${s}s`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
}

function assetDetail(a: Asset): string {
  const m = a.meta || {};
  const parts: string[] = [];
  if (Number(m.width) > 0 && Number(m.height) > 0) parts.push(`${m.width}×${m.height}`);
  if (Number(m.duration) > 0) parts.push(fmtDuration(Number(m.duration)));
  if (Number(m.fps) > 0 && classOfTarget((a.ext || '').toLowerCase()) === 'video') parts.push(`${Number(m.fps)} fps`);
  return parts.join(' · ');
}

function SettingsFields({ target, srcCls, settings, onChange, disabled }: {
  target: string;
  srcCls?: SourceClass;
  settings: ConvSettings;
  onChange: (patch: Partial<ConvSettings>) => void;
  disabled?: boolean;
}) {
  const cls = classOfTarget(target);
  if (target === 'gif') {
    if (srcCls === 'image') {
      return (
        <div className="col gap-12">
          <label className="field">
            <div className="range-head"><span className="label">GIF WIDTH</span><span className="range-value mono">{Math.min(640, settings.gifWidth)} px</span></div>
            <input className="range" type="range" min={240} max={640} step={20} value={Math.min(640, settings.gifWidth)} onChange={(e) => onChange({ gifWidth: Number(e.target.value) })} disabled={disabled} />
          </label>
          <div className="field-hint">Still images become a fixed 1.5 s GIF at 10 fps. Width is capped at 640 px by the image → GIF path. Frame rate and duration controls are not used for still images.</div>
        </div>
      );
    }
    return (
      <div className="form-grid">
        <label className="field">
          <div className="range-head"><span className="label">FRAME RATE</span><span className="range-value mono">{settings.gifFps} fps</span></div>
          <input className="range" type="range" min={6} max={24} step={1} value={settings.gifFps} onChange={(e) => onChange({ gifFps: Number(e.target.value) })} disabled={disabled} />
        </label>
        <label className="field">
          <div className="range-head"><span className="label">WIDTH</span><span className="range-value mono">{settings.gifWidth} px</span></div>
          <input className="range" type="range" min={240} max={960} step={20} value={settings.gifWidth} onChange={(e) => onChange({ gifWidth: Number(e.target.value) })} disabled={disabled} />
        </label>
        <label className="field">
          <span className="label">DURATION (S · 0 = FULL)</span>
          <input className="input input-sm mono" type="number" min={0} step={0.5} value={settings.gifDuration} onChange={(e) => onChange({ gifDuration: Math.max(0, Number(e.target.value) || 0) })} disabled={disabled} />
        </label>
        <div className="field">
          <span className="label">OUTPUT</span>
          <div className="gif-output-hint fs-12 muted">Animated GIF, looped forever.{srcCls === undefined ? ' Still-image inputs always make a fixed 1.5 s GIF at 10 fps and use width only.' : ''}</div>
        </div>
      </div>
    );
  }
  if (cls === 'video') {
    return (
      <div className="col gap-12">
        <div className="field">
          <span className="label">QUALITY PRESET</span>
          <div className="segmented segmented-sm">
            {(['high', 'medium', 'low'] as const).map((q) => (
              <button key={q} type="button" className={`segmented-item ${settings.videoPreset === q ? 'active' : ''}`} onClick={() => onChange({ videoPreset: q, crf: q === 'high' ? 18 : q === 'medium' ? 23 : 28 })} disabled={disabled}>
                {q === 'high' ? 'High' : q === 'medium' ? 'Balanced' : 'Small file'}
              </button>
            ))}
          </div>
        </div>
        <label className="field">
          <div className="range-head"><span className="label">CRF (LOWER = BETTER)</span><span className="range-value mono">{settings.crf}</span></div>
          <input className="range" type="range" min={14} max={36} step={1} value={settings.crf} onChange={(e) => onChange({ crf: Number(e.target.value) })} disabled={disabled} />
        </label>
        <label className="field">
          <div className="range-head"><span className="label">MAX WIDTH</span><span className="range-value mono">{settings.maxWidth === 0 ? 'Original' : `${settings.maxWidth}px`}</span></div>
          <input className="range" type="range" min={0} max={3840} step={160} value={settings.maxWidth} onChange={(e) => onChange({ maxWidth: Number(e.target.value) })} disabled={disabled} />
        </label>
        <div className="field-hint">Height scales with the aspect ratio. CRF 18 is near-visually-lossless, 23 is balanced, 28–32 shrinks files. Resolution above the source is not added for video. WebM raises CRF by 6 inside the encoder.</div>
      </div>
    );
  }
  if (cls === 'image') {
    return (
      <div className="col gap-12">
        <label className="field">
          <div className="range-head"><span className="label">IMAGE QUALITY</span><span className="range-value mono">{settings.imgQuality}</span></div>
          <input className="range" type="range" min={30} max={100} step={1} value={settings.imgQuality} onChange={(e) => onChange({ imgQuality: Number(e.target.value) })} disabled={disabled} />
        </label>
        <label className="field">
          <div className="range-head"><span className="label">MAX WIDTH</span><span className="range-value mono">{settings.maxWidth === 0 ? 'Original' : `${settings.maxWidth}px`}</span></div>
          <input className="range" type="range" min={0} max={3840} step={160} value={settings.maxWidth} onChange={(e) => onChange({ maxWidth: Number(e.target.value) })} disabled={disabled} />
        </label>
        <div className="field-hint">PNG ignores the quality slider (lossless). JPG flattens transparency to black; use PNG or WebP to keep alpha. Image resizing can enlarge the image; video resizing never does. Animated GIF → WebP keeps animation.</div>
      </div>
    );
  }
  if (cls === 'audio') {
    return (
      <div className="col gap-12">
        {target === 'mp3' ? (
          <div className="field">
            <span className="label">BITRATE (MP3)</span>
            <div className="segmented segmented-sm">
              {BITRATES.map((b) => (
                <button key={b} type="button" className={`segmented-item ${settings.bitrate === b ? 'active' : ''}`} onClick={() => onChange({ bitrate: b })} disabled={disabled}>{b}</button>
              ))}
            </div>
          </div>
        ) : (
          <div className="field-hint">
            {target === 'ogg' ? 'OGG uses fixed 160 kbps Opus. The MP3 bitrate selector is not used.' : 'WAV and FLAC are lossless and ignore the MP3 bitrate selector.'}
          </div>
        )}
        <label className="field">
          <div className="range-head"><span className="label">GAIN (VOLUME)</span><span className="range-value mono">{settings.audioGainDb > 0 ? '+' : ''}{settings.audioGainDb} dB</span></div>
          <input className="range" type="range" min={-12} max={12} step={1} value={settings.audioGainDb} onChange={(e) => onChange({ audioGainDb: Number(e.target.value) })} disabled={disabled} />
          <div className="field-hint">Applied by FFmpeg as a volume filter when it is not 0 dB. 0 dB keeps the source level. Positive values raise the level and can clip loud audio.</div>
        </label>
        <div className="field-hint">Video sources are converted to audio by extracting their audio track. Mute or silent videos produce a silent output file.</div>
      </div>
    );
  }
  return (
    <div className="col gap-12">
      <div className="field-hint">Subtitles are re-serialized between SRT and VTT. Cue text and timing are preserved. ASS styling is not kept.</div>
    </div>
  );
}

export default function Converter() {
  const { activeProjectId, activeProject } = useWorkspace();
  const { canWrite } = useAuth();
  const toast = useToast();
  const projectId = activeProjectId || '';

  const [files, setFiles] = useState<Asset[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [target, setTarget] = useState('mp4');

  const [videoPreset, setVideoPreset] = useState<VideoPreset>('medium');
  const [crf, setCrf] = useState(23);
  const [maxWidth, setMaxWidth] = useState(0);
  const [imgQuality, setImgQuality] = useState(86);
  const [bitrate, setBitrate] = useState('256k');
  const [gifFps, setGifFps] = useState(12);
  const [gifWidth, setGifWidth] = useState(560);
  const [gifDuration, setGifDuration] = useState(0);
  const [audioGainDb, setAudioGainDb] = useState(0);

  const [presets, setPresets] = useState<ConverterPreset[]>(() => loadSavedPresets());
  const [presetName, setPresetName] = useState('');

  const [running, setRunning] = useState(false);
  const runningRef = useRef(false);
  const [items, setItems] = useState<ConvItem[]>([]);
  const [summary, setSummary] = useState('');
  const [summaryOk, setSummaryOk] = useState(true);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTarget, setEditTarget] = useState('mp4');
  const [editSettings, setEditSettings] = useState<ConvSettings>({ ...DEFAULT_SETTINGS });

  const globalSettings = useMemo<ConvSettings>(() => ({
    videoPreset, crf, maxWidth, imgQuality, bitrate, gifFps, gifWidth, gifDuration, audioGainDb,
  }), [videoPreset, crf, maxWidth, imgQuality, bitrate, gifFps, gifWidth, gifDuration, audioGainDb]);

  // Batch controls update queued and skipped items that were not edited one by one.
  useEffect(() => {
    if (runningRef.current) return;
    setItems((prev) => {
      if (!prev.length) return prev;
      let changed = false;
      const next = prev.map((it) => {
        if (it.custom || (it.status !== 'queued' && it.status !== 'skipped')) return it;
        const ok = compatible(it.srcCls, target);
        const nextStatus: ItemStatus = ok ? 'queued' : 'skipped';
        const nextError = ok ? undefined : incompatMsg(it.srcCls, target);
        const sameSettings = JSON.stringify(it.settings) === JSON.stringify(globalSettings);
        if (it.target === target && it.status === nextStatus && sameSettings && it.error === nextError) return it;
        changed = true;
        return { ...it, target, settings: { ...globalSettings }, status: nextStatus, error: nextError, progress: 0, result: undefined };
      });
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, globalSettings]);

  const targetCls = classOfTarget(target);

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const g of TARGET_GROUPS) for (const i of g.items) map[i.fmt] = files.filter((f) => compatible(classOfAsset(f), i.fmt)).length;
    return map;
  }, [files]);

  const incompat = useMemo(() => files.filter((f) => !compatible(classOfAsset(f), target)), [files, target]);
  const sourceById = useMemo(() => Object.fromEntries(files.map((f) => [f.id, f])), [files]);
  const itemByAsset = useMemo(() => Object.fromEntries(items.map((it) => [it.assetId, it])), [items]);

  const queuedItems = items.filter((it) => it.status === 'queued');
  const queuedCount = queuedItems.length;
  const nextQueuedId = queuedItems[0]?.assetId || '';
  const doneCount = items.filter((it) => it.status === 'done').length;
  const failedCount = items.filter((it) => it.status === 'failed').length;
  const skippedCount = items.filter((it) => it.status === 'skipped').length;
  const finishedCount = doneCount + failedCount + skippedCount;
  const processedCount = items.filter((it) => ['done', 'failed', 'skipped'].includes(it.status)).length;
  const runningItem = items.find((it) => it.status === 'running');
  const overallPct = items.length ? Math.min(100, ((processedCount + (runningItem ? Math.max(0, Math.min(100, runningItem.progress)) / 100 : 0)) / items.length) * 100) : 0;
  const statusCounts: Record<ItemStatus, number> = {
    queued: queuedCount,
    running: runningItem ? 1 : 0,
    done: doneCount,
    failed: failedCount,
    skipped: skippedCount,
  };
  const warnRows = items
    .filter((it) => it.status === 'queued' || it.status === 'skipped')
    .flatMap((it) => itemWarnings(it).map((w) => ({ id: it.assetId, name: it.name, warning: w })));

  const persistPresets = (next: ConverterPreset[]) => {
    try { localStorage.setItem(PRESET_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
    setPresets(next);
  };

  const addFiles = (assets: Asset[]) => {
    if (!assets.length) return;
    setFiles((prev) => {
      const seen = new Set(prev.map((p) => p.id));
      const next = [...prev];
      for (const a of assets) { if (!seen.has(a.id)) { seen.add(a.id); next.push(a); } }
      return next;
    });
    setItems((prev) => {
      const seen = new Set(prev.map((p) => p.assetId));
      const next = [...prev];
      for (const a of assets) {
        if (seen.has(a.id)) continue;
        seen.add(a.id);
        next.push(makeItem(a, target, globalSettings));
      }
      return next;
    });
    setSummary('');
  };

  const removeFile = (id: string) => {
    if (running) return;
    setFiles((prev) => prev.filter((f) => f.id !== id));
    setItems((prev) => prev.filter((it) => it.assetId !== id));
    setEditingId((prev) => (prev === id ? null : prev));
    setSummary('');
  };

  const clearFiles = () => {
    if (running) return;
    setFiles([]);
    setItems([]);
    setEditingId(null);
    setSummary('');
  };

  const chooseTarget = (fmt: string) => {
    if (fmt === target || running) return;
    setTarget(fmt);
    setSummary('');
  };

  const patchGlobal = (patch: Partial<ConvSettings>) => {
    if (running) return;
    if (patch.videoPreset !== undefined) setVideoPreset(patch.videoPreset);
    if (patch.crf !== undefined) setCrf(patch.crf);
    if (patch.maxWidth !== undefined) setMaxWidth(patch.maxWidth);
    if (patch.imgQuality !== undefined) setImgQuality(patch.imgQuality);
    if (patch.bitrate !== undefined) setBitrate(patch.bitrate);
    if (patch.gifFps !== undefined) setGifFps(patch.gifFps);
    if (patch.gifWidth !== undefined) setGifWidth(patch.gifWidth);
    if (patch.gifDuration !== undefined) setGifDuration(patch.gifDuration);
    if (patch.audioGainDb !== undefined) setAudioGainDb(patch.audioGainDb);
    setSummary('');
  };

  const applyConfig = (fmt: string, patch: Partial<ConvSettings>) => {
    if (running) return;
    const merged = normalizeSettings({ ...globalSettings, ...patch }, globalSettings);
    setTarget(fmt);
    setVideoPreset(merged.videoPreset);
    setCrf(merged.crf);
    setMaxWidth(merged.maxWidth);
    setImgQuality(merged.imgQuality);
    setBitrate(merged.bitrate);
    setGifFps(merged.gifFps);
    setGifWidth(merged.gifWidth);
    setGifDuration(merged.gifDuration);
    setAudioGainDb(merged.audioGainDb);
    setSummary('');
    setEditingId(null);
  };

  const applyCompressVideo = () => {
    applyConfig('mp4', { crf: 28, videoPreset: 'medium', maxWidth: 1280 });
    toast.info('Video compression preset ready: MP4, CRF 28, width capped at 1280px.');
  };
  const applyOptimizeImage = () => {
    applyConfig('webp', { imgQuality: 82, maxWidth: 0 });
    toast.info('Image optimization preset ready: WebP quality 82.');
  };
  const applyExtractAudio = () => {
    applyConfig('mp3', { bitrate: '320k' });
    toast.info('Audio extraction preset ready: MP3 at 320 kbps.');
  };

  const savePreset = () => {
    const name = presetName.trim().slice(0, 40);
    if (!name) { toast.error('Type a preset name first.'); return; }
    const existing = presets.find((p) => p.name.toLowerCase() === name.toLowerCase());
    const item: ConverterPreset = { id: existing?.id || `pc_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, target, settings: { ...globalSettings } };
    const next = existing ? presets.map((p) => (p.id === existing.id ? item : p)) : [item, ...presets].slice(0, 24);
    persistPresets(next);
    setPresetName('');
    toast.success(existing ? `Preset "${name}" updated.` : `Preset "${name}" saved in this browser.`);
  };

  const applySavedPreset = (p: ConverterPreset) => {
    applyConfig(p.target, p.settings);
    toast.info(`Preset "${p.name}" applied: ${TARGET_INFO[p.target]?.label || p.target.toUpperCase()}.`);
  };

  const deletePreset = (p: ConverterPreset) => {
    persistPresets(presets.filter((x) => x.id !== p.id));
    toast.info(`Preset "${p.name}" deleted.`);
  };

  const startEdit = (it: ConvItem) => {
    if (running || !['queued', 'skipped', 'failed'].includes(it.status)) return;
    setEditingId(it.assetId);
    setEditTarget(it.target);
    setEditSettings({ ...it.settings });
  };

  const saveEdit = (it: ConvItem) => {
    if (running) return;
    const settings = normalizeSettings(editSettings, DEFAULT_SETTINGS);
    const ok = compatible(it.srcCls, editTarget);
    setItems((prev) => prev.map((x) => (x.assetId === it.assetId ? {
      ...x,
      target: editTarget,
      settings,
      custom: true,
      status: ok ? 'queued' : 'skipped',
      error: ok ? undefined : incompatMsg(it.srcCls, editTarget),
      progress: 0,
      result: undefined,
    } : x)));
    setEditingId(null);
    setSummary('');
    if (ok) toast.success(`${it.name} queued for ${editTarget.toUpperCase()}. Press Convert to run it.`);
    else toast.error(`${it.name} cannot convert to ${editTarget.toUpperCase()}. The item is marked skipped.`);
  };

  const copySettingsToAll = (source: ConvItem, sourceTarget: string = source.target, rawSettings: ConvSettings = source.settings) => {
    if (running) return;
    const settings = normalizeSettings(rawSettings, DEFAULT_SETTINGS);
    const changed = items.filter((it) => it.assetId !== source.assetId && it.status !== 'done' && it.status !== 'running').length;
    applyConfig(sourceTarget, settings);
    setItems((prev) => prev.map((it) => {
      if (it.status === 'done' || it.status === 'running') return it;
      const ok = compatible(it.srcCls, sourceTarget);
      return {
        ...it,
        target: sourceTarget,
        settings: { ...settings },
        custom: false,
        status: ok ? 'queued' : 'skipped',
        error: ok ? undefined : incompatMsg(it.srcCls, sourceTarget),
        progress: 0,
        result: undefined,
      };
    }));
    setEditingId(null);
    setSummary('');
    toast.success(changed > 0
      ? `Copied ${sourceTarget.toUpperCase()} settings to ${changed} unfinished item${changed === 1 ? '' : 's'}.`
      : 'These settings are now the batch defaults and apply to new files.');
  };

  const moveItem = (id: string, dir: -1 | 1) => {
    if (running) return;
    setItems((prev) => {
      const i = prev.findIndex((x) => x.assetId === id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= prev.length) return prev;
      const next = [...prev];
      [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  };

  const requeueItem = (id: string) => {
    if (running) return;
    const found = items.find((x) => x.assetId === id);
    if (!found || !['failed', 'done'].includes(found.status)) return;
    const ok = compatible(found.srcCls, found.target);
    setItems((prev) => prev.map((it) => (it.assetId === id ? {
      ...it,
      status: ok ? 'queued' : 'skipped',
      error: ok ? undefined : incompatMsg(it.srcCls, it.target),
      progress: 0,
      result: undefined,
    } : it)));
    setEditingId((prev) => (prev === id ? null : prev));
    setSummary('');
    toast.info(`${found.name} returned to the queue. Press Convert to run it.`);
  };

  const retryFailed = () => {
    if (running) return;
    const failed = items.filter((it) => it.status === 'failed');
    if (!failed.length) return;
    setItems((prev) => prev.map((it) => {
      if (it.status !== 'failed') return it;
      const ok = compatible(it.srcCls, it.target);
      return { ...it, status: ok ? 'queued' : 'skipped', error: ok ? undefined : incompatMsg(it.srcCls, it.target), progress: 0, result: undefined };
    }));
    setSummary('');
    toast.info(`${failed.length} failed item${failed.length === 1 ? '' : 's'} returned to the queue. Press Convert to run.`);
  };

  const clearFinished = () => {
    if (running) return;
    const ids = new Set(items.filter((it) => ['done', 'failed', 'skipped'].includes(it.status)).map((it) => it.assetId));
    if (!ids.size) return;
    setItems((prev) => prev.filter((it) => !ids.has(it.assetId)));
    setFiles((prev) => prev.filter((f) => !ids.has(f.id)));
    setEditingId((prev) => (prev && ids.has(prev) ? null : prev));
    setSummary('');
    toast.info(`${ids.size} finished item${ids.size === 1 ? '' : 's'} removed from the queue. The converted files stay in the library.`);
  };

  const runBatch = async () => {
    if (!canWrite) { toast.error('Your role cannot convert files.'); return; }
    if (running) return;
    const snapshot = items.filter((it) => it.status === 'queued').map((it) => ({ ...it, settings: { ...it.settings } }));
    if (!snapshot.length) {
      toast.error(items.some((it) => it.status === 'skipped') ? 'No queued items are compatible. Edit an item target or choose another format.' : 'Add at least one compatible file.');
      return;
    }
    const skippedBefore = items.filter((it) => it.status === 'skipped').length;
    runningRef.current = true;
    setRunning(true);
    setEditingId(null);
    setSummary('');
    let okCount = 0;
    let failCount = 0;
    let skipRun = 0;
    for (const it of snapshot) {
      if (!compatible(it.srcCls, it.target)) {
        skipRun++;
        setItems((prev) => prev.map((x) => (x.assetId === it.assetId && x.status === 'queued' ? { ...x, status: 'skipped', error: incompatMsg(it.srcCls, it.target) } : x)));
        continue;
      }
      setItems((prev) => prev.map((x) => (x.assetId === it.assetId ? { ...x, status: 'running', progress: 0, error: undefined, result: undefined } : x)));
      const op = it.srcCls === 'video' && classOfTarget(it.target) === 'audio' ? 'extract_audio' : undefined;
      try {
        const done = await runJob('convert', {
          assetId: it.assetId,
          target: it.target,
          params: buildParamsFor(it.target, it.srcCls, it.settings),
          ...(op ? { op } : {}),
          label: `Convert ${it.name} to ${it.target.toUpperCase()}`,
          projectId: projectId || undefined,
        }, (j) => {
          const pct = Math.max(0, Math.min(100, Number(j.progress) || 0));
          setItems((prev) => prev.map((x) => (x.assetId === it.assetId && x.status === 'running' ? { ...x, progress: pct } : x)));
        });
        const asset: Asset | undefined = done.asset || done.output?.asset;
        if (!asset) throw new Error('The conversion finished without an output asset.');
        okCount++;
        setItems((prev) => prev.map((x) => (x.assetId === it.assetId ? { ...x, status: 'done', progress: 100, result: asset, error: undefined } : x)));
      } catch (e: any) {
        failCount++;
        setItems((prev) => prev.map((x) => (x.assetId === it.assetId ? { ...x, status: 'failed', error: e?.message || 'Conversion failed.' } : x)));
      }
    }
    runningRef.current = false;
    setRunning(false);
    const skipped = skippedBefore + skipRun;
    const msg = `${okCount} file${okCount === 1 ? '' : 's'} converted${failCount ? `, ${failCount} failed` : ''}${skipped ? `, ${skipped} skipped` : ''}.`;
    setSummaryOk(okCount > 0);
    setSummary(msg);
    if (okCount > 0 && failCount === 0) toast.success(msg);
    else if (okCount > 0) toast.info(msg);
    else toast.error(msg);
  };

  const paramSummary = useMemo(() => {
    if (target === 'gif') {
      const imageOnly = files.length > 0 && files.every((f) => classOfAsset(f) === 'image');
      if (imageOnly) return `GIF · ${Math.min(640, gifWidth)}px wide · fixed 1.5 s at 10 fps for still images`;
      return `GIF · ${gifFps} fps · ${gifWidth}px wide${gifDuration ? ` · ${gifDuration}s range` : ' · full length'}`;
    }
    const cls = classOfTarget(target);
    if (cls === 'video') return `${TARGET_INFO[target]?.label} · CRF ${crf} (${crf <= 19 ? 'high quality' : crf <= 25 ? 'balanced' : 'small file'}) · ${maxWidth > 0 ? `max ${maxWidth}px wide` : 'original resolution'}`;
    if (cls === 'image') return `${TARGET_INFO[target]?.label} · quality ${imgQuality}${target === 'png' ? ' (ignored: PNG is lossless)' : ''}${maxWidth > 0 ? ` · max ${maxWidth}px wide` : ''}`;
    if (cls === 'audio') {
      const rate = target === 'mp3' ? bitrate : target === 'ogg' ? 'fixed 160 kbps Opus' : 'lossless';
      const gain = audioGainDb !== 0 ? ` · gain ${audioGainDb > 0 ? '+' : ''}${audioGainDb} dB` : ' · no gain change';
      return `${TARGET_INFO[target]?.label} · ${rate}${gain}`;
    }
    return `${TARGET_INFO[target]?.label} · timing preserved`;
  }, [target, files, crf, maxWidth, imgQuality, bitrate, gifFps, gifWidth, gifDuration, videoPreset, audioGainDb]);

  const queuedLabel = `${queuedCount} file${queuedCount === 1 ? '' : 's'}`;
  const draftCompatible = editingId ? (() => {
    const it = items.find((x) => x.assetId === editingId);
    return it ? compatible(it.srcCls, editTarget) : true;
  })() : true;

  return (
    <div className="page conv-page">
      <PageHeader
        eyebrow="AUTOMATE · MEDIA CONVERTER"
        title="Media Converter"
        icon={<RefreshCw size={20} />}
        subtitle="Batch-convert video, audio, image, GIF and subtitle files locally with FFmpeg and Sharp. Build a queue, tune each item, run preflight and save every result to the Asset Library."
        actions={
          <>
            <Badge tone="green" dot>FFmpeg + Sharp</Badge>
            <Link to="/gif" className="btn"><Sparkles size={15} />GIF Studio</Link>
            <Link to="/renders" className="btn"><MonitorPlay size={15} />Render Center</Link>
          </>
        }
      />

      <div className="studio-layout studio-layout-left-wide">
        {/* Files */}
        <aside className="studio-panel conv-files-panel">
          <div className="studio-panel-title">
            <span><Layers size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Source files</span>
            <span className="eyebrow">{files.length} SELECTED</span>
          </div>
          <div className="tool-row">
            <button className="btn btn-soft btn-sm" onClick={() => setPickerOpen(true)} disabled={running || !canWrite}><Plus size={14} />Add files</button>
            {files.length > 0 && <button className="btn btn-sm btn-ghost" onClick={clearFiles} disabled={running}>Clear all</button>}
          </div>

          {files.length === 0 ? (
            <EmptyState
              icon={<RefreshCw size={22} />}
              title="No files yet"
              text="Pick one or more files from the library, or upload new ones. Every file gets its own queue item with its own target format and settings."
              action={<button className="btn btn-primary btn-sm" onClick={() => setPickerOpen(true)} disabled={!canWrite}><Plus size={14} />Choose files</button>}
            />
          ) : (
            <div className="conv-file-list">
              {files.map((f) => {
                const cls = classOfAsset(f);
                const Icon = FILE_ICON[cls];
                const qItem = itemByAsset[f.id];
                const effectiveTarget = qItem?.target || target;
                const ok = compatible(cls, effectiveTarget);
                return (
                  <div key={f.id} className={`conv-file-card ${ok ? '' : 'conv-file-incompat'}`}>
                    <AssetThumb asset={f} className="conv-file-thumb" />
                    <div className="grow">
                      <div className="conv-file-name truncate" title={f.name}>{f.name}</div>
                      <div className="mono-small">{kindLabel(f.kind)} · {f.ext?.toUpperCase()} · {formatBytes(f.size)}</div>
                      <div className="conv-file-flags">
                        <span className="conv-cls-tag"><Icon size={11} />{cls}</span>
                        {ok ? <span className="conv-compat-ok"><Check size={11} />{effectiveTarget.toUpperCase()} ready</span> : <span className="conv-compat-no"><X size={11} />not to {effectiveTarget.toUpperCase()}</span>}
                      </div>
                    </div>
                    <button className="btn btn-sm btn-ghost btn-icon" onClick={() => removeFile(f.id)} disabled={running} aria-label={`Remove ${f.name}`}><X size={14} /></button>
                  </div>
                );
              })}
            </div>
          )}

          <div className="conv-scope field-hint">
            Output project: {activeProject ? <strong>{activeProject.name}</strong> : 'shared library (no active project)'}. Change the active project in the top bar.
          </div>
        </aside>

        {/* Target + quality */}
        <div className="col gap-14" style={{ minWidth: 0 }}>
          <div className="conv-setup-grid">
            <section className="studio-panel">
              <div className="studio-panel-title"><span>Target format</span>{target && <Badge tone={counts[target] ? 'green' : 'neutral'}>{TARGET_INFO[target]?.label}</Badge>}</div>
              {TARGET_GROUPS.map((g) => (
                <div key={g.group} className="conv-target-group">
                  <div className="label">{g.group}</div>
                  <div className="conv-target-grid">
                    {g.items.map((t) => {
                      const n = counts[t.fmt] || 0;
                      const disabled = files.length > 0 && n === 0;
                      return (
                        <button
                          key={t.fmt}
                          type="button"
                          className={`conv-target-btn ${target === t.fmt ? 'active' : ''}`}
                          onClick={() => chooseTarget(t.fmt)}
                          disabled={disabled || running}
                          title={disabled ? `None of the selected files can convert to ${t.label}. ${t.hint}.` : `${t.hint}${files.length ? ` — works with ${n} of ${files.length} selected file${files.length === 1 ? '' : 's'}` : ''}`}
                        >
                          <strong>{t.label}</strong>
                          <span>{t.hint}</span>
                          {files.length > 0 && <em className="mono-small">{n}/{files.length}</em>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div className="field-hint mt-8">{TARGET_INFO[target]?.hint}. This sets the batch default for queued items that were not edited one by one.</div>
            </section>

            <section className="studio-panel">
              <div className="studio-panel-title"><span>Quality &amp; size</span><span className="eyebrow">LOCAL ENCODE</span></div>

              <div className="conv-preset-row">
                <button type="button" className="btn btn-sm" onClick={applyCompressVideo} disabled={running}><Film size={13} />Compress video</button>
                <button type="button" className="btn btn-sm" onClick={applyOptimizeImage} disabled={running}><ImageIcon size={13} />Optimize image</button>
                <button type="button" className="btn btn-sm" onClick={applyExtractAudio} disabled={running}><Music size={13} />Extract MP3</button>
              </div>

              <div className="pc-preset-block">
                <div className="label">SAVED PRESETS</div>
                <div className="pc-preset-save">
                  <input
                    className="input input-sm"
                    value={presetName}
                    onChange={(e) => setPresetName(e.target.value)}
                    placeholder="Name this preset…"
                    maxLength={40}
                    aria-label="Custom preset name"
                    onKeyDown={(e) => { if (e.key === 'Enter') savePreset(); }}
                  />
                  <button type="button" className="btn btn-sm" onClick={savePreset} disabled={!presetName.trim()}><Save size={13} />Save preset</button>
                </div>
                {presets.length > 0 ? (
                  <div className="pc-preset-list">
                    {presets.map((p) => (
                      <div className="pc-preset-chip" key={p.id}>
                        <button type="button" onClick={() => applySavedPreset(p)} disabled={running} title={`Apply ${p.name}: ${TARGET_INFO[p.target]?.label || p.target.toUpperCase()}`}>
                          <span>{p.name}</span>
                          <span className="pc-preset-sub">{TARGET_INFO[p.target]?.label || p.target.toUpperCase()}</span>
                        </button>
                        <button type="button" onClick={() => deletePreset(p)} aria-label={`Delete preset ${p.name}`} title="Delete preset"><X size={12} /></button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="field-hint">Save the current target and settings to reuse them later. Presets are stored in this browser.</div>
                )}
                <div className="field-hint">Batch controls update queued items that were not edited one by one. Use Edit on a queue item for custom settings.</div>
              </div>

              <SettingsFields target={target} settings={globalSettings} onChange={patchGlobal} disabled={running} />

              <div className="conv-param-summary">
                <Info size={13} />
                <span>{paramSummary}</span>
              </div>
            </section>
          </div>

          {/* Run + results */}
          <section className="studio-panel conv-run-panel">
            <div className="conv-run-bar">
              <div className="grow">
                <div className="fs-14 fw-600">
                  {files.length === 0 ? 'Add files to begin' : queuedCount > 0 ? `Convert ${queuedLabel} in queue order` : items.length > 0 ? 'Nothing queued' : `Convert ${files.length} file${files.length === 1 ? '' : 's'}`}
                </div>
                <div className="field-hint">
                  {files.length === 0 ? 'Add files to build a conversion queue. Each file keeps its own target format and settings.' : queuedCount === 0 && skippedCount > 0 ? `${skippedCount} item${skippedCount === 1 ? '' : 's'} cannot use the current target. Edit an item or pick another target format.` : queuedCount > 0 ? 'Each queued item uses its own target and settings. Jobs run one at a time in queue order and save to the library.' : `${finishedCount} item${finishedCount === 1 ? ' is' : 's are'} finished. Retry failed items, edit a queued item or clear finished rows.`}
                </div>
                {items.length > 0 && (
                  <div className="pc-counts">
                    {(['queued', 'running', 'done', 'failed', 'skipped'] as ItemStatus[]).map((st) => (
                      <span key={st} className={`pc-count pc-count-${st}`}>{statusCounts[st]} {STATUS_LABEL[st]}</span>
                    ))}
                  </div>
                )}
              </div>
              <div className="pc-run-actions">
                <button className="btn btn-primary" onClick={runBatch} disabled={!canWrite || running || queuedCount === 0}>
                  {running ? <Spinner size={15} /> : <RefreshCw size={15} />}
                  {running ? `Converting ${processedCount}/${items.length}…` : queuedCount > 0 ? `Convert ${queuedCount} file${queuedCount === 1 ? '' : 's'}` : 'Convert'}
                </button>
                {!running && (failedCount > 0 || finishedCount > 0) && (
                  <div className="pc-run-subactions">
                    {failedCount > 0 && <button type="button" className="btn btn-sm" onClick={retryFailed}><RotateCcw size={13} />Retry failed ({failedCount})</button>}
                    {finishedCount > 0 && <button type="button" className="btn btn-sm btn-ghost" onClick={clearFinished} title="Remove finished, failed and skipped rows from the queue and source list. Library files stay."><X size={13} />Clear finished ({finishedCount})</button>}
                  </div>
                )}
              </div>
            </div>

            {!canWrite && <div className="inline-error"><AlertTriangle size={14} /><span>Your role can view conversions but cannot start them.</span></div>}

            {items.length === 0 && files.length > 0 && (
              <div className="inline-error"><AlertTriangle size={14} /><span>No queue items were created for these files. Remove them and add them again.</span></div>
            )}

            {items.length > 0 && (
              <div className="pc-preflight">
                <div className="pc-preflight-title">
                  <strong><AlertTriangle size={13} />Preflight</strong>
                  <span className="mono-small">{queuedCount} ready · {skippedCount} skipped · {failedCount} failed · {doneCount} done</span>
                </div>
                {items.filter((it) => it.status === 'skipped').slice(0, 4).map((it) => (
                  <div className="pc-warn" key={`skip-${it.assetId}`}><AlertTriangle size={12} /><span><strong>{it.name}:</strong> {it.error || `Cannot convert to ${it.target.toUpperCase()}.`} Edit this item or change the target format.</span></div>
                ))}
                {skippedCount > 4 && <div className="field-hint">+{skippedCount - 4} more skipped item{skippedCount - 4 === 1 ? '' : 's'}.</div>}
                {warnRows.slice(0, 4).map((row) => (
                  <div className="pc-warn" key={`${row.id}-${row.warning}`}><Info size={12} /><span><strong>{row.name}:</strong> {row.warning}</span></div>
                ))}
                {warnRows.length > 4 && <div className="field-hint">+{warnRows.length - 4} more note{warnRows.length - 4 === 1 ? '' : 's'}.</div>}
                {queuedCount > 0 && skippedCount === 0 && warnRows.length === 0 && (
                  <div className="pc-preflight-ok"><Check size={12} /><span>All {queuedCount} queued item{queuedCount === 1 ? '' : 's'} pass validation.</span></div>
                )}
                {queuedCount === 0 && skippedCount === 0 && failedCount === 0 && doneCount === 0 && (
                  <div className="field-hint">No queued items yet. Add files to run preflight.</div>
                )}
              </div>
            )}

            {running && items.length > 0 && (
              <div className="conv-overall">
                <ProgressBar value={overallPct} showLabel />
                <span className="mono-small">{processedCount} of {items.length} finished{runningItem ? ` · converting ${runningItem.name}` : ''}</span>
              </div>
            )}

            {summary && (
              <div className={summaryOk ? 'inline-success' : 'inline-error'}>
                <Check size={14} /><span>{summary} Results are saved in the Asset Library{activeProject ? ` under “${activeProject.name}”` : ''}.</span>
              </div>
            )}

            {items.length > 0 && (
              <div className="conv-results">
                {items.map((it, idx) => {
                  const src = sourceById[it.assetId];
                  const isEditing = editingId === it.assetId;
                  const canEdit = !running && (it.status === 'queued' || it.status === 'skipped' || it.status === 'failed');
                  const canMove = !running && it.status !== 'running';
                  const warnings = (it.status === 'queued' || it.status === 'skipped' || it.status === 'failed') ? itemWarnings(it) : [];
                  const detail = it.result ? assetDetail(it.result) : '';
                  return (
                    <div key={it.assetId} className={`conv-result-card conv-result-${it.status}`}>
                      <div className="conv-result-thumb">
                        <AssetThumb asset={it.result || src} className="conv-result-thumb-img" showKind />
                      </div>
                      <div className="conv-result-body">
                        <div className="conv-result-top">
                          <div className="grow" style={{ minWidth: 0 }}>
                            <div className="conv-result-name truncate" title={it.name}>{it.name}</div>
                            <div className="mono-small">
                              {it.srcCls.toUpperCase()} <ChevronRight size={10} style={{ verticalAlign: '-1px' }} /> {it.target.toUpperCase()}
                              {src ? ` · was ${formatBytes(src.size)}` : ''}
                              {it.result ? ` · now ${formatBytes(it.result.size)}` : ''}
                              {it.custom ? ' · custom settings' : ''}
                              {it.assetId === nextQueuedId ? ' · next' : ''}
                            </div>
                          </div>
                          {it.status === 'queued' && <Badge>Queued</Badge>}
                          {it.status === 'running' && <Badge tone="blue" dot>Converting</Badge>}
                          {it.status === 'done' && <Badge tone="green" dot>Done</Badge>}
                          {it.status === 'failed' && <Badge tone="red" dot>Failed</Badge>}
                          {it.status === 'skipped' && <Badge tone="amber">Skipped</Badge>}
                        </div>

                        {(it.status === 'running' || it.status === 'queued') && (
                          <ProgressBar value={it.progress || 0} showLabel={it.status === 'running'} tone={it.status === 'queued' ? 'amber' : 'green'} />
                        )}
                        {it.status === 'failed' && <div className="inline-error"><AlertTriangle size={13} /><span>{it.error || 'Conversion failed.'}</span></div>}
                        {it.status === 'skipped' && <div className="field-hint">{it.error}</div>}
                        {warnings.length > 0 && (
                          <div className="pc-item-warn">
                            {warnings.slice(0, 2).map((w) => <div className="pc-warn" key={w}><Info size={11} /><span>{w}</span></div>)}
                            {warnings.length > 2 && <div className="field-hint">+{warnings.length - 2} more note{warnings.length - 2 === 1 ? '' : 's'} in preflight.</div>}
                          </div>
                        )}

                        {it.status === 'done' && it.result && (
                          <>
                            {detail && <div className="pc-output-meta"><span>OUTPUT</span> {it.result.name} · {detail}</div>}
                            <div className="conv-result-actions">
                              <span className="conv-saved-tag"><Check size={12} />Saved to library</span>
                              <a className="btn btn-sm btn-primary" href={`/api/assets/${it.result.id}/download`}><Download size={13} />Download</a>
                              <Link className="btn btn-sm" to="/media"><ExternalLink size={13} />Open in Media</Link>
                              <a className="btn btn-sm btn-ghost" href={it.result.fileUrl} target="_blank" rel="noreferrer">Preview</a>
                            </div>
                          </>
                        )}

                        {isEditing ? (
                          <div className="pc-edit-panel">
                            <div className="pc-edit-head"><strong>Queue item settings</strong><span className="mono-small">{it.name}</span></div>
                            <div className="form-grid">
                              <label className="field">
                                <span className="label">TARGET FORMAT</span>
                                <select className="select input-sm" value={editTarget} onChange={(e) => setEditTarget(e.target.value)}>
                                  {TARGET_GROUPS.map((g) => (
                                    <optgroup key={g.group} label={g.group}>
                                      {g.items.map((t) => <option key={t.fmt} value={t.fmt}>{t.label} — {t.hint}</option>)}
                                    </optgroup>
                                  ))}
                                </select>
                              </label>
                              <div className="field">
                                <span className="label">SOURCE TYPE</span>
                                <div className="fs-12 muted" style={{ paddingTop: 8 }}>{it.srcCls} · {TARGET_INFO[editTarget]?.label || editTarget.toUpperCase()}</div>
                              </div>
                            </div>
                            {!draftCompatible && (
                              <div className="inline-error"><AlertTriangle size={13} /><span>A {it.srcCls} file cannot convert to {editTarget.toUpperCase()} here. Saving keeps the item skipped.</span></div>
                            )}
                            <SettingsFields
                              target={editTarget}
                              srcCls={it.srcCls}
                              settings={editSettings}
                              onChange={(patch) => setEditSettings((s) => ({ ...s, ...patch }))}
                            />
                            <div className="pc-edit-actions">
                              <button type="button" className="btn btn-sm btn-primary" onClick={() => saveEdit(it)}><Check size={13} />Apply to item</button>
                              <button type="button" className="btn btn-sm" onClick={() => setEditingId(null)}><X size={13} />Cancel</button>
                              <button type="button" className="btn btn-sm btn-ghost" onClick={() => copySettingsToAll(it, editTarget, editSettings)} title="Copy this target and these settings to every unfinished item"><Copy size={13} />Copy settings to all</button>
                            </div>
                          </div>
                        ) : (
                          <div className="pc-item-tools">
                            {canMove && (
                              <>
                                <button type="button" className="pc-tool-btn pc-icon" onClick={() => moveItem(it.assetId, -1)} disabled={idx === 0} aria-label={`Move ${it.name} up`} title="Move up in queue"><ArrowUp size={12} /></button>
                                <button type="button" className="pc-tool-btn pc-icon" onClick={() => moveItem(it.assetId, 1)} disabled={idx === items.length - 1} aria-label={`Move ${it.name} down`} title="Move down in queue"><ArrowDown size={12} /></button>
                              </>
                            )}
                            {canEdit && (
                              <button type="button" className="pc-tool-btn" onClick={() => startEdit(it)} title="Edit this item's target format and settings before running"><Pencil size={12} />Edit item</button>
                            )}
                            {it.status === 'failed' && !running && (
                              <button type="button" className="pc-tool-btn" onClick={() => requeueItem(it.assetId)}><RotateCcw size={12} />Retry</button>
                            )}
                            {it.status === 'done' && !running && (
                              <button type="button" className="pc-tool-btn" onClick={() => requeueItem(it.assetId)} title="Return this item to the queue with the same settings"><RotateCcw size={12} />Convert again</button>
                            )}
                            {it.status === 'done' && !running && (
                              <button type="button" className="pc-tool-btn" onClick={() => copySettingsToAll(it)} title="Copy this item's target and settings to every unfinished item"><Copy size={12} />Copy settings to all</button>
                            )}
                            {!running && (
                              <button type="button" className="pc-tool-btn pc-danger" onClick={() => removeFile(it.assetId)} title="Remove from queue and source list"><X size={12} />Remove</button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <InfoNote tone="neutral" icon={<Info size={15} />}>
            <strong>Not offered here:</strong> 3D model conversion (GLB, FBX, OBJ, USDZ) and creative-project format conversion. Those need Blender, which is not installed or configured on this computer. Use <Link to="/animation" className="accent">3D &amp; Animation</Link> for GLB export. Files larger than 750 MB cannot be uploaded through the browser; place them in the uploads folder on the server instead.
          </InfoNote>
        </div>
      </div>

      <AssetPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={addFiles}
        kinds={['video', 'audio', 'image', 'gif', 'subtitle']}
        multiple
        title="Add files to convert"
        projectId={projectId || null}
      />
    </div>
  );
}
