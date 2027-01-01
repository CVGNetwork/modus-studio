// MODUS — Photo Studio pro filter math (Photoshop-style adjustments).
// Pure functions used by the layered editor for both preview rasters and exports.
// Kept free of DOM access so the math can be tested on its own.

export type CurvePoint = { x: number; y: number };

export type Lut3D = { name: string; size: number; data: string; strength: number };

export type ImageFilters = {
  // Legacy CSS-style filters (kept for saved documents and the default pipeline)
  brightness: number;
  contrast: number;
  saturation: number;
  blur: number;
  grayscale: number;
  sepia: number;
  hue: number;
  // Pro adjustments (optional so old saved documents still load)
  exposure?: number;     // stops, -2..2
  highlights?: number;   // -1..1
  shadows?: number;      // -1..1
  temperature?: number;  // -1 cool .. 1 warm
  tint?: number;         // -1 green .. 1 magenta
  vibrance?: number;     // -1..1
  sharpen?: number;      // 0..1 (unsharp mask amount)
  vignette?: number;     // 0..1 (darkened corners, composited in canvas)
  grain?: number;        // 0..1
  curve?: CurvePoint[];  // tone curve control points (identity by default)
  // Levels (Photoshop-style input levels)
  levelsBlack?: number;  // 0..0.9 input shadow point
  levelsWhite?: number;  // 0.1..1 input highlight point
  levelsGamma?: number;  // 0.1..3 midtone gamma
  // 3D color lookup table (.cube)
  lut?: Lut3D | null;
};

export const IDENTITY_CURVE: CurvePoint[] = [{ x: 0, y: 0 }, { x: 1, y: 1 }];

export const DEFAULT_FILTERS: ImageFilters = {
  brightness: 1, contrast: 1, saturation: 1, blur: 0, grayscale: 0, sepia: 0, hue: 0,
  exposure: 0, highlights: 0, shadows: 0, temperature: 0, tint: 0, vibrance: 0,
  sharpen: 0, vignette: 0, grain: 0, curve: IDENTITY_CURVE,
  levelsBlack: 0, levelsWhite: 1, levelsGamma: 1, lut: null,
};

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));
const round3 = (v: number) => Math.round(v * 1000) / 1000;
const numOr = (v: any, fallback: number) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / Math.max(1e-6, b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function cleanCurve(points?: CurvePoint[] | null): CurvePoint[] {
  if (!Array.isArray(points) || points.length < 2) return IDENTITY_CURVE.map((p) => ({ ...p }));
  const pts = points
    .filter((p) => p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.y)))
    .map((p) => ({ x: clamp(Number(p.x), 0, 1), y: clamp(Number(p.y), 0, 1) }))
    .sort((a, b) => a.x - b.x);
  if (pts.length < 2) return IDENTITY_CURVE.map((p) => ({ ...p }));
  return pts;
}

function cleanLut(raw: any): Lut3D | null {
  if (!raw || typeof raw !== 'object') return null;
  const size = Math.round(numOr(raw.size, 0));
  if (!Number.isInteger(size) || size < 2 || size > 64) return null;
  if (typeof raw.data !== 'string' || !raw.data) return null;
  // Base64 length for size^3 RGB bytes.
  const expectedLen = Math.ceil((size * size * size * 3) / 3) * 4;
  if (raw.data.length !== expectedLen) return null;
  return {
    name: String(raw.name || 'LUT').slice(0, 80),
    size,
    data: raw.data,
    strength: clamp(numOr(raw.strength, 1), 0, 1),
  };
}

/** Merge any (old or partial) filter object with defaults. Returns fresh arrays. */
export function normalizeFilters(f?: Partial<ImageFilters> | null): ImageFilters {
  const s: any = f || {};
  const levelsBlack = clamp(numOr(s.levelsBlack, 0), 0, 0.9);
  let levelsWhite = clamp(numOr(s.levelsWhite, 1), 0.1, 1);
  if (levelsWhite < levelsBlack + 0.05) levelsWhite = Math.min(1, levelsBlack + 0.05);
  return {
    brightness: clamp(numOr(s.brightness, 1), 0.05, 4),
    contrast: clamp(numOr(s.contrast, 1), 0.05, 4),
    saturation: clamp(numOr(s.saturation, 1), 0, 4),
    blur: clamp(numOr(s.blur, 0), 0, 60),
    grayscale: clamp(numOr(s.grayscale, 0), 0, 1),
    sepia: clamp(numOr(s.sepia, 0), 0, 1),
    hue: clamp(numOr(s.hue, 0), -360, 360),
    exposure: clamp(numOr(s.exposure, 0), -2, 2),
    highlights: clamp(numOr(s.highlights, 0), -1, 1),
    shadows: clamp(numOr(s.shadows, 0), -1, 1),
    temperature: clamp(numOr(s.temperature, 0), -1, 1),
    tint: clamp(numOr(s.tint, 0), -1, 1),
    vibrance: clamp(numOr(s.vibrance, 0), -1, 1),
    sharpen: clamp(numOr(s.sharpen, 0), 0, 1),
    vignette: clamp(numOr(s.vignette, 0), 0, 1),
    grain: clamp(numOr(s.grain, 0), 0, 1),
    curve: cleanCurve(s.curve),
    levelsBlack,
    levelsWhite,
    levelsGamma: clamp(numOr(s.levelsGamma, 1), 0.1, 3),
    lut: cleanLut(s.lut),
  };
}

/** CSS filter string for the legacy adjustments (fast, GPU-composited by the browser). */
export function legacyFilterString(f?: Partial<ImageFilters> | null): string {
  const v = normalizeFilters(f);
  return `brightness(${v.brightness}) contrast(${v.contrast}) saturate(${v.saturation}) blur(${v.blur}px) grayscale(${v.grayscale}) sepia(${v.sepia}) hue-rotate(${v.hue}deg)`;
}

/**
 * Monotone cubic (PCHIP) interpolation of the tone curve into a 256-entry lookup table.
 * Monotone slopes keep the curve smooth without overshoot between control points.
 */
export function buildCurveLut(points?: CurvePoint[] | null): Uint8Array {
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) lut[i] = i;
  const pts = cleanCurve(points);
  // Collapse points that share an x value (keep the last one) and pin the endpoints.
  const uniq: CurvePoint[] = [];
  for (const p of pts) {
    if (uniq.length && Math.abs(uniq[uniq.length - 1].x - p.x) < 1e-4) uniq[uniq.length - 1] = { ...p };
    else uniq.push({ ...p });
  }
  if (uniq[0].x > 0.001) uniq.unshift({ x: 0, y: uniq[0].y });
  if (uniq[uniq.length - 1].x < 0.999) uniq.push({ x: 1, y: uniq[uniq.length - 1].y });
  const n = uniq.length;
  if (n < 2) return lut;
  // Fast path: straight identity line.
  if (n === 2 && Math.abs(uniq[0].y) < 1e-4 && Math.abs(uniq[0].x) < 1e-4 && Math.abs(uniq[1].y - 1) < 1e-4 && Math.abs(uniq[1].x - 1) < 1e-4) return lut;

  const dx: number[] = [];
  const delta: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const h = Math.max(1e-6, uniq[i + 1].x - uniq[i].x);
    dx.push(h);
    delta.push((uniq[i + 1].y - uniq[i].y) / h);
  }
  const m: number[] = new Array(n).fill(0);
  m[0] = delta[0];
  m[n - 1] = delta[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (delta[i - 1] * delta[i] <= 0) m[i] = 0;
    else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      m[i] = (w1 + w2) / (w1 / delta[i - 1] + w2 / delta[i]);
    }
  }
  // Clamp end slopes so the curve stays monotone at the ends (Fritsch–Carlson).
  const endSlope = (p0: number, p1: number, d: number) => {
    if (d === 0) return 0;
    const a = p0 / d;
    const b = p1 / d;
    const s = a * a + b * b;
    return s > 9 ? (3 * d) / Math.sqrt(s) : p0;
  };
  m[0] = endSlope(m[0], m[1], delta[0]);
  m[n - 1] = endSlope(m[n - 1], m[n - 2], delta[n - 2]);

  let seg = 0;
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    while (seg < n - 2 && x > uniq[seg + 1].x) seg++;
    const h = dx[seg];
    const t = clamp((x - uniq[seg].x) / h, 0, 1);
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const y = h00 * uniq[seg].y + h10 * h * m[seg] + h01 * uniq[seg + 1].y + h11 * h * m[seg + 1];
    lut[i] = Math.round(clamp(y, 0, 1) * 255);
  }
  return lut;
}

/** True when the curve actually changes at least one input value. */
export function curveIsActive(points?: CurvePoint[] | null): boolean {
  if (!Array.isArray(points) || points.length < 2) return false;
  const lut = buildCurveLut(points);
  for (let i = 0; i < 256; i++) if (Math.abs(lut[i] - i) > 0.5) return true;
  return false;
}

/** True when the raster needs the per-pixel pass (vignette is composited separately). */
export function hasProAdjustments(f?: Partial<ImageFilters> | null): boolean {
  const v = normalizeFilters(f);
  if (Math.abs(v.exposure!) > 0.001 || Math.abs(v.highlights!) > 0.001 || Math.abs(v.shadows!) > 0.001) return true;
  if (Math.abs(v.temperature!) > 0.001 || Math.abs(v.tint!) > 0.001 || Math.abs(v.vibrance!) > 0.001) return true;
  if (Math.abs(v.sharpen!) > 0.001 || Math.abs(v.grain!) > 0.001) return true;
  if (Math.abs(v.levelsBlack!) > 0.001 || Math.abs(v.levelsWhite! - 1) > 0.001 || Math.abs(v.levelsGamma! - 1) > 0.001) return true;
  if (v.lut && v.lut.strength > 0.001) return true;
  return curveIsActive(v.curve);
}

const lutCache = new Map<string, Uint8Array>();
function decodeLutBytes(data: string): Uint8Array | null {
  const cached = lutCache.get(data);
  if (cached) return cached;
  try {
    const bin = atob(data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (lutCache.size > 6) lutCache.clear();
    lutCache.set(data, bytes);
    return bytes;
  } catch {
    return null;
  }
}

/**
 * Per-pixel pass for the pro adjustments. Works in-place on RGBA bytes.
 * Order: exposure -> temperature/tint -> highlights/shadows -> levels -> tone curve -> vibrance -> 3D LUT -> sharpen -> grain.
 * Alpha is preserved (color key / masks run before or after separately).
 */
export function applyProPixelPass(data: Uint8ClampedArray, width: number, height: number, f?: Partial<ImageFilters> | null): void {
  const v = normalizeFilters(f);
  if (!hasProAdjustments(v)) return;
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const expMul = Math.pow(2, clamp(numOr(v.exposure, 0), -2, 2));
  const temp = clamp(numOr(v.temperature, 0), -1, 1);
  const tint = clamp(numOr(v.tint, 0), -1, 1);
  const hi = clamp(numOr(v.highlights, 0), -1, 1);
  const sh = clamp(numOr(v.shadows, 0), -1, 1);
  const vib = clamp(numOr(v.vibrance, 0), -1, 1);
  const sharp = clamp(numOr(v.sharpen, 0), 0, 1);
  const grain = clamp(numOr(v.grain, 0), 0, 1);
  const curveOn = curveIsActive(v.curve);
  const lutTable = curveOn ? buildCurveLut(v.curve) : null;
  const levelsOn = Math.abs(numOr(v.levelsBlack, 0)) > 0.001 || Math.abs(numOr(v.levelsWhite, 1) - 1) > 0.001 || Math.abs(numOr(v.levelsGamma, 1) - 1) > 0.001;
  const lb = clamp(numOr(v.levelsBlack, 0), 0, 0.9);
  const lw = Math.max(lb + 0.05, clamp(numOr(v.levelsWhite, 1), 0.1, 1));
  const invGamma = 1 / clamp(numOr(v.levelsGamma, 1), 0.1, 3);
  const lutBytes = v.lut && v.lut.strength > 0.001 ? decodeLutBytes(v.lut.data) : null;
  const lutSize = lutBytes && v.lut ? v.lut.size : 0;
  const lutStrength = v.lut ? clamp(v.lut.strength, 0, 1) : 0;
  const lutOn = Boolean(lutBytes && lutSize >= 2 && lutStrength > 0.001);
  const lutScale = lutOn ? lutSize - 1 : 0;
  const lutPlane = lutSize * lutSize;

  const dTempR = temp * 34;
  const dTempB = -temp * 34;
  const dTintG = -tint * 24;
  const dTintRB = tint * 6;

  const total = Math.min(w * h, Math.floor(data.length / 4));

  for (let idx = 0; idx < total; idx++) {
    const o = idx * 4;
    if (data[o + 3] === 0) continue;
    let r = data[o];
    let g = data[o + 1];
    let b = data[o + 2];

    if (expMul !== 1) { r *= expMul; g *= expMul; b *= expMul; }
    if (temp !== 0 || tint !== 0) {
      r += dTempR + dTintRB;
      g += dTintG;
      b += dTempB + dTintRB;
      r = clamp(r, 0, 255); g = clamp(g, 0, 255); b = clamp(b, 0, 255);
    }
    if (hi !== 0 || sh !== 0) {
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      if (hi !== 0) {
        const wgt = smoothstep(0.55, 1.0, lum);
        if (wgt > 0.001) {
          const k = hi * wgt * 0.55;
          if (k > 0) { r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k; }
          else { r += r * k; g += g * k; b += b * k; }
        }
      }
      if (sh !== 0) {
        const wgt = 1 - smoothstep(0.0, 0.5, lum);
        if (wgt > 0.001) {
          const k = sh * wgt * 0.55;
          if (k > 0) { r += (255 - r) * k; g += (255 - g) * k; b += (255 - b) * k; }
          else { r += r * k; g += g * k; b += b * k; }
        }
      }
    }
    if (levelsOn) {
      let rn = clamp((r / 255 - lb) / (lw - lb), 0, 1);
      let gn = clamp((g / 255 - lb) / (lw - lb), 0, 1);
      let bn = clamp((b / 255 - lb) / (lw - lb), 0, 1);
      if (invGamma !== 1) { rn = Math.pow(rn, invGamma); gn = Math.pow(gn, invGamma); bn = Math.pow(bn, invGamma); }
      r = rn * 255; g = gn * 255; b = bn * 255;
    }
    if (lutTable) {
      r = lutTable[clamp(Math.round(r), 0, 255)];
      g = lutTable[clamp(Math.round(g), 0, 255)];
      b = lutTable[clamp(Math.round(b), 0, 255)];
    }
    if (vib !== 0) {
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const sat = mx > 0 ? (mx - mn) / 255 : 0;
      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const k = 1 + vib * (1 - sat) * 0.9;
      r = lum + (r - lum) * k;
      g = lum + (g - lum) * k;
      b = lum + (b - lum) * k;
    }
    if (lutOn && lutBytes) {
      // Tri-linear interpolation in a 3D RGB lookup table (.cube order: R fastest).
      const fr = clamp(r / 255, 0, 1) * lutScale;
      const fg = clamp(g / 255, 0, 1) * lutScale;
      const fb = clamp(b / 255, 0, 1) * lutScale;
      const r0 = Math.floor(fr), g0 = Math.floor(fg), b0 = Math.floor(fb);
      const r1 = Math.min(lutScale, r0 + 1), g1 = Math.min(lutScale, g0 + 1), b1 = Math.min(lutScale, b0 + 1);
      const tr = fr - r0, tg = fg - g0, tb = fb - b0;
      const i000 = (r0 + g0 * lutSize + b0 * lutPlane) * 3;
      const i100 = (r1 + g0 * lutSize + b0 * lutPlane) * 3;
      const i010 = (r0 + g1 * lutSize + b0 * lutPlane) * 3;
      const i110 = (r1 + g1 * lutSize + b0 * lutPlane) * 3;
      const i001 = (r0 + g0 * lutSize + b1 * lutPlane) * 3;
      const i101 = (r1 + g0 * lutSize + b1 * lutPlane) * 3;
      const i011 = (r0 + g1 * lutSize + b1 * lutPlane) * 3;
      const i111 = (r1 + g1 * lutSize + b1 * lutPlane) * 3;
      const out = [0, 0, 0];
      for (let c = 0; c < 3; c++) {
        const c00 = lutBytes[i000 + c] * (1 - tr) + lutBytes[i100 + c] * tr;
        const c10 = lutBytes[i010 + c] * (1 - tr) + lutBytes[i110 + c] * tr;
        const c01 = lutBytes[i001 + c] * (1 - tr) + lutBytes[i101 + c] * tr;
        const c11 = lutBytes[i011 + c] * (1 - tr) + lutBytes[i111 + c] * tr;
        const c0 = c00 * (1 - tg) + c10 * tg;
        const c1 = c01 * (1 - tg) + c11 * tg;
        out[c] = c0 * (1 - tb) + c1 * tb;
      }
      const before = [r, g, b];
      r = before[0] + (out[0] - before[0]) * lutStrength;
      g = before[1] + (out[1] - before[1]) * lutStrength;
      b = before[2] + (out[2] - before[2]) * lutStrength;
    }
    data[o] = clamp(r, 0, 255);
    data[o + 1] = clamp(g, 0, 255);
    data[o + 2] = clamp(b, 0, 255);
  }

  // Unsharp mask on the already adjusted pixels: processed + amount * (processed - average).
  // Using the processed copy keeps exposure, levels, curves and LUT results intact.
  if (sharp > 0.001) {
    const amount = sharp * 1.5;
    const src = data.slice();
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        const o = (row + x) * 4;
        if (src[o + 3] === 0) continue;
        for (let c = 0; c < 3; c++) {
          const center = src[o + c];
          let sum = 0;
          let cnt = 0;
          if (x > 0) { sum += src[o - 4 + c]; cnt++; }
          if (x < w - 1) { sum += src[o + 4 + c]; cnt++; }
          if (y > 0) { sum += src[o - w * 4 + c]; cnt++; }
          if (y < h - 1) { sum += src[o + w * 4 + c]; cnt++; }
          if (!cnt) continue;
          data[o + c] = clamp(center + amount * (center - sum / cnt), 0, 255);
        }
      }
    }
  }

  // Film grain: deterministic noise so preview and export match for the same layer.
  if (grain > 0.001) {
    const amp = grain * 30;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 4;
        if (data[o + 3] === 0) continue;
        const s = Math.sin(x * 12.9898 + y * 78.233 + 1.3) * 43758.5453;
        const rnd = s - Math.floor(s);
        const delta = (rnd * 2 - 1) * amp;
        data[o] = clamp(data[o] + delta, 0, 255);
        data[o + 1] = clamp(data[o + 1] + delta * 0.9, 0, 255);
        data[o + 2] = clamp(data[o + 2] + delta * 0.8, 0, 255);
      }
    }
  }
}

/**
 * Auto Tone from sampled luminance values (0..1). Sets exposure, contrast,
 * shadows, highlights and a touch of vibrance to balance the photo.
 */
export function autoToneFromLuma(lumas: number[]): Partial<ImageFilters> {
  if (!lumas || !lumas.length) return {};
  const sorted = lumas.filter((v) => Number.isFinite(v)).map((v) => clamp(v, 0, 1)).sort((a, b) => a - b);
  if (!sorted.length) return {};
  const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))];
  const lo = pct(0.02);
  const hi = pct(0.98);
  const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;

  let exposure = clamp(Math.log2(0.46 / Math.max(0.06, mean)) * 0.65, -0.85, 0.85);
  const range = Math.max(0.08, hi - lo);
  const contrast = clamp(1 + (0.82 - range) * 0.8, 0.88, 1.28);
  exposure = clamp(exposure - (contrast - 1) * 0.12, -0.9, 0.9);
  const highlights = clamp(-(hi > 0.95 ? (hi - 0.95) * 2.5 : 0) + (hi < 0.82 ? 0.12 : 0), -0.35, 0.25);
  const shadows = clamp((lo < 0.04 ? (0.04 - lo) * 5 : 0) + (lo > 0.18 ? -(lo - 0.18) * 1.2 : 0.05), -0.25, 0.4);
  return {
    exposure: round3(exposure),
    contrast: round3(contrast),
    highlights: round3(highlights),
    shadows: round3(shadows),
    vibrance: 0.12,
    temperature: 0,
    tint: 0,
    curve: IDENTITY_CURVE.map((p) => ({ ...p })),
  };
}

// ---------- Presets ----------
export type PhotoPreset = {
  id: string;
  label: string;
  hint: string;
  auto?: boolean;
  filters?: Partial<ImageFilters>;
};

export const PHOTO_PRESETS: PhotoPreset[] = [
  { id: 'original', label: 'Original', hint: 'Clear all adjustments on this layer', filters: {} },
  { id: 'auto', label: 'Auto Tone', hint: 'Reads the photo histogram and sets exposure, contrast, shadows and highlights', auto: true },
  { id: 'vivid', label: 'Vivid', hint: 'Stronger color and contrast', filters: { saturation: 1.32, vibrance: 0.35, contrast: 1.1 } },
  { id: 'cinematic', label: 'Cinematic', hint: 'Teal-leaning film look with soft highlights and an S-curve', filters: { contrast: 1.16, saturation: 0.92, shadows: 0.22, highlights: -0.22, temperature: 0.05, tint: -0.04, vignette: 0.32, sharpen: 0.28, curve: [{ x: 0, y: 0 }, { x: 0.25, y: 0.2 }, { x: 0.75, y: 0.82 }, { x: 1, y: 1 }] } },
  { id: 'warm', label: 'Warm', hint: 'Warmer white balance with gentle vibrance', filters: { temperature: 0.38, tint: 0.06, vibrance: 0.12, brightness: 1.02 } },
  { id: 'cool', label: 'Cool', hint: 'Cooler white balance and a touch of contrast', filters: { temperature: -0.38, tint: -0.04, contrast: 1.05, vibrance: 0.05 } },
  { id: 'matte', label: 'Matte', hint: 'Lifted blacks and softened highlights', filters: { exposure: 0.08, contrast: 0.88, shadows: 0.32, highlights: -0.12, saturation: 0.92, curve: [{ x: 0, y: 0.09 }, { x: 0.5, y: 0.52 }, { x: 1, y: 0.93 }] } },
  { id: 'noir', label: 'Noir', hint: 'High-contrast black and white with grain and vignette', filters: { grayscale: 1, contrast: 1.3, vignette: 0.45, grain: 0.22, curve: [{ x: 0, y: 0 }, { x: 0.3, y: 0.18 }, { x: 0.7, y: 0.82 }, { x: 1, y: 1 }] } },
  { id: 'bw', label: 'B&W', hint: 'Neutral black and white', filters: { grayscale: 1, contrast: 1.12 } },
  { id: 'sepia', label: 'Sepia', hint: 'Warm vintage monochrome', filters: { sepia: 0.85, contrast: 1.06, brightness: 1.02 } },
];

/** Full filter set for a preset: defaults first so old adjustments do not stack. */
export function presetFilters(preset: PhotoPreset): ImageFilters {
  return normalizeFilters({ ...normalizeFilters({}), ...(preset.filters || {}) });
}

export const CURVE_PRESETS: { id: string; label: string; points: CurvePoint[] }[] = [
  { id: 'linear', label: 'Linear', points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] },
  { id: 'scurve', label: 'S-Curve', points: [{ x: 0, y: 0 }, { x: 0.25, y: 0.19 }, { x: 0.75, y: 0.81 }, { x: 1, y: 1 }] },
  { id: 'lift', label: 'Lift blacks', points: [{ x: 0, y: 0.1 }, { x: 0.5, y: 0.53 }, { x: 1, y: 0.93 }] },
  { id: 'punch', label: 'Punch', points: [{ x: 0, y: 0 }, { x: 0.2, y: 0.14 }, { x: 0.8, y: 0.86 }, { x: 1, y: 1 }] },
];
