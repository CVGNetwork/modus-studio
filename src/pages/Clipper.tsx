import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Scissors, Film, Play, Check, X, Trash2, Download, RefreshCw, MonitorPlay, Share2, Wand2,
  Clock, AlertTriangle, Save, ExternalLink, Sparkles, LayoutTemplate, Plus, Scan,
  Search, ArrowUp, ArrowDown, ChevronLeft, ChevronRight, RotateCcw, ListPlus,
} from 'lucide-react';
import { PageHeader, Badge, Spinner, InfoNote, EmptyState, AssetPicker, AssetThumb, ProgressBar } from '../components/ui';
import { api, runJob, fmtTime, formatBytes, timeAgo } from '../lib/api';
import { useAuth, useWorkspace, useToast } from '../lib/store';
import type { Asset, Clip } from '../lib/types';
import '../styles/clipper.css';
import '../styles/pro-clipper.css';

const PROFILES: { value: string; label: string; hint: string }[] = [
  { value: 'universal', label: 'Universal', hint: 'Balanced loudness + scene cuts' },
  { value: 'fps', label: 'FPS / Shooter', hint: 'Weights quick cuts and firefights' },
  { value: 'battle_royale', label: 'Battle Royale', hint: 'Longer build-up, favors scene changes' },
  { value: 'horror', label: 'Horror', hint: 'Favors tension peaks and loud reactions' },
  { value: 'racing', label: 'Racing', hint: 'Steady energy with scene cuts' },
  { value: 'chat', label: 'Stream / Chat', hint: 'Favors loud reactions and laughs' },
  { value: 'custom', label: 'Custom', hint: 'Name your own profile (uses universal weighting)' },
];

const ASPECTS: { value: '9:16' | '1:1' | '16:9'; label: string; hint: string }[] = [
  { value: '9:16', label: '9:16 Vertical', hint: '1080 × 1920 — Shorts, TikTok, Reels' },
  { value: '1:1', label: '1:1 Square', hint: '1080 × 1080 — Feed posts' },
  { value: '16:9', label: '16:9 Wide', hint: '1920 × 1080 — YouTube' },
];

const EDIT_TEMPLATES: { value: string; label: string; hint: string }[] = [
  { value: 'clean', label: 'Clean cut', hint: 'No effects. The frame layout still applies.' },
  { value: 'hype', label: 'Hype zoom', hint: 'Smooth zoom pulses, about one per second.' },
  { value: 'flash', label: 'Flash edit', hint: 'White flash at the start and every 2.4 s, with colour pop.' },
  { value: 'montage', label: 'Montage punch', hint: 'Hard zoom-in cuts every 1.2 s with a white flash.' },
  { value: 'shake', label: 'Shake cam', hint: 'Handheld camera shake with a tight crop.' },
  { value: 'cinematic', label: 'Cinematic', hint: 'Slow push-in, letterbox bars, vignette and muted colour.' },
];
const templateLabel = (v: string) => EDIT_TEMPLATES.find((t) => t.value === v)?.label || 'Clean cut';
const templateHint = (v: string) => EDIT_TEMPLATES.find((t) => t.value === v)?.hint || '';

type ClipRect = { x: number; y: number; w: number; h: number };
type DetectedElement = {
  key: string;
  type: 'webcam' | 'vtuber' | 'chat' | 'hud' | 'other';
  label: string;
  note: string;
  src: ClipRect;
  confidence: number;
  method: 'layout-scan' | 'vision';
};
type FrameSection = { id: string; name: string; src: ClipRect; dst: ClipRect; fit: 'fill' | 'fit'; enabled: boolean; auto?: string };
type LayoutState = { preset: string; sections: FrameSection[]; borders: boolean };
type DragState = { id: string; space: 'src' | 'dst'; mode: 'move' | 'resize'; startX: number; startY: number; width: number; height: number; rect: ClipRect };

const FULL_RECT: ClipRect = { x: 0, y: 0, w: 1, h: 1 };
const SECTION_COLORS = ['#ff2333', '#5bc8ff', '#ffb347', '#ff7ad9', '#7dffb0', '#ff8a5c'];
const MAX_SECTIONS = 6;
const MIN_SECTION = 0.04;
const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

function makeSection(id: string, name: string, src: ClipRect, dst: ClipRect, fit: 'fill' | 'fit' = 'fill'): FrameSection {
  return { id, name, src: { ...src }, dst: { ...dst }, fit, enabled: true };
}

function rectsOverlap(a: ClipRect, b: ClipRect) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

// Default output box for an added auto crop: the first free slot on a 3 x 3 grid.
function pickFreeSlot(sections: FrameSection[], w: number, h: number): ClipRect {
  const boxes = sections
    .filter((s) => s.enabled !== false && !(s.dst.x === 0 && s.dst.y === 0 && s.dst.w === 1 && s.dst.h === 1))
    .map((s) => s.dst);
  for (const y of [0.03, 0.37, 0.7]) {
    for (const x of [0.68, 0.03, 0.35]) {
      const r = { x, y: Math.min(y, 1 - h), w, h };
      if (!boxes.some((b) => rectsOverlap(r, b))) return r;
    }
  }
  return { x: 0.68, y: 0.7, w, h };
}

function elementDstSize(el: DetectedElement): { w: number; h: number } {
  if (el.type === 'chat') return { w: 0.24, h: 0.42 };
  if (el.type === 'vtuber') return { w: 0.28, h: 0.32 };
  if (el.type === 'webcam') return { w: 0.3, h: 0.22 };
  if (el.type === 'hud') return { w: 0.34, h: 0.12 };
  return { w: 0.28, h: 0.22 };
}

const LAYOUT_PRESETS: { value: string; label: string; hint: string; build: () => FrameSection[] }[] = [
  {
    value: 'full', label: 'Full frame', hint: 'One section fills the frame.',
    build: () => [makeSection('main', 'Main video', FULL_RECT, FULL_RECT, 'fill')],
  },
  {
    value: 'webcam-corner', label: 'Webcam corner', hint: 'Main video with a webcam box in the corner.',
    build: () => [
      makeSection('main', 'Main video', FULL_RECT, FULL_RECT, 'fill'),
      makeSection('cam', 'Webcam', { x: 0.02, y: 0.04, w: 0.27, h: 0.31 }, { x: 0.58, y: 0.035, w: 0.39, h: 0.16 }, 'fit'),
    ],
  },
  {
    value: 'cam-top', label: 'Webcam top', hint: 'Webcam strip on top, main video below.',
    build: () => [
      makeSection('main', 'Main video', FULL_RECT, { x: 0, y: 0.26, w: 1, h: 0.74 }, 'fill'),
      makeSection('cam', 'Webcam', { x: 0.02, y: 0.04, w: 0.27, h: 0.31 }, { x: 0, y: 0, w: 1, h: 0.26 }, 'fit'),
    ],
  },
  {
    value: 'cam-bottom', label: 'Webcam bottom', hint: 'Main video on top, webcam strip at the bottom.',
    build: () => [
      makeSection('main', 'Main video', FULL_RECT, { x: 0, y: 0, w: 1, h: 0.74 }, 'fill'),
      makeSection('cam', 'Webcam', { x: 0.02, y: 0.04, w: 0.27, h: 0.31 }, { x: 0, y: 0.74, w: 1, h: 0.26 }, 'fit'),
    ],
  },
  {
    value: 'cam-chat', label: 'Webcam + chat', hint: 'Webcam top, main video middle, chat bar bottom.',
    build: () => [
      makeSection('main', 'Main video', FULL_RECT, { x: 0, y: 0.22, w: 1, h: 0.56 }, 'fill'),
      makeSection('cam', 'Webcam', { x: 0.02, y: 0.04, w: 0.27, h: 0.31 }, { x: 0, y: 0, w: 1, h: 0.22 }, 'fit'),
      makeSection('chat', 'Chat bar', { x: 0.78, y: 0.06, w: 0.2, h: 0.86 }, { x: 0, y: 0.78, w: 1, h: 0.22 }, 'fill'),
    ],
  },
];

function sanitizeStoredSections(raw: any): FrameSection[] {
  if (!Array.isArray(raw)) return [];
  const rect = (r: any, fb: ClipRect): ClipRect => {
    const n = (v: any, d: number) => {
      const x = Number(v);
      return Number.isFinite(x) ? clamp01(x) : d;
    };
    let x = Math.min(n(r?.x, fb.x), 1 - MIN_SECTION);
    let y = Math.min(n(r?.y, fb.y), 1 - MIN_SECTION);
    const w = Math.max(MIN_SECTION, Math.min(n(r?.w, fb.w), 1 - x));
    const h = Math.max(MIN_SECTION, Math.min(n(r?.h, fb.h), 1 - y));
    return { x, y, w, h };
  };
  const out: FrameSection[] = [];
  raw.slice(0, MAX_SECTIONS).forEach((s: any, i: number) => {
    if (!s || typeof s !== 'object') return;
    out.push({
      id: String(s.id || `sec_${i}`),
      name: String(s.name || `Section ${i + 1}`).slice(0, 24),
      src: rect(s.src, FULL_RECT),
      dst: rect(s.dst, FULL_RECT),
      fit: s.fit === 'fit' ? 'fit' : 'fill',
      enabled: s.enabled !== false,
      auto: typeof s.auto === 'string' && s.auto ? s.auto : undefined,
    });
  });
  return out;
}

function sanitizeElements(raw: any): DetectedElement[] {
  if (!Array.isArray(raw)) return [];
  const out: DetectedElement[] = [];
  raw.slice(0, 12).forEach((e: any, i: number) => {
    if (!e || typeof e !== 'object') return;
    const n = (v: any, d: number) => { const x = Number(v); return Number.isFinite(x) ? clamp01(x) : d; };
    const x = Math.min(n(e.src?.x, 0), 0.96);
    const y = Math.min(n(e.src?.y, 0), 0.96);
    const w = Math.max(0.04, Math.min(n(e.src?.w, 0.2), 1 - x));
    const h = Math.max(0.04, Math.min(n(e.src?.h, 0.2), 1 - y));
    const type = (['webcam', 'vtuber', 'chat', 'hud', 'other'] as const).find((t) => t === e.type) || 'other';
    if (!e.key) return;
    out.push({
      key: String(e.key).slice(0, 48),
      type,
      label: String(e.label || 'Stream element').slice(0, 28),
      note: String(e.note || '').slice(0, 180),
      src: { x, y, w, h },
      confidence: clamp01(Number(e.confidence) || 0.5),
      method: e.method === 'vision' ? 'vision' : 'layout-scan',
    });
  });
  return out;
}

type ExportResult = { key: string; title: string; aspect: string; template: string; asset: Asset };
type ClipStatus = 'pending' | 'approved' | 'rejected';
type SortKey = 'rank' | 'longest' | 'shortest' | 'newest';

type SavedExportPreset = {
  id: string;
  name: string;
  aspect: string;
  template: string;
  layout: LayoutState | null;
  createdAt: string;
};

type BatchQueueItem = {
  id: string;
  clipId: string;
  title: string;
  start: number;
  end: number;
  aspect: string;
  template: string;
  layout: LayoutState;
  status: 'queued' | 'running' | 'done' | 'error';
  progress: number;
  jobId?: string;
  asset?: Asset;
  error?: string;
};

const PRESET_KEY = 'modus.clipper.exportPresets.v1';

function cloneLayout(l: LayoutState): LayoutState {
  return { preset: l.preset, borders: l.borders, sections: l.sections.map((s) => ({ ...s, src: { ...s.src }, dst: { ...s.dst } })) };
}

function loadSavedPresets(): SavedExportPreset[] {
  try {
    const raw = localStorage.getItem(PRESET_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    const out: SavedExportPreset[] = [];
    for (const p of arr.slice(0, 20)) {
      if (!p || typeof p.name !== 'string' || !p.name.trim()) continue;
      const aspect = ASPECTS.some((a) => a.value === p.aspect) ? String(p.aspect) : '9:16';
      const template = EDIT_TEMPLATES.some((t) => t.value === p.template) ? String(p.template) : 'clean';
      let layout: LayoutState | null = null;
      if (p.layout && typeof p.layout === 'object') {
        const sections = sanitizeStoredSections(p.layout.sections);
        if (sections.length) layout = { preset: typeof p.layout.preset === 'string' ? p.layout.preset : 'custom', sections, borders: p.layout.borders !== false };
      }
      out.push({ id: String(p.id || `cp_${Math.random().toString(36).slice(2, 8)}`), name: p.name.trim().slice(0, 48), aspect, template, layout, createdAt: String(p.createdAt || '') });
    }
    return out;
  } catch {
    return [];
  }
}

function statusTone(s: string): 'amber' | 'green' | 'red' | 'neutral' {
  if (s === 'approved') return 'green';
  if (s === 'rejected') return 'red';
  if (s === 'pending') return 'amber';
  return 'neutral';
}

function aspectTag(a: string) {
  return a.replace(':', 'x');
}

export default function Clipper() {
  const { activeProjectId, activeProject } = useWorkspace();
  const { canWrite } = useAuth();
  const toast = useToast();
  const projectId = activeProjectId || '';

  const [source, setSource] = useState<Asset | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);

  const [profile, setProfile] = useState('universal');
  const [customProfile, setCustomProfile] = useState('');
  const [count, setCount] = useState(5);
  const [minDur, setMinDur] = useState(8);
  const [maxDur, setMaxDur] = useState(18);

  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeElapsed, setAnalyzeElapsed] = useState(0);
  const [analysisError, setAnalysisError] = useState('');
  const [analysis, setAnalysis] = useState<{ duration: number; events: { time: number; energy: number; scene: number; speech?: number; motion?: number }[]; stats?: { speechSeconds?: number; silenceSeconds?: number; sceneCuts?: number; peakEnergy?: number } } | null>(null);
  const [engine, setEngine] = useState('');

  // Auto-crop stream element candidates (saved per video) and optional vision pass.
  const [elements, setElements] = useState<DetectedElement[]>([]);
  const [elementsEngine, setElementsEngine] = useState('');
  const [elementsScanning, setElementsScanning] = useState(false);
  const [useVision, setUseVision] = useState(true);
  const [llm, setLlm] = useState<{ configured: boolean; reachable: boolean; model: string; url: string } | null>(null);

  const loadLlm = useCallback(async () => {
    try {
      const d = await api('/api/ai/status');
      const l = d?.llm || {};
      setLlm({ configured: Boolean(l.configured), reachable: Boolean(l.reachable), model: String(l.model || ''), url: String(l.url || '') });
    } catch {
      setLlm((prev) => prev || { configured: false, reachable: false, model: '', url: '' });
    }
  }, []);

  useEffect(() => {
    loadLlm();
    // Settings live in another kept-alive tab, so refresh the LLM status when the window gains focus.
    const onFocus = () => { loadLlm(); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadLlm]);

  useEffect(() => {
    if (!analyzing) return;
    setAnalyzeElapsed(0);
    const timer = window.setInterval(() => setAnalyzeElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [analyzing]);

  const [clips, setClips] = useState<Clip[]>([]);
  const [clipsLoading, setClipsLoading] = useState(false);
  const [filter, setFilter] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [dirty, setDirty] = useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [aspects, setAspects] = useState<Record<string, string>>({});
  const [templates, setTemplates] = useState<Record<string, string>>({});
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [exportJob, setExportJob] = useState<any>(null);
  const [exportError, setExportError] = useState('');
  const [exportResults, setExportResults] = useState<ExportResult[]>([]);

  // Pro review tools: search, score filter, sorting, selection, bulk actions, presets and batch queue.
  const [search, setSearch] = useState('');
  const [minScore, setMinScore] = useState(0);
  const [sortBy, setSortBy] = useState<SortKey>('rank');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [cursorId, setCursorId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [batchAspect, setBatchAspect] = useState('9:16');
  const [batchTemplate, setBatchTemplate] = useState('clean');
  const [presets, setPresets] = useState<SavedExportPreset[]>(() => loadSavedPresets());
  const [selectedPresetId, setSelectedPresetId] = useState('');
  const [presetName, setPresetName] = useState('');
  const [presetIncludeLayout, setPresetIncludeLayout] = useState(true);
  const [batchQueue, setBatchQueue] = useState<BatchQueueItem[]>([]);
  const [queueRunning, setQueueRunning] = useState(false);
  const [stopRequested, setStopRequested] = useState(false);
  const stopQueueRef = useRef(false);
  const queueRef = useRef<BatchQueueItem[]>([]);
  queueRef.current = batchQueue;
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  const [currentTime, setCurrentTime] = useState(0);
  const [videoDuration, setVideoDuration] = useState(0);
  const [manualDur, setManualDur] = useState(12);
  const [manualAspect, setManualAspect] = useState<'9:16' | '1:1' | '16:9'>('9:16');
  const [manualTemplate, setManualTemplate] = useState('clean');
  const [manualTitle, setManualTitle] = useState('');

  // Frame sections (source regions + output layout) and edit templates
  const [layout, setLayout] = useState<LayoutState>(() => ({ preset: 'full', sections: LAYOUT_PRESETS[0].build(), borders: true }));
  const [selectedSectionId, setSelectedSectionId] = useState('main');
  const [mapAspect, setMapAspect] = useState<'9:16' | '1:1' | '16:9'>('9:16');
  const [videoBox, setVideoBox] = useState({ left: 0, top: 0, width: 0, height: 0 });
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const dragRef = useRef<DragState | null>(null);

  const previewClipRef = useRef<string | null>(null);
  const previewEndRef = useRef<number | null>(null);

  const loadClips = useCallback(async (assetId: string, pid: string) => {
    setClipsLoading(true);
    try {
      const params = new URLSearchParams({ assetId });
      if (pid) params.set('projectId', pid);
      const data = await api(`/api/clips?${params.toString()}`);
      setClips(data.clips || []);
    } catch (e: any) {
      toast.error(e?.message || 'Could not load clips.');
    } finally {
      setClipsLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    try { localStorage.setItem(PRESET_KEY, JSON.stringify(presets)); } catch {}
  }, [presets]);

  useEffect(() => {
    if (!source) { setClips([]); setSelectedIds(new Set()); setCursorId(null); setBatchQueue([]); return; }
    setDirty({});
    setSelectedIds(new Set());
    setCursorId(null);
    loadClips(source.id, projectId);
  }, [source, projectId, loadClips]);

  // Load the saved frame layout for this source video.
  useEffect(() => {
    if (!source) return;
    let loaded: LayoutState | null = null;
    try {
      const raw = localStorage.getItem(`modus.clipLayout.v1.${source.id}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        const sections = sanitizeStoredSections(parsed?.sections);
        if (sections.length) {
          loaded = {
            preset: typeof parsed?.preset === 'string' ? parsed.preset : 'custom',
            sections,
            borders: parsed?.borders !== false,
          };
        }
      }
    } catch {}
    if (!loaded) loaded = { preset: 'full', sections: LAYOUT_PRESETS[0].build(), borders: true };
    layoutRef.current = loaded;
    setLayout(loaded);
    setSelectedSectionId(loaded.sections[0]?.id || '');
  }, [source?.id]);

  // Load the saved auto-crop element candidates for this source video.
  useEffect(() => {
    if (!source) { setElements([]); setElementsEngine(''); return; }
    let saved: DetectedElement[] = [];
    let savedEngine = '';
    try {
      const raw = localStorage.getItem(`modus.clipElements.v1.${source.id}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        saved = sanitizeElements(parsed?.elements);
        if (typeof parsed?.engine === 'string') savedEngine = parsed.engine;
      }
    } catch {}
    setElements(saved);
    setElementsEngine(savedEngine);
  }, [source?.id]);

  // Track the real video content box so region boxes line up with letterboxed video.
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    const measure = () => {
      const cw = v.clientWidth;
      const ch = v.clientHeight;
      const vw = v.videoWidth || 16;
      const vh = v.videoHeight || 9;
      if (!cw || !ch) return;
      const scale = Math.min(cw / vw, ch / vh);
      const width = vw * scale;
      const height = vh * scale;
      setVideoBox({ left: (cw - width) / 2, top: (ch - height) / 2, width, height });
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    ro?.observe(v);
    v.addEventListener('loadedmetadata', measure);
    v.addEventListener('resize', measure);
    measure();
    return () => {
      ro?.disconnect();
      v.removeEventListener('loadedmetadata', measure);
      v.removeEventListener('resize', measure);
    };
  }, [source?.id]);

  const commitLayout = useCallback((next: LayoutState) => {
    layoutRef.current = next;
    setLayout(next);
    if (source) {
      try { localStorage.setItem(`modus.clipLayout.v1.${source.id}`, JSON.stringify(next)); } catch {}
    }
  }, [source]);

  const applyPreset = (value: string) => {
    const p = LAYOUT_PRESETS.find((x) => x.value === value);
    if (!p) return;
    const sections = p.build();
    commitLayout({ preset: p.value, sections, borders: layoutRef.current.borders });
    setSelectedSectionId(sections[0]?.id || '');
  };

  const patchSection = (id: string, patch: Partial<FrameSection>) => {
    const cur = layoutRef.current;
    const sections = cur.sections.map((s) => (s.id === id ? { ...s, ...patch } : s));
    commitLayout({ ...cur, preset: 'custom', sections });
  };

  const addSection = () => {
    const cur = layoutRef.current;
    if (cur.sections.length >= MAX_SECTIONS) {
      toast.error(`A frame layout can have up to ${MAX_SECTIONS} sections.`);
      return;
    }
    const n = cur.sections.length + 1;
    const id = `sec_${Date.now().toString(36)}${Math.floor(Math.random() * 100)}`;
    const sec = makeSection(id, `Section ${n}`, { x: 0.3, y: 0.3, w: 0.4, h: 0.4 }, { x: 0.3, y: 0.36, w: 0.4, h: 0.28 }, 'fit');
    commitLayout({ ...cur, preset: 'custom', sections: [...cur.sections, sec] });
    setSelectedSectionId(id);
  };

  const removeSection = (id: string) => {
    const cur = layoutRef.current;
    if (cur.sections.length <= 1) return;
    const sections = cur.sections.filter((s) => s.id !== id);
    commitLayout({ ...cur, preset: 'custom', sections });
    if (selectedSectionId === id) setSelectedSectionId(sections[0]?.id || '');
  };

  const applyElements = (list: DetectedElement[], note: string) => {
    setElements(list);
    setElementsEngine(note);
    if (source) {
      try { localStorage.setItem(`modus.clipElements.v1.${source.id}`, JSON.stringify({ elements: list, engine: note })); } catch {}
    }
    // Drop auto-added sections whose element is no longer offered, so stale crops do not stay in exports.
    const keys = new Set(list.map((e) => e.key));
    const cur = layoutRef.current;
    const kept = cur.sections.filter((s) => !s.auto || keys.has(s.auto));
    if (kept.length !== cur.sections.length) commitLayout({ ...cur, sections: kept });
  };

  const scanElements = async () => {
    if (!source || elementsScanning) return;
    loadLlm();
    setElementsScanning(true);
    try {
      const data = await api('/api/clipper/elements', { body: { assetId: source.id, vision: useVision } });
      const list = sanitizeElements(data.elements);
      applyElements(list, String(data.engine || ''));
      toast.success(list.length ? `Found ${list.length} stream element candidate${list.length === 1 ? '' : 's'}. Tick the ones you want in the output.` : 'No clear stream elements were found in this video.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not scan the video for stream elements.');
    } finally {
      setElementsScanning(false);
    }
  };

  // Tick = add this auto crop to the layout; untick = remove it from the layout.
  const toggleElement = (el: DetectedElement) => {
    const cur = layoutRef.current;
    const existing = cur.sections.find((s) => s.auto === el.key);
    if (existing) {
      const sections = cur.sections.filter((s) => s.auto !== el.key);
      commitLayout({ ...cur, preset: 'custom', sections });
      if (selectedSectionId === existing.id) setSelectedSectionId(sections[0]?.id || '');
      return;
    }
    if (cur.sections.length >= MAX_SECTIONS) {
      toast.error(`A frame layout can have up to ${MAX_SECTIONS} sections. Remove one first, then tick this element.`);
      return;
    }
    const size = elementDstSize(el);
    const dst = pickFreeSlot(cur.sections, size.w, size.h);
    const id = `auto_${el.key}_${Date.now().toString(36)}`;
    const sec: FrameSection = { id, name: el.label.slice(0, 28), src: { ...el.src }, dst, fit: 'fill', enabled: true, auto: el.key };
    commitLayout({ ...cur, preset: 'custom', sections: [...cur.sections, sec] });
    setSelectedSectionId(id);
  };

  const toggleSectionEnabled = (id: string) => {
    const cur = layoutRef.current;
    const target = cur.sections.find((s) => s.id === id);
    if (!target) return;
    const enabledCount = cur.sections.filter((s) => s.enabled !== false).length;
    if (target.enabled !== false && enabledCount <= 1) {
      toast.error('Keep at least one section in the layout.');
      return;
    }
    patchSection(id, { enabled: target.enabled === false });
  };

  const setSectionField = (sec: FrameSection, key: keyof ClipRect, pct: number) => {
    if (!Number.isFinite(pct)) return;
    const v = clamp01(pct / 100);
    const src = { ...sec.src };
    if (key === 'x') src.x = Math.max(0, Math.min(v, 1 - src.w));
    else if (key === 'y') src.y = Math.max(0, Math.min(v, 1 - src.h));
    else if (key === 'w') src.w = Math.max(MIN_SECTION, Math.min(v, 1 - src.x));
    else src.h = Math.max(MIN_SECTION, Math.min(v, 1 - src.y));
    patchSection(sec.id, { src });
  };

  const beginDrag = (e: React.PointerEvent<HTMLElement>, sec: FrameSection, mode: 'move' | 'resize') => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    setSelectedSectionId(sec.id);
    const layer = e.currentTarget.closest('[data-region-layer]') as HTMLElement | null;
    if (!layer) return;
    const rect = layer.getBoundingClientRect();
    const space: 'src' | 'dst' = layer.dataset.space === 'dst' ? 'dst' : 'src';
    dragRef.current = {
      id: sec.id, space, mode, startX: e.clientX, startY: e.clientY,
      width: rect.width || 1, height: rect.height || 1, rect: { ...sec[space] },
    };
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
  };

  const moveDrag = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = (e.clientX - d.startX) / d.width;
    const dy = (e.clientY - d.startY) / d.height;
    const cur = layoutRef.current;
    let next: ClipRect;
    if (d.mode === 'move') {
      next = { ...d.rect, x: Math.max(0, Math.min(1 - d.rect.w, d.rect.x + dx)), y: Math.max(0, Math.min(1 - d.rect.h, d.rect.y + dy)) };
    } else {
      next = { ...d.rect, w: Math.max(MIN_SECTION, Math.min(1 - d.rect.x, d.rect.w + dx)), h: Math.max(MIN_SECTION, Math.min(1 - d.rect.y, d.rect.h + dy)) };
    }
    const sections = cur.sections.map((s) => {
      if (s.id !== d.id) return s;
      return d.space === 'src' ? { ...s, src: next } : { ...s, dst: next };
    });
    commitLayout({ ...cur, preset: 'custom', sections });
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragRef.current) return;
    dragRef.current = null;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch {}
  };

  const pickSource = (assets: Asset[]) => {
    const a = assets[0];
    if (!a) return;
    setSource(a);
    setAnalysis(null);
    setAnalysisError('');
    setExportError('');
    setExportResults([]);
    setCurrentTime(0);
    setVideoDuration(0);
    setVideoBox({ left: 0, top: 0, width: 0, height: 0 });
    setAspects({});
    setTemplates({});
    setManualTemplate('clean');
    setElements([]);
    setElementsEngine('');
    setSearch('');
    setMinScore(0);
    setSortBy('rank');
    setFilter('pending');
    setSelectedIds(new Set());
    setCursorId(null);
    setBatchQueue([]);
  };

  const profileEffective = profile === 'custom' ? 'custom' : profile;
  const profileIsCustom = profile === 'custom';
  const llmConfigured = Boolean(llm?.configured);

  const analyze = async () => {
    if (!source) return;
    if (profile === 'custom' && !customProfile.trim()) {
      toast.error('Type a name for the custom profile first.');
      return;
    }
    loadLlm();
    setAnalyzing(true);
    setAnalysisError('');
    setAnalysis(null);
    setEngine('');
    try {
      const data = await api('/api/clipper/analyze', {
        body: {
          assetId: source.id,
          profile: profileEffective,
          count,
          minDur,
          maxDur: Math.max(minDur, maxDur),
          projectId: projectId || undefined,
          vision: useVision,
        },
      });
      setAnalysis(data.analysis || null);
      setEngine(data.engine || '');
      const foundElements = sanitizeElements(data.analysis?.elements);
      applyElements(foundElements, String(data.analysis?.elementsEngine || ''));
      const params = new URLSearchParams({ assetId: source.id });
      if (projectId) params.set('projectId', projectId);
      // Server replaced pending candidates for this asset/project; fetch the full current list.
      const refreshed = await api(`/api/clips?${params.toString()}`);
      setClips(refreshed.clips || []);
      setFilter('pending');
      const n = (data.clips || []).length;
      toast.success(n ? `Found and ranked ${n} candidate moment${n === 1 ? '' : 's'}${foundElements.length ? ` and ${foundElements.length} stream element${foundElements.length === 1 ? '' : 's'}` : ''}. Review them before export.` : 'No strong moments were found. Try a lower clip count or a different profile.');
    } catch (e: any) {
      setAnalysisError(e?.message || 'Analysis failed.');
      toast.error(e?.message || 'Analysis failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const updateLocalClip = (id: string, patch: Partial<Clip>) => {
    setClips((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    setDirty((prev) => ({ ...prev, [id]: true }));
  };

  const saveClip = async (clip: Clip) => {
    setSavingId(clip.id);
    try {
      const start = Math.max(0, Number(clip.start) || 0);
      const end = Math.max(start + 0.5, Number(clip.end) || 0);
      if (analysis && end > analysis.duration + 0.5) {
        throw new Error(`The clip end cannot pass the video length (${fmtTime(analysis.duration || videoDuration)}).`);
      }
      const data = await api(`/api/clips/${clip.id}`, { body: { title: clip.title.trim() || 'Untitled clip', start, end } });
      const updated = data.clip;
      setClips((prev) => prev.map((c) => (c.id === clip.id ? { ...c, ...updated } : c)));
      setDirty((prev) => { const n = { ...prev }; delete n[clip.id]; return n; });
      toast.success('Clip saved.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not save the clip.');
    } finally {
      setSavingId(null);
    }
  };

  const setClipStatus = async (clip: Clip, status: 'pending' | 'approved' | 'rejected') => {
    setBusyId(clip.id);
    try {
      const data = await api(`/api/clips/${clip.id}`, { body: { status } });
      setClips((prev) => prev.map((c) => (c.id === clip.id ? { ...c, ...data.clip } : c)));
      toast.success(status === 'approved' ? 'Clip approved.' : status === 'rejected' ? 'Clip rejected.' : 'Clip moved back to pending.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not update the clip.');
    } finally {
      setBusyId(null);
    }
  };

  const removeClip = async (clip: Clip) => {
    setBusyId(clip.id);
    try {
      await api(`/api/clips/${clip.id}`, { method: 'DELETE' });
      setClips((prev) => prev.filter((c) => c.id !== clip.id));
      if (previewClipRef.current === clip.id) {
        previewClipRef.current = null;
        previewEndRef.current = null;
        videoRef.current?.pause();
      }
      toast.success('Clip removed from the candidate list.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not delete the clip.');
    } finally {
      setBusyId(null);
    }
  };

  const previewClip = (clip: Clip) => {
    const v = videoRef.current;
    if (!v) return;
    previewClipRef.current = clip.id;
    previewEndRef.current = clip.end;
    try { v.currentTime = clip.start; } catch {}
    v.play().catch(() => {});
  };

  const onTimeUpdate = () => {
    const v = videoRef.current;
    if (!v) return;
    setCurrentTime(v.currentTime);
    if (previewEndRef.current !== null && v.currentTime >= previewEndRef.current) {
      v.pause();
      previewEndRef.current = null;
    }
  };

  const exportRange = async (key: string, start: number, end: number, aspect: string, title: string, template: string) => {
    if (!source) return;
    if (end <= start + 0.4) {
      toast.error('The clip end must be at least 0.5 seconds after the start.');
      return;
    }
    if (!layoutRef.current.sections.some((s) => s.enabled !== false)) {
      toast.error('Tick at least one frame section before export.');
      return;
    }
    setExportingKey(key);
    setExportJob(null);
    setExportError('');
    try {
      const currentLayout = layoutRef.current;
      const done = await runJob('clip_export', {
        assetId: source.id,
        start: Number(start.toFixed(2)),
        end: Number(end.toFixed(2)),
        aspect,
        title: title || 'Clip',
        template,
        layout: {
          sections: currentLayout.sections.map(({ name, src, dst, fit, enabled }) => ({ name, src, dst, fit, enabled })),
          borders: currentLayout.borders,
        },
        projectId: projectId || undefined,
      }, (j) => setExportJob(j));
      const asset: Asset | undefined = done.asset || done.output?.asset;
      if (!asset) throw new Error('The export finished without an output asset.');
      setExportResults((prev) => [{ key: `${key}-${Date.now()}`, title: title || 'Clip', aspect, template, asset }, ...prev].slice(0, 6));
      toast.success('Clip exported and saved to the library.');
    } catch (e: any) {
      setExportError(e?.message || 'Clip export failed.');
      toast.error(e?.message || 'Clip export failed.');
    } finally {
      setExportingKey(null);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = clips.filter((c) => {
      if (filter !== 'all' && c.status !== filter) return false;
      if (Number(c.score) < minScore) return false;
      if (!q) return true;
      return `${c.title} ${c.profile} ${(c.tags || []).join(' ')}`.toLowerCase().includes(q);
    });
    const byScore = (a: Clip, b: Clip) => b.score - a.score || a.start - b.start;
    if (sortBy === 'longest') return list.sort((a, b) => (b.end - b.start) - (a.end - a.start) || byScore(a, b));
    if (sortBy === 'shortest') return list.sort((a, b) => (a.end - a.start) - (b.end - b.start) || byScore(a, b));
    if (sortBy === 'newest') return list.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)) || byScore(a, b));
    return list.sort(byScore);
  }, [clips, filter, search, minScore, sortBy]);

  const counts = useMemo(() => ({
    pending: clips.filter((c) => c.status === 'pending').length,
    approved: clips.filter((c) => c.status === 'approved').length,
    rejected: clips.filter((c) => c.status === 'rejected').length,
    all: clips.length,
  }), [clips]);

  // Rank every candidate by highlight score (1 = best), across all status tabs.
  const rankById = useMemo(() => {
    const map: Record<string, number> = {};
    [...clips].sort((a, b) => b.score - a.score || a.start - b.start).forEach((c, i) => { map[c.id] = i + 1; });
    return map;
  }, [clips]);

  const events = analysis?.events || [];
  const maxEventIdx = 180;
  const shownEvents = events.length > maxEventIdx ? events.filter((_, i) => i % Math.ceil(events.length / maxEventIdx) === 0) : events;
  const durationForManual = analysis?.duration || videoDuration || 0;

  const selectedClips = useMemo(() => clips.filter((c) => selectedIds.has(c.id)), [clips, selectedIds]);
  const approvedClips = useMemo(() => clips.filter((c) => c.status === 'approved'), [clips]);
  const cursorClip = useMemo(() => clips.find((c) => c.id === cursorId) || null, [clips, cursorId]);
  const targetClips = selectedClips.length > 0 ? selectedClips : filtered;
  const targetLabel = selectedClips.length > 0 ? 'selected' : 'visible';
  const enabledSectionCount = layout.sections.filter((s) => s.enabled !== false).length;
  const selectedStats = useMemo(() => {
    if (!selectedClips.length) return null;
    const total = selectedClips.reduce((n, c) => n + Math.max(0, Number(c.end) - Number(c.start)), 0);
    const avgScore = selectedClips.reduce((n, c) => n + Number(c.score || 0), 0) / selectedClips.length;
    const minStart = Math.min(...selectedClips.map((c) => Number(c.start) || 0));
    const maxEnd = Math.max(...selectedClips.map((c) => Number(c.end) || 0));
    return { total, avgScore, minStart, maxEnd };
  }, [selectedClips]);
  const eligibleBulk = (status: ClipStatus) => targetClips.filter((c) => !dirty[c.id] && c.status !== status).length;
  const jobsBusy = Boolean(exportingKey) || queueRunning;
  const queueCounts = useMemo(() => ({
    queued: batchQueue.filter((q) => q.status === 'queued').length,
    running: batchQueue.filter((q) => q.status === 'running').length,
    done: batchQueue.filter((q) => q.status === 'done').length,
    error: batchQueue.filter((q) => q.status === 'error').length,
  }), [batchQueue]);

  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const selectVisible = () => {
    if (!filtered.length) return;
    setSelectedIds(new Set(filtered.map((c) => c.id)));
    toast.info(`Selected ${filtered.length} candidate${filtered.length === 1 ? '' : 's'}.`);
  };

  const scrollToCard = (id: string) => {
    const el = cardRefs.current[id];
    if (!el) return;
    try { el.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { el.scrollIntoView(); }
  };

  const jumpTo = (id: string) => {
    const c = clips.find((x) => x.id === id);
    if (!c) return;
    setCursorId(id);
    scrollToCard(id);
    if (filtered.some((x) => x.id === id)) previewClip(c);
  };

  const stepCursor = (dir: -1 | 1) => {
    if (!filtered.length) return;
    const i = filtered.findIndex((c) => c.id === cursorId);
    const next = filtered[i < 0 ? (dir > 0 ? 0 : filtered.length - 1) : Math.max(0, Math.min(filtered.length - 1, i + dir))];
    if (next) jumpTo(next.id);
  };

  const bulkSetStatus = async (status: ClipStatus, explicit?: Clip[], keepCursor = false) => {
    if (!canWrite) { toast.error('Your role cannot change candidate status.'); return; }
    const base = explicit || targetClips;
    const targets = base.filter((c) => !dirty[c.id] && c.status !== status);
    if (!targets.length) { toast.info('No eligible candidates. Save edits first or pick another status.'); return; }
    setBulkBusy(true);
    let ok = 0;
    let firstError = '';
    for (const c of targets) {
      try {
        const data = await api(`/api/clips/${c.id}`, { body: { status } });
        setClips((prev) => prev.map((x) => (x.id === c.id ? { ...x, ...data.clip } : x)));
        ok++;
      } catch (e: any) {
        if (!firstError) firstError = e?.message || 'Could not update a candidate.';
      }
    }
    setBulkBusy(false);
    if (firstError) toast.error(`${ok} updated, ${targets.length - ok} failed: ${firstError}`);
    else toast.success(`${status === 'approved' ? 'Approved' : status === 'rejected' ? 'Rejected' : 'Reset'} ${ok} candidate${ok === 1 ? '' : 's'}.`);
    if (!keepCursor) { setSelectedIds(new Set()); setCursorId(null); }
  };

  const applyAspectTemplate = (aspect: string, template: string, targets: Clip[], label: string) => {
    if (!targets.length) { toast.info('No candidates in this scope.'); return; }
    setAspects((prev) => { const next = { ...prev }; targets.forEach((c) => { next[c.id] = aspect; }); return next; });
    setTemplates((prev) => { const next = { ...prev }; targets.forEach((c) => { next[c.id] = template; }); return next; });
    toast.success(`Set ${targets.length} ${label} candidate${targets.length === 1 ? '' : 's'} to ${aspect} · ${templateLabel(template)}.`);
  };

  const savePreset = () => {
    const name = presetName.trim();
    if (!name) { toast.error('Type a name for the preset first.'); return; }
    if (!layoutRef.current.sections.some((s) => s.enabled !== false)) { toast.error('Keep at least one frame section before saving a preset.'); return; }
    const item: SavedExportPreset = {
      id: `cp_${Date.now().toString(36)}`,
      name: name.slice(0, 48),
      aspect: batchAspect,
      template: batchTemplate,
      layout: presetIncludeLayout ? cloneLayout(layoutRef.current) : null,
      createdAt: new Date().toISOString(),
    };
    setPresets((prev) => [item, ...prev.filter((p) => p.name.toLowerCase() !== item.name.toLowerCase())].slice(0, 20));
    setSelectedPresetId(item.id);
    setPresetName('');
    toast.success(`Saved preset "${item.name}".`);
  };

  const deletePreset = () => {
    const p = presets.find((x) => x.id === selectedPresetId);
    if (!p) return;
    setPresets((prev) => prev.filter((x) => x.id !== p.id));
    setSelectedPresetId('');
    toast.success(`Deleted preset "${p.name}".`);
  };

  const applySavedPreset = (preset: SavedExportPreset, scope: 'target' | 'approved') => {
    const targets = scope === 'approved' ? approvedClips : (selectedClips.length ? selectedClips : filtered);
    if (!targets.length) { toast.info(scope === 'approved' ? 'No approved candidates yet.' : 'Tick a candidate or show a candidate first.'); return; }
    setAspects((prev) => { const next = { ...prev }; targets.forEach((c) => { next[c.id] = preset.aspect; }); return next; });
    setTemplates((prev) => { const next = { ...prev }; targets.forEach((c) => { next[c.id] = preset.template; }); return next; });
    setBatchAspect(preset.aspect);
    setBatchTemplate(preset.template);
    if (preset.layout) commitLayout(cloneLayout(preset.layout));
    toast.success(`Applied "${preset.name}" to ${targets.length} candidate${targets.length === 1 ? '' : 's'}${preset.layout ? ' and loaded its frame layout' : ''}.`);
  };

  const enqueueBatch = (scope: 'approved' | 'selected') => {
    if (!source) return;
    if (!canWrite) { toast.error('Your role cannot export clips.'); return; }
    if (!layoutRef.current.sections.some((s) => s.enabled !== false)) { toast.error('Tick at least one frame section before export.'); return; }
    const base = scope === 'approved' ? approvedClips : selectedClips;
    if (!base.length) { toast.error(scope === 'approved' ? 'Approve at least one candidate first.' : 'Tick at least one candidate first.'); return; }
    const dirtySkipped = base.filter((c) => dirty[c.id]).length;
    const usable = base.filter((c) => !dirty[c.id]);
    if (!usable.length) { toast.error('Save edits before queueing those candidates.'); return; }
    const curLayout = cloneLayout(layoutRef.current);
    const existing = new Set(batchQueue.filter((q) => q.status === 'queued' || q.status === 'running').map((q) => `${q.clipId}|${q.start}|${q.end}|${q.aspect}|${q.template}`));
    const newItems: BatchQueueItem[] = [];
    for (const c of usable) {
      const start = Number(c.start);
      const end = Number(c.end);
      if (end <= start + 0.4) continue;
      const aspect = aspects[c.id] || '9:16';
      const template = templates[c.id] || 'clean';
      const key = `${c.id}|${start}|${end}|${aspect}|${template}`;
      if (existing.has(key)) continue;
      existing.add(key);
      newItems.push({ id: `bq_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`, clipId: c.id, title: (c.title || 'Clip').slice(0, 100), start, end, aspect, template, layout: curLayout, status: 'queued', progress: 0 });
    }
    if (!newItems.length) { toast.info(dirtySkipped ? 'Save edits before queueing those candidates.' : 'Those candidates are already queued with the same settings.'); return; }
    setBatchQueue((prev) => [...prev, ...newItems]);
    toast.success(`Added ${newItems.length} clip${newItems.length === 1 ? '' : 's'} to the export queue.${dirtySkipped ? ` Skipped ${dirtySkipped} with unsaved edits.` : ''}`);
  };

  const runBatchQueue = async () => {
    if (queueRunning) return;
    if (!source) return;
    if (!canWrite) { toast.error('Your role cannot export clips.'); return; }
    if (exportingKey) { toast.info('Wait for the single clip export to finish first.'); return; }
    const snapshot = queueRef.current.filter((q) => q.status === 'queued');
    if (!snapshot.length) { toast.info('No queued clips. Queue approved or selected candidates first.'); return; }
    setQueueRunning(true);
    stopQueueRef.current = false;
    setStopRequested(false);
    let exported = 0;
    let failed = 0;
    for (const item of snapshot) {
      if (stopQueueRef.current) break;
      // Removing a queued item while the queue runs cancels it before it starts.
      if (!queueRef.current.some((q) => q.id === item.id && q.status === 'queued')) continue;
      setBatchQueue((prev) => prev.map((q) => (q.id === item.id ? { ...q, status: 'running', progress: 0, error: undefined, asset: undefined } : q)));
      try {
        const doneJob = await runJob('clip_export', {
          assetId: source.id,
          start: Number(item.start.toFixed(2)),
          end: Number(item.end.toFixed(2)),
          aspect: item.aspect,
          title: item.title || 'Clip',
          template: item.template,
          layout: {
            sections: item.layout.sections.map(({ name, src, dst, fit, enabled }) => ({ name, src, dst, fit, enabled })),
            borders: item.layout.borders,
          },
          projectId: projectId || undefined,
        }, (j) => setBatchQueue((prev) => prev.map((q) => (q.id === item.id ? { ...q, progress: Number(j.progress) || 0, jobId: j.id } : q))));
        const asset: Asset | undefined = doneJob.asset || doneJob.output?.asset;
        if (!asset) throw new Error('The export finished without an output asset.');
        setBatchQueue((prev) => prev.map((q) => (q.id === item.id ? { ...q, status: 'done', progress: 100, asset } : q)));
        setExportResults((prev) => [{ key: `${item.id}-${Date.now()}`, title: item.title, aspect: item.aspect, template: item.template, asset }, ...prev].slice(0, 6));
        exported++;
      } catch (e: any) {
        failed++;
        setBatchQueue((prev) => prev.map((q) => (q.id === item.id ? { ...q, status: 'error', error: String(e?.message || 'Clip export failed.') } : q)));
      }
    }
    const stopped = stopQueueRef.current;
    stopQueueRef.current = false;
    setStopRequested(false);
    setQueueRunning(false);
    if (exported || failed) {
      const msg = `Batch export: ${exported} exported${failed ? `, ${failed} failed` : ''}${stopped ? '. Queue stopped after the current clip.' : '.'}`;
      if (failed && !exported) toast.error(msg); else toast.success(msg);
    } else if (stopped) toast.info('Queue stopped.');
  };

  const stopBatchQueue = () => { stopQueueRef.current = true; setStopRequested(true); };
  const removeQueueItem = (id: string) => setBatchQueue((prev) => prev.filter((q) => !(q.id === id && q.status !== 'running')));
  const retryQueueItem = (id: string) => setBatchQueue((prev) => prev.map((q) => (q.id === id ? { ...q, status: 'queued', progress: 0, error: undefined } : q)));
  const retryAllFailed = () => setBatchQueue((prev) => prev.map((q) => (q.status === 'error' ? { ...q, status: 'queued', progress: 0, error: undefined } : q)));
  const clearFinishedQueue = () => setBatchQueue((prev) => prev.filter((q) => q.status !== 'done'));

  // Pro keyboard controls: move, preview, select, approve and reject without leaving the list.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (!source || pickerOpen) return;
      const list = filtered;
      if (!list.length) return;
      const key = e.key;
      if (!['ArrowDown', 'ArrowUp', 'j', 'k', 'J', 'K', 'p', 'P', 'Enter', 'a', 'A', 'r', 'R', 'x', 'X', ' ', 'Escape'].includes(key)) return;
      if (t && t.closest('button, a, [role="button"]') && (key === 'Enter' || key === ' ')) return;
      if (key === 'Escape') { setSelectedIds(new Set()); setCursorId(null); return; }
      const idx = list.findIndex((c) => c.id === cursorId);
      const current = list[idx >= 0 ? idx : 0];
      if (key === 'ArrowDown' || key === 'j' || key === 'J') { e.preventDefault(); stepCursor(1); return; }
      if (key === 'ArrowUp' || key === 'k' || key === 'K') { e.preventDefault(); stepCursor(-1); return; }
      if (!current) return;
      if (key === 'p' || key === 'P' || key === 'Enter') { e.preventDefault(); setCursorId(current.id); previewClip(current); scrollToCard(current.id); return; }
      if (key === 'x' || key === 'X' || key === ' ') { e.preventDefault(); setCursorId(current.id); toggleSelect(current.id); return; }
      if (key === 'a' || key === 'A') { if (canWrite && !bulkBusy && !dirty[current.id] && current.status !== 'approved') { setCursorId(current.id); void bulkSetStatus('approved', [current], true); } return; }
      if (key === 'r' || key === 'R') { if (canWrite && !bulkBusy && !dirty[current.id] && current.status !== 'rejected') { setCursorId(current.id); void bulkSetStatus('rejected', [current], true); } return; }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="page clip-page">
      <PageHeader
        eyebrow="PRODUCE · AUTO CLIPPER"
        title="Auto Clipper"
        icon={<Scissors size={20} />}
        subtitle="Find, rank and export highlight moments from gameplay or stream recordings of any length. Score loudness-jump reactions, label kills, deaths and streamer reactions with an optional vision model, auto-crop HUD, chat, webcam or other stream panels with check boxes, then export vertical Shorts, Reels, TikToks or horizontal highlights."
        actions={
          <>
            <Badge tone="green" dot>Ranked highlight engine</Badge>
            <Link to="/renders" className="btn"><MonitorPlay size={15} />Render Center</Link>
            <Link to="/social" className="btn"><Share2 size={15} />Social Publisher</Link>
          </>
        }
      />

      <InfoNote tone="amber" icon={<AlertTriangle size={15} />}>
        <strong>How detection works:</strong> MODUS scans the file locally with FFmpeg (loudness, speech/silence, scene cuts and loudness-jump reaction peaks), scores each moment for the game profile and ranks the candidates #1, #2 and so on. Kills, deaths, other game events and streamer reactions get labels only when the vision pass runs with a vision-capable local LLM set in Settings; the model looks at 3 frames per moment, so its labels are guesses to review. Without it you get signal tags such as reaction spike, fast action, commentary and quiet beat. Stream panels (HUD, health bar, chat, webcam or VTuber) are found by a layout scan or the vision model and offered as auto-crop check boxes: tick to add, untick to remove. Frame sections and edit templates are applied at export time by FFmpeg; the player above shows the source video, not the finished edit. Always review and trim each candidate before you export.
      </InfoNote>

      {!source ? (
        <EmptyState
          icon={<Film size={24} />}
          title="Choose footage to clip"
          text="Pick a video from your library or upload a gameplay recording, stream capture or OBS export (MP4, WebM, MOV or MKV). Long recordings of any length work. Clips are saved to the active project."
          action={
            <button className="btn btn-primary" onClick={() => setPickerOpen(true)} disabled={!canWrite}>
              <Film size={15} />Choose video
            </button>
          }
        />
      ) : (
        <>
          <div className="clip-grid">
            {/* Preview + manual export */}
            <section className="studio-panel clip-preview-panel">
              <div className="clip-preview-head">
                <div className="clip-source-info">
                  <AssetThumb asset={source} className="clip-source-thumb" />
                  <div className="grow">
                    <div className="clip-source-name truncate" title={source.name}>{source.name}</div>
                    <div className="clip-source-meta mono-small">
                      {source.ext?.toUpperCase()} · {formatBytes(source.size)}
                      {durationForManual ? ` · ${fmtTime(durationForManual)}` : ''}
                      {durationForManual >= 1500 ? <span className="clip-long-badge"><Clock size={10} />Long recording</span> : null}
                      {activeProject ? ` · ${activeProject.name}` : ' · Library (no project)'}
                    </div>
                  </div>
                </div>
                <button className="btn btn-sm" onClick={() => setPickerOpen(true)} disabled={analyzing || Boolean(exportingKey) || queueRunning}>
                  <RefreshCw size={13} />Change video
                </button>
              </div>

              <div className="clip-video-wrap">
                <video
                  ref={videoRef}
                  key={source.id}
                  className="clip-video"
                  src={source.fileUrl}
                  controls
                  preload="metadata"
                  onTimeUpdate={onTimeUpdate}
                  onLoadedMetadata={(e) => setVideoDuration(e.currentTarget.duration || Number(source.meta?.duration) || 0)}
                  onPause={() => { if (previewEndRef.current === null) previewClipRef.current = null; }}
                />
                {videoBox.width > 0 && (
                  <div
                    className="clip-regions-layer"
                    data-region-layer
                    data-space="src"
                    style={{ left: videoBox.left, top: videoBox.top, width: videoBox.width, height: videoBox.height }}
                  >
                    {layout.sections.map((sec, i) => {
                      if (sec.enabled === false) return null;
                      const color = SECTION_COLORS[i % SECTION_COLORS.length];
                      const active = sec.id === selectedSectionId;
                      return (
                        <div
                          key={sec.id}
                          className={`clip-region ${active ? 'active' : ''}`}
                          style={{
                            left: `${sec.src.x * 100}%`, top: `${sec.src.y * 100}%`,
                            width: `${sec.src.w * 100}%`, height: `${sec.src.h * 100}%`,
                            borderColor: color, background: `${color}1f`,
                          }}
                        >
                          <button
                            type="button"
                            className="clip-region-label"
                            style={{ background: color }}
                            title={`Drag to move ${sec.name} over the source video`}
                            onPointerDown={(e) => beginDrag(e, sec, 'move')}
                            onPointerMove={moveDrag}
                            onPointerUp={endDrag}
                            onPointerCancel={endDrag}
                          >{sec.name}</button>
                          {active && (
                            <button
                              type="button"
                              className="clip-region-handle"
                              style={{ borderColor: color }}
                              title={`Drag to resize ${sec.name}`}
                              aria-label={`Resize ${sec.name}`}
                              onPointerDown={(e) => beginDrag(e, sec, 'resize')}
                              onPointerMove={moveDrag}
                              onPointerUp={endDrag}
                              onPointerCancel={endDrag}
                            />
                          )}
                        </div>
                      );
                    })}
                    {layout.sections.filter((s) => s.enabled === false).map((sec) => (
                      <div
                        key={`off-${sec.id}`}
                        className="clip-region clip-region-ghost"
                        style={{ left: `${sec.src.x * 100}%`, top: `${sec.src.y * 100}%`, width: `${sec.src.w * 100}%`, height: `${sec.src.h * 100}%` }}
                        title={`${sec.name} is unchecked and not in the export`}
                      >
                        <span className="clip-region-ghost-label">{sec.name}</span>
                      </div>
                    ))}
                    {elements.filter((el) => !layout.sections.some((s) => s.auto === el.key)).map((el) => (
                      <div
                        key={`el-${el.key}`}
                        className="clip-region clip-region-ghost"
                        style={{ left: `${el.src.x * 100}%`, top: `${el.src.y * 100}%`, width: `${el.src.w * 100}%`, height: `${el.src.h * 100}%` }}
                        title={`${el.label}: tick its check box to add this auto crop`}
                      >
                        <span className="clip-region-ghost-label">{el.label}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="clip-manual">
                <div className="studio-panel-title"><span><Scissors size={14} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Manual cut from playhead</span><span className="eyebrow">NOW {fmtTime(currentTime)}</span></div>
                <div className="clip-manual-row">
                  <label className="field clip-manual-field">
                    <span className="label">START</span>
                    <input className="input input-sm mono" type="number" min={0} step={0.1} value={Number(currentTime.toFixed(2))} readOnly title="Playhead position in the preview" />
                  </label>
                  <label className="field clip-manual-field">
                    <span className="label">LENGTH (S)</span>
                    <input className="input input-sm mono" type="number" min={1} max={600} step={0.5} value={manualDur} onChange={(e) => setManualDur(Math.max(1, Math.min(600, Number(e.target.value) || 1)))} />
                  </label>
                  <label className="field clip-manual-field clip-manual-aspect">
                    <span className="label">ASPECT</span>
                    <select className="select input-sm" value={manualAspect} onChange={(e) => setManualAspect(e.target.value as any)}>
                      {ASPECTS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                    </select>
                  </label>
                  <label className="field clip-manual-field clip-manual-aspect">
                    <span className="label">TEMPLATE</span>
                    <select className="select input-sm" value={manualTemplate} onChange={(e) => setManualTemplate(e.target.value)} title={templateHint(manualTemplate)}>
                      {EDIT_TEMPLATES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </select>
                  </label>
                  <label className="field clip-manual-field grow">
                    <span className="label">TITLE</span>
                    <input className="input input-sm" type="text" maxLength={80} placeholder="Optional clip title" value={manualTitle} onChange={(e) => setManualTitle(e.target.value)} />
                  </label>
                  <button
                    className="btn btn-primary btn-sm clip-manual-btn"
                    disabled={!canWrite || Boolean(exportingKey) || queueRunning || currentTime >= durationForManual - 0.5}
                    onClick={() => exportRange('manual', currentTime, Math.min(durationForManual || currentTime + manualDur, currentTime + manualDur), manualAspect, manualTitle.trim() || `${source.name.replace(/\.[^.]+$/, '')} — manual cut`, manualTemplate)}
                  >
                    {exportingKey === 'manual' ? <Spinner size={13} /> : <Scissors size={13} />}Export cut
                  </button>
                </div>
                <div className="field-hint">Scrub the preview to the moment you want, then export. The end is clamped to the video length ({fmtTime(durationForManual)}). The template hint: {templateHint(manualTemplate) || 'No effects.'}</div>
              </div>

              {exportingKey && exportJob && (exportJob.status === 'queued' || exportJob.status === 'running') && (
                <div className="clip-job">
                  <div className="row between gap-8">
                    <span className="fs-12"><Spinner size={12} /> Rendering clip…</span>
                    <span className="mono-small">{Math.round(exportJob.progress || 0)}%</span>
                  </div>
                  <ProgressBar value={exportJob.progress || 0} />
                </div>
              )}
              {exportError && (
                <div className="inline-error"><AlertTriangle size={14} /><span>{exportError}</span></div>
              )}

              {exportResults.length > 0 && (
                <div className="clip-exports">
                  <div className="studio-panel-title"><span><Check size={14} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Exported clips</span><span className="eyebrow">{exportResults.length}</span></div>
                  <div className="clip-export-grid">
                    {exportResults.map((r) => (
                      <div key={r.key} className="clip-export-card">
                        <div className="clip-export-video-wrap">
                          <video className="clip-export-video" src={r.asset.fileUrl} controls preload="metadata" />
                        </div>
                        <div className="clip-export-info">
                          <div className="clip-export-name truncate" title={r.asset.name}>{r.title}</div>
                          <div className="mono-small">{aspectTag(r.aspect)} · {templateLabel(r.template)} · {formatBytes(r.asset.size)}</div>
                          <div className="clip-export-actions">
                            <a className="btn btn-sm btn-soft" href={`/api/assets/${r.asset.id}/download`}><Download size={13} />Download</a>
                            <Link className="btn btn-sm" to="/assets"><ExternalLink size={13} />Library</Link>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* Analysis setup */}
            <aside className="studio-panel clip-setup">
              <div className="studio-panel-title"><span><Wand2 size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Highlight analysis</span><span className="eyebrow">LOCAL · FFMPEG</span></div>

              <div className="clip-setup-grid">
              <div className="clip-setup-col clip-setup-profiles">
              <div className="field">
                <span className="label">GAME PROFILE</span>
                <div className="clip-profile-grid">
                  {PROFILES.map((p) => (
                    <button key={p.value} type="button" className={`preset-card ${profile === p.value ? 'active' : ''}`} onClick={() => setProfile(p.value)} disabled={analyzing}>
                      <strong>{p.label}</strong>
                      <span>{p.hint}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="clip-vision-box">
                <label className="clip-check">
                  <input type="checkbox" checked={useVision} onChange={(e) => setUseVision(e.target.checked)} disabled={analyzing} />
                  <span>Vision model: label kills, deaths and streamer reactions</span>
                </label>
                <div className="field-hint">
                  {llmConfigured ? (
                    llm?.reachable ? (
                      <>Uses your local LLM endpoint (<strong>{llm.model}</strong>) on 3 frames per moment. Model labels are guesses; review them. Frames go only to that endpoint.</>
                    ) : (
                      <>Your local LLM endpoint (<strong>{llm?.model || 'configured'}</strong>) is not reachable now. The pass may fail; signal tags are used instead.</>
                    )
                  ) : (
                    <>No local LLM endpoint is set up, so kills and deaths cannot be labelled. Analysis still finds reaction spikes from loudness jumps and scene signals. Add a vision-capable model (image input) in Settings → Local LLM.</>
                  )}
                </div>
              </div>

              {profile === 'custom' && (
                <label className="field">
                  <span className="label">CUSTOM PROFILE NAME</span>
                  <input className="input" maxLength={40} placeholder="e.g. Wasteland boss runs" value={customProfile} onChange={(e) => setCustomProfile(e.target.value)} />
                  <span className="field-hint">Stored with the clip list. Weighting falls back to the universal profile until a dedicated recognizer is added.</span>
                </label>
              )}
              </div>

              <div className="clip-setup-col">
              <label className="field range-field">
                <div className="range-head"><span className="label">TARGET CLIPS</span><span className="range-value mono">{count}</span></div>
                <input className="range" type="range" min={1} max={20} step={1} value={count} onChange={(e) => setCount(Number(e.target.value))} disabled={analyzing} />
              </label>

              <div className="form-grid">
                <label className="field range-field">
                  <div className="range-head"><span className="label">MIN LENGTH</span><span className="range-value mono">{minDur}s</span></div>
                  <input className="range" type="range" min={3} max={60} step={1} value={minDur} disabled={analyzing}
                    onChange={(e) => { const v = Number(e.target.value); setMinDur(v); if (maxDur < v) setMaxDur(v); }} />
                </label>
                <label className="field range-field">
                  <div className="range-head"><span className="label">MAX LENGTH</span><span className="range-value mono">{maxDur}s</span></div>
                  <input className="range" type="range" min={minDur} max={180} step={1} value={Math.max(minDur, maxDur)} disabled={analyzing}
                    onChange={(e) => setMaxDur(Number(e.target.value))} />
                </label>
              </div>

              <div className="clip-scope">
                <span className="label">PROJECT SCOPE</span>
                <div className="fs-12 muted">{activeProject ? <><strong className="clip-scope-name">{activeProject.name}</strong> — clips are saved to this project.</> : 'No active project. Clips are saved as shared library items.'}</div>
              </div>
              </div>

              <div className="clip-setup-col clip-setup-action">
              <button className="btn btn-primary btn-block" onClick={analyze} disabled={!canWrite || analyzing || Boolean(exportingKey) || queueRunning}>
                {analyzing ? <Spinner size={15} /> : <Sparkles size={15} />}
                {analyzing ? `Analyzing… ${analyzeElapsed}s` : 'Analyze footage'}
              </button>
              {analyzing && (
                <div className="clip-analyze-wait" role="status" aria-live="polite">
                  <Spinner size={13} />
                  <span><strong>Scanning locally… {analyzeElapsed}s elapsed.</strong> Long recordings are scanned locally in sampled passes. Keep this tab open. Multi-hour files can take a few minutes.</span>
                </div>
              )}
              {!analyzing && (
                <div className="field-hint">Any video length works, including multi-hour recordings. Analysis samples the file locally, so longer videos take more time but are not cut off by a fixed limit.</div>
              )}
              {!canWrite && <div className="field-hint">Your role can view clips but cannot run analysis.</div>}
              {analysisError && <div className="inline-error"><AlertTriangle size={14} /><span>{analysisError}</span></div>}

              {engine && (
                <div className="clip-engine-note">
                  <div className="label">ENGINE</div>
                  <div className="fs-12 muted">{engine}</div>
                </div>
              )}
              </div>
              </div>
            </aside>

            {/* Frame sections builder */}
          <div className="studio-panel clip-frame-panel">
            <div className="studio-panel-title">
              <span><LayoutTemplate size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Frame sections</span>
              <span className="eyebrow">OUTPUT LAYOUT · FFMPEG</span>
            </div>

            <div className="field">
              <span className="label">LAYOUT PRESETS</span>
              <div className="clip-layout-presets">
                {LAYOUT_PRESETS.map((p) => (
                  <button
                    key={p.value}
                    type="button"
                    className={`preset-card ${layout.preset === p.value ? 'active' : ''}`}
                    onClick={() => applyPreset(p.value)}
                    title={p.hint}
                  >
                    <strong>{p.label}</strong>
                    <span>{p.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="clip-elements">
              <div className="row between gap-8 clip-elements-head">
                <span className="label">STREAM ELEMENTS · AUTO CROP</span>
                <button type="button" className="btn btn-sm" onClick={scanElements} disabled={!canWrite || elementsScanning || analyzing || Boolean(exportingKey) || queueRunning}>
                  {elementsScanning ? <Spinner size={13} /> : <Scan size={13} />}
                  {elementsScanning ? 'Scanning…' : elements.length ? 'Rescan video' : 'Scan video'}
                </button>
              </div>
              {elements.length === 0 ? (
                <div className="field-hint">
                  Run Analyze footage or press Scan video. MODUS looks for HUD bars, health bars, chat columns, webcam or VTuber boxes and other fixed panels. Each result gets a check box: tick it to add that auto crop to the output, untick it to remove it. {llmConfigured ? 'With the vision model on, it names the elements it sees.' : 'Without a vision model, names are guesses from shape and position.'}
                </div>
              ) : (
                <>
                  <div className="clip-elements-list">
                    {elements.map((el) => {
                      const on = layout.sections.some((s) => s.auto === el.key);
                      return (
                        <label key={el.key} className={`clip-element ${on ? 'on' : ''}`}>
                          <input type="checkbox" checked={on} onChange={() => toggleElement(el)} aria-label={`Include ${el.label} in the output`} />
                          <span className="clip-element-body">
                            <span className="clip-element-top">
                              <strong>{el.label}</strong>
                              <span className="clip-element-badge">{el.method === 'vision' ? 'vision' : 'scan guess'}</span>
                              <span className="mono-small clip-element-pos">{Math.round(el.src.x * 100)}% · {Math.round(el.src.y * 100)}% · {Math.round(el.src.w * 100)}×{Math.round(el.src.h * 100)}%</span>
                            </span>
                            <span className="clip-element-note">{el.note}</span>
                          </span>
                        </label>
                      );
                    })}
                  </div>
                  {elementsEngine && <div className="field-hint clip-elements-engine">{elementsEngine}</div>}
                  <div className="field-hint">Tick a box to add that auto crop to the sections below; untick it to remove it. Added crops can be dragged, resized, renamed or dropped like any section. Unchecked panels show as dashed outlines on the preview.</div>
                </>
              )}
            </div>

            <div className="clip-frame-grid">
              <div className="clip-frame-sections-col">
                <div className="row between gap-8">
                  <span className="label">SECTIONS IN THE OUTPUT</span>
                  <button type="button" className="btn btn-sm" onClick={addSection} disabled={layout.sections.length >= MAX_SECTIONS}>
                    <Plus size={13} />Add section
                  </button>
                </div>
                <div className="clip-sections">
                  {layout.sections.map((sec, i) => {
                    const color = SECTION_COLORS[i % SECTION_COLORS.length];
                    const active = sec.id === selectedSectionId;
                    return (
                      <div
                        key={sec.id}
                        className={`clip-section ${active ? 'active' : ''} ${sec.enabled === false ? 'clip-section-off' : ''}`}
                        style={{ borderLeftColor: color }}
                        onClick={() => setSelectedSectionId(sec.id)}
                      >
                        <div className="clip-section-head">
                          <input
                            type="checkbox"
                            className="clip-section-check"
                            checked={sec.enabled !== false}
                            onChange={(e) => { e.stopPropagation(); toggleSectionEnabled(sec.id); }}
                            onClick={(e) => e.stopPropagation()}
                            disabled={sec.enabled !== false && layout.sections.filter((s) => s.enabled !== false).length <= 1}
                            title={sec.enabled !== false ? 'Included in the export. Uncheck to remove this section from the output.' : 'Not in the export. Check to add this section back.'}
                            aria-label={`Include ${sec.name} in the export`}
                          />
                          <span className="clip-section-dot" style={{ background: color }} />
                          <input
                            className="input input-sm clip-section-name"
                            value={sec.name}
                            maxLength={28}
                            onChange={(e) => patchSection(sec.id, { name: e.target.value })}
                            aria-label="Section name"
                          />
                          <select
                            className="select input-sm clip-section-fit"
                            value={sec.fit}
                            onChange={(e) => patchSection(sec.id, { fit: e.target.value as 'fill' | 'fit' })}
                            aria-label="Scaling mode"
                            title="Fill crops the area to fill its box. Fit keeps the whole area visible."
                          >
                            <option value="fill">Fill</option>
                            <option value="fit">Fit</option>
                          </select>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon btn-sm"
                            onClick={(e) => { e.stopPropagation(); removeSection(sec.id); }}
                            disabled={layout.sections.length <= 1}
                            title={layout.sections.length <= 1 ? 'A layout needs at least one section' : 'Remove section'}
                            aria-label={`Remove ${sec.name}`}
                          ><Trash2 size={13} /></button>
                        </div>
                        <div className="clip-section-coords">
                          {(['x', 'y', 'w', 'h'] as const).map((k) => (
                            <label key={k} className="clip-coord-field">
                              <span className="label">{k.toUpperCase()} %</span>
                              <input
                                className="input input-sm mono"
                                type="number"
                                min={k === 'w' || k === 'h' ? 4 : 0}
                                max={100}
                                step={1}
                                value={Math.round(sec.src[k] * 100)}
                                onChange={(e) => setSectionField(sec, k, Number(e.target.value))}
                                onClick={(e) => e.stopPropagation()}
                                aria-label={`${sec.name} source ${k} percent`}
                              />
                            </label>
                          ))}
                          <span className="clip-coord-note">area in the video</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="field-hint">
                  Each section crops an area from the source video and puts it in the output. Tick or untick the box at the start of a section to add or remove it from the export. Drag a coloured box label on the video preview to move that source area over your gameplay, webcam or chat column; drag its corner dot to resize it. “Fill” crops the area to fill its box; “Fit” keeps the whole area visible.
                </div>
              </div>

              <div className="clip-frame-map-side">
                <div className="clip-frame-map-head">
                  <span className="label">OUTPUT FRAME</span>
                  <div className="clip-aspect-chips">
                    {ASPECTS.map((a) => (
                      <button
                        key={a.value}
                        type="button"
                        className={`clip-chip ${mapAspect === a.value ? 'active' : ''}`}
                        onClick={() => setMapAspect(a.value)}
                        title={a.hint}
                      >{a.value}</button>
                    ))}
                  </div>
                </div>
                <div className="clip-frame-map-outer">
                  <div
                    className="clip-frame-map"
                    data-region-layer
                    data-space="dst"
                    style={{ aspectRatio: mapAspect.replace(':', ' / ') }}
                  >
                    {layout.sections.map((sec, i) => {
                      if (sec.enabled === false) return null;
                      const color = SECTION_COLORS[i % SECTION_COLORS.length];
                      const active = sec.id === selectedSectionId;
                      return (
                        <div
                          key={sec.id}
                          className={`clip-region clip-region-dst ${active ? 'active' : ''}`}
                          style={{
                            left: `${sec.dst.x * 100}%`, top: `${sec.dst.y * 100}%`,
                            width: `${sec.dst.w * 100}%`, height: `${sec.dst.h * 100}%`,
                            borderColor: color, background: `${color}2e`,
                          }}
                        >
                          <button
                            type="button"
                            className="clip-region-label"
                            style={{ background: color }}
                            title={`Drag to move ${sec.name} in the output frame`}
                            onPointerDown={(e) => beginDrag(e, sec, 'move')}
                            onPointerMove={moveDrag}
                            onPointerUp={endDrag}
                            onPointerCancel={endDrag}
                          >{sec.name}</button>
                          {active && (
                            <button
                              type="button"
                              className="clip-region-handle"
                              style={{ borderColor: color }}
                              title={`Drag to resize ${sec.name} in the output frame`}
                              aria-label={`Resize ${sec.name} in the output frame`}
                              onPointerDown={(e) => beginDrag(e, sec, 'resize')}
                              onPointerMove={moveDrag}
                              onPointerUp={endDrag}
                              onPointerCancel={endDrag}
                            />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
                <div className="field-hint">Only checked sections appear here and in the export. Drag the boxes to arrange the output. Exports use the aspect you pick on each clip and the template you select there.</div>
              </div>
            </div>

            <div className="clip-frame-foot">
              <label className="clip-check">
                <input
                  type="checkbox"
                  checked={layout.borders}
                  onChange={(e) => commitLayout({ ...layoutRef.current, borders: e.target.checked })}
                />
                <span>Draw thin borders between sections</span>
              </label>
              <span className="field-hint">Layouts and auto-crop element candidates are saved in this browser for this video. Only checked sections render.</span>
            </div>
          </div>

          {/* Energy timeline */}
          {analysis && (shownEvents.length > 0 || analysis.stats) && (
            <div className="studio-panel clip-events-panel">
              <div className="studio-panel-title">
                <span><Clock size={14} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Detected energy timeline</span>
                <span className="mono-small">{fmtTime(analysis.duration)} · {shownEvents.length > 0 ? `${shownEvents.length} samples` : 'summary'}</span>
              </div>
              {analysis.stats && (
                <div className="clip-stats-grid">
                  <div className="clip-stat"><span className="label">SPEECH / AUDIO</span><span className="mono">{fmtTime(analysis.stats.speechSeconds || 0)}</span></div>
                  <div className="clip-stat"><span className="label">SILENCE</span><span className="mono">{fmtTime(analysis.stats.silenceSeconds || 0)}</span></div>
                  <div className="clip-stat"><span className="label">SCENE CUTS</span><span className="mono">{analysis.stats.sceneCuts ?? '—'}</span></div>
                  <div className="clip-stat"><span className="label">PEAK ENERGY</span><span className="mono">{analysis.stats.peakEnergy != null ? `${Math.round(analysis.stats.peakEnergy * 100)}%` : '—'}</span></div>
                </div>
              )}
              {shownEvents.length > 0 && (
                <>
                  <div className="clip-events-chart" role="img" aria-label="Per-second loudness, speech and scene-cut energy across the video">
                    {shownEvents.map((ev) => {
                      const h = Math.max(5, Math.round(Math.max(ev.energy, ev.scene, Number(ev.speech || 0)) * 100));
                      const cls = ev.scene > 0.35 ? 'scene' : ev.energy > 0.62 ? 'loud' : ev.energy > 0.32 ? 'mid' : 'low';
                      return (
                        <div
                          key={ev.time}
                          className={`clip-event-bar clip-event-${cls}`}
                          style={{ height: `${h}%` }}
                          title={`${fmtTime(ev.time)} — loudness ${Math.round(ev.energy * 100)}%, scene-cut ${Math.round(ev.scene * 100)}%${ev.speech !== undefined ? `, speech/audio ${Math.round(ev.speech * 100)}%` : ''}`}
                        />
                      );
                    })}
                  </div>
                  <div className="clip-events-legend mono-small">
                    <span><i className="clip-dot clip-dot-low" /> quiet</span>
                    <span><i className="clip-dot clip-dot-mid" /> flow</span>
                    <span><i className="clip-dot clip-dot-loud" /> loud reaction</span>
                    <span><i className="clip-dot clip-dot-scene" /> scene cut</span>
                    <span className="clip-events-hint">Taller bars mean stronger signal energy, not verified game events.</span>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Candidate clips */}
          <section className="clip-candidates">
            <div className="clip-side-sticky">
            <div className="clip-candidates-head">
              <div>
                <div className="section-title"><Scissors size={16} />Ranked candidate moments</div>
                <div className="field-hint">Candidates are ranked #1, #2 and so on by highlight score (higher first). Approve good cuts, reject weak ones, edit timing, then export approved clips in platform-ready aspect ratios with the frame layout and edit template you chose.</div>
              </div>
              <div className="segmented segmented-sm" role="tablist">
                {(['pending', 'approved', 'rejected', 'all'] as const).map((f) => (
                  <button key={f} type="button" role="tab" aria-selected={filter === f} className={`segmented-item ${filter === f ? 'active' : ''}`} onClick={() => setFilter(f)}>
                    {f === 'all' ? 'All' : f[0].toUpperCase() + f.slice(1)}
                    <span className="tab-count">{counts[f]}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="clip-pro-tools">
              <div className="clip-pro-filter-row">
                <label className="clip-pro-search">
                  <Search size={14} />
                  <input className="input input-sm" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title, tag or profile…" aria-label="Search candidates" />
                </label>
                <select className="select input-sm clip-pro-min-score" value={minScore} onChange={(e) => setMinScore(Number(e.target.value))} aria-label="Minimum highlight score">
                  <option value={0}>All scores</option>
                  <option value={40}>Score 40+</option>
                  <option value={60}>Score 60+</option>
                  <option value={80}>Score 80+</option>
                </select>
                <select className="select input-sm clip-pro-sort" value={sortBy} onChange={(e) => setSortBy(e.target.value as SortKey)} aria-label="Sort candidates">
                  <option value="rank">Rank (best first)</option>
                  <option value="longest">Longest first</option>
                  <option value="shortest">Shortest first</option>
                  <option value="newest">Newest first</option>
                </select>
              </div>

              <div className="clip-pro-action-row">
                <div className="clip-pro-group">
                  <span className="label">SELECT</span>
                  <button type="button" className="btn btn-sm" onClick={selectVisible} disabled={!filtered.length} title="Select all candidates shown by the current filter"><Check size={13} />Select visible ({filtered.length})</button>
                  <button type="button" className="btn btn-sm" onClick={() => { setSelectedIds(new Set()); setCursorId(null); }} disabled={!selectedIds.size}><X size={13} />Clear</button>
                  <span className="mono-small clip-pro-target-note">{selectedClips.length ? `${selectedClips.length} selected` : `Bulk actions use ${targetLabel} candidates`}</span>
                </div>
                <div className="clip-pro-group">
                  <span className="label">REVIEW {targetLabel.toUpperCase()}</span>
                  <button type="button" className="btn btn-sm" onClick={() => void bulkSetStatus('approved')} disabled={!canWrite || bulkBusy || eligibleBulk('approved') === 0} title="Approve selected candidates, or all visible when none are selected"><Check size={13} />Approve ({eligibleBulk('approved')})</button>
                  <button type="button" className="btn btn-sm" onClick={() => void bulkSetStatus('rejected')} disabled={!canWrite || bulkBusy || eligibleBulk('rejected') === 0}><X size={13} />Reject ({eligibleBulk('rejected')})</button>
                  <button type="button" className="btn btn-sm" onClick={() => void bulkSetStatus('pending')} disabled={!canWrite || bulkBusy || eligibleBulk('pending') === 0}><RotateCcw size={13} />Reset ({eligibleBulk('pending')})</button>
                  {bulkBusy && <Spinner size={13} />}
                </div>
              </div>

              <div className="clip-pro-preset-row">
                <div className="clip-pro-group clip-pro-batch-settings">
                  <span className="label">BULK EXPORT SETTINGS</span>
                  <select className="select input-sm" value={batchAspect} onChange={(e) => setBatchAspect(e.target.value)} aria-label="Bulk aspect ratio">
                    {ASPECTS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                  </select>
                  <select className="select input-sm" value={batchTemplate} onChange={(e) => setBatchTemplate(e.target.value)} aria-label="Bulk edit template" title={templateHint(batchTemplate)}>
                    {EDIT_TEMPLATES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                  <button type="button" className="btn btn-sm" onClick={() => applyAspectTemplate(batchAspect, batchTemplate, targetClips, targetLabel)} disabled={!targetClips.length}><Save size={13} />Apply to {targetLabel} ({targetClips.length})</button>
                  <button type="button" className="btn btn-sm" onClick={() => applyAspectTemplate(batchAspect, batchTemplate, approvedClips, 'approved')} disabled={!approvedClips.length}><Check size={13} />Apply to approved ({approvedClips.length})</button>
                </div>
                <div className="clip-pro-group clip-pro-saved-presets">
                  <span className="label">SAVED PRESETS</span>
                  <select className="select input-sm clip-pro-preset-select" value={presets.some((p) => p.id === selectedPresetId) ? selectedPresetId : ''} onChange={(e) => setSelectedPresetId(e.target.value)} aria-label="Saved export preset">
                    <option value="">{presets.length ? 'Choose a saved preset…' : 'No saved presets yet'}</option>
                    {presets.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.aspect} · {templateLabel(p.template)}{p.layout ? ' · layout' : ''}</option>)}
                  </select>
                  <button type="button" className="btn btn-sm" onClick={() => { const p = presets.find((x) => x.id === selectedPresetId); if (p) applySavedPreset(p, 'target'); }} disabled={!presets.some((p) => p.id === selectedPresetId) || !targetClips.length} title="Apply aspect, template and frame layout (when saved) to selected or visible candidates"><Sparkles size={13} />Apply to {targetLabel}</button>
                  <button type="button" className="btn btn-sm" onClick={() => { const p = presets.find((x) => x.id === selectedPresetId); if (p) applySavedPreset(p, 'approved'); }} disabled={!presets.some((p) => p.id === selectedPresetId) || !approvedClips.length}><Check size={13} />Apply to approved</button>
                  <button type="button" className="btn btn-sm btn-danger btn-icon" onClick={deletePreset} disabled={!presets.some((p) => p.id === selectedPresetId)} title="Delete saved preset" aria-label="Delete saved preset"><Trash2 size={13} /></button>
                  <input className="input input-sm clip-pro-preset-name" value={presetName} maxLength={48} onChange={(e) => setPresetName(e.target.value)} placeholder="New preset name" aria-label="New preset name" />
                  <label className="clip-check clip-pro-inline-check" title="Save the current frame sections and borders with this preset">
                    <input type="checkbox" checked={presetIncludeLayout} onChange={(e) => setPresetIncludeLayout(e.target.checked)} />
                    <span>Include frame layout</span>
                  </label>
                  <button type="button" className="btn btn-sm" onClick={savePreset} title="Save the bulk aspect, template and chosen frame layout as a reusable preset"><Save size={13} />Save preset</button>
                </div>
              </div>

              <div className="clip-pro-queue-row">
                <div className="clip-pro-group">
                  <span className="label">BATCH EXPORT QUEUE</span>
                  <button type="button" className="btn btn-sm" onClick={() => enqueueBatch('approved')} disabled={!canWrite || !approvedClips.length || jobsBusy} title="Add every approved candidate to the queue with its current aspect, template and the frame layout">
                    <ListPlus size={13} />Queue approved ({approvedClips.filter((c) => !dirty[c.id]).length})
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => enqueueBatch('selected')} disabled={!canWrite || !selectedClips.length || jobsBusy} title="Add selected candidates to the queue">
                    <ListPlus size={13} />Queue selected ({selectedClips.filter((c) => !dirty[c.id]).length})
                  </button>
                  <span className="mono-small clip-pro-target-note">{queueCounts.queued} queued · {queueCounts.running} running · {queueCounts.done} done{queueCounts.error ? ` · ${queueCounts.error} failed` : ''}</span>
                </div>
                <span className="clip-pro-keys mono-small">Keys: ↑/↓ or J/K move · P preview · X select · A approve · R reject · Esc clear</span>
              </div>
            </div>

            {(selectedClips.length > 0 || cursorClip) && (
              <div className="clip-pro-summary" aria-live="polite">
                <div className="clip-pro-summary-head">
                  <span className="label">{selectedClips.length ? `SELECTED CANDIDATES · ${selectedClips.length}` : 'CURRENT CANDIDATE'}</span>
                  <div className="clip-pro-jump">
                    <button type="button" className="btn btn-sm btn-icon" onClick={() => stepCursor(-1)} disabled={!filtered.length} title="Previous candidate (Up arrow or K)" aria-label="Previous candidate"><ChevronLeft size={13} /></button>
                    <select className="select input-sm" value={cursorClip && filtered.some((c) => c.id === cursorClip.id) ? cursorClip.id : ''} onChange={(e) => { if (e.target.value) jumpTo(e.target.value); }} aria-label="Jump to candidate">
                      <option value="">Jump to candidate…</option>
                      {filtered.map((c) => <option key={c.id} value={c.id}>#{rankById[c.id] || 0} · {c.title || 'Clip'} · {fmtTime(c.start)}–{fmtTime(c.end)}</option>)}
                    </select>
                    <button type="button" className="btn btn-sm btn-icon" onClick={() => stepCursor(1)} disabled={!filtered.length} title="Next candidate (Down arrow or J)" aria-label="Next candidate"><ChevronRight size={13} /></button>
                  </div>
                </div>
                {selectedClips.length > 0 && selectedStats ? (
                  <>
                    <div className="clip-pro-summary-stats mono-small">
                      <span>Total length <strong>{fmtTime(selectedStats.total)}</strong></span>
                      <span>Avg score <strong>{Math.round(selectedStats.avgScore)}</strong></span>
                      <span>Span <strong>{fmtTime(selectedStats.minStart)}–{fmtTime(selectedStats.maxEnd)}</strong></span>
                      <span>Frame <strong>{enabledSectionCount} active section{enabledSectionCount === 1 ? '' : 's'}</strong></span>
                    </div>
                    <div className="clip-pro-compare-list">
                      {selectedClips.map((c) => {
                        const a = aspects[c.id] || '9:16';
                        const t = templates[c.id] || 'clean';
                        return (
                          <button type="button" key={c.id} className={`clip-pro-compare-row ${cursorId === c.id ? 'active' : ''}`} onClick={() => jumpTo(c.id)} title="Jump to and preview this candidate">
                            <strong className="truncate">#{rankById[c.id] || 0} · {c.title || 'Clip'}</strong>
                            <span className="mono-small">{fmtTime(c.start)}–{fmtTime(c.end)} · {fmtTime(Math.max(0, c.end - c.start))} · score {Math.round(c.score)} · {a} · {templateLabel(t)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                ) : cursorClip ? (
                  <div className="clip-pro-summary-stats mono-small">
                    <span><strong>#{rankById[cursorClip.id] || 0} · {cursorClip.title || 'Clip'}</strong></span>
                    <span>Range <strong>{fmtTime(cursorClip.start)}–{fmtTime(cursorClip.end)}</strong> ({fmtTime(Math.max(0, cursorClip.end - cursorClip.start))})</span>
                    <span>Score <strong>{Math.round(cursorClip.score)}</strong></span>
                    <span>Export <strong>{aspects[cursorClip.id] || '9:16'} · {templateLabel(templates[cursorClip.id] || 'clean')}</strong></span>
                    <span>Frame <strong>{enabledSectionCount} active section{enabledSectionCount === 1 ? '' : 's'}</strong></span>
                  </div>
                ) : null}
              </div>
            )}

            {batchQueue.length > 0 && (
              <div className="clip-pro-queue">
                <div className="clip-pro-queue-head">
                  <span className="label">EXPORT QUEUE · {queueCounts.queued} QUEUED · {queueCounts.done} DONE{queueCounts.error ? ` · ${queueCounts.error} FAILED` : ''}</span>
                  <div className="clip-pro-group">
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => void runBatchQueue()} disabled={!canWrite || queueRunning || Boolean(exportingKey) || queueCounts.queued === 0}><Play size={13} />{queueRunning ? 'Encoding…' : 'Start queue'}</button>
                    {queueRunning && <button type="button" className="btn btn-sm" onClick={stopBatchQueue} disabled={stopRequested}><X size={13} />{stopRequested ? 'Stopping after current…' : 'Stop after current'}</button>}
                    {queueCounts.error > 0 && <button type="button" className="btn btn-sm" onClick={retryAllFailed} disabled={queueRunning}><RotateCcw size={13} />Retry failed ({queueCounts.error})</button>}
                    {queueCounts.done > 0 && <button type="button" className="btn btn-sm" onClick={clearFinishedQueue} disabled={queueRunning}><Trash2 size={13} />Clear done</button>}
                  </div>
                </div>
                <div className="clip-pro-queue-list">
                  {batchQueue.map((q) => {
                    const clip = clips.find((c) => c.id === q.clipId);
                    const rank = rankById[q.clipId] || 0;
                    return (
                      <div key={q.id} className={`clip-pro-queue-item clip-pro-queue-${q.status}`}>
                        <div className="clip-pro-queue-main">
                          <div className="clip-pro-queue-title">
                            <strong className="truncate">{rank ? `#${rank} · ` : ''}{q.title || clip?.title || 'Clip'}</strong>
                            <Badge tone={q.status === 'done' ? 'green' : q.status === 'error' ? 'red' : q.status === 'running' ? 'amber' : 'neutral'} dot>{q.status === 'queued' ? 'queued' : q.status === 'running' ? 'exporting' : q.status === 'done' ? 'exported' : 'failed'}</Badge>
                          </div>
                          <div className="mono-small clip-pro-queue-meta">{fmtTime(q.start)}–{fmtTime(q.end)} · {fmtTime(Math.max(0, q.end - q.start))} · {q.aspect} · {templateLabel(q.template)} · {q.layout.sections.filter((s) => s.enabled !== false).length} section(s) · layout {q.layout.borders ? 'with borders' : 'no borders'}</div>
                          {q.status === 'running' && <ProgressBar value={q.progress || 0} />}
                          {q.status === 'error' && <div className="inline-error"><AlertTriangle size={13} /><span>{q.error || 'Clip export failed.'}</span></div>}
                        </div>
                        <div className="clip-pro-queue-actions">
                          {q.status === 'done' && q.asset && (
                            <>
                              <a className="btn btn-sm btn-soft" href={`/api/assets/${q.asset.id}/download`}><Download size={12} />Download</a>
                              <Link className="btn btn-sm" to="/assets"><ExternalLink size={12} />Library</Link>
                            </>
                          )}
                          {q.status === 'error' && <button type="button" className="btn btn-sm" onClick={() => retryQueueItem(q.id)} disabled={queueRunning}><RotateCcw size={12} />Retry</button>}
                          {q.status !== 'running' && (
                            <button type="button" className="btn btn-sm btn-danger btn-icon" onClick={() => removeQueueItem(q.id)} title={q.status === 'queued' ? 'Remove from queue' : 'Remove from list'} aria-label="Remove queue item"><Trash2 size={12} /></button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {clipsLoading ? (
              <div className="loading-block"><Spinner size={18} /><span>Loading clips…</span></div>
            ) : filtered.length === 0 ? (
              <EmptyState
                icon={<Scissors size={22} />}
                title={clips.length === 0 ? 'No clips yet' : 'No candidates match'}
                text={clips.length === 0 ? 'Run the analysis to get scored candidate moments, or export a manual cut from the preview panel.' : `Nothing matches the ${filter} tab${search.trim() ? `, search "${search.trim()}"` : ''}${minScore > 0 ? ` and score ${minScore}+` : ''}. Change the status tab, search or score filter.`}
                action={clips.length > 0 ? <button type="button" className="btn btn-sm" onClick={() => { setFilter('all'); setSearch(''); setMinScore(0); }}><RefreshCw size={13} />Show all candidates</button> : undefined}
              />
            ) : (
              <div className="clip-list">
                {filtered.map((clip) => {
                  const aspect = aspects[clip.id] || '9:16';
                  const template = templates[clip.id] || 'clean';
                  const isDirty = Boolean(dirty[clip.id]);
                  const isExporting = exportingKey === clip.id;
                  const isPreviewing = previewClipRef.current === clip.id && previewEndRef.current !== null;
                  const rank = rankById[clip.id] || 0;
                  return (
                    <article
                      key={clip.id}
                      ref={(el) => { cardRefs.current[clip.id] = el; }}
                      className={`clip-card clip-card-${clip.status} ${cursorId === clip.id ? 'clip-card-cursor' : ''} ${selectedIds.has(clip.id) ? 'clip-card-selected' : ''}`}
                      onClick={() => setCursorId(clip.id)}
                    >
                      <div className="clip-card-thumb">
                        <AssetThumb asset={source} className="clip-card-thumb-img" />
                        <label className="clip-pro-select" onClick={(e) => e.stopPropagation()} title="Select candidate for bulk actions">
                          <input type="checkbox" checked={selectedIds.has(clip.id)} onChange={() => toggleSelect(clip.id)} aria-label={`Select ${clip.title || 'clip'}`} />
                        </label>
                        <button className="clip-card-play" onClick={() => previewClip(clip)} title="Preview this range in the player" aria-label={`Preview ${clip.title}`}>
                          <Play size={16} fill="currentColor" />
                        </button>
                        <span className="clip-card-rank" title={`Rank #${rank} by highlight score`}>#{rank}</span>
                        <span className="clip-card-score" title="Highlight score">{Math.round(clip.score)}</span>
                      </div>

                      <div className="clip-card-body">
                        <div className="clip-card-top">
                          <input
                            className="input input-sm clip-title-input"
                            value={clip.title}
                            maxLength={100}
                            onChange={(e) => updateLocalClip(clip.id, { title: e.target.value })}
                            aria-label="Clip title"
                          />
                          <Badge tone={statusTone(clip.status)} dot>{clip.status}</Badge>
                        </div>

                        <div className="clip-card-times">
                          <label className="field clip-time-field">
                            <span className="label">START</span>
                            <input className="input input-sm mono" type="number" min={0} step={0.1} value={clip.start}
                              onChange={(e) => updateLocalClip(clip.id, { start: Math.max(0, Number(e.target.value) || 0) })} />
                          </label>
                          <label className="field clip-time-field">
                            <span className="label">END</span>
                            <input className="input input-sm mono" type="number" min={0} step={0.1} value={clip.end}
                              onChange={(e) => updateLocalClip(clip.id, { end: Math.max(0, Number(e.target.value) || 0) })} />
                          </label>
                          <div className="clip-time-len">
                            <span className="label">LENGTH</span>
                            <span className="mono fs-12">{fmtTime(Math.max(0, Number(clip.end) - Number(clip.start)))}</span>
                          </div>
                          <div className="clip-card-scorebar" title={`Rank #${rank} · highlight score ${clip.score}`}>
                            <div className="clip-score-track"><div className="clip-score-fill" style={{ width: `${Math.max(4, Math.min(100, clip.score))}%` }} /></div>
                            <span className="mono-small">rank #{rank} · score {Math.round(clip.score)}</span>
                          </div>
                        </div>

                        <div className="clip-card-tags">
                          {(clip.tags || []).map((t) => <span key={t} className="tag">{t}</span>)}
                          <span className="tag">{clip.profile}</span>
                          {template !== 'clean' && <span className="tag clip-tag-template" title={templateHint(template)}>{templateLabel(template)}</span>}
                          {isDirty && <span className="tag clip-tag-dirty">unsaved edits</span>}
                          {batchQueue.some((q) => q.clipId === clip.id && (q.status === 'queued' || q.status === 'running')) && <span className="tag clip-tag-queue">in export queue</span>}
                        </div>

                        <div className="clip-card-actions">
                          <div className="tool-row">
                            <button className="btn btn-sm" onClick={() => previewClip(clip)}>
                              <Play size={13} />{isPreviewing ? 'Playing range' : 'Preview'}
                            </button>
                            {isDirty && (
                              <button className="btn btn-sm btn-soft" onClick={() => saveClip(clip)} disabled={savingId === clip.id}>
                                {savingId === clip.id ? <Spinner size={13} /> : <Save size={13} />}Save edits
                              </button>
                            )}
                            {clip.status !== 'approved' ? (
                              <button className="btn btn-sm" onClick={() => setClipStatus(clip, 'approved')} disabled={!canWrite || busyId === clip.id || isDirty} title={isDirty ? 'Save edits first' : 'Approve this clip'}>
                                <Check size={13} />Approve
                              </button>
                            ) : (
                              <button className="btn btn-sm" onClick={() => setClipStatus(clip, 'pending')} disabled={!canWrite || busyId === clip.id || isDirty}><RefreshCw size={13} />Re-review</button>
                            )}
                            {clip.status !== 'rejected' && (
                              <button className="btn btn-sm" onClick={() => setClipStatus(clip, 'rejected')} disabled={!canWrite || busyId === clip.id || isDirty}><X size={13} />Reject</button>
                            )}
                            <button className="btn btn-sm btn-danger" onClick={() => removeClip(clip)} disabled={!canWrite || busyId === clip.id}><Trash2 size={13} /></button>
                          </div>

                          <div className="clip-export-row">
                            <select
                              className="select input-sm clip-template-select"
                              value={template}
                              onChange={(e) => setTemplates((prev) => ({ ...prev, [clip.id]: e.target.value }))}
                              aria-label="Edit template"
                              title={templateHint(template)}
                            >
                              {EDIT_TEMPLATES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                            </select>
                            <select className="select input-sm clip-aspect-select" value={aspect} onChange={(e) => setAspects((prev) => ({ ...prev, [clip.id]: e.target.value }))} aria-label="Export aspect ratio">
                              {ASPECTS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
                            </select>
                            <button
                              className="btn btn-primary btn-sm"
                              onClick={() => exportRange(clip.id, Number(clip.start), Number(clip.end), aspect, clip.title, template)}
                              disabled={!canWrite || isDirty || Boolean(exportingKey) || queueRunning}
                              title={isDirty ? 'Save edits first' : 'Render this clip into the library'}
                            >
                              {isExporting ? <Spinner size={13} /> : <Download size={13} />}
                              {isExporting ? 'Exporting…' : 'Export clip'}
                            </button>
                          </div>
                        </div>

                        <div className="clip-card-foot mono-small">
                          <span>{ASPECTS.find((a) => a.value === aspect)?.hint}</span>
                          <span>{timeAgo(clip.created_at)}</span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
            </div>
          </section>
          </div>

          <InfoNote tone="neutral">
            <strong>Publishing:</strong> exported clips go to the Asset Library and Render Center. Open <Link to="/social" className="accent">Social Publisher</Link> to create platform kits, or send a clip to the <Link to="/captions" className="accent">Caption Studio</Link> for burned-in subtitles first.
          </InfoNote>
        </>
      )}

      <AssetPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={pickSource}
        kinds={['video']}
        title="Choose a video to clip"
        projectId={projectId || null}
      />
    </div>
  );
}
