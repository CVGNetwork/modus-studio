import {
  forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState,
} from 'react';
import {
  Type, Image as ImageIcon, Square, Circle as CircleIcon, PaintBucket, Upload, Eye, EyeOff, Lock, LockOpen, Copy, Trash2,
  ArrowUp, ArrowDown, Undo2, Redo2, Download, Save, Eraser, Plus, Minus, Maximize, Layers, MousePointer2, RotateCcw,
  FlipHorizontal2, ChevronUp, ChevronDown, Sparkles, AlertCircle,
  FlipVertical2, RotateCw, Crosshair, Maximize2, Sun, Contrast, Palette, SlidersHorizontal, Aperture, Blend, Wand2, Frame,
  Brush, Pipette, Crop, Puzzle, FileDown,
} from 'lucide-react';
import type { Asset } from '../lib/types';
import { uploadAsset } from '../lib/api';
import { useToast } from '../lib/store';
import { AssetPicker, RangeField, Segmented, Spinner, Toggle, cx } from './ui';
import ToneCurveEditor from './ToneCurveEditor';
import {
  DEFAULT_FILTERS, PHOTO_PRESETS, CURVE_PRESETS, normalizeFilters, legacyFilterString, hasProAdjustments,
  applyProPixelPass, autoToneFromLuma, presetFilters, type ImageFilters, type CurvePoint, type PhotoPreset,
} from '../lib/photoFilters';
import { parseCubeLut } from '../lib/cubeLut';
import {
  EXAMPLE_PLUGIN, loadPhotoPlugins, parsePhotoPlugin, savePhotoPlugins, type PhotoPlugin, type PhotoPluginPreset,
} from '../lib/photoPlugins';
import '../styles/photo-pro.css';

export { DEFAULT_FILTERS };
export type { ImageFilters, CurvePoint };

// ---------- Types ----------
export type ColorKey = { enabled: boolean; tolerance: number; corner: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' };
export type EraseStroke = { id: string; size: number; opacity: number; points: { u: number; v: number }[] };
export type BrushStroke = { id: string; color: string; size: number; opacity: number; hardness: number; points: { u: number; v: number }[] };
export type EditorLayer = {
  id: string; name: string; type: 'image' | 'text' | 'shape' | 'background' | 'paint';
  x: number; y: number; width: number; height: number; rotation: number; opacity: number; visible: boolean; locked: boolean; blendMode: string;
  // image
  src?: string; assetId?: string; filters?: ImageFilters; colorKey?: ColorKey; eraseStrokes?: EraseStroke[];
  // paint strokes (on an image layer or a transparent paint layer)
  paintStrokes?: BrushStroke[];
  // text
  text?: string; fontFamily?: string; fontWeight?: number; fontSize?: number; color?: string; strokeColor?: string; strokeWidth?: number;
  glowColor?: string; glowBlur?: number; bgEnabled?: boolean; bgColor?: string; bgPadding?: number; letterSpacing?: number; lineHeight?: number; align?: 'left' | 'center' | 'right';
  // shape
  shape?: 'rect' | 'roundRect' | 'circle' | 'line'; fill?: string; stroke?: string; strokeShapeWidth?: number; radius?: number;
  // background
  bgType?: 'solid' | 'gradient' | 'transparent'; color1?: string; color2?: string; angle?: number;
  // pro layer styles (text + shape + paint layers)
  layerStrokeEnabled?: boolean; layerStrokeColor?: string; layerStrokeWidth?: number;
  shadowEnabled?: boolean; shadowColor?: string; shadowBlur?: number; shadowOffsetX?: number; shadowOffsetY?: number; shadowOpacity?: number;
  outGlowEnabled?: boolean; outGlowColor?: string; outGlowBlur?: number; outGlowOpacity?: number;
  gradientEnabled?: boolean; gradientColor1?: string; gradientColor2?: string; gradientAngle?: number; gradientOpacity?: number;
  // transform
  flipH?: boolean; flipV?: boolean;
};
export type EditorDoc = { name: string; width: number; height: number; layers: EditorLayer[]; selectedId?: string | null };
export type LayerEditorHandle = {
  loadDocument: (doc: EditorDoc) => void;
  getDocument: () => EditorDoc;
  addAssetLayer: (asset: Asset, opts?: { behind?: boolean; fitToCanvas?: boolean }) => Promise<void>;
  exportImage: (format: 'png' | 'jpeg' | 'webp', quality?: number, scale?: number) => Promise<Blob | null>;
};

export const FONT_FAMILIES = ['Arial Black', 'Impact', 'Bahnschrift', 'Space Grotesk', 'Bebas Neue', 'Georgia', 'Courier New'];
export const BLEND_MODES = ['source-over', 'multiply', 'screen', 'overlay', 'soft-light', 'hard-light', 'lighten', 'darken', 'difference', 'color-dodge', 'hue', 'saturation', 'color', 'luminosity'];

const rid = (p = 'l') => `${p}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));
const num = (v: any, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

export function baseLayer(partial: Partial<EditorLayer> & Pick<EditorLayer, 'name' | 'type'>): EditorLayer {
  return {
    id: rid(), x: 0, y: 0, width: 400, height: 200, rotation: 0, opacity: 1, visible: true, locked: false, blendMode: 'source-over', ...partial,
  };
}

export function makeBlankDoc(width = 1024, height = 1024, name = 'Untitled design'): EditorDoc {
  return {
    name, width, height, selectedId: null,
    layers: [baseLayer({ id: rid(), name: 'Background', type: 'background', x: 0, y: 0, width, height, bgType: 'gradient', color1: '#151c17', color2: '#070a08', angle: 145, locked: true })],
  };
}

function textLayer(partial: Partial<EditorLayer> & { name: string; text: string; x: number; y: number; width: number; fontSize: number }): EditorLayer {
  const l = baseLayer({
    type: 'text', fontFamily: 'Arial Black', fontWeight: 900, color: '#ffffff', strokeColor: '#050805', strokeWidth: 0,
    glowColor: '#ff2333', glowBlur: 0, bgEnabled: false, bgColor: '#0a0e0b', bgPadding: 22, letterSpacing: 0, lineHeight: 1.02, align: 'left', ...partial,
  });
  return fitText(l);
}

export const DESIGN_TEMPLATES: { key: string; label: string; desc: string; width: number; height: number }[] = [
  { key: 'youtube', label: 'YouTube Thumbnail', desc: '1280×720 · bold headline', width: 1280, height: 720 },
  { key: 'album', label: 'Album Cover', desc: '1024×1024 · retro release', width: 1024, height: 1024 },
  { key: 'banner', label: 'Twitch Banner', desc: '1200×600 · gaming', width: 1200, height: 600 },
  { key: 'poster', label: 'Poster', desc: '1080×1350 · cinematic', width: 1080, height: 1350 },
  { key: 'instagram', label: 'Instagram Post', desc: '1080×1080 · social', width: 1080, height: 1080 },
  { key: 'shorts', label: 'Shorts / TikTok', desc: '1080×1920 · vertical', width: 1080, height: 1920 },
  { key: 'logo', label: 'Logo Canvas', desc: '512×512 · transparent PNG', width: 512, height: 512 },
];

export function makeStarterDoc(preset: string): EditorDoc {
  if (preset === 'youtube') {
    const layers = [
      baseLayer({ name: 'Background', type: 'background', width: 1280, height: 720, bgType: 'gradient', color1: '#132018', color2: '#060907', angle: 135, locked: true }),
      baseLayer({ name: 'Accent panel', type: 'shape', shape: 'roundRect', x: 64, y: 264, width: 92, height: 14, radius: 7, fill: '#ff2333', opacity: 1 }),
      baseLayer({ name: 'Corner slash', type: 'shape', shape: 'rect', x: 1110, y: 0, width: 170, height: 720, rotation: 16, fill: '#ff2333', opacity: 0.12 }),
      textLayer({ name: 'Eyebrow', text: 'CVG NETWORK STUDIOS', x: 64, y: 190, width: 720, fontSize: 30, fontFamily: 'Space Grotesk', fontWeight: 700, color: '#ff2333', letterSpacing: 4, strokeWidth: 0 }),
      textLayer({ name: 'Headline', text: 'YOUR NEXT\nVIDEO', x: 58, y: 292, width: 1120, fontSize: 190, fontFamily: 'Bebas Neue', fontWeight: 400, color: '#ffffff', strokeColor: '#050805', strokeWidth: 10, lineHeight: 0.88, letterSpacing: 2 }),
      textLayer({ name: 'Badge text', text: 'WATCH NOW', x: 64, y: 618, width: 360, fontSize: 34, fontFamily: 'Arial Black', fontWeight: 900, color: '#071005', bgEnabled: true, bgColor: '#ff2333', bgPadding: 16, letterSpacing: 2 }),
    ];
    return { name: 'YouTube Thumbnail', width: 1280, height: 720, layers, selectedId: null };
  }
  if (preset === 'album') {
    const layers = [
      baseLayer({ name: 'Background', type: 'background', width: 1024, height: 1024, bgType: 'gradient', color1: '#1b0a21', color2: '#49102e', angle: 155, locked: true }),
      baseLayer({ name: 'Eclipse sun', type: 'shape', shape: 'circle', x: 512, y: 150, width: 340, height: 340, fill: '#ff7a3d', opacity: 0.95 }),
      baseLayer({ name: 'Horizon glow', type: 'shape', shape: 'rect', x: 0, y: 640, width: 1024, height: 10, fill: '#ffb347', opacity: 0.75 }),
      baseLayer({ name: 'Grid block', type: 'shape', shape: 'roundRect', x: 0, y: 650, width: 1024, height: 374, radius: 0, fill: '#120710', opacity: 0.58 }),
      textLayer({ name: 'Artist', text: 'CVG SOUND DIVISION', x: 64, y: 690, width: 900, fontSize: 30, fontFamily: 'Space Grotesk', fontWeight: 700, color: '#ff9d5c', letterSpacing: 5 }),
      textLayer({ name: 'Title', text: 'NIGHT DRIVE', x: 58, y: 748, width: 930, fontSize: 158, fontFamily: 'Bebas Neue', fontWeight: 400, color: '#fff4e8', strokeColor: '#120710', strokeWidth: 6, letterSpacing: 2 }),
      textLayer({ name: 'Subline', text: 'THE NEW SINGLE  ·  OUT NOW', x: 64, y: 940, width: 900, fontSize: 22, fontFamily: 'Space Grotesk', fontWeight: 600, color: '#f2c6a0', letterSpacing: 3 }),
    ];
    return { name: 'Album Cover', width: 1024, height: 1024, layers, selectedId: null };
  }
  if (preset === 'banner') {
    const layers = [
      baseLayer({ name: 'Background', type: 'background', width: 1200, height: 600, bgType: 'gradient', color1: '#0d1a11', color2: '#050806', angle: 120, locked: true }),
      baseLayer({ name: 'Accent stripe', type: 'shape', shape: 'roundRect', x: 0, y: 0, width: 22, height: 600, radius: 0, fill: '#ff2333' }),
      baseLayer({ name: 'Glow circle', type: 'shape', shape: 'circle', x: 780, y: 90, width: 330, height: 330, fill: '#ff2333', opacity: 0.14 }),
      textLayer({ name: 'Kicker', text: 'LIVE EVERY FRIDAY  ·  9PM', x: 64, y: 92, width: 800, fontSize: 25, fontFamily: 'Space Grotesk', fontWeight: 700, color: '#ff2333', letterSpacing: 4 }),
      textLayer({ name: 'Headline', text: 'GAME ON.', x: 58, y: 150, width: 1020, fontSize: 240, fontFamily: 'Bebas Neue', fontWeight: 400, color: '#ffffff', strokeColor: '#050805', strokeWidth: 8, lineHeight: 0.9, letterSpacing: 2 }),
      textLayer({ name: 'Subline', text: 'TWITCH.TV / CVG NETWORK', x: 66, y: 480, width: 760, fontSize: 29, fontFamily: 'Space Grotesk', fontWeight: 700, color: '#dfe9e0', letterSpacing: 3 }),
    ];
    return { name: 'Twitch Banner', width: 1200, height: 600, layers, selectedId: null };
  }
  if (preset === 'poster') {
    const layers = [
      baseLayer({ name: 'Background', type: 'background', width: 1080, height: 1350, bgType: 'gradient', color1: '#2a0b09', color2: '#070404', angle: 160, locked: true }),
      baseLayer({ name: 'Red bar', type: 'shape', shape: 'rect', x: 74, y: 210, width: 78, height: 12, fill: '#ff4a4a' }),
      textLayer({ name: 'Kicker', text: 'A CVG ORIGINAL HORROR', x: 74, y: 248, width: 900, fontSize: 28, fontFamily: 'Space Grotesk', fontWeight: 700, color: '#ffb3a8', letterSpacing: 5 }),
      textLayer({ name: 'Title', text: 'SIGNAL\n13', x: 64, y: 340, width: 960, fontSize: 330, fontFamily: 'Bebas Neue', fontWeight: 400, color: '#fff0ea', strokeColor: '#160404', strokeWidth: 8, lineHeight: 0.82, letterSpacing: 2 }),
      textLayer({ name: 'Tagline', text: 'DO NOT ENTER AFTER DARK', x: 74, y: 1130, width: 940, fontSize: 32, fontFamily: 'Space Grotesk', fontWeight: 700, color: '#ff7a6e', letterSpacing: 4 }),
      textLayer({ name: 'Footer', text: 'MODUS ORIGINAL  /  2026', x: 74, y: 1248, width: 900, fontSize: 20, fontFamily: 'Space Grotesk', fontWeight: 500, color: '#c7a7a0', letterSpacing: 4 }),
    ];
    return { name: 'Poster', width: 1080, height: 1350, layers, selectedId: null };
  }
  if (preset === 'instagram') {
    const layers = [
      baseLayer({ name: 'Background', type: 'background', width: 1080, height: 1080, bgType: 'gradient', color1: '#ff2333', color2: '#a80f1a', angle: 145, locked: true }),
      baseLayer({ name: 'Dark card', type: 'shape', shape: 'roundRect', x: 54, y: 54, width: 972, height: 972, radius: 40, fill: '#0b100c', opacity: 0.94 }),
      textLayer({ name: 'Kicker', text: 'NEW DROP  /  THIS WEEK', x: 110, y: 170, width: 800, fontSize: 28, fontFamily: 'Space Grotesk', fontWeight: 700, color: '#ff2333', letterSpacing: 5 }),
      textLayer({ name: 'Headline', text: 'CREATE\nWITHOUT\nLIMITS.', x: 102, y: 268, width: 880, fontSize: 194, fontFamily: 'Bebas Neue', fontWeight: 400, color: '#ffffff', lineHeight: 0.86, letterSpacing: 2 }),
      textLayer({ name: 'Footer', text: 'CVG NETWORK STUDIOS  ·  MODUS', x: 110, y: 910, width: 850, fontSize: 24, fontFamily: 'Space Grotesk', fontWeight: 600, color: '#9eafa2', letterSpacing: 3 }),
    ];
    return { name: 'Instagram Post', width: 1080, height: 1080, layers, selectedId: null };
  }
  if (preset === 'shorts') {
    const layers = [
      baseLayer({ name: 'Background', type: 'background', width: 1080, height: 1920, bgType: 'gradient', color1: '#12201a', color2: '#050706', angle: 170, locked: true }),
      baseLayer({ name: 'Accent block', type: 'shape', shape: 'roundRect', x: 70, y: 980, width: 150, height: 16, radius: 8, fill: '#ff2333' }),
      textLayer({ name: 'Headline', text: 'WATCH\nTHIS\nNOW.', x: 64, y: 480, width: 960, fontSize: 370, fontFamily: 'Bebas Neue', fontWeight: 400, color: '#ffffff', strokeColor: '#050805', strokeWidth: 10, lineHeight: 0.82, letterSpacing: 2 }),
      textLayer({ name: 'Kicker', text: 'CVG SHORTS', x: 74, y: 1030, width: 700, fontSize: 34, fontFamily: 'Space Grotesk', fontWeight: 700, color: '#ff2333', letterSpacing: 6 }),
      textLayer({ name: 'Footer', text: 'NEW CLIP EVERY DAY', x: 74, y: 1700, width: 900, fontSize: 30, fontFamily: 'Space Grotesk', fontWeight: 600, color: '#c6d5c9', letterSpacing: 4 }),
    ];
    return { name: 'Shorts / TikTok', width: 1080, height: 1920, layers, selectedId: null };
  }
  if (preset === 'logo') {
    const layers = [
      baseLayer({ name: 'Background', type: 'background', width: 512, height: 512, bgType: 'transparent' }),
      baseLayer({ name: 'Mark ring', type: 'shape', shape: 'circle', x: 106, y: 88, width: 300, height: 300, fill: '#00000000', stroke: '#ff2333', strokeShapeWidth: 22 }),
      textLayer({ name: 'Monogram', text: 'CVG', x: 70, y: 170, width: 372, fontSize: 132, fontFamily: 'Arial Black', fontWeight: 900, color: '#ffffff', align: 'center', letterSpacing: -4 }),
      textLayer({ name: 'Wordmark', text: 'NETWORK', x: 106, y: 400, width: 300, fontSize: 34, fontFamily: 'Space Grotesk', fontWeight: 700, color: '#ff2333', align: 'center', letterSpacing: 10 }),
    ];
    return { name: 'Logo', width: 512, height: 512, layers, selectedId: null };
  }
  return makeBlankDoc(1280, 720);
}

// ---------- Canvas helpers ----------
const imgCache = new Map<string, HTMLImageElement>();
const rasterCache = new Map<string, HTMLCanvasElement>();
const maskScratch = new Map<string, HTMLCanvasElement>();

function loadImage(src: string): Promise<HTMLImageElement> {
  const cached = imgCache.get(src);
  if (cached && cached.complete && cached.naturalWidth) return Promise.resolve(cached);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => { imgCache.set(src, img); resolve(img); };
    img.onerror = () => reject(new Error('Could not load image for a layer.'));
    img.src = src;
  });
}

function filterString(f?: Partial<ImageFilters>): string {
  return legacyFilterString(f);
}

function rasterKey(l: EditorLayer): string {
  return [l.src || '', l.width, l.height, JSON.stringify(l.filters || {}), JSON.stringify(l.colorKey || {})].join('|');
}

async function buildRaster(l: EditorLayer): Promise<HTMLCanvasElement | null> {
  if (!l.src) return null;
  try {
    const img = await loadImage(l.src);
    const w = Math.max(1, Math.round(l.width));
    const h = Math.max(1, Math.round(l.height));
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d')!;
    const lf = normalizeFilters(l.filters);
    ctx.imageSmoothingQuality = 'high';
    ctx.filter = legacyFilterString(lf);
    ctx.drawImage(img, 0, 0, w, h);
    ctx.filter = 'none';
    // Pro adjustments: exposure, tone, color, curve, sharpen and grain run on real pixels.
    if (hasProAdjustments(lf)) {
      const pxData = ctx.getImageData(0, 0, w, h);
      applyProPixelPass(pxData.data, w, h, lf);
      ctx.putImageData(pxData, 0, 0);
    }
    const ck = l.colorKey;
    if (ck?.enabled) {
      const data = ctx.getImageData(0, 0, w, h);
      const px = (x: number, y: number) => (y * w + x) * 4;
      const ci = ck.corner === 'top-right' ? px(w - 1, 0) : ck.corner === 'bottom-left' ? px(0, h - 1) : ck.corner === 'bottom-right' ? px(w - 1, h - 1) : px(0, 0);
      const cr = data.data[ci], cg = data.data[ci + 1], cb = data.data[ci + 2];
      const tol = Math.max(1, ck.tolerance || 42);
      for (let i = 0; i < data.data.length; i += 4) {
        const d = Math.sqrt((data.data[i] - cr) ** 2 + (data.data[i + 1] - cg) ** 2 + (data.data[i + 2] - cb) ** 2);
        if (d <= tol) data.data[i + 3] = 0;
        else if (d < tol * 1.35) data.data[i + 3] = Math.round(data.data[i + 3] * ((d - tol) / (tol * 0.35)));
      }
      ctx.putImageData(data, 0, 0);
    }
    // Vignette: darken corners, clipped to the layer's visible pixels.
    const vig = Math.max(0, Math.min(1, Number(lf.vignette) || 0));
    if (vig > 0.01) {
      ctx.save();
      ctx.globalCompositeOperation = 'source-atop';
      const cx = w / 2, cy = h / 2;
      const outer = (Math.hypot(w, h) / 2) * 0.92;
      const grad = ctx.createRadialGradient(cx, cy, Math.min(w, h) * 0.22, cx, cy, outer);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(0.62, `rgba(0,0,0,${(vig * 0.16).toFixed(3)})`);
      grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, vig * 0.8).toFixed(3)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
    if (rasterCache.size > 28) rasterCache.clear();
    rasterCache.set(rasterKey(l), c);
    return c;
  } catch {
    return null;
  }
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const para of String(text || '').split('\n')) {
    const words = para.split(/\s+/).filter((w) => w.length > 0);
    if (!words.length) { out.push(''); continue; }
    let line = '';
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) { out.push(line); line = word; } else line = test;
    }
    if (line || !out.length) out.push(line);
  }
  return out.length ? out : [''];
}

function fitText(l: EditorLayer): EditorLayer {
  const fs = num(l.fontSize, 64);
  const weight = num(l.fontWeight, 900);
  const pad = l.bgEnabled ? num(l.bgPadding, 22) : 4;
  const cvs = document.createElement('canvas');
  const ctx = cvs.getContext('2d')!;
  ctx.font = `${weight} ${fs}px "${l.fontFamily || 'Arial Black'}"`;
  const lines = wrapLines(ctx, l.text || '', Math.max(20, l.width - pad * 2));
  const lh = fs * num(l.lineHeight, 1.02);
  return { ...l, height: Math.max(fs, Math.round(lines.length * lh + pad * 2)) };
}

function drawBackground(ctx: CanvasRenderingContext2D, l: EditorLayer, W: number, H: number) {
  ctx.save();
  ctx.globalAlpha = l.opacity;
  if (l.bgType === 'transparent') ctx.clearRect(0, 0, W, H);
  else if (l.bgType === 'solid') { ctx.fillStyle = l.color1 || '#0b0f0c'; ctx.fillRect(0, 0, W, H); }
  else {
    const angle = (num(l.angle, 135) * Math.PI) / 180;
    const cx = W / 2, cy = H / 2;
    const len = Math.abs(W * Math.cos(angle)) + Math.abs(H * Math.sin(angle));
    const g = ctx.createLinearGradient(cx - Math.cos(angle) * len / 2, cy - Math.sin(angle) * len / 2, cx + Math.cos(angle) * len / 2, cy + Math.sin(angle) * len / 2);
    g.addColorStop(0, l.color1 || '#151c17'); g.addColorStop(1, l.color2 || '#070a08');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

function layerStyleActive(l: EditorLayer): boolean {
  return Boolean(l.layerStrokeEnabled || l.shadowEnabled || l.outGlowEnabled || l.gradientEnabled);
}

function layerStylePad(l: EditorLayer): number {
  let pad = 0;
  if (l.layerStrokeEnabled) pad = Math.max(pad, num(l.layerStrokeWidth, 4) + 2);
  if (l.shadowEnabled) pad = Math.max(pad, Math.abs(num(l.shadowOffsetX, 12)) + num(l.shadowBlur, 16) + 2, Math.abs(num(l.shadowOffsetY, 12)) + num(l.shadowBlur, 16) + 2);
  if (l.outGlowEnabled) pad = Math.max(pad, num(l.outGlowBlur, 18) * 1.1 + 2);
  return Math.min(240, Math.ceil(pad));
}

function tintSilhouette(content: HTMLCanvasElement, color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = content.width; c.height = content.height;
  const x = c.getContext('2d')!;
  x.drawImage(content, 0, 0);
  x.globalCompositeOperation = 'source-in';
  x.fillStyle = color;
  x.fillRect(0, 0, c.width, c.height);
  return c;
}

// Renders a text or shape layer into an offscreen canvas and applies the pro layer
// styles: drop shadow, outer glow, stroke outline and gradient overlay (clipped to
// painted pixels). Returns the canvas plus its padding used for the effects.
function withLayerStyles(l: EditorLayer, paint: (ctx: CanvasRenderingContext2D) => void): { canvas: HTMLCanvasElement; pad: number } {
  const w = Math.max(1, Math.round(l.width));
  const h = Math.max(1, Math.round(l.height));
  const pad = layerStylePad(l);
  const content = document.createElement('canvas');
  content.width = w + pad * 2;
  content.height = h + pad * 2;
  const cctx = content.getContext('2d')!;
  cctx.save();
  cctx.translate(pad, pad);
  paint(cctx);
  cctx.restore();
  if (l.gradientEnabled && num(l.gradientOpacity, 0.6) > 0.001) {
    cctx.save();
    cctx.globalCompositeOperation = 'source-atop';
    cctx.globalAlpha = Math.max(0, Math.min(1, num(l.gradientOpacity, 0.6)));
    const angle = (num(l.gradientAngle, 90) * Math.PI) / 180;
    const cx = content.width / 2, cy = content.height / 2;
    const len = (Math.abs(content.width * Math.cos(angle)) + Math.abs(content.height * Math.sin(angle))) / 2;
    const g = cctx.createLinearGradient(cx - Math.cos(angle) * len, cy - Math.sin(angle) * len, cx + Math.cos(angle) * len, cy + Math.sin(angle) * len);
    g.addColorStop(0, l.gradientColor1 || '#ff7a3d');
    g.addColorStop(1, l.gradientColor2 || '#3d7aff');
    cctx.fillStyle = g;
    cctx.fillRect(0, 0, content.width, content.height);
    cctx.restore();
  }
  if (!(l.layerStrokeEnabled || l.shadowEnabled || l.outGlowEnabled)) return { canvas: content, pad };
  const out = document.createElement('canvas');
  out.width = content.width; out.height = content.height;
  const octx = out.getContext('2d')!;
  if (l.shadowEnabled) {
    const blur = Math.max(0, num(l.shadowBlur, 16));
    octx.save();
    octx.globalAlpha = Math.max(0, Math.min(1, num(l.shadowOpacity, 0.6)));
    if (blur > 0) octx.filter = `blur(${(blur / 2).toFixed(1)}px)`;
    octx.drawImage(tintSilhouette(content, l.shadowColor || '#000000'), num(l.shadowOffsetX, 12), num(l.shadowOffsetY, 12));
    octx.restore();
  }
  if (l.outGlowEnabled) {
    const blur = Math.max(0, num(l.outGlowBlur, 18));
    octx.save();
    octx.globalAlpha = Math.max(0, Math.min(1, num(l.outGlowOpacity, 0.75)));
    if (blur > 0) octx.filter = `blur(${(blur / 2).toFixed(1)}px)`;
    octx.drawImage(tintSilhouette(content, l.outGlowColor || '#ff2333'), 0, 0);
    octx.restore();
  }
  const strokeW = l.layerStrokeEnabled ? Math.max(0, num(l.layerStrokeWidth, 4)) : 0;
  if (strokeW > 0.01) {
    const tinted = tintSilhouette(content, l.layerStrokeColor || '#ffffff');
    const steps = Math.max(8, Math.min(24, Math.ceil(strokeW * 2)));
    for (let ring = 1; ring <= 2; ring++) {
      const radius = strokeW * (ring === 1 ? 0.5 : 1);
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        octx.drawImage(tinted, Math.cos(a) * radius, Math.sin(a) * radius);
      }
    }
  }
  octx.drawImage(content, 0, 0);
  return { canvas: out, pad };
}

function drawComposited(ctx: CanvasRenderingContext2D, l: EditorLayer, canvas: HTMLCanvasElement, pad: number) {
  const hw = Math.round(l.width) / 2, hh = Math.round(l.height) / 2;
  ctx.save();
  ctx.globalAlpha = l.opacity;
  ctx.globalCompositeOperation = l.blendMode as GlobalCompositeOperation;
  ctx.translate(l.x + l.width / 2, l.y + l.height / 2);
  ctx.rotate((num(l.rotation) * Math.PI) / 180);
  ctx.scale(l.flipH ? -1 : 1, l.flipV ? -1 : 1);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, -(hw + pad), -(hh + pad));
  ctx.restore();
}

function drawShapePath(ctx: CanvasRenderingContext2D, l: EditorLayer, w: number, h: number) {
  const fill = l.fill || '#ff2333';
  const hasFill = fill !== 'transparent' && fill !== '#00000000';
  if (hasFill) ctx.fillStyle = fill;
  ctx.strokeStyle = l.stroke || '#ff2333';
  ctx.lineWidth = Math.max(0, num(l.strokeShapeWidth, 0));
  ctx.beginPath();
  if (l.shape === 'circle') ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (l.shape === 'line') { ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); }
  else if (l.shape === 'roundRect') {
    const r = Math.max(0, Math.min(Math.min(w, h) / 2, num(l.radius, 24)));
    ctx.roundRect(-w / 2, -h / 2, w, h, r);
  } else ctx.rect(-w / 2, -h / 2, w, h);
  if (hasFill && l.shape !== 'line') ctx.fill();
  if (ctx.lineWidth > 0 || l.shape === 'line') { if (l.shape === 'line') ctx.lineWidth = Math.max(1, ctx.lineWidth); ctx.stroke(); }
}

function drawShape(ctx: CanvasRenderingContext2D, l: EditorLayer) {
  const w = Math.max(1, Math.round(l.width));
  const h = Math.max(1, Math.round(l.height));
  if (layerStyleActive(l)) {
    const { canvas, pad } = withLayerStyles(l, (c) => {
      c.translate(w / 2, h / 2);
      drawShapePath(c, l, w, h);
    });
    drawComposited(ctx, l, canvas, pad);
    return;
  }
  ctx.save();
  ctx.globalAlpha = l.opacity; ctx.globalCompositeOperation = l.blendMode as GlobalCompositeOperation;
  ctx.translate(l.x + l.width / 2, l.y + l.height / 2);
  ctx.rotate((num(l.rotation) * Math.PI) / 180);
  ctx.scale(l.flipH ? -1 : 1, l.flipV ? -1 : 1);
  drawShapePath(ctx, l, l.width, l.height);
  ctx.restore();
}

function paintTextContent(ctx: CanvasRenderingContext2D, l: EditorLayer, w: number, h: number) {
  const fs = num(l.fontSize, 64);
  const weight = num(l.fontWeight, 900);
  const family = l.fontFamily || 'Arial Black';
  const pad = l.bgEnabled ? num(l.bgPadding, 22) : 4;
  ctx.font = `${weight} ${fs}px "${family}", sans-serif`;
  ctx.textBaseline = 'top';
  if (l.bgEnabled) {
    ctx.fillStyle = l.bgColor || '#0a0e0b';
    ctx.beginPath();
    ctx.roundRect(0, 0, w, h, Math.min(24, h / 3));
    ctx.fill();
  }
  const lines = wrapLines(ctx, l.text || '', Math.max(20, w - pad * 2));
  const lh = fs * num(l.lineHeight, 1.02);
  const spacing = num(l.letterSpacing, 0);
  // letter spacing support (Chromium supports ctx.letterSpacing)
  try { (ctx as any).letterSpacing = `${spacing}px`; } catch {}
  ctx.textAlign = l.align || 'left';
  const tx = ctx.textAlign === 'center' ? w / 2 : ctx.textAlign === 'right' ? w - pad : pad;
  const strokeW = Math.max(0, num(l.strokeWidth, 0));
  const glowBlur = Math.max(0, num(l.glowBlur, 0));
  lines.forEach((line, i) => {
    const y = pad + i * lh + (lh - fs) * 0.32;
    if (glowBlur > 0) {
      ctx.save();
      ctx.shadowColor = l.glowColor || '#ff2333'; ctx.shadowBlur = glowBlur;
      ctx.fillStyle = l.color || '#ffffff';
      ctx.fillText(line, tx, y);
      ctx.restore();
    }
    if (strokeW > 0) {
      ctx.lineJoin = 'round'; ctx.miterLimit = 2;
      ctx.strokeStyle = l.strokeColor || '#000000'; ctx.lineWidth = strokeW;
      ctx.strokeText(line, tx, y);
    }
    ctx.fillStyle = l.color || '#ffffff';
    ctx.fillText(line, tx, y);
  });
}

function drawText(ctx: CanvasRenderingContext2D, l: EditorLayer) {
  const w = Math.max(1, Math.round(l.width));
  const h = Math.max(1, Math.round(l.height));
  if (layerStyleActive(l)) {
    const { canvas, pad } = withLayerStyles(l, (c) => paintTextContent(c, l, w, h));
    drawComposited(ctx, l, canvas, pad);
    return;
  }
  ctx.save();
  ctx.globalAlpha = l.opacity; ctx.globalCompositeOperation = l.blendMode as GlobalCompositeOperation;
  ctx.translate(l.x + l.width / 2, l.y + l.height / 2);
  ctx.rotate((num(l.rotation) * Math.PI) / 180);
  ctx.scale(l.flipH ? -1 : 1, l.flipV ? -1 : 1);
  ctx.translate(-l.width / 2, -l.height / 2);
  paintTextContent(ctx, l, l.width, l.height);
  ctx.restore();
}

function drawBrushStrokes(ctx: CanvasRenderingContext2D, strokes: BrushStroke[], w: number, h: number) {
  for (const s of strokes) {
    if (!s.points.length) continue;
    const size = Math.max(1, num(s.size, 24));
    const hardness = Math.max(0, Math.min(1, num(s.hardness, 0.85)));
    const soft = (1 - hardness) * size * 0.45;
    ctx.save();
    ctx.globalAlpha = Math.max(0.02, Math.min(1, num(s.opacity, 1)));
    ctx.strokeStyle = s.color || '#ff2333';
    ctx.fillStyle = s.color || '#ff2333';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = size;
    if (soft > 0.25) ctx.filter = `blur(${soft.toFixed(1)}px)`;
    const p0 = s.points[0];
    if (s.points.length === 1) {
      ctx.beginPath();
      ctx.arc(p0.u * w, p0.v * h, size / 2, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(p0.u * w, p0.v * h);
      for (let i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i].u * w, s.points[i].v * h);
      ctx.stroke();
    }
    ctx.restore();
  }
}

function drawImageLayer(ctx: CanvasRenderingContext2D, l: EditorLayer) {
  if (!l.src) return;
  const w = Math.max(1, Math.round(l.width));
  const h = Math.max(1, Math.round(l.height));
  const key = rasterKey(l);
  let scratch = maskScratch.get(l.id);
  if (!scratch || scratch.width !== w || scratch.height !== h) {
    scratch = document.createElement('canvas'); scratch.width = w; scratch.height = h;
    maskScratch.set(l.id, scratch);
  }
  const sctx = scratch.getContext('2d')!;
  sctx.clearRect(0, 0, w, h);
  const raster = rasterCache.get(key);
  if (raster) sctx.drawImage(raster, 0, 0, w, h);
  else {
    const img = imgCache.get(l.src);
    if (img && img.complete && img.naturalWidth) {
      sctx.filter = filterString(l.filters);
      sctx.drawImage(img, 0, 0, w, h);
      sctx.filter = 'none';
    }
  }
  const strokes = l.eraseStrokes || [];
  if (strokes.length) {
    sctx.save();
    sctx.globalCompositeOperation = 'destination-out';
    sctx.lineCap = 'round'; sctx.lineJoin = 'round';
    for (const s of strokes) {
      if (!s.points.length) continue;
      sctx.globalAlpha = Math.max(0.05, Math.min(1, s.opacity));
      sctx.lineWidth = Math.max(1, s.size);
      sctx.beginPath();
      const p0 = s.points[0];
      if (s.points.length === 1) {
        sctx.arc(p0.u * w, p0.v * h, Math.max(1, s.size) / 2, 0, Math.PI * 2);
        sctx.fillStyle = '#000'; sctx.fill();
      } else {
        sctx.moveTo(p0.u * w, p0.v * h);
        for (let i = 1; i < s.points.length; i++) sctx.lineTo(s.points[i].u * w, s.points[i].v * h);
        sctx.stroke();
      }
    }
    sctx.restore();
  }
  if (l.paintStrokes?.length) {
    sctx.save();
    drawBrushStrokes(sctx, l.paintStrokes, w, h);
    sctx.restore();
  }
  ctx.save();
  ctx.globalAlpha = l.opacity; ctx.globalCompositeOperation = l.blendMode as GlobalCompositeOperation;
  ctx.translate(l.x + l.width / 2, l.y + l.height / 2);
  ctx.rotate((num(l.rotation) * Math.PI) / 180);
  ctx.scale(l.flipH ? -1 : 1, l.flipV ? -1 : 1);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(scratch, -w / 2, -h / 2, w, h);
  ctx.restore();
}

function drawPaintLayer(ctx: CanvasRenderingContext2D, l: EditorLayer) {
  const w = Math.max(1, Math.round(l.width));
  const h = Math.max(1, Math.round(l.height));
  let scratch = maskScratch.get(l.id);
  if (!scratch || scratch.width !== w || scratch.height !== h) {
    scratch = document.createElement('canvas'); scratch.width = w; scratch.height = h;
    maskScratch.set(l.id, scratch);
  }
  const sctx = scratch.getContext('2d')!;
  sctx.clearRect(0, 0, w, h);
  drawBrushStrokes(sctx, l.paintStrokes || [], w, h);
  drawComposited(ctx, l, scratch, 0);
}

function drawDocToCanvas(canvas: HTMLCanvasElement, doc: EditorDoc, opts: { showSelection?: boolean; cropRect?: { x: number; y: number; w: number; h: number } | null } = {}) {
  const ctx = canvas.getContext('2d')!;
  if (canvas.width !== doc.width) canvas.width = doc.width;
  if (canvas.height !== doc.height) canvas.height = doc.height;
  ctx.clearRect(0, 0, doc.width, doc.height);
  for (const l of doc.layers) {
    if (!l.visible) continue;
    if (l.type === 'background') drawBackground(ctx, l, doc.width, doc.height);
    else if (l.type === 'shape') drawShape(ctx, l);
    else if (l.type === 'text') drawText(ctx, l);
    else if (l.type === 'image') drawImageLayer(ctx, l);
    else if (l.type === 'paint') drawPaintLayer(ctx, l);
  }
  if (opts.showSelection && doc.selectedId) {
    const l = doc.layers.find((x) => x.id === doc.selectedId);
    if (l && l.type !== 'background') {
      ctx.save();
      ctx.strokeStyle = '#ff2333'; ctx.lineWidth = Math.max(2, doc.width / 640); ctx.setLineDash([doc.width / 110, doc.width / 180]);
      ctx.translate(l.x + l.width / 2, l.y + l.height / 2);
      ctx.rotate((num(l.rotation) * Math.PI) / 180);
      ctx.strokeRect(-l.width / 2, -l.height / 2, l.width, l.height);
      ctx.setLineDash([]);
      ctx.fillStyle = '#ff2333';
      ctx.beginPath(); ctx.arc(l.width / 2, l.height / 2, Math.max(5, doc.width / 190), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
  }
  const cr = opts.cropRect;
  if (cr && cr.w > 1 && cr.h > 1) {
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(0, 0, doc.width, Math.max(0, cr.y));
    ctx.fillRect(0, cr.y + cr.h, doc.width, Math.max(0, doc.height - (cr.y + cr.h)));
    ctx.fillRect(0, cr.y, Math.max(0, cr.x), cr.h);
    ctx.fillRect(cr.x + cr.w, cr.y, Math.max(0, doc.width - (cr.x + cr.w)), cr.h);
    ctx.strokeStyle = '#ff2333';
    ctx.lineWidth = Math.max(2, doc.width / 640);
    ctx.setLineDash([doc.width / 110, doc.width / 180]);
    ctx.strokeRect(cr.x, cr.y, cr.w, cr.h);
    ctx.setLineDash([]);
    ctx.restore();
  }
}

function pointToLocal(l: EditorLayer, px: number, py: number): { u: number; v: number; lx: number; ly: number } {
  const a = (-num(l.rotation) * Math.PI) / 180;
  const dx = px - (l.x + l.width / 2), dy = py - (l.y + l.height / 2);
  const rx = dx * Math.cos(a) - dy * Math.sin(a);
  const ry = dx * Math.sin(a) + dy * Math.cos(a);
  const lx = rx + l.width / 2, ly = ry + l.height / 2;
  let u = lx / Math.max(1, l.width), v = ly / Math.max(1, l.height);
  // Mirrored layers draw flipped, so brush strokes must be stored in unflipped layer space.
  if (l.flipH) u = 1 - u;
  if (l.flipV) v = 1 - v;
  return { u, v, lx, ly };
}

function hitLayer(l: EditorLayer, px: number, py: number): boolean {
  if (l.type === 'background') return true;
  const { lx, ly } = pointToLocal(l, px, py);
  return lx >= 0 && ly >= 0 && lx <= l.width && ly <= l.height;
}

function rasterSourceFor(asset: Asset): string {
  return asset.fileUrl || `/api/assets/${asset.id}/file`;
}

// ---------- Component ----------
type LayerEditorProps = {
  initialDoc?: EditorDoc | null;
  projectId?: string | null;
  mode: 'design' | 'photo';
  onChange?: (doc: EditorDoc) => void;
  onSavedAsset?: (asset: Asset) => void;
};

const LayerEditor = forwardRef<LayerEditorHandle, LayerEditorProps>(function LayerEditor({ initialDoc, projectId, mode, onChange, onSavedAsset }, ref) {
  const toast = useToast();
  const [doc, setDocState] = useState<EditorDoc>(() => (initialDoc ? clone(initialDoc) : mode === 'design' ? makeStarterDoc('youtube') : makeBlankDoc(1600, 1000, 'Photo edit')));
  const docRef = useRef(doc);
  const [historyLen, setHistoryLen] = useState(0);
  const [redoLen, setRedoLen] = useState(0);
  const historyRef = useRef<EditorDoc[]>([]);
  const redoRef = useRef<EditorDoc[]>([]);
  const [rasterTick, setRasterTick] = useState(0);
  const [tool, setTool] = useState<'select' | 'brush' | 'erase' | 'eyedropper' | 'crop'>('select');
  const [brushSize, setBrushSize] = useState(44);
  const [brushOpacity, setBrushOpacity] = useState(1);
  const [brushHardness, setBrushHardness] = useState(0.85);
  const [brushColor, setBrushColor] = useState('#ff2333');
  const [cropRect, setCropRect] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [plugins, setPlugins] = useState<PhotoPlugin[]>(() => loadPhotoPlugins());
  const [zoom, setZoom] = useState(0); // 0 = fit
  const [pickerOpen, setPickerOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportFormat, setExportFormat] = useState<'png' | 'jpeg' | 'webp'>('png');
  const [layersCollapsed, setLayersCollapsed] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const lutFileRef = useRef<HTMLInputElement>(null);
  const pluginFileRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{ layerId: string; offX: number; offY: number; startDoc: EditorDoc; moved: boolean } | null>(null);
  const eraseRef = useRef<{ layerId: string; startDoc: EditorDoc; lastU: number; lastV: number; lastT: number } | null>(null);
  const brushRef = useRef<{ layerId: string; startDoc: EditorDoc; lastU: number; lastV: number; lastT: number } | null>(null);
  const cropDragRef = useRef<{ x: number; y: number } | null>(null);
  const cropRectRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const selected = useMemo(() => doc.layers.find((l) => l.id === doc.selectedId) || null, [doc]);

  const syncDoc = useCallback((next: EditorDoc) => {
    docRef.current = next;
    setDocState(next);
  }, []);

  const pushHistory = useCallback((snapshot: EditorDoc) => {
    historyRef.current.push(clone(snapshot));
    if (historyRef.current.length > 36) historyRef.current.shift();
    redoRef.current = [];
    setHistoryLen(historyRef.current.length);
    setRedoLen(0);
  }, []);

  const commit = useCallback((next: EditorDoc) => {
    pushHistory(docRef.current);
    syncDoc(next);
  }, [pushHistory, syncDoc]);

  const updateLayer = useCallback((id: string, patch: Partial<EditorLayer>, history = true, fit = false) => {
    const cur = docRef.current;
    const layers = cur.layers.map((l) => {
      if (l.id !== id) return l;
      let next = { ...l, ...patch };
      if (fit && next.type === 'text') next = fitText(next);
      return next;
    });
    const next = { ...cur, layers };
    if (history) pushHistory(cur);
    syncDoc(next);
  }, [pushHistory, syncDoc]);

  const updateFilters = useCallback((id: string, patch: Partial<ImageFilters>) => {
    const cur = docRef.current;
    const layers = cur.layers.map((l) => (l.id === id ? { ...l, filters: normalizeFilters({ ...(l.filters || {}), ...patch }) } : l));
    pushHistory(cur);
    syncDoc({ ...cur, layers });
  }, [pushHistory, syncDoc]);

  // initial / external document loading
  const loadDocument = useCallback((next: EditorDoc) => {
    const hydrated: EditorDoc = {
      name: next.name || 'Untitled',
      width: Math.max(64, Math.round(num(next.width, 1024))),
      height: Math.max(64, Math.round(num(next.height, 1024))),
      selectedId: null,
      layers: (next.layers || []).map((l) => {
        const clean: EditorLayer = { ...baseLayer({ name: l.name || 'Layer', type: l.type || 'shape' }), ...l };
        if (clean.type === 'image') clean.filters = normalizeFilters(clean.filters);
        return clean;
      }),
    };
    historyRef.current = [];
    redoRef.current = [];
    setHistoryLen(0); setRedoLen(0);
    rasterCache.clear(); maskScratch.clear();
    syncDoc(hydrated);
    setRasterTick((t) => t + 1);
  }, [syncDoc]);

  useEffect(() => {
    if (initialDoc) loadDocument(initialDoc);
    // Canvas text uses web fonts; redraw once they are ready.
    let alive = true;
    const fonts = (document as any).fonts;
    if (fonts?.ready?.then) fonts.ready.then(() => { if (alive) setRasterTick((t) => t + 1); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    onChangeRef.current?.(doc);
  }, [doc]);

  // Build processed rasters for all image layers whenever filters/src/size change.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let changed = false;
      for (const l of doc.layers) {
        if (l.type !== 'image' || !l.src) continue;
        const key = rasterKey(l);
        if (!rasterCache.has(key)) {
          const built = await buildRaster(l);
          if (cancelled) return;
          if (built) changed = true;
        }
      }
      if (changed && !cancelled) setRasterTick((t) => t + 1);
    })();
    return () => { cancelled = true; };
  }, [doc.layers, rasterTick]);

  // Redraw preview canvas.
  useEffect(() => {
    const cvs = canvasRef.current;
    if (!cvs) return;
    const raf = requestAnimationFrame(() => drawDocToCanvas(cvs, doc, { showSelection: true, cropRect }));
    return () => cancelAnimationFrame(raf);
  }, [doc, rasterTick, cropRect]);

  const addAssetLayer = useCallback(async (asset: Asset, opts: { behind?: boolean; fitToCanvas?: boolean } = {}) => {
    const src = rasterSourceFor(asset);
    let natW = num(asset.meta?.width, 1024), natH = num(asset.meta?.height, 1024);
    try {
      const img = await loadImage(src);
      natW = img.naturalWidth || natW; natH = img.naturalHeight || natH;
    } catch {
      toast.error('Could not load that image into the canvas.');
      return;
    }
    const cur = docRef.current;
    let x = 0, y = 0, width = 0, height = 0;
    if (opts.behind || opts.fitToCanvas) {
      x = 0; y = 0; width = cur.width; height = cur.height;
    } else {
      const scale = Math.min((cur.width * 0.78) / natW, (cur.height * 0.78) / natH, 1.5);
      width = Math.round(natW * scale); height = Math.round(natH * scale);
      x = Math.round((cur.width - width) / 2); y = Math.round((cur.height - height) / 2);
    }
    const layer = baseLayer({
      id: rid(), name: asset.name.replace(/\.[^.]+$/, ''), type: 'image', x, y, width, height, src, assetId: asset.id,
      filters: normalizeFilters({}), colorKey: { enabled: false, tolerance: 42, corner: 'top-left' }, eraseStrokes: [],
      locked: Boolean(opts.behind), opacity: 1,
    });
    const layers = [...cur.layers];
    if (opts.behind) {
      let insertAt = 0;
      layers.forEach((l, i) => { if (l.type === 'background') insertAt = i + 1; });
      layers.splice(insertAt, 0, layer);
    } else layers.push(layer);
    const next: EditorDoc = { ...cur, layers, selectedId: layer.id };
    pushHistory(cur);
    syncDoc(next);
    setTool('select');
    setRasterTick((t) => t + 1);
    try { await buildRaster(layer); setRasterTick((t) => t + 1); } catch {}
  }, [pushHistory, syncDoc, toast]);

  const addText = useCallback(() => {
    const cur = docRef.current;
    const l = textLayer({
      name: 'Headline', text: 'NEW HEADLINE', x: Math.round(cur.width * 0.08), y: Math.round(cur.height * 0.38), width: Math.round(cur.width * 0.84),
      fontSize: Math.round(Math.min(cur.width, cur.height) * 0.12), fontFamily: 'Bebas Neue', fontWeight: 400, color: '#ffffff', strokeColor: '#050805', strokeWidth: 4, glowColor: '#ff2333', glowBlur: 0, lineHeight: 0.95, letterSpacing: 1,
    });
    pushHistory(cur);
    syncDoc({ ...cur, layers: [...cur.layers, l], selectedId: l.id });
  }, [pushHistory, syncDoc]);

  const addShape = useCallback((shape: EditorLayer['shape']) => {
    const cur = docRef.current;
    const size = Math.round(Math.min(cur.width, cur.height) * (shape === 'line' ? 0.4 : 0.28));
    const l = baseLayer({
      name: shape === 'circle' ? 'Circle' : shape === 'line' ? 'Line' : shape === 'roundRect' ? 'Rounded panel' : 'Rectangle', type: 'shape', shape,
      x: Math.round((cur.width - size) / 2), y: Math.round((cur.height - size) / 2), width: size, height: shape === 'line' ? 10 : size,
      fill: '#ff2333', stroke: '#ff2333', strokeShapeWidth: 0, radius: Math.round(size * 0.12), opacity: 0.95,
    });
    pushHistory(cur);
    syncDoc({ ...cur, layers: [...cur.layers, l], selectedId: l.id });
  }, [pushHistory, syncDoc]);

  const addBackground = useCallback(() => {
    const cur = docRef.current;
    const l = baseLayer({ name: 'Background 2', type: 'background', width: cur.width, height: cur.height, bgType: 'gradient', color1: '#1a231c', color2: '#060907', angle: 135 });
    pushHistory(cur);
    syncDoc({ ...cur, layers: [l, ...cur.layers], selectedId: l.id });
  }, [pushHistory, syncDoc]);

  const addPaintLayer = useCallback(() => {
    const cur = docRef.current;
    const n = cur.layers.filter((l) => l.type === 'paint').length + 1;
    const pl = baseLayer({ name: `Paint ${n}`, type: 'paint', x: 0, y: 0, width: cur.width, height: cur.height, paintStrokes: [], opacity: 1 });
    const layers = [...cur.layers];
    const idx = cur.layers.findIndex((l) => l.id === cur.selectedId);
    layers.splice(idx >= 0 ? idx + 1 : layers.length, 0, pl);
    pushHistory(cur);
    syncDoc({ ...cur, layers, selectedId: pl.id });
    setTool('brush');
  }, [pushHistory, syncDoc]);

  const handleUpload = useCallback(async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) { toast.error('Choose an image file (PNG, JPEG, WebP or GIF).'); return; }
    try {
      if (projectId) {
        const { asset } = await uploadAsset(file, { projectId, tags: ['layer', 'design', 'uploaded'], source: mode === 'photo' ? 'photo-studio' : 'design-studio' });
        await addAssetLayer(asset);
        toast.success(`Added "${asset.name}" as a layer.`);
      } else {
        const dataUrl = await new Promise<string>((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = reject; r.readAsDataURL(file); });
        const asset = { id: rid('local'), name: file.name, kind: 'image', meta: {}, fileUrl: dataUrl, file_url: dataUrl } as any as Asset;
        await addAssetLayer(asset);
        toast.info('Added local file as a layer. Save to the library to keep it in your assets.');
      }
    } catch (e: any) { toast.error(e.message || 'Upload failed.'); }
    finally { if (fileRef.current) fileRef.current.value = ''; }
  }, [addAssetLayer, mode, projectId, toast]);

  // Exports
  const renderExportBlob = useCallback(async (format: 'png' | 'jpeg' | 'webp', quality = 0.92): Promise<Blob | null> => {
    // Make sure every image raster is ready in the export cache.
    for (const l of docRef.current.layers) {
      if (l.type === 'image' && l.src && !rasterCache.has(rasterKey(l))) await buildRaster(l);
    }
    const c = document.createElement('canvas');
    c.width = docRef.current.width; c.height = docRef.current.height;
    drawDocToCanvas(c, docRef.current, { showSelection: false });
    const mime = format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';
    return await new Promise<Blob | null>((resolve) => c.toBlob((b) => resolve(b), mime, quality));
  }, []);

  const handleDownload = useCallback(async (format: 'png' | 'jpeg' | 'webp') => {
    setExporting(true);
    try {
      const blob = await renderExportBlob(format, 0.93);
      if (!blob) throw new Error('The canvas could not be exported.');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `${(docRef.current.name || 'modus-export').replace(/[^\w\-]+/g, '-').toLowerCase()}.${format === 'jpeg' ? 'jpg' : format}`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 3000);
      toast.success(`Downloaded ${format.toUpperCase()} at ${docRef.current.width}×${docRef.current.height}.`);
    } catch (e: any) { toast.error(e.message || 'Export failed.'); }
    finally { setExporting(false); }
  }, [renderExportBlob, toast]);

  const handleSaveLibrary = useCallback(async (format: 'png' | 'jpeg' | 'webp') => {
    setExporting(true);
    try {
      const blob = await renderExportBlob(format, 0.93);
      if (!blob) throw new Error('The canvas could not be exported.');
      const ext = format === 'jpeg' ? 'jpg' : format;
      const name = `${docRef.current.name || (mode === 'photo' ? 'Photo edit' : 'Design')}.${ext}`;
      const file = new File([blob], name, { type: blob.type });
      const { asset } = await uploadAsset(file, { name, projectId: projectId || null, tags: [mode, 'export', format], source: mode === 'photo' ? 'photo-studio' : 'design-studio', meta: { width: docRef.current.width, height: docRef.current.height, format } });
      toast.success(`Saved "${asset.name}" to the asset library.`);
      onSavedAsset?.(asset);
    } catch (e: any) { toast.error(e.message || 'Could not save to the library.'); }
    finally { setExporting(false); }
  }, [mode, onSavedAsset, projectId, renderExportBlob, toast]);

  useImperativeHandle(ref, () => ({
    loadDocument,
    getDocument: () => docRef.current,
    addAssetLayer,
    exportImage: (format, quality = 0.92) => renderExportBlob(format, quality),
  }), [loadDocument, addAssetLayer, renderExportBlob]);

  // Undo / redo
  const undo = useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    redoRef.current.push(clone(docRef.current));
    syncDoc(prev);
    setHistoryLen(historyRef.current.length); setRedoLen(redoRef.current.length);
  }, [syncDoc]);
  const redo = useCallback(() => {
    const next = redoRef.current.pop();
    if (!next) return;
    historyRef.current.push(clone(docRef.current));
    syncDoc(next);
    setHistoryLen(historyRef.current.length); setRedoLen(redoRef.current.length);
  }, [syncDoc]);

  // Layers actions
  const duplicateSelected = useCallback(() => {
    const cur = docRef.current; const l = cur.layers.find((x) => x.id === cur.selectedId);
    if (!l) return;
    const copy: EditorLayer = { ...clone(l), id: rid(), name: `${l.name} copy`, x: l.x + 24, y: l.y + 24, locked: false };
    pushHistory(cur);
    syncDoc({ ...cur, layers: [...cur.layers, copy], selectedId: copy.id });
  }, [pushHistory, syncDoc]);

  const deleteSelected = useCallback(() => {
    const cur = docRef.current; const l = cur.layers.find((x) => x.id === cur.selectedId);
    if (!l) return;
    if (l.locked) { toast.info('Unlock the layer before deleting it.'); return; }
    if (cur.layers.length <= 1) { toast.info('A document needs at least one layer.'); return; }
    pushHistory(cur);
    syncDoc({ ...cur, layers: cur.layers.filter((x) => x.id !== l.id), selectedId: null });
    if (l.type === 'image' || l.type === 'paint') maskScratch.delete(l.id);
    if (l.type === 'image') setTool((t) => (t === 'erase' ? 'select' : t));
  }, [pushHistory, syncDoc, toast]);

  const moveLayer = useCallback((dir: 1 | -1) => {
    const cur = docRef.current; const idx = cur.layers.findIndex((x) => x.id === cur.selectedId);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= cur.layers.length) return;
    const layers = [...cur.layers];
    [layers[idx], layers[target]] = [layers[target], layers[idx]];
    pushHistory(cur);
    syncDoc({ ...cur, layers });
  }, [pushHistory, syncDoc]);

  const toggleLayerFlag = useCallback((id: string, key: 'visible' | 'locked') => {
    const cur = docRef.current;
    const layers = cur.layers.map((l) => (l.id === id ? { ...l, [key]: !l[key] } : l));
    pushHistory(cur);
    syncDoc({ ...cur, layers });
  }, [pushHistory, syncDoc]);

  // Canvas pointer interactions
  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cvs = canvasRef.current!;
    const rect = cvs.getBoundingClientRect();
    return { x: ((e.clientX - rect.left) / rect.width) * docRef.current.width, y: ((e.clientY - rect.top) / rect.height) * docRef.current.height };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    const p = getPoint(e);
    const cur = docRef.current;
    const sel = cur.layers.find((l) => l.id === cur.selectedId);
    (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
    if (tool === 'eyedropper') {
      const cvs = canvasRef.current;
      if (cvs) {
        try {
          const px = Math.max(0, Math.min(cvs.width - 1, Math.round(p.x)));
          const py = Math.max(0, Math.min(cvs.height - 1, Math.round(p.y)));
          const d = cvs.getContext('2d')!.getImageData(px, py, 1, 1).data;
          if (d[3] < 4) toast.info('That spot is transparent. Pick a spot with color.');
          else {
            const hex = `#${[d[0], d[1], d[2]].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
            setBrushColor(hex);
            toast.info(`Picked ${hex}. The Brush tool uses this color.`);
          }
        } catch { toast.error('Could not read the canvas pixel.'); }
      }
      return;
    }
    if (tool === 'crop') {
      cropDragRef.current = { x: p.x, y: p.y };
      cropRectRef.current = null;
      setCropRect(null);
      return;
    }
    if (tool === 'brush') {
      let cur = docRef.current;
      const startDoc = clone(cur);
      let target = cur.layers.find((l) => l.id === cur.selectedId) || null;
      // Photoshop-style behavior: paint on the selected image or paint layer;
      // when the selected layer cannot hold pixels, start a new transparent Paint layer.
      if (!target || target.locked || (target.type !== 'image' && target.type !== 'paint')) {
        const pl = baseLayer({ name: 'Paint', type: 'paint', x: 0, y: 0, width: cur.width, height: cur.height, paintStrokes: [], opacity: 1 });
        cur = { ...cur, layers: [...cur.layers, pl], selectedId: pl.id };
        target = pl;
      }
      const loc = pointToLocal(target, p.x, p.y);
      const stroke: BrushStroke = { id: rid('br'), color: brushColor, size: brushSize, opacity: brushOpacity, hardness: brushHardness, points: [{ u: loc.u, v: loc.v }] };
      const layers = cur.layers.map((l) => (l.id === target!.id ? { ...l, paintStrokes: [...(l.paintStrokes || []), stroke] } : l));
      brushRef.current = { layerId: target.id, startDoc, lastU: loc.u, lastV: loc.v, lastT: performance.now() };
      syncDoc({ ...cur, layers });
      return;
    }
    if (tool === 'erase' && sel && sel.type === 'image' && !sel.locked) {
      const loc = pointToLocal(sel, p.x, p.y);
      const stroke: EraseStroke = { id: rid('st'), size: brushSize, opacity: brushOpacity, points: [{ u: loc.u, v: loc.v }] };
      const layers = cur.layers.map((l) => (l.id === sel.id ? { ...l, eraseStrokes: [...(l.eraseStrokes || []), stroke] } : l));
      eraseRef.current = { layerId: sel.id, startDoc: clone(cur), lastU: loc.u, lastV: loc.v, lastT: performance.now() };
      syncDoc({ ...cur, layers });
      return;
    }
    let hit: EditorLayer | null = null;
    for (let i = cur.layers.length - 1; i >= 0; i--) {
      const l = cur.layers[i];
      if (!l.visible) continue;
      if (hitLayer(l, p.x, p.y)) { hit = l; break; }
    }
    if (!hit) { if (cur.selectedId) syncDoc({ ...cur, selectedId: null }); return; }
    if (cur.selectedId !== hit.id) syncDoc({ ...cur, selectedId: hit.id });
    if (hit.locked || hit.type === 'background') return;
    dragRef.current = { layerId: hit.id, offX: p.x - hit.x, offY: p.y - hit.y, startDoc: clone(cur), moved: false };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = getPoint(e);
    const cur = docRef.current;
    if (tool === 'crop' && cropDragRef.current) {
      const start = cropDragRef.current;
      const x = Math.max(0, Math.min(cur.width, Math.round(Math.min(start.x, p.x))));
      const y = Math.max(0, Math.min(cur.height, Math.round(Math.min(start.y, p.y))));
      const x2 = Math.max(0, Math.min(cur.width, Math.round(Math.max(start.x, p.x))));
      const y2 = Math.max(0, Math.min(cur.height, Math.round(Math.max(start.y, p.y))));
      const rect = { x, y, w: x2 - x, h: y2 - y };
      cropRectRef.current = rect;
      setCropRect(rect);
      return;
    }
    if (brushRef.current) {
      const br = brushRef.current;
      if (performance.now() - br.lastT < 12) return;
      const l = cur.layers.find((x) => x.id === br.layerId);
      if (!l) return;
      const loc = pointToLocal(l, p.x, p.y);
      if (Math.hypot(loc.u - br.lastU, loc.v - br.lastV) < 0.0015) return;
      br.lastU = loc.u; br.lastV = loc.v; br.lastT = performance.now();
      const layers = cur.layers.map((x) => {
        if (x.id !== l.id) return x;
        const strokes = [...(x.paintStrokes || [])];
        const last = strokes[strokes.length - 1];
        if (!last) return x;
        strokes[strokes.length - 1] = { ...last, points: [...last.points, { u: loc.u, v: loc.v }] };
        return { ...x, paintStrokes: strokes };
      });
      syncDoc({ ...cur, layers });
      return;
    }
    if (eraseRef.current) {
      const er = eraseRef.current;
      if (performance.now() - er.lastT < 12) return;
      const l = cur.layers.find((x) => x.id === er.layerId);
      if (!l) return;
      const loc = pointToLocal(l, p.x, p.y);
      if (Math.hypot(loc.u - er.lastU, loc.v - er.lastV) < 0.003) return;
      er.lastU = loc.u; er.lastV = loc.v; er.lastT = performance.now();
      const layers = cur.layers.map((x) => {
        if (x.id !== l.id) return x;
        const strokes = [...(x.eraseStrokes || [])];
        const last = strokes[strokes.length - 1];
        if (!last) return x;
        strokes[strokes.length - 1] = { ...last, points: [...last.points, { u: loc.u, v: loc.v }] };
        return { ...x, eraseStrokes: strokes };
      });
      syncDoc({ ...cur, layers });
      return;
    }
    const drag = dragRef.current;
    if (!drag) return;
    const l = cur.layers.find((x) => x.id === drag.layerId);
    if (!l) return;
    const nx = Math.round(p.x - drag.offX), ny = Math.round(p.y - drag.offY);
    if (nx === l.x && ny === l.y) return;
    drag.moved = true;
    syncDoc({ ...cur, layers: cur.layers.map((x) => (x.id === drag.layerId ? { ...x, x: nx, y: ny } : x)) });
  };

  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    try { (e.currentTarget as HTMLCanvasElement).releasePointerCapture(e.pointerId); } catch {}
    if (tool === 'crop') {
      const cr = cropRectRef.current;
      cropDragRef.current = null;
      if (!cr || cr.w < 6 || cr.h < 6) { cropRectRef.current = null; setCropRect(null); }
      return;
    }
    if (brushRef.current) {
      const br = brushRef.current;
      brushRef.current = null;
      pushHistory(br.startDoc);
      return;
    }
    if (eraseRef.current) {
      const er = eraseRef.current;
      eraseRef.current = null;
      pushHistory(er.startDoc);
      return;
    }
    const drag = dragRef.current;
    if (drag) {
      dragRef.current = null;
      if (drag.moved) pushHistory(drag.startDoc);
    }
  };

  const setZoomStep = (delta: number) => {
    setZoom((z) => Math.max(25, Math.min(200, (z || 100) + delta)));
  };

  const fitsText = (_patch: Partial<EditorLayer>) => Boolean(selected && selected.type === 'text');
  const updateText = (patch: Partial<EditorLayer>) => { if (selected) updateLayer(selected.id, patch, true, fitsText(patch)); };
  const resetAdjustments = () => { if (selected) updateLayer(selected.id, { filters: normalizeFilters({}) }); };

  // One-click looks. Auto Tone samples the layer's own pixels and builds a histogram.
  const applyPreset = async (preset: PhotoPreset) => {
    const cur = docRef.current;
    const l = cur.layers.find((x) => x.id === cur.selectedId);
    if (!l || l.type !== 'image' || l.locked) return;
    let nextFilters: ImageFilters;
    if (preset.auto) {
      try {
        const img = await loadImage(l.src || '');
        const c = document.createElement('canvas');
        const size = 96;
        c.width = size; c.height = size;
        const cx2 = c.getContext('2d')!;
        cx2.drawImage(img, 0, 0, size, size);
        const d = cx2.getImageData(0, 0, size, size).data;
        const lumas: number[] = [];
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 8) continue;
          lumas.push((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255);
        }
        nextFilters = normalizeFilters({ ...normalizeFilters({}), ...autoToneFromLuma(lumas) });
        const nowCur = docRef.current;
        const layers = nowCur.layers.map((x) => (x.id === l.id ? { ...x, filters: nextFilters } : x));
        pushHistory(nowCur);
        syncDoc({ ...nowCur, layers });
        toast.info('Auto Tone set exposure, contrast, shadows and highlights from the photo histogram.');
      } catch {
        toast.error('Could not read the photo pixels for Auto Tone.');
      }
      return;
    }
    nextFilters = presetFilters(preset);
    const nowCur = docRef.current;
    const layers = nowCur.layers.map((x) => (x.id === l.id ? { ...x, filters: nextFilters } : x));
    pushHistory(nowCur);
    syncDoc({ ...nowCur, layers });
  };

  // Pro transform tools: flip, rotate 90 degrees, reset, center and fit on canvas.
  const transformSelected = (action: 'flipH' | 'flipV' | 'rotCW' | 'rotCCW' | 'reset' | 'center' | 'fit') => {
    const cur = docRef.current;
    const l = cur.layers.find((x) => x.id === cur.selectedId);
    if (!l || l.locked || l.type === 'background') return;
    const docW = cur.width, docH = cur.height;
    const normRot = (a: number) => { let r = ((a % 360) + 360) % 360; if (r > 180) r -= 360; return r; };
    let patch: Partial<EditorLayer> = {};
    if (action === 'flipH') patch = { flipH: !l.flipH };
    else if (action === 'flipV') patch = { flipV: !l.flipV };
    else if (action === 'rotCW' || action === 'rotCCW') {
      const delta = action === 'rotCW' ? 90 : -90;
      const rot = normRot(num(l.rotation) + delta);
      if (l.type === 'image') {
        const cx = l.x + l.width / 2, cy = l.y + l.height / 2;
        const nw = l.height, nh = l.width;
        patch = { rotation: rot, width: nw, height: nh, x: Math.round(cx - nw / 2), y: Math.round(cy - nh / 2) };
      } else patch = { rotation: rot };
    } else if (action === 'reset') {
      let rotation = 0, width = l.width, height = l.height, x = l.x, y = l.y;
      // Undo a 90-degree bounding-box swap when the layer sits at an odd quarter turn.
      if (l.type === 'image' && Math.abs(Math.round(num(l.rotation))) % 180 === 90) {
        const cx = l.x + l.width / 2, cy = l.y + l.height / 2;
        width = l.height; height = l.width;
        x = Math.round(cx - width / 2); y = Math.round(cy - height / 2);
      }
      patch = { rotation, flipH: false, flipV: false, width, height, x, y };
    } else if (action === 'center') {
      patch = { x: Math.round((docW - l.width) / 2), y: Math.round((docH - l.height) / 2) };
    } else if (action === 'fit') {
      if (l.type === 'text') patch = { x: 0, width: docW };
      else patch = { x: 0, y: 0, width: docW, height: docH };
    }
    updateLayer(l.id, patch, true, action === 'fit' && l.type === 'text');
  };

  // Crop the document to the rectangle drawn with the Crop tool.
  const applyCrop = () => {
    const cur = docRef.current;
    const cr = cropRectRef.current || cropRect;
    if (!cr) { toast.info('Drag a rectangle on the canvas with the Crop tool first.'); return; }
    const x = Math.max(0, Math.min(cur.width - 8, Math.round(cr.x)));
    const y = Math.max(0, Math.min(cur.height - 8, Math.round(cr.y)));
    const w = Math.max(8, Math.min(cur.width - x, Math.round(cr.w)));
    const h = Math.max(8, Math.min(cur.height - y, Math.round(cr.h)));
    const layers = cur.layers.map((l) => (l.type === 'background' ? { ...l, x: 0, y: 0, width: w, height: h } : { ...l, x: l.x - x, y: l.y - y }));
    pushHistory(cur);
    cropRectRef.current = null;
    setCropRect(null);
    syncDoc({ ...cur, width: w, height: h, layers });
    toast.success(`Cropped the canvas to ${w} × ${h}.`);
  };

  // Import a Photoshop-compatible 3D .cube LUT onto the selected image layer.
  const importLut = async (file: File | undefined, targetId?: string) => {
    if (!file) return;
    const id = targetId || docRef.current.selectedId;
    try {
      const parsed = parseCubeLut(await file.text(), file.name);
      const cur = docRef.current;
      const layer = cur.layers.find((l) => l.id === id);
      if (!layer || layer.type !== 'image') { toast.error('Select an image layer first, then import a .cube LUT.'); return; }
      if (layer.locked) { toast.error('Unlock the image layer before adding a LUT.'); return; }
      updateFilters(layer.id, { lut: { name: parsed.name, size: parsed.size, data: parsed.data, strength: 1 } });
      toast.success(`Applied "${parsed.name}" (${parsed.size}×${parsed.size}×${parsed.size}) to ${layer.name}.`);
    } catch (e: any) {
      toast.error(e.message || 'Could not load that .cube LUT.');
    } finally {
      if (lutFileRef.current) lutFileRef.current.value = '';
    }
  };

  // MODUS plugin packs: JSON adjustment presets stored in this browser only.
  const importPlugin = async (file: File | undefined) => {
    if (!file) return;
    try {
      const plugin = parsePhotoPlugin(await file.text(), file.name);
      const next = [...plugins.filter((p) => p.id !== plugin.id), plugin];
      setPlugins(next);
      savePhotoPlugins(next);
      toast.success(`Plugin "${plugin.name}" installed with ${plugin.presets.length} preset${plugin.presets.length === 1 ? '' : 's'}.`);
    } catch (e: any) {
      toast.error(e.message || 'Could not load that plugin file.');
    } finally {
      if (pluginFileRef.current) pluginFileRef.current.value = '';
    }
  };

  const removePlugin = (id: string) => {
    const next = plugins.filter((p) => p.id !== id);
    setPlugins(next);
    savePhotoPlugins(next);
    toast.info('Plugin removed from this browser.');
  };

  const applyPluginPreset = (preset: PhotoPluginPreset) => {
    const cur = docRef.current;
    const l = cur.layers.find((x) => x.id === cur.selectedId);
    if (!l || l.type !== 'image' || l.locked) { toast.info('Select an unlocked image layer to apply a plugin preset.'); return; }
    updateLayer(l.id, { filters: normalizeFilters(preset.filters) });
    toast.success(`Applied plugin preset "${preset.name}".`);
  };

  const downloadExamplePlugin = () => {
    const blob = new Blob([JSON.stringify(EXAMPLE_PLUGIN, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'modus-photo-plugin-example.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 3000);
  };

  const chooseTool = (next: typeof tool) => {
    setTool(next);
    if (next !== 'crop') { cropRectRef.current = null; setCropRect(null); }
  };
  const cursor = tool === 'select' ? 'default' : 'crosshair';
  const canvasStyle: React.CSSProperties = zoom === 0
    ? { maxWidth: '100%', maxHeight: '68vh', width: 'auto', height: 'auto', display: 'block', cursor }
    : { width: `${(doc.width * zoom) / 100}px`, height: 'auto', maxWidth: 'none', display: 'block', cursor };

  return (
    <div className="le-root">
      <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => handleUpload(e.target.files?.[0])} />
      <input ref={lutFileRef} type="file" accept=".cube,text/plain" hidden onChange={(e) => importLut(e.target.files?.[0], selected?.id)} />
      <input ref={pluginFileRef} type="file" accept=".json,application/json" hidden onChange={(e) => importPlugin(e.target.files?.[0])} />
      <div className="le-toolbar">
        <div className="le-toolbar-group">
          <button className="btn btn-sm" onClick={undo} disabled={!historyLen} title="Undo (keeps 36 steps)"><Undo2 size={14} />Undo</button>
          <button className="btn btn-sm btn-icon" onClick={redo} disabled={!redoLen} title="Redo"><Redo2 size={14} /></button>
        </div>
        <div className="le-toolbar-group">
          <button className="btn btn-sm btn-soft" onClick={() => setPickerOpen(true)}><ImageIcon size={14} />Add image</button>
          <button className="btn btn-sm" onClick={() => fileRef.current?.click()}><Upload size={14} />Upload</button>
          <button className="btn btn-sm" onClick={addText}><Type size={14} />Text</button>
          <button className="btn btn-sm btn-icon" onClick={() => addShape('rect')} title="Add rectangle"><Square size={14} /></button>
          <button className="btn btn-sm btn-icon" onClick={() => addShape('roundRect')} title="Add rounded panel"><Square size={14} style={{ borderRadius: 4 }} /></button>
          <button className="btn btn-sm btn-icon" onClick={() => addShape('circle')} title="Add circle"><CircleIcon size={14} /></button>
          <button className="btn btn-sm btn-icon" onClick={addBackground} title="Add background layer"><PaintBucket size={14} /></button>
        </div>
        <div className="le-toolbar-group">
          <button className={cx('btn btn-sm', tool === 'select' && 'active')} onClick={() => chooseTool('select')} title="Select and move a layer"><MousePointer2 size={14} />Select</button>
          <button className={cx('btn btn-sm', tool === 'brush' && 'active')} onClick={() => chooseTool('brush')} title="Paint on the selected image or paint layer"><Brush size={14} />Brush</button>
          <button className={cx('btn btn-sm', tool === 'eyedropper' && 'active')} onClick={() => chooseTool('eyedropper')} title="Pick a color from the canvas"><Pipette size={14} />Eyedropper</button>
          <button className={cx('btn btn-sm', tool === 'erase' && 'active')} onClick={() => chooseTool('erase')} disabled={!selected || selected.type !== 'image' || selected.locked} title="Erase selected image layer with a soft mask brush"><Eraser size={14} />Mask brush</button>
          <button className={cx('btn btn-sm', tool === 'crop' && 'active')} onClick={() => chooseTool('crop')} title="Drag a rectangle on the canvas, then Apply crop"><Crop size={14} />Crop</button>
        </div>
        <div className="le-toolbar-spacer" />
        <div className="le-toolbar-group">
          <div className="le-zoom">
            <button className="btn btn-sm btn-icon btn-ghost" onClick={() => setZoomStep(-25)} title="Zoom out"><Minus size={13} /></button>
            <button className="le-zoom-label mono" onClick={() => setZoom(0)} title="Fit to stage">{zoom === 0 ? 'FIT' : `${zoom}%`}</button>
            <button className="btn btn-sm btn-icon btn-ghost" onClick={() => setZoomStep(25)} title="Zoom in"><Plus size={13} /></button>
            <button className="btn btn-sm btn-icon btn-ghost" onClick={() => setZoom(0)} title="Fit to stage"><Maximize size={13} /></button>
          </div>
        </div>
        <div className="le-toolbar-group">
          <select className="select input-sm le-format-select" value={exportFormat} onChange={(e) => setExportFormat(e.target.value as any)} title="Export format" aria-label="Export format">
            <option value="png">PNG (transparency)</option>
            <option value="jpeg">JPEG</option>
            <option value="webp">WebP</option>
          </select>
          <button className="btn btn-sm" onClick={() => handleDownload(exportFormat)} disabled={exporting} title={`Download ${exportFormat.toUpperCase()}`}><Download size={14} />Download</button>
          <button className="btn btn-sm btn-primary" onClick={() => handleSaveLibrary(exportFormat)} disabled={exporting}>{exporting ? <Spinner size={13} /> : <Save size={14} />}Save to library</button>
        </div>
      </div>

      {tool === 'erase' && selected?.type === 'image' && (
        <div className="le-brush-bar">
          <Eraser size={14} className="accent" />
          <span className="label">MASK BRUSH</span>
          <span className="fs-12 muted">Drag on the canvas to erase the selected image layer. Strokes stay editable in history and autosave.</span>
          <div className="le-brush-controls">
            <RangeField label="Size" value={brushSize} min={4} max={200} step={2} suffix="px" onChange={setBrushSize} />
            <RangeField label="Opacity" value={brushOpacity} min={0.1} max={1} step={0.05} onChange={setBrushOpacity} />
          </div>
        </div>
      )}

      {tool === 'brush' && (
        <div className="le-brush-bar">
          <Brush size={14} className="accent" />
          <span className="label">BRUSH</span>
          <span className="fs-12 muted">Paint on the selected image or paint layer. A locked, text, shape or background layer starts a new Paint layer.</span>
          <div className="le-brush-controls">
            <label className="le-brush-color" title="Brush color">
              <input type="color" value={brushColor} onChange={(e) => setBrushColor(e.target.value)} aria-label="Brush color" />
              <span className="mono">{brushColor}</span>
            </label>
            <RangeField label="Size" value={brushSize} min={2} max={240} step={2} suffix="px" onChange={setBrushSize} />
            <RangeField label="Opacity" value={brushOpacity} min={0.05} max={1} step={0.05} onChange={setBrushOpacity} />
            <RangeField label="Hardness" value={brushHardness} min={0} max={1} step={0.05} onChange={setBrushHardness} />
          </div>
        </div>
      )}

      {tool === 'eyedropper' && (
        <div className="le-brush-bar">
          <Pipette size={14} className="accent" />
          <span className="label">EYEDROPPER</span>
          <span className="fs-12 muted">Click the canvas to pick the color that the Brush tool uses.</span>
          <div className="le-brush-controls">
            <label className="le-brush-color" title="Picked color">
              <input type="color" value={brushColor} onChange={(e) => setBrushColor(e.target.value)} aria-label="Picked brush color" />
              <span className="mono">{brushColor}</span>
            </label>
            <button className="btn btn-sm" onClick={() => chooseTool('brush')}><Brush size={13} />Switch to Brush</button>
          </div>
        </div>
      )}

      {tool === 'crop' && (
        <div className="le-brush-bar">
          <Crop size={14} className="accent" />
          <span className="label">CROP</span>
          <span className="fs-12 muted">{cropRect ? `${cropRect.w} × ${cropRect.h} at ${cropRect.x}, ${cropRect.y}` : 'Drag a rectangle on the canvas to set the crop area.'}</span>
          <div className="le-brush-controls">
            <button className="btn btn-sm btn-primary" onClick={applyCrop} disabled={!cropRect || cropRect.w < 6 || cropRect.h < 6}>Apply crop</button>
            <button className="btn btn-sm" onClick={() => { cropRectRef.current = null; setCropRect(null); }}>Cancel</button>
          </div>
        </div>
      )}

      <div className="le-body">
        {/* Layers panel */}
        <aside className="le-panel le-layers">
          <div className="le-panel-head">
            <div className="le-panel-title"><Layers size={15} />Layers <span className="le-count">{doc.layers.length}</span></div>
            <button className="btn btn-ghost btn-sm btn-icon" onClick={() => setLayersCollapsed((v) => !v)} title={layersCollapsed ? 'Expand layer list' : 'Collapse layer list'}>{layersCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}</button>
          </div>
          {!layersCollapsed && (
            <>
              <div className="le-layer-list">
                {[...doc.layers].reverse().map((l) => (
                  <div key={l.id} className={cx('le-layer-item', l.id === doc.selectedId && 'active', !l.visible && 'is-hidden')}>
                    <button className="le-layer-main" onClick={() => syncDoc({ ...docRef.current, selectedId: l.id })} title={l.name}>
                      <span className="le-layer-icon">{l.type === 'text' ? <Type size={13} /> : l.type === 'image' ? <ImageIcon size={13} /> : l.type === 'paint' ? <Brush size={13} /> : l.type === 'background' ? <PaintBucket size={13} /> : l.shape === 'circle' ? <CircleIcon size={13} /> : <Square size={13} />}</span>
                      <span className="le-layer-name">{l.name}</span>
                    </button>
                    <button className="le-mini-btn" onClick={() => toggleLayerFlag(l.id, 'visible')} title={l.visible ? 'Hide layer' : 'Show layer'}>{l.visible ? <Eye size={13} /> : <EyeOff size={13} />}</button>
                    <button className="le-mini-btn" onClick={() => toggleLayerFlag(l.id, 'locked')} title={l.locked ? 'Unlock layer' : 'Lock layer'}>{l.locked ? <Lock size={13} /> : <LockOpen size={13} />}</button>
                  </div>
                ))}
              </div>
              <div className="le-layer-actions">
                <button className="btn btn-sm btn-icon" onClick={addPaintLayer} title="New paint layer" aria-label="New paint layer"><Brush size={14} /></button>
                <button className="btn btn-sm btn-icon" onClick={() => moveLayer(1)} disabled={!selected} title="Bring forward"><ArrowUp size={14} /></button>
                <button className="btn btn-sm btn-icon" onClick={() => moveLayer(-1)} disabled={!selected} title="Send backward"><ArrowDown size={14} /></button>
                <button className="btn btn-sm btn-icon" onClick={duplicateSelected} disabled={!selected} title="Duplicate layer"><Copy size={14} /></button>
                <button className="btn btn-sm btn-icon btn-danger" onClick={deleteSelected} disabled={!selected} title="Delete layer"><Trash2 size={14} /></button>
              </div>
              <div className="le-layers-hint">Top of the list draws in front. Lock the background or logos to protect them while dragging.</div>
            </>
          )}
        </aside>

        {/* Canvas stage */}
        <section className="le-stage">
          <div className="le-stage-top">
            <div className="row gap-8" style={{ minWidth: 0 }}>
              <span className="badge badge-green">{doc.width} × {doc.height}</span>
              <span className="fs-12 muted truncate">{doc.name}</span>
            </div>
            <div className="fs-11 muted">{selected ? `Selected: ${selected.name}` : tool === 'erase' ? 'Mask brush: choose an unlocked image layer' : tool === 'brush' ? 'Brush: drag on the canvas to paint' : tool === 'crop' ? 'Crop: drag a rectangle on the canvas' : tool === 'eyedropper' ? 'Eyedropper: click the canvas to pick a color' : 'Click a layer on the canvas to select and drag it'}</div>
          </div>
          <div className={cx('le-canvas-scroll', zoom !== 0 && 'zoomed')} ref={stageRef}>
            <div className={cx('le-canvas-wrap', `mode-${mode}`)}>
              <canvas ref={canvasRef} width={doc.width} height={doc.height} style={canvasStyle} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} />
            </div>
          </div>
          <div className="le-stage-foot">
            <span><span className="le-dot" />Autosaves to this project as you work</span>
            <span className="mono">{selected ? `${Math.round(selected.x)}, ${Math.round(selected.y)} · ${Math.round(selected.width)}×${Math.round(selected.height)}` : 'No layer selected'}</span>
          </div>
        </section>

        {/* Inspector */}
        <aside className="le-panel le-inspector">
          <div className="le-panel-head">
            <div className="le-panel-title"><Sparkles size={15} />Inspector</div>
            {selected && <span className="badge">{selected.type}</span>}
          </div>
          {!selected ? (
            <div className="le-inspector-empty">
              <div className="empty-icon"><MousePointer2 size={20} /></div>
              <strong>Select a layer</strong>
              <p>Choose a layer in the list or click it on the canvas. Add images, text, shapes and backgrounds from the toolbar.</p>
            </div>
          ) : (
            <div className="le-inspector-body">
              <label className="field">
                <span className="label">LAYER NAME</span>
                <input className="input input-sm" value={selected.name} onChange={(e) => updateLayer(selected.id, { name: e.target.value }, false)} disabled={selected.locked && selected.type !== 'background'} />
              </label>

              {selected.type !== 'background' && (
                <>
                  <div className="le-grid-2">
                    <label className="field"><span className="label">X</span><input className="input input-sm" type="number" value={Math.round(selected.x)} onChange={(e) => updateLayer(selected.id, { x: num(e.target.value) }, false)} disabled={selected.locked} /></label>
                    <label className="field"><span className="label">Y</span><input className="input input-sm" type="number" value={Math.round(selected.y)} onChange={(e) => updateLayer(selected.id, { y: num(e.target.value) }, false)} disabled={selected.locked} /></label>
                    <label className="field"><span className="label">WIDTH</span><input className="input input-sm" type="number" value={Math.round(selected.width)} onChange={(e) => updateLayer(selected.id, { width: Math.max(8, num(e.target.value)) }, false, selected.type === 'text')} disabled={selected.locked} /></label>
                    <label className="field"><span className="label">HEIGHT</span><input className="input input-sm" type="number" value={Math.round(selected.height)} onChange={(e) => updateLayer(selected.id, { height: Math.max(4, num(e.target.value)) }, false)} disabled={selected.locked || selected.type === 'text'} /></label>
                  </div>
                  <div className="le-grid-2">
                    <RangeField label="Rotation" value={num(selected.rotation)} min={-180} max={180} step={1} suffix="°" onChange={(v) => updateLayer(selected.id, { rotation: v }, false)} disabled={selected.locked} />
                    <RangeField label="Opacity" value={num(selected.opacity, 1)} min={0.05} max={1} step={0.01} onChange={(v) => updateLayer(selected.id, { opacity: v }, false)} disabled={selected.locked} />
                  </div>
                  <label className="field">
                    <span className="label">BLEND MODE</span>
                    <select className="select input-sm" value={selected.blendMode} onChange={(e) => updateLayer(selected.id, { blendMode: e.target.value })} disabled={selected.locked}>
                      {BLEND_MODES.map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </label>

                  <section className="ph-section">
                    <div className="ph-section-head">
                      <span className="ph-sec-icon"><Frame size={13} /></span>
                      <div><strong>Transform</strong><span>Flip, rotate 90°, reset, center and fit the layer</span></div>
                    </div>
                    <div className="ph-transform-grid">
                      <button type="button" className="btn btn-sm" onClick={() => transformSelected('flipH')} disabled={selected.locked} title="Flip the layer horizontally"><FlipHorizontal2 size={13} />Flip H</button>
                      <button type="button" className="btn btn-sm" onClick={() => transformSelected('flipV')} disabled={selected.locked} title="Flip the layer vertically"><FlipVertical2 size={13} />Flip V</button>
                      <button type="button" className="btn btn-sm" onClick={() => transformSelected('rotCW')} disabled={selected.locked} title={selected.type === 'image' ? 'Rotate 90° clockwise (swaps width and height)' : 'Rotate 90° clockwise'}><RotateCw size={13} />90° CW</button>
                      <button type="button" className="btn btn-sm" onClick={() => transformSelected('rotCCW')} disabled={selected.locked} title={selected.type === 'image' ? 'Rotate 90° counter-clockwise (swaps width and height)' : 'Rotate 90° counter-clockwise'}><RotateCcw size={13} />90° CCW</button>
                      <button type="button" className="btn btn-sm" onClick={() => transformSelected('reset')} disabled={selected.locked} title="Reset rotation and flips"><Undo2 size={13} />Reset</button>
                      <button type="button" className="btn btn-sm" onClick={() => transformSelected('center')} disabled={selected.locked} title="Center the layer on the canvas"><Crosshair size={13} />Center</button>
                      <button type="button" className="btn btn-sm ph-span-2" onClick={() => transformSelected('fit')} disabled={selected.locked} title="Fit the layer to the full canvas"><Maximize2 size={13} />Fit to canvas</button>
                    </div>
                  </section>
                </>
              )}

              {selected.type === 'image' && (
                <>
                  <section className="ph-section">
                    <div className="ph-section-head">
                      <span className="ph-sec-icon"><Wand2 size={13} /></span>
                      <div><strong>Presets</strong><span>One-click looks — Auto Tone reads this photo's histogram</span></div>
                    </div>
                    <div className="ph-preset-grid">
                      {PHOTO_PRESETS.map((preset) => (
                        <button key={preset.id} type="button" className={cx('ph-preset-chip', preset.id === 'original' && 'is-reset')} onClick={() => applyPreset(preset)} disabled={selected.locked} title={preset.hint}>
                          {preset.auto && <Sparkles size={11} />}{preset.label}
                        </button>
                      ))}
                    </div>
                  </section>

                  <section className="ph-section">
                    <div className="ph-section-head">
                      <span className="ph-sec-icon"><SlidersHorizontal size={13} /></span>
                      <div><strong>Adjust</strong><span>Non-destructive light, color and detail controls</span></div>
                      <button className="btn btn-ghost btn-sm" onClick={resetAdjustments} disabled={selected.locked}><RotateCcw size={12} />Reset</button>
                    </div>
                    <div className="ph-subhead"><Sun size={12} />LIGHT</div>
                    <RangeField label="Exposure" value={selected.filters?.exposure ?? 0} min={-2} max={2} step={0.02} suffix=" EV" disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { exposure: v })} />
                    <RangeField label="Contrast" value={selected.filters?.contrast ?? 1} min={0.2} max={2} step={0.01} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { contrast: v })} />
                    <RangeField label="Highlights" value={selected.filters?.highlights ?? 0} min={-1} max={1} step={0.01} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { highlights: v })} />
                    <RangeField label="Shadows" value={selected.filters?.shadows ?? 0} min={-1} max={1} step={0.01} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { shadows: v })} />
                    <RangeField label="Brightness" value={selected.filters?.brightness ?? 1} min={0.2} max={2} step={0.01} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { brightness: v })} />

                    <div className="ph-subhead"><SlidersHorizontal size={12} />LEVELS</div>
                    <div className="le-grid-3">
                      <RangeField label="Black point" value={selected.filters?.levelsBlack ?? 0} min={0} max={0.6} step={0.01} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { levelsBlack: v })} />
                      <RangeField label="White point" value={selected.filters?.levelsWhite ?? 1} min={0.4} max={1} step={0.01} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { levelsWhite: v })} />
                      <RangeField label="Gamma" value={selected.filters?.levelsGamma ?? 1} min={0.2} max={3} step={0.01} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { levelsGamma: v })} />
                    </div>
                    <div className="field-hint">Levels clip the black and white points and bend midtones. Gamma above 1 brightens; below 1 deepens.</div>

                    <div className="ph-subhead"><Palette size={12} />COLOR</div>
                    <RangeField label="Temperature" value={selected.filters?.temperature ?? 0} min={-1} max={1} step={0.01} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { temperature: v })} />
                    <RangeField label="Tint" value={selected.filters?.tint ?? 0} min={-1} max={1} step={0.01} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { tint: v })} />
                    <RangeField label="Vibrance" value={selected.filters?.vibrance ?? 0} min={-1} max={1} step={0.01} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { vibrance: v })} />
                    <RangeField label="Saturation" value={selected.filters?.saturation ?? 1} min={0} max={2.5} step={0.01} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { saturation: v })} />
                    <div className="le-grid-3">
                      <RangeField label="Hue" value={selected.filters?.hue ?? 0} min={0} max={360} step={1} suffix="°" disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { hue: v })} />
                      <RangeField label="Gray" value={selected.filters?.grayscale ?? 0} min={0} max={1} step={0.02} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { grayscale: v })} />
                      <RangeField label="Sepia" value={selected.filters?.sepia ?? 0} min={0} max={1} step={0.02} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { sepia: v })} />
                    </div>
                    <div className="field-hint">Temperature: cool to warm. Tint: green to magenta.</div>

                    <div className="ph-subhead"><Aperture size={12} />DETAIL &amp; EFFECTS</div>
                    <div className="le-grid-3">
                      <RangeField label="Sharpen" value={selected.filters?.sharpen ?? 0} min={0} max={1} step={0.02} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { sharpen: v })} />
                      <RangeField label="Vignette" value={selected.filters?.vignette ?? 0} min={0} max={1} step={0.02} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { vignette: v })} />
                      <RangeField label="Grain" value={selected.filters?.grain ?? 0} min={0} max={1} step={0.02} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { grain: v })} />
                    </div>
                    <RangeField label="Blur" value={selected.filters?.blur ?? 0} min={0} max={24} step={0.5} suffix="px" disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { blur: v })} />
                    <div className="field-hint">Pro controls and legacy filters apply to the selected image layer only. Preview and export use the same pixel pipeline.</div>
                  </section>

                  <section className="ph-section">
                    <div className="ph-section-head">
                      <span className="ph-sec-icon"><Contrast size={13} /></span>
                      <div><strong>Tone Curve</strong><span>Remap shadows, midtones and highlights</span></div>
                      <button className="btn btn-ghost btn-sm" onClick={() => updateFilters(selected.id, { curve: [{ x: 0, y: 0 }, { x: 1, y: 1 }] })} disabled={selected.locked}><RotateCcw size={12} />Reset</button>
                    </div>
                    <ToneCurveEditor points={selected.filters?.curve} disabled={selected.locked} onChange={(pts) => updateFilters(selected.id, { curve: pts })} />
                    <div className="ph-curve-presets">
                      {CURVE_PRESETS.map((cp) => (
                        <button key={cp.id} type="button" className="chip ph-curve-chip" onClick={() => updateFilters(selected.id, { curve: cp.points.map((p) => ({ ...p })) })} disabled={selected.locked}>{cp.label}</button>
                      ))}
                    </div>
                    <div className="field-hint">Click the graph to add a point (up to 8), drag to bend the curve, double-click an inner point to remove it.</div>
                  </section>

                  <section className="ph-section">
                    <div className="ph-section-head">
                      <span className="ph-sec-icon"><Puzzle size={13} /></span>
                      <div><strong>Color Lookup (.cube LUT)</strong><span>Photoshop-format 3D color lookup for this layer</span></div>
                    </div>
                    {selected.filters?.lut ? (
                      <div className="le-card">
                        <div className="row between gap-8">
                          <div style={{ minWidth: 0 }}>
                            <div className="fs-12 fw-600">{selected.filters.lut.name}</div>
                            <div className="fs-11 muted">{selected.filters.lut.size}×{selected.filters.lut.size}×{selected.filters.lut.size} LUT · applied after tonal adjustments</div>
                          </div>
                          <button className="btn btn-sm" onClick={() => updateFilters(selected.id, { lut: null })} disabled={selected.locked}>Remove</button>
                        </div>
                        <RangeField label="LUT strength" value={selected.filters.lut.strength} min={0} max={1} step={0.02} disabled={selected.locked} onChange={(v) => updateFilters(selected.id, { lut: { ...selected.filters!.lut!, strength: v } })} />
                      </div>
                    ) : (
                      <div className="field-hint">Load a 3D .cube LUT file exported for Photoshop Color Lookup or another grading tool. The LUT is saved with this document.</div>
                    )}
                    <button className="btn btn-sm" onClick={() => lutFileRef.current?.click()} disabled={selected.locked}><Upload size={13} />{selected.filters?.lut ? 'Replace .cube LUT' : 'Import .cube LUT'}</button>
                  </section>

                  <section className="ph-section">
                    <div className="ph-section-head">
                      <span className="ph-sec-icon"><Blend size={13} /></span>
                      <div><strong>Cutout &amp; masks</strong><span>Color-key backgrounds and brush erasing</span></div>
                    </div>
                    <div className="le-card">
                      <Toggle checked={Boolean(selected.colorKey?.enabled)} onChange={(v) => updateLayer(selected.id, { colorKey: { enabled: v, tolerance: selected.colorKey?.tolerance ?? 42, corner: selected.colorKey?.corner || 'top-left' } })} label="Remove background (color key)" hint="Samples the chosen corner and makes similar colors transparent. Best for flat or solid backgrounds." />
                      {selected.colorKey?.enabled && (
                        <>
                          <RangeField label="Color tolerance" value={selected.colorKey.tolerance} min={4} max={160} step={1} onChange={(v) => updateLayer(selected.id, { colorKey: { ...selected.colorKey!, tolerance: v } }, false)} />
                          <label className="field"><span className="label">SAMPLE CORNER</span>
                            <select className="select input-sm" value={selected.colorKey.corner} onChange={(e) => updateLayer(selected.id, { colorKey: { ...selected.colorKey!, corner: e.target.value as any } })}>
                              <option value="top-left">Top left</option><option value="top-right">Top right</option><option value="bottom-left">Bottom left</option><option value="bottom-right">Bottom right</option>
                            </select>
                          </label>
                        </>
                      )}
                    </div>
                    <div className="le-card">
                      <div className="row between gap-8">
                        <div><div className="fs-12 fw-600">Mask brush erasures</div><div className="fs-11 muted">{(selected.eraseStrokes || []).length} stroke{(selected.eraseStrokes || []).length === 1 ? '' : 's'} · select Mask brush and drag on canvas</div></div>
                        <button className="btn btn-sm" onClick={() => updateLayer(selected.id, { eraseStrokes: [] })} disabled={!(selected.eraseStrokes || []).length}>Clear</button>
                      </div>
                    </div>
                  </section>
                </>
              )}

              {selected.type === 'text' && (
                <>
                  <label className="field">
                    <span className="label">TEXT</span>
                    <textarea className="textarea" rows={3} value={selected.text || ''} onChange={(e) => updateText({ text: e.target.value })} />
                  </label>
                  <div className="le-grid-2">
                    <label className="field"><span className="label">FONT</span>
                      <select className="select input-sm" value={selected.fontFamily || 'Arial Black'} onChange={(e) => updateText({ fontFamily: e.target.value })}>
                        {FONT_FAMILIES.map((f) => <option key={f} value={f}>{f}</option>)}
                      </select>
                    </label>
                    <label className="field"><span className="label">WEIGHT</span>
                      <select className="select input-sm" value={selected.fontWeight || 900} onChange={(e) => updateText({ fontWeight: Number(e.target.value) })}>
                        <option value={400}>Regular 400</option><option value={500}>Medium 500</option><option value={600}>SemiBold 600</option><option value={700}>Bold 700</option><option value={800}>ExtraBold 800</option><option value={900}>Black 900</option>
                      </select>
                    </label>
                  </div>
                  <RangeField label="Font size" value={num(selected.fontSize, 64)} min={10} max={340} step={1} suffix="px" onChange={(v) => updateText({ fontSize: v })} />
                  <div className="le-grid-2">
                    <label className="field"><span className="label">TEXT COLOR</span><input type="color" value={selected.color || '#ffffff'} onChange={(e) => updateText({ color: e.target.value })} /></label>
                    <label className="field"><span className="label">ALIGN</span>
                      <select className="select input-sm" value={selected.align || 'left'} onChange={(e) => updateText({ align: e.target.value as any })}>
                        <option value="left">Left</option><option value="center">Center</option><option value="right">Right</option>
                      </select>
                    </label>
                  </div>
                  <div className="le-grid-2">
                    <RangeField label="Letter spacing" value={num(selected.letterSpacing)} min={-4} max={24} step={0.5} suffix="px" onChange={(v) => updateText({ letterSpacing: v })} />
                    <RangeField label="Line height" value={num(selected.lineHeight, 1.02)} min={0.7} max={1.8} step={0.02} onChange={(v) => updateText({ lineHeight: v })} />
                  </div>
                  <div className="le-section-label"><span>OUTLINE & GLOW</span></div>
                  <RangeField label="Outline width" value={num(selected.strokeWidth)} min={0} max={40} step={1} suffix="px" onChange={(v) => updateText({ strokeWidth: v })} />
                  <div className="le-grid-2">
                    <label className="field"><span className="label">OUTLINE COLOR</span><input type="color" value={selected.strokeColor || '#050805'} onChange={(e) => updateText({ strokeColor: e.target.value })} /></label>
                    <label className="field"><span className="label">GLOW COLOR</span><input type="color" value={selected.glowColor || '#ff2333'} onChange={(e) => updateText({ glowColor: e.target.value })} /></label>
                  </div>
                  <RangeField label="Glow blur" value={num(selected.glowBlur)} min={0} max={80} step={1} suffix="px" onChange={(v) => updateText({ glowBlur: v })} />
                  <div className="le-card">
                    <Toggle checked={Boolean(selected.bgEnabled)} onChange={(v) => updateText({ bgEnabled: v })} label="Background bar behind text" hint="Solid rounded bar using the layer width." />
                    {selected.bgEnabled && (
                      <div className="le-grid-2">
                        <label className="field"><span className="label">BAR COLOR</span><input type="color" value={selected.bgColor || '#0a0e0b'} onChange={(e) => updateText({ bgColor: e.target.value })} /></label>
                        <RangeField label="Padding" value={num(selected.bgPadding, 22)} min={6} max={80} step={1} suffix="px" onChange={(v) => updateText({ bgPadding: v })} />
                      </div>
                    )}
                  </div>
                </>
              )}

              {selected.type === 'shape' && (
                <>
                  <label className="field"><span className="label">SHAPE</span>
                    <select className="select input-sm" value={selected.shape || 'rect'} onChange={(e) => updateLayer(selected.id, { shape: e.target.value as any })}>
                      <option value="rect">Rectangle</option><option value="roundRect">Rounded rectangle</option><option value="circle">Circle / ellipse</option><option value="line">Line</option>
                    </select>
                  </label>
                  <div className="le-grid-2">
                    <label className="field"><span className="label">FILL</span><input type="color" value={/^#[0-9a-fA-F]{6}$/.test(selected.fill || '') ? selected.fill! : '#ff2333'} onChange={(e) => updateLayer(selected.id, { fill: e.target.value }, false)} /></label>
                    <label className="field"><span className="label">OUTLINE</span><input type="color" value={/^#[0-9a-fA-F]{6}$/.test(selected.stroke || '') ? selected.stroke! : '#ff2333'} onChange={(e) => updateLayer(selected.id, { stroke: e.target.value }, false)} /></label>
                  </div>
                  <RangeField label="Outline width" value={num(selected.strokeShapeWidth)} min={0} max={40} step={1} suffix="px" onChange={(v) => updateLayer(selected.id, { strokeShapeWidth: v }, false)} />
                  {selected.shape === 'roundRect' && <RangeField label="Corner radius" value={num(selected.radius, 24)} min={0} max={Math.min(selected.width, selected.height) / 2} step={1} suffix="px" onChange={(v) => updateLayer(selected.id, { radius: v }, false)} />}
                  <div className="row gap-8 wrap">
                    <button className="btn btn-sm" onClick={() => updateLayer(selected.id, { fill: 'transparent' })}>No fill</button>
                    <button className="btn btn-sm" onClick={() => updateLayer(selected.id, { fill: '#ff2333', stroke: '#ff2333' })}>Reset color</button>
                    <button className="btn btn-sm" onClick={() => updateLayer(selected.id, { x: 0, y: 0, width: docRef.current.width, height: docRef.current.height })}>Fit to canvas</button>
                  </div>
                </>
              )}

              {selected.type === 'paint' && (
                <div className="le-card">
                  <div className="fs-12 fw-600">Paint layer</div>
                  <div className="fs-11 muted">Transparent layer that holds Brush strokes. Pick the Brush tool and drag on the canvas. Use Opacity and Blend mode to blend it with the layers below.</div>
                  <div className="row gap-8 wrap">
                    <button className="btn btn-sm" onClick={() => chooseTool('brush')}><Brush size={13} />Use Brush</button>
                    <button className="btn btn-sm" onClick={() => updateLayer(selected.id, { paintStrokes: [] })} disabled={!(selected.paintStrokes || []).length}><Trash2 size={13} />Clear strokes</button>
                  </div>
                </div>
              )}

              {(selected.type === 'text' || selected.type === 'shape') && (
                <section className="ph-section">
                  <div className="ph-section-head">
                    <span className="ph-sec-icon"><Sparkles size={13} /></span>
                    <div><strong>Layer Styles</strong><span>Stroke, drop shadow, outer glow and gradient overlay</span></div>
                  </div>

                  <div className="le-card">
                    <Toggle checked={Boolean(selected.layerStrokeEnabled)} onChange={(v) => updateLayer(selected.id, { layerStrokeEnabled: v, layerStrokeColor: selected.layerStrokeColor || '#ffffff', layerStrokeWidth: selected.layerStrokeWidth ?? 4 })} label="Stroke (outline)" hint="Draws an outline around the lettering or shape silhouette." />
                    {selected.layerStrokeEnabled && (
                      <div className="le-grid-2">
                        <label className="field"><span className="label">STROKE COLOR</span><input type="color" value={selected.layerStrokeColor || '#ffffff'} onChange={(e) => updateLayer(selected.id, { layerStrokeColor: e.target.value }, false)} /></label>
                        <RangeField label="Stroke width" value={num(selected.layerStrokeWidth, 4)} min={1} max={40} step={1} suffix="px" onChange={(v) => updateLayer(selected.id, { layerStrokeWidth: v }, false)} />
                      </div>
                    )}
                  </div>

                  <div className="le-card">
                    <Toggle checked={Boolean(selected.shadowEnabled)} onChange={(v) => updateLayer(selected.id, { shadowEnabled: v, shadowColor: selected.shadowColor || '#000000', shadowBlur: selected.shadowBlur ?? 18, shadowOffsetX: selected.shadowOffsetX ?? 12, shadowOffsetY: selected.shadowOffsetY ?? 12, shadowOpacity: selected.shadowOpacity ?? 0.6 })} label="Drop shadow" hint="Soft shadow cast behind the layer." />
                    {selected.shadowEnabled && (
                      <>
                        <div className="le-grid-2">
                          <label className="field"><span className="label">SHADOW COLOR</span><input type="color" value={selected.shadowColor || '#000000'} onChange={(e) => updateLayer(selected.id, { shadowColor: e.target.value }, false)} /></label>
                          <RangeField label="Opacity" value={num(selected.shadowOpacity, 0.6)} min={0} max={1} step={0.02} onChange={(v) => updateLayer(selected.id, { shadowOpacity: v }, false)} />
                        </div>
                        <div className="le-grid-3">
                          <RangeField label="Blur" value={num(selected.shadowBlur, 18)} min={0} max={80} step={1} suffix="px" onChange={(v) => updateLayer(selected.id, { shadowBlur: v }, false)} />
                          <RangeField label="Offset X" value={num(selected.shadowOffsetX, 12)} min={-80} max={80} step={1} suffix="px" onChange={(v) => updateLayer(selected.id, { shadowOffsetX: v }, false)} />
                          <RangeField label="Offset Y" value={num(selected.shadowOffsetY, 12)} min={-80} max={80} step={1} suffix="px" onChange={(v) => updateLayer(selected.id, { shadowOffsetY: v }, false)} />
                        </div>
                      </>
                    )}
                  </div>

                  <div className="le-card">
                    <Toggle checked={Boolean(selected.outGlowEnabled)} onChange={(v) => updateLayer(selected.id, { outGlowEnabled: v, outGlowColor: selected.outGlowColor || '#ff2333', outGlowBlur: selected.outGlowBlur ?? 22, outGlowOpacity: selected.outGlowOpacity ?? 0.75 })} label="Outer glow" hint="Colored halo around the layer." />
                    {selected.outGlowEnabled && (
                      <>
                        <div className="le-grid-2">
                          <label className="field"><span className="label">GLOW COLOR</span><input type="color" value={selected.outGlowColor || '#ff2333'} onChange={(e) => updateLayer(selected.id, { outGlowColor: e.target.value }, false)} /></label>
                          <RangeField label="Opacity" value={num(selected.outGlowOpacity, 0.75)} min={0} max={1} step={0.02} onChange={(v) => updateLayer(selected.id, { outGlowOpacity: v }, false)} />
                        </div>
                        <RangeField label="Glow spread" value={num(selected.outGlowBlur, 22)} min={0} max={100} step={1} suffix="px" onChange={(v) => updateLayer(selected.id, { outGlowBlur: v }, false)} />
                      </>
                    )}
                  </div>

                  <div className="le-card">
                    <Toggle checked={Boolean(selected.gradientEnabled)} onChange={(v) => updateLayer(selected.id, { gradientEnabled: v, gradientColor1: selected.gradientColor1 || '#ff7a3d', gradientColor2: selected.gradientColor2 || '#3d7aff', gradientAngle: selected.gradientAngle ?? 90, gradientOpacity: selected.gradientOpacity ?? 0.85 })} label="Gradient fill / overlay" hint="Blends a linear gradient across the layer, clipped to its pixels." />
                    {selected.gradientEnabled && (
                      <>
                        <div className="le-grid-2">
                          <label className="field"><span className="label">GRADIENT FROM</span><input type="color" value={selected.gradientColor1 || '#ff7a3d'} onChange={(e) => updateLayer(selected.id, { gradientColor1: e.target.value }, false)} /></label>
                          <label className="field"><span className="label">GRADIENT TO</span><input type="color" value={selected.gradientColor2 || '#3d7aff'} onChange={(e) => updateLayer(selected.id, { gradientColor2: e.target.value }, false)} /></label>
                        </div>
                        <div className="le-grid-2">
                          <RangeField label="Angle" value={num(selected.gradientAngle, 90)} min={0} max={360} step={1} suffix="°" onChange={(v) => updateLayer(selected.id, { gradientAngle: v }, false)} />
                          <RangeField label="Opacity" value={num(selected.gradientOpacity, 0.85)} min={0} max={1} step={0.02} onChange={(v) => updateLayer(selected.id, { gradientOpacity: v }, false)} />
                        </div>
                      </>
                    )}
                  </div>
                </section>
              )}

              {selected.type === 'background' && (
                <>
                  <label className="field"><span className="label">BACKGROUND TYPE</span>
                    <select className="select input-sm" value={selected.bgType || 'gradient'} onChange={(e) => updateLayer(selected.id, { bgType: e.target.value as any })}>
                      <option value="gradient">Gradient</option><option value="solid">Solid color</option><option value="transparent">Transparent (PNG)</option>
                    </select>
                  </label>
                  {(selected.bgType || 'gradient') !== 'transparent' && (
                    <label className="field"><span className="label">{selected.bgType === 'solid' ? 'COLOR' : 'GRADIENT FROM'}</span><input type="color" value={selected.color1 || '#151c17'} onChange={(e) => updateLayer(selected.id, { color1: e.target.value }, false)} /></label>
                  )}
                  {selected.bgType === 'gradient' && (
                    <>
                      <label className="field"><span className="label">GRADIENT TO</span><input type="color" value={selected.color2 || '#070a08'} onChange={(e) => updateLayer(selected.id, { color2: e.target.value }, false)} /></label>
                      <RangeField label="Gradient angle" value={num(selected.angle, 135)} min={0} max={360} step={1} suffix="°" onChange={(v) => updateLayer(selected.id, { angle: v }, false)} />
                    </>
                  )}
                  <div className="le-grid-2">
                    <label className="field"><span className="label">DOC WIDTH</span><input className="input input-sm" type="number" value={doc.width} onChange={(e) => { const w = Math.max(64, Math.min(4096, num(e.target.value, doc.width))); syncDoc({ ...docRef.current, width: w }); }} /></label>
                    <label className="field"><span className="label">DOC HEIGHT</span><input className="input input-sm" type="number" value={doc.height} onChange={(e) => { const h = Math.max(64, Math.min(4096, num(e.target.value, doc.height))); syncDoc({ ...docRef.current, height: h }); }} /></label>
                  </div>
                </>
              )}

              {selected.locked && <div className="info-note info-amber"><span className="info-icon"><Lock size={14} /></span><div>This layer is locked. Unlock it in the layer list to move or edit it.</div></div>}
              {!selected.locked && selected.type === 'text' && <div className="fs-11 muted">Text height updates automatically as you type. Drag the layer on the canvas to reposition it.</div>}
            </div>
          )}

          {mode === 'photo' && (
            <section className="ph-section le-plugins">
              <div className="ph-section-head">
                <span className="ph-sec-icon"><Puzzle size={13} /></span>
                <div><strong>Plugins</strong><span>MODUS plugin packs (.json presets) saved in this browser</span></div>
              </div>
              <div className="row gap-8 wrap">
                <button className="btn btn-sm" onClick={() => pluginFileRef.current?.click()}><Upload size={13} />Import plugin .json</button>
                <button className="btn btn-sm" onClick={downloadExamplePlugin} title="Download an example plugin file you can edit"><FileDown size={13} />Example file</button>
              </div>
              {plugins.length === 0 ? (
                <div className="field-hint">No plugins installed. A plugin pack is a JSON file with a name and one or more filter presets. Select an unlocked image layer to apply a preset. Adobe Photoshop .8bf / .8bi filter plug-ins and UXP extensions are native to Photoshop and cannot load in a web browser.</div>
              ) : plugins.map((p) => (
                <div className="le-card ph-plugin-card" key={p.id}>
                  <div className="row between gap-8">
                    <div style={{ minWidth: 0 }}>
                      <div className="fs-12 fw-600">{p.name} <span className="muted">v{p.version}</span></div>
                      <div className="fs-11 muted">{p.author}{p.description ? ` · ${p.description}` : ''}</div>
                    </div>
                    <button className="btn btn-sm btn-icon btn-danger" onClick={() => removePlugin(p.id)} title={`Remove ${p.name}`} aria-label={`Remove plugin ${p.name}`}><Trash2 size={13} /></button>
                  </div>
                  <div className="ph-plugin-presets">
                    {p.presets.map((preset) => (
                      <button key={preset.id} type="button" className="ph-preset-chip" onClick={() => applyPluginPreset(preset)} title={preset.hint} disabled={!selected || selected.type !== 'image' || selected.locked}>{preset.name}</button>
                    ))}
                  </div>
                </div>
              ))}
              <div className="field-hint">Plugin compatibility: Photoshop-format .cube color lookup tables and MODUS JSON preset packs work here. Native Adobe .8bf / .8bi plug-ins and UXP extensions cannot run in a browser app.</div>
            </section>
          )}
        </aside>
      </div>

      <AssetPicker open={pickerOpen} onClose={() => setPickerOpen(false)} onPick={(assets) => { if (assets[0]) addAssetLayer(assets[0]); }} kinds={['image']} title="Add an image layer" projectId={null} />
    </div>
  );
});

export default LayerEditor;
