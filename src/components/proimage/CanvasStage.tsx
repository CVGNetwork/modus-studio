import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent, type MouseEvent as RMouseEvent } from 'react';
import {
  baseToolId, GRADIENTS, SHAPE_TOOL_MAP, ZOOM_MAX, ZOOM_MIN, makePatternCanvas, type WorkspaceId,
} from '../../lib/proImage/catalog';
import {
  addLayer, combineSelection, createShapeLayer, createTextLayer, docToLayerPoint, ensureImage, featherSelection, findLayer,
  layerHandlePoints, layerToDocPoint, magicWandSelection, rasterSourceCanvas, rasterizeLayerInDoc, renderComposite,
  selectionFromEllipse, selectionFromPolygon, selectionFromRect, updateLayer, uid, warpLayerPixels, shearLayerPixels,
  type ProDoc, type ProLayer, type ViewState,
} from '../../lib/proImage/engine';
import {
  bgEraseAt, cloneStampAt, colorReplaceAt, compositeDataOf, hexToRgb, historyStampAt, patchArea, patternStampAt, redEyeAt,
  retouchStamp, rgbToHex, samplePixel, spotHealAt, stampBrush, type BrushStampOptions,
} from './paintOps';

export type CursorInfo = { x: number; y: number; color: string; inside: boolean };
export type SliceRegion = { id: string; x: number; y: number; w: number; h: number };
export type Rect = { x: number; y: number; w: number; h: number };

type Props = {
  workspace: WorkspaceId;
  doc: ProDoc | null;
  view: ViewState;
  setView: (v: ViewState | ((prev: ViewState) => ViewState)) => void;
  tool: string;
  opts: Record<string, any>;
  onSetOpts: (patch: Record<string, any>) => void;
  fg: string; bg: string;
  setFg: (c: string) => void; setBg: (c: string) => void;
  selection: HTMLCanvasElement | null;
  setSelection: (sel: HTMLCanvasElement | null) => void;
  activePathId: string | null;
  onCommitDoc: (next: ProDoc, label: string) => void;
  onPreviewDoc: (next: ProDoc) => void;
  onPushHistory: (label: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'error' | 'success') => void;
  onCursor: (info: CursorInfo) => void;
  onTextChange: (layerId: string, text: string) => void;
  onTextDone: () => void;
  onFlip: () => void;
  onApplyCrop: () => void;
  onArtboard: (rect: Rect) => void;
  historyDocs: ProDoc[];
  showRulers: boolean; showGuides: boolean; showGrid: boolean; showSnap: boolean; showLayerBounds: boolean;
  channelView: string;
  cropRect: Rect | null;
  setCropRect: (rect: Rect | null) => void;
  slices: SliceRegion[];
  setSlices: (s: SliceRegion[]) => void;
  textEdit: { layerId: string } | null;
  setTextEdit: (v: { layerId: string } | null) => void;
  samples: { x: number; y: number; color: string }[];
  setSamples: (s: { x: number; y: number; color: string }[]) => void;
  onViewportResize: (w: number, h: number) => void;
  onCanvasContext: (clientX: number, clientY: number, docPoint: { x: number; y: number }) => void;
  quickMaskUrl?: string | null;
};

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const rad = (d: number) => (d * Math.PI) / 180;

function selectionToSvgPath(sel: HTMLCanvasElement): string {
  try {
    const w = sel.width, h = sel.height;
    const d = sel.getContext('2d')!.getImageData(0, 0, w, h).data;
    const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && d[(y * w + x) * 4 + 3] > 127;
    let path = '';
    // Horizontal boundary runs (top and bottom edges), merged per row for compact paths.
    for (let y = 0; y <= h; y++) {
      let runStart = -1;
      for (let x = 0; x <= w; x++) {
        const edge = x < w && ((on(x, y) && !on(x, y - 1)) || (on(x, y - 1) && !on(x, y)));
        if (edge && runStart < 0) runStart = x;
        if (!edge && runStart >= 0) { path += `M${runStart} ${y}H${x}`; runStart = -1; }
      }
    }
    for (let x = 0; x <= w; x++) {
      let runStart = -1;
      for (let y = 0; y <= h; y++) {
        const edge = y < h && ((on(x, y) && !on(x - 1, y)) || (on(x - 1, y) && !on(x, y)));
        if (edge && runStart < 0) runStart = y;
        if (!edge && runStart >= 0) { path += `M${x} ${runStart}V${y}`; runStart = -1; }
      }
    }
    return path;
  } catch { return ''; }
}

function rotateSelectionCanvas(sel: HTMLCanvasElement, degrees: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = sel.width; c.height = sel.height;
  const ctx = c.getContext('2d')!;
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate(rad(degrees));
  ctx.drawImage(sel, -sel.width / 2, -sel.height / 2);
  return c;
}

function rotatePoints(points: { x: number; y: number }[], center: { x: number; y: number }, degrees: number) {
  const a = rad(degrees), ca = Math.cos(a), sa = Math.sin(a);
  return points.map((p) => {
    const dx = p.x - center.x, dy = p.y - center.y;
    return { x: center.x + dx * ca - dy * sa, y: center.y + dx * sa + dy * ca };
  });
}

function pointSegmentDistance(px: number, py: number, a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - a.x) * dx + (py - a.y) * dy) / len2, 0, 1);
  return Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
}

function normalizeRect(x1: number, y1: number, x2: number, y2: number) {
  return { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.abs(x2 - x1), h: Math.abs(y2 - y1) };
}

function cropRatioValue(ratio: string, doc: ProDoc): number {
  if (ratio === '1:1') return 1;
  if (ratio === '4:3') return 4 / 3;
  if (ratio === '3:2') return 3 / 2;
  if (ratio === '16:9') return 16 / 9;
  if (ratio === '4:5') return 4 / 5;
  if (ratio === '9:16') return 9 / 16;
  if (ratio === 'Original') return doc.width / Math.max(1, doc.height);
  return 0;
}

function resizeCropByHandle(start: Rect, handle: string, dx: number, dy: number, ratio: number, doc: ProDoc): Rect {
  let x1 = start.x, y1 = start.y, x2 = start.x + start.w, y2 = start.y + start.h;
  const h = handle.toLowerCase();
  if (h.includes('w')) x1 = start.x + dx;
  if (h.includes('e')) x2 = start.x + start.w + dx;
  if (h.includes('n')) y1 = start.y + dy;
  if (h.includes('s')) y2 = start.y + start.h + dy;
  x1 = clamp(x1, 0, doc.width); x2 = clamp(x2, 0, doc.width); y1 = clamp(y1, 0, doc.height); y2 = clamp(y2, 0, doc.height);
  let w = Math.max(8, Math.abs(x2 - x1)), hh = Math.max(8, Math.abs(y2 - y1));
  const anchorRight = h.includes('w'), anchorBottom = h.includes('n');
  if (ratio > 0) {
    if (h === 'n' || h === 's') w = hh * ratio;
    else if (h === 'e' || h === 'w') hh = w / ratio;
    else if (w / hh > ratio) hh = w / ratio; else w = hh * ratio;
    w = Math.min(w, doc.width); hh = Math.min(hh, doc.height);
    if (w / hh > ratio * 1.02) hh = w / ratio;
    if (hh > doc.height) { hh = doc.height; w = hh * ratio; }
    if (w > doc.width) { w = doc.width; hh = w / ratio; }
  }
  // Keep the dragged edge anchored where the pointer is while the opposite edge stays fixed.
  const right = h.includes('w') ? x2 : h.includes('e') ? x1 + w : anchorRight ? x2 : x1 + w;
  const bottom = h.includes('n') ? y2 : h.includes('s') ? y1 + hh : anchorBottom ? y2 : y1 + hh;
  let nx = h.includes('w') ? right - w : h.includes('e') ? x1 : x1;
  let ny = h.includes('n') ? bottom - hh : h.includes('s') ? y1 : y1;
  if (!h.includes('w') && !h.includes('e')) nx = start.x + start.w / 2 - w / 2;
  if (!h.includes('n') && !h.includes('s')) ny = start.y + start.h / 2 - hh / 2;
  nx = clamp(nx, 0, Math.max(0, doc.width - w)); ny = clamp(ny, 0, Math.max(0, doc.height - hh));
  return { x: nx, y: ny, w, h: hh };
}

export default function CanvasStage(props: Props) {
  const {
    workspace, doc, view, setView, tool, opts, onSetOpts, fg, bg, setFg, setBg, selection, setSelection, activePathId,
    onCommitDoc, onPreviewDoc, onPushHistory, onNotify, onCursor, onTextChange, onTextDone, onFlip, onApplyCrop, onArtboard,
    historyDocs, showRulers, showGuides, showGrid, showSnap, showLayerBounds, channelView, cropRect, setCropRect,
    slices, setSlices, textEdit, setTextEdit, samples, setSamples, onViewportResize, onCanvasContext,
  } = props;
  const base = baseToolId(tool);
  const gimp = workspace === 'gimp';

  const stageRef = useRef<HTMLDivElement>(null);
  const centerRef = useRef<HTMLDivElement>(null);
  const stageCanvasRef = useRef<HTMLCanvasElement>(null);
  const strokeOverlayRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<any>(null);

  const docRef = useRef(doc); docRef.current = doc;
  const viewRef = useRef(view); viewRef.current = view;
  const optsRef = useRef(opts); optsRef.current = opts;
  const selectionRef = useRef(selection); selectionRef.current = selection;
  const toolRef = useRef(tool); toolRef.current = tool;
  const fgRef = useRef(fg); fgRef.current = fg;
  const bgRef = useRef(bg); bgRef.current = bg;
  const historyDocsRef = useRef(historyDocs); historyDocsRef.current = historyDocs;
  const samplesRef = useRef(samples); samplesRef.current = samples;
  const slicesRef = useRef(slices); slicesRef.current = slices;
  const cropRectRef = useRef(cropRect); cropRectRef.current = cropRect;

  const [vpSize, setVpSize] = useState({ w: 800, h: 600 });
  const [cursorScreen, setCursorScreen] = useState({ x: 0, y: 0, inside: false });
  const [spaceDown, setSpaceDown] = useState(false);
  const spaceRef = useRef(false);
  const [previewRect, setPreviewRect] = useState<{ kind: string; x: number; y: number; w: number; h: number; ratio?: number } | null>(null);
  const [polyDraft, setPolyDraft] = useState<{ points: { x: number; y: number }[]; kind: 'lasso' | 'magnetic' } | null>(null);
  const [hoverDoc, setHoverDoc] = useState<{ x: number; y: number } | null>(null);
  const [cloneSource, setCloneSource] = useState<{ x: number; y: number } | null>(null);
  const cloneSourceRef = useRef<{ x: number; y: number } | null>(null); cloneSourceRef.current = cloneSource;
  const polyDraftRef = useRef<{ points: { x: number; y: number }[]; kind: 'lasso' | 'magnetic' } | null>(null);
  const [measure, setMeasure] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null);
  const [warpCursor, setWarpCursor] = useState<{ x: number; y: number; size: number } | null>(null);
  const [angleOverlay, setAngleOverlay] = useState<{ x: number; y: number; deg: number } | null>(null);
  const penPathRef = useRef<string | null>(null);
  const lastCursorSentRef = useRef(0);

  const selectionPath = useMemo(() => (selection ? selectionToSvgPath(selection) : ''), [selection]);
  const activeLayer = doc ? findLayer(doc, doc.selectedLayerId) : null;
  const activePath = doc ? doc.paths.find((p) => p.id === activePathId) || null : null;

  // ---- Composite rendering into the main stage canvas ----
  useEffect(() => {
    if (!doc) return;
    const canvas = stageCanvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    (async () => {
      if (channelView.startsWith('sel:')) {
        const id = channelView.slice(4);
        const ch = doc.alphaChannels.find((c) => c.id === id);
        canvas.width = doc.width; canvas.height = doc.height;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, doc.width, doc.height);
        if (ch) {
          const img = await ensureImage(ch.src);
          if (img && !cancelled) {
            ctx.drawImage(img, 0, 0, doc.width, doc.height);
            const data = ctx.getImageData(0, 0, doc.width, doc.height);
            const px = data.data;
            for (let i = 0; i < px.length; i += 4) {
              const v = px[i + 3] > 0 ? Math.max(px[i], px[i + 1], px[i + 2]) * (px[i + 3] / 255) : 0;
              px[i] = v; px[i + 1] = v; px[i + 2] = v; px[i + 3] = 255;
            }
            ctx.putImageData(data, 0, 0);
          }
        }
        return;
      }
      try {
        const vc = channelView && channelView !== 'RGB' ? channelView : null;
        await renderComposite(doc, canvas, { viewChannel: vc as any });
      } catch (e) {
        // Keep the previous frame if rendering was interrupted.
      }
    })();
    return () => { cancelled = true; };
  }, [doc, channelView]);

  // ---- Viewport measurement ----
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measureSize = () => {
      const r = el.getBoundingClientRect();
      const w = Math.max(100, r.width), h = Math.max(100, r.height);
      setVpSize({ w, h });
      onViewportResize(w, h);
    };
    measureSize();
    const ro = new ResizeObserver(measureSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onViewportResize]);

  // ---- Wheel zoom / scroll (non-passive so ctrl+wheel does not zoom the browser page) ----
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      const curDoc = docRef.current;
      if (!curDoc) return;
      e.preventDefault();
      const v = viewRef.current;
      if (e.ctrlKey || e.altKey || e.metaKey) {
        const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
        const nz = clamp(v.zoom * factor, ZOOM_MIN / 100, ZOOM_MAX / 100);
        const r = el.getBoundingClientRect();
        const px = e.clientX - (r.left + r.width / 2), py = e.clientY - (r.top + r.height / 2);
        if (Math.abs(v.rotation) > 0.001) {
          setView({ ...v, zoom: nz });
        } else {
          const docRelX = (px - v.panX) / v.zoom, docRelY = (py - v.panY) / v.zoom;
          setView({ ...v, zoom: nz, panX: px - docRelX * nz, panY: py - docRelY * nz });
        }
      } else {
        const dx = e.shiftKey ? -e.deltaY : -e.deltaX, dy = e.shiftKey ? 0 : -e.deltaY;
        setView({ ...v, panX: v.panX + dx, panY: v.panY + dy });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [setView]);

  // ---- Spacebar pan modifier ----
  useEffect(() => {
    const isTyping = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !isTyping(e.target)) { spaceRef.current = true; setSpaceDown(true); }
    };
    const up = (e: KeyboardEvent) => { if (e.code === 'Space') { spaceRef.current = false; setSpaceDown(false); } };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => { window.removeEventListener('keydown', down); window.removeEventListener('keyup', up); };
  }, []);

  // ---- Coordinate helpers ----
  const clientToDoc = useCallback((clientX: number, clientY: number): { x: number; y: number } => {
    const curDoc = docRef.current, v = viewRef.current;
    const el = centerRef.current;
    if (!el || !curDoc) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    const dx = clientX - (r.left + r.width / 2), dy = clientY - (r.top + r.height / 2);
    const a = rad(-v.rotation), ca = Math.cos(a), sa = Math.sin(a);
    const rx = dx * ca - dy * sa, ry = dx * sa + dy * ca;
    return { x: rx / v.zoom + curDoc.width / 2, y: ry / v.zoom + curDoc.height / 2 };
  }, []);

  const insideDoc = (p: { x: number; y: number }, d: ProDoc | null = docRef.current) => !!d && p.x >= 0 && p.y >= 0 && p.x <= d.width && p.y <= d.height;

  const clearOverlay = useCallback(() => {
    const c = strokeOverlayRef.current;
    if (c) c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
  }, []);

  // ---- Selection helpers ----
  const commitSelectionCanvas = useCallback((sel: HTMLCanvasElement | null) => {
    if (!sel) return;
    const o = optsRef.current;
    const mode = o.selectionMode || 'new';
    const baseSel = selectionRef.current;
    if ((mode === 'subtract' || mode === 'intersect') && !baseSel) return;
    let next = combineSelection(baseSel, sel, mode);
    if (Number(o.feather) > 0) next = featherSelection(next, Number(o.feather));
    setSelection(next);
  }, [setSelection]);

  // ---- Pixel layer preparation helpers ----
  const prepareLayerForPixels = useCallback(async (preferLayerId?: string): Promise<{ work: ProDoc; layer: ProLayer; layerCanvas: HTMLCanvasElement; layerCtx: CanvasRenderingContext2D } | null> => {
    const cur = docRef.current;
    if (!cur) return null;
    const id = preferLayerId || cur.selectedLayerId;
    const layer0 = findLayer(cur, id);
    if (!layer0) { onNotify('Select a layer first.', 'error'); return null; }
    if (layer0.type === 'group') { onNotify('Select a layer inside the group to edit pixels.', 'error'); return null; }
    if (layer0.locked || layer0.lockPixels) { onNotify('This layer is locked. Unlock it in the Layers panel first.', 'error'); return null; }
    let work = cur;
    let layer = layer0;
    if (layer.type !== 'raster' && layer.type !== 'paint') {
      work = await rasterizeLayerInDoc(work, layer.id);
      layer = findLayer(work, layer.id)!;
    }
    const layerCanvas = await rasterSourceCanvas(layer);
    const layerCtx = layerCanvas.getContext('2d')!;
    return { work, layer, layerCanvas, layerCtx };
  }, [onNotify]);

  const commitLayerCanvas = useCallback(async (work: ProDoc, layerId: string, layerCanvas: HTMLCanvasElement, label: string) => {
    const src = layerCanvas.toDataURL('image/png');
    await ensureImage(src);
    const next = updateLayer(work, layerId, { src });
    onCommitDoc(next, label);
  }, [onCommitDoc]);

  // Draw a document-size canvas into a layer's local pixel space, honoring x/y/rotation.
  const drawDocCanvasOnLayer = (layer: ProLayer, layerCtx: CanvasRenderingContext2D, docCanvas: HTMLCanvasElement, alpha = 1, op: GlobalCompositeOperation = 'source-over') => {
    const cx = layer.x + layer.width / 2, cy = layer.y + layer.height / 2;
    layerCtx.save();
    layerCtx.globalAlpha = alpha;
    layerCtx.globalCompositeOperation = op;
    layerCtx.translate(layer.width / 2, layer.height / 2);
    layerCtx.rotate(-rad(layer.rotation || 0));
    layerCtx.translate(-cx, -cy);
    layerCtx.drawImage(docCanvas, 0, 0);
    layerCtx.restore();
  };

  const getCompositeData = useCallback(async (d?: ProDoc | null): Promise<ImageData | null> => {
    const target = d || docRef.current;
    if (!target) return null;
    try {
      const comp = await renderComposite(target);
      return compositeDataOf(comp);
    } catch { return null; }
  }, []);

  const sampleAverage = (data: ImageData, x: number, y: number, n: number): [number, number, number, number] => {
    const half = Math.floor(n / 2);
    let r = 0, g = 0, b = 0, a = 0, count = 0;
    for (let oy = -half; oy <= half; oy++) for (let ox = -half; ox <= half; ox++) {
      const [sr, sg, sb, sa] = samplePixel(data.data, data.width, data.height, x + ox, y + oy);
      r += sr; g += sg; b += sb; a += sa; count++;
    }
    return [r / count, g / count, b / count, a / count];
  };

  const sampleSizePx = (label: string) => label === '3 by 3 Average' ? 3 : label === '5 by 5 Average' ? 5 : label === '11 by 11 Average' ? 11 : 1;

  // ---- Gradient tool ----
  const applyGradient = useCallback(async (startDoc: { x: number; y: number }, endDoc: { x: number; y: number }) => {
    const cur = docRef.current;
    if (!cur) return;
    const prep = await prepareLayerForPixels();
    if (!prep) return;
    const { work, layer, layerCanvas, layerCtx } = prep;
    const o = optsRef.current;
    const W = work.width, H = work.height;
    const gc = document.createElement('canvas'); gc.width = W; gc.height = H;
    const g = gc.getContext('2d')!;
    const fgRgb = hexToRgb(fgRef.current), bgRgb = hexToRgb(bgRef.current);
    const rgb = (c: [number, number, number], a = 1) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    const buildStops = (grad: CanvasGradient) => {
      const mode = o.gradientMode || 'fg-bg';
      if (mode === 'preset') {
        const def = GRADIENTS.find((x) => x.id === (o.gradientPreset || 'sunset')) || GRADIENTS[1];
        const stops = o.gradientReverse ? [...def.stops].reverse().map((s) => ({ offset: 1 - s.offset, color: s.color })) : def.stops;
        for (const s of stops) grad.addColorStop(clamp(s.offset, 0, 1), s.color);
      } else {
        const c1 = o.gradientReverse ? bgRgb : fgRgb, c2 = o.gradientReverse ? fgRgb : bgRgb;
        grad.addColorStop(0, rgb(c1, 1));
        grad.addColorStop(1, mode === 'fg-transparent' ? rgb(c1, 0) : rgb(c2, 1));
      }
    };
    const dx = endDoc.x - startDoc.x, dy = endDoc.y - startDoc.y;
    const dist = Math.max(1, Math.hypot(dx, dy));
    const type = o.gradientType || 'linear';
    let grad: CanvasGradient;
    if (type === 'radial') grad = g.createRadialGradient(startDoc.x, startDoc.y, 0, startDoc.x, startDoc.y, dist);
    else if (type === 'angle' && typeof (g as any).createConicGradient === 'function') grad = (g as any).createConicGradient(Math.atan2(dy, dx), startDoc.x, startDoc.y);
    else if (type === 'reflected') {
      grad = g.createLinearGradient(startDoc.x - dx, startDoc.y - dy, startDoc.x + dx, startDoc.y + dy);
      const mode = o.gradientMode || 'fg-bg';
      if (mode === 'preset') {
        const def = GRADIENTS.find((x) => x.id === (o.gradientPreset || 'sunset')) || GRADIENTS[1];
        const stops = def.stops;
        stops.forEach((s) => grad.addColorStop(clamp(0.5 + s.offset / 2, 0, 1), s.color));
        [...stops].reverse().forEach((s) => grad.addColorStop(clamp(0.5 - s.offset / 2, 0, 1), s.color));
      } else {
        grad.addColorStop(0, rgb(bgRgb, mode === 'fg-transparent' ? 0 : 1));
        grad.addColorStop(0.5, rgb(fgRgb, 1));
        grad.addColorStop(1, rgb(bgRgb, mode === 'fg-transparent' ? 0 : 1));
      }
    } else grad = g.createLinearGradient(startDoc.x, startDoc.y, endDoc.x, endDoc.y);
    if (!(type === 'reflected')) buildStops(grad);
    g.fillStyle = grad;
    g.fillRect(0, 0, W, H);
    const sel = selectionRef.current;
    if (sel) {
      g.globalCompositeOperation = 'destination-in';
      g.drawImage(sel, 0, 0, W, H);
      g.globalCompositeOperation = 'source-over';
    }
    const alpha = clamp(Number(o.gradientOpacity ?? 100) / 100, 0, 1);
    drawDocCanvasOnLayer(layer, layerCtx, gc, alpha);
    void work;
    await commitLayerCanvas(work, layer.id, layerCanvas, `${type === 'linear' ? 'Linear' : type[0].toUpperCase() + type.slice(1)} gradient`);
  }, [prepareLayerForPixels, commitLayerCanvas]);

  // ---- Paint Bucket ----
  const applyBucket = useCallback(async (pt: { x: number; y: number }) => {
    const cur = docRef.current;
    if (!cur) return;
    const prep = await prepareLayerForPixels();
    if (!prep) return;
    const { work, layer, layerCanvas, layerCtx } = prep;
    const o = optsRef.current;
    const comp = await renderComposite(work);
    const contiguous = o.bucketArea !== 'all';
    let mask = magicWandSelection(comp, pt.x, pt.y, Number(o.bucketTolerance) || 32, contiguous, 'new', null);
    const sel = selectionRef.current;
    if (sel) mask = combineSelection(mask, sel, 'intersect');
    const fill = document.createElement('canvas'); fill.width = work.width; fill.height = work.height;
    const fctx = fill.getContext('2d')!;
    if (o.bucketFill === 'pattern') {
      const tile = makePatternCanvas(o.pattern || 'stripes-diagonal', fgRef.current, bgRef.current, 128);
      const pattern = fctx.createPattern(tile, 'repeat');
      if (pattern) { fctx.fillStyle = pattern; fctx.fillRect(0, 0, fill.width, fill.height); }
    } else {
      fctx.fillStyle = o.bucketFill === 'bg' ? bgRef.current : fgRef.current;
      fctx.fillRect(0, 0, fill.width, fill.height);
    }
    fctx.globalCompositeOperation = 'destination-in';
    fctx.drawImage(mask, 0, 0, fill.width, fill.height);
    const opMap: Record<string, GlobalCompositeOperation> = { normal: 'source-over', multiply: 'multiply', screen: 'screen', overlay: 'overlay' };
    drawDocCanvasOnLayer(layer, layerCtx, fill, clamp(Number(o.bucketOpacity ?? 100) / 100, 0, 1), opMap[o.bucketMode || 'normal'] || 'source-over');
    await commitLayerCanvas(work, layer.id, layerCanvas, 'Paint bucket fill');
  }, [prepareLayerForPixels, commitLayerCanvas]);

  // ---- Continuous paint / retouch strokes ----
  const startStroke = useCallback(async (d: any, startDoc: { x: number; y: number }, altKey: boolean) => {
    const cur = docRef.current;
    if (!cur) return;
    const o = optsRef.current;
    const toolNow = d.tool;
    const baseNow = baseToolId(toolNow);
    if (baseNow === 'cloneStamp' && !d.cloneSource && !altKey) {
      // A source is required for clone stamp; allow Alt-click to set it, otherwise cancel.
      onNotify('Alt-click a source point on the canvas first, then paint to clone.', 'info');
      dragRef.current = null;
      return;
    }
    const prep = await prepareLayerForPixels();
    if (!prep) { dragRef.current = null; return; }
    if (d.cancelled) return;
    const { work, layer, layerCanvas, layerCtx } = prep;
    let sourceData: ImageData | null = null;
    const needsComp = ['cloneStamp', 'healBrush', 'spotHeal', 'colorReplace', 'bgEraser', 'mixerBrush', 'patch'].includes(baseNow)
      || ['perspectiveClone', 'spotHeal', 'healBrush'].includes(toolNow);
    if (needsComp) sourceData = await getCompositeData(work);
    if (d.cancelled) return;
    let historyData: ImageData | null = null;
    if (toolNow === 'historyBrush') {
      const idx = clamp(Number(o.historySource) || 0, 0, Math.max(0, historyDocsRef.current.length - 1));
      const hd = historyDocsRef.current[idx] || historyDocsRef.current[0] || cur;
      historyData = await getCompositeData(hd);
      if (d.cancelled) return;
    }
    d.work = work; d.layer = layer; d.layerCanvas = layerCanvas; d.layerCtx = layerCtx;
    d.o = o; d.sourceData = sourceData; d.historyData = historyData;
    d.startDoc = startDoc; d.lastDoc = startDoc; d.lastOverlay = startDoc; d.stampCount = 0; d.alt = altKey;
    d.size = Number(o.size) || 28;
    d.spacing = Math.max(1, d.size * Math.max(1, Number(o.spacing) || 15) / 100);
    d.aligned = o.aligned !== false;
    if (baseNow === 'cloneStamp') {
      const src = d.cloneSource;
      d.sourcePoint = src;
      if (d.aligned) d.offset = { x: src.x - startDoc.x, y: src.y - startDoc.y };
    } else if (baseNow === 'healBrush') {
      const src = d.cloneSource || { x: startDoc.x + d.size * 1.7, y: startDoc.y - d.size * 0.2 };
      d.sourcePoint = src;
      d.offset = { x: src.x - startDoc.x, y: src.y - startDoc.y };
    }
    if (sourceData && (baseNow === 'colorReplace' || toolNow === 'bgEraser')) {
      d.initialSample = sampleAverage(sourceData, startDoc.x, startDoc.y, 1);
    }
    d.pending = false;
    d.started = true;
    paintSegment(d, startDoc, startDoc, true);
  }, [prepareLayerForPixels, getCompositeData, onNotify]);

  const paintSegment = (d: any, from: { x: number; y: number }, to: { x: number; y: number }, initial = false) => {
    const toolNow = d.tool;
    const baseNow = baseToolId(toolNow);
    const o = d.o;
    const ov = strokeOverlayRef.current;
    let octx: CanvasRenderingContext2D | null = null;
    if (ov) {
      const cur = docRef.current;
      if (cur && (ov.width !== cur.width || ov.height !== cur.height)) { ov.width = cur.width; ov.height = cur.height; }
      octx = ov.getContext('2d');
      if (initial && octx) octx.clearRect(0, 0, ov.width, ov.height);
    }
    const dist = Math.hypot(to.x - from.x, to.y - from.y);
    const steps = initial ? 1 : Math.max(1, Math.ceil(dist / d.spacing));
    const paintTool = ['brush', 'pencil', 'mixerBrush'].includes(baseNow) || ['airbrush', 'ink', 'myPaintBrush'].includes(toolNow);
    const eraserTool = toolNow === 'eraser' || toolNow === 'bgEraser';
    const retouchTool = ['blurTool', 'sharpenTool', 'smudgeTool', 'dodge', 'burn', 'sponge'].includes(baseNow) || ['blurSharpen', 'dodgeBurn'].includes(toolNow);
    let overlayColor = 'rgba(120,200,255,0.55)';
    if (paintTool || toolNow === 'colorReplace' || toolNow === 'patternStamp') overlayColor = fgRef.current;
    else if (eraserTool || baseNow === 'eraser') overlayColor = 'rgba(255,255,255,0.35)';
    else if (toolNow === 'historyBrush') overlayColor = 'rgba(180,255,120,0.45)';
    if (octx) {
      octx.save();
      octx.strokeStyle = overlayColor; octx.fillStyle = overlayColor;
      octx.lineCap = 'round'; octx.lineJoin = 'round';
      octx.lineWidth = Math.max(1, d.size);
      octx.globalAlpha = paintTool ? clamp(Number(o.opacity ?? 100) / 100, 0.15, 0.8) : 0.5;
    }
    let prevLocal = docToLayerPoint(d.layer, from.x, from.y);
    let lastPt = from;
    for (let i = 0; i < steps; i++) {
      const t = initial ? 0 : (i + 1) / steps;
      const pt = initial ? from : { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t };
      d.stampCount++;
      const dyn = o.dynamics || 'off';
      const fade = dyn === 'fade' ? Math.max(0.08, 1 - d.stampCount * 0.014) : dyn === 'speed' ? Math.max(0.25, 1 - (dist / steps / Math.max(1, d.size)) * 0.25) : 1;
      const ctx = d.layerCtx as CanvasRenderingContext2D;
      const layer = d.layer as ProLayer;
      if (toolNow === 'patch') {
        // Handled on pointer release; overlay preview only.
      } else if (paintTool) {
        let eff: Record<string, any> = { ...o };
        if (toolNow === 'pencil') eff = { ...eff, hardness: 100, flow: 100, roundness: 100 };
        if (toolNow === 'airbrush') eff = { ...eff, hardness: 0, flow: Math.min(35, Number(o.flow) || 25) };
        if (toolNow === 'ink') eff = { ...eff, hardness: 100, roundness: 100, spacing: Math.min(Number(o.spacing) || 8, 10) };
        const extra: BrushStampOptions = { fade };
        if (baseNow === 'mixerBrush' && d.sourceData) {
          const [sr, sg, sb] = samplePixel(d.sourceData.data, d.sourceData.width, d.sourceData.height, pt.x, pt.y);
          const f = hexToRgb(fgRef.current);
          extra.sampledColor = [sr * 0.45 + f[0] * 0.55, sg * 0.45 + f[1] * 0.55, sb * 0.45 + f[2] * 0.55];
        }
        stampBrush(ctx, layer, pt, eff, fgRef.current, extra);
      } else if (toolNow === 'eraser') {
        stampBrush(ctx, layer, pt, { ...o, flow: 100, hardness: Number(o.hardness ?? 50) }, '#000000', { erase: true, fade });
      } else if (toolNow === 'bgEraser') {
        if (d.initialSample) bgEraseAt(ctx, layer, pt, o, [d.initialSample[0], d.initialSample[1], d.initialSample[2]]);
      } else if (toolNow === 'colorReplace') {
        if (d.initialSample) colorReplaceAt(ctx, layer, pt, o, fgRef.current, d.startDoc, [d.initialSample[0], d.initialSample[1], d.initialSample[2]]);
      } else if (toolNow === 'cloneStamp' || toolNow === 'perspectiveClone' || toolNow === 'patternStamp') {
        if (toolNow === 'patternStamp') {
          patternStampAt(ctx, layer, d.work, pt, o, fgRef.current, bgRef.current);
        } else if (toolNow === 'perspectiveClone') {
          // Orthogonal clone: align copies along X only so vertical strokes stay straight.
          const off = d.aligned ? d.offset : { x: d.sourcePoint.x - pt.x, y: 0 };
          cloneStampAt(ctx, layer, pt, d.sourceData, { x: off.x, y: 0 }, { ...o, flow: 100 }, 'clone');
        } else {
          const off = d.aligned ? d.offset : { x: d.sourcePoint.x - pt.x, y: d.sourcePoint.y - pt.y };
          cloneStampAt(ctx, layer, pt, d.sourceData, off, { ...o, flow: d.aligned ? (Number(o.flow) || 100) : 100 }, 'clone');
        }
      } else if (baseNow === 'healBrush') {
        const off = d.offset;
        cloneStampAt(ctx, layer, pt, d.sourceData, off, o, 'heal');
      } else if (baseNow === 'spotHeal') {
        spotHealAt(ctx, layer, pt, d.sourceData, o);
      } else if (toolNow === 'redEye') {
        redEyeAt(ctx, layer, pt, o);
      } else if (toolNow === 'historyBrush') {
        if (d.historyData) historyStampAt(ctx, layer, pt, o, d.historyData);
      } else if (retouchTool) {
        const prevDocPt = initial ? null : lastPt;
        if (toolNow === 'smudgeTool') {
          retouchStamp(ctx, layer, pt, o, 'smudge', { prevDocPt });
        } else if (toolNow === 'sharpenTool') {
          retouchStamp(ctx, layer, pt, o, 'sharpen', { alt: d.alt });
        } else if (baseNow === 'blurTool') {
          const kind = toolNow === 'blurSharpen' ? (o.blurMode === 'sharpen' ? 'sharpen' : 'blur') : (d.alt ? 'sharpen' : 'blur');
          retouchStamp(ctx, layer, pt, o, kind, { alt: d.alt });
        } else if (toolNow === 'sponge') {
          retouchStamp(ctx, layer, pt, o, 'sponge', { spongeMode: o.spongeMode });
        } else if (toolNow === 'burn') {
          retouchStamp(ctx, layer, pt, o, 'burn', { alt: d.alt });
        } else if (toolNow === 'dodgeBurn') {
          const kind = (o.dodgeBurnType === 'burn') ? 'burn' : 'dodge';
          retouchStamp(ctx, layer, pt, o, kind, { alt: false });
        } else {
          const kind = toolNow === 'burn' ? 'burn' : toolNow === 'dodge' ? 'dodge' : (d.alt ? 'burn' : 'dodge');
          retouchStamp(ctx, layer, pt, o, kind, { alt: d.alt && toolNow === 'dodge' });
        }
      }
      if (octx) {
        if (initial && i === 0) {
          octx.beginPath(); octx.arc(pt.x, pt.y, Math.max(0.5, d.size / 2), 0, Math.PI * 2); octx.fill();
        } else if (d.lastOverlay) {
          octx.beginPath(); octx.moveTo(d.lastOverlay.x, d.lastOverlay.y); octx.lineTo(pt.x, pt.y); octx.stroke();
        }
      }
      d.lastOverlay = pt;
      lastPt = pt; prevLocal = docToLayerPoint(layer, pt.x, pt.y);
      void prevLocal;
    }
    if (octx) octx.restore();
    d.lastDoc = to;
  };

  const finalizeStroke = useCallback(async (d: any) => {
    if (!d || !d.started || !d.work) { dragRef.current = null; return; }
    const ov = strokeOverlayRef.current;
    if (ov) ov.getContext('2d')!.clearRect(0, 0, ov.width, ov.height);
    if (d.tool === 'patch' && d.sourceData) {
      const cur = docRef.current;
      const endDoc = d.lastDoc || d.startDoc;
      const size = Math.max(12, (Number(d.o.size) || 28) * 2);
      patchArea(d.layerCtx, d.layer, d.sourceData, d.startDoc, endDoc, size, Number(d.o.feather) || 0);
      await commitLayerCanvas(d.work, d.layer.id, d.layerCanvas, 'Patch');
      void cur;
    } else if (d.stampCount > 0) {
      const labels: Record<string, string> = {
        brush: 'Brush stroke', pencil: 'Pencil stroke', airbrush: 'Airbrush stroke', ink: 'Ink stroke', myPaintBrush: 'MyPaint stroke', mixerBrush: 'Mixer brush stroke', colorReplace: 'Color replacement stroke',
        eraser: 'Eraser stroke', bgEraser: 'Background eraser stroke', cloneStamp: 'Clone stamp', perspectiveClone: 'Perspective clone', patternStamp: 'Pattern stamp', healBrush: 'Healing brush', spotHeal: 'Spot healing', historyBrush: 'History brush stroke',
        blurTool: 'Blur stroke', sharpenTool: 'Sharpen stroke', blurSharpen: 'Blur/Sharpen stroke', smudgeTool: 'Smudge stroke', dodge: 'Dodge stroke', burn: 'Burn stroke', dodgeBurn: 'Dodge/Burn stroke', sponge: 'Sponge stroke', redEye: 'Red eye correction',
      };
      await commitLayerCanvas(d.work, d.layer.id, d.layerCanvas, labels[d.tool] || `${d.tool} stroke`);
    }
    dragRef.current = null;
  }, [commitLayerCanvas]);

  // ---- Draft / path / shape helpers ----
  const updatePolyDraft = (v: { points: { x: number; y: number }[]; kind: 'lasso' | 'magnetic' } | null) => {
    polyDraftRef.current = v;
    setPolyDraft(v);
  };

  const finishPolygon = (pts: { x: number; y: number }[]) => {
    const cur = docRef.current;
    if (!cur || pts.length < 3) { updatePolyDraft(null); return; }
    const clean: { x: number; y: number }[] = [];
    for (const p of pts) { const last = clean[clean.length - 1]; if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 0.5) clean.push(p); }
    if (clean.length >= 3) {
      const last = clean[clean.length - 1], first = clean[0];
      if (Math.hypot(last.x - first.x, last.y - first.y) < 0.5) clean.pop();
    }
    if (clean.length >= 3) commitSelectionCanvas(selectionFromPolygon(cur, clean));
    updatePolyDraft(null);
  };

  const finishPenPath = (pathId: string, close: boolean) => {
    const cur = docRef.current;
    if (!cur) return;
    const path = cur.paths.find((pp) => pp.id === pathId);
    if (!path) { penPathRef.current = null; setHoverDoc(null); return; }
    const pts = path.points;
    const closed = close || path.closed;
    if (pts.length < 2) {
      // Remove a single-anchor path that was never finished.
      onPreviewDoc({ ...cur, paths: cur.paths.filter((pp) => pp.id !== pathId), activePathId: cur.paths.some((pp) => pp.id !== pathId) ? cur.activePathId : null });
      penPathRef.current = null; setHoverDoc(null); return;
    }
    const next = { ...cur, paths: cur.paths.map((pp) => (pp.id === pathId ? { ...pp, closed, points: pts } : pp)), activePathId: pathId };
    onPreviewDoc(next);
    onPushHistory('Create path');
    penPathRef.current = null; setHoverDoc(null);
    if ((optsRef.current.penMode || 'Path') === 'Selection' && pts.length >= 3) {
      let sel = selectionFromPolygon(cur, pts);
      if (Number(optsRef.current.feather) > 0) sel = featherSelection(sel, Number(optsRef.current.feather));
      setSelection(sel);
    }
  };

  const createShapeFromRect = (toolNow: string, rect: Rect) => {
    const cur = docRef.current;
    if (!cur) return;
    const o = optsRef.current;
    const shape = SHAPE_TOOL_MAP[toolNow] || 'rect';
    const w = Math.max(1, rect.w), h = Math.max(1, rect.h);
    const layer = createShapeLayer(shape as any, rect.x, rect.y, w, h, {
      fill: o.shapeFill || '#ff2333', stroke: o.shapeStroke || '#ffffff', strokeWidth: shape === 'line' ? Math.max(1, Number(o.shapeStrokeWidth) || 2) : (Number(o.shapeStrokeWidth) || 0),
      radius: Number(o.shapeRadius) || 18, sides: Number(o.shapeSides) || 6,
    });
    onCommitDoc(addLayer(cur, layer), `Create ${layer.name.toLowerCase()} shape`);
  };

  const hitHandle = (layer: ProLayer, p: { x: number; y: number }): string | null => {
    if (layer.type === 'group') return null;
    const tol = 10 / viewRef.current.zoom;
    for (const pt of layerHandlePoints(layer)) if (Math.hypot(p.x - pt.x, p.y - pt.y) <= tol) return pt.name;
    const knob = layerToDocPoint(layer, layer.width / 2, -30 / viewRef.current.zoom);
    if (Math.hypot(p.x - knob.x, p.y - knob.y) <= tol) return 'rotate';
    return null;
  };

  const findLayerAt = (cur: ProDoc, p: { x: number; y: number }): ProLayer | null => {
    for (let i = cur.layers.length - 1; i >= 0; i--) {
      const l = cur.layers[i];
      if (!l.visible || l.type === 'group') continue;
      const local = docToLayerPoint(l, p.x, p.y);
      if (local.x >= 0 && local.y >= 0 && local.x <= l.width && local.y <= l.height) return l;
    }
    return null;
  };

  const findTextLayerAt = (cur: ProDoc, p: { x: number; y: number }): ProLayer | null => {
    for (let i = cur.layers.length - 1; i >= 0; i--) {
      const l = cur.layers[i];
      if (!l.visible || l.type !== 'text') continue;
      const local = docToLayerPoint(l, p.x, p.y);
      if (local.x >= -4 && local.y >= -4 && local.x <= l.width + 8 && local.y <= l.height + 8) return l;
    }
    return null;
  };

  const zoomAtClient = (nz: number, clientX?: number, clientY?: number) => {
    const v = viewRef.current;
    const z = clamp(nz, ZOOM_MIN / 100, ZOOM_MAX / 100);
    const el = centerRef.current;
    if (clientX === undefined || clientY === undefined || !el || Math.abs(v.rotation) > 0.001) { setView({ ...v, zoom: z }); return; }
    const r = el.getBoundingClientRect();
    const px = clientX - (r.left + r.width / 2), py = clientY - (r.top + r.height / 2);
    const docRelX = (px - v.panX) / v.zoom, docRelY = (py - v.panY) / v.zoom;
    setView({ ...v, zoom: z, panX: px - docRelX * z, panY: py - docRelY * z });
  };

  const finishPenAtEnd = (pathId: string | null, close = false) => {
    if (pathId) finishPenPath(pathId, close);
  };

  // ---- Pointer down: start tool gestures ----
  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    const cur = docRef.current;
    if (!cur) return;
    if (e.button === 2) return;
    const target = e.target as HTMLElement;
    if (target.closest('.pro-text-editor')) return;
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* ignore */ }
    const p = clientToDoc(e.clientX, e.clientY);
    const inside = insideDoc(p, cur);
    const o = optsRef.current;
    const v = viewRef.current;
    const curTool = toolRef.current;
    const b = baseToolId(curTool);
    const curBase = base; // current rendered base (same as toolRef in normal flow)
    void curBase;

    // Rulers: create a guide and immediately drag it.
    const rulerEl = target.closest('[data-ruler]') as HTMLElement | null;
    if (rulerEl) {
      const axis = rulerEl.dataset.ruler === 'v' ? 'v' : 'h';
      const pos = axis === 'v' ? p.x : p.y;
      const guide = { id: uid('guide'), axis: axis as 'h' | 'v', pos };
      const startSnapshot = cur;
      dragRef.current = { mode: 'guide', guide, startSnapshot, isNew: true, moved: false, startDoc: p };
      onPreviewDoc({ ...cur, guides: [...cur.guides, guide] });
      return;
    }

    // Crop handles.
    const handleEl = target.closest('[data-handle]') as HTMLElement | null;
    if (curTool === 'crop' || curTool === 'perspectiveCrop') {
      const full = { x: 0, y: 0, w: cur.width, h: cur.height };
      const startRect = cropRectRef.current || full;
      const handle = handleEl?.dataset.handle || null;
      if (handle) {
        dragRef.current = { mode: 'crop', handle, startDoc: p, startRect };
      } else if (inside && cropRectRef.current && p.x >= startRect.x && p.x <= startRect.x + startRect.w && p.y >= startRect.y && p.y <= startRect.y + startRect.h) {
        dragRef.current = { mode: 'crop', handle: 'move', startDoc: p, startRect };
      } else if (inside) {
        dragRef.current = { mode: 'crop', handle: 'new', startDoc: p, startRect: { x: p.x, y: p.y, w: 0, h: 0 } };
        setCropRect({ x: p.x, y: p.y, w: 0, h: 0 });
      } else return;
      return;
    }

    // Pan: middle mouse, space bar or Hand tool.
    if (e.button === 1 || spaceRef.current || curTool === 'hand') {
      dragRef.current = { mode: 'pan', startClientX: e.clientX, startClientY: e.clientY, startPanX: v.panX, startPanY: v.panY };
      return;
    }

    if (curTool === 'rotateView') {
      const el = centerRef.current!;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      dragRef.current = { mode: 'rotateView', startAngle: Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI, startRotation: v.rotation };
      return;
    }

    if (!inside) return;

    // Guide hit test.
    const guideEl = target.closest('[data-guide-id]') as HTMLElement | null;
    if (guideEl && showGuides) {
      const gid = guideEl.dataset.guideId!;
      const guide = cur.guides.find((g) => g.id === gid);
      if (guide) {
        dragRef.current = { mode: 'guide', guide: { ...guide }, startSnapshot: cur, isNew: false, moved: false, startDoc: p };
        return;
      }
    }

    // Alt-click sets clone/heal source.
    if (e.altKey && (curTool === 'cloneStamp' || curTool === 'healBrush' || curTool === 'perspectiveClone')) {
      setCloneSource(p);
      dragRef.current = null;
      onNotify(`Clone source set at ${Math.round(p.x)}, ${Math.round(p.y)}. Paint to clone from it.`, 'info');
      return;
    }

    if (b === 'magicWand') {
      (async () => {
        const comp = await renderComposite(cur);
        const byColor = curTool === 'selectByColor';
        const contiguous = byColor ? false : o.contiguous !== false;
        const sel = magicWandSelection(comp, p.x, p.y, Number(o.tolerance) || 32, contiguous, 'new', null);
        commitSelectionCanvas(sel);
      })();
      return;
    }

    if (b === 'quickSelect') {
      const mode = o.selectionMode || 'new';
      const baseSel = selectionRef.current;
      if ((mode === 'subtract' || mode === 'intersect') && !baseSel) return;
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = cur.width; maskCanvas.height = cur.height;
      const maskCtx = maskCanvas.getContext('2d')!;
      const radius = Math.max(2, (Number(o.size) || 28) / 2);
      const drawQs = (pt: { x: number; y: number }) => { maskCtx.fillStyle = '#fff'; maskCtx.beginPath(); maskCtx.arc(pt.x, pt.y, radius, 0, Math.PI * 2); maskCtx.fill(); };
      drawQs(p);
      const ov = strokeOverlayRef.current;
      if (ov) {
        const octx = ov.getContext('2d')!;
        octx.save(); octx.strokeStyle = 'rgba(80,150,255,0.4)'; octx.fillStyle = 'rgba(80,150,255,0.4)'; octx.lineCap = 'round';
        octx.lineWidth = radius * 2; octx.beginPath(); octx.moveTo(p.x, p.y); octx.lineTo(p.x + 0.01, p.y); octx.stroke(); octx.restore();
      }
      dragRef.current = { mode: 'quickSelect', maskCanvas, maskCtx, base: mode === 'new' ? null : baseSel, qmode: mode, lastDoc: p, radius, lastOverlay: p };
      return;
    }

    if (b === 'marqueeRect' || b === 'marqueeEllipse') {
      dragRef.current = { mode: 'marquee', shape: b === 'marqueeEllipse' ? 'ellipse' : 'rect', startDoc: p, currentRect: { x: p.x, y: p.y, w: 0, h: 0 } };
      setPreviewRect({ kind: b === 'marqueeEllipse' ? 'ellipse' : 'rect', x: p.x, y: p.y, w: 0, h: 0 });
      return;
    }

    if (b === 'lasso') {
      const pts = [p];
      dragRef.current = { mode: 'lasso', points: pts };
      updatePolyDraft({ points: [...pts], kind: 'lasso' });
      return;
    }

    if (b === 'lassoMagnetic') {
      const d: any = { mode: 'magnetic', points: [p], pending: true, comp: null };
      dragRef.current = d;
      updatePolyDraft({ points: [p], kind: 'magnetic' });
      getCompositeData(cur).then((data) => { if (dragRef.current === d) { d.comp = data; d.pending = false; } });
      return;
    }

    if (b === 'lassoPolygon' || curTool === 'scissorsSelect') {
      const draft = polyDraftRef.current;
      const pts = draft ? [...draft.points] : [];
      const vzoom = viewRef.current.zoom;
      if (pts.length >= 3 && Math.hypot(p.x - pts[0].x, p.y - pts[0].y) <= 10 / vzoom) { finishPolygon(pts); return; }
      const last = pts[pts.length - 1];
      if (!last || Math.hypot(p.x - last.x, p.y - last.y) > 1 / vzoom) pts.push(p);
      updatePolyDraft({ points: pts, kind: 'lasso' });
      if (e.detail >= 2) finishPolygon(pts);
      return;
    }

    if (curTool === 'slice' || curTool === 'artboard' || curTool.startsWith('shape') || curTool === 'customShape') {
      const kind = curTool === 'slice' ? 'slice' : curTool === 'artboard' ? 'artboard' : 'shape';
      dragRef.current = { mode: 'rectDraft', draftKind: kind, tool: curTool, startDoc: p };
      setPreviewRect({ kind: kind === 'shape' ? 'shape' : kind, x: p.x, y: p.y, w: 0, h: 0 });
      return;
    }

    if (b === 'pen') {
      if (curTool === 'freeformPen') {
        dragRef.current = { mode: 'freeformPen', points: [p], startDoc: p };
        updatePolyDraft({ points: [p], kind: 'lasso' });
        return;
      }
      const existing = penPathRef.current ? cur.paths.find((pp) => pp.id === penPathRef.current) : null;
      if (!existing || existing.closed) {
        const newPath = { id: uid('path'), name: `Path ${cur.paths.length + 1}`, points: [p], closed: false, visible: true };
        penPathRef.current = newPath.id;
        setHoverDoc(p);
        onCommitDoc({ ...cur, paths: [...cur.paths, newPath], activePathId: newPath.id }, 'New path');
        return;
      }
      if (existing.points.length >= 2 && Math.hypot(p.x - existing.points[0].x, p.y - existing.points[0].y) <= 10 / viewRef.current.zoom) {
        finishPenPath(existing.id, true);
        return;
      }
      setHoverDoc(p);
      onPreviewDoc({ ...cur, paths: cur.paths.map((pp) => (pp.id === existing.id ? { ...pp, points: [...pp.points, p] } : pp)) });
      return;
    }

    if (b === 'pathSelect' || b === 'directSelect') {
      const path = cur.paths.find((pp) => pp.id === activePathId) || cur.paths.find((pp) => pp.id === penPathRef.current);
      if (!path || path.points.length === 0) { onNotify('Select a path in the Paths panel or draw one with the Pen tool.', 'info'); return; }
      const tol = 10 / viewRef.current.zoom;
      if (b === 'directSelect') {
        let best = -1, bestD = tol;
        path.points.forEach((pt, i) => { const dist = Math.hypot(pt.x - p.x, pt.y - p.y); if (dist <= bestD) { bestD = dist; best = i; } });
        if (best < 0) return;
        dragRef.current = { mode: 'pathDrag', kind: 'anchor', pathId: path.id, index: best, startPoints: path.points.map((pt) => ({ ...pt })), startDoc: p, moved: false };
      } else {
        let hit = false;
        for (let i = 0; i < path.points.length; i++) {
          const a = path.points[i], bpt = path.points[(i + 1) % path.points.length];
          if (bpt && (path.closed || i < path.points.length - 1) && pointSegmentDistance(p.x, p.y, a, bpt) <= tol) { hit = true; break; }
          if (Math.hypot(a.x - p.x, a.y - p.y) <= tol) { hit = true; break; }
        }
        if (!hit) return;
        dragRef.current = { mode: 'pathDrag', kind: 'move', pathId: path.id, startPoints: path.points.map((pt) => ({ ...pt })), startDoc: p, moved: false };
      }
      return;
    }

    if (curTool === 'gradient') {
      dragRef.current = { mode: 'gradientDrag', startDoc: p, endDoc: p };
      setPreviewRect({ kind: 'line', x: p.x, y: p.y, w: 0, h: 0 });
      return;
    }

    if (b === 'paintBucket') { applyBucket(p); return; }

    if (curTool === 'eyedropper' || curTool === 'colorPickerGimp') {
      (async () => {
        const data = await getCompositeData(cur);
        if (!data) return;
        const n = sampleSizePx(o.sampleSize || 'Point');
        const [r, g, bl] = sampleAverage(data, p.x, p.y, n);
        const hex = rgbToHex(r, g, bl);
        if (e.altKey) setBg(hex); else setFg(hex);
      })();
      return;
    }

    if (curTool === 'colorSampler') {
      (async () => {
        const data = await getCompositeData(cur);
        if (!data) return;
        const [r, g, bl] = sampleAverage(data, p.x, p.y, sampleSizePx(o.sampleSize || 'Point'));
        const next = [...samplesRef.current, { x: Math.round(p.x), y: Math.round(p.y), color: rgbToHex(r, g, bl) }].slice(-4);
        setSamples(next);
      })();
      return;
    }

    if (curTool === 'rulerTool') {
      dragRef.current = { mode: 'ruler', startDoc: p };
      setMeasure({ x1: p.x, y1: p.y, x2: p.x, y2: p.y });
      return;
    }

    if (curTool === 'zoom') {
      dragRef.current = { mode: 'zoomDrag', startDoc: p, startClientX: e.clientX, startClientY: e.clientY, currentRect: { x: p.x, y: p.y, w: 0, h: 0 } };
      return;
    }

    if (curTool === 'flipTool') { onFlip(); return; }

    if (b === 'typeHorizontal') {
      const existingText = findTextLayerAt(cur, p);
      if (existingText) {
        if (cur.selectedLayerId !== existingText.id) onPreviewDoc({ ...cur, selectedLayerId: existingText.id });
        setTextEdit({ layerId: existingText.id });
        return;
      }
      if (textEdit) onTextDone();
      const vertical = curTool === 'typeVertical' || o.orientation === 'Vertical';
      const layer = createTextLayer(p.x, p.y, 'Your text', {
        fontFamily: o.fontFamily || 'Arial', fontSize: Number(o.fontSize) || 72, fontWeight: o.fontStyle === 'Regular' || o.fontStyle === 'Italic' ? 400 : o.fontStyle === 'Black' ? 900 : 700,
        italic: o.fontStyle === 'Italic' || o.fontStyle === 'Bold Italic', color: o.textColor || '#ffffff', textAlign: o.textAlign || 'left', orientation: vertical ? 'vertical' : 'horizontal',
      });
      onCommitDoc(addLayer(cur, { ...layer, parentId: cur.selectedLayerId && findLayer(cur, cur.selectedLayerId)?.parentId || null }), 'New text layer');
      // Give React a tick to update docRef before the editor opens on the new layer.
      setTimeout(() => setTextEdit({ layerId: layer.id }), 0);
      return;
    }

    // Transform and move tools.
    if (b === 'move' || curTool === 'unifiedTransform' || curTool === 'handleTransform' || curTool === 'alignTool') {
      const layer = activeLayer;
      const showHandles = o.transformControls !== false && (!gimp || ['unifiedTransform', 'handleTransform', 'move', 'alignTool'].includes(curTool));
      if (layer && layer.type !== 'group' && showHandles) {
        const hit = hitHandle(layer, p);
        if (hit) {
          dragRef.current = { mode: 'handle', handle: hit, layerId: layer.id, startDoc: p, layerStart: { ...layer }, moved: false };
          return;
        }
      }
      if (o.autoSelect) {
        const hitLayer = findLayerAt(cur, p);
        if (hitLayer && hitLayer.id !== layer?.id) {
          onPreviewDoc({ ...cur, selectedLayerId: hitLayer.id });
          const startL = o.moveTarget === 'Group' ? findLayer(cur, hitLayer.parentId || '') || hitLayer : hitLayer;
          if (startL.type === 'group') { onNotify('Select a layer inside the group to move.', 'info'); return; }
          dragRef.current = { mode: 'moveLayer', layerId: startL.id, startDoc: p, startX: startL.x, startY: startL.y, startW: startL.width, startH: startL.height, moved: false };
          return;
        }
        if (!hitLayer) return;
      }
      if (!layer) return;
      if (layer.type === 'group') { onNotify('Groups have no transform. Select a layer inside the group.', 'info'); return; }
      if (layer.locked || layer.lockPosition) { onNotify('This layer is locked in place. Unlock it in the Layers panel first.', 'error'); return; }
      dragRef.current = { mode: 'moveLayer', layerId: layer.id, startDoc: p, startX: layer.x, startY: layer.y, startW: layer.width, startH: layer.height, moved: false };
      return;
    }

    if (curTool === 'rotateTool') {
      const target = o.transformTarget || 'Layer';
      const layer = activeLayer;
      if (target === 'Layer') {
        if (!layer || layer.type === 'group') { onNotify('Select a layer to rotate.', 'info'); return; }
        if (layer.locked) { onNotify('This layer is locked.', 'error'); return; }
        const center = { x: layer.x + layer.width / 2, y: layer.y + layer.height / 2 };
        dragRef.current = { mode: 'rotateTarget', target, layerId: layer.id, center, startAngle: Math.atan2(p.y - center.y, p.x - center.x) * 180 / Math.PI, startLayer: { ...layer }, startRotation: layer.rotation || 0, dir: o.direction === 'Backward' ? -1 : 1, preview: o.preview !== false, delta: 0, moved: false };
      } else if (target === 'Path') {
        const path = cur.paths.find((pp) => pp.id === activePathId) || cur.paths.find((pp) => pp.id === penPathRef.current);
        if (!path || path.points.length === 0) { onNotify('Select a path in the Paths panel first.', 'info'); return; }
        const xs = path.points.map((pt) => pt.x), ys = path.points.map((pt) => pt.y);
        const center = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
        dragRef.current = { mode: 'rotateTarget', target, pathId: path.id, center, startPoints: path.points.map((pt) => ({ ...pt })), startAngle: Math.atan2(p.y - center.y, p.x - center.x) * 180 / Math.PI, dir: o.direction === 'Backward' ? -1 : 1, delta: 0, moved: false };
      } else {
        if (!selectionRef.current) { onNotify('Make a selection first, or choose Layer as the transform target.', 'info'); return; }
        const center = { x: cur.width / 2, y: cur.height / 2 };
        dragRef.current = { mode: 'rotateTarget', target: 'Selection', center, startAngle: Math.atan2(p.y - center.y, p.x - center.x) * 180 / Math.PI, dir: o.direction === 'Backward' ? -1 : 1, delta: 0, moved: false };
      }
      return;
    }

    if (curTool === 'scaleTool') {
      const layer = activeLayer;
      if (!layer || layer.type === 'group') { onNotify('Select a layer to scale.', 'info'); return; }
      if (layer.locked) { onNotify('This layer is locked.', 'error'); return; }
      const center = { x: layer.x + layer.width / 2, y: layer.y + layer.height / 2 };
      dragRef.current = { mode: 'scaleTool', layerId: layer.id, center, startDoc: p, startDist: Math.max(4, Math.hypot(p.x - center.x, p.y - center.y)), layerStart: { ...layer }, moved: false };
      return;
    }

    if (curTool === 'shearTool' || curTool === 'perspectiveTool') {
      const layer = activeLayer;
      if (!layer || layer.type === 'group') { onNotify('Select a layer to transform.', 'info'); return; }
      if (layer.locked) { onNotify('This layer is locked.', 'error'); return; }
      dragRef.current = { mode: curTool === 'shearTool' ? 'shearTool' : 'perspectiveTool', layerId: layer.id, startDoc: p, layerStart: { ...layer }, shearX: (Number(o.shearX) || 0) / 100, shearY: (Number(o.shearY) || 0) / 100, moved: false };
      return;
    }

    if (curTool === 'warpTransform') {
      const layer = activeLayer;
      if (!layer || layer.type === 'group') { onNotify('Select a layer to warp.', 'info'); return; }
      dragRef.current = { mode: 'warp', layerId: layer.id, lastDoc: p, moves: [] as any[], size: Number(o.size) || 80, strength: (Number(o.warpStrength ?? 70)) / 100 };
      setWarpCursor({ x: p.x, y: p.y, size: Number(o.size) || 80 });
      return;
    }

    if (curTool === 'smudgeTool' || curTool === 'brush' || curTool === 'pencil' || curTool === 'airbrush' || curTool === 'ink' || curTool === 'myPaintBrush' || curTool === 'mixerBrush' || curTool === 'colorReplace'
      || curTool === 'eraser' || curTool === 'bgEraser' || curTool === 'cloneStamp' || curTool === 'perspectiveClone' || curTool === 'patternStamp' || curTool === 'healBrush' || curTool === 'spotHeal' || curTool === 'patch' || curTool === 'redEye' || curTool === 'historyBrush'
      || curTool === 'blurTool' || curTool === 'sharpenTool' || curTool === 'blurSharpen' || curTool === 'dodge' || curTool === 'burn' || curTool === 'dodgeBurn' || curTool === 'sponge') {
      const d: any = { mode: 'paint', tool: curTool, pending: true, started: false, cancelled: false, cloneSource: cloneSourceRef.current };
      dragRef.current = d;
      startStroke(d, p, e.altKey);
      return;
    }
  };

  // ---- Pointer move ----
  const onPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    const cur = docRef.current;
    if (!cur) return;
    const stage = stageRef.current;
    const p = clientToDoc(e.clientX, e.clientY);
    const inside = insideDoc(p, cur);
    const v = viewRef.current, o = optsRef.current, curTool = toolRef.current, b = baseToolId(curTool);
    if (stage) {
      const r = stage.getBoundingClientRect();
      setCursorScreen({ x: e.clientX - r.left, y: e.clientY - r.top, inside });
    }
    const now = performance.now();
    if (inside && now - lastCursorSentRef.current > 70) {
      lastCursorSentRef.current = now;
      let color = '#000000';
      try {
        const c = stageCanvasRef.current;
        if (c) {
          const x = clamp(Math.floor(p.x), 0, c.width - 1), y = clamp(Math.floor(p.y), 0, c.height - 1);
          const d = c.getContext('2d')!.getImageData(x, y, 1, 1).data;
          color = rgbToHex(d[0], d[1], d[2]);
        }
      } catch { /* ignore */ }
      onCursor({ x: Math.round(p.x), y: Math.round(p.y), color, inside: true });
    } else if (!inside && now - lastCursorSentRef.current > 140) {
      lastCursorSentRef.current = now;
      onCursor({ x: Math.round(p.x), y: Math.round(p.y), color: '', inside: false });
    }
    if ((curTool === 'pen' || curTool === 'pathsGimp') && penPathRef.current) setHoverDoc(p);
    if (curTool === 'warpTransform') setWarpCursor({ x: p.x, y: p.y, size: Number(o.size) || 80 });
    if ((b === 'lassoPolygon' || curTool === 'scissorsSelect' || curTool === 'pen' || curTool === 'pathsGimp' || curTool === 'freeformPen') && !dragRef.current) setHoverDoc(p);
    const d = dragRef.current;
    if (!d) return;

    if (d.mode === 'pan') {
      setView({ ...viewRef.current, panX: d.startPanX + (e.clientX - d.startClientX), panY: d.startPanY + (e.clientY - d.startClientY) });
      return;
    }
    if (d.mode === 'guide') {
      const pos = d.guide.axis === 'v' ? p.x : p.y;
      if (Math.abs(pos - d.guide.pos) > 0.01) d.moved = true;
      const guide = { ...d.guide, pos };
      const guides = d.isNew ? [...d.startSnapshot.guides, guide] : d.startSnapshot.guides.map((g: any) => (g.id === guide.id ? guide : g));
      onPreviewDoc({ ...docRef.current!, guides });
      return;
    }
    if (d.mode === 'rotateView') {
      const el = centerRef.current!;
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const ang = Math.atan2(e.clientY - cy, e.clientX - cx) * 180 / Math.PI;
      let rot = d.startRotation + (ang - d.startAngle);
      if (e.shiftKey) rot = Math.round(rot / 15) * 15;
      rot = ((rot + 180) % 360 + 360) % 360 - 180;
      setView({ ...viewRef.current, rotation: rot });
      onSetOpts({ viewAngle: Math.round(rot) });
      return;
    }
    if (d.mode === 'crop') {
      const ratio = cropRatioValue(o.cropRatio || 'Free', cur);
      let rect: Rect;
      if (d.handle === 'new') {
        rect = normalizeRect(d.startDoc.x, d.startDoc.y, p.x, p.y);
        if (e.shiftKey && !ratio) { const side = Math.max(rect.w, rect.h); rect.w = side; rect.h = side; rect.x = p.x >= d.startDoc.x ? d.startDoc.x : d.startDoc.x - side; rect.y = p.y >= d.startDoc.y ? d.startDoc.y : d.startDoc.y - side; }
        if (ratio > 0) {
          let w = rect.w, h = rect.h;
          if (w < 4 && h < 4) { w = 1; h = 1 / ratio; }
          if (w / Math.max(0.001, h) > ratio) h = w / ratio; else w = h * ratio;
          rect = { x: p.x >= d.startDoc.x ? d.startDoc.x : d.startDoc.x - w, y: p.y >= d.startDoc.y ? d.startDoc.y : d.startDoc.y - h, w, h };
        }
        rect.x = clamp(rect.x, 0, Math.max(0, cur.width - rect.w)); rect.y = clamp(rect.y, 0, Math.max(0, cur.height - rect.h));
        rect.w = Math.min(rect.w, cur.width); rect.h = Math.min(rect.h, cur.height);
      } else if (d.handle === 'move') {
        rect = { ...d.startRect, x: clamp(d.startRect.x + (p.x - d.startDoc.x), 0, Math.max(0, cur.width - d.startRect.w)), y: clamp(d.startRect.y + (p.y - d.startDoc.y), 0, Math.max(0, cur.height - d.startRect.h)) };
      } else {
        rect = resizeCropByHandle(d.startRect, d.handle, p.x - d.startDoc.x, p.y - d.startDoc.y, ratio, cur);
      }
      if (rect.w >= 1 && rect.h >= 1) setCropRect(rect);
      return;
    }
    if (d.mode === 'marquee') {
      let rect = normalizeRect(d.startDoc.x, d.startDoc.y, p.x, p.y);
      if (e.shiftKey) { const side = Math.max(rect.w, rect.h); rect.w = side; rect.h = side; rect.x = p.x >= d.startDoc.x ? d.startDoc.x : d.startDoc.x - side; rect.y = p.y >= d.startDoc.y ? d.startDoc.y : d.startDoc.y - side; }
      const cx0 = clamp(rect.x, 0, cur.width), cy0 = clamp(rect.y, 0, cur.height);
      rect = { x: cx0, y: cy0, w: Math.min(rect.w, cur.width - cx0), h: Math.min(rect.h, cur.height - cy0) };
      d.currentRect = rect;
      setPreviewRect({ kind: d.shape, ...rect });
      return;
    }
    if (d.mode === 'lasso') {
      const last = d.points[d.points.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 2 / v.zoom) { d.points.push(p); updatePolyDraft({ points: [...d.points], kind: 'lasso' }); }
      return;
    }
    if (d.mode === 'magnetic') {
      let pt = p;
      if (d.comp) {
        const data: ImageData = d.comp;
        const lum = (x: number, y: number) => { const [r, g, b2] = samplePixel(data.data, data.width, data.height, x, y); return 0.299 * r + 0.587 * g + 0.114 * b2; };
        let best = { x: p.x, y: p.y }, bestScore = -Infinity;
        const cx = Math.round(p.x), cy = Math.round(p.y);
        for (let oy = -6; oy <= 6; oy += 2) for (let ox = -6; ox <= 6; ox += 2) {
          const x = cx + ox, y = cy + oy;
          const edge = Math.abs(lum(x + 1, y) - lum(x - 1, y)) + Math.abs(lum(x, y + 1) - lum(x, y - 1));
          const score = edge * 2 - Math.hypot(x - p.x, y - p.y) * (4 + (Number(o.lassoContrast) || 10) * 0.4);
          if (score > bestScore) { bestScore = score; best = { x, y }; }
        }
        pt = best;
      }
      const last = d.points[d.points.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) > 3 / v.zoom) { d.points.push(pt); updatePolyDraft({ points: [...d.points], kind: 'magnetic' }); }
      return;
    }
    if (d.mode === 'quickSelect') {
      const qd = d as any;
      const ov = strokeOverlayRef.current;
      const octx = ov?.getContext('2d');
      const dist = Math.hypot(p.x - qd.lastDoc.x, p.y - qd.lastDoc.y);
      const steps = Math.max(1, Math.ceil(dist / Math.max(1, qd.radius * 0.4)));
      if (octx) {
        octx.save(); octx.strokeStyle = 'rgba(80,150,255,0.4)'; octx.lineCap = 'round'; octx.lineWidth = qd.radius * 2;
        octx.beginPath(); octx.moveTo(qd.lastDoc.x, qd.lastDoc.y); octx.lineTo(p.x, p.y); octx.stroke(); octx.restore();
      }
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        qd.maskCtx.fillStyle = '#fff';
        qd.maskCtx.beginPath(); qd.maskCtx.arc(qd.lastDoc.x + (p.x - qd.lastDoc.x) * t, qd.lastDoc.y + (p.y - qd.lastDoc.y) * t, qd.radius, 0, Math.PI * 2); qd.maskCtx.fill();
      }
      qd.lastDoc = p;
      return;
    }
    if (d.mode === 'paint') {
      if (d.pending) return;
      d.alt = e.altKey;
      if (d.tool === 'patch') {
        d.lastDoc = p;
        setPreviewRect({ kind: 'patch', x: p.x - d.size, y: p.y - d.size, w: d.size * 2, h: d.size * 2 });
      } else {
        paintSegment(d, d.lastDoc, p, false);
      }
      return;
    }
    if (d.mode === 'moveLayer') {
      let dx = p.x - d.startDoc.x, dy = p.y - d.startDoc.y;
      if (e.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
      let nx = d.startX + dx, ny = d.startY + dy;
      if (showSnap) {
        const tol = 6 / v.zoom;
        const xTargets = [0, cur.width / 2, cur.width, ...cur.guides.filter((g) => g.axis === 'v').map((g) => g.pos)];
        const yTargets = [0, cur.height / 2, cur.height, ...cur.guides.filter((g) => g.axis === 'h').map((g) => g.pos)];
        let bx: number | null = null, by: number | null = null;
        for (const edge of [nx, nx + d.startW / 2, nx + d.startW]) for (const t of xTargets) if (Math.abs(t - edge) <= tol && (bx === null || Math.abs(t - edge) < Math.abs(bx))) bx = t - edge;
        for (const edge of [ny, ny + d.startH / 2, ny + d.startH]) for (const t of yTargets) if (Math.abs(t - edge) <= tol && (by === null || Math.abs(t - edge) < Math.abs(by))) by = t - edge;
        if (bx !== null) nx += bx; if (by !== null) ny += by;
      }
      onPreviewDoc(updateLayer(docRef.current!, d.layerId, { x: nx, y: ny }));
      d.moved = true;
      return;
    }
    if (d.mode === 'handle') {
      const s: ProLayer = d.layerStart;
      const cx = s.x + s.width / 2, cy = s.y + s.height / 2;
      if (d.handle === 'rotate') {
        const a0 = Math.atan2(d.startDoc.y - cy, d.startDoc.x - cx) * 180 / Math.PI;
        const a1 = Math.atan2(p.y - cy, p.x - cx) * 180 / Math.PI;
        let rot = (s.rotation || 0) + (a1 - a0);
        if (e.shiftKey) rot = Math.round(rot / 15) * 15;
        onPreviewDoc(updateLayer(docRef.current!, d.layerId, { rotation: rot }));
        setAngleOverlay({ x: cx, y: cy, deg: rot });
        d.moved = true;
        return;
      }
      const h = String(d.handle);
      const dirX = h.includes('e') ? 1 : h.includes('w') ? -1 : 0;
      const dirY = h.includes('s') ? 1 : h.includes('n') ? -1 : 0;
      const inv = rad(-(s.rotation || 0)), ica = Math.cos(inv), isa = Math.sin(inv);
      const ldx = (p.x - d.startDoc.x) * ica - (p.y - d.startDoc.y) * isa;
      const ldy = (p.x - d.startDoc.x) * isa + (p.y - d.startDoc.y) * ica;
      let newW = dirX !== 0 ? Math.max(6, s.width + ldx * dirX) : s.width;
      let newH = dirY !== 0 ? Math.max(6, s.height + ldy * dirY) : s.height;
      if (e.shiftKey && dirX !== 0 && dirY !== 0) {
        const aspect = s.width / Math.max(1, s.height);
        if (newW / newH > aspect) newH = newW / aspect; else newW = newH * aspect;
      }
      const rot = rad(s.rotation || 0), ca = Math.cos(rot), sa = Math.sin(rot);
      const ax = -dirX * s.width / 2, ay = -dirY * s.height / 2;
      const awx = cx + ca * ax - sa * ay, awy = cy + sa * ax + ca * ay;
      const ncx = awx + ca * (dirX * newW / 2) - sa * (dirY * newH / 2);
      const ncy = awy + sa * (dirX * newW / 2) + ca * (dirY * newH / 2);
      onPreviewDoc(updateLayer(docRef.current!, d.layerId, { x: ncx - newW / 2, y: ncy - newH / 2, width: newW, height: newH }));
      d.moved = true;
      return;
    }
    if (d.mode === 'rotateTarget') {
      const ang = Math.atan2(p.y - d.center.y, p.x - d.center.x) * 180 / Math.PI;
      let delta = ang - d.startAngle;
      while (delta > 180) delta -= 360;
      while (delta < -180) delta += 360;
      delta *= d.dir;
      if (e.shiftKey) delta = Math.round(delta / 15) * 15;
      d.delta = delta; d.moved = Math.abs(delta) > 0.01;
      if (d.target === 'Layer') {
        d.finalRotation = d.startRotation + delta;
        if (d.preview) onPreviewDoc(updateLayer(docRef.current!, d.layerId, { rotation: d.finalRotation }));
      } else if (d.target === 'Path') {
        onPreviewDoc({ ...docRef.current!, paths: docRef.current!.paths.map((pp) => (pp.id === d.pathId ? { ...pp, points: rotatePoints(d.startPoints, d.center, delta) } : pp)) });
      }
      setAngleOverlay({ x: d.center.x, y: d.center.y, deg: delta });
      return;
    }
    if (d.mode === 'scaleTool') {
      const s: ProLayer = d.layerStart;
      let fx: number, fy: number;
      if (o.lockAspect !== false) {
        const factor = clamp(Math.hypot(p.x - d.center.x, p.y - d.center.y) / d.startDist, 0.05, 8);
        fx = fy = factor;
      } else {
        fx = clamp(1 + (p.x - d.startDoc.x) / Math.max(8, s.width), 0.05, 8);
        fy = clamp(1 + (p.y - d.startDoc.y) / Math.max(8, s.height), 0.05, 8);
      }
      const newW = Math.max(4, s.width * fx), newH = Math.max(4, s.height * fy);
      onPreviewDoc(updateLayer(docRef.current!, d.layerId, { x: d.center.x - newW / 2, y: d.center.y - newH / 2, width: newW, height: newH }));
      d.moved = true;
      return;
    }
    if (d.mode === 'shearTool' || d.mode === 'perspectiveTool') {
      const s: ProLayer = d.layerStart;
      d.curShearX = d.shearX + (p.x - d.startDoc.x) / Math.max(1, s.height);
      d.curShearY = d.mode === 'perspectiveTool' ? d.shearY + (p.y - d.startDoc.y) / Math.max(1, s.width) : d.shearY;
      d.moved = true;
      return;
    }
    if (d.mode === 'warp') {
      const dx = p.x - d.lastDoc.x, dy = p.y - d.lastDoc.y;
      if (Math.hypot(dx, dy) > 0.5 && d.moves.length < 240) d.moves.push({ x: d.lastDoc.x, y: d.lastDoc.y, dx, dy, radius: d.size, strength: d.strength });
      d.lastDoc = p;
      return;
    }
    if (d.mode === 'rectDraft') {
      let rect = normalizeRect(d.startDoc.x, d.startDoc.y, p.x, p.y);
      if (e.shiftKey && d.draftKind !== 'slice') { const side = Math.max(rect.w, rect.h); rect.w = side; rect.h = side; rect.x = p.x >= d.startDoc.x ? d.startDoc.x : d.startDoc.x - side; rect.y = p.y >= d.startDoc.y ? d.startDoc.y : d.startDoc.y - side; }
      d.currentRect = rect;
      setPreviewRect({ kind: d.draftKind === 'shape' ? 'shape' : d.draftKind, ...rect });
      return;
    }
    if (d.mode === 'ruler') {
      let dx = p.x - d.startDoc.x, dy = p.y - d.startDoc.y;
      if (e.shiftKey) { const len = Math.hypot(dx, dy); const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4); dx = Math.cos(a) * len; dy = Math.sin(a) * len; }
      setMeasure({ x1: d.startDoc.x, y1: d.startDoc.y, x2: d.startDoc.x + dx, y2: d.startDoc.y + dy });
      return;
    }
    if (d.mode === 'zoomDrag') {
      let rect = normalizeRect(d.startDoc.x, d.startDoc.y, p.x, p.y);
      if (e.shiftKey) { const side = Math.max(rect.w, rect.h); rect.w = side; rect.h = side; }
      d.currentRect = rect;
      setPreviewRect({ kind: 'zoom', ...rect });
      return;
    }
    if (d.mode === 'gradientDrag') {
      d.endDoc = p;
      setPreviewRect({ kind: 'line', x: d.startDoc.x, y: d.startDoc.y, w: p.x - d.startDoc.x, h: p.y - d.startDoc.y });
      return;
    }
    if (d.mode === 'freeformPen') {
      const last = d.points[d.points.length - 1];
      if (Math.hypot(p.x - last.x, p.y - last.y) > 2 / v.zoom) { d.points.push(p); updatePolyDraft({ points: [...d.points], kind: 'lasso' }); }
      return;
    }
    if (d.mode === 'pathDrag') {
      const dx = p.x - d.startDoc.x, dy = p.y - d.startDoc.y;
      if (Math.hypot(dx, dy) < 0.3) return;
      const curDoc = docRef.current!;
      const pts = d.kind === 'anchor'
        ? d.startPoints.map((pt: any, i: number) => (i === d.index ? { x: d.startPoints[i].x + dx, y: d.startPoints[i].y + dy } : pt))
        : d.startPoints.map((pt: any) => ({ x: pt.x + dx, y: pt.y + dy }));
      onPreviewDoc({ ...curDoc, paths: curDoc.paths.map((pp) => (pp.id === d.pathId ? { ...pp, points: pts } : pp)) });
      d.moved = true;
      return;
    }
  };

  // ---- Pointer up: finish the active gesture ----
  const onPointerUp = (e: RPointerEvent<HTMLDivElement>) => {
    const cur = docRef.current;
    const d = dragRef.current;
    if (!cur || !d) return;
    const p = clientToDoc(e.clientX, e.clientY);
    const o = optsRef.current, v = viewRef.current;
    if (d.mode === 'pan' || d.mode === 'rotateView') { dragRef.current = null; return; }
    if (d.mode === 'guide') {
      const dim = d.guide.axis === 'v' ? docRef.current!.width : docRef.current!.height;
      const pos = d.guide.pos;
      const valid = pos >= 0 && pos <= dim;
      if (!valid) {
        if (d.isNew) onPreviewDoc(d.startSnapshot);
        else {
          const guides = d.startSnapshot.guides.filter((g: any) => g.id !== d.guide.id);
          onPreviewDoc({ ...docRef.current!, guides });
          onPushHistory('Remove guide');
        }
      } else if (d.isNew && d.moved) onPushHistory('Add guide');
      else if (d.isNew) onPreviewDoc(d.startSnapshot);
      else if (d.moved) onPushHistory('Move guide');
      dragRef.current = null;
      return;
    }
    if (d.mode === 'crop') { dragRef.current = null; return; }
    if (d.mode === 'marquee') {
      const r: Rect = d.currentRect;
      if (r.w < 1.5 || r.h < 1.5) { setSelection(null); setPreviewRect(null); dragRef.current = null; return; }
      let x = Math.round(r.x), y = Math.round(r.y), w = Math.max(1, Math.round(r.w)), h = Math.max(1, Math.round(r.h));
      if (x + w > cur.width) w = cur.width - x; if (y + h > cur.height) h = cur.height - y;
      const sel = d.shape === 'ellipse' ? selectionFromEllipse(cur, x, y, w, h) : selectionFromRect(cur, x, y, w, h);
      commitSelectionCanvas(sel);
      setPreviewRect(null); dragRef.current = null;
      return;
    }
    if (d.mode === 'lasso' || d.mode === 'magnetic') {
      finishPolygon(d.points);
      dragRef.current = null;
      return;
    }
    if (d.mode === 'quickSelect') {
      let combined: HTMLCanvasElement | null;
      if (d.qmode === 'new' || !d.base) combined = d.maskCanvas;
      else combined = combineSelection(d.base, d.maskCanvas, d.qmode);
      if (combined && Number(o.feather) > 0) combined = featherSelection(combined, Number(o.feather));
      if (combined) setSelection(combined);
      clearOverlay(); dragRef.current = null;
      return;
    }
    if (d.mode === 'paint') {
      if (d.pending) { d.cancelled = true; clearOverlay(); dragRef.current = null; return; }
      d.lastDoc = d.tool === 'patch' ? p : d.lastDoc;
      finalizeStroke(d);
      setPreviewRect(null);
      return;
    }
    if (d.mode === 'moveLayer') {
      if (d.moved) onPushHistory('Move layer');
      dragRef.current = null; return;
    }
    if (d.mode === 'handle') {
      if (d.moved) onPushHistory('Free transform');
      setAngleOverlay(null); dragRef.current = null; return;
    }
    if (d.mode === 'rotateTarget') {
      if (d.moved) {
        if (d.target === 'Layer') { if (!d.preview) onPreviewDoc(updateLayer(docRef.current!, d.layerId, { rotation: d.finalRotation })); onPushHistory('Rotate layer'); }
        else if (d.target === 'Path') onPushHistory('Rotate path');
        else if (d.target === 'Selection' && selectionRef.current) {
          const rotSel = rotateSelectionCanvas(selectionRef.current, d.delta);
          setSelection(rotSel);
          onNotify(`Selection rotated ${Math.round(d.delta)}°.`, 'success');
        }
        const patch: Record<string, any> = { layerAngle: Math.round(d.target === 'Layer' ? d.finalRotation : d.delta) };
        onSetOpts(patch);
      }
      setAngleOverlay(null); dragRef.current = null; return;
    }
    if (d.mode === 'scaleTool') {
      if (d.moved) onPushHistory('Scale layer');
      dragRef.current = null; return;
    }
    if (d.mode === 'shearTool' || d.mode === 'perspectiveTool') {
      dragRef.current = null;
      if (d.moved) {
        const label = d.mode === 'shearTool' ? 'Shear layer' : 'Perspective transform';
        onSetOpts({ shearX: Math.round((d.curShearX || 0) * 100), shearY: Math.round((d.curShearY || 0) * 100) });
        // shearLayerPixels rasterizes non-raster layers and clamps extreme values.
        shearLayerPixels(docRef.current!, d.layerId, d.curShearX || 0, d.curShearY || 0).then((next) => { if (next !== docRef.current) onCommitDoc(next, label); });
      }
      return;
    }
    if (d.mode === 'warp') {
      dragRef.current = null;
      setWarpCursor(null);
      if (d.moves.length) warpLayerPixels(docRef.current!, d.layerId, d.moves).then((next) => { if (next !== docRef.current) onCommitDoc(next, 'Warp transform'); });
      return;
    }
    if (d.mode === 'rectDraft') {
      dragRef.current = null;
      setPreviewRect(null);
      let r: Rect = d.currentRect || { x: d.startDoc.x, y: d.startDoc.y, w: 0, h: 0 };
      r = { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.w), h: Math.round(r.h) };
      if (d.draftKind === 'slice') {
        if (r.w < 4 || r.h < 4) return;
        const x = clamp(r.x, 0, cur.width), y = clamp(r.y, 0, cur.height);
        const region: SliceRegion = { id: uid('slice'), x, y, w: Math.min(r.w, cur.width - x), h: Math.min(r.h, cur.height - y) };
        setSlices([...slicesRef.current, region]);
      } else if (d.draftKind === 'artboard') {
        if (r.w < 12 || r.h < 12) { onNotify('Drag a larger region to create an artboard.', 'info'); return; }
        onArtboard({ x: clamp(r.x, 0, cur.width), y: clamp(r.y, 0, cur.height), w: Math.min(r.w, cur.width), h: Math.min(r.h, cur.height) });
      } else {
        if (r.w < 3 && r.h < 3) r = { x: d.startDoc.x, y: d.startDoc.y, w: 180, h: 120 };
        else if (r.w < 3) r.w = 3; else if (r.h < 3) r.h = 3;
        createShapeFromRect(d.tool, r);
      }
      return;
    }
    if (d.mode === 'ruler') { dragRef.current = null; return; }
    if (d.mode === 'zoomDrag') {
      dragRef.current = null;
      setPreviewRect(null);
      const r: Rect = d.currentRect;
      if (r && r.w > 12 && r.h > 12) {
        const nz = clamp(Math.min(vpSize.w / r.w, vpSize.h / r.h) * 0.96, ZOOM_MIN / 100, ZOOM_MAX / 100);
        const rcx = r.x + r.w / 2, rcy = r.y + r.h / 2;
        setView({ ...v, zoom: nz, panX: -(rcx - cur.width / 2) * nz, panY: -(rcy - cur.height / 2) * nz });
      } else {
        const out = curToolOut(e);
        if (e.shiftKey) zoomAtClient(v.zoom * (out ? 1 / 1.6 : 1.6), e.clientX, e.clientY);
        else zoomAtClient(v.zoom * (out ? 1 / 1.5 : 1.5), e.clientX, e.clientY);
      }
      return;
    }
    if (d.mode === 'gradientDrag') {
      dragRef.current = null;
      setPreviewRect(null);
      if (Math.hypot(d.endDoc.x - d.startDoc.x, d.endDoc.y - d.startDoc.y) > 2) applyGradient(d.startDoc, d.endDoc);
      return;
    }
    if (d.mode === 'freeformPen') {
      dragRef.current = null;
      updatePolyDraft(null);
      const pts = d.points;
      if (pts.length < 2) return;
      const path = { id: uid('path'), name: `Path ${cur.paths.length + 1}`, points: pts.map((pt: any) => ({ x: Math.round(pt.x * 100) / 100, y: Math.round(pt.y * 100) / 100 })), closed: false, visible: true };
      onCommitDoc({ ...cur, paths: [...cur.paths, path], activePathId: path.id }, 'Create freeform path');
      if ((o.penMode || 'Path') === 'Selection' && pts.length >= 3) setSelection(selectionFromPolygon(cur, pts));
      return;
    }
    if (d.mode === 'pathDrag') {
      if (d.moved) onPushHistory(d.kind === 'anchor' ? 'Move path anchor' : 'Move path');
      dragRef.current = null; return;
    }
    dragRef.current = null;
  };

  const curToolOut = (e: RPointerEvent<HTMLDivElement>) => e.altKey || optsRef.current.zoomMode === 'out';

  const onPointerCancel = () => {
    const d = dragRef.current;
    if (d?.mode === 'paint') d.cancelled = true;
    clearOverlay(); setPreviewRect(null); setAngleOverlay(null); setWarpCursor(null); dragRef.current = null;
  };

  const onDoubleClick = (e: RMouseEvent<HTMLDivElement>) => {
    const cur = docRef.current; if (!cur) return;
    if ((e.target as HTMLElement).closest('.pro-text-editor')) return;
    const curTool = toolRef.current, b = baseToolId(curTool);
    if ((b === 'pen' || curTool === 'freeformPen') && penPathRef.current) { finishPenPath(penPathRef.current, true); return; }
    if ((b === 'lassoPolygon' || curTool === 'scissorsSelect') && polyDraftRef.current) { finishPolygon(polyDraftRef.current.points); return; }
    if (curTool === 'crop' || curTool === 'perspectiveCrop') { onApplyCrop(); return; }
    if (b === 'typeHorizontal') {
      const p = clientToDoc(e.clientX, e.clientY);
      const hit = findTextLayerAt(cur, p);
      if (hit) { onPreviewDoc({ ...cur, selectedLayerId: hit.id }); setTextEdit({ layerId: hit.id }); }
    }
  };

  const onContextMenu = (e: RMouseEvent<HTMLDivElement>) => {
    if (!docRef.current) return;
    if ((e.target as HTMLElement).closest('.pro-text-editor')) return;
    e.preventDefault();
    onCanvasContext(e.clientX, e.clientY, clientToDoc(e.clientX, e.clientY));
  };

  // ---- Enter / Escape for canvas drafts ----
  useEffect(() => {
    const isTyping = (t: EventTarget | null) => {
      const el = t as HTMLElement | null;
      return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return;
      if (e.key === 'Enter') {
        const curTool = toolRef.current, b = baseToolId(curTool);
        if ((b === 'lassoPolygon' || curTool === 'scissorsSelect') && polyDraftRef.current && polyDraftRef.current.points.length >= 3) {
          e.preventDefault(); finishPolygon(polyDraftRef.current.points); return;
        }
        if ((b === 'pen' || curTool === 'freeformPen') && penPathRef.current) {
          e.preventDefault(); finishPenPath(penPathRef.current, false); return;
        }
        if ((curTool === 'crop' || curTool === 'perspectiveCrop') && cropRectRef.current) {
          e.preventDefault(); onApplyCrop(); return;
        }
      }
      if (e.key === 'Escape') {
        if (polyDraftRef.current) updatePolyDraft(null);
        if (penPathRef.current) { penPathRef.current = null; setHoverDoc(null); }
        if (dragRef.current) {
          if (dragRef.current.mode === 'paint') dragRef.current.cancelled = true;
          clearOverlay(); setPreviewRect(null); setAngleOverlay(null); setWarpCursor(null);
          dragRef.current = null;
        }
      }
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [onApplyCrop, clearOverlay]);

  // ---- Render ----
  if (!doc) {
    return (
      <div className="pro-stage pro-stage-empty" ref={stageRef}>
        <div className="pro-empty-canvas">
          <strong>No document is open</strong>
          <span>Create a new document (Ctrl+N) or open a file (Ctrl+O) to start editing.</span>
        </div>
      </div>
    );
  }

  const zoom = view.zoom;
  const frameW = doc.width * zoom, frameH = doc.height * zoom;
  const scale = 1 / Math.max(0.01, zoom);
  const originX = vpSize.w / 2 + view.panX - frameW / 2;
  const originY = vpSize.h / 2 + view.panY - frameH / 2;
  const steps = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000];
  const rulerStep = steps.find((s) => s * zoom >= 46) || 50000;
  const hTicks: { x: number; label: number }[] = [];
  const vTicks: { y: number; label: number }[] = [];
  if (showRulers && Math.abs(view.rotation) < 0.01) {
    const startX = Math.floor((-originX / zoom) / rulerStep) * rulerStep;
    const endX = (vpSize.w - originX) / zoom;
    for (let x = startX; x <= endX; x += rulerStep) { const lx = originX + x * zoom; if (lx >= 0 && lx <= vpSize.w) hTicks.push({ x: lx, label: x }); }
    const startY = Math.floor((-originY / zoom) / rulerStep) * rulerStep;
    const endY = (vpSize.h - originY) / zoom;
    for (let y = startY; y <= endY; y += rulerStep) { const ly = originY + y * zoom; if (ly >= 0 && ly <= vpSize.h) vTicks.push({ y: ly, label: y }); }
  }

  const paintLike = ['brush', 'pencil', 'airbrush', 'ink', 'myPaintBrush', 'mixerBrush', 'eraser', 'bgEraser', 'cloneStamp', 'perspectiveClone', 'patternStamp', 'healBrush', 'spotHeal', 'colorReplace', 'historyBrush',
    'blurTool', 'sharpenTool', 'blurSharpen', 'smudgeTool', 'dodge', 'burn', 'dodgeBurn', 'sponge', 'patch', 'redEye', 'quickSelect', 'objectSelect', 'foregroundSelect', 'warpTransform'].includes(tool);
  const cursorCss = spaceDown ? 'grab' : tool === 'hand' ? 'grab' : tool === 'zoom' ? (opts.zoomMode === 'out' ? 'zoom-out' : 'zoom-in')
    : (tool === 'typeHorizontal' || tool === 'typeVertical') ? 'text' : tool === 'move' || tool === 'alignTool' ? 'move'
      : (paintLike && cursorScreen.inside) ? 'none' : (tool === 'rotateTool' || tool === 'scaleTool' || tool === 'shearTool' || tool === 'perspectiveTool' || tool === 'unifiedTransform' || tool === 'handleTransform') ? 'default' : 'crosshair';
  const brushRadiusPx = clamp((Number(opts.size) || 28) * zoom / 2, 2, 450);

  const guidesV = showGuides ? doc.guides.filter((g) => g.axis === 'v') : [];
  const guidesH = showGuides ? doc.guides.filter((g) => g.axis === 'h') : [];
  const sel = selection;

  // Active layer box + handles.
  const handles = activeLayer && activeLayer.type !== 'group' ? layerHandlePoints(activeLayer) : [];
  const cornerMap = Object.fromEntries(handles.map((h) => [h.name, h]));
  const layerCorners = ['nw', 'ne', 'se', 'sw'].map((n) => cornerMap[n]).filter(Boolean) as { name: string; x: number; y: number }[];
  const showHandles = !!activeLayer && activeLayer.type !== 'group' && ['move', 'unifiedTransform', 'handleTransform'].includes(tool) && opts.transformControls !== false;
  const knobPoint = activeLayer && activeLayer.type !== 'group' ? layerToDocPoint(activeLayer, activeLayer.width / 2, -30 * scale) : null;

  // Active path preview.
  let activePathD = '';
  if (activePath && activePath.points.length) {
    activePathD = activePath.points.map((pt, i) => `${i ? 'L' : 'M'}${pt.x} ${pt.y}`).join(' ') + (activePath.closed ? ' Z' : '');
  }
  const penBuilding = !!(activePath && penPathRef.current === activePath.id && !activePath.closed);
  const polyPts = polyDraft?.points || [];
  let polyD = '';
  if (polyDraft && polyPts.length) {
    polyD = polyPts.map((pt, i) => `${i ? 'L' : 'M'}${pt.x} ${pt.y}`).join(' ');
    if (hoverDoc && (polyDraft.kind === 'lasso' || polyDraft.kind === 'magnetic')) polyD += ` L${hoverDoc.x} ${hoverDoc.y}`;
  }
  let penHoverD = '';
  if (penBuilding && activePath && hoverDoc) {
    const lastPt = activePath.points[activePath.points.length - 1];
    penHoverD = `M${lastPt.x} ${lastPt.y} L${hoverDoc.x} ${hoverDoc.y}`;
    if (activePath.points.length >= 2) penHoverD += ` M${hoverDoc.x} ${hoverDoc.y} L${activePath.points[0].x} ${activePath.points[0].y}`;
  }

  let measureLabel = '';
  if (measure) {
    const dx = measure.x2 - measure.x1, dy = measure.y2 - measure.y1;
    const pxDist = Math.hypot(dx, dy);
    const unit = opts.rulerUnit || 'px';
    const res = doc.resolution || 72;
    const val = unit === 'in' ? pxDist / res : unit === 'cm' ? (pxDist / res) * 2.54 : unit === 'mm' ? (pxDist / res) * 25.4 : unit === '%' ? (pxDist / Math.max(1, doc.width)) * 100 : pxDist;
    const suffix = unit === '%' ? '%' : unit;
    const ang = Math.atan2(dy, dx) * 180 / Math.PI;
    measureLabel = `${val.toFixed(unit === 'px' ? 1 : 2)} ${suffix}  ∠ ${ang.toFixed(1)}°`;
  }

  const editingTextLayer = textEdit ? doc.layers.find((l) => l.id === textEdit.layerId && l.type === 'text') || null : null;
  const crop = cropRect;

  return (
    <div
      className={`pro-stage ${spaceDown ? 'pro-stage-panning' : ''}`}
      ref={stageRef}
      style={{ cursor: cursorCss }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onDoubleClick={onDoubleClick}
      onContextMenu={onContextMenu}
      data-tool={tool}
    >
      {/* Rulers */}
      {showRulers && (
        <>
          <div className="pro-ruler-h" data-ruler="h" title="Drag from the ruler to create a vertical guide">
            {hTicks.map((t) => (
              <div key={t.label} className="pro-tick-h" style={{ left: t.x }}><span>{t.label}</span></div>
            ))}
          </div>
          <div className="pro-ruler-v" data-ruler="v" title="Drag from the ruler to create a horizontal guide">
            {vTicks.map((t) => (
              <div key={t.label} className="pro-tick-v" style={{ top: t.y }}><span>{t.label}</span></div>
            ))}
          </div>
          <div className="pro-ruler-corner" />
        </>
      )}

      <div className="pro-canvas-center" ref={centerRef}>
        <div
          className="pro-frame"
          style={{ width: frameW, height: frameH, transform: `translate(${view.panX}px, ${view.panY}px) rotate(${view.rotation}deg)` }}
        >
          <div className="pro-checker" />
          <canvas ref={stageCanvasRef} width={doc.width} height={doc.height} className="pro-main-canvas" />
          {showGrid && <div className="pro-grid-overlay" style={{ backgroundSize: `${50 * zoom}px ${50 * zoom}px` }} />}
          <canvas ref={strokeOverlayRef} width={doc.width} height={doc.height} className="pro-stroke-overlay" />
          {props.quickMaskUrl && <img src={props.quickMaskUrl} alt="" className="pro-quickmask-overlay" draggable={false} />}

          {/* Guides */}
          {guidesV.map((g) => (
            <div key={g.id} className="pro-guide-v" data-guide-id={g.id} style={{ left: g.pos * zoom - 4 }} title="Drag to move guide. Drop outside the canvas to remove it."><i /></div>
          ))}
          {guidesH.map((g) => (
            <div key={g.id} className="pro-guide-h" data-guide-id={g.id} style={{ top: g.pos * zoom - 4 }} title="Drag to move guide. Drop outside the canvas to remove it."><i /></div>
          ))}

          {/* Slices */}
          {slices.map((s, i) => (
            <div key={s.id} className="pro-slice-box" style={{ left: s.x * zoom, top: s.y * zoom, width: s.w * zoom, height: s.h * zoom }}>
              <span>slice_${String(i + 1).padStart(2, '0')} · {s.w}×{s.h}</span>
            </div>
          ))}

          {/* Color sampler markers */}
          {samples.map((s, i) => (
            <div key={i} className="pro-sample-marker" style={{ left: s.x * zoom, top: s.y * zoom }} title={`Sample ${i + 1}: ${s.color} at ${s.x}, ${s.y}`}>
              <span style={{ background: s.color }} />{i + 1}
            </div>
          ))}

          {/* Clone source marker */}
          {cloneSource && ['cloneStamp', 'healBrush', 'perspectiveClone'].includes(tool) && (
            <div className="pro-clone-source" style={{ left: cloneSource.x * zoom, top: cloneSource.y * zoom }} title="Clone source point">+</div>
          )}

          {/* Crop overlay */}
          {crop && (tool === 'crop' || tool === 'perspectiveCrop') && (
            <div className="pro-crop-box" style={{ left: crop.x * zoom, top: crop.y * zoom, width: Math.max(1, crop.w * zoom), height: Math.max(1, crop.h * zoom) }}>
              <div className="pro-crop-thirds" />
              {['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((h) => (
                <div key={h} className={`pro-crop-handle pro-crop-${h}`} data-handle={h} />
              ))}
            </div>
          )}

          {/* Vector overlay */}
          <svg className="pro-svg-overlay" viewBox={`0 0 ${doc.width} ${doc.height}`} preserveAspectRatio="none" aria-hidden="true">
            {/* Active layer bounds + transform handles */}
            {activeLayer && activeLayer.type !== 'group' && showLayerBounds && layerCorners.length === 4 && (
              <polygon
                points={layerCorners.map((c) => `${c.x},${c.y}`).join(' ')}
                fill="none" stroke="#6fb3ff" strokeWidth={1} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" className="pro-layer-bounds"
              />
            )}
            {showHandles && handles.map((h) => (
              <g key={h.name}>
                <rect x={h.x - 4 * scale} y={h.y - 4 * scale} width={8 * scale} height={8 * scale} fill="#ffffff" stroke="#2b6cb0" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
              </g>
            ))}
            {showHandles && knobPoint && activeLayer && (
              <line
                x1={layerToDocPoint(activeLayer, activeLayer.width / 2, 0).x} y1={layerToDocPoint(activeLayer, activeLayer.width / 2, 0).y}
                x2={knobPoint.x} y2={knobPoint.y} stroke="#2b6cb0" strokeWidth={1} vectorEffect="non-scaling-stroke"
              />
            )}
            {showHandles && knobPoint && (
              <circle cx={knobPoint.x} cy={knobPoint.y} r={5 * scale} fill="#ffffff" stroke="#2b6cb0" strokeWidth={1.3} vectorEffect="non-scaling-stroke" />
            )}

            {/* Selection marching ants */}
            {sel && selectionPath && (
              <g className="pro-ants-group">
                <path d={selectionPath} fill="none" stroke="#000000" strokeWidth={1.8} vectorEffect="non-scaling-stroke" />
                <path d={selectionPath} fill="none" stroke="#ffffff" strokeWidth={1.2} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" className="pro-ants" />
              </g>
            )}

            {/* Active path */}
            {activePathD && (
              <g>
                <path d={activePathD} fill={activePath?.closed ? 'rgba(111,179,255,0.08)' : 'none'} stroke="#4da3ff" strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
                {activePath?.points.map((pt, i) => (
                  <rect key={i} x={pt.x - 3.5 * scale} y={pt.y - 3.5 * scale} width={7 * scale} height={7 * scale} fill={i === 0 ? '#4da3ff' : '#ffffff'} stroke="#1b5fa8" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                ))}
                {penHoverD && <path d={penHoverD} fill="none" stroke="#4da3ff" strokeWidth={1} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" opacity={0.75} />}
              </g>
            )}

            {/* Polygon / lasso draft */}
            {polyD && (
              <g>
                <path d={polyD} fill={polyPts.length >= 3 ? 'rgba(80,150,255,0.1)' : 'none'} stroke="#7ab8ff" strokeWidth={1.3} strokeDasharray="5 3" vectorEffect="non-scaling-stroke" />
                {polyPts.map((pt, i) => <circle key={i} cx={pt.x} cy={pt.y} r={2.5 * scale} fill="#ffffff" stroke="#2b6cb0" strokeWidth={1} vectorEffect="non-scaling-stroke" />)}
              </g>
            )}

            {/* Shape / selection / zoom / patch previews */}
            {previewRect && previewRect.kind === 'rect' && (
              <rect x={previewRect.x} y={previewRect.y} width={previewRect.w} height={previewRect.h} fill="rgba(80,150,255,0.08)" stroke="#000" strokeDasharray="5 4" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
            )}
            {previewRect && previewRect.kind === 'rect' && (
              <rect x={previewRect.x} y={previewRect.y} width={previewRect.w} height={previewRect.h} fill="none" stroke="#fff" strokeDasharray="5 4" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
            )}
            {previewRect && previewRect.kind === 'ellipse' && (
              <ellipse cx={previewRect.x + previewRect.w / 2} cy={previewRect.y + previewRect.h / 2} rx={previewRect.w / 2} ry={previewRect.h / 2} fill="rgba(80,150,255,0.08)" stroke="#000" strokeDasharray="5 4" strokeWidth={1.6} vectorEffect="non-scaling-stroke" />
            )}
            {previewRect && previewRect.kind === 'ellipse' && (
              <ellipse cx={previewRect.x + previewRect.w / 2} cy={previewRect.y + previewRect.h / 2} rx={previewRect.w / 2} ry={previewRect.h / 2} fill="none" stroke="#fff" strokeDasharray="5 4" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
            )}
            {previewRect && ['shape', 'slice', 'artboard', 'zoom', 'patch'].includes(previewRect.kind) && (
              <g>
                <rect x={previewRect.x} y={previewRect.y} width={Math.max(0, previewRect.w)} height={Math.max(0, previewRect.h)}
                  fill={previewRect.kind === 'shape' ? (opts.shapeFill || '#ff2333') + '44' : 'rgba(80,150,255,0.1)'} stroke={previewRect.kind === 'shape' ? (opts.shapeFill || '#ff4554') : '#6fb3ff'}
                  strokeDasharray={previewRect.kind === 'shape' ? undefined : '6 4'} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                {previewRect.kind === 'slice' && <text x={previewRect.x + 4 * scale} y={previewRect.y + 14 * scale} fill="#ffffff" fontSize={12 * scale} style={{ paintOrder: 'stroke', stroke: '#000', strokeWidth: 2 * scale }}>Slice {Math.round(previewRect.w)}×{Math.round(previewRect.h)}</text>}
                {previewRect.kind === 'patch' && <text x={previewRect.x + previewRect.w / 2} y={previewRect.y - 6 * scale} textAnchor="middle" fill="#ffffff" fontSize={11 * scale} style={{ paintOrder: 'stroke', stroke: '#000', strokeWidth: 2 * scale }}>Patch destination</text>}
              </g>
            )}
            {previewRect && previewRect.kind === 'line' && (
              <g>
                <line x1={previewRect.x} y1={previewRect.y} x2={previewRect.x + previewRect.w} y2={previewRect.y + previewRect.h} stroke="#000" strokeWidth={3} vectorEffect="non-scaling-stroke" />
                <line x1={previewRect.x} y1={previewRect.y} x2={previewRect.x + previewRect.w} y2={previewRect.y + previewRect.h} stroke="#ffffff" strokeWidth={1.5} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />
                <circle cx={previewRect.x} cy={previewRect.y} r={4 * scale} fill="#ffffff" stroke="#000" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                <circle cx={previewRect.x + previewRect.w} cy={previewRect.y + previewRect.h} r={4 * scale} fill="#ffffff" stroke="#000" strokeWidth={1} vectorEffect="non-scaling-stroke" />
              </g>
            )}

            {/* Ruler measurement */}
            {measure && (
              <g>
                <line x1={measure.x1} y1={measure.y1} x2={measure.x2} y2={measure.y2} stroke="#000" strokeWidth={3} vectorEffect="non-scaling-stroke" />
                <line x1={measure.x1} y1={measure.y1} x2={measure.x2} y2={measure.y2} stroke="#ffd23f" strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
                <circle cx={measure.x1} cy={measure.y1} r={3 * scale} fill="#ffd23f" />
                <circle cx={measure.x2} cy={measure.y2} r={3 * scale} fill="#ffd23f" />
                <text x={(measure.x1 + measure.x2) / 2} y={(measure.y1 + measure.y2) / 2 - 8 * scale} textAnchor="middle" fill="#ffffff" fontSize={12 * scale} fontWeight={600} style={{ paintOrder: 'stroke', stroke: '#000', strokeWidth: 3 * scale }}>{measureLabel}</text>
              </g>
            )}

            {/* Rotation guides + angle label */}
            {angleOverlay && (
              <g>
                {opts.rotateGuides !== 'None' && (
                  <>
                    <line x1={0} y1={angleOverlay.y} x2={doc.width} y2={angleOverlay.y} stroke="#4da3ff" strokeWidth={1} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
                    <line x1={angleOverlay.x} y1={0} x2={angleOverlay.x} y2={doc.height} stroke="#4da3ff" strokeWidth={1} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />
                    {opts.rotateGuides === 'Grid' && [0.25, 0.5, 0.75].map((f) => (
                      <g key={f}>
                        <line x1={doc.width * f} y1={0} x2={doc.width * f} y2={doc.height} stroke="#4da3ff" strokeWidth={0.7} vectorEffect="non-scaling-stroke" opacity={0.5} />
                        <line x1={0} y1={doc.height * f} x2={doc.width} y2={doc.height * f} stroke="#4da3ff" strokeWidth={0.7} vectorEffect="non-scaling-stroke" opacity={0.5} />
                      </g>
                    ))}
                  </>
                )}
                <text x={angleOverlay.x} y={angleOverlay.y - 16 * scale} textAnchor="middle" fill="#ffffff" fontSize={13 * scale} fontWeight={700} style={{ paintOrder: 'stroke', stroke: '#000', strokeWidth: 3 * scale }}>{Math.round(angleOverlay.deg)}°</text>
              </g>
            )}

            {/* Warp cursor */}
            {warpCursor && (
              <circle cx={warpCursor.x} cy={warpCursor.y} r={warpCursor.size / 2} fill="rgba(80,200,255,0.08)" stroke="#6fd3ff" strokeWidth={1.3} strokeDasharray="5 3" vectorEffect="non-scaling-stroke" />
            )}
          </svg>

          {/* Inline text editor */}
          {editingTextLayer && (
            <div
              className="pro-text-editor"
              style={{
                left: editingTextLayer.x * zoom, top: editingTextLayer.y * zoom,
                width: Math.max(160, editingTextLayer.width * zoom + 60), height: Math.max(40, editingTextLayer.height * zoom + 16),
                transform: `rotate(${editingTextLayer.rotation || 0}deg)`,
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <textarea
                autoFocus
                value={editingTextLayer.text || ''}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => onTextChange(editingTextLayer.id, e.target.value)}
                onBlur={onTextDone}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); onTextDone(); }
                }}
                style={{
                  fontFamily: `"${editingTextLayer.fontFamily || 'Arial'}", sans-serif`,
                  fontSize: Math.max(8, (editingTextLayer.fontSize || 48) * zoom),
                  fontWeight: editingTextLayer.fontWeight || 400,
                  fontStyle: editingTextLayer.italic ? 'italic' : 'normal',
                  color: editingTextLayer.color || '#ffffff',
                  textAlign: editingTextLayer.textAlign || 'left',
                  lineHeight: editingTextLayer.lineHeight || 1.2,
                  letterSpacing: `${(editingTextLayer.letterSpacing || 0) * zoom}px`,
                  textDecoration: editingTextLayer.underline ? 'underline' : 'none',
                }}
              />
              <div className="pro-text-editor-hint">Ctrl+Enter or Esc to finish</div>
            </div>
          )}
        </div>
      </div>

      {/* Brush-size cursor ring */}
      {paintLike && cursorScreen.inside && !spaceDown && (
        <div
          className="pro-brush-cursor"
          style={{ left: cursorScreen.x - brushRadiusPx, top: cursorScreen.y - brushRadiusPx, width: brushRadiusPx * 2, height: brushRadiusPx * 2 }}
        />
      )}
    </div>
  );
}
