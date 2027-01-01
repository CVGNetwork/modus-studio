import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X, FolderOpen, Save, Download, Send, HelpCircle, Maximize2, Minimize2, ChevronDown, Loader2, Check, AlertTriangle, Info,
  Images, Upload, ExternalLink, ArrowLeft,
} from 'lucide-react';
import { isPopoutWindow, openToolWindow } from '../lib/windows';
import CanvasStage, { type CursorInfo, type Rect, type SliceRegion } from '../components/proimage/CanvasStage';
import { PanelContent, type PanelUI } from '../components/proimage/Panels';
import { PanelEmpty } from '../components/proimage/PanelsCore';
import ToolOptions, { type ToolOptionsActions } from '../components/proimage/ToolOptions';
import { DockView, FloatingDock, ProMenuBar, ToastStack, type MenuDef, type MenuItem } from '../components/proimage/StudioChrome';
import {
  EffectDialog, NewDocDialog, ImageSizeDialog, CanvasSizeDialog, ExportDialog, PreferencesDialog, ShortcutsDialog,
  SystemInfoDialog, HelpDialog, IntegrationDialog, ColorRangeDialog, FillDialog, StrokeDialog, PrintSizeDialog,
  LayerStyleDialog, FilterGalleryDialog, DEFAULT_PREFS, type ProPrefs, type HelpKind, type NewDocOptions, type FillContents,
} from '../components/proimage/Dialogs';
import type { PanelCtx, LayerOps } from '../components/proimage/panelCtx';
import {
  FONT_FAMILIES,
  createDocument, createRasterLayer, createGroupLayer, createTextLayer, createShapeLayer, addLayer, removeLayers, getDescendants, updateLayer,
  findLayer, moveLayer, reorderWithinParent, duplicateLayer, newLayerName, measureTextLayer,
} from '../lib/proImage/engine';
import {
  ensureImage, preloadDocImages, uid, canvasDataURL, solidDataURL, flattenToCanvas, canvasToBlob, renderComposite, renderLayerContent,
  renderDocDataURL, rasterSourceCanvas, rasterizeLayerInDoc, mergeLayersToRaster, flattenDocAsync, resizeDocument, resizeCanvasDoc, cropDocument, rotateDocument,
  trimTransparent, rotateFlatDoc, applyEffectToLayer, selectionMaskForLayer, selectionFromRect, selectionFromEllipse, selectionFromPolygon,
  selectionFromPath, combineSelection, invertSelection, selectionBounds, magicWandSelection, colorRangeSelection, featherSelection,
  growSelection, smoothSelection, createMaskFromSelection, selectionToPathPoints, paintPathOnLayer, flipLayerPixels, shearLayerPixels,
  copySelectionPixels, type ProDoc, type ProLayer, type ProPath, type ViewState, type CanvasAnchor,
} from '../lib/proImage/engine';
import {
  IMPORT_ACCEPT, importFile, importFileFromUrl, exportDoc, exportFileName, downloadBlob, type ExportFormat,
} from '../lib/proImage/formats';
import {
  TOOLS, TOOL_BY_ID, TOOL_DEFAULTS, PS_TOOL_GROUPS, GIMP_TOOL_SECTIONS, PANEL_BY_ID, PANEL_DEFS, SWATCHES_DEFAULT,
  defaultLayouts, makePatternCanvas, type WorkspaceId, type Layouts, type WorkspaceLayout, type DockState, type PanelId,
} from '../lib/proImage/catalog';
import { ADJUSTMENT_DEFS, FILTER_DEFS, getEffectDef } from '../lib/proImage/pixelEffects';
import { AssetPicker, Modal } from '../components/ui';
import type { Asset } from '../lib/types';

// Type helper imports kept local so the page compiles under strict mode.
import type { DockState as DockStateType } from '../lib/proImage/catalog';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const loadJSON = <T,>(key: string, fallback: T): T => {
  try { const raw = localStorage.getItem(key); return raw ? { ...fallback, ...JSON.parse(raw) } : fallback; } catch { return fallback; }
};
const loadRaw = <T,>(key: string, fallback: T): T => {
  try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) as T : fallback; } catch { return fallback; }
};
const saveRaw = (key: string, value: any) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* quota or blocked */ } };

const LS = {
  layouts: 'modus.proimage.layouts.v2', workspace: 'modus.proimage.workspace', prefs: 'modus.proimage.prefs',
  recent: 'modus.proimage.recent.v1', swatches: 'modus.proimage.swatches.v1', colors: 'modus.proimage.colors.v1',
  toolChoices: 'modus.proimage.psToolChoice.v1', tool: (ws: WorkspaceId) => `modus.proimage.tool.${ws}`, opts: (ws: WorkspaceId) => `modus.proimage.opts.${ws}`,
};

type HistoryEntry = { label: string; snap: string };
type DocHistory = { entries: HistoryEntry[]; index: number };
type RecentDoc = { id: string; name: string; savedAt: number; size: number; data: string };
type EffectDlgState = { kind: 'adjustment' | 'filter'; effectId: string; target: 'layer' | 'layerStyle'; layerId: string; initial?: Record<string, any> } | null;
type Toast = { id: number; text: string; tone: 'info' | 'error' | 'success' };
type CtxMenuItem = { label: string; hint?: string; disabled?: boolean; onClick?: () => void } | 'sep';

function hexToRgbLocal(hex: string): [number, number, number] {
  let h = (hex || '').replace('#', '').trim();
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return [0, 0, 0];
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function loadLayouts(): Layouts {
  const def = defaultLayouts();
  try {
    const raw = localStorage.getItem(LS.layouts);
    if (!raw) return def;
    const parsed = JSON.parse(raw);
    for (const ws of ['photoshop', 'gimp'] as WorkspaceId[]) {
      const p = parsed?.[ws];
      if (!p) continue;
      def[ws] = {
        rightWidth: typeof p.rightWidth === 'number' ? clamp(p.rightWidth, 200, 560) : def[ws].rightWidth,
        leftWidth: typeof p.leftWidth === 'number' ? p.leftWidth : def[ws].leftWidth,
        hidden: Array.isArray(p.hidden) ? p.hidden.filter((x: any) => PANEL_BY_ID[x]) : [],
        toolOptionsCollapsed: !!p.toolOptionsCollapsed,
        multiWindow: !!p.multiWindow,
        docks: Array.isArray(p.docks) ? p.docks.filter((d: any) => d && typeof d.id === 'string' && Array.isArray(d.tabs)).map((d: any) => ({
          id: d.id, tabs: d.tabs.filter((t: any) => PANEL_BY_ID[t]), active: PANEL_BY_ID[d.active] ? d.active : (d.tabs[0] || 'layers'),
          collapsed: !!d.collapsed, height: typeof d.height === 'number' ? d.height : undefined,
          floating: d.floating && typeof d.floating.x === 'number' ? { x: d.floating.x, y: d.floating.y, w: d.floating.w, h: d.floating.h } : null,
        })) : def[ws].docks,
      };
    }
    return def;
  } catch { return def; }
}

export default function ProImageStudio() {
  const navigate = useNavigate();
  const rootRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const openAsLayersRef = useRef(false);
  const pressTimerRef = useRef<number | null>(null);
  const inAppWindow = typeof window !== 'undefined' && isPopoutWindow(window.location.search, window.name);

  // ---------- Preferences ----------
  const [prefs, setPrefs] = useState<ProPrefs>(() => loadJSON(LS.prefs, DEFAULT_PREFS));
  const prefsRef = useRef(prefs); prefsRef.current = prefs;
  const updatePrefs = (p: ProPrefs) => { setPrefs(p); prefsRef.current = p; saveRaw(LS.prefs, p); };

  // ---------- Workspace ----------
  const [workspace, setWorkspaceState] = useState<WorkspaceId>(() => {
    try { const s = localStorage.getItem(LS.workspace); if (s === 'gimp' || s === 'photoshop') return s; } catch { /* ignore */ }
    return prefs.defaultWorkspace;
  });
  const workspaceRef = useRef(workspace); workspaceRef.current = workspace;
  const setWorkspace = (ws: WorkspaceId) => {
    setWorkspaceState(ws); workspaceRef.current = ws;
    try { localStorage.setItem(LS.workspace, ws); } catch { /* ignore */ }
    setMenuOpen(null); setFlyout(null);
  };
  const [layouts, setLayouts] = useState<Layouts>(loadLayouts);
  const layoutsRef = useRef(layouts); layoutsRef.current = layouts;
  useEffect(() => { saveRaw(LS.layouts, layouts); }, [layouts]);
  const layout = layouts[workspace];
  const updateLayout = (ws: WorkspaceId, fn: (wl: WorkspaceLayout) => WorkspaceLayout) => {
    setLayouts((prev) => { const next = { ...prev, [ws]: fn(prev[ws]) }; layoutsRef.current = next; return next; });
  };

  // ---------- Options & tools ----------
  const [optsByWs, setOptsByWs] = useState<Record<WorkspaceId, Record<string, any>>>(() => ({
    photoshop: { ...TOOL_DEFAULTS, ...loadRaw(LS.opts('photoshop'), {}) },
    gimp: { ...TOOL_DEFAULTS, ...loadRaw(LS.opts('gimp'), {}) },
  }));
  const opts = optsByWs[workspace];
  const optsRef = useRef(opts); optsRef.current = opts;
  const setOpt = useCallback((key: string, value: any) => {
    setOptsByWs((prev) => {
      const ws = workspaceRef.current;
      const nextWs = { ...prev, [ws]: { ...prev[ws], [key]: value } };
      saveRaw(LS.opts(ws), nextWs[ws]);
      return nextWs;
    });
  }, []);
  const setOptsPatch = useCallback((patch: Record<string, any>) => {
    setOptsByWs((prev) => {
      const ws = workspaceRef.current;
      const nextWs = { ...prev, [ws]: { ...prev[ws], ...patch } };
      saveRaw(LS.opts(ws), nextWs[ws]);
      return nextWs;
    });
  }, []);
  useEffect(() => { optsRef.current = opts; }, [opts]);

  const [toolByWs, setToolByWs] = useState<Record<WorkspaceId, string>>(() => ({
    photoshop: (() => { try { const t = localStorage.getItem(LS.tool('photoshop')); return t && TOOL_BY_ID[t] ? t : 'move'; } catch { return 'move'; } })(),
    gimp: (() => { try { const t = localStorage.getItem(LS.tool('gimp')); return t && TOOL_BY_ID[t] ? t : 'move'; } catch { return 'move'; } })(),
  }));
  const tool = toolByWs[workspace];
  const toolRef = useRef(tool); toolRef.current = tool;
  const selectTool = useCallback((id: string) => {
    if (!TOOL_BY_ID[id]) return;
    const ws = workspaceRef.current;
    setToolByWs((prev) => ({ ...prev, [ws]: id }));
    try { localStorage.setItem(LS.tool(ws), id); } catch { /* ignore */ }
    setMenuOpen(null); setFlyout(null);
  }, []);

  // ---------- Colors & swatches ----------
  const initialColors = loadRaw(LS.colors, { fg: '#ff2333', bg: '#000000' });
  const [fg, setFgState] = useState<string>(initialColors.fg || '#ff2333');
  const [bg, setBgState] = useState<string>(initialColors.bg || '#000000');
  const fgRef = useRef(fg); fgRef.current = fg;
  const bgRef = useRef(bg); bgRef.current = bg;
  const setFg = (c: string) => { setFgState(c); fgRef.current = c; saveRaw(LS.colors, { fg: c, bg: bgRef.current }); };
  const setBg = (c: string) => { setBgState(c); bgRef.current = c; saveRaw(LS.colors, { fg: fgRef.current, bg: c }); };
  const swapColors = () => { const f = fgRef.current, b = bgRef.current; setFgState(b); setBgState(f); fgRef.current = b; bgRef.current = f; saveRaw(LS.colors, { fg: b, bg: f }); };
  const resetColors = () => { setFgState('#000000'); setBgState('#ffffff'); fgRef.current = '#000000'; bgRef.current = '#ffffff'; saveRaw(LS.colors, { fg: '#000000', bg: '#ffffff' }); };
  const [swatches, setSwatches] = useState<string[]>(() => { const s = loadRaw<string[]>(LS.swatches, SWATCHES_DEFAULT); return Array.isArray(s) && s.length ? s : SWATCHES_DEFAULT; });
  const swatchesRef = useRef(swatches); swatchesRef.current = swatches;
  const addSwatch = (c: string) => { setSwatches((prev) => { const next = [c.toLowerCase(), ...prev.filter((x) => x.toLowerCase() !== c.toLowerCase())].slice(0, 60); swatchesRef.current = next; saveRaw(LS.swatches, next); return next; }); };
  const removeSwatch = (c: string) => { setSwatches((prev) => { const next = prev.filter((x) => x !== c); swatchesRef.current = next; saveRaw(LS.swatches, next); return next; }); };

  // ---------- Documents & history ----------
  const [docs, setDocs] = useState<ProDoc[]>([]);
  const docsRef = useRef<ProDoc[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const historiesRef = useRef<Record<string, DocHistory>>({});
  const [historyView, setHistoryView] = useState<{ entries: { label: string }[]; index: number }>({ entries: [], index: 0 });
  const doc = activeId ? docs.find((d) => d.id === activeId) || null : null;
  const docRef = useRef<ProDoc | null>(null); docRef.current = doc;
  const activeLayer = doc ? findLayer(doc, doc.selectedLayerId) : null;

  const setDocsBoth = (list: ProDoc[]) => { docsRef.current = list; setDocs(list); };
  const setActiveBoth = (id: string | null) => { activeIdRef.current = id; setActiveId(id); };
  const syncHistoryView = (id: string | null = activeIdRef.current) => {
    const h = id ? historiesRef.current[id] : null;
    setHistoryView(h ? { entries: h.entries.map((e) => ({ label: e.label })), index: h.index } : { entries: [], index: 0 });
  };
  const previewDoc = (next: ProDoc) => {
    const exists = docsRef.current.some((d) => d.id === next.id);
    const list = exists ? docsRef.current.map((d) => (d.id === next.id ? next : d)) : [...docsRef.current, next];
    setDocsBoth(list);
    if (next.activePathId !== undefined && next.id === activeIdRef.current) { activePathIdRef.current = next.activePathId ?? null; setActivePathIdState(next.activePathId ?? null); }
  };
  const commitDoc = (next: ProDoc, label: string) => {
    let d = next;
    if (!historiesRef.current[d.id]) historiesRef.current[d.id] = { entries: [], index: -1 };
    const h = historiesRef.current[d.id];
    if (h.index < h.entries.length - 1) h.entries = h.entries.slice(0, h.index + 1);
    h.entries.push({ label, snap: JSON.stringify(d) });
    const max = prefsRef.current.maxHistory;
    if (h.entries.length > max) h.entries = h.entries.slice(h.entries.length - max);
    h.index = h.entries.length - 1;
    previewDoc(d);
    syncHistoryView(d.id);
  };
  const pushHistory = (label: string) => { const d = docRef.current; if (d) commitDoc(d, label); };

  // ---------- Selection / view / UI state that depends on active doc ----------
  const [selection, setSelectionState] = useState<HTMLCanvasElement | null>(null);
  const selectionRef = useRef<HTMLCanvasElement | null>(null);
  const selectionsRef = useRef<Record<string, HTMLCanvasElement | null>>({});
  const lastSelectionsRef = useRef<Record<string, HTMLCanvasElement | null>>({});
  const setSelection = useCallback((sel: HTMLCanvasElement | null) => {
    selectionRef.current = sel;
    setSelectionState(sel);
    const id = activeIdRef.current;
    if (id) { selectionsRef.current[id] = sel; if (sel) lastSelectionsRef.current[id] = sel; }
  }, []);
  const [view, setViewState] = useState<ViewState>({ zoom: 1, panX: 0, panY: 0, rotation: 0 });
  const viewRef = useRef(view);
  const setView = useCallback((v: ViewState | ((prev: ViewState) => ViewState)) => {
    setViewState((prev) => { const next = typeof v === 'function' ? (v as (p: ViewState) => ViewState)(prev) : v; viewRef.current = next; return next; });
  }, []);
  useEffect(() => { viewRef.current = view; }, [view]);
  const [viewport, setViewport] = useState({ w: 0, h: 0 });
  const viewportRef = useRef(viewport);
  const onViewportResize = useCallback((w: number, h: number) => {
    viewportRef.current = { w, h };
    setViewport((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
  }, []);

  const [activePathId, setActivePathIdState] = useState<string | null>(null);
  const activePathIdRef = useRef<string | null>(null);
  const setActivePathId = useCallback((id: string | null) => {
    activePathIdRef.current = id; setActivePathIdState(id);
    const d = docRef.current;
    if (d && d.activePathId !== id) previewDoc({ ...d, activePathId: id });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [channelView, setChannelViewState] = useState('RGB');
  const channelViewRef = useRef('RGB');
  const setChannelView = useCallback((v: string) => { channelViewRef.current = v; setChannelViewState(v); }, []);
  const [cursor, setCursor] = useState<CursorInfo | null>(null);
  const [slices, setSlices] = useState<SliceRegion[]>([]);
  const [samples, setSamples] = useState<{ x: number; y: number; color: string }[]>([]);
  const [cropRect, setCropRect] = useState<Rect | null>(null);
  const [textEdit, setTextEdit] = useState<{ layerId: string } | null>(null);
  const [quickMask, setQuickMask] = useState(false);
  const [quickMaskUrl, setQuickMaskUrl] = useState<string | null>(null);
  const [showRulers, setShowRulers] = useState(true);
  const [showGuides, setShowGuides] = useState(true);
  const [showGrid, setShowGrid] = useState(false);
  const [showSnap, setShowSnap] = useState(true);
  const [showLayerBounds, setShowLayerBounds] = useState(true);
  const [showTools, setShowTools] = useState(true);
  const [panelsHidden, setPanelsHidden] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // ---------- Menus / dialogs / notifications ----------
  const [menuOpen, setMenuOpen] = useState<string | null>(null);
  const [flyout, setFlyout] = useState<{ key: string; x: number; y: number; ids: string[] } | null>(null);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; items: CtxMenuItem[] } | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [imageSizeOpen, setImageSizeOpen] = useState(false);
  const [canvasSizeOpen, setCanvasSizeOpen] = useState(false);
  const [printSizeOpen, setPrintSizeOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [sysOpen, setSysOpen] = useState(false);
  const [helpDlg, setHelpDlg] = useState<HelpKind | null>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [importBusy, setImportBusy] = useState<string | null>(null);
  const [effectDlg, setEffectDlg] = useState<EffectDlgState>(null);
  const [layerStyleFor, setLayerStyleFor] = useState<string | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [fillOpen, setFillOpen] = useState(false);
  const [strokeOpen, setStrokeOpen] = useState(false);
  const [colorRangeOpen, setColorRangeOpen] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const toastIdRef = useRef(1);
  const notify = useCallback((text: string, tone: 'info' | 'error' | 'success' = 'info') => {
    const id = toastIdRef.current++;
    setToasts((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), tone === 'error' ? 5200 : 3200);
  }, []);

  const [recentDocs, setRecentDocs] = useState<RecentDoc[]>(() => { const r = loadRaw<RecentDoc[]>(LS.recent, []); return Array.isArray(r) ? r.filter((x) => x && typeof x.data === 'string' && x.data) : []; });
  const recentRef = useRef(recentDocs); recentRef.current = recentDocs;
  const [psToolChoice, setPsToolChoice] = useState<Record<string, string>>(() => loadRaw(LS.toolChoices, {}));
  const [rightDrag, setRightDrag] = useState<{ dockId: string; panelId: string } | null>(null);
  const dragPanelRef = useRef<string | null>(null);
  const clipboardRef = useRef<{ src: string; width: number; height: number; x: number; y: number } | null>(null);
  const lastFilterRef = useRef<{ kind: 'adjustment' | 'filter'; effectId: string; params: Record<string, any> } | null>(null);
  const [busyLabel, setBusyLabel] = useState<string | null>(null);

  // ---------- View helpers ----------
  const fitDoc = useCallback((d: ProDoc | null) => {
    if (!d) { setView({ zoom: 1, panX: 0, panY: 0, rotation: 0 }); return; }
    const vp = viewportRef.current;
    const w = vp.w || Math.max(400, window.innerWidth - 420), h = vp.h || Math.max(300, window.innerHeight - 220);
    const zoom = clamp(Math.min((w - 64) / d.width, (h - 64) / d.height), 0.01, 32);
    setView({ zoom, panX: 0, panY: 0, rotation: 0 });
  }, [setView]);
  const zoomIn = useCallback(() => setView((v) => ({ ...v, zoom: clamp(v.zoom * 1.25, 0.01, 32) })), [setView]);
  const zoomOut = useCallback(() => setView((v) => ({ ...v, zoom: clamp(v.zoom / 1.25, 0.01, 32) })), [setView]);
  const fitScreen = useCallback(() => fitDoc(docRef.current), [fitDoc]);
  // Fit the active canvas after a workspace switch (the left toolbox in the GIMP layout changes the viewport width).
  useEffect(() => {
    const t = window.setTimeout(() => { if (docRef.current) fitDoc(docRef.current); }, 140);
    return () => window.clearTimeout(t);
  }, [workspace, fitDoc]);
  const actualPixels = useCallback(() => setView({ zoom: 1, panX: 0, panY: 0, rotation: 0 }), [setView]);
  const panTo = useCallback((docX: number, docY: number) => {
    const d = docRef.current; if (!d) return;
    setView((v) => ({ ...v, panX: (d.width / 2 - docX) * v.zoom, panY: (d.height / 2 - docY) * v.zoom }));
  }, [setView]);
  const setZoom = useCallback((z: number) => setView((v) => ({ ...v, zoom: clamp(z, 0.01, 32) })), [setView]);

  // ---------- Open / close docs ----------
  const awaitPreload = (d: ProDoc) => { preloadDocImages(d).catch(() => { /* images load on demand */ }); };

  const openNewDoc = useCallback((raw: ProDoc, label = 'New Document', fit = true) => {
    let d = raw;
    if (docsRef.current.some((x) => x.id === d.id)) d = { ...d, id: uid('doc') };
    awaitPreload(d);
    historiesRef.current[d.id] = { entries: [{ label, snap: JSON.stringify(d) }], index: 0 };
    selectionsRef.current[d.id] = null;
    setDocsBoth([...docsRef.current, d]);
    setActiveBoth(d.id);
    syncHistoryView(d.id);
    if (fit || prefsRef.current.fitOnOpen) window.setTimeout(() => fitDoc(d), 30);
  }, [fitDoc]); // eslint-disable-line react-hooks/exhaustive-deps

  const closeDocById = useCallback((id: string) => {
    const list = docsRef.current;
    const idx = list.findIndex((d) => d.id === id);
    if (idx < 0) return;
    const next = list.filter((d) => d.id !== id);
    setDocsBoth(next);
    delete historiesRef.current[id];
    delete selectionsRef.current[id];
    if (activeIdRef.current === id) {
      const newActive = next[Math.min(idx, next.length - 1)] || null;
      setActiveBoth(newActive ? newActive.id : null);
      syncHistoryView(newActive ? newActive.id : null);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync per-document state when the active document changes.
  useEffect(() => {
    const id = activeId;
    const d = id ? docsRef.current.find((x) => x.id === id) || null : null;
    selectionRef.current = id ? selectionsRef.current[id] || null : null;
    setSelectionState(selectionRef.current);
    activePathIdRef.current = d?.activePathId ?? null;
    setActivePathIdState(d?.activePathId ?? null);
    channelViewRef.current = 'RGB'; setChannelViewState('RGB');
    setTextEdit(null); setCropRect(null); setSlices([]); setSamples([]); setQuickMask(false);
    syncHistoryView(id);
    if (d && prefsRef.current.fitOnOpen) window.setTimeout(() => fitDoc(d), 30);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeId]);

  // Keep the active path in sync when CanvasStage commits a new path.
  useEffect(() => {
    if (!doc) return;
    const wanted = doc.activePathId ?? null;
    if (wanted !== activePathIdRef.current) { activePathIdRef.current = wanted; setActivePathIdState(wanted); }
  }, [doc?.activePathId, doc?.paths.length, doc?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Quick mask overlay (ruby overlay on unselected pixels; view-only).
  useEffect(() => {
    if (!quickMask || !doc) { setQuickMaskUrl(null); return; }
    try {
      const c = document.createElement('canvas'); c.width = doc.width; c.height = doc.height;
      const x = c.getContext('2d')!;
      x.fillStyle = 'rgba(226, 36, 62, 0.55)'; x.fillRect(0, 0, c.width, c.height);
      if (selection) { x.globalCompositeOperation = 'destination-out'; x.drawImage(selection, 0, 0); x.globalCompositeOperation = 'source-over'; }
      setQuickMaskUrl(c.toDataURL('image/png'));
    } catch { setQuickMaskUrl(null); }
  }, [quickMask, selection, doc?.width, doc?.height]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fullscreen state listener.
  useEffect(() => {
    const onFs = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await rootRef.current?.requestFullscreen();
    } catch { notify('Fullscreen was blocked by the browser. F11 still works.', 'info'); }
  }, [notify]);

  // ---------- History navigation ----------
  const applyHistory = useCallback((id: string, index: number) => {
    const h = historiesRef.current[id];
    if (!h) return;
    h.index = clamp(index, 0, h.entries.length - 1);
    try {
      const d = JSON.parse(h.entries[h.index].snap) as ProDoc;
      preloadDocImages(d).catch(() => {});
      previewDoc(d);
      syncHistoryView(id);
      setTextEdit(null); setCropRect(null);
    } catch { notify('This history state could not be restored.', 'error'); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const undo = useCallback(() => {
    const d = docRef.current; if (!d) return;
    const h = historiesRef.current[d.id];
    if (h && h.index > 0) applyHistory(d.id, h.index - 1); else notify('Nothing to undo.', 'info');
  }, [applyHistory, notify]);
  const redo = useCallback(() => {
    const d = docRef.current; if (!d) return;
    const h = historiesRef.current[d.id];
    if (h && h.index < h.entries.length - 1) applyHistory(d.id, h.index + 1); else notify('Nothing to redo.', 'info');
  }, [applyHistory, notify]);
  const jumpHistory = useCallback((i: number) => { const d = docRef.current; if (d) applyHistory(d.id, i); }, [applyHistory]);

  // ---------- Recent .modus files ----------
  const addRecent = useCallback((d: ProDoc, size: number) => {
    const data = JSON.stringify({ format: 'modus-image-pro', version: 1, doc: d });
    let list = [{ id: uid('recent'), name: d.name, savedAt: Date.now(), size, data }, ...recentRef.current.filter((r) => r.name !== d.name)].slice(0, 5);
    for (let tries = 0; tries < 5; tries++) {
      try { localStorage.setItem(LS.recent, JSON.stringify(list)); break; }
      catch { if (list.length <= 1) { list = []; break; } list = list.slice(0, list.length - 1); }
    }
    recentRef.current = list; setRecentDocs(list);
  }, []);
  const clearRecent = () => { recentRef.current = []; setRecentDocs([]); try { localStorage.removeItem(LS.recent); } catch { /* ignore */ } };

  // ---------- Busy helper ----------
  const runBusy = useCallback(async (label: string, fn: () => Promise<void>) => {
    setBusyLabel(label);
    try { await fn(); }
    catch (e: any) { notify(e?.message || 'The operation failed.', 'error'); }
    finally { setBusyLabel(null); }
  }, [notify]);

  // ---------- Save / open / import ----------
  const saveModus = useCallback(async (nameOverride?: string) => {
    const d = docRef.current; if (!d) { notify('No document is open.', 'info'); return; }
    let target = d;
    if (nameOverride !== undefined) {
      const nm = nameOverride.replace(/\.modus$/i, '').trim();
      if (!nm) return;
      target = { ...d, name: nm };
      previewDoc(target);
      commitDoc(target, 'Rename document');
    }
    try {
      const blob = await exportDoc(target, 'modus');
      const fname = exportFileName(target, 'modus');
      downloadBlob(blob, fname);
      addRecent(target, blob.size);
      notify(`Saved ${fname} (.modus, full layers and settings).`, 'success');
    } catch (e: any) { notify(e?.message || 'Could not save the .modus project.', 'error'); }
  }, [addRecent, notify]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveAs = useCallback(() => {
    const d = docRef.current; if (!d) return;
    const n = window.prompt('Save project as (name without extension)', d.name);
    if (n && n.trim()) void saveModus(n.trim());
  }, [saveModus]);

  const openRecent = useCallback((r: RecentDoc) => {
    try {
      const parsed = JSON.parse(r.data);
      const d = parsed?.doc as ProDoc;
      if (!d || !Array.isArray(d.layers)) throw new Error('Invalid project data');
      openNewDoc(d, 'Open Recent');
      notify(`Opened “${d.name}” from recent projects.`, 'success');
    } catch (e: any) { notify(`Could not open recent project: ${e?.message || 'bad data'}`, 'error'); }
  }, [notify, openNewDoc]);

  const revertDoc = useCallback(() => {
    const d = docRef.current; if (!d) return;
    const h = historiesRef.current[d.id];
    if (h && h.index > 0) { applyHistory(d.id, 0); notify('Reverted to the first saved history state.', 'info'); }
    else notify('Already at the first history state.', 'info');
  }, [applyHistory, notify]);

  const handleFiles = useCallback(async (files: FileList | File[] | null) => {
    const list = Array.from(files || []);
    const asLayers = openAsLayersRef.current;
    openAsLayersRef.current = false;
    if (!list.length) return;
    for (const f of list) {
      setImportBusy(asLayers ? `Opening ${f.name} as layers…` : `Opening ${f.name}…`);
      try {
        const imp = await importFile(f);
        const cur = docRef.current;
        if (asLayers && cur) {
          const idMap = new Map<string, string>();
          for (const l of imp.layers) idMap.set(l.id, uid('layer'));
          const pasted = imp.layers.map((l) => ({
            ...l, id: idMap.get(l.id)!, parentId: l.parentId ? (idMap.get(l.parentId) || null) : null,
            x: l.x + Math.round((cur.width - imp.width) / 2), y: l.y + Math.round((cur.height - imp.height) / 2),
          }));
          const next = { ...cur, layers: [...cur.layers, ...pasted], selectedLayerId: pasted[pasted.length - 1]?.id || cur.selectedLayerId };
          commitDoc(next, `Open as Layers: ${f.name}`);
          notify(`Imported ${pasted.length} layer(s) from “${f.name}” into “${cur.name}”.`, 'success');
        } else {
          openNewDoc(imp, 'Open');
          notify(`Opened “${imp.name}” · ${imp.width} × ${imp.height} px · ${imp.layers.length} layer(s).`, 'success');
        }
      } catch (e: any) {
        notify(`Could not open “${f.name}”: ${e?.message || 'unsupported or damaged file'}`, 'error');
      } finally { setImportBusy(null); }
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [notify, openNewDoc]); // eslint-disable-line react-hooks/exhaustive-deps

  const openFromAsset = useCallback(async (assets: Asset[]) => {
    for (const a of assets) {
      setImportBusy(`Importing ${a.name}…`);
      try {
        const d = await importFileFromUrl(a.fileUrl, a.name);
        openNewDoc(d, 'Open from Asset Library');
        notify(`Imported “${d.name}” from the Asset Library (${d.width} × ${d.height}).`, 'success');
      } catch (e: any) {
        notify(`Could not import “${a.name}”: ${e?.message || 'unsupported asset type'}`, 'error');
      } finally { setImportBusy(null); }
    }
  }, [notify, openNewDoc]);

  const exportQuick = useCallback(async (fmt: ExportFormat) => {
    const d = docRef.current; if (!d) { notify('No document is open.', 'info'); return; }
    await runBusy(`Exporting ${fmt.toUpperCase()}…`, async () => {
      const blob = await exportDoc(d, fmt, { quality: 0.92 });
      const fname = exportFileName(d, fmt);
      downloadBlob(blob, fname);
      notify(`Exported ${fname} (${(blob.size / 1024).toFixed(0)} KB).`, 'success');
    });
  }, [notify, runBusy]);

  const printComposite = useCallback(async () => {
    const d = docRef.current; if (!d) return;
    try {
      const url = await renderDocDataURL(d);
      const win = window.open('', '_blank');
      if (!win) { notify('Allow pop-ups to print the document.', 'error'); return; }
      win.document.write(`<html><head><title>${d.name.replace(/[<>&]/g, '')}</title><style>@page{margin:10mm}body{margin:0;display:flex;justify-content:center;align-items:center;min-height:100vh;background:#fff}img{max-width:100%;max-height:98vh}</style></head><body><img src="${url}" onload="setTimeout(function(){window.focus();window.print();},150)"/></body></html>`);
      win.document.close();
    } catch (e: any) { notify(`Print failed: ${e?.message || 'could not render the document'}`, 'error'); }
  }, [notify]);

  const duplicateDoc = useCallback(() => {
    const d = docRef.current; if (!d) return;
    const copy: ProDoc = JSON.parse(JSON.stringify(d));
    copy.id = uid('doc'); copy.name = `${d.name} copy`; copy.createdAt = new Date().toISOString(); copy.modifiedAt = copy.createdAt;
    openNewDoc(copy, 'Duplicate document');
    notify(`Duplicated document as “${copy.name}”.`, 'success');
  }, [notify, openNewDoc]);

  // ---------- Image-size operations ----------
  const applyImageSize = useCallback(async (o: { width: number; height: number; resolution: number }) => {
    setImageSizeOpen(false);
    await runBusy('Resizing image…', async () => {
      const d = docRef.current; if (!d) return;
      let next = await resizeDocument(d, o.width, o.height);
      if (next.resolution !== o.resolution) next = { ...next, resolution: o.resolution };
      commitDoc(next, 'Image Size');
      setSelection(null); setCropRect(null); await preloadDocImages(next); await ensureImage(next.layers[0]?.src || '');
      window.setTimeout(() => fitDoc(next), 20);
      notify(`Image resized to ${next.width} × ${next.height} px at ${next.resolution} ppi.`, 'success');
    });
  }, [fitDoc, notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyCanvasSize = useCallback(async (o: { width: number; height: number; anchor: CanvasAnchor }) => {
    setCanvasSizeOpen(false);
    await runBusy('Resizing canvas…', async () => {
      const d = docRef.current; if (!d) return;
      const next = await resizeCanvasDoc(d, o.width, o.height, o.anchor);
      commitDoc(next, 'Canvas Size');
      setSelection(null); setCropRect(null); await preloadDocImages(next);
      window.setTimeout(() => fitDoc(next), 20);
      notify(`Canvas resized to ${next.width} × ${next.height} px (anchor: ${o.anchor}).`, 'success');
    });
  }, [fitDoc, notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  const rotateImage = useCallback(async (degrees: 90 | 180 | 270 | -90 | -180 | -270) => {
    await runBusy('Rotating image…', async () => {
      const d = docRef.current; if (!d) return;
      const next = await rotateDocument(d, degrees);
      commitDoc(next, `Rotate ${Math.abs(degrees) === 90 ? '90°' : Math.abs(degrees) === 180 ? '180°' : '270°'}`);
      setSelection(null); setCropRect(null); fitDoc(next);
      notify(`Image rotated ${Math.abs(degrees)}° ${degrees > 0 ? 'clockwise' : 'counterclockwise'}.`, 'success');
    });
  }, [fitDoc, notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  const rotateArbitrary = useCallback(() => {
    const d = docRef.current; if (!d) return;
    const raw = window.prompt('Arbitrary rotation angle in degrees (positive = clockwise)', '15');
    if (raw === null) return;
    const angle = Number(raw);
    if (!Number.isFinite(angle) || angle === 0) { notify('Enter a non-zero angle.', 'info'); return; }
    void runBusy('Rotating image…', async () => {
      const cur = docRef.current; if (!cur) return;
      const next = await rotateFlatDoc(cur, angle, 'expand');
      commitDoc(next, `Arbitrary rotate ${angle}°`); setSelection(null); setCropRect(null); fitDoc(next);
      notify(`Image rotated ${angle}° and canvas expanded to ${next.width} × ${next.height} px.`, 'success');
    });
  }, [fitDoc, notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  const flipCanvas = useCallback(async (dir: 'horizontal' | 'vertical') => {
    await runBusy('Flipping canvas…', async () => {
      let next = docRef.current; if (!next) return;
      for (const l of [...next.layers]) {
        if (l.type === 'raster' || l.type === 'paint') next = await flipLayerPixels(next, l.id, dir);
      }
      const W = next.width, H = next.height;
      next = { ...next, layers: next.layers.map((l) => {
        if (l.type === 'group') return l;
        return dir === 'horizontal' ? { ...l, x: W - l.x - l.width, rotation: -(l.rotation || 0) } : { ...l, y: H - l.y - l.height, rotation: -(l.rotation || 0) };
      }) };
      commitDoc(next, dir === 'horizontal' ? 'Flip canvas horizontal' : 'Flip canvas vertical');
      setSelection(null); setCropRect(null);
      notify(`Canvas flipped ${dir}ly.`, 'success');
    });
  }, [notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  const cropRectRef = useRef<Rect | null>(null);
  useEffect(() => { cropRectRef.current = cropRect; }, [cropRect]);
  const updateCropRect = useCallback((r: Rect | null) => { cropRectRef.current = r; setCropRect(r); }, []);

  const applyCrop = useCallback(async () => {
    const d = docRef.current; const rect = cropRectRef.current;
    if (!d || !rect) { notify('Draw a crop box first with the Crop tool.', 'info'); return; }
    await runBusy('Cropping…', async () => {
      let base = d; let r = rect;
      const straighten = Number(optsRef.current.cropStraighten) || 0;
      if (straighten) {
        base = await rotateFlatDoc(d, -straighten, 'expand');
        const sx = base.width / d.width, sy = base.height / d.height;
        r = { x: rect.x * sx, y: rect.y * sy, w: rect.w * sx, h: rect.h * sy };
      }
      const x = clamp(Math.round(r.x), 0, base.width - 1), y = clamp(Math.round(r.y), 0, base.height - 1);
      const w = Math.max(1, Math.min(Math.round(r.w), base.width - x)), h = Math.max(1, Math.min(Math.round(r.h), base.height - y));
      const res = await cropDocument(base, { x, y, w, h }, Boolean(optsRef.current.cropDelete));
      commitDoc(res.doc, 'Crop');
      cropRectRef.current = null; setCropRect(null); setSelection(null); fitDoc(res.doc);
      notify(`Cropped to ${res.doc.width} × ${res.doc.height} px${optsRef.current.cropDelete ? ' (cropped pixels deleted)' : ' (pixels kept outside canvas)'}.`, 'success');
    });
  }, [fitDoc, notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  const trimImage = useCallback(async () => {
    await runBusy('Trimming transparent edges…', async () => {
      const d = docRef.current; if (!d) return;
      const res = await trimTransparent(d);
      if (!res.rect) { notify('Nothing to trim: the image has no transparent border.', 'info'); return; }
      commitDoc(res.doc, 'Trim'); setSelection(null); fitDoc(res.doc);
      notify(`Trimmed transparent edges to ${res.doc.width} × ${res.doc.height} px.`, 'success');
    });
  }, [fitDoc, notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  const cropToSelection = useCallback(async () => {
    const d = docRef.current; const sel = selectionRef.current;
    if (!d) return;
    if (!sel) { notify('Make a selection first.', 'info'); return; }
    const b = selectionBounds(sel);
    if (!b) { notify('The selection is empty.', 'info'); return; }
    await runBusy('Cropping to selection…', async () => {
      const res = await cropDocument(d, b, false);
      commitDoc(res.doc, 'Crop to Selection'); setSelection(null); fitDoc(res.doc);
      notify(`Cropped to selection (${res.doc.width} × ${res.doc.height} px).`, 'success');
    });
  }, [fitDoc, notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  const fitCanvasToLayers = useCallback(async () => {
    const d = docRef.current; if (!d) return;
    if (d.layers.length === 1 && d.layers[0].x <= 0 && d.layers[0].y <= 0 && d.layers[0].x + d.layers[0].width >= d.width && d.layers[0].y + d.layers[0].height >= d.height) { notify('The canvas already fits all layers.', 'info'); return; }
    await runBusy('Fitting canvas to layers…', async () => {
      const cur = docRef.current; if (!cur) return;
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      for (const l of cur.layers) {
        if (l.type === 'group') continue;
        minX = Math.min(minX, l.x); minY = Math.min(minY, l.y); maxX = Math.max(maxX, l.x + l.width); maxY = Math.max(maxY, l.y + l.height);
      }
      if (!Number.isFinite(minX)) { notify('No layers to fit.', 'info'); return; }
      const x = clamp(Math.round(minX), 0, cur.width - 1), y = clamp(Math.round(minY), 0, cur.height - 1);
      const w = Math.max(1, Math.min(Math.round(maxX) - x, cur.width - x)), h = Math.max(1, Math.min(Math.round(maxY) - y, cur.height - y));
      if (x === 0 && y === 0 && w === cur.width && h === cur.height) { notify('The canvas already fits all layers.', 'info'); return; }
      const res = await cropDocument(cur, { x, y, w, h }, false);
      commitDoc(res.doc, 'Fit Canvas to Layers'); setSelection(null); fitDoc(res.doc);
      notify(`Canvas fitted to layers (${res.doc.width} × ${res.doc.height} px).`, 'success');
    });
  }, [fitDoc, notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  const mergeVisible = useCallback(async (label = 'Merge Visible') => {
    await runBusy(label + '…', async () => {
      const d = docRef.current; if (!d) return;
      if (d.layers.length <= 1) { notify('Nothing to merge: the document has one layer.', 'info'); return; }
      const next = await flattenDocAsync(d);
      commitDoc(next, label); setSelection(null); setCropRect(null);
      notify(`${label}: all visible pixels merged into one layer.`, 'success');
    });
  }, [notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Auto adjustments ----------
  const collectStats = async (d: ProDoc) => {
    const comp = await renderComposite(d);
    const data = comp.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, comp.width, comp.height).data;
    const W = comp.width, H = comp.height;
    const lumHist = new Uint32Array(256);
    const chanHists = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    let sr = 0, sg = 0, sb = 0, n = 0;
    const step = Math.max(1, Math.floor(Math.sqrt((W * H) / 100000)));
    for (let y = 0; y < H; y += step) for (let x = 0; x < W; x += step) {
      const i = (y * W + x) * 4; if (data[i + 3] < 8) continue;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      chanHists[0][r]++; chanHists[1][g]++; chanHists[2][b]++;
      lumHist[Math.round(0.299 * r + 0.587 * g + 0.114 * b)]++;
      sr += r; sg += g; sb += b; n++;
    }
    const pct = (hist: Uint32Array, p: number) => { let total = 0; for (let i = 0; i < 256; i++) total += hist[i]; if (!total) return 0; let acc = 0; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc >= total * p) return i; } return 255; };
    return { lumHist, chanHists, avg: [n ? sr / n : 128, n ? sg / n : 128, n ? sb / n : 128], n, pct };
  };

  const runAuto = useCallback(async (kind: 'tone' | 'contrast' | 'color') => {
    const d = docRef.current; const layer = d ? findLayer(d, d.selectedLayerId) : null;
    if (!d || !layer) { notify('Select a layer to auto-correct.', 'info'); return; }
    if (layer.type === 'group') { notify('Auto corrections need a layer, not a group.', 'info'); return; }
    await runBusy(kind === 'tone' ? 'Auto Tone…' : kind === 'contrast' ? 'Auto Contrast…' : 'Auto Color…', async () => {
      const cur = docRef.current; const tgt = cur ? findLayer(cur, cur.selectedLayerId) : null; if (!cur || !tgt) return;
      const stats = await collectStats(cur);
      let next: ProDoc; let label = 'Auto Tone'; let summary = '';
      if (kind === 'color') {
        const avg = stats.avg; const target = (avg[0] + avg[1] + avg[2]) / 3;
        const gr = clamp((target / Math.max(1, avg[0])) * 100, 25, 200), gg = clamp((target / Math.max(1, avg[1])) * 100, 25, 200), gb = clamp((target / Math.max(1, avg[2])) * 100, 25, 200);
        next = await applyEffectToLayer(cur, tgt.id, 'adjustment', 'channel_mixer', { red: gr, green: gg, blue: gb, monochrome: false }, selectionRef.current);
        label = 'Auto Color'; summary = `channel gains R ${gr.toFixed(0)}% · G ${gg.toFixed(0)}% · B ${gb.toFixed(0)}%`;
      } else {
        let lo: number, hi: number;
        if (kind === 'tone') { lo = stats.pct(stats.lumHist, 0.01); hi = stats.pct(stats.lumHist, 0.99); }
        else {
          lo = (stats.pct(stats.chanHists[0], 0.005) + stats.pct(stats.chanHists[1], 0.005) + stats.pct(stats.chanHists[2], 0.005)) / 3;
          hi = (stats.pct(stats.chanHists[0], 0.995) + stats.pct(stats.chanHists[1], 0.995) + stats.pct(stats.chanHists[2], 0.995)) / 3;
        }
        if (hi <= lo + 2) { notify('The image is too flat to auto-correct.', 'info'); return; }
        next = await applyEffectToLayer(cur, tgt.id, 'adjustment', 'levels', { black: Math.round(lo), white: Math.round(hi), gamma: 1, outBlack: 0, outWhite: 255 }, selectionRef.current);
        label = kind === 'tone' ? 'Auto Tone' : 'Auto Contrast';
        summary = `input levels ${Math.round(lo)} – ${Math.round(hi)}`;
      }
      commitDoc(next, label);
      notify(`${label} applied (${summary}).`, 'success');
    });
  }, [notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Layer effects (typed ProLayerEffects entries used by the shared engine) ----------
  type StyleKey = 'dropShadow' | 'innerShadow' | 'outerGlow' | 'innerGlow' | 'stroke' | 'bevel';
  const STYLE_KEY: Record<string, StyleKey> = { drop_shadow: 'dropShadow', inner_shadow: 'innerShadow', outer_glow: 'outerGlow', inner_glow: 'innerGlow', stroke: 'stroke', bevel_emboss: 'bevel' };
  const STYLE_DEFAULTS: Record<string, any> = {
    drop_shadow: { enabled: true, color: '#000000', opacity: 0.65, distance: 11, blur: 10, angle: 45 },
    inner_shadow: { enabled: true, color: '#000000', opacity: 0.65, distance: 6, blur: 8, angle: 45 },
    outer_glow: { enabled: true, color: '#ff2333', opacity: 0.7, blur: 12 },
    inner_glow: { enabled: true, color: '#ffffff', opacity: 0.7, blur: 12 },
    stroke: { enabled: true, color: '#ff2333', width: 4 },
    bevel: { enabled: true, depth: 100, size: 5, angle: 135, highlight: '#ffffff', shadow: '#000000' },
  };
  const paramsToStyleEntry = (effectId: string, params: Record<string, any>) => {
    const base = { ...STYLE_DEFAULTS[effectId], enabled: true };
    const n = (k: string, d: number) => Number.isFinite(Number(params[k])) ? Number(params[k]) : d;
    if (effectId === 'drop_shadow' || effectId === 'inner_shadow') {
      const dx = n('dx', 8), dy = n('dy', 8);
      return { ...base, color: params.color ?? base.color, opacity: clamp(n('opacity', 65) / 100, 0, 1), distance: Math.hypot(dx, dy), angle: Math.atan2(dy, dx) * 180 / Math.PI, blur: n('blur', base.blur) };
    }
    if (effectId === 'outer_glow' || effectId === 'inner_glow') return { ...base, blur: n('blur', base.blur), opacity: clamp(n('opacity', 70) / 100, 0, 1), color: params.color ?? base.color };
    if (effectId === 'stroke') return { ...base, width: Math.max(1, n('width', 4)), color: params.color ?? base.color };
    if (effectId === 'bevel_emboss') return { ...base, depth: n('depth', 100), size: n('size', 5), angle: n('angle', 135), highlight: params.highlight ?? base.highlight, shadow: params.shadow ?? base.shadow };
    return { ...base, ...params };
  };
  const styleEntryToParams = (effectId: string, entry: any): Record<string, any> | undefined => {
    if (!entry) return undefined;
    if (effectId === 'drop_shadow' || effectId === 'inner_shadow') return { dx: Math.round(Math.cos((entry.angle || 0) * Math.PI / 180) * (entry.distance || 0)), dy: Math.round(Math.sin((entry.angle || 0) * Math.PI / 180) * (entry.distance || 0)), blur: entry.blur, opacity: Math.round((entry.opacity ?? 0.65) * 100), color: entry.color };
    if (effectId === 'outer_glow' || effectId === 'inner_glow') return { blur: entry.blur, opacity: Math.round((entry.opacity ?? 0.7) * 100), spread: 0, color: entry.color };
    if (effectId === 'stroke') return { width: entry.width, opacity: 100, color: entry.color };
    if (effectId === 'bevel_emboss') return { depth: entry.depth, size: entry.size, angle: entry.angle, highlight: entry.highlight, shadow: entry.shadow };
    return undefined;
  };

  // ---------- Effects ----------
  const openEffect = useCallback((kind: 'adjustment' | 'filter', effectId: string, initial?: Record<string, any>, target: 'layer' | 'layerStyle' = 'layer', layerIdOverride?: string) => {
    const d = docRef.current; if (!d) { notify('Open a document first.', 'info'); return; }
    const layer = layerIdOverride ? findLayer(d, layerIdOverride) : findLayer(d, d.selectedLayerId);
    if (!layer) { notify('Select a layer first.', 'info'); return; }
    if (target === 'layer' && layer.type === 'group') { notify('Select a layer inside the group; effects do not apply to group containers.', 'info'); return; }
    setEffectDlg({ kind, effectId, target, layerId: layer.id, initial });
  }, [notify]);

  const applyDialogEffect = useCallback(async (params: Record<string, any>) => {
    const fx = effectDlg; const d = docRef.current; if (!fx || !d) return;
    const def = getEffectDef(fx.effectId); if (!def) throw new Error('Unknown effect.');
    if (fx.target === 'layerStyle') {
      const layer = findLayer(d, fx.layerId); if (!layer) throw new Error('The target layer no longer exists.');
      const styleKey = STYLE_KEY[fx.effectId]; if (!styleKey) throw new Error('This effect is not a layer style.');
      const effects = { ...(layer.effects || {}), [styleKey]: paramsToStyleEntry(fx.effectId, params) } as any;
      const next = updateLayer(d, fx.layerId, { effects });
      commitDoc(next, `${def.label} layer style`);
      notify(`${def.label} added as a live layer effect.`, 'success');
      return;
    }
    const next = await applyEffectToLayer(d, fx.layerId, fx.kind, fx.effectId, params, selectionRef.current);
    commitDoc(next, def.label);
    lastFilterRef.current = { kind: fx.kind, effectId: fx.effectId, params };
    notify(`${def.label} applied${selectionRef.current ? ' inside the selection' : ''}.`, 'success');
  }, [effectDlg, notify]); // eslint-disable-line react-hooks/exhaustive-deps

  const repeatLastEffect = useCallback(async () => {
    const last = lastFilterRef.current; const d = docRef.current;
    if (!last || !d) { notify('No filter or adjustment has been applied yet.', 'info'); return; }
    const layer = findLayer(d, d.selectedLayerId);
    if (!layer || layer.type === 'group') { notify('Select a layer to repeat the last effect.', 'info'); return; }
    await runBusy('Repeating effect…', async () => {
      const cur = docRef.current; if (!cur) return;
      const def = getEffectDef(last.effectId);
      const next = await applyEffectToLayer(cur, cur.selectedLayerId!, last.kind, last.effectId, last.params, selectionRef.current);
      commitDoc(next, `Repeat ${def?.label || 'effect'}`);
      notify(`Repeated ${def?.label || 'last effect'} with the same settings.`, 'success');
    });
  }, [notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Layer operations ----------
  const layerAddRaster = useCallback(() => {
    const d = docRef.current; if (!d) { notify('Open a document first.', 'info'); return; }
    const cur = findLayer(d, d.selectedLayerId);
    const parentId = cur && cur.type === 'group' ? cur.id : (cur?.parentId || null);
    const l = createRasterLayer(newLayerName(d, 'Layer'), d.width, d.height, { parentId });
    commitDoc(addLayer(d, l), 'New layer');
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  const layerAddGroup = useCallback(() => {
    const d = docRef.current; if (!d) return;
    const count = d.layers.filter((l) => l.type === 'group').length;
    const g = createGroupLayer(`Group ${count + 1}`);
    commitDoc(addLayer(d, g), 'New layer group');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const layerDelete = useCallback((id: string) => {
    const d = docRef.current; if (!d) return;
    const target = findLayer(d, id); if (!target) return;
    const ids = [id, ...getDescendants(d, id).map((x) => x.id)];
    let next = removeLayers(d, ids);
    if (!next.layers.length) next = addLayer(next, createRasterLayer('Layer 1', next.width, next.height));
    if (!next.selectedLayerId || !findLayer(next, next.selectedLayerId)) next = { ...next, selectedLayerId: next.layers[next.layers.length - 1]?.id || null };
    if (textEdit && ids.includes(textEdit.layerId)) setTextEdit(null);
    commitDoc(next, 'Delete layer');
    notify(`Deleted “${target.name}”.`, 'info');
  }, [notify, textEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  const layerDuplicate = useCallback((id: string) => {
    const d = docRef.current; if (!d) return;
    const res = duplicateLayer(d, id);
    if (res.id) { commitDoc(res.doc, 'Duplicate layer'); notify('Layer duplicated.', 'success'); }
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  const layerRasterize = useCallback(async (id: string) => {
    const d = docRef.current; if (!d) return;
    const l = findLayer(d, id);
    if (!l) return;
    if (l.type === 'raster' || l.type === 'paint') { notify('This layer is already a pixel layer.', 'info'); return; }
    if (l.type === 'group') { notify('Groups are containers and cannot be rasterized. Rasterize a child layer or merge visible.', 'info'); return; }
    await runBusy('Rasterizing layer…', async () => {
      const cur = docRef.current; if (!cur) return;
      const next = await rasterizeLayerInDoc(cur, id);
      commitDoc(next, `Rasterize ${l.name}`);
      notify(`“${l.name}” rasterized to pixels. Live text/shape properties are now baked in.`, 'success');
    });
  }, [notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  const layerMergeDown = useCallback(async (id: string) => {
    const d = docRef.current; if (!d) return;
    const target = findLayer(d, id); if (!target) return;
    const fail = (msg: string) => notify(msg, 'info');
    if (target.type === 'group') {
      const desc = getDescendants(d, target.id);
      if (!desc.some((x) => x.type !== 'group')) { fail('This group has no pixel content to merge.'); return; }
      await runBusy('Merging group…', async () => {
        const cur = docRef.current; if (!cur) return;
        const res = await mergeLayersToRaster(cur, [target.id, ...desc.map((x) => x.id)], target.name);
        commitDoc(res.doc, 'Merge group'); notify(`Group “${target.name}” merged into one layer.`, 'success');
      });
      return;
    }
    const siblings = d.layers.filter((l) => (l.parentId || null) === (target.parentId || null));
    const idx = siblings.findIndex((l) => l.id === target.id);
    if (idx <= 0) { fail('No layer below this layer to merge with.'); return; }
    const below = siblings[idx - 1];
    if (below.type === 'group') { fail('The layer below is a group. Move this layer below the group to merge.'); return; }
    await runBusy('Merging down…', async () => {
      const cur = docRef.current; if (!cur) return;
      const res = await mergeLayersToRaster(cur, [below.id, target.id], below.name);
      commitDoc(res.doc, 'Merge down');
      if (textEdit && (textEdit.layerId === below.id || textEdit.layerId === target.id)) setTextEdit(null);
      notify(`Merged “${target.name}” down into “${below.name}”.`, 'success');
    });
  }, [notify, runBusy, textEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  const layerRaise = useCallback((id: string) => { const d = docRef.current; if (!d) return; commitDoc(reorderWithinParent(d, id, 'up'), 'Raise layer'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const layerLower = useCallback((id: string) => { const d = docRef.current; if (!d) return; commitDoc(reorderWithinParent(d, id, 'down'), 'Lower layer'); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const layerMoveTo = useCallback((layerId: string, targetId: string, pos: 'above' | 'below' | 'inside') => {
    const d = docRef.current; if (!d || layerId === targetId) return;
    const moving = findLayer(d, layerId), target = findLayer(d, targetId);
    if (!moving || !target) return;
    if (moving.type === 'group' && (targetId === moving.id || getDescendants(d, moving.id).some((x) => x.id === targetId))) { notify('A group cannot be moved inside itself.', 'error'); return; }
    const next = moveLayer(d, layerId, targetId, target.type === 'group' ? pos : (pos === 'inside' ? 'above' : pos));
    commitDoc(next, 'Reorder layers');
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  const layerMaskFromSelection = useCallback((id: string) => {
    const d = docRef.current; const sel = selectionRef.current; if (!d) return;
    const l = findLayer(d, id); if (!l) return;
    if (l.type === 'group') { notify('Layer masks apply to pixel, text, shape and vector layers, not group containers.', 'info'); return; }
    if (!sel) { notify('Make a selection first to create a mask from it.', 'info'); return; }
    const maskSrc = createMaskFromSelection(d, sel);
    commitDoc(updateLayer(d, id, { maskSrc, maskEnabled: true }), 'Add layer mask');
    notify('Layer mask added from the active selection.', 'success');
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  const layerAddMaskAll = useCallback((id: string, reveal: boolean) => {
    const d = docRef.current; if (!d) return;
    const l = findLayer(d, id); if (!l) return;
    if (l.type === 'group') { notify('Layer masks apply to layers, not group containers.', 'info'); return; }
    const c = document.createElement('canvas'); c.width = d.width; c.height = d.height;
    const x = c.getContext('2d')!;
    x.fillStyle = reveal ? '#ffffff' : '#000000'; x.fillRect(0, 0, c.width, c.height);
    commitDoc(updateLayer(d, id, { maskSrc: canvasDataURL(c), maskEnabled: true }), reveal ? 'Reveal All mask' : 'Hide All mask');
    notify(reveal ? 'Added a white (Reveal All) layer mask.' : 'Added a black (Hide All) layer mask.', 'success');
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  const layerDeleteMask = useCallback((id: string) => { const d = docRef.current; if (!d) return; commitDoc(updateLayer(d, id, { maskSrc: null, maskEnabled: true }), 'Delete layer mask'); notify('Layer mask deleted.', 'info'); }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps
  const layerToggleMask = useCallback((id: string) => { const d = docRef.current; if (!d) return; const l = findLayer(d, id); if (!l) return; commitDoc(updateLayer(d, id, { maskEnabled: l.maskEnabled === false }), 'Toggle layer mask'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const layerRename = useCallback((id: string, name: string) => { const d = docRef.current; if (!d) return; commitDoc(updateLayer(d, id, { name }), 'Rename layer'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const layerSelect = useCallback((id: string) => { const d = docRef.current; if (!d || d.selectedLayerId === id) return; if (textEdit && textEdit.layerId !== id) setTextEdit(null); previewDoc({ ...d, selectedLayerId: id }); }, [textEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  const layerSetProps = useCallback((patch: Partial<ProLayer>, label: string, id?: string) => {
    const d = docRef.current; if (!d) return;
    const lid = id || d.selectedLayerId; if (!lid) return;
    let next = updateLayer(d, lid, patch);
    const l = findLayer(next, lid);
    if (l && l.type === 'text' && patch.text !== undefined) {
      const m = measureTextLayer(l);
      next = updateLayer(next, lid, { width: m.width, height: m.height });
    }
    commitDoc(next, label);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const layerAlign = useCallback((kind: 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom') => {
    const d = docRef.current; if (!d) return;
    const l = findLayer(d, d.selectedLayerId);
    if (!l || l.type === 'group') { notify('Select a layer to align.', 'info'); return; }
    const x = kind === 'left' ? 0 : kind === 'hcenter' ? Math.round((d.width - l.width) / 2) : kind === 'right' ? Math.round(d.width - l.width) : l.x;
    const y = kind === 'top' ? 0 : kind === 'vcenter' ? Math.round((d.height - l.height) / 2) : kind === 'bottom' ? Math.round(d.height - l.height) : l.y;
    commitDoc(updateLayer(d, l.id, { x, y }), 'Align layer');
    notify(`Aligned layer ${kind}.`, 'success');
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  const layerDistribute = useCallback((axis: 'h' | 'v') => {
    const d = docRef.current; if (!d) return;
    const target = findLayer(d, d.selectedLayerId);
    if (!target || target.type === 'group') { notify('Select a layer to distribute.', 'info'); return; }
    const siblings = d.layers.filter((l) => (l.parentId || null) === (target.parentId || null) && l.type !== 'group');
    if (siblings.length < 3) {
      const x = axis === 'h' ? Math.round((d.width - target.width) / 2) : target.x;
      const y = axis === 'v' ? Math.round((d.height - target.height) / 2) : target.y;
      commitDoc(updateLayer(d, target.id, { x, y }), 'Distribute layer');
      notify(`Centered the active layer ${axis === 'h' ? 'horizontally' : 'vertically'} (fewer than 3 layers in this group).`, 'info');
      return;
    }
    const sorted = [...siblings].sort((a, b) => (axis === 'h' ? a.x - b.x : a.y - b.y));
    const start = axis === 'h' ? sorted[0].x : sorted[0].y;
    const last = sorted[sorted.length - 1];
    const end = axis === 'h' ? last.x + last.width : last.y + last.height;
    const total = sorted.reduce((s, l) => s + (axis === 'h' ? l.width : l.height), 0);
    const gap = (end - start - total) / (sorted.length - 1);
    const posMap = new Map<string, number>();
    let cursor = start;
    for (const l of sorted) { posMap.set(l.id, Math.round(cursor)); cursor += (axis === 'h' ? l.width : l.height) + gap; }
    const next = { ...d, layers: d.layers.map((l) => { const p = posMap.get(l.id); if (p === undefined) return l; return axis === 'h' ? { ...l, x: p } : { ...l, y: p }; }) };
    commitDoc(next, axis === 'h' ? 'Distribute horizontally' : 'Distribute vertically');
    notify(`Distributed ${sorted.length} layers ${axis === 'h' ? 'horizontally' : 'vertically'}.`, 'success');
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Alpha channels (selections) ----------
  const saveAlphaFromSelection = useCallback(() => {
    const d = docRef.current; const sel = selectionRef.current; if (!d) return;
    if (!sel) { notify('Make a selection first to save it as an alpha channel.', 'info'); return; }
    const list = d.alphaChannels || [];
    const ch = { id: uid('alpha'), name: `Alpha ${list.length + 1}`, src: canvasDataURL(sel) };
    commitDoc({ ...d, alphaChannels: [...list, ch] }, 'Save selection');
    notify(`Selection saved as alpha channel “${ch.name}”.`, 'success');
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  const deleteAlphaChannel = useCallback((id: string) => {
    const d = docRef.current; if (!d) return;
    const next = { ...d, alphaChannels: (d.alphaChannels || []).filter((a) => a.id !== id) };
    if (channelViewRef.current === `sel:${id}`) setChannelView('RGB');
    commitDoc(next, 'Delete alpha channel');
    notify('Alpha channel deleted.', 'info');
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadAlphaSelection = useCallback(async (id: string) => {
    const d = docRef.current; if (!d) return;
    const ch = (d.alphaChannels || []).find((a) => a.id === id); if (!ch) { notify('Alpha channel not found.', 'error'); return; }
    const img = await ensureImage(ch.src); if (!img) { notify('Could not load the alpha channel image.', 'error'); return; }
    const c = document.createElement('canvas'); c.width = d.width; c.height = d.height;
    c.getContext('2d')!.drawImage(img, 0, 0);
    setSelection(c); setChannelView('RGB');
    notify(`Loaded “${ch.name}” as the active selection.`, 'success');
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Paths ----------
  const createNewPath = useCallback(() => {
    const d = docRef.current; if (!d) return;
    const count = (d.paths || []).length;
    const path: ProPath = { id: uid('path'), name: `Path ${count + 1}`, points: [], closed: false, visible: true };
    const next = { ...d, paths: [...(d.paths || []), path], activePathId: path.id };
    commitDoc(next, 'New path'); activePathIdRef.current = path.id; setActivePathIdState(path.id);
    notify(`Created “${path.name}”. Use the Pen tool to add anchors.`, 'info');
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  const pathToSelection = useCallback((id: string) => {
    const d = docRef.current; if (!d) return;
    const path = (d.paths || []).find((p) => p.id === id); if (!path) { notify('Select a path first.', 'info'); return; }
    if (path.points.length < 3) { notify('This path needs at least 3 anchor points to become a selection.', 'info'); return; }
    setSelection(selectionFromPath(path, d));
    notify(`Loaded “${path.name}” as the active selection.`, 'success');
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  const selectionToPath = useCallback(() => {
    const d = docRef.current; const sel = selectionRef.current; if (!d) return;
    if (!sel) { notify('Make a selection first to convert it to a path.', 'info'); return; }
    const pts = selectionToPathPoints(sel);
    if (pts.length < 3) { notify('The selection is too small or empty to trace into a path.', 'info'); return; }
    const path: ProPath = { id: uid('path'), name: `Work Path ${(d.paths || []).length + 1}`, points: pts, closed: true, visible: true };
    const next = { ...d, paths: [...(d.paths || []), path], activePathId: path.id };
    commitDoc(next, 'Make Work Path'); activePathIdRef.current = path.id; setActivePathIdState(path.id);
    notify(`Created “${path.name}” from the selection (${pts.length} anchors).`, 'success');
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  const layerStrokePath = useCallback(async (pathId: string, width: number, color: string, opacity: number) => {
    const d = docRef.current; const path = d ? (d.paths || []).find((p) => p.id === pathId) : null;
    if (!d || !path) { notify('Select a path first.', 'info'); return; }
    if (path.points.length < 2) { notify('This path has no stroke geometry yet.', 'info'); return; }
    await runBusy('Stroking path…', async () => {
      const cur = docRef.current; if (!cur) return;
      const layer = findLayer(cur, cur.selectedLayerId); if (!layer) { notify('Select a layer first.', 'info'); return; }
      if (layer.locked || layer.lockPixels) { notify('This layer is locked.', 'error'); return; }
      const next = await paintPathOnLayer(cur, path, color, width, false, opacity);
      commitDoc(next, 'Stroke path'); notify(`Stroked “${path.name}”.`, 'success');
    });
  }, [notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  const layerFillPath = useCallback(async (pathId: string, color?: string, opacity = 1) => {
    const d = docRef.current; const path = d ? (d.paths || []).find((p) => p.id === pathId) : null;
    if (!d || !path) { notify('Select a path first.', 'info'); return; }
    if (path.points.length < 3) { notify('This path needs at least 3 anchors to fill.', 'info'); return; }
    await runBusy('Filling path…', async () => {
      const cur = docRef.current; if (!cur) return;
      const next = await paintPathOnLayer(cur, { ...path, closed: true }, color || fgRef.current, 0, true, opacity);
      commitDoc(next, 'Fill path'); notify(`Filled “${path.name}”.`, 'success');
    });
  }, [notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  const deletePath = useCallback((id: string) => {
    const d = docRef.current; if (!d) return;
    const paths = (d.paths || []).filter((p) => p.id !== id);
    const nextActive = d.activePathId === id ? (paths[paths.length - 1]?.id ?? null) : (d.activePathId ?? null);
    commitDoc({ ...d, paths, activePathId: nextActive }, 'Delete path');
    activePathIdRef.current = nextActive; setActivePathIdState(nextActive);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const renamePath = useCallback((id: string, name: string) => { const d = docRef.current; if (!d) return; commitDoc({ ...d, paths: (d.paths || []).map((p) => (p.id === id ? { ...p, name } : p)) }, 'Rename path'); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Clipboard ----------
  const copyClipboard = useCallback(async () => {
    const d = docRef.current; if (!d) return;
    const sel = selectionRef.current;
    const data = await copySelectionPixels(d, sel);
    if (!data) { notify('The selection is empty.', 'info'); return; }
    clipboardRef.current = data;
    notify(sel ? `Copied selection (${data.width} × ${data.height} px).` : `Copied flattened composite (${data.width} × ${data.height} px).`, 'success');
  }, [notify]);

  const pasteClipboard = useCallback(async () => {
    const clip = clipboardRef.current; if (!clip) { notify('Clipboard is empty. Copy a selection first.', 'info'); return; }
    if (!docRef.current) { notify('Open a document first.', 'info'); return; }
    await runBusy('Pasting…', async () => {
      const cur = docRef.current; if (!cur) return;
      await ensureImage(clip.src);
      const layer = createRasterLayer('Pasted Layer', clip.width, clip.height, { src: clip.src, x: clip.x, y: clip.y });
      commitDoc(addLayer(cur, layer), 'Paste');
      notify('Pasted as a new layer at the copied position.', 'success');
    });
  }, [notify, runBusy]);

  const cutClipboard = useCallback(async () => {
    const d = docRef.current; if (!d) return;
    if (!selectionRef.current) { notify('Make a selection first to cut pixels.', 'info'); return; }
    await copyClipboard();
    // Clear inside the selection on the active layer.
    const cur = docRef.current; const sel = selectionRef.current; if (!cur || !sel) return;
    const layer = findLayer(cur, cur.selectedLayerId);
    if (!layer || layer.type === 'group') { notify('Select a pixel layer to cut from.', 'info'); return; }
    if (layer.locked || layer.lockPixels) { notify('This layer is locked.', 'error'); return; }
    await runBusy('Cutting…', async () => {
      let work = cur; let l = findLayer(work, layer.id); if (!l) return;
      if (l.type !== 'raster' && l.type !== 'paint') { work = await rasterizeLayerInDoc(work, l.id); l = findLayer(work, l.id)!; }
      const srcCanvas = await rasterSourceCanvas(l);
      const c = srcCanvas.getContext('2d', { willReadFrequently: true })!;
      const img = c.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
      const mask = selectionMaskForLayer(l, work, sel);
      if (mask) for (let j = 0; j < mask.length; j++) if (mask[j] > 0) img.data[j * 4 + 3] = Math.round(img.data[j * 4 + 3] * (1 - mask[j] / 255));
      c.putImageData(img, 0, 0);
      const src = canvasDataURL(srcCanvas); await ensureImage(src);
      commitDoc(updateLayer(work, l.id, { src }), 'Cut');
      notify('Cut selection pixels to the clipboard.', 'success');
    });
  }, [copyClipboard, notify, runBusy]);

  const clearPixels = useCallback(async (deleteLayerIfNoSelection: boolean) => {
    const d = docRef.current; if (!d) return;
    const layer = findLayer(d, d.selectedLayerId); if (!layer) return;
    const sel = selectionRef.current;
    if (!sel && deleteLayerIfNoSelection) { if (layer.type === 'group') { notify('Select a layer to delete.', 'info'); return; } layerDelete(layer.id); return; }
    if (layer.type === 'group') { notify('Select a layer, not a group.', 'info'); return; }
    if (layer.locked || layer.lockPixels) { notify('This layer is locked.', 'error'); return; }
    await runBusy('Clearing pixels…', async () => {
      const cur = docRef.current; if (!cur) return;
      let work = cur; let l = findLayer(work, layer.id); if (!l) return;
      if (l.type !== 'raster' && l.type !== 'paint') { work = await rasterizeLayerInDoc(work, l.id); l = findLayer(work, l.id)!; }
      const srcCanvas = await rasterSourceCanvas(l);
      const c = srcCanvas.getContext('2d', { willReadFrequently: true })!;
      const img = c.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
      if (sel) { const mask = selectionMaskForLayer(l, work, sel); if (mask) for (let j = 0; j < mask.length; j++) if (mask[j] > 0) img.data[j * 4 + 3] = Math.round(img.data[j * 4 + 3] * (1 - mask[j] / 255)); }
      else img.data.fill(0);
      c.putImageData(img, 0, 0);
      const src = canvasDataURL(srcCanvas); await ensureImage(src);
      commitDoc(updateLayer(work, l.id, { src }), deleteLayerIfNoSelection ? 'Delete pixels' : 'Clear');
      notify(sel ? 'Cleared pixels inside the selection.' : 'Cleared layer contents.', 'success');
    });
  }, [layerDelete, notify, runBusy]);

  // ---------- Fill / stroke / color range ----------
  const applyFill = useCallback(async (o: { contents: FillContents; opacity: number; preserveAlpha: boolean }) => {
    setFillOpen(false);
    await runBusy('Filling…', async () => {
      const d = docRef.current; if (!d) return;
      let work = d; let layer = findLayer(work, work.selectedLayerId);
      if (!layer || layer.type === 'group') { notify('Select a layer to fill.', 'info'); return; }
      if (layer.locked || layer.lockPixels) { notify('This layer is locked.', 'error'); return; }
      if (layer.type !== 'raster' && layer.type !== 'paint') { work = await rasterizeLayerInDoc(work, layer.id); layer = findLayer(work, layer.id)!; }
      const srcCanvas = await rasterSourceCanvas(layer);
      const w = srcCanvas.width, h = srcCanvas.height;
      const sctx = srcCanvas.getContext('2d', { willReadFrequently: true })!;
      const orig = sctx.getImageData(0, 0, w, h);
      const fillCanvas = document.createElement('canvas'); fillCanvas.width = w; fillCanvas.height = h;
      const fctx = fillCanvas.getContext('2d', { willReadFrequently: true })!;
      const colors: Record<string, string> = { fg: fgRef.current, bg: bgRef.current, white: '#ffffff', black: '#000000', gray50: '#808080' };
      if (o.contents === 'pattern') {
        const tile = makePatternCanvas(optsRef.current.pattern || 'stripes-diagonal', fgRef.current, bgRef.current, 128);
        fctx.fillStyle = fctx.createPattern(tile, 'repeat')!;
      } else fctx.fillStyle = colors[o.contents] || fgRef.current;
      fctx.fillRect(0, 0, w, h);
      const fdata = fctx.getImageData(0, 0, w, h).data;
      const mask = selectionMaskForLayer(layer, work, selectionRef.current);
      const op = clamp(o.opacity / 100, 0, 1);
      for (let j = 0; j < w * h; j++) {
        const m = mask ? mask[j] / 255 : 1; if (m <= 0) continue;
        const i = j * 4; const da = orig.data[i + 3] / 255;
        if (o.preserveAlpha && da <= 0) continue;
        const sa = (fdata[i + 3] / 255) * op * m;
        if (sa <= 0) continue;
        const oa = sa + da * (1 - sa);
        for (let c = 0; c < 3; c++) orig.data[i + c] = clamp((fdata[i + c] * sa + orig.data[i + c] * da * (1 - sa)) / Math.max(1e-6, oa), 0, 255);
        orig.data[i + 3] = clamp(oa * 255, 0, 255);
      }
      sctx.putImageData(orig, 0, 0);
      const src = canvasDataURL(srcCanvas); await ensureImage(src);
      commitDoc(updateLayer(work, layer.id, { src }), 'Fill');
      notify(`Filled ${selectionRef.current ? 'selection' : 'layer'} with ${o.contents === 'pattern' ? 'pattern' : o.contents === 'fg' ? 'foreground color' : o.contents === 'bg' ? 'background color' : o.contents}.`, 'success');
    });
  }, [notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyStrokeDialog = useCallback(async (o: { width: number; color: string; opacity: number }) => {
    setStrokeOpen(false);
    const d = docRef.current; if (!d) return;
    const activePath = (d.paths || []).find((p) => p.id === activePathIdRef.current) || (activePathIdRef.current ? null : null);
    if (activePath) { await layerStrokePath(activePath.id, o.width, o.color, o.opacity); return; }
    const sel = selectionRef.current;
    if (!sel) { notify('Make a selection or select a path first.', 'info'); return; }
    const pts = selectionToPathPoints(sel);
    if (pts.length < 3) { notify('Could not trace the selection outline.', 'error'); return; }
    const temp: ProPath = { id: uid('path'), name: 'Selection outline', points: pts, closed: true, visible: false };
    await runBusy('Stroking selection…', async () => {
      const cur = docRef.current; if (!cur) return;
      const layer = findLayer(cur, cur.selectedLayerId); if (!layer || layer.type === 'group') { notify('Select a layer to stroke onto.', 'info'); return; }
      const next = await paintPathOnLayer(cur, temp, o.color, o.width, false, o.opacity);
      commitDoc(next, 'Stroke selection'); notify('Stroked the selection outline on the active layer.', 'success');
    });
  }, [layerStrokePath, notify, runBusy]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyColorRange = useCallback(async (o: { color: string; tolerance: number; mode: 'new' | 'add' | 'subtract' | 'intersect' }) => {
    setColorRangeOpen(false);
    const d = docRef.current; if (!d) return;
    await runBusy('Selecting color range…', async () => {
      const cur = docRef.current; if (!cur) return;
      const comp = await renderComposite(cur);
      const [r, g, b] = hexToRgbLocal(o.color);
      const next = colorRangeSelection(comp, { r, g, b }, o.tolerance, selectionRef.current, o.mode);
      setSelection(next);
      const bounds = selectionBounds(next);
      notify(bounds ? `Color Range selected ${bounds.w} × ${bounds.h} px.` : 'No pixels matched that color range.', bounds ? 'success' : 'info');
    });
  }, [notify, runBusy]);

  // ---------- Text editing from the canvas ----------
  const onTextChange = useCallback((layerId: string, text: string) => {
    const d = docRef.current; if (!d) return;
    const l = findLayer(d, layerId); if (!l || l.type !== 'text') return;
    let next = updateLayer(d, layerId, { text });
    const nl = findLayer(next, layerId)!;
    const m = measureTextLayer(nl);
    next = updateLayer(next, layerId, { width: m.width, height: m.height });
    previewDoc(next);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const onTextDone = useCallback(() => { setTextEdit(null); const d = docRef.current; if (d) commitDoc(d, 'Edit text layer'); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Layer style dialog helpers ----------
  const styleLayer = layerStyleFor && doc ? doc.layers.find((l) => l.id === layerStyleFor) || null : null;
  const toggleLayerStyle = useCallback((effectId: string, enabled: boolean) => {
    const id = layerStyleFor; const d = docRef.current; if (!id || !d) return;
    const l = findLayer(d, id); if (!l) return;
    const def = FILTER_DEFS.find((f) => f.id === effectId);
    const key = STYLE_KEY[effectId]; if (!key) return;
    const cur = (l.effects || {}) as any;
    const entry = cur[key] ? { ...cur[key], enabled } : { ...STYLE_DEFAULTS[effectId], enabled };
    commitDoc(updateLayer(d, id, { effects: { ...cur, [key]: entry } as any }), `${enabled ? 'Enable' : 'Disable'} ${def?.label || effectId}`);
  }, [layerStyleFor]); // eslint-disable-line react-hooks/exhaustive-deps
  const removeLayerStyle = useCallback((effectId: string) => {
    const id = layerStyleFor; const d = docRef.current; if (!id || !d) return;
    const l = findLayer(d, id); if (!l) return;
    const key = STYLE_KEY[effectId]; if (!key) return;
    const next = { ...(l.effects || {}) } as any; delete next[key];
    commitDoc(updateLayer(d, id, { effects: next }), 'Remove layer effect');
  }, [layerStyleFor]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- Selection commands ----------
  const selectAll = useCallback(() => { const d = docRef.current; if (!d) return; setSelection(selectionFromRect(d, 0, 0, d.width, d.height)); }, [setSelection]);
  const deselect = useCallback(() => { setSelection(null); }, [setSelection]);
  const reselect = useCallback(() => {
    const d = docRef.current; const last = activeIdRef.current ? lastSelectionsRef.current[activeIdRef.current] : null;
    if (last && d && last.width === d.width && last.height === d.height) { setSelection(last); notify('Reselected the previous selection.', 'success'); }
    else notify('No previous selection to reselect.', 'info');
  }, [notify, setSelection]);
  const inverseSelection = useCallback(() => {
    const sel = selectionRef.current; if (!sel) { notify('Make a selection first to invert it.', 'info'); return; }
    setSelection(invertSelection(sel));
  }, [notify, setSelection]);

  const modifySelection = useCallback((kind: 'feather' | 'expand' | 'contract' | 'smooth' | 'border' | 'sharpen') => {
    const d = docRef.current; const sel = selectionRef.current; if (!d || !sel) { notify('Make a selection first.', 'info'); return; }
    const labels: Record<string, [string, string]> = {
      feather: ['Feather selection radius in pixels', '4'], expand: ['Expand selection by pixels', '4'], contract: ['Contract selection by pixels', '4'],
      smooth: ['Smooth selection radius in pixels', '4'], border: ['Border width in pixels', '4'], sharpen: ['Sharpen selection radius in pixels', '2'],
    };
    const [msg, def] = labels[kind];
    const raw = window.prompt(msg, def); if (raw === null) return;
    const v = Number(raw); if (!Number.isFinite(v) || v <= 0) { notify('Enter a positive pixel value.', 'info'); return; }
    if (kind === 'feather') { setSelection(featherSelection(sel, v)); notify(`Feathered selection by ${v} px.`, 'success'); }
    else if (kind === 'expand') { setSelection(growSelection(sel, v)); notify(`Expanded selection by ${v} px.`, 'success'); }
    else if (kind === 'contract') { setSelection(growSelection(sel, -v)); notify(`Contracted selection by ${v} px.`, 'success'); }
    else if (kind === 'smooth' || kind === 'sharpen') { setSelection(smoothSelection(sel, kind === 'sharpen' ? Math.max(0.5, v / 2) : v)); notify(`${kind === 'sharpen' ? 'Sharpened' : 'Smoothed'} selection (${v} px).`, 'success'); }
    else if (kind === 'border') {
      const outer = growSelection(sel, Math.ceil(v / 2));
      const inner = growSelection(sel, -Math.floor(v / 2));
      setSelection(combineSelection(outer, inner, 'subtract'));
      notify(`Created a ${v} px border selection.`, 'success');
    }
  }, [notify, setSelection]);

  const roundedRectSelection = useCallback(() => {
    const d = docRef.current; if (!d) return;
    const sel = selectionRef.current;
    const raw = window.prompt(sel ? 'Corner radius in pixels' : 'Width, height, corner radius (for example 800, 600, 40)', sel ? '24' : '800, 600, 40');
    if (raw === null) return;
    const c = document.createElement('canvas'); c.width = d.width; c.height = d.height;
    const x = c.getContext('2d')!;
    x.fillStyle = '#ffffff';
    let bx = 0, by = 0, bw = d.width, bh = d.height, radius = 24;
    if (sel) { const b = selectionBounds(sel); if (!b) { notify('The selection is empty.', 'info'); return; } bx = b.x; by = b.y; bw = b.w; bh = b.h; radius = Math.max(0, Number(raw) || 0); }
    else { const nums = raw.split(/[ ,x]+/).map(Number).filter((n) => Number.isFinite(n)); if (nums.length >= 2) { bw = Math.max(1, Math.round(nums[0])); bh = Math.max(1, Math.round(nums[1])); radius = Math.max(0, Number(nums[2]) || 0); bx = Math.round((d.width - bw) / 2); by = Math.round((d.height - bh) / 2); } }
    const r = Math.min(radius, bw / 2, bh / 2);
    x.beginPath();
    if (typeof (x as any).roundRect === 'function') (x as any).roundRect(bx, by, bw, bh, r);
    else x.rect(bx, by, bw, bh);
    x.fill();
    setSelection(c);
    notify(`Rounded rectangle selection: ${bw} × ${bh} px, radius ${r} px.`, 'success');
  }, [notify, setSelection]);

  const toggleQuickMask = useCallback(() => {
    setQuickMask((v) => { if (!v) notify('Quick Mask view on: the red overlay shows pixels outside the selection. It is a view aid in MODUS; paint still changes the active layer.', 'info'); return !v; });
  }, [notify]);

  // ---------- Transform commands (Tool Options bar / panels) ----------
  const rotateSelectionCanvas = (sel: HTMLCanvasElement, deg: number) => {
    const c = document.createElement('canvas'); c.width = sel.width; c.height = sel.height;
    const x = c.getContext('2d')!;
    x.translate(c.width / 2, c.height / 2); x.rotate((deg * Math.PI) / 180); x.drawImage(sel, -sel.width / 2, -sel.height / 2);
    return c;
  };
  const flipSelectionCanvas = (sel: HTMLCanvasElement, dir: 'horizontal' | 'vertical') => {
    const c = document.createElement('canvas'); c.width = sel.width; c.height = sel.height;
    const x = c.getContext('2d')!;
    if (dir === 'horizontal') { x.translate(sel.width, 0); x.scale(-1, 1); } else { x.translate(0, sel.height); x.scale(1, -1); }
    x.drawImage(sel, 0, 0);
    return c;
  };

  const rotateActiveLayerAction = useCallback(async (angle: number, dir: string) => {
    const d = docRef.current; if (!d) return;
    const delta = (Number(angle) || 0) * (dir === 'Backward' ? -1 : 1);
    if (!delta) { notify('Set a non-zero rotation angle first.', 'info'); return; }
    const target = optsRef.current.transformTarget || 'Layer';
    const sel = selectionRef.current;
    if (target === 'Selection' && sel) { setSelection(rotateSelectionCanvas(sel, delta)); notify(`Rotated selection by ${delta}°.`, 'success'); return; }
    if (target === 'Path') {
      const active = (d.paths || []).find((p) => p.id === activePathIdRef.current);
      if (!active) { notify('Select a path to rotate.', 'info'); return; }
      const a = (delta * Math.PI) / 180, ca = Math.cos(a), sa = Math.sin(a), cx = d.width / 2, cy = d.height / 2;
      const pts = active.points.map((p) => { const dx = p.x - cx, dy = p.y - cy; return { x: cx + dx * ca - dy * sa, y: cy + dx * sa + dy * ca }; });
      commitDoc({ ...d, paths: d.paths.map((p) => (p.id === active.id ? { ...p, points: pts } : p)) }, 'Rotate path');
      notify(`Rotated “${active.name}” by ${delta}°.`, 'success'); return;
    }
    const l = findLayer(d, d.selectedLayerId);
    if (!l || l.type === 'group') { notify('Select a layer to rotate.', 'info'); return; }
    let norm = ((l.rotation || 0) + delta) % 360; if (norm > 180) norm -= 360; if (norm < -180) norm += 360;
    commitDoc(updateLayer(d, l.id, { rotation: norm }), 'Rotate layer');
    notify(`Rotated “${l.name}” to ${norm.toFixed(1)}°.`, 'success');
  }, [notify, setSelection]); // eslint-disable-line react-hooks/exhaustive-deps

  const scaleActiveLayerAction = useCallback(async (sx: number, sy: number) => {
    const d = docRef.current; if (!d) return;
    const l = findLayer(d, d.selectedLayerId);
    if (!l || l.type === 'group') { notify('Select a layer to scale.', 'info'); return; }
    if (!Number.isFinite(sx) || !Number.isFinite(sy) || sx <= 0 || sy <= 0) { notify('Scale values must be greater than zero.', 'info'); return; }
    if (sx === 1 && sy === 1) { notify('Scale is 100% — nothing to change.', 'info'); return; }
    await runBusy('Scaling layer…', async () => {
      let work = docRef.current; if (!work) return;
      let cur = findLayer(work, l.id); if (!cur) return;
      if (cur.type !== 'raster' && cur.type !== 'paint') { work = await rasterizeLayerInDoc(work, cur.id); cur = findLayer(work, cur.id)!; }
      const nw = Math.max(1, Math.round(cur.width * sx)), nh = Math.max(1, Math.round(cur.height * sy));
      const cx = cur.x + cur.width / 2, cy = cur.y + cur.height / 2;
      const next = updateLayer(work, cur.id, { width: nw, height: nh, x: Math.round(cx - nw / 2), y: Math.round(cy - nh / 2) });
      commitDoc(next, 'Scale layer');
      notify(`Scaled “${cur.name}” to ${Math.round(sx * 100)}% × ${Math.round(sy * 100)}% (${nw} × ${nh} px).`, 'success');
    });
  }, [notify, runBusy]);

  const applyAffineAction = useCallback(async (mode: 'shear' | 'perspective') => {
    const d = docRef.current; if (!d) return;
    const l = findLayer(d, d.selectedLayerId);
    if (!l || l.type === 'group') { notify('Select a layer first.', 'info'); return; }
    const sx = Number(optsRef.current.shearX) || 0, sy = Number(optsRef.current.shearY) || 0;
    if (!sx && !sy) { notify('Set a shear percentage first (or drag on the canvas).', 'info'); return; }
    await runBusy(mode === 'shear' ? 'Applying shear…' : 'Applying perspective…', async () => {
      const cur = docRef.current; if (!cur) return;
      const next = await shearLayerPixels(cur, l.id, sx / 100, sy / 100);
      commitDoc(next, mode === 'shear' ? 'Apply shear' : 'Apply perspective');
      setOptsPatch({ shearX: 0, shearY: 0 });
      notify(mode === 'shear' ? `Sheared “${l.name}” by X ${sx}% / Y ${sy}%.` : `Applied perspective-style shear to “${l.name}” (affine, X ${sx}% / Y ${sy}%).`, 'success');
    });
  }, [notify, runBusy, setOptsPatch]);

  const resetTransformAction = useCallback(() => {
    setOptsPatch({ layerAngle: 0, scaleX: 100, scaleY: 100, shearX: 0, shearY: 0 });
    notify('Transform fields reset to defaults. Layer rotation and pixel changes already applied stay.', 'info');
  }, [notify, setOptsPatch]);

  const applyFlipAction = useCallback(async () => {
    const d = docRef.current; if (!d) return;
    const dir: 'horizontal' | 'vertical' = optsRef.current.flipDirection === 'vertical' ? 'vertical' : 'horizontal';
    const target = optsRef.current.transformTarget || 'Layer';
    const sel = selectionRef.current;
    if (target === 'Selection') { if (!sel) { notify('Make a selection to flip.', 'info'); return; } setSelection(flipSelectionCanvas(sel, dir)); notify(`Flipped selection ${dir}ly.`, 'success'); return; }
    if (target === 'Path') {
      const active = (d.paths || []).find((p) => p.id === activePathIdRef.current) || (d.paths || [])[0];
      if (!active) { notify('Select a path to flip.', 'info'); return; }
      const pts = active.points.map((p) => dir === 'horizontal' ? { x: d.width - p.x, y: p.y } : { x: p.x, y: d.height - p.y });
      commitDoc({ ...d, paths: d.paths.map((p) => (p.id === active.id ? { ...p, points: pts } : p)) }, 'Flip path');
      notify(`Flipped “${active.name}” ${dir}ly.`, 'success'); return;
    }
    const l = findLayer(d, d.selectedLayerId);
    if (!l || l.type === 'group') { notify('Select a layer to flip.', 'info'); return; }
    await runBusy('Flipping layer…', async () => {
      const cur = docRef.current; if (!cur) return;
      const next = await flipLayerPixels(cur, l.id, dir);
      commitDoc(next, `Flip layer ${dir}`);
      notify(`Flipped “${l.name}” ${dir}ly (pixels rasterized).`, 'success');
    });
  }, [notify, runBusy, setSelection]);

  // ---------- Tool Options actions ----------
  const startCropWithSize = (w: number, h: number) => {
    const d = docRef.current; if (!d) return;
    setOptsPatch({ cropW: w, cropH: h });
    const cw = w > 0 ? Math.min(w, d.width) : d.width, ch = h > 0 ? Math.min(h, d.height) : d.height;
    updateCropRect({ x: Math.round((d.width - cw) / 2), y: Math.round((d.height - ch) / 2), w: cw, h: ch });
    if (toolRef.current !== 'crop') selectTool('crop');
  };

  const exportSlices = useCallback(async () => {
    const d = docRef.current; if (!d) return;
    if (!slices.length) { notify('Draw one or more slices with the Slice tool first.', 'info'); return; }
    await runBusy('Exporting slices…', async () => {
      const cur = docRef.current; if (!cur) return;
      const comp = await renderComposite(cur);
      const base = cur.name.replace(/\.[^.]+$/, '') || 'image';
      slices.forEach((s, i) => {
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(s.w)); c.height = Math.max(1, Math.round(s.h));
        c.getContext('2d')!.drawImage(comp, -Math.round(s.x), -Math.round(s.y));
        c.toBlob((blob) => { if (blob) downloadBlob(blob, `${base}_slice_${String(i + 1).padStart(2, '0')}.png`); }, 'image/png');
      });
      notify(`Exported ${slices.length} slice(s) as PNG files.`, 'success');
    });
  }, [notify, runBusy, slices]);

  const activePathForActions = () => {
    const d = docRef.current; if (!d) return null;
    return (d.paths || []).find((p) => p.id === activePathIdRef.current) || null;
  };

  const toolActions: ToolOptionsActions = {
    cropActive: !!cropRect,
    onCropApply: () => { void applyCrop(); },
    onCropCancel: () => { updateCropRect(null); },
    setCropSize: startCropWithSize,
    onAlign: (kind) => layerAlign(kind),
    onDistribute: (axis) => layerDistribute(axis),
    rotateActiveLayer: (angle, dir) => { void rotateActiveLayerAction(angle, dir); },
    scaleActiveLayer: (sx, sy) => { void scaleActiveLayerAction(sx, sy); },
    applyShear: () => { void applyAffineAction('shear'); },
    applyPerspective: () => { void applyAffineAction('perspective'); },
    resetTransform: resetTransformAction,
    applyFlip: () => { void applyFlipAction(); },
    onExportSlice: () => { void exportSlices(); },
    onClearSlices: () => { setSlices([]); notify('Slices cleared.', 'info'); },
    sliceCount: slices.length,
    onClearSamples: () => { setSamples([]); notify('Color samples cleared.', 'info'); },
    onZoomIn: zoomIn, onZoomOut: zoomOut, onFit: fitScreen, onActual: actualPixels, onZoomAllWindows: fitScreen,
    onResetViewRotation: () => { setView((v) => ({ ...v, rotation: 0 })); notify('View rotation reset to 0°.', 'info'); },
    onPathToSelection: () => { const p = activePathForActions(); if (!p) { notify('Select a path first.', 'info'); return; } pathToSelection(p.id); },
    onSelectionToPath: selectionToPath,
    onStrokePath: () => { const p = activePathForActions(); if (!p) { notify('Select a path first.', 'info'); return; } void layerStrokePath(p.id, Number(optsRef.current.size) || 3, fgRef.current, 1); },
    onFillPath: () => { const p = activePathForActions(); if (!p) { notify('Select a path first.', 'info'); return; } void layerFillPath(p.id, fgRef.current, 1); },
    setTool: selectTool,
    historyLabels: historyView.entries.map((e) => e.label),
    layersCount: doc?.layers.length || 0,
    pathsCount: doc?.paths.length || 0,
  };

  const panelUI: PanelUI = { toolId: tool, actions: toolActions, historyLabels: toolActions.historyLabels, layersCount: toolActions.layersCount, pathsCount: toolActions.pathsCount };

  // ---------- Panel context (shared by docked and floating panels) ----------
  const ops: LayerOps = {
    addRaster: layerAddRaster, addGroup: layerAddGroup, deleteLayer: layerDelete, duplicate: layerDuplicate, rasterize: (id) => { void layerRasterize(id); },
    mergeDown: (id) => { void layerMergeDown(id); }, raise: layerRaise, lower: layerLower, moveTo: layerMoveTo,
    maskFromSelection: layerMaskFromSelection, deleteMask: layerDeleteMask, toggleMaskEnabled: layerToggleMask,
    rename: layerRename, select: layerSelect, setProps: layerSetProps, openLayerStyle: (id) => setLayerStyleFor(id),
    align: layerAlign, distribute: layerDistribute,
    addAlphaFromSelection: saveAlphaFromSelection, deleteChannel: deleteAlphaChannel, loadChannelSelection: (id) => { void loadAlphaSelection(id); },
    pathToSelection, selectionToPath, strokePath: (id) => { void layerStrokePath(id, Number(optsRef.current.size) || 3, fgRef.current, 1); }, fillPath: (id) => { void layerFillPath(id, fgRef.current, 1); }, deletePath, createPath: createNewPath, renamePath,
    snapshotDoc: duplicateDoc, openEffect: (kind, id, initial) => openEffect(kind, id, initial),
    setTool: selectTool, setZoom, zoomIn, zoomOut, fitScreen, actualPixels, panTo,
    openImageSize: () => setImageSizeOpen(true), openCanvasSize: () => setCanvasSizeOpen(true), setChannelView,
  };

  const panelCtx: PanelCtx | null = doc ? {
    workspace, doc, activeLayer, selection, channelView, fg, bg, setFg, setBg, opts, setOpt, swatches, addSwatch, removeSwatch,
    activePathId, setActivePathId, view, cursor, viewport, docCount: docs.length,
    history: { entries: historyView.entries, index: historyView.index, jump: jumpHistory },
    onCommit: commitDoc, onPreview: previewDoc, onPushHistory: pushHistory, ops,
  } : null;

  // ---------- Layout / dock helpers ----------
  const visibleTabs = (d: DockState, wl: WorkspaceLayout = layout) => d.tabs.filter((t) => !wl.hidden.includes(t));
  const panelVisible = (panelId: PanelId) => !layout.hidden.includes(panelId) && layout.docks.some((d) => d.tabs.includes(panelId));
  const defaultDockFor = (panelId: PanelId, ws: WorkspaceId): string => ws === 'gimp'
    ? (['brushes', 'patterns', 'gradients'].includes(panelId) ? 'gimp-lower' : 'gimp-upper')
    : (['color', 'swatches', 'adjustments'].includes(panelId) ? 'ps-top' : ['layers', 'channels', 'paths'].includes(panelId) ? 'ps-mid' : 'ps-bottom');

  const showPanel = useCallback((panelId: PanelId) => {
    updateLayout(workspaceRef.current, (wl) => {
      const hidden = wl.hidden.filter((p) => p !== panelId);
      const existing = wl.docks.find((d) => d.tabs.includes(panelId));
      if (existing) {
        return { ...wl, hidden, docks: wl.docks.map((d) => (d.id === existing.id ? { ...d, active: panelId, collapsed: false } : d)) };
      }
      const wsCur = workspaceRef.current;
      let docks = wl.docks.filter((d) => d.tabs.length > 0);
      const targetId = defaultDockFor(panelId, wsCur);
      let idx = docks.findIndex((d) => d.id === targetId && !d.floating);
      if (idx < 0) {
        const nd: DockState = { id: targetId, tabs: [panelId], active: panelId, floating: null };
        if (wsCur === 'gimp') { if (targetId === 'gimp-upper') docks = [nd, ...docks]; else docks = [...docks, nd]; }
        else {
          const order = ['ps-top', 'ps-mid', 'ps-bottom'];
          const targetOrder = order.indexOf(targetId);
          let insertAt = docks.length;
          for (let i = 0; i < docks.length; i++) { const d = docks[i]; if (!d.floating && order.indexOf(d.id) > targetOrder) { insertAt = i; break; } }
          docks = [...docks.slice(0, insertAt), nd, ...docks.slice(insertAt)];
        }
        idx = docks.findIndex((d) => d.id === targetId);
      }
      docks = docks.map((d, i) => (i === idx ? { ...d, tabs: d.tabs.includes(panelId) ? d.tabs : [...d.tabs, panelId], active: panelId, collapsed: false } : d));
      return { ...wl, docks, hidden };
    });
  }, []);

  const hidePanel = useCallback((panelId: PanelId) => {
    updateLayout(workspaceRef.current, (wl) => {
      const hidden = wl.hidden.includes(panelId) ? wl.hidden : [...wl.hidden, panelId];
      const docks = wl.docks.map((d) => {
        if (!d.tabs.includes(panelId)) return d;
        const tabs = d.tabs.filter((t) => t !== panelId);
        const active = d.active === panelId ? (tabs[tabs.length - 1] || tabs[0] || d.active) : d.active;
        return { ...d, tabs, active };
      }).filter((d) => d.tabs.length > 0);
      return { ...wl, docks, hidden };
    });
  }, []);

  const togglePanel = useCallback((panelId: PanelId) => {
    const wl = layoutsRef.current[workspaceRef.current];
    if (!wl.hidden.includes(panelId) && wl.docks.some((d) => d.tabs.includes(panelId))) hidePanel(panelId); else showPanel(panelId);
  }, [hidePanel, showPanel]);

  const setDockActive = useCallback((dockId: string, panelId: PanelId) => {
    updateLayout(workspaceRef.current, (wl) => ({ ...wl, docks: wl.docks.map((d) => (d.id === dockId ? { ...d, active: panelId } : d)) }));
  }, []);

  const toggleDockCollapse = useCallback((dockId: string) => {
    updateLayout(workspaceRef.current, (wl) => ({ ...wl, docks: wl.docks.map((d) => (d.id === dockId ? { ...d, collapsed: !d.collapsed } : d)) }));
  }, []);

  const detachPanel = useCallback((dockId: string, panelId: PanelId) => {
    updateLayout(workspaceRef.current, (wl) => {
      const src = wl.docks.find((d) => d.id === dockId);
      const docks = wl.docks.map((d) => {
        if (d.id !== dockId) return d;
        const tabs = d.tabs.filter((t) => t !== panelId);
        return { ...d, tabs, active: d.active === panelId ? (tabs[tabs.length - 1] || tabs[0] || d.active) : d.active };
      }).filter((d) => d.tabs.length > 0);
      if (!src) return wl;
      const w = 340, h = 420; const count = docks.filter((d) => d.floating).length;
      const fd: DockState = { id: uid('float'), tabs: [panelId], active: panelId, floating: { x: clamp(160 + count * 24, 10, Math.max(10, window.innerWidth - w - 10)), y: clamp(110 + count * 24, 60, Math.max(60, window.innerHeight - h - 20)), w, h } };
      return { ...wl, hidden: wl.hidden.filter((p) => p !== panelId), docks: [...docks, fd] };
    });
  }, []);

  const dockBackInLayout = (wl: WorkspaceLayout, floatId: string, ws: WorkspaceId): WorkspaceLayout => {
    const fd = wl.docks.find((d) => d.id === floatId && d.floating); if (!fd) return wl;
    let docks = wl.docks.filter((d) => d.id !== floatId);
    for (const p of fd.tabs) {
      const targetId = defaultDockFor(p, ws);
      let idx = docks.findIndex((d) => d.id === targetId && !d.floating);
      if (idx < 0) {
        const nd: DockState = { id: targetId, tabs: [], active: p, floating: null };
        if (ws === 'gimp') { if (targetId === 'gimp-upper') docks = [nd, ...docks]; else docks = [...docks, nd]; }
        else {
          const order = ['ps-top', 'ps-mid', 'ps-bottom']; const targetOrder = order.indexOf(targetId);
          let insertAt = docks.length; for (let i = 0; i < docks.length; i++) { const d = docks[i]; if (!d.floating && order.indexOf(d.id) > targetOrder) { insertAt = i; break; } }
          docks = [...docks.slice(0, insertAt), nd, ...docks.slice(insertAt)];
        }
        idx = docks.findIndex((d) => d.id === targetId);
      }
      docks = docks.map((d, i) => (i === idx ? { ...d, tabs: d.tabs.includes(p) ? d.tabs : [...d.tabs, p], active: p, collapsed: false } : d));
    }
    return { ...wl, docks, hidden: wl.hidden.filter((p) => !fd.tabs.includes(p)) };
  };

  const dockBack = useCallback((floatId: string) => {
    updateLayout(workspaceRef.current, (wl) => dockBackInLayout(wl, floatId, workspaceRef.current));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const dockAllFloating = useCallback(() => {
    updateLayout(workspaceRef.current, (wl) => {
      const floats = wl.docks.filter((d) => d.floating).map((d) => d.id);
      if (!floats.length) return wl;
      return floats.reduce((acc, id) => dockBackInLayout(acc, id, workspaceRef.current), wl);
    });
    notify('Floating panels docked back into the side column.', 'info');
  }, [notify]); // eslint-disable-line react-hooks/exhaustive-deps

  const movePanelToDock = useCallback((panelId: PanelId, targetDockId: string) => {
    updateLayout(workspaceRef.current, (wl) => {
      const src = wl.docks.find((d) => d.tabs.includes(panelId));
      const target = wl.docks.find((d) => d.id === targetDockId);
      if (!src || !target || src.id === target.id) return wl;
      const docks = wl.docks.map((d) => {
        if (d.id === src.id) { const tabs = d.tabs.filter((t) => t !== panelId); return { ...d, tabs, active: d.active === panelId ? (tabs[tabs.length - 1] || tabs[0] || d.active) : d.active }; }
        if (d.id === target.id) return { ...d, tabs: [...d.tabs.filter((t) => t !== panelId), panelId], active: panelId, collapsed: false };
        return d;
      }).filter((d) => d.tabs.length > 0);
      return { ...wl, docks, hidden: wl.hidden.filter((p) => p !== panelId) };
    });
  }, []);

  const resetWorkspaceLayout = useCallback((ws: WorkspaceId = workspaceRef.current) => {
    const def = defaultLayouts();
    setLayouts((prev) => { const next = { ...prev, [ws]: def[ws] }; layoutsRef.current = next; return next; });
    setPanelsHidden(false);
    notify(`${ws === 'gimp' ? 'GIMP' : 'Photoshop'} workspace layout reset to defaults.`, 'success');
  }, [notify]);

  // Splitter / floating-window pointer drags.
  const startRightResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const ws = workspaceRef.current, startX = e.clientX, startW = layoutsRef.current[ws].rightWidth;
    const min = ws === 'gimp' ? 230 : 240, max = ws === 'gimp' ? 480 : 540;
    const move = (ev: PointerEvent) => { const w = clamp(startW - (ev.clientX - startX), min, max); updateLayout(ws, (wl) => ({ ...wl, rightWidth: w })); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  const startDockResize = (e: React.PointerEvent, dockId: string, sign: 1 | -1) => {
    e.preventDefault();
    const ws = workspaceRef.current, wl = layoutsRef.current[ws];
    const d = wl.docks.find((x) => x.id === dockId); if (!d) return;
    const startH = d.height ?? 200, startY = e.clientY;
    const max = Math.max(200, window.innerHeight - 300);
    const move = (ev: PointerEvent) => { const h = clamp(startH + sign * (ev.clientY - startY), 72, max); updateLayout(ws, (w) => ({ ...w, docks: w.docks.map((x) => (x.id === dockId ? { ...x, height: h } : x)) })); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  const startFloatDrag = (e: React.PointerEvent, dockId: string) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const ws = workspaceRef.current; const fd = layoutsRef.current[ws].docks.find((d) => d.id === dockId); if (!fd?.floating) return;
    const sx = e.clientX, sy = e.clientY, ox = fd.floating.x, oy = fd.floating.y;
    const move = (ev: PointerEvent) => { const x = clamp(ox + ev.clientX - sx, 0, Math.max(0, window.innerWidth - 90)), y = clamp(oy + ev.clientY - sy, 0, Math.max(0, window.innerHeight - 50)); updateLayout(ws, (w) => ({ ...w, docks: w.docks.map((d) => (d.id === dockId && d.floating ? { ...d, floating: { ...d.floating, x, y } } : d)) })); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  const startFloatResize = (e: React.PointerEvent, dockId: string) => {
    e.preventDefault(); e.stopPropagation();
    const ws = workspaceRef.current; const fd = layoutsRef.current[ws].docks.find((d) => d.id === dockId); const fl = fd?.floating; if (!fl) return;
    const sx = e.clientX, sy = e.clientY, ow = fl.w, oh = fl.h, fx0 = fl.x, fy0 = fl.y;
    const move = (ev: PointerEvent) => { const w = clamp(ow + ev.clientX - sx, 200, Math.max(240, window.innerWidth - fx0 - 8)), h = clamp(oh + ev.clientY - sy, 140, Math.max(180, window.innerHeight - fy0 - 8)); updateLayout(ws, (w2) => ({ ...w2, docks: w2.docks.map((d) => (d.id === dockId && d.floating ? { ...d, floating: { ...d.floating, w, h } } : d)) })); };
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };

  // ---------- Extra layer / document commands used by menus ----------
  const renameDocPrompt = () => {
    const d = docRef.current; if (!d) return;
    const n = window.prompt('Document name', d.name);
    if (n && n.trim()) commitDoc({ ...d, name: n.trim() }, 'Rename document');
  };
  const renameLayerPrompt = () => {
    const d = docRef.current; const l = d ? findLayer(d, d.selectedLayerId) : null;
    if (!d || !l) { notify('Select a layer first.', 'info'); return; }
    const n = window.prompt('Layer name', l.name);
    if (n && n.trim()) layerRename(l.id, n.trim());
  };
  const freeTransform = () => {
    const d = docRef.current; const l = d ? findLayer(d, d.selectedLayerId) : null;
    selectTool('move'); setOptsPatch({ transformControls: true }); setShowLayerBounds(true);
    if (!l || l.type === 'group') notify('Free Transform needs a layer. Select a layer, then drag its handles or the rotation knob.', 'info');
    else notify('Free Transform active: drag the blue handles to resize, the knob to rotate, or drag inside the box to move. Press Enter to keep editing.', 'info');
  };
  const groupActiveLayer = () => {
    const d = docRef.current; if (!d) return;
    const l = findLayer(d, d.selectedLayerId); if (!l) { notify('Select a layer to group.', 'info'); return; }
    const g = createGroupLayer('Group', { parentId: l.parentId || null });
    const mapped = d.layers.map((x) => (x.id === l.id ? { ...x, parentId: g.id } : x));
    const idx = mapped.findIndex((x) => x.id === l.id);
    const layers = [...mapped.slice(0, idx + 1), g, ...mapped.slice(idx + 1)];
    commitDoc({ ...d, layers, selectedLayerId: g.id }, 'Group layers');
    notify(`Grouped “${l.name}” into a new group.`, 'success');
  };
  const ungroupActive = () => {
    const d = docRef.current; if (!d) return;
    const g = findLayer(d, d.selectedLayerId);
    if (!g || g.type !== 'group') { notify('Select a group to ungroup.', 'info'); return; }
    const kids = d.layers.filter((x) => (x.parentId || null) === g.id);
    const layers = d.layers.filter((x) => x.id !== g.id).map((x) => ((x.parentId || null) === g.id ? { ...x, parentId: g.parentId || null } : x));
    const sel = kids[kids.length - 1]?.id || g.parentId || layers[layers.length - 1]?.id || null;
    commitDoc({ ...d, layers, selectedLayerId: sel }, 'Ungroup layers');
    notify(`Ungrouped “${g.name}” (${kids.length} layer(s) moved out).`, 'success');
  };
  const layerArrange = (kind: 'front' | 'forward' | 'backward' | 'back') => {
    let d = docRef.current; if (!d) return;
    const l = findLayer(d, d.selectedLayerId); if (!l) return;
    const count = d.layers.filter((x) => (x.parentId || null) === (l.parentId || null)).length;
    if (kind === 'forward') d = reorderWithinParent(d, l.id, 'up');
    else if (kind === 'backward') d = reorderWithinParent(d, l.id, 'down');
    else if (kind === 'front') { for (let i = 0; i < count; i++) d = reorderWithinParent(d, l.id, 'up'); }
    else { for (let i = 0; i < count; i++) d = reorderWithinParent(d, l.id, 'down'); }
    commitDoc(d, 'Arrange layer');
  };
  const openLayerStyleForActive = () => {
    const d = docRef.current; const l = d ? findLayer(d, d.selectedLayerId) : null;
    if (!l || l.type === 'group') { notify('Select a layer to open Layer Style.', 'info'); return; }
    setLayerStyleFor(l.id);
  };
  const layerResizePrompt = async () => {
    const d = docRef.current; const l = d ? findLayer(d, d.selectedLayerId) : null;
    if (!d || !l || l.type === 'group') { notify('Select a layer to resize.', 'info'); return; }
    const raw = window.prompt('New layer size: width x height in pixels', `${Math.round(l.width)} x ${Math.round(l.height)}`);
    if (raw === null) return;
    const nums = raw.split(/[ ,xX×]+/).map(Number).filter((n) => Number.isFinite(n));
    if (nums.length < 2) { notify('Enter two numbers, for example 800 x 600.', 'info'); return; }
    const nw = clamp(Math.round(nums[0]), 1, 10000), nh = clamp(Math.round(nums[1]), 1, 10000);
    await runBusy('Resizing layer…', async () => {
      let work = docRef.current; if (!work) return;
      let cur = findLayer(work, l.id); if (!cur) return;
      if (cur.type !== 'raster' && cur.type !== 'paint') { work = await rasterizeLayerInDoc(work, cur.id); cur = findLayer(work, cur.id)!; }
      const srcCanvas = await rasterSourceCanvas(cur);
      const c = document.createElement('canvas'); c.width = nw; c.height = nh;
      c.getContext('2d')!.drawImage(srcCanvas, Math.round((nw - cur.width) / 2), Math.round((nh - cur.height) / 2));
      const src = canvasDataURL(c); await ensureImage(src);
      const next = updateLayer(work, cur.id, { src, width: nw, height: nh, x: Math.round(cur.x + (cur.width - nw) / 2), y: Math.round(cur.y + (cur.height - nh) / 2) });
      commitDoc(next, 'Resize layer');
      notify(`Resized “${cur.name}” boundary to ${nw} × ${nh} px (content centered).`, 'success');
    });
  };
  const layerScalePrompt = () => {
    const d = docRef.current; const layer = d ? findLayer(d, d.selectedLayerId) : null;
    if (!layer || layer.type === 'group') { notify('Select a layer to scale.', 'info'); return; }
    const raw = window.prompt('Scale layer by percent (for example 150)', '100');
    if (raw === null) return;
    const pct = Number(raw); if (!Number.isFinite(pct) || pct <= 0) { notify('Enter a positive percentage.', 'info'); return; }
    void scaleActiveLayerAction(pct / 100, pct / 100);
  };
  const layerRotate90 = async (dir: 90 | -90) => {
    const d = docRef.current; const l = d ? findLayer(d, d.selectedLayerId) : null;
    if (!d || !l || l.type === 'group') { notify('Select a layer to rotate.', 'info'); return; }
    await runBusy('Rotating layer…', async () => {
      let work = docRef.current; if (!work) return;
      let cur = findLayer(work, l.id); if (!cur) return;
      if (cur.type !== 'raster' && cur.type !== 'paint') { work = await rasterizeLayerInDoc(work, cur.id); cur = findLayer(work, cur.id)!; }
      const srcCanvas = await rasterSourceCanvas(cur);
      const w = srcCanvas.width, h = srcCanvas.height, nw = h, nh = w;
      const c = document.createElement('canvas'); c.width = nw; c.height = nh;
      const x = c.getContext('2d')!;
      x.translate(nw / 2, nh / 2); x.rotate((dir * Math.PI) / 180); x.drawImage(srcCanvas, -w / 2, -h / 2);
      const src = canvasDataURL(c); await ensureImage(src);
      const cx = cur.x + cur.width / 2, cy = cur.y + cur.height / 2;
      commitDoc(updateLayer(work, cur.id, { src, width: nw, height: nh, x: Math.round(cx - nw / 2), y: Math.round(cy - nh / 2), rotation: 0 }), `Rotate layer ${dir === 90 ? '90° clockwise' : '90° counterclockwise'}`);
      notify(`Rotated “${cur.name}” ${Math.abs(dir)}° (pixels rotated, layer box ${nw} × ${nh}).`, 'success');
    });
  };
  const addAlphaChannelAction = async () => {
    const d = docRef.current; const l = d ? findLayer(d, d.selectedLayerId) : null;
    if (!d || !l || l.type === 'group') { notify('Select a layer to add alpha.', 'info'); return; }
    if (l.type === 'raster' || l.type === 'paint') { notify('This layer already has an alpha channel (pixel layers are RGBA).', 'info'); return; }
    await layerRasterize(l.id);
  };
  const removeAlphaChannelAction = async () => {
    const d = docRef.current; const l = d ? findLayer(d, d.selectedLayerId) : null;
    if (!d || !l || l.type === 'group') { notify('Select a layer to remove alpha.', 'info'); return; }
    await runBusy('Removing alpha…', async () => {
      let work = docRef.current; if (!work) return;
      let cur = findLayer(work, l.id); if (!cur) return;
      if (cur.type !== 'raster' && cur.type !== 'paint') { work = await rasterizeLayerInDoc(work, cur.id); cur = findLayer(work, cur.id)!; }
      const srcCanvas = await rasterSourceCanvas(cur);
      const c = document.createElement('canvas'); c.width = srcCanvas.width; c.height = srcCanvas.height;
      const x = c.getContext('2d')!; x.fillStyle = '#ffffff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(srcCanvas, 0, 0);
      const src = canvasDataURL(c); await ensureImage(src);
      commitDoc(updateLayer(work, cur.id, { src }), 'Remove alpha channel');
      notify(`Removed transparency from “${cur.name}” (composited on white).`, 'success');
    });
  };
  const thresholdAlphaAction = async () => {
    const d = docRef.current; const l = d ? findLayer(d, d.selectedLayerId) : null;
    if (!d || !l || l.type === 'group') { notify('Select a layer to threshold alpha.', 'info'); return; }
    const raw = window.prompt('Alpha threshold (0–255)', '128'); if (raw === null) return;
    const thr = clamp(Math.round(Number(raw) || 128), 0, 255);
    await runBusy('Thresholding alpha…', async () => {
      let work = docRef.current; if (!work) return;
      let cur = findLayer(work, l.id); if (!cur) return;
      if (cur.type !== 'raster' && cur.type !== 'paint') { work = await rasterizeLayerInDoc(work, cur.id); cur = findLayer(work, cur.id)!; }
      const srcCanvas = await rasterSourceCanvas(cur);
      const x = srcCanvas.getContext('2d', { willReadFrequently: true })!;
      const img = x.getImageData(0, 0, srcCanvas.width, srcCanvas.height);
      for (let i = 3; i < img.data.length; i += 4) img.data[i] = img.data[i] > thr ? 255 : 0;
      x.putImageData(img, 0, 0);
      const src = canvasDataURL(srcCanvas); await ensureImage(src);
      commitDoc(updateLayer(work, cur.id, { src }), 'Threshold alpha');
      notify(`Thresholded “${cur.name}” alpha at ${thr}.`, 'success');
    });
  };
  const floatSelection = async () => {
    const d = docRef.current; const sel = selectionRef.current;
    if (!d || !sel) { notify('Make a selection first to float it.', 'info'); return; }
    const data = await copySelectionPixels(d, sel);
    if (!data) { notify('The selection is empty.', 'info'); return; }
    await ensureImage(data.src);
    const layer = createRasterLayer('Floating Selection', data.width, data.height, { src: data.src, x: data.x, y: data.y });
    commitDoc(addLayer(d, layer), 'Float selection');
    setSelection(null);
    notify('Selection floated into its own layer.', 'success');
  };
  const copyVisible = useCallback(async () => {
    const d = docRef.current; if (!d) return;
    const data = await copySelectionPixels(d, selectionRef.current);
    if (!data) { notify('The selection is empty.', 'info'); return; }
    clipboardRef.current = data;
    notify(`Copied visible composite (${data.width} × ${data.height} px).`, 'success');
  }, [notify]);
  const applySimpleAdjustment = useCallback(async (id: string) => {
    const d = docRef.current; if (!d) return;
    const layer = findLayer(d, d.selectedLayerId);
    if (!layer || layer.type === 'group') { notify('Select a layer first.', 'info'); return; }
    await runBusy('Applying adjustment…', async () => {
      const cur = docRef.current; if (!cur) return;
      const def = ADJUSTMENT_DEFS.find((x) => x.id === id);
      const params: Record<string, any> = {}; def?.params.forEach((p) => { params[p.key] = p.default; });
      const next = await applyEffectToLayer(cur, cur.selectedLayerId!, 'adjustment', id, params, selectionRef.current);
      commitDoc(next, def?.label || id);
      lastFilterRef.current = { kind: 'adjustment', effectId: id, params };
      notify(`${def?.label || id} applied.`, 'success');
    });
  }, [notify, runBusy]);

  // ---------- Menu helpers ----------
  const S: MenuItem = 'sep';
  const sep = S;
  const panelToggleItem = (id: PanelId): MenuItem => { const p = PANEL_BY_ID[id]; return { label: workspace === 'gimp' && p.gimpLabel ? p.gimpLabel : p.label, checked: panelVisible(id), onClick: () => togglePanel(id) }; };
  const allPanelMenuItems = (): MenuItem[] => PANEL_DEFS.map((p) => panelToggleItem(p.id));
  const adjMenuItems = (): MenuItem[] => ADJUSTMENT_DEFS.map((d) => ({ label: d.label, onClick: () => openEffect('adjustment', d.id) }));
  const filtersOf = (grp: string, only?: string[]): MenuItem[] => {
    const list = FILTER_DEFS.filter((f) => (only ? only.includes(f.id) : f.group === grp));
    return list.length ? list.map((f) => ({ label: f.label, onClick: () => openEffect('filter', f.id) })) : [{ label: 'No filters in this category', disabled: true }];
  };
  const toolMenuItems = (ids: string[]): MenuItem[] => ids.map((id) => {
    const t = TOOL_BY_ID[id];
    return { label: t ? `${t.label}${t.shortcut ? `  (${t.shortcut})` : ''}` : id, checked: tool === id, onClick: () => selectTool(id) };
  });
  const recentItems = (): MenuItem[] => recentDocs.length
    ? [...recentDocs.map((r) => ({ label: `${r.name} · ${new Date(r.savedAt).toLocaleString()}`, onClick: () => openRecent(r) })), sep, { label: 'Clear Recent Projects', onClick: clearRecent }]
    : [{ label: 'No recent .modus projects', disabled: true }];
  const loadSelectionChildren = (): MenuItem[] => {
    const d = docRef.current; const chans = d?.alphaChannels || [];
    const items: MenuItem[] = chans.map((ch) => ({ label: ch.name, onClick: () => { void loadAlphaSelection(ch.id); } }));
    if (items.length) items.push(sep);
    items.push({ label: 'From Active Path', disabled: !activePathForActions(), hint: !activePathForActions() ? 'Select a path first' : undefined, onClick: () => { const p = activePathForActions(); if (p) pathToSelection(p.id); } });
    return items;
  };
  const applyTextSetting = (layerPatch: Partial<ProLayer>, optPatch: Record<string, any>, label = 'Character') => {
    const d = docRef.current; const l = d ? findLayer(d, d.selectedLayerId) : null;
    if (l && l.type === 'text' && Object.keys(layerPatch).length) { layerSetProps(layerPatch, label, l.id); }
    if (Object.keys(optPatch).length) setOptsPatch(optPatch);
  };
  const activeTextLayerOrNull = (): ProLayer | null => { const d = docRef.current; const l = d ? findLayer(d, d.selectedLayerId) : null; return l && l.type === 'text' ? l : null; };
  const hideSelectionMask = (id: string) => {
    const d = docRef.current; const sel = selectionRef.current;
    if (!d) return;
    if (!sel) { notify('Make a selection first.', 'info'); return; }
    commitDoc(updateLayer(d, id, { maskSrc: createMaskFromSelection(d, invertSelection(sel)), maskEnabled: true }), 'Hide Selection mask');
    notify('Layer mask added from the inverse of the selection.', 'success');
  };
  const screenMode = async (mode: 'standard' | 'menu' | 'full') => {
    if (mode === 'standard') { setPanelsHidden(false); if (document.fullscreenElement) { try { await document.exitFullscreen(); } catch { /* ignore */ } } return; }
    setPanelsHidden(mode === 'full');
    if (!document.fullscreenElement) { try { await rootRef.current?.requestFullscreen(); } catch { notify('Fullscreen was blocked by the browser.', 'info'); } }
    notify(mode === 'menu' ? 'Full Screen with Menu Bar: browser fullscreen, panels visible.' : 'Full Screen: panels hidden, canvas maximized. Press Esc or F to leave.', 'info');
  };

  // ---------- Photoshop menus ----------
  const buildPsMenus = (): MenuDef[] => {
    const d = docRef.current; const hist = activeIdRef.current ? historiesRef.current[activeIdRef.current] : null;
    const canUndo = !!hist && hist.index > 0, canRedo = !!hist && hist.index < hist.entries.length - 1;
    const l = d ? findLayer(d, d.selectedLayerId) : null;
    const textLayer = activeTextLayerOrNull();
    const fontNow = textLayer?.fontFamily || opts.fontFamily || 'Arial';
    const psWindowPanels: PanelId[] = ['layers', 'channels', 'paths', 'history', 'properties', 'adjustments', 'color', 'swatches', 'gradients', 'brushes', 'brushSettings', 'character', 'paragraph', 'navigator', 'info', 'patterns'];
    return [
      { id: 'file', label: 'File', items: [
        { label: 'New…', shortcut: 'Ctrl+N', onClick: () => setNewOpen(true) },
        { label: 'Open…', shortcut: 'Ctrl+O', onClick: () => { openAsLayersRef.current = false; fileInputRef.current?.click(); } },
        { label: 'Open from Asset Library…', onClick: () => setAssetPickerOpen(true) },
        { label: 'Open Recent', children: recentItems() },
        sep,
        { label: 'Close', shortcut: 'Ctrl+W', disabled: !d, onClick: () => { if (activeIdRef.current) closeDocById(activeIdRef.current); } },
        { label: 'Save', shortcut: 'Ctrl+S', disabled: !d, onClick: () => { void saveModus(); } },
        { label: 'Save As…', shortcut: 'Ctrl+Shift+S', disabled: !d, onClick: saveAs },
        { label: 'Save a Copy…', shortcut: 'Ctrl+Alt+S', disabled: !d, onClick: () => setExportOpen(true) },
        { label: 'Revert', disabled: !d, onClick: revertDoc },
        sep,
        { label: 'Export', disabled: !d, children: (['png', 'jpeg', 'webp', 'gif', 'tiff', 'bmp', 'svg', 'pdf', 'psd'] as ExportFormat[]).map((f) => ({ label: `Quick Export as ${f.toUpperCase()}`, onClick: () => { void exportQuick(f); } })) },
        { label: 'Export As…', shortcut: 'Ctrl+Alt+E', disabled: !d, onClick: () => setExportOpen(true) },
        { label: 'Send To (MODUS Integration)…', disabled: !d, onClick: () => setSendOpen(true) },
        sep,
        { label: 'Print…', disabled: !d, onClick: () => { void printComposite(); } },
        sep,
        { label: 'Exit', onClick: () => navigate('/') },
      ] },
      { id: 'edit', label: 'Edit', items: [
        { label: 'Undo', shortcut: 'Ctrl+Z', disabled: !canUndo, onClick: undo },
        { label: 'Redo', shortcut: 'Ctrl+Shift+Z', disabled: !canRedo, onClick: redo },
        sep,
        { label: 'Step Forward', shortcut: 'Ctrl+Shift+Z', disabled: !canRedo, onClick: redo },
        { label: 'Step Backward', shortcut: 'Ctrl+Z', disabled: !canUndo, onClick: undo },
        sep,
        { label: 'Cut', shortcut: 'Ctrl+X', disabled: !d || !selection, onClick: () => { void cutClipboard(); } },
        { label: 'Copy', shortcut: 'Ctrl+C', disabled: !d, onClick: () => { void copyClipboard(); } },
        { label: 'Paste', shortcut: 'Ctrl+V', disabled: !d, onClick: () => { void pasteClipboard(); } },
        sep,
        { label: 'Fill…', disabled: !d || !l || l.type === 'group', onClick: () => setFillOpen(true) },
        { label: 'Stroke…', disabled: !d || (!selection && !activePathForActions()), onClick: () => setStrokeOpen(true) },
        sep,
        { label: 'Free Transform', shortcut: 'Ctrl+T', disabled: !d || !l || l.type === 'group', onClick: freeTransform },
        sep,
        { label: 'Preferences', onClick: () => setPrefsOpen(true) },
        { label: 'Keyboard Shortcuts', onClick: () => setShortcutsOpen(true) },
      ] },
      { id: 'image', label: 'Image', items: [
        { label: 'Mode', children: [
          { label: 'RGB Color', checked: true, disabled: true, hint: 'The shared engine works in RGB 8-bit' },
          { label: 'Grayscale', disabled: true, hint: 'Not supported: use Image → Adjustments → Black & White or Desaturate' },
          { label: 'Indexed Color', disabled: true, hint: 'Not supported by the RGB engine' },
          { label: 'CMYK Color', disabled: true, hint: 'Not supported by the RGB engine' },
          { label: 'Lab Color', disabled: true, hint: 'Not supported by the RGB engine' },
          { label: 'Multichannel', disabled: true, hint: 'Not supported by the RGB engine' },
          { label: 'Bitmap', disabled: true, hint: 'Not supported by the RGB engine' },
          sep,
          { label: '8 Bits/Channel', checked: true, disabled: true, hint: 'All documents are 8-bit RGB' },
          { label: '16 Bits/Channel', disabled: true, hint: '16-bit precision is not supported' },
        ] },
        { label: 'Adjustments', children: adjMenuItems() },
        sep,
        { label: 'Image Size…', disabled: !d, onClick: () => setImageSizeOpen(true) },
        { label: 'Canvas Size…', disabled: !d, onClick: () => setCanvasSizeOpen(true) },
        { label: 'Image Rotation', disabled: !d, children: [
          { label: '180°', onClick: () => { void rotateImage(180); } },
          { label: '90° Clockwise', onClick: () => { void rotateImage(90); } },
          { label: '90° Counterclockwise', onClick: () => { void rotateImage(-90); } },
          { label: 'Arbitrary…', onClick: rotateArbitrary },
          sep,
          { label: 'Flip Canvas Horizontal', onClick: () => { void flipCanvas('horizontal'); } },
          { label: 'Flip Canvas Vertical', onClick: () => { void flipCanvas('vertical'); } },
        ] },
        sep,
        { label: 'Crop', disabled: !d, onClick: () => { if (cropRectRef.current) void applyCrop(); else void cropToSelection(); } },
        { label: 'Trim…', disabled: !d, onClick: () => { void trimImage(); } },
        sep,
        { label: 'Duplicate…', disabled: !d, onClick: duplicateDoc },
        sep,
        { label: 'Auto Tone', disabled: !d || !l || l.type === 'group', onClick: () => { void runAuto('tone'); } },
        { label: 'Auto Contrast', disabled: !d || !l || l.type === 'group', onClick: () => { void runAuto('contrast'); } },
        { label: 'Auto Color', disabled: !d || !l || l.type === 'group', onClick: () => { void runAuto('color'); } },
      ] },
      { id: 'layer', label: 'Layer', items: [
        { label: 'New', disabled: !d, children: [
          { label: 'Layer…', shortcut: 'Ctrl+Shift+N', onClick: layerAddRaster },
          { label: 'Group…', onClick: layerAddGroup },
        ] },
        { label: 'Duplicate Layer', shortcut: 'Ctrl+J', disabled: !d || !l, onClick: () => { if (l) layerDuplicate(l.id); } },
        { label: 'Delete Layer', disabled: !d || !l, onClick: () => { if (l) layerDelete(l.id); } },
        { label: 'Rename Layer…', disabled: !d || !l, onClick: renameLayerPrompt },
        { label: 'Layer Style', disabled: !d || !l || l.type === 'group', onClick: openLayerStyleForActive },
        { label: 'Rasterize', disabled: !d || !l || l.type === 'raster' || l.type === 'paint' || l.type === 'group', onClick: () => { if (l) void layerRasterize(l.id); } },
        sep,
        { label: 'Group Layers', shortcut: 'Ctrl+G', disabled: !d || !l, onClick: groupActiveLayer },
        { label: 'Ungroup Layers', shortcut: 'Ctrl+Shift+G', disabled: !d || !l || l.type !== 'group', onClick: ungroupActive },
        sep,
        { label: 'Arrange', disabled: !d || !l, children: [
          { label: 'Bring to Front', onClick: () => layerArrange('front') }, { label: 'Bring Forward', onClick: () => layerArrange('forward') },
          { label: 'Send Backward', onClick: () => layerArrange('backward') }, { label: 'Send to Back', onClick: () => layerArrange('back') },
        ] },
        { label: 'Align', disabled: !d || !l || l.type === 'group', children: [
          { label: 'Left Edges', onClick: () => layerAlign('left') }, { label: 'Horizontal Centers', onClick: () => layerAlign('hcenter') }, { label: 'Right Edges', onClick: () => layerAlign('right') },
          { label: 'Top Edges', onClick: () => layerAlign('top') }, { label: 'Vertical Centers', onClick: () => layerAlign('vcenter') }, { label: 'Bottom Edges', onClick: () => layerAlign('bottom') },
        ] },
        { label: 'Distribute', disabled: !d || !l || l.type === 'group', children: [
          { label: 'Horizontally', onClick: () => layerDistribute('h') }, { label: 'Vertically', onClick: () => layerDistribute('v') },
        ] },
        sep,
        { label: 'Layer Mask', disabled: !d || !l || l.type === 'group', children: [
          { label: 'Reveal All', onClick: () => layerAddMaskAll(l!.id, true) },
          { label: 'Hide All', onClick: () => layerAddMaskAll(l!.id, false) },
          { label: 'Reveal Selection', disabled: !selection, onClick: () => layerMaskFromSelection(l!.id) },
          { label: 'Hide Selection', disabled: !selection, onClick: () => hideSelectionMask(l!.id) },
          sep,
          { label: 'Delete', disabled: !l?.maskSrc, onClick: () => layerDeleteMask(l!.id) },
          { label: l?.maskEnabled === false ? 'Enable' : 'Disable', disabled: !l?.maskSrc, onClick: () => layerToggleMask(l!.id) },
        ] },
        { label: 'Clipping Mask', checked: !!l?.clipping, disabled: !d || !l || l.type === 'group', onClick: () => { if (l) layerSetProps({ clipping: !l.clipping }, l.clipping ? 'Release clipping mask' : 'Create clipping mask', l.id); } },
        sep,
        { label: 'Merge Down', shortcut: 'Ctrl+E', disabled: !d || !l, onClick: () => { if (l) void layerMergeDown(l.id); } },
        { label: 'Merge Visible', shortcut: 'Ctrl+Shift+E', disabled: !d || d.layers.length < 2, onClick: () => { void mergeVisible('Merge Visible'); } },
        { label: 'Flatten Image', shortcut: 'Ctrl+Alt+Shift+E', disabled: !d || d.layers.length < 2, onClick: () => { void mergeVisible('Flatten Image'); } },
      ] },
      { id: 'type', label: 'Type', items: [
        { label: 'Font', children: FONT_FAMILIES.map((f) => ({ label: f, checked: fontNow === f, onClick: () => applyTextSetting({ fontFamily: f }, { fontFamily: f }, 'Font family') })) },
        { label: 'Font Style', children: [
          { label: 'Regular', onClick: () => applyTextSetting({ fontWeight: 400, italic: false }, { fontStyle: 'Regular' }, 'Font style') },
          { label: 'Bold', onClick: () => applyTextSetting({ fontWeight: 700, italic: false }, { fontStyle: 'Bold' }, 'Font style') },
          { label: 'Italic', onClick: () => applyTextSetting({ fontWeight: 400, italic: true }, { fontStyle: 'Italic' }, 'Font style') },
          { label: 'Bold Italic', onClick: () => applyTextSetting({ fontWeight: 700, italic: true }, { fontStyle: 'Bold Italic' }, 'Font style') },
          { label: 'Black', onClick: () => applyTextSetting({ fontWeight: 900, italic: false }, { fontStyle: 'Black' }, 'Font style') },
        ] },
        { label: 'Font Size', children: [
          ...[8, 10, 12, 14, 18, 24, 36, 48, 72, 96, 144, 288].map((n) => ({ label: `${n} pt`, checked: Number(textLayer?.fontSize || opts.fontSize) === n, onClick: () => applyTextSetting({ fontSize: n }, { fontSize: n }, 'Font size') })),
          sep, { label: 'Other…', onClick: () => { const v = Number(window.prompt('Font size in points', String(Number(textLayer?.fontSize || opts.fontSize) || 72))); if (Number.isFinite(v) && v >= 4 && v <= 800) applyTextSetting({ fontSize: Math.round(v) }, { fontSize: Math.round(v) }, 'Font size'); } },
        ] },
        { label: 'Character', onClick: () => showPanel('character') },
        { label: 'Paragraph', onClick: () => showPanel('paragraph') },
        { label: 'Alignment', children: (['left', 'center', 'right'] as const).map((a) => ({ label: a === 'left' ? 'Left' : a === 'center' ? 'Center' : 'Right', checked: (textLayer?.textAlign || opts.textAlign) === a, onClick: () => applyTextSetting({ textAlign: a }, { textAlign: a }, 'Text alignment') })) },
        { label: 'Orientation', children: [
          { label: 'Horizontal', checked: textLayer ? textLayer.orientation !== 'vertical' : tool !== 'typeVertical', onClick: () => { if (textLayer) layerSetProps({ orientation: 'horizontal' }, 'Text orientation', textLayer.id); selectTool('typeHorizontal'); } },
          { label: 'Vertical', checked: textLayer ? textLayer.orientation === 'vertical' : tool === 'typeVertical', onClick: () => { if (textLayer) layerSetProps({ orientation: 'vertical' }, 'Text orientation', textLayer.id); selectTool('typeVertical'); } },
        ] },
        sep,
        { label: 'Convert to Shape', disabled: true, hint: 'Converting live text to a parametric shape is not supported by the shared engine. Use Layer → Rasterize instead.' },
      ] },
      { id: 'select', label: 'Select', items: [
        { label: 'All', shortcut: 'Ctrl+A', disabled: !d, onClick: selectAll },
        { label: 'Deselect', shortcut: 'Ctrl+D', disabled: !selection, onClick: deselect },
        { label: 'Reselect', shortcut: 'Ctrl+Shift+D', disabled: !d, onClick: reselect },
        { label: 'Inverse', shortcut: 'Ctrl+Shift+I', disabled: !selection, onClick: inverseSelection },
        sep,
        { label: 'Color Range…', disabled: !d, onClick: () => setColorRangeOpen(true) },
        { label: 'Modify', disabled: !selection, children: [
          { label: 'Feather…', onClick: () => modifySelection('feather') }, { label: 'Expand…', onClick: () => modifySelection('expand') },
          { label: 'Contract…', onClick: () => modifySelection('contract') }, { label: 'Smooth…', onClick: () => modifySelection('smooth') }, { label: 'Border…', onClick: () => modifySelection('border') },
        ] },
        { label: 'Feather…', disabled: !selection, onClick: () => modifySelection('feather') },
        { label: 'Expand…', disabled: !selection, onClick: () => modifySelection('expand') },
        { label: 'Contract…', disabled: !selection, onClick: () => modifySelection('contract') },
        { label: 'Smooth…', disabled: !selection, onClick: () => modifySelection('smooth') },
        sep,
        { label: 'Save Selection', disabled: !selection, onClick: saveAlphaFromSelection },
        { label: 'Load Selection', disabled: !d, children: loadSelectionChildren() },
      ] },
      { id: 'filter', label: 'Filter', items: [
        { label: 'Repeat Last Filter', shortcut: 'Ctrl+Alt+F', disabled: !lastFilterRef.current, onClick: () => { void repeatLastEffect(); } },
        sep,
        { label: 'Blur', children: filtersOf('Blur') },
        { label: 'Sharpen', children: filtersOf('Sharpen') },
        { label: 'Distort', children: filtersOf('Distort') },
        { label: 'Noise', children: filtersOf('Noise') },
        { label: 'Pixelate', children: filtersOf('Pixelate') },
        { label: 'Render', children: filtersOf('Render') },
        { label: 'Stylize', children: filtersOf('Stylize') },
        { label: 'Other', children: filtersOf('Other', ['high_pass']) },
        sep,
        { label: 'Filter Gallery…', disabled: !d, onClick: () => setGalleryOpen(true) },
      ] },
      { id: 'view', label: 'View', items: [
        { label: 'Zoom In', shortcut: 'Ctrl++', disabled: !d, onClick: zoomIn },
        { label: 'Zoom Out', shortcut: 'Ctrl+-', disabled: !d, onClick: zoomOut },
        { label: 'Fit Screen', shortcut: 'Ctrl+0', disabled: !d, onClick: fitScreen },
        { label: 'Actual Pixels', shortcut: 'Ctrl+1', disabled: !d, onClick: actualPixels },
        sep,
        { label: 'Rulers', shortcut: 'Ctrl+R', checked: showRulers, onClick: () => setShowRulers((v) => !v) },
        { label: 'Guides', shortcut: 'Ctrl+;', checked: showGuides, onClick: () => setShowGuides((v) => !v) },
        { label: 'Grid', shortcut: "Ctrl+'", checked: showGrid, onClick: () => setShowGrid((v) => !v) },
        { label: 'Snap', shortcut: 'Ctrl+Shift+;', checked: showSnap, onClick: () => setShowSnap((v) => !v) },
        sep,
        { label: 'Screen Modes', children: [
          { label: 'Standard Screen Mode', checked: !panelsHidden && !isFullscreen, onClick: () => { void screenMode('standard'); } },
          { label: 'Full Screen with Menu Bar', checked: isFullscreen && !panelsHidden, onClick: () => { void screenMode('menu'); } },
          { label: 'Full Screen', checked: isFullscreen && panelsHidden, onClick: () => { void screenMode('full'); } },
        ] },
      ] },
      { id: 'window', label: 'Window', items: [
        { label: 'Arrange', children: [
          { label: 'Consolidate All to Tabs (Dock Floating Panels)', onClick: dockAllFloating },
          { label: 'Reset Photoshop Workspace Layout', onClick: () => resetWorkspaceLayout('photoshop') },
          { label: 'Reset GIMP Workspace Layout', onClick: () => resetWorkspaceLayout('gimp') },
        ] },
        { label: 'Workspace', children: [
          { label: 'Photoshop Workspace', checked: workspace === 'photoshop', onClick: () => setWorkspace('photoshop') },
          { label: 'GIMP Workspace', checked: workspace === 'gimp', onClick: () => setWorkspace('gimp') },
          sep,
          { label: 'Reset Photoshop Layout', onClick: () => resetWorkspaceLayout('photoshop') },
          { label: 'Reset GIMP Layout', onClick: () => resetWorkspaceLayout('gimp') },
          { label: 'Reset Both Layouts', onClick: () => { resetWorkspaceLayout('photoshop'); resetWorkspaceLayout('gimp'); } },
        ] },
        sep,
        { label: 'Tools', checked: showTools, onClick: () => setShowTools((v) => !v) },
        sep,
        ...psWindowPanels.map(panelToggleItem),
      ] },
      { id: 'help', label: 'Help', items: [
        { label: 'MODUS Help', onClick: () => setHelpDlg('help') },
        { label: 'Tool Documentation', onClick: () => setHelpDlg('tools') },
        { label: 'Keyboard Shortcuts', onClick: () => setShortcutsOpen(true) },
        { label: 'System Information', onClick: () => setSysOpen(true) },
        sep,
        { label: 'About MODUS Image Studio Pro', onClick: () => setHelpDlg('about') },
      ] },
    ];
  };

  // ---------- GIMP menus ----------
  const buildGimpMenus = (): MenuDef[] => {
    const d = docRef.current; const hist = activeIdRef.current ? historiesRef.current[activeIdRef.current] : null;
    const canUndo = !!hist && hist.index > 0, canRedo = !!hist && hist.index < hist.entries.length - 1;
    const l = d ? findLayer(d, d.selectedLayerId) : null;
    const p = activePathForActions();
    const hiddenList = layout.hidden;
    const gimpToolSection = (title: string, ids: string[]): MenuItem => ({ label: title, children: toolMenuItems(ids) });
    return [
      { id: 'file', label: 'File', items: [
        { label: 'New…', shortcut: 'Ctrl+N', onClick: () => setNewOpen(true) },
        { label: 'Open…', shortcut: 'Ctrl+O', onClick: () => { openAsLayersRef.current = false; fileInputRef.current?.click(); } },
        { label: 'Open as Layers…', shortcut: 'Ctrl+Alt+O', disabled: !d, onClick: () => { openAsLayersRef.current = true; fileInputRef.current?.click(); } },
        { label: 'Open from Asset Library…', onClick: () => setAssetPickerOpen(true) },
        { label: 'Open Recent', children: recentItems() },
        sep,
        { label: 'Save', shortcut: 'Ctrl+S', disabled: !d, onClick: () => { void saveModus(); } },
        { label: 'Save As…', shortcut: 'Ctrl+Shift+S', disabled: !d, onClick: saveAs },
        sep,
        { label: 'Export', disabled: !d, children: (['png', 'jpeg', 'webp', 'gif', 'tiff', 'bmp', 'svg', 'pdf', 'psd'] as ExportFormat[]).map((f) => ({ label: `Quick Export as ${f.toUpperCase()}`, onClick: () => { void exportQuick(f); } })) },
        { label: 'Export As…', shortcut: 'Ctrl+Alt+E', disabled: !d, onClick: () => setExportOpen(true) },
        { label: 'Send To (MODUS Integration)…', disabled: !d, onClick: () => setSendOpen(true) },
        sep,
        { label: 'Revert', disabled: !d, onClick: revertDoc },
        sep,
        { label: 'Close', shortcut: 'Ctrl+W', disabled: !d, onClick: () => { if (activeIdRef.current) closeDocById(activeIdRef.current); } },
        { label: 'Quit', onClick: () => navigate('/') },
      ] },
      { id: 'edit', label: 'Edit', items: [
        { label: 'Undo', shortcut: 'Ctrl+Z', disabled: !canUndo, onClick: undo },
        { label: 'Redo', shortcut: 'Ctrl+Shift+Z', disabled: !canRedo, onClick: redo },
        { label: 'Undo History', onClick: () => showPanel('history') },
        sep,
        { label: 'Cut', shortcut: 'Ctrl+X', disabled: !d || !selection, onClick: () => { void cutClipboard(); } },
        { label: 'Copy', shortcut: 'Ctrl+C', disabled: !d, onClick: () => { void copyClipboard(); } },
        { label: 'Copy Visible', shortcut: 'Ctrl+Shift+C', disabled: !d, onClick: () => { void copyVisible(); } },
        { label: 'Paste', shortcut: 'Ctrl+V', disabled: !d, onClick: () => { void pasteClipboard(); } },
        { label: 'Paste as New Layer', shortcut: 'Ctrl+Alt+V', disabled: !d, onClick: () => { void pasteClipboard(); } },
        { label: 'Clear', disabled: !d || !l || l.type === 'group', onClick: () => { void clearPixels(false); } },
        sep,
        { label: 'Fill with FG Color', shortcut: 'Ctrl+,', disabled: !d || !l || l.type === 'group', onClick: () => { void applyFill({ contents: 'fg', opacity: 100, preserveAlpha: false }); } },
        { label: 'Fill with BG Color', shortcut: 'Ctrl+.', disabled: !d || !l || l.type === 'group', onClick: () => { void applyFill({ contents: 'bg', opacity: 100, preserveAlpha: false }); } },
        { label: 'Fill with Pattern', disabled: !d || !l || l.type === 'group', onClick: () => { void applyFill({ contents: 'pattern', opacity: 100, preserveAlpha: false }); } },
        sep,
        { label: 'Stroke Selection', disabled: !selection, onClick: () => setStrokeOpen(true) },
        sep,
        { label: 'Preferences', onClick: () => setPrefsOpen(true) },
        { label: 'Keyboard Shortcuts', onClick: () => setShortcutsOpen(true) },
      ] },
      { id: 'select', label: 'Select', items: [
        { label: 'All', shortcut: 'Ctrl+A', disabled: !d, onClick: selectAll },
        { label: 'None', shortcut: 'Ctrl+Shift+A', disabled: !selection, onClick: deselect },
        { label: 'Invert', shortcut: 'Ctrl+I', disabled: !selection, onClick: inverseSelection },
        { label: 'Float', disabled: !selection, onClick: () => { void floatSelection(); } },
        { label: 'By Color…', disabled: !d, onClick: () => setColorRangeOpen(true) },
        { label: 'From Path', disabled: !(p || (d?.paths || []).length), onClick: () => { const path = p || (d?.paths || [])[0]; if (path) pathToSelection(path.id); } },
        sep,
        { label: 'Feather…', disabled: !selection, onClick: () => modifySelection('feather') },
        { label: 'Sharpen…', disabled: !selection, onClick: () => modifySelection('sharpen') },
        { label: 'Shrink…', disabled: !selection, onClick: () => modifySelection('contract') },
        { label: 'Grow…', disabled: !selection, onClick: () => modifySelection('expand') },
        { label: 'Border…', disabled: !selection, onClick: () => modifySelection('border') },
        { label: 'Rounded Rectangle…', onClick: roundedRectSelection },
        sep,
        { label: 'Quick Mask', checked: quickMask, onClick: toggleQuickMask },
      ] },
      { id: 'view', label: 'View', items: [
        { label: 'Zoom', disabled: !d, children: [
          ...[0.25, 0.5, 1, 2, 4, 8, 16].map((z) => ({ label: `${z * 100}%`, checked: Math.abs(view.zoom - z) < 0.005, onClick: () => setZoom(z) })),
          sep, { label: 'Fit Image in Window', shortcut: 'Ctrl+0', onClick: fitScreen },
        ] },
        { label: 'Zoom In', shortcut: 'Ctrl++', disabled: !d, onClick: zoomIn },
        { label: 'Zoom Out', shortcut: 'Ctrl+-', disabled: !d, onClick: zoomOut },
        { label: 'Fit Image in Window', shortcut: 'Ctrl+0', disabled: !d, onClick: fitScreen },
        { label: 'Navigation', onClick: () => showPanel('navigator') },
        sep,
        { label: 'Rulers', shortcut: 'Ctrl+R', checked: showRulers, onClick: () => setShowRulers((v) => !v) },
        { label: 'Guides', shortcut: 'Ctrl+;', checked: showGuides, onClick: () => setShowGuides((v) => !v) },
        { label: 'Grid', shortcut: "Ctrl+'", checked: showGrid, onClick: () => setShowGrid((v) => !v) },
        { label: 'Snap', shortcut: 'Ctrl+Shift+;', checked: showSnap, onClick: () => setShowSnap((v) => !v) },
        sep,
        { label: 'Fullscreen', shortcut: 'F', checked: isFullscreen, onClick: () => { void toggleFullscreen(); } },
      ] },
      { id: 'image', label: 'Image', items: [
        { label: 'Duplicate', disabled: !d, onClick: duplicateDoc },
        { label: 'Mode', children: [
          { label: 'RGB Color', checked: true, disabled: true, hint: 'RGB 8-bit is the engine mode' },
          { label: 'Grayscale', disabled: true, hint: 'Use Colors → Desaturate' }, { label: 'Indexed…', disabled: true, hint: 'Not supported by the RGB engine' },
        ] },
        { label: 'Precision', children: [
          { label: '8-bit integer', checked: true, disabled: true, hint: 'All documents are 8-bit RGB' },
          { label: '16-bit integer', disabled: true, hint: 'Not supported by the 8-bit engine' }, { label: '32-bit float', disabled: true, hint: 'Not supported by the 8-bit engine' },
        ] },
        { label: 'Color Management', children: [
          { label: 'Color Management Enabled', disabled: true, hint: 'ICC color management is not part of the shared RGB engine' },
          { label: 'Convert to Color Profile…', disabled: true, hint: 'ICC profiles are not supported' }, { label: 'Assign Color Profile…', disabled: true, hint: 'ICC profiles are not supported' },
        ] },
        { label: 'Transform', disabled: !d, children: [
          { label: 'Rotate 90° Clockwise', onClick: () => { void rotateImage(90); } }, { label: 'Rotate 90° Counterclockwise', onClick: () => { void rotateImage(-90); } }, { label: 'Rotate 180°', onClick: () => { void rotateImage(180); } },
          sep, { label: 'Flip Horizontally', onClick: () => { void flipCanvas('horizontal'); } }, { label: 'Flip Vertically', onClick: () => { void flipCanvas('vertical'); } },
          sep, { label: 'Arbitrary Rotation…', onClick: rotateArbitrary },
        ] },
        sep,
        { label: 'Canvas Size…', disabled: !d, onClick: () => setCanvasSizeOpen(true) },
        { label: 'Print Size…', disabled: !d, onClick: () => setPrintSizeOpen(true) },
        { label: 'Scale Image…', disabled: !d, onClick: () => setImageSizeOpen(true) },
        sep,
        { label: 'Crop to Selection', disabled: !d || !selection, onClick: () => { void cropToSelection(); } },
        { label: 'Fit Canvas to Layers', disabled: !d, onClick: () => { void fitCanvasToLayers(); } },
        sep,
        { label: 'Merge Visible Layers', disabled: !d || d.layers.length < 2, onClick: () => { void mergeVisible('Merge Visible Layers'); } },
        { label: 'Flatten Image', disabled: !d || d.layers.length < 2, onClick: () => { void mergeVisible('Flatten Image'); } },
      ] },
      { id: 'layer', label: 'Layer', items: [
        { label: 'New Layer', shortcut: 'Ctrl+Shift+N', disabled: !d, onClick: layerAddRaster },
        { label: 'New Layer Group', onClick: layerAddGroup },
        sep,
        { label: 'Duplicate Layer', shortcut: 'Ctrl+J', disabled: !d || !l, onClick: () => { if (l) layerDuplicate(l.id); } },
        { label: 'Delete Layer', disabled: !d || !l, onClick: () => { if (l) layerDelete(l.id); } },
        sep,
        { label: 'Raise Layer', disabled: !d || !l, onClick: () => { if (l) layerRaise(l.id); } },
        { label: 'Lower Layer', disabled: !d || !l, onClick: () => { if (l) layerLower(l.id); } },
        sep,
        { label: 'Merge Down', shortcut: 'Ctrl+E', disabled: !d || !l, onClick: () => { if (l) void layerMergeDown(l.id); } },
        { label: 'Merge Visible', shortcut: 'Ctrl+Shift+E', disabled: !d || d.layers.length < 2, onClick: () => { void mergeVisible('Merge Visible'); } },
        sep,
        { label: 'Resize Layer…', disabled: !d || !l || l.type === 'group', onClick: () => { void layerResizePrompt(); } },
        { label: 'Scale Layer…', disabled: !d || !l || l.type === 'group', onClick: layerScalePrompt },
        { label: 'Transform', disabled: !d || !l || l.type === 'group', children: [
          { label: 'Rotate 90° Clockwise', onClick: () => { void layerRotate90(90); } }, { label: 'Rotate 90° Counterclockwise', onClick: () => { void layerRotate90(-90); } },
          sep, { label: 'Flip Horizontally', onClick: () => { setOptsPatch({ transformTarget: 'Layer', flipDirection: 'horizontal' }); setTimeout(() => { void applyFlipAction(); }, 0); } }, { label: 'Flip Vertically', onClick: () => { setOptsPatch({ transformTarget: 'Layer', flipDirection: 'vertical' }); setTimeout(() => { void applyFlipAction(); }, 0); } },
          sep, { label: 'Arbitrary Rotation…', onClick: rotateArbitrary }, { label: 'Free Transform', onClick: freeTransform },
        ] },
        sep,
        { label: 'Mask', disabled: !d || !l || l.type === 'group', children: [
          { label: 'Add Layer Mask (Reveal All)', onClick: () => layerAddMaskAll(l!.id, true) }, { label: 'Add Layer Mask from Selection', disabled: !selection, onClick: () => layerMaskFromSelection(l!.id) },
          sep, { label: 'Delete Layer Mask', disabled: !l?.maskSrc, onClick: () => layerDeleteMask(l!.id) },
          { label: l?.maskEnabled === false ? 'Enable Layer Mask' : 'Disable Layer Mask', disabled: !l?.maskSrc, onClick: () => layerToggleMask(l!.id) },
        ] },
        { label: 'Transparency', disabled: !d || !l || l.type === 'group', children: [
          { label: 'Add Alpha Channel', disabled: l?.type === 'raster' || l?.type === 'paint', onClick: () => { void addAlphaChannelAction(); } },
          { label: 'Remove Alpha Channel', onClick: () => { void removeAlphaChannelAction(); } },
          { label: 'Threshold Alpha…', onClick: () => { void thresholdAlphaAction(); } },
        ] },
        sep,
        { label: 'Layer Style…', disabled: !d || !l || l.type === 'group', onClick: openLayerStyleForActive },
        { label: 'Clipping Mask', checked: !!l?.clipping, disabled: !d || !l || l.type === 'group', onClick: () => { if (l) layerSetProps({ clipping: !l.clipping }, 'Toggle clipping mask', l.id); } },
        { label: 'Rasterize Layer', disabled: !d || !l || l.type === 'raster' || l.type === 'paint' || l.type === 'group', onClick: () => { if (l) void layerRasterize(l.id); } },
      ] },
      { id: 'colors', label: 'Colors', items: [
        { label: 'Color Balance…', disabled: !d, onClick: () => openEffect('adjustment', 'color_balance') },
        { label: 'Hue/Saturation…', disabled: !d, onClick: () => openEffect('adjustment', 'hue_saturation') },
        { label: 'Colorize…', disabled: !d, onClick: () => openEffect('adjustment', 'colorize') },
        { label: 'Brightness/Contrast…', disabled: !d, onClick: () => openEffect('adjustment', 'brightness_contrast') },
        { label: 'Levels…', disabled: !d, onClick: () => openEffect('adjustment', 'levels') },
        { label: 'Curves…', disabled: !d, onClick: () => openEffect('adjustment', 'curves') },
        { label: 'Exposure…', disabled: !d, onClick: () => openEffect('adjustment', 'exposure') },
        { label: 'Shadows/Highlights…', disabled: !d, onClick: () => openEffect('adjustment', 'shadows_highlights') },
        { label: 'Temperature/Tint…', disabled: !d, onClick: () => openEffect('adjustment', 'temperature_tint') },
        sep,
        { label: 'Invert', disabled: !d, onClick: () => { void applySimpleAdjustment('invert'); } },
        { label: 'Desaturate', disabled: !d, onClick: () => { void applySimpleAdjustment('desaturate'); } },
        sep,
        { label: 'Auto', disabled: !d || !l || l.type === 'group', children: [
          { label: 'Auto Tone', onClick: () => { void runAuto('tone'); } }, { label: 'Auto Contrast', onClick: () => { void runAuto('contrast'); } }, { label: 'Auto Color', onClick: () => { void runAuto('color'); } },
        ] },
        { label: 'Components', disabled: !d, children: [
          { label: 'Channel Mixer…', onClick: () => openEffect('adjustment', 'channel_mixer') },
          { label: 'Extract Component (Decompose)', disabled: true, hint: 'Decompose/recompose is not supported. Use Channels to view RGB channels.' },
        ] },
      ] },
      { id: 'tools', label: 'Tools', items: [
        gimpToolSection('Selection Tools', GIMP_TOOL_SECTIONS[0].tools),
        gimpToolSection('Paint Tools', GIMP_TOOL_SECTIONS[1].tools),
        gimpToolSection('Transform Tools', GIMP_TOOL_SECTIONS[2].tools),
        gimpToolSection('Color Tools', ['colorPickerGimp', 'eyedropper', 'colorSampler', 'bucketGimp', 'paintBucket', 'gradient']),
        gimpToolSection('Other Tools', ['pathsGimp', 'pen', 'zoom', 'hand', 'rulerTool', 'typeHorizontal', 'typeVertical', 'bucketGimp']),
      ] },
      { id: 'filters', label: 'Filters', items: [
        { label: 'Repeat Last', shortcut: 'Ctrl+Alt+F', disabled: !lastFilterRef.current, onClick: () => { void repeatLastEffect(); } },
        sep,
        { label: 'Blur', children: filtersOf('Blur') },
        { label: 'Enhance', children: filtersOf('Sharpen') },
        { label: 'Distorts', children: filtersOf('Distort') },
        { label: 'Light and Shadow', children: filtersOf('Layer Styles', ['drop_shadow', 'inner_shadow', 'outer_glow', 'inner_glow', 'bevel_emboss']) },
        { label: 'Noise', children: filtersOf('Noise') },
        { label: 'Edge Detect', children: filtersOf('Edge Detect', ['edge_detect', 'emboss']) },
        { label: 'Generic', children: filtersOf('Generic', ['mosaic', 'pixelate', 'oil_paint', 'lens_blur']) },
        { label: 'Combine', children: filtersOf('Combine', ['stroke', 'drop_shadow', 'bevel_emboss']) },
        { label: 'Artistic', children: filtersOf('Artistic', ['oil_paint', 'halftone', 'emboss']) },
        { label: 'Decor', children: filtersOf('Decor', ['outer_glow', 'inner_glow', 'drop_shadow', 'bevel_emboss', 'stroke']) },
        { label: 'Map', children: filtersOf('Map', ['ripple', 'wave', 'twirl', 'pinch', 'spherize']) },
        { label: 'Render', children: filtersOf('Render', ['clouds', 'halftone']) },
        { label: 'Web', children: filtersOf('Web', ['halftone', 'mosaic', 'pixelate']) },
        { label: 'Animation', children: [{ label: 'Optimize (for GIF)', disabled: true, hint: 'Animation filters need multiple frames. MODUS Image Studio Pro edits single-frame images; use MODUS GIF Studio for animation.' }] },
      ] },
      { id: 'windows', label: 'Windows', items: [
        { label: 'Dockable Dialogs', children: allPanelMenuItems() },
        { label: 'Single Window Mode', checked: true, disabled: true, hint: 'MODUS always runs in single-window mode. Detach individual panels to floating windows from each dock tab.' },
        { label: 'Recently Closed Docks', children: hiddenList.length ? hiddenList.map((id) => ({ label: `Restore ${PANEL_BY_ID[id]?.label || id}`, onClick: () => showPanel(id) })) : [{ label: 'No recently closed docks', disabled: true }] },
        { label: 'Reset Window Positions', onClick: () => resetWorkspaceLayout('gimp') },
      ] },
      { id: 'help', label: 'Help', items: [
        { label: 'Help', onClick: () => setHelpDlg('help') },
        { label: 'User Manual', onClick: () => setHelpDlg('manual') },
        { label: 'Tool Documentation', onClick: () => setHelpDlg('tools') },
        sep,
        { label: 'Keyboard Shortcuts', onClick: () => setShortcutsOpen(true) },
        { label: 'System Information', onClick: () => setSysOpen(true) },
        sep,
        { label: 'About MODUS GIMP Workspace', onClick: () => setHelpDlg('gimp-about') },
      ] },
    ];
  };

  const menus = workspace === 'gimp' ? buildGimpMenus() : buildPsMenus();

  // ---------- Canvas callbacks / context menu ----------
  const onArtboard = useCallback(async (rect: Rect) => {
    const d = docRef.current; if (!d) return;
    if (rect.w < 4 || rect.h < 4) return;
    await runBusy('Creating artboard…', async () => {
      const cur = docRef.current; if (!cur) return;
      const comp = await renderComposite(cur);
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(rect.w)); c.height = Math.max(1, Math.round(rect.h));
      c.getContext('2d')!.drawImage(comp, -Math.round(rect.x), -Math.round(rect.y));
      const nd = createDocument(c.width, c.height, `Artboard ${docsRef.current.length + 1}`, { background: 'transparent' });
      const src = canvasDataURL(c); await ensureImage(src);
      nd.layers[0] = { ...nd.layers[0], src, x: 0, y: 0, width: c.width, height: c.height };
      openNewDoc(nd, 'New Artboard');
      notify(`Created artboard ${c.width} × ${c.height} px from the selected region.`, 'success');
    });
  }, [notify, openNewDoc, runBusy]);

  const onCanvasContext = (clientX: number, clientY: number, docPoint: { x: number; y: number }) => {
    const d = docRef.current; if (!d) return;
    const l = findLayer(d, d.selectedLayerId); const sel = selectionRef.current;
    const hist = activeIdRef.current ? historiesRef.current[activeIdRef.current] : null;
    const canUndo = !!hist && hist.index > 0, canRedo = !!hist && hist.index < hist.entries.length - 1;
    const items: CtxMenuItem[] = [
      { label: 'Undo', disabled: !canUndo, onClick: undo }, { label: 'Redo', disabled: !canRedo, onClick: redo }, 'sep',
      { label: 'Cut', disabled: !sel, onClick: () => { void cutClipboard(); } }, { label: 'Copy', onClick: () => { void copyClipboard(); } }, { label: 'Paste', onClick: () => { void pasteClipboard(); } }, 'sep',
      { label: 'Select All', onClick: selectAll }, { label: 'Deselect', disabled: !sel, onClick: deselect }, { label: 'Inverse Selection', disabled: !sel, onClick: inverseSelection }, 'sep',
      { label: 'Fill…', disabled: !l || l.type === 'group', onClick: () => setFillOpen(true) }, { label: 'Stroke…', disabled: !sel && !activePathForActions(), onClick: () => setStrokeOpen(true) },
      { label: 'Free Transform', disabled: !l || l.type === 'group', onClick: freeTransform }, 'sep',
      { label: 'New Layer', onClick: layerAddRaster }, { label: 'Duplicate Layer', disabled: !l, onClick: () => { if (l) layerDuplicate(l.id); } }, { label: 'Delete Layer', disabled: !l, onClick: () => { if (l) layerDelete(l.id); } },
      { label: 'Rename Layer…', disabled: !l, onClick: renameLayerPrompt }, { label: 'Layer Style…', disabled: !l || l.type === 'group', onClick: openLayerStyleForActive }, 'sep',
      { label: `Canvas position: ${Math.round(docPoint.x)}, ${Math.round(docPoint.y)} px`, disabled: true },
      { label: 'Fit on Screen', onClick: fitScreen }, { label: 'Actual Pixels (100%)', onClick: actualPixels },
    ];
    setCtxMenu({ x: clamp(clientX, 4, Math.max(4, window.innerWidth - 236)), y: clamp(clientY, 4, Math.max(4, window.innerHeight - 470)), items });
  };

  // ---------- Keyboard shortcuts ----------
  const keyHandlerRef = useRef<(e: KeyboardEvent) => void>(() => {});
  keyHandlerRef.current = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
    const k = e.key.toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    const anyDialog = newOpen || imageSizeOpen || canvasSizeOpen || printSizeOpen || exportOpen || prefsOpen || shortcutsOpen || sysOpen || !!helpDlg || sendOpen || assetPickerOpen || !!effectDlg || !!layerStyleFor || galleryOpen || fillOpen || strokeOpen || colorRangeOpen;
    if (anyDialog) return;
    if (ctrl && e.altKey && k === 'o') { e.preventDefault(); if (!docRef.current) { notify('Open a document first to use Open as Layers.', 'info'); return; } openAsLayersRef.current = true; fileInputRef.current?.click(); return; }
    if (ctrl && e.shiftKey && k === 'e' && !e.altKey) { e.preventDefault(); void mergeVisible('Merge Visible'); return; }
    if (ctrl && e.altKey && e.shiftKey && k === 'e') { e.preventDefault(); void mergeVisible('Flatten Image'); return; }
    if (ctrl && k === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if (ctrl && k === 'y') { e.preventDefault(); redo(); return; }
    if (ctrl && e.shiftKey && k === 'z') { e.preventDefault(); redo(); return; }
    if (ctrl && e.altKey && k === 'f') { e.preventDefault(); void repeatLastEffect(); return; }
    if (ctrl && e.altKey && k === 'v') { e.preventDefault(); void pasteClipboard(); return; }
    if (ctrl && k === ',') { e.preventDefault(); if (docRef.current) void applyFill({ contents: 'fg', opacity: 100, preserveAlpha: false }); return; }
    if (ctrl && k === '.') { e.preventDefault(); if (docRef.current) void applyFill({ contents: 'bg', opacity: 100, preserveAlpha: false }); return; }
    if (ctrl && !e.altKey && k === 'n' && !e.shiftKey) { e.preventDefault(); setNewOpen(true); return; }
    if (ctrl && k === 'o' && !e.altKey) { e.preventDefault(); openAsLayersRef.current = false; fileInputRef.current?.click(); return; }
    if (ctrl && k === 's') { e.preventDefault(); if (e.shiftKey) saveAs(); else if (e.altKey) setExportOpen(true); else void saveModus(); return; }
    if (ctrl && k === 'w') { e.preventDefault(); if (activeIdRef.current) closeDocById(activeIdRef.current); return; }
    if (ctrl && e.altKey && k === 'e') { e.preventDefault(); setExportOpen(true); return; }
    if (ctrl && k === 'tab') { e.preventDefault(); const list = docsRef.current; if (list.length > 1) { const i = list.findIndex((x) => x.id === activeIdRef.current); const n = list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length]; setActiveBoth(n.id); } return; }
    if (ctrl && k === 'x') { e.preventDefault(); void cutClipboard(); return; }
    if (ctrl && k === 'c') { e.preventDefault(); if (e.shiftKey) void copyVisible(); else void copyClipboard(); return; }
    if (ctrl && k === 'v') { e.preventDefault(); void pasteClipboard(); return; }
    if (ctrl && k === 'a') { e.preventDefault(); if (e.shiftKey) deselect(); else selectAll(); return; }
    if (ctrl && k === 'd') { e.preventDefault(); if (e.shiftKey) reselect(); else deselect(); return; }
    if (ctrl && e.shiftKey && k === 'i') { e.preventDefault(); inverseSelection(); return; }
    if (ctrl && !e.shiftKey && k === 'i') { e.preventDefault(); void applySimpleAdjustment('invert'); return; }
    if (ctrl && k === 't') { e.preventDefault(); freeTransform(); return; }
    if (ctrl && e.shiftKey && k === 'n') { e.preventDefault(); layerAddRaster(); return; }
    if (ctrl && k === 'j') { e.preventDefault(); const cur = docRef.current; if (cur?.selectedLayerId) layerDuplicate(cur.selectedLayerId); return; }
    if (ctrl && e.shiftKey && k === 'g') { e.preventDefault(); ungroupActive(); return; }
    if (ctrl && k === 'g') { e.preventDefault(); groupActiveLayer(); return; }
    if (ctrl && k === 'e') { e.preventDefault(); const cur = docRef.current; if (cur?.selectedLayerId) void layerMergeDown(cur.selectedLayerId); return; }
    if (ctrl && k === 'l') { e.preventDefault(); openEffect('adjustment', 'levels'); return; }
    if (ctrl && k === 'm') { e.preventDefault(); openEffect('adjustment', 'curves'); return; }
    if (ctrl && k === 'u') { e.preventDefault(); openEffect('adjustment', 'hue_saturation'); return; }
    if (ctrl && k === 'b') { e.preventDefault(); openEffect('adjustment', 'color_balance'); return; }
    if (ctrl && k === '0') { e.preventDefault(); fitScreen(); return; }
    if (ctrl && k === '1') { e.preventDefault(); actualPixels(); return; }
    if (ctrl && (k === '=' || k === '+')) { e.preventDefault(); zoomIn(); return; }
    if (ctrl && k === '-') { e.preventDefault(); zoomOut(); return; }
    if (ctrl && k === 'r') { e.preventDefault(); setShowRulers((v) => !v); return; }
    if (ctrl && k === ';') { e.preventDefault(); if (e.shiftKey) setShowSnap((v) => !v); else setShowGuides((v) => !v); return; }
    if (ctrl && k === "'") { e.preventDefault(); setShowGrid((v) => !v); return; }
    if (ctrl && e.altKey && k === 'backspace') { e.preventDefault(); if (docRef.current) void applyFill({ contents: 'bg', opacity: 100, preserveAlpha: false }); return; }
    if (ctrl) return;
    if (e.altKey && k === 'backspace') { e.preventDefault(); if (docRef.current) void applyFill({ contents: 'fg', opacity: 100, preserveAlpha: false }); return; }
    if (e.altKey) return;
    if (k === 'delete' || k === 'backspace') { e.preventDefault(); void clearPixels(true); return; }
    if (k === 'escape') { if (ctxMenu) { setCtxMenu(null); return; } if (flyout) { setFlyout(null); return; } if (menuOpen) { setMenuOpen(null); return; } return; }
    if (k === 'tab') { e.preventDefault(); setPanelsHidden((v) => !v); return; }
    if (k === 'f') { e.preventDefault(); void toggleFullscreen(); return; }
    if (k === 'x') { swapColors(); return; }
    if (k === 'd') { resetColors(); return; }
    if (k === '[') { setOpt('size', Math.max(1, (Number(optsRef.current.size) || 28) - 5)); return; }
    if (k === ']') { setOpt('size', Math.min(400, (Number(optsRef.current.size) || 28) + 5)); return; }
    const singleMap: Record<string, string> = { v: 'move', m: 'marqueeRect', l: 'lasso', w: 'quickSelect', c: 'crop', i: 'eyedropper', j: 'spotHeal', b: 'brush', s: 'cloneStamp', e: 'eraser', g: 'gradient', u: 'shapeRect', t: 'typeHorizontal', p: 'pen', a: 'pathSelect', h: 'hand', r: 'rotateView', z: 'zoom' };
    const target = singleMap[k];
    if (target && !e.shiftKey) {
      const cur = toolRef.current;
      if (k === 'm' && cur === 'marqueeRect') selectTool('marqueeEllipse');
      else if (k === 'm' && cur === 'marqueeEllipse') selectTool('marqueeRect');
      else if (k === 'l') selectTool(cur === 'lasso' ? 'lassoPolygon' : cur === 'lassoPolygon' ? 'lassoMagnetic' : 'lasso');
      else if (k === 'w') selectTool(cur === 'quickSelect' ? 'magicWand' : cur === 'magicWand' ? 'objectSelect' : 'quickSelect');
      else if (k === 'g') selectTool(cur === 'gradient' ? 'paintBucket' : 'gradient');
      else selectTool(target);
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => keyHandlerRef.current(e);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---------- Toolbar / dock helper callbacks ----------
  const openFlyoutFromEvent = (e: React.MouseEvent | React.PointerEvent, key: string, ids: string[]) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const h = Math.min(ids.length, 8) * 46 + 10;
    setFlyout({ key, ids, x: clamp(r.right + 4, 4, Math.max(4, window.innerWidth - 292)), y: clamp(r.top, 4, Math.max(4, window.innerHeight - h - 8)) });
  };
  const clearPressTimer = () => { if (pressTimerRef.current !== null) { window.clearTimeout(pressTimerRef.current); pressTimerRef.current = null; } };
  const dockCommon = { onActivate: setDockActive, onCollapse: toggleDockCollapse, onDetach: detachPanel, onClosePanel: hidePanel, onMovePanel: movePanelToDock };
  const setDragOverDock = (id: string | null) => setRightDrag(id ? { dockId: id, panelId: '' } : null);
  const mainDocks = layout.docks.filter((x) => !x.floating);
  const floatDocks = layout.docks.filter((x) => x.floating);

  const activePathObj = doc ? (doc.paths || []).find((p) => p.id === activePathId) || null : null;
  const GIMP_VARIANTS: Record<string, string[]> = {
    marqueeRect: ['marqueeRect', 'marqueeEllipse'], lasso: ['lasso', 'lassoPolygon', 'lassoMagnetic'], fuzzySelect: ['fuzzySelect', 'magicWand'], selectByColor: ['selectByColor', 'magicWand'],
    brush: ['brush', 'airbrush', 'ink', 'myPaintBrush'], eraser: ['eraser', 'bgEraser'], cloneStamp: ['cloneStamp', 'patternStamp', 'perspectiveClone'], healBrush: ['healBrush', 'spotHeal', 'redEye', 'patch'],
    blurSharpen: ['blurSharpen', 'blurTool', 'sharpenTool'], smudgeTool: ['smudgeTool', 'sponge'], dodgeBurn: ['dodgeBurn', 'dodge', 'burn'], crop: ['crop', 'perspectiveCrop', 'slice'],
    pathsGimp: ['pathsGimp', 'pathSelect', 'directSelect'], colorPickerGimp: ['colorPickerGimp', 'eyedropper', 'colorSampler'], bucketGimp: ['bucketGimp', 'paintBucket'], typeHorizontal: ['typeHorizontal', 'typeVertical'],
  };

  const renderDocTabs = (gimp = false) => (
    <div className={`pro-doc-tabs ${gimp ? 'gimp-tabs' : ''}`} role="tablist" aria-label="Open documents">
      {docs.map((d) => {
        const dirty = (historiesRef.current[d.id]?.index || 0) > 0;
        return (
          <div
            key={d.id} role="tab" aria-selected={d.id === activeId}
            className={`pro-doc-tab ${d.id === activeId ? 'active' : ''}`}
            title={`${d.name} — ${d.width} × ${d.height} px · ${d.resolution} ppi · ${d.layers.length} layers`}
            onClick={() => { if (d.id !== activeIdRef.current) { setActiveBoth(d.id); syncHistoryView(d.id); } }}
            onContextMenu={(e) => {
              e.preventDefault();
              const x = clamp(e.clientX, 4, Math.max(4, window.innerWidth - 236)), y = clamp(e.clientY, 4, Math.max(4, window.innerHeight - 230));
              setCtxMenu({ x, y, items: [
                { label: 'Close Document', onClick: () => closeDocById(d.id) },
                { label: 'Close Other Documents', disabled: docs.length < 2, onClick: () => { docsRef.current.filter((o) => o.id !== d.id).forEach((o) => closeDocById(o.id)); } },
                'sep',
                { label: 'Duplicate Document', onClick: () => { const src = docsRef.current.find((o) => o.id === d.id); if (!src) return; const copy: ProDoc = JSON.parse(JSON.stringify(src)); copy.id = uid('doc'); copy.name = `${src.name} copy`; openNewDoc(copy, 'Duplicate document'); } },
                { label: 'Rename Document…', onClick: () => { const n = window.prompt('Document name', d.name); if (n && n.trim()) commitDoc({ ...d, name: n.trim() }, 'Rename document'); } },
                'sep',
                { label: 'Fit on Screen', onClick: () => fitDoc(d) },
              ] });
            }}
          >
            <span className="pro-doc-dirty" style={{ opacity: dirty ? 1 : 0 }} title={dirty ? 'Modified since the first history state' : ''} />
            <span className="pro-doc-tab-name">{d.name}</span>
            <button type="button" className="pro-doc-tab-close" title="Close document (Ctrl+W)" aria-label={`Close ${d.name}`} onClick={(e) => { e.stopPropagation(); closeDocById(d.id); }}><X size={11} /></button>
          </div>
        );
      })}
      {docs.length === 0 && <span className="pro-doc-tabs-empty">No open documents</span>}
      <span className="grow" />
      <button type="button" className="pro-newtab-btn" title="New document (Ctrl+N)" aria-label="New document" onClick={() => setNewOpen(true)}>+</button>
    </div>
  );

  const stageEl = (
    <CanvasStage
      workspace={workspace} doc={doc} view={view} setView={setView} tool={tool} opts={opts} onSetOpts={setOptsPatch} fg={fg} bg={bg} setFg={setFg} setBg={setBg}
      selection={selection} setSelection={setSelection} activePathId={activePathId} onCommitDoc={commitDoc} onPreviewDoc={previewDoc} onPushHistory={pushHistory}
      onNotify={notify} onCursor={setCursor} onTextChange={onTextChange} onTextDone={onTextDone} onFlip={() => { void applyFlipAction(); }} onApplyCrop={() => { void applyCrop(); }} onArtboard={onArtboard}
      historyDocs={docs} showRulers={showRulers} showGuides={showGuides} showGrid={showGrid} showSnap={showSnap} showLayerBounds={showLayerBounds} channelView={channelView}
      cropRect={cropRect} setCropRect={updateCropRect} slices={slices} setSlices={setSlices} textEdit={textEdit} setTextEdit={setTextEdit} samples={samples} setSamples={setSamples}
      onViewportResize={onViewportResize} onCanvasContext={onCanvasContext} quickMaskUrl={quickMaskUrl}
    />
  );

  return (
    <div
      className={`pro-root ${workspace === 'gimp' ? 'gimp-root' : 'ps-root'} ${panelsHidden ? 'pro-focus' : ''} ${isFullscreen ? 'pro-fullscreen' : ''}`}
      ref={rootRef} onDragEnd={() => setRightDrag(null)}
    >
      <input ref={fileInputRef} type="file" className="pro-hidden-file" accept={IMPORT_ACCEPT} multiple onChange={(e) => { void handleFiles(e.target.files); }} aria-label="Open image file" />

      <header className="pro-header">
        <button type="button" className="pro-brand pro-brand-link" onClick={(e) => { e.currentTarget.blur(); navigate('/'); }} title="Back to MODUS main hub" aria-label="Back to MODUS main hub"><span className="pro-brand-logo">MODUS</span><span className="pro-brand-sub">PROFESSIONAL IMAGE STUDIO</span></button>
        <div className="pro-ws-switch" role="group" aria-label="Workspace layout">
          <button type="button" data-workspace="photoshop" className={workspace === 'photoshop' ? 'active' : ''} onClick={() => setWorkspace('photoshop')} title="Switch to the Photoshop-style desktop workspace (shared engine)">Photoshop Workspace</button>
          <button type="button" data-workspace="gimp" className={workspace === 'gimp' ? 'active' : ''} onClick={() => setWorkspace('gimp')} title="Switch to the GIMP-style desktop workspace (shared engine)">GIMP Workspace</button>
        </div>
        <div className="pro-title" title={doc ? `${doc.name} · ${doc.width} × ${doc.height} px · ${doc.resolution} ppi · RGB 8-bit` : 'No document open'}>
          {doc ? <><b>{doc.name}</b><span>{doc.width} × {doc.height} px · {doc.resolution} ppi · RGB 8-bit</span></> : <span>No document open</span>}
        </div>
        <div className="pro-head-actions">
          <button type="button" className="pro-head-btn" onClick={() => { openAsLayersRef.current = false; fileInputRef.current?.click(); }} title="Open a file from disk (PSD, XCF, PNG, JPG, WEBP, GIF, TIFF, BMP, SVG, PDF, .modus)"><FolderOpen size={14} /><span>Open</span></button>
          <button type="button" className="pro-head-btn" onClick={() => setAssetPickerOpen(true)} title="Import an asset from the MODUS Asset Library"><Images size={14} /><span>Library</span></button>
          <button type="button" className="pro-head-btn" disabled={!doc} onClick={() => { void saveModus(); }} title="Save native .modus project (Ctrl+S)"><Save size={14} /><span>Save</span></button>
          <button type="button" className="pro-head-btn" disabled={!doc} onClick={() => setExportOpen(true)} title="Export as PNG/JPG/WEBP/GIF/TIFF/BMP/SVG/PDF/PSD or save a copy to MODUS"><Download size={14} /><span>Export</span></button>
          <button type="button" className="pro-head-btn" disabled={!doc} onClick={() => setSendOpen(true)} title="Send the flattened composite to another MODUS studio"><Send size={14} /><span>Send To</span></button>
          {!inAppWindow && (
            <button type="button" className="pro-head-btn pro-popout-btn" onClick={() => openToolWindow('/image-pro')} title="Open Image Studio Pro in its own independent window" aria-label="Pop out Image Studio Pro in a new window"><ExternalLink size={14} /><span className="pro-popout-label">Pop out</span></button>
          )}
          <button type="button" className="pro-head-btn icon" onClick={() => setHelpDlg('help')} title="Help" aria-label="Help"><HelpCircle size={15} /></button>
          <button type="button" className="pro-head-btn icon" onClick={() => { void toggleFullscreen(); }} title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen editing (F)'} aria-label="Toggle fullscreen">{isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}</button>
          <button type="button" className="pro-head-btn pro-hub-btn" onClick={(e) => { e.currentTarget.blur(); navigate('/'); }} title="Back to MODUS main hub" aria-label="Back to MODUS main hub"><ArrowLeft size={14} /><span>MODUS Hub</span></button>
        </div>
      </header>

      {(busyLabel || importBusy) && <div className="pro-busy" role="status"><Loader2 size={14} className="spin" /> {busyLabel || importBusy}</div>}

      <ProMenuBar menus={menus} open={menuOpen} onOpenChange={setMenuOpen} workspace={workspace} />

      {workspace === 'photoshop' ? (
        <>
          <div className="ps-optionsbar" role="toolbar" aria-label="Tool options bar">
            <div className="ps-options-tool" title={TOOL_BY_ID[tool]?.hint}>
              {(() => { const Icon = TOOL_BY_ID[tool]?.icon; return Icon ? <Icon size={15} /> : null; })()}
              <b>{TOOL_BY_ID[tool]?.label || tool}</b>
            </div>
            <div className="ps-options-fields"><ToolOptions toolId={tool} workspace="photoshop" opts={opts} setOpt={setOpt} actions={toolActions} /></div>
          </div>
          <div className={`ps-main ${panelsHidden ? 'focus' : ''}`}>
            {showTools && !panelsHidden && (
              <aside className="ps-toolbar" aria-label="Photoshop toolbar">
                <div className="ps-toolbar-tools">
                  {PS_TOOL_GROUPS.map((g, gi) => {
                    const inGroup = g.tools.includes(tool);
                    const chosen = inGroup ? tool : (psToolChoice[String(gi)] && g.tools.includes(psToolChoice[String(gi)]) ? psToolChoice[String(gi)] : g.tools[0]);
                    const t = TOOL_BY_ID[chosen]; const Icon = t?.icon;
                    return (
                      <button
                        key={gi} type="button" data-tool-group={gi}
                        className={`ps-tool-btn ${inGroup ? 'active' : ''} ${g.tools.length > 1 ? 'has-flyout' : ''}`}
                        title={`${t?.label || chosen}${t?.shortcut ? ` (${t.shortcut})` : ''} — ${t?.hint || ''}${g.tools.length > 1 ? ' · Right-click or hold for more tools' : ''}`}
                        aria-label={t?.label || chosen}
                        onClick={() => { selectTool(chosen); if (g.tools.length > 1) setPsToolChoice((prev) => { const n = { ...prev, [String(gi)]: chosen }; saveRaw(LS.toolChoices, n); return n; }); }}
                        onContextMenu={(e) => { if (g.tools.length < 2) return; e.preventDefault(); openFlyoutFromEvent(e, `ps-${gi}`, g.tools); }}
                        onPointerDown={(e) => { if (e.button !== 0 || g.tools.length < 2) return; const ids = g.tools; clearPressTimer(); pressTimerRef.current = window.setTimeout(() => { pressTimerRef.current = null; openFlyoutFromEvent(e, `ps-${gi}`, ids); }, 450); }}
                        onPointerUp={clearPressTimer} onPointerLeave={clearPressTimer} onPointerCancel={clearPressTimer}
                      >
                        {Icon && <Icon size={17} />}{g.tools.length > 1 && <span className="ps-flyout-tri" />}
                      </button>
                    );
                  })}
                </div>
                <div className="ps-toolbar-colors">
                  <div className="ps-color-pair">
                    <label className="ps-color-chip ps-fg" style={{ background: fg }} title={`Foreground color ${fg} — click to change`}><input type="color" value={fg} onChange={(e) => setFg(e.target.value)} aria-label="Foreground color" /></label>
                    <label className="ps-color-chip ps-bg" style={{ background: bg }} title={`Background color ${bg} — click to change`}><input type="color" value={bg} onChange={(e) => setBg(e.target.value)} aria-label="Background color" /></label>
                  </div>
                  <div className="ps-color-btns">
                    <button type="button" className="ps-mini-btn" onClick={resetColors} title="Default Foreground and Background Colors (D)">◧</button>
                    <button type="button" className="ps-mini-btn" onClick={swapColors} title="Swap Foreground and Background Colors (X)">⇄</button>
                    <button type="button" className={`ps-mini-btn ${quickMask ? 'active' : ''}`} onClick={toggleQuickMask} title="Quick Mask view (ruby overlay on unselected pixels)">◉</button>
                    <button type="button" className="ps-mini-btn" onClick={() => { void toggleFullscreen(); }} title="Screen Mode / fullscreen">▣</button>
                  </div>
                </div>
              </aside>
            )}
            <section className="ps-center">
              {renderDocTabs(false)}
              {stageEl}
            </section>
            {!panelsHidden && (
              <aside className="ps-right" style={{ width: layout.rightWidth }} aria-label="Photoshop panel docks">
                <div className="pro-split-v" onPointerDown={startRightResize} title="Drag to resize the right panel column" />
                <div className="pro-dock-column">
                  {mainDocks.map((dk, i) => (
                    <Fragment key={dk.id}>
                      {i > 0 && (
                        <div className="pro-split-h" title="Drag to resize panel groups" onPointerDown={(e) => {
                          const prev = mainDocks[i - 1];
                          if (prev.height != null) startDockResize(e, prev.id, 1); else startDockResize(e, dk.id, -1);
                        }} />
                      )}
                      <DockView
                        dock={dk} workspace="photoshop" ctx={panelCtx} ui={panelUI} hidden={layout.hidden}
                        {...dockCommon} dragOver={rightDrag?.dockId === dk.id} setDragOverDock={setDragOverDock}
                        style={dk.collapsed || dk.height != null ? { flex: '0 0 auto', height: dk.collapsed ? undefined : dk.height } : { flex: '1 1 0' }}
                      />
                    </Fragment>
                  ))}
                  {mainDocks.length === 0 && <div className="pro-dock-empty">All panels are hidden. Open Window → Workspace → Reset Photoshop Layout to restore them.</div>}
                </div>
              </aside>
            )}
          </div>
        </>
      ) : (
        <>
          <div className={`gimp-main ${panelsHidden ? 'focus' : ''}`}>
            {!panelsHidden && (
              <aside className="gimp-left" style={{ width: layout.leftWidth }} aria-label="GIMP toolbox and Tool Options">
                <div className="gimp-toolbox" aria-label="GIMP toolbox">
                  {GIMP_TOOL_SECTIONS.map((section) => (
                    <div className="gimp-tool-section" key={section.label}>
                      <div className="gimp-section-label">{section.label}</div>
                      <div className="gimp-tool-grid" style={{ gridTemplateColumns: `repeat(${section.cols}, 1fr)` }}>
                        {section.tools.map((id) => {
                          const t = TOOL_BY_ID[id]; if (!t) return null;
                          const Icon = t.icon; const variants = GIMP_VARIANTS[id] || [id]; const multi = variants.length > 1;
                          return (
                            <button
                              key={id} type="button" data-gimp-tool={id}
                              className={`gimp-tool-btn ${tool === id ? 'active' : ''} ${multi ? 'has-flyout' : ''}`}
                              title={`${t.label}${t.shortcut ? ` (${t.shortcut})` : ''} — ${t.hint}${multi ? ' · Right-click or hold for related tools' : ''}`}
                              aria-label={t.label}
                              onClick={() => selectTool(id)}
                              onContextMenu={(e) => { if (!multi) return; e.preventDefault(); openFlyoutFromEvent(e, `gimp-${id}`, variants); }}
                              onPointerDown={(e) => { if (e.button !== 0 || !multi) return; clearPressTimer(); pressTimerRef.current = window.setTimeout(() => { pressTimerRef.current = null; openFlyoutFromEvent(e, `gimp-${id}`, variants); }, 450); }}
                              onPointerUp={clearPressTimer} onPointerLeave={clearPressTimer} onPointerCancel={clearPressTimer}
                            >
                              <Icon size={17} />{multi && <span className="gimp-flyout-tri" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="gimp-colors" aria-label="Foreground and background colors">
                  <div className="gimp-color-pair">
                    <label className="gimp-color-chip fg" style={{ background: fg }} title={`Foreground color ${fg} — click to change`}><input type="color" value={fg} onChange={(e) => setFg(e.target.value)} aria-label="Foreground color" /></label>
                    <label className="gimp-color-chip bg" style={{ background: bg }} title={`Background color ${bg} — click to change`}><input type="color" value={bg} onChange={(e) => setBg(e.target.value)} aria-label="Background color" /></label>
                  </div>
                  <div className="gimp-color-btns">
                    <button type="button" className="pro-mini" onClick={resetColors} title="Reset colors to black and white (D)">◧</button>
                    <button type="button" className="pro-mini" onClick={swapColors} title="Swap colors (X)">⇄</button>
                    <button type="button" className={`pro-mini ${quickMask ? 'active' : ''}`} onClick={toggleQuickMask} title="Quick Mask view (ruby overlay on unselected pixels)">◉</button>
                  </div>
                </div>
                <div className="gimp-tooloptions">
                  <div className="gimp-tooloptions-head">
                    <b>Tool Options</b>
                    <button type="button" className="pro-mini" title={layout.toolOptionsCollapsed ? 'Expand Tool Options' : 'Collapse Tool Options'} aria-label="Collapse or expand Tool Options" onClick={() => updateLayout('gimp', (wl) => ({ ...wl, toolOptionsCollapsed: !wl.toolOptionsCollapsed }))}>
                      <ChevronDown size={12} style={{ transform: layout.toolOptionsCollapsed ? 'rotate(-90deg)' : 'none' }} />
                    </button>
                  </div>
                  {!layout.toolOptionsCollapsed && (
                    <div className="gimp-tooloptions-body">
                      <div className="gimp-tooloptions-name">{TOOL_BY_ID[tool]?.label || tool}</div>
                      <ToolOptions toolId={tool} workspace="gimp" opts={opts} setOpt={setOpt} actions={toolActions} />
                    </div>
                  )}
                </div>
              </aside>
            )}
            <section className="gimp-center">
              {renderDocTabs(true)}
              {stageEl}
            </section>
            {!panelsHidden && (
              <aside className="gimp-right" style={{ width: layout.rightWidth }} aria-label="GIMP dockable panels">
                <div className="pro-split-v" onPointerDown={startRightResize} title="Drag to resize the right dock column" />
                <div className="pro-dock-column">
                  {mainDocks.map((dk, i) => (
                    <Fragment key={dk.id}>
                      {i > 0 && (
                        <div className="pro-split-h" title="Drag to resize panel groups" onPointerDown={(e) => {
                          const prev = mainDocks[i - 1];
                          if (prev.height != null) startDockResize(e, prev.id, 1); else startDockResize(e, dk.id, -1);
                        }} />
                      )}
                      <DockView
                        dock={dk} workspace="gimp" ctx={panelCtx} ui={panelUI} hidden={layout.hidden}
                        {...dockCommon} dragOver={rightDrag?.dockId === dk.id} setDragOverDock={setDragOverDock}
                        style={dk.collapsed || dk.height != null ? { flex: '0 0 auto', height: dk.collapsed ? undefined : dk.height } : { flex: '1 1 0' }}
                      />
                    </Fragment>
                  ))}
                  {mainDocks.length === 0 && <div className="pro-dock-empty">All docks are hidden. Open Windows → Reset Window Positions to restore the GIMP layout.</div>}
                </div>
              </aside>
            )}
          </div>
        </>
      )}

      {workspace === 'photoshop' ? (
        <footer className="pro-status ps-status" role="status">
          <span className="pro-status-zoom"><b>{Math.round(view.zoom * 100)}%</b></span>
          <span>{doc ? `${doc.width} × ${doc.height} px` : 'No document'}</span>
          <span>{doc ? `${doc.resolution} ppi` : ''}</span>
          <span>{doc ? 'RGB/8' : ''}</span>
          <span>{doc ? `${doc.layers.length} layer${doc.layers.length === 1 ? '' : 's'}` : ''}</span>
          <span>{selection ? 'Selection active' : 'No selection'}</span>
          {activePathObj && <span>Path: {activePathObj.name}</span>}
          <span className="grow" />
          {cursor?.inside && <span>{Math.round(cursor.x)}, {Math.round(cursor.y)} px</span>}
          {cursor?.inside && cursor.color && <span>{cursor.color.toUpperCase()}</span>}
          {historyView.entries[historyView.index]?.label && <span>History: {historyView.entries[historyView.index].label}</span>}
          {quickMask && <span className="pro-status-mask">Quick Mask</span>}
        </footer>
      ) : (
        <footer className="pro-status gimp-status" role="status">
          <span className="gimp-status-tool"><b>{TOOL_BY_ID[tool]?.label || tool}</b></span>
          <span>{cursor?.inside ? `${Math.round(cursor.x)}, ${Math.round(cursor.y)} px` : '— px'}</span>
          <span>Zoom {Math.round(view.zoom * 100)}%</span>
          <span>{doc ? `${doc.width} × ${doc.height}` : 'No image'}</span>
          <span>Unit: px</span>
          {selection && <span>Selection active</span>}
          <span className="grow" />
          {doc && <span>Mem {((doc.width * doc.height * 4 * Math.max(1, doc.layers.length)) / (1024 * 1024)).toFixed(1)} MB</span>}
          <span>{historyView.entries[historyView.index]?.label ? `Last: ${historyView.entries[historyView.index].label}` : 'Ready'}</span>
          {quickMask && <span className="pro-status-mask">Quick Mask</span>}
        </footer>
      )}

      {/* Floating panels (detached from either workspace dock) */}
      {floatDocks.map((fd) => (
        <FloatingDock
          key={fd.id} dock={fd} workspace={workspace} ctx={panelCtx} ui={panelUI} hidden={layout.hidden}
          {...dockCommon} dragOver={rightDrag?.dockId === fd.id} setDragOverDock={setDragOverDock}
          onDockBack={dockBack} onFloatDrag={startFloatDrag} onFloatResize={startFloatResize}
        />
      ))}

      {/* Tool flyout */}
      {flyout && (
        <>
          <div className="pro-ctx-backdrop" onMouseDown={() => setFlyout(null)} onContextMenu={(e) => { e.preventDefault(); setFlyout(null); }} />
          <div className="pro-tool-flyout" style={{ position: 'fixed', left: flyout.x, top: flyout.y, zIndex: 250 }} role="menu" aria-label="Tool flyout">
            {flyout.ids.map((id) => {
              const t = TOOL_BY_ID[id]; if (!t) return null;
              const Icon = t.icon;
              return (
                <button key={id} type="button" role="menuitem" className={`pro-flyout-item ${tool === id ? 'active' : ''}`} title={t.hint} onClick={() => { selectTool(id); setFlyout(null); }}>
                  <Icon size={15} />
                  <span className="grow"><b>{t.label}</b><em>{t.hint}</em></span>
                  {t.shortcut && <kbd>{t.shortcut}</kbd>}
                </button>
              );
            })}
          </div>
        </>
      )}

      {/* Canvas and tab context menu */}
      {ctxMenu && (
        <>
          <div className="pro-ctx-backdrop" onMouseDown={() => setCtxMenu(null)} onContextMenu={(e) => { e.preventDefault(); setCtxMenu(null); }} />
          <div className="pro-ctx-menu" style={{ position: 'fixed', left: ctxMenu.x, top: ctxMenu.y, zIndex: 240 }} role="menu">
            {ctxMenu.items.map((it, i) => it === 'sep'
              ? <div key={`s-${i}`} className="pro-ctx-sep" />
              : (
                <button key={`${it.label}-${i}`} type="button" className="pro-ctx-item" disabled={it.disabled} title={it.disabled ? it.hint : undefined} onClick={() => { setCtxMenu(null); it.onClick?.(); }}>
                  <span>{it.label}</span>{it.disabled && it.hint ? <em>{it.hint}</em> : null}
                </button>
              ))}
          </div>
        </>
      )}

      <AssetPicker
        open={assetPickerOpen} onClose={() => setAssetPickerOpen(false)} onPick={(assets) => { setAssetPickerOpen(false); void openFromAsset(assets); }}
        kinds={['image', 'gif']} multiple title="Open from MODUS Asset Library" allowUpload
      />

      <ToastStack toasts={toasts} />

      <NewDocDialog open={newOpen} onClose={() => setNewOpen(false)} onCreate={(o: NewDocOptions) => {
        setNewOpen(false);
        const d = createDocument(o.width, o.height, o.name, { background: o.background, fg: fgRef.current, resolution: o.resolution, mode: 'RGB' });
        openNewDoc(d, 'New Document');
        notify(`Created “${d.name}” (${d.width} × ${d.height} px at ${d.resolution} ppi, RGB 8-bit).`, 'success');
      }} />
      <ImageSizeDialog open={imageSizeOpen} doc={doc} onClose={() => setImageSizeOpen(false)} onApply={(o) => { void applyImageSize(o); }} />
      <CanvasSizeDialog open={canvasSizeOpen} doc={doc} onClose={() => setCanvasSizeOpen(false)} onApply={(o) => { void applyCanvasSize(o); }} />
      <PrintSizeDialog open={printSizeOpen} doc={doc} onClose={() => setPrintSizeOpen(false)} onApply={(o) => {
        setPrintSizeOpen(false); const d = docRef.current; if (!d) return;
        commitDoc({ ...d, resolution: o.resolution }, 'Print Size');
        notify(`Print resolution set to ${o.resolution} ppi (${(d.width / o.resolution).toFixed(2)} × ${(d.height / o.resolution).toFixed(2)} in).`, 'success');
      }} />
      <ExportDialog open={exportOpen} doc={doc} onClose={() => setExportOpen(false)} onNotify={notify}
        onModusSaved={() => { const d = docRef.current; if (!d) return; const size = JSON.stringify({ format: 'modus-image-pro', version: 1, doc: d }).length; addRecent(d, size); }} />
      <PreferencesDialog open={prefsOpen} onClose={() => setPrefsOpen(false)} prefs={prefs} onChange={updatePrefs} />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <SystemInfoDialog open={sysOpen} onClose={() => setSysOpen(false)} workspace={workspace} docCount={docs.length} doc={doc} />
      <HelpDialog open={!!helpDlg} kind={helpDlg || 'help'} workspace={workspace} onClose={() => setHelpDlg(null)} />
      <IntegrationDialog open={sendOpen} doc={doc} onClose={() => setSendOpen(false)} onNotify={notify} />
      <ColorRangeDialog open={colorRangeOpen} onClose={() => setColorRangeOpen(false)} initialColor={fg} onApply={(o) => { void applyColorRange(o); }} />
      <FillDialog open={fillOpen} onClose={() => setFillOpen(false)} onApply={(o) => { void applyFill(o); }} />
      <StrokeDialog open={strokeOpen} onClose={() => setStrokeOpen(false)} hasSelection={!!selection} hasPath={!!activePathObj} onApply={(o) => { void applyStrokeDialog(o); }} />
      <FilterGalleryDialog open={galleryOpen} onClose={() => setGalleryOpen(false)} onPick={(effectId) => { setGalleryOpen(false); openEffect('filter', effectId); }} />
      <LayerStyleDialog
        open={!!layerStyleFor} layer={styleLayer} onClose={() => setLayerStyleFor(null)}
        onEdit={(effectId) => { if (!layerStyleFor || !styleLayer) return; const key = STYLE_KEY[effectId]; const entry = key ? (styleLayer.effects as any)?.[key] : null; setEffectDlg({ kind: 'filter', effectId, target: 'layerStyle', layerId: layerStyleFor, initial: styleEntryToParams(effectId, entry) }); }}
        onToggle={toggleLayerStyle} onRemove={removeLayerStyle}
      />
      <EffectDialog
        open={!!effectDlg} kind={effectDlg?.kind || 'filter'} effectId={effectDlg?.effectId || 'gaussian_blur'} doc={doc}
        layerId={effectDlg?.layerId || ''} selection={selection} initialParams={effectDlg?.initial}
        onApply={applyDialogEffect} onClose={() => setEffectDlg(null)} onNotify={notify}
      />
    </div>
  );
}
