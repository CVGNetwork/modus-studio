// MODUS Professional Image Studio — real pixel adjustments and filters.
// Pure ImageData processing shared by both workspace layouts and the preview dialogs.

export type EffectParam = {
  key: string;
  label: string;
  min?: number;
  max?: number;
  step?: number;
  default: number | string | boolean;
  kind?: 'range' | 'color' | 'check';
  unit?: string;
};

export type EffectDef = {
  id: string;
  label: string;
  kind: 'adjustment' | 'filter';
  group?: string;
  params: EffectParam[];
};

const p = (key: string, label: string, min: number, max: number, def: number, step = 1, unit = ''): EffectParam => ({ key, label, min, max, step, default: def, kind: 'range', unit });
const colorP = (key: string, label: string, def: string): EffectParam => ({ key, label, default: def, kind: 'color' });
const checkP = (key: string, label: string, def = false): EffectParam => ({ key, label, default: def, kind: 'check' });

export const ADJUSTMENT_DEFS: EffectDef[] = [
  { id: 'brightness_contrast', label: 'Brightness/Contrast', kind: 'adjustment', params: [p('brightness', 'Brightness', -100, 100, 0, 1, '%'), p('contrast', 'Contrast', -100, 100, 0, 1, '%')] },
  { id: 'exposure', label: 'Exposure', kind: 'adjustment', params: [p('exposure', 'Exposure', -3, 3, 0, 0.05, 'EV'), p('offset', 'Offset', -0.5, 0.5, 0, 0.01), p('gamma', 'Gamma Correction', 0.2, 3, 1, 0.01)] },
  { id: 'levels', label: 'Levels', kind: 'adjustment', params: [p('black', 'Input Shadows', 0, 254, 0), p('white', 'Input Highlights', 1, 255, 255), p('gamma', 'Midtones (Gamma)', 0.1, 3, 1, 0.01), p('outBlack', 'Output Shadows', 0, 255, 0), p('outWhite', 'Output Highlights', 0, 255, 255)] },
  { id: 'curves', label: 'Curves', kind: 'adjustment', params: [p('shadows', 'Shadows', -100, 100, 0), p('midtones', 'Midtones', -100, 100, 0), p('highlights', 'Highlights', -100, 100, 0)] },
  { id: 'hue_saturation', label: 'Hue/Saturation', kind: 'adjustment', params: [p('hue', 'Hue', -180, 180, 0, 1, '°'), p('saturation', 'Saturation', -100, 100, 0), p('lightness', 'Lightness', -100, 100, 0)] },
  { id: 'vibrance', label: 'Vibrance', kind: 'adjustment', params: [p('vibrance', 'Vibrance', -100, 100, 0), p('saturation', 'Saturation', -100, 100, 0)] },
  { id: 'color_balance', label: 'Color Balance', kind: 'adjustment', params: [p('cyanRed', 'Cyan ↔ Red', -100, 100, 0), p('magentaGreen', 'Magenta ↔ Green', -100, 100, 0), p('yellowBlue', 'Yellow ↔ Blue', -100, 100, 0)] },
  { id: 'temperature_tint', label: 'Temperature/Tint', kind: 'adjustment', params: [p('temperature', 'Temperature', -100, 100, 0), p('tint', 'Tint', -100, 100, 0)] },
  { id: 'black_white', label: 'Black & White', kind: 'adjustment', params: [p('reds', 'Reds', -100, 100, 40), p('yellows', 'Yellows', -100, 100, 60), p('greens', 'Greens', -100, 100, 40), p('cyans', 'Cyans', -100, 100, 60), p('blues', 'Blues', -100, 100, 20), p('magentas', 'Magentas', -100, 100, 80)] },
  { id: 'channel_mixer', label: 'Channel Mixer', kind: 'adjustment', params: [p('red', 'Red Gain', 0, 200, 100, 1, '%'), p('green', 'Green Gain', 0, 200, 100, 1, '%'), p('blue', 'Blue Gain', 0, 200, 100, 1, '%'), checkP('monochrome', 'Monochrome Output', false)] },
  { id: 'invert', label: 'Invert', kind: 'adjustment', params: [] },
  { id: 'posterize', label: 'Posterize', kind: 'adjustment', params: [p('levels', 'Levels', 2, 32, 4)] },
  { id: 'threshold', label: 'Threshold', kind: 'adjustment', params: [p('level', 'Threshold Level', 1, 255, 128)] },
  { id: 'shadows_highlights', label: 'Shadows/Highlights', kind: 'adjustment', params: [p('shadows', 'Shadows', -100, 100, 0), p('highlights', 'Highlights', -100, 100, 0), p('tone', 'Tonal Width', 0, 100, 50)] },
  { id: 'desaturate', label: 'Desaturate', kind: 'adjustment', params: [p('amount', 'Amount', 0, 100, 100, 1, '%')] },
  { id: 'colorize', label: 'Colorize', kind: 'adjustment', params: [p('hue', 'Hue', -180, 180, 0, 1, '°'), p('saturation', 'Saturation', 0, 100, 50, 1, '%'), p('lightness', 'Lightness', -100, 100, 0, 1, '%')] },
];

export const FILTER_DEFS: EffectDef[] = [
  { id: 'gaussian_blur', label: 'Gaussian Blur', kind: 'filter', group: 'Blur', params: [p('radius', 'Radius', 0, 100, 4, 0.5, 'px')] },
  { id: 'motion_blur', label: 'Motion Blur', kind: 'filter', group: 'Blur', params: [p('angle', 'Angle', -180, 180, 0, 1, '°'), p('distance', 'Distance', 1, 100, 12, 1, 'px')] },
  { id: 'radial_blur', label: 'Radial Blur', kind: 'filter', group: 'Blur', params: [p('amount', 'Amount', 1, 50, 8), p('spin', 'Spin (off = Zoom)', 0, 1, 1), p('quality', 'Quality', 4, 24, 12)] },
  { id: 'box_blur', label: 'Box Blur', kind: 'filter', group: 'Blur', params: [p('radius', 'Radius', 1, 50, 4, 1, 'px')] },
  { id: 'lens_blur', label: 'Lens Blur', kind: 'filter', group: 'Blur', params: [p('radius', 'Radius', 1, 40, 6, 1, 'px'), p('brightness', 'Specular Brightness', 0, 100, 0)] },
  { id: 'unsharp_mask', label: 'Unsharp Mask', kind: 'filter', group: 'Sharpen', params: [p('amount', 'Amount', 0, 300, 80, 1, '%'), p('radius', 'Radius', 0.5, 20, 2, 0.5, 'px'), p('threshold', 'Threshold', 0, 255, 0)] },
  { id: 'smart_sharpen', label: 'Smart Sharpen', kind: 'filter', group: 'Sharpen', params: [p('amount', 'Amount', 0, 300, 100, 1, '%'), p('radius', 'Radius', 0.5, 20, 1.5, 0.5, 'px'), p('reduce_noise', 'Reduce Noise', 0, 100, 10, 1, '%')] },
  { id: 'high_pass', label: 'High Pass', kind: 'filter', group: 'Sharpen', params: [p('radius', 'Radius', 0.5, 50, 3, 0.5, 'px')] },
  { id: 'ripple', label: 'Ripple', kind: 'filter', group: 'Distort', params: [p('amplitude', 'Amount', 1, 100, 20), p('frequency', 'Size / Frequency', 1, 50, 8), p('phase', 'Phase', 0, 360, 0, 1, '°')] },
  { id: 'wave', label: 'Wave', kind: 'filter', group: 'Distort', params: [p('amplitude', 'Amplitude', 1, 150, 20), p('wavelength', 'Wavelength', 10, 300, 80), p('phase', 'Phase', 0, 360, 0, 1, '°'), p('vertical', 'Vertical Wave', 0, 1, 0)] },
  { id: 'twirl', label: 'Twirl', kind: 'filter', group: 'Distort', params: [p('angle', 'Angle', -720, 720, 180, 1, '°'), p('radius', 'Radius', 10, 100, 70, 1, '%')] },
  { id: 'pinch', label: 'Pinch', kind: 'filter', group: 'Distort', params: [p('amount', 'Amount', -100, 100, 50)] },
  { id: 'spherize', label: 'Spherize', kind: 'filter', group: 'Distort', params: [p('amount', 'Amount', -100, 100, 50)] },
  { id: 'noise', label: 'Add Noise', kind: 'filter', group: 'Noise', params: [p('amount', 'Amount', 0, 100, 12, 1, '%'), checkP('monochrome', 'Monochromatic', false), p('seed', 'Seed', 1, 999, 7)] },
  { id: 'median', label: 'Median', kind: 'filter', group: 'Noise', params: [p('radius', 'Radius', 1, 3, 1, 1, 'px')] },
  { id: 'mosaic', label: 'Mosaic', kind: 'filter', group: 'Pixelate', params: [p('size', 'Cell Size', 2, 100, 12, 1, 'px')] },
  { id: 'pixelate', label: 'Pixelate / Crystallize', kind: 'filter', group: 'Pixelate', params: [p('size', 'Cell Size', 2, 100, 10, 1, 'px')] },
  { id: 'halftone', label: 'Halftone Pattern', kind: 'filter', group: 'Pixelate', params: [p('size', 'Pattern Size', 2, 30, 6, 1, 'px'), p('angle', 'Angle', 0, 90, 45, 1, '°')] },
  { id: 'emboss', label: 'Emboss', kind: 'filter', group: 'Stylize', params: [p('angle', 'Angle', -180, 180, 135, 1, '°'), p('height', 'Height', 1, 10, 2), p('amount', 'Amount', 10, 300, 100, 1, '%')] },
  { id: 'oil_paint', label: 'Oil Paint', kind: 'filter', group: 'Stylize', params: [p('radius', 'Brush Radius', 1, 5, 2), p('intensity', 'Bristle Intensity', 4, 40, 16)] },
  { id: 'drop_shadow', label: 'Drop Shadow', kind: 'filter', group: 'Layer Styles', params: [p('dx', 'Distance X', -60, 60, 8), p('dy', 'Distance Y', -60, 60, 8), p('blur', 'Size / Blur', 0, 60, 10), p('opacity', 'Opacity', 0, 100, 65, 1, '%'), colorP('color', 'Color', '#000000')] },
  { id: 'inner_shadow', label: 'Inner Shadow', kind: 'filter', group: 'Layer Styles', params: [p('dx', 'Distance X', -60, 60, 4), p('dy', 'Distance Y', -60, 60, 4), p('blur', 'Size / Blur', 0, 60, 8), p('opacity', 'Opacity', 0, 100, 65, 1, '%'), colorP('color', 'Color', '#000000')] },
  { id: 'outer_glow', label: 'Outer Glow', kind: 'filter', group: 'Layer Styles', params: [p('blur', 'Size / Blur', 0, 80, 12), p('opacity', 'Opacity', 0, 100, 70, 1, '%'), p('spread', 'Spread', 0, 100, 0, 1, '%'), colorP('color', 'Color', '#ff2333')] },
  { id: 'inner_glow', label: 'Inner Glow', kind: 'filter', group: 'Layer Styles', params: [p('blur', 'Size / Blur', 0, 80, 12), p('opacity', 'Opacity', 0, 100, 70, 1, '%'), colorP('color', 'Color', '#ffffff')] },
  { id: 'stroke', label: 'Stroke', kind: 'filter', group: 'Layer Styles', params: [p('width', 'Width', 1, 40, 4, 1, 'px'), p('opacity', 'Opacity', 0, 100, 100, 1, '%'), colorP('color', 'Color', '#ff2333')] },
  { id: 'bevel_emboss', label: 'Bevel and Emboss', kind: 'filter', group: 'Layer Styles', params: [p('depth', 'Depth', 1, 300, 100, 1, '%'), p('size', 'Size', 1, 30, 5, 1, 'px'), p('angle', 'Angle', -180, 180, 135, 1, '°'), colorP('highlight', 'Highlight Color', '#ffffff'), colorP('shadow', 'Shadow Color', '#000000')] },
  { id: 'clouds', label: 'Clouds', kind: 'filter', group: 'Render', params: [p('scale', 'Scale', 1, 40, 8, 1, '%'), p('complexity', 'Complexity', 1, 6, 4), p('seed', 'Seed', 1, 999, 7), checkP('monochrome', 'Monochrome', false)] },
  { id: 'edge_detect', label: 'Edge Detect', kind: 'filter', group: 'Edge Detect', params: [p('strength', 'Strength', 1, 400, 100, 1, '%'), checkP('invert', 'White Edges on Black', false)] },
];

export const ALL_EFFECT_DEFS = [...ADJUSTMENT_DEFS, ...FILTER_DEFS];
export function getEffectDef(id: string): EffectDef | undefined {
  return ALL_EFFECT_DEFS.find((d) => d.id === id);
}
export function defaultEffectParams(def: EffectDef): Record<string, any> {
  const out: Record<string, any> = {};
  for (const p of def.params) out[p.key] = p.default;
  return out;
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

function parseColor(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '#000000').trim());
  if (!m) return [0, 0, 0];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0; const l = (max + min) / 2; const d = max - min;
  let s = 0;
  if (d !== 0) {
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
    else if (max === g) h = ((b - r) / d + 2) / 6;
    else h = ((r - g) / d + 4) / 6;
  }
  return [h * 360, s, l];
}

function hue2rgb(p0: number, q: number, t: number): number {
  if (t < 0) t += 1; if (t > 1) t -= 1;
  if (t < 1 / 6) return p0 + (q - p0) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p0 + (q - p0) * (2 / 3 - t) * 6;
  return p0;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 360) + 360) % 360 / 360;
  if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p0 = 2 * l - q;
  return [Math.round(hue2rgb(p0, q, h + 1 / 3) * 255), Math.round(hue2rgb(p0, q, h) * 255), Math.round(hue2rgb(p0, q, h - 1 / 3) * 255)];
}

function curveLut(shadows: number, midtones: number, highlights: number): Uint8ClampedArray {
  const lut = new Uint8ClampedArray(256);
  const s = shadows / 100, m = midtones / 100, hi = highlights / 100;
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    const ws = Math.pow(1 - x, 2.2);
    const wh = Math.pow(x, 2.2);
    const wm = Math.max(0, 1 - Math.abs(x - 0.5) * 2);
    let y = x + s * ws * 0.45 + m * wm * 0.35 + hi * wh * 0.45;
    y = clamp(y, 0, 1);
    lut[i] = Math.round(y * 255);
  }
  return lut;
}

function applyLutPerPixel(data: Uint8ClampedArray, fn: (r: number, g: number, b: number, a: number) => [number, number, number, number]) {
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const [r, g, b, a] = fn(data[i], data[i + 1], data[i + 2], data[i + 3]);
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = a;
  }
}

// ---------- Spatial helpers ----------
function boxBlurPass(src: Uint8ClampedArray, w: number, h: number, r: number, horizontal: boolean): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  const win = r * 2 + 1;
  if (horizontal) {
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      const sums = [0, 0, 0, 0];
      for (let k = -r; k <= r; k++) {
        const x = clamp(k, 0, w - 1); const i = row + x * 4;
        sums[0] += src[i]; sums[1] += src[i + 1]; sums[2] += src[i + 2]; sums[3] += src[i + 3];
      }
      for (let x = 0; x < w; x++) {
        const o = row + x * 4;
        out[o] = sums[0] / win; out[o + 1] = sums[1] / win; out[o + 2] = sums[2] / win; out[o + 3] = sums[3] / win;
        const addX = clamp(x + r + 1, 0, w - 1), subX = clamp(x - r, 0, w - 1);
        const ai = row + addX * 4, si = row + subX * 4;
        sums[0] += src[ai] - src[si]; sums[1] += src[ai + 1] - src[si + 1]; sums[2] += src[ai + 2] - src[si + 2]; sums[3] += src[ai + 3] - src[si + 3];
      }
    }
  } else {
    for (let x = 0; x < w; x++) {
      const sums = [0, 0, 0, 0];
      for (let k = -r; k <= r; k++) {
        const y = clamp(k, 0, h - 1); const i = (y * w + x) * 4;
        sums[0] += src[i]; sums[1] += src[i + 1]; sums[2] += src[i + 2]; sums[3] += src[i + 3];
      }
      for (let y = 0; y < h; y++) {
        const o = (y * w + x) * 4;
        out[o] = sums[0] / win; out[o + 1] = sums[1] / win; out[o + 2] = sums[2] / win; out[o + 3] = sums[3] / win;
        const addY = clamp(y + r + 1, 0, h - 1), subY = clamp(y - r, 0, h - 1);
        const ai = (addY * w + x) * 4, si = (subY * w + x) * 4;
        sums[0] += src[ai] - src[si]; sums[1] += src[ai + 1] - src[si + 1]; sums[2] += src[ai + 2] - src[si + 2]; sums[3] += src[ai + 3] - src[si + 3];
      }
    }
  }
  return out;
}

function blurRGBA(src: Uint8ClampedArray, w: number, h: number, radius: number, passes = 3): Uint8ClampedArray {
  const r = Math.max(0, Math.round(radius));
  if (r <= 0) return new Uint8ClampedArray(src);
  let cur: Uint8ClampedArray = new Uint8ClampedArray(src);
  const rr = Math.max(1, Math.min(r, Math.max(w, h)));
  for (let k = 0; k < passes; k++) {
    cur = boxBlurPass(cur, w, h, rr, true);
    cur = boxBlurPass(cur, w, h, rr, false);
  }
  return cur;
}

function blurGray(src: Float32Array, w: number, h: number, radius: number, passes = 3): Float32Array {
  const r = Math.max(1, Math.round(radius));
  let cur = new Float32Array(src);
  for (let pass = 0; pass < passes; pass++) {
    const tmp = new Float32Array(cur.length);
    const win = r * 2 + 1;
    for (let y = 0; y < h; y++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += cur[y * w + clamp(k, 0, w - 1)];
      for (let x = 0; x < w; x++) {
        tmp[y * w + x] = sum / win;
        sum += cur[y * w + clamp(x + r + 1, 0, w - 1)] - cur[y * w + clamp(x - r, 0, w - 1)];
      }
    }
    const out = new Float32Array(cur.length);
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += tmp[clamp(k, 0, h - 1) * w + x];
      for (let y = 0; y < h; y++) {
        out[y * w + x] = sum / win;
        sum += tmp[clamp(y + r + 1, 0, h - 1) * w + x] - tmp[clamp(y - r, 0, h - 1) * w + x];
      }
    }
    cur = out;
  }
  return cur;
}

function sampleBilinear(src: Uint8ClampedArray, w: number, h: number, x: number, y: number, out: [number, number, number, number]) {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = x - x0, fy = y - y0;
  const cx0 = clamp(x0, 0, w - 1), cx1 = clamp(x0 + 1, 0, w - 1), cy0 = clamp(y0, 0, h - 1), cy1 = clamp(y0 + 1, 0, h - 1);
  const i00 = (cy0 * w + cx0) * 4, i10 = (cy0 * w + cx1) * 4, i01 = (cy1 * w + cx0) * 4, i11 = (cy1 * w + cx1) * 4;
  const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
  out[0] = src[i00] * w00 + src[i10] * w10 + src[i01] * w01 + src[i11] * w11;
  out[1] = src[i00 + 1] * w00 + src[i10 + 1] * w10 + src[i01 + 1] * w01 + src[i11 + 1] * w11;
  out[2] = src[i00 + 2] * w00 + src[i10 + 2] * w10 + src[i01 + 2] * w01 + src[i11 + 2] * w11;
  out[3] = src[i00 + 3] * w00 + src[i10 + 3] * w10 + src[i01 + 3] * w01 + src[i11 + 3] * w11;
}

function remapCoords(data: Uint8ClampedArray, w: number, h: number, map: (x: number, y: number) => [number, number]): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  const px: [number, number, number, number] = [0, 0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [sx, sy] = map(x, y);
      sampleBilinear(data, w, h, sx, sy, px);
      const o = (y * w + x) * 4;
      out[o] = px[0]; out[o + 1] = px[1]; out[o + 2] = px[2]; out[o + 3] = px[3];
    }
  }
  return out;
}

function hashNoise(x: number, y: number, seed: number): number {
  let n = Math.imul(x + seed * 374761, 668265263) ^ Math.imul(y + seed * 144269, 2246822519);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

// ---------- Alpha style filters ----------
function alphaFromData(data: Uint8ClampedArray, w: number, h: number): Float32Array {
  const a = new Float32Array(w * h);
  for (let i = 0, j = 0; j < a.length; j++, i += 4) a[j] = data[i + 3] / 255;
  return a;
}

function dilateAlpha(alpha: Float32Array, w: number, h: number, radius: number): Float32Array {
  const r = Math.max(0, Math.round(radius));
  if (r <= 0) return new Float32Array(alpha);
  const out = new Float32Array(alpha.length);
  const offsets: [number, number][] = [];
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r) offsets.push([x, y]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let m = 0;
      for (const [ox, oy] of offsets) {
        const xx = x + ox, yy = y + oy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const v = alpha[yy * w + xx]; if (v > m) { m = v; if (m >= 1) break; }
      }
      out[y * w + x] = m;
    }
  }
  return out;
}

function compositeOver(dst: Uint8ClampedArray, w: number, h: number, color: [number, number, number], alpha: Float32Array, opacity = 1) {
  for (let j = 0, i = 0; j < alpha.length; j++, i += 4) {
    const a = clamp(alpha[j] * opacity, 0, 1);
    if (a <= 0) continue;
    const da = dst[i + 3] / 255;
    const outA = a + da * (1 - a);
    if (outA <= 0) continue;
    dst[i] = (color[0] * a + dst[i] * da * (1 - a)) / outA;
    dst[i + 1] = (color[1] * a + dst[i + 1] * da * (1 - a)) / outA;
    dst[i + 2] = (color[2] * a + dst[i + 2] * da * (1 - a)) / outA;
    dst[i + 3] = outA * 255;
  }
}

function layerStyleFilter(src: Uint8ClampedArray, w: number, h: number, id: string, params: Record<string, any>): Uint8ClampedArray {
  const alpha = alphaFromData(src, w, h);
  if (id === 'drop_shadow') {
    const dx = Math.round(Number(params.dx) || 0), dy = Math.round(Number(params.dy) || 0);
    const col = parseColor(params.color);
    const blurred = blurGray(alpha, w, h, Math.max(0, Math.round(Number(params.blur) || 0)), 2);
    const shadow = new Float32Array(alpha.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = x - dx, sy = y - dy;
      if (sx >= 0 && sy >= 0 && sx < w && sy < h) shadow[y * w + x] = blurred[sy * w + sx];
    }
    const out = new Uint8ClampedArray(src.length);
    compositeOver(out, w, h, col, shadow, Number(params.opacity) / 100);
    // Draw original on top.
    compositeOverPixels(out, src);
    return out;
  }
  if (id === 'outer_glow') {
    const col = parseColor(params.color);
    const spread = Math.max(0, Math.round((Number(params.spread) || 0) / 100 * (Number(params.blur) || 0) * 0.5));
    const grown = spread > 0 ? dilateAlpha(alpha, w, h, spread) : alpha;
    const glow = blurGray(grown, w, h, Math.max(0, Math.round(Number(params.blur) || 0)), 3);
    const out = new Uint8ClampedArray(src.length);
    compositeOver(out, w, h, col, glow, Number(params.opacity) / 100);
    compositeOverPixels(out, src);
    return out;
  }
  if (id === 'inner_shadow' || id === 'inner_glow') {
    const col = parseColor(params.color);
    const dx = id === 'inner_shadow' ? Math.round(Number(params.dx) || 0) : 0;
    const dy = id === 'inner_shadow' ? Math.round(Number(params.dy) || 0) : 0;
    const blurred = blurGray(alpha, w, h, Math.max(0, Math.round(Number(params.blur) || 0)), 2);
    const out = new Uint8ClampedArray(src);
    const strength = new Float32Array(alpha.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const sx = x + dx, sy = y + dy;
      const source = sx >= 0 && sy >= 0 && sx < w && sy < h ? blurred[sy * w + sx] : 0;
      const inside = 1 - source;
      strength[y * w + x] = inside * alpha[y * w + x];
    }
    compositeOver(out, w, h, col, strength, Number(params.opacity) / 100);
    return out;
  }
  if (id === 'stroke') {
    const width = Math.max(1, Math.round(Number(params.width) || 1));
    const col = parseColor(params.color);
    const grown = dilateAlpha(alpha, w, h, width);
    const out = new Uint8ClampedArray(src.length);
    compositeOver(out, w, h, col, grown, Number(params.opacity) / 100);
    compositeOverPixels(out, src);
    return out;
  }
  return new Uint8ClampedArray(src);
}

function compositeOverPixels(dst: Uint8ClampedArray, src: Uint8ClampedArray) {
  for (let i = 0; i < dst.length; i += 4) {
    const a = src[i + 3] / 255;
    if (a <= 0) continue;
    const da = dst[i + 3] / 255;
    const outA = a + da * (1 - a);
    if (outA <= 0) continue;
    dst[i] = (src[i] * a + dst[i] * da * (1 - a)) / outA;
    dst[i + 1] = (src[i + 1] * a + dst[i + 1] * da * (1 - a)) / outA;
    dst[i + 2] = (src[i + 2] * a + dst[i + 2] * da * (1 - a)) / outA;
    dst[i + 3] = outA * 255;
  }
}

// ---------- Main effect dispatcher ----------
export function applyPixelEffect(input: ImageData, kind: 'adjustment' | 'filter', id: string, params: Record<string, any>): ImageData {
  const w = input.width, h = input.height;
  const src = input.data;
  const num = (k: string, d = 0) => Number.isFinite(Number(params[k])) ? Number(params[k]) : d;
  const out = new ImageData(new Uint8ClampedArray(src), w, h);
  const data = out.data;

  if (kind === 'adjustment') {
    if (id === 'brightness_contrast') {
      const b = num('brightness') * 2.55, c = num('contrast') * 2.55;
      const f = (259 * (c + 255)) / (255 * (259 - c));
      applyLutPerPixel(data, (r, g, bl, a) => [f * (r - 128) + 128 + b, f * (g - 128) + 128 + b, f * (bl - 128) + 128 + b, a]);
    } else if (id === 'exposure') {
      const ev = num('exposure'), off = num('offset'), gamma = Math.max(0.05, num('gamma', 1));
      applyLutPerPixel(data, (r, g, bl, a) => {
        const cv = (v: number) => Math.pow(clamp(v / 255 * Math.pow(2, ev) + off, 0, 1), 1 / gamma) * 255;
        return [cv(r), cv(g), cv(bl), a];
      });
    } else if (id === 'levels') {
      const black = num('black'), white = Math.max(num('white', 255), num('black') + 1), gamma = Math.max(0.05, num('gamma', 1));
      const ob = num('outBlack'), ow = num('outWhite', 255);
      const lut = new Uint8ClampedArray(256);
      for (let i = 0; i < 256; i++) {
        const t = clamp((i - black) / (white - black), 0, 1);
        lut[i] = ob + Math.pow(t, 1 / gamma) * (ow - ob);
      }
      applyLutPerPixel(data, (r, g, bl, a) => [lut[r], lut[g], lut[bl], a]);
    } else if (id === 'curves') {
      const lut = curveLut(num('shadows'), num('midtones'), num('highlights'));
      applyLutPerPixel(data, (r, g, bl, a) => [lut[r], lut[g], lut[bl], a]);
    } else if (id === 'hue_saturation') {
      const dh = num('hue'), ds = num('saturation') / 100, dl = num('lightness') / 100;
      applyLutPerPixel(data, (r, g, bl, a) => {
        const [hh, ss, ll] = rgbToHsl(r, g, bl);
        const ns = clamp(ss * (1 + ds), 0, 1), nl = clamp(ll + dl * (dl > 0 ? (1 - ll) : ll), 0, 1);
        const [nr, ng, nb] = hslToRgb(hh + dh, ns, nl);
        return [nr, ng, nb, a];
      });
    } else if (id === 'vibrance') {
      const vib = num('vibrance') / 100, sat = num('saturation') / 100;
      applyLutPerPixel(data, (r, g, bl, a) => {
        const [hh, ss, ll] = rgbToHsl(r, g, bl);
        const ns = clamp(ss + (1 - ss) * vib * 0.9 + ss * sat, 0, 1);
        const [nr, ng, nb] = hslToRgb(hh, ns, ll);
        return [nr, ng, nb, a];
      });
    } else if (id === 'color_balance') {
      const cr = num('cyanRed') * 0.35, mg = num('magentaGreen') * 0.35, yb = num('yellowBlue') * 0.35;
      applyLutPerPixel(data, (r, g, bl, a) => {
        const l = (r + g + bl) / 765;
        const w = 0.6 + (1 - Math.abs(l - 0.5) * 2) * 0.4;
        return [r + cr * w, g + mg * w, bl + yb * w, a];
      });
    } else if (id === 'temperature_tint') {
      const t = num('temperature') / 100, ti = num('tint') / 100;
      applyLutPerPixel(data, (r, g, bl, a) => [r + t * 32, g - ti * 24, bl - t * 32, a]);
    } else if (id === 'black_white') {
      const rw = 0.30 + num('reds') / 500 + num('yellows') / 1500 + num('magentas') / 2500;
      const gw = 0.59 + num('greens') / 500 + num('yellows') / 1800 + num('cyans') / 1800;
      const bw = 0.11 + num('blues') / 500 + num('cyans') / 2000 + num('magentas') / 2000;
      applyLutPerPixel(data, (r, g, bl, a) => {
        const v = r * rw + g * gw + bl * bw;
        return [v, v, v, a];
      });
    } else if (id === 'channel_mixer') {
      const gr = num('red', 100) / 100, gg = num('green', 100) / 100, gb = num('blue', 100) / 100, mono = Boolean(params.monochrome);
      applyLutPerPixel(data, (r, g, bl, a) => {
        if (mono) { const v = 0.299 * r * gr + 0.587 * g * gg + 0.114 * bl * gb; return [v, v, v, a]; }
        return [r * gr, g * gg, bl * gb, a];
      });
    } else if (id === 'invert') {
      applyLutPerPixel(data, (r, g, bl, a) => [255 - r, 255 - g, 255 - bl, a]);
    } else if (id === 'posterize') {
      const levels = Math.max(2, Math.round(num('levels', 4)));
      const step = 255 / (levels - 1);
      applyLutPerPixel(data, (r, g, bl, a) => [Math.round(r / step) * step, Math.round(g / step) * step, Math.round(bl / step) * step, a]);
    } else if (id === 'threshold') {
      const lv = num('level', 128);
      applyLutPerPixel(data, (r, g, bl, a) => {
        const v = 0.299 * r + 0.587 * g + 0.114 * bl >= lv ? 255 : 0;
        return [v, v, v, a];
      });
    } else if (id === 'shadows_highlights') {
      const sh = num('shadows') / 100, hi = num('highlights') / 100, tone = num('tone') / 100;
      const lut = new Uint8ClampedArray(256);
      for (let i = 0; i < 256; i++) {
        const x = i / 255;
        const sw = Math.pow(1 - x, 1.5 + tone * 1.5);
        const hw = Math.pow(x, 1.5 + tone * 1.5);
        lut[i] = Math.round(clamp(x + sh * sw * 0.5 + hi * hw * 0.5, 0, 1) * 255);
      }
      applyLutPerPixel(data, (r, g, bl, a) => [lut[r], lut[g], lut[bl], a]);
    } else if (id === 'desaturate') {
      const amt = clamp(num('amount', 100) / 100, 0, 1);
      applyLutPerPixel(data, (r, g, bl, a) => {
        const l = 0.299 * r + 0.587 * g + 0.114 * bl;
        return [r + (l - r) * amt, g + (l - g) * amt, bl + (l - bl) * amt, a];
      });
    } else if (id === 'colorize') {
      const dh = num('hue'), s = clamp(num('saturation') / 100, 0, 1), dl = num('lightness') / 100;
      applyLutPerPixel(data, (r, g, bl, a) => {
        const [hh, , ll] = rgbToHsl(r, g, bl);
        const hs = ((hh + dh) % 360 + 360) % 360;
        const nl = clamp(ll + dl * (dl > 0 ? (1 - ll) : ll), 0, 1);
        const [nr, ng, nb] = hslToRgb(hs, s, nl);
        return [nr, ng, nb, a];
      });
    }
    return out;
  }

  // ---------- Filters ----------
  if (id === 'gaussian_blur' || id === 'box_blur' || id === 'lens_blur') {
    const radius = Math.max(0, num('radius', id === 'box_blur' ? 4 : 4));
    const passes = id === 'box_blur' ? 1 : 3;
    const blurred = blurRGBA(src, w, h, radius, passes);
    if (id === 'lens_blur') {
      const br = num('brightness') / 100;
      if (br > 0) {
        for (let i = 0; i < blurred.length; i += 4) {
          const lum = 0.299 * blurred[i] + 0.587 * blurred[i + 1] + 0.114 * blurred[i + 2];
          if (lum > 170) {
            const boost = 1 + br * ((lum - 170) / 85);
            blurred[i] = clamp(blurred[i] * boost, 0, 255); blurred[i + 1] = clamp(blurred[i + 1] * boost, 0, 255); blurred[i + 2] = clamp(blurred[i + 2] * boost, 0, 255);
          }
        }
      }
    }
    data.set(blurred);
    return out;
  }
  if (id === 'motion_blur') {
    const angle = num('angle') * Math.PI / 180, dist = Math.max(1, Math.round(num('distance', 10)));
    const dx = Math.cos(angle), dy = Math.sin(angle);
    const samples = Math.min(48, Math.max(3, dist));
    const tmp = new Uint8ClampedArray(src.length);
    const px: [number, number, number, number] = [0, 0, 0, 0];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let s = 0; s < samples; s++) {
        const t = (s / (samples - 1) - 0.5) * dist;
        sampleBilinear(src, w, h, x + dx * t, y + dy * t, px);
        r += px[0]; g += px[1]; b += px[2]; a += px[3];
      }
      const o = (y * w + x) * 4;
      tmp[o] = r / samples; tmp[o + 1] = g / samples; tmp[o + 2] = b / samples; tmp[o + 3] = a / samples;
    }
    data.set(tmp);
    return out;
  }
  if (id === 'radial_blur') {
    const amount = num('amount', 8), spin = num('spin', 1) >= 0.5, quality = Math.max(4, Math.min(24, Math.round(num('quality', 12))));
    const cx = (w - 1) / 2, cy = (h - 1) / 2;
    const maxR = Math.hypot(w, h) / 2;
    const tmp = new Uint8ClampedArray(src.length);
    const px: [number, number, number, number] = [0, 0, 0, 0];
    const angleTotal = amount * Math.PI / 180 * 0.6;
    const zoomTotal = 1 - amount * 0.004;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      const dx = x - cx, dy = y - cy;
      if (spin) {
        for (let s = 0; s < quality; s++) {
          const ang = (s / (quality - 1) - 0.5) * angleTotal;
          const ca = Math.cos(ang), sa = Math.sin(ang);
          sampleBilinear(src, w, h, cx + dx * ca - dy * sa, cy + dx * sa + dy * ca, px);
          r += px[0]; g += px[1]; b += px[2]; a += px[3];
        }
      } else {
        const dist = Math.hypot(dx, dy);
        const k = Math.max(0, Math.min(1, dist / maxR));
        for (let s = 0; s < quality; s++) {
          const scale = 1 - (s / (quality - 1)) * (1 - zoomTotal) * (1 - k * 0.6);
          sampleBilinear(src, w, h, cx + dx * scale, cy + dy * scale, px);
          r += px[0]; g += px[1]; b += px[2]; a += px[3];
        }
      }
      const o = (y * w + x) * 4;
      tmp[o] = r / quality; tmp[o + 1] = g / quality; tmp[o + 2] = b / quality; tmp[o + 3] = a / quality;
    }
    data.set(tmp);
    return out;
  }
  if (id === 'unsharp_mask' || id === 'smart_sharpen' || id === 'high_pass') {
    const radius = Math.max(0.5, num('radius', 2));
    const blurred = blurRGBA(src, w, h, radius, 3);
    const threshold = id === 'unsharp_mask' ? num('threshold') : 0;
    const amount = id === 'unsharp_mask' ? num('amount', 80) / 100 : id === 'smart_sharpen' ? num('amount', 100) / 100 : 100;
    if (id === 'high_pass') {
      for (let i = 0; i < src.length; i += 4) {
        data[i] = clamp(128 + (src[i] - blurred[i]), 0, 255);
        data[i + 1] = clamp(128 + (src[i + 1] - blurred[i + 1]), 0, 255);
        data[i + 2] = clamp(128 + (src[i + 2] - blurred[i + 2]), 0, 255);
        data[i + 3] = src[i + 3];
      }
      return out;
    }
    const noise = id === 'smart_sharpen' ? num('reduce_noise') / 100 : 0;
    for (let i = 0; i < src.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const diff = src[i + c] - blurred[i + c];
        if (Math.abs(diff) > threshold) data[i + c] = clamp(src[i + c] + diff * amount * (1 - noise * 0.35), 0, 255);
      }
    }
    return out;
  }
  if (id === 'ripple') {
    const amp = num('amplitude', 20), freq = Math.max(0.5, num('frequency', 8)), phase = num('phase') * Math.PI / 180;
    data.set(remapCoords(src, w, h, (x, y) => {
      const s = freq * 0.06;
      return [x + Math.sin(y * s + x * s * 0.35 + phase) * amp, y + Math.cos(x * s + y * s * 0.35 + phase) * amp];
    }));
    return out;
  }
  if (id === 'wave') {
    const amp = num('amplitude', 20), len = Math.max(4, num('wavelength', 80)), phase = num('phase') * Math.PI / 180, vert = num('vertical') >= 0.5;
    data.set(remapCoords(src, w, h, (x, y) => vert
      ? [x + Math.sin(y / len * Math.PI * 2 + phase) * amp, y]
      : [x, y + Math.sin(x / len * Math.PI * 2 + phase) * amp]));
    return out;
  }
  if (id === 'twirl') {
    const ang = num('angle', 180) * Math.PI / 180, rad = num('radius', 70) / 100 * Math.min(w, h) * 0.75;
    const cx = (w - 1) / 2, cy = (h - 1) / 2;
    data.set(remapCoords(src, w, h, (x, y) => {
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
      if (d >= rad || rad <= 0) return [x, y];
      const a = ang * Math.pow(1 - d / rad, 2);
      const ca = Math.cos(a), sa = Math.sin(a);
      return [cx + dx * ca - dy * sa, cy + dx * sa + dy * ca];
    }));
    return out;
  }
  if (id === 'pinch' || id === 'spherize') {
    const amount = num('amount', 50) / 100;
    const cx = (w - 1) / 2, cy = (h - 1) / 2, rad = Math.min(w, h) / 2;
    data.set(remapCoords(src, w, h, (x, y) => {
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
      if (d >= rad) return [x, y];
      const k = d / rad;
      let nk = k;
      if (id === 'pinch') nk = k < 0.0001 ? k : Math.pow(k, 1 + amount * 1.5);
      else nk = k + amount * Math.sin(Math.PI * k) * 0.45 * (1 - k * 0.4);
      const f = k < 0.0001 ? 1 : nk / k;
      return [cx + dx * f, cy + dy * f];
    }));
    return out;
  }
  if (id === 'noise') {
    const amt = num('amount', 12) * 2.55, mono = Boolean(params.monochrome), seed = Math.round(num('seed', 7));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (src[i + 3] === 0) continue;
      if (mono) {
        const n = (hashNoise(x, y, seed) - 0.5) * amt;
        data[i] = clamp(src[i] + n, 0, 255); data[i + 1] = clamp(src[i + 1] + n, 0, 255); data[i + 2] = clamp(src[i + 2] + n, 0, 255);
      } else {
        data[i] = clamp(src[i] + (hashNoise(x, y, seed) - 0.5) * amt, 0, 255);
        data[i + 1] = clamp(src[i + 1] + (hashNoise(x, y, seed + 17) - 0.5) * amt, 0, 255);
        data[i + 2] = clamp(src[i + 2] + (hashNoise(x, y, seed + 41) - 0.5) * amt, 0, 255);
      }
    }
    return out;
  }
  if (id === 'median') {
    const r = Math.max(1, Math.min(3, Math.round(num('radius', 1))));
    const tmp = new Uint8ClampedArray(src.length);
    const rs: number[] = [], gs: number[] = [], bs: number[] = [], as: number[] = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      rs.length = 0; gs.length = 0; bs.length = 0; as.length = 0;
      for (let oy = -r; oy <= r; oy++) for (let ox = -r; ox <= r; ox++) {
        const xx = clamp(x + ox, 0, w - 1), yy = clamp(y + oy, 0, h - 1), j = (yy * w + xx) * 4;
        rs.push(src[j]); gs.push(src[j + 1]); bs.push(src[j + 2]); as.push(src[j + 3]);
      }
      rs.sort((a, b) => a - b); gs.sort((a, b) => a - b); bs.sort((a, b) => a - b); as.sort((a, b) => a - b);
      const mid = rs.length >> 1, i = (y * w + x) * 4;
      tmp[i] = rs[mid]; tmp[i + 1] = gs[mid]; tmp[i + 2] = bs[mid]; tmp[i + 3] = as[mid];
    }
    data.set(tmp);
    return out;
  }
  if (id === 'mosaic' || id === 'pixelate') {
    const size = Math.max(2, Math.round(num('size', 10)));
    const tmp = new Uint8ClampedArray(src.length);
    for (let by = 0; by < h; by += size) for (let bx = 0; bx < w; bx += size) {
      const ex = Math.min(w, bx + size), ey = Math.min(h, by + size);
      if (id === 'pixelate') {
        const cx = clamp(Math.floor((bx + ex) / 2), 0, w - 1), cy = clamp(Math.floor((by + ey) / 2), 0, h - 1), ci = (cy * w + cx) * 4;
        for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) {
          const i = (y * w + x) * 4, j = (Math.floor(y / size) * size + 0) * 0; // block center sample
          void j;
          tmp[i] = src[ci]; tmp[i + 1] = src[ci + 1]; tmp[i + 2] = src[ci + 2]; tmp[i + 3] = src[ci + 3];
        }
      } else {
        let r = 0, g = 0, b = 0, a = 0, n = 0;
        for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) { const i = (y * w + x) * 4; r += src[i]; g += src[i + 1]; b += src[i + 2]; a += src[i + 3]; n++; }
        for (let y = by; y < ey; y++) for (let x = bx; x < ex; x++) { const i = (y * w + x) * 4; tmp[i] = r / n; tmp[i + 1] = g / n; tmp[i + 2] = b / n; tmp[i + 3] = a / n; }
      }
    }
    data.set(tmp);
    return out;
  }
  if (id === 'halftone') {
    const size = Math.max(2, num('size', 6)), ang = num('angle', 45) * Math.PI / 180;
    const ca = Math.cos(ang), sa = Math.sin(ang);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x * ca + y * sa) / size, v = (-x * sa + y * ca) / size;
      const fu = u - Math.floor(u) - 0.5, fv = v - Math.floor(v) - 0.5;
      const ci = clamp(Math.floor(y), 0, h - 1) * w + clamp(Math.floor(x), 0, w - 1);
      const i = (y * w + x) * 4;
      const lum = (0.299 * src[i] + 0.587 * src[i + 1] + 0.114 * src[i + 2]) / 255;
      const radius = Math.sqrt(Math.max(0, 1 - lum)) * 0.62;
      const v2 = Math.hypot(fu, fv) < radius ? 0 : 255;
      void ci;
      data[i] = v2; data[i + 1] = v2; data[i + 2] = v2; data[i + 3] = src[i + 3];
    }
    return out;
  }
  if (id === 'emboss') {
    const ang = num('angle') * Math.PI / 180, height = Math.max(1, num('height', 2)), amt = num('amount', 100) / 100;
    const dx = Math.round(Math.cos(ang) * height), dy = Math.round(Math.sin(ang) * height);
    const tmp = new Uint8ClampedArray(src.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const ax = clamp(x + dx, 0, w - 1), ay = clamp(y + dy, 0, h - 1), bx = clamp(x - dx, 0, w - 1), by = clamp(y - dy, 0, h - 1);
      const ai = (ay * w + ax) * 4, bi = (by * w + bx) * 4;
      for (let c = 0; c < 3; c++) {
        const diff = (src[ai + c] - src[bi + c]) * amt;
        tmp[i + c] = clamp(128 + diff, 0, 255);
      }
      tmp[i + 3] = src[i + 3];
    }
    data.set(tmp);
    return out;
  }
  if (id === 'oil_paint') {
    const r = Math.max(1, Math.min(5, Math.round(num('radius', 2)))), levels = Math.max(4, Math.round(num('intensity', 16)));
    const tmp = new Uint8ClampedArray(src.length);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const bins = new Int32Array(levels), br = new Float32Array(levels), bg = new Float32Array(levels), bb = new Float32Array(levels), ba = new Float32Array(levels);
      for (let oy = -r; oy <= r; oy++) for (let ox = -r; ox <= r; ox++) {
        const xx = clamp(x + ox, 0, w - 1), yy = clamp(y + oy, 0, h - 1), j = (yy * w + xx) * 4;
        const lum = (0.299 * src[j] + 0.587 * src[j + 1] + 0.114 * src[j + 2]) / 255;
        const bin = Math.min(levels - 1, Math.floor(lum * levels));
        bins[bin]++; br[bin] += src[j]; bg[bin] += src[j + 1]; bb[bin] += src[j + 2]; ba[bin] += src[j + 3];
      }
      let best = 0;
      for (let b = 1; b < levels; b++) if (bins[b] > bins[best]) best = b;
      const n = bins[best] || 1, i = (y * w + x) * 4;
      tmp[i] = br[best] / n; tmp[i + 1] = bg[best] / n; tmp[i + 2] = bb[best] / n; tmp[i + 3] = ba[best] / n;
    }
    data.set(tmp);
    return out;
  }
  if (id === 'bevel_emboss') {
    const size = Math.max(1, Math.round(num('size', 5))), depth = num('depth', 100) / 100, ang = num('angle') * Math.PI / 180;
    const hi = parseColor(params.highlight), sh = parseColor(params.shadow);
    const alpha = alphaFromData(src, w, h);
    const blurred = blurGray(alpha, w, h, Math.max(1, Math.round(size / 2)), 2);
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const outData = new Uint8ClampedArray(src);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const j = y * w + x, i = j * 4;
      const a = src[i + 3] / 255;
      if (a <= 0) continue;
      const px = clamp(x + Math.round(dx), 0, w - 1), py = clamp(y + Math.round(dy), 0, h - 1);
      const qx = clamp(x - Math.round(dx), 0, w - 1), qy = clamp(y - Math.round(dy), 0, h - 1);
      const light = (blurred[j] - blurred[py * w + px]) * depth * 2.2;
      const dark = (blurred[j] - blurred[qy * w + qx]) * depth * 2.2;
      for (let c = 0; c < 3; c++) {
        let v = src[i + c];
        v += Math.max(0, light) * hi[c] * 0.9 + Math.min(0, light) * sh[c] * 0.6;
        v += Math.max(0, dark) * sh[c] * 0.9 + Math.min(0, dark) * hi[c] * 0.6;
        outData[i + c] = clamp(v, 0, 255);
      }
    }
    data.set(outData);
    return out;
  }
  if (['drop_shadow', 'inner_shadow', 'outer_glow', 'inner_glow', 'stroke'].includes(id)) {
    data.set(layerStyleFilter(src, w, h, id, params));
    return out;
  }
  if (id === 'edge_detect') {
    const strength = Math.max(0.1, num('strength', 100) / 100), inv = Boolean(params.invert);
    const lum = new Float32Array(w * h);
    for (let j = 0; j < w * h; j++) lum[j] = (0.299 * src[j * 4] + 0.587 * src[j * 4 + 1] + 0.114 * src[j * 4 + 2]) / 255;
    const tmp = new Uint8ClampedArray(src);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const at = (xx: number, yy: number) => lum[clamp(yy, 0, h - 1) * w + clamp(xx, 0, w - 1)];
      const gx = -at(x - 1, y - 1) - 2 * at(x - 1, y) - at(x - 1, y + 1) + at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1);
      const gy = -at(x - 1, y - 1) - 2 * at(x, y - 1) - at(x + 1, y - 1) + at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1);
      let v = Math.sqrt(gx * gx + gy * gy) * strength * 255;
      if (inv) v = 255 - v;
      v = clamp(v, 0, 255);
      const i = (y * w + x) * 4;
      tmp[i] = v; tmp[i + 1] = v; tmp[i + 2] = v;
    }
    data.set(tmp);
    return out;
  }
  if (id === 'clouds') {
    const sc = Math.max(1, num('scale', 8)) / 100, octaves = Math.max(1, Math.min(6, Math.round(num('complexity', 4))));
    const seed = num('seed', 7), mono = Boolean(params.monochrome);
    const hash = (ix: number, iy: number, o: number) => {
      let n = (ix * 374761393 + iy * 668265263 + o * 144665 + seed * 982451653) | 0;
      n = (n ^ (n >>> 13)) * 1274126177 | 0;
      n = n ^ (n >>> 16);
      return ((n >>> 0) % 10000) / 10000;
    };
    const smooth = (t: number) => t * t * (3 - 2 * t);
    const valueNoise = (x: number, y: number, o: number) => {
      const ix = Math.floor(x), iy = Math.floor(y), fx = smooth(x - ix), fy = smooth(y - iy);
      const a = hash(ix, iy, o), b = hash(ix + 1, iy, o), c = hash(ix, iy + 1, o), dd = hash(ix + 1, iy + 1, o);
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + dd) * fx * fy;
    };
    const tmp = new Uint8ClampedArray(src);
    const dark = [18, 30, 56], light = [246, 248, 252];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let amp = 0.55, freq = sc * 4, sum = 0, norm = 0;
      for (let o = 0; o < octaves; o++) {
        sum += valueNoise(x * freq / Math.max(1, w), y * freq / Math.max(1, w), o) * amp;
        norm += amp; amp *= 0.5; freq *= 2.05;
      }
      const v = clamp(sum / norm, 0, 1);
      const i = (y * w + x) * 4;
      const r = dark[0] + (light[0] - dark[0]) * v, g = dark[1] + (light[1] - dark[1]) * v, b = dark[2] + (light[2] - dark[2]) * v;
      if (mono) { tmp[i] = v * 255; tmp[i + 1] = v * 255; tmp[i + 2] = v * 255; }
      else { tmp[i] = r; tmp[i + 1] = g; tmp[i + 2] = b; }
    }
    data.set(tmp);
    return out;
  }
  return out;
}
