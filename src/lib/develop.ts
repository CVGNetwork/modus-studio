// MODUS — Develop engine (Lightroom-style photo adjustments).
// One shared pixel pipeline for the live preview and the full-resolution export,
// so what you see on screen is what gets saved.
// Pure functions only (no DOM) except the canvas helpers at the bottom.

export type HslBand = 'red' | 'orange' | 'yellow' | 'green' | 'aqua' | 'blue' | 'purple' | 'magenta';

export type HslAdjust = { h: number; s: number; l: number };

export type CurvePoint = { x: number; y: number };

export type AspectId = 'original' | '1:1' | '4:5' | '3:2' | '16:9';

export type DevelopAdj = {
  // Light
  exposure: number;
  contrast: number;
  highlights: number;
  shadows: number;
  whites: number;
  blacks: number;
  // Color
  temperature: number;
  tint: number;
  vibrance: number;
  saturation: number;
  // Effects
  clarity: number;
  sharpen: number;
  vignette: number;
  grain: number;
  fade: number;
  // Color mixer
  hsl: Record<HslBand, HslAdjust>;
  // Master tone curve (x, y in 0..1)
  curve: CurvePoint[];
  // Geometry
  aspect: AspectId;
  rotation: number; // 0, 90, 180, 270
  flipH: boolean;
};

export type RawImage = { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number };

export type ImageHistogram = { r: Uint32Array; g: Uint32Array; b: Uint32Array; luma: Uint32Array };

export type ImageStats = {
  mean: number;
  median: number;
  p02: number;
  p05: number;
  p95: number;
  p98: number;
  avgR: number;
  avgG: number;
  avgB: number;
};

export const HSL_BANDS: { id: HslBand; label: string; hue: number; color: string }[] = [
  { id: 'red', label: 'Red', hue: 0, color: '#e5484d' },
  { id: 'orange', label: 'Orange', hue: 30, color: '#f5a524' },
  { id: 'yellow', label: 'Yellow', hue: 60, color: '#f5e642' },
  { id: 'green', label: 'Green', hue: 120, color: '#46c35a' },
  { id: 'aqua', label: 'Aqua', hue: 180, color: '#3ec9c9' },
  { id: 'blue', label: 'Blue', hue: 240, color: '#3f7df0' },
  { id: 'purple', label: 'Purple', hue: 275, color: '#9b6bf2' },
  { id: 'magenta', label: 'Magenta', hue: 320, color: '#e052b8' },
];

const BAND_CENTERS = HSL_BANDS.map((b) => b.hue);

export const ASPECTS: { id: AspectId; label: string; ratio: number | null }[] = [
  { id: 'original', label: 'Original', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
  { id: '3:2', label: '3:2', ratio: 3 / 2 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
];

const clamp = (v: number, min: number, max: number) => (v < min ? min : v > max ? max : v);

function neutralHsl(): Record<HslBand, HslAdjust> {
  return {
    red: { h: 0, s: 0, l: 0 },
    orange: { h: 0, s: 0, l: 0 },
    yellow: { h: 0, s: 0, l: 0 },
    green: { h: 0, s: 0, l: 0 },
    aqua: { h: 0, s: 0, l: 0 },
    blue: { h: 0, s: 0, l: 0 },
    purple: { h: 0, s: 0, l: 0 },
    magenta: { h: 0, s: 0, l: 0 },
  };
}

export const IDENTITY_CURVE: CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];

export function defaultAdjustments(): DevelopAdj {
  return {
    exposure: 0,
    contrast: 0,
    highlights: 0,
    shadows: 0,
    whites: 0,
    blacks: 0,
    temperature: 0,
    tint: 0,
    vibrance: 0,
    saturation: 0,
    clarity: 0,
    sharpen: 0,
    vignette: 0,
    grain: 0,
    fade: 0,
    hsl: neutralHsl(),
    curve: IDENTITY_CURVE.map((p) => ({ ...p })),
    aspect: 'original',
    rotation: 0,
    flipH: false,
  };
}

export type AdjustmentPatch = Partial<Omit<DevelopAdj, 'hsl' | 'curve'>> & {
  hsl?: Partial<Record<HslBand, Partial<HslAdjust>>>;
  curve?: CurvePoint[];
};

export function patchAdjustments(base: DevelopAdj, patch: AdjustmentPatch): DevelopAdj {
  const out: DevelopAdj = {
    ...base,
    hsl: Object.fromEntries(HSL_BANDS.map((b) => [b.id, { ...base.hsl[b.id] }])) as Record<HslBand, HslAdjust>,
    curve: base.curve.map((p) => ({ ...p })),
  };
  const { hsl, curve, ...rest } = patch;
  Object.assign(out, rest);
  if (hsl) {
    for (const band of HSL_BANDS) {
      const p = hsl[band.id];
      if (p) out.hsl[band.id] = { ...out.hsl[band.id], ...p };
    }
  }
  if (curve) out.curve = normalizeCurve(curve);
  out.rotation = ((Math.round((out.rotation || 0) / 90) * 90) % 360 + 360) % 360;
  return out;
}

export function makeAdjustments(patch: AdjustmentPatch = {}): DevelopAdj {
  return patchAdjustments(defaultAdjustments(), patch);
}

export function cloneAdjustments(adj: DevelopAdj): DevelopAdj {
  return patchAdjustments(adj, {});
}

/** True when no Light/Color/Effects/HSL/Curve setting changes pixels (geometry is separate). */
export function adjustmentsAreNeutral(adj: DevelopAdj): boolean {
  const keys: (keyof DevelopAdj)[] = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'temperature', 'tint', 'vibrance', 'saturation', 'clarity', 'sharpen', 'vignette', 'grain', 'fade'];
  if (keys.some((k) => Number(adj[k]) !== 0)) return false;
  if (HSL_BANDS.some((b) => adj.hsl[b.id].h || adj.hsl[b.id].s || adj.hsl[b.id].l)) return false;
  return curveIsIdentity(adj.curve);
}

export function curveIsIdentity(points: CurvePoint[]): boolean {
  if (!points || points.length === 0) return true;
  const pts = [...points].sort((a, b) => a.x - b.x);
  return pts.every((p) => Math.abs(p.x - p.y) < 1e-4) && (pts.length === 2 || pts.every((p, i) => i === 0 || i === pts.length - 1 || Math.abs(p.y - p.x) < 1e-4));
}

// ---------- Tone curve (monotone cubic Hermite, Fritsch–Carlson) ----------

export function normalizeCurve(points: CurvePoint[]): CurvePoint[] {
  const pts = (points || []).map((p) => ({ x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1) })).sort((a, b) => a.x - b.x);
  const out: CurvePoint[] = [];
  for (const p of pts) {
    if (out.length && Math.abs(out[out.length - 1].x - p.x) < 1e-3) out[out.length - 1] = p;
    else out.push(p);
  }
  if (!out.length || out[0].x > 1e-3) out.unshift({ x: 0, y: out.length ? out[0].y : 0 });
  if (out[out.length - 1].x < 1 - 1e-3) out.push({ x: 1, y: out[out.length - 1].y });
  out[0] = { x: 0, y: out[0].y };
  out[out.length - 1] = { x: 1, y: out[out.length - 1].y };
  return out;
}

export function buildCurveLut(points: CurvePoint[], size = 1024): Float32Array {
  const pts = normalizeCurve(points);
  const n = pts.length;
  const lut = new Float32Array(size);
  if (curveIsIdentity(pts)) {
    for (let i = 0; i < size; i++) lut[i] = i / (size - 1);
    return lut;
  }
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const h: number[] = [];
  const d: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    h.push(xs[i + 1] - xs[i]);
    d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  }
  const m = new Array<number>(n).fill(0);
  if (n === 2) {
    m[0] = d[0];
    m[1] = d[0];
  } else {
    for (let i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) m[i] = 0;
      else {
        const w1 = 2 * h[i] + h[i - 1];
        const w2 = h[i] + 2 * h[i - 1];
        m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
      }
    }
    const end = (h0: number, h1: number, d0: number, d1: number) => {
      const v = ((2 * h0 + h1) * d0 - h0 * d1) / (h0 + h1);
      if (v * d0 <= 0) return 0;
      if (d0 * d1 <= 0 && Math.abs(v) > 3 * Math.abs(d0)) return 3 * d0;
      return v;
    };
    m[0] = end(h[0], h[1], d[0], d[1]);
    m[n - 1] = end(h[n - 2], h[n - 3], d[n - 2], d[n - 3]);
  }
  // Evaluate through the monotone cubic segments.
  let seg = 0;
  for (let i = 0; i < size; i++) {
    const x = i / (size - 1);
    while (seg < n - 2 && x > xs[seg + 1]) seg++;
    const t = (x - xs[seg]) / h[seg];
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const y = h00 * ys[seg] + h10 * h[seg] * m[seg] + h01 * ys[seg + 1] + h11 * h[seg] * m[seg + 1];
    lut[i] = clamp(y, 0, 1);
  }
  return lut;
}

export function sampleCurveLut(lut: Float32Array, x: number): number {
  const idx = clamp(Math.round(x * (lut.length - 1)), 0, lut.length - 1);
  return lut[idx];
}

// ---------- Blur helpers for clarity / sharpening ----------

function boxBlur(src: Float32Array, w: number, h: number, radius: number): Float32Array {
  const r = Math.max(1, Math.round(radius));
  const tmp = new Float32Array(w * h);
  const out = new Float32Array(w * h);
  const win = r * 2 + 1;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += src[row + clamp(k, 0, w - 1)];
    for (let x = 0; x < w; x++) {
      tmp[row + x] = sum / win;
      sum += src[row + clamp(x + r + 1, 0, w - 1)] - src[row + clamp(x - r, 0, w - 1)];
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0;
    for (let k = -r; k <= r; k++) sum += tmp[clamp(k, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) {
      out[y * w + x] = sum / win;
      sum += tmp[clamp(y + r + 1, 0, h - 1) * w + x] - tmp[clamp(y - r, 0, h - 1) * w + x];
    }
  }
  return out;
}

// ---------- Main pixel pipeline ----------

/**
 * Apply all Develop adjustments to an RGBA image buffer. Returns a NEW buffer;
 * the source buffer is not changed. Geometry (crop/rotate/flip) is handled by
 * the canvas helper before this runs, so the same pixels drive preview and export.
 */
export function applyDevelopPixels(src: RawImage, adj: DevelopAdj): RawImage {
  const w = src.width;
  const h = src.height;
  const out = new Uint8ClampedArray(src.data);
  const n = w * h;

  const exposureF = Math.pow(2, clamp(adj.exposure, -4, 4));
  const tG = clamp(adj.temperature, -100, 100) / 100;
  const tint = clamp(adj.tint, -100, 100) / 100;
  const rMul = exposureF * (1 + tG * 0.24 + tint * 0.05);
  const gMul = exposureF * (1 - tint * 0.16);
  const bMul = exposureF * (1 - tG * 0.24 + tint * 0.05);
  const contrast = 1 + clamp(adj.contrast, -100, 100) / 100;
  const shadows = clamp(adj.shadows, -100, 100) / 100;
  const highlights = clamp(adj.highlights, -100, 100) / 100;
  const whites = clamp(adj.whites, -100, 100) / 100;
  const blacks = clamp(adj.blacks, -100, 100) / 100;
  const fade = clamp(adj.fade, 0, 100) / 100;
  const vib = clamp(adj.vibrance, -100, 100) / 100;
  const sat = clamp(adj.saturation, -100, 100) / 100;
  const hasTone = shadows !== 0 || highlights !== 0 || whites !== 0 || blacks !== 0;
  const hasCurve = !curveIsIdentity(adj.curve);
  const lut = hasCurve ? buildCurveLut(adj.curve) : null;
  const needHsl = HSL_BANDS.some((b) => adj.hsl[b.id].h !== 0 || adj.hsl[b.id].s !== 0 || adj.hsl[b.id].l !== 0);
  const needVib = vib !== 0 || sat !== 0;
  const hsl = adj.hsl;

  for (let i = 0, j = 0; i < n; i++, j += 4) {
    let r = (out[j] / 255) * rMul;
    let g = (out[j + 1] / 255) * gMul;
    let b = (out[j + 2] / 255) * bMul;

    if (hasTone) {
      let lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      if (lum < 0) lum = 0;
      else if (lum > 1.25) lum = 1.25;
      const inv = 1 - Math.min(1, lum);
      let off = 0;
      if (shadows) off += shadows * 0.42 * inv * inv;
      if (blacks) off += blacks * 0.30 * Math.pow(inv, 2.6);
      if (highlights) off += highlights * 0.42 * Math.min(1, lum) * Math.min(1, lum);
      if (whites) off += whites * 0.30 * Math.pow(Math.min(1, lum), 2.6);
      r += off; g += off; b += off;
    }

    if (contrast !== 1) {
      r = (r - 0.5) * contrast + 0.5;
      g = (g - 0.5) * contrast + 0.5;
      b = (b - 0.5) * contrast + 0.5;
    }

    if (fade !== 0) {
      const mul = 1 - 0.24 * fade;
      const lift = 0.10 * fade;
      r = r * mul + lift; g = g * mul + lift; b = b * mul + lift;
    }

    r = r < 0 ? 0 : r > 1 ? 1 : r;
    g = g < 0 ? 0 : g > 1 ? 1 : g;
    b = b < 0 ? 0 : b > 1 ? 1 : b;

    if (lut) {
      r = lut[(r * 1023 + 0.5) | 0];
      g = lut[(g * 1023 + 0.5) | 0];
      b = lut[(b * 1023 + 0.5) | 0];
    }

    if (needHsl) {
      // RGB -> HSL
      const mx = r > g ? (r > b ? r : b) : (g > b ? g : b);
      const mn = r < g ? (r < b ? r : b) : (g < b ? g : b);
      let hDeg = 0;
      let s = 0;
      let l = (mx + mn) / 2;
      if (mx - mn > 1e-6) {
        const d = mx - mn;
        s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
        if (mx === r) hDeg = ((g - b) / d + (g < b ? 6 : 0)) * 60;
        else if (mx === g) hDeg = ((b - r) / d + 2) * 60;
        else hDeg = ((r - g) / d + 4) * 60;
        // Two nearest hue bands drive the mixer (smooth weights that sum to 1).
        let i0 = 7;
        for (let k = 0; k < 7; k++) {
          if (hDeg >= BAND_CENTERS[k] && hDeg < BAND_CENTERS[k + 1]) { i0 = k; break; }
        }
        const c0 = BAND_CENTERS[i0];
        const c1 = i0 === 7 ? 360 : BAND_CENTERS[i0 + 1];
        const t = (hDeg - c0) / (c1 - c0);
        const bn0 = hsl[HSL_BANDS[i0].id];
        const bn1 = hsl[HSL_BANDS[(i0 + 1) % 8].id];
        const hShift = bn0.h * (1 - t) + bn1.h * t;
        const sShift = bn0.s * (1 - t) + bn1.s * t;
        const lShift = bn0.l * (1 - t) + bn1.l * t;
        if (hShift) hDeg = (hDeg + hShift * 0.5 + 360) % 360;
        if (sShift) s = clamp(s * Math.max(0, 1 + sShift / 100), 0, 1);
        if (lShift) l = clamp(l + (lShift / 100) * 0.28, 0, 1);
        // HSL -> RGB
        const c = (1 - Math.abs(2 * l - 1)) * s;
        const hp = hDeg / 60;
        const x = c * (1 - Math.abs((hp % 2) - 1));
        let r1 = 0, g1 = 0, b1 = 0;
        if (hp < 1) { r1 = c; g1 = x; }
        else if (hp < 2) { r1 = x; g1 = c; }
        else if (hp < 3) { g1 = c; b1 = x; }
        else if (hp < 4) { g1 = x; b1 = c; }
        else if (hp < 5) { r1 = x; b1 = c; }
        else { r1 = c; b1 = x; }
        const m = l - c / 2;
        r = r1 + m; g = g1 + m; b = b1 + m;
      }
    }

    if (needVib) {
      const l2 = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const satNow = mx > 0.001 ? (mx - mn) / mx : 0;
      const factor = Math.max(0, (1 + vib * (1 - satNow) * 0.9) * (1 + sat));
      r = l2 + (r - l2) * factor;
      g = l2 + (g - l2) * factor;
      b = l2 + (b - l2) * factor;
    }

    out[j] = r * 255;
    out[j + 1] = g * 255;
    out[j + 2] = b * 255;
  }

  // Clarity and sharpening: unsharp masks driven by the image size, so a scaled
  // preview and the full-resolution export show the same strength.
  const clarity = clamp(adj.clarity, -100, 100) / 100;
  const sharpen = clamp(adj.sharpen, 0, 100) / 100;
  if (clarity !== 0 || sharpen !== 0) {
    const shortSide = Math.min(w, h);
    if (clarity !== 0) {
      const lum = new Float32Array(n);
      for (let i = 0, j = 0; i < n; i++, j += 4) lum[i] = (0.2126 * out[j] + 0.7152 * out[j + 1] + 0.0722 * out[j + 2]) / 255;
      const radius = Math.max(2, Math.round(shortSide * 0.015));
      const blurred = boxBlur(lum, w, h, radius);
      for (let i = 0, j = 0; i < n; i++, j += 4) {
        const l = lum[i];
        const diff = l - blurred[i];
        const weight = 0.55 + 0.45 * (1 - Math.min(1, Math.abs(l - 0.5) * 1.6));
        const newLum = clamp(l + diff * clarity * 1.35 * weight, 0, 1);
        const ratio = newLum / Math.max(0.04, l);
        out[j] = out[j] * ratio;
        out[j + 1] = out[j + 1] * ratio;
        out[j + 2] = out[j + 2] * ratio;
      }
    }
    if (sharpen !== 0) {
      const lum = new Float32Array(n);
      for (let i = 0, j = 0; i < n; i++, j += 4) lum[i] = (0.2126 * out[j] + 0.7152 * out[j + 1] + 0.0722 * out[j + 2]) / 255;
      const radius = Math.max(1, Math.round(shortSide * 0.0035));
      const blurred = boxBlur(lum, w, h, radius);
      const amount = sharpen * 1.6 * 255;
      for (let i = 0, j = 0; i < n; i++, j += 4) {
        const diff = (lum[i] - blurred[i]) * amount;
        out[j] = out[j] + diff;
        out[j + 1] = out[j + 1] + diff;
        out[j + 2] = out[j + 2] + diff;
      }
    }
  }

  // Vignette and film grain.
  const vig = clamp(adj.vignette, -100, 100) / 100;
  const grainAmt = clamp(adj.grain, 0, 100) / 100 * 0.1;
  if (vig !== 0 || grainAmt !== 0) {
    const cx = (w - 1) / 2;
    const cy = (h - 1) / 2;
    const hx = Math.max(1, cx);
    const hy = Math.max(1, cy);
    for (let y = 0; y < h; y++) {
      const ny = (y - cy) / hy;
      const ny2 = ny * ny;
      for (let x = 0; x < w; x++) {
        const j = (y * w + x) * 4;
        if (vig !== 0) {
          const nx = (x - cx) / hx;
          const d2 = nx * nx + ny2; // 0 center .. 2 corners
          const factor = 1 + vig * d2 * 0.42;
          out[j] = out[j] * factor;
          out[j + 1] = out[j + 1] * factor;
          out[j + 2] = out[j + 2] * factor;
        }
        if (grainAmt !== 0) {
          let hsh = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + 1442695041) | 0;
          hsh = Math.imul(hsh ^ (hsh >>> 13), 1274126177);
          const noise = (((hsh ^ (hsh >>> 16)) >>> 0) / 4294967295 * 2 - 1) * grainAmt * 255;
          out[j] = out[j] + noise;
          out[j + 1] = out[j + 1] + noise;
          out[j + 2] = out[j + 2] + noise;
        }
      }
    }
  }

  return { data: out, width: w, height: h };
}

// ---------- Histogram and statistics ----------

export function computeHistogram(data: Uint8ClampedArray, step = 1): ImageHistogram {
  const r = new Uint32Array(256);
  const g = new Uint32Array(256);
  const b = new Uint32Array(256);
  const luma = new Uint32Array(256);
  const stride = Math.max(1, Math.round(step)) * 4;
  for (let j = 0; j + 2 < data.length; j += stride) {
    const rv = data[j], gv = data[j + 1], bv = data[j + 2];
    r[rv]++; g[gv]++; b[bv]++;
    luma[(0.2126 * rv + 0.7152 * gv + 0.0722 * bv + 0.5) | 0]++;
  }
  return { r, g, b, luma };
}

export function computeStats(data: Uint8ClampedArray, step = 1): ImageStats {
  const hist = computeHistogram(data, step);
  let total = 0, sumL = 0, sumR = 0, sumG = 0, sumB = 0;
  for (let i = 0; i < 256; i++) total += hist.luma[i];
  total = Math.max(1, total);
  for (let i = 0; i < 256; i++) {
    sumL += i * hist.luma[i];
    sumR += i * hist.r[i];
    sumG += i * hist.g[i];
    sumB += i * hist.b[i];
  }
  const pct = (p: number) => {
    const target = p * total;
    let acc = 0;
    for (let i = 0; i < 256; i++) {
      acc += hist.luma[i];
      if (acc >= target) return i / 255;
    }
    return 1;
  };
  return {
    mean: sumL / total / 255,
    median: pct(0.5),
    p02: pct(0.02),
    p05: pct(0.05),
    p95: pct(0.95),
    p98: pct(0.98),
    avgR: sumR / total / 255,
    avgG: sumG / total / 255,
    avgB: sumB / total / 255,
  };
}

/** Rule-based Auto Tone from real image statistics. */
export function autoToneAdjustments(stats: ImageStats): DevelopAdj {
  const round = (v: number, step = 0.05) => Math.round(v / step) * step;
  const median = clamp(stats.median, 0.05, 0.95);
  const exposure = clamp(round(Math.log2(0.46 / median), 0.05), -1.2, 1.4);
  const range = stats.p95 - stats.p05;
  let contrast = range < 0.32 ? 20 : range < 0.5 ? 14 : range > 0.85 ? 4 : 10;
  const shadows = clamp(Math.round((0.26 - stats.p05) * 170), 0, 38);
  const highlights = clamp(-Math.round((stats.p95 - 0.84) * 220), -42, 0);
  const blacks = stats.p02 > 0.09 ? -Math.round((stats.p02 - 0.06) * 110) : 0;
  const whites = stats.p95 < 0.68 ? 12 : stats.p98 > 0.97 ? 6 : 0;
  const avgRB = stats.avgR - stats.avgB;
  const temp = clamp(Math.round(avgRB * 130), -28, 28);
  const avgG = stats.avgG - (stats.avgR + stats.avgB) / 2;
  const tint = clamp(Math.round(-avgG * 90), -18, 18);
  return makeAdjustments({
    exposure, contrast, shadows, highlights, blacks, whites,
    temperature: temp, tint, vibrance: 12, clarity: 6,
    curve: IDENTITY_CURVE.map((p) => ({ ...p })),
  });
}

// ---------- Presets ----------

export type DevelopPreset = {
  id: string;
  label: string;
  hint: string;
  adj?: AdjustmentPatch;
  auto?: boolean;
};

export const DEVELOP_PRESETS: DevelopPreset[] = [
  { id: 'original', label: 'Original', hint: 'No adjustments', adj: {} },
  { id: 'auto', label: 'Auto Tone', hint: 'Sets tone from this image’s histogram', auto: true },
  {
    id: 'cinematic', label: 'Cinematic', hint: 'Moody contrast, cool shadows and deep blacks',
    adj: {
      contrast: 18, highlights: -18, shadows: 14, blacks: -8, temperature: -6, tint: 2, vibrance: 8, saturation: -4,
      clarity: 10, fade: 8, vignette: -14,
      curve: [{ x: 0, y: 0 }, { x: 0.25, y: 0.19 }, { x: 0.5, y: 0.5 }, { x: 0.75, y: 0.82 }, { x: 1, y: 1 }],
      hsl: { orange: { s: 6 }, aqua: { s: 8, l: -4 }, blue: { h: -8, s: 10, l: -6 } },
    },
  },
  {
    id: 'warm-film', label: 'Warm Film', hint: 'Golden warmth, lifted shadows and soft grain',
    adj: {
      exposure: 0.1, contrast: 8, highlights: -10, shadows: 12, temperature: 28, tint: 4, vibrance: 12, fade: 12,
      grain: 14, vignette: -8,
      curve: [{ x: 0, y: 0.05 }, { x: 0.3, y: 0.3 }, { x: 0.72, y: 0.76 }, { x: 1, y: 0.96 }],
      hsl: { orange: { s: 10, l: 4 }, yellow: { s: 8 }, blue: { s: -10 } },
    },
  },
  {
    id: 'cool-chrome', label: 'Cool Chrome', hint: 'Crisp cool tones with clean contrast',
    adj: {
      contrast: 14, shadows: 8, highlights: -6, temperature: -24, tint: -4, vibrance: 8, clarity: 12, vignette: -10,
      curve: [{ x: 0, y: 0 }, { x: 0.25, y: 0.22 }, { x: 0.75, y: 0.8 }, { x: 1, y: 1 }],
      hsl: { blue: { s: 12, l: -4 }, aqua: { s: 8 }, orange: { s: -6 } },
    },
  },
  {
    id: 'golden-hour', label: 'Golden Hour', hint: 'Rich amber light and warm highlights',
    adj: {
      exposure: 0.15, highlights: -14, shadows: 16, temperature: 34, tint: 8, vibrance: 16, saturation: 6, clarity: 6, grain: 6,
      hsl: { red: { s: 8 }, orange: { s: 14, l: 5 }, yellow: { s: 10 }, blue: { s: -8 } },
    },
  },
  {
    id: 'teal-orange', label: 'Teal & Orange', hint: 'Blockbuster color contrast for people and cities',
    adj: {
      contrast: 16, vibrance: 14, clarity: 10, highlights: -6, shadows: 8, temperature: 4,
      curve: [{ x: 0, y: 0 }, { x: 0.25, y: 0.2 }, { x: 0.75, y: 0.82 }, { x: 1, y: 1 }],
      hsl: { orange: { h: -8, s: 16, l: 6 }, red: { s: 8 }, aqua: { h: 10, s: 14 }, blue: { h: -10, s: 14, l: -4 } },
    },
  },
  {
    id: 'faded-matte', label: 'Faded Matte', hint: 'Lifted blacks, soft color and a matte finish',
    adj: {
      exposure: 0.08, contrast: -10, highlights: -14, shadows: 20, blacks: 24, whites: -8, saturation: -12, vibrance: 4, fade: 24,
      curve: [{ x: 0, y: 0.1 }, { x: 0.25, y: 0.28 }, { x: 0.75, y: 0.78 }, { x: 1, y: 0.92 }],
    },
  },
  {
    id: 'bw', label: 'Black & White', hint: 'Monochrome with crisp detail',
    adj: {
      saturation: -100, contrast: 16, highlights: -6, shadows: 8, clarity: 14, grain: 12, vignette: -12, sharpen: 15,
      curve: [{ x: 0, y: 0 }, { x: 0.25, y: 0.2 }, { x: 0.75, y: 0.82 }, { x: 1, y: 1 }],
    },
  },
  {
    id: 'noir', label: 'Noir', hint: 'High-contrast black and white with heavy vignette',
    adj: {
      saturation: -100, contrast: 32, blacks: -18, whites: 10, shadows: -6, highlights: -8, clarity: 18, grain: 18, vignette: -28, sharpen: 20,
      curve: [{ x: 0, y: 0 }, { x: 0.22, y: 0.1 }, { x: 0.5, y: 0.48 }, { x: 0.78, y: 0.9 }, { x: 1, y: 1 }],
    },
  },
  {
    id: 'vivid', label: 'Vivid', hint: 'Bold color and crisp contrast',
    adj: {
      vibrance: 28, saturation: 12, contrast: 12, highlights: -8, shadows: 6, clarity: 14, sharpen: 18,
      hsl: { red: { s: 8 }, green: { s: 8 }, blue: { s: 10 } },
    },
  },
  {
    id: 'vintage', label: 'Vintage', hint: 'Faded warm color with grain and a soft vignette',
    adj: {
      exposure: 0.06, contrast: -6, highlights: -10, shadows: 14, temperature: 18, tint: 10, saturation: -16, fade: 20,
      grain: 20, vignette: -18,
      curve: [{ x: 0, y: 0.08 }, { x: 0.3, y: 0.32 }, { x: 0.7, y: 0.74 }, { x: 1, y: 0.94 }],
      hsl: { yellow: { s: -10 }, blue: { s: -14 }, red: { s: -6 } },
    },
  },
];

export function presetAdjustments(id: string, stats?: ImageStats | null): DevelopAdj {
  const preset = DEVELOP_PRESETS.find((p) => p.id === id) || DEVELOP_PRESETS[0];
  if (preset.auto) return makeAdjustments(stats ? autoToneAdjustments(stats) : { vibrance: 10, contrast: 8 });
  return makeAdjustments(preset.adj || {});
}

// ---------- Crop / rotate geometry ----------

export type GeometryRect = {
  rotatedW: number;
  rotatedH: number;
  x: number;
  y: number;
  width: number;
  height: number;
};

export function normalizeRotation(rotation: number): number {
  return ((Math.round((rotation || 0) / 90) * 90) % 360 + 360) % 360;
}

/** Size and centered crop rect after rotation, before scaling to output size. */
export function cropRectFor(srcW: number, srcH: number, adj: Pick<DevelopAdj, 'aspect' | 'rotation'>): GeometryRect {
  const rotation = normalizeRotation(adj.rotation);
  const swapped = rotation % 180 === 90;
  const rotatedW = Math.max(1, swapped ? srcH : srcW);
  const rotatedH = Math.max(1, swapped ? srcW : srcH);
  const aspect = ASPECTS.find((a) => a.id === adj.aspect);
  const ratio = aspect?.ratio ?? null;
  let width = rotatedW;
  let height = rotatedH;
  if (ratio) {
    width = rotatedW;
    height = Math.round(width / ratio);
    if (height > rotatedH) {
      height = rotatedH;
      width = Math.round(height * ratio);
    }
  }
  width = Math.max(1, Math.min(rotatedW, width));
  height = Math.max(1, Math.min(rotatedH, height));
  const x = Math.max(0, Math.round((rotatedW - width) / 2));
  const y = Math.max(0, Math.round((rotatedH - height) / 2));
  return { rotatedW, rotatedH, x, y, width, height };
}

/** Output pixel size for an export (no downscale). */
export function outputSizeFor(srcW: number, srcH: number, adj: Pick<DevelopAdj, 'aspect' | 'rotation'>): { width: number; height: number } {
  const g = cropRectFor(srcW, srcH, adj);
  return { width: g.width, height: g.height };
}

// ---------- Browser canvas helpers (preview + export) ----------

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load this image file.'));
    img.src = src;
  });
}

/**
 * Draw the source image with rotation, horizontal flip and centered aspect crop.
 * When maxDim is set the result is scaled down (preview); without it the canvas
 * is the full cropped resolution (export).
 */
export function buildGeometryCanvas(
  img: CanvasImageSource,
  srcW: number,
  srcH: number,
  adj: Pick<DevelopAdj, 'aspect' | 'rotation' | 'flipH'>,
  maxDim?: number,
): HTMLCanvasElement {
  const rotation = normalizeRotation(adj.rotation);
  const swapped = rotation % 180 === 90;
  const rotW = Math.max(1, swapped ? srcH : srcW);
  const rotH = Math.max(1, swapped ? srcW : srcH);
  const rot = document.createElement('canvas');
  rot.width = rotW;
  rot.height = rotH;
  const rctx = rot.getContext('2d');
  if (!rctx) throw new Error('Canvas 2D is not available in this browser.');
  rctx.imageSmoothingEnabled = true;
  rctx.imageSmoothingQuality = 'high';
  rctx.save();
  rctx.translate(rotW / 2, rotH / 2);
  rctx.rotate((rotation * Math.PI) / 180);
  if (adj.flipH) rctx.scale(-1, 1);
  rctx.drawImage(img, -srcW / 2, -srcH / 2, srcW, srcH);
  rctx.restore();

  const geom = cropRectFor(srcW, srcH, adj);
  let outW = geom.width;
  let outH = geom.height;
  if (maxDim && Math.max(outW, outH) > maxDim) {
    const scale = maxDim / Math.max(outW, outH);
    outW = Math.max(1, Math.round(outW * scale));
    outH = Math.max(1, Math.round(outH * scale));
  }
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const octx = out.getContext('2d');
  if (!octx) throw new Error('Canvas 2D is not available in this browser.');
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(rot, geom.x, geom.y, geom.width, geom.height, 0, 0, outW, outH);
  return out;
}

/** Draw a canvas to a Blob (PNG / JPEG / WebP). JPEG is flattened onto white. */
export function canvasToBlob(canvas: HTMLCanvasElement, format: 'png' | 'jpeg' | 'webp', quality = 0.92): Promise<Blob> {
  const mime = format === 'png' ? 'image/png' : format === 'webp' ? 'image/webp' : 'image/jpeg';
  return new Promise((resolve, reject) => {
    let target = canvas;
    if (format === 'jpeg') {
      target = document.createElement('canvas');
      target.width = canvas.width;
      target.height = canvas.height;
      const ctx = target.getContext('2d');
      if (!ctx) { reject(new Error('Canvas 2D is not available in this browser.')); return; }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, target.width, target.height);
      ctx.drawImage(canvas, 0, 0);
    }
    target.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error(`This browser could not encode a ${format.toUpperCase()} image.`));
    }, mime, format === 'png' ? undefined : clamp(quality, 0.3, 1));
  });
}
