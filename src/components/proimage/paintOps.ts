// Painterly and retouch pixel operations for MODUS Image Studio Pro.
// All functions modify real pixels on a raster layer's source canvas.
import { BRUSH_BY_ID, makePatternCanvas, type BrushPreset } from '../../lib/proImage/catalog';
import { docToLayerPoint, layerToDocPoint, type ProDoc, type ProLayer } from '../../lib/proImage/engine';

export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '#000000').trim());
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToHex(r: number, g: number, b: number): string {
  const h = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}
export function clamp255(v: number) { return v < 0 ? 0 : v > 255 ? 255 : v; }

export function samplePixel(data: Uint8ClampedArray, w: number, h: number, x: number, y: number): [number, number, number, number] {
  const px = Math.max(0, Math.min(w - 1, Math.round(x))), py = Math.max(0, Math.min(h - 1, Math.round(y)));
  const i = (py * w + px) * 4;
  return [data[i], data[i + 1], data[i + 2], data[i + 3]];
}

export function compositeDataOf(canvas: HTMLCanvasElement): ImageData {
  return canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
}

// ---------- Brush stamping ----------
export type BrushStampOptions = {
  erase?: boolean;
  fade?: number;
  presetOverride?: Partial<BrushPreset>;
  mode?: string;
  sampledColor?: [number, number, number];
};

export function stampBrush(
  ctx: CanvasRenderingContext2D,
  layer: ProLayer,
  docPt: { x: number; y: number },
  opts: Record<string, any>,
  color: string,
  extra: BrushStampOptions = {},
) {
  const local = docToLayerPoint(layer, docPt.x, docPt.y);
  const preset = { ...(BRUSH_BY_ID[opts.brush] || BRUSH_BY_ID['soft-round']), ...(extra.presetOverride || {}) };
  const radius = Math.max(0.5, (Number(opts.size) || 28) / 2);
  const hard = Math.max(0, Math.min(1, Number(opts.hardness ?? preset.hardness) / 100));
  const opacity = Math.max(0, Math.min(1, Number(opts.opacity ?? 100) / 100));
  const flow = Math.max(0.01, Math.min(1, Number(opts.flow ?? 100) / 100));
  const force = Math.max(0, Math.min(1, Number(opts.force ?? 100) / 100));
  const fade = extra.fade ?? 1;
  const alpha = Math.max(0, Math.min(1, opacity * flow * force * fade));
  if (alpha <= 0.002) return;
  const roundness = Math.max(0.1, Math.min(2, Number(opts.roundness ?? preset.roundness ?? 100) / 100));
  const angle = ((Number(opts.angle ?? preset.angle ?? 0)) * Math.PI) / 180;
  const [r, g, b] = extra.sampledColor || hexToRgb(color);
  const mode = opts.paintMode || extra.mode || 'normal';
  const erasing = extra.erase || mode === 'erase';
  const opMap: Record<string, GlobalCompositeOperation> = { normal: 'source-over', multiply: 'multiply', screen: 'screen', overlay: 'overlay', erase: 'destination-out' };
  ctx.save();
  ctx.globalCompositeOperation = erasing ? 'destination-out' : (opMap[mode] || 'source-over');
  const rgba = (a: number) => erasing ? `rgba(0,0,0,${a})` : `rgba(${r},${g},${b},${a})`;

  if (preset.tip === 'splatter') {
    ctx.fillStyle = rgba(alpha);
    ctx.beginPath(); ctx.arc(local.x, local.y, radius * 0.55, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + (local.x + local.y) * 0.11;
      const rr = radius * (0.65 + 0.35 * Math.abs(Math.sin(i * 7.3 + local.x * 0.07)));
      ctx.beginPath(); ctx.arc(local.x + Math.cos(a) * rr, local.y + Math.sin(a) * rr, radius * (0.08 + 0.1 * Math.abs(Math.cos(i * 3.1))), 0, Math.PI * 2); ctx.fill();
    }
  } else if (preset.tip === 'chalk') {
    ctx.fillStyle = rgba(alpha * 0.85);
    const n = Math.max(10, Math.floor(radius * 1.5));
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, rr = Math.sqrt(Math.random()) * radius;
      const x = local.x + Math.cos(a) * rr, y = local.y + Math.sin(a) * rr;
      ctx.globalAlpha = 0.25 + 0.55 * Math.random();
      ctx.beginPath(); ctx.arc(x, y, Math.max(0.6, radius * 0.1 * (0.4 + hard)), 0, Math.PI * 2); ctx.fill();
    }
  } else {
    ctx.translate(local.x, local.y);
    ctx.rotate(angle);
    ctx.scale(1, roundness);
    if (hard >= 0.98 || preset.tip === 'calligraphy') {
      ctx.fillStyle = rgba(alpha);
      ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.fill();
    } else {
      const inner = Math.max(0, Math.min(0.96, hard));
      const grad = ctx.createRadialGradient(0, 0, radius * inner, 0, 0, radius);
      grad.addColorStop(0, rgba(alpha));
      if (inner > 0) grad.addColorStop(0.5, rgba(alpha));
      grad.addColorStop(0.75, rgba(alpha * (1 - inner * 0.55)));
      grad.addColorStop(1, rgba(0));
      ctx.fillStyle = grad;
      ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

// ---------- Region helpers ----------
type Region = { x: number; y: number; w: number; h: number; img: ImageData };
function readRegion(ctx: CanvasRenderingContext2D, cx: number, cy: number, radius: number, pad = 1): Region | null {
  const cw = ctx.canvas.width, ch = ctx.canvas.height;
  const x = Math.max(0, Math.floor(cx - radius - pad)), y = Math.max(0, Math.floor(cy - radius - pad));
  const x1 = Math.min(cw, Math.ceil(cx + radius + pad + 1)), y1 = Math.min(ch, Math.ceil(cy + radius + pad + 1));
  const w = x1 - x, h = y1 - y;
  if (w <= 0 || h <= 0) return null;
  try { return { x, y, w, h, img: ctx.getImageData(x, y, w, h) }; } catch { return null; }
}
function writeRegion(ctx: CanvasRenderingContext2D, r: Region) {
  try { ctx.putImageData(r.img, r.x, r.y); } catch { /* ignore */ }
}
function blendPixel(data: Uint8ClampedArray, i: number, r: number, g: number, b: number, a: number) {
  const da = data[i + 3] / 255;
  const outA = a + da * (1 - a);
  if (outA <= 0) { data[i + 3] = 0; return; }
  data[i] = clamp255((r * a + data[i] * da * (1 - a)) / outA);
  data[i + 1] = clamp255((g * a + data[i + 1] * da * (1 - a)) / outA);
  data[i + 2] = clamp255((b * a + data[i + 2] * da * (1 - a)) / outA);
  data[i + 3] = outA * 255;
}

// ---------- Clone / heal ----------
export function cloneStampAt(
  ctx: CanvasRenderingContext2D, layer: ProLayer, docPt: { x: number; y: number },
  sourceData: ImageData, docOffset: { x: number; y: number }, opts: Record<string, any>,
  mode: 'clone' | 'heal' = 'clone', fallbackErase = false,
) {
  const local = docToLayerPoint(layer, docPt.x, docPt.y);
  const radius = Math.max(1, (Number(opts.size) || 28) / 2);
  const r = readRegion(ctx, local.x, local.y, radius, 0);
  if (!r) return;
  const hard = Math.max(0, Math.min(1, Number(opts.hardness ?? 50) / 100));
  const opacity = Math.max(0, Math.min(1, Number(opts.opacity ?? 100) / 100)) * Math.max(0.05, Math.min(1, Number(opts.flow ?? 100) / 100));
  const sw = sourceData.width, sh = sourceData.height, sd = sourceData.data;
  const d = r.img.data;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const lx = r.x + x + 0.5, ly = r.y + y + 0.5;
    const dist = Math.hypot(lx - local.x, ly - local.y);
    if (dist > radius) continue;
    const f = dist <= radius * hard ? 1 : Math.max(0, 1 - (dist - radius * hard) / Math.max(0.001, radius * (1 - hard)));
    const a = opacity * (mode === 'heal' ? f * f * (3 - 2 * f) : f);
    if (a <= 0.002) continue;
    const dp = layerToDocPoint(layer, lx, ly);
    const [sr, sg, sb, sa] = samplePixel(sd, sw, sh, dp.x + docOffset.x, dp.y + docOffset.y);
    if (sa < 4) continue;
    const i = (y * r.w + x) * 4;
    if (fallbackErase) d[i + 3] = clamp255(d[i + 3] * (1 - a));
    else blendPixel(d, i, sr, sg, sb, a * (sa / 255));
  }
  writeRegion(ctx, r);
}

export function spotHealAt(
  ctx: CanvasRenderingContext2D, layer: ProLayer, docPt: { x: number; y: number },
  sourceData: ImageData, opts: Record<string, any>,
) {
  const local = docToLayerPoint(layer, docPt.x, docPt.y);
  const radius = Math.max(1, (Number(opts.size) || 28) / 2);
  const r = readRegion(ctx, local.x, local.y, radius, 2);
  if (!r) return;
  // Sample surrounding ring color from the composite.
  const sw = sourceData.width, sh = sourceData.height, sd = sourceData.data;
  let rr = 0, gg = 0, bb = 0, n = 0;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const dp = layerToDocPoint(layer, local.x + Math.cos(a) * radius * 1.25, local.y + Math.sin(a) * radius * 1.25);
    const [sr, sg, sb, sa] = samplePixel(sd, sw, sh, dp.x, dp.y);
    if (sa > 20) { rr += sr; gg += sg; bb += sb; n++; }
  }
  if (!n) return;
  rr /= n; gg /= n; bb /= n;
  const hard = Math.max(0, Math.min(1, Number(opts.hardness ?? 50) / 100));
  const strength = Math.max(0.05, Math.min(1, Number(opts.opacity ?? 100) / 100)) * Math.max(0.05, Number(opts.flow ?? 100) / 100);
  const d = r.img.data;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const lx = r.x + x + 0.5, ly = r.y + y + 0.5;
    const dist = Math.hypot(lx - local.x, ly - local.y);
    if (dist > radius) continue;
    const f = dist <= radius * hard ? 1 : Math.max(0, 1 - (dist - radius * hard) / Math.max(0.001, radius * (1 - hard)));
    const a = strength * f * 0.82;
    const i = (y * r.w + x) * 4;
    // Keep a little original texture while pulling the pixel to the surrounding ring color.
    const tr = rr + (d[i] - 128) * 0.14, tg = gg + (d[i + 1] - 128) * 0.14, tb = bb + (d[i + 2] - 128) * 0.14;
    if (d[i + 3] > 0) blendPixel(d, i, tr, tg, tb, a);
  }
  writeRegion(ctx, r);
}

// ---------- Retouch tools ----------
export function retouchStamp(
  ctx: CanvasRenderingContext2D, layer: ProLayer, docPt: { x: number; y: number }, opts: Record<string, any>,
  kind: 'blur' | 'sharpen' | 'smudge' | 'dodge' | 'burn' | 'sponge',
  extra: { prevDocPt?: { x: number; y: number } | null; alt?: boolean; spongeMode?: string; strengthOverride?: number } = {},
) {
  const local = docToLayerPoint(layer, docPt.x, docPt.y);
  const radius = Math.max(1, (Number(opts.size) || 28) / 2);
  const strength = Math.max(0.02, Math.min(1, (extra.strengthOverride ?? (kind === 'smudge' ? Number(opts.smudgeStrength ?? 50) : Number(opts.blurStrength ?? 50))) / 100));
  const r = readRegion(ctx, local.x, local.y, radius, kind === 'smudge' ? 3 : 2);
  if (!r) return;
  const d = r.img.data, w = r.w, h = r.h;
  const before = new Uint8ClampedArray(d);
  const soft = Math.max(0, Math.min(1, (Number(opts.hardness ?? 40)) / 100));
  const at = (x: number, y: number, c: number) => before[(Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))) * 4 + c];

  if (kind === 'smudge') {
    let dxL = 0, dyL = 0;
    if (extra.prevDocPt) {
      const prev = docToLayerPoint(layer, extra.prevDocPt.x, extra.prevDocPt.y);
      dxL = prev.x - local.x; dyL = prev.y - local.y;
    }
    if (Math.hypot(dxL, dyL) < 0.05) { return; }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const gx = r.x + x + 0.5, gy = r.y + y + 0.5;
      const dist = Math.hypot(gx - local.x, gy - local.y);
      if (dist > radius) continue;
      const f = Math.pow(Math.max(0, 1 - dist / radius), 1.2) * strength;
      const sx = x - dxL, sy = y - dyL;
      if (sx < 0 || sy < 0 || sx >= w - 1 || sy >= h - 1) continue;
      const ix = Math.floor(sx), iy = Math.floor(sy), fx = sx - ix, fy = sy - iy;
      const i = (y * w + x) * 4;
      for (let c = 0; c < 4; c++) {
        const v = (before[(iy * w + ix) * 4 + c] * (1 - fx) + before[(iy * w + ix + 1) * 4 + c] * fx) * (1 - fy) + (before[((iy + 1) * w + ix) * 4 + c] * (1 - fx) + before[((iy + 1) * w + ix + 1) * 4 + c] * fx) * fy;
        d[i + c] = before[i + c] + (v - before[i + c]) * f;
      }
    }
    writeRegion(ctx, r);
    return;
  }

  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const gx = r.x + x + 0.5, gy = r.y + y + 0.5;
    const dist = Math.hypot(gx - local.x, gy - local.y);
    if (dist > radius) continue;
    const f = Math.pow(Math.max(0, 1 - dist / radius), 1.15) * strength;
    if (f <= 0.002) continue;
    const i = (y * w + x) * 4;
    if (before[i + 3] === 0) continue;
    if (kind === 'blur' || kind === 'sharpen') {
      for (let c = 0; c < 3; c++) {
        const avg = (at(x - 1, y - 1, c) + at(x, y - 1, c) + at(x + 1, y - 1, c) + at(x - 1, y, c) + before[i + c] + at(x + 1, y, c) + at(x - 1, y + 1, c) + at(x, y + 1, c) + at(x + 1, y + 1, c)) / 9;
        const target = kind === 'blur' ? avg : before[i + c] + (before[i + c] - avg) * 2.4;
        d[i + c] = clamp255(before[i + c] + (target - before[i + c]) * f);
      }
    } else if (kind === 'dodge' || kind === 'burn') {
      const lum = (0.299 * before[i] + 0.587 * before[i + 1] + 0.114 * before[i + 2]) / 255;
      const range = opts.dodgeRange || (kind === 'burn' ? 'shadows' : 'highlights');
      const rw = range === 'shadows' ? Math.max(0, 1 - lum * 1.8) : range === 'highlights' ? Math.max(0, (lum - 0.35) * 1.6) : Math.max(0.15, 1 - Math.abs(lum - 0.5) * 2);
      const exp = (Number(opts.exposure) || 30) / 100;
      const amt = f * rw * exp * 0.9;
      const lighten = (kind === 'dodge') !== !!extra.alt;
      for (let c = 0; c < 3; c++) {
        const v = before[i + c] / 255;
        const target = lighten ? v + (1 - v) * amt : v * (1 - amt);
        d[i + c] = clamp255(target * 255);
      }
    } else if (kind === 'sponge') {
      const lum = 0.299 * before[i] + 0.587 * before[i + 1] + 0.114 * before[i + 2];
      const sat = (extra.spongeMode || opts.spongeMode) === 'saturate';
      const boost = (sat ? 1 : -1) * f * 0.7;
      for (let c = 0; c < 3; c++) d[i + c] = clamp255(lum + (before[i + c] - lum) * (1 + boost));
    }
  }
  writeRegion(ctx, r);
  void soft;
}

// ---------- Color replacement / background erase / red-eye ----------
export function colorReplaceAt(
  ctx: CanvasRenderingContext2D, layer: ProLayer, docPt: { x: number; y: number },
  opts: Record<string, any>, fg: string, targetDoc: { x: number; y: number }, sampled: [number, number, number],
) {
  const local = docToLayerPoint(layer, docPt.x, docPt.y);
  const radius = Math.max(1, (Number(opts.size) || 28) / 2);
  const r = readRegion(ctx, local.x, local.y, radius, 0);
  if (!r) return;
  const tol = Math.max(10, (Number(opts.tolerance) || 32) * 2.1);
  const [fr, fgg, fb] = hexToRgb(fg);
  const strength = Math.max(0.05, Math.min(1, Number(opts.opacity ?? 100) / 100)) * Math.max(0.05, Number(opts.flow ?? 100) / 100);
  const d = r.img.data;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const lx = r.x + x + 0.5, ly = r.y + y + 0.5;
    const dist = Math.hypot(lx - local.x, ly - local.y);
    if (dist > radius) continue;
    const dp = layerToDocPoint(layer, lx, ly);
    void dp; void targetDoc;
    const i = (y * r.w + x) * 4;
    const diff = Math.abs(d[i] - sampled[0]) + Math.abs(d[i + 1] - sampled[1]) + Math.abs(d[i + 2] - sampled[2]);
    // Compare by luminance closeness too, since sampled color comes from the composite.
    const mixTol = tol + 70;
    if (diff > mixTol) continue;
    const fall = Math.max(0, 1 - dist / radius);
    blendPixel(d, i, fr, fgg, fb, strength * fall * 0.9);
  }
  writeRegion(ctx, r);
}

export function bgEraseAt(
  ctx: CanvasRenderingContext2D, layer: ProLayer, docPt: { x: number; y: number },
  opts: Record<string, any>, sampled: [number, number, number],
) {
  const local = docToLayerPoint(layer, docPt.x, docPt.y);
  const radius = Math.max(1, (Number(opts.size) || 28) / 2);
  const r = readRegion(ctx, local.x, local.y, radius, 0);
  if (!r) return;
  const tol = Math.max(8, (Number(opts.tolerance) || 32) * 2.1);
  const strength = Math.max(0.05, Math.min(1, Number(opts.opacity ?? 100) / 100)) * Math.max(0.05, Number(opts.flow ?? 100) / 100);
  const d = r.img.data;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const lx = r.x + x + 0.5, ly = r.y + y + 0.5;
    const dist = Math.hypot(lx - local.x, ly - local.y);
    if (dist > radius) continue;
    const i = (y * r.w + x) * 4;
    const diff = Math.abs(d[i] - sampled[0]) + Math.abs(d[i + 1] - sampled[1]) + Math.abs(d[i + 2] - sampled[2]);
    if (diff <= tol) {
      const fall = Math.max(0, 1 - dist / radius);
      d[i + 3] = d[i + 3] * (1 - strength * (0.35 + fall * 0.65));
    }
  }
  writeRegion(ctx, r);
}

export function redEyeAt(
  ctx: CanvasRenderingContext2D, layer: ProLayer, docPt: { x: number; y: number }, opts: Record<string, any>,
) {
  const local = docToLayerPoint(layer, docPt.x, docPt.y);
  const radius = Math.max(2, (Number(opts.size) || 28) / 2 * Math.max(0.2, Number(opts.redEyePupil || 50) / 50));
  const r = readRegion(ctx, local.x, local.y, radius, 0);
  if (!r) return;
  const darken = Math.max(0, Math.min(1, Number(opts.redEyeDarken ?? 60) / 100));
  const d = r.img.data;
  let changed = 0;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const lx = r.x + x + 0.5, ly = r.y + y + 0.5;
    if (Math.hypot(lx - local.x, ly - local.y) > radius) continue;
    const i = (y * r.w + x) * 4;
    if (d[i + 3] < 10) continue;
    if (d[i] > d[i + 1] * 1.25 && d[i] > d[i + 2] * 1.25 && d[i] > 70) {
      const neutral = (d[i + 1] + d[i + 2]) / 2;
      const v = neutral * (1 - darken * 0.75);
      d[i] = v; d[i + 1] = v; d[i + 2] = v;
      changed++;
    }
  }
  writeRegion(ctx, r);
  return changed;
}

// ---------- Pattern stamp / history brush ----------
export function patternStampAt(
  ctx: CanvasRenderingContext2D, layer: ProLayer, doc: ProDoc, docPt: { x: number; y: number },
  opts: Record<string, any>, fg: string, bg: string,
) {
  const local = docToLayerPoint(layer, docPt.x, docPt.y);
  const radius = Math.max(1, (Number(opts.size) || 28) / 2);
  const r = readRegion(ctx, local.x, local.y, radius, 0);
  if (!r) return;
  const tile = makePatternCanvas(opts.pattern || 'stripes-diagonal', fg, bg, 128);
  const tctx = tile.getContext('2d')!;
  const tdata = tctx.getImageData(0, 0, tile.width, tile.height).data;
  const hard = Math.max(0, Math.min(1, Number(opts.hardness ?? 50) / 100));
  const strength = Math.max(0.05, Math.min(1, Number(opts.opacity ?? 100) / 100)) * Math.max(0.05, Number(opts.flow ?? 100) / 100);
  const aligned = !!opts.aligned;
  const d = r.img.data;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const lx = r.x + x + 0.5, ly = r.y + y + 0.5;
    const dist = Math.hypot(lx - local.x, ly - local.y);
    if (dist > radius) continue;
    const f = dist <= radius * hard ? 1 : Math.max(0, 1 - (dist - radius * hard) / Math.max(0.001, radius * (1 - hard)));
    const dp = layerToDocPoint(layer, lx, ly);
    const tx = aligned ? Math.floor(dp.x + (Math.floor(doc.width / 64) * 7)) : Math.floor((dp.x - (docPt.x - local.x)) + local.x);
    const ty = aligned ? Math.floor(dp.y) : Math.floor(dp.y - (docPt.y - local.y));
    const mx = ((tx % tile.width) + tile.width) % tile.width, my = ((ty % tile.height) + tile.height) % tile.height;
    const ti = (my * tile.width + mx) * 4, i = (y * r.w + x) * 4;
    blendPixel(d, i, tdata[ti], tdata[ti + 1], tdata[ti + 2], strength * f);
  }
  writeRegion(ctx, r);
}

export function historyStampAt(
  ctx: CanvasRenderingContext2D, layer: ProLayer, docPt: { x: number; y: number }, opts: Record<string, any>,
  historyData: ImageData,
) {
  const local = docToLayerPoint(layer, docPt.x, docPt.y);
  const radius = Math.max(1, (Number(opts.size) || 28) / 2);
  const r = readRegion(ctx, local.x, local.y, radius, 0);
  if (!r) return;
  const hard = Math.max(0, Math.min(1, Number(opts.hardness ?? 50) / 100));
  const strength = Math.max(0.05, Math.min(1, Number(opts.opacity ?? 100) / 100));
  const sw = historyData.width, sh = historyData.height, sd = historyData.data;
  const d = r.img.data;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const lx = r.x + x + 0.5, ly = r.y + y + 0.5;
    const dist = Math.hypot(lx - local.x, ly - local.y);
    if (dist > radius) continue;
    const f = dist <= radius * hard ? 1 : Math.max(0, 1 - (dist - radius * hard) / Math.max(0.001, radius * (1 - hard)));
    const dp = layerToDocPoint(layer, lx, ly);
    const [sr, sg, sb, sa] = samplePixel(sd, sw, sh, dp.x, dp.y);
    const i = (y * r.w + x) * 4;
    const a = strength * f;
    d[i] = clamp255(d[i] + (sr - d[i]) * a);
    d[i + 1] = clamp255(d[i + 1] + (sg - d[i + 1]) * a);
    d[i + 2] = clamp255(d[i + 2] + (sb - d[i + 2]) * a);
    d[i + 3] = clamp255(d[i + 3] + (sa - d[i + 3]) * a);
  }
  writeRegion(ctx, r);
}

// ---------- Patch tool: clone a rectangular area from source to destination ----------
export function patchArea(
  ctx: CanvasRenderingContext2D, layer: ProLayer, sourceData: ImageData,
  srcDoc: { x: number; y: number }, dstDoc: { x: number; y: number }, size: number, feather: number,
) {
  const half = Math.max(4, size / 2);
  const localCenter = docToLayerPoint(layer, dstDoc.x, dstDoc.y);
  const radius = half + feather + 2;
  const r = readRegion(ctx, localCenter.x, localCenter.y, radius, 0);
  if (!r) return;
  const offsetX = srcDoc.x - dstDoc.x, offsetY = srcDoc.y - dstDoc.y;
  const sw = sourceData.width, sh = sourceData.height, sd = sourceData.data;
  const d = r.img.data;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const lx = r.x + x + 0.5, ly = r.y + y + 0.5;
    const dx = Math.abs(lx - localCenter.x), dy = Math.abs(ly - localCenter.y);
    if (dx > half + feather || dy > half + feather) continue;
    const edge = Math.max(dx, dy);
    const a = edge <= half ? 1 : Math.max(0, 1 - (edge - half) / Math.max(0.001, feather));
    if (a <= 0) continue;
    const dp = layerToDocPoint(layer, lx, ly);
    const [sr, sg, sb, sa] = samplePixel(sd, sw, sh, dp.x + offsetX, dp.y + offsetY);
    if (sa < 4) continue;
    blendPixel(d, (y * r.w + x) * 4, sr, sg, sb, a * (sa / 255));
  }
  writeRegion(ctx, r);
}
