// MODUS Music Studio — local music engine.
// Everything here runs in the browser: pattern composition, Web Audio synthesis,
// offline WAV rendering and Standard MIDI File export. No external service is used.

export type DrumTrack = 'kick' | 'snare' | 'clap' | 'hat' | 'openhat' | 'sampler';
export type TrackKey = DrumTrack | 'bass' | 'lead' | 'pad';
export type ArrangeSection = 'A' | 'B' | 'C' | 'D';
export const ARRANGE_SECTIONS: ArrangeSection[] = ['A', 'B', 'C', 'D'];

export const TRACK_KEYS: TrackKey[] = ['kick', 'snare', 'clap', 'hat', 'openhat', 'bass', 'lead', 'pad', 'sampler'];
export const DRUM_TRACKS: DrumTrack[] = ['kick', 'snare', 'clap', 'hat', 'openhat', 'sampler'];
export const TRACK_LABELS: Record<TrackKey, string> = {
  kick: 'Kick', snare: 'Snare', clap: 'Clap', hat: 'Closed hat', openhat: 'Open hat',
  bass: 'Bass', lead: 'Lead', pad: 'Pad', sampler: 'Sampler',
};
export const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

export type MusicPattern = {
  steps: number;
  drums: Record<DrumTrack, number[]>;
  bass: (number | null)[];
  lead: (number | null)[];
  pad: (number | null)[];
};
export type PatternSet = Record<ArrangeSection, MusicPattern>;
export type ArrangeItem = { pattern: ArrangeSection; repeat: number };
export type ArrangementInput = (ArrangeSection | ArrangeItem)[];
export type FilterMode = 'off' | 'lowpass' | 'highpass';
export type TrackFx = { pan: number; reverb: number; delay: number; filter: number; filterMode: FilterMode };
export type MasterFx = { gain: number; lowShelf: number; highShelf: number; compThreshold: number; compRatio: number; limiter: boolean };

export const DEFAULT_LEVELS: Record<TrackKey, number> = {
  kick: 0.95, snare: 0.85, clap: 0.8, hat: 0.55, openhat: 0.6, bass: 0.85, lead: 0.7, pad: 0.65, sampler: 0.8,
};
export const MAX_SWING = 0.6;
export const MAX_SONG_BARS = 128;
export const ARRANGE_REPEAT_STEPS = [1, 2, 3, 4, 6, 8];

export function defaultTrackFx(): Record<TrackKey, TrackFx> {
  const out = {} as Record<TrackKey, TrackFx>;
  for (const k of TRACK_KEYS) out[k] = { pan: 0, reverb: 0, delay: 0, filter: 20000, filterMode: 'off' };
  return out;
}
export const DEFAULT_TRACK_FX: Record<TrackKey, TrackFx> = defaultTrackFx();
export const DEFAULT_MASTER_FX: MasterFx = { gain: 0.9, lowShelf: 0, highShelf: 0, compThreshold: -12, compRatio: 4, limiter: true };

export function normalizeTrackFx(raw: any): Record<TrackKey, TrackFx> {
  const out = defaultTrackFx();
  for (const k of TRACK_KEYS) {
    const r = raw?.[k] || {};
    out[k] = {
      pan: Math.max(-1, Math.min(1, Number(r.pan) || 0)),
      reverb: Math.max(0, Math.min(1, Number(r.reverb) || 0)),
      delay: Math.max(0, Math.min(1, Number(r.delay) || 0)),
      filter: Math.max(20, Math.min(20000, Number(r.filter) || 20000)),
      filterMode: r.filterMode === 'lowpass' || r.filterMode === 'highpass' ? r.filterMode : 'off',
    };
  }
  return out;
}
export function normalizeMasterFx(raw: any): MasterFx {
  const r = raw || {};
  return {
    gain: Number.isFinite(Number(r.gain)) ? Math.max(0, Math.min(1.5, Number(r.gain))) : DEFAULT_MASTER_FX.gain,
    lowShelf: Math.max(-15, Math.min(15, Number(r.lowShelf) || 0)),
    highShelf: Math.max(-15, Math.min(15, Number(r.highShelf) || 0)),
    compThreshold: Number.isFinite(Number(r.compThreshold)) ? Math.max(-48, Math.min(0, Number(r.compThreshold))) : DEFAULT_MASTER_FX.compThreshold,
    compRatio: Number.isFinite(Number(r.compRatio)) ? Math.max(1, Math.min(12, Number(r.compRatio))) : DEFAULT_MASTER_FX.compRatio,
    limiter: r.limiter !== false,
  };
}

export function toArrangeItems(arr: ArrangementInput | null | undefined): ArrangeItem[] {
  if (!Array.isArray(arr)) return [];
  const out: ArrangeItem[] = [];
  const isSection = (v: any): v is ArrangeSection => ARRANGE_SECTIONS.includes(v);
  for (const a of arr) {
    if (typeof a === 'string') { if (isSection(a)) out.push({ pattern: a, repeat: 1 }); }
    else if (a && typeof a === 'object') {
      const pattern: ArrangeSection = isSection(a.pattern) ? a.pattern : 'A';
      const repeat = Math.max(1, Math.min(8, Math.round(Number(a.repeat) || 1)));
      out.push({ pattern, repeat });
    }
  }
  return out;
}

export function expandArrangement(arr: ArrangementInput | null | undefined): ArrangeSection[] {
  const items = toArrangeItems(arr);
  const out: ArrangeSection[] = [];
  for (const it of items) for (let r = 0; r < it.repeat; r++) out.push(it.pattern);
  return out.length ? out : ['A'];
}

export function arrangementBars(patterns: PatternSet, arr: ArrangementInput): number {
  return toArrangeItems(arr).reduce((sum, it) => sum + it.repeat * ((patterns[it.pattern] || patterns.A).steps / 16), 0);
}

// ---------- Notes, scales, chords ----------

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const SCALES: Record<string, { label: string; intervals: number[] }> = {
  minor: { label: 'Natural minor', intervals: [0, 2, 3, 5, 7, 8, 10] },
  major: { label: 'Major', intervals: [0, 2, 4, 5, 7, 9, 11] },
  dorian: { label: 'Dorian', intervals: [0, 2, 3, 5, 7, 9, 10] },
  phrygian: { label: 'Phrygian', intervals: [0, 1, 3, 5, 7, 8, 10] },
  harmonic: { label: 'Harmonic minor', intervals: [0, 2, 3, 5, 7, 8, 11] },
  pentatonic: { label: 'Minor pentatonic', intervals: [0, 3, 5, 7, 10] },
};
export const SCALE_IDS = Object.keys(SCALES);

export function midiToName(m: number): string {
  const oct = Math.floor(m / 12) - 1;
  return `${NOTE_NAMES[((m % 12) + 12) % 12]}${oct}`;
}

export function mtof(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

export function scaleRows(baseMidi: number, scaleId: string, count = 10): number[] {
  const ints = (SCALES[scaleId] || SCALES.minor).intervals;
  const out: number[] = [];
  for (let i = 0; i < count; i++) out.push(baseMidi + ints[i % ints.length] + 12 * Math.floor(i / ints.length));
  return out;
}

export function chordForDegree(baseMidi: number, scaleId: string, degree: number): number[] {
  const ints = (SCALES[scaleId] || SCALES.minor).intervals;
  const n = ints.length;
  return [degree, degree + 2, degree + 4].map((i) => baseMidi + ints[((i % n) + n) % n] + 12 * Math.floor(i / n));
}

export function scaleLength(scaleId: string): number {
  return (SCALES[scaleId] || SCALES.minor).intervals.length;
}

// ---------- Pattern helpers ----------

export function makeEmptyPattern(steps = 16): MusicPattern {
  return {
    steps,
    drums: {
      kick: Array(steps).fill(0), snare: Array(steps).fill(0), clap: Array(steps).fill(0),
      hat: Array(steps).fill(0), openhat: Array(steps).fill(0), sampler: Array(steps).fill(0),
    },
    bass: Array(steps).fill(null), lead: Array(steps).fill(null), pad: Array(steps).fill(null),
  };
}

export function clearPattern(p: MusicPattern): MusicPattern {
  return makeEmptyPattern(p.steps);
}

export function resizePattern(p: MusicPattern, steps: number): MusicPattern {
  const fit = <T,>(arr: T[], fill: T): T[] => Array.from({ length: steps }, (_, i) => (i < arr.length ? arr[i] : i - arr.length < arr.length ? arr[i - arr.length] : fill));
  const drums = {} as Record<DrumTrack, number[]>;
  for (const id of DRUM_TRACKS) drums[id] = fit(p.drums[id] || [], 0);
  return { steps, drums, bass: fit(p.bass, null), lead: fit(p.lead, null), pad: fit(p.pad, null) };
}

export function transposePattern(p: MusicPattern, semis: number): MusicPattern {
  const tr = (lane: (number | null)[]) => lane.map((v) => (v === null || v === undefined ? null : Math.max(0, Math.min(127, v + semis))));
  return { ...p, bass: tr(p.bass), lead: tr(p.lead) };
}

export function retunePattern(p: MusicPattern, key: number, scaleId: string): MusicPattern {
  const snap = (lane: (number | null)[], rows: number[]) => lane.map((v) => {
    if (v === null || v === undefined) return null;
    let best = rows[0];
    let bd = 9999;
    for (const r of rows) {
      const d = Math.abs(r - v);
      if (d < bd) { bd = d; best = r; }
    }
    return best;
  });
  return { ...p, bass: snap(p.bass, scaleRows(36 + key, scaleId, 10)), lead: snap(p.lead, scaleRows(60 + key, scaleId, 10)) };
}

export function holdSteps(lane: (number | null)[], step: number, maxSteps: number): number {
  const n = lane.length;
  let hold = 1;
  while (hold < maxSteps && hold < n && lane[(step + hold) % n] === null) hold++;
  return hold;
}

export function isHeld(lane: (number | null)[], step: number, value: number, maxSteps: number): boolean {
  if (lane[step] !== null && lane[step] !== undefined) return false;
  const n = lane.length;
  for (let k = 1; k <= maxSteps && k < n; k++) {
    const idx = ((step - k) % n + n) % n;
    const v = lane[idx];
    if (v !== null && v !== undefined) return v === value;
  }
  return false;
}

export function patternHasTrack(patterns: PatternSet, arrangement: ArrangementInput, track: TrackKey): boolean {
  const secs = expandArrangement(arrangement);
  return secs.some((sec) => {
    const pat = patterns[sec] || patterns.A;
    if (track === 'bass' || track === 'lead' || track === 'pad') return pat[track].some((v) => v !== null && v !== undefined);
    return pat.drums[track].some((v) => v > 0);
  });
}

export function countBars(patterns: PatternSet, arrangement: ArrangementInput): number {
  return arrangementBars(patterns, arrangement);
}

export function clonePattern(p: MusicPattern): MusicPattern {
  return {
    steps: p.steps,
    drums: Object.fromEntries(DRUM_TRACKS.map((k) => [k, [...p.drums[k]]])) as Record<DrumTrack, number[]>,
    bass: [...p.bass], lead: [...p.lead], pad: [...p.pad],
  };
}

export function patternIsEmpty(p: MusicPattern | null | undefined): boolean {
  if (!p) return true;
  return !DRUM_TRACKS.some((k) => (p.drums[k] || []).some((v) => v > 0))
    && !p.bass.some((v) => v !== null && v !== undefined)
    && !p.lead.some((v) => v !== null && v !== undefined)
    && !p.pad.some((v) => v !== null && v !== undefined);
}

// ---------- Algorithmic composer ----------

export const GENRES = [
  { id: 'dark-synth', label: 'Dark Synth', hint: 'Driving analog bass and pads' },
  { id: 'trap', label: 'Trap', hint: '808 bass, fast hats, sparse lead' },
  { id: 'lofi', label: 'Lo-Fi', hint: 'Swung dusty drums, mellow chords' },
  { id: 'house', label: 'House', hint: 'Four-on-the-floor with offbeat bass' },
  { id: 'retrowave', label: 'Retro Wave', hint: 'Arpeggio lead and gated pads' },
  { id: 'cinematic', label: 'Cinematic', hint: 'Slow epic score with big pads' },
  { id: 'ambient', label: 'Ambient', hint: 'Sparse textures and long chords' },
  { id: 'rock', label: 'Rock', hint: 'Straight drums and driving bass' },
  { id: 'dnb', label: 'Drum & Bass', hint: 'Fast breakbeats and rolling sub bass' },
  { id: 'phonk', label: 'Phonk', hint: 'Dark distorted 808s, cowbell hats and gritty leads' },
];
export const MOODS = [
  { id: 'dark', label: 'Dark' },
  { id: 'energetic', label: 'Energetic' },
  { id: 'chill', label: 'Chill' },
  { id: 'epic', label: 'Epic' },
  { id: 'aggressive', label: 'Aggressive' },
];

type BassStyle = 'rolling' | 'offbeat' | 'long' | 'trap808' | 'eighths';
type GenreStyle = {
  kick: number[]; snare: number[]; clap: number[]; hat: number[]; openhat: number[];
  bassStyle: BassStyle; leadDensity: number; pad: number; swing: number; prog: number[]; prog2: number[];
};

function hits(spec: [number, number][]): number[] {
  const a = Array(16).fill(0);
  for (const [i, v] of spec) a[((i % 16) + 16) % 16] = v;
  return a;
}

const STYLES: Record<string, GenreStyle> = {
  'dark-synth': {
    kick: hits([[0, 1], [6, 0.75], [8, 0.95], [11, 0.8]]),
    snare: hits([[4, 0.9], [12, 0.95]]),
    clap: hits([[12, 0.7]]),
    hat: hits([[0, 0.45], [2, 0.5], [4, 0.5], [6, 0.55], [8, 0.5], [10, 0.55], [12, 0.5], [14, 0.6]]),
    openhat: hits([[2, 0.4], [10, 0.45]]),
    bassStyle: 'rolling', leadDensity: 0.32, pad: 0.7, swing: 0, prog: [0, 0, 5, 4], prog2: [0, 5, 3, 4],
  },
  trap: {
    kick: hits([[0, 1], [7, 0.9], [10, 0.85], [14, 0.7]]),
    snare: hits([[4, 0.9], [12, 0.95]]),
    clap: hits([[12, 0.75]]),
    hat: hits([[0, 0.5], [1, 0.35], [2, 0.5], [3, 0.4], [4, 0.5], [5, 0.35], [6, 0.55], [7, 0.4], [8, 0.5], [9, 0.35], [10, 0.55], [11, 0.4], [12, 0.5], [13, 0.45], [14, 0.6], [15, 0.45]]),
    openhat: hits([[8, 0.4]]),
    bassStyle: 'trap808', leadDensity: 0.22, pad: 0.4, swing: 0.08, prog: [0, 0, 5, 6], prog2: [0, 6, 5, 4],
  },
  lofi: {
    kick: hits([[0, 0.9], [10, 0.75], [13, 0.55]]),
    snare: hits([[4, 0.65], [12, 0.7]]),
    clap: hits([[12, 0.45]]),
    hat: hits([[0, 0.35], [2, 0.42], [4, 0.4], [6, 0.45], [8, 0.38], [10, 0.45], [12, 0.4], [14, 0.5]]),
    openhat: hits([[6, 0.3]]),
    bassStyle: 'long', leadDensity: 0.28, pad: 0.9, swing: 0.3, prog: [0, 3, 5, 4], prog2: [0, 5, 3, 4],
  },
  house: {
    kick: hits([[0, 1], [4, 0.95], [8, 1], [12, 0.95]]),
    snare: [],
    clap: hits([[4, 0.85], [12, 0.9]]),
    hat: hits([[0, 0.3], [2, 0.4], [4, 0.34], [6, 0.45], [8, 0.34], [10, 0.45], [12, 0.34], [14, 0.5]]),
    openhat: hits([[2, 0.6], [6, 0.65], [10, 0.6], [14, 0.65]]),
    bassStyle: 'offbeat', leadDensity: 0.3, pad: 0.65, swing: 0, prog: [0, 5, 3, 4], prog2: [0, 3, 4, 5],
  },
  retrowave: {
    kick: hits([[0, 1], [8, 0.95], [10, 0.7]]),
    snare: hits([[4, 0.9], [12, 0.95]]),
    clap: hits([[12, 0.75]]),
    hat: hits([[0, 0.4], [2, 0.45], [4, 0.45], [6, 0.5], [8, 0.45], [10, 0.5], [12, 0.45], [14, 0.55]]),
    openhat: hits([[6, 0.35], [14, 0.4]]),
    bassStyle: 'rolling', leadDensity: 0.45, pad: 0.95, swing: 0, prog: [0, 5, 3, 4], prog2: [5, 3, 4, 0],
  },
  cinematic: {
    kick: hits([[0, 1], [8, 0.95], [14, 0.7]]),
    snare: hits([[12, 0.75]]),
    clap: hits([[12, 0.6]]),
    hat: hits([[0, 0.3], [4, 0.32], [8, 0.34], [12, 0.36]]),
    openhat: hits([[8, 0.35]]),
    bassStyle: 'long', leadDensity: 0.24, pad: 1, swing: 0, prog: [0, 5, 3, 4], prog2: [0, 3, 5, 4],
  },
  ambient: {
    kick: hits([[0, 0.65]]),
    snare: [],
    clap: [],
    hat: hits([[4, 0.2], [12, 0.24]]),
    openhat: hits([[10, 0.22]]),
    bassStyle: 'long', leadDensity: 0.14, pad: 1, swing: 0, prog: [0, 3, 0, 5], prog2: [0, 5, 3, 0],
  },
  rock: {
    kick: hits([[0, 1], [3, 0.8], [8, 0.95], [10, 0.85]]),
    snare: hits([[4, 0.95], [12, 1]]),
    clap: hits([[4, 0.5], [12, 0.55]]),
    hat: hits([[0, 0.45], [2, 0.5], [4, 0.45], [6, 0.5], [8, 0.45], [10, 0.5], [12, 0.45], [14, 0.55]]),
    openhat: hits([[2, 0.4], [10, 0.4]]),
    bassStyle: 'eighths', leadDensity: 0.3, pad: 0.2, swing: 0, prog: [0, 4, 5, 3], prog2: [0, 3, 4, 4],
  },
  dnb: {
    kick: hits([[0, 1], [10, 0.85], [13, 0.7]]),
    snare: hits([[4, 0.95], [7, 0.5], [12, 1], [15, 0.45]]),
    clap: hits([[12, 0.45]]),
    hat: hits([[0, 0.4], [1, 0.28], [2, 0.44], [3, 0.3], [4, 0.46], [5, 0.3], [6, 0.5], [7, 0.34], [8, 0.42], [9, 0.28], [10, 0.48], [11, 0.3], [12, 0.46], [13, 0.3], [14, 0.52], [15, 0.38]]),
    openhat: hits([[2, 0.42], [10, 0.46]]),
    bassStyle: 'rolling', leadDensity: 0.3, pad: 0.55, swing: 0, prog: [0, 0, 5, 3], prog2: [0, 5, 4, 3],
  },
  phonk: {
    kick: hits([[0, 1], [6, 0.82], [8, 0.95], [11, 0.8]]),
    snare: hits([[4, 0.86], [12, 0.92]]),
    clap: hits([[4, 0.7], [12, 0.8]]),
    hat: hits([[0, 0.5], [1, 0.34], [2, 0.5], [3, 0.38], [4, 0.52], [5, 0.34], [6, 0.56], [7, 0.4], [8, 0.5], [9, 0.34], [10, 0.56], [11, 0.38], [12, 0.52], [13, 0.42], [14, 0.6], [15, 0.44]]),
    openhat: hits([[2, 0.48], [10, 0.52]]),
    bassStyle: 'trap808', leadDensity: 0.26, pad: 0.35, swing: 0.06, prog: [0, 3, 5, 4], prog2: [0, 5, 3, 6],
  },
};

export const SONG_PRESETS = [
  { id: 'neon-chase', label: 'Neon Chase', hint: '108 BPM dark synth with a long arrangement', genre: 'dark-synth', mood: 'dark', bpm: 108, swing: 0, humanize: 0.06, steps: 16, seed: '1984', arrangement: [{ pattern: 'A', repeat: 4 }, { pattern: 'B', repeat: 2 }, { pattern: 'A', repeat: 2 }] as ArrangeItem[] },
  { id: 'lofi-study', label: 'Lo-fi Study', hint: '82 BPM swung chill loop, 8 bars', genre: 'lofi', mood: 'chill', bpm: 82, swing: 0.32, humanize: 0.35, steps: 16, seed: '3301', arrangement: [{ pattern: 'A', repeat: 4 }, { pattern: 'B', repeat: 4 }] as ArrangeItem[] },
  { id: 'trap-heat', label: 'Trap Heat', hint: '140 BPM trap, 32-step patterns', genre: 'trap', mood: 'energetic', bpm: 140, swing: 0.06, humanize: 0.12, steps: 32, seed: '8088', arrangement: [{ pattern: 'A', repeat: 2 }, { pattern: 'B', repeat: 2 }] as ArrangeItem[] },
  { id: 'epic-trailer', label: 'Epic Trailer', hint: '90 BPM cinematic score, 32-step patterns', genre: 'cinematic', mood: 'epic', bpm: 90, swing: 0, humanize: 0.05, steps: 32, seed: '9001', arrangement: [{ pattern: 'A', repeat: 2 }, { pattern: 'B', repeat: 2 }] as ArrangeItem[] },
];

const MOOD_MOD: Record<string, { density: number; energy: number; swing: number; pad: number }> = {
  dark: { density: 0.85, energy: 0.9, swing: 0, pad: 1.15 },
  energetic: { density: 1.2, energy: 1.08, swing: 0, pad: 0.9 },
  chill: { density: 0.75, energy: 0.82, swing: 0.26, pad: 1.2 },
  epic: { density: 0.9, energy: 0.95, swing: 0, pad: 1.35 },
  aggressive: { density: 1.1, energy: 1.12, swing: 0, pad: 0.75 },
};

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashSeed(input: string | number): number {
  if (typeof input === 'number' && Number.isFinite(input)) return Math.abs(Math.floor(input)) >>> 0 || 1;
  const s = String(input);
  if (/^\d+$/.test(s.trim())) return Number(s.trim()) >>> 0 || 1;
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0 || 1;
}

export type ComposeOptions = { seed: string | number; genre: string; mood: string; key: number; scale: string; steps: number };

export function composeTrack(opts: ComposeOptions): PatternSet {
  const g = STYLES[opts.genre] || STYLES['dark-synth'];
  const mood = MOOD_MOD[opts.mood] || MOOD_MOD.dark;
  const baseSeed = hashSeed(opts.seed);
  const steps = [16, 32, 64].includes(Number(opts.steps)) ? Number(opts.steps) : 16;
  const scaleInts = (SCALES[opts.scale] || SCALES.minor).intervals;
  const sLen = scaleInts.length;
  const bassRows = scaleRows(36 + opts.key, opts.scale, 10);
  const leadRows = scaleRows(60 + opts.key, opts.scale, 10);
  const barLen = 16;
  const numBars = Math.ceil(steps / barLen);
  const clampRow = (v: number, max: number) => Math.max(0, Math.min(max - 1, v));

  const build = (variant: 'A' | 'B'): MusicPattern => {
    const rnd = mulberry32(baseSeed + (variant === 'B' ? 7919 : 0));
    const p = makeEmptyPattern(steps);

    // Drums from the genre pattern, repeated over the pattern length.
    for (const t of DRUM_TRACKS) {
      if (t === 'sampler') continue;
      const baseArr = g[t] || [];
      for (let s = 0; s < steps; s++) {
        const base = baseArr[s % 16] || 0;
        let v = base ? base * (0.9 + rnd() * 0.1) * (t === 'hat' || t === 'openhat' ? 0.85 + mood.energy * 0.15 : mood.energy) : 0;
        if (variant === 'B') {
          if (t === 'hat' && !v && s % 2 === 0 && rnd() < 0.5 * mood.energy) v = 0.45;
          if (t === 'hat' && v && s % 4 === 0) v = Math.min(1, v + 0.15);
          if (t === 'kick' && !v && s % 16 === 14 && rnd() < 0.55) v = 0.72;
          if (t === 'clap' && !v && s % 16 === 4 && rnd() < 0.4) v = 0.55;
          if (t === 'snare' && !v && s % 16 === 15 && rnd() < 0.5) v = 0.6;
        }
        p.drums[t][s] = v > 0.05 ? Math.round(Math.min(1, v) * 100) / 100 : 0;
      }
    }

    const prog = variant === 'B' ? g.prog2 : g.prog;
    const chordAt = (bar: number) => prog[bar % prog.length] % sLen;

    // Bass line.
    for (let bar = 0; bar < numBars; bar++) {
      const base = bar * barLen;
      const cd = chordAt(bar);
      const fifth = Math.min(9, cd + (sLen === 5 ? 3 : 4));
      const oct = Math.min(9, cd + sLen);
      const put = (s: number, row: number) => { if (base + s < steps) p.bass[base + s] = bassRows[Math.max(0, Math.min(9, row))]; };
      switch (g.bassStyle) {
        case 'long': {
          put(0, cd);
          if (base + 8 < steps && (rnd() < 0.65 || variant === 'B')) put(8, bar % 2 === 1 || variant === 'B' ? fifth : cd);
          break;
        }
        case 'trap808': {
          put(0, cd);
          const extra = [6, 10, 14][Math.floor(rnd() * 3)];
          put(extra, rnd() < 0.5 ? fifth : cd);
          if (variant === 'B' && rnd() < 0.6) put(12, oct);
          break;
        }
        case 'rolling': {
          for (let s = 0; s < barLen; s += 2) {
            const r = rnd();
            const pick = s === 0 ? cd : r < 0.16 ? oct : r < 0.36 ? fifth : cd;
            put(s, pick);
          }
          break;
        }
        case 'offbeat': {
          for (let s = 2; s < barLen; s += 4) put(s, s === 14 && variant === 'B' ? oct : cd);
          break;
        }
        default: {
          for (let s = 0; s < barLen; s += 2) put(s, s === 6 || s === 14 ? fifth : cd);
          if (variant === 'B' && rnd() < 0.7) put(12, oct);
        }
      }
    }

    // Pads: diatonic chord at bar starts (degree stored in the pad lane).
    const padChance = Math.min(1.2, g.pad * mood.pad);
    for (let bar = 0; bar < numBars; bar++) {
      const base = bar * barLen;
      if (base >= steps) continue;
      if (rnd() < padChance || g.pad >= 0.8) {
        const cd = chordAt(bar);
        p.pad[base] = cd;
        if (variant === 'B' && base + 8 < steps && rnd() < 0.6) p.pad[base + 8] = cd;
      }
    }

    // Lead: rhythm motif reused over the chord changes, with a seeded melodic walk.
    const density = Math.max(0.07, Math.min(0.85, g.leadDensity * mood.density * (variant === 'B' ? 1.12 : 1)));
    const rhythm: number[] = [];
    for (let s = 0; s < 16; s++) {
      const weight = s % 4 === 0 ? 1.65 : s % 2 === 0 ? 1.1 : 0.55;
      if (rnd() < density * weight) rhythm.push(s);
    }
    if (rhythm.length < 2) rhythm.push(0, 8);
    const moves = [-2, -1, -1, 0, 1, 1, 2];
    for (let bar = 0; bar < numBars; bar++) {
      const base = bar * barLen;
      const cd = chordAt(bar);
      let row = clampRow(cd + (variant === 'B' ? 2 : 0), leadRows.length);
      rhythm.forEach((s, i) => {
        if (base + s >= steps) return;
        if (i > 0) {
          row = clampRow(row + moves[Math.floor(rnd() * moves.length)], leadRows.length);
          if (rnd() < 0.3) row = clampRow(cd + (rnd() < 0.5 ? 0 : (sLen === 5 ? 2 : 2)), leadRows.length);
        }
        p.lead[base + s] = leadRows[row];
      });
    }
    // Occasional high accent note in B for lift.
    if (variant === 'B' && steps >= 16) {
      const accentStep = Math.min(steps - 1, barLen * (numBars - 1) + 12);
      if (p.lead[accentStep] === null) p.lead[accentStep] = leadRows[Math.min(leadRows.length - 1, chordAt(numBars - 1) + sLen)];
    }
    return p;
  };

  return { A: build('A'), B: build('B'), C: makeEmptyPattern(steps), D: makeEmptyPattern(steps) };
}

// ---------- Song Maker sections (verse, pre-chorus, chorus, bridge) ----------

export type SongPart = 'verse' | 'prechorus' | 'chorus' | 'bridge';

function partProgression(g: GenreStyle, part: SongPart): number[] {
  if (part === 'chorus') return g.prog2;
  if (part === 'bridge') return [g.prog[0], g.prog[2], g.prog[1], g.prog[3]];
  return g.prog;
}

// Chord degrees (0-based scale rows) per bar for a song part in a genre.
export function songPartProgression(genre: string, part: SongPart): number[] {
  const g = STYLES[genre] || STYLES['dark-synth'];
  return [...partProgression(g, part)];
}

// Builds one section pattern with real arrangement differences: verse groove,
// pre-chorus build with a snare roll, full-energy chorus hook, sparse bridge.
export function composeSectionPattern(opts: ComposeOptions & { part: SongPart; variant?: number }): MusicPattern {
  const g = STYLES[opts.genre] || STYLES['dark-synth'];
  const mood = MOOD_MOD[opts.mood] || MOOD_MOD.dark;
  const baseSeed = hashSeed(opts.seed);
  const steps = [16, 32, 64].includes(Number(opts.steps)) ? Number(opts.steps) : 32;
  const scaleInts = (SCALES[opts.scale] || SCALES.minor).intervals;
  const sLen = scaleInts.length;
  const bassRows = scaleRows(36 + opts.key, opts.scale, 10);
  const leadRows = scaleRows(60 + opts.key, opts.scale, 12);
  const barLen = 16;
  const numBars = Math.ceil(steps / barLen);
  const part = opts.part;
  const salt = part === 'verse' ? 101 : part === 'prechorus' ? 211 : part === 'chorus' ? 307 : 401;
  const rnd = mulberry32(baseSeed + salt + (opts.variant || 0) * 7919);
  const p = makeEmptyPattern(steps);
  const clampRow = (v: number, max: number) => Math.max(0, Math.min(max - 1, v));
  const prog = partProgression(g, part);
  const chordAt = (bar: number) => prog[bar % prog.length] % sLen;
  const energy = part === 'chorus' ? 1.12 : part === 'prechorus' ? 0.98 : part === 'bridge' ? 0.72 : 0.92;
  const putDrum = (id: DrumTrack, s: number, v: number) => {
    if (s < 0 || s >= steps) return;
    p.drums[id][s] = Math.max(p.drums[id][s] || 0, Math.round(Math.min(1, Math.max(0, v)) * 100) / 100);
  };

  // Drums per section.
  for (const t of DRUM_TRACKS) {
    if (t === 'sampler') continue;
    const baseArr = g[t] || [];
    for (let s = 0; s < steps; s++) {
      const base = baseArr[s % 16] || 0;
      let v = base
        ? base * (0.9 + rnd() * 0.1) * (t === 'hat' || t === 'openhat' ? 0.85 + mood.energy * 0.15 : mood.energy) * energy
        : 0;
      if (part === 'verse' && t === 'hat' && !v && s % 4 === 2 && rnd() < 0.35) v = 0.4;
      if (part === 'prechorus') {
        if (t === 'kick' && !base && s % 8 === 0) v = 0.85;
        if (t === 'snare') { const h = s % 16; v = h === 4 ? 0.6 : h === 12 ? 0.75 : 0; }
      }
      if (part === 'chorus') {
        const h = s % 16;
        if (t === 'clap' && (h === 4 || h === 12)) v = Math.max(v, 0.78);
        if (t === 'openhat' && s % 8 === 6) v = Math.max(v, 0.42);
        if (t === 'snare' && (h === 4 || h === 12)) v = Math.max(v, 0.88);
        if (t === 'kick' && h === 0) v = Math.max(v, 0.95);
      }
      if (part === 'bridge') {
        const h = s % 16;
        v = 0;
        if (t === 'kick' && (h === 0 || h === 10)) v = h === 0 ? 0.8 : 0.55;
        if (t === 'snare' && h === 12) v = 0.62;
        if (t === 'clap' && h === 12) v = 0.42;
        if (t === 'hat' && (h === 4 || h === 12)) v = 0.32;
        if (t === 'openhat' && h === 8) v = 0.36;
      }
      p.drums[t][s] = v > 0.05 ? Math.round(Math.min(1, v) * 100) / 100 : 0;
    }
  }
  if (part === 'prechorus') {
    for (let s = 0; s < steps; s++) {
      const isLastBar = Math.floor(s / barLen) >= numBars - 1;
      const h = s % barLen;
      if (isLastBar && h === 8) putDrum('snare', s, 0.45);
      if (isLastBar && h >= 12) putDrum('snare', s, 0.5 + (h - 12) * 0.12);
    }
  }
  if (part === 'chorus') {
    for (let s = 0; s < steps; s++) if (!p.drums.hat[s] && s % 2 === 1 && rnd() < 0.6) putDrum('hat', s, 0.34);
  }

  // Bass per section.
  const fifthStep = sLen === 5 ? 3 : 4;
  for (let bar = 0; bar < numBars; bar++) {
    const base = bar * barLen;
    const cd = chordAt(bar);
    const fifth = Math.min(9, cd + fifthStep);
    const oct = Math.min(9, cd + sLen);
    const put = (s: number, row: number) => { if (base + s < steps) p.bass[base + s] = bassRows[Math.max(0, Math.min(9, row))]; };
    if (part === 'verse') {
      switch (g.bassStyle) {
        case 'long': put(0, cd); if (rnd() < 0.65) put(8, bar % 2 ? fifth : cd); break;
        case 'trap808': put(0, cd); put([6, 10, 14][Math.floor(rnd() * 3)], rnd() < 0.5 ? fifth : cd); break;
        case 'offbeat': for (let s = 2; s < barLen; s += 4) put(s, cd); break;
        default: for (let s = 0; s < barLen; s += 2) put(s, s === 6 || s === 14 ? fifth : cd); break;
      }
    } else if (part === 'prechorus') {
      put(0, cd); put(4, cd); put(8, cd);
      if (bar >= numBars - 1) {
        for (let s = 10; s < 16; s += 2) put(s, s === 14 ? fifth : cd);
        put(12, oct);
      } else { put(12, cd); put(14, fifth); }
    } else if (part === 'chorus') {
      if (g.bassStyle === 'offbeat') { put(0, cd); for (let s = 2; s < barLen; s += 4) put(s, s === 14 && bar % 2 === 1 ? oct : cd); }
      else if (g.bassStyle === 'long') { put(0, cd); put(8, bar % 2 ? oct : cd); }
      else { for (let s = 0; s < barLen; s += 2) put(s, s === 6 ? fifth : s === 14 ? oct : cd); }
    } else {
      put(0, cd);
      if (bar % 2 === 1) put(8, fifth); else put(10, fifth);
    }
  }

  // Pads per section.
  for (let bar = 0; bar < numBars; bar++) {
    const base = bar * barLen;
    if (base >= steps) continue;
    const cd = chordAt(bar);
    if (part === 'chorus') { p.pad[base] = cd; if (base + 8 < steps) p.pad[base + 8] = cd; }
    else if (part === 'prechorus') { p.pad[base] = cd; if (bar >= numBars - 1 && base + 12 < steps) p.pad[base + 12] = cd; }
    else if (part === 'bridge') { p.pad[base] = cd; if (base + 8 < steps) p.pad[base + 8] = cd; }
    else if (rnd() < Math.min(1.15, g.pad * mood.pad)) { p.pad[base] = cd; if (base + 8 < steps && rnd() < 0.35) p.pad[base + 8] = cd; }
  }

  // Lead and topline melody per section.
  const putLead = (s: number, row: number) => { if (s >= 0 && s < steps) p.lead[s] = leadRows[clampRow(row, leadRows.length)]; };
  const moves = [-2, -1, -1, 0, 1, 1, 2];
  if (part === 'verse') {
    const density = Math.max(0.1, Math.min(0.8, g.leadDensity * mood.density * 0.85));
    const rhythm: number[] = [];
    for (let s = 0; s < barLen; s++) {
      const w = s % 4 === 0 ? 1.7 : s % 2 === 0 ? 1.1 : 0.5;
      if (rnd() < density * w) rhythm.push(s);
    }
    if (rhythm.length < 2) rhythm.push(0, 8);
    for (let bar = 0; bar < numBars; bar++) {
      let row = clampRow(chordAt(bar) + 1, leadRows.length);
      rhythm.forEach((s, i) => {
        if (i > 0) row = clampRow(row + moves[Math.floor(rnd() * moves.length)], leadRows.length);
        putLead(bar * barLen + s, row);
      });
    }
  } else if (part === 'prechorus') {
    const motif = [0, 2, 4, 6, 8, 10, 12, 14];
    for (let bar = 0; bar < numBars; bar++) {
      let row = chordAt(bar);
      motif.forEach((s, i) => {
        if (bar >= numBars - 1 && s >= 8) {
          putLead(bar * barLen + s, chordAt(bar) + ((i % 2) ? 2 : 0));
          return;
        }
        row = clampRow(row + (i === 0 ? 1 : rnd() < 0.72 ? 1 : -1), leadRows.length);
        putLead(bar * barLen + s, row);
      });
    }
  } else if (part === 'chorus') {
    const hooks: number[][] = [[0, 2, 4, 8, 10, 12], [0, 3, 6, 8, 11, 14], [0, 2, 6, 8, 12, 14], [0, 4, 6, 8, 12]];
    const hook = hooks[Math.floor(rnd() * hooks.length)];
    const lift = rnd() < 0.5 ? 2 : 3;
    const contour = [0, 1, 2, 1, 0, -1, 2, 1, 0, -1, 1, 2, 0, 1];
    for (let bar = 0; bar < numBars; bar++) {
      const cd = chordAt(bar) + lift;
      hook.forEach((s, i) => {
        const row = cd + contour[i % contour.length] + (bar % 2 === 1 && i === 0 ? 2 : 0);
        putLead(bar * barLen + s, row);
      });
    }
  } else {
    for (let bar = 0; bar < numBars; bar++) {
      const cd = chordAt(bar) + 1;
      const motif = bar % 2 === 0 ? [0, 6] : [2, 10];
      motif.forEach((s, i) => putLead(bar * barLen + s, cd + (i === 1 ? 3 : 0)));
    }
  }
  return p;
}

// ---------- Synthesis (shared by live playback and offline render) ----------

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function getNoise(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(ctx);
  if (b) return b;
  b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 1.5), ctx.sampleRate);
  const data = b.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noiseCache.set(ctx, b);
  return b;
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

function playKick(ctx: BaseAudioContext, out: AudioNode, t: number, vel: number) {
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(155, t);
  o.frequency.exponentialRampToValueAtTime(44, t + 0.12);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.95 * vel, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.38);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + 0.42);
}

function playNoiseHit(ctx: BaseAudioContext, out: AudioNode, t: number, vel: number, type: BiquadFilterType, freq: number, q: number, dur: number, peak: number, offset = 0) {
  const src = ctx.createBufferSource();
  src.buffer = getNoise(ctx);
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * vel), t + 0.003);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(f).connect(g).connect(out);
  src.start(t, offset % 0.9, dur + 0.05);
}

function playSnare(ctx: BaseAudioContext, out: AudioNode, t: number, vel: number) {
  playNoiseHit(ctx, out, t, vel, 'bandpass', 1900, 0.7, 0.19, 0.5, 0.11);
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'triangle';
  o.frequency.setValueAtTime(190, t);
  o.frequency.exponentialRampToValueAtTime(120, t + 0.09);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.32 * vel, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + 0.16);
}

function playClap(ctx: BaseAudioContext, out: AudioNode, t: number, vel: number) {
  const src = ctx.createBufferSource();
  src.buffer = getNoise(ctx);
  const f = ctx.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 1250;
  f.Q.value = 1.1;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  for (const offset of [0, 0.012, 0.024]) {
    g.gain.setValueAtTime(0.42 * vel, t + offset);
    g.gain.exponentialRampToValueAtTime(0.06 * vel, t + offset + 0.011);
  }
  g.gain.setValueAtTime(0.36 * vel, t + 0.036);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
  src.connect(f).connect(g).connect(out);
  src.start(t, 0.23, 0.24);
}

function playHat(ctx: BaseAudioContext, out: AudioNode, t: number, vel: number, open: boolean) {
  playNoiseHit(ctx, out, t, vel, 'highpass', 7600, 0.9, open ? 0.3 : 0.045, open ? 0.26 : 0.3, open ? 0.41 : 0.03);
}

function playBass(ctx: BaseAudioContext, out: AudioNode, t: number, midi: number, dur: number, vel: number) {
  const f = mtof(midi);
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.value = f;
  const sub = ctx.createOscillator();
  sub.type = 'triangle';
  sub.frequency.value = f;
  const subG = ctx.createGain();
  subG.gain.value = 0.55;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 3.2;
  lp.frequency.setValueAtTime(Math.min(2400, 240 + 1100 * vel + Math.min(600, f)), t);
  lp.frequency.exponentialRampToValueAtTime(180, t + Math.max(0.08, Math.min(0.35, dur * 0.8)));
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.42 * vel, t + 0.008);
  g.gain.setValueAtTime(0.42 * vel, t + Math.max(0.012, dur - 0.06));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
  o.connect(lp);
  sub.connect(subG).connect(lp);
  lp.connect(g).connect(out);
  o.start(t);
  sub.start(t);
  o.stop(t + dur + 0.12);
  sub.stop(t + dur + 0.12);
}

function playLead(ctx: BaseAudioContext, out: AudioNode, t: number, midi: number, dur: number, vel: number) {
  const f = mtof(midi);
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.Q.value = 1.2;
  lp.frequency.setValueAtTime(3200, t);
  lp.frequency.exponentialRampToValueAtTime(1200, t + Math.max(0.1, dur * 0.6));
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.16 * vel, t + 0.014);
  g.gain.linearRampToValueAtTime(0.11 * vel, t + Math.max(0.03, dur * 0.5));
  g.gain.setValueAtTime(0.107 * vel, t + Math.max(0.04, dur - 0.07));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.15);
  lp.connect(g).connect(out);
  const voices: [OscillatorType, number, number][] = [['sawtooth', -7, 0.5], ['sawtooth', 7, 0.5], ['square', 0, 0.22]];
  for (const [type, det, lvl] of voices) {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = det;
    const og = ctx.createGain();
    og.gain.value = lvl;
    o.connect(og).connect(lp);
    o.start(t);
    o.stop(t + dur + 0.2);
  }
}

function playPad(ctx: BaseAudioContext, out: AudioNode, t: number, notes: number[], dur: number, vel: number) {
  const g = ctx.createGain();
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(700, t);
  lp.frequency.linearRampToValueAtTime(1500, t + Math.min(1.2, dur * 0.5));
  lp.frequency.linearRampToValueAtTime(600, t + dur);
  const peak = 0.22 * vel;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + Math.min(0.5, Math.max(0.05, dur * 0.35)));
  g.gain.setValueAtTime(peak, t + Math.max(0.06, dur - 0.18));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.25);
  lp.connect(g).connect(out);
  notes.forEach((m, ni) => {
    for (const det of [-8, 8]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = mtof(m);
      o.detune.value = det + ni * 1.5;
      const og = ctx.createGain();
      og.gain.value = 0.33;
      o.connect(og).connect(lp);
      o.start(t);
      o.stop(t + dur + 0.3);
    }
  });
}

function playSample(ctx: BaseAudioContext, out: AudioNode, t: number, buffer: AudioBuffer, midi: number, vel: number) {
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const rate = Math.pow(2, (midi - 60) / 12);
  src.playbackRate.value = rate;
  const dur = Math.min(0.45, buffer.duration / rate);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.85 * vel, t);
  g.gain.setValueAtTime(0.85 * vel, t + Math.max(0.01, dur * 0.7));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.04);
  src.connect(g).connect(out);
  src.start(t, 0, dur + 0.05);
}

// Plays one slice of a kit sample with tune, gain, start offset and length limit.
// Used by live playback, offline render and the Beat Factory slot audition.
function playKitSample(ctx: BaseAudioContext, out: AudioNode, t: number, sample: KitSample, vel: number) {
  const buf = sample.buffer;
  if (!buf || buf.duration <= 0) return;
  const tune = Math.max(-24, Math.min(24, Number(sample.tune) || 0));
  const rate = Math.pow(2, tune / 12);
  const gain = Math.max(0, Math.min(2, sample.gain === undefined ? 1 : Number(sample.gain) || 0));
  const startPct = Math.max(0, Math.min(0.9, Number(sample.startPct) || 0));
  const start = Math.min(Math.max(0, buf.duration - 0.01), buf.duration * startPct);
  const avail = Math.max(0.01, buf.duration - start);
  const natural = avail / rate;
  const asked = sample.lengthSec && sample.lengthSec > 0 ? Number(sample.lengthSec) : natural;
  const dur = Math.max(0.02, Math.min(asked, natural));
  const v = Math.max(0.0002, Math.min(1.5, vel) * gain * 0.9);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  const g = ctx.createGain();
  // Short attack/release guards avoid clicks on one-shot slices.
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(v, t + Math.min(0.004, dur * 0.25));
  const fadeStart = t + Math.max(0.006, dur - Math.min(0.018, dur * 0.2));
  g.gain.setValueAtTime(v, fadeStart);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  src.connect(g).connect(out);
  const bufferDur = Math.min(avail, dur * rate + 0.005);
  src.start(t, start, bufferDur);
  src.stop(t + dur + 0.02);
}

/** Audition a drum slot once through a fresh AudioContext (kit sample or built-in voice). */
export async function previewDrumSlot(slot: SampleSlot, sample?: KitSample | null): Promise<void> {
  const Ctor: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext;
  if (!Ctor) throw new Error('This browser does not support Web Audio.');
  const ctx = new Ctor();
  await ctx.resume();
  const t = ctx.currentTime + 0.03;
  let seconds = 0.5;
  if (sample && sample.buffer) {
    const rate = Math.pow(2, Math.max(-24, Math.min(24, Number(sample.tune) || 0)) / 12);
    const startPct = Math.max(0, Math.min(0.9, Number(sample.startPct) || 0));
    const avail = Math.max(0.01, sample.buffer.duration * (1 - startPct));
    seconds = Math.min(sample.lengthSec && sample.lengthSec > 0 ? sample.lengthSec : avail / rate, avail / rate);
    playKitSample(ctx, ctx.destination, t, sample, 1);
  } else if (slot === 'kick') playKick(ctx, ctx.destination, t, 0.9);
  else if (slot === 'snare') playSnare(ctx, ctx.destination, t, 0.9);
  else if (slot === 'clap') playClap(ctx, ctx.destination, t, 0.9);
  else if (slot === 'hat') { playHat(ctx, ctx.destination, t, 0.8, false); seconds = 0.15; }
  else if (slot === 'openhat') { playHat(ctx, ctx.destination, t, 0.8, true); seconds = 0.55; }
  else throw new Error('Choose a pool sample for the Chop / Sampler slot first.');
  window.setTimeout(() => { ctx.close().catch(() => { /* closed */ }); }, Math.ceil((seconds + 0.4) * 1000));
}

export function swingOffset(step: number, swing: number, stepDur: number): number {
  return step % 2 === 1 ? Math.max(0, Math.min(MAX_SWING, swing)) * stepDur * 0.5 : 0;
}

// Deterministic timing humanize: same offset in live playback and offline render.
export function humanizeOffset(absStep: number, amount: number, stepDur: number): number {
  const amt = Math.max(0, Math.min(1, amount));
  if (amt <= 0) return 0;
  let h = Math.imul((absStep + 17) | 0, 2654435761) >>> 0;
  h ^= h >>> 15; h = Math.imul(h, 2246822519) >>> 0; h ^= h >>> 13;
  const r = (h >>> 0) / 4294967296;
  return (r * 2 - 1) * amt * stepDur * 0.28;
}

export type MixEngine = {
  ctx: BaseAudioContext;
  trackInputs: Record<TrackKey, AudioNode>;
  master: GainNode;
  update: (trackFx: Record<TrackKey, TrackFx>, masterFx: MasterFx, stepDur: number) => void;
  dispose: () => void;
};

function makeReverbImpulse(ctx: BaseAudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.max(1, Math.floor(sr * 1.9));
  const buf = ctx.createBuffer(2, len, sr);
  const rnd = mulberry32(90210);
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) {
      const env = Math.pow(1 - i / len, 2.8);
      const ramp = i < sr * 0.012 ? i / (sr * 0.012) : 1;
      data[i] = (rnd() * 2 - 1) * env * ramp;
    }
  }
  return buf;
}

// Shared mixer graph used by live playback and offline rendering.
// Each track: input -> filter -> pan -> master, with post-pan reverb and delay sends.
// Master: gain -> low shelf -> high shelf -> compressor -> limiter -> output.
export function createMixEngine(ctx: BaseAudioContext, o: { trackFx: Record<TrackKey, TrackFx>; masterFx: MasterFx; stepDur: number }): MixEngine {
  const masterIn = ctx.createGain();
  masterIn.gain.value = 1;
  const masterGain = ctx.createGain();
  const lowShelf = ctx.createBiquadFilter(); lowShelf.type = 'lowshelf'; lowShelf.frequency.value = 140;
  const highShelf = ctx.createBiquadFilter(); highShelf.type = 'highshelf'; highShelf.frequency.value = 5500;
  const comp = ctx.createDynamicsCompressor(); comp.knee.value = 10; comp.attack.value = 0.004; comp.release.value = 0.16;
  const limiter = ctx.createDynamicsCompressor(); limiter.threshold.value = -2;
  masterIn.connect(masterGain).connect(lowShelf).connect(highShelf).connect(comp).connect(limiter).connect(ctx.destination);

  const reverbIn = ctx.createGain(); reverbIn.gain.value = 1;
  const convolver = ctx.createConvolver(); convolver.buffer = makeReverbImpulse(ctx);
  const reverbReturn = ctx.createGain(); reverbReturn.gain.value = 0.6;
  reverbIn.connect(convolver).connect(reverbReturn).connect(masterIn);

  const delayIn = ctx.createGain(); delayIn.gain.value = 1;
  const delayNode = ctx.createDelay(2);
  const feedback = ctx.createGain(); feedback.gain.value = 0.3;
  const delayReturn = ctx.createGain(); delayReturn.gain.value = 0.5;
  delayIn.connect(delayNode); delayNode.connect(delayReturn).connect(masterIn); delayNode.connect(feedback).connect(delayNode);

  const trackInputs = {} as Record<TrackKey, AudioNode>;
  const buses = {} as Record<TrackKey, { filter: BiquadFilterNode; pan: StereoPannerNode | null; sendReverb: GainNode; sendDelay: GainNode }>;
  for (const k of TRACK_KEYS) {
    const input = ctx.createGain(); input.gain.value = 1;
    const filter = ctx.createBiquadFilter(); filter.Q.value = 0.7;
    const sendReverb = ctx.createGain(); sendReverb.gain.value = 0;
    const sendDelay = ctx.createGain(); sendDelay.gain.value = 0;
    const pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
    input.connect(filter);
    if (pan) { filter.connect(pan); pan.connect(masterIn); pan.connect(sendReverb).connect(reverbIn); pan.connect(sendDelay).connect(delayIn); }
    else { filter.connect(masterIn); filter.connect(sendReverb).connect(reverbIn); filter.connect(sendDelay).connect(delayIn); }
    trackInputs[k] = input;
    buses[k] = { filter, pan, sendReverb, sendDelay };
  }

  const apply = (trackFx: Record<TrackKey, TrackFx>, masterFx: MasterFx, stepDur: number) => {
    for (const k of TRACK_KEYS) {
      const fx = { ...DEFAULT_TRACK_FX[k], ...(trackFx[k] || {}) };
      const b = buses[k];
      b.filter.type = fx.filterMode === 'highpass' ? 'highpass' : 'lowpass';
      b.filter.frequency.value = fx.filterMode === 'off' ? 20000 : Math.max(20, Math.min(20000, fx.filter));
      if (b.pan) b.pan.pan.value = Math.max(-1, Math.min(1, fx.pan));
      b.sendReverb.gain.value = Math.max(0, Math.min(1, fx.reverb));
      b.sendDelay.gain.value = Math.max(0, Math.min(1, fx.delay));
    }
    masterGain.gain.value = Math.max(0, Math.min(1.5, masterFx.gain));
    lowShelf.gain.value = Math.max(-18, Math.min(18, masterFx.lowShelf));
    highShelf.gain.value = Math.max(-18, Math.min(18, masterFx.highShelf));
    comp.threshold.value = Math.max(-60, Math.min(0, masterFx.compThreshold));
    comp.ratio.value = Math.max(1, Math.min(20, masterFx.compRatio));
    limiter.ratio.value = masterFx.limiter ? 20 : 1;
    delayNode.delayTime.value = Math.max(0.05, Math.min(1.8, stepDur * 3));
  };
  apply(o.trackFx, o.masterFx, o.stepDur);
  return {
    ctx, trackInputs, master: masterIn, update: apply,
    dispose: () => {
      try { masterIn.disconnect(); } catch { /* disconnected */ }
      try { reverbIn.disconnect(); } catch { /* disconnected */ }
      try { delayIn.disconnect(); } catch { /* disconnected */ }
    },
  };
}

export type SampleSlot = DrumTrack;
/** One drum slot assigned to a decoded audio sample (Beat Factory sample kit). */
export type KitSample = {
  buffer: AudioBuffer;
  /** Pitch shift in semitones (-12..+12 typical). */
  tune?: number;
  /** Extra gain (0..1.5 typical). */
  gain?: number;
  /** Start offset into the sample, 0..0.9 (fraction of its duration). */
  startPct?: number;
  /** Maximum slice length in seconds (null/undefined = play the rest of the sample). */
  lengthSec?: number | null;
};
/** Optional per-slot sample kit. Slots without an entry keep the built-in synth voice. */
export type SampleKit = Partial<Record<SampleSlot, KitSample>>;

export type ScheduleOptions = {
  stepDur: number;
  levels: Record<TrackKey, number>;
  samplerBuffer?: AudioBuffer | null;
  sampleNote?: number | null;
  sampleKit?: SampleKit | null;
  padBaseMidi: number;
  scale: string;
  trackInputs?: Record<TrackKey, AudioNode>;
};

export function scheduleStep(ctx: BaseAudioContext, dest: AudioNode, p: MusicPattern, step: number, time: number, o: ScheduleOptions): void {
  const lv = o.levels;
  const t = Math.max(0, time);
  const out = (k: TrackKey): AudioNode => (o.trackInputs ? o.trackInputs[k] : dest);
  const kit = o.sampleKit;
  // A kit sample replaces the built-in drum voice for that slot when present.
  const kitSample = (slot: SampleSlot): KitSample | null => {
    const ks = kit?.[slot];
    return ks && ks.buffer ? ks : null;
  };
  if (lv.kick > 0 && p.drums.kick[step] > 0) {
    const vel = clamp01(p.drums.kick[step] * lv.kick);
    const ks = kitSample('kick');
    if (ks) playKitSample(ctx, out('kick'), t, ks, vel); else playKick(ctx, out('kick'), t, vel);
  }
  if (lv.snare > 0 && p.drums.snare[step] > 0) {
    const vel = clamp01(p.drums.snare[step] * lv.snare);
    const ks = kitSample('snare');
    if (ks) playKitSample(ctx, out('snare'), t, ks, vel); else playSnare(ctx, out('snare'), t, vel);
  }
  if (lv.clap > 0 && p.drums.clap[step] > 0) {
    const vel = clamp01(p.drums.clap[step] * lv.clap);
    const ks = kitSample('clap');
    if (ks) playKitSample(ctx, out('clap'), t, ks, vel); else playClap(ctx, out('clap'), t, vel);
  }
  if (lv.hat > 0 && p.drums.hat[step] > 0) {
    const vel = clamp01(p.drums.hat[step] * lv.hat);
    const ks = kitSample('hat');
    if (ks) playKitSample(ctx, out('hat'), t, ks, vel); else playHat(ctx, out('hat'), t, vel, false);
  }
  if (lv.openhat > 0 && p.drums.openhat[step] > 0) {
    const vel = clamp01(p.drums.openhat[step] * lv.openhat);
    const ks = kitSample('openhat');
    if (ks) playKitSample(ctx, out('openhat'), t, ks, vel); else playHat(ctx, out('openhat'), t, vel, true);
  }
  if (lv.sampler > 0 && p.drums.sampler[step] > 0) {
    const vel = clamp01(p.drums.sampler[step] * lv.sampler);
    const kitChop = kitSample('sampler');
    if (kitChop) playKitSample(ctx, out('sampler'), t, kitChop, vel);
    else if (o.samplerBuffer) playSample(ctx, out('sampler'), t, o.samplerBuffer, o.sampleNote ?? 60, vel);
  }
  const bm = p.bass[step];
  if (bm !== null && bm !== undefined && lv.bass > 0) {
    const hold = holdSteps(p.bass, step, 8);
    playBass(ctx, out('bass'), t, bm, hold * o.stepDur * 0.92, Math.min(1, lv.bass));
  }
  const lm = p.lead[step];
  if (lm !== null && lm !== undefined && lv.lead > 0) {
    const hold = holdSteps(p.lead, step, 6);
    playLead(ctx, out('lead'), t, lm, hold * o.stepDur * 0.9, Math.min(1, lv.lead));
  }
  const pd = p.pad[step];
  if (pd !== null && pd !== undefined && lv.pad > 0) {
    const notes = chordForDegree(o.padBaseMidi, o.scale, pd);
    playPad(ctx, out('pad'), t, notes, 4 * o.stepDur * 0.95, Math.min(1, lv.pad));
  }
}

// ---------- AudioBuffer loading + WAV encoding ----------

export async function decodeAudioFromUrl(url: string): Promise<AudioBuffer> {
  const res = await fetch(url, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`Could not load audio (${res.status}).`);
  const arr = await res.arrayBuffer();
  const OfflineCtor: typeof OfflineAudioContext = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  if (!OfflineCtor) throw new Error('This browser does not support Web Audio decoding.');
  const ctx = new OfflineCtor(1, 1, 44100);
  return await new Promise<AudioBuffer>((resolve, reject) => {
    ctx.decodeAudioData(arr).then(resolve, () => reject(new Error('Could not decode this audio file in the browser.')));
  });
}

export function encodeWav(channels: Float32Array[], sampleRate: number): Blob {
  const numCh = channels.length;
  const len = channels[0]?.length || 0;
  const dataSize = len * numCh * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeStr = (off: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numCh * 2, true);
  view.setUint16(32, numCh * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);
  let off = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < numCh; c++) {
      const s = Math.max(-1, Math.min(1, channels[c][i] || 0));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      off += 2;
    }
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export type RenderOptions = {
  patterns: PatternSet;
  arrangement: ArrangementInput;
  bpm: number;
  swing: number;
  humanize?: number;
  levels: Record<TrackKey, number>;
  trackFx?: Record<TrackKey, TrackFx>;
  masterFx?: MasterFx;
  samplerBuffer?: AudioBuffer | null;
  sampleNote?: number | null;
  sampleKit?: SampleKit | null;
  padBaseMidi: number;
  scale: string;
  sampleRate?: number;
  soloTrack?: TrackKey | null;
};

export type RenderResult = { blob: Blob; duration: number; bars: number };

export async function renderMixToWav(o: RenderOptions): Promise<RenderResult> {
  const arr: ArrangeSection[] = expandArrangement(o.arrangement);
  const bpm = Math.max(40, Math.min(220, Number(o.bpm) || 100));
  const stepDur = 60 / bpm / 4;
  const sampleRate = o.sampleRate || 44100;
  let totalSteps = 0;
  for (const sec of arr) totalSteps += (o.patterns[sec] || o.patterns.A).steps;
  const duration = totalSteps * stepDur + 1.8;
  const OfflineCtor: typeof OfflineAudioContext = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  if (!OfflineCtor) throw new Error('This browser does not support offline audio rendering.');
  const ctx = new OfflineCtor(2, Math.ceil(duration * sampleRate), sampleRate);
  const engine = createMixEngine(ctx, {
    trackFx: o.trackFx || defaultTrackFx(),
    masterFx: o.masterFx || DEFAULT_MASTER_FX,
    stepDur,
  });
  const levels: Record<TrackKey, number> = { ...o.levels };
  if (o.soloTrack) {
    for (const k of TRACK_KEYS) if (k !== o.soloTrack) levels[k] = 0;
  }
  let cursor = 0;
  let absStep = 0;
  for (const sec of arr) {
    const p = o.patterns[sec] || o.patterns.A;
    for (let s = 0; s < p.steps; s++) {
      const t = Math.max(0, cursor + s * stepDur + swingOffset(s, o.swing, stepDur) + humanizeOffset(absStep, o.humanize || 0, stepDur));
      scheduleStep(ctx, engine.master, p, s, t, {
        stepDur, levels, samplerBuffer: o.samplerBuffer || null, sampleNote: o.sampleNote, sampleKit: o.sampleKit || null,
        padBaseMidi: o.padBaseMidi, scale: o.scale, trackInputs: engine.trackInputs,
      });
      absStep++;
    }
    cursor += p.steps * stepDur;
  }
  const rendered = await ctx.startRendering();
  const L = rendered.getChannelData(0);
  const R = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : L;
  let peak = 0.0001;
  for (let i = 0; i < L.length; i++) {
    const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (a > peak) peak = a;
  }
  const norm = peak > 0.98 ? 0.98 / peak : 1;
  const outL = new Float32Array(L.length);
  const outR = new Float32Array(R.length);
  for (let i = 0; i < L.length; i++) {
    outL[i] = L[i] * norm;
    outR[i] = R[i] * norm;
  }
  return { blob: encodeWav([outL, outR], sampleRate), duration, bars: totalSteps / 16 };
}

// ---------- Standard MIDI File (type 1) ----------

type RawEvent = { tick: number; prio: number; data: number[] };

function vlq(value: number): number[] {
  let n = Math.max(0, Math.floor(value));
  const out: number[] = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
}

function asciiBytes(s: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i) & 0xff);
  return out;
}

function encodeMidiTrack(events: RawEvent[]): number[] {
  const sorted = [...events].sort((a, b) => a.tick - b.tick || a.prio - b.prio);
  const body: number[] = [];
  let last = 0;
  for (const e of sorted) {
    const tick = Math.max(0, Math.round(e.tick));
    body.push(...vlq(tick - last), ...e.data);
    last = tick;
  }
  body.push(...vlq(0), 0xff, 0x2f, 0x00);
  const len = body.length;
  return [...asciiBytes('MTrk'), (len >> 24) & 0xff, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff, ...body];
}

const clampMidi = (v: number) => Math.max(0, Math.min(127, Math.round(v)));

export type MidiOptions = {
  patterns: PatternSet;
  arrangement: ArrangementInput;
  bpm: number;
  padBaseMidi: number;
  scale: string;
  sampleNote?: number | null;
};

export function buildMidiFile(o: MidiOptions): Uint8Array {
  const ticksPerStep = 120; // 480 PPQ, 16th notes
  const arr: ArrangeSection[] = expandArrangement(o.arrangement);
  const usPerQuarter = Math.round(60000000 / Math.max(40, Math.min(220, Number(o.bpm) || 100)));
  const tempo: RawEvent[] = [
    { tick: 0, prio: 0, data: [0xff, 0x51, 0x03, (usPerQuarter >> 16) & 0xff, (usPerQuarter >> 8) & 0xff, usPerQuarter & 0xff] },
    { tick: 0, prio: 0, data: [0xff, 0x58, 0x04, 0x04, 0x02, 0x18, 0x08] },
  ];
  const drumsEv: RawEvent[] = [];
  const bassEv: RawEvent[] = [{ tick: 0, prio: 1, data: [0xc0, 38] }]; // synth bass
  const leadEv: RawEvent[] = [{ tick: 0, prio: 1, data: [0xc1, 81] }]; // saw lead
  const padEv: RawEvent[] = [{ tick: 0, prio: 1, data: [0xc2, 89] }]; // warm pad
  const drumMap: [DrumTrack, number][] = [['kick', 36], ['snare', 38], ['clap', 39], ['hat', 42], ['openhat', 46], ['sampler', o.sampleNote ?? 40]];

  let stepCursor = 0;
  for (const sec of arr) {
    const p = o.patterns[sec] || o.patterns.A;
    for (let s = 0; s < p.steps; s++) {
      const tick = (stepCursor + s) * ticksPerStep;
      for (const [id, note] of drumMap) {
        const v = p.drums[id][s];
        if (v > 0) {
          const vel = Math.max(1, Math.min(127, Math.round(v * 110 + 10)));
          drumsEv.push({ tick, prio: 2, data: [0x99, note, vel] }, { tick: tick + 60, prio: 0, data: [0x89, note, 0] });
        }
      }
      const bm = p.bass[s];
      if (bm !== null && bm !== undefined) {
        const hold = holdSteps(p.bass, s, 8);
        const end = tick + Math.max(30, Math.round(hold * ticksPerStep * 0.92));
        bassEv.push({ tick, prio: 2, data: [0x90, clampMidi(bm), 100] }, { tick: end, prio: 0, data: [0x80, clampMidi(bm), 0] });
      }
      const lm = p.lead[s];
      if (lm !== null && lm !== undefined) {
        const hold = holdSteps(p.lead, s, 6);
        const end = tick + Math.max(30, Math.round(hold * ticksPerStep * 0.9));
        leadEv.push({ tick, prio: 2, data: [0x91, clampMidi(lm), 96] }, { tick: end, prio: 0, data: [0x81, clampMidi(lm), 0] });
      }
      const pd = p.pad[s];
      if (pd !== null && pd !== undefined) {
        const end = tick + Math.round(4 * ticksPerStep * 0.95);
        for (const note of chordForDegree(o.padBaseMidi, o.scale, pd)) {
          padEv.push({ tick, prio: 2, data: [0x92, clampMidi(note), 78] }, { tick: end, prio: 0, data: [0x82, clampMidi(note), 0] });
        }
      }
    }
    stepCursor += p.steps;
  }

  const tracks = [encodeMidiTrack(tempo), encodeMidiTrack(drumsEv), encodeMidiTrack(bassEv), encodeMidiTrack(leadEv), encodeMidiTrack(padEv)];
  const flat: number[] = [];
  for (const t of tracks) flat.push(...t);
  const header = [0x4d, 0x54, 0x68, 0x64, 0, 0, 0, 6, 0, 1, 0, tracks.length, 0x01, 0xe0];
  const out = new Uint8Array(header.length + flat.length);
  out.set(header, 0);
  out.set(flat, header.length);
  return out;
}

export function blobFromBytes(bytes: Uint8Array, mime: string): Blob {
  const ab = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(ab).set(bytes);
  return new Blob([ab], { type: mime });
}

// ---------- Saved song files (JSON, version 1) ----------

export const SONG_FILE_VERSION = 1;

export type SavedSong = {
  version: number;
  name: string;
  savedAt: string;
  prompt?: string;
  lyrics?: string;
  genre: string;
  mood: string;
  rootNote: number;
  scaleId: string;
  steps: number;
  bpm: number;
  swing: number;
  humanize: number;
  seed: string;
  patterns: PatternSet;
  arrangement: ArrangeItem[];
  vols: Record<TrackKey, number>;
  mutes: Partial<Record<TrackKey, boolean>>;
  solos: Partial<Record<TrackKey, boolean>>;
  trackFx: Record<TrackKey, TrackFx>;
  masterFx: MasterFx;
  sampleNote: number;
};

export function normalizeSong(raw: any): SavedSong | null {
  if (!raw || typeof raw !== 'object' || !raw.patterns || !raw.patterns.A) return null;
  const rawSteps = Number(raw.patterns.A.steps ?? raw.steps);
  const steps = [16, 32, 64].includes(rawSteps) ? rawSteps : 16;
  const fixPattern = (p: any): MusicPattern => {
    const base = makeEmptyPattern(steps);
    if (!p || typeof p !== 'object') return base;
    const drums = {} as Record<DrumTrack, number[]>;
    for (const t of DRUM_TRACKS) {
      const src = Array.isArray(p.drums?.[t]) ? p.drums[t] : [];
      drums[t] = Array.from({ length: steps }, (_, i) => Math.max(0, Math.min(1, Number(src[i]) || 0)));
    }
    const midiLane = (src: any, max: number): (number | null)[] => {
      const arr = Array.isArray(src) ? src : [];
      return Array.from({ length: steps }, (_, i) => {
        const v = arr[i];
        if (v === null || v === undefined || !Number.isFinite(Number(v))) return null;
        return Math.max(0, Math.min(max, Math.round(Number(v))));
      });
    };
    return { steps, drums, bass: midiLane(p.bass, 127), lead: midiLane(p.lead, 127), pad: midiLane(p.pad, 6) };
  };
  const patterns: PatternSet = {
    A: fixPattern(raw.patterns.A),
    B: fixPattern(raw.patterns.B || raw.patterns.A),
    C: raw.patterns.C ? fixPattern(raw.patterns.C) : makeEmptyPattern(steps),
    D: raw.patterns.D ? fixPattern(raw.patterns.D) : makeEmptyPattern(steps),
  };
  const vols = { ...DEFAULT_LEVELS };
  for (const k of TRACK_KEYS) {
    const v = Number(raw.vols?.[k]);
    if (Number.isFinite(v)) vols[k] = Math.max(0, Math.min(1, v));
  }
  const flagMap = (src: any): Partial<Record<TrackKey, boolean>> => {
    const out: Partial<Record<TrackKey, boolean>> = {};
    for (const k of TRACK_KEYS) if (src?.[k]) out[k] = true;
    return out;
  };
  const rootNoteRaw = Number(raw.rootNote);
  const rootNote = Number.isFinite(rootNoteRaw) ? Math.max(0, Math.min(11, Math.round(rootNoteRaw))) : 0;
  const scaleId = SCALES[raw.scaleId] ? String(raw.scaleId) : 'minor';
  const genre = GENRES.some((g) => g.id === raw.genre) ? String(raw.genre) : 'dark-synth';
  const mood = MOODS.some((m) => m.id === raw.mood) ? String(raw.mood) : 'dark';
  const sampleNoteRaw = Number(raw.sampleNote);
  return {
    version: SONG_FILE_VERSION,
    name: String(raw.name || 'Untitled song').slice(0, 80),
    savedAt: raw.savedAt ? String(raw.savedAt) : new Date().toISOString(),
    prompt: typeof raw.prompt === 'string' ? raw.prompt.slice(0, 500) : undefined,
    lyrics: typeof raw.lyrics === 'string' ? raw.lyrics.slice(0, 12000) : undefined,
    genre, mood, rootNote, scaleId, steps,
    bpm: Math.max(40, Math.min(220, Math.round(Number(raw.bpm) || 100))),
    swing: Math.max(0, Math.min(MAX_SWING, Number(raw.swing) || 0)),
    humanize: Math.max(0, Math.min(1, Number(raw.humanize) || 0)),
    seed: String(raw.seed ?? '4207').slice(0, 40),
    patterns,
    arrangement: toArrangeItems(raw.arrangement),
    vols, mutes: flagMap(raw.mutes), solos: flagMap(raw.solos),
    trackFx: normalizeTrackFx(raw.trackFx),
    masterFx: normalizeMasterFx(raw.masterFx),
    sampleNote: Number.isFinite(sampleNoteRaw) ? Math.max(48, Math.min(72, Math.round(sampleNoteRaw))) : 60,
  };
}
