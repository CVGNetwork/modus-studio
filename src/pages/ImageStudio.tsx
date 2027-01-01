import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent as RPointerEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Wand2, Dices, Download, ArrowUpRight, Copy, Eraser, RefreshCw, Settings, Cpu, AlertCircle, Sparkles, SlidersHorizontal,
  PenTool, CheckCircle2, Image as ImageIcon, Play, Layers, Info, ChevronRight, Aperture, Upload, RotateCw, RotateCcw, FlipHorizontal2,
  ClipboardPaste, Check, Palette, Save, FileImage, Eye, ListPlus, Columns2, Star, X, Trash2, ArrowUp, ArrowDown, Square,
} from 'lucide-react';
import { PageHeader, AssetPicker, Badge, Spinner, RangeField, Toggle, Segmented, ProgressBar, EmptyState, InfoNote, cx } from '../components/ui';
import { api, runJob, uploadAsset, formatBytes, timeAgo } from '../lib/api';
import {
  ASPECTS, DEVELOP_PRESETS, HSL_BANDS, IDENTITY_CURVE,
  applyDevelopPixels, buildCurveLut, buildGeometryCanvas, canvasToBlob, cloneAdjustments, computeHistogram, computeStats,
  defaultAdjustments, loadImageElement, makeAdjustments, normalizeCurve, outputSizeFor, patchAdjustments, presetAdjustments,
  type AdjustmentPatch, type CurvePoint, type DevelopAdj, type HslBand, type ImageHistogram,
} from '../lib/develop';
import { useToast, useWorkspace } from '../lib/store';
import type { Asset } from '../lib/types';
import '../styles/visual.css';
import '../styles/develop.css';
import '../styles/pro-imagestudio.css';

const STYLES = ['Cinematic', 'Wasteland', 'Neon Noir', 'Horror', 'Retro Synth', 'Cosmic', 'Minimal', 'Pure Scene'];
const RESOLUTIONS = [
  { value: '1024x1024', label: 'Square — 1024 × 1024', w: 1024, h: 1024 },
  { value: '1280x720', label: 'Landscape — 1280 × 720', w: 1280, h: 720 },
  { value: '720x1280', label: 'Portrait — 720 × 1280', w: 720, h: 1280 },
  { value: '1024x576', label: 'Wide — 1024 × 576', w: 1024, h: 576 },
  { value: '768x768', label: 'Compact — 768 × 768', w: 768, h: 768 },
  { value: 'custom', label: 'Custom size…', w: 0, h: 0 },
];
const SAMPLE_PROMPTS = [
  'Wasteland ranger overlooking a ruined neon city at amber sunset, dust and embers',
  'Cyberpunk alley in rain, neon green signs, reflections on wet asphalt',
  'Abandoned hospital corridor, flickering red light, thick floor fog',
  'Retro synthwave eclipse over chrome mountains, grid horizon',
  'Lone astronaut drifting before a ringed planet and green nebula',
];
const TOOL_OPS = [
  { value: 'upscale', label: 'Upscale (Lanczos + sharpen)' },
  { value: 'restore', label: 'Restore detail' },
  { value: 'remove_bg_color', label: 'Remove background (color key)' },
  { value: 'crop', label: 'Crop / re-aspect' },
  { value: 'convert', label: 'Convert format' },
];

const isGenerated = (a: Asset) => ['procedural-engine', 'comfyui', 'image-studio', 'image-tools', 'workflow'].includes(a.source);

const IMAGE_QUEUE_KEY = 'modus.imagestudio.queue.v1';
const IMAGE_PROMPT_PRESET_KEY = 'modus.imagestudio.presets.v1';
const DEV_CUSTOM_PRESET_KEY = 'modus.develop.customPresets.v1';

type GenSettings = {
  prompt: string; negativePrompt: string; style: string; resPreset: string; width: number; height: number; count: number; seed: string;
  format: 'png' | 'jpeg' | 'webp'; engine: 'procedural' | 'comfyui'; steps: number; cfg: number; showTitle: boolean;
  mode: 't2i' | 'i2i'; strength: number; referenceId: string; referenceName: string;
};
type QueueStatus = 'queued' | 'running' | 'done' | 'error';
type QueueAssetRef = { id: string; name: string };
type QueueEntry = { id: string; settings: GenSettings; status: QueueStatus; error?: string; assets?: QueueAssetRef[]; createdAt: string; finishedAt?: string };
type PromptPreset = { id: string; name: string; settings: GenSettings; createdAt: string };
type CustomDevPreset = { id: string; name: string; adj: DevelopAdj; createdAt: string };

const genId = (prefix: string) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

function normalizeGenSettings(input: any): GenSettings {
  const s = input && typeof input === 'object' ? input : {};
  const rawW = Math.round(Number(s.width) || 1024), rawH = Math.round(Number(s.height) || 1024);
  return {
    prompt: String(s.prompt || ''), negativePrompt: String(s.negativePrompt || ''),
    style: STYLES.includes(String(s.style)) ? String(s.style) : 'Wasteland',
    resPreset: RESOLUTIONS.some((r) => r.value === s.resPreset) ? String(s.resPreset) : '1024x1024',
    width: Math.max(128, Math.min(2048, rawW)), height: Math.max(128, Math.min(2048, rawH)),
    count: Math.max(1, Math.min(4, Math.round(Number(s.count) || 1))),
    seed: String(s.seed ?? ''),
    format: s.format === 'jpeg' || s.format === 'webp' ? s.format : 'png',
    engine: s.engine === 'comfyui' ? 'comfyui' : 'procedural',
    steps: Math.max(8, Math.min(50, Math.round(Number(s.steps) || 24))), cfg: Math.max(1, Math.min(15, Number(s.cfg) || 6.5)),
    showTitle: s.showTitle !== false, mode: s.mode === 'i2i' ? 'i2i' : 't2i', strength: Math.max(0.05, Math.min(0.95, Number(s.strength) || 0.45)),
    referenceId: String(s.referenceId || ''), referenceName: String(s.referenceName || ''),
  };
}

function readQueue(): QueueEntry[] {
  try {
    const raw = localStorage.getItem(IMAGE_QUEUE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((e: any) => e && e.settings && typeof e.settings.prompt === 'string').map((e: any) => ({
      id: typeof e.id === 'string' ? e.id : genId('q'),
      settings: normalizeGenSettings(e.settings),
      status: e.status === 'running' ? 'queued' : (['queued', 'done', 'error'].includes(e.status) ? e.status : 'queued') as QueueStatus,
      error: typeof e.error === 'string' ? e.error : undefined,
      assets: Array.isArray(e.assets) ? e.assets.filter((a: any) => a && typeof a.id === 'string').map((a: any) => ({ id: a.id, name: String(a.name || 'Image') })).slice(0, 8) : undefined,
      createdAt: typeof e.createdAt === 'string' ? e.createdAt : new Date().toISOString(),
      finishedAt: typeof e.finishedAt === 'string' ? e.finishedAt : undefined,
    })).slice(0, 30);
  } catch { return []; }
}

function readPromptPresets(): PromptPreset[] {
  try {
    const raw = localStorage.getItem(IMAGE_PROMPT_PRESET_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((p: any) => p && typeof p.name === 'string' && p.settings).map((p: any) => ({
      id: typeof p.id === 'string' ? p.id : genId('pp'), name: p.name.slice(0, 50), settings: normalizeGenSettings(p.settings),
      createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
    })).slice(0, 20);
  } catch { return []; }
}

function readCustomDevPresets(): CustomDevPreset[] {
  try {
    const raw = localStorage.getItem(DEV_CUSTOM_PRESET_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    return arr.filter((p: any) => p && typeof p.name === 'string' && p.adj).map((p: any) => ({
      id: typeof p.id === 'string' ? p.id : genId('cp'), name: p.name.slice(0, 40), adj: makeAdjustments(p.adj),
      createdAt: typeof p.createdAt === 'string' ? p.createdAt : new Date().toISOString(),
    })).slice(0, 20);
  } catch { return []; }
}

export default function ImageStudio() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const toast = useToast();
  const { activeProjectId } = useWorkspace();
  const projectId = params.get('project') || activeProjectId || null;

  const [workspace, setWorkspace] = useState<'generate' | 'develop'>('generate');
  const [mode, setMode] = useState<'t2i' | 'i2i'>('t2i');
  const [engine, setEngine] = useState<'procedural' | 'comfyui'>('procedural');
  const [prompt, setPrompt] = useState(() => params.get('prompt') || SAMPLE_PROMPTS[0]);
  const [negativePrompt, setNegativePrompt] = useState('blurry, low quality, watermark, distorted anatomy, extra text');
  const [style, setStyle] = useState('Wasteland');
  const [resPreset, setResPreset] = useState('1024x1024');
  const [width, setWidth] = useState(1024);
  const [height, setHeight] = useState(1024);
  const [seed, setSeed] = useState(() => String(Math.floor(Math.random() * 900000) + 100000));
  const [count, setCount] = useState(1);
  const [format, setFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [showTitle, setShowTitle] = useState(true);
  const [strength, setStrength] = useState(0.45);
  const [steps, setSteps] = useState(24);
  const [cfg, setCfg] = useState(6.5);
  const [reference, setReference] = useState<Asset | null>(null);
  const [refPickerOpen, setRefPickerOpen] = useState(false);
  const transferredAssetId = params.get('asset') || '';
  useEffect(() => {
    if (!transferredAssetId) return;
    let cancelled = false;
    api(`/api/assets/${encodeURIComponent(transferredAssetId)}`)
      .then((d) => {
        if (cancelled) return;
        const a: Asset | undefined = d.asset;
        if (!a) return;
        setReference(a);
        setMode('i2i');
        toast.success(`Loaded “${a.name}” from Image Studio Pro as the image-to-image reference.`);
      })
      .catch(() => { if (!cancelled) toast.error('The transferred asset could not be loaded.'); });
    return () => { cancelled = true; };
  }, [transferredAssetId]); // eslint-disable-line react-hooks/exhaustive-deps

  const [ai, setAi] = useState<any>(null);
  const [aiLoading, setAiLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [job, setJob] = useState<any>(null);
  const [error, setError] = useState('');
  const [results, setResults] = useState<Asset[]>([]);
  const [recent, setRecent] = useState<Asset[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  // Pro workflow: generation queue, saved prompt presets and variant compare.
  const [queue, setQueue] = useState<QueueEntry[]>(() => readQueue());
  const [queueRunning, setQueueRunning] = useState(false);
  const [editingQueueId, setEditingQueueId] = useState<string | null>(null);
  const queueRef = useRef<QueueEntry[]>([]);
  const stopQueueRef = useRef(false);
  const [promptPresets, setPromptPresets] = useState<PromptPreset[]>(() => readPromptPresets());
  const [promptPresetName, setPromptPresetName] = useState('');
  const [libraryImages, setLibraryImages] = useState<Asset[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareAId, setCompareAId] = useState('');
  const [compareBId, setCompareBId] = useState('');

  // Image tools panel
  const [toolAsset, setToolAsset] = useState<Asset | null>(null);
  const [toolPickerOpen, setToolPickerOpen] = useState(false);
  const [toolOp, setToolOp] = useState('upscale');
  const [toolFactor, setToolFactor] = useState(2);
  const [toolCorner, setToolCorner] = useState<'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'>('top-left');
  const [toolTolerance, setToolTolerance] = useState(42);
  const [toolAspect, setToolAspect] = useState('1');
  const [toolFormat, setToolFormat] = useState<'png' | 'jpeg' | 'webp'>('webp');
  const [toolQuality, setToolQuality] = useState(88);
  const [toolBusy, setToolBusy] = useState(false);

  const loadAi = useCallback(async () => {
    setAiLoading(true);
    try {
      const data = await api('/api/ai/status?force=1');
      setAi(data);
      if (!data?.comfyui?.reachable) setEngine('procedural');
    } catch (e: any) {
      setAi(null);
    } finally {
      setAiLoading(false);
    }
  }, []);

  useEffect(() => { loadAi(); }, [loadAi]);
  useEffect(() => {
    api('/api/assets?kind=image&limit=60')
      .then((d) => setRecent((d.assets || []).filter(isGenerated).slice(0, 12)))
      .catch(() => {});
  }, []);
  useEffect(() => {
    api('/api/assets?kind=image&limit=80')
      .then((d) => setLibraryImages(d.assets || []))
      .catch(() => {});
  }, []);
  useEffect(() => {
    queueRef.current = queue;
    try { localStorage.setItem(IMAGE_QUEUE_KEY, JSON.stringify(queue)); } catch { /* storage full or blocked */ }
  }, [queue]);
  useEffect(() => {
    try { localStorage.setItem(IMAGE_PROMPT_PRESET_KEY, JSON.stringify(promptPresets)); } catch { /* storage full or blocked */ }
  }, [promptPresets]);

  const comfy = ai?.comfyui;
  const comfyReady = Boolean(comfy?.reachable);
  useEffect(() => {
    if (mode === 'i2i' && !reference && recent[0]) {
      // Convenience only: pre-fill the first generated reference when present.
      const seedImg = recent.find((a) => a.tags.includes('avatar') || /avatar|key art/i.test(a.name));
      if (seedImg) setReference(seedImg);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode]);

  const selected = useMemo(() => results.find((a) => a.id === selectedId) || results[0] || null, [results, selectedId]);
  const busyAny = Boolean(busy) || toolBusy;
  const controlsBusy = busyAny || queueRunning;
  const compareOptions = useMemo(() => {
    const map = new Map<string, Asset>();
    [...results, ...recent, ...libraryImages, ...(selected ? [selected] : [])].forEach((a) => { if (a?.id) map.set(a.id, a); });
    return Array.from(map.values());
  }, [results, recent, libraryImages, selected]);
  const compareA = compareOptions.find((a) => a.id === compareAId) || compareOptions[0] || null;
  const compareB = compareOptions.find((a) => a.id === compareBId) || compareOptions[1] || compareOptions[0] || null;

  const onResPreset = (value: string) => {
    setResPreset(value);
    const preset = RESOLUTIONS.find((r) => r.value === value);
    if (preset && preset.w) { setWidth(preset.w); setHeight(preset.h); }
  };

  const upsertResults = (assets: Asset[], replace = false) => {
    if (!assets.length) return;
    setResults((prev) => {
      const base = replace ? [] : prev;
      const map = new Map<string, Asset>();
      [...assets, ...base].forEach((a) => { if (!map.has(a.id)) map.set(a.id, a); });
      return Array.from(map.values()).slice(0, 24);
    });
    setRecent((prev) => {
      const map = new Map<string, Asset>();
      [...assets, ...prev].forEach((a) => { if (!map.has(a.id)) map.set(a.id, a); });
      return Array.from(map.values()).slice(0, 12);
    });
    setSelectedId(assets[0].id);
  };

  const randomSeed = () => setSeed(String(Math.floor(Math.random() * 900000) + 100000));

  const snapshotSettings = (): GenSettings => ({
    prompt: prompt.trim(), negativePrompt: negativePrompt.trim(), style, resPreset, width: Math.round(width), height: Math.round(height),
    count: Number(count), seed, format, engine, steps: Number(steps), cfg: Number(cfg), showTitle,
    mode, strength: Number(strength), referenceId: mode === 'i2i' && reference ? reference.id : '', referenceName: mode === 'i2i' && reference ? reference.name : '',
  });

  const validateGeneration = (s: GenSettings): string => {
    if (!s.prompt.trim()) return 'Describe the image you want before generating.';
    if (s.engine === 'comfyui' && !comfyReady) return 'ComfyUI is not connected. Configure its URL in Settings or switch to the Local Procedural Engine.';
    if (s.mode === 'i2i' && !s.referenceId) return 'Choose a reference image for Image-to-Image mode.';
    if (s.width < 128 || s.height < 128 || s.width > 2048 || s.height > 2048) return 'Width and height must be between 128 and 2048 pixels.';
    return '';
  };

  const generationInput = (s: GenSettings): Record<string, any> => ({
    prompt: s.prompt.trim(), negativePrompt: s.negativePrompt.trim(), style: s.style, width: Math.round(s.width), height: Math.round(s.height),
    count: Math.max(1, Math.min(4, Number(s.count) || 1)), seed: s.seed === '' ? -1 : Number(s.seed), format: s.format, engine: s.engine,
    steps: Number(s.steps), cfg: Number(s.cfg), projectId,
    referenceAssetId: s.mode === 'i2i' && s.referenceId ? s.referenceId : undefined,
    strength: s.mode === 'i2i' ? (s.engine === 'comfyui' ? Math.max(0.1, Math.min(0.95, Number(s.strength))) : Math.max(0.05, Math.min(0.85, Number(s.strength)))) : undefined,
    showTitle: s.engine === 'procedural' ? s.showTitle : undefined,
    namePrefix: 'MODUS',
  });

  const runGenerationJob = async (s: GenSettings): Promise<Asset[]> => {
    const done = await runJob('image_generate', generationInput(s), (j) => setJob(j));
    const assets: Asset[] = done?.output?.assets || [];
    if (!assets.length) throw new Error('The job finished without returning an image.');
    return assets;
  };

  const generate = async () => {
    setError('');
    const s = snapshotSettings();
    const msg = validateGeneration(s);
    if (msg) { setError(msg); return; }
    setBusy('generate');
    setJob(null);
    const label = s.engine === 'comfyui' ? 'ComfyUI' : 'Procedural engine';
    try {
      const assets = await runGenerationJob(s);
      upsertResults(assets, true);
      toast.success(`${assets.length} image${assets.length > 1 ? 's' : ''} created with ${label}. Saved to your asset library.`);
    } catch (e: any) {
      const msg2 = e?.message || 'Image generation failed.';
      setError(msg2);
      toast.error(msg2);
    } finally {
      setBusy(null);
    }
  };

  const addToQueue = () => {
    setError('');
    const settings = snapshotSettings();
    const msg = validateGeneration(settings);
    if (msg) { setError(msg); toast.error(msg); return; }
    if (editingQueueId) {
      setQueue((q) => q.map((e) => e.id === editingQueueId ? { ...e, settings, status: 'queued', error: undefined, assets: undefined, finishedAt: undefined } : e));
      setEditingQueueId(null);
      toast.success('Queued item updated.');
      return;
    }
    if (queue.length >= 30) { toast.error('The generation queue is full (30 items). Remove items before adding more.'); return; }
    setQueue((q) => [...q, { id: genId('q'), settings, status: 'queued', createdAt: new Date().toISOString() }]);
    toast.success('Added to the generation queue. Press Run queue to render it.');
  };

  const removeQueueItem = (id: string) => {
    setQueue((q) => q.filter((e) => e.id !== id));
    if (editingQueueId === id) setEditingQueueId(null);
  };

  const clearFinishedQueue = () => {
    const next = queue.filter((e) => e.status === 'queued' || e.status === 'running');
    setQueue(next);
    if (editingQueueId && !next.some((e) => e.id === editingQueueId)) setEditingQueueId(null);
  };

  const moveQueueItem = (id: string, dir: -1 | 1) => {
    setQueue((q) => {
      const i = q.findIndex((e) => e.id === id); const j = i + dir;
      if (i < 0 || j < 0 || j >= q.length) return q;
      const next = [...q]; [next[i], next[j]] = [next[j], next[i]];
      return next;
    });
  };

  const applySettingsToForm = async (raw: GenSettings, editingId: string | null = null) => {
    const s = normalizeGenSettings(raw);
    setMode(s.mode); setEngine(s.engine); setPrompt(s.prompt); setNegativePrompt(s.negativePrompt); setStyle(s.style); setResPreset(s.resPreset);
    setWidth(s.width); setHeight(s.height); setCount(s.count); setSeed(s.seed); setFormat(s.format); setShowTitle(s.showTitle); setStrength(s.strength);
    setSteps(s.steps); setCfg(s.cfg); setEditingQueueId(editingId); setError('');
    if (s.mode === 'i2i' && s.referenceId) {
      const found = [...results, ...recent, ...libraryImages].find((a) => a.id === s.referenceId) || (reference?.id === s.referenceId ? reference : null);
      if (found) setReference(found);
      else {
        setReference(null);
        try {
          const d = await api(`/api/assets/${encodeURIComponent(s.referenceId)}`);
          if (d?.asset) setReference(d.asset);
        } catch { /* the saved reference asset is no longer available */ }
      }
    }
  };

  const loadQueueEntry = async (e: QueueEntry) => {
    await applySettingsToForm(e.settings, e.id);
    toast.info('Loaded the queue item into the controls. Change settings, then press Update queued item.');
  };

  const savePromptPreset = () => {
    if (!prompt.trim()) { toast.error('Write a prompt before saving a preset.'); return; }
    const name = (promptPresetName.trim() || prompt.trim().slice(0, 36)).slice(0, 50);
    const entry: PromptPreset = { id: genId('pp'), name, settings: snapshotSettings(), createdAt: new Date().toISOString() };
    setPromptPresets((prev) => [entry, ...prev.filter((p) => p.name.toLowerCase() !== name.toLowerCase())].slice(0, 20));
    setPromptPresetName('');
    toast.success(`Saved prompt preset “${name}”.`);
  };

  const applyPromptPreset = async (p: PromptPreset) => {
    await applySettingsToForm(p.settings, null);
    toast.success(`Loaded preset “${p.name}”.`);
  };

  const deletePromptPreset = (id: string) => {
    setPromptPresets((prev) => prev.filter((p) => p.id !== id));
    toast.info('Prompt preset deleted.');
  };

  const openCompare = () => {
    if (compareOpen) { setCompareOpen(false); return; }
    const list = compareOptions;
    if (!list.length) { toast.info('Generate or open an image first, then compare two variants.'); return; }
    const a = selected?.id && list.some((x) => x.id === selected.id) ? selected.id : list[0].id;
    const b = list.find((x) => x.id !== a)?.id || a;
    setCompareAId(a); setCompareBId(b); setCompareOpen(true);
  };

  const stopQueue = () => {
    stopQueueRef.current = true;
    toast.info('The current item will finish, then the queue stops.');
  };

  const runQueue = async () => {
    if (queueRunning || busyAny) return;
    const pending = queueRef.current.filter((e) => e.status === 'queued' || e.status === 'error');
    if (!pending.length) { toast.info('No queued items to generate. Add the current settings to the queue first.'); return; }
    stopQueueRef.current = false;
    setQueueRunning(true);
    setError('');
    setJob(null);
    let completed = 0; let failed = 0;
    try {
      for (const entry of pending) {
        if (stopQueueRef.current) break;
        const settings = normalizeGenSettings(entry.settings);
        const msg = validateGeneration(settings);
        if (msg) {
          failed++;
          setQueue((q) => q.map((x) => x.id === entry.id ? { ...x, status: 'error', error: msg, finishedAt: new Date().toISOString() } : x));
          continue;
        }
        setQueue((q) => q.map((x) => x.id === entry.id ? { ...x, status: 'running', error: undefined, assets: undefined, finishedAt: undefined } : x));
        setBusy('queue');
        try {
          const assets = await runGenerationJob(settings);
          upsertResults(assets, false);
          completed++;
          setQueue((q) => q.map((x) => x.id === entry.id ? { ...x, status: 'done', assets: assets.map((a) => ({ id: a.id, name: a.name })), finishedAt: new Date().toISOString() } : x));
          toast.success(`${assets.length} image${assets.length > 1 ? 's' : ''} created from the queue (${settings.style}).`);
        } catch (e: any) {
          failed++;
          const em = e?.message || 'Generation failed.';
          setQueue((q) => q.map((x) => x.id === entry.id ? { ...x, status: 'error', error: em, finishedAt: new Date().toISOString() } : x));
          toast.error(`Queue item failed: ${em}`);
        } finally {
          setBusy(null);
        }
      }
    } finally {
      setQueueRunning(false);
      setBusy(null);
      setJob(null);
      if (stopQueueRef.current) toast.info('Queue stopped after the current item.');
      else if (completed || failed) toast.info(`Queue finished: ${completed} done${failed ? `, ${failed} failed` : ''}.`);
    }
  };

  const runOp = async (op: string, asset: Asset, opParams: Record<string, any>, label: string) => {
    setError('');
    setBusy(op);
    setJob(null);
    try {
      const done = await runJob('image_op', { assetId: asset.id, op, params: opParams, projectId }, (j) => setJob(j));
      const out: Asset | undefined = done?.output?.asset;
      if (!out) throw new Error('The tool finished without returning an asset.');
      upsertResults([out]);
      toast.success(`${label} complete — saved as "${out.name}".`);
    } catch (e: any) {
      const msg = e?.message || `${label} failed.`;
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(null);
    }
  };

  const runToolPanel = async () => {
    if (!toolAsset) { toast.error('Choose an image to process.'); return; }
    setToolBusy(true);
    const params: Record<string, any> = {};
    if (toolOp === 'upscale') params.factor = toolFactor;
    if (toolOp === 'remove_bg_color') { params.corner = toolCorner; params.tolerance = toolTolerance; }
    if (toolOp === 'crop') params.aspect = Number(toolAspect);
    if (toolOp === 'convert') { params.format = toolFormat; params.quality = toolQuality; }
    try {
      const done = await runJob('image_op', { assetId: toolAsset.id, op: toolOp, params, projectId });
      const out: Asset | undefined = done?.output?.asset;
      if (!out) throw new Error('The tool returned no asset.');
      upsertResults([out]);
      toast.success(`Saved "${out.name}" to the library.`);
    } catch (e: any) {
      toast.error(e?.message || 'Image tool failed.');
    } finally {
      setToolBusy(false);
    }
  };

  const copyPrompt = async (text: string) => {
    try { await navigator.clipboard.writeText(text); toast.success('Prompt copied.'); }
    catch { toast.error('Clipboard is not available in this browser.'); }
  };

  const openIn = (path: string, asset: Asset) => {
    const q = new URLSearchParams({ asset: asset.id });
    if (projectId) q.set('project', projectId);
    navigate(`${path}?${q.toString()}`);
  };

  const busyLabel = busy === 'generate' ? 'Generating image…' : busy ? `Running ${busy.replace(/_/g, ' ')}…` : '';
  const progress = job?.progress || 0;

  return (
    <div className="page visual-page">
      <PageHeader
        eyebrow="CREATE / IMAGE STUDIO"
        icon={<Wand2 size={20} />}
        title="Image Studio"
        subtitle="Generate images from text or references with the local procedural engine or ComfyUI — and develop photos in a Lightroom-style workspace with tone, color, tone curve, color mixer, presets, crop, before/after and batch export. Everything runs on this computer."
        actions={
          <>
            <Badge tone={comfyReady ? 'green' : 'neutral'} dot>{comfyReady ? 'ComfyUI connected' : 'Local engine active'}</Badge>
            <button className="btn btn-sm" onClick={() => navigate('/settings')}><Settings size={14} />Engine settings</button>
          </>
        }
      />

      <div className="dv-workspace-bar">
        <Segmented
          value={workspace}
          onChange={setWorkspace}
          options={[
            { value: 'generate', label: 'Generate', icon: <Wand2 size={14} /> },
            { value: 'develop', label: 'Develop', icon: <Aperture size={14} /> },
          ]}
        />
        <div className="dv-workspace-note">
          <Badge tone="green">DEVELOP · LIGHTROOM-STYLE</Badge>
          <span className="field-hint">Non-destructive light, color, tone curve and HSL edits, presets, crop and before/after. Real pixels, saved to your library.</span>
        </div>
      </div>

      <div className="dv-workspace-wrap" style={{ display: workspace === 'develop' ? 'block' : 'none' }} aria-hidden={workspace !== 'develop'}>
        <DevelopWorkspace active={workspace === 'develop'} projectId={projectId} />
      </div>

      {workspace === 'generate' && (
      <div className="image-layout">
        {/* Left controls */}
        <aside className="studio-panel image-controls">
          <div className="studio-panel-title"><span>Create</span><span className="eyebrow">STEP 01</span></div>
          <Segmented value={mode} onChange={setMode} options={[
            { value: 't2i', label: 'Text to Image', icon: <Wand2 size={14} /> },
            { value: 'i2i', label: 'Image to Image', icon: <ImageIcon size={14} /> },
          ]} />

          <label className="field">
            <span className="label">ENGINE</span>
            <select className="select" value={engine} onChange={(e) => setEngine(e.target.value as any)}>
              <option value="procedural">Local Procedural Engine — works offline</option>
              <option value="comfyui" disabled={!comfyReady}>ComfyUI (AI) {comfyReady ? `— ${comfy.checkpoints?.length || 0} checkpoint(s)` : '— not connected'}</option>
            </select>
            <span className="field-hint">
              {engine === 'comfyui'
                ? 'Prompts and any reference image are sent to your configured ComfyUI server. Nothing leaves this computer unless that URL is remote.'
                : 'Renders original layered poster and landscape artwork from SVG code. This is procedural graphics, not a diffusion model. No prompt data leaves this computer.'}
            </span>
          </label>
          {!comfyReady && !aiLoading && (
            <div className="engine-mini-status">
              <span className="status-dot off" />
              <span>ComfyUI not connected{comfy?.url ? ` at ${comfy.url}` : ''}. <button className="btn-link" onClick={() => navigate('/settings')}>Configure</button></span>
            </div>
          )}

          <label className="field">
            <span className="label">PROMPT</span>
            <textarea className="textarea" rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Describe the scene, subject, mood, lighting and style…" />
          </label>
          <div className="prompt-samples">
            {SAMPLE_PROMPTS.map((p, i) => (
              <button key={i} className="chip prompt-chip" onClick={() => { setPrompt(p); if (i === 0) setStyle('Wasteland'); if (i === 1) setStyle('Neon Noir'); if (i === 2) setStyle('Horror'); if (i === 3) setStyle('Retro Synth'); if (i === 4) setStyle('Cosmic'); }} title={p}>
                {['Wasteland', 'Neon rain', 'Horror', 'Synthwave', 'Cosmos'][i]}
              </button>
            ))}
          </div>

          <div className="pis-preset-box">
            <div className="row between gap-8">
              <span className="label">PROMPT PRESETS</span>
              <span className="mono-small">{promptPresets.length} SAVED</span>
            </div>
            {promptPresets.length > 0 ? (
              <div className="pis-preset-list">
                {promptPresets.map((p) => (
                  <div className="pis-preset-item" key={p.id}>
                    <button type="button" className="pis-preset-apply" onClick={() => applyPromptPreset(p)} title={`${p.settings.prompt} — ${p.settings.style}, ${p.settings.width}×${p.settings.height}`}>
                      <Star size={11} /><span className="truncate">{p.name}</span><small>{p.settings.style}</small>
                    </button>
                    <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => deletePromptPreset(p.id)} title={`Delete preset ${p.name}`} aria-label={`Delete preset ${p.name}`}><X size={12} /></button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="field-hint">Save the current prompt and its settings for one-click reuse. Presets stay in this browser.</div>
            )}
            <div className="row gap-6">
              <input className="input input-sm grow" value={promptPresetName} onChange={(e) => setPromptPresetName(e.target.value)} placeholder="Preset name (optional)" maxLength={50} aria-label="Prompt preset name" />
              <button type="button" className="btn btn-sm" onClick={savePromptPreset}><Save size={13} />Save preset</button>
            </div>
          </div>

          <div className="form-grid">
            <label className="field">
              <span className="label">STYLE</span>
              <select className="select" value={style} onChange={(e) => setStyle(e.target.value)}>{STYLES.map((s) => <option key={s} value={s}>{s}</option>)}</select>
            </label>
            <label className="field">
              <span className="label">ASPECT / SIZE</span>
              <select className="select" value={resPreset} onChange={(e) => onResPreset(e.target.value)}>{RESOLUTIONS.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</select>
            </label>
          </div>
          {resPreset === 'custom' && (
            <div className="form-grid">
              <label className="field"><span className="label">WIDTH (PX)</span><input className="input" type="number" min={128} max={2048} step={64} value={width} onChange={(e) => setWidth(Number(e.target.value))} /></label>
              <label className="field"><span className="label">HEIGHT (PX)</span><input className="input" type="number" min={128} max={2048} step={64} value={height} onChange={(e) => setHeight(Number(e.target.value))} /></label>
            </div>
          )}

          <label className="field">
            <span className="label">NEGATIVE PROMPT {engine === 'procedural' && <span className="label-optional">(ComfyUI only)</span>}</span>
            <textarea className="textarea" rows={2} value={negativePrompt} onChange={(e) => setNegativePrompt(e.target.value)} placeholder="What to avoid…" disabled={engine === 'procedural'} style={{ opacity: engine === 'procedural' ? 0.62 : 1 }} />
          </label>

          <div className="field">
            <span className="label">SEED</span>
            <div className="row gap-8">
              <input className="input grow mono" value={seed} onChange={(e) => setSeed(e.target.value.replace(/[^\d-]/g, ''))} placeholder="Random" />
              <button className="btn btn-icon" onClick={randomSeed} title="Randomize seed"><Dices size={16} /></button>
            </div>
            <span className="field-hint">Same prompt, style and seed reproduce the procedural artwork. Batch runs increment the seed for each variation.</span>
          </div>

          <div className="form-grid">
            <label className="field">
              <span className="label">BATCH COUNT</span>
              <select className="select" value={count} onChange={(e) => setCount(Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n} image{n > 1 ? 's' : ''}</option>)}</select>
            </label>
            <label className="field">
              <span className="label">OUTPUT FORMAT</span>
              <select className="select" value={format} onChange={(e) => setFormat(e.target.value as any)} disabled={engine === 'comfyui'} title={engine === 'comfyui' ? 'ComfyUI outputs PNG' : undefined}>
                <option value="png">PNG</option><option value="jpeg">JPEG</option><option value="webp">WebP</option>
              </select>
            </label>
          </div>

          {engine === 'procedural' ? (
            <Toggle checked={showTitle} onChange={setShowTitle} label="Include poster typography" hint="Adds editorial title treatment to generated artwork. Turn off for clean scene plates." />
          ) : (
            <div className="form-grid">
              <RangeField label="Steps" value={steps} min={8} max={50} step={1} onChange={setSteps} />
              <RangeField label="CFG scale" value={cfg} min={1} max={15} step={0.5} onChange={setCfg} />
            </div>
          )}

          {mode === 'i2i' && (
            <div className="reference-card">
              <div className="row between gap-8">
                <span className="label">REFERENCE IMAGE</span>
                <div className="row gap-6">
                  <button className="btn btn-sm" onClick={() => setRefPickerOpen(true)}>{reference ? 'Change' : 'Choose'}</button>
                  {reference && <button className="btn btn-sm btn-ghost" onClick={() => setReference(null)}>Remove</button>}
                </div>
              </div>
              {reference ? (
                <div className="reference-preview">
                  <img src={reference.thumbUrl} alt={reference.name} />
                  <div className="grow"><div className="fs-12 fw-500 truncate">{reference.name}</div><div className="mono-small">{reference.meta?.width || '?'} × {reference.meta?.height || '?'} · {formatBytes(reference.size)}</div></div>
                </div>
              ) : (
                <div className="reference-empty">No reference selected. Choose an avatar, logo, photo or generated image.</div>
              )}
              <RangeField label={engine === 'comfyui' ? 'Denoise strength' : 'Blend strength'} value={strength} min={engine === 'comfyui' ? 0.1 : 0.05} max={engine === 'comfyui' ? 0.95 : 0.85} step={0.05} onChange={setStrength} disabled={!reference} />
              <div className="field-hint">{engine === 'comfyui' ? 'Higher values change more of the reference. Low values stay closer to the source.' : 'The procedural engine blends a color-matched copy of your reference into the generated scene as a soft-light layer.'}</div>
            </div>
          )}

          {error && <div className="inline-error"><AlertCircle size={15} /><span>{error}</span></div>}

          <div className="pis-generate-row">
            <button className="btn btn-primary btn-lg" onClick={generate} disabled={controlsBusy}>
              {busy === 'generate' ? <Spinner size={17} /> : <Sparkles size={17} />}
              {busy === 'generate' ? 'Generating…' : `Generate ${count > 1 ? `${count} images` : 'image'}`}
              {!busy && <span className="btn-count">{width}×{height}</span>}
            </button>
            <button className="btn btn-lg" onClick={addToQueue} disabled={controlsBusy} title="Add the current settings to the generation queue">
              <ListPlus size={17} /><span>{editingQueueId ? 'Update' : 'Queue'}</span>
            </button>
          </div>
          {editingQueueId && (
            <div className="row between gap-8 fs-12">
              <span className="muted">Editing a queued item. Press Update to save your changes.</span>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => setEditingQueueId(null)}>Cancel edit</button>
            </div>
          )}

          {busy === 'generate' && (
            <div className="job-progress">
              <div className="row between fs-12"><span className="muted">{job?.status === 'queued' ? 'Queued for the render worker…' : 'Rendering on this computer…'}</span><span className="mono accent">{Math.round(progress)}%</span></div>
              <ProgressBar value={progress} showLabel={false} />
            </div>
          )}
        </aside>

        {/* Center stage */}
        <section className="image-center">
          <div className="studio-panel image-stage-panel">
            <div className="studio-panel-title">
              <span>Output</span>
              <div className="row gap-6 wrap">
                <button type="button" className="btn btn-sm" onClick={openCompare} disabled={compareOptions.length < 2} title="Compare two variants side by side"><Columns2 size={13} />{compareOpen ? 'Close compare' : 'Compare'}</button>
                {selected && <Badge tone={selected.meta?.engine === 'comfyui' ? 'green' : 'amber'}>{selected.meta?.engine === 'comfyui' ? 'ComfyUI' : 'Procedural art'}</Badge>}
                {selected && <span className="mono-small">SEED {String(selected.meta?.seed ?? '—')}</span>}
              </div>
            </div>
            <div className="image-stage stage-checker">
              {selected ? (
                <img key={selected.id} src={selected.fileUrl} alt={selected.name} className="image-main-preview" />
              ) : busy === 'generate' ? (
                <div className="stage-waiting"><Spinner size={26} /><div><strong>Building your artwork</strong><span>The local render worker is drawing layers, gradients, grain and typography.</span></div></div>
              ) : (
                <div className="stage-empty">
                  <div className="empty-icon"><Wand2 size={24} /></div>
                  <strong>Your canvas is ready.</strong>
                  <p>Write a prompt, choose a style and press Generate. Or load one of the recent generations from your library below.</p>
                  <div className="stage-empty-chips">
                    {SAMPLE_PROMPTS.slice(0, 3).map((p, i) => <button key={i} className="chip" onClick={() => setPrompt(p)}>{['Try Wasteland', 'Try Neon Noir', 'Try Horror'][i]}</button>)}
                  </div>
                </div>
              )}
            </div>
            {selected && (
              <>
                <div className="image-selected-meta">
                  <div className="grow">
                    <div className="fs-13 fw-600 truncate">{selected.name}</div>
                    <div className="mono-small">
                      {selected.meta?.width || '?'}×{selected.meta?.height || '?'} · {selected.ext?.toUpperCase()} · {formatBytes(selected.size)} · {timeAgo(selected.created_at)}
                      {selected.meta?.width && selected.meta?.height ? ` · ${(selected.meta.width * selected.meta.height / 1e6).toFixed(2)} MP` : ''}
                    </div>
                  </div>
                  <div className="row gap-6 wrap">
                    <a className="btn btn-sm" href={`/api/assets/${selected.id}/download`} target="_blank" rel="noreferrer"><Download size={14} />Download</a>
                    <button className="btn btn-sm" onClick={() => openIn('/design', selected)}><PenTool size={14} />Design</button>
                    <button className="btn btn-sm" onClick={() => openIn('/photo', selected)}><SlidersHorizontal size={14} />Photo</button>
                    <button className="btn btn-sm" onClick={() => copyPrompt(selected.meta?.prompt || prompt)}><Copy size={14} />Copy prompt</button>
                  </div>
                </div>
                <div className="image-quick-tools">
                  <button className="btn btn-sm btn-soft" disabled={busyAny} onClick={() => runOp('upscale', selected, { factor: 2 }, 'Upscale 2×')}><ArrowUpRight size={14} />Upscale 2×</button>
                  <button className="btn btn-sm" disabled={busyAny} onClick={() => runOp('remove_bg_color', selected, { tolerance: 42, corner: 'top-left' }, 'Background removal')}><Eraser size={14} />Remove BG (color key)</button>
                  <button className="btn btn-sm" disabled={busyAny} onClick={() => runOp('restore', selected, {}, 'Restore detail')}><Sparkles size={14} />Restore</button>
                  {selected.ext !== 'webp' && <button className="btn btn-sm" disabled={busyAny} onClick={() => runOp('convert', selected, { format: 'webp', quality: 88 }, 'Convert to WebP')}><RefreshCw size={14} />Convert WebP</button>}
                  {selected.ext !== 'png' && <button className="btn btn-sm" disabled={busyAny} onClick={() => runOp('convert', selected, { format: 'png' }, 'Convert to PNG')}><RefreshCw size={14} />Convert PNG</button>}
                  {busy && busy !== 'generate' && <span className="row gap-6 fs-12 muted"><Spinner size={13} />{busyLabel}</span>}
                </div>
                {busy && busy !== 'generate' && <ProgressBar value={progress} showLabel />}
                {selected.meta?.prompt && (
                  <details className="prompt-details">
                    <summary>Prompt & generation settings</summary>
                    <div className="prompt-details-body">
                      <div><span className="label">PROMPT</span><p>{selected.meta.prompt}</p></div>
                      {selected.meta.negativePrompt && <div><span className="label">NEGATIVE</span><p>{selected.meta.negativePrompt}</p></div>}
                      <div className="row gap-6 wrap">
                        <Badge>{selected.meta.style || style}</Badge>
                        <Badge>{selected.meta.engine === 'comfyui' ? `ComfyUI · ${selected.meta.checkpoint || 'checkpoint'}` : 'Local Procedural Engine'}</Badge>
                        {selected.meta.seed !== undefined && <Badge>Seed {String(selected.meta.seed)}</Badge>}
                        {selected.meta.engine === 'comfyui' && <Badge>Steps {selected.meta.steps} · CFG {selected.meta.cfg}</Badge>}
                      </div>
                      {selected.meta.note && <div className="fs-11 muted">{selected.meta.note}</div>}
                    </div>
                  </details>
                )}
              </>
            )}
          </div>

          {compareOpen && (
            <div className="studio-panel pis-compare-panel">
              <div className="studio-panel-title">
                <span><Columns2 size={14} style={{ verticalAlign: -2, marginRight: 6 }} />Variant compare</span>
                <div className="row gap-6">
                  <button type="button" className="btn btn-sm" onClick={() => { setCompareAId(compareBId); setCompareBId(compareAId); }} title="Swap left and right images"><RefreshCw size={13} />Swap</button>
                  <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => setCompareOpen(false)} title="Close compare" aria-label="Close compare"><X size={13} /></button>
                </div>
              </div>
              <div className="form-grid">
                <label className="field">
                  <span className="label">LEFT (A)</span>
                  <select className="select input-sm" value={compareA?.id || ''} onChange={(e) => setCompareAId(e.target.value)} aria-label="Left image">
                    {compareOptions.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
                <label className="field">
                  <span className="label">RIGHT (B)</span>
                  <select className="select input-sm" value={compareB?.id || ''} onChange={(e) => setCompareBId(e.target.value)} aria-label="Right image">
                    {compareOptions.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </label>
              </div>
              <div className="pis-compare-grid">
                {[{ key: 'A', img: compareA }, { key: 'B', img: compareB }].map(({ key, img }) => (
                  <div className="pis-compare-card" key={key}>
                    <div className="pis-compare-media">
                      {img ? <img src={img.fileUrl || img.thumbUrl} alt={img.name} /> : <span className="fs-12 muted">Choose an image</span>}
                    </div>
                    <div className="pis-compare-info">
                      <span className="pis-compare-tag">VARIANT {key}</span>
                      <span className="pis-compare-name" title={img?.name}>{img?.name || '—'}</span>
                      <span className="pis-compare-meta">
                        {img ? `${img.meta?.width || '?'}×${img.meta?.height || '?'} · ${img.meta?.style || 'Library'} · seed ${String(img.meta?.seed ?? '—')}` : ''}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="studio-panel pis-queue-panel">
            <div className="studio-panel-title">
              <span><ListPlus size={14} style={{ verticalAlign: -2, marginRight: 6 }} />Generation queue</span>
              <div className="row gap-6 wrap">
                <span className="eyebrow">{queue.filter((e) => e.status === 'queued').length} QUEUED · {queue.length} TOTAL</span>
                {queueRunning ? (
                  <button type="button" className="btn btn-sm" onClick={stopQueue}><Square size={11} />Stop after current</button>
                ) : (
                  <button type="button" className="btn btn-sm btn-primary" onClick={runQueue} disabled={controlsBusy || !queue.some((e) => e.status === 'queued' || e.status === 'error')}><Play size={13} />Run queue</button>
                )}
                {queue.length > 0 && !queueRunning && (
                  <button type="button" className="btn btn-sm btn-ghost" onClick={clearFinishedQueue} disabled={!queue.some((e) => e.status === 'done' || e.status === 'error')} title="Remove finished and failed items"><Trash2 size={13} />Clear finished</button>
                )}
              </div>
            </div>
            {busy === 'queue' && (
              <div className="job-progress">
                <div className="row between fs-12"><span className="muted">Rendering queued item…</span><span className="mono accent">{Math.round(progress)}%</span></div>
                <ProgressBar value={progress} showLabel={false} />
              </div>
            )}
            {queue.length === 0 ? (
              <div className="field-hint">Set a prompt and settings on the left, then press <strong>Queue</strong>. Add several variations and press <strong>Run queue</strong> to render them one after another. Every result is saved to your library.</div>
            ) : (
              <div className="pis-queue-list">
                {queue.map((e, i) => (
                  <div key={e.id} className={cx('pis-queue-item', e.status)}>
                    <div className="pis-queue-main">
                      <div className="row gap-6 wrap">
                        <span className={cx('pis-status', e.status)}>{e.status === 'running' && <Spinner size={10} />}{e.status}</span>
                        {editingQueueId === e.id && <span className="pis-status queued">editing</span>}
                        <span className="pis-queue-prompt grow" title={e.settings.prompt}>{e.settings.prompt}</span>
                      </div>
                      <div className="pis-queue-meta">
                        {e.settings.style} · {e.settings.width}×{e.settings.height} · {e.settings.count} image{e.settings.count > 1 ? 's' : ''} · {e.settings.engine === 'comfyui' ? 'COMFYUI' : 'PROCEDURAL'} · seed {e.settings.seed || 'random'}{e.settings.mode === 'i2i' ? ` · ref ${e.settings.referenceName || e.settings.referenceId}` : ''}
                      </div>
                      {e.status === 'error' && <div className="pis-queue-error">{e.error || 'Generation failed.'}</div>}
                      {e.status === 'done' && e.assets?.length ? <div className="pis-queue-meta">Saved: {e.assets.map((a) => a.name).join(', ')}</div> : null}
                    </div>
                    <div className="pis-queue-actions">
                      <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => moveQueueItem(e.id, -1)} disabled={queueRunning || i === 0} title="Move up" aria-label="Move queue item up"><ArrowUp size={13} /></button>
                      <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => moveQueueItem(e.id, 1)} disabled={queueRunning || i === queue.length - 1} title="Move down" aria-label="Move queue item down"><ArrowDown size={13} /></button>
                      <button type="button" className="btn btn-sm" onClick={() => loadQueueEntry(e)} disabled={queueRunning} title="Load this item into the controls to edit it"><Copy size={12} />Edit</button>
                      <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => removeQueueItem(e.id)} disabled={queueRunning || e.status === 'running'} title="Remove from queue" aria-label={`Remove ${e.settings.prompt.slice(0, 24)} from queue`}><Trash2 size={13} /></button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {results.length > 0 && (
            <div className="studio-panel">
              <div className="studio-panel-title"><span>Session outputs</span><span className="eyebrow">{results.length} ASSET{results.length > 1 ? 'S' : ''}</span></div>
              <div className="result-grid">
                {results.map((a) => (
                  <button key={a.id} className={cx('result-tile', a.id === selected?.id && 'active-tile')} onClick={() => setSelectedId(a.id)} title={a.name}>
                    <img src={a.thumbUrl} alt={a.name} />
                    <div className="result-tile-info">
                      <span className="truncate" style={{ display: 'block' }}>{a.name}</span>
                      <span className="mono-small">{a.meta?.engine === 'comfyui' ? 'COMFYUI' : 'PROCEDURAL'} · {String(a.meta?.seed ?? '')}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="studio-panel">
            <div className="studio-panel-title"><span>Recent generations</span><span className="eyebrow">LIBRARY</span></div>
            {recent.length === 0 ? (
              <div className="fs-12 muted" style={{ padding: '8px 2px' }}>Generated images and tool edits will appear here. Everything you create is saved to the Asset Library automatically.</div>
            ) : (
              <div className="result-grid">
                {recent.map((a) => (
                  <button key={a.id} className={cx('result-tile', a.id === selected?.id && 'active-tile')} onClick={() => { upsertResults([a]); }} title={a.name}>
                    <img src={a.thumbUrl} alt={a.name} />
                    <div className="result-tile-info">
                      <span className="truncate" style={{ display: 'block' }}>{a.name}</span>
                      <span className="mono-small">{timeAgo(a.created_at)} · {a.ext?.toUpperCase()}</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right tools */}
        <aside className="image-right">
          <div className="studio-panel">
            <div className="studio-panel-title"><span><SlidersHorizontal size={14} style={{ verticalAlign: -2, marginRight: 6 }} />Image tools</span><span className="eyebrow">LOCAL</span></div>
            <div className="tool-source">
              {toolAsset ? (
                <div className="reference-preview">
                  <img src={toolAsset.thumbUrl} alt={toolAsset.name} />
                  <div className="grow"><div className="fs-12 fw-500 truncate">{toolAsset.name}</div><div className="mono-small">{toolAsset.meta?.width || '?'} × {toolAsset.meta?.height || '?'} · {toolAsset.ext?.toUpperCase()}</div></div>
                </div>
              ) : (
                <div className="reference-empty">Pick any image from the library to upscale, restore, clean up or convert.</div>
              )}
              <div className="row gap-6">
                <button className="btn btn-sm grow" onClick={() => setToolPickerOpen(true)}><ImageIcon size={14} />{toolAsset ? 'Change image' : 'Choose image'}</button>
                {toolAsset && <button className="btn btn-sm btn-soft" onClick={() => { upsertResults([toolAsset]); toast.info('Loaded into the output stage.'); }}>View</button>}
              </div>
            </div>

            <label className="field">
              <span className="label">TOOL</span>
              <select className="select" value={toolOp} onChange={(e) => setToolOp(e.target.value)}>{TOOL_OPS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
            </label>

            {toolOp === 'upscale' && <RangeField label="Scale factor" value={toolFactor} min={1.5} max={4} step={0.5} suffix="×" onChange={setToolFactor} />}
            {toolOp === 'upscale' && <div className="field-hint">Lanczos3 resize with detail sharpening. Output is saved as PNG. A 4K source capped at 4× can still take a few seconds.</div>}
            {toolOp === 'restore' && <div className="field-hint">Applies sharpening, contrast normalization and a light median pass. Saves as the source format.</div>}
            {toolOp === 'remove_bg_color' && (
              <>
                <label className="field"><span className="label">SAMPLE CORNER</span>
                  <select className="select input-sm" value={toolCorner} onChange={(e) => setToolCorner(e.target.value as any)}>
                    <option value="top-left">Top left</option><option value="top-right">Top right</option><option value="bottom-left">Bottom left</option><option value="bottom-right">Bottom right</option>
                  </select>
                </label>
                <RangeField label="Color tolerance" value={toolTolerance} min={4} max={160} step={1} onChange={setToolTolerance} />
                <div className="field-hint">Color-key transparency, not AI segmentation. Works best on flat or solid backgrounds. Output is PNG with alpha.</div>
              </>
            )}
            {toolOp === 'crop' && (
              <label className="field"><span className="label">TARGET ASPECT RATIO</span>
                <select className="select" value={toolAspect} onChange={(e) => setToolAspect(e.target.value)}>
                  <option value="1">1:1 — Square</option><option value="1.7778">16:9 — Landscape</option><option value="0.5625">9:16 — Vertical</option><option value="0.8">4:5 — Portrait</option><option value="1.91">1.91:1 — Wide</option>
                </select>
              </label>
            )}
            {toolOp === 'convert' && (
              <>
                <div className="form-grid">
                  <label className="field"><span className="label">FORMAT</span>
                    <select className="select" value={toolFormat} onChange={(e) => setToolFormat(e.target.value as any)}><option value="webp">WebP</option><option value="png">PNG</option><option value="jpeg">JPEG</option></select>
                  </label>
                  <label className="field"><span className="label">QUALITY</span><input className="input" type="number" min={40} max={100} value={toolQuality} onChange={(e) => setToolQuality(Math.max(40, Math.min(100, Number(e.target.value))))} /></label>
                </div>
              </>
            )}
            <button className="btn btn-soft btn-block" onClick={runToolPanel} disabled={!toolAsset || toolBusy || Boolean(busy)}>{toolBusy ? <Spinner size={14} /> : <Play size={14} />}{toolBusy ? 'Processing…' : 'Run image tool'}</button>
          </div>

          <div className="studio-panel">
            <div className="studio-panel-title"><span><Cpu size={14} style={{ verticalAlign: -2, marginRight: 6 }} />Engine status</span></div>
            <div className="engine-status-card">
              <div className="row between"><span className="fs-12">Local Procedural Engine</span><Badge tone="green" dot>Ready</Badge></div>
              <div className="fs-11 muted">Built in. No GPU required. Real SVG artwork rendered with Sharp.</div>
            </div>
            <div className="engine-status-card">
              <div className="row between"><span className="fs-12">ComfyUI (SDXL / FLUX)</span><Badge tone={comfyReady ? 'green' : 'amber'} dot>{comfyReady ? 'Reachable' : 'Not connected'}</Badge></div>
              {comfyReady ? (
                <div className="fs-11 muted">{comfy.checkpoints?.length || 0} checkpoint(s) detected{comfy.checkpoints?.[0] ? `: ${comfy.checkpoints.slice(0, 3).join(', ')}` : ''}. Supports txt2img and img2img through the ComfyUI API.</div>
              ) : (
                <div className="fs-11 muted">{comfy?.url ? `No response from ${comfy.url}. ` : 'Set your ComfyUI URL in Settings. '}Text-to-image and image-to-image will unlock automatically when ComfyUI is running with a checkpoint.</div>
              )}
              <button className="btn btn-sm btn-block" onClick={() => navigate('/settings')}><Settings size={13} />{comfyReady ? 'Manage engine' : 'Connect ComfyUI'}</button>
            </div>
            {ai?.gpu && (
              <div className="kv"><span>GPU</span><span>{ai.gpu.name}</span></div>
            )}
            {ai?.gpu && <div className="kv"><span>VRAM</span><span className="mono">{ai.gpu.memoryUsedMb} / {ai.gpu.memoryTotalMb} MB</span></div>}
            {(ai?.llm || ai?.whisper) && (
              <div className="fs-11 muted">Optional local AI services are managed in Settings. MODUS only sends prompts or files to endpoints you configure yourself.</div>
            )}
          </div>

          <InfoNote tone="neutral" icon={<Info size={15} />}>
            <strong>What works right now:</strong> procedural generation, image-to-image blending, batch variations, seeds, upscaling, restore, color-key background removal, cropping and conversion — all on this computer. The <strong>Develop</strong> workspace adds Lightroom-style tone, color, curve, HSL, presets, crop and batch export. Diffusion quality needs ComfyUI.
          </InfoNote>
        </aside>
      </div>
      )}

      <AssetPicker open={refPickerOpen} onClose={() => setRefPickerOpen(false)} onPick={(a) => { if (a[0]) setReference(a[0]); }} kinds={['image']} title="Choose an image-to-image reference" projectId={null} />
      <AssetPicker open={toolPickerOpen} onClose={() => setToolPickerOpen(false)} onPick={(a) => { if (a[0]) setToolAsset(a[0]); }} kinds={['image']} title="Choose an image for tools" projectId={null} />
    </div>
  );
}

// =====================================================================================
// Develop workspace — Lightroom-style photo editing (real client-side pixel pipeline)
// =====================================================================================

const DEV_PREVIEW_MAX = 720;
const DEV_STORAGE_PREFIX = 'modus.develop.';

type DevPanel = 'light' | 'color' | 'effects' | 'mix' | 'curve' | 'crop';

const DEV_PANEL_TABS: { id: DevPanel; label: string }[] = [
  { id: 'light', label: 'Light' },
  { id: 'color', label: 'Color' },
  { id: 'effects', label: 'Effects' },
  { id: 'mix', label: 'Color Mix' },
  { id: 'curve', label: 'Curve' },
  { id: 'crop', label: 'Crop' },
];

const PRESET_SWATCH: Record<string, string> = {
  original: 'linear-gradient(135deg,#3a4a3e,#1b241d)',
  auto: 'linear-gradient(135deg,#587a4a,#2a3a22)',
  cinematic: 'linear-gradient(135deg,#2d4a52,#1f2a33)',
  'warm-film': 'linear-gradient(135deg,#b1773e,#4a3320)',
  'cool-chrome': 'linear-gradient(135deg,#4e7f96,#1f3542)',
  'golden-hour': 'linear-gradient(135deg,#e0a04a,#7a4a1d)',
  'teal-orange': 'linear-gradient(135deg,#2c8f8a,#d98a3d)',
  'faded-matte': 'linear-gradient(135deg,#8f9488,#4a4f47)',
  bw: 'linear-gradient(135deg,#d6d6d6,#555555)',
  noir: 'linear-gradient(135deg,#9a9a9a,#151515)',
  vivid: 'linear-gradient(135deg,#ff5a7a,#2f8cff)',
  vintage: 'linear-gradient(135deg,#c9a46a,#5d4a3a)',
};

function fmtSigned(v: number, step: number): string {
  if (Math.abs(v) < 1e-9) return '0';
  const abs = Math.abs(v);
  const text = step >= 1 ? String(Math.round(abs)) : step < 0.1 ? abs.toFixed(2) : abs.toFixed(1);
  return (v > 0 ? '+' : '−') + text;
}

function DevSlider({ label, value, min, max, step = 1, suffix = '', neutral = 0, onChange }: {
  label: string; value: number; min: number; max: number; step?: number; suffix?: string; neutral?: number; onChange: (v: number) => void;
}) {
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  return (
    <div className="dv-slider">
      <div className="dv-slider-head">
        <span className="dv-slider-label">{label}</span>
        <span className="dv-slider-val mono">{fmtSigned(value, step)}{suffix}</span>
      </div>
      <input
        type="range"
        className="dv-range"
        min={min}
        max={max}
        step={step}
        value={value}
        aria-label={label}
        title="Double-click to reset"
        onChange={(e) => onChange(Number(e.target.value))}
        onDoubleClick={() => onChange(neutral)}
        style={{ background: `linear-gradient(90deg, rgba(255, 35, 51,0.5) 0%, rgba(255, 35, 51,0.5) ${pct}%, #1a231c ${pct}%, #1a231c 100%)` }}
      />
    </div>
  );
}

function HistogramView({ hist }: { hist: ImageHistogram | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const W = c.width, H = c.height;
    ctx.clearRect(0, 0, W, H);
    if (!hist) return;
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 2;
    for (const f of [0.25, 0.5, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(W * f, 0);
      ctx.lineTo(W * f, H);
      ctx.stroke();
    }
    const nonzero: number[] = [];
    for (let i = 1; i < 255; i++) if (hist.luma[i] > 0) nonzero.push(hist.luma[i]);
    nonzero.sort((a, b) => a - b);
    const peak = Math.max(1, nonzero[Math.floor(nonzero.length * 0.96)] || 1);
    const scale = (v: number) => Math.min(H - 6, Math.pow(Math.min(1, v / peak), 0.62) * (H - 10));
    const draw = (bins: Uint32Array, fill: string, stroke: string) => {
      ctx.beginPath();
      ctx.moveTo(0, H);
      for (let i = 0; i < 256; i++) ctx.lineTo((i / 255) * W, H - scale(bins[i]));
      ctx.lineTo(W, H);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    };
    ctx.globalCompositeOperation = 'lighter';
    draw(hist.r, 'rgba(255,84,84,0.30)', 'rgba(255,110,110,0.85)');
    draw(hist.g, 'rgba(84,255,120,0.26)', 'rgba(110,255,140,0.8)');
    draw(hist.b, 'rgba(84,150,255,0.34)', 'rgba(110,170,255,0.9)');
    ctx.globalCompositeOperation = 'source-over';
  }, [hist]);
  return <canvas ref={ref} className="dv-hist-canvas" width={560} height={160} aria-label="Histogram of the current preview" />;
}

function CurveEditor({ points, onChange }: { points: CurvePoint[]; onChange: (p: CurvePoint[]) => void }) {
  const W = 252, H = 196, PAD = 10;
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<number | null>(null);
  const pts = useMemo(() => normalizeCurve(points), [points]);
  const lut = useMemo(() => buildCurveLut(pts, 128), [pts]);
  const px = (x: number) => PAD + x * (W - PAD * 2);
  const py = (y: number) => PAD + (1 - y) * (H - PAD * 2);
  const path = useMemo(() => {
    let d = '';
    for (let i = 0; i < lut.length; i++) d += `${i ? 'L' : 'M'}${px(i / (lut.length - 1)).toFixed(2)} ${py(lut[i]).toFixed(2)}`;
    return d;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lut]);
  const readPos = (e: { clientX: number; clientY: number }) => {
    const svg = svgRef.current;
    if (!svg) return { x: 0.5, y: 0.5 };
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / Math.max(1, r.width)) * W;
    const y = ((e.clientY - r.top) / Math.max(1, r.height)) * H;
    return {
      x: Math.min(1, Math.max(0, (x - PAD) / (W - PAD * 2))),
      y: Math.min(1, Math.max(0, 1 - (y - PAD) / (H - PAD * 2))),
    };
  };
  const commit = (next: CurvePoint[]) => onChange(next.map((p) => ({ x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) })));
  const onBgPointerDown = (e: RPointerEvent<SVGSVGElement>) => {
    if (pts.length >= 7) return;
    const pos = readPos(e);
    const x = Math.min(0.95, Math.max(0.05, pos.x));
    const next = [...pts.map((p) => ({ ...p })), { x, y: pos.y }].sort((a, b) => a.x - b.x);
    dragRef.current = next.findIndex((p) => p.x === x && p.y === pos.y);
    e.currentTarget.setPointerCapture?.(e.pointerId);
    commit(next);
  };
  const onPointerMove = (e: RPointerEvent<SVGSVGElement>) => {
    const idx = dragRef.current;
    if (idx === null) return;
    const pos = readPos(e);
    const next = pts.map((p) => ({ ...p }));
    const first = idx === 0, last = idx === pts.length - 1;
    const minX = first ? 0 : (pts[idx - 1]?.x ?? 0) + 0.025;
    const maxX = last ? 1 : (pts[idx + 1]?.x ?? 1) - 0.025;
    next[idx] = { x: first ? 0 : last ? 1 : Math.min(maxX, Math.max(minX, pos.x)), y: pos.y };
    commit(next);
  };
  const endDrag = () => { dragRef.current = null; };
  return (
    <div className="dv-curve-wrap">
      <svg
        ref={svgRef}
        className="dv-curve"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Master tone curve. Click to add a point, drag to shape it, double-click an inner point to remove it."
        onPointerDown={onBgPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
      >
        <rect x={PAD} y={PAD} width={W - PAD * 2} height={H - PAD * 2} className="dv-curve-bg" rx={4} />
        {[0.25, 0.5, 0.75].map((f) => (
          <g key={f} className="dv-curve-grid">
            <line x1={px(f)} y1={PAD} x2={px(f)} y2={H - PAD} />
            <line x1={PAD} y1={py(f)} x2={W - PAD} y2={py(f)} />
          </g>
        ))}
        <line x1={px(0)} y1={py(0)} x2={px(1)} y2={py(1)} className="dv-curve-diag" />
        <path d={path} className="dv-curve-line" />
        {pts.map((p, i) => (
          <g key={`${i}-${pts.length}`}>
            <circle
              cx={px(p.x)}
              cy={py(p.y)}
              r={13}
              fill="transparent"
              style={{ cursor: 'move' }}
              onPointerDown={(e) => {
                e.stopPropagation();
                dragRef.current = i;
                e.currentTarget.setPointerCapture?.(e.pointerId);
              }}
              onDoubleClick={(e) => {
                e.stopPropagation();
                if (i > 0 && i < pts.length - 1) commit(pts.filter((_, k) => k !== i));
              }}
            />
            <circle cx={px(p.x)} cy={py(p.y)} r={5} className="dv-curve-dot" pointerEvents="none" />
          </g>
        ))}
      </svg>
      <div className="field-hint">Click the graph to add a point (up to 7). Drag to shape the curve. Double-click an inner point to remove it.</div>
    </div>
  );
}

function DevelopWorkspace({ active, projectId }: { active: boolean; projectId: string | null }) {
  const toast = useToast();
  const [library, setLibrary] = useState<Asset[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [source, setSource] = useState<Asset | null>(null);
  const [adj, setAdj] = useState<DevelopAdj>(() => defaultAdjustments());
  const [presetId, setPresetId] = useState('original');
  const [copied, setCopied] = useState<DevelopAdj | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [panel, setPanel] = useState<DevPanel>('light');
  const [mixBand, setMixBand] = useState<HslBand>('red');
  const [compare, setCompare] = useState(false);
  const [holdBefore, setHoldBefore] = useState(false);
  const [sourceReady, setSourceReady] = useState(false);
  const [sourceError, setSourceError] = useState('');
  const [baseVersion, setBaseVersion] = useState(0);
  const [histogram, setHistogram] = useState<ImageHistogram | null>(null);
  const [presetThumbs, setPresetThumbs] = useState<Record<string, string>>({});
  const [previewDims, setPreviewDims] = useState<{ w: number; h: number } | null>(null);
  const [outDims, setOutDims] = useState<{ width: number; height: number } | null>(null);
  const [exportFormat, setExportFormat] = useState<'png' | 'jpeg' | 'webp'>('jpeg');
  const [exportQuality, setExportQuality] = useState(92);
  const [exporting, setExporting] = useState(false);
  const [exportMsg, setExportMsg] = useState('');
  const [exportPct, setExportPct] = useState(0);
  const [exportError, setExportError] = useState('');
  const [batchSel, setBatchSel] = useState<Set<string>>(new Set());
  const [uploading, setUploading] = useState(false);
  const [customPresets, setCustomPresets] = useState<CustomDevPreset[]>(() => readCustomDevPresets());
  const [customPresetName, setCustomPresetName] = useState('');

  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const basePreviewRef = useRef<ImageData | null>(null);
  const baseSmallRef = useRef<ImageData | null>(null);
  const baseHistRef = useRef<ImageHistogram | null>(null);
  const fullImgRef = useRef<HTMLImageElement | null>(null);
  const loadedForRef = useRef<string | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const rafRef = useRef<number | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const autoPickedRef = useRef(false);

  const refreshLibrary = useCallback(async () => {
    try {
      const d = await api('/api/assets?kind=image&limit=100');
      const imgs: Asset[] = (d.assets || []).filter((a: Asset) => a.kind === 'image');
      imgs.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      setLibrary(imgs);
    } catch {
      // Keep the current list if the library request fails.
    } finally {
      setLibraryLoading(false);
    }
  }, []);

  useEffect(() => { refreshLibrary(); }, [refreshLibrary]);
  useEffect(() => {
    try { localStorage.setItem(DEV_CUSTOM_PRESET_KEY, JSON.stringify(customPresets)); } catch { /* storage full or blocked */ }
  }, [customPresets]);

  // Pick the newest library image the first time the Develop workspace opens.
  useEffect(() => {
    if (!active || source || autoPickedRef.current || library.length === 0) return;
    autoPickedRef.current = true;
    setSource(library[0]);
  }, [active, library, source]);

  // Load the selected source image and restore saved develop settings.
  useEffect(() => {
    if (!source) {
      fullImgRef.current = null;
      basePreviewRef.current = null;
      loadedForRef.current = null;
      setSourceReady(false);
      setSourceError('');
      setPreviewDims(null);
      setOutDims(null);
      setPresetThumbs({});
      setHistogram(null);
      return;
    }
    let cancelled = false;
    const srcId = source.id;
    setSourceReady(false);
    setSourceError('');
    setPresetThumbs({});
    setHistogram(null);
    basePreviewRef.current = null;
    loadedForRef.current = null;
    setPreviewDims(null);
    setOutDims(null);
    (async () => {
      try {
        const img = await loadImageElement(source.fileUrl);
        if (cancelled) return;
        fullImgRef.current = img;
        let saved: { adj: DevelopAdj; presetId: string } | null = null;
        try {
          const raw = localStorage.getItem(DEV_STORAGE_PREFIX + srcId);
          if (raw) {
            const p = JSON.parse(raw);
            if (p && p.adj) saved = { adj: makeAdjustments(p.adj), presetId: typeof p.presetId === 'string' ? p.presetId : 'custom' };
          }
        } catch { /* corrupt or blocked storage: start from the original */ }
        loadedForRef.current = srcId;
        setAdj(saved ? saved.adj : defaultAdjustments());
        setPresetId(saved ? saved.presetId : 'original');
        setCompare(false);
        setHoldBefore(false);
        setSourceReady(true);
        setBaseVersion((v) => v + 1);
      } catch (e: any) {
        if (!cancelled) setSourceError(e?.message || 'Could not load this image.');
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source?.id]);

  // Build the unchanged preview base whenever the source or the geometry changes.
  useEffect(() => {
    if (!sourceReady) return;
    const img = fullImgRef.current;
    if (!img) return;
    try {
      const geometry = { aspect: adj.aspect, rotation: adj.rotation, flipH: adj.flipH };
      const prev = buildGeometryCanvas(img, img.naturalWidth, img.naturalHeight, geometry, DEV_PREVIEW_MAX);
      const pctx = prev.getContext('2d', { willReadFrequently: true });
      if (!pctx) throw new Error('Canvas 2D is not available in this browser.');
      const base = pctx.getImageData(0, 0, prev.width, prev.height);
      basePreviewRef.current = base;
      setPreviewDims({ w: prev.width, h: prev.height });
      setOutDims(outputSizeFor(img.naturalWidth, img.naturalHeight, geometry));
      baseHistRef.current = computeHistogram(base.data, 2);

      // Tiny geometry-correct base powers the live preset thumbnails and Auto Tone stats.
      const tiny = buildGeometryCanvas(img, img.naturalWidth, img.naturalHeight, geometry, 132);
      const tctx = tiny.getContext('2d', { willReadFrequently: true });
      if (tctx) {
        const tdata = tctx.getImageData(0, 0, tiny.width, tiny.height);
        baseSmallRef.current = tdata;
        const stats = computeStats(tdata.data, 2);
        const thumbs: Record<string, string> = {};
        for (const p of DEVELOP_PRESETS) {
          const a = presetAdjustments(p.id, stats);
          const r = applyDevelopPixels({ data: new Uint8ClampedArray(tdata.data), width: tdata.width, height: tdata.height }, a);
          const tmp = document.createElement('canvas');
          tmp.width = r.width;
          tmp.height = r.height;
          tmp.getContext('2d')?.putImageData(new ImageData(r.data, r.width, r.height), 0, 0);
          thumbs[p.id] = tmp.toDataURL('image/jpeg', 0.72);
        }
        setPresetThumbs(thumbs);
      }
      setBaseVersion((v) => v + 1);
    } catch (e: any) {
      setSourceError(e?.message || 'Could not prepare the preview.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceReady, adj.aspect, adj.rotation, adj.flipH, source?.id]);

  // Render the adjusted preview (or the untouched "before" view) on the next frame.
  const showBefore = compare || holdBefore;
  useEffect(() => {
    if (!sourceReady) return;
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      const base = basePreviewRef.current;
      const canvas = previewCanvasRef.current;
      if (!base || !canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      if (canvas.width !== base.width) canvas.width = base.width;
      if (canvas.height !== base.height) canvas.height = base.height;
      if (showBefore) {
        ctx.putImageData(base, 0, 0);
        const bh = baseHistRef.current;
        if (bh) setHistogram((prev) => (prev === bh ? prev : bh));
      } else {
        const r = applyDevelopPixels({ data: base.data, width: base.width, height: base.height }, adj);
        ctx.putImageData(new ImageData(r.data, r.width, r.height), 0, 0);
        setHistogram(computeHistogram(r.data, 2));
      }
    });
    return () => {
      if (rafRef.current !== null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    };
  }, [adj, showBefore, baseVersion, sourceReady]);

  // Save develop settings per asset in this browser.
  useEffect(() => {
    if (!source || loadedForRef.current !== source.id) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      try {
        localStorage.setItem(DEV_STORAGE_PREFIX + source.id, JSON.stringify({ adj: cloneAdjustments(adj), presetId, savedAt: new Date().toISOString() }));
      } catch { /* storage full or blocked: edits still work for this session */ }
    }, 300);
    return () => { if (saveTimerRef.current) clearTimeout(saveTimerRef.current); };
  }, [adj, presetId, source]);

  const updateTone = (patch: AdjustmentPatch) => {
    setAdj((prev) => patchAdjustments(prev, patch));
    setPresetId('custom');
  };
  const updateGeom = (patch: AdjustmentPatch) => {
    setAdj((prev) => patchAdjustments(prev, patch));
  };

  const applyPreset = (id: string) => {
    const stats = baseSmallRef.current ? computeStats(baseSmallRef.current.data, 2) : null;
    const next = presetAdjustments(id, stats);
    setAdj((prev) => ({ ...next, aspect: prev.aspect, rotation: prev.rotation, flipH: prev.flipH }));
    setPresetId(id);
  };

  const resetAll = () => {
    setAdj(defaultAdjustments());
    setPresetId('original');
    toast.info('All adjustments reset to the original image.');
  };

  const saveCustomPreset = () => {
    if (!source) { toast.error('Choose an image before saving a look.'); return; }
    const name = customPresetName.trim().slice(0, 40);
    if (!name) { toast.error('Type a name for the custom look first.'); return; }
    const entry: CustomDevPreset = { id: genId('cp'), name, adj: cloneAdjustments(adj), createdAt: new Date().toISOString() };
    setCustomPresets((prev) => [entry, ...prev.filter((p) => p.name.toLowerCase() !== name.toLowerCase())].slice(0, 20));
    setCustomPresetName('');
    toast.success(`Saved “${name}” to My presets.`);
  };

  const applyCustomPreset = (p: CustomDevPreset) => {
    const next = makeAdjustments(cloneAdjustments(p.adj));
    setAdj((prev) => ({ ...next, aspect: prev.aspect, rotation: prev.rotation, flipH: prev.flipH }));
    setPresetId(`my-${p.id}`);
  };

  const deleteCustomPreset = (p: CustomDevPreset) => {
    setCustomPresets((prev) => prev.filter((x) => x.id !== p.id));
    if (presetId === `my-${p.id}`) setPresetId('custom');
    toast.info(`Deleted preset “${p.name}”.`);
  };

  const copySettings = () => {
    setCopied(cloneAdjustments(adj));
    toast.success('Develop settings copied. Select another image and press Paste.');
  };

  const pasteSettings = () => {
    if (!copied) return;
    const tone = cloneAdjustments(copied);
    setAdj((prev) => ({ ...tone, aspect: prev.aspect, rotation: prev.rotation, flipH: prev.flipH }));
    setPresetId('custom');
    toast.success('Settings pasted onto this image.');
  };

  const toggleBatch = (id: string) => {
    setBatchSel((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const customPreset = presetId.startsWith('my-') ? (customPresets.find((p) => `my-${p.id}` === presetId) || null) : null;
  const presetLabel = customPreset ? customPreset.name : presetId === 'custom' || presetId.startsWith('my-') ? 'Custom' : (DEVELOP_PRESETS.find((p) => p.id === presetId)?.label || presetId);

  const renderFinal = async (asset: Asset, a: DevelopAdj, format: 'png' | 'jpeg' | 'webp', quality: number) => {
    const img = await loadImageElement(asset.fileUrl);
    const geomCanvas = buildGeometryCanvas(img, img.naturalWidth, img.naturalHeight, a);
    const gctx = geomCanvas.getContext('2d', { willReadFrequently: true });
    if (!gctx) throw new Error('Canvas 2D is not available in this browser.');
    const raw = gctx.getImageData(0, 0, geomCanvas.width, geomCanvas.height);
    const processed = applyDevelopPixels({ data: raw.data, width: raw.width, height: raw.height }, a);
    const out = document.createElement('canvas');
    out.width = processed.width;
    out.height = processed.height;
    const octx = out.getContext('2d');
    if (!octx) throw new Error('Canvas 2D is not available in this browser.');
    octx.putImageData(new ImageData(processed.data, processed.width, processed.height), 0, 0);
    const blob = await canvasToBlob(out, format, quality / 100);
    return { blob, width: processed.width, height: processed.height };
  };

  const exportMeta = (a: DevelopAdj, width: number, height: number, extra: Record<string, any> = {}) => ({
    operation: 'develop', preset: presetId, presetLabel, adjustments: cloneAdjustments(a), width, height,
    format: exportFormat, quality: exportFormat === 'png' ? null : exportQuality, engine: 'MODUS Develop (browser pixel pipeline)', ...extra,
  });

  const saveToLibrary = async () => {
    if (!source || exporting) return;
    setExporting(true);
    setExportError('');
    setExportPct(0);
    setExportMsg(`Rendering ${outDims ? `${outDims.width}×${outDims.height}` : 'full resolution'}…`);
    try {
      const { blob, width, height } = await renderFinal(source, adj, exportFormat, exportQuality);
      const ext = exportFormat === 'jpeg' ? 'jpg' : exportFormat;
      const name = `${source.name.replace(/\.[^.]+$/, '')} — Developed.${ext}`;
      setExportMsg(`Uploading ${width}×${height} (${formatBytes(blob.size)})…`);
      const file = new File([blob], name, { type: blob.type || `image/${exportFormat}` });
      const { asset } = await uploadAsset(file, {
        name, kind: 'image', projectId: projectId || null,
        tags: ['developed', 'image-develop', presetId].filter(Boolean),
        source: 'image-develop',
        meta: exportMeta(adj, width, height, { derivedFrom: source.id }),
        onProgress: (p) => setExportPct(p),
      });
      toast.success(`Saved “${asset.name}” to the library.`);
      setExportPct(100);
      await refreshLibrary();
    } catch (e: any) {
      const msg = e?.message || 'Export failed.';
      setExportError(msg);
      toast.error(msg);
    } finally {
      setExporting(false);
      setExportMsg('');
      setExportPct(0);
    }
  };

  const downloadExport = async () => {
    if (!source || exporting) return;
    setExporting(true);
    setExportError('');
    setExportPct(0);
    setExportMsg(`Rendering ${outDims ? `${outDims.width}×${outDims.height}` : 'full resolution'}…`);
    try {
      const { blob } = await renderFinal(source, adj, exportFormat, exportQuality);
      const ext = exportFormat === 'jpeg' ? 'jpg' : exportFormat;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${source.name.replace(/\.[^.]+$/, '')} — Developed.${ext}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
      toast.success('Download started.');
    } catch (e: any) {
      const msg = e?.message || 'Download failed.';
      setExportError(msg);
      toast.error(msg);
    } finally {
      setExporting(false);
      setExportMsg('');
      setExportPct(0);
    }
  };

  const exportBatch = async () => {
    if (exporting) return;
    const targets = library.filter((a) => batchSel.has(a.id));
    if (!targets.length) { toast.error('Tick images in the filmstrip to batch export.'); return; }
    setExporting(true);
    setExportError('');
    setExportPct(0);
    let done = 0;
    const errors: string[] = [];
    try {
      for (let i = 0; i < targets.length; i++) {
        const a = targets[i];
        setExportMsg(`Batch ${i + 1}/${targets.length}: ${a.name}`);
        try {
          const { blob, width, height } = await renderFinal(a, adj, exportFormat, exportQuality);
          const ext = exportFormat === 'jpeg' ? 'jpg' : exportFormat;
          const name = `${a.name.replace(/\.[^.]+$/, '')} — Developed.${ext}`;
          const file = new File([blob], name, { type: blob.type || `image/${exportFormat}` });
          await uploadAsset(file, {
            name, kind: 'image', projectId: projectId || null,
            tags: ['developed', 'image-develop', 'batch', presetId].filter(Boolean),
            source: 'image-develop',
            meta: exportMeta(adj, width, height, { derivedFrom: a.id, batch: true }),
            onProgress: (p) => setExportPct(Math.round(((i + p / 100) / targets.length) * 100)),
          });
          done++;
        } catch (e: any) {
          errors.push(`${a.name}: ${e?.message || 'failed'}`);
        }
      }
      await refreshLibrary();
      if (done) toast.success(`Exported ${done} developed image${done === 1 ? '' : 's'} to the library.`);
      if (errors.length) {
        setExportError(errors.join(' · '));
        toast.error(`${errors.length} batch export${errors.length === 1 ? '' : 's'} failed.`);
      } else {
        setBatchSel(new Set());
      }
    } finally {
      setExporting(false);
      setExportMsg('');
      setExportPct(0);
    }
  };

  const onUploadFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    if (f.type && !f.type.startsWith('image/')) { toast.error('Choose an image file (PNG, JPEG or WebP).'); return; }
    setUploading(true);
    try {
      const { asset } = await uploadAsset(f, { name: f.name, kind: 'image', projectId: projectId || null, tags: ['develop-source'], source: 'upload' });
      toast.success(`Uploaded “${asset.name}”.`);
      await refreshLibrary();
      if (asset?.id) { autoPickedRef.current = true; setSource(asset); }
    } catch (err: any) {
      toast.error(err?.message || 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const bandAdj = adj.hsl[mixBand];
  const batchCount = batchSel.size;

  return (
    <div className="dv-root">
      <div className="studio-panel dv-sourcebar">
        <div className="dv-source-info">
          {source ? (
            <>
              <img className="dv-source-thumb" src={source.thumbUrl} alt={source.name} />
              <div className="grow">
                <div className="fs-13 fw-600 truncate">{source.name}</div>
                <div className="mono-small">
                  {outDims ? `${outDims.width}×${outDims.height} output` : `${source.meta?.width || '?'}×${source.meta?.height || '?'}`} · {source.ext?.toUpperCase()} · {formatBytes(source.size)}
                </div>
              </div>
            </>
          ) : (
            <div className="fs-12 muted">Choose an image from the library, tick images for a batch, or upload a photo to start developing.</div>
          )}
        </div>
        <div className="row gap-6 wrap">
          <button className="btn btn-sm" onClick={() => setPickerOpen(true)}><ImageIcon size={14} />Choose image</button>
          <button className="btn btn-sm" onClick={() => uploadRef.current?.click()} disabled={uploading}>
            {uploading ? <Spinner size={13} /> : <Upload size={14} />}{uploading ? 'Uploading…' : 'Upload photo'}
          </button>
          <input ref={uploadRef} type="file" accept="image/*" hidden onChange={onUploadFile} />
        </div>
      </div>

      <div className="dv-layout">
        {/* Left: presets, clipboard, batch */}
        <aside className="studio-panel dv-left">
          <div className="studio-panel-title"><span className="row gap-6"><Palette size={14} className="accent" />Presets</span><span className="eyebrow">{DEVELOP_PRESETS.length + customPresets.length} LOOKS</span></div>
          <div className="dv-presets">
            {DEVELOP_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={cx('dv-preset', presetId === p.id && 'active')}
                onClick={() => applyPreset(p.id)}
                disabled={!source}
                title={p.hint}
              >
                <span className="dv-preset-thumb" style={{ background: PRESET_SWATCH[p.id] || '#1b241d' }}>
                  {presetThumbs[p.id] && <img src={presetThumbs[p.id]} alt="" />}
                </span>
                <span className="dv-preset-name">{p.label}</span>
              </button>
            ))}
          </div>
          <div className="pis-dev-presets">
            <div className="dv-batch-head"><span className="label">MY PRESETS</span><span className="mono-small">{customPresets.length} SAVED</span></div>
            {customPresets.length > 0 ? (
              <div className="pis-dev-preset-list">
                {customPresets.map((p) => (
                  <div className="pis-dev-preset-row" key={p.id}>
                    <button type="button" className={cx('chip pis-dev-preset-apply', presetId === `my-${p.id}` && 'active')} onClick={() => applyCustomPreset(p)} disabled={!source} title={`Apply ${p.name}`}><Star size={11} /><span>{p.name}</span></button>
                    <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => deleteCustomPreset(p)} title={`Delete preset ${p.name}`} aria-label={`Delete preset ${p.name}`}><X size={12} /></button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="field-hint">Save the current tone, color, effect, curve and HSL settings as a reusable look. Crop and rotation stay as they are when you apply it.</div>
            )}
            <div className="row gap-6">
              <input className="input input-sm grow" value={customPresetName} onChange={(e) => setCustomPresetName(e.target.value)} placeholder="Name this look" maxLength={40} disabled={!source} aria-label="Custom Develop preset name" />
              <button type="button" className="btn btn-sm" onClick={saveCustomPreset} disabled={!sourceReady}><Save size={13} />Save look</button>
            </div>
          </div>
          <div className="dv-left-actions">
            <button className="btn btn-sm" onClick={copySettings} disabled={!source} title="Copy tone, color, curve and HSL settings"><Copy size={13} />Copy settings</button>
            <button className="btn btn-sm" onClick={pasteSettings} disabled={!source || !copied} title="Paste copied settings onto this image"><ClipboardPaste size={13} />Paste</button>
            <button className="btn btn-sm" onClick={resetAll} disabled={!source} title="Reset every adjustment"><RotateCcw size={13} />Reset all</button>
          </div>
          <div className="field-hint">Presets set real tone, color, curve and HSL values. Move any slider to customize; the preset then shows <strong>Custom</strong>. Double-click a slider to reset it.</div>
          <div className="dv-batch-box">
            <div className="dv-batch-head"><span className="label">BATCH EXPORT</span><span className="mono-small">{batchCount} SELECTED</span></div>
            <div className="field-hint">Tick images in the filmstrip, then export all of them with the current settings and format. Each result is saved as a new library asset.</div>
            <button className="btn btn-sm btn-soft btn-block" onClick={exportBatch} disabled={!batchCount || exporting || !source}>
              {exporting && exportMsg.startsWith('Batch') ? <Spinner size={13} /> : <Layers size={13} />}
              Export {batchCount || ''} selected with current settings
            </button>
          </div>
        </aside>

        {/* Center: preview + filmstrip */}
        <section className="dv-center">
          <div className="studio-panel dv-stage-panel">
            <div className="dv-stage-head">
              <div className="dv-view-toggle" role="group" aria-label="Before and after view">
                <button type="button" className={cx('dv-vbtn', !compare && 'active')} onClick={() => setCompare(false)}>After</button>
                <button type="button" className={cx('dv-vbtn', compare && 'active')} onClick={() => setCompare(true)}>Before</button>
              </div>
              <button
                type="button"
                className="btn btn-sm"
                disabled={!sourceReady}
                onPointerDown={(e) => { e.preventDefault(); setHoldBefore(true); }}
                onPointerUp={() => setHoldBefore(false)}
                onPointerLeave={() => setHoldBefore(false)}
                onPointerCancel={() => setHoldBefore(false)}
                onBlur={() => setHoldBefore(false)}
                title="Press and hold to see the original image"
              >
                <Eye size={13} />Hold to compare
              </button>
              <span className="dv-preset-now">Preset: <strong>{presetLabel}</strong></span>
              {previewDims && <span className="mono-small dv-stage-dims">{previewDims.w}×{previewDims.h}</span>}
            </div>

            <div className="dv-stage">
              {!source ? (
                <div className="dv-stage-empty">
                  <div className="empty-icon"><Aperture size={24} /></div>
                  <strong>Start developing a photo.</strong>
                  <p>Pick an image from the library or upload a photo. Edit light, color, tone curve, color mixer and crop with a live preview and save the result to your library.</p>
                  <div className="row gap-8 wrap">
                    <button className="btn btn-primary btn-sm" onClick={() => setPickerOpen(true)}><ImageIcon size={14} />Choose image</button>
                    <button className="btn btn-sm" onClick={() => uploadRef.current?.click()}><Upload size={14} />Upload photo</button>
                  </div>
                </div>
              ) : sourceError ? (
                <div className="dv-stage-empty">
                  <AlertCircle size={22} color="var(--warn)" />
                  <strong>Could not open this image.</strong>
                  <p>{sourceError}</p>
                  <button className="btn btn-sm" onClick={() => setPickerOpen(true)}>Choose another image</button>
                </div>
              ) : (
                <>
                  <canvas ref={previewCanvasRef} className="dv-canvas" />
                  {!sourceReady && <div className="dv-stage-loading"><Spinner size={22} /><span>Loading image…</span></div>}
                  {sourceReady && showBefore && <span className="dv-before-badge">BEFORE</span>}
                </>
              )}
            </div>

            <div className="dv-stage-foot">
              <span>{previewDims ? `Preview ${previewDims.w}×${previewDims.h}` : 'No preview'}</span>
              <span>{outDims ? `Export ${outDims.width}×${outDims.height}` : 'Export size —'}</span>
              <span>Live preview and export use the same pixel pipeline.</span>
            </div>
          </div>

          <div className="studio-panel dv-film-panel">
            <div className="studio-panel-title">
              <span className="row gap-6"><FileImage size={14} className="accent" />Library filmstrip</span>
              <span className="eyebrow">{library.length} IMAGE{library.length === 1 ? '' : 'S'} · TICK TO BATCH</span>
            </div>
            {libraryLoading ? (
              <div className="fs-12 muted"><Spinner size={13} /> Loading your images…</div>
            ) : library.length === 0 ? (
              <div className="fs-12 muted">The library has no images yet. Upload a photo or generate one in the Generate workspace.</div>
            ) : (
              <div className="dv-filmstrip">
                {library.map((a) => (
                  <div key={a.id} className={cx('dv-film-item', source?.id === a.id && 'active')}>
                    <button type="button" className="dv-film-open" onClick={() => { autoPickedRef.current = true; setSource(a); }} title={`${a.name} · ${a.meta?.width || '?'}×${a.meta?.height || '?'}`}>
                      <img src={a.thumbUrl} alt={a.name} loading="lazy" />
                    </button>
                    <button
                      type="button"
                      className={cx('dv-film-check', batchSel.has(a.id) && 'on')}
                      onClick={() => toggleBatch(a.id)}
                      title="Select for batch export"
                      aria-label={`Select ${a.name} for batch export`}
                    >
                      {batchSel.has(a.id) && <Check size={11} />}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Right: histogram, adjustments, export */}
        <aside className="dv-right">
          <div className="studio-panel dv-hist-panel">
            <div className="studio-panel-title"><span>Histogram</span><span className="eyebrow">{showBefore ? 'BEFORE' : 'AFTER'}</span></div>
            <HistogramView hist={histogram} />
            <div className="dv-hist-legend"><span className="dv-leg r">R</span><span className="dv-leg g">G</span><span className="dv-leg b">B</span><span className="field-hint">Live from the preview pixels</span></div>
          </div>

          <div className="studio-panel dv-adjust-panel">
            <div className="studio-panel-title"><span className="row gap-6"><SlidersHorizontal size={14} className="accent" />Adjustments</span><span className="eyebrow">{presetLabel.toUpperCase()}</span></div>
            <div className="dv-ptabs" role="tablist" aria-label="Adjustment groups">
              {DEV_PANEL_TABS.map((t) => (
                <button key={t.id} type="button" role="tab" aria-selected={panel === t.id} className={cx('dv-ptab', panel === t.id && 'active')} onClick={() => setPanel(t.id)}>{t.label}</button>
              ))}
            </div>

            {!sourceReady ? (
              <div className="field-hint">Choose an image to unlock Light, Color, Effects, Color Mix, Curve and Crop.</div>
            ) : panel === 'light' ? (
              <div className="dv-sliders">
                <DevSlider label="Exposure" value={adj.exposure} min={-2} max={2} step={0.05} suffix=" EV" onChange={(v) => updateTone({ exposure: v })} />
                <DevSlider label="Contrast" value={adj.contrast} min={-100} max={100} onChange={(v) => updateTone({ contrast: v })} />
                <DevSlider label="Highlights" value={adj.highlights} min={-100} max={100} onChange={(v) => updateTone({ highlights: v })} />
                <DevSlider label="Shadows" value={adj.shadows} min={-100} max={100} onChange={(v) => updateTone({ shadows: v })} />
                <DevSlider label="Whites" value={adj.whites} min={-100} max={100} onChange={(v) => updateTone({ whites: v })} />
                <DevSlider label="Blacks" value={adj.blacks} min={-100} max={100} onChange={(v) => updateTone({ blacks: v })} />
              </div>
            ) : panel === 'color' ? (
              <div className="dv-sliders">
                <DevSlider label="Temperature" value={adj.temperature} min={-100} max={100} onChange={(v) => updateTone({ temperature: v })} />
                <DevSlider label="Tint" value={adj.tint} min={-100} max={100} onChange={(v) => updateTone({ tint: v })} />
                <DevSlider label="Vibrance" value={adj.vibrance} min={-100} max={100} onChange={(v) => updateTone({ vibrance: v })} />
                <DevSlider label="Saturation" value={adj.saturation} min={-100} max={100} onChange={(v) => updateTone({ saturation: v })} />
                <div className="field-hint">Temperature: blue (cool) ↔ amber (warm). Tint: green ↔ magenta. Vibrance protects already-saturated colors; Saturation treats all colors equally.</div>
              </div>
            ) : panel === 'effects' ? (
              <div className="dv-sliders">
                <DevSlider label="Clarity" value={adj.clarity} min={-100} max={100} onChange={(v) => updateTone({ clarity: v })} />
                <DevSlider label="Sharpen" value={adj.sharpen} min={0} max={100} onChange={(v) => updateTone({ sharpen: v })} />
                <DevSlider label="Vignette" value={adj.vignette} min={-100} max={100} onChange={(v) => updateTone({ vignette: v })} />
                <DevSlider label="Grain" value={adj.grain} min={0} max={100} onChange={(v) => updateTone({ grain: v })} />
                <DevSlider label="Fade" value={adj.fade} min={0} max={100} onChange={(v) => updateTone({ fade: v })} />
                <div className="field-hint">Clarity boosts midtone local contrast. Sharpen uses a small unsharp mask. Vignette: negative darkens corners, positive lightens them. Fade lifts blacks for a matte look.</div>
              </div>
            ) : panel === 'mix' ? (
              <div className="dv-mix">
                <div className="dv-bands" role="group" aria-label="Color mixer bands">
                  {HSL_BANDS.map((b) => (
                    <button key={b.id} type="button" className={cx('dv-band', mixBand === b.id && 'active')} onClick={() => setMixBand(b.id)} title={`Adjust ${b.label} hues`}>
                      <span className="dv-band-dot" style={{ background: b.color }} />{b.label}
                    </button>
                  ))}
                </div>
                <div className="dv-mix-head"><strong>{HSL_BANDS.find((b) => b.id === mixBand)?.label}</strong><span className="mono-small">HSL MIXER</span></div>
                <div className="dv-sliders">
                  <DevSlider label="Hue" value={bandAdj.h} min={-100} max={100} onChange={(v) => updateTone({ hsl: { [mixBand]: { h: v } } })} />
                  <DevSlider label="Saturation" value={bandAdj.s} min={-100} max={100} onChange={(v) => updateTone({ hsl: { [mixBand]: { s: v } } })} />
                  <DevSlider label="Luminance" value={bandAdj.l} min={-100} max={100} onChange={(v) => updateTone({ hsl: { [mixBand]: { l: v } } })} />
                </div>
                <div className="field-hint">Pick a color band, then shift its hue, saturation and luminance. Each pixel is weighted smoothly between the two nearest bands.</div>
              </div>
            ) : panel === 'curve' ? (
              <div className="dv-curve-panel">
                <div className="dv-mix-head"><strong>Master RGB curve</strong><button className="btn btn-sm btn-ghost" onClick={() => updateTone({ curve: IDENTITY_CURVE.map((p) => ({ ...p })) })}><RotateCcw size={12} />Reset curve</button></div>
                <CurveEditor points={adj.curve} onChange={(curve) => updateTone({ curve })} />
                <div className="field-hint">The curve is a real monotone spline applied to red, green and blue. Lift the middle for brighter midtones, pull it down for deeper shadows.</div>
              </div>
            ) : (
              <div className="dv-crop">
                <div className="label">ASPECT RATIO</div>
                <div className="dv-aspects">
                  {ASPECTS.map((a) => (
                    <button key={a.id} type="button" className={cx('chip', adj.aspect === a.id && 'active')} onClick={() => updateGeom({ aspect: a.id })}>{a.label}</button>
                  ))}
                </div>
                <div className="label">ROTATE &amp; FLIP</div>
                <div className="row gap-6 wrap">
                  <button type="button" className="btn btn-sm" onClick={() => updateGeom({ rotation: adj.rotation + 270 })} title="Rotate 90° left"><RotateCcw size={14} />90° left</button>
                  <button type="button" className="btn btn-sm" onClick={() => updateGeom({ rotation: adj.rotation + 90 })} title="Rotate 90° right"><RotateCw size={14} />90° right</button>
                  <button type="button" className={cx('btn btn-sm', adj.flipH && 'active')} onClick={() => updateGeom({ flipH: !adj.flipH })} title="Flip horizontally"><FlipHorizontal2 size={14} />Flip H</button>
                </div>
                <div className="field-hint">Crops are centered on the rotated image. Rotation, flip and crop apply to both the live preview and the exported file. Output: {outDims ? `${outDims.width}×${outDims.height} px` : '—'}.</div>
              </div>
            )}
          </div>

          <div className="studio-panel dv-export-panel">
            <div className="studio-panel-title"><span className="row gap-6"><Save size={14} className="accent" />Export</span><span className="eyebrow">{outDims ? `${outDims.width}×${outDims.height}` : 'FULL RES'}</span></div>
            <div className="form-grid">
              <label className="field">
                <span className="label">FORMAT</span>
                <select className="select input-sm" value={exportFormat} onChange={(e) => setExportFormat(e.target.value as any)} disabled={exporting}>
                  <option value="jpeg">JPEG</option><option value="png">PNG</option><option value="webp">WebP</option>
                </select>
              </label>
              {exportFormat !== 'png' && (
                <label className="field">
                  <span className="label">QUALITY</span>
                  <input className="input input-sm" type="number" min={40} max={100} value={exportQuality} disabled={exporting} onChange={(e) => setExportQuality(Math.max(40, Math.min(100, Number(e.target.value) || 92)))} />
                </label>
              )}
            </div>
            <div className="dv-export-btns">
              <button className="btn btn-primary btn-block" onClick={saveToLibrary} disabled={!sourceReady || exporting || !source}>
                {exporting ? <Spinner size={15} /> : <Save size={15} />}{exporting ? 'Exporting…' : 'Save to library'}
              </button>
              <button className="btn btn-block" onClick={downloadExport} disabled={!sourceReady || exporting || !source}>
                <Download size={14} />Download file
              </button>
            </div>
            <div className="field-hint">Renders the full-resolution adjusted image{outDims ? ` (${outDims.width}×${outDims.height})` : ''} in this browser and saves it as a new asset with source “image-develop” and its settings in the metadata.</div>
            {exporting && (
              <div className="job-progress">
                <div className="row between fs-12"><span className="muted">{exportMsg || 'Working…'}</span>{exportPct > 0 && <span className="mono accent">{exportPct}%</span>}</div>
                <ProgressBar value={exportPct} showLabel={false} />
              </div>
            )}
            {exportError && <div className="inline-error"><AlertCircle size={14} /><span>{exportError}</span></div>}
          </div>
        </aside>
      </div>

      <AssetPicker open={pickerOpen} onClose={() => setPickerOpen(false)} onPick={(a) => { if (a[0]) { autoPickedRef.current = true; setSource(a[0]); } }} kinds={['image']} title="Choose an image to develop" projectId={null} />
    </div>
  );
}
