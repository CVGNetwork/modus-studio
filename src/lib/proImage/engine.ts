// MODUS Professional Image Studio — shared layered image engine.
// Both the Photoshop-style and GIMP-style workspaces render and edit the same ProDoc model.

import { applyPixelEffect } from './pixelEffects';

export type ProBlendMode =
  | 'normal' | 'multiply' | 'screen' | 'overlay' | 'soft-light' | 'hard-light'
  | 'darken' | 'lighten' | 'difference' | 'exclusion' | 'color-dodge' | 'color-burn'
  | 'hue' | 'saturation' | 'color' | 'luminosity';

export const BLEND_MODES: { value: ProBlendMode; label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'screen', label: 'Screen' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'soft-light', label: 'Soft Light' },
  { value: 'hard-light', label: 'Hard Light' },
  { value: 'darken', label: 'Darken' },
  { value: 'lighten', label: 'Lighten' },
  { value: 'difference', label: 'Difference' },
  { value: 'exclusion', label: 'Exclusion' },
  { value: 'color-dodge', label: 'Color Dodge' },
  { value: 'color-burn', label: 'Color Burn' },
  { value: 'hue', label: 'Hue' },
  { value: 'saturation', label: 'Saturation' },
  { value: 'color', label: 'Color' },
  { value: 'luminosity', label: 'Luminosity' },
];

export const CANVAS_BLEND: Record<ProBlendMode, GlobalCompositeOperation> = {
  normal: 'source-over', multiply: 'multiply', screen: 'screen', overlay: 'overlay',
  'soft-light': 'soft-light', 'hard-light': 'hard-light', darken: 'darken', lighten: 'lighten',
  difference: 'difference', exclusion: 'exclusion', 'color-dodge': 'color-dodge', 'color-burn': 'color-burn',
  hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity',
};

export type ProLayerType = 'raster' | 'paint' | 'text' | 'shape' | 'group';
export type ProShapeKind = 'rect' | 'roundRect' | 'ellipse' | 'polygon' | 'line' | 'triangle' | 'star';

export type ProLayerEffects = {
  stroke?: { enabled: boolean; color: string; width: number };
  dropShadow?: { enabled: boolean; color: string; opacity: number; distance: number; blur: number; angle: number };
  outerGlow?: { enabled: boolean; color: string; opacity: number; blur: number };
  innerShadow?: { enabled: boolean; color: string; opacity: number; distance: number; blur: number; angle: number };
  innerGlow?: { enabled: boolean; color: string; opacity: number; blur: number };
  bevel?: { enabled: boolean; depth: number; size: number; angle: number; highlight: string; shadow: string };
};

export type ProLayer = {
  id: string;
  name: string;
  type: ProLayerType;
  visible: boolean;
  locked: boolean;
  opacity: number; // 0..1
  fillOpacity?: number; // 0..1
  blendMode: ProBlendMode;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number; // degrees
  parentId?: string | null;
  clipping?: boolean;
  lockPixels?: boolean;
  lockPosition?: boolean;
  lockAlpha?: boolean;
  // raster + paint + imported images
  src?: string | null;
  maskSrc?: string | null;
  maskEnabled?: boolean;
  // text
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  textAlign?: 'left' | 'center' | 'right';
  orientation?: 'horizontal' | 'vertical';
  lineHeight?: number;
  letterSpacing?: number;
  // shape
  shape?: ProShapeKind;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  radius?: number;
  sides?: number;
  // effects + expand state
  effects?: ProLayerEffects;
  expanded?: boolean;
};

export type ProPath = { id: string; name: string; points: { x: number; y: number }[]; closed: boolean; visible: boolean };
export type ProGuide = { id: string; axis: 'h' | 'v'; pos: number };
export type AlphaChannel = { id: string; name: string; src: string };
export type ViewState = { zoom: number; panX: number; panY: number; rotation: number };

export type ProDoc = {
  id: string;
  name: string;
  width: number;
  height: number;
  resolution: number;
  mode: 'RGB' | 'Grayscale';
  layers: ProLayer[];
  paths: ProPath[];
  guides: ProGuide[];
  alphaChannels: AlphaChannel[];
  selectedLayerId: string | null;
  activePathId?: string | null;
  createdAt: string;
  modifiedAt: string;
};

export const FONT_FAMILIES = ['Arial', 'Arial Black', 'Impact', 'Bahnschrift', 'Space Grotesk', 'Bebas Neue', 'Georgia', 'Times New Roman', 'Courier New', 'Verdana', 'Trebuchet MS'];
export const FONT_STYLES = [
  { label: 'Regular', weight: 400, italic: false },
  { label: 'Bold', weight: 700, italic: false },
  { label: 'Italic', weight: 400, italic: true },
  { label: 'Bold Italic', weight: 700, italic: true },
  { label: 'Black', weight: 900, italic: false },
];

let seq = 1;
export function uid(prefix = 'id'): string {
  seq = (seq + 1) % 1_000_000;
  return `${prefix}_${Date.now().toString(36)}_${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const rad = (deg: number) => (deg * Math.PI) / 180;

// Render quality shared with GIMP-style interpolation options.
export const renderSettings: { interpolation: 'Nearest' | 'Bilinear' | 'Bicubic' } = { interpolation: 'Bicubic' };
function applyRenderQuality(ctx: CanvasRenderingContext2D) {
  ctx.imageSmoothingEnabled = renderSettings.interpolation !== 'Nearest';
  ctx.imageSmoothingQuality = renderSettings.interpolation === 'Nearest' ? 'low' : renderSettings.interpolation === 'Bilinear' ? 'medium' : 'high';
}

// ---------- Image cache ----------
const imageCache = new Map<string, HTMLImageElement>();

export async function ensureImage(src?: string | null): Promise<HTMLImageElement | null> {
  if (!src) return null;
  const cached = imageCache.get(src);
  if (cached && cached.complete && cached.naturalWidth) return cached;
  if (cached) {
    await new Promise<void>((resolve) => {
      if (cached.complete) resolve();
      else { cached.onload = () => resolve(); cached.onerror = () => resolve(); }
    });
    return cached;
  }
  const img = new Image();
  img.decoding = 'async';
  img.src = src;
  try { await img.decode(); } catch {
    await new Promise<void>((resolve) => { img.onload = () => resolve(); img.onerror = () => resolve(); });
  }
  imageCache.set(src, img);
  if (imageCache.size > 260) {
    const first = imageCache.keys().next().value;
    if (first) imageCache.delete(first);
  }
  return img;
}

export async function preloadDocImages(doc: ProDoc): Promise<void> {
  const urls = new Set<string>();
  for (const l of doc.layers) {
    if (l.src) urls.add(l.src);
    if (l.maskSrc) urls.add(l.maskSrc);
  }
  for (const c of doc.alphaChannels || []) if (c.src) urls.add(c.src);
  await Promise.all([...urls].map((u) => ensureImage(u)));
}

function cachedImage(src?: string | null): HTMLImageElement | null {
  if (!src) return null;
  return imageCache.get(src) || null;
}

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function canvasDataURL(canvas: HTMLCanvasElement): string {
  return canvas.toDataURL('image/png');
}

export async function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png', quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The canvas could not be encoded.'))), type, quality);
  });
}

const transparentPng = (() => {
  let cached = '';
  return () => {
    if (cached) return cached;
    const c = makeCanvas(1, 1);
    cached = c.toDataURL('image/png');
    return cached;
  };
})();

export function solidDataURL(width: number, height: number, color: string | null): string {
  const c = makeCanvas(width, height);
  if (color) {
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, c.width, c.height);
  }
  return c.toDataURL('image/png');
}

// ---------- Document + layer factories ----------
export function createDocument(width: number, height: number, name = 'Untitled-1', opts: { background?: 'white' | 'transparent' | 'black' | 'fg'; fg?: string; resolution?: number; mode?: 'RGB' | 'Grayscale' } = {}): ProDoc {
  const w = Math.max(1, Math.round(width)), h = Math.max(1, Math.round(height));
  const ts = new Date().toISOString();
  const bgMode = opts.background || 'transparent';
  const color = bgMode === 'white' ? '#ffffff' : bgMode === 'black' ? '#000000' : bgMode === 'fg' ? (opts.fg || '#ffffff') : null;
  const layer: ProLayer = {
    id: uid('layer'), name: 'Layer 1', type: 'raster', visible: true, locked: false, opacity: 1, blendMode: 'normal',
    x: 0, y: 0, width: w, height: h, rotation: 0, parentId: null,
    src: color ? solidDataURL(w, h, color) : null,
  };
  return {
    id: uid('doc'), name, width: w, height: h, resolution: opts.resolution || 72, mode: opts.mode || 'RGB',
    layers: [layer], paths: [], guides: [], alphaChannels: [], selectedLayerId: layer.id, activePathId: null,
    createdAt: ts, modifiedAt: ts,
  };
}

export function createRasterLayer(name: string, width: number, height: number, opts: Partial<ProLayer> = {}): ProLayer {
  return {
    id: uid('layer'), name, type: 'raster', visible: true, locked: false, opacity: 1, blendMode: 'normal',
    x: 0, y: 0, width, height, rotation: 0, parentId: null, src: null, ...opts,
  };
}

export function createGroupLayer(name = 'Group', opts: Partial<ProLayer> = {}): ProLayer {
  return {
    id: uid('group'), name, type: 'group', visible: true, locked: false, opacity: 1, blendMode: 'normal',
    x: 0, y: 0, width: 0, height: 0, rotation: 0, parentId: null, expanded: true, ...opts,
  };
}

export function measureTextLayer(layer: ProLayer): { width: number; height: number } {
  try {
    const c = document.createElement('canvas');
    const ctx = c.getContext('2d')!;
    const size = Math.max(1, layer.fontSize || 48);
    ctx.font = `${layer.italic ? 'italic ' : ''}${layer.fontWeight || 400} ${size}px "${layer.fontFamily || 'Arial'}"`;
    try { (ctx as any).letterSpacing = `${layer.letterSpacing || 0}px`; } catch { /* optional */ }
    const lines = String(layer.text ?? 'Text').split('\n');
    const lh = layer.lineHeight || 1.2;
    if (layer.orientation === 'vertical') {
      const cols = lines.length;
      let maxLen = 1;
      for (const line of lines) maxLen = Math.max(maxLen, [...line].length);
      return { width: Math.ceil(cols * size * lh + 6), height: Math.ceil(maxLen * size * 1.08 + 8) };
    }
    let mx = 1;
    for (const line of lines) mx = Math.max(mx, ctx.measureText(line || ' ').width);
    return { width: Math.ceil(mx + 8), height: Math.ceil(Math.max(1, lines.length) * size * lh + 6) };
  } catch {
    return { width: Math.max(80, String(layer.text || 'Text').length * (layer.fontSize || 48) * 0.6), height: (layer.fontSize || 48) * 1.3 };
  }
}

export function createTextLayer(x: number, y: number, text = 'Your text', opts: Partial<ProLayer> = {}): ProLayer {
  const layer: ProLayer = {
    id: uid('text'), name: text.split('\n')[0].slice(0, 28) || 'Text', type: 'text', visible: true, locked: false, opacity: 1, blendMode: 'normal',
    x, y, width: 100, height: 100, rotation: 0, parentId: null, text, fontFamily: 'Arial', fontSize: 64, fontWeight: 700, italic: false,
    color: '#ffffff', textAlign: 'left', lineHeight: 1.15, letterSpacing: 0, ...opts,
  };
  const m = measureTextLayer(layer);
  layer.width = m.width; layer.height = m.height;
  return layer;
}

export function createShapeLayer(shape: ProShapeKind, x: number, y: number, width: number, height: number, opts: Partial<ProLayer> = {}): ProLayer {
  return {
    id: uid('shape'), name: shape === 'roundRect' ? 'Rounded Rectangle' : shape[0].toUpperCase() + shape.slice(1),
    type: 'shape', visible: true, locked: false, opacity: 1, blendMode: 'normal', x, y, width, height, rotation: 0, parentId: null,
    shape, fill: '#ff2333', stroke: '#ffffff', strokeWidth: 0, radius: 18, sides: 6, ...opts,
  };
}

export function findLayer(doc: ProDoc, id?: string | null): ProLayer | null {
  if (!id) return null;
  return doc.layers.find((l) => l.id === id) || null;
}

export function getChildren(doc: ProDoc, parentId?: string | null): ProLayer[] {
  return doc.layers.filter((l) => (l.parentId || null) === (parentId || null));
}

export function getDescendants(doc: ProDoc, parentId: string): ProLayer[] {
  const out: ProLayer[] = [];
  const walk = (pid: string) => {
    for (const l of doc.layers) if ((l.parentId || null) === pid) { out.push(l); if (l.type === 'group') walk(l.id); }
  };
  walk(parentId);
  return out;
}

export function touchDoc(doc: ProDoc): ProDoc {
  return { ...doc, modifiedAt: new Date().toISOString() };
}

export function updateLayer(doc: ProDoc, id: string, patch: Partial<ProLayer>): ProDoc {
  return touchDoc({ ...doc, layers: doc.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) });
}

export function addLayer(doc: ProDoc, layer: ProLayer, select = true): ProDoc {
  return touchDoc({ ...doc, layers: [...doc.layers, layer], selectedLayerId: select ? layer.id : doc.selectedLayerId });
}

export function removeLayers(doc: ProDoc, ids: string[]): ProDoc {
  const all = new Set<string>(ids);
  for (const id of ids) for (const d of getDescendants(doc, id)) all.add(d.id);
  const layers = doc.layers.filter((l) => !all.has(l.id));
  let selected = doc.selectedLayerId;
  if (selected && all.has(selected)) selected = layers.length ? layers[layers.length - 1].id : null;
  return touchDoc({ ...doc, layers, selectedLayerId: selected });
}

export function duplicateLayer(doc: ProDoc, id: string): { doc: ProDoc; id: string | null } {
  const src = findLayer(doc, id);
  if (!src) return { doc, id: null };
  const copy: ProLayer = { ...clone(src), id: uid(src.type === 'group' ? 'group' : 'layer'), name: `${src.name} copy` };
  const layers = [...doc.layers];
  const idx = layers.findIndex((l) => l.id === id);
  layers.splice(idx + 1, 0, copy);
  return { doc: touchDoc({ ...doc, layers, selectedLayerId: copy.id }), id: copy.id };
}

/** Move a layer above or below a sibling, or into a group. Keeps the same parent group unless dropped inside another group. */
export function moveLayer(doc: ProDoc, layerId: string, targetId: string, position: 'above' | 'below' | 'inside'): ProDoc {
  if (layerId === targetId) return doc;
  const layer = findLayer(doc, layerId), target = findLayer(doc, targetId);
  if (!layer || !target) return doc;
  // Cannot move a group into itself or its own child.
  if (layer.type === 'group' && (target.id === layer.id || getDescendants(doc, layer.id).some((d) => d.id === target.id))) return doc;
  let parentId: string | null = target.parentId || null;
  let layers = doc.layers.filter((l) => l.id !== layerId);
  const moving: ProLayer = position === 'inside' ? { ...layer, parentId: target.id } : { ...layer, parentId };
  if (position === 'inside') {
    const tidx = layers.findIndex((l) => l.id === targetId);
    let insert = tidx + 1;
    while (insert < layers.length && layers[insert].parentId === targetId) insert++;
    layers.splice(insert, 0, moving);
    layers = layers.map((l) => (l.id === targetId && l.type === 'group' ? { ...l, expanded: true } : l));
  } else {
    const tidx = layers.findIndex((l) => l.id === targetId);
    const insert = position === 'below' ? tidx : tidx + 1;
    layers.splice(Math.max(0, insert), 0, moving);
  }
  return touchDoc({ ...doc, layers });
}

export function reorderWithinParent(doc: ProDoc, layerId: string, direction: 'up' | 'down'): ProDoc {
  const layer = findLayer(doc, layerId);
  if (!layer) return doc;
  const sibs = doc.layers.filter((l) => (l.parentId || null) === (layer.parentId || null));
  const i = sibs.findIndex((l) => l.id === layerId);
  const j = direction === 'up' ? i + 1 : i - 1; // array is bottom -> top
  if (j < 0 || j >= sibs.length) return doc;
  const other = sibs[j];
  return moveLayer(doc, layerId, other.id, direction === 'up' ? 'above' : 'below');
}

export function newLayerName(doc: ProDoc, base = 'Layer'): string {
  let n = doc.layers.filter((l) => l.name.startsWith(base)).length + 1;
  while (doc.layers.some((l) => l.name === `${base} ${n}`)) n++;
  return `${base} ${n}`;
}

// ---------- Layer rendering ----------
function shapePath(ctx: CanvasRenderingContext2D, layer: ProLayer, w: number, h: number) {
  const shape = layer.shape || 'rect';
  ctx.beginPath();
  if (shape === 'ellipse') {
    ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else if (shape === 'roundRect') {
    const r = Math.min(layer.radius ?? 18, w / 2, h / 2);
    ctx.roundRect(0, 0, w, h, r);
  } else if (shape === 'triangle') {
    ctx.moveTo(w / 2, 0); ctx.lineTo(w, h); ctx.lineTo(0, h); ctx.closePath();
  } else if (shape === 'polygon' || shape === 'star') {
    const sides = Math.max(3, Math.round(layer.sides || (shape === 'star' ? 5 : 6)));
    const cx = w / 2, cy = h / 2;
    if (shape === 'star') {
      for (let i = 0; i < sides * 2; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / sides;
        const rr = i % 2 === 0 ? 0.5 : 0.22;
        const px = cx + Math.cos(a) * w * rr, py = cy + Math.sin(a) * h * rr;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
    } else {
      for (let i = 0; i < sides; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / sides;
        const px = cx + Math.cos(a) * w / 2, py = cy + Math.sin(a) * h / 2;
        if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.closePath();
    }
  } else if (shape === 'line') {
    ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2);
  } else {
    ctx.rect(0, 0, w, h);
  }
}

function drawLayerShape(ctx: CanvasRenderingContext2D, layer: ProLayer) {
  const w = layer.width, h = layer.height;
  ctx.save();
  shapePath(ctx, layer, w, h);
  if (layer.shape === 'line') {
    ctx.strokeStyle = layer.stroke || layer.fill || '#ffffff';
    ctx.lineWidth = Math.max(1, layer.strokeWidth || 2);
    ctx.stroke();
  } else {
    if (layer.fill && layer.fill !== 'transparent') { ctx.fillStyle = layer.fill; ctx.fill(); }
    if (layer.strokeWidth && layer.strokeWidth > 0 && layer.stroke) {
      ctx.strokeStyle = layer.stroke; ctx.lineWidth = layer.strokeWidth; ctx.lineJoin = 'round'; ctx.stroke();
    }
  }
  ctx.restore();
}

function drawLayerText(ctx: CanvasRenderingContext2D, layer: ProLayer) {
  const size = Math.max(1, layer.fontSize || 48);
  const lh = layer.lineHeight || 1.2;
  const lines = String(layer.text ?? '').split('\n');
  ctx.save();
  ctx.font = `${layer.italic ? 'italic ' : ''}${layer.fontWeight || 400} ${size}px "${layer.fontFamily || 'Arial'}"`;
  ctx.textBaseline = 'top';
  ctx.fillStyle = layer.color || '#ffffff';
  try { (ctx as any).letterSpacing = `${layer.letterSpacing || 0}px`; } catch { /* optional */ }
  if (layer.orientation === 'vertical') {
    lines.forEach((line, col) => {
      const chars = [...line];
      const colX = col * size * lh;
      chars.forEach((ch, row) => {
        const cw = ctx.measureText(ch).width;
        const x = layer.textAlign === 'center' ? colX + (size - cw) / 2 : layer.textAlign === 'right' ? colX + size - cw : colX;
        ctx.fillText(ch, x, row * size * 1.08);
      });
    });
    ctx.restore();
    return;
  }
  lines.forEach((line, i) => {
    const lw = ctx.measureText(line || ' ').width;
    let x = 0;
    if (layer.textAlign === 'center') x = (layer.width - lw) / 2;
    else if (layer.textAlign === 'right') x = layer.width - lw;
    const y = i * size * lh;
    ctx.fillText(line, x, y);
    if (layer.underline) {
      ctx.strokeStyle = layer.color || '#ffffff';
      ctx.lineWidth = Math.max(1, size * 0.05);
      ctx.beginPath(); ctx.moveTo(x, y + size * 0.98); ctx.lineTo(x + lw, y + size * 0.98); ctx.stroke();
    }
  });
  ctx.restore();
}

function applyLayerEffects(canvas: HTMLCanvasElement, layer: ProLayer) {
  const fx = layer.effects;
  if (!fx) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width, h = canvas.height;
  const run = (id: string, params: Record<string, any>) => {
    try {
      const image = ctx.getImageData(0, 0, w, h);
      const out = applyPixelEffect(image, 'filter', id, params);
      ctx.putImageData(out, 0, 0);
    } catch { /* skip an unsupported effect */ }
  };
  if (fx.stroke?.enabled) run('stroke', { width: fx.stroke.width, opacity: 100, color: fx.stroke.color });
  if (fx.dropShadow?.enabled) run('drop_shadow', {
    dx: Math.round(Math.cos(rad(fx.dropShadow.angle)) * fx.dropShadow.distance),
    dy: Math.round(Math.sin(rad(fx.dropShadow.angle)) * fx.dropShadow.distance),
    blur: fx.dropShadow.blur, opacity: fx.dropShadow.opacity * 100, color: fx.dropShadow.color,
  });
  if (fx.outerGlow?.enabled) run('outer_glow', { blur: fx.outerGlow.blur, opacity: fx.outerGlow.opacity * 100, spread: 0, color: fx.outerGlow.color });
  if (fx.innerShadow?.enabled) run('inner_shadow', {
    dx: Math.round(Math.cos(rad(fx.innerShadow.angle)) * fx.innerShadow.distance),
    dy: Math.round(Math.sin(rad(fx.innerShadow.angle)) * fx.innerShadow.distance),
    blur: fx.innerShadow.blur, opacity: fx.innerShadow.opacity * 100, color: fx.innerShadow.color,
  });
  if (fx.innerGlow?.enabled) run('inner_glow', { blur: fx.innerGlow.blur, opacity: fx.innerGlow.opacity * 100, color: fx.innerGlow.color });
  if (fx.bevel?.enabled) run('bevel_emboss', { depth: fx.bevel.depth, size: fx.bevel.size, angle: fx.bevel.angle, highlight: fx.bevel.highlight, shadow: fx.bevel.shadow });
}

/** Render one layer's content (without blending into siblings) onto a full document-size transparent canvas. */
export async function renderLayerContent(layer: ProLayer, doc: ProDoc): Promise<HTMLCanvasElement> {
  const out = makeCanvas(doc.width, doc.height);
  const ctx = out.getContext('2d')!;
  if (layer.type === 'group') {
    const children = getChildren(doc, layer.id);
    const groupCanvas = makeCanvas(doc.width, doc.height);
    const gctx = groupCanvas.getContext('2d')!;
    await renderSiblingList(doc, children, gctx);
    // Groups use their own opacity/blend/mask at composite time; bake children together here.
    ctx.drawImage(groupCanvas, 0, 0);
  } else if (layer.type === 'text') {
    const centerX = layer.x + layer.width / 2, centerY = layer.y + layer.height / 2;
    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate(rad(layer.rotation || 0));
    ctx.translate(-layer.width / 2, -layer.height / 2);
    drawLayerText(ctx, layer);
    ctx.restore();
  } else if (layer.type === 'shape') {
    const centerX = layer.x + layer.width / 2, centerY = layer.y + layer.height / 2;
    ctx.save();
    ctx.translate(centerX, centerY);
    ctx.rotate(rad(layer.rotation || 0));
    ctx.translate(-layer.width / 2, -layer.height / 2);
    drawLayerShape(ctx, layer);
    ctx.restore();
  } else {
    const img = cachedImage(layer.src);
    if (img && img.naturalWidth > 0) {
      const centerX = layer.x + layer.width / 2, centerY = layer.y + layer.height / 2;
      applyRenderQuality(ctx);
      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.rotate(rad(layer.rotation || 0));
      ctx.drawImage(img, -layer.width / 2, -layer.height / 2, layer.width, layer.height);
      ctx.restore();
    }
  }

  if (layer.maskEnabled !== false && layer.maskSrc) {
    const mask = cachedImage(layer.maskSrc);
    if (mask) {
      ctx.save();
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(mask, 0, 0, doc.width, doc.height);
      ctx.restore();
    }
  }
  const fillOpacity = layer.fillOpacity === undefined ? 1 : clamp(layer.fillOpacity, 0, 1);
  if (fillOpacity < 0.999) {
    ctx.save();
    ctx.globalCompositeOperation = 'destination-in';
    ctx.globalAlpha = fillOpacity;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, doc.width, doc.height);
    ctx.restore();
  }
  if (layer.effects) applyLayerEffects(out, layer);
  return out;
}

/** Render a single layer for previews/thumbnails. */
export async function renderLayerPreview(layer: ProLayer, doc: ProDoc): Promise<HTMLCanvasElement> {
  await preloadDocImages(doc);
  return renderLayerContent(layer, doc);
}

async function renderSiblingList(doc: ProDoc, list: ProLayer[], destCtx: CanvasRenderingContext2D) {
  let baseCanvas: HTMLCanvasElement | null = null;
  for (const layer of list) {
    if (!layer.visible) continue;
    const content = await renderLayerContent(layer, doc);
    let layerCanvas = content;
    if (layer.clipping && baseCanvas) {
      const clipped = makeCanvas(doc.width, doc.height);
      const cctx = clipped.getContext('2d')!;
      cctx.drawImage(content, 0, 0);
      cctx.globalCompositeOperation = 'destination-in';
      cctx.drawImage(baseCanvas, 0, 0);
      layerCanvas = clipped;
    }
    const hasEffects = layer.effects && Object.values(layer.effects).some((e: any) => e?.enabled);
    if (!layer.clipping) baseCanvas = hasEffects || layer.maskSrc ? content : layerCanvas;
    destCtx.save();
    destCtx.globalAlpha = clamp(layer.opacity ?? 1, 0, 1);
    destCtx.globalCompositeOperation = CANVAS_BLEND[layer.blendMode] || 'source-over';
    destCtx.drawImage(layerCanvas, 0, 0);
    destCtx.restore();
  }
}

export type RenderOptions = { viewChannel?: 'RGB' | 'red' | 'green' | 'blue' | 'alpha' | string | null };

/** Composite a document to a canvas at document resolution. */
export async function renderComposite(doc: ProDoc, target?: HTMLCanvasElement, opts: RenderOptions = {}): Promise<HTMLCanvasElement> {
  const canvas = target || makeCanvas(doc.width, doc.height);
  if (canvas.width !== doc.width) canvas.width = doc.width;
  if (canvas.height !== doc.height) canvas.height = doc.height;
  await preloadDocImages(doc);
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const roots = getChildren(doc, null);
  await renderSiblingList(doc, roots, ctx);
  if (opts.viewChannel && opts.viewChannel !== 'RGB') {
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data, ch = opts.viewChannel;
    for (let i = 0; i < d.length; i += 4) {
      const v = ch === 'red' ? d[i] : ch === 'green' ? d[i + 1] : ch === 'blue' ? d[i + 2] : d[i + 3];
      d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
  }
  if (doc.mode === 'Grayscale') {
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      d[i] = v; d[i + 1] = v; d[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);
  }
  return canvas;
}

export async function renderDocDataURL(doc: ProDoc, opts: RenderOptions = {}): Promise<string> {
  const c = await renderComposite(doc, undefined, opts);
  return c.toDataURL('image/png');
}

// ---------- Rasterizing, merging, transforming ----------
export async function rasterizeLayerInDoc(doc: ProDoc, id: string): Promise<ProDoc> {
  const layer = findLayer(doc, id);
  if (!layer || layer.type === 'raster' || layer.type === 'paint') return doc;
  const canvas = await renderLayerContent(layer, doc);
  // renderLayerContent applies masks/effects; bake them now.
  const src = canvasDataURL(canvas);
  const raster: ProLayer = {
    ...layer, type: 'raster', src, x: 0, y: 0, width: doc.width, height: doc.height, rotation: 0,
    maskSrc: null, maskEnabled: false, effects: {}, shape: undefined, fill: undefined, stroke: undefined,
    text: undefined, fontFamily: undefined, fontSize: undefined, color: undefined,
  };
  return touchDoc({ ...doc, layers: doc.layers.map((l) => (l.id === id ? raster : l)) });
}

/** Render selected layer (or group) into a flat raster layer covering the given document bounds. */
export async function mergeLayersToRaster(doc: ProDoc, ids: string[], name = 'Merged'): Promise<{ doc: ProDoc; id: string }> {
  await preloadDocImages(doc);
  const canvas = makeCanvas(doc.width, doc.height);
  const ctx = canvas.getContext('2d')!;
  const layers = doc.layers.filter((l) => ids.includes(l.id));
  await renderSiblingList(doc, layers, ctx);
  const merged = createRasterLayer(name, doc.width, doc.height, { src: canvasDataURL(canvas) });
  const firstIdx = Math.min(...ids.map((id) => doc.layers.findIndex((l) => l.id === id)).filter((i) => i >= 0));
  const all = new Set<string>(ids);
  for (const id of ids) for (const d of getDescendants(doc, id)) all.add(d.id);
  const nextLayers = doc.layers.filter((l) => !all.has(l.id));
  nextLayers.splice(Math.min(firstIdx, nextLayers.length), 0, merged);
  return { doc: touchDoc({ ...doc, layers: nextLayers, selectedLayerId: merged.id }), id: merged.id };
}

export function flattenDoc(doc: ProDoc): ProDoc {
  const single = doc.layers.length === 1 && doc.layers[0].type === 'raster' && doc.layers[0].parentId == null && !doc.layers[0].maskSrc;
  if (single) return doc;
  // Returns synchronously with a fresh doc shell; use flattenDocAsync for real pixels.
  return doc;
}

export async function flattenDocAsync(doc: ProDoc): Promise<ProDoc> {
  const canvas = await renderComposite(doc);
  const layer: ProLayer = {
    id: uid('layer'), name: 'Background', type: 'raster', visible: true, locked: false, opacity: 1, blendMode: 'normal',
    x: 0, y: 0, width: doc.width, height: doc.height, rotation: 0, parentId: null, src: canvasDataURL(canvas),
  };
  return touchDoc({ ...doc, layers: [layer], selectedLayerId: layer.id, alphaChannels: doc.alphaChannels || [] });
}

export async function resizeDocument(doc: ProDoc, newW: number, newH: number): Promise<ProDoc> {
  const W = Math.max(1, Math.round(newW)), H = Math.max(1, Math.round(newH));
  const sx = W / doc.width, sy = H / doc.height;
  await preloadDocImages(doc);
  const layers: ProLayer[] = [];
  for (const l of doc.layers) {
    const copy: ProLayer = { ...clone(l), x: l.x * sx, y: l.y * sy, width: l.width * sx, height: l.height * sy };
    if ((l.type === 'raster' || l.type === 'paint') && l.src) {
      const img = cachedImage(l.src);
      if (img) {
        const c = makeCanvas(Math.max(1, Math.round(l.width * sx)), Math.max(1, Math.round(l.height * sy)));
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
        copy.src = canvasDataURL(c);
        copy.x = l.x * sx; copy.y = l.y * sy; copy.width = c.width; copy.height = c.height;
      }
    }
    if (l.type === 'text' && l.fontSize) copy.fontSize = Math.max(1, l.fontSize * Math.min(sx, sy));
    if (l.type === 'shape' && l.strokeWidth) copy.strokeWidth = l.strokeWidth * Math.min(sx, sy);
    layers.push(copy);
  }
  return touchDoc({ ...doc, width: W, height: H, layers, guides: doc.guides.map((g) => ({ ...g, pos: g.axis === 'h' ? g.pos * sy : g.pos * sx })) });
}

export type CanvasAnchor = 'top-left' | 'top' | 'top-right' | 'left' | 'center' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';
export async function resizeCanvasDoc(doc: ProDoc, newW: number, newH: number, anchor: CanvasAnchor = 'center'): Promise<ProDoc> {
  const W = Math.max(1, Math.round(newW)), H = Math.max(1, Math.round(newH));
  const hx = anchor.includes('left') ? 0 : anchor.includes('right') ? 1 : 0.5;
  const hy = anchor.includes('top') ? 0 : anchor.includes('bottom') ? 1 : 0.5;
  const dx = (W - doc.width) * hx;
  const dy = (H - doc.height) * hy;
  await preloadDocImages(doc);
  const layers: ProLayer[] = [];
  for (const l of doc.layers) {
    const copy: ProLayer = { ...clone(l), x: l.x + dx, y: l.y + dy };
    if (l.maskSrc) copy.maskSrc = await repositionMask(l.maskSrc, doc.width, doc.height, W, H, dx, dy);
    layers.push(copy);
  }
  return touchDoc({
    ...doc, width: W, height: H, layers,
    guides: doc.guides.map((g) => ({ ...g, pos: g.pos + (g.axis === 'h' ? dy : dx) })).filter((g) => g.pos >= 0 && g.pos <= (g.axis === 'h' ? H : W)),
  });
}

async function repositionMask(src: string, oldW: number, oldH: number, newW: number, newH: number, dx: number, dy: number): Promise<string> {
  const img = await ensureImage(src);
  const c = makeCanvas(newW, newH);
  if (img) c.getContext('2d')!.drawImage(img, dx, dy, oldW, oldH);
  return canvasDataURL(c);
}

export async function cropDocument(doc: ProDoc, rect: { x: number; y: number; w: number; h: number }, deleteCropped = false): Promise<{ doc: ProDoc; rect: { x: number; y: number; w: number; h: number } }> {
  const x = Math.max(0, Math.round(rect.x)), y = Math.max(0, Math.round(rect.y));
  const w = Math.max(1, Math.min(doc.width - x, Math.round(rect.w)));
  const h = Math.max(1, Math.min(doc.height - y, Math.round(rect.h)));
  const crop = { x, y, w, h };
  await preloadDocImages(doc);
  const layers: ProLayer[] = [];
  for (const l of doc.layers) {
    const copy: ProLayer = { ...clone(l), x: l.x - x, y: l.y - y };
    if (l.maskSrc) {
      const img = cachedImage(l.maskSrc);
      const c = makeCanvas(w, h);
      if (img) c.getContext('2d')!.drawImage(img, -x, -y, doc.width, doc.height);
      copy.maskSrc = canvasDataURL(c);
    }
    if (deleteCropped && (l.type === 'raster' || l.type === 'paint') && l.src) {
      const img = cachedImage(l.src);
      const full = makeCanvas(doc.width, doc.height);
      if (img) {
        const fctx = full.getContext('2d')!;
        fctx.save();
        fctx.translate(l.x + l.width / 2, l.y + l.height / 2);
        fctx.rotate(rad(l.rotation || 0));
        fctx.drawImage(img, -l.width / 2, -l.height / 2, l.width, l.height);
        fctx.restore();
      }
      const c = makeCanvas(w, h);
      c.getContext('2d')!.drawImage(full, -x, -y);
      copy.src = canvasDataURL(c);
      copy.x = 0; copy.y = 0; copy.width = w; copy.height = h; copy.rotation = 0;
    }
    layers.push(copy);
  }
  return {
    doc: touchDoc({
      ...doc, width: w, height: h, layers,
      paths: doc.paths.map((p) => ({ ...p, points: p.points.map((pt) => ({ x: pt.x - x, y: pt.y - y })) })),
      guides: doc.guides.map((g) => ({ ...g, pos: g.pos - (g.axis === 'h' ? y : x) })).filter((g) => g.pos >= 0 && g.pos <= (g.axis === 'h' ? h : w)),
    }),
    rect: crop,
  };
}

export async function rotateDocument(doc: ProDoc, degrees: 90 | 180 | 270 | -90 | -180 | -270): Promise<ProDoc> {
  const d = ((degrees % 360) + 360) % 360;
  if (d === 0) return doc;
  const oldW = doc.width, oldH = doc.height;
  const newW = d === 180 ? oldW : oldH, newH = d === 180 ? oldH : oldW;
  await preloadDocImages(doc);
  const cx = oldW / 2, cy = oldH / 2, ncx = newW / 2, ncy = newH / 2;
  const a = rad(d), ca = Math.cos(a), sa = Math.sin(a);
  const rotatePoint = (px: number, py: number) => {
    const dx = px - cx, dy = py - cy;
    return { x: ncx + dx * ca - dy * sa, y: ncy + dx * sa + dy * ca };
  };
  const rotateFull = (srcImg: HTMLCanvasElement | HTMLImageElement | null, sw: number, sh: number): string => {
    const c = makeCanvas(newW, newH);
    const ctx = c.getContext('2d')!;
    ctx.translate(newW / 2, newH / 2); ctx.rotate(a); ctx.translate(-oldW / 2, -oldH / 2);
    if (srcImg) ctx.drawImage(srcImg, 0, 0, sw, sh);
    return canvasDataURL(c);
  };
  const layers: ProLayer[] = [];
  for (const l of doc.layers) {
    const copy: ProLayer = clone(l);
    if (l.type === 'raster' || l.type === 'paint') {
      const img = cachedImage(l.src);
      const pre = makeCanvas(oldW, oldH);
      if (img) {
        const pctx = pre.getContext('2d')!;
        pctx.save();
        pctx.translate(l.x + l.width / 2, l.y + l.height / 2);
        pctx.rotate(rad(l.rotation || 0));
        pctx.drawImage(img, -l.width / 2, -l.height / 2, l.width, l.height);
        pctx.restore();
      }
      // rotateFull draws to newW×newH; use a dedicated rotating canvas from the pre-rendered layer instead.
      const c = makeCanvas(newW, newH);
      const ctx = c.getContext('2d')!;
      ctx.translate(newW / 2, newH / 2); ctx.rotate(a); ctx.translate(-oldW / 2, -oldH / 2);
      ctx.drawImage(pre, 0, 0);
      copy.src = canvasDataURL(c);
      copy.x = 0; copy.y = 0; copy.width = newW; copy.height = newH; copy.rotation = 0;
      if (l.maskSrc) {
        const mimg = cachedImage(l.maskSrc);
        copy.maskSrc = rotateFull(mimg ? mimg : null, oldW, oldH);
      }
    } else {
      if (l.type !== 'group') {
        const c = rotatePoint(l.x + l.width / 2, l.y + l.height / 2);
        copy.x = c.x - l.width / 2; copy.y = c.y - l.height / 2;
        copy.rotation = (((l.rotation || 0) + d) % 360 + 360) % 360;
        if (l.maskSrc) {
          const mimg = cachedImage(l.maskSrc);
          copy.maskSrc = rotateFull(mimg || null, oldW, oldH);
        }
      }
    }
    layers.push(copy);
  }
  return touchDoc({ ...doc, width: newW, height: newH, layers, paths: doc.paths.map((p) => ({ ...p, points: p.points.map((pt) => rotatePoint(pt.x, pt.y)) })) });
}

export async function trimTransparent(doc: ProDoc): Promise<{ doc: ProDoc; rect: { x: number; y: number; w: number; h: number } | null }> {
  const canvas = await renderComposite(doc);
  const data = canvas.getContext('2d')!.getImageData(0, 0, doc.width, doc.height).data;
  let minX = doc.width, minY = doc.height, maxX = -1, maxY = -1;
  for (let y = 0; y < doc.height; y++) for (let x = 0; x < doc.width; x++) {
    if (data[(y * doc.width + x) * 4 + 3] > 4) {
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
    }
  }
  if (maxX < minX) return { doc, rect: null };
  const rect = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  const res = await cropDocument(doc, rect, false);
  return { doc: res.doc, rect };
}

// ---------- Layer pixel helpers ----------
export function layerTransform(layer: ProLayer) {
  const cx = layer.x + layer.width / 2, cy = layer.y + layer.height / 2;
  return { cx, cy, angle: rad(layer.rotation || 0) };
}

export function docToLayerPoint(layer: ProLayer, px: number, py: number): { x: number; y: number } {
  const { cx, cy, angle } = layerTransform(layer);
  const dx = px - cx, dy = py - cy, ca = Math.cos(-angle), sa = Math.sin(-angle);
  const rx = dx * ca - dy * sa, ry = dx * sa + dy * ca;
  return { x: rx + layer.width / 2, y: ry + layer.height / 2 };
}

export function layerToDocPoint(layer: ProLayer, lx: number, ly: number): { x: number; y: number } {
  const { cx, cy, angle } = layerTransform(layer);
  const dx = lx - layer.width / 2, dy = ly - layer.height / 2, ca = Math.cos(angle), sa = Math.sin(angle);
  return { x: cx + dx * ca - dy * sa, y: cy + dx * sa + dy * ca };
}

/** Unrotated doc-space point for layer transforms (handles bounding box anchor). */
export type HandleName = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export function layerHandlePoints(layer: ProLayer): { name: HandleName; x: number; y: number }[] {
  const pts: { name: HandleName; x: number; y: number }[] = [
    { name: 'nw', x: 0, y: 0 }, { name: 'n', x: 0.5, y: 0 }, { name: 'ne', x: 1, y: 0 }, { name: 'e', x: 1, y: 0.5 },
    { name: 'se', x: 1, y: 1 }, { name: 's', x: 0.5, y: 1 }, { name: 'sw', x: 0, y: 1 }, { name: 'w', x: 0, y: 0.5 },
  ];
  return pts.map((pt) => {
    const p = layerToDocPoint(layer, pt.x * layer.width, pt.y * layer.height);
    return { name: pt.name, x: p.x, y: p.y };
  });
}

/** Get a canvas at the raster layer's natural pixel size, drawing src or creating a transparent one. */
export async function rasterSourceCanvas(layer: ProLayer): Promise<HTMLCanvasElement> {
  const w = Math.max(1, Math.round(layer.width)), h = Math.max(1, Math.round(layer.height));
  const srcCanvas = makeCanvas(w, h);
  if (layer.src) {
    const img = await ensureImage(layer.src);
    if (img) srcCanvas.getContext('2d')!.drawImage(img, 0, 0, w, h);
  }
  return srcCanvas;
}

/** Convert a document selection canvas into a per-source-pixel mask for a layer. */
export function selectionMaskForLayer(layer: ProLayer, doc: ProDoc, selection: HTMLCanvasElement | null): Uint8Array | null {
  if (!selection) return null;
  let selData: Uint8ClampedArray;
  try { selData = selection.getContext('2d')!.getImageData(0, 0, doc.width, doc.height).data; } catch { return null; }
  const w = Math.max(1, Math.round(layer.width)), h = Math.max(1, Math.round(layer.height));
  const mask = new Uint8Array(w * h);
  const { cx, cy, angle } = layerTransform(layer);
  const ca = Math.cos(-angle), sa = Math.sin(-angle);
  for (let ly = 0; ly < h; ly++) {
    for (let lx = 0; lx < w; lx++) {
      const px = lx + 0.5, py = ly + 0.5;
      const dx = px - layer.width / 2, dy = py - layer.height / 2;
      const docX = Math.floor(cx + dx * ca - dy * sa), docY = Math.floor(cy + dx * sa + dy * ca);
      if (docX >= 0 && docY >= 0 && docX < doc.width && docY < doc.height) {
        mask[ly * w + lx] = selData[(docY * doc.width + docX) * 4 + 3];
      }
    }
  }
  return mask;
}

/**
 * Apply a pixel adjustment/filter to an active layer and return the updated document.
 * Non-raster layers are rasterized first so every filter works on every layer.
 */
export async function applyEffectToLayer(
  doc: ProDoc,
  layerId: string,
  kind: 'adjustment' | 'filter',
  effectId: string,
  params: Record<string, any>,
  selection: HTMLCanvasElement | null = null,
): Promise<ProDoc> {
  let work = doc;
  let layer = findLayer(work, layerId);
  if (!layer) return doc;
  if (layer.type !== 'raster' && layer.type !== 'paint') {
    work = await rasterizeLayerInDoc(work, layerId);
    layer = findLayer(work, layerId)!;
  }
  const srcCanvas = await rasterSourceCanvas(layer);
  const ctx = srcCanvas.getContext('2d')!;
  const w = srcCanvas.width, h = srcCanvas.height;
  const original = ctx.getImageData(0, 0, w, h);
  const processed = applyPixelEffect(original, kind, effectId, params);
  const mask = selectionMaskForLayer(layer, work, selection);
  if (mask) {
    const od = original.data, pd = processed.data;
    for (let j = 0; j < mask.length; j++) {
      const m = mask[j] / 255;
      const i = j * 4;
      pd[i] = od[i] + (pd[i] - od[i]) * m;
      pd[i + 1] = od[i + 1] + (pd[i + 1] - od[i + 1]) * m;
      pd[i + 2] = od[i + 2] + (pd[i + 2] - od[i + 2]) * m;
      pd[i + 3] = od[i + 3] + (pd[i + 3] - od[i + 3]) * m;
    }
  }
  ctx.putImageData(processed, 0, 0);
  const src = canvasDataURL(srcCanvas);
  await ensureImage(src);
  return updateLayer(work, layerId, { src });
}

export function makeThumbnailDataUrl(canvas: HTMLCanvasElement, max = 48): string {
  const scale = Math.min(1, max / Math.max(1, canvas.width, canvas.height));
  const c = makeCanvas(Math.max(1, Math.round(canvas.width * scale)), Math.max(1, Math.round(canvas.height * scale)));
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

/** Export the visible composite (optionally scaled). */
export async function flattenToCanvas(doc: ProDoc, opts: { scale?: number; whiteBackground?: boolean } = {}): Promise<HTMLCanvasElement> {
  const comp = await renderComposite(doc);
  const scale = opts.scale && opts.scale > 0 ? opts.scale : 1;
  const out = makeCanvas(Math.max(1, Math.round(doc.width * scale)), Math.max(1, Math.round(doc.height * scale)));
  const ctx = out.getContext('2d')!;
  if (opts.whiteBackground) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, out.width, out.height); }
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(comp, 0, 0, out.width, out.height);
  return out;
}

/** Copy selected composite pixels as a transparent canvas / data URL. */
export async function copySelectionPixels(doc: ProDoc, selection: HTMLCanvasElement | null): Promise<{ src: string; width: number; height: number; x: number; y: number } | null> {
  const comp = await renderComposite(doc);
  const ctx = comp.getContext('2d')!;
  if (selection) {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(selection, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
  }
  let x = 0, y = 0, w = doc.width, h = doc.height;
  if (selection) {
    const b = selectionBounds(selection);
    if (!b) return null;
    x = b.x; y = b.y; w = b.w; h = b.h;
  }
  const c = makeCanvas(w, h);
  c.getContext('2d')!.drawImage(comp, -x, -y);
  return { src: c.toDataURL('image/png'), width: w, height: h, x, y };
}

// ---------- Selection (shared by both workspaces) ----------
export function createSelectionCanvas(doc: { width: number; height: number }): HTMLCanvasElement {
  const c = makeCanvas(doc.width, doc.height);
  return c;
}

export function selectionFromRect(doc: { width: number; height: number }, x: number, y: number, w: number, h: number): HTMLCanvasElement {
  const c = createSelectionCanvas(doc);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, w, h);
  return c;
}

export function selectionFromEllipse(doc: { width: number; height: number }, x: number, y: number, w: number, h: number): HTMLCanvasElement {
  const c = createSelectionCanvas(doc);
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(x + w / 2, y + h / 2, Math.abs(w) / 2, Math.abs(h) / 2, 0, 0, Math.PI * 2);
  ctx.fill();
  return c;
}

export function selectionFromPolygon(doc: { width: number; height: number }, points: { x: number; y: number }[]): HTMLCanvasElement {
  const c = createSelectionCanvas(doc);
  if (points.length < 3) return c;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  ctx.closePath();
  ctx.fill();
  return c;
}

export function selectionFromPath(path: ProPath, doc: { width: number; height: number }): HTMLCanvasElement {
  return selectionFromPolygon(doc, path.points);
}

export function combineSelection(base: HTMLCanvasElement | null, incoming: HTMLCanvasElement, mode: 'new' | 'add' | 'subtract' | 'intersect'): HTMLCanvasElement {
  if (!base || mode === 'new') return incoming;
  const out = createSelectionCanvas({ width: base.width, height: base.height });
  const ctx = out.getContext('2d')!;
  if (mode === 'add') {
    ctx.drawImage(base, 0, 0); ctx.drawImage(incoming, 0, 0);
  } else if (mode === 'subtract') {
    ctx.drawImage(base, 0, 0);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(incoming, 0, 0);
  } else {
    ctx.drawImage(base, 0, 0);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(incoming, 0, 0);
  }
  return out;
}

export function invertSelection(sel: HTMLCanvasElement): HTMLCanvasElement {
  const out = createSelectionCanvas({ width: sel.width, height: sel.height });
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, out.width, out.height);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(sel, 0, 0);
  return out;
}

export function selectionBounds(sel: HTMLCanvasElement): { x: number; y: number; w: number; h: number } | null {
  try {
    const w = sel.width, h = sel.height;
    const d = sel.getContext('2d')!.getImageData(0, 0, w, h).data;
    let minX = w, minY = h, maxX = -1, maxY = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 8) {
        if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
    if (maxX < minX) return null;
    return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
  } catch { return null; }
}

export function magicWandSelection(composite: HTMLCanvasElement, x: number, y: number, tolerance: number, contiguous = true, mode: 'new' | 'add' | 'subtract' | 'intersect' = 'new', base: HTMLCanvasElement | null = null): HTMLCanvasElement {
  const w = composite.width, h = composite.height;
  const data = composite.getContext('2d')!.getImageData(0, 0, w, h).data;
  const sx = clamp(Math.floor(x), 0, w - 1), sy = clamp(Math.floor(y), 0, h - 1);
  const si = (sy * w + sx) * 4;
  const sr = data[si], sg = data[si + 1], sb = data[si + 2], sa = data[si + 3];
  const tol = clamp(tolerance, 0, 255) * 2.2;
  const matches = (i: number) => {
    const dr = data[i] - sr, dg = data[i + 1] - sg, db = data[i + 2] - sb, da = data[i + 3] - sa;
    return Math.abs(dr) + Math.abs(dg) + Math.abs(db) + Math.abs(da) * 0.5 <= tol;
  };
  const out = createSelectionCanvas({ width: w, height: h });
  const octx = out.getContext('2d')!;
  const img = octx.createImageData(w, h);
  const od = img.data;
  if (!contiguous) {
    for (let p = 0; p < w * h; p++) if (matches(p * 4)) { od[p * 4] = 255; od[p * 4 + 1] = 255; od[p * 4 + 2] = 255; od[p * 4 + 3] = 255; }
  } else {
    const seen = new Uint8Array(w * h);
    const stack: number[] = [sy * w + sx];
    seen[sy * w + sx] = 1;
    let cursor = 0;
    while (cursor < stack.length && cursor < 30_000_000) {
      const p = stack[cursor++];
      const px = p % w, py = Math.floor(p / w);
      if (!matches(p * 4)) continue;
      od[p * 4] = 255; od[p * 4 + 1] = 255; od[p * 4 + 2] = 255; od[p * 4 + 3] = 255;
      if (px > 0 && !seen[p - 1]) { seen[p - 1] = 1; stack.push(p - 1); }
      if (px < w - 1 && !seen[p + 1]) { seen[p + 1] = 1; stack.push(p + 1); }
      if (py > 0 && !seen[p - w]) { seen[p - w] = 1; stack.push(p - w); }
      if (py < h - 1 && !seen[p + w]) { seen[p + w] = 1; stack.push(p + w); }
    }
  }
  octx.putImageData(img, 0, 0);
  return mode === 'new' ? out : combineSelection(base, out, mode);
}

export function colorRangeSelection(composite: HTMLCanvasElement, target: { r: number; g: number; b: number }, tolerance: number, base: HTMLCanvasElement | null = null, mode: 'new' | 'add' | 'subtract' | 'intersect' = 'new'): HTMLCanvasElement {
  const w = composite.width, h = composite.height;
  const data = composite.getContext('2d')!.getImageData(0, 0, w, h).data;
  const out = createSelectionCanvas({ width: w, height: h });
  const ctx = out.getContext('2d')!;
  const img = ctx.createImageData(w, h);
  const tol = clamp(tolerance, 0, 255) * 2.2;
  for (let i = 0; i < w * h; i++) {
    const j = i * 4;
    if (data[j + 3] < 8) continue;
    const dist = Math.abs(data[j] - target.r) + Math.abs(data[j + 1] - target.g) + Math.abs(data[j + 2] - target.b);
    if (dist <= tol) { img.data[j] = 255; img.data[j + 1] = 255; img.data[j + 2] = 255; img.data[j + 3] = 255; }
  }
  ctx.putImageData(img, 0, 0);
  return mode === 'new' ? out : combineSelection(base, out, mode);
}

export function featherSelection(sel: HTMLCanvasElement, radius: number): HTMLCanvasElement {
  const r = Math.max(0, radius);
  if (r <= 0) return sel;
  const out = createSelectionCanvas({ width: sel.width, height: sel.height });
  const ctx = out.getContext('2d')!;
  ctx.filter = `blur(${r}px)`;
  ctx.drawImage(sel, 0, 0);
  ctx.filter = 'none';
  return out;
}

/** Expand (>0) or contract (<0) the selection by a number of pixels. */
export function growSelection(sel: HTMLCanvasElement, pixels: number): HTMLCanvasElement {
  const w = sel.width, h = sel.height, r = Math.round(Math.abs(pixels));
  const src = sel.getContext('2d')!.getImageData(0, 0, w, h).data;
  const srcA = new Uint8Array(w * h);
  for (let j = 0; j < w * h; j++) srcA[j] = src[j * 4 + 3] > 127 ? 255 : 0;
  const outA = new Uint8Array(w * h);
  if (pixels >= 0) {
    if (r === 0) return sel;
    // separable dilation: horizontal then vertical
    const tmp = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let m = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w && srcA[y * w + xx]) { m = 255; break; } }
      tmp[y * w + x] = m;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let m = 0; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h && tmp[yy * w + x]) { m = 255; break; } }
      outA[y * w + x] = m;
    }
  } else {
    if (r === 0) return sel;
    const inv = new Uint8Array(w * h);
    for (let j = 0; j < w * h; j++) inv[j] = srcA[j] ? 0 : 255;
    // dilate the inverse (on an infinite white outside)
    const pad = r;
    const invPad = new Uint8Array((w + pad * 2) * (h + pad * 2));
    invPad.fill(255);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) invPad[(y + pad) * (w + pad * 2) + (x + pad)] = inv[y * w + x];
    const PW = w + pad * 2, PH = h + pad * 2;
    const tmp = new Uint8Array(PW * PH);
    for (let y = 0; y < PH; y++) for (let x = 0; x < PW; x++) {
      let m = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < PW && invPad[y * PW + xx]) { m = 255; break; } }
      tmp[y * PW + x] = m;
    }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let m = 0;
      for (let k = -r; k <= r; k++) { const yy = y + pad + k; if (yy >= 0 && yy < PH && tmp[yy * PW + (x + pad)]) { m = 255; break; } }
      outA[y * w + x] = m ? 0 : 255;
    }
  }
  const out = createSelectionCanvas({ width: w, height: h });
  const img = out.getContext('2d')!.createImageData(w, h);
  for (let j = 0; j < w * h; j++) { const i = j * 4; img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255; img.data[i + 3] = outA[j]; }
  out.getContext('2d')!.putImageData(img, 0, 0);
  return out;
}

export function smoothSelection(sel: HTMLCanvasElement, radius: number): HTMLCanvasElement {
  const feather = featherSelection(sel, Math.max(0, radius));
  const w = feather.width, h = feather.height;
  const d = feather.getContext('2d')!.getImageData(0, 0, w, h);
  for (let i = 3; i < d.data.length; i += 4) {
    d.data[i] = d.data[i] > 110 ? 255 : 0;
    d.data[i - 3] = 255; d.data[i - 2] = 255; d.data[i - 1] = 255;
  }
  feather.getContext('2d')!.putImageData(d, 0, 0);
  return feather;
}

export function createMaskFromSelection(doc: ProDoc, selection: HTMLCanvasElement): string {
  return canvasDataURL(selection);
}

/** Rotate the whole flattened image by an arbitrary angle ('expand' grows the canvas, 'cover' keeps it filled). */
export async function rotateFlatDoc(doc: ProDoc, degrees: number, mode: 'expand' | 'cover' = 'expand'): Promise<ProDoc> {
  const comp = await renderComposite(doc);
  const a = rad(degrees), ca = Math.abs(Math.cos(a)), sa = Math.abs(Math.sin(a));
  let newW = doc.width, newH = doc.height, scale = 1;
  if (mode === 'expand') {
    newW = Math.max(1, Math.ceil(doc.width * ca + doc.height * sa));
    newH = Math.max(1, Math.ceil(doc.width * sa + doc.height * ca));
  } else {
    scale = Math.min(4, ca + sa);
  }
  const c = makeCanvas(newW, newH);
  const ctx = c.getContext('2d')!;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.translate(newW / 2, newH / 2);
  ctx.rotate(a);
  ctx.scale(scale, scale);
  ctx.drawImage(comp, -doc.width / 2, -doc.height / 2);
  const layer = createRasterLayer(doc.name, newW, newH, { src: canvasDataURL(c) });
  return touchDoc({ ...doc, width: newW, height: newH, layers: [layer], selectedLayerId: layer.id, paths: [], guides: [] });
}

/** Convert a selection alpha into a closed polygon path (traces the outer boundary, then simplifies). */
export function selectionToPathPoints(sel: HTMLCanvasElement): { x: number; y: number }[] {
  const w = sel.width, h = sel.height;
  let data: Uint8ClampedArray;
  try { data = sel.getContext('2d')!.getImageData(0, 0, w, h).data; } catch { return []; }
  const on = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && data[(y * w + x) * 4 + 3] > 127;
  const adj = new Map<string, { x: number; y: number }[]>();
  const addEdge = (x1: number, y1: number, x2: number, y2: number) => {
    const k1 = `${x1},${y1}`, k2 = `${x2},${y2}`;
    if (!adj.has(k1)) adj.set(k1, []);
    if (!adj.has(k2)) adj.set(k2, []);
    adj.get(k1)!.push({ x: x2, y: y2 });
    adj.get(k2)!.push({ x: x1, y: y1 });
  };
  let edges = 0;
  for (let y = 0; y < h && edges < 60000; y++) for (let x = 0; x < w && edges < 60000; x++) {
    if (!on(x, y)) continue;
    if (!on(x, y - 1)) { addEdge(x, y, x + 1, y); edges++; }
    if (!on(x + 1, y)) { addEdge(x + 1, y, x + 1, y + 1); edges++; }
    if (!on(x, y + 1)) { addEdge(x + 1, y + 1, x, y + 1); edges++; }
    if (!on(x - 1, y)) { addEdge(x, y + 1, x, y); edges++; }
  }
  if (!adj.size) return [];
  let startKey = '';
  let bestY = Infinity, bestX = Infinity;
  for (const k of adj.keys()) {
    const [xs, ys] = k.split(',').map(Number);
    if (ys < bestY || (ys === bestY && xs < bestX)) { bestY = ys; bestX = xs; startKey = k; }
  }
  if (!startKey) return [];
  const startParts = startKey.split(',').map(Number);
  const pts: { x: number; y: number }[] = [{ x: startParts[0], y: startParts[1] }];
  const used = new Set<string>();
  let cur = startKey, prev = '';
  for (let guard = 0; guard < 400000; guard++) {
    const nexts = adj.get(cur) || [];
    let chosen: { x: number; y: number } | null = null;
    for (const n of nexts) {
      const nk = `${n.x},${n.y}`;
      const ek = cur < nk ? `${cur}|${nk}` : `${nk}|${cur}`;
      if (used.has(ek)) continue;
      if (nk === prev && nexts.length > 1) continue;
      chosen = n;
      const ek2 = ek;
      used.add(ek2);
      break;
    }
    if (!chosen) break;
    const nk = `${chosen.x},${chosen.y}`;
    if (nk === startKey) break;
    pts.push({ x: chosen.x, y: chosen.y });
    prev = cur; cur = nk;
  }
  if (pts.length < 4) return pts;
  // Ramer–Douglas–Peucker simplification for editable anchors.
  const sqTol = 1.6 * 1.6;
  const rdp = (arr: { x: number; y: number }[]): { x: number; y: number }[] => {
    if (arr.length < 3) return arr;
    const a = arr[0], b = arr[arr.length - 1];
    const dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy || 1;
    let maxD = 0, idx = 0;
    for (let i = 1; i < arr.length - 1; i++) {
      const p = arr[i];
      const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1);
      const px = a.x + dx * t, py = a.y + dy * t;
      const d = (p.x - px) ** 2 + (p.y - py) ** 2;
      if (d > maxD) { maxD = d; idx = i; }
    }
    if (maxD <= sqTol) return [a, b];
    return [...rdp(arr.slice(0, idx + 1)).slice(0, -1), ...rdp(arr.slice(idx))];
  };
  const simplified = rdp(pts);
  if (simplified.length > 220) return simplified.filter((_, i) => i % Math.ceil(simplified.length / 220) === 0);
  return simplified;
}

/** Stroke or fill a saved path onto the active layer with real pixels. */
export async function paintPathOnLayer(doc: ProDoc, path: ProPath, color: string, width: number, fill = false, opacity = 1): Promise<ProDoc> {
  if (!path.points.length) return doc;
  let work = doc;
  let layer = findLayer(work, doc.selectedLayerId);
  if (!layer) return doc;
  if (layer.type !== 'raster' && layer.type !== 'paint') { work = await rasterizeLayerInDoc(work, layer.id); layer = findLayer(work, layer.id)!; }
  if (layer.lockPixels) return doc;
  const srcCanvas = await rasterSourceCanvas(layer);
  const ctx = srcCanvas.getContext('2d')!;
  ctx.save();
  ctx.globalAlpha = opacity;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath();
  path.points.forEach((p, i) => {
    const lp = docToLayerPoint(layer!, p.x, p.y);
    if (i === 0) ctx.moveTo(lp.x, lp.y); else ctx.lineTo(lp.x, lp.y);
  });
  if (path.closed || fill) ctx.closePath();
  if (fill) { ctx.fillStyle = color; ctx.fill(); }
  if (!fill || width > 0) { ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, width); ctx.stroke(); }
  ctx.restore();
  const src = canvasDataURL(srcCanvas);
  await ensureImage(src);
  return updateLayer(work, layer.id, { src });
}

/** Flip a layer's pixels horizontally or vertically (rasterizes non-raster layers). */
export async function flipLayerPixels(doc: ProDoc, layerId: string, dir: 'horizontal' | 'vertical'): Promise<ProDoc> {
  let work = doc;
  let layer = findLayer(work, layerId);
  if (!layer || layer.type === 'group' || layer.lockPixels) return doc;
  if (layer.type !== 'raster' && layer.type !== 'paint') { work = await rasterizeLayerInDoc(work, layerId); layer = findLayer(work, layerId)!; }
  const srcCanvas = await rasterSourceCanvas(layer);
  const c = makeCanvas(srcCanvas.width, srcCanvas.height);
  const ctx = c.getContext('2d')!;
  ctx.translate(dir === 'horizontal' ? c.width : 0, dir === 'vertical' ? c.height : 0);
  ctx.scale(dir === 'horizontal' ? -1 : 1, dir === 'vertical' ? -1 : 1);
  ctx.drawImage(srcCanvas, 0, 0);
  const src = canvasDataURL(c);
  await ensureImage(src);
  return updateLayer(work, layerId, { src });
}

/** Shear a layer's pixels around its center (shearX = horizontal, shearY = vertical). */
export async function shearLayerPixels(doc: ProDoc, layerId: string, shearX: number, shearY: number): Promise<ProDoc> {
  let work = doc;
  let layer = findLayer(work, layerId);
  if (!layer || layer.type === 'group' || layer.lockPixels) return doc;
  if (layer.type !== 'raster' && layer.type !== 'paint') { work = await rasterizeLayerInDoc(work, layerId); layer = findLayer(work, layerId)!; }
  const srcCanvas = await rasterSourceCanvas(layer);
  const w = srcCanvas.width, h = srcCanvas.height;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d')!;
  applyRenderQuality(ctx);
  ctx.setTransform(1, clamp(shearY, -3, 3), clamp(shearX, -3, 3), 1, -clamp(shearX, -3, 3) * h / 2, -clamp(shearY, -3, 3) * w / 2);
  ctx.drawImage(srcCanvas, 0, 0);
  const src = canvasDataURL(c);
  await ensureImage(src);
  return updateLayer(work, layerId, { src });
}

/** Liquify-style warp: push pixels along drag moves (document coordinates). */
export async function warpLayerPixels(doc: ProDoc, layerId: string, moves: { x: number; y: number; dx: number; dy: number; radius: number; strength?: number }[]): Promise<ProDoc> {
  if (!moves.length) return doc;
  let work = doc;
  let layer = findLayer(work, layerId);
  if (!layer || layer.type === 'group' || layer.lockPixels) return doc;
  if (layer.type !== 'raster' && layer.type !== 'paint') { work = await rasterizeLayerInDoc(work, layerId); layer = findLayer(work, layerId)!; }
  const srcCanvas = await rasterSourceCanvas(layer);
  const w = srcCanvas.width, h = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d')!;
  for (const mv of moves) {
    const local = docToLayerPoint(layer, mv.x, mv.y);
    const r = Math.max(2, Math.min(500, mv.radius));
    const img = ctx.getImageData(0, 0, w, h);
    const before = new Uint8ClampedArray(img.data);
    const strength = mv.strength ?? 1;
    const x0 = Math.max(0, Math.floor(local.x - r)), x1 = Math.min(w - 1, Math.ceil(local.x + r));
    const y0 = Math.max(0, Math.floor(local.y - r)), y1 = Math.min(h - 1, Math.ceil(local.y + r));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const d = Math.hypot(x - local.x, y - local.y);
      if (d >= r) continue;
      const f = Math.pow(1 - d / r, 1.6) * strength;
      const sx = x - mv.dx * f, sy = y - mv.dy * f;
      const ix = Math.floor(sx), iy = Math.floor(sy);
      if (ix < 0 || iy < 0 || ix >= w - 1 || iy >= h - 1) continue;
      const fx = sx - ix, fy = sy - iy;
      const i00 = (iy * w + ix) * 4, i10 = i00 + 4, i01 = i00 + w * 4, i11 = i01 + 4;
      const o = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) {
        img.data[o + c] = (before[i00 + c] * (1 - fx) + before[i10 + c] * fx) * (1 - fy) + (before[i01 + c] * (1 - fx) + before[i11 + c] * fx) * fy;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const src = canvasDataURL(srcCanvas);
  await ensureImage(src);
  return updateLayer(work, layerId, { src });
}

export { clone as cloneProValue };
