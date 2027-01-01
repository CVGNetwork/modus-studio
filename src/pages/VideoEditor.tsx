import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { isPaneActive } from '../lib/panes';
import {
  Film, Upload, Plus, Undo2, Redo2, Save, Download, Trash2, Copy, Scissors, Play, Pause, RotateCcw, ZoomIn, ZoomOut,
  Layers, Type as TypeIcon, Image as ImageIcon, Music, Video, SlidersHorizontal, MonitorPlay, AlertTriangle, CheckCircle2,
  X, Library, Search, Eye, EyeOff, Volume2, VolumeX, ChevronLeft, ChevronRight, Clapperboard, Info, RefreshCw, Sparkles, Wand2,
  Keyboard, ClipboardPaste, ClipboardCopy, ChevronsLeft, ArrowLeft, ArrowRight, ArrowUp, Circle, Contrast, Blend,
} from 'lucide-react';
import { PageHeader, Badge, Segmented, RangeField, Spinner, InfoNote, EmptyState, AssetThumb, ProgressBar } from '../components/ui';
import { api, uploadAsset, runJob, fmtTime, formatBytes, timeAgo } from '../lib/api';
import { useAuth, useWorkspace, useToast } from '../lib/store';
import type { Asset } from '../lib/types';
import '../styles/video.css';
import '../styles/editor-pro.css';

type ClipKind = 'video' | 'image' | 'audio';
type Transition = 'cut' | 'fade' | 'dissolve' | 'wipe-left' | 'wipe-right' | 'slide-left' | 'slide-right' | 'slide-up' | 'zoom-in' | 'circle-open';
type ClipLook = 'none' | 'cinematic' | 'warm' | 'cool' | 'noir' | 'vivid' | 'tealorange' | 'vintage' | 'vhs' | 'dream';
type Clip = {
  id: string;
  track: number; // 0 = V1 base, 1 = V2 overlay, 2 = A1, 3 = A2
  kind: ClipKind;
  assetId: string;
  label?: string;
  start: number;
  duration: number;
  inPoint: number;
  sourceDuration?: number;
  speed: number;
  volume: number;
  reversed: boolean;
  brightness: number;
  contrast: number;
  saturation: number;
  transition: Transition;
  /** Filmora-style color look preset, rendered into the export by FFmpeg. */
  look?: ClipLook;
  overlayScale?: number;
  overlayX?: number | null;
  overlayY?: number | null;
  opacity?: number;
  chromaKey?: boolean;
};
type TextClip = {
  id: string;
  text: string;
  start: number;
  end: number;
  fontSize: number;
  color: string;
  position: 'top' | 'center' | 'bottom';
  background?: boolean;
};
type TimelineState = { clips: Clip[]; texts: TextClip[] };
type ExportSettings = { width: number; height: number; fps: number; format: 'mp4' | 'webm' | 'mov'; crf: number };
type Selection = { type: 'clip' | 'text'; id: string } | null;

type MediaAnalysis = {
  assetId: string;
  duration: number;
  silences: { start: number; end: number }[];
  speech: { start: number; end: number }[];
  scenes: { time: number; score: number }[];
  beats: { time: number; strength: number }[];
  loudness?: any[];
  stats: { speechSeconds: number; silenceSeconds: number; sceneCount: number; beatCount: number; bpm: number | null };
  engine: string;
};
type AiGradePreset = 'cinematic' | 'warm' | 'cool' | 'noir' | 'vivid' | 'clean';
type AiGoal = 'custom' | 'rough_cut' | 'scene_cut' | 'beat_sync' | 'short_form' | 'grade';
type AiEditOp =
  | { op: 'replace_track'; track: 0; clips: { assetId: string; start: number; duration: number; inPoint: number; speed?: number; volume?: number; transition?: 'cut' | 'fade' }[] }
  | { op: 'add_audio'; assetId: string; start?: number; volume?: number; loopToDuration?: boolean }
  | { op: 'set_grade'; preset: AiGradePreset }
  | { op: 'add_titles'; cues: { text: string; start: number; end: number }[] }
  | { op: 'set_export'; aspect: '16:9' | '9:16' | '1:1' };
type AiPlan = { engine: string; summary: string; analysis?: MediaAnalysis; ops: AiEditOp[]; notes: string[] };
type AiQuick = { goal: AiGoal; label: string; icon: any; hint: string };

const RULER_H = 30;
const LABEL_W = 84;
const ROWS: { id: string; key: string; sub: string; kind: 'video' | 'text' | 'audio'; track: number; height: number }[] = [
  { id: 'V1', key: 'V1', sub: 'BASE', kind: 'video', track: 0, height: 58 },
  { id: 'V2', key: 'V2', sub: 'OVERLAY', kind: 'video', track: 1, height: 58 },
  { id: 'T1', key: 'T1', sub: 'TITLES', kind: 'text', track: -1, height: 40 },
  { id: 'A1', key: 'A1', sub: 'AUDIO', kind: 'audio', track: 2, height: 44 },
  { id: 'A2', key: 'A2', sub: 'AUDIO', kind: 'audio', track: 3, height: 44 },
];
const RES_PRESETS = [
  { label: '1280 × 720 · 720p HD', w: 1280, h: 720 },
  { label: '1920 × 1080 · 1080p Full HD', w: 1920, h: 1080 },
  { label: '720 × 1280 · 9:16 Vertical HD', w: 720, h: 1280 },
  { label: '1080 × 1920 · 9:16 Vertical Full HD', w: 1080, h: 1920 },
  { label: '1080 × 1080 · 1:1 Square', w: 1080, h: 1080 },
  { label: '854 × 480 · 480p', w: 854, h: 480 },
];
const DEFAULT_EXPORT: ExportSettings = { width: 1280, height: 720, fps: 30, format: 'mp4', crf: 20 };

// AI Edit quick actions (the heavy lifting runs on the server with FFmpeg signal analysis).
const AI_QUICK: AiQuick[] = [
  { goal: 'rough_cut', label: 'Remove silences', icon: Wand2, hint: 'Cut silent gaps out of the source video' },
  { goal: 'scene_cut', label: 'Cut by scene', icon: Scissors, hint: 'Split the source at detected scene changes' },
  { goal: 'beat_sync', label: 'Cut to beat', icon: Music, hint: 'Cut the source on the selected music beat grid' },
  { goal: 'short_form', label: 'Short highlight', icon: Film, hint: 'Pick the strongest moments, add a vivid grade and switch to your chosen aspect' },
  { goal: 'grade', label: 'Cinematic grade', icon: Sparkles, hint: 'Apply a film-style color look to V1 and V2' },
];
// brightness, contrast, saturation
const AI_GRADE_PRESETS: Record<AiGradePreset, [number, number, number]> = {
  cinematic: [0, 1.08, 1.05], warm: [0.02, 1.04, 1.12], cool: [0, 1.05, 0.95], noir: [-0.02, 1.25, 0], vivid: [0.01, 1.1, 1.3], clean: [0, 1, 1],
};
const AI_ASPECT_DIMS: Record<string, { width: number; height: number }> = {
  '16:9': { width: 1920, height: 1080 }, '9:16': { width: 1080, height: 1920 }, '1:1': { width: 1080, height: 1080 },
};

// ---------- Pro FX library: transitions, looks, speed presets and title templates ----------
const TRANSITIONS: { id: Transition; label: string; desc: string; icon: any; xfade: boolean }[] = [
  { id: 'cut', label: 'Hard cut', desc: 'No transition. The clip starts at once.', icon: Scissors, xfade: false },
  { id: 'fade', label: 'Fade (dip to black)', desc: 'Fade in from black and out to black inside the clip (0.25 s).', icon: Contrast, xfade: false },
  { id: 'dissolve', label: 'Cross dissolve', desc: 'Blend from the previous clip across the cut point (0.5 s).', icon: Blend, xfade: true },
  { id: 'wipe-left', label: 'Wipe left', desc: 'The new clip wipes in from right to left across the cut (0.5 s).', icon: ArrowLeft, xfade: true },
  { id: 'wipe-right', label: 'Wipe right', desc: 'The new clip wipes in from left to right across the cut (0.5 s).', icon: ArrowRight, xfade: true },
  { id: 'slide-left', label: 'Slide left', desc: 'The new clip slides in from the right (0.5 s).', icon: ArrowLeft, xfade: true },
  { id: 'slide-right', label: 'Slide right', desc: 'The new clip slides in from the left (0.5 s).', icon: ArrowRight, xfade: true },
  { id: 'slide-up', label: 'Slide up', desc: 'The new clip rises in from the bottom (0.5 s).', icon: ArrowUp, xfade: true },
  { id: 'zoom-in', label: 'Zoom in', desc: 'The new clip zooms in from a larger scale (0.5 s).', icon: ZoomIn, xfade: true },
  { id: 'circle-open', label: 'Circle open', desc: 'The new clip opens through a growing circle (0.5 s).', icon: Circle, xfade: true },
];
const TRANSITION_IDS = new Set<string>(TRANSITIONS.map((t) => t.id));

const CLIP_LOOKS: { id: ClipLook; label: string; css: string; swatch: string }[] = [
  { id: 'none', label: 'None', css: '', swatch: 'linear-gradient(135deg,#6f7f72,#2a332c)' },
  { id: 'cinematic', label: 'Cinematic', css: 'contrast(1.08) saturate(0.94) sepia(0.06) hue-rotate(-6deg)', swatch: 'linear-gradient(135deg,#0f5c63,#e0a458)' },
  { id: 'warm', label: 'Warm', css: 'sepia(0.18) saturate(1.15) contrast(1.04)', swatch: 'linear-gradient(135deg,#ffb347,#c1440e)' },
  { id: 'cool', label: 'Cool', css: 'saturate(1.02) hue-rotate(8deg) contrast(1.04) brightness(0.99)', swatch: 'linear-gradient(135deg,#3b82f6,#93c5fd)' },
  { id: 'noir', label: 'Noir', css: 'grayscale(1) contrast(1.24) brightness(0.97)', swatch: 'linear-gradient(135deg,#e5e7eb,#111827)' },
  { id: 'vivid', label: 'Vivid', css: 'contrast(1.08) saturate(1.32) brightness(1.01)', swatch: 'linear-gradient(135deg,#ff4d6d,#38bdf8)' },
  { id: 'tealorange', label: 'Teal & Orange', css: 'contrast(1.08) saturate(1.12) sepia(0.1) hue-rotate(-10deg)', swatch: 'linear-gradient(135deg,#0d9488,#f97316)' },
  { id: 'vintage', label: 'Vintage', css: 'sepia(0.35) saturate(0.82) contrast(0.95) brightness(1.03)', swatch: 'linear-gradient(135deg,#d6c7a1,#8c6f4a)' },
  { id: 'vhs', label: 'VHS', css: 'contrast(0.93) saturate(1.2) brightness(1.03) hue-rotate(4deg)', swatch: 'linear-gradient(135deg,#a855f7,#22d3ee)' },
  { id: 'dream', label: 'Dream', css: 'blur(1px) brightness(1.05) contrast(0.9) saturate(1.08)', swatch: 'linear-gradient(135deg,#f9a8d4,#bfdbfe)' },
];
const LOOK_IDS = new Set<string>(CLIP_LOOKS.map((l) => l.id));
const SPEED_PRESETS = [0.25, 0.5, 1, 1.5, 2, 4];
const VOLUME_PRESETS: { v: number; label: string }[] = [
  { v: 0, label: 'Mute' }, { v: 0.5, label: '50%' }, { v: 1, label: '100%' }, { v: 1.5, label: '150%' },
];

type TitleTemplate = { id: string; label: string; desc: string; text: string; duration: number; style: Pick<TextClip, 'fontSize' | 'color' | 'position' | 'background'> };
const TITLE_TEMPLATES: TitleTemplate[] = [
  { id: 'intro', label: 'Intro title', desc: 'Large centered opening title', text: 'YOUR TITLE', duration: 3.5, style: { fontSize: 96, color: '#ffffff', position: 'center', background: false } },
  { id: 'lower-third', label: 'Lower third', desc: 'Boxed name tag at the bottom', text: 'Name · Role', duration: 4, style: { fontSize: 44, color: '#ff2333', position: 'bottom', background: true } },
  { id: 'caption', label: 'Caption bar', desc: 'Boxed caption at the bottom', text: 'Caption text here', duration: 2.5, style: { fontSize: 40, color: '#ffffff', position: 'bottom', background: true } },
  { id: 'quote', label: 'Quote card', desc: 'Boxed quote in the center', text: '“Your quote here”', duration: 4, style: { fontSize: 60, color: '#ffffff', position: 'center', background: true } },
  { id: 'end', label: 'End card', desc: 'Centered sign-off', text: 'Thanks for watching', duration: 4, style: { fontSize: 64, color: '#ffffff', position: 'center', background: false } },
  { id: 'impact', label: 'Bold impact', desc: 'Huge amber impact word', text: 'BOLD IMPACT', duration: 2, style: { fontSize: 120, color: '#ffb347', position: 'center', background: false } },
];

const SHORTCUTS: { keys: string; what: string }[] = [
  { keys: 'Space', what: 'Play / pause' },
  { keys: '← / →', what: 'Nudge playhead 1 s (Shift: 5 s)' },
  { keys: 'Ctrl + Z', what: 'Undo' },
  { keys: 'Ctrl + Y / Ctrl + Shift + Z', what: 'Redo' },
  { keys: 'S', what: 'Split the selected clip at the playhead' },
  { keys: 'Ctrl + D', what: 'Duplicate the selected clip or title' },
  { keys: 'Ctrl + C', what: 'Copy the selected clip' },
  { keys: 'Ctrl + V', what: 'Paste the copied clip at the playhead' },
  { keys: 'Delete / Backspace', what: 'Delete the selected clip or title' },
  { keys: 'Shift + Delete', what: 'Ripple delete: remove the clip and close the gap' },
  { keys: '?', what: 'Show or hide this shortcut list' },
  { keys: 'Esc', what: 'Close popovers' },
];

const uid = (p = '') => `${p}${Math.random().toString(36).slice(2, 10)}`;
const r2 = (n: number) => Math.round(n * 100) / 100;
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function assetDuration(asset: Asset, kind: ClipKind): number {
  if (kind === 'image') return 4;
  const d = Number(asset.meta?.duration);
  if (Number.isFinite(d) && d > 0.15) return r2(d);
  return kind === 'audio' ? 10 : 5;
}

function makeClip(asset: Asset, track: number, start: number): Clip {
  const kind: ClipKind = asset.kind === 'audio' ? 'audio' : asset.kind === 'image' || asset.kind === 'gif' ? 'image' : 'video';
  const resolvedTrack = kind === 'audio' ? Math.max(2, track) : Math.min(1, Math.max(0, track));
  const dur = assetDuration(asset, kind);
  const base: Clip = {
    id: uid('clip_'), track: resolvedTrack, kind, assetId: asset.id, label: asset.name,
    start: Math.max(0, r2(start)), duration: dur, inPoint: 0, sourceDuration: kind === 'image' ? undefined : dur,
    speed: 1, volume: kind === 'image' ? 0 : 1, reversed: false,
    brightness: 0, contrast: 1, saturation: 1, transition: 'cut', look: 'none',
  };
  if (resolvedTrack === 1) Object.assign(base, { overlayScale: 32, overlayX: null, overlayY: null, opacity: 1, chromaKey: false });
  return base;
}

function normalizeTimeline(raw: any, list: Asset[]): TimelineState {
  const clips: Clip[] = Array.isArray(raw?.clips)
    ? raw.clips.filter((c: any) => c && c.assetId && ['video', 'image', 'audio'].includes(c.kind)).map((c: any) => {
        const kind: ClipKind = c.kind;
        const asset = list.find((a) => a.id === c.assetId);
        let sourceDuration: number | undefined = kind === 'image' ? undefined : Number(c.sourceDuration) || undefined;
        if (kind !== 'image' && !sourceDuration) sourceDuration = asset ? assetDuration(asset, kind) : r2(Number(c.inPoint || 0) + Number(c.duration || 1) * Math.max(0.25, Number(c.speed) || 1));
        return {
          id: c.id || uid('clip_'), track: Number(c.track) || 0, kind, assetId: String(c.assetId), label: c.label || asset?.name || 'Clip',
          start: Math.max(0, Number(c.start) || 0), duration: Math.max(0.2, Number(c.duration) || 1), inPoint: Math.max(0, Number(c.inPoint) || 0), sourceDuration,
          speed: clamp(Number(c.speed) || 1, 0.25, 4), volume: clamp(Number(c.volume ?? (kind === 'image' ? 0 : 1)), 0, 2), reversed: Boolean(c.reversed),
          brightness: clamp(Number(c.brightness) || 0, -0.5, 0.5), contrast: clamp(Number(c.contrast) || 1, 0.2, 2), saturation: clamp(Number(c.saturation ?? 1), 0, 2),
          transition: (TRANSITION_IDS.has(String(c.transition)) ? c.transition : 'cut') as Transition,
          look: (LOOK_IDS.has(String(c.look)) ? c.look : 'none') as ClipLook,
          overlayScale: Number(c.overlayScale) || 32, overlayX: c.overlayX === null || c.overlayX === undefined ? null : Number(c.overlayX), overlayY: c.overlayY === null || c.overlayY === undefined ? null : Number(c.overlayY),
          opacity: clamp(Number(c.opacity ?? 1), 0.05, 1), chromaKey: Boolean(c.chromaKey),
        } as Clip;
      })
    : [];
  const texts: TextClip[] = Array.isArray(raw?.texts)
    ? raw.texts.filter((t: any) => t && typeof t.text === 'string').map((t: any) => ({
        id: t.id || uid('txt_'), text: t.text, start: Math.max(0, Number(t.start) || 0), end: Math.max((Number(t.start) || 0) + 0.3, Number(t.end) || 3),
        fontSize: clamp(Number(t.fontSize) || 54, 16, 200), color: /^#[0-9a-fA-F]{6}$/.test(t.color || '') ? t.color : '#ffffff',
        position: ['top', 'center', 'bottom'].includes(t.position) ? t.position : 'bottom', background: Boolean(t.background),
      }))
    : [];
  return { clips, texts };
}

function tcShort(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(1).padStart(4, '0')}`;
}

function rulerLabel(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// The FFmpeg overlay pass encodes with libx264 + yuva420p and needs an even pixel width.
// Snap the overlay scale to the nearest percentage that yields an even width at this output size.
function evenOverlayScale(scale: number | undefined, frameWidth: number): number {
  const raw = clamp(Number(scale ?? 100), 10, 100);
  const isEven = (s: number) => Math.round((frameWidth * s) / 100) % 2 === 0;
  if (isEven(raw)) return raw;
  for (let d = 0.25; d <= 4; d += 0.25) {
    const up = Math.min(100, raw + d);
    if (isEven(up)) return up;
    const down = Math.max(10, raw - d);
    if (isEven(down)) return down;
  }
  return raw;
}

function lookCss(clip: Clip): string {
  const look = CLIP_LOOKS.find((l) => l.id === (clip.look || 'none'))?.css || '';
  const adj = `brightness(${clamp(1 + (clip.brightness || 0), 0.2, 2)}) contrast(${clamp(clip.contrast || 1, 0.2, 2)}) saturate(${clamp(clip.saturation ?? 1, 0, 2)})`;
  return `${look ? `${look} ` : ''}${adj}`.trim();
}

function transitionTag(tr: Transition): string {
  if (tr === 'cut') return '';
  return (TRANSITIONS.find((t) => t.id === tr)?.label || tr).toUpperCase();
}

// CSS approximation of the rendered entrance transition for the program preview.
function previewTransitionStyle(c: Clip, playhead: number): CSSProperties {
  const dur = Math.max(0.2, c.duration);
  const local = clamp(playhead - c.start, 0, dur);
  const style: CSSProperties = {};
  if (c.transition === 'fade') {
    const pIn = clamp(local / 0.25, 0, 1);
    const pOut = clamp((dur - local) / 0.25, 0, 1);
    style.opacity = Math.min(pIn, pOut);
    return style;
  }
  if (c.transition === 'cut') return style;
  const T = Math.max(0.15, Math.min(0.5, dur * 0.4));
  const p = clamp(local / T, 0, 1);
  if (p >= 1) return style;
  const e = 1 - Math.pow(1 - p, 3);
  switch (c.transition) {
    case 'dissolve': style.opacity = e; break;
    case 'slide-left': style.transform = `translateX(${((1 - e) * 100).toFixed(2)}%)`; break;
    case 'slide-right': style.transform = `translateX(${(-(1 - e) * 100).toFixed(2)}%)`; break;
    case 'slide-up': style.transform = `translateY(${((1 - e) * 100).toFixed(2)}%)`; break;
    case 'zoom-in': style.transform = `scale(${(1 + (1 - e) * 0.35).toFixed(3)})`; style.opacity = e; break;
    case 'wipe-left': style.clipPath = `inset(0 0 0 ${((1 - e) * 100).toFixed(2)}%)`; break;
    case 'wipe-right': style.clipPath = `inset(0 ${((1 - e) * 100).toFixed(2)}% 0 0)`; break;
    case 'circle-open': style.clipPath = `circle(${(e * 75).toFixed(1)}% at 50% 50%)`; break;
  }
  return style;
}

type DragState = { kind: 'clip' | 'text'; id: string; mode: 'move' | 'trim-left' | 'trim-right'; startX: number; origTimeline: TimelineState; moved: boolean };

export default function VideoEditor() {
  const { canWrite } = useAuth();
  const toast = useToast();
  const { activeProjectId, refreshProjects } = useWorkspace();
  const [searchParams] = useSearchParams();
  const projectIdRef = useRef<string>(searchParams.get('project') || activeProjectId || '');
  const projectId = projectIdRef.current;

  const [loading, setLoading] = useState(true);
  const [hydrated, setHydrated] = useState(false);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [projectName, setProjectName] = useState('');
  const projectMetaRef = useRef<any>({});

  const [timeline, setTimelineState] = useState<TimelineState>({ clips: [], texts: [] });
  const timelineRef = useRef<TimelineState>({ clips: [], texts: [] });
  const historyRef = useRef<TimelineState[]>([]);
  const futureRef = useRef<TimelineState[]>([]);
  const [histVersion, setHistVersion] = useState(0);
  const dirtyRef = useRef(false);

  const [selected, setSelected] = useState<Selection>(null);
  const [rightTab, setRightTab] = useState<'inspect' | 'ai' | 'export'>('inspect');
  const [exportSettings, setExportSettings] = useState<ExportSettings>(DEFAULT_EXPORT);
  const [exportName, setExportName] = useState('Timeline Export');
  const [pxPerSec, setPxPerSec] = useState(70);
  const pxPerSecRef = useRef(70);
  pxPerSecRef.current = pxPerSec;
  const [playhead, setPlayhead] = useState(0);
  const playheadRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(false);
  const [previewTick, setPreviewTick] = useState(0);
  const [previewSize, setPreviewSize] = useState({ w: 640, h: 360 });

  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'local' | 'error'>('idle');
  const [lastSavedAt, setLastSavedAt] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportJob, setExportJob] = useState<any>(null);
  const [exportError, setExportError] = useState('');
  const [resultAsset, setResultAsset] = useState<Asset | null>(null);
  const [uploading, setUploading] = useState(false);
  const [binTab, setBinTab] = useState<'all' | 'video' | 'image' | 'audio'>('all');
  const [binQuery, setBinQuery] = useState('');
  const [projectOnly, setProjectOnly] = useState(false);
  const [clipboard, setClipboard] = useState<Clip | null>(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  // AI Edit panel state
  const [aiSourceId, setAiSourceId] = useState('');
  const [aiMessage, setAiMessage] = useState('');
  const [aiGoal, setAiGoal] = useState<AiGoal>('custom');
  const [aiAudioId, setAiAudioId] = useState('');
  const [aiTarget, setAiTarget] = useState(40);
  const [aiAspect, setAiAspect] = useState<'16:9' | '9:16' | '1:1'>('9:16');
  const [aiAnalyzing, setAiAnalyzing] = useState(false);
  const [aiPlanning, setAiPlanning] = useState(false);
  const [aiTranscribing, setAiTranscribing] = useState(false);
  const [aiElapsed, setAiElapsed] = useState(0);
  const [aiError, setAiError] = useState('');
  const [aiAnalysis, setAiAnalysis] = useState<MediaAnalysis | null>(null);
  const [aiPlan, setAiPlan] = useState<AiPlan | null>(null);
  const [aiNotes, setAiNotes] = useState<string[]>([]);
  const [aiApplied, setAiApplied] = useState('');

  const fileInputRef = useRef<HTMLInputElement>(null);
  const lanesRef = useRef<HTMLDivElement>(null);
  const previewSurfaceRef = useRef<HTMLDivElement>(null);
  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const exportSettingsRef = useRef(exportSettings);
  exportSettingsRef.current = exportSettings;
  const exportNameRef = useRef(exportName);
  exportNameRef.current = exportName;

  // ---------- Helpers ----------
  const assetById = (id: string) => assets.find((a) => a.id === id) || null;
  const selectedClip = selected?.type === 'clip' ? timeline.clips.find((c) => c.id === selected.id) || null : null;
  const selectedText = selected?.type === 'text' ? timeline.texts.find((t) => t.id === selected.id) || null : null;

  const totalDuration = useMemo(() => {
    const ends = [...timeline.clips.map((c) => c.start + c.duration), ...timeline.texts.map((t) => t.end), 1];
    return Math.max(...ends, 1);
  }, [timeline]);
  const totalDurationRef = useRef(totalDuration);
  totalDurationRef.current = totalDuration;
  const hasContent = timeline.clips.length > 0 || timeline.texts.length > 0;
  const hasContentRef = useRef(false);
  hasContentRef.current = hasContent;

  const canUndo = histVersion >= 0 && historyRef.current.length > 0;
  const canRedo = histVersion >= 0 && futureRef.current.length > 0;

  function selectClip(id: string) {
    setSelected({ type: 'clip', id });
    setRightTab('inspect');
  }
  function selectText(id: string) {
    setSelected({ type: 'text', id });
    setRightTab('inspect');
  }

  function validateSelection(next: TimelineState) {
    setSelected((sel) => {
      if (!sel) return sel;
      if (sel.type === 'clip' && next.clips.some((c) => c.id === sel.id)) return sel;
      if (sel.type === 'text' && next.texts.some((t) => t.id === sel.id)) return sel;
      return null;
    });
  }

  function applyTimeline(next: TimelineState, record = true) {
    if (record) {
      historyRef.current.push(timelineRef.current);
      if (historyRef.current.length > 80) historyRef.current.shift();
      futureRef.current = [];
      setHistVersion((v) => v + 1);
    }
    timelineRef.current = next;
    setTimelineState(next);
    dirtyRef.current = true;
  }

  function undo() {
    const prev = historyRef.current.pop();
    if (!prev) return;
    futureRef.current.push(timelineRef.current);
    timelineRef.current = prev;
    setTimelineState(prev);
    setHistVersion((v) => v + 1);
    validateSelection(prev);
    dirtyRef.current = true;
    toast.info('Undo');
  }
  function redo() {
    const next = futureRef.current.pop();
    if (!next) return;
    historyRef.current.push(timelineRef.current);
    timelineRef.current = next;
    setTimelineState(next);
    setHistVersion((v) => v + 1);
    validateSelection(next);
    dirtyRef.current = true;
    toast.info('Redo');
  }

  function seekTo(t: number) {
    const v = clamp(t, 0, Math.max(0, totalDurationRef.current));
    playheadRef.current = v;
    setPlayhead(v);
  }
  function togglePlay() {
    if (!hasContentRef.current) return;
    const total = Math.max(1, totalDurationRef.current);
    if (!playingRef.current && playheadRef.current >= total - 0.05) {
      playheadRef.current = 0;
      setPlayhead(0);
    }
    setPlaying((p) => {
      playingRef.current = !p;
      return !p;
    });
  }
  // ---------- Load assets + saved project timeline + pending clip ----------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const assetsRes = await api('/api/assets?limit=500');
        if (cancelled) return;
        let list: Asset[] = assetsRes.assets || [];
        let saved: TimelineState | null = null;
        let loadedSettings: Partial<ExportSettings> = {};
        let loadedName = '';
        let pName = '';
        if (projectId) {
          try {
            const pd = await api(`/api/projects/${projectId}`);
            if (cancelled) return;
            const p = pd.project;
            projectMetaRef.current = p.meta || {};
            pName = p.name || '';
            setProjectName(pName);
            const t = p.meta?.studioState?.timeline;
            if (t) {
              saved = normalizeTimeline(t, list);
              if (t.exportSettings) loadedSettings = t.exportSettings;
              if (t.name) loadedName = t.name;
            }
          } catch {
            /* project may not exist any more — keep working locally */
          }
        }
        let localDraft: any = null;
        try { localDraft = JSON.parse(localStorage.getItem('modus.editor.autosave') || 'null'); } catch {}
        let recovered = false;
        const draftMatches = localDraft && localDraft.timeline && ((localDraft.projectId || '') === (projectId || ''));
        const draftHasContent = localDraft?.timeline && ((localDraft.timeline.clips?.length || 0) + (localDraft.timeline.texts?.length || 0) > 0);
        if (!saved && draftMatches && draftHasContent) {
          saved = normalizeTimeline(localDraft.timeline, list);
          loadedSettings = localDraft.exportSettings || {};
          loadedName = localDraft.name || loadedName;
          recovered = true;
        }
        let initial: TimelineState = saved || { clips: [], texts: [] };
        let pendingClip: Clip | null = null;
        try {
          const pending = JSON.parse(localStorage.getItem('modus.editor.pending') || 'null');
          if (pending?.assetId) {
            let a = list.find((x) => x.id === pending.assetId) || null;
            if (!a) {
              try { const ad = await api(`/api/assets/${pending.assetId}`); const fetched = ad.asset as Asset; a = fetched; list = [fetched, ...list]; } catch {}
            }
            if (a) {
              const targetTrack = a.kind === 'audio' ? 2 : 0;
              const existing = initial.clips.filter((c) => c.track === targetTrack);
              const startAt = existing.length ? r2(Math.max(...existing.map((c) => c.start + c.duration)) + 0.1) : 0;
              pendingClip = makeClip(a, targetTrack, startAt);
              initial = { ...initial, clips: [...initial.clips, pendingClip] };
            }
            localStorage.removeItem('modus.editor.pending');
          }
        } catch {}
        if (cancelled) return;
        timelineRef.current = initial;
        setTimelineState(initial);
        historyRef.current = [];
        futureRef.current = [];
        setAssets(list);
        setExportSettings((prev) => ({ ...DEFAULT_EXPORT, ...prev, ...loadedSettings }));
        setExportName(loadedName || (pName ? `${pName} — cut` : 'Timeline Export'));
        setHydrated(true);
        if (recovered) toast.info('Recovered the last local autosave for this editor.');
        if (pendingClip) {
          setSelected({ type: 'clip', id: pendingClip.id });
          setRightTab('inspect');
          toast.success('Clip received from the studio. Added to the timeline.');
        }
      } catch (e: any) {
        if (!cancelled) { toast.error(e?.message || 'Could not load the editor.'); setHydrated(true); }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- Playback loop ----------
  useEffect(() => {
    if (!playing) return;
    const total = Math.max(1, totalDurationRef.current);
    let raf = 0;
    let last = performance.now();
    let cur = playheadRef.current;
    if (cur >= total - 0.05) { cur = 0; playheadRef.current = 0; setPlayhead(0); }
    const tick = (now: number) => {
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      cur += dt;
      if (cur >= total) {
        cur = total;
        playheadRef.current = total;
        setPlayhead(total);
        playingRef.current = false;
        setPlaying(false);
        return;
      }
      playheadRef.current = cur;
      setPlayhead(cur);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  // Keyboard shortcuts (editing, clipboard, ripple delete, playhead, help)
  const keyHandlersRef = useRef({
    undo, redo, togglePlay, duplicateSelected, deleteSelected, rippleDeleteSelected, copySelected, pasteClipboard, splitSelected,
    seekBy: (delta: number) => seekTo(playheadRef.current + delta),
    toggleHelp: () => setHelpOpen((v) => !v),
    closePopovers: () => { setHelpOpen(false); setTemplateOpen(false); },
  });
  keyHandlersRef.current = {
    undo, redo, togglePlay, duplicateSelected, deleteSelected, rippleDeleteSelected, copySelected, pasteClipboard, splitSelected,
    seekBy: (delta: number) => seekTo(playheadRef.current + delta),
    toggleHelp: () => setHelpOpen((v) => !v),
    closePopovers: () => { setHelpOpen(false); setTemplateOpen(false); },
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The editor stays alive in the background; ignore shortcuts while another tab is active.
      if (!isPaneActive('/editor')) return;
      const t = e.target as HTMLElement | null;
      const typing = Boolean(t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable));
      if (typing) return;
      const mod = e.ctrlKey || e.metaKey;
      const h = keyHandlersRef.current;
      const key = e.key.toLowerCase();
      if (mod && key === 'z') {
        e.preventDefault();
        if (e.shiftKey) h.redo(); else h.undo();
      } else if (mod && key === 'y') {
        e.preventDefault();
        h.redo();
      } else if (mod && key === 'd') {
        e.preventDefault();
        h.duplicateSelected();
      } else if (mod && key === 'c') {
        if (window.getSelection()?.toString()) return;
        e.preventDefault();
        h.copySelected();
      } else if (mod && key === 'v') {
        e.preventDefault();
        h.pasteClipboard();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        if (e.shiftKey) h.rippleDeleteSelected(); else h.deleteSelected();
      } else if (key === 's' && !mod && !e.altKey) {
        e.preventDefault();
        h.splitSelected();
      } else if (e.code === 'Space') {
        e.preventDefault();
        h.togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        h.seekBy(e.shiftKey ? -5 : -1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        h.seekBy(e.shiftKey ? 5 : 1);
      } else if (e.key === '?') {
        e.preventDefault();
        h.toggleHelp();
      } else if (e.key === 'Escape') {
        h.closePopovers();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Close the Templates / Shortcuts popovers on any click outside their wrapper.
  useEffect(() => {
    if (!templateOpen && !helpOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement | null)?.closest('.ve-tool-wrap')) {
        setTemplateOpen(false);
        setHelpOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown);
    return () => window.removeEventListener('pointerdown', onDown);
  }, [templateOpen, helpOpen]);

  // Keep playhead inside timeline
  useEffect(() => {
    if (playhead > totalDuration) seekTo(totalDuration);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalDuration]);

  // Measure preview surface for accurate title scaling
  useEffect(() => {
    const el = previewSurfaceRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) setPreviewSize({ w: r.width, h: r.height });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [hydrated, exportSettings.width, exportSettings.height]);

  // ---------- Autosave (local + project) ----------
  useEffect(() => {
    if (!hydrated) return;
    const t = setTimeout(async () => {
      const snap = { projectId: projectId || '', timeline: timelineRef.current, exportSettings, name: exportName, savedAt: Date.now() };
      try { localStorage.setItem('modus.editor.autosave', JSON.stringify(snap)); } catch {}
      if (projectId && canWrite) {
        setSaveStatus('saving');
        try {
          const prevMeta = projectMetaRef.current || {};
          const studioState = {
            ...(prevMeta.studioState || {}),
            timeline: {
              clips: timelineRef.current.clips, texts: timelineRef.current.texts,
              exportSettings, name: exportName, updatedAt: new Date().toISOString(),
            },
          };
          const { project } = await api(`/api/projects/${projectId}`, { method: 'PATCH', body: { meta: { studioState } } });
          projectMetaRef.current = project.meta || prevMeta;
          setSaveStatus('saved');
          setLastSavedAt(new Date().toLocaleTimeString());
        } catch {
          setSaveStatus('error');
        }
      } else {
        setSaveStatus('local');
        setLastSavedAt(new Date().toLocaleTimeString());
      }
    }, 1200);
    return () => clearTimeout(t);
  }, [timeline, exportSettings, exportName, hydrated, projectId, canWrite]);

  useEffect(() => {
    const onUnload = () => {
      try {
        localStorage.setItem('modus.editor.autosave', JSON.stringify({ projectId: projectId || '', timeline: timelineRef.current, exportSettings: exportSettingsRef.current, name: exportNameRef.current, savedAt: Date.now() }));
      } catch {}
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [projectId]);

  // ---------- Editing actions ----------
  function addAssetToTrack(asset: Asset, requestedTrack: number) {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    if (asset.kind === 'audio') requestedTrack = Math.max(2, Math.min(3, requestedTrack));
    else requestedTrack = Math.min(1, Math.max(0, requestedTrack));
    const cur = timelineRef.current;
    const existing = cur.clips.filter((c) => c.track === requestedTrack);
    const startAt = existing.length ? r2(Math.max(...existing.map((c) => c.start + c.duration)) + 0.08) : 0;
    const clip = makeClip(asset, requestedTrack, startAt);
    applyTimeline({ ...cur, clips: [...cur.clips, clip] });
    setSelected({ type: 'clip', id: clip.id });
    setRightTab('inspect');
  }

  function addTitleAtPlayhead() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    const start = r2(playheadRef.current);
    const text: TextClip = { id: uid('txt_'), text: 'YOUR TITLE', start, end: r2(start + 3), fontSize: 54, color: '#ffffff', position: 'bottom', background: false };
    applyTimeline({ ...timelineRef.current, texts: [...timelineRef.current.texts, text] });
    setSelected({ type: 'text', id: text.id });
    setRightTab('inspect');
  }

  function patchClip(id: string, patch: Partial<Clip>) {
    const next = {
      ...timelineRef.current,
      clips: timelineRef.current.clips.map((c) => {
        if (c.id !== id) return c;
        const merged: Clip = { ...c, ...patch };
        merged.track = merged.kind === 'audio' ? clamp(merged.track, 2, 3) : clamp(merged.track, 0, 1);
        merged.start = Math.max(0, Number.isFinite(merged.start) ? merged.start : c.start);
        merged.volume = clamp(Number.isFinite(merged.volume) ? merged.volume : c.volume, 0, 2);
        merged.speed = clamp(Number.isFinite(merged.speed) ? merged.speed : c.speed, 0.25, 4);
        merged.brightness = clamp(Number.isFinite(merged.brightness) ? merged.brightness : c.brightness, -0.5, 0.5);
        merged.contrast = clamp(Number.isFinite(merged.contrast) ? merged.contrast : c.contrast, 0.2, 2);
        merged.saturation = clamp(Number.isFinite(merged.saturation) ? merged.saturation : c.saturation, 0, 2);
        merged.transition = (TRANSITION_IDS.has(String(merged.transition)) ? merged.transition : 'cut') as Transition;
        merged.look = (LOOK_IDS.has(String(merged.look)) ? merged.look : 'none') as ClipLook;
        if (merged.kind !== 'image' && merged.sourceDuration) {
          const maxIn = Math.max(0, merged.sourceDuration - 0.3 * merged.speed);
          merged.inPoint = clamp(Number.isFinite(merged.inPoint) ? merged.inPoint : c.inPoint, 0, maxIn);
          const maxDur = Math.max(0.3, (merged.sourceDuration - merged.inPoint) / merged.speed);
          merged.duration = clamp(Number.isFinite(merged.duration) ? merged.duration : c.duration, 0.3, maxDur);
        } else {
          merged.duration = Math.max(0.3, Number.isFinite(merged.duration) ? merged.duration : c.duration);
        }
        if (merged.track === 1) {
          merged.overlayScale = clamp(Number(merged.overlayScale ?? 32), 10, 100);
          merged.overlayX = merged.overlayX === null || merged.overlayX === undefined || Number.isNaN(Number(merged.overlayX)) ? null : clamp(Number(merged.overlayX), 0, 100);
          merged.overlayY = merged.overlayY === null || merged.overlayY === undefined || Number.isNaN(Number(merged.overlayY)) ? null : clamp(Number(merged.overlayY), 0, 100);
          merged.opacity = clamp(Number(merged.opacity ?? 1), 0.05, 1);
          merged.chromaKey = Boolean(merged.chromaKey);
        }
        if (merged.kind === 'image') { merged.volume = 0; merged.reversed = false; merged.inPoint = 0; merged.speed = 1; }
        return merged;
      }),
    };
    applyTimeline(next);
  }

  function patchText(id: string, patch: Partial<TextClip>) {
    const next = {
      ...timelineRef.current,
      texts: timelineRef.current.texts.map((t) => {
        if (t.id !== id) return t;
        const m = { ...t, ...patch };
        m.start = Math.max(0, Number.isFinite(m.start) ? m.start : t.start);
        m.end = Math.max(m.start + 0.3, Number.isFinite(m.end) ? m.end : t.end);
        m.fontSize = clamp(Number.isFinite(m.fontSize) ? m.fontSize : t.fontSize, 16, 200);
        return m;
      }),
    };
    applyTimeline(next);
  }

  function deleteSelected() {
    if (!canWrite) return;
    const sel = selected;
    if (!sel) return;
    const cur = timelineRef.current;
    if (sel.type === 'clip') applyTimeline({ ...cur, clips: cur.clips.filter((c) => c.id !== sel.id) });
    else applyTimeline({ ...cur, texts: cur.texts.filter((t) => t.id !== sel.id) });
    setSelected(null);
  }

  function splitSelected() {
    if (!canWrite) return;
    const c = selectedClip;
    if (!c) return;
    const t = playheadRef.current;
    if (t <= c.start + 0.15 || t >= c.start + c.duration - 0.15) {
      toast.info('Place the playhead inside the selected clip, then split.');
      return;
    }
    const leftDur = r2(t - c.start);
    const rightDur = r2(c.duration - leftDur);
    const speed = Math.max(0.25, c.speed || 1);
    const rightIn = c.kind === 'image' ? 0 : clamp(r2(c.inPoint + leftDur * speed), 0, Math.max(0, (c.sourceDuration || 9999) - 0.1));
    const left: Clip = { ...c, duration: leftDur };
    const right: Clip = { ...c, id: uid('clip_'), start: r2(t), duration: rightDur, inPoint: rightIn };
    const cur = timelineRef.current;
    const idx = cur.clips.findIndex((x) => x.id === c.id);
    const nextClips = cur.clips.map((x) => (x.id === c.id ? left : x));
    nextClips.splice(idx + 1, 0, right);
    applyTimeline({ ...cur, clips: nextClips });
    setSelected({ type: 'clip', id: right.id });
    toast.success('Clip split at the playhead.');
  }

  function duplicateSelected() {
    if (!canWrite) return;
    const sel = selected;
    if (!sel) return;
    const cur = timelineRef.current;
    if (sel.type === 'clip') {
      const c = cur.clips.find((x) => x.id === sel.id);
      if (!c) return;
      const copy: Clip = { ...c, id: uid('clip_'), start: r2(c.start + c.duration + 0.08) };
      applyTimeline({ ...cur, clips: [...cur.clips, copy] });
      setSelected({ type: 'clip', id: copy.id });
    } else {
      const t = cur.texts.find((x) => x.id === sel.id);
      if (!t) return;
      const copy: TextClip = { ...t, id: uid('txt_'), start: r2(t.start + 0.5), end: r2(t.end + 0.5) };
      applyTimeline({ ...cur, texts: [...cur.texts, copy] });
      setSelected({ type: 'text', id: copy.id });
    }
  }

  function copySelected() {
    const c = selectedClip;
    if (!c) { toast.info('Select a clip to copy.'); return; }
    setClipboard({ ...c });
    toast.info(`Copied “${c.label || 'clip'}”. Press Ctrl+V to paste at the playhead.`);
  }

  function pasteClipboard() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    if (!clipboard) { toast.info('Copy a clip first: select it and press Ctrl+C.'); return; }
    const cur = timelineRef.current;
    const copy: Clip = { ...clipboard, id: uid('clip_'), start: r2(Math.max(0, playheadRef.current)) };
    applyTimeline({ ...cur, clips: [...cur.clips, copy] });
    setSelected({ type: 'clip', id: copy.id });
    setRightTab('inspect');
    toast.success('Clip pasted at the playhead.');
  }

  function rippleDeleteSelected() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    const c = selectedClip;
    if (!c) { toast.info('Select a clip on the timeline to ripple delete.'); return; }
    const cur = timelineRef.current;
    const clips = cur.clips
      .filter((x) => x.id !== c.id)
      .map((x) => (x.track === c.track && x.start >= c.start - 0.01 ? { ...x, start: Math.max(0, r2(x.start - c.duration)) } : x));
    applyTimeline({ ...cur, clips });
    setSelected(null);
    const trackName = c.track === 0 ? 'V1' : c.track === 1 ? 'V2' : c.track === 2 ? 'A1' : 'A2';
    toast.success(`Ripple deleted: removed the clip and closed the gap on ${trackName}.`);
  }

  function muteSelected() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    const c = selectedClip;
    if (!c) return;
    if (c.kind === 'image') { toast.info('Image clips have no audio.'); return; }
    patchClip(c.id, { volume: c.volume > 0 ? 0 : 1 });
  }

  function duckMusic() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    const cur = timelineRef.current;
    const videosWithAudio = cur.clips.filter((c) => (c.track === 0 || c.track === 1) && c.kind === 'video' && c.volume > 0.05);
    const music = cur.clips.filter((c) => c.kind === 'audio' && c.track >= 2);
    if (!music.length) { toast.info('No music clips on A1/A2 to duck. Add an audio clip first.'); return; }
    let changed = 0;
    let already = 0;
    const clips = cur.clips.map((c) => {
      if (c.kind !== 'audio' || c.track < 2) return c;
      const overlaps = videosWithAudio.some((v) => v.start < c.start + c.duration - 0.01 && v.start + v.duration > c.start + 0.01);
      if (!overlaps) return c;
      if (c.volume <= 0.3 + 0.001) { already++; return c; }
      changed++;
      return { ...c, volume: 0.3 };
    });
    if (changed > 0) {
      applyTimeline({ ...cur, clips });
      toast.success(`Ducked ${changed} music clip${changed === 1 ? '' : 's'} to 30% under video clips with sound. Undo with Ctrl+Z.`);
      return;
    }
    if (already > 0) { toast.info('Music under video audio is already ducked to 30% or lower.'); return; }
    const sel = selectedClip;
    if (sel && sel.kind === 'audio') {
      applyTimeline({ ...cur, clips: cur.clips.map((c) => (c.id === sel.id ? { ...c, volume: 0.3 } : c)) });
      toast.success('Ducked the selected music clip to 30%. Undo with Ctrl+Z.');
      return;
    }
    toast.info('No A1/A2 music overlaps a video clip with sound on V1/V2. Move music under a video clip, or select an audio clip and press Duck music.');
  }

  function addTitleFromTemplate(tpl: TitleTemplate) {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    const start = r2(Math.max(0, playheadRef.current));
    const text: TextClip = {
      id: uid('txt_'), text: tpl.text, start, end: r2(start + tpl.duration),
      fontSize: tpl.style.fontSize, color: tpl.style.color, position: tpl.style.position, background: tpl.style.background,
    };
    applyTimeline({ ...timelineRef.current, texts: [...timelineRef.current.texts, text] });
    setSelected({ type: 'text', id: text.id });
    setRightTab('inspect');
    setTemplateOpen(false);
    toast.success(`${tpl.label} added at the playhead.`);
  }

  function restyleSelectedText(tpl: TitleTemplate) {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    const t = selectedText;
    if (!t) return;
    patchText(t.id, { ...tpl.style });
    toast.success(`Applied the ${tpl.label} style to the selected title.`);
  }

  // ---------- Timeline drag / trim ----------
  function beginDrag(e: RPointerEvent<HTMLDivElement>, kind: 'clip' | 'text', id: string, mode: DragState['mode']) {
    if (!canWrite || e.button !== 0) return;
    if (mode === 'move' && e.target !== e.currentTarget && (e.target as HTMLElement).closest('.ve-trim')) return;
    e.stopPropagation();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
    if (kind === 'clip') selectClip(id); else selectText(id);
    dragRef.current = { kind, id, mode, startX: e.clientX, origTimeline: timelineRef.current, moved: false };
  }

  function moveDrag(e: RPointerEvent<HTMLDivElement>, kind: 'clip' | 'text', id: string) {
    const d = dragRef.current;
    if (!d || d.kind !== kind || d.id !== id) return;
    e.stopPropagation();
    const delta = (e.clientX - d.startX) / pxPerSecRef.current;
    if (Math.abs(delta) < 0.003) return;
    d.moved = true;
    const orig = d.origTimeline;
    if (kind === 'clip') {
      const oc = orig.clips.find((c) => c.id === id);
      if (!oc) return;
      let nc: Clip = oc;
      const minDur = 0.3;
      if (d.mode === 'move') {
        nc = { ...oc, start: Math.max(0, Math.round((oc.start + delta) * 10) / 10) };
      } else if (d.mode === 'trim-left') {
        if (oc.kind === 'image') {
          const ns = Math.max(0, Math.min(oc.start + oc.duration - minDur, oc.start + delta));
          nc = { ...oc, start: r2(ns), duration: r2(oc.duration - (ns - oc.start)) };
        } else {
          const speed = Math.max(0.25, oc.speed || 1);
          const minStart = Math.max(0, oc.start - oc.inPoint / speed);
          const maxStart = oc.start + oc.duration - minDur;
          const ns = Math.max(minStart, Math.min(maxStart, oc.start + delta));
          const ds = ns - oc.start;
          nc = { ...oc, start: r2(ns), duration: Math.max(minDur, r2(oc.duration - ds)), inPoint: Math.max(0, r2(oc.inPoint + ds * speed)) };
        }
      } else {
        let nd = Math.max(minDur, oc.duration + delta);
        if (oc.kind !== 'image' && oc.sourceDuration) {
          const speed = Math.max(0.25, oc.speed || 1);
          const avail = Math.max(minDur, (oc.sourceDuration - oc.inPoint) / speed);
          nd = Math.min(avail, nd);
        }
        nc = { ...oc, duration: r2(nd) };
      }
      const next: TimelineState = { ...timelineRef.current, clips: orig.clips.map((c) => (c.id === id ? nc : c)) };
      timelineRef.current = next;
      setTimelineState(next);
    } else {
      const ot = orig.texts.find((t) => t.id === id);
      if (!ot) return;
      const ds = Math.round(delta * 20) / 20;
      const ns = Math.max(0, r2(ot.start + ds));
      const ne = Math.max(ns + 0.3, r2(ot.end + ds));
      const next: TimelineState = { ...timelineRef.current, texts: orig.texts.map((t) => (t.id === id ? { ...t, start: ns, end: ne } : t)) };
      timelineRef.current = next;
      setTimelineState(next);
    }
  }

  function endDrag(e: RPointerEvent<HTMLDivElement>, kind: 'clip' | 'text', id: string) {
    const d = dragRef.current;
    if (!d || d.kind !== kind || d.id !== id) return;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
    if (d.moved) {
      historyRef.current.push(d.origTimeline);
      if (historyRef.current.length > 80) historyRef.current.shift();
      futureRef.current = [];
      setHistVersion((v) => v + 1);
      dirtyRef.current = true;
    }
    dragRef.current = null;
  }

  function seekFromLaneEvent(e: RPointerEvent<HTMLDivElement>) {
    const lanes = lanesRef.current;
    if (!lanes) return;
    const rect = lanes.getBoundingClientRect();
    seekTo((e.clientX - rect.left) / pxPerSecRef.current);
  }

  // ---------- Uploads / save / export ----------
  async function handleUpload(files: FileList | null) {
    if (!files || !files.length) return;
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const { asset } = await uploadAsset(file, { projectId: projectId || null, tags: ['editor', 'upload'], source: 'video-editor' });
        setAssets((prev) => [asset, ...prev.filter((x) => x.id !== asset.id)]);
        toast.success(`Uploaded "${asset.name}".`);
      }
    } catch (e: any) {
      toast.error(e?.message || 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function saveVersion() {
    if (!projectId) { toast.info('Open the editor inside a project to save project versions.'); return; }
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    try {
      await api(`/api/projects/${projectId}/versions`, { method: 'POST', body: { note: `Video Editor timeline — ${exportName}` } });
      toast.success('Project version saved. Restore it later from the project workspace.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not save the project version.');
    }
  }

  async function exportTimeline() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    setRightTab('export');
    const cur = timelineRef.current;
    const base = cur.clips.filter((c) => c.track === 0 && (c.kind === 'video' || c.kind === 'image'));
    if (!base.length) { toast.error('Add at least one video or image clip to track V1 before exporting.'); return; }
    setExporting(true);
    setExportError('');
    setExportJob(null);
    setResultAsset(null);
    try {
      const payload = {
        width: exportSettings.width, height: exportSettings.height, fps: exportSettings.fps, format: exportSettings.format, crf: exportSettings.crf,
        name: exportName.trim() || 'Timeline Export', projectId: projectId || undefined,
        clips: cur.clips.map((c) => ({
          track: c.track, kind: c.kind, assetId: c.assetId, label: c.label,
          start: Number(c.start.toFixed(3)), duration: Number(c.duration.toFixed(3)), inPoint: Number(c.inPoint.toFixed(3)),
          speed: c.kind === 'image' ? 1 : c.speed, volume: c.kind === 'image' ? 0 : c.volume, reversed: c.kind === 'video' ? c.reversed : false,
          brightness: c.brightness, contrast: c.contrast, saturation: c.saturation, transition: c.transition, look: c.look || 'none',
          overlayScale: c.track === 1 ? evenOverlayScale(c.overlayScale, exportSettings.width) : undefined,
          overlayX: c.track === 1 && c.overlayX !== null && c.overlayX !== undefined ? c.overlayX : undefined,
          overlayY: c.track === 1 && c.overlayY !== null && c.overlayY !== undefined ? c.overlayY : undefined,
          opacity: c.track === 1 ? c.opacity : undefined, chromaKey: c.track === 1 ? Boolean(c.chromaKey) : undefined,
        })),
        texts: cur.texts.map((t) => ({ start: Number(t.start.toFixed(3)), end: Number(t.end.toFixed(3)), text: t.text, fontSize: t.fontSize, color: t.color, position: t.position, font: 'Arial Black', background: Boolean(t.background) })),
      };
      const done = await runJob('timeline_render', payload, (j) => setExportJob(j));
      const asset: Asset | undefined = done.asset || done.output?.asset;
      if (!asset) throw new Error('The export finished without an output asset.');
      setResultAsset(asset);
      setAssets((prev) => [asset, ...prev.filter((x) => x.id !== asset.id)]);
      refreshProjects();
      toast.success('Timeline export complete and saved to the library.');
    } catch (e: any) {
      setExportError(e?.message || 'The export failed.');
      toast.error(e?.message || 'The export failed.');
    } finally {
      setExporting(false);
    }
  }

  // ---------- AI Edit assistant ----------
  const aiBusy = aiAnalyzing || aiPlanning || aiTranscribing;
  const videoAssets = useMemo(() => assets.filter((a) => a.kind === 'video'), [assets]);
  const audioAssets = useMemo(() => assets.filter((a) => a.kind === 'audio'), [assets]);
  const aiSourceAsset = useMemo(() => videoAssets.find((a) => a.id === aiSourceId) || null, [videoAssets, aiSourceId]);

  // Pick a sensible source video when the library or timeline changes.
  useEffect(() => {
    if (aiSourceId && videoAssets.some((a) => a.id === aiSourceId)) return;
    const selClip = selected?.type === 'clip' ? timeline.clips.find((c) => c.id === selected.id) : null;
    const fromSel = selClip && selClip.kind === 'video' && selClip.track === 0 ? selClip.assetId : '';
    const firstBase = [...timeline.clips].filter((c) => c.track === 0 && c.kind === 'video').sort((a, b) => a.start - b.start)[0]?.assetId || '';
    const pick = fromSel || firstBase || videoAssets[0]?.id || '';
    if (pick && pick !== aiSourceId) {
      setAiSourceId(pick);
      setAiAnalysis(null);
      setAiPlan(null);
      setAiNotes([]);
      setAiError('');
      setAiApplied('');
    }
  }, [aiSourceId, videoAssets, timeline.clips, selected]);

  // Pick a default music asset for beat sync.
  useEffect(() => {
    if (aiAudioId && audioAssets.some((a) => a.id === aiAudioId)) return;
    const first = audioAssets[0]?.id || '';
    if (first && first !== aiAudioId) setAiAudioId(first);
  }, [aiAudioId, audioAssets]);

  // Elapsed timer for local analysis / planning / transcription.
  useEffect(() => {
    if (!aiBusy) return;
    const started = Date.now();
    setAiElapsed(0);
    const id = window.setInterval(() => setAiElapsed(Math.floor((Date.now() - started) / 1000)), 500);
    return () => window.clearInterval(id);
  }, [aiBusy]);

  function aiPickSource(id: string) {
    setAiSourceId(id);
    setAiAnalysis(null);
    setAiPlan(null);
    setAiNotes([]);
    setAiError('');
    setAiApplied('');
  }

  async function runAiAnalyze(force = false) {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    if (!aiSourceAsset) { setAiError('Choose a source video first.'); return; }
    setAiAnalyzing(true);
    setAiError('');
    setAiPlan(null);
    setAiNotes([]);
    setAiApplied('');
    try {
      const data = await api('/api/ai-edit/analyze', { body: { assetId: aiSourceAsset.id, force: force || undefined } });
      if (!data?.analysis) throw new Error('The server returned no analysis.');
      setAiAnalysis(data.analysis as MediaAnalysis);
      toast.success(`Source analyzed: ${tcShort(Number(data.analysis.duration) || 0)}.`);
    } catch (e: any) {
      setAiError(e?.message || 'Analysis failed.');
      toast.error(e?.message || 'Analysis failed.');
    } finally {
      setAiAnalyzing(false);
    }
  }

  async function runAiPlan(goal: AiGoal) {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    if (!aiSourceAsset) { setAiError('Choose a source video first.'); return; }
    if (goal === 'custom' && !aiMessage.trim()) { setAiError('Describe the edit first, or choose a quick action.'); return; }
    if (goal === 'beat_sync' && !aiAudioId) { setAiError('Choose a music asset for beat sync first.'); return; }
    setAiGoal(goal);
    setAiPlanning(true);
    setAiError('');
    setAiPlan(null);
    setAiNotes([]);
    setAiApplied('');
    try {
      const body: Record<string, any> = { assetId: aiSourceAsset.id, goal, aspect: aiAspect };
      if (aiMessage.trim()) body.message = aiMessage.trim();
      if (aiAudioId) body.audioAssetId = aiAudioId;
      if (goal === 'short_form') body.targetDuration = aiTarget;
      const data = await api('/api/ai-edit/plan', { body });
      if (data?.analysis) setAiAnalysis(data.analysis as MediaAnalysis);
      setAiPlan({ engine: String(data?.engine || ''),
        summary: String(data?.summary || ''),
        ops: Array.isArray(data?.ops) ? data.ops : [],
        notes: Array.isArray(data?.notes) ? data.notes.map(String) : [],
      });
      setAiNotes(Array.isArray(data?.notes) ? data.notes.map(String) : []);
      if (!Array.isArray(data?.ops) || !data.ops.length) toast.info('No automatic edits were suggested. Read the notes below.');
      else toast.success('Edit plan ready. Review it, then apply.');
    } catch (e: any) {
      setAiError(e?.message || 'Could not plan the edit.');
      toast.error(e?.message || 'Could not plan the edit.');
    } finally {
      setAiPlanning(false);
    }
  }

  function addCaptionsToTimeline(cues: { start: number; end: number; text: string }[]): number {
    const cur = timelineRef.current;
    const v1 = cur.clips
      .filter((c) => c.track === 0 && c.kind === 'video' && c.assetId === aiSourceAsset?.id && !c.reversed)
      .sort((a, b) => a.start - b.start);
    const added: TextClip[] = [];
    const style = { fontSize: 54, color: '#ffffff', position: 'bottom' as const, background: false };
    if (!v1.length) {
      // No matching V1 clips yet: place captions at their source times.
      for (const cue of cues) {
        const text = String(cue.text || '').trim();
        if (!text) continue;
        const start = Math.max(0, r2(Number(cue.start) || 0));
        const end = Math.max(start + 0.4, r2(Number(cue.end) || start + 2));
        added.push({ id: uid('txt_'), text: text.slice(0, 240), start, end, ...style });
      }
    } else {
      for (const clip of v1) {
        const speed = Math.max(0.25, clip.speed || 1);
        const srcStart = clip.inPoint || 0;
        const srcEnd = srcStart + clip.duration * speed;
        for (const cue of cues) {
          const a = Math.max(Number(cue.start) || 0, srcStart);
          const b = Math.min(Number(cue.end) || 0, srcEnd);
          if (b - a < 0.15) continue;
          const tStart = r2(clip.start + (a - srcStart) / speed);
          const tEnd = r2(clip.start + (b - srcStart) / speed);
          const text = String(cue.text || '').trim();
          if (!text || tEnd - tStart < 0.2) continue;
          added.push({ id: uid('txt_'), text: text.slice(0, 240), start: Math.max(0, tStart), end: Math.max(tStart + 0.2, tEnd), ...style });
        }
      }
    }
    const limited = added.slice(0, 200);
    if (!limited.length) return 0;
    applyTimeline({ ...cur, texts: [...cur.texts, ...limited] });
    return limited.length;
  }

  async function runAiTranscribe() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    if (!aiSourceAsset) { setAiError('Choose a source video first.'); return; }
    setAiTranscribing(true);
    setAiError('');
    setAiApplied('');
    try {
      const data = await api('/api/ai-edit/transcribe', { body: { assetId: aiSourceAsset.id } });
      const cues = Array.isArray(data?.cues) ? data.cues : [];
      if (!cues.length) throw new Error('The transcription server returned no speech cues.');
      const n = addCaptionsToTimeline(cues);
      if (n > 0) {
        const msg = `Added ${n} caption cue${n === 1 ? '' : 's'} from ${data.engine || 'Whisper'}. Undo with Ctrl+Z if needed.`;
        setAiApplied(msg);
        toast.success(msg);
      } else {
        const msg = 'No caption cues line up with the current V1 clips.';
        setAiError(msg);
        toast.info(msg);
      }
    } catch (e: any) {
      setAiError(e?.message || 'Transcription failed.');
      toast.error(e?.message || 'Transcription failed.');
    } finally {
      setAiTranscribing(false);
    }
  }

  function applyAiPlan() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    const plan = aiPlan;
    if (!plan || !(plan.ops || []).length) { toast.info('No edits to apply. Read the notes for details.'); return; }
    const cur = timelineRef.current;
    let clips: Clip[] = [...cur.clips];
    let texts: TextClip[] = [...cur.texts];
    let exportPatch: Partial<ExportSettings> | null = null;
    for (const op of plan.ops) {
      if (op.op === 'replace_track') {
        const added: Clip[] = [];
        for (const raw of op.clips || []) {
          const a = assetById(raw.assetId);
          if (!a || (a.kind !== 'video' && a.kind !== 'image')) continue;
          const kind: ClipKind = a.kind === 'video' ? 'video' : 'image';
          const srcDur = assetDuration(a, kind);
          const speed = clamp(Number(raw.speed) || 1, 0.25, 4);
          let inPoint = Math.max(0, Number(raw.inPoint) || 0);
          let duration = Math.max(0.3, Number(raw.duration) || 1);
          if (kind === 'video') {
            inPoint = Math.min(inPoint, Math.max(0, srcDur - 0.3));
            duration = Math.min(duration, Math.max(0.3, (srcDur - inPoint - 0.02) / speed));
          }
          added.push({
            id: uid('clip_'), track: 0, kind, assetId: a.id, label: a.name,
            start: Math.max(0, r2(Number(raw.start) || 0)), duration: r2(Math.max(0.3, duration)),
            inPoint: r2(inPoint), sourceDuration: kind === 'image' ? undefined : srcDur,
            speed, volume: kind === 'image' ? 0 : clamp(Number(raw.volume ?? 1), 0, 2), reversed: false,
            brightness: 0, contrast: 1, saturation: 1, transition: raw.transition === 'fade' ? 'fade' : 'cut',
          });
        }
        if (added.length) clips = [...clips.filter((c) => c.track !== 0), ...added];
      } else if (op.op === 'add_audio') {
        const a = assetById(op.assetId);
        if (!a || a.kind !== 'audio') continue;
        const aDur = assetDuration(a, 'audio');
        if (!(aDur > 0.2)) continue;
        const start0 = Math.max(0, Number(op.start) || 0);
        const already = clips.some((c) => c.kind === 'audio' && c.assetId === a.id && Math.abs(c.start - start0) < 0.08);
        if (already) continue;
        const volume = clamp(Number(op.volume ?? 0.8), 0, 2);
        const v1End = [...clips.filter((c) => c.track === 0), ...texts.map((t) => ({ start: t.start, duration: t.end - t.start }))]
          .reduce((m, c) => Math.max(m, c.start + c.duration), 0);
        const copies = op.loopToDuration && v1End > start0 + aDur - 0.05 ? Math.ceil((v1End - start0) / aDur) : 1;
        for (let i = 0; i < Math.min(copies, 200); i++) {
          const st = r2(start0 + i * aDur);
          if (i > 0 && st >= v1End - 0.05) break;
          const cutter = makeClip(a, 2, st);
          cutter.volume = volume;
          let segDur = aDur;
          if (op.loopToDuration && i === copies - 1 && v1End > st) segDur = Math.min(aDur, Math.max(0.3, v1End - st));
          cutter.duration = r2(Math.max(0.3, segDur));
          clips.push(cutter);
        }
      } else if (op.op === 'set_grade') {
        const g = AI_GRADE_PRESETS[op.preset] || AI_GRADE_PRESETS.clean;
        clips = clips.map((c) => (c.track === 0 || c.track === 1 ? { ...c, brightness: g[0], contrast: g[1], saturation: g[2] } : c));
      } else if (op.op === 'add_titles') {
        for (const cue of (op.cues || []).slice(0, 200)) {
          const text = String(cue.text || '').trim();
          if (!text) continue;
          const start = Math.max(0, r2(Number(cue.start) || 0));
          const end = Math.max(start + 0.4, r2(Number(cue.end) || start + 2));
          texts.push({ id: uid('txt_'), text: text.slice(0, 240), start, end, fontSize: 54, color: '#ffffff', position: 'bottom', background: false });
        }
      } else if (op.op === 'set_export') {
        const dims = AI_ASPECT_DIMS[op.aspect] || AI_ASPECT_DIMS['16:9'];
        exportPatch = { ...(exportPatch || {}), ...dims };
      }
    }
    const clipsChanged = clips.length !== cur.clips.length || clips.some((c, i) => c !== cur.clips[i]);
    const textsChanged = texts.length !== cur.texts.length || texts.some((t, i) => t !== cur.texts[i]);
    if (!clipsChanged && !textsChanged && !exportPatch) { toast.info('This plan produced no change to the timeline.'); return; }
    applyTimeline({ clips, texts });
    if (exportPatch) setExportSettings((s) => ({ ...s, ...exportPatch }));
    setSelected(null);
    setAiPlan(null);
    setAiNotes([]);
    const v1Count = clips.filter((c) => c.track === 0).length;
    const addedTitles = texts.length - cur.texts.length;
    const msg = `AI edit applied: ${v1Count} V1 clip${v1Count === 1 ? '' : 's'}${addedTitles > 0 ? ` · ${addedTitles} title${addedTitles === 1 ? '' : 's'}` : ''}${exportPatch ? ` · export ${exportPatch.width}×${exportPatch.height}` : ''}. Undo with Ctrl+Z to revert.`;
    setAiApplied(msg);
    toast.success(msg);
  }

  function describeAiOps(ops: AiEditOp[]): string[] {
    const lines: string[] = [];
    for (const op of ops || []) {
      if (op.op === 'replace_track') {
        const total = op.clips.reduce((s, c) => s + (Number(c.duration) || 0), 0);
        lines.push(`Replace V1 with ${op.clips.length} clip${op.clips.length === 1 ? '' : 's'} · ${tcShort(total)}`);
      } else if (op.op === 'add_audio') {
        lines.push(`Add audio: ${assetById(op.assetId)?.name || 'music asset'}${op.loopToDuration ? ' (repeated to cover the cut)' : ''}`);
      } else if (op.op === 'set_grade') {
        lines.push(`Color grade: ${op.preset}`);
      } else if (op.op === 'add_titles') {
        lines.push(`Add ${op.cues.length} title cue${op.cues.length === 1 ? '' : 's'}`);
      } else if (op.op === 'set_export') {
        const d = AI_ASPECT_DIMS[op.aspect] || AI_ASPECT_DIMS['16:9'];
        lines.push(`Switch export to ${d.width}×${d.height} (${op.aspect})`);
      }
    }
    return lines;
  }

  // ---------- Derived preview values ----------
  const baseClips = timeline.clips.filter((c) => c.track === 0 && (c.kind === 'video' || c.kind === 'image')).sort((a, b) => a.start - b.start);
  const activeBase = baseClips.filter((c) => playhead >= c.start && playhead < c.start + c.duration).slice(-1)[0] || null;
  const activeOverlays = timeline.clips.filter((c) => c.track === 1 && playhead >= c.start && playhead < c.start + c.duration);
  const activeTexts = timeline.texts.filter((t) => playhead >= t.start && playhead < t.end);
  const activeBaseAsset = activeBase ? assetById(activeBase.assetId) : null;

  // Sync HTML5 preview video with timeline playhead (approx for reversed/speed; export is frame-accurate).
  useEffect(() => {
    const v = previewVideoRef.current;
    if (!v || !activeBase || activeBase.kind !== 'video') { if (v) v.pause(); return; }
    const speed = clamp(activeBase.speed || 1, 0.25, 4);
    const local = clamp(playhead - activeBase.start, 0, activeBase.duration);
    const srcT = activeBase.reversed ? activeBase.inPoint + Math.max(0, activeBase.duration - local) * speed : activeBase.inPoint + local * speed;
    const maxT = Math.max(0, (activeBase.sourceDuration || srcT + 1) - 0.06);
    const target = clamp(srcT, 0, maxT);
    if (Number.isFinite(v.duration) && v.duration > 0) {
      const seekTarget = Math.min(target, Math.max(0, v.duration - 0.05));
      if (!playing || Math.abs(v.currentTime - seekTarget) > 0.35) {
        try { v.currentTime = seekTarget; } catch {}
      }
    }
    v.playbackRate = clamp(activeBase.reversed ? 1 : speed, 0.25, 4);
    const vol = activeBase.volume ?? 1;
    v.muted = !(vol > 0);
    v.volume = clamp(vol, 0, 1);
    if (playing) { if (v.paused) v.play().catch(() => {}); }
    else if (!v.paused) v.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playhead, playing, previewTick, activeBase?.id, activeBase?.assetId, activeBase?.inPoint, activeBase?.duration, activeBase?.speed, activeBase?.reversed, activeBase?.volume, activeBase?.sourceDuration]);

  const activePreviewFilter = activeBase ? lookCss(activeBase) : 'none';
  const activeTransitionStyle: CSSProperties = activeBase ? previewTransitionStyle(activeBase, playhead) : {};

  function overlayCss(c: Clip): CSSProperties {
    const scale = clamp(c.overlayScale ?? 100, 10, 100);
    const style: CSSProperties = { position: 'absolute', width: `${scale}%`, opacity: clamp(c.opacity ?? 1, 0.05, 1), zIndex: 3, pointerEvents: 'none', filter: lookCss(c) };
    if (c.overlayX !== null && c.overlayX !== undefined) style.left = `${c.overlayX}%`;
    else if (scale < 100) style.right = '4%';
    else { style.left = '0'; style.top = '0'; style.width = '100%'; }
    if (c.overlayY !== null && c.overlayY !== undefined) style.top = `${c.overlayY}%`;
    else if (scale < 100) style.bottom = '6%';
    return style;
  }

  // ---------- Media bin filtering ----------
  const mediaAssets = useMemo(() => assets.filter((a) => ['video', 'image', 'audio', 'gif'].includes(a.kind)), [assets]);
  const binCounts = useMemo(() => ({
    all: mediaAssets.length,
    video: mediaAssets.filter((a) => a.kind === 'video').length,
    image: mediaAssets.filter((a) => a.kind === 'image' || a.kind === 'gif').length,
    audio: mediaAssets.filter((a) => a.kind === 'audio').length,
  }), [mediaAssets]);
  const filteredBin = useMemo(() => mediaAssets.filter((a) => {
    if (projectOnly && projectId && a.project_id !== projectId) return false;
    if (binTab === 'video' && a.kind !== 'video') return false;
    if (binTab === 'image' && a.kind !== 'image' && a.kind !== 'gif') return false;
    if (binTab === 'audio' && a.kind !== 'audio') return false;
    if (binQuery.trim() && !`${a.name} ${(a.tags || []).join(' ')}`.toLowerCase().includes(binQuery.trim().toLowerCase())) return false;
    return true;
  }), [mediaAssets, binTab, binQuery, projectOnly, projectId]);

  // ---------- Timeline geometry ----------
  const laneWidth = Math.max(920, Math.ceil((totalDuration + 2) * pxPerSec));
  const tickStep = pxPerSec < 36 ? 5 : pxPerSec < 58 ? 2 : 1;
  const tickCount = Math.ceil(laneWidth / pxPerSec);
  const ticks: number[] = [];
  for (let t = 0; t <= tickCount; t += tickStep) ticks.push(t);

  const saveLabel = saveStatus === 'saving' ? 'Saving…' : saveStatus === 'saved' ? `Autosaved ${lastSavedAt}` : saveStatus === 'local' ? `Saved locally ${lastSavedAt}` : saveStatus === 'error' ? 'Autosave failed' : 'Autosave ready';
  const aspectPreviewRatio = `${exportSettings.width} / ${exportSettings.height}`;

  const overlayCount = timeline.clips.filter((c) => c.track === 1).length;
  const audioCount = timeline.clips.filter((c) => c.kind === 'audio').length;
  const visualCount = timeline.clips.filter((c) => c.track === 0 && c.kind !== 'audio').length;
  const planOpLines = aiPlan ? describeAiOps(aiPlan.ops || []) : [];
  const aiElapsedLabel = aiElapsed >= 60 ? `${Math.floor(aiElapsed / 60)}m ${aiElapsed % 60}s` : `${aiElapsed}s`;

  // ---------- Render ----------
  return (
    <div className="page ve-page">
      <PageHeader
        eyebrow="PRODUCE · PROFESSIONAL VIDEO EDITOR"
        title="Video Editor"
        icon={<Film size={20} />}
        subtitle="A pro multitrack timeline with Premiere-style controls and Filmora-style quick looks, transitions and title templates: cut, trim, split, overlay, grade, add titles, mix audio and render locally with FFmpeg."
        actions={
          <>
            <button className="btn btn-icon" onClick={undo} disabled={!canUndo || !canWrite} title="Undo (Ctrl+Z)"><Undo2 size={16} /></button>
            <button className="btn btn-icon" onClick={redo} disabled={!canRedo || !canWrite} title="Redo (Ctrl+Y / Ctrl+Shift+Z)"><Redo2 size={16} /></button>
            <button className="btn" onClick={saveVersion} disabled={!canWrite}><Save size={15} />Save version</button>
            <button className={`btn ${rightTab === 'export' ? 'btn-primary' : 'btn-soft'}`} onClick={() => setRightTab('export')}><MonitorPlay size={15} />Export</button>
          </>
        }
      />

      <div className="ve-topline card card-tight">
        <div className="row gap-8 wrap">
          <Clapperboard size={14} className="accent" />
          <span className="fs-12 fw-500">{projectName || (projectId ? 'Loading project…' : 'No project selected — autosave stays in this browser')}</span>
          {projectId ? <Badge tone="green">PROJECT</Badge> : <Badge>LOCAL DRAFT</Badge>}
          <Badge tone="green">PRO TIMELINE · QUICK FX</Badge>
          {!canWrite && <Badge tone="amber">READ-ONLY ROLE</Badge>}
        </div>
        <div className="row gap-10 wrap">
          <span className="mono-small">{visualCount} base · {overlayCount} overlay · {audioCount} audio · {timeline.texts.length} titles · {tcShort(hasContent ? totalDuration : 0)}</span>
          <span className="mono-small" style={{ color: saveStatus === 'error' ? 'var(--danger)' : 'var(--dim)' }}>{saveLabel}</span>
        </div>
      </div>

      {loading ? (
        <div className="card"><div className="loading-block"><Spinner size={20} /><span>Loading library and editor…</span></div></div>
      ) : (
        <>
          <div className="ve-top">
            {/* ---------- Media bin ---------- */}
            <aside className="studio-panel ve-bin">
              <div className="studio-panel-title">
                <span><Layers size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Media bin</span>
                <input ref={fileInputRef} type="file" hidden multiple accept="video/*,audio/*,image/*,.gif" onChange={(e) => handleUpload(e.target.files)} />
                <button type="button" className="btn btn-sm btn-soft" onClick={() => fileInputRef.current?.click()} disabled={uploading || !canWrite}>
                  {uploading ? <Spinner size={13} /> : <Upload size={13} />}Upload
                </button>
              </div>
              <div className="search-box"><Search size={14} /><input className="input input-sm" placeholder="Search assets…" value={binQuery} onChange={(e) => setBinQuery(e.target.value)} /></div>
              <div className="ve-bin-tabs">
                {(['all', 'video', 'image', 'audio'] as const).map((tab) => (
                  <button key={tab} type="button" className={`chip ${binTab === tab ? 'active' : ''}`} style={{ padding: '4px 9px', fontSize: 11 }} onClick={() => setBinTab(tab)}>
                    {tab === 'all' ? 'All' : tab === 'image' ? 'Images' : tab[0].toUpperCase() + tab.slice(1)} <span className="dim">{binCounts[tab]}</span>
                  </button>
                ))}
              </div>
              {projectId && (
                <label className="ve-project-only">
                  <input type="checkbox" checked={projectOnly} onChange={(e) => setProjectOnly(e.target.checked)} /> Project assets only
                </label>
              )}
              <div className="ve-bin-list">
                {filteredBin.length === 0 ? (
                  <div className="ve-bin-empty">
                    <ImageIcon size={20} />
                    <span>{mediaAssets.length === 0 ? 'Your library has no video, image or audio assets yet. Upload footage to begin.' : 'No assets match this filter.'}</span>
                  </div>
                ) : filteredBin.map((a) => (
                  <div key={a.id} className="ve-bin-item">
                    <AssetThumb asset={a} className="ve-bin-thumb" />
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="ve-bin-name" title={a.name}>{a.name}</div>
                      <div className="mono-small">{a.kind === 'audio' ? 'AUDIO' : a.kind === 'video' ? 'VIDEO' : 'IMAGE'} · {tcShort(assetDuration(a, a.kind === 'audio' ? 'audio' : a.kind === 'video' ? 'video' : 'image'))}</div>
                      <div className="ve-bin-actions">
                        {a.kind === 'audio' ? (
                          <>
                            <button type="button" className="ve-add-btn" onClick={() => addAssetToTrack(a, 2)} disabled={!canWrite} title="Add to audio track A1">+ A1</button>
                            <button type="button" className="ve-add-btn" onClick={() => addAssetToTrack(a, 3)} disabled={!canWrite} title="Add to audio track A2">+ A2</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="ve-add-btn" onClick={() => addAssetToTrack(a, 0)} disabled={!canWrite} title="Add to base video track V1">+ V1</button>
                            <button type="button" className="ve-add-btn alt" onClick={() => addAssetToTrack(a, 1)} disabled={!canWrite} title="Add as overlay / PiP on V2">+ V2</button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mono-small" style={{ paddingTop: 2 }}>V1 = main picture · V2 = overlay / PiP · A1/A2 = audio tracks</div>
            </aside>

            {/* ---------- Preview ---------- */}
            <section className="studio-panel ve-preview-panel">
              <div className="row between gap-10 wrap">
                <div className="row gap-8">
                  <span className="eyebrow">PROGRAM PREVIEW</span>
                  <Badge tone="green">LIVE</Badge>
                </div>
                <div className="row gap-6 wrap">
                  <span className="mono-small">{exportSettings.width}×{exportSettings.height} · {exportSettings.fps}fps</span>
                </div>
              </div>

              <div className="ve-preview-stage">
                <div ref={previewSurfaceRef} className="ve-preview-surface" style={{ aspectRatio: aspectPreviewRatio, maxWidth: `min(100%, ${((30 * exportSettings.width) / exportSettings.height).toFixed(3)}vh)` }}>
                  {activeBase ? (
                    activeBase.kind === 'video' && activeBaseAsset ? (
                      <video
                        ref={previewVideoRef}
                        key={activeBase.assetId}
                        className="ve-preview-media"
                        src={activeBaseAsset.fileUrl}
                        poster={activeBaseAsset.thumbUrl}
                        playsInline
                        preload="auto"
                        style={{ filter: activePreviewFilter, ...activeTransitionStyle }}
                        onLoadedMetadata={() => setPreviewTick((t) => t + 1)}
                      />
                    ) : activeBaseAsset ? (
                      <img className="ve-preview-media" src={activeBaseAsset.fileUrl} alt={activeBaseAsset.name} style={{ filter: activePreviewFilter, ...activeTransitionStyle }} />
                    ) : (
                      <div className="ve-preview-empty"><AlertTriangle size={22} /><span>Source asset missing from library</span></div>
                    )
                  ) : (
                    <div className="ve-preview-empty">
                      <Film size={26} />
                      <span>{hasContent ? 'No V1 clip at this time position' : 'Add media to V1 to start your edit'}</span>
                      <span className="mono-small">Drag clips on the timeline · trim edges · add titles and audio below</span>
                    </div>
                  )}

                  {activeOverlays.map((c) => {
                    const a = assetById(c.assetId);
                    if (!a) return null;
                    const style = overlayCss(c);
                    return (
                      <div key={c.id} style={style} className={c.chromaKey ? 've-overlay keyed' : 've-overlay'}>
                        {c.kind === 'video' ? (
                          <video key={`${c.id}-${a.id}`} className="ve-overlay-media" src={a.fileUrl} poster={a.thumbUrl} muted loop autoPlay={playing} playsInline />
                        ) : (
                          <img className="ve-overlay-media" src={a.fileUrl} alt={a.name} />
                        )}
                      </div>
                    );
                  })}

                  {activeTexts.map((t) => {
                    const scale = previewSize.h > 0 ? previewSize.h / exportSettings.height : 1;
                    const style: CSSProperties = {
                      position: 'absolute', left: '50%', maxWidth: '88%', textAlign: 'center', pointerEvents: 'none', zIndex: 6,
                      fontSize: Math.max(8, t.fontSize * scale), lineHeight: 1.08, fontWeight: 900, color: t.color,
                      fontFamily: "'Arial Black', Arial, sans-serif",
                      textShadow: '0 2px 0 #000, 2px 0 0 #000, -2px 0 0 #000, 0 -2px 0 #000, 0 0 5px rgba(0,0,0,0.85)',
                      background: t.background ? 'rgba(0,0,0,0.72)' : 'transparent',
                      padding: t.background ? '3px 10px' : 0, borderRadius: 4, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                    };
                    if (t.position === 'top') { style.top = '8%'; style.transform = 'translateX(-50%)'; }
                    else if (t.position === 'center') { style.top = '50%'; style.transform = 'translate(-50%, -50%)'; }
                    else { style.bottom = '8%'; style.transform = 'translateX(-50%)'; }
                    return <div key={t.id} style={style}>{t.text || ' '}</div>;
                  })}

                  {activeBase && (
                    <span className="ve-preview-source-tag">{activeBase.kind === 'video' ? 'V1 · VIDEO' : 'V1 · IMAGE'}{transitionTag(activeBase.transition) ? ` · ${transitionTag(activeBase.transition)}` : ''}</span>
                  )}
                </div>
              </div>

              <div className="ve-transport">
                <button type="button" className="btn btn-icon btn-soft" onClick={togglePlay} disabled={!hasContent} title="Play / Pause (Space)">
                  {playing ? <Pause size={16} /> : <Play size={16} />}
                </button>
                <button type="button" className="btn btn-icon" onClick={() => { setPlaying(false); playingRef.current = false; seekTo(0); }} title="Back to start"><RotateCcw size={15} /></button>
                <span className="ve-timecode mono">{tcShort(playhead)} <span className="dim">/ {tcShort(hasContent ? totalDuration : 0)}</span></span>
                <input
                  className="range grow" type="range" min={0} max={Math.max(0.1, totalDuration)} step={0.01} value={Math.min(playhead, totalDuration)}
                  onChange={(e) => { setPlaying(false); playingRef.current = false; seekTo(Number(e.target.value)); }} aria-label="Scrub playhead"
                />
                <span className="mono-small ve-frame-note">30fps timeline</span>
              </div>
              <div className="mono-small">Preview shows active V1 + overlay + titles. Audio in preview comes from the active V1 video clip only; export mixes V1 and A1/A2. Looks, transitions, reversed clips, overlay in-points and chroma key are approximated in preview and exact in the rendered file.</div>
            </section>

            {/* ---------- Inspector / Export ---------- */}
            <aside className="studio-panel ve-inspector">
              <div className="row between gap-8">
                <Segmented
                  size="sm"
                  options={[
                    { value: 'inspect', label: 'Inspector', icon: <SlidersHorizontal size={13} /> },
                    { value: 'ai', label: 'AI Edit', icon: <Sparkles size={13} /> },
                    { value: 'export', label: 'Export', icon: <MonitorPlay size={13} /> },
                  ]}
                  value={rightTab}
                  onChange={(v) => setRightTab(v as 'inspect' | 'ai' | 'export')}
                />
                {selected && rightTab === 'inspect' && <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => setSelected(null)} title="Deselect"><X size={14} /></button>}
              </div>

              {rightTab === 'inspect' && selectedClip && (
                <div className="col gap-12 ve-inspect-body">
                  <div className="ve-inspect-head">
                    <div className="grow" style={{ minWidth: 0 }}>
                      <div className="eyebrow muted">SELECTED {selectedClip.kind === 'video' ? 'VIDEO CLIP' : selectedClip.kind === 'image' ? 'IMAGE CLIP' : 'AUDIO CLIP'}</div>
                      <div className="fs-13 fw-600 truncate mt-4" title={selectedClip.label || assetById(selectedClip.assetId)?.name}>{selectedClip.label || assetById(selectedClip.assetId)?.name || 'Clip'}</div>
                    </div>
                    <span className={`ve-track-pill kind-${selectedClip.kind}`}>{selectedClip.track === 0 ? 'V1' : selectedClip.track === 1 ? 'V2' : selectedClip.track === 2 ? 'A1' : 'A2'}</span>
                  </div>

                  <div className="form-grid-3 ve-triple">
                    <label className="field"><span className="label">START (s)</span><input className="input input-sm" type="number" min={0} step={0.1} value={Number(selectedClip.start.toFixed(2))} onChange={(e) => patchClip(selectedClip.id, { start: Math.max(0, Number(e.target.value) || 0) })} /></label>
                    <label className="field"><span className="label">DURATION (s)</span><input className="input input-sm" type="number" min={0.3} step={0.1} value={Number(selectedClip.duration.toFixed(2))} onChange={(e) => patchClip(selectedClip.id, { duration: Number(e.target.value) || 0.3 })} /></label>
                    <label className="field"><span className="label">IN POINT (s)</span><input className="input input-sm" type="number" min={0} step={0.1} disabled={selectedClip.kind === 'image'} value={Number(selectedClip.inPoint.toFixed(2))} onChange={(e) => patchClip(selectedClip.id, { inPoint: Math.max(0, Number(e.target.value) || 0) })} /></label>
                  </div>

                  <label className="field">
                    <span className="label">TRACK</span>
                    <select className="select input-sm" value={selectedClip.track} onChange={(e) => patchClip(selectedClip.id, { track: Number(e.target.value) })}>
                      {selectedClip.kind === 'audio' ? <><option value={2}>A1 · Audio 1</option><option value={3}>A2 · Audio 2</option></> : <><option value={0}>V1 · Base picture</option><option value={1}>V2 · Overlay / PiP</option></>}
                    </select>
                  </label>
                  {selectedClip.kind !== 'image' && selectedClip.sourceDuration !== undefined && (
                    <div className="mono-small">Source {tcShort(selectedClip.sourceDuration)} · uses {tcShort(selectedClip.inPoint)} → {tcShort(selectedClip.inPoint + selectedClip.duration * selectedClip.speed)} at {selectedClip.speed}× speed</div>
                  )}

                  {selectedClip.kind !== 'audio' && (
                    <>
                      <div className="ve-section-label">TRANSITION <span className="dim">(quick FX)</span></div>
                      <div className="ve-fx-grid">
                        {TRANSITIONS.map((tr) => {
                          const Icon = tr.icon;
                          return (
                            <button
                              key={tr.id}
                              type="button"
                              className={`ve-fx-card ${selectedClip.transition === tr.id ? 'active' : ''}`}
                              onClick={() => patchClip(selectedClip.id, { transition: tr.id })}
                              disabled={!canWrite}
                              title={tr.desc}
                            >
                              <span className="ve-fx-glyph"><Icon size={13} /></span>
                              <span>{tr.label}</span>
                            </button>
                          );
                        })}
                      </div>
                      <div className="ve-fx-desc">
                        {TRANSITIONS.find((t) => t.id === selectedClip.transition)?.desc}{' '}
                        {selectedClip.track === 1
                          ? 'Overlay clips use a 0.25 s fade in/out in the export.'
                          : selectedClip.track === 0
                            ? 'V1 transitions blend with the previous clip at the cut point (or open from black at the start). Preview approximates the move; the export renders it with FFmpeg.'
                            : ''}
                      </div>
                    </>
                  )}

                  <div className="ve-section-label">MOTION + AUDIO</div>
                  {selectedClip.kind !== 'image' && (
                    <>
                      <RangeField label="SPEED" value={selectedClip.speed} min={0.25} max={4} step={0.05} suffix="×" onChange={(v) => patchClip(selectedClip.id, { speed: v })} />
                      <div className="ve-preset-row">
                        <span className="ve-preset-label">SPEED</span>
                        {SPEED_PRESETS.map((sp) => (
                          <button
                            key={sp}
                            type="button"
                            className={`ve-preset-chip ${Math.abs(selectedClip.speed - sp) < 0.01 ? 'active' : ''}`}
                            onClick={() => patchClip(selectedClip.id, { speed: sp })}
                            disabled={!canWrite}
                            title={`Set speed to ${sp}×`}
                          >{sp}×</button>
                        ))}
                      </div>
                      <RangeField label="VOLUME" value={selectedClip.volume} min={0} max={2} step={0.05} onChange={(v) => patchClip(selectedClip.id, { volume: v })} />
                      <div className="ve-preset-row">
                        <span className="ve-preset-label">VOLUME</span>
                        {VOLUME_PRESETS.map((o) => (
                          <button
                            key={o.label}
                            type="button"
                            className={`ve-preset-chip ${Math.abs(selectedClip.volume - o.v) < 0.03 ? 'active' : ''}`}
                            onClick={() => patchClip(selectedClip.id, { volume: o.v })}
                            disabled={!canWrite}
                            title={o.v === 0 ? 'Mute this clip in the export' : `Set volume to ${o.label}`}
                          >{o.label}</button>
                        ))}
                      </div>
                    </>
                  )}
                  {selectedClip.kind === 'video' && (
                    <label className="ve-check-row">
                      <input type="checkbox" checked={selectedClip.reversed} onChange={(e) => patchClip(selectedClip.id, { reversed: e.target.checked })} />
                      <span>Reverse playback</span>
                      <span className="mono-small">(exact in export)</span>
                    </label>
                  )}
                  {selectedClip.kind === 'image' && <div className="muted fs-12">Still image clip: set any duration up to the track length. Speed, volume and transitions apply as a still look. The clip can still use transitions and looks.</div>}

                  {selectedClip.kind === 'audio' && (
                    <>
                      <div className="ve-section-label">AUDIO TOOLS</div>
                      <div className="row gap-8 wrap">
                        <button type="button" className="btn btn-sm btn-soft" onClick={duckMusic} disabled={!canWrite} title="Lower A1/A2 music to 30% where V1/V2 video clips with sound overlap"><Wand2 size={13} />Duck music to 30%</button>
                        <button type="button" className="btn btn-sm" onClick={muteSelected} disabled={!canWrite} title="Mute or unmute the selected clip">{selectedClip.volume > 0 ? <Volume2 size={13} /> : <VolumeX size={13} />}{selectedClip.volume > 0 ? 'Mute clip' : 'Unmute (100%)'}</button>
                      </div>
                      <div className="field-hint">Duck music lowers music clips on A1/A2 to 30% where a video clip with sound plays on V1/V2. If no music overlaps a video with sound, it ducks the selected clip. The values are saved on the clips and mixed in the export.</div>
                    </>
                  )}

                  <div className="ve-section-label">COLOR LOOK <span className="dim">(quick filters)</span></div>
                  <div className="ve-fx-grid">
                    {CLIP_LOOKS.map((look) => (
                      <button
                        key={look.id}
                        type="button"
                        className={`ve-fx-card ${(selectedClip.look || 'none') === look.id ? 'active' : ''}`}
                        onClick={() => patchClip(selectedClip.id, { look: look.id })}
                        disabled={!canWrite}
                        title={`Apply the ${look.label} look`}
                      >
                        <span className="ve-fx-swatch" style={{ background: look.swatch }} />
                        <span>{look.label}</span>
                      </button>
                    ))}
                  </div>
                  <div className="ve-fx-desc">Looks are rendered into the export with FFmpeg filters (color balance, curves, vibrance, grain, blur). The preview uses a CSS approximation. Custom sliders apply after the look.</div>
                  <div className="ve-section-label">CUSTOM COLOR <span className="dim">(exact in export)</span></div>
                  <RangeField label="BRIGHTNESS" value={selectedClip.brightness} min={-0.4} max={0.4} step={0.02} onChange={(v) => patchClip(selectedClip.id, { brightness: v })} />
                  <RangeField label="CONTRAST" value={selectedClip.contrast} min={0.4} max={1.8} step={0.05} suffix="×" onChange={(v) => patchClip(selectedClip.id, { contrast: v })} />
                  <RangeField label="SATURATION" value={selectedClip.saturation} min={0} max={2} step={0.05} suffix="×" onChange={(v) => patchClip(selectedClip.id, { saturation: v })} />

                  {selectedClip.track === 1 && (
                    <>
                      <div className="ve-section-label">OVERLAY / PICTURE-IN-PICTURE</div>
                      <RangeField label="OVERLAY SCALE" value={selectedClip.overlayScale ?? 32} min={10} max={100} step={1} suffix="%" onChange={(v) => patchClip(selectedClip.id, { overlayScale: v })} />
                      <div className="form-grid">
                        <label className="field">
                          <span className="label">POSITION X (%)</span>
                          <input className="input input-sm" type="number" min={0} max={100} step={1} placeholder="Auto (PiP)" value={selectedClip.overlayX ?? ''} onChange={(e) => patchClip(selectedClip.id, { overlayX: e.target.value === '' ? null : Number(e.target.value) })} />
                        </label>
                        <label className="field">
                          <span className="label">POSITION Y (%)</span>
                          <input className="input input-sm" type="number" min={0} max={100} step={1} placeholder="Auto (PiP)" value={selectedClip.overlayY ?? ''} onChange={(e) => patchClip(selectedClip.id, { overlayY: e.target.value === '' ? null : Number(e.target.value) })} />
                        </label>
                      </div>
                      <div className="mono-small">Leave X/Y empty for automatic bottom-right PiP placement. X/Y are top-left offsets as a percent of the frame.</div>
                      <RangeField label="OPACITY" value={selectedClip.opacity ?? 1} min={0.05} max={1} step={0.05} onChange={(v) => patchClip(selectedClip.id, { opacity: v })} />
                      <label className="ve-check-row">
                        <input type="checkbox" checked={Boolean(selectedClip.chromaKey)} onChange={(e) => patchClip(selectedClip.id, { chromaKey: e.target.checked })} />
                        <span>Chroma key green screen</span>
                        <span className="mono-small">(#00ff00, export)</span>
                      </label>
                      <div className="mono-small">Overlay scale under 100% places a PiP by default. Set scale 100% with empty X/Y for a full-frame cutaway. Preview does not show chroma keying.</div>
                    </>
                  )}

                  <div className="ve-inspect-actions">
                    <button type="button" className="btn btn-soft btn-sm" onClick={splitSelected} disabled={!canWrite} title="Split the selected clip at the playhead (S)"><Scissors size={14} />Split</button>
                    <button type="button" className="btn btn-sm" onClick={duplicateSelected} disabled={!canWrite} title="Duplicate the selected clip (Ctrl+D)"><Copy size={14} />Duplicate</button>
                    <button type="button" className="btn btn-sm" onClick={copySelected} title="Copy the selected clip (Ctrl+C)"><ClipboardCopy size={14} />Copy</button>
                    <button type="button" className="btn btn-sm" onClick={pasteClipboard} disabled={!canWrite || !clipboard} title="Paste a copied clip at the playhead (Ctrl+V)"><ClipboardPaste size={14} />Paste</button>
                    <button type="button" className="btn btn-sm" onClick={rippleDeleteSelected} disabled={!canWrite} title="Delete the clip and close the gap on its track (Shift+Delete)"><ChevronsLeft size={14} />Ripple delete</button>
                    <button type="button" className="btn btn-sm btn-danger" onClick={deleteSelected} disabled={!canWrite} title="Delete the selected clip (Delete)"><Trash2 size={14} />Delete</button>
                  </div>
                </div>
              )}

              {rightTab === 'inspect' && selectedText && (
                <div className="col gap-12 ve-inspect-body">
                  <div className="ve-inspect-head">
                    <div className="grow">
                      <div className="eyebrow muted">SELECTED TITLE / TEXT</div>
                      <div className="fs-13 fw-600 truncate mt-4">{selectedText.text || 'Empty title'}</div>
                    </div>
                    <span className="ve-track-pill kind-text">T1</span>
                  </div>
                  <label className="field">
                    <span className="label">TITLE TEXT</span>
                    <textarea className="textarea" rows={3} value={selectedText.text} onChange={(e) => patchText(selectedText.id, { text: e.target.value })} placeholder="Your title…" />
                  </label>
                  <div className="form-grid">
                    <label className="field"><span className="label">START (s)</span><input className="input input-sm" type="number" min={0} step={0.1} value={Number(selectedText.start.toFixed(2))} onChange={(e) => patchText(selectedText.id, { start: Number(e.target.value) || 0 })} /></label>
                    <label className="field"><span className="label">END (s)</span><input className="input input-sm" type="number" min={0.3} step={0.1} value={Number(selectedText.end.toFixed(2))} onChange={(e) => patchText(selectedText.id, { end: Number(e.target.value) || 0.3 })} /></label>
                  </div>
                  <RangeField label="FONT SIZE" value={selectedText.fontSize} min={24} max={140} step={2} suffix="px" onChange={(v) => patchText(selectedText.id, { fontSize: v })} />
                  <div className="form-grid">
                    <label className="field">
                      <span className="label">COLOR</span>
                      <div className="row gap-8">
                        <input type="color" value={selectedText.color} onChange={(e) => patchText(selectedText.id, { color: e.target.value })} aria-label="Title color" />
                        <input className="input input-sm mono grow" value={selectedText.color} onChange={(e) => { const v = e.target.value; if (/^#[0-9a-fA-F]{0,6}$/.test(v)) patchText(selectedText.id, { color: v.length === 7 ? v : selectedText.color }); }} />
                      </div>
                    </label>
                    <label className="field">
                      <span className="label">POSITION</span>
                      <select className="select input-sm" value={selectedText.position} onChange={(e) => patchText(selectedText.id, { position: e.target.value as TextClip['position'] })}>
                        <option value="top">Top</option><option value="center">Center</option><option value="bottom">Bottom</option>
                      </select>
                    </label>
                  </div>
                  <label className="ve-check-row">
                    <input type="checkbox" checked={Boolean(selectedText.background)} onChange={(e) => patchText(selectedText.id, { background: e.target.checked })} />
                    <span>Boxed caption background</span>
                  </label>
                  <div className="ve-section-label">QUICK STYLE TEMPLATES</div>
                  <div className="ve-preset-row">
                    {TITLE_TEMPLATES.map((tpl) => (
                      <button key={tpl.id} type="button" className="ve-preset-chip" onClick={() => restyleSelectedText(tpl)} disabled={!canWrite} title={`${tpl.desc}. Keeps your text and applies the template style.`}>{tpl.label}</button>
                    ))}
                  </div>
                  <div className="mono-small">Burned titles use bold Arial Black with a dark outline and soft shadow. Each title cue keeps its own size, color, position and box background in the export.</div>
                  <div className="ve-inspect-actions">
                    <button type="button" className="btn btn-sm" onClick={duplicateSelected} disabled={!canWrite}><Copy size={14} />Duplicate</button>
                    <button type="button" className="btn btn-sm btn-danger" onClick={deleteSelected} disabled={!canWrite}><Trash2 size={14} />Delete</button>
                  </div>
                </div>
              )}

              {rightTab === 'inspect' && !selected && (
                <div className="col gap-12 ve-inspect-body">
                  <EmptyState
                    icon={<SlidersHorizontal size={22} />}
                    title="Nothing selected"
                    text="Select a clip or title on the timeline to edit trim, speed, volume, reverse, color, overlay PiP settings and more."
                    action={<button type="button" className="btn btn-sm btn-soft" onClick={addTitleAtPlayhead} disabled={!canWrite}><Plus size={14} />Add title at playhead</button>}
                  />
                  <div className="ve-help">
                    <div className="ve-section-label">QUICK CONTROLS</div>
                    <div className="kv"><span>Space</span><span>Play / pause</span></div>
                    <div className="kv"><span>← / →</span><span>Nudge playhead 1 s (Shift: 5 s)</span></div>
                    <div className="kv"><span>Ctrl + Z / Ctrl + Y</span><span>Undo / redo</span></div>
                    <div className="kv"><span>S</span><span>Split the selected clip</span></div>
                    <div className="kv"><span>Ctrl + D</span><span>Duplicate selected clip or title</span></div>
                    <div className="kv"><span>Ctrl + C / Ctrl + V</span><span>Copy / paste clip at playhead</span></div>
                    <div className="kv"><span>Delete / Shift + Delete</span><span>Delete / ripple delete</span></div>
                    <div className="kv"><span>?</span><span>Keyboard shortcut list</span></div>
                  </div>
                  <div className="row gap-8 wrap">
                    <button type="button" className="btn btn-sm" onClick={duckMusic} disabled={!canWrite} title="Lower A1/A2 music to 30% where V1/V2 video clips with sound overlap"><Wand2 size={13} />Duck music to 30%</button>
                    <button type="button" className="btn btn-sm btn-soft" onClick={() => setHelpOpen(true)} title="Keyboard shortcuts (?)"><Keyboard size={13} />Shortcuts</button>
                  </div>
                  <InfoNote tone="neutral" icon={<Info size={15} />}>
                    Add media from the bin onto V1 (base), V2 (overlay/PiP), A1/A2 (audio). Add titles on T1. Every edit can be undone. Use Export when your cut is ready.
                  </InfoNote>
                </div>
              )}

              {rightTab === 'ai' && (
                <div className="col gap-12 ve-inspect-body ai-panel">
                  <div>
                    <div className="eyebrow muted">AI EDIT ASSISTANT</div>
                    <div className="fs-13 fw-600 mt-4">Plan edits from your footage</div>
                  </div>

                  {!canWrite && (
                    <InfoNote tone="amber" icon={<AlertTriangle size={14} />}>Your role is read-only. AI editing is disabled.</InfoNote>
                  )}

                  <label className="field">
                    <span className="label">SOURCE VIDEO</span>
                    <select className="select input-sm" value={aiSourceId} onChange={(e) => aiPickSource(e.target.value)} disabled={aiBusy || videoAssets.length === 0}>
                      {videoAssets.length === 0 && <option value="">No video assets in the library</option>}
                      {videoAssets.map((a) => (
                        <option key={a.id} value={a.id}>{a.name} · {tcShort(assetDuration(a, 'video'))}</option>
                      ))}
                    </select>
                    {aiSourceAsset ? (
                      <span className="field-hint">{formatBytes(aiSourceAsset.size)} · {aiSourceAsset.meta?.width || '—'}×{aiSourceAsset.meta?.height || '—'} · long recordings are supported with local signal analysis.</span>
                    ) : (
                      <span className="field-hint">Upload a video or add one to the timeline so AI Edit can analyze it.</span>
                    )}
                  </label>

                  <div className="row gap-8 wrap">
                    <button type="button" className="btn btn-sm btn-soft" onClick={() => runAiAnalyze(true)} disabled={!canWrite || aiBusy || !aiSourceAsset}>
                      {aiAnalyzing ? <Spinner size={13} /> : <RefreshCw size={13} />}
                      {aiAnalyzing ? `Analyzing… ${aiElapsedLabel}` : aiAnalysis ? 'Re-analyze source' : 'Analyze source'}
                    </button>
                    {aiAnalysis && <Badge tone="green">ANALYZED</Badge>}
                  </div>

                  {aiAnalysis && (
                    <>
                      <div className="ai-stat-grid">
                        <div className="ai-stat"><span className="ai-stat-label">LENGTH</span><span className="ai-stat-value">{tcShort(aiAnalysis.duration || 0)}</span></div>
                        <div className="ai-stat"><span className="ai-stat-label">SPEECH</span><span className="ai-stat-value">{tcShort(aiAnalysis.stats?.speechSeconds || 0)}</span></div>
                        <div className="ai-stat"><span className="ai-stat-label">SILENCE</span><span className="ai-stat-value">{tcShort(aiAnalysis.stats?.silenceSeconds || 0)}</span></div>
                        <div className="ai-stat"><span className="ai-stat-label">SCENE CUTS</span><span className="ai-stat-value">{aiAnalysis.stats?.sceneCount ?? aiAnalysis.scenes?.length ?? 0}</span></div>
                        <div className="ai-stat"><span className="ai-stat-label">BEATS</span><span className="ai-stat-value">{aiAnalysis.stats?.beatCount ?? aiAnalysis.beats?.length ?? 0}</span></div>
                        <div className="ai-stat"><span className="ai-stat-label">TEMPO</span><span className="ai-stat-value">{aiAnalysis.stats?.bpm ? `${Math.round(aiAnalysis.stats.bpm)} BPM` : '—'}</span></div>
                      </div>

                      {(aiAnalysis.scenes?.length > 0 || aiAnalysis.silences?.length > 0) && (
                        <div className="ai-detect">
                          <div className="ai-detect-row"><span>Scene cuts</span><span className="mono-small">{aiAnalysis.scenes?.length || 0}</span></div>
                          {(aiAnalysis.scenes || []).slice(0, 6).map((s, i) => (
                            <div key={`${s.time}-${i}`} className="ai-detect-cut">
                              <span className="mono-small">{tcShort(s.time)}</span>
                              <span className="ai-detect-bar"><span style={{ width: `${Math.round(clamp(Number(s.score) || 0, 0, 1) * 100)}%` }} /></span>
                              <span className="mono-small">{(Number(s.score) || 0).toFixed(2)}</span>
                            </div>
                          ))}
                          {(aiAnalysis.scenes?.length || 0) > 6 && <div className="mono-small">+ {(aiAnalysis.scenes.length - 6)} more cuts in the analysis</div>}
                          <div className="ai-detect-row"><span>Silent gaps</span><span className="mono-small">{aiAnalysis.silences?.length || 0} · {tcShort(aiAnalysis.stats?.silenceSeconds || 0)}</span></div>
                          <div className="ai-detect-row"><span>Beat markers</span><span className="mono-small">{aiAnalysis.stats?.beatCount ?? aiAnalysis.beats?.length ?? 0}</span></div>
                        </div>
                      )}
                      <div className="mono-small">Engine: {aiAnalysis.engine || 'Local FFmpeg signal analysis'}</div>
                    </>
                  )}

                  <div className="ai-divider" />

                  <label className="field">
                    <span className="label">DESCRIBE THE EDIT</span>
                    <textarea className="textarea" rows={3} value={aiMessage} onChange={(e) => setAiMessage(e.target.value)} placeholder="Make a 45s vertical highlight, remove silences, cut on the beat, cinematic grade…" disabled={aiBusy || !canWrite} />
                    <span className="field-hint">Type a request or use a quick action. With a local LLM in Settings the model reads the request and picks parameters; all cuts come from local analysis.</span>
                  </label>

                  <div className="ai-quick-grid">
                    {AI_QUICK.map((q) => {
                      const Icon = q.icon;
                      return (
                        <button key={q.goal} type="button" className={`ai-quick ${aiGoal === q.goal ? 'active' : ''}`} onClick={() => runAiPlan(q.goal)} disabled={!canWrite || aiBusy || !aiSourceAsset} title={q.hint}>
                          <Icon size={13} /><span>{q.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="form-grid">
                    <label className="field">
                      <span className="label">BEAT-SYNC MUSIC</span>
                      <select className="select input-sm" value={aiAudioId} onChange={(e) => setAiAudioId(e.target.value)} disabled={aiBusy || !canWrite || audioAssets.length === 0}>
                        {audioAssets.length === 0 && <option value="">No audio assets</option>}
                        {audioAssets.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                      </select>
                    </label>
                    <label className="field">
                      <span className="label">SHORT-FORM ASPECT</span>
                      <select className="select input-sm" value={aiAspect} onChange={(e) => setAiAspect(e.target.value as '16:9' | '9:16' | '1:1')} disabled={aiBusy || !canWrite}>
                        <option value="9:16">9:16 Vertical</option>
                        <option value="16:9">16:9 Wide</option>
                        <option value="1:1">1:1 Square</option>
                      </select>
                    </label>
                  </div>

                  <label className="field">
                    <div className="range-head"><span className="label">SHORT-FORM TARGET LENGTH</span><span className="mono-small">{aiTarget}s</span></div>
                    <input className="range" type="range" min={15} max={180} step={5} value={aiTarget} onChange={(e) => setAiTarget(Number(e.target.value))} disabled={aiBusy || !canWrite} aria-label="Short-form target length in seconds" />
                    <span className="field-hint">Used by the Short highlight action and requests that mention a target length. Up to 3 minutes.</span>
                  </label>

                  <button type="button" className="btn btn-primary btn-block" onClick={() => runAiPlan('custom')} disabled={!canWrite || aiBusy || !aiSourceAsset}>
                    {aiPlanning ? <Spinner size={14} /> : <Sparkles size={14} />}
                    {aiPlanning ? `Planning… ${aiElapsedLabel}` : 'Plan edit from description'}
                  </button>

                  {aiBusy && (
                    <div className="mono-small ai-busy-note">Working locally… {aiElapsedLabel}. Long videos can take a few minutes. Keep this tab open. You can discard the plan before applying it.</div>
                  )}
                  {aiError && <div className="inline-error"><AlertTriangle size={14} /><span>{aiError}</span></div>}
                  {aiNotes.length > 0 && (
                    <div className="ai-notes">
                      {aiNotes.map((n, i) => <div key={i} className="ai-note"><Info size={13} /><span>{n}</span></div>)}
                    </div>
                  )}
                  {aiApplied && !aiPlan && <div className="inline-success"><CheckCircle2 size={14} /><span>{aiApplied}</span></div>}

                  {aiPlan && (
                    <div className="ai-plan">
                      <div className="row between gap-8 wrap">
                        <span className="fs-12 fw-600">Proposed edit</span>
                        <Badge tone={/llm/i.test(aiPlan.engine) ? 'green' : 'neutral'}>{/llm/i.test(aiPlan.engine) ? 'LLM + LOCAL ANALYSIS' : 'BUILT-IN PLANNER'}</Badge>
                      </div>
                      {aiPlan.summary && <p className="ai-plan-summary">{aiPlan.summary}</p>}
                      {planOpLines.length > 0 ? (
                        <ul className="ai-plan-ops">{planOpLines.map((l, i) => <li key={i}>{l}</li>)}</ul>
                      ) : (
                        <div className="mono-small">No timeline changes in this plan.</div>
                      )}
                      <div className="mono-small">Engine: {aiPlan.engine || 'Built-in planner'}</div>
                      <div className="row gap-8 wrap">
                        <button type="button" className="btn btn-primary btn-sm grow" onClick={applyAiPlan} disabled={!canWrite || aiPlanning || !(aiPlan.ops || []).length}>
                          <CheckCircle2 size={14} />Apply to timeline
                        </button>
                        <button type="button" className="btn btn-sm" onClick={() => { setAiPlan(null); setAiNotes([]); }} disabled={aiPlanning}>Discard</button>
                      </div>
                      <div className="mono-small">Apply replaces V1 with the planned clips and keeps V2, audio and existing titles. Undo (Ctrl+Z) restores the old timeline.</div>
                    </div>
                  )}

                  <div className="ai-divider" />

                  <div>
                    <div className="ve-section-label">AUTO CAPTIONS</div>
                    <button type="button" className="btn btn-soft btn-sm btn-block" onClick={runAiTranscribe} disabled={!canWrite || aiBusy || !aiSourceAsset}>
                      {aiTranscribing ? <Spinner size={13} /> : <TypeIcon size={13} />}
                      {aiTranscribing ? `Transcribing… ${aiElapsedLabel}` : 'Transcribe + add captions (Whisper)'}
                    </button>
                    <div className="field-hint" style={{ marginTop: 6 }}>Uses your Whisper-compatible server from Settings. Without one, MODUS shows an error; import SRT/VTT in Caption Studio instead. Cues align to V1 clips from this source.</div>
                  </div>

                  <InfoNote tone="neutral" icon={<Info size={15} />}>
                    AI Edit uses local FFmpeg signal analysis (speech, silence, scene cuts, beats and loudness). An optional local LLM only reads your request and picks plan parameters. Cuts are computed locally, long recordings are supported, and every change can be undone.
                  </InfoNote>
                </div>
              )}

              {rightTab === 'export' && (
                <div className="col gap-12 ve-inspect-body">
                  <div>
                    <div className="eyebrow muted">RENDER SETTINGS</div>
                    <div className="fs-13 fw-600 mt-4">Export the timeline</div>
                  </div>
                  <label className="field">
                    <span className="label">RESOLUTION PRESET</span>
                    <select
                      className="select input-sm"
                      value={`${exportSettings.width}x${exportSettings.height}`}
                      onChange={(e) => { const [w, h] = e.target.value.split('x').map(Number); setExportSettings((s) => ({ ...s, width: w, height: h })); }}
                    >
                      {RES_PRESETS.map((r) => <option key={`${r.w}x${r.h}`} value={`${r.w}x${r.h}`}>{r.label}</option>)}
                      {!RES_PRESETS.some((r) => r.w === exportSettings.width && r.h === exportSettings.height) && <option value={`${exportSettings.width}x${exportSettings.height}`}>{exportSettings.width} × {exportSettings.height} (saved)</option>}
                    </select>
                  </label>
                  <div className="form-grid-3 ve-triple">
                    <label className="field">
                      <span className="label">FORMAT</span>
                      <select className="select input-sm" value={exportSettings.format} onChange={(e) => setExportSettings((s) => ({ ...s, format: e.target.value as ExportSettings['format'] }))}>
                        <option value="mp4">MP4 · H.264</option>
                        <option value="webm">WebM · VP9</option>
                        <option value="mov">MOV · H.264</option>
                      </select>
                    </label>
                    <label className="field">
                      <span className="label">FPS</span>
                      <select className="select input-sm" value={exportSettings.fps} onChange={(e) => setExportSettings((s) => ({ ...s, fps: Number(e.target.value) }))}>
                        <option value={24}>24</option>
                        <option value={30}>30</option>
                        <option value={60}>60</option>
                      </select>
                    </label>
                    <label className="field">
                      <span className="label">EXPORT NAME</span>
                      <input className="input input-sm" value={exportName} onChange={(e) => setExportName(e.target.value)} placeholder="Timeline Export" />
                    </label>
                  </div>
                  <RangeField label="QUALITY (CRF)" value={exportSettings.crf} min={14} max={32} step={1} onChange={(v) => setExportSettings((s) => ({ ...s, crf: v }))} />
                  <div className="mono-small">Lower CRF = higher quality and larger file. 18–22 is a good master range.</div>

                  <div className="ve-export-summary">
                    <div className="kv"><span>Base V1 clips</span><span>{visualCount}</span></div>
                    <div className="kv"><span>V2 overlays</span><span>{overlayCount}</span></div>
                    <div className="kv"><span>Audio clips (A1/A2 + V1)</span><span>{audioCount} audio track clips</span></div>
                    <div className="kv"><span>Titles</span><span>{timeline.texts.length}</span></div>
                    <div className="kv"><span>Timeline length</span><span>{tcShort(hasContent ? totalDuration : 0)}</span></div>
                    <div className="kv"><span>Renderer</span><span>MODUS Timeline Renderer (FFmpeg, local)</span></div>
                    <div className="kv"><span>Output</span><span>{exportSettings.width}×{exportSettings.height} · {exportSettings.fps}fps · {exportSettings.format.toUpperCase()}</span></div>
                  </div>

                  {(exporting || (exportJob && (exportJob.status === 'queued' || exportJob.status === 'running'))) && (
                    <div className="ve-job">
                      <div className="row between gap-8">
                        <span className="fs-12 fw-500">{exportJob?.status === 'queued' ? 'Export queued…' : 'Rendering timeline locally…'}</span>
                        <span className="mono-small">{Math.round(exportJob?.progress || 0)}%</span>
                      </div>
                      <ProgressBar value={exportJob?.progress || 0} />
                      <span className="mono-small">FFmpeg renders each V1 clip, applies color/fades, overlays V2, burns titles and mixes audio. Keep this tab open while rendering.</span>
                    </div>
                  )}
                  {exportError && <div className="inline-error"><AlertTriangle size={14} /><span>{exportError}</span></div>}

                  <button type="button" className="btn btn-primary btn-lg btn-block" onClick={exportTimeline} disabled={exporting || !canWrite || visualCount === 0}>
                    {exporting ? <Spinner size={17} /> : <MonitorPlay size={17} />}
                    {exporting ? 'Rendering export…' : resultAsset ? 'Export again' : 'Export video'}
                  </button>
                  {visualCount === 0 && <div className="inline-error" style={{ background: 'rgba(255,179,71,.06)', borderColor: 'rgba(255,179,71,.28)', color: 'var(--warn)' }}><AlertTriangle size={14} /><span>Add at least one video or image clip to V1 before exporting.</span></div>}
                  {!canWrite && <div className="mono-small">Your role has read-only access; export is disabled.</div>}

                  {resultAsset && (
                    <div className="ve-result">
                      <div className="row between gap-8">
                        <div className="row gap-6"><CheckCircle2 size={14} className="accent" /><span className="fs-12 fw-600">Export complete</span></div>
                        <Badge tone="green">SAVED TO LIBRARY</Badge>
                      </div>
                      <video key={resultAsset.id} className="video-frame" controls src={resultAsset.fileUrl} poster={resultAsset.thumbUrl} />
                      <div className="fs-12 fw-500 truncate" title={resultAsset.name}>{resultAsset.name}</div>
                      <div className="mono-small">{resultAsset.meta?.width || '—'}×{resultAsset.meta?.height || '—'} · {tcShort(resultAsset.meta?.duration || 0)} · {formatBytes(resultAsset.size)} · {timeAgo(resultAsset.created_at)}</div>
                      <div className="row gap-8 wrap">
                        <a className="btn btn-soft btn-sm" href={`/api/assets/${resultAsset.id}/download`}><Download size={14} />Download</a>
                        <Link className="btn btn-sm btn-ghost" to="/assets"><Library size={14} />Open library</Link>
                      </div>
                    </div>
                  )}

                  <InfoNote tone="neutral" icon={<Info size={15} />}>
                    Export runs locally in the MODUS job queue. MP4 and MOV use H.264 + AAC; WebM uses VP9 + Opus and is slower on CPU. Every export is saved as a versioned asset in the library.
                  </InfoNote>
                </div>
              )}
            </aside>
          </div>

          {/* ---------- Timeline ---------- */}
          <section className="studio-panel ve-timeline-panel">
            <div className="row between gap-10 wrap">
              <div className="row gap-8 wrap">
                <span className="studio-panel-title"><Film size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Timeline</span>
                <Badge tone="green">V1 · V2 · T1 · A1 · A2</Badge>
                <span className="mono-small">{tcShort(hasContent ? totalDuration : 0)} total</span>
              </div>
              <div className="row gap-6 wrap">
                <div className="ve-tool-wrap">
                  <button type="button" className="btn btn-sm btn-soft" onClick={() => { setTemplateOpen((v) => !v); setHelpOpen(false); }} disabled={!canWrite} title="Add a styled title from a template at the playhead"><Sparkles size={13} />Title templates</button>
                  {templateOpen && (
                    <div className="ve-popover" role="menu" aria-label="Title templates">
                      <div className="ve-popover-head"><span>TITLE TEMPLATES</span><span className="mono-small">Added at {tcShort(playhead)}</span></div>
                      <div className="ve-tpl-list">
                        {TITLE_TEMPLATES.map((tpl) => (
                          <button key={tpl.id} type="button" className="ve-tpl-item" onClick={() => addTitleFromTemplate(tpl)}>
                            <strong>{tpl.label}</strong>
                            <span>{tpl.desc} · {tpl.duration}s</span>
                          </button>
                        ))}
                      </div>
                      <div className="field-hint">Each template is a normal title clip. Restyle it in the Inspector after you add it.</div>
                    </div>
                  )}
                </div>
                <div className="ve-tool-wrap">
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setHelpOpen((v) => !v); setTemplateOpen(false); }} title="Keyboard shortcuts (?)"><Keyboard size={14} />Shortcuts</button>
                  {helpOpen && (
                    <div className="ve-popover wide" role="dialog" aria-label="Keyboard shortcuts">
                      <div className="ve-popover-head"><span>KEYBOARD SHORTCUTS</span><span className="mono-small">Esc to close</span></div>
                      <div className="ve-shortcut-grid">
                        {SHORTCUTS.map((s) => (
                          <div key={s.keys} className="ve-shortcut"><span className="ve-kbd">{s.keys}</span><span>{s.what}</span></div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
                <button type="button" className="btn btn-sm" onClick={addTitleAtPlayhead} disabled={!canWrite}><TypeIcon size={13} />Add title</button>
                <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => setPxPerSec((p) => clamp(p - 14, 28, 180))} disabled={pxPerSec <= 28} title="Zoom out timeline"><ZoomOut size={15} /></button>
                <span className="mono-small" style={{ minWidth: 48, textAlign: 'center' }}>{Math.round(pxPerSec)} px/s</span>
                <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => setPxPerSec((p) => clamp(p + 14, 28, 180))} disabled={pxPerSec >= 180} title="Zoom in timeline"><ZoomIn size={15} /></button>
                <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setPxPerSec(70); }} title="Reset zoom">Fit</button>
              </div>
            </div>

            <div className="ve-tl-scroll">
              <div className="ve-tl-grid" style={{ width: LABEL_W + laneWidth }}>
                <div className="ve-tl-labelcol" style={{ width: LABEL_W }}>
                  <div className="ve-tl-corner" style={{ height: RULER_H }}><span className="mono-small">TRACKS</span></div>
                  {ROWS.map((row) => (
                    <div key={row.id} className="ve-row-label" style={{ height: row.height }}>
                      <span className={`ve-track-key kind-${row.kind === 'text' ? 'text' : row.kind}`}>{row.key}</span>
                      <span className="ve-track-sub">{row.sub}</span>
                    </div>
                  ))}
                </div>
                <div className="ve-tl-lanes" ref={lanesRef} style={{ width: laneWidth }}>
                  <div className="ve-ruler" style={{ height: RULER_H }} onPointerDown={seekFromLaneEvent}>
                    {ticks.map((t) => (
                      <div key={t} className="ve-tick" style={{ left: t * pxPerSec }}>
                        <span className="ve-tick-label">{rulerLabel(t)}</span>
                      </div>
                    ))}
                  </div>
                  {ROWS.map((row) => (
                    <div key={row.id} className={`ve-tl-row row-${row.id.toLowerCase()}`} style={{ height: row.height }} onPointerDown={seekFromLaneEvent}>
                      {row.kind === 'text'
                        ? timeline.texts.map((t) => {
                            const selectedTextFlag = selected?.type === 'text' && selected.id === t.id;
                            return (
                              <div
                                key={t.id}
                                className={`ve-tclip tclip-text ${selectedTextFlag ? 'selected' : ''}`}
                                style={{ left: t.start * pxPerSec, width: Math.max(26, (t.end - t.start) * pxPerSec) }}
                                title={`${t.text} (${tcShort(t.start)}–${tcShort(t.end)})`}
                                onPointerDown={(e) => beginDrag(e, 'text', t.id, 'move')}
                                onPointerMove={(e) => moveDrag(e, 'text', t.id)}
                                onPointerUp={(e) => endDrag(e, 'text', t.id)}
                                onPointerCancel={(e) => endDrag(e, 'text', t.id)}
                              >
                                <TypeIcon size={11} />
                                <span className="ve-tclip-name">{t.text || 'Title'}</span>
                              </div>
                            );
                          })
                        : timeline.clips.filter((c) => c.track === row.track).map((c) => {
                            const a = assetById(c.assetId);
                            const isSelected = selected?.type === 'clip' && selected.id === c.id;
                            const cls = row.track === 0 ? (c.kind === 'image' ? 've-clip-image' : 've-clip-video') : row.track === 1 ? 've-clip-overlay' : row.track === 2 ? 've-clip-audio' : 've-clip-audio alt';
                            return (
                              <div
                                key={c.id}
                                className={`ve-tclip ${cls} ${isSelected ? 'selected' : ''}`}
                                style={{ left: c.start * pxPerSec, width: Math.max(28, c.duration * pxPerSec) }}
                                title={`${c.label || a?.name || 'Clip'} · ${tcShort(c.start)}–${tcShort(c.start + c.duration)} · ${c.speed}×${transitionTag(c.transition) ? ` · ${transitionTag(c.transition)}` : ''}${c.look && c.look !== 'none' ? ` · ${CLIP_LOOKS.find((l) => l.id === c.look)?.label || c.look} look` : ''}${c.reversed ? ' · reversed' : ''}`}
                                onPointerDown={(e) => beginDrag(e, 'clip', c.id, 'move')}
                                onPointerMove={(e) => moveDrag(e, 'clip', c.id)}
                                onPointerUp={(e) => endDrag(e, 'clip', c.id)}
                                onPointerCancel={(e) => endDrag(e, 'clip', c.id)}
                              >
                                <div className="ve-trim ve-trim-l" title="Drag to trim start" onPointerDown={(e) => beginDrag(e, 'clip', c.id, 'trim-left')} onPointerMove={(e) => moveDrag(e, 'clip', c.id)} onPointerUp={(e) => endDrag(e, 'clip', c.id)} onPointerCancel={(e) => endDrag(e, 'clip', c.id)} />
                                {a ? <img src={a.thumbUrl} alt="" className="ve-tclip-thumb" draggable={false} /> : null}
                                <div className="ve-tclip-textwrap">
                                  <span className="ve-tclip-name">{c.label || a?.name || 'Clip'}</span>
                                  <span className="ve-tclip-sub">{tcShort(c.duration)} · {c.speed}×{c.kind === 'video' ? ` · vol ${Math.round((c.volume ?? 1) * 100)}%` : c.kind === 'audio' ? ` · vol ${Math.round((c.volume ?? 1) * 100)}%` : ''}{c.reversed ? ' · REV' : ''}{transitionTag(c.transition) ? ` · ${transitionTag(c.transition)}` : ''}{c.look && c.look !== 'none' ? ` · ${(CLIP_LOOKS.find((l) => l.id === c.look)?.label || c.look).toUpperCase()}` : ''}</span>
                                </div>
                                <div className="ve-trim ve-trim-r" title="Drag to trim end" onPointerDown={(e) => beginDrag(e, 'clip', c.id, 'trim-right')} onPointerMove={(e) => moveDrag(e, 'clip', c.id)} onPointerUp={(e) => endDrag(e, 'clip', c.id)} onPointerCancel={(e) => endDrag(e, 'clip', c.id)} />
                              </div>
                            );
                          })}
                    </div>
                  ))}
                  {!hasContent && (
                    <div className="ve-timeline-empty">
                      <span>Empty timeline — add a clip from the media bin above.</span>
                    </div>
                  )}
                  <div className="ve-playhead" style={{ left: playhead * pxPerSec }}>
                    <span className="ve-playhead-cap" />
                  </div>
                </div>
              </div>
            </div>
            <div className="row between gap-10 wrap">
              <div className="row gap-10 wrap mono-small">
                <span><span className="ve-legend-dot green" /> Video / image (V1)</span>
                <span><span className="ve-legend-dot blue" /> Overlay / PiP (V2)</span>
                <span><span className="ve-legend-dot amber" /> Titles (T1)</span>
                <span><span className="ve-legend-dot teal" /> Audio (A1/A2)</span>
              </div>
              <span className="mono-small">Click ruler to seek · drag clips to move · drag clip edges to trim · Space to play · ? for shortcuts</span>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
