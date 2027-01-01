import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AudioLines, Upload, Library, Scissors, Sparkles, Eraser, SlidersHorizontal, Mic, Square, Volume2, RotateCcw, Gauge, Waves,
  Info, Download, RefreshCw, FileAudio, ArrowRight, CheckCircle2, X, Plus, Trash2, ArrowUp, ArrowDown, Repeat, ListPlus,
  ZoomIn, ZoomOut, Maximize2, Power, ArrowLeftRight, Save,
} from 'lucide-react';
import { PageHeader, Badge, Tabs, RangeField, Spinner, InfoNote, EmptyState, AssetPicker, ProgressBar, cx } from '../components/ui';
import { api, uploadAsset, runJob, fmtTime, formatBytes, timeAgo } from '../lib/api';
import { useAuth, useWorkspace, useToast } from '../lib/store';
import type { Asset } from '../lib/types';
import { micAudioConstraints } from '../lib/devices';
import '../styles/audio.css';
import '../styles/audio-pro.css';

type OpDef = { op: string; label: string; desc: string; icon: any };
type OpGroup = 'edit' | 'clean' | 'shape';
type TabId = OpGroup | 'sfx' | 'record' | 'rack';

const EDIT_OPS: OpDef[] = [
  { op: 'trim', label: 'Trim', desc: 'Cut the audio to a start and end point.', icon: Scissors },
  { op: 'fade', label: 'Fade', desc: 'Add a fade in and a fade out.', icon: Waves },
  { op: 'speed', label: 'Speed', desc: 'Stretch or shrink time, 0.5× to 2×.', icon: Gauge },
  { op: 'reverse', label: 'Reverse', desc: 'Play the audio backwards.', icon: RotateCcw },
  { op: 'stereo', label: 'Stereo widen', desc: 'Widen the stereo image.', icon: Volume2 },
];
const CLEAN_OPS: OpDef[] = [
  { op: 'normalize', label: 'Normalize', desc: 'Loudness normalize to −16 LUFS.', icon: Volume2 },
  { op: 'denoise', label: 'Denoise', desc: 'Reduce hiss and steady room noise.', icon: Eraser },
  { op: 'voice', label: 'Voice focus', desc: 'Filter, denoise and compress speech.', icon: Mic },
];
const SHAPE_OPS: OpDef[] = [
  { op: 'tone', label: 'Tone / EQ', desc: 'Boost or cut bass and treble.', icon: SlidersHorizontal },
  { op: 'compressor', label: 'Compressor', desc: 'Even out the dynamic range.', icon: AudioLines },
  { op: 'pitch', label: 'Pitch shift', desc: 'Shift pitch by semitones.', icon: Sparkles },
  { op: 'reverb', label: 'Reverb', desc: 'Add echo and a reverb tail.', icon: Waves },
];
const OP_LABELS: Record<string, string> = {
  trim: 'Trim', fade: 'Fade', speed: 'Speed change', reverse: 'Reverse', stereo: 'Stereo widen', normalize: 'Normalize',
  denoise: 'Denoise', voice: 'Voice focus', tone: 'Tone shaping', compressor: 'Compression', pitch: 'Pitch shift', reverb: 'Reverb',
};
type RackParamDef = { key: string; label: string; min: number; max: number; step: number; default: number; suffix?: string };
type RackSelectDef = { key: string; label: string; options: { value: string; label: string }[]; default: string };
type RackOpDef = { op: string; label: string; desc: string; icon: any; params: RackParamDef[]; select?: RackSelectDef };
type RackItem = { id: string; op: string; params: Record<string, any> };

const RACK_OPS: RackOpDef[] = [
  { op: 'eq3', label: '3-band EQ', desc: 'Boost or cut lows, mids and highs.', icon: SlidersHorizontal, params: [
    { key: 'low', label: 'Low (110 Hz)', min: -15, max: 15, step: 1, default: 0, suffix: ' dB' },
    { key: 'mid', label: 'Mid (1 kHz)', min: -15, max: 15, step: 1, default: 0, suffix: ' dB' },
    { key: 'high', label: 'High (3.5 kHz)', min: -15, max: 15, step: 1, default: 0, suffix: ' dB' },
  ] },
  { op: 'filter', label: 'Low / high-pass', desc: 'Cut rumble with a high-pass, or soften highs with a low-pass.', icon: Gauge, params: [
    { key: 'freq', label: 'Cutoff', min: 20, max: 16000, step: 10, default: 80, suffix: ' Hz' },
  ], select: { key: 'type', label: 'Type', options: [{ value: 'highpass', label: 'High-pass (cut lows)' }, { value: 'lowpass', label: 'Low-pass (cut highs)' }], default: 'highpass' } },
  { op: 'compressor', label: 'Compressor', desc: 'Even out the dynamic range (4:1).', icon: AudioLines, params: [] },
  { op: 'limiter', label: 'Limiter', desc: 'Hold peaks below the ceiling.', icon: Volume2, params: [
    { key: 'level', label: 'Ceiling', min: 0.5, max: 1, step: 0.01, default: 0.95, suffix: ' ×' },
  ] },
  { op: 'gain', label: 'Gain', desc: 'Raise or lower the level in dB.', icon: Volume2, params: [
    { key: 'db', label: 'Gain', min: -24, max: 24, step: 0.5, default: 0, suffix: ' dB' },
  ] },
  { op: 'delay', label: 'Delay / echo', desc: 'Slap-back echo with feedback.', icon: Waves, params: [
    { key: 'time', label: 'Delay time', min: 40, max: 900, step: 10, default: 260, suffix: ' ms' },
    { key: 'feedback', label: 'Feedback', min: 0, max: 0.8, step: 0.05, default: 0.3 },
    { key: 'mix', label: 'Mix', min: 0, max: 0.9, step: 0.05, default: 0.35 },
  ] },
  { op: 'chorus', label: 'Chorus', desc: 'Thicken with a moving detuned copy.', icon: Waves, params: [
    { key: 'rate', label: 'Rate', min: 0.1, max: 5, step: 0.1, default: 0.8, suffix: ' Hz' },
    { key: 'depth', label: 'Depth', min: 0, max: 1, step: 0.05, default: 0.5 },
    { key: 'mix', label: 'Mix', min: 0, max: 1, step: 0.05, default: 0.5 },
  ] },
  { op: 'flanger', label: 'Flanger', desc: 'Jet sweep effect.', icon: Waves, params: [] },
  { op: 'phaser', label: 'Phaser', desc: 'Swirling phase shift.', icon: Waves, params: [] },
  { op: 'reverb', label: 'Reverb', desc: 'Add a short echo tail.', icon: Waves, params: [] },
  { op: 'karaoke', label: 'Vocal remove (karaoke)', desc: 'Cancel center-panned vocals. Works best on stereo studio mixes; it is not stem separation.', icon: Mic, params: [] },
  { op: 'mono', label: 'Mono', desc: 'Sum left and right channels to mono.', icon: Volume2, params: [] },
  { op: 'silence', label: 'Insert silence', desc: 'Pad the start or end with silence.', icon: Repeat, params: [
    { key: 'seconds', label: 'Seconds', min: 0.1, max: 30, step: 0.1, default: 1, suffix: ' s' },
  ], select: { key: 'position', label: 'Position', options: [{ value: 'start', label: 'Start of file' }, { value: 'end', label: 'End of file' }], default: 'start' } },
  { op: 'master', label: 'Master loudness', desc: 'Loudness normalize (EBU R128) for release.', icon: Sparkles, params: [
    { key: 'lufs', label: 'Target loudness', min: -24, max: -8, step: 1, default: -14, suffix: ' LUFS' },
  ] },
  { op: 'voice', label: 'Voice focus', desc: 'Filter, denoise, compress and normalize speech.', icon: Mic, params: [] },
  { op: 'denoise', label: 'Denoise', desc: 'FFT noise reduction for steady hiss.', icon: Eraser, params: [] },
  { op: 'normalize', label: 'Normalize', desc: 'Loudness normalize to −16 LUFS.', icon: Volume2, params: [] },
];
const RACK_DEF_BY_OP: Record<string, RackOpDef> = Object.fromEntries(RACK_OPS.map((d) => [d.op, d]));

const RACK_PRESETS: { id: string; label: string; hint: string; items: { op: string; params?: Record<string, number>; select?: Record<string, string> }[] }[] = [
  { id: 'voice-polish', label: 'Voice polish', hint: 'Voice focus → EQ (cut lows, lift mid and highs) → master −14 LUFS', items: [{ op: 'voice' }, { op: 'eq3', params: { low: -2, mid: 2.5, high: 2 } }, { op: 'master', params: { lufs: -14 } }] },
  { id: 'music-master', label: 'Music master', hint: 'EQ (gentle low and high lift) → compressor → limiter → master −14 LUFS', items: [{ op: 'eq3', params: { low: 1.5, mid: 0, high: 1.5 } }, { op: 'compressor' }, { op: 'limiter', params: { level: 0.95 } }, { op: 'master', params: { lufs: -14 } }] },
  { id: 'karaoke', label: 'Karaoke quick', hint: 'Vocal remove → EQ → limiter. Best on stereo mixes with centered vocals.', items: [{ op: 'karaoke' }, { op: 'eq3', params: { low: 2, mid: 0, high: 1 } }, { op: 'limiter', params: { level: 0.95 } }] },
  { id: 'cleanup', label: 'Clean-up', hint: 'Denoise → high-pass 80 Hz → master −16 LUFS', items: [{ op: 'denoise' }, { op: 'filter', params: { freq: 80 }, select: { type: 'highpass' } }, { op: 'master', params: { lufs: -16 } }] },
  { id: 'space', label: 'Space + width', hint: 'Delay → reverb → chorus → limiter', items: [{ op: 'delay', params: { time: 280, feedback: 0.3, mix: 0.3 } }, { op: 'reverb' }, { op: 'chorus', params: { rate: 0.6, depth: 0.4, mix: 0.35 } }, { op: 'limiter', params: { level: 0.95 } }] },
];

type SavedRackPreset = { id: string; name: string; items: { op: string; params: Record<string, any> }[]; createdAt: string };
const RACK_PRESET_KEY = 'modus.audio.rackPresets.v1';
const WAVE_ZOOM_MIN = 1;
const WAVE_ZOOM_MAX = 16;

function loadSavedRackPresets(): SavedRackPreset[] {
  try {
    const raw = localStorage.getItem(RACK_PRESET_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p: any) => p && typeof p.name === 'string' && p.name.trim() && Array.isArray(p.items))
      .map((p: any) => ({
        id: typeof p.id === 'string' && p.id ? p.id : `rp_${Math.random().toString(36).slice(2, 9)}`,
        name: p.name.trim().slice(0, 60),
        items: p.items
          .filter((it: any) => it && typeof it.op === 'string' && RACK_DEF_BY_OP[it.op])
          .slice(0, 16)
          .map((it: any) => ({ op: it.op, params: it.params && typeof it.params === 'object' ? { ...it.params } : {} })),
        createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
      }))
      .filter((p: SavedRackPreset) => p.items.length > 0)
      .slice(0, 30);
  } catch {
    return [];
  }
}

function storeSavedRackPresets(list: SavedRackPreset[]): boolean {
  try { localStorage.setItem(RACK_PRESET_KEY, JSON.stringify(list)); return true; } catch { return false; }
}

function clampWaveOffset(offset: number, zoom: number): number {
  const max = Math.max(0, 1 - 1 / Math.max(1, zoom));
  return Math.max(0, Math.min(max, Number.isFinite(offset) ? offset : 0));
}

let rackSeq = 0;
const rackUid = () => `rack_${++rackSeq}_${Math.random().toString(36).slice(2, 6)}`;
function makeRackItem(op: string, overrides: Record<string, any> = {}): RackItem {
  const def = RACK_DEF_BY_OP[op];
  const params: Record<string, any> = {};
  if (def?.select) params[def.select.key] = def.select.default;
  for (const p of def?.params || []) params[p.key] = p.default;
  return { id: rackUid(), op, params: { ...params, ...overrides } };
}
function rackItemSummary(item: RackItem): string {
  const def = RACK_DEF_BY_OP[item.op];
  if (!def) return item.op;
  const parts: string[] = [];
  const sel = def.select;
  if (sel) {
    const opt = sel.options.find((o) => o.value === item.params[sel.key]);
    if (opt) parts.push(opt.label.split(' (')[0]);
  }
  for (const p of def.params) {
    const v = Number(item.params[p.key]);
    parts.push(`${p.label}: ${Number.isFinite(v) ? v : p.default}${p.suffix || ''}`);
  }
  return parts.length ? parts.join(' · ') : 'No settings — apply as is';
}

const SFX_PRESETS = [
  { id: 'whoosh', label: 'Whoosh', desc: 'Filtered noise sweep for transitions.' },
  { id: 'riser', label: 'Riser', desc: 'Rising tone that builds tension.' },
  { id: 'impact', label: 'Impact', desc: 'Deep sub hit for drops and cuts.' },
  { id: 'drone', label: 'Drone', desc: 'Low sustained atmosphere.' },
  { id: 'glitch', label: 'Glitch', desc: 'Digital stutter burst.' },
  { id: 'sparkle', label: 'Sparkle', desc: 'Bright shimmer accents.' },
];

const round2 = (n: number) => Math.round(n * 100) / 100;

export default function AudioEditor() {
  const { activeProjectId } = useWorkspace();
  const { canWrite } = useAuth();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const projectId = searchParams.get('project') || activeProjectId || '';
  const assetParam = searchParams.get('asset') || '';

  const [source, setSource] = useState<Asset | null>(null);
  const [library, setLibrary] = useState<Asset[]>([]);
  const [libLoading, setLibLoading] = useState(true);
  const [libError, setLibError] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [tab, setTab] = useState<TabId>('edit');
  const [selectedOp, setSelectedOp] = useState<Record<OpGroup, string>>({ edit: 'trim', clean: 'normalize', shape: 'tone' });
  const [format, setFormat] = useState<'wav' | 'mp3' | 'flac' | 'ogg'>('wav');
  const [rack, setRack] = useState<RackItem[]>([]);
  const [rackSelected, setRackSelected] = useState<string | null>(null);
  const [rackBypass, setRackBypass] = useState(false);
  const [rackPresets, setRackPresets] = useState<SavedRackPreset[]>(() => loadSavedRackPresets());
  const [rackPresetName, setRackPresetName] = useState('');
  const [loopRegion, setLoopRegion] = useState<{ start: number; end: number } | null>(null);
  const [loopOn, setLoopOn] = useState(false);

  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);
  const [fadeIn, setFadeIn] = useState(0.4);
  const [fadeOut, setFadeOut] = useState(0.8);
  const [speed, setSpeed] = useState(1.25);
  const [semitones, setSemitones] = useState(2);
  const [bass, setBass] = useState(4);
  const [treble, setTreble] = useState(2);

  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState<Asset | null>(null);
  const [resultLabel, setResultLabel] = useState('');

  const [sfxPreset, setSfxPreset] = useState('whoosh');
  const [sfxDuration, setSfxDuration] = useState(2);

  const [recording, setRecording] = useState(false);
  const [recBusy, setRecBusy] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [recError, setRecError] = useState('');

  const [peaks, setPeaks] = useState<number[] | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [resizeTick, setResizeTick] = useState(0);
  const [waveZoom, setWaveZoom] = useState(1);
  const [waveOffset, setWaveOffset] = useState(0);
  const [compareSide, setCompareSide] = useState<'A' | 'B'>('A');

  const audioRef = useRef<HTMLAudioElement>(null);
  const compareRef = useRef<HTMLAudioElement>(null);
  const comparePendingRef = useRef<{ time: number; play: boolean } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const recRef = useRef<{ recorder: MediaRecorder; stream: MediaStream; timer: number } | null>(null);

  const loadLibrary = useCallback(async () => {
    setLibLoading(true);
    setLibError('');
    try {
      const d = await api('/api/assets?kind=audio&limit=150');
      setLibrary(d.assets || []);
    } catch (e: any) {
      setLibError(e?.message || 'Could not load audio assets.');
    } finally {
      setLibLoading(false);
    }
  }, []);
  useEffect(() => { loadLibrary(); }, [loadLibrary]);

  // Deep link from other studios: /audio?asset=<id>
  useEffect(() => {
    if (!assetParam) return;
    let cancelled = false;
    (async () => {
      try {
        const d = await api(`/api/assets/${assetParam}`);
        if (!cancelled && d.asset?.kind === 'audio') setSource(d.asset as Asset);
      } catch { /* asset not available; user can pick another */ }
    })();
    return () => { cancelled = true; };
  }, [assetParam]);

  // Reset editor state whenever the source asset changes.
  useEffect(() => {
    setPeaks(null);
    setCurrentTime(0);
    setResult(null);
    setResultLabel('');
    setError('');
    setTrimStart(0);
    setLoopOn(false);
    setLoopRegion(null);
    setWaveZoom(1);
    setWaveOffset(0);
    const metaDur = Number(source?.meta?.duration) || 0;
    setTrimEnd(metaDur > 0 ? round2(metaDur) : 0);
    setDuration(metaDur);
  }, [source?.id]);

  useEffect(() => {
    if (duration > 0 && trimEnd <= 0) setTrimEnd(round2(duration));
  }, [duration, trimEnd]);

  useEffect(() => {
    setCompareSide('A');
    comparePendingRef.current = null;
  }, [source?.id, result?.id]);

  // Decode the audio in the browser to draw the waveform preview.
  useEffect(() => {
    let cancelled = false;
    const a = source;
    if (!a) { setPeaks(null); return; }
    (async () => {
      try {
        const res = await fetch(a.fileUrl, { credentials: 'same-origin' });
        if (!res.ok) throw new Error(`Could not load audio (${res.status}).`);
        const arr = await res.arrayBuffer();
        const Ctor: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
        const ctx = new Ctor();
        const buf = await ctx.decodeAudioData(arr);
        ctx.close().catch(() => { /* closed */ });
        if (cancelled) return;
        const ch = buf.getChannelData(0);
        // Higher-resolution peak preview so waveform zoom shows real detail.
        const n = 2400;
        const block = Math.max(1, Math.floor(ch.length / n));
        const stride = Math.max(1, Math.floor(block / 48));
        const out: number[] = [];
        for (let i = 0; i < n; i++) {
          let mx = 0;
          const start = i * block;
          const end = Math.min(ch.length, start + block);
          for (let j = start; j < end; j += stride) {
            const v = Math.abs(ch[j]);
            if (v > mx) mx = v;
          }
          out.push(mx);
        }
        setPeaks(out);
        setDuration(buf.duration || Number(a.meta?.duration) || 0);
      } catch {
        if (!cancelled) setPeaks(null);
      }
    })();
    return () => { cancelled = true; };
  }, [source?.id]);

  // Redraw waveform on resize.
  useEffect(() => {
    const onResize = () => setResizeTick((t) => t + 1);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Canvas waveform + progress. Supports zoom and horizontal scroll.
  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const w = cv.clientWidth || 600;
    const h = cv.clientHeight || 96;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const tw = Math.round(w * dpr);
    const th = Math.round(h * dpr);
    if (cv.width !== tw || cv.height !== th) { cv.width = tw; cv.height = th; }
    const g = cv.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#080c09';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.06)';
    g.beginPath();
    g.moveTo(0, h / 2);
    g.lineTo(w, h / 2);
    g.stroke();
    const total = duration || 0;
    const prog = total > 0 ? Math.max(0, Math.min(1, currentTime / total)) : 0;
    const zoom = Math.max(WAVE_ZOOM_MIN, Math.min(WAVE_ZOOM_MAX, waveZoom));
    const visible = 1 / zoom;
    const offset = clampWaveOffset(waveOffset, zoom);

    // Loop region band (visible part only).
    if (loopRegion && loopRegion.end > loopRegion.start + 0.2 && total > 0) {
      const s = Math.max(0, Math.min(1, loopRegion.start / total));
      const e = Math.max(0, Math.min(1, loopRegion.end / total));
      const a = (Math.max(s, offset) - offset) / visible;
      const b = (Math.min(e, offset + visible) - offset) / visible;
      if (b > a + 0.0005) {
        g.fillStyle = loopOn ? 'rgba(255,35,51,0.15)' : 'rgba(255,255,255,0.045)';
        g.fillRect(a * w, 0, (b - a) * w, h);
        if (loopOn) {
          g.fillStyle = 'rgba(255,35,51,0.75)';
          if (a <= 0.001) g.fillRect(0, 0, 1.5, h);
          if (b >= 0.999) g.fillRect(w - 1.5, 0, 1.5, h);
        }
      }
    }

    if (peaks && peaks.length) {
      const n = peaks.length;
      const startIdx = offset * n;
      const span = visible * n;
      const cols = Math.max(8, Math.floor(w));
      const bw = w / cols;
      for (let x = 0; x < cols; x++) {
        const i0 = Math.max(0, Math.floor(startIdx + (x / cols) * span));
        const i1 = Math.min(n, Math.max(i0 + 1, Math.ceil(startIdx + ((x + 1) / cols) * span)));
        let mx = 0;
        for (let i = i0; i < i1; i++) { const v = peaks[i]; if (v > mx) mx = v; }
        const p = Math.max(0.02, Math.min(1, mx));
        const bh = Math.max(3, p * (h - 16));
        const globalFrac = offset + ((x + 0.5) / cols) * visible;
        g.fillStyle = globalFrac <= prog ? '#ff2333' : '#3a4b40';
        g.fillRect(x * bw + bw * 0.18, (h - bh) / 2, Math.max(1, bw * 0.64), bh);
      }
      if (prog >= offset && prog <= offset + visible) {
        const px = ((prog - offset) / visible) * w;
        g.fillStyle = 'rgba(255,255,255,0.9)';
        g.fillRect(Math.max(0, Math.min(w - 1, px - 0.75)), 0, 1.5, h);
      }
    } else {
      g.fillStyle = '#617067';
      g.font = '10px monospace';
      g.fillText(peaks === null && source ? 'Waveform is loading or not decodable — the player still works.' : 'Waveform preview', 12, h / 2 + 4);
    }
  }, [peaks, currentTime, duration, source?.id, resizeTick, waveZoom, waveOffset, loopOn, loopRegion]);

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!canWrite) { toast.error('Your role cannot upload assets.'); return; }
    try {
      const { asset } = await uploadAsset(file, { projectId: projectId || null, tags: ['uploaded', 'audio'], source: 'audio-editor' });
      if (asset.kind !== 'audio') {
        toast.error(`"${file.name}" was stored as ${asset.kind}, not audio. Choose an audio file.`);
        loadLibrary();
        return;
      }
      setSource(asset as Asset);
      toast.success(`Uploaded "${asset.name}".`);
      loadLibrary();
    } catch (e: any) {
      toast.error(e?.message || 'Upload failed.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const jobProgress = (j: any) => setProgress(Number(j?.progress) || 0);

  // ---------- FX rack ----------
  const addRackOp = (op: string) => {
    if (rack.length >= 16) { toast.info('The rack supports up to 16 effects in one pass.'); return; }
    const item = makeRackItem(op);
    setRack((r) => [...r, item]);
    setRackSelected(item.id);
    setError('');
  };
  const updateRackParam = (id: string, key: string, value: any) => {
    setRack((r) => r.map((it) => (it.id === id ? { ...it, params: { ...it.params, [key]: value } } : it)));
  };
  const moveRack = (index: number, dir: -1 | 1) => {
    setRack((r) => {
      const j = index + dir;
      if (j < 0 || j >= r.length) return r;
      const next = [...r];
      [next[index], next[j]] = [next[j], next[index]];
      return next;
    });
  };
  const removeRack = (id: string) => {
    setRack((r) => r.filter((it) => it.id !== id));
    setRackSelected((cur) => (cur === id ? null : cur));
  };
  const clearRack = () => {
    setRack([]);
    setRackSelected(null);
    setError('');
  };
  const applyRackPreset = (preset: (typeof RACK_PRESETS)[number]) => {
    if (busy) return;
    const items = preset.items.map((it) => makeRackItem(it.op, { ...(it.params || {}), ...(it.select || {}) }));
    setRack(items);
    setRackSelected(items[0]?.id || null);
    setError('');
    toast.info(`Loaded "${preset.label}" (${items.length} effects). Adjust settings, then Apply chain.`);
  };

  // Saved rack chains (this browser only).
  const saveRackPreset = () => {
    if (busy) return;
    if (!rack.length) { toast.info('Add at least one effect to the rack before saving a chain.'); return; }
    if (rack.length > 16) { toast.info('The rack supports up to 16 effects. Remove extra effects before saving.'); return; }
    const name = (rackPresetName.trim() || `My chain ${rackPresets.length + 1}`).slice(0, 60);
    const existing = rackPresets.find((p) => p.name.toLowerCase() === name.toLowerCase());
    const items = rack.map((it) => ({ op: it.op, params: { ...it.params } }));
    const now = new Date().toISOString();
    const next = (existing
      ? rackPresets.map((p) => (p.id === existing.id ? { ...p, name, items, createdAt: now } : p))
      : [{ id: `rp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, name, items, createdAt: now }, ...rackPresets]
    ).slice(0, 30);
    if (!storeSavedRackPresets(next)) { toast.error('The browser blocked local storage. The chain was not saved.'); return; }
    setRackPresets(next);
    setRackPresetName('');
    toast.success(existing ? `Updated saved chain "${name}".` : `Saved chain "${name}" (${items.length} effect${items.length === 1 ? '' : 's'}).`);
  };
  const applySavedRackPreset = (preset: SavedRackPreset) => {
    if (busy) return;
    const items = preset.items.slice(0, 16).map((it) => makeRackItem(it.op, { ...(it.params || {}) }));
    if (!items.length) { toast.error('This saved chain has no usable effects.'); return; }
    setRack(items);
    setRackSelected(items[0]?.id || null);
    setError('');
    toast.info(`Loaded saved chain "${preset.name}" (${items.length} effects). Adjust settings, then Apply chain.`);
  };
  const deleteSavedRackPreset = (preset: SavedRackPreset) => {
    if (busy) return;
    if (!window.confirm(`Delete saved chain "${preset.name}" from this browser?`)) return;
    const next = rackPresets.filter((p) => p.id !== preset.id);
    if (!storeSavedRackPresets(next)) { toast.error('The browser blocked local storage.'); return; }
    setRackPresets(next);
    toast.info(`Deleted saved chain "${preset.name}".`);
  };

  const runRack = async () => {
    if (!source) { setError('Choose or upload an audio asset first.'); return; }
    if (!canWrite) { toast.error('Your role cannot create assets.'); return; }
    if (busy) return;
    if (!rackBypass && !rack.length) { setError('Add at least one effect to the rack, or turn bypass on to export the unchanged source.'); return; }
    setError('');
    setProgress(0);
    setBusy(rackBypass ? 'Exporting bypassed source…' : `Applying ${rack.length}-effect chain…`);
    try {
      const job = await runJob('audio_fx', rackBypass
        ? { assetId: source.id, op: 'gain', params: { db: 0 }, format, projectId: projectId || undefined }
        : {
          assetId: source.id,
          op: 'chain',
          params: { chain: rack.map((it) => ({ op: it.op, params: it.params })) },
          format,
          projectId: projectId || undefined,
        }, jobProgress);
      const asset = job.output?.asset as Asset | undefined;
      if (!asset) throw new Error('The job finished without an output asset.');
      setResult(asset);
      setResultLabel(rackBypass ? `Bypass export — ${rack.length} rack effect${rack.length === 1 ? '' : 's'} skipped` : `FX chain — ${rack.length} effect${rack.length === 1 ? '' : 's'}`);
      setProgress(100);
      if (rackBypass) toast.info(`Saved pass-through export "${asset.name}". The rack was bypassed.`);
      else toast.success(`Saved "${asset.name}" to the library.`);
      loadLibrary();
    } catch (e: any) {
      const msg = e?.message || 'The effect chain failed.';
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy('');
      setProgress(0);
    }
  };

  // ---------- Loop region ----------
  const sourceTotal = () => duration || Number(source?.meta?.duration) || 0;
  const toggleLoop = () => {
    if (loopOn) { setLoopOn(false); return; }
    if (!source) return;
    const total = sourceTotal();
    let region = loopRegion;
    if (!region || region.end <= region.start + 0.2) {
      if (trimEnd > trimStart + 0.2) region = { start: round2(trimStart), end: round2(total > 0 ? Math.min(total, trimEnd) : trimEnd) };
      else {
        const start = round2(Math.max(0, Math.min(Math.max(0, total - 0.5), currentTime)));
        const end = round2(Math.min(total > 0 ? total : start + 10, start + 10));
        region = { start, end: Math.max(round2(start + 0.5), end) };
      }
      setLoopRegion(region);
    }
    setLoopOn(true);
    const el = audioRef.current;
    if (el && (el.currentTime < region.start || el.currentTime >= region.end)) {
      try { el.currentTime = region.start; } catch { /* not seekable yet */ }
    }
  };
  const handleTimeUpdate = (e: SyntheticEvent<HTMLAudioElement>) => {
    const el = e.currentTarget;
    setCurrentTime(el.currentTime);
    if (loopOn && loopRegion && loopRegion.end > loopRegion.start + 0.2 && el.currentTime >= loopRegion.end - 0.02) {
      try { el.currentTime = loopRegion.start; } catch { /* ignore */ }
      if (!el.paused) el.play().catch(() => { /* user can press play */ });
    }
  };

  const runFx = async () => {
    if (!source) { setError('Choose or upload an audio asset first.'); return; }
    if (!canWrite) { toast.error('Your role cannot create assets.'); return; }
    if (busy) return;
    const group = tab === 'edit' || tab === 'clean' || tab === 'shape' ? tab : null;
    if (!group) return;
    const op = selectedOp[group];
    let params: Record<string, any> = {};
    if (op === 'trim') {
      if (!(trimEnd > trimStart + 0.05)) { setError('Trim end must be at least 0.05 seconds after the start.'); return; }
      params = { start: trimStart, end: trimEnd };
    } else if (op === 'fade') params = { fadeIn, fadeOut };
    else if (op === 'speed') params = { factor: speed };
    else if (op === 'tone') params = { bass, treble };
    else if (op === 'pitch') params = { semitones };
    setError('');
    setProgress(0);
    setBusy(`${OP_LABELS[op] || op}…`);
    try {
      const job = await runJob('audio_fx', { assetId: source.id, op, params, format, projectId: projectId || undefined }, jobProgress);
      const asset = job.output?.asset as Asset | undefined;
      if (!asset) throw new Error('The job finished without an output asset.');
      setResult(asset);
      setResultLabel(`${OP_LABELS[op] || op} result`);
      setProgress(100);
      toast.success(`Saved "${asset.name}" to the library.`);
      loadLibrary();
    } catch (e: any) {
      const msg = e?.message || 'The audio effect failed.';
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy('');
      setProgress(0);
    }
  };

  const runSfx = async () => {
    if (!canWrite) { toast.error('Your role cannot create assets.'); return; }
    if (busy) return;
    setError('');
    setProgress(0);
    setBusy(`Synthesizing ${sfxPreset}…`);
    try {
      const job = await runJob('audio_sfx', { preset: sfxPreset, duration: sfxDuration, projectId: projectId || undefined }, jobProgress);
      const asset = job.output?.asset as Asset | undefined;
      if (!asset) throw new Error('The job finished without an output asset.');
      setResult(asset);
      setResultLabel(`SFX — ${sfxPreset}`);
      setProgress(100);
      toast.success(`Saved "${asset.name}" to the library.`);
      loadLibrary();
    } catch (e: any) {
      const msg = e?.message || 'Sound effect synthesis failed.';
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy('');
      setProgress(0);
    }
  };

  // ---------- Microphone recording ----------
  const startRecord = async () => {
    setRecError('');
    if (!canWrite) { setRecError('Your role cannot add recordings to the library.'); return; }
    if (recBusy) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setRecError('This browser does not support microphone recording. Use a current version of Chrome, Edge or Firefox.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: micAudioConstraints({ echoCancellation: true, noiseSuppression: true }) });
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
      const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      recorder.onerror = () => setRecError('The microphone recording stopped with an error.');
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = recorder.mimeType || mime || 'audio/webm';
        const blob = new Blob(chunks, { type });
        if (!blob.size) { setRecError('No audio was captured. Check that the microphone is not muted.'); return; }
        setRecBusy(true);
        try {
          const ext = type.includes('mp4') ? 'm4a' : type.includes('ogg') ? 'ogg' : 'webm';
          const stamp = new Date().toLocaleTimeString().replace(/[:.]/g, '-');
          const file = new File([blob], `Recording — ${stamp}.${ext}`, { type: type.split(';')[0] || 'audio/webm' });
          const { asset } = await uploadAsset(file, { projectId: projectId || null, tags: ['recording', 'voice', 'microphone'], source: 'audio-editor' });
          setResult(asset as Asset);
          setResultLabel('Microphone recording');
          toast.success('Recording saved to the library.');
          loadLibrary();
        } catch (e: any) {
          setRecError(e?.message || 'Could not upload the recording.');
        } finally {
          setRecBusy(false);
        }
      };
      recorder.start(250);
      const started = Date.now();
      const timer = window.setInterval(() => setRecSeconds((Date.now() - started) / 1000), 200);
      recRef.current = { recorder, stream, timer };
      setRecSeconds(0);
      setRecording(true);
    } catch (e: any) {
      const msg = e?.name === 'NotAllowedError' ? 'Microphone permission was denied. Allow microphone access in the browser and try again.'
        : e?.name === 'NotFoundError' ? 'No microphone was found on this computer.'
          : e?.message || 'Could not start the microphone.';
      setRecError(msg);
    }
  };

  const stopRecord = () => {
    const r = recRef.current;
    if (!r) return;
    window.clearInterval(r.timer);
    try { r.recorder.stop(); } catch { /* already stopped */ }
    recRef.current = null;
    setRecording(false);
  };

  useEffect(() => () => {
    const r = recRef.current;
    if (r) {
      window.clearInterval(r.timer);
      try { r.recorder.stop(); } catch { /* stopped */ }
      r.stream.getTracks().forEach((t) => t.stop());
    }
  }, []);

  // ---------- Derived UI state ----------
  const tabs: { value: TabId; label: string }[] = [
    { value: 'edit', label: 'Edit' }, { value: 'clean', label: 'Clean' }, { value: 'shape', label: 'Shape' }, { value: 'rack', label: 'FX Rack' },
    { value: 'sfx', label: 'SFX generator' }, { value: 'record', label: 'Record' },
  ];
  const group: OpGroup | null = tab === 'edit' || tab === 'clean' || tab === 'shape' ? tab : null;
  const ops = group === 'edit' ? EDIT_OPS : group === 'clean' ? CLEAN_OPS : group === 'shape' ? SHAPE_OPS : [];
  const currentOp = group ? selectedOp[group] : '';
  const currentDef = ops.find((o) => o.op === currentOp);
  const CurrentOpIcon = currentDef?.icon || Sparkles;
  const currentLabel = currentDef?.label || 'effect';
  const fxDisabled = !source || Boolean(busy) || !canWrite;
  const srcDur = duration || Number(source?.meta?.duration) || 0;
  const waveOffsetSafe = clampWaveOffset(waveOffset, waveZoom);
  const waveVisibleStart = waveOffsetSafe * srcDur;
  const waveVisibleEnd = Math.min(srcDur, (waveOffsetSafe + 1 / waveZoom) * srcDur);
  const waveScrollMax = Math.max(0.0001, 1 - 1 / waveZoom);
  const zoomLabel = `${Number.isInteger(waveZoom) ? waveZoom.toFixed(0) : waveZoom.toFixed(1)}×`;

  const zoomWave = (next: number) => {
    const z = Math.max(WAVE_ZOOM_MIN, Math.min(WAVE_ZOOM_MAX, Math.round(next * 100) / 100));
    if (z <= 1) { setWaveZoom(1); setWaveOffset(0); return; }
    const vis = 1 / Math.max(1, waveZoom);
    const off = clampWaveOffset(waveOffset, waveZoom);
    let center = off + vis / 2;
    if (srcDur > 0) {
      const t = Math.max(0, Math.min(1, currentTime / srcDur));
      if (t >= off && t <= off + vis) center = t;
    }
    setWaveZoom(z);
    setWaveOffset(clampWaveOffset(center - 0.5 / z, z));
  };

  const zoomWaveToLoop = () => {
    if (!loopRegion || srcDur <= 0) return;
    const span = Math.max(0.02, (loopRegion.end - loopRegion.start) / srcDur);
    if (span >= 0.98) { setWaveZoom(1); setWaveOffset(0); return; }
    const z = Math.max(2, Math.min(WAVE_ZOOM_MAX, Math.round((1 / span) * 1.2 * 100) / 100));
    const mid = ((loopRegion.start + loopRegion.end) / 2) / srcDur;
    setWaveZoom(z);
    setWaveOffset(clampWaveOffset(mid - 0.5 / z, z));
  };

  const switchCompareSide = (side: 'A' | 'B') => {
    if (side === compareSide || !source || !result) return;
    const el = compareRef.current;
    const pending = el ? { time: el.currentTime || 0, play: !el.paused && !el.ended } : { time: 0, play: false };
    if (el) { try { el.pause(); } catch { /* element not ready */ } }
    comparePendingRef.current = pending;
    setCompareSide(side);
  };

  return (
    <div className="page ae-page">
      <PageHeader
        eyebrow="AUDIO EDITOR · CVG NETWORK STUDIOS"
        title="Audio Editor"
        icon={<AudioLines size={20} />}
        subtitle="Trim, clean, restore, shape and master audio with a multi-effect FX rack, loop regions, generate sound effects and record from your microphone. Processing runs locally with FFmpeg and saves results to your library."
        actions={
          <>
            <input ref={fileRef} type="file" accept="audio/*,.mp3,.wav,.flac,.ogg,.m4a,.aac,.opus,.webm" hidden onChange={(e) => handleUpload(e.target.files?.[0])} />
            <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()} disabled={!canWrite}><Upload size={14} />Upload audio</button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => setPickerOpen(true)}><Library size={14} />Choose audio</button>
          </>
        }
      />

      <div className="studio-layout studio-layout-left-wide">
        {/* Left: source + library */}
        <div className="col gap-14">
          <section className="studio-panel">
            <div className="studio-panel-title"><span className="row gap-6"><FileAudio size={15} className="accent" />Source audio</span>{source && <Badge tone="green">LOADED</Badge>}</div>
            {source ? (
              <>
                <div className="ae-source-card">
                  <div className="ae-source-icon"><AudioLines size={18} /></div>
                  <div className="grow">
                    <div className="ae-source-name truncate" title={source.name}>{source.name}</div>
                    <div className="mono-small">{srcDur > 0 ? `${fmtTime(srcDur)} · ` : ''}{source.ext?.toUpperCase()} · {formatBytes(source.size)}</div>
                  </div>
                  <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => setSource(null)} title="Close source" aria-label="Close source"><X size={15} /></button>
                </div>
                <div className="ae-wave-wrap">
                  <canvas
                    ref={canvasRef}
                    className="ae-wave-canvas"
                    aria-label="Waveform preview. Click to seek."
                    onClick={(e) => {
                      const cv = canvasRef.current;
                      const el = audioRef.current;
                      if (!cv || !el) return;
                      const rect = cv.getBoundingClientRect();
                      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
                      const zoom = Math.max(WAVE_ZOOM_MIN, Math.min(WAVE_ZOOM_MAX, waveZoom));
                      const visible = 1 / zoom;
                      const offset = clampWaveOffset(waveOffset, zoom);
                      const total = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : srcDur;
                      if (total > 0) {
                        const target = Math.max(0, Math.min(total, (offset + ratio * visible) * total));
                        el.currentTime = target;
                        setCurrentTime(target);
                      }
                    }}
                  />
                </div>
                <div className="ae-wave-tools">
                  <div className="row gap-6 wrap">
                    <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => zoomWave(waveZoom / 2)} disabled={waveZoom <= WAVE_ZOOM_MIN} title="Zoom out waveform" aria-label="Zoom out waveform"><ZoomOut size={13} /></button>
                    <span className="mono-small ae-wave-zoom" title="Waveform zoom level">{zoomLabel}</span>
                    <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => zoomWave(waveZoom * 2)} disabled={waveZoom >= WAVE_ZOOM_MAX} title="Zoom in waveform" aria-label="Zoom in waveform"><ZoomIn size={13} /></button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => zoomWave(1)} disabled={waveZoom === 1} title="Fit the whole waveform"><Maximize2 size={13} />Fit</button>
                    {loopRegion && loopRegion.end > loopRegion.start + 0.2 && srcDur > 0 && (
                      <button type="button" className="btn btn-sm btn-ghost" onClick={zoomWaveToLoop} title="Zoom the waveform to the loop region"><Repeat size={13} />Zoom to loop</button>
                    )}
                  </div>
                  <span className="mono-small ae-wave-info">
                    {loopRegion ? `${loopOn ? 'Loop' : 'Region'} ${fmtTime(loopRegion.start)} → ${fmtTime(loopRegion.end)} (${fmtTime(Math.max(0, loopRegion.end - loopRegion.start))}) · ` : ''}View {fmtTime(srcDur > 0 ? waveVisibleStart : 0)} → {fmtTime(srcDur > 0 ? waveVisibleEnd : 0)} · {zoomLabel}
                  </span>
                </div>
                {waveZoom > 1 && (
                  <input
                    type="range"
                    className="ae-wave-scroll"
                    min={0}
                    max={waveScrollMax}
                    step={0.001}
                    value={Math.min(waveOffsetSafe, waveScrollMax)}
                    onChange={(e) => setWaveOffset(clampWaveOffset(Number(e.target.value), waveZoom))}
                    aria-label="Scroll zoomed waveform"
                    title="Scroll the zoomed waveform"
                  />
                )}
                <audio
                  key={source.id}
                  ref={audioRef}
                  src={source.fileUrl}
                  controls
                  className="ae-audio"
                  data-np-title={source.name}
                  data-np-source="Audio Editor"
                  data-np-kind={`${(source.ext || 'audio').toUpperCase()} file`}
                  onTimeUpdate={handleTimeUpdate}
                  onEnded={(e) => {
                    if (loopOn && loopRegion && loopRegion.end > loopRegion.start + 0.2) {
                      try { e.currentTarget.currentTime = loopRegion.start; } catch { /* ignore */ }
                      e.currentTarget.play().catch(() => { /* user can press play */ });
                    }
                  }}
                  onLoadedMetadata={(e) => { const d = e.currentTarget.duration; if (Number.isFinite(d) && d > 0) setDuration(d); }}
                  onSeeked={(e) => setCurrentTime(e.currentTarget.currentTime)}
                />
                <div className="ae-loop-row">
                  <button type="button" className={cx('btn btn-sm', loopOn && 'btn-soft')} onClick={toggleLoop} disabled={!source || sourceTotal() <= 0} title="Loop a region of the track for close listening">
                    <Repeat size={13} />{loopOn ? 'Loop on' : 'Loop region'}
                  </button>
                  {loopOn && loopRegion && (
                    <>
                      <span className="mono-small">{fmtTime(loopRegion.start)} → {fmtTime(loopRegion.end)}</span>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => { const t = currentTime; const total = sourceTotal() || t + 6; setLoopRegion({ start: round2(Math.max(0, t - 3)), end: round2(Math.min(total, t + 3)) }); }} title="Center a 6-second loop on the playhead">Around playhead</button>
                      <button type="button" className="btn btn-sm btn-ghost" disabled={!(trimEnd > trimStart + 0.2)} onClick={() => { const total = sourceTotal(); setLoopRegion({ start: round2(trimStart), end: round2(total > 0 ? Math.min(total, trimEnd) : trimEnd) }); }} title="Use the trim start and end from the Edit tab">Use trim range</button>
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setLoopOn(false); setLoopRegion(null); }}>Clear</button>
                    </>
                  )}
                </div>
                <div className="row between wrap gap-8">
                  <span className="mono-small">{fmtTime(currentTime)} / {fmtTime(srcDur)}</span>
                  <div className="row gap-6">
                    <button type="button" className="btn btn-sm" onClick={() => setPickerOpen(true)}><RefreshCw size={13} />Replace</button>
                    <Link to="/video-pro" className="btn btn-sm btn-ghost">Open Video Studio Pro <ArrowRight size={13} /></Link>
                  </div>
                </div>
              </>
            ) : (
              <EmptyState
                icon={<AudioLines size={22} />}
                title="No audio selected"
                text="Choose an asset from your library or upload an audio file. You can also synthesize sound effects or record with your microphone without a source file."
                action={
                  <div className="row gap-8 wrap center">
                    <button type="button" className="btn btn-primary" onClick={() => setPickerOpen(true)}><Library size={15} />Choose from library</button>
                    <button type="button" className="btn" onClick={() => fileRef.current?.click()} disabled={!canWrite}><Upload size={15} />Upload audio</button>
                  </div>
                }
              />
            )}
          </section>

          <section className="studio-panel">
            <div className="studio-panel-title"><span className="row gap-6"><Library size={15} className="accent" />Audio library</span><button type="button" className="btn btn-sm btn-ghost" onClick={loadLibrary} disabled={libLoading}>{libLoading ? <Spinner size={13} /> : <RefreshCw size={13} />}Refresh</button></div>
            {libError && <div className="inline-error"><Info size={14} /><span>{libError}</span></div>}
            {libLoading ? (
              <div className="ae-lib-loading"><Spinner size={15} /><span className="muted">Loading audio assets…</span></div>
            ) : library.length === 0 ? (
              <p className="field-hint">No audio assets yet. Upload a file, record from the microphone or generate a sound effect. New results from the editor appear here.</p>
            ) : (
              <div className="ae-lib-list">
                {library.map((a) => (
                  <button type="button" key={a.id} className={cx('ae-lib-item', source?.id === a.id && 'active')} onClick={() => setSource(a)} title={`Open "${a.name}" in the editor`}>
                    <span className="ae-lib-head">
                      <span className="ae-lib-name truncate">{a.name}</span>
                      {source?.id === a.id && <Badge tone="green">OPEN</Badge>}
                    </span>
                    <span className="mono-small">{a.meta?.duration ? `${fmtTime(Number(a.meta.duration))} · ` : ''}{a.ext?.toUpperCase()} · {formatBytes(a.size)} · {timeAgo(a.created_at)}</span>
                  </button>
                ))}
              </div>
            )}
            <p className="field-hint">Select any asset to load it as the source. Results from effects, SFX and recordings are added to this list automatically.</p>
          </section>
        </div>

        {/* Main: tools + result */}
        <div className="col gap-14">
          <section className="studio-panel ae-ops">
            <div className="ae-ops-head">
              <Tabs tabs={tabs} value={tab} onChange={(v) => setTab(v)} />
              <label className="field ae-format-field">
                <span className="label">Output format</span>
                <select className="select input-sm" value={format} onChange={(e) => setFormat(e.target.value as 'wav' | 'mp3' | 'flac' | 'ogg')} aria-label="Output format">
                  <option value="wav">WAV</option><option value="mp3">MP3</option><option value="flac">FLAC</option><option value="ogg">OGG</option>
                </select>
              </label>
            </div>

            {group && (
              <>
                <div className="ae-op-grid">
                  {ops.map((o) => (
                    <button type="button" key={o.op} className={cx('ae-op-card', currentOp === o.op && 'active')} onClick={() => { setSelectedOp((s) => ({ ...s, [group]: o.op })); setError(''); }}>
                      <span className="row gap-6"><o.icon size={15} /><strong>{o.label}</strong></span>
                      <span>{o.desc}</span>
                    </button>
                  ))}
                </div>

                <div className="ae-params">
                  <div className="row between wrap gap-8">
                    <span className="section-title"><CurrentOpIcon size={15} className="accent" />{currentLabel}</span>
                    <span className="mono-small">Output: {format.toUpperCase()}</span>
                  </div>

                  {currentOp === 'trim' && (
                    <>
                      <div className="ae-param-grid">
                        <label className="field">
                          <span className="label">Start (seconds)</span>
                          <input className="input" type="number" min={0} step={0.05} value={trimStart} onChange={(e) => setTrimStart(Math.max(0, Number(e.target.value) || 0))} />
                        </label>
                        <label className="field">
                          <span className="label">End (seconds)</span>
                          <input className="input" type="number" min={0} step={0.05} value={trimEnd} onChange={(e) => setTrimEnd(Math.max(0, Number(e.target.value) || 0))} />
                        </label>
                      </div>
                      <div className="row gap-6 wrap">
                        <button type="button" className="btn btn-sm" disabled={!source} onClick={() => setTrimStart(round2(currentTime))}>Set start to playhead ({fmtTime(currentTime)})</button>
                        <button type="button" className="btn btn-sm" disabled={!source} onClick={() => setTrimEnd(round2(currentTime))}>Set end to playhead ({fmtTime(currentTime)})</button>
                        <button type="button" className="btn btn-sm btn-ghost" disabled={!source || srcDur <= 0} onClick={() => { setTrimStart(0); setTrimEnd(round2(srcDur)); }}>Full length</button>
                      </div>
                      <span className="field-hint">{srcDur > 0 ? `Source length: ${fmtTime(srcDur)}. ` : ''}Selected range: {fmtTime(trimStart)} to {fmtTime(trimEnd)} ({trimEnd > trimStart ? fmtTime(trimEnd - trimStart) : 'invalid range'}). Cuts are copied to a new asset; the source stays unchanged.</span>
                    </>
                  )}
                  {currentOp === 'fade' && (
                    <div className="ae-param-grid">
                      <RangeField label="Fade in" value={fadeIn} min={0} max={5} step={0.1} suffix=" s" onChange={setFadeIn} />
                      <RangeField label="Fade out" value={fadeOut} min={0} max={5} step={0.1} suffix=" s" onChange={setFadeOut} />
                    </div>
                  )}
                  {currentOp === 'speed' && (
                    <RangeField label="Speed factor" value={speed} min={0.5} max={2} step={0.05} suffix="×" onChange={setSpeed} />
                  )}
                  {currentOp === 'tone' && (
                    <div className="ae-param-grid">
                      <RangeField label="Bass" value={bass} min={-15} max={15} step={1} suffix=" dB" onChange={setBass} />
                      <RangeField label="Treble" value={treble} min={-15} max={15} step={1} suffix=" dB" onChange={setTreble} />
                    </div>
                  )}
                  {currentOp === 'pitch' && (
                    <RangeField label="Semitones" value={semitones} min={-12} max={12} step={1} suffix=" st" onChange={setSemitones} />
                  )}
                  {['reverse', 'stereo', 'normalize', 'denoise', 'voice', 'compressor', 'reverb'].includes(currentOp) && (
                    <p className="field-hint">{currentOp === 'reverse' && 'Reverses the full source. Useful for reversed reverb swells, risers and hidden-message effects.'}
                      {currentOp === 'stereo' && 'Widens the stereo image with the FFmpeg extrastereo filter. Mono files stay mono.'}
                      {currentOp === 'normalize' && 'Applies EBU R128 loudness normalization (−16 LUFS, −1.5 dB true peak). Good final step for voice and music.'}
                      {currentOp === 'denoise' && 'Uses FFT noise reduction for steady hiss, hum and room tone. Strong noise or wind needs a dedicated restoration model.'}
                      {currentOp === 'voice' && 'Chain: high-pass 95 Hz, low-pass 11.5 kHz, FFT denoise, gentle compression and loudness normalization. Built for speech.'}
                      {currentOp === 'compressor' && 'Reduces dynamic range with a 4:1 compressor so quiet parts sit closer to loud parts.'}
                      {currentOp === 'reverb' && 'Adds a short echo tail with the FFmpeg aecho filter. Use light settings on speech, heavier on effects.'}
                    </p>
                  )}
                  {!source && <div className="inline-error"><Info size={14} /><span>Choose or upload an audio asset to run this effect.</span></div>}
                </div>

                <div className="ae-run-row">
                  <span className="mono-small">{source ? `Source: ${source.name}` : 'No source selected'}</span>
                  <button type="button" className="btn btn-primary" onClick={runFx} disabled={fxDisabled} title={!canWrite ? 'Viewer accounts cannot run effects.' : undefined}>
                    {busy ? <Spinner size={15} /> : <Sparkles size={15} />}{busy || `Run ${currentLabel}`}
                  </button>
                </div>
              </>
            )}

            {tab === 'rack' && (
              <>
                <div className="ae-rack-head-row">
                  <div>
                    <div className="section-title"><ListPlus size={15} className="accent" />Multi-effect rack</div>
                    <p className="field-hint">Stack effects in order and apply the whole chain in one FFmpeg pass. The result is saved as a new asset; the source stays unchanged.</p>
                  </div>
                  <div className="row gap-6 wrap">
                    <button
                      type="button"
                      className={cx('btn btn-sm', rackBypass && 'btn-soft')}
                      onClick={() => { setRackBypass((v) => !v); setError(''); }}
                      disabled={Boolean(busy)}
                      aria-pressed={rackBypass}
                      title={rackBypass ? 'Bypass is on. The next chain export skips every rack effect without deleting them.' : 'Bypass the rack for the next export without deleting effects.'}
                    >
                      <Power size={13} />{rackBypass ? 'Bypass on' : 'Bypass off'}
                    </button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={clearRack} disabled={!rack.length || Boolean(busy)}><Trash2 size={13} />Clear rack</button>
                  </div>
                </div>
                {rackBypass && (
                  <div className="ae-pro-banner" role="status">
                    <Power size={14} className="accent" />
                    <span><strong>Rack bypass is on.</strong> Apply chain exports the source with no rack effects. Your effects and saved chains stay in place. Turn bypass off to apply the chain.</span>
                  </div>
                )}
                <div className="ae-rack-presets">
                  <span className="label">PRESET CHAINS</span>
                  <div className="row gap-6 wrap">
                    {RACK_PRESETS.map((p) => (
                      <button key={p.id} type="button" className="btn btn-sm" onClick={() => applyRackPreset(p)} disabled={Boolean(busy)} title={p.hint}><Sparkles size={13} />{p.label}</button>
                    ))}
                  </div>
                </div>
                <div className="ae-rack-presets">
                  <span className="label">MY SAVED CHAINS</span>
                  <div className="ae-pro-presets-row">
                    <input
                      className="input input-sm"
                      value={rackPresetName}
                      onChange={(e) => setRackPresetName(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveRackPreset(); } }}
                      placeholder="Name this chain"
                      maxLength={60}
                      aria-label="Saved rack chain name"
                      disabled={Boolean(busy)}
                    />
                    <button type="button" className="btn btn-sm" onClick={saveRackPreset} disabled={Boolean(busy) || !rack.length} title={rack.length ? 'Save the current rack chain in this browser' : 'Add at least one effect to save a chain'}><Save size={13} />Save chain</button>
                  </div>
                  {rackPresets.length === 0 ? (
                    <span className="field-hint">No saved chains yet. Build a rack, name it and press Save chain. Saved chains stay in this browser.</span>
                  ) : (
                    <div className="row gap-6 wrap">
                      {rackPresets.map((p) => (
                        <span key={p.id} className="ae-saved-chip">
                          <button type="button" className="ae-saved-apply" onClick={() => applySavedRackPreset(p)} disabled={Boolean(busy)} title={`${p.items.length} effect${p.items.length === 1 ? '' : 's'} — click to load this chain`}>{p.name}<em>{p.items.length}</em></button>
                          <button type="button" className="ae-saved-del" onClick={() => deleteSavedRackPreset(p)} disabled={Boolean(busy)} aria-label={`Delete saved chain ${p.name}`} title="Delete saved chain"><X size={11} /></button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="ae-rack-palette">
                  {RACK_OPS.map((def) => (
                    <button key={def.op} type="button" className="ae-rack-add" onClick={() => addRackOp(def.op)} disabled={Boolean(busy)} title={`Add ${def.label}: ${def.desc}`}>
                      <def.icon size={14} /><span>{def.label}</span><Plus size={12} />
                    </button>
                  ))}
                </div>
                {rack.length === 0 ? (
                  <div className="ae-rack-empty">The rack is empty. Add effects from the list above, or load a preset chain. Effects run from top to bottom.</div>
                ) : (
                  <div className="ae-rack-list">
                    {rack.map((item, i) => {
                      const def = RACK_DEF_BY_OP[item.op];
                      const Icon = def?.icon || Waves;
                      const open = rackSelected === item.id;
                      return (
                        <div key={item.id} className={cx('ae-rack-item', open && 'selected')}>
                          <div className="ae-rack-row">
                            <button type="button" className="ae-rack-main" onClick={() => setRackSelected(open ? null : item.id)} aria-expanded={open} title="Click to edit settings">
                              <span className="ae-rack-idx">{i + 1}</span>
                              <Icon size={15} />
                              <span className="grow">
                                <strong>{def?.label || item.op}</strong>
                                <span className="ae-rack-sum">{rackItemSummary(item)}</span>
                              </span>
                            </button>
                            <div className="ae-rack-actions">
                              <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => moveRack(i, -1)} disabled={i === 0 || Boolean(busy)} title="Move up" aria-label="Move effect up"><ArrowUp size={13} /></button>
                              <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => moveRack(i, 1)} disabled={i === rack.length - 1 || Boolean(busy)} title="Move down" aria-label="Move effect down"><ArrowDown size={13} /></button>
                              <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => removeRack(item.id)} disabled={Boolean(busy)} title="Remove effect" aria-label="Remove effect"><X size={13} /></button>
                            </div>
                          </div>
                          {open && def && (
                            <div className="ae-rack-edit">
                              {def.select && (
                                <label className="field">
                                  <span className="label">{def.select.label}</span>
                                  <select className="select input-sm" value={String(item.params[def.select.key] ?? def.select.default)} onChange={(e) => updateRackParam(item.id, def.select!.key, e.target.value)}>
                                    {def.select.options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                  </select>
                                </label>
                              )}
                              {def.params.length > 0 ? (
                                <div className="ae-rack-params">
                                  {def.params.map((p) => (
                                    <RangeField key={p.key} label={p.label} value={Number(item.params[p.key] ?? p.default)} min={p.min} max={p.max} step={p.step} suffix={p.suffix || ''} onChange={(v) => updateRackParam(item.id, p.key, v)} />
                                  ))}
                                </div>
                              ) : (!def.select ? <p className="field-hint">{def.desc}</p> : null)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="ae-run-row">
                  <span className="mono-small">{source ? `Source: ${source.name} · ${rackBypass ? `bypass on (${rack.length} effect${rack.length === 1 ? '' : 's'} skipped)` : `${rack.length} effect${rack.length === 1 ? '' : 's'}`} · output ${format.toUpperCase()}` : 'Choose or upload an audio asset first'}</span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={runRack}
                    disabled={fxDisabled || (!rackBypass && rack.length === 0)}
                    title={!canWrite ? 'Viewer accounts cannot run effects.' : rackBypass ? 'Export the source without the rack chain' : rack.length === 0 ? 'Add at least one effect to the chain' : 'Apply every effect in one pass'}
                  >
                    {busy ? <Spinner size={15} /> : rackBypass ? <Power size={15} /> : <Sparkles size={15} />}{busy || (rackBypass ? 'Export bypassed source' : `Apply chain (${rack.length})`)}
                  </button>
                </div>
              </>
            )}

            {tab === 'sfx' && (
              <>
                <div className="ae-sfx-grid">
                  {SFX_PRESETS.map((p) => (
                    <button type="button" key={p.id} className={cx('ae-op-card', sfxPreset === p.id && 'active')} onClick={() => { setSfxPreset(p.id); setError(''); }}>
                      <span className="row gap-6"><Waves size={15} /><strong>{p.label}</strong></span>
                      <span>{p.desc}</span>
                    </button>
                  ))}
                </div>
                <div className="ae-params">
                  <RangeField label="Duration" value={sfxDuration} min={0.5} max={10} step={0.5} suffix=" s" onChange={setSfxDuration} />
                  <p className="field-hint">Sound effects are synthesized locally with FFmpeg oscillators and noise generators — original audio, no external model. Output is MP3.</p>
                </div>
                <div className="ae-run-row">
                  <span className="mono-small">Works without a source asset</span>
                  <button type="button" className="btn btn-primary" onClick={runSfx} disabled={Boolean(busy) || !canWrite} title={!canWrite ? 'Viewer accounts cannot run jobs.' : undefined}>
                    {busy ? <Spinner size={15} /> : <Sparkles size={15} />}{busy || `Synthesize ${sfxPreset}`}
                  </button>
                </div>
              </>
            )}

            {tab === 'record' && (
              <div className="ae-rec">
                <div className={cx('ae-rec-orb', recording && 'recording')}><Mic size={26} /></div>
                <div className="ae-rec-timer mono">{recording ? fmtTime(recSeconds) : 'Ready'}</div>
                <p className="field-hint text-center">
                  {recording ? 'Recording from your microphone. Press stop when you are done.' : 'Record a voice line, sound or take with your microphone. The browser asks for permission the first time.'}
                </p>
                <div className="row gap-8 wrap center">
                  {recording ? (
                    <button type="button" className="btn btn-danger" onClick={stopRecord}><Square size={15} fill="currentColor" />Stop recording</button>
                  ) : (
                    <button type="button" className="btn btn-primary" onClick={startRecord} disabled={recBusy || !canWrite} title={!canWrite ? 'Viewer accounts cannot add assets.' : undefined}>
                      {recBusy ? <Spinner size={15} /> : <Mic size={15} />}{recBusy ? 'Saving recording…' : 'Start recording'}
                    </button>
                  )}
                </div>
                {recError && <div className="inline-error"><Info size={14} /><span>{recError}</span></div>}
                <InfoNote icon={<Info size={15} />}>
                  Recording happens in this browser. The finished clip uploads only to your private MODUS library and is processed locally, like any other audio asset. Nothing is sent to an external service.
                </InfoNote>
              </div>
            )}

            {(busy && (group || tab === 'sfx' || tab === 'rack')) && (
              <div className="ae-job">
                <div className="row between gap-8"><span className="mono-small">{busy}</span><span className="mono-small">{Math.round(progress)}%</span></div>
                <ProgressBar value={progress} showLabel={false} />
                <span className="field-hint">FFmpeg runs on this computer. You can keep working — finished files appear in the library.</span>
              </div>
            )}
            {error && !group && tab !== 'record' && <div className="inline-error"><Info size={14} /><span>{error}</span></div>}
            {error && group && <div className="inline-error"><Info size={14} /><span>{error}</span></div>}
          </section>

          {result ? (
            <section className="studio-panel ae-result">
              <div className="studio-panel-title"><span className="row gap-6"><CheckCircle2 size={15} className="accent" />{resultLabel || 'Latest result'}</span><Badge tone="green" dot>SAVED TO LIBRARY</Badge></div>
              <div className="ae-source-card">
                <div className="ae-source-icon"><AudioLines size={18} /></div>
                <div className="grow">
                  <div className="ae-source-name truncate" title={result.name}>{result.name}</div>
                  <div className="mono-small">{result.ext?.toUpperCase()} · {formatBytes(result.size)} · {timeAgo(result.created_at)}{result.meta?.duration ? ` · ${fmtTime(Number(result.meta.duration))}` : ''}</div>
                </div>
              </div>
              <audio
                key={result.id}
                controls
                src={result.fileUrl}
                className="ae-audio"
                data-np-title={result.name}
                data-np-source="Audio Editor"
                data-np-kind="Processed result"
              />
              {source && result.id !== source.id && (
                <div className="ae-ab">
                  <div className="row between wrap gap-8">
                    <div>
                      <div className="section-title"><ArrowLeftRight size={15} className="accent" />A/B compare</div>
                      <p className="field-hint">Hear the source against the latest result at the same position. Pick a side, then use the player controls. Switching sides keeps the playhead and playback state.</p>
                    </div>
                    <div className="ae-ab-toggle" role="group" aria-label="A/B compare side">
                      <button type="button" className={cx('btn btn-sm', compareSide === 'A' && 'btn-soft')} aria-pressed={compareSide === 'A'} onClick={() => switchCompareSide('A')}>A · Source</button>
                      <button type="button" className={cx('btn btn-sm', compareSide === 'B' && 'btn-soft')} aria-pressed={compareSide === 'B'} onClick={() => switchCompareSide('B')}>B · Result</button>
                    </div>
                  </div>
                  <div className="ae-ab-names mono-small">
                    <span className={cx(compareSide === 'A' && 'accent')} title={source.name}>A · {source.name}</span>
                    <span className={cx(compareSide === 'B' && 'accent')} title={result.name}>B · {result.name}</span>
                  </div>
                  <audio
                    ref={compareRef}
                    src={compareSide === 'A' ? source.fileUrl : result.fileUrl}
                    controls
                    className="ae-audio"
                    data-np-title={`A/B compare — ${compareSide === 'A' ? source.name : result.name}`}
                    data-np-source="Audio Editor — A/B compare"
                    data-np-kind="A/B compare"
                    onLoadedMetadata={(e) => {
                      const pending = comparePendingRef.current;
                      if (!pending) return;
                      comparePendingRef.current = null;
                      const el = e.currentTarget;
                      const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : pending.time;
                      try { el.currentTime = Math.max(0, Math.min(pending.time, Math.max(0, dur - 0.05))); } catch { /* not seekable yet */ }
                      if (pending.play) el.play().catch(() => { /* user can press play */ });
                    }}
                  />
                  <span className="field-hint">Selected side: <strong>{compareSide === 'A' ? 'A · Source' : 'B · Result'}</strong>. Both sides share this player, so switching keeps the same time position.</span>
                </div>
              )}
              <div className="ae-result-actions">
                <button type="button" className="btn btn-sm btn-soft" onClick={() => { setSource(result); toast.info('Loaded the result as the new source.'); }}><AudioLines size={14} />Use as source</button>
                <Link to="/video-pro" className="btn btn-sm"><ArrowRight size={14} />Open in Video Studio Pro</Link>
                <a className="btn btn-sm" href={`/api/assets/${result.id}/download`}><Download size={14} />Download</a>
              </div>
              <p className="field-hint">For several effects in one pass, use the FX Rack tab. You can also load the result as the new source. Mix multiple tracks in Video Studio Pro or Music Video Studio. The source asset is never changed.</p>
            </section>
          ) : (
            <section className="studio-panel ae-placeholder">
              <div className="studio-panel-title"><span className="row gap-6"><Sparkles size={15} className="accent" />Latest result</span></div>
              <p className="field-hint">Run an effect, synthesize a sound effect or record a clip. The result plays here, is saved to your audio library and can be downloaded or loaded as the next source.</p>
              <div className="row gap-8 wrap">
                <Badge>Trim</Badge><Badge>Fade</Badge><Badge>Denoise</Badge><Badge>Voice focus</Badge><Badge>Normalize</Badge><Badge>3-band EQ</Badge><Badge>Compressor</Badge><Badge>Limiter</Badge><Badge>Delay</Badge><Badge>Chorus</Badge><Badge>Phaser</Badge><Badge>Karaoke</Badge><Badge>Master</Badge><Badge>Pitch</Badge><Badge>Reverb</Badge><Badge>Reverse</Badge><Badge>FX Rack</Badge><Badge>SFX</Badge>
              </div>
            </section>
          )}
        </div>
      </div>

      <AssetPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={(assets) => { if (assets[0]) setSource(assets[0]); }}
        kinds={['audio']}
        title="Choose an audio asset"
        projectId={projectId || null}
      />
    </div>
  );
}
