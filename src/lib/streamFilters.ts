// MODUS Broadcast Studio — OBS-style video and audio source filters.
// Every filter in this list is processed for real by streamEngine.ts.
// Binary OBS plugins are not loaded; see the Plugin Capabilities dock.

export type StreamFilterCategory = 'video' | 'audio';

export type StreamFilterKind =
  | 'chroma' | 'color' | 'crop' | 'sharpen' | 'scroll'
  | 'gain' | 'gate' | 'compressor' | 'limiter' | 'highpass' | 'lowpass';

export type StreamFilter = {
  id: string;
  kind: StreamFilterKind;
  enabled: boolean;
  params: Record<string, number | string>;
};

export type FilterParamDef = {
  key: string;
  label: string;
  type?: 'range' | 'color' | 'select';
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  default: number | string;
  options?: { value: string; label: string }[];
  hint?: string;
};

export type StreamFilterDef = {
  kind: StreamFilterKind;
  name: string;
  category: StreamFilterCategory;
  description: string;
  params: FilterParamDef[];
};

export const STREAM_FILTERS: StreamFilterDef[] = [
  {
    kind: 'chroma', name: 'Chroma Key', category: 'video',
    description: 'Remove a green-screen or other key color. Real per-pixel keying with edge softness and spill reduction.',
    params: [
      { key: 'keyColor', label: 'Key color', type: 'color', default: '#00ff00' },
      { key: 'similarity', label: 'Similarity', min: 5, max: 90, step: 1, unit: '%', default: 40 },
      { key: 'smoothness', label: 'Smoothness', min: 0, max: 50, step: 1, unit: '%', default: 10 },
      { key: 'spill', label: 'Spill reduction', min: 0, max: 100, step: 1, unit: '%', default: 20 },
    ],
  },
  {
    kind: 'color', name: 'Color Correction', category: 'video',
    description: 'Adjust brightness, contrast, saturation and hue of a visual source.',
    params: [
      { key: 'brightness', label: 'Brightness', min: -100, max: 100, step: 1, unit: '%', default: 0 },
      { key: 'contrast', label: 'Contrast', min: -100, max: 100, step: 1, unit: '%', default: 0 },
      { key: 'saturation', label: 'Saturation', min: -100, max: 100, step: 1, unit: '%', default: 0 },
      { key: 'hue', label: 'Hue shift', min: -180, max: 180, step: 1, unit: '°', default: 0 },
    ],
  },
  {
    kind: 'crop', name: 'Crop / Pad', category: 'video',
    description: 'Cut edges or add transparent padding inside the source box. Values are a percentage of the source box.',
    params: [
      { key: 'left', label: 'Crop left', min: 0, max: 45, step: 1, unit: '%', default: 0 },
      { key: 'right', label: 'Crop right', min: 0, max: 45, step: 1, unit: '%', default: 0 },
      { key: 'top', label: 'Crop top', min: 0, max: 45, step: 1, unit: '%', default: 0 },
      { key: 'bottom', label: 'Crop bottom', min: 0, max: 45, step: 1, unit: '%', default: 0 },
      { key: 'pad', label: 'Pad all sides', min: 0, max: 45, step: 1, unit: '%', default: 0 },
    ],
  },
  {
    kind: 'sharpen', name: 'Sharpen', category: 'video',
    description: '3×3 convolution sharpening pass on the filtered image.',
    params: [
      { key: 'amount', label: 'Amount', min: 0, max: 100, step: 1, unit: '%', default: 35 },
    ],
  },
  {
    kind: 'scroll', name: 'Scroll', category: 'video',
    description: 'Scroll the image inside its box at a set speed. Wrap is seamless.',
    params: [
      { key: 'speedX', label: 'Speed X', min: -300, max: 300, step: 5, unit: 'px/s', default: 40 },
      { key: 'speedY', label: 'Speed Y', min: -300, max: 300, step: 5, unit: 'px/s', default: 0 },
    ],
  },
  {
    kind: 'gain', name: 'Gain', category: 'audio',
    description: 'Boost or cut the audio strip in decibels.',
    params: [
      { key: 'gainDb', label: 'Gain', min: -24, max: 24, step: 0.5, unit: 'dB', default: 0 },
    ],
  },
  {
    kind: 'gate', name: 'Noise Gate', category: 'audio',
    description: 'Real sample-level gate. It fades audio down below the threshold with attack and release smoothing.',
    params: [
      { key: 'thresholdDb', label: 'Close threshold', min: -70, max: -10, step: 1, unit: 'dB', default: -38 },
      { key: 'attackMs', label: 'Open time', min: 1, max: 100, step: 1, unit: 'ms', default: 5 },
      { key: 'releaseMs', label: 'Close time', min: 20, max: 1000, step: 5, unit: 'ms', default: 180 },
    ],
  },
  {
    kind: 'compressor', name: 'Compressor', category: 'audio',
    description: 'Dynamic range compressor built on the Web Audio compressor node.',
    params: [
      { key: 'thresholdDb', label: 'Threshold', min: -60, max: 0, step: 1, unit: 'dB', default: -18 },
      { key: 'ratio', label: 'Ratio', min: 1, max: 20, step: 0.5, unit: ':1', default: 4 },
      { key: 'attackMs', label: 'Attack', min: 1, max: 100, step: 1, unit: 'ms', default: 10 },
      { key: 'releaseMs', label: 'Release', min: 20, max: 1000, step: 5, unit: 'ms', default: 200 },
    ],
  },
  {
    kind: 'limiter', name: 'Limiter', category: 'audio',
    description: 'Fast brickwall-style limiter for peak control on the strip or master output.',
    params: [
      { key: 'thresholdDb', label: 'Ceiling', min: -12, max: 0, step: 0.5, unit: 'dB', default: -1 },
      { key: 'releaseMs', label: 'Release', min: 20, max: 250, step: 5, unit: 'ms', default: 60 },
    ],
  },
  {
    kind: 'highpass', name: 'High-Pass', category: 'audio',
    description: 'Cut rumble and handling noise below the chosen frequency.',
    params: [
      { key: 'freq', label: 'Cutoff', min: 20, max: 2000, step: 5, unit: 'Hz', default: 80 },
    ],
  },
  {
    kind: 'lowpass', name: 'Low-Pass', category: 'audio',
    description: 'Cut harsh noise and hiss above the chosen frequency.',
    params: [
      { key: 'freq', label: 'Cutoff', min: 1000, max: 16000, step: 100, unit: 'Hz', default: 12000 },
    ],
  },
];

export const STREAM_FILTER_BY_KIND: Record<StreamFilterKind, StreamFilterDef> = Object.fromEntries(
  STREAM_FILTERS.map((f) => [f.kind, f]),
) as Record<StreamFilterKind, StreamFilterDef>;

export function isStreamFilterKind(value: unknown): value is StreamFilterKind {
  return typeof value === 'string' && value in STREAM_FILTER_BY_KIND;
}

export function isAudioFilterKind(kind: StreamFilterKind): boolean {
  return STREAM_FILTER_BY_KIND[kind]?.category === 'audio';
}

export function isVideoFilterKind(kind: StreamFilterKind): boolean {
  return STREAM_FILTER_BY_KIND[kind]?.category === 'video';
}

export function defaultFilterParams(kind: StreamFilterKind): Record<string, number | string> {
  const out: Record<string, number | string> = {};
  for (const p of STREAM_FILTER_BY_KIND[kind]?.params || []) out[p.key] = p.default;
  return out;
}

export function newStreamFilter(kind: StreamFilterKind, id: string): StreamFilter {
  return { id, kind, enabled: true, params: defaultFilterParams(kind) };
}

export function filterNumber(filter: StreamFilter, key: string, fallback = 0): number {
  const raw = filter.params?.[key];
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

export function filterColor(filter: StreamFilter, key: string, fallback = '#00ff00'): string {
  const raw = String(filter.params?.[key] ?? '');
  return /^#[0-9a-f]{6}$/i.test(raw) ? raw : fallback;
}

/** Validate and clamp stored filters coming from localStorage or project import. */
export function sanitizeFilters(input: unknown): StreamFilter[] {
  if (!Array.isArray(input)) return [];
  const out: StreamFilter[] = [];
  for (const raw of input.slice(0, 16)) {
    if (!raw || typeof raw !== 'object') continue;
    const kind = (raw as any).kind;
    if (!isStreamFilterKind(kind)) continue;
    const def = STREAM_FILTER_BY_KIND[kind];
    const params: Record<string, number | string> = {};
    for (const p of def.params) {
      const v = (raw as any).params?.[p.key];
      if (p.type === 'color') params[p.key] = typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : p.default;
      else if (p.type === 'select') params[p.key] = (p.options || []).some((o) => o.value === String(v)) ? String(v) : p.default;
      else {
        const n = Number(v);
        const min = p.min ?? 0;
        const max = p.max ?? 100;
        params[p.key] = Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : p.default;
      }
    }
    out.push({
      id: String((raw as any).id || `flt_${kind}_${out.length + 1}`).slice(0, 60),
      kind,
      enabled: (raw as any).enabled !== false,
      params,
    });
  }
  return out;
}

/** Short human summary of a filter's current values for compact filter lists. */
export function filterSummary(filter: StreamFilter): string {
  const def = STREAM_FILTER_BY_KIND[filter.kind];
  if (!def) return '';
  const parts: string[] = [];
  for (const p of def.params.slice(0, 2)) {
    const v = filter.params?.[p.key] ?? p.default;
    parts.push(p.type === 'color' ? String(v) : `${v}${p.unit ? ` ${p.unit}` : ''}`);
  }
  return parts.join(' · ');
}
