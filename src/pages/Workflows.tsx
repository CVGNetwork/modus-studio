import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Workflow as WorkflowIcon, Plus, Play, Save, Trash2, Copy, Search, Image as ImageIcon, Film, AudioLines, Clapperboard,
  GitBranch, FileOutput, RefreshCw, X, CheckCircle2, XCircle, MinusCircle, Info, Layers, Clock, Sparkles,
  Maximize2, FileImage, ChevronDown, AlertTriangle, History, ArrowRight, Pencil,
  Undo2, Redo2, ClipboardCopy, ClipboardPaste, FileJson, Upload, ZoomIn, ZoomOut, Scan, Magnet,
} from 'lucide-react';
import { PageHeader, Badge, Spinner, InfoNote, EmptyState, ProgressBar, AssetPicker, AssetThumb, cx } from '../components/ui';
import { api, timeAgo } from '../lib/api';
import { useAuth, useWorkspace, useToast } from '../lib/store';
import type { Asset, Workflow as WorkflowType, WorkflowEdge, WorkflowNode, WorkflowRun } from '../lib/types';
import '../styles/automation.css';
import '../styles/pro-workflow.css';

// ---------- Node catalog (mirrors server/workflows.ts WORKFLOW_NODE_TYPES + runNode config keys) ----------

type NodeDef = {
  type: string;
  label: string;
  group: 'Source' | 'Create' | 'Image' | 'Utility' | 'Audio' | 'Logic' | 'Output';
  icon: any;
  tone: string;
  desc: string;
  defaults: () => Record<string, any>;
};

const NODE_DEFS: NodeDef[] = [
  { type: 'input', label: 'Asset input', group: 'Source', icon: FileImage, tone: 'teal', desc: 'Start the flow with an asset from the library.', defaults: () => ({ assetId: '' }) },
  { type: 'generate_image', label: 'Generate image', group: 'Create', icon: ImageIcon, tone: 'green', desc: 'Renders a new image with the local procedural engine.', defaults: () => ({ prompt: '', style: 'Cinematic', seed: '', width: 1024, height: 1024, format: 'png', showTitle: true }) },
  { type: 'motion_video', label: 'Motion scene', group: 'Create', icon: Film, tone: 'blue', desc: 'Renders a short animated video from a prompt.', defaults: () => ({ prompt: '', style: 'Cinematic', duration: 4, aspect: '16:9', motion: 'zoom-in', seed: '' }) },
  { type: 'upscale', label: 'Upscale image', group: 'Image', icon: Maximize2, tone: 'green', desc: 'Lanczos upscale + sharpen (1.5x–4x).', defaults: () => ({ factor: 2 }) },
  { type: 'convert', label: 'Convert media', group: 'Utility', icon: RefreshCw, tone: 'amber', desc: 'Convert video, audio, image or subtitle formats.', defaults: () => ({ target: 'webp' }) },
  { type: 'gif', label: 'Make GIF', group: 'Utility', icon: Clapperboard, tone: 'purple', desc: 'Palette-optimized GIF from video or image.', defaults: () => ({ fps: 14, width: 560, loop: 0, boomerang: false, reverse: false }) },
  { type: 'audio_fx', label: 'Audio effect', group: 'Audio', icon: AudioLines, tone: 'teal', desc: 'Clean, normalize, pitch, speed or shape audio.', defaults: () => ({ op: 'normalize', params: {} }) },
  { type: 'sfx', label: 'Generate SFX', group: 'Audio', icon: AudioLines, tone: 'teal', desc: 'Synthesize whoosh, riser, impact, drone and more.', defaults: () => ({ preset: 'whoosh', duration: 2 }) },
  { type: 'condition', label: 'Condition', group: 'Logic', icon: GitBranch, tone: 'pink', desc: 'Continue only when the input matches a media kind.', defaults: () => ({ kind: 'any' }) },
  { type: 'export', label: 'Publish to library', group: 'Output', icon: FileOutput, tone: 'green', desc: 'Marks the final asset and ends the flow.', defaults: () => ({}) },
];
const DEF_BY_TYPE: Record<string, NodeDef> = Object.fromEntries(NODE_DEFS.map((d) => [d.type, d]));
const GROUPS: NodeDef['group'][] = ['Source', 'Create', 'Image', 'Utility', 'Audio', 'Logic', 'Output'];

const IMAGE_STYLES = ['Cinematic', 'Wasteland', 'Neon Noir', 'Horror', 'Retro Synth', 'Cosmic', 'Minimal', 'Pure Scene'];
const MOTIONS = [
  { value: 'zoom-in', label: 'Slow push in' },
  { value: 'zoom-out', label: 'Slow pull out' },
  { value: 'pan-right', label: 'Pan right' },
  { value: 'pan-left', label: 'Pan left' },
];
const CONVERT_TARGETS = ['mp4', 'webm', 'mov', 'mp3', 'wav', 'flac', 'ogg', 'png', 'jpg', 'webp', 'avif', 'gif', 'srt', 'vtt'];
const AUDIO_OPS = [
  { value: 'normalize', label: 'Normalize loudness' },
  { value: 'denoise', label: 'Reduce noise' },
  { value: 'voice', label: 'Voice focus + cleanup' },
  { value: 'compressor', label: 'Compress dynamics' },
  { value: 'tone', label: 'Bass / treble tone' },
  { value: 'trim', label: 'Trim time range' },
  { value: 'fade', label: 'Fade in / out' },
  { value: 'speed', label: 'Change speed' },
  { value: 'pitch', label: 'Shift pitch' },
  { value: 'reverb', label: 'Add reverb' },
  { value: 'reverse', label: 'Reverse audio' },
  { value: 'stereo', label: 'Widen stereo' },
];
const SFX_PRESETS = ['whoosh', 'riser', 'impact', 'drone', 'glitch', 'sparkle'];
const CONDITION_KINDS = ['any', 'audio', 'video', 'image', 'gif'];

const NODE_W = 204;
const PORT_Y = 25;
const CANVAS_W = 1500;
const CANVAS_H = 780;
const GRID = 24;
const ZOOM_MIN = 0.4;
const ZOOM_MAX = 1.5;
const HISTORY_LIMIT = 80;
const SNAP_KEY = 'modus.workflows.snap.v1';

type Draft = {
  id: string | null;
  name: string;
  description: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  owner_id?: string | null;
  fromTemplate?: boolean;
};

type GraphSnapshot = { nodes: WorkflowNode[]; edges: WorkflowEdge[] };

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v));
}

function newId(prefix = 'n') {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function statusTone(status?: string | null): 'green' | 'amber' | 'red' | 'blue' | 'neutral' {
  if (status === 'done') return 'green';
  if (status === 'failed') return 'red';
  if (status === 'running' || status === 'queued') return 'blue';
  if (status === 'cancelled') return 'amber';
  return 'neutral';
}

function nodeSummary(node: WorkflowNode): string {
  const c = node.config || {};
  switch (node.type) {
    case 'input':
      return c.assetId ? (c.assetName || `Asset …${String(c.assetId).slice(-6)}`) : 'No asset selected';
    case 'generate_image':
      return c.prompt ? `${c.style || 'Cinematic'} · ${String(c.prompt).trim()}` : 'Prompt needed';
    case 'motion_video':
      return c.prompt ? `${c.duration || 4}s · ${c.aspect || '16:9'} · ${String(c.prompt).trim()}` : 'Prompt needed';
    case 'upscale':
      return `${Number(c.factor || 2)}× Lanczos + sharpen`;
    case 'convert':
      return `Target .${c.target || 'webp'}`;
    case 'gif':
      return `${c.fps || 14} fps · ${c.width || 560}px${c.boomerang ? ' · boomerang' : ''}${c.reverse ? ' · reverse' : ''}`;
    case 'audio_fx':
      return AUDIO_OPS.find((o) => o.value === (c.op || 'normalize'))?.label || String(c.op || 'normalize');
    case 'sfx':
      return `${c.preset || 'whoosh'} · ${Number(c.duration || 2)}s`;
    case 'condition':
      return `Require: ${c.kind || 'any'}`;
    case 'export':
      return 'Final output to library';
    default:
      return node.type;
  }
}

function edgePath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(60, Math.abs(x2 - x1) * 0.45);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

// ---------- Small field wrappers ----------

function NumField({ label, value, onChange, min, max, step = 1, suffix }: { label: string; value: any; onChange: (n: number) => void; min?: number; max?: number; step?: number; suffix?: string }) {
  const empty = value === undefined || value === null || value === '';
  const [text, setText] = useState<string>(empty ? '' : String(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(empty ? '' : String(value));
  }, [value, empty, focused]);
  const clampVal = (n: number) => {
    let v = n;
    if (min !== undefined) v = Math.max(min, v);
    if (max !== undefined) v = Math.min(max, v);
    return v;
  };
  return (
    <label className="field">
      <span className="label">{label}</span>
      <div className="wf-num-wrap">
        <input
          className="input input-sm"
          type="number"
          value={focused ? text : empty ? '' : String(value)}
          min={min}
          max={max}
          step={step}
          onFocus={() => { setFocused(true); setText(empty ? '' : String(value)); }}
          onChange={(e) => {
            const raw = e.target.value;
            setText(raw);
            const n = Number(raw);
            if (raw.trim() !== '' && Number.isFinite(n)) onChange(clampVal(n));
          }}
          onBlur={() => {
            setFocused(false);
            const raw = focused ? text : empty ? '' : String(value);
            if (raw.trim() === '') {
              if (min !== undefined) onChange(clampVal(min));
              else setText(empty ? '' : String(value));
              return;
            }
            const n = Number(raw);
            if (Number.isFinite(n)) onChange(clampVal(n));
            else setText(empty ? '' : String(value));
          }}
        />
        {suffix && <span className="wf-num-suffix">{suffix}</span>}
      </div>
    </label>
  );
}

function TextField({ label, value, onChange, placeholder, hint, textarea, rows = 3 }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string; textarea?: boolean; rows?: number }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      {textarea ? (
        <textarea className="textarea wf-textarea" rows={rows} value={value || ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input className="input" value={value || ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

function SelectField({ label, value, onChange, options, hint }: { label: string; value: string; onChange: (v: string) => void; options: { value: string; label: string }[]; hint?: string }) {
  return (
    <label className="field">
      <span className="label">{label}</span>
      <select className="select" value={value || ''} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

function CheckField({ label, checked, onChange, hint }: { label: string; checked: boolean; onChange: (v: boolean) => void; hint?: string }) {
  return (
    <label className="wf-check" title={hint}>
      <input type="checkbox" checked={Boolean(checked)} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

// ---------- Page ----------

export default function Workflows() {
  const { activeProjectId, activeProject } = useWorkspace();
  const { canWrite, isAdmin } = useAuth();
  const toast = useToast();

  const [workflows, setWorkflows] = useState<WorkflowType[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [listQuery, setListQuery] = useState('');

  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fromTemplateName, setFromTemplateName] = useState<string | null>(null);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<number | null>(null);
  const [connectFrom, setConnectFrom] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addQuery, setAddQuery] = useState('');
  const [snapGrid, setSnapGrid] = useState<boolean>(() => {
    try { return localStorage.getItem(SNAP_KEY) === '1'; } catch { return false; }
  });
  const [zoom, setZoom] = useState(1);
  const [clipboardReady, setClipboardReady] = useState(false);
  const [, setHistTick] = useState(0);

  const [pickerOpen, setPickerOpen] = useState(false);

  const [run, setRun] = useState<WorkflowRun | null>(null);
  const [lastRun, setLastRun] = useState<WorkflowRun | null>(null);
  const [running, setRunning] = useState(false);
  const [runProgress, setRunProgress] = useState(0);
  const [runError, setRunError] = useState('');
  const [runTotal, setRunTotal] = useState(1);

  const addMenuRef = useRef<HTMLDivElement>(null);
  const didInit = useRef(false);
  const canvasRef = useRef<HTMLDivElement>(null);
  const draftRef = useRef<Draft | null>(null);
  const zoomRef = useRef(zoom);
  const historyRef = useRef<{ past: GraphSnapshot[]; future: GraphSnapshot[] }>({ past: [], future: [] });
  const clipboardRef = useRef<WorkflowNode | null>(null);
  const importRef = useRef<HTMLInputElement>(null);
  draftRef.current = draft;
  zoomRef.current = zoom;

  const loadWorkflows = useCallback(async (): Promise<WorkflowType[]> => {
    const data = await api('/api/workflows');
    const list: WorkflowType[] = data.workflows || [];
    setWorkflows(list);
    return list;
  }, []);

  const selectWorkflow = useCallback((wf: WorkflowType) => {
    setSelectedNodeId(null);
    setSelectedEdge(null);
    setConnectFrom(null);
    setAddOpen(false);
    setAddQuery('');
    historyRef.current = { past: [], future: [] };
    setHistTick((v) => v + 1);
    setRun(null);
    setRunError('');
    setRunProgress(0);
    setDirty(false);
    if (wf.is_template) {
      setDraft({ id: null, name: `${wf.name} — my copy`, description: wf.description || '', nodes: clone(wf.nodes || []), edges: clone(wf.edges || []), owner_id: null, fromTemplate: true });
      setFromTemplateName(wf.name);
      setLastRun(null);
    } else {
      setDraft({ id: wf.id, name: wf.name, description: wf.description || '', nodes: clone(wf.nodes || []), edges: clone(wf.edges || []), owner_id: wf.owner_id });
      setFromTemplateName(null);
      setLastRun(wf.lastRun || null);
    }
  }, []);

  useEffect(() => {
    if (didInit.current) return;
    didInit.current = true;
    (async () => {
      try {
        const list = await loadWorkflows();
        const initial = list.find((w) => !w.is_template) || list[0];
        if (initial) selectWorkflow(initial);
      } catch (e: any) {
        setLoadError(e?.message || 'Could not load workflows.');
      } finally {
        setLoading(false);
      }
    })();
  }, [loadWorkflows, selectWorkflow]);

  // Close the add-node menu on outside click.
  useEffect(() => {
    if (!addOpen) return;
    const onDown = (e: MouseEvent) => {
      if (addMenuRef.current && !addMenuRef.current.contains(e.target as Node)) setAddOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [addOpen]);

  const templates = useMemo(() => workflows.filter((w) => w.is_template), [workflows]);
  const mine = useMemo(() => workflows.filter((w) => !w.is_template), [workflows]);
  const q = listQuery.trim().toLowerCase();
  const filterList = (list: WorkflowType[]) => list.filter((w) => !q || `${w.name} ${w.description || ''}`.toLowerCase().includes(q));
  const templatesShown = filterList(templates);
  const mineShown = filterList(mine);

  const selectedNode: WorkflowNode | null = useMemo(() => (draft && selectedNodeId ? draft.nodes.find((n) => n.id === selectedNodeId) || null : null), [draft, selectedNodeId]);

  const pushHistory = (prev: Draft) => {
    const h = historyRef.current;
    const snapshot: GraphSnapshot = { nodes: clone(prev.nodes), edges: clone(prev.edges) };
    const last = h.past[h.past.length - 1];
    if (!last || JSON.stringify(last) !== JSON.stringify(snapshot)) {
      h.past.push(snapshot);
      if (h.past.length > HISTORY_LIMIT) h.past.shift();
    }
    h.future = [];
    setHistTick((v) => v + 1);
  };

  const mutateDraft = (fn: (d: Draft) => Draft, opts: { history?: boolean } = {}) => {
    const prev = draftRef.current;
    if (!prev) return;
    const next = fn(prev);
    if (!next || next === prev) return;
    if (opts.history !== false) pushHistory(prev);
    draftRef.current = next;
    setDraft(next);
    setDirty(true);
  };

  const undo = () => {
    const h = historyRef.current;
    const cur = draftRef.current;
    const snap = h.past.pop();
    if (!snap || !cur) return;
    h.future.push({ nodes: clone(cur.nodes), edges: clone(cur.edges) });
    const next: Draft = { ...cur, nodes: clone(snap.nodes), edges: clone(snap.edges) };
    draftRef.current = next;
    setDraft(next);
    setDirty(true);
    setSelectedNodeId((id) => (id && snap.nodes.some((n) => n.id === id) ? id : null));
    setSelectedEdge(null);
    setConnectFrom(null);
    setHistTick((v) => v + 1);
  };

  const redo = () => {
    const h = historyRef.current;
    const cur = draftRef.current;
    const snap = h.future.pop();
    if (!snap || !cur) return;
    h.past.push({ nodes: clone(cur.nodes), edges: clone(cur.edges) });
    if (h.past.length > HISTORY_LIMIT) h.past.shift();
    const next: Draft = { ...cur, nodes: clone(snap.nodes), edges: clone(snap.edges) };
    draftRef.current = next;
    setDraft(next);
    setDirty(true);
    setSelectedNodeId((id) => (id && snap.nodes.some((n) => n.id === id) ? id : null));
    setSelectedEdge(null);
    setConnectFrom(null);
    setHistTick((v) => v + 1);
  };

  const canUndo = historyRef.current.past.length > 0;
  const canRedo = historyRef.current.future.length > 0;

  // ---------- Graph editing ----------

  const addNode = (type: string) => {
    if (!draft) return;
    const def = DEF_BY_TYPE[type];
    if (!def) return;
    const idx = draft.nodes.length;
    const x = 72 + (idx % 4) * 288;
    const y = 72 + (Math.floor(idx / 4) % 4) * 192;
    const node: WorkflowNode = { id: newId(), type, title: def.label, x, y, config: def.defaults() };
    setSelectedEdge(null);
    setConnectFrom(null);
    setAddOpen(false);
    setAddQuery('');
    mutateDraft((d) => ({ ...d, nodes: [...d.nodes, node] }));
    setSelectedNodeId(node.id);
    setTimeout(() => {
      const z = zoomRef.current || 1;
      canvasRef.current?.scrollTo({ left: Math.max(0, (x - 80) * z), top: Math.max(0, (y - 60) * z), behavior: 'smooth' });
    }, 30);
  };

  const updateNodeConfig = (nodeId: string, key: string, value: any) => {
    mutateDraft((d) => ({
      ...d,
      nodes: d.nodes.map((n) => (n.id === nodeId ? { ...n, config: { ...(n.config || {}), [key]: value } } : n)),
    }));
  };

  const updateNodeParam = (nodeId: string, key: string, value: any) => {
    mutateDraft((d) => ({
      ...d,
      nodes: d.nodes.map((n) => (n.id === nodeId ? { ...n, config: { ...(n.config || {}), params: { ...((n.config || {}).params || {}), [key]: value } } } : n)),
    }));
  };

  const renameNode = (nodeId: string, title: string) => {
    mutateDraft((d) => ({ ...d, nodes: d.nodes.map((n) => (n.id === nodeId ? { ...n, title } : n)) }));
  };

  const deleteNode = (nodeId: string) => {
    mutateDraft((d) => ({ ...d, nodes: d.nodes.filter((n) => n.id !== nodeId), edges: d.edges.filter((e) => e.from !== nodeId && e.to !== nodeId) }));
    setSelectedNodeId(null);
    setSelectedEdge(null);
    if (connectFrom === nodeId) setConnectFrom(null);
  };

  const duplicateNode = (node: WorkflowNode) => {
    const off = snapGrid ? GRID : 36;
    const copy: WorkflowNode = {
      ...clone(node), id: newId(),
      x: Math.max(6, Math.min(CANVAS_W - NODE_W - 6, node.x + off)),
      y: Math.max(6, Math.min(CANVAS_H - 84, node.y + off)),
    };
    mutateDraft((d) => ({ ...d, nodes: [...d.nodes, copy] }));
    setSelectedNodeId(copy.id);
    setSelectedEdge(null);
    setConnectFrom(null);
  };

  const copyNode = (node: WorkflowNode | null) => {
    if (!node) return;
    clipboardRef.current = clone(node);
    setClipboardReady(true);
    toast.info(`Copied “${node.title || DEF_BY_TYPE[node.type]?.label || node.type}”. Press Ctrl+V or Paste to add a copy.`);
  };

  const pasteNode = () => {
    if (!canWrite) { toast.error('Your account has read-only access.'); return; }
    const src = clipboardRef.current;
    if (!src) { toast.info('Copy a step first: select it and press Ctrl+C, or use Copy in Step settings.'); return; }
    const step = snapGrid ? GRID : 48;
    const copy: WorkflowNode = {
      ...clone(src), id: newId(),
      x: Math.max(6, Math.min(CANVAS_W - NODE_W - 6, src.x + step)),
      y: Math.max(6, Math.min(CANVAS_H - 84, src.y + step)),
    };
    clipboardRef.current = { ...clone(src), x: copy.x, y: copy.y };
    mutateDraft((d) => ({ ...d, nodes: [...d.nodes, copy] }));
    setSelectedNodeId(copy.id);
    setSelectedEdge(null);
    setConnectFrom(null);
    setTimeout(() => {
      const z = zoomRef.current || 1;
      canvasRef.current?.scrollTo({ left: Math.max(0, (copy.x - 80) * z), top: Math.max(0, (copy.y - 60) * z), behavior: 'smooth' });
    }, 30);
  };

  const toggleSnapGrid = () => {
    setSnapGrid((v) => {
      const next = !v;
      try { localStorage.setItem(SNAP_KEY, next ? '1' : '0'); } catch { /* private mode */ }
      return next;
    });
  };

  const stepZoom = (dir: -1 | 1) => setZoom((z) => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round((z + dir * 0.1) * 100) / 100)));
  const resetZoom = () => setZoom(1);
  const fitView = () => {
    const el = canvasRef.current;
    if (!el) return;
    // Vertical bound uses the fixed canvas viewport height (max-height 620px in automation.css)
    // so pressing Fit again does not shrink the view a second time.
    const z = Math.max(ZOOM_MIN, Math.min(1, (el.clientWidth - 28) / CANVAS_W, 592 / CANVAS_H));
    setZoom(Math.round(z * 100) / 100);
    el.scrollTo({ left: 0, top: 0, behavior: 'smooth' });
  };

  const exportWorkflowJson = () => {
    if (!draft) return;
    const payload = {
      format: 'modus-workflow', version: 1, name: draft.name || 'Untitled workflow', description: draft.description || '',
      nodes: draft.nodes, edges: draft.edges, exportedAt: new Date().toISOString(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(draft.name || 'workflow').replace(/[^a-z0-9-_]+/gi, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'workflow'}.modus-workflow.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success(`Exported “${draft.name || 'Untitled workflow'}” as JSON.`);
  };

  const importWorkflowJson = async (file: File | undefined | null) => {
    if (importRef.current) importRef.current.value = '';
    if (!file) return;
    if (!canWrite) { toast.error('Your account has read-only access.'); return; }
    try {
      if (file.size > 2 * 1024 * 1024) throw new Error('The file is larger than 2 MB.');
      const text = await file.text();
      let raw: any;
      try { raw = JSON.parse(text); } catch { throw new Error('The file is not valid JSON.'); }
      const src = raw && typeof raw === 'object' && raw.workflow && typeof raw.workflow === 'object' ? raw.workflow : raw;
      if (!src || typeof src !== 'object' || !Array.isArray(src.nodes) || !Array.isArray(src.edges)) throw new Error('The JSON must contain “nodes” and “edges” arrays.');
      if (src.nodes.length > 200) throw new Error('A workflow can have at most 200 steps.');
      if (src.edges.length > 500) throw new Error('A workflow can have at most 500 connections.');
      const seenIds = new Set<string>();
      const nodes: WorkflowNode[] = src.nodes.map((n: any, i: number): WorkflowNode => {
        if (!n || typeof n !== 'object') throw new Error(`Step ${i + 1} is not an object.`);
        if (typeof n.id !== 'string' || !n.id.trim()) throw new Error(`Step ${i + 1} has no id.`);
        const id = n.id.trim().slice(0, 80);
        if (seenIds.has(id)) throw new Error(`Step id “${id}” is used more than once.`);
        seenIds.add(id);
        const type = String(n.type || '');
        const def = DEF_BY_TYPE[type];
        if (!def) throw new Error(`Step ${i + 1} has an unknown type “${type}”.`);
        const x = Number.isFinite(Number(n.x)) ? Math.max(6, Math.min(CANVAS_W - NODE_W - 6, Math.round(Number(n.x)))) : 72;
        const y = Number.isFinite(Number(n.y)) ? Math.max(6, Math.min(CANVAS_H - 84, Math.round(Number(n.y)))) : 72;
        const rawConfig = n.config && typeof n.config === 'object' && !Array.isArray(n.config) ? n.config : {};
        return {
          id, type,
          title: typeof n.title === 'string' && n.title.trim() ? n.title.trim().slice(0, 60) : def.label,
          x, y, config: { ...def.defaults(), ...clone(rawConfig) },
        };
      });
      const edgeKeys = new Set<string>();
      const edges: WorkflowEdge[] = src.edges.map((e: any, i: number): WorkflowEdge => {
        const from = typeof e?.from === 'string' ? e.from.trim() : '';
        const to = typeof e?.to === 'string' ? e.to.trim() : '';
        if (!seenIds.has(from) || !seenIds.has(to)) throw new Error(`Connection ${i + 1} points to a step that is not in the file.`);
        if (from === to) throw new Error(`Connection ${i + 1} connects a step to itself.`);
        const key = `${from}->${to}`;
        if (edgeKeys.has(key)) throw new Error(`Connection ${i + 1} is a duplicate.`);
        edgeKeys.add(key);
        return { from, to };
      });
      const adj = new Map<string, string[]>();
      edges.forEach((e) => { if (!adj.has(e.from)) adj.set(e.from, []); adj.get(e.from)!.push(e.to); });
      const color = new Map<string, number>();
      const hasLoop = (id: string): boolean => {
        const c = color.get(id) || 0;
        if (c === 1) return true;
        if (c === 2) return false;
        color.set(id, 1);
        for (const nxt of adj.get(id) || []) if (hasLoop(nxt)) return true;
        color.set(id, 2);
        return false;
      };
      for (const n of nodes) if (hasLoop(n.id)) throw new Error('The file contains a loop. Workflows must run in order.');
      const nextName = typeof src.name === 'string' && src.name.trim() ? src.name.trim().slice(0, 100) : (draftRef.current?.name || 'Imported workflow');
      const nextDesc = typeof src.description === 'string' ? src.description.slice(0, 2000) : '';
      const prev = draftRef.current;
      if (!prev) return;
      if ((prev.nodes.length > 0 || prev.edges.length > 0) && !window.confirm(`Replace the current canvas (${prev.nodes.length} steps) with “${nextName}” (${nodes.length} steps)? Press Undo after the import to get the old canvas back.`)) return;
      pushHistory(prev);
      const next: Draft = { ...prev, name: nextName, description: nextDesc, nodes, edges };
      draftRef.current = next;
      setDraft(next);
      setDirty(true);
      setSelectedNodeId(null);
      setSelectedEdge(null);
      setConnectFrom(null);
      setAddOpen(false);
      setAddQuery('');
      toast.success(`Imported “${nextName}” (${nodes.length} steps, ${edges.length} links). Press Save to store it.`);
    } catch (e: any) {
      toast.error(e?.message || 'Could not import that workflow file.');
    }
  };

  const tryAddEdge = (from: string, to: string) => {
    if (!draft) return;
    if (from === to) { toast.error('A node cannot connect to itself.'); return; }
    if (draft.edges.some((e) => e.from === from && e.to === to)) { toast.info('Those steps are already connected.'); return; }
    // Reject cycles: if `from` is reachable from `to`, adding from → to would loop.
    const adj = new Map<string, string[]>();
    draft.edges.forEach((e) => {
      if (!adj.has(e.from)) adj.set(e.from, []);
      adj.get(e.from)!.push(e.to);
    });
    const stack = [to];
    const seen = new Set<string>();
    while (stack.length) {
      const cur = stack.pop()!;
      if (cur === from) { toast.error('That connection would create a loop. Workflows must run in order.'); return; }
      if (seen.has(cur)) continue;
      seen.add(cur);
      (adj.get(cur) || []).forEach((n) => stack.push(n));
    }
    mutateDraft((d) => ({ ...d, edges: [...d.edges, { from, to }] }));
  };

  const removeEdge = (index: number) => {
    mutateDraft((d) => ({ ...d, edges: d.edges.filter((_, i) => i !== index) }));
    setSelectedEdge(null);
  };

  const onOutputPort = (nodeId: string) => {
    if (!canWrite) return;
    setConnectFrom((cur) => (cur === nodeId ? null : nodeId));
    setSelectedNodeId(nodeId);
    setSelectedEdge(null);
  };

  const onInputPort = (nodeId: string) => {
    if (!canWrite) return;
    if (connectFrom) {
      tryAddEdge(connectFrom, nodeId);
      setConnectFrom(null);
    } else {
      toast.info('Click the output port (right side) of the step that comes first, then click this input port.');
    }
  };

  const onNodePointerDown = (e: ReactPointerEvent, node: WorkflowNode) => {
    if ((e.target as HTMLElement).closest('.wf-port')) return;
    if (e.button !== 0) return;
    setSelectedNodeId(node.id);
    setSelectedEdge(null);
    if (!canWrite) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const nx = node.x;
    const ny = node.y;
    const z = zoomRef.current || 1;
    const before = draftRef.current;
    let moved = false;
    let lastX = nx;
    let lastY = ny;
    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / z;
      const dy = (ev.clientY - startY) / z;
      if (!moved && (Math.abs(dx) + Math.abs(dy)) * z < 4) return;
      moved = true;
      let x = Math.max(6, Math.min(CANVAS_W - NODE_W - 6, Math.round(nx + dx)));
      let y = Math.max(6, Math.min(CANVAS_H - 84, Math.round(ny + dy)));
      if (snapGrid) {
        const maxX = Math.floor((CANVAS_W - NODE_W - 6) / GRID) * GRID;
        const maxY = Math.floor((CANVAS_H - 84) / GRID) * GRID;
        x = Math.min(maxX, Math.max(GRID, Math.round(x / GRID) * GRID));
        y = Math.min(maxY, Math.max(GRID, Math.round(y / GRID) * GRID));
      }
      lastX = x;
      lastY = y;
      mutateDraft((d) => ({ ...d, nodes: d.nodes.map((n) => (n.id === node.id ? { ...n, x, y } : n)) }), { history: false });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (moved && before && (lastX !== nx || lastY !== ny)) pushHistory(before);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Builder keyboard shortcuts: undo/redo, duplicate, copy/paste and delete.
  // They stay off while typing in fields so normal text editing keeps working.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const mod = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
      if (mod && key === 'y') { e.preventDefault(); redo(); return; }
      if (mod && key === 'd') { if (canWrite && selectedNode) { e.preventDefault(); duplicateNode(selectedNode); } return; }
      if (mod && key === 'c') { if (selectedNode) { e.preventDefault(); copyNode(selectedNode); } return; }
      if (mod && key === 'v') { if (canWrite) { e.preventDefault(); pasteNode(); } return; }
      if ((key === 'delete' || key === 'backspace') && canWrite) {
        if (selectedNodeId) { e.preventDefault(); deleteNode(selectedNodeId); return; }
        if (selectedEdge !== null) { e.preventDefault(); removeEdge(selectedEdge); return; }
      }
      if (key === 'escape') { setConnectFrom(null); setAddOpen(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------- Persistence ----------

  const newWorkflow = () => {
    setSelectedNodeId(null);
    setSelectedEdge(null);
    setConnectFrom(null);
    setRun(null);
    setLastRun(null);
    setRunError('');
    setFromTemplateName(null);
    setAddQuery('');
    historyRef.current = { past: [], future: [] };
    setHistTick((v) => v + 1);
    setDirty(false);
    setDraft({ id: null, name: 'Untitled workflow', description: '', nodes: [], edges: [], owner_id: null });
  };

  const saveDraft = async (opts: { silent?: boolean } = {}): Promise<WorkflowType | null> => {
    if (!draft) return null;
    if (!canWrite) { toast.error('Your account has read-only access.'); return null; }
    const name = draft.name.trim();
    if (!name) { toast.error('Give the workflow a name before saving.'); return null; }
    if (!draft.nodes.length) { toast.error('Add at least one node before saving.'); return null; }
    setSaving(true);
    try {
      const payload = { name, description: draft.description || '', nodes: draft.nodes, edges: draft.edges };
      let wf: WorkflowType;
      if (draft.id) {
        const res = await api(`/api/workflows/${draft.id}`, { method: 'PATCH', body: payload });
        wf = res.workflow;
      } else {
        const res = await api('/api/workflows', { body: payload });
        wf = res.workflow;
      }
      const wasNew = !draft.id;
      setDraft((d) => (d ? { ...d, id: wf.id, name: wf.name, description: wf.description || '', owner_id: wf.owner_id, fromTemplate: false } : d));
      setDirty(false);
      setFromTemplateName(null);
      await loadWorkflows();
      if (!opts.silent) toast.success(wasNew ? 'Workflow saved to your studio.' : 'Changes saved.');
      return wf;
    } catch (e: any) {
      toast.error(e?.message || 'Could not save the workflow.');
      return null;
    } finally {
      setSaving(false);
    }
  };

  const deleteWorkflow = async (wf: WorkflowType) => {
    if (!window.confirm(`Delete workflow "${wf.name}"? Its run history stays in the database, but the workflow cannot be restored.`)) return;
    try {
      await api(`/api/workflows/${wf.id}`, { method: 'DELETE' });
      toast.success('Workflow deleted.');
      const list = await loadWorkflows();
      if (draft?.id === wf.id) {
        const next = list.find((w) => !w.is_template) || list[0] || null;
        if (next) selectWorkflow(next);
        else { setDraft(null); setSelectedNodeId(null); setLastRun(null); setRun(null); }
      }
    } catch (e: any) {
      toast.error(e?.message || 'Could not delete the workflow.');
    }
  };

  const duplicateWorkflow = async (wf: WorkflowType) => {
    if (!canWrite) { toast.error('Your account has read-only access.'); return; }
    try {
      const res = await api('/api/workflows', { body: { name: `${wf.name.replace(/ — my copy$/, '')} (copy)`.slice(0, 100), description: wf.description || '', nodes: wf.nodes || [], edges: wf.edges || [] } });
      await loadWorkflows();
      setSelectedNodeId(null);
      setSelectedEdge(null);
      setConnectFrom(null);
      setRun(null);
      setRunError('');
      setLastRun(null);
      setFromTemplateName(null);
      setAddQuery('');
      historyRef.current = { past: [], future: [] };
      setHistTick((v) => v + 1);
      setDirty(false);
      setDraft({ id: res.workflow.id, name: res.workflow.name, description: res.workflow.description || '', nodes: clone(res.workflow.nodes || []), edges: clone(res.workflow.edges || []), owner_id: res.workflow.owner_id });
      toast.success('Saved a private copy you can edit and run.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not copy the workflow.');
    }
  };

  // ---------- Run ----------

  const pollRun = async (runId: string, totalSteps: number): Promise<WorkflowRun> => {
    const start = Date.now();
    for (;;) {
      const res = await api(`/api/workflow-runs/${runId}`);
      const r: WorkflowRun = res.run;
      setRun(r);
      const doneSteps = (r.log || []).filter((l) => l.status !== 'skipped').length;
      setRunProgress(r.status === 'done' ? 100 : Math.min(96, Math.round((doneSteps / Math.max(1, totalSteps)) * 100)));
      if (r.status === 'done' || r.status === 'failed' || r.status === 'cancelled') return r;
      if (Date.now() - start > 12 * 60 * 1000) throw new Error('The workflow is taking longer than expected. Refresh in a moment to see if it finished.');
      await new Promise((resolve) => setTimeout(resolve, 700));
    }
  };

  const runDraft = async () => {
    if (!canWrite) { toast.error('Your account has read-only access.'); return; }
    if (!draft || running || saving) return;
    if (!draft.nodes.length) { toast.error('Add at least one node before running.'); return; }
    setRunError('');
    let wf: WorkflowType | null = null;
    if (!draft.id || dirty) {
      wf = await saveDraft({ silent: true });
      if (!wf) return;
    } else {
      wf = workflows.find((w) => w.id === draft.id) || null;
      if (!wf) {
        wf = await saveDraft({ silent: true });
        if (!wf) return;
      }
    }
    if (!wf) { setRunError('Save the workflow before running it.'); return; }
    setRunning(true);
    setRun(null);
    setRunProgress(0);
    setRunTotal(draft.nodes.length);
    try {
      const { runId } = await api(`/api/workflows/${wf.id}/run`, { body: { projectId: activeProjectId || undefined } });
      const final = await pollRun(runId, draft.nodes.length);
      setLastRun(final);
      if (final.status === 'done') {
        toast.success('Workflow finished. Outputs are in the Asset Library.');
      } else if (final.status === 'failed') {
        const failed = [...(final.log || [])].reverse().find((l) => l.status === 'failed');
        setRunError(failed?.message || 'The workflow run failed.');
        toast.error('The workflow run failed.');
      }
      await loadWorkflows();
    } catch (e: any) {
      setRunError(e?.message || 'Could not start the workflow.');
      toast.error(e?.message || 'Could not start the workflow.');
    } finally {
      setRunning(false);
    }
  };

  const shownRun: WorkflowRun | null = run || lastRun;
  const nodeTitle = (id: string) => {
    const n = draft?.nodes.find((x) => x.id === id);
    return n ? (n.title || DEF_BY_TYPE[n.type]?.label || n.type) : 'Removed step';
  };

  const canRun = canWrite && Boolean(draft && draft.nodes.length) && !running && !saving;
  const validationHints = useMemo(() => {
    if (!draft) return [] as string[];
    const hints: string[] = [];
    if (!draft.nodes.length) hints.push('Add at least one node.');
    const sources = draft.nodes.filter((n) => !draft.edges.some((e) => e.to === n.id));
    const targets = draft.nodes.filter((n) => !draft.edges.some((e) => e.from === n.id));
    if (draft.nodes.length > 1 && sources.length > 1 && sources.some((s) => DEF_BY_TYPE[s.type]?.group !== 'Source' && DEF_BY_TYPE[s.type]?.group !== 'Create' && DEF_BY_TYPE[s.type]?.group !== 'Audio')) {
      hints.push('Some steps have no input connection. Connect them or they will run without an input asset.');
    }
    if (targets.every((t) => t.type !== 'export') && draft.nodes.length > 1) hints.push('Tip: end the flow with a “Publish to library” node to mark the final output.');
    return hints;
  }, [draft]);

  const addQ = addQuery.trim().toLowerCase();
  const addGroups = GROUPS.map((group) => ({
    group,
    defs: NODE_DEFS.filter((d) => d.group === group && (!addQ || `${d.label} ${d.desc} ${d.group} ${d.type}`.toLowerCase().includes(addQ))),
  })).filter((entry) => entry.defs.length > 0);

  // ---------- Render ----------

  return (
    <div className="page wf-page">
      <PageHeader
        eyebrow="AUTOMATE · WORKFLOW BUILDER"
        title="Workflow Builder"
        icon={<WorkflowIcon size={20} />}
        subtitle="Connect generators, audio tools, converters and exports into real automated pipelines. Every step runs locally on this computer and writes outputs to the Asset Library."
        actions={
          <>
            <Badge tone="green" dot>Local job queue</Badge>
            <button className="btn btn-primary" onClick={newWorkflow} disabled={!canWrite}><Plus size={15} />New workflow</button>
          </>
        }
      />

      {loadError && <InfoNote tone="red"><strong>Could not load workflows.</strong> {loadError} <button className="btn-link" onClick={() => window.location.reload()}>Reload</button></InfoNote>}
      {!canWrite && <InfoNote tone="amber">Your account is read-only. You can browse workflows and runs, but saving and running need editor access or higher.</InfoNote>}

      {loading ? (
        <div className="card"><div className="loading-block"><Spinner size={18} /><span>Loading workflows…</span></div></div>
      ) : (
        <div className="wf-layout">
          {/* ---------- Left: workflow list ---------- */}
          <aside className="studio-panel wf-list-panel">
            <div className="studio-panel-title"><span><Layers size={15} className="accent" style={{ verticalAlign: '-2px', marginRight: 6 }} />Workflows</span><span className="eyebrow">{templates.length + mine.length}</span></div>
            <div className="search-box"><Search size={14} /><input className="input input-sm" placeholder="Search workflows…" value={listQuery} onChange={(e) => setListQuery(e.target.value)} /></div>

            <div className="wf-list-scroll">
              <div className="wf-list-label"><Sparkles size={11} />STUDIO TEMPLATES <span>{templates.length}</span></div>
              {templatesShown.length === 0 && <div className="wf-list-empty">No templates match.</div>}
              {templatesShown.map((w) => {
                const active = draft && ((draft.fromTemplate && fromTemplateName === w.name) || draft.id === w.id);
                return (
                  <button key={w.id} type="button" className={cx('wf-list-item', active && 'active')} onClick={() => selectWorkflow(w)} title="Templates are read-only. Saving creates your own copy.">
                    <span className="wf-list-item-icon"><Sparkles size={13} /></span>
                    <span className="grow">
                      <span className="wf-list-item-name">{w.name}</span>
                      <span className="wf-list-item-sub">{w.nodes?.length || 0} steps{w.lastRun ? ` · last run ${w.lastRun.status}` : ''}</span>
                    </span>
                    {w.lastRun && <span className={`wf-dot wf-dot-${statusTone(w.lastRun.status)}`} title={`Last run: ${w.lastRun.status}`} />}
                  </button>
                );
              })}

              <div className="wf-list-label"><WorkflowIcon size={11} />MY WORKFLOWS <span>{mine.length}</span></div>
              {mineShown.length === 0 && (
                <div className="wf-list-empty">
                  {mine.length === 0 ? 'No saved workflows yet. Pick a template or start from a blank canvas.' : 'No workflows match your search.'}
                </div>
              )}
              {mineShown.map((w) => {
                const active = draft && draft.id === w.id;
                return (
                  <button key={w.id} type="button" className={cx('wf-list-item', active && 'active')} onClick={() => selectWorkflow(w)}>
                    <span className="wf-list-item-icon"><WorkflowIcon size={13} /></span>
                    <span className="grow">
                      <span className="wf-list-item-name">{w.name}</span>
                      <span className="wf-list-item-sub">{w.nodes?.length || 0} steps · edited {timeAgo(w.updated_at)}{w.lastRun ? ` · ${w.lastRun.status}` : ''}</span>
                    </span>
                    {w.lastRun && <span className={`wf-dot wf-dot-${statusTone(w.lastRun.status)}`} title={`Last run: ${w.lastRun.status}`} />}
                  </button>
                );
              })}
            </div>

            <InfoNote tone="neutral" icon={<Info size={14} />}>
              Templates are shared studio starting points. Select one and save to get your own editable copy.
            </InfoNote>
          </aside>

          {/* ---------- Center: builder + runs ---------- */}
          <section className="col gap-14 wf-center">
            {!draft ? (
              <div className="studio-stage">
                <EmptyState
                  icon={<WorkflowIcon size={24} />}
                  title="Build your first automated pipeline"
                  text="Pick a template on the left, or start from a blank canvas and add nodes for image generation, motion scenes, audio processing, GIFs, conversion and export."
                  action={<div className="row gap-8 wrap center"><button className="btn btn-primary" onClick={newWorkflow} disabled={!canWrite}><Plus size={15} />New workflow</button></div>}
                />
              </div>
            ) : (
              <>
                <div className="studio-panel wf-toolbar-panel">
                  <div className="wf-toolbar">
                    <div className="grow wf-name-wrap">
                      <input
                        className="input wf-name-input"
                        value={draft.name}
                        disabled={!canWrite}
                        onChange={(e) => { setDraft((d) => (d ? { ...d, name: e.target.value } : d)); setDirty(true); }}
                        placeholder="Workflow name"
                        aria-label="Workflow name"
                      />
                      <div className="wf-status-line">
                        {dirty ? <Badge tone="amber" dot>Unsaved changes</Badge> : draft.id ? <Badge tone="green" dot>Saved</Badge> : <Badge tone="blue" dot>New draft</Badge>}
                        {draft.fromTemplate && <Badge tone="purple">Template copy</Badge>}
                        <span className="mono-small">{draft.nodes.length} steps · {draft.edges.length} links</span>
                      </div>
                    </div>

                    <div className="row gap-6 wrap">
                      <div className="wf-add-wrap" ref={addMenuRef}>
                        <button className="btn" onClick={() => { setAddQuery(''); setAddOpen((v) => !v); }} disabled={!canWrite} aria-expanded={addOpen}>
                          <Plus size={15} />Add node<ChevronDown size={13} />
                        </button>
                        {addOpen && (
                          <div className="wf-add-menu">
                            <div className="wf-add-search">
                              <Search size={13} />
                              <input
                                className="input input-sm"
                                placeholder="Search steps by name or use…"
                                value={addQuery}
                                onChange={(e) => setAddQuery(e.target.value)}
                                aria-label="Search workflow steps"
                                autoFocus
                              />
                              {addQuery && <button type="button" className="btn btn-ghost btn-icon btn-sm" onClick={() => setAddQuery('')} aria-label="Clear step search" title="Clear search"><X size={12} /></button>}
                            </div>
                            {addGroups.length === 0 && <div className="wf-add-empty">No steps match “{addQuery.trim()}”. Try “image”, “audio”, “convert” or “export”.</div>}
                            {addGroups.map(({ group, defs }) => (
                              <div key={group} className="wf-add-group">
                                <div className="wf-add-group-label">{group}</div>
                                <div className="wf-add-grid">
                                  {defs.map((def) => {
                                    const Icon = def.icon;
                                    return (
                                      <button key={def.type} type="button" className="wf-add-item" onClick={() => addNode(def.type)} title={def.desc}>
                                        <span className={`wf-tone-${def.tone} wf-add-icon`}><Icon size={14} /></span>
                                        <span>{def.label}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                      <button className="btn" onClick={() => saveDraft()} disabled={!canWrite || saving || !dirty} title={!dirty ? 'No changes to save' : 'Save workflow'}>
                        {saving ? <Spinner size={14} /> : <Save size={15} />}Save
                      </button>
                      {draft.id && (
                        <button className="btn btn-ghost btn-icon" onClick={() => { const wf = workflows.find((w) => w.id === draft.id); if (wf) duplicateWorkflow(wf); }} disabled={!canWrite} title="Duplicate workflow" aria-label="Duplicate workflow"><Copy size={15} /></button>
                      )}
                      {draft.id && (
                        <button className="btn btn-ghost btn-icon" onClick={() => { const wf = workflows.find((w) => w.id === draft.id); if (wf) deleteWorkflow(wf); }} disabled={!canWrite} title="Delete workflow" aria-label="Delete workflow"><Trash2 size={15} /></button>
                      )}
                      <button className="btn btn-primary" onClick={runDraft} disabled={!canRun} title={dirty ? 'Saves, then runs the workflow' : 'Run workflow'}>
                        {running ? <Spinner size={14} /> : <Play size={15} />}{running ? 'Running…' : 'Run workflow'}
                      </button>
                    </div>
                  </div>
                  <div className="wf-pro-bar">
                    <div className="wf-pro-group">
                      <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={undo} disabled={!canUndo} title="Undo graph edit (Ctrl+Z)" aria-label="Undo graph edit"><Undo2 size={14} /></button>
                      <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={redo} disabled={!canRedo} title="Redo graph edit (Ctrl+Y or Ctrl+Shift+Z)" aria-label="Redo graph edit"><Redo2 size={14} /></button>
                      <span className="wf-pro-sep" aria-hidden="true" />
                      <button type="button" className={cx('btn btn-sm', snapGrid && 'btn-soft')} onClick={toggleSnapGrid} title="Snap node drags to the 24px grid" aria-pressed={snapGrid}><Magnet size={13} />Snap {snapGrid ? 'on' : 'off'}</button>
                      <button type="button" className="btn btn-sm" onClick={pasteNode} disabled={!canWrite || !clipboardReady} title="Paste copied step (Ctrl+V)" aria-label="Paste copied step"><ClipboardPaste size={13} />Paste</button>
                    </div>
                    <div className="wf-pro-group wf-pro-summary">
                      <span className="wf-pro-meta"><strong>{draft.nodes.length}</strong> steps · <strong>{draft.edges.length}</strong> links · {draft.nodes.length === 0 ? 'empty canvas' : validationHints.length ? `${validationHints.length} tip${validationHints.length === 1 ? '' : 's'}` : 'no tips'} · {shownRun ? `run ${shownRun.status}` : 'not run'}</span>
                      <button type="button" className="btn btn-sm" onClick={exportWorkflowJson} title="Download this workflow as JSON" aria-label="Export workflow JSON"><FileJson size={13} />Export JSON</button>
                      <button type="button" className="btn btn-sm" onClick={() => importRef.current?.click()} disabled={!canWrite} title="Import a workflow JSON file (validated)" aria-label="Import workflow JSON"><Upload size={13} />Import JSON</button>
                    </div>
                  </div>
                  {fromTemplateName && (
                    <InfoNote tone="blue" icon={<Sparkles size={14} />}>
                      Started from template <strong>{fromTemplateName}</strong>. Saving creates your own copy under “My workflows”. “Run workflow” saves the copy first, then runs it.
                    </InfoNote>
                  )}
                  {connectFrom && (
                    <div className="wf-connect-bar">
                      <span className="wf-connect-dot" />
                      <span>Connecting from <strong>{nodeTitle(connectFrom)}</strong>. Click the input port (left side) of the next step.</span>
                      <button className="btn btn-sm btn-ghost" onClick={() => setConnectFrom(null)}><X size={13} />Cancel</button>
                    </div>
                  )}
                </div>

                <div className="studio-panel wf-canvas-panel">
                  <div className="wf-canvas-scroll" ref={canvasRef}>
                    <div className="wf-canvas-viewport" style={{ width: CANVAS_W * zoom, height: CANVAS_H * zoom }}>
                    <div className="wf-canvas" style={{ width: CANVAS_W, height: CANVAS_H, transform: `scale(${zoom})`, transformOrigin: 'top left' }} onPointerDown={(e) => { if (e.target === e.currentTarget) { setSelectedNodeId(null); setSelectedEdge(null); } }}>
                      <svg className="wf-edges" width={CANVAS_W} height={CANVAS_H} viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`} aria-hidden>
                        {draft.edges.map((edge, i) => {
                          const from = draft.nodes.find((n) => n.id === edge.from);
                          const to = draft.nodes.find((n) => n.id === edge.to);
                          if (!from || !to) return null;
                          const x1 = from.x + NODE_W;
                          const y1 = from.y + PORT_Y;
                          const x2 = to.x;
                          const y2 = to.y + PORT_Y;
                          const mx = (x1 + x2) / 2;
                          const my = (y1 + y2) / 2;
                          const active = selectedEdge === i;
                          return (
                            <g key={`${edge.from}-${edge.to}-${i}`}>
                              <path d={edgePath(x1, y1, x2, y2)} className={cx('wf-edge-line', active && 'active')} />
                              <path d={edgePath(x1, y1, x2, y2)} className="wf-edge-hit" onClick={(e) => { e.stopPropagation(); setSelectedEdge(i); setSelectedNodeId(null); }} />
                              <g className="wf-edge-x" transform={`translate(${mx}, ${my})`} onClick={(e) => { e.stopPropagation(); if (canWrite) removeEdge(i); }} role="button" aria-label={`Remove connection from ${nodeTitle(edge.from)} to ${nodeTitle(edge.to)}`}>
                                <circle r="10" />
                                <path d="M -3.5 -3.5 L 3.5 3.5 M 3.5 -3.5 L -3.5 3.5" />
                              </g>
                            </g>
                          );
                        })}
                      </svg>

                      {draft.nodes.length === 0 && (
                        <div className="wf-canvas-empty">
                          <div className="wf-canvas-empty-card">
                            <Plus size={20} className="accent" />
                            <strong>Blank canvas</strong>
                            <span>Use “Add node” to place your first step. Click an output port (right), then an input port (left), to connect steps.</span>
                          </div>
                        </div>
                      )}

                      {draft.nodes.map((node) => {
                        const def = DEF_BY_TYPE[node.type] || NODE_DEFS[0];
                        const Icon = def.icon;
                        const selected = selectedNodeId === node.id;
                        const isSource = connectFrom === node.id;
                        const hasOut = draft.edges.some((e) => e.from === node.id);
                        const hasIn = draft.edges.some((e) => e.to === node.id);
                        return (
                          <div
                            key={node.id}
                            className={cx('wf-node', selected && 'selected', isSource && 'connecting', `wf-node-${def.tone}`)}
                            style={{ left: node.x, top: node.y, width: NODE_W }}
                            onPointerDown={(e) => onNodePointerDown(e, node)}
                          >
                            <button type="button" className={cx('wf-port wf-port-in', hasIn && 'linked', connectFrom && 'ready')} onClick={(e) => { e.stopPropagation(); onInputPort(node.id); }} title="Input port — click after choosing an output port" aria-label={`Input port for ${node.title || def.label}`} />
                            <div className="wf-node-head">
                              <span className={`wf-node-icon wf-tone-${def.tone}`}><Icon size={13} /></span>
                              <span className="wf-node-title">{node.title || def.label}</span>
                            </div>
                            <div className="wf-node-body">{nodeSummary(node)}</div>
                            <div className="wf-node-foot"><span className="wf-node-type">{def.label}</span></div>
                            <button type="button" className={cx('wf-port wf-port-out', hasOut && 'linked', isSource && 'active')} onClick={(e) => { e.stopPropagation(); onOutputPort(node.id); }} title={isSource ? 'Connecting from this step — click to cancel' : 'Output port — click, then click the next step’s input port'} aria-label={`Output port for ${node.title || def.label}`} />
                          </div>
                        );
                      })}
                    </div>
                    </div>
                  </div>
                  <div className="wf-canvas-foot">
                    <span><ArrowRight size={12} /> Drag nodes to move them{snapGrid ? ' on the 24px grid' : ''}. Ctrl+Z undo · Ctrl+C / Ctrl+V copy step · Delete removes the selected step or link. Save stores the workflow.</span>
                    <div className="wf-zoom-bar">
                      <button type="button" className="wf-zoom-btn" onClick={() => stepZoom(-1)} title="Zoom out" aria-label="Zoom out"><ZoomOut size={13} /></button>
                      <button type="button" className="wf-zoom-pct" onClick={resetZoom} title="Reset zoom to 100%">{Math.round(zoom * 100)}%</button>
                      <button type="button" className="wf-zoom-btn" onClick={() => stepZoom(1)} title="Zoom in" aria-label="Zoom in"><ZoomIn size={13} /></button>
                      <button type="button" className="wf-zoom-btn" onClick={fitView} title="Fit graph to view" aria-label="Fit graph to view"><Scan size={13} /></button>
                      <span className="mono-small wf-canvas-size">CANVAS {CANVAS_W} × {CANVAS_H}</span>
                    </div>
                  </div>
                </div>

                {/* Run panel */}
                <div className="studio-panel wf-run-panel">
                  <div className="studio-panel-title">
                    <span><History size={15} className="accent" style={{ verticalAlign: '-2px', marginRight: 6 }} />Run monitor</span>
                    <div className="row gap-6">
                      {activeProject && <Badge tone="neutral">Project: {activeProject.name}</Badge>}
                      {shownRun && <Badge tone={statusTone(shownRun.status)} dot>{shownRun.status}</Badge>}
                      {running && <Badge tone="blue" dot>Live</Badge>}
                    </div>
                  </div>
                  {running && (
                    <div className="col gap-6">
                      <ProgressBar value={runProgress} showLabel />
                      <div className="muted fs-12">
                        Executing step {Math.min(runTotal, (run?.log || []).filter((l) => l.status !== 'skipped').length + 1)} of {runTotal}… Each step runs on the local queue. You can keep working in other tabs while it finishes.
                      </div>
                    </div>
                  )}
                  {runError && <div className="inline-error"><AlertTriangle size={14} /><span>{runError}</span></div>}
                  {shownRun && shownRun.status === 'failed' && !runError && (
                    <div className="inline-error"><AlertTriangle size={14} /><span>{[...(shownRun.log || [])].reverse().find((l) => l.status === 'failed')?.message || 'The last run failed.'}</span></div>
                  )}
                  {!shownRun && !running && (
                    <div className="muted fs-12 lh-16">
                      No run yet. Click <strong>Run workflow</strong> to execute this graph. A workflow is saved automatically before it runs. Each step’s output lands in the Asset Library and appears below.
                    </div>
                  )}
                  {shownRun && (shownRun.log || []).length > 0 && (
                    <div className="wf-log">
                      {(shownRun.log || []).map((entry, i) => {
                        const asset = entry.asset as unknown as Asset | undefined;
                        return (
                          <div key={`${entry.nodeId}-${i}`} className={`wf-log-item wf-log-${entry.status}`}>
                            <span className="wf-log-icon">
                              {entry.status === 'done' ? <CheckCircle2 size={15} /> : entry.status === 'failed' ? <XCircle size={15} /> : entry.status === 'skipped' || entry.status === 'stopped' ? <MinusCircle size={15} /> : <Clock size={15} />}
                            </span>
                            <div className="grow">
                              <div className="wf-log-head">
                                <strong>{i + 1}. {nodeTitle(entry.nodeId) !== 'Removed step' ? nodeTitle(entry.nodeId) : entry.title}</strong>
                                <Badge tone={statusTone(entry.status) === 'neutral' ? 'neutral' : statusTone(entry.status)}>{entry.status}</Badge>
                              </div>
                              <div className="wf-log-msg">{entry.message}</div>
                            </div>
                            {asset && asset.id && (
                              <a className="wf-log-asset" href={asset.fileUrl} target="_blank" rel="noreferrer" title={`Open ${asset.name}`}>
                                <AssetThumb asset={asset} className="wf-log-thumb" />
                                <span className="truncate">{asset.name}</span>
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {running && run && (run.log || []).length === 0 && (
                    <div className="wf-run-waiting"><Spinner size={14} /><span>Queued on the local worker. The first step starts in a moment…</span></div>
                  )}
                  {shownRun && (shownRun.log || []).some((l) => l.status === 'done' && l.asset) && (
                    <div className="wf-run-foot muted fs-12">Outputs are saved in the Asset Library and tagged “workflow”. Open the Asset Library to download, edit or send them to a studio.</div>
                  )}
                </div>
              </>
            )}
          </section>

          {/* ---------- Right: properties ---------- */}
          <aside className="studio-panel wf-props">
            {draft && selectedNode ? (
              <>
                <div className="studio-panel-title">
                  <span className="wf-props-title">
                    {(() => {
                      const Def = DEF_BY_TYPE[selectedNode.type] || NODE_DEFS[0];
                      const Icon = Def.icon;
                      return <span className={`wf-node-icon wf-tone-${Def.tone}`}><Icon size={13} /></span>;
                    })()}
                    Step settings
                  </span>
                  <div className="row gap-4">
                    <button className="btn btn-sm btn-ghost btn-icon" onClick={() => copyNode(selectedNode)} title="Copy step (Ctrl+C)" aria-label="Copy step"><ClipboardCopy size={13} /></button>
                    <button className="btn btn-sm btn-ghost btn-icon" onClick={() => duplicateNode(selectedNode)} disabled={!canWrite} title="Duplicate step (Ctrl+D)" aria-label="Duplicate step"><Copy size={13} /></button>
                    <button className="btn btn-sm btn-ghost btn-icon" onClick={() => deleteNode(selectedNode.id)} disabled={!canWrite} title="Delete step (Delete)" aria-label="Delete step"><Trash2 size={13} /></button>
                  </div>
                </div>
                <div className="wf-props-type">{DEF_BY_TYPE[selectedNode.type]?.desc || selectedNode.type}</div>

                {canWrite ? (
                  <>
                    <TextField label="Step name" value={selectedNode.title || ''} onChange={(v) => renameNode(selectedNode.id, v.slice(0, 60))} placeholder={DEF_BY_TYPE[selectedNode.type]?.label} />
                    <NodeConfigForm
                      node={selectedNode}
                      canWrite={canWrite}
                      onConfig={updateNodeConfig}
                      onParam={updateNodeParam}
                      onPickAsset={() => setPickerOpen(true)}
                      onClearAsset={() => updateNodeConfig(selectedNode.id, 'assetId', '')}
                    />
                  </>
                ) : (
                  <NodeConfigReadOnly node={selectedNode} />
                )}

                <div className="divider" />
                <div className="wf-conn-list">
                  <div className="label">CONNECTIONS</div>
                  <div className="muted fs-12">Comes after: {draft.edges.filter((e) => e.to === selectedNode.id).map((e) => nodeTitle(e.from)).join(', ') || 'nothing yet'}</div>
                  <div className="muted fs-12">Feeds into: {draft.edges.filter((e) => e.from === selectedNode.id).map((e) => nodeTitle(e.to)).join(', ') || 'nothing yet'}</div>
                  {canWrite && (
                    <button className={cx('btn btn-sm', connectFrom === selectedNode.id ? 'btn-soft' : '')} onClick={() => onOutputPort(selectedNode.id)}>
                      <ArrowRight size={13} />{connectFrom === selectedNode.id ? 'Cancel connecting' : 'Connect to next step…'}
                    </button>
                  )}
                  {connectFrom === selectedNode.id && <div className="field-hint">Now click the input port (left side) of the step that should run next.</div>}
                </div>
              </>
            ) : draft && selectedEdge !== null && draft.edges[selectedEdge] ? (
              <>
                <div className="studio-panel-title"><span>Connection</span><Badge tone="green">Link</Badge></div>
                <div className="wf-edge-card">
                  <div className="wf-edge-endpoint"><span className="label">FROM</span><strong>{nodeTitle(draft.edges[selectedEdge].from)}</strong></div>
                  <ArrowRight size={16} className="accent" />
                  <div className="wf-edge-endpoint"><span className="label">TO</span><strong>{nodeTitle(draft.edges[selectedEdge].to)}</strong></div>
                </div>
                <button className="btn btn-danger" onClick={() => removeEdge(selectedEdge)} disabled={!canWrite}><Trash2 size={14} />Remove connection</button>
                <div className="field-hint">The output asset of “{nodeTitle(draft.edges[selectedEdge].from)}” passes to “{nodeTitle(draft.edges[selectedEdge].to)}”.</div>
              </>
            ) : draft ? (
              <>
                <div className="studio-panel-title"><span><Pencil size={14} className="accent" style={{ verticalAlign: '-2px', marginRight: 6 }} />Workflow settings</span></div>
                <label className="field">
                  <span className="label">DESCRIPTION</span>
                  <textarea className="textarea wf-textarea" rows={3} value={draft.description || ''} disabled={!canWrite} placeholder="What does this pipeline produce?" onChange={(e) => { setDraft((d) => (d ? { ...d, description: e.target.value } : d)); setDirty(true); }} />
                </label>
                <div className="wf-kv-list">
                  <div className="kv"><span>Steps</span><span>{draft.nodes.length}</span></div>
                  <div className="kv"><span>Connections</span><span>{draft.edges.length}</span></div>
                  <div className="kv"><span>Status</span><span>{draft.id ? 'Saved workflow' : 'Not saved yet'}</span></div>
                  <div className="kv"><span>History</span><span>{historyRef.current.past.length} undo · {historyRef.current.future.length} redo</span></div>
                  <div className="kv"><span>Last run</span><span>{shownRun ? shownRun.status : 'Not run yet'}</span></div>
                  <div className="kv"><span>Runs on</span><span>Local worker queue</span></div>
                  <div className="kv"><span>Output</span><span>Asset Library</span></div>
                </div>
                {validationHints.length > 0 && (
                  <InfoNote tone="amber" icon={<Info size={14} />}>
                    <strong>Before you run</strong>
                    <ul className="wf-hint-list">{validationHints.map((h, i) => <li key={i}>{h}</li>)}</ul>
                  </InfoNote>
                )}
                <InfoNote tone="neutral" icon={<Info size={14} />}>
                  Select a step to edit its settings. Nodes run in connection order. If the graph has a loop, the run stops with an error before any step starts.
                </InfoNote>
              </>
            ) : (
              <div className="muted fs-12">Select a workflow to see its settings.</div>
            )}
          </aside>
        </div>
      )}

      <input ref={importRef} type="file" accept=".json,application/json" hidden onChange={(e) => { importWorkflowJson(e.target.files?.[0]); }} />

      <AssetPicker
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        kinds={['image', 'video', 'audio', 'gif']}
        title="Choose the start asset"
        projectId={activeProjectId || null}
        onPick={(picked) => {
          const a = picked[0];
          if (a && selectedNode) {
            updateNodeConfig(selectedNode.id, 'assetId', a.id);
            updateNodeConfig(selectedNode.id, 'assetName', a.name);
          }
        }}
      />
    </div>
  );
}

// ---------- Config form ----------

function NodeConfigForm({
  node, canWrite, onConfig, onParam, onPickAsset, onClearAsset,
}: {
  node: WorkflowNode;
  canWrite: boolean;
  onConfig: (nodeId: string, key: string, value: any) => void;
  onParam: (nodeId: string, key: string, value: any) => void;
  onPickAsset: () => void;
  onClearAsset: () => void;
}) {
  const c = node.config || {};
  const p = c.params || {};
  const id = node.id;

  switch (node.type) {
    case 'input':
      return (
        <>
          <div className="field">
            <span className="label">START ASSET</span>
            {c.assetId ? (
              <div className="wf-asset-chip">
                <div className="grow">
                  <div className="fw-550 fs-13 truncate">{c.assetName || 'Selected asset'}</div>
                  <div className="mono-small">ID …{String(c.assetId).slice(-8)}</div>
                </div>
                <button className="btn btn-sm" onClick={onPickAsset} disabled={!canWrite}>Change</button>
                <button className="btn btn-sm btn-ghost btn-icon" onClick={onClearAsset} disabled={!canWrite} title="Clear asset" aria-label="Clear asset"><X size={13} /></button>
              </div>
            ) : (
              <button className="btn btn-soft" onClick={onPickAsset} disabled={!canWrite}><FileImage size={15} />Choose from library</button>
            )}
            <span className="field-hint">Pick any image, video, audio or GIF from the Asset Library. Downstream steps check the media kind they need.</span>
          </div>
        </>
      );
    case 'generate_image':
      return (
        <>
          <TextField label="PROMPT" textarea rows={4} value={c.prompt || ''} onChange={(v) => onConfig(id, 'prompt', v)} placeholder="Wasteland ranger on a ridge above a ruined neon city, embers in the air" hint="Rendered by the local procedural art engine. No model download needed." />
          <SelectField label="STYLE" value={c.style || 'Cinematic'} onChange={(v) => onConfig(id, 'style', v)} options={IMAGE_STYLES.map((s) => ({ value: s, label: s }))} />
          <div className="form-grid">
            <NumField label="WIDTH" value={c.width ?? 1024} min={256} max={2048} step={64} onChange={(v) => onConfig(id, 'width', v)} />
            <NumField label="HEIGHT" value={c.height ?? 1024} min={256} max={2048} step={64} onChange={(v) => onConfig(id, 'height', v)} />
          </div>
          <div className="form-grid">
            <SelectField label="FORMAT" value={c.format || 'png'} onChange={(v) => onConfig(id, 'format', v)} options={[{ value: 'png', label: 'PNG' }, { value: 'jpeg', label: 'JPEG' }, { value: 'webp', label: 'WebP' }]} />
            <label className="field">
              <span className="label">SEED</span>
              <input className="input input-sm" value={c.seed ?? ''} placeholder="Random" onChange={(e) => onConfig(id, 'seed', e.target.value)} />
            </label>
          </div>
          <CheckField label="Show style title on the artwork" checked={c.showTitle !== false} onChange={(v) => onConfig(id, 'showTitle', v)} />
        </>
      );
    case 'motion_video':
      return (
        <>
          <TextField label="SCENE PROMPT" textarea rows={4} value={c.prompt || ''} onChange={(v) => onConfig(id, 'prompt', v)} placeholder="Neon ranger walking through a rainy cyberpunk alley" hint="Rendered by the procedural MODUS Motion Engine with real camera motion." />
          <SelectField label="STYLE" value={c.style || 'Cinematic'} onChange={(v) => onConfig(id, 'style', v)} options={IMAGE_STYLES.map((s) => ({ value: s, label: s }))} />
          <div className="form-grid">
            <SelectField label="ASPECT" value={c.aspect || '16:9'} onChange={(v) => onConfig(id, 'aspect', v)} options={[{ value: '16:9', label: '16:9 Landscape' }, { value: '9:16', label: '9:16 Vertical' }, { value: '1:1', label: '1:1 Square' }]} />
            <NumField label="DURATION" value={c.duration ?? 4} min={1} max={15} step={1} suffix="s" onChange={(v) => onConfig(id, 'duration', v)} />
          </div>
          <SelectField label="CAMERA MOTION" value={c.motion || 'zoom-in'} onChange={(v) => onConfig(id, 'motion', v)} options={MOTIONS} />
          <label className="field">
            <span className="label">SEED</span>
            <input className="input input-sm" value={c.seed ?? ''} placeholder="Random" onChange={(e) => onConfig(id, 'seed', e.target.value)} />
          </label>
        </>
      );
    case 'upscale':
      return (
        <>
          <NumField label="UPSCALE FACTOR" value={c.factor ?? 2} min={1.5} max={4} step={0.5} suffix="×" onChange={(v) => onConfig(id, 'factor', v)} />
          <div className="field-hint">Sharp Lanczos upscaling with a light sharpen pass. Runs on the local CPU and needs no AI model. Accepts the connected image asset.</div>
        </>
      );
    case 'convert':
      return (
        <>
          <SelectField label="TARGET FORMAT" value={c.target || 'webp'} onChange={(v) => onConfig(id, 'target', v)} options={CONVERT_TARGETS.map((t) => ({ value: t, label: `.${t}` }))} hint="The converter picks the right path from the input type: FFmpeg for video/audio, Sharp for images, SRT/VTT parsing for subtitles." />
          {['mp4', 'webm', 'mov'].includes(c.target) && (
            <NumField label="MAX WIDTH (OPTIONAL)" value={p.maxWidth ?? ''} min={0} max={3840} step={10} suffix="px" onChange={(v) => onParam(id, 'maxWidth', v || undefined)} />
          )}
          {['jpg', 'webp', 'avif'].includes(c.target) && (
            <NumField label="QUALITY" value={p.quality ?? 90} min={30} max={100} step={1} onChange={(v) => onParam(id, 'quality', v)} />
          )}
          {['mp3', 'ogg'].includes(c.target) && (
            <SelectField label="BITRATE" value={String(p.bitrate || '256k')} onChange={(v) => onParam(id, 'bitrate', v)} options={[{ value: '128k', label: '128 kbps' }, { value: '192k', label: '192 kbps' }, { value: '256k', label: '256 kbps' }, { value: '320k', label: '320 kbps' }]} />
          )}
          {c.target === 'gif' && (
            <div className="form-grid">
              <NumField label="FPS" value={p.fps ?? 12} min={4} max={30} step={1} onChange={(v) => onParam(id, 'fps', v)} />
              <NumField label="MAX WIDTH" value={p.maxWidth ?? 560} min={120} max={960} step={20} suffix="px" onChange={(v) => onParam(id, 'maxWidth', v)} />
            </div>
          )}
        </>
      );
    case 'gif':
      return (
        <>
          <div className="form-grid">
            <NumField label="FPS" value={c.fps ?? 14} min={4} max={30} step={1} onChange={(v) => onConfig(id, 'fps', v)} />
            <NumField label="WIDTH" value={c.width ?? 560} min={120} max={960} step={20} suffix="px" onChange={(v) => onConfig(id, 'width', v)} />
          </div>
          <div className="form-grid">
            <SelectField label="LOOP" value={String(c.loop ?? 0)} onChange={(v) => onConfig(id, 'loop', Number(v))} options={[{ value: '0', label: 'Loop forever' }, { value: '1', label: 'Play once' }, { value: '2', label: 'Play twice' }]} />
            <div className="col gap-6" style={{ justifyContent: 'flex-end', paddingBottom: 8 }}>
              <CheckField label="Reverse" checked={Boolean(c.reverse)} onChange={(v) => onConfig(id, 'reverse', v)} />
              <CheckField label="Boomerang" checked={Boolean(c.boomerang)} onChange={(v) => onConfig(id, 'boomerang', v)} />
            </div>
          </div>
          <div className="field-hint">Two-pass palette GIF from a connected video, image or GIF. Reverse and boomerang work on video inputs.</div>
        </>
      );
    case 'audio_fx':
      return (
        <>
          <SelectField label="EFFECT" value={c.op || 'normalize'} onChange={(v) => onConfig(id, 'op', v)} options={AUDIO_OPS} hint="Applied with FFmpeg audio filters on the connected audio asset." />
          {(c.op === 'speed') && <NumField label="SPEED FACTOR" value={p.factor ?? 1.25} min={0.5} max={2} step={0.05} suffix="×" onChange={(v) => onParam(id, 'factor', v)} />}
          {(c.op === 'pitch') && <NumField label="SEMITONES" value={p.semitones ?? 2} min={-12} max={12} step={1} suffix="st" onChange={(v) => onParam(id, 'semitones', v)} />}
          {(c.op === 'tone') && (
            <div className="form-grid">
              <NumField label="BASS GAIN" value={p.bass ?? 5} min={-15} max={15} step={1} suffix="dB" onChange={(v) => onParam(id, 'bass', v)} />
              <NumField label="TREBLE GAIN" value={p.treble ?? 2} min={-15} max={15} step={1} suffix="dB" onChange={(v) => onParam(id, 'treble', v)} />
            </div>
          )}
          {(c.op === 'trim') && (
            <div className="form-grid">
              <NumField label="START" value={p.start ?? 0} min={0} max={3600} step={0.1} suffix="s" onChange={(v) => onParam(id, 'start', v)} />
              <NumField label="END" value={p.end ?? 10} min={0.1} max={3600} step={0.1} suffix="s" onChange={(v) => onParam(id, 'end', v)} />
            </div>
          )}
          {(c.op === 'fade') && (
            <div className="form-grid">
              <NumField label="FADE IN" value={p.fadeIn ?? 0.8} min={0} max={10} step={0.1} suffix="s" onChange={(v) => onParam(id, 'fadeIn', v)} />
              <NumField label="FADE OUT" value={p.fadeOut ?? 1.5} min={0} max={10} step={0.1} suffix="s" onChange={(v) => onParam(id, 'fadeOut', v)} />
            </div>
          )}
        </>
      );
    case 'sfx':
      return (
        <>
          <SelectField label="PRESET" value={c.preset || 'whoosh'} onChange={(v) => onConfig(id, 'preset', v)} options={SFX_PRESETS.map((s) => ({ value: s, label: s.charAt(0).toUpperCase() + s.slice(1) }))} hint="Synthesized fresh with FFmpeg — no samples or downloads." />
          <NumField label="DURATION" value={c.duration ?? 2} min={0.5} max={15} step={0.5} suffix="s" onChange={(v) => onConfig(id, 'duration', v)} />
        </>
      );
    case 'condition':
      return (
        <>
          <SelectField label="REQUIRED MEDIA KIND" value={c.kind || 'any'} onChange={(v) => onConfig(id, 'kind', v)} options={CONDITION_KINDS.map((k) => ({ value: k, label: k === 'any' ? 'Any asset' : k }))} hint="If the incoming asset does not match, the rest of the flow is skipped and logged as stopped." />
        </>
      );
    case 'export':
      return (
        <>
          <div className="field-hint">Marks the connected asset as final output. It is already saved in the library with the “workflow” tag; this step records it in the run log and returns it as the workflow result.</div>
        </>
      );
    default:
      return <div className="muted fs-12">This node type has no editable settings.</div>;
  }
}

function NodeConfigReadOnly({ node }: { node: WorkflowNode }) {
  const entries = Object.entries(node.config || {}).filter(([key, v]) => key !== 'params' && v !== '' && v !== undefined && v !== null);
  const params = Object.entries((node.config || {}).params || {});
  return (
    <div className="wf-kv-list">
      {entries.length === 0 && params.length === 0 && <div className="muted fs-12">No settings yet.</div>}
      {entries.map(([k, v]) => <div className="kv" key={k}><span>{k}</span><span>{typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)}</span></div>)}
      {params.map(([k, v]) => <div className="kv" key={`p-${k}`}><span>{k}</span><span>{String(v)}</span></div>)}
    </div>
  );
}
