import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  PenTool, Save, History, LayoutTemplate, CheckCircle2, CloudOff, Loader2, Image as ImageIcon, Sparkles, Info, Layers,
  Frame, Camera, Palette, Trash2, RotateCcw, Plus, X, Paintbrush, Type, FileText,
} from 'lucide-react';
import { PageHeader, Badge, InfoNote, Spinner, cx } from '../components/ui';
import LayerEditor, { DESIGN_TEMPLATES, makeBlankDoc, makeStarterDoc, type EditorDoc, type EditorLayer, type LayerEditorHandle } from '../components/LayerEditor';
import { api, timeAgo } from '../lib/api';
import { useToast, useWorkspace } from '../lib/store';
import '../styles/visual.css';
import '../styles/pro-design.css';

type ProTab = 'format' | 'snapshots' | 'palette' | 'document';
type DesignSnapshot = { id: string; name: string; at: string; doc: EditorDoc };
type PaletteTarget = 'all' | 'selected' | 'text' | 'shape';
type TextCheck = { id: string; name: string; ratio: number; large: boolean; pass: boolean; fg: string; bg: string };
type DocInfo = {
  name: string; width: number; height: number; layerCount: number; textCount: number; shapeCount: number; imageCount: number;
  layersMeta: { id: string; name: string; type: EditorLayer['type'] }[];
  checks: TextCheck[];
};

const PRO_TABS: { id: ProTab; label: string; icon: any }[] = [
  { id: 'format', label: 'Canvas format', icon: Frame },
  { id: 'snapshots', label: 'Snapshots', icon: Camera },
  { id: 'palette', label: 'Brand palette', icon: Palette },
  { id: 'document', label: 'Document', icon: FileText },
];

const PALETTE_KEY = 'modus.design.palette.v1';
const DEFAULT_PALETTE = ['#ff2333', '#ffffff', '#0d0d0d', '#ffb347', '#57d5ff'];
const SNAPSHOT_LIMIT = 12;
const snapshotKey = (pid: string) => `modus.design.snapshots.${pid || 'draft'}`;
const cloneDoc = (doc: EditorDoc): EditorDoc => JSON.parse(JSON.stringify(doc));

function readSnapshots(key: string): DesignSnapshot[] {
  try {
    const raw = localStorage.getItem(key);
    const arr = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return [];
    return arr.filter((s: any) => s && typeof s.id === 'string' && s.doc && Array.isArray(s.doc.layers));
  } catch {
    return [];
  }
}

function readPalette(): string[] {
  try {
    const raw = localStorage.getItem(PALETTE_KEY);
    const arr = raw ? JSON.parse(raw) : null;
    if (Array.isArray(arr)) {
      const clean = arr.filter((c: any) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c));
      if (clean.length) return clean;
    }
  } catch { /* ignore storage errors */ }
  return [...DEFAULT_PALETTE];
}

function hexToRgb(hex?: string): [number, number, number] | null {
  if (!hex) return null;
  let h = hex.trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function normHex(hex: string | undefined, fallback: string): string {
  const rgb = hexToRgb(hex);
  return rgb ? `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}` : fallback;
}

function luminance(hex: string): number {
  const rgb = hexToRgb(hex) || [10, 10, 10];
  const lin = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

function mixHex(a: string, b: string): string {
  const A = hexToRgb(a) || [10, 10, 10];
  const B = hexToRgb(b) || [10, 10, 10];
  return `#${A.map((v, i) => Math.round((v + B[i]) / 2).toString(16).padStart(2, '0')).join('')}`;
}

function rectsOverlap(a: EditorLayer, b: EditorLayer): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

// Approximate the backdrop directly below a text layer: its own background
// when enabled, else the nearest overlapping solid/gradient layer below it.
function estimateBackdrop(layer: EditorLayer, doc: EditorDoc): string {
  const fallback = '#0a0a0a';
  if (layer.bgEnabled) return normHex(layer.bgColor, fallback);
  const idx = doc.layers.findIndex((l) => l.id === layer.id);
  for (let i = idx - 1; i >= 0; i--) {
    const l = doc.layers[i];
    if (!l.visible) continue;
    if (l.type === 'background') {
      if (l.bgType === 'solid' || !l.bgType) return normHex(l.color1, fallback);
      if (l.bgType === 'gradient') return mixHex(normHex(l.color1, '#101010'), normHex(l.color2, '#050505'));
      continue;
    }
    if (l.type === 'shape' && l.shape !== 'line' && l.fill && rectsOverlap(layer, l)) {
      const alpha = Number.isFinite(Number(l.opacity)) ? Number(l.opacity) : 1;
      if (alpha >= 0.5) return normHex(l.fill, fallback);
    }
  }
  return fallback;
}

function buildDocInfo(doc: EditorDoc | null | undefined): DocInfo {
  const layers = Array.isArray(doc?.layers) ? doc.layers : [];
  const layersMeta = layers.map((l) => ({ id: l.id, name: l.name || 'Layer', type: l.type }));
  const checks: TextCheck[] = layers.filter((l) => l.type === 'text').map((l) => {
    const fg = normHex(l.color, '#ffffff');
    const bg = estimateBackdrop(l, doc as EditorDoc);
    const ratio = contrastRatio(fg, bg);
    const size = Number(l.fontSize) || 16;
    const large = size >= 48 || ((Number(l.fontWeight) || 400) >= 700 && size >= 32);
    return { id: l.id, name: l.name || 'Text layer', ratio: Math.round(ratio * 10) / 10, large, pass: ratio >= (large ? 3 : 4.5), fg, bg };
  });
  return {
    name: doc?.name || 'Untitled design',
    width: Math.round(Number(doc?.width) || 0),
    height: Math.round(Number(doc?.height) || 0),
    layersMeta,
    layerCount: layers.length,
    textCount: checks.length,
    shapeCount: layers.filter((l) => l.type === 'shape').length,
    imageCount: layers.filter((l) => l.type === 'image' || l.type === 'paint').length,
    checks,
  };
}

// Resize a design to another format without replacing its content: positions
// and sizes scale with the canvas, text sizes scale by the geometric mean.
function scaleDocument(doc: EditorDoc, targetW: number, targetH: number): EditorDoc {
  const sw = Math.max(1, Number(doc.width) || 1);
  const sh = Math.max(1, Number(doc.height) || 1);
  const tw = Math.max(16, Math.round(targetW));
  const th = Math.max(16, Math.round(targetH));
  const sx = tw / sw;
  const sy = th / sh;
  const fontScale = Math.sqrt(sx * sy);
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const layers: EditorLayer[] = (doc.layers || []).map((l) => {
    if (l.type === 'background') return { ...l, x: 0, y: 0, width: tw, height: th };
    const next: EditorLayer = {
      ...l,
      x: r2((Number(l.x) || 0) * sx),
      y: r2((Number(l.y) || 0) * sy),
      width: Math.max(1, r2((Number(l.width) || 1) * sx)),
      height: Math.max(1, r2((Number(l.height) || 1) * sy)),
    };
    if (l.type === 'text') {
      next.fontSize = Math.max(4, r2((Number(l.fontSize) || 16) * fontScale));
      if (l.strokeWidth) next.strokeWidth = Math.max(0, r2(l.strokeWidth * fontScale));
      if (l.letterSpacing) next.letterSpacing = r2(l.letterSpacing * fontScale);
      if (l.bgPadding) next.bgPadding = Math.max(0, r2(l.bgPadding * fontScale));
    }
    if (l.type === 'shape' && l.radius) next.radius = Math.max(0, r2(l.radius * Math.min(sx, sy)));
    if (l.layerStrokeEnabled && l.layerStrokeWidth) next.layerStrokeWidth = Math.max(0, r2(l.layerStrokeWidth * fontScale));
    if (l.shadowEnabled) {
      if (l.shadowBlur) next.shadowBlur = r2(l.shadowBlur * fontScale);
      if (l.shadowOffsetX) next.shadowOffsetX = r2(l.shadowOffsetX * sx);
      if (l.shadowOffsetY) next.shadowOffsetY = r2(l.shadowOffsetY * sy);
    }
    if (l.outGlowEnabled && l.outGlowBlur) next.outGlowBlur = r2(l.outGlowBlur * fontScale);
    return next;
  });
  return { ...doc, width: tw, height: th, layers, selectedId: null };
}

export default function DesignStudio() {
  const [params] = useSearchParams();
  const toast = useToast();
  const { activeProjectId, refreshProjects } = useWorkspace();
  const projectParam = params.get('project') || '';
  const assetParam = params.get('asset') || '';
  const effectiveProjectId = projectParam || activeProjectId || '';
  const editorRef = useRef<LayerEditorHandle>(null);
  const readyRef = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const studioMetaRef = useRef<Record<string, any>>({});
  const docRef = useRef<EditorDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [projectName, setProjectName] = useState('');
  const [activeTemplate, setActiveTemplate] = useState('youtube');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'local' | 'error'>('idle');
  const [savedAt, setSavedAt] = useState<string>('');
  const [versionBusy, setVersionBusy] = useState(false);

  // Pro tools state
  const [proTab, setProTab] = useState<ProTab>('format');
  const [docInfo, setDocInfo] = useState<DocInfo>(() => buildDocInfo(null));
  const [convertTarget, setConvertTarget] = useState('');
  const [snapshots, setSnapshots] = useState<DesignSnapshot[]>([]);
  const [snapshotName, setSnapshotName] = useState('');
  const [palette, setPalette] = useState<string[]>(() => readPalette());
  const [newColor, setNewColor] = useState('#ff2333');
  const [paletteTarget, setPaletteTarget] = useState<PaletteTarget>('all');
  const [layerPick, setLayerPick] = useState('');
  const [layerName, setLayerName] = useState('');

  const saveNow = useCallback(async (doc: EditorDoc) => {
    const pid = effectiveProjectId;
    try { localStorage.setItem(`modus.design.${pid || 'draft'}`, JSON.stringify(doc)); } catch {}
    if (!pid) { setSaveState('local'); setSavedAt(new Date().toLocaleTimeString()); return; }
    setSaveState('saving');
    try {
      const studioState = { ...studioMetaRef.current, designDoc: doc, savedAt: new Date().toISOString() };
      studioMetaRef.current = studioState;
      await api(`/api/projects/${pid}`, { method: 'PATCH', body: { meta: { studioState } } });
      setSaveState('saved');
      setSavedAt(new Date().toLocaleTimeString());
    } catch (e: any) {
      setSaveState('error');
    }
  }, [effectiveProjectId]);

  const refreshDocInfo = useCallback((doc?: EditorDoc | null) => {
    const current = doc || editorRef.current?.getDocument() || docRef.current;
    const info = buildDocInfo(current);
    setDocInfo(info);
    setLayerPick((prev) => {
      const selected = current?.selectedId;
      if (selected && info.layersMeta.some((l) => l.id === selected)) return selected;
      if (prev && info.layersMeta.some((l) => l.id === prev)) return prev;
      return info.layersMeta[0]?.id || '';
    });
  }, []);

  // Load the snapshot shelf for the current project or local draft.
  useEffect(() => {
    setSnapshots(readSnapshots(snapshotKey(effectiveProjectId)));
  }, [effectiveProjectId]);

  // Keep the rename field in sync with the picked layer.
  useEffect(() => {
    const picked = docInfo.layersMeta.find((l) => l.id === layerPick);
    if (picked) setLayerName(picked.name);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerPick, docInfo.layersMeta]);

  // Accept a complete document through the editor handle and persist it.
  const commitDocument = useCallback((next: EditorDoc, template = 'custom', save = true): EditorDoc => {
    editorRef.current?.loadDocument(next);
    const applied = editorRef.current?.getDocument() || next;
    docRef.current = applied;
    refreshDocInfo(applied);
    setActiveTemplate(template);
    if (save) saveNow(applied);
    return applied;
  }, [refreshDocInfo, saveNow]);

  const pushSnapshot = useCallback((name: string, doc: EditorDoc): DesignSnapshot | null => {
    try {
      const key = snapshotKey(effectiveProjectId);
      const snap: DesignSnapshot = {
        id: `snap_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: (name || '').trim().slice(0, 80) || `Snapshot ${new Date().toLocaleString()}`,
        at: new Date().toISOString(),
        doc: cloneDoc(doc),
      };
      const next = [snap, ...readSnapshots(key)].slice(0, SNAPSHOT_LIMIT);
      localStorage.setItem(key, JSON.stringify(next));
      setSnapshots(next);
      return snap;
    } catch {
      return null;
    }
  }, [effectiveProjectId]);

  const onChange = useCallback((doc: EditorDoc) => {
    docRef.current = doc;
    refreshDocInfo(doc);
    if (!readyRef.current) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setSaveState('saving');
    saveTimer.current = setTimeout(() => { saveNow(doc); }, 1000);
  }, [saveNow, refreshDocInfo]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      let loaded = false;
      let pendingAssetId = assetParam || '';
      let pendingAddAssets: any[] = [];
      try {
        if (effectiveProjectId) {
          try {
            const { project } = await api(`/api/projects/${effectiveProjectId}`);
            if (cancelled) return;
            setProjectName(project.name);
            const sd = project.meta?.studioState || {};
            studioMetaRef.current = { ...sd };
            if (sd.designDoc && Array.isArray(sd.designDoc.layers)) {
              editorRef.current?.loadDocument(sd.designDoc);
              loaded = true;
              if (DESIGN_TEMPLATES.some((t) => t.key === sd.templateKey)) setActiveTemplate(sd.templateKey);
            } else if (sd.baseAssetId) {
              const baseWidth = Number(sd.width || 1280), baseHeight = Number(sd.height || 720);
              const templateKey = DESIGN_TEMPLATES.find((t) => t.width === baseWidth && t.height === baseHeight)?.key || (baseWidth === baseHeight ? 'instagram' : baseWidth > baseHeight * 1.3 ? 'youtube' : 'poster');
              const doc = makeBlankDoc(baseWidth, baseHeight, project.name);
              editorRef.current?.loadDocument(doc);
              loaded = true;
              setActiveTemplate(templateKey);
              try {
                const baseAsset = (await api(`/api/assets/${sd.baseAssetId}`)).asset;
                pendingAddAssets.push({ asset: baseAsset, opts: { fitToCanvas: true } });
              } catch {}
              if (sd.logoAssetId) {
                try {
                  const logo = (await api(`/api/assets/${sd.logoAssetId}`)).asset;
                  pendingAddAssets.push({ asset: logo, opts: {} });
                } catch {}
              }
            }
          } catch (e: any) {
            if (!cancelled) toast.error(e.message || 'Could not load the project.');
          }
        }
        if (!loaded) {
          let draft: EditorDoc | null = null;
          try {
            const raw = localStorage.getItem(`modus.design.${effectiveProjectId || 'draft'}`);
            if (raw) draft = JSON.parse(raw);
          } catch {}
          if (draft && Array.isArray(draft.layers) && draft.layers.length && !assetParam) {
            editorRef.current?.loadDocument(draft);
            setActiveTemplate('custom');
          } else {
            const starter = makeStarterDoc('youtube');
            editorRef.current?.loadDocument(starter);
            setActiveTemplate('youtube');
          }
        }
        if (pendingAssetId) {
          try {
            const { asset } = await api(`/api/assets/${pendingAssetId}`);
            pendingAddAssets.unshift({ asset, opts: {} });
          } catch (e: any) {
            if (!cancelled) toast.error(e.message || 'The requested asset could not be loaded.');
          }
        }
        for (const item of pendingAddAssets) {
          if (cancelled) return;
          await editorRef.current?.addAssetLayer(item.asset, item.opts);
        }
      } finally {
        if (!cancelled) {
          readyRef.current = true;
          setLoading(false);
          refreshDocInfo();
          const current = editorRef.current?.getDocument() || docRef.current;
          if (current) {
            docRef.current = current;
            saveNow(current);
          }
        }
      }
    })();
    return () => {
      cancelled = true;
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyTemplate = (key: string) => {
    const current = editorRef.current?.getDocument();
    if (!current) return;
    if (current.layers.length > 1 && !window.confirm('Replace the current canvas with this starter template? Download or save a version first if you want to keep it.')) return;
    const doc = makeStarterDoc(key);
    commitDocument(doc, key);
    setConvertTarget('');
    toast.success(`Loaded the ${DESIGN_TEMPLATES.find((t) => t.key === key)?.label || key} starter.`);
  };

  const saveVersion = async () => {
    if (!effectiveProjectId) { toast.error('Select or create a project in the top bar before saving versions.'); return; }
    setVersionBusy(true);
    try {
      const doc = editorRef.current?.getDocument();
      if (doc) await saveNow(doc);
      await api(`/api/projects/${effectiveProjectId}/versions`, { body: { note: `Design snapshot — ${doc?.name || 'canvas'} (${doc?.width || '?'}×${doc?.height || '?'})` } });
      toast.success('Version saved to the project history. Restore it any time from the project page.');
      refreshProjects();
    } catch (e: any) {
      toast.error(e.message || 'Could not save a version.');
    } finally {
      setVersionBusy(false);
    }
  };

  // ---------- Pro tool actions ----------
  const currentDoc = (): EditorDoc | null => editorRef.current?.getDocument() || docRef.current;

  const convertFormat = () => {
    const cur = currentDoc();
    if (!cur) return;
    const target = DESIGN_TEMPLATES.find((t) => t.key === convertTarget);
    if (!target) { toast.info('Choose a target format first.'); return; }
    if (cur.width === target.width && cur.height === target.height) { toast.info('The canvas already uses this format.'); return; }
    if (!window.confirm(`Scale the canvas from ${cur.width}×${cur.height} to ${target.width}×${target.height} (${target.label})? All layers are kept and scaled to fit. A snapshot of the current design is saved first.`)) return;
    const next = scaleDocument(cur, target.width, target.height);
    const snap = pushSnapshot(`Before format change: ${cur.width}×${cur.height} → ${target.label}`, cur);
    if (!snap) toast.info('Browser storage is full. The format change continues without a safety snapshot.');
    commitDocument(next, 'custom');
    setConvertTarget('');
    toast.success(`Canvas resized to ${target.width}×${target.height}. Layers were scaled to fit.`);
  };

  const snapshotCurrent = () => {
    const cur = currentDoc();
    if (!cur) { toast.error('The canvas is not ready yet.'); return; }
    const snap = pushSnapshot(snapshotName || `${cur.name || 'Design'} · ${cur.width}×${cur.height}`, cur);
    if (!snap) { toast.error('Could not save the snapshot. Browser storage may be full.'); return; }
    setSnapshotName('');
    toast.success(`Snapshot "${snap.name}" saved in this browser.`);
  };

  const restoreSnapshot = (snap: DesignSnapshot) => {
    if (!snap?.doc || !Array.isArray(snap.doc.layers)) return;
    if (!window.confirm(`Replace the current canvas with snapshot "${snap.name}"? Save a snapshot of the current design first if you want to keep it.`)) return;
    commitDocument(cloneDoc(snap.doc), 'custom');
    toast.success(`Restored snapshot "${snap.name}".`);
  };

  const deleteSnapshot = (snap: DesignSnapshot) => {
    if (!window.confirm(`Delete snapshot "${snap.name}" from this browser? This cannot be undone.`)) return;
    const key = snapshotKey(effectiveProjectId);
    const next = readSnapshots(key).filter((s) => s.id !== snap.id);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch {}
    setSnapshots(next);
    toast.success('Snapshot deleted.');
  };

  const persistPalette = (next: string[]) => {
    setPalette(next);
    try { localStorage.setItem(PALETTE_KEY, JSON.stringify(next)); } catch {}
  };

  const addPaletteColor = () => {
    const hex = normHex(newColor, '#ff2333');
    if (palette.some((c) => c.toLowerCase() === hex)) { toast.info(`${hex} is already in the brand palette.`); return; }
    if (palette.length >= 12) { toast.info('The brand palette can hold up to 12 colors. Remove one first.'); return; }
    persistPalette([...palette, hex]);
    setNewColor(hex);
  };

  const removePaletteColor = (hex: string) => {
    persistPalette(palette.filter((c) => c.toLowerCase() !== hex.toLowerCase()));
  };

  const applyBrandColor = (hex: string) => {
    const cur = currentDoc();
    if (!cur) return;
    const target = paletteTarget === 'selected' ? cur.layers.find((l) => l.id === (cur.selectedId || layerPick)) : undefined;
    if (paletteTarget === 'selected') {
      if (!target) { toast.info('Pick a layer in the editor or in the Document tab first.'); return; }
      if (target.type !== 'text' && target.type !== 'shape') { toast.info('Pick a text or shape layer to apply a brand color.'); return; }
      if (target.locked) { toast.info('This layer is locked. Unlock it in the layer list before applying a brand color.'); return; }
    }
    let changed = 0;
    const layers = cur.layers.map((l) => {
      if (l.locked && paletteTarget !== 'selected') return l;
      const eligible = target
        ? l.id === target.id
        : ((paletteTarget === 'all' || paletteTarget === 'text') && l.type === 'text')
          || ((paletteTarget === 'all' || paletteTarget === 'shape') && l.type === 'shape');
      if (!eligible) return l;
      if (l.type === 'text' && normHex(l.color, '#ffffff') !== hex) { changed += 1; return { ...l, color: hex }; }
      if (l.type === 'shape' && normHex(l.fill, '#000000') !== hex) { changed += 1; return { ...l, fill: hex }; }
      return l;
    });
    if (!changed) { toast.info('No unlocked text or shape layers need this color change.'); return; }
    const snap = pushSnapshot(`Before brand color ${hex}`, cur);
    if (!snap) toast.info('Browser storage is full. The color is applied without a safety snapshot.');
    commitDocument({ ...cur, layers }, 'custom');
    toast.success(`Applied ${hex} to ${changed} layer${changed === 1 ? '' : 's'}.`);
  };

  const renamePickedLayer = () => {
    const cur = currentDoc();
    if (!cur) return;
    const name = layerName.trim().slice(0, 80);
    const layer = cur.layers.find((l) => l.id === layerPick);
    if (!layer || !name) return;
    if (layer.name === name) { toast.info('The layer already has this name.'); return; }
    const next = { ...cur, layers: cur.layers.map((l) => (l.id === layer.id ? { ...l, name } : l)) };
    commitDocument(next, activeTemplate === 'custom' ? 'custom' : activeTemplate);
    toast.success(`Layer renamed to "${name}".`);
  };

  const formatOptions = DESIGN_TEMPLATES.filter((t) => t.width !== docInfo.width || t.height !== docInfo.height);
  const passCount = docInfo.checks.filter((c) => c.pass).length;
  const saveLabel = saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? `Saved ${savedAt}` : saveState === 'local' ? `Local draft ${savedAt}` : saveState === 'error' ? 'Autosave failed' : 'Autosave ready';

  return (
    <div className="page visual-page">
      <PageHeader
        eyebrow="CREATE / GRAPHIC DESIGN & THUMBNAILS"
        icon={<PenTool size={20} />}
        title="Design Studio"
        subtitle="Build YouTube and Twitch thumbnails, album covers, posters, banners, logos and social graphics on a real layered canvas. Preserve transparent logos, avatars and screenshots as separate layers, add custom typography and export production-ready files."
        actions={
          <>
            {projectName && <Badge tone="neutral">{projectName}</Badge>}
            <div className={cx('autosave-pill', `autosave-${saveState}`)} title="Designs autosave with a one-second debounce to the project and localStorage.">
              {saveState === 'saving' ? <Loader2 size={13} className="spin" /> : saveState === 'error' ? <CloudOff size={13} /> : <CheckCircle2 size={13} />}
              <span>{saveLabel}</span>
            </div>
            <button className="btn btn-sm" onClick={saveVersion} disabled={versionBusy}>{versionBusy ? <Spinner size={13} /> : <History size={14} />}Save version</button>
          </>
        }
      />

      <section className="card card-tight pd-pro" aria-label="Design Studio pro tools">
        <div className="pd-pro-head">
          <div className="pd-pro-title"><Sparkles size={14} /><span>PRO TOOLS</span></div>
          <div className="pd-tabs" role="tablist" aria-label="Design pro tools">
            {PRO_TABS.map((t) => {
              const Icon = t.icon;
              return (
                <button key={t.id} type="button" role="tab" aria-selected={proTab === t.id} className={cx('pd-tab', proTab === t.id && 'active')} onClick={() => setProTab(t.id)}>
                  <Icon size={13} />{t.label}{t.id === 'snapshots' && snapshots.length > 0 ? ` (${snapshots.length})` : ''}
                </button>
              );
            })}
          </div>
          <div className="pd-info-mini"><Layers size={12} /><span>{docInfo.layerCount} layers · {docInfo.width || '—'}×{docInfo.height || '—'}</span></div>
        </div>

        {proTab === 'format' && (
          <div className="pd-pane" role="tabpanel">
            <div className="pd-row">
              <label className="pd-label" htmlFor="pd-format">Target format</label>
              <select id="pd-format" className="select pd-grow" value={convertTarget} onChange={(e) => setConvertTarget(e.target.value)}>
                <option value="">Choose a format…</option>
                {formatOptions.map((t) => <option key={t.key} value={t.key}>{t.label} — {t.width}×{t.height}</option>)}
              </select>
              <button type="button" className="btn btn-sm btn-primary" onClick={convertFormat} disabled={!convertTarget}><Frame size={13} />Scale canvas to format</button>
            </div>
            <div className="pd-hint">Scales every layer from {docInfo.width || '—'}×{docInfo.height || '—'} to the target size instead of replacing your work. Layer text, ids, images, masks and paint strokes stay intact. Text sizes use the average scale factor. A snapshot is saved first.</div>
          </div>
        )}

        {proTab === 'snapshots' && (
          <div className="pd-pane" role="tabpanel">
            <div className="pd-row">
              <input className="input pd-grow" value={snapshotName} onChange={(e) => setSnapshotName(e.target.value)} placeholder="Snapshot label (optional)" maxLength={80} aria-label="Snapshot label" />
              <button type="button" className="btn btn-sm btn-primary" onClick={snapshotCurrent}><Camera size={13} />Save snapshot</button>
            </div>
            <div className="pd-hint">Snapshots keep the full layered document in this browser for this {effectiveProjectId ? 'project' : 'local draft'}. They are separate from the editor undo stack and the project version history. Up to {SNAPSHOT_LIMIT} snapshots are kept.</div>
            {snapshots.length === 0 ? (
              <div className="pd-empty">No snapshots yet. Save one before a big layout change.</div>
            ) : (
              <div className="pd-list">
                {snapshots.map((s) => (
                  <div className="pd-list-row" key={s.id}>
                    <div className="pd-list-main">
                      <strong>{s.name}</strong>
                      <span>{timeAgo(s.at)} · {s.doc.width}×{s.doc.height} · {s.doc.layers?.length || 0} layers</span>
                    </div>
                    <button type="button" className="btn btn-sm" onClick={() => restoreSnapshot(s)} title="Load this snapshot into the editor"><RotateCcw size={12} />Restore</button>
                    <button type="button" className="btn btn-sm btn-icon" onClick={() => deleteSnapshot(s)} aria-label={`Delete snapshot ${s.name}`} title="Delete snapshot"><Trash2 size={13} /></button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {proTab === 'palette' && (
          <div className="pd-pane" role="tabpanel">
            <div className="pd-row">
              <label className="pd-label" htmlFor="pd-palette-target">Apply to</label>
              <select id="pd-palette-target" className="select" value={paletteTarget} onChange={(e) => setPaletteTarget(e.target.value as PaletteTarget)}>
                <option value="all">All text &amp; shapes</option>
                <option value="selected">Selected layer</option>
                <option value="text">Text layers only</option>
                <option value="shape">Shape layers only</option>
              </select>
              <span className="pd-grow" />
              <input type="color" className="pd-color-input" value={newColor} onChange={(e) => setNewColor(e.target.value)} aria-label="New brand color" title="Pick a new brand color" />
              <button type="button" className="btn btn-sm" onClick={addPaletteColor}><Plus size={13} />Add color</button>
            </div>
            {palette.length === 0 ? (
              <div className="pd-empty">No brand colors yet. Add one above.</div>
            ) : (
              <div className="pd-swatches">
                {palette.map((c) => (
                  <div className="pd-swatch" key={c}>
                    <span className="pd-swatch-dot" style={{ background: c }} />
                    <code>{c}</code>
                    <button type="button" className="btn btn-sm" onClick={() => applyBrandColor(c)} title={`Apply ${c} to the chosen layers`}><Paintbrush size={12} />Apply</button>
                    <button type="button" className="btn btn-sm btn-icon" onClick={() => removePaletteColor(c)} aria-label={`Remove ${c} from the brand palette`} title="Remove from palette"><X size={12} /></button>
                  </div>
                ))}
              </div>
            )}
            <div className="pd-hint">Apply sets the text color on text layers and the fill on shape layers. Locked layers are skipped. The palette is saved in this browser. A snapshot is saved before each apply so you can return to the earlier design.</div>
          </div>
        )}

        {proTab === 'document' && (
          <div className="pd-pane" role="tabpanel">
            <div className="pd-stats">
              <div><span>Document</span><strong>{docInfo.name || 'Untitled design'}</strong></div>
              <div><span>Canvas</span><strong>{docInfo.width || '—'} × {docInfo.height || '—'}</strong></div>
              <div><span>Layers</span><strong>{docInfo.layerCount}</strong></div>
              <div><span>Text / Shapes</span><strong>{docInfo.textCount} / {docInfo.shapeCount}</strong></div>
              <div><span>Images / Paint</span><strong>{docInfo.imageCount}</strong></div>
            </div>
            <div className="pd-rename">
              <label className="pd-label" htmlFor="pd-layer-pick">Layer</label>
              <select id="pd-layer-pick" className="select" value={layerPick} onChange={(e) => setLayerPick(e.target.value)} disabled={!docInfo.layersMeta.length}>
                {docInfo.layersMeta.length === 0 && <option value="">No layers</option>}
                {docInfo.layersMeta.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.type})</option>)}
              </select>
              <input id="pd-layer-name" className="input pd-grow" value={layerName} onChange={(e) => setLayerName(e.target.value)} maxLength={80} placeholder="Layer name" aria-label="New layer name" />
              <button type="button" className="btn btn-sm btn-primary" onClick={renamePickedLayer} disabled={!layerPick || !layerName.trim() || !docInfo.layersMeta.some((l) => l.id === layerPick && l.name !== layerName.trim())}><Type size={13} />Rename layer</button>
            </div>
            <div className="pd-readability">
              <div className="pd-subhead"><span>Text readability (approx.)</span><span>{passCount}/{docInfo.checks.length} pass AA</span></div>
              {docInfo.checks.length === 0 ? (
                <div className="pd-empty">Add a text layer to see a contrast check. Each text layer is measured against the layer directly below it.</div>
              ) : (
                <div className="pd-list pd-checks">
                  {docInfo.checks.map((c) => (
                    <div className="pd-check-row" key={c.id}>
                      <span className="pd-swatch-dot" style={{ background: c.fg }} />
                      <span className="pd-check-name">{c.name}</span>
                      <span className="pd-check-ratio" title={`Text ${c.fg} on estimated backdrop ${c.bg}${c.large ? ' · large text target 3:1' : ' · text target 4.5:1'}`}>{c.ratio.toFixed(1)}:1</span>
                      <Badge tone={c.pass ? 'green' : 'amber'}>{c.pass ? 'AA' : 'Low contrast'}</Badge>
                    </div>
                  ))}
                </div>
              )}
              <div className="pd-hint">The backdrop is estimated from the nearest solid or gradient layer directly below each text layer. Images, gradients and blended layers can look different on the canvas. Large text uses a 3:1 target; other text uses 4.5:1.</div>
            </div>
          </div>
        )}
      </section>

      <div className="visual-toolbar card card-tight">
        <div className="visual-toolbar-label"><LayoutTemplate size={14} /><span>QUICK START</span></div>
        <div className="template-chips">
          {DESIGN_TEMPLATES.map((t) => (
            <button key={t.key} className={cx('template-chip', activeTemplate === t.key && 'active')} onClick={() => applyTemplate(t.key)} title={`${t.desc} — replace the canvas with this starter layout`}>
              <span className="template-chip-dot" />
              <span className="col">
                <strong>{t.label}</strong>
                <small>{t.desc}</small>
              </span>
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <div className="visual-loading"><Spinner size={18} /><span>Preparing your design workspace…</span></div>
      )}

      <div className={cx('visual-editor-wrap', loading && 'is-loading')}>
        <LayerEditor
          ref={editorRef}
          mode="design"
          projectId={effectiveProjectId || null}
          onChange={onChange}
          onSavedAsset={(asset) => {
            refreshProjects();
            toast.info(`"${asset.name}" is now available in the Asset Library.`);
          }}
        />
      </div>

      <div className="visual-footer-notes">
        <InfoNote tone="green" icon={<Sparkles size={15} />}>
          <strong>Design workflow tips:</strong> use <em>Add image</em> to place a transparent PNG logo or avatar from the Asset Library, then lock that layer to protect it. Use the Mask brush on any image layer to erase edges cleanly, and the color-key toggle for flat backgrounds. The autosave indicator confirms your layered document is stored on this computer.
        </InfoNote>
        <InfoNote tone="neutral" icon={<Info size={15} />}>
          <strong>Export options:</strong> PNG keeps transparency for logos and overlays; JPEG and WebP produce smaller files for uploads. Every export keeps full canvas resolution and can be saved straight into the library.
        </InfoNote>
      </div>
    </div>
  );
}
