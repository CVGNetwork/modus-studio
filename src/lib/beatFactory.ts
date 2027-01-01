// Beat & Music Factory — deterministic beat generator for Music Studio.
// Writes real drum/bass/chord/melody patterns (16/32/64 step grids) into the
// existing DAW pattern format, so playback, sample kits, mixing, rendering and
// MIDI export all use the same engine. No audio model is involved.

import {
  type MusicPattern, type PatternSet, type ArrangeItem, type ArrangeSection, type DrumTrack,
  makeEmptyPattern, hashSeed, scaleRows, scaleLength,
} from './music';

export type BeatStyle = 'trap' | 'drill' | 'boombap' | 'house' | 'techno' | 'lofi' | 'dnb' | 'dubstep' | 'pop' | 'cinematic';
export type BeatComplexity = 'simple' | 'standard' | 'busy';
export type BeatBarCount = 1 | 2 | 4 | 8;

export const BEAT_STYLES: { id: BeatStyle; label: string; desc: string; bpm: number }[] = [
  { id: 'trap', label: 'Trap', desc: '808 kicks, rapid hats and snappy claps', bpm: 140 },
  { id: 'drill', label: 'Drill', desc: 'Sliding 808 bass, sparse snares and hat rolls', bpm: 142 },
  { id: 'boombap', label: 'Boom Bap', desc: 'Dusty swung drums and a sampled feel', bpm: 92 },
  { id: 'house', label: 'House', desc: 'Four-on-the-floor kick and offbeat open hats', bpm: 124 },
  { id: 'techno', label: 'Techno', desc: 'Driving four-on-the-floor with rolling hats', bpm: 132 },
  { id: 'lofi', label: 'Lo-Fi', desc: 'Soft swung drums and mellow chords', bpm: 82 },
  { id: 'dnb', label: 'Drum & Bass', desc: 'Fast breakbeat, snare ghosts and sub bass', bpm: 174 },
  { id: 'dubstep', label: 'Dubstep', desc: 'Half-time drums and heavy sustained bass', bpm: 140 },
  { id: 'pop', label: 'Pop', desc: 'Bright kick, claps and steady eight hats', bpm: 118 },
  { id: 'cinematic', label: 'Cinematic', desc: 'Big sparse hits and epic pads', bpm: 90 },
];

export const BEAT_COMPLEXITIES: { id: BeatComplexity; label: string; desc: string }[] = [
  { id: 'simple', label: 'Simple', desc: 'Main hits only' },
  { id: 'standard', label: 'Standard', desc: 'Balanced groove' },
  { id: 'busy', label: 'Busy', desc: 'Extra ghosts, rolls and fills' },
];

export const BEAT_BAR_OPTIONS: BeatBarCount[] = [1, 2, 4, 8];

export type BeatFactoryOptions = {
  seed: string | number;
  style: BeatStyle;
  bars: BeatBarCount;
  complexity: BeatComplexity;
  addBass: boolean;
  addChords: boolean;
  addMelody: boolean;
  addFills: boolean;
  key: number;
  scale: string;
  mood: string;
  steps?: 16 | 32 | 64;
};

export type BeatSection = { name: string; pattern: ArrangeSection; bars: number };

export type GeneratedBeat = {
  patterns: PatternSet;
  arrangement: ArrangeItem[];
  bars: number;
  bpm: number;
  style: BeatStyle;
  styleLabel: string;
  complexity: BeatComplexity;
  summary: string;
  sections: BeatSection[];
  seed: string;
};

type BassStyle = '808' | 'offbeat' | 'rolling' | 'long' | 'eighths' | 'reese' | 'wobble' | 'boombap';
type Recipe = {
  kick: number[]; snare: number[]; clap: number[]; hat: number[]; openhat: number[];
  bassStyle: BassStyle;
  prog: number[];
  leadDensity: number;
  padEvery8?: boolean;
};

const musicGenreByStyle: Record<BeatStyle, string> = {
  trap: 'trap', drill: 'trap', boombap: 'lofi', house: 'house', techno: 'dark-synth',
  lofi: 'lofi', dnb: 'dnb', dubstep: 'dark-synth', pop: 'retrowave', cinematic: 'cinematic',
};

/** The closest Music Studio genre id for a Beat Factory style (used for names and metadata). */
export function genreForBeatStyle(style: BeatStyle): string {
  return musicGenreByStyle[style] || 'dark-synth';
}

export function beatStyleMeta(style: BeatStyle): { id: BeatStyle; label: string; desc: string; bpm: number } {
  return BEAT_STYLES.find((s) => s.id === style) || BEAT_STYLES[0];
}

export function isBeatStyle(v: any): v is BeatStyle {
  return BEAT_STYLES.some((s) => s.id === v);
}

export function isBeatComplexity(v: any): v is BeatComplexity {
  return BEAT_COMPLEXITIES.some((c) => c.id === v);
}

function hits(spec: [number, number][]): number[] {
  const a = Array(16).fill(0);
  for (const [i, v] of spec) a[((i % 16) + 16) % 16] = v;
  return a;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r2 = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

const RECIPES: Record<BeatStyle, Recipe> = {
  trap: {
    kick: hits([[0, 1], [7, 0.9], [10, 0.85], [14, 0.65]]),
    snare: hits([[4, 0.9], [12, 0.95]]),
    clap: hits([[12, 0.75]]),
    hat: hits([[0, 0.55], [1, 0.34], [2, 0.45], [3, 0.34], [4, 0.55], [5, 0.34], [6, 0.45], [7, 0.36], [8, 0.55], [9, 0.34], [10, 0.45], [11, 0.34], [12, 0.55], [13, 0.38], [14, 0.48], [15, 0.38]]),
    openhat: hits([[8, 0.4]]),
    bassStyle: '808', prog: [0, 0, 5, 6], leadDensity: 0.22,
  },
  drill: {
    kick: hits([[0, 1], [3, 0.75], [8, 0.9], [11, 0.8], [14, 0.6]]),
    snare: hits([[8, 0.9], [15, 0.4]]),
    clap: hits([[8, 0.6]]),
    hat: hits([[0, 0.5], [1, 0.32], [2, 0.44], [3, 0.34], [4, 0.5], [5, 0.32], [6, 0.44], [7, 0.34], [8, 0.52], [9, 0.32], [10, 0.44], [11, 0.36], [12, 0.52], [13, 0.34], [14, 0.48], [15, 0.4]]),
    openhat: hits([[4, 0.4], [12, 0.4]]),
    bassStyle: 'wobble', prog: [0, 5, 3, 4], leadDensity: 0.2,
  },
  boombap: {
    kick: hits([[0, 1], [7, 0.8], [10, 0.75]]),
    snare: hits([[4, 0.9], [12, 0.95]]),
    clap: hits([[4, 0.3]]),
    hat: hits([[0, 0.5], [2, 0.4], [4, 0.5], [6, 0.42], [8, 0.5], [10, 0.42], [12, 0.5], [14, 0.45]]),
    openhat: hits([[14, 0.32]]),
    bassStyle: 'boombap', prog: [0, 3, 5, 4], leadDensity: 0.28,
  },
  house: {
    kick: hits([[0, 1], [4, 0.95], [8, 1], [12, 0.95]]),
    snare: hits([]),
    clap: hits([[4, 0.85], [12, 0.9]]),
    hat: hits([[0, 0.32], [2, 0.42], [4, 0.32], [6, 0.44], [8, 0.32], [10, 0.42], [12, 0.32], [14, 0.48]]),
    openhat: hits([[2, 0.6], [6, 0.65], [10, 0.6], [14, 0.65]]),
    bassStyle: 'offbeat', prog: [0, 5, 3, 4], leadDensity: 0.32, padEvery8: true,
  },
  techno: {
    kick: hits([[0, 1], [4, 0.95], [8, 1], [12, 0.95]]),
    snare: hits([]),
    clap: hits([[4, 0.6], [12, 0.78]]),
    hat: hits([[0, 0.42], [1, 0.28], [2, 0.4], [3, 0.28], [4, 0.42], [5, 0.28], [6, 0.4], [7, 0.28], [8, 0.42], [9, 0.28], [10, 0.4], [11, 0.28], [12, 0.42], [13, 0.3], [14, 0.44], [15, 0.3]]),
    openhat: hits([[2, 0.55], [6, 0.6], [10, 0.55], [14, 0.62]]),
    bassStyle: 'rolling', prog: [0, 0, 5, 3], leadDensity: 0.24,
  },
  lofi: {
    kick: hits([[0, 0.9], [6, 0.6], [10, 0.75]]),
    snare: hits([[4, 0.65], [12, 0.7]]),
    clap: hits([[12, 0.4]]),
    hat: hits([[0, 0.35], [2, 0.42], [4, 0.4], [6, 0.45], [8, 0.38], [10, 0.45], [12, 0.4], [14, 0.5]]),
    openhat: hits([[6, 0.28]]),
    bassStyle: 'long', prog: [0, 3, 5, 4], leadDensity: 0.26, padEvery8: true,
  },
  dnb: {
    kick: hits([[0, 1], [10, 0.85], [13, 0.65]]),
    snare: hits([[4, 0.95], [7, 0.5], [12, 1], [15, 0.45]]),
    clap: hits([[12, 0.4]]),
    hat: hits([[0, 0.42], [1, 0.28], [2, 0.44], [3, 0.3], [4, 0.46], [5, 0.3], [6, 0.5], [7, 0.34], [8, 0.42], [9, 0.28], [10, 0.48], [11, 0.3], [12, 0.46], [13, 0.3], [14, 0.52], [15, 0.4]]),
    openhat: hits([[2, 0.42], [10, 0.46]]),
    bassStyle: 'reese', prog: [0, 0, 5, 3], leadDensity: 0.3,
  },
  dubstep: {
    kick: hits([[0, 1], [10, 0.85]]),
    snare: hits([[8, 0.95]]),
    clap: hits([[8, 0.7]]),
    hat: hits([[0, 0.4], [2, 0.4], [4, 0.45], [6, 0.4], [8, 0.5], [10, 0.4], [12, 0.45], [14, 0.4]]),
    openhat: hits([[4, 0.45], [12, 0.4]]),
    bassStyle: 'wobble', prog: [0, 5, 3, 4], leadDensity: 0.22,
  },
  pop: {
    kick: hits([[0, 1], [8, 0.9], [10, 0.7]]),
    snare: hits([[4, 0.9], [12, 0.95]]),
    clap: hits([[4, 0.5], [12, 0.6]]),
    hat: hits([[0, 0.42], [2, 0.48], [4, 0.42], [6, 0.5], [8, 0.42], [10, 0.48], [12, 0.42], [14, 0.52]]),
    openhat: hits([[2, 0.45], [6, 0.45], [10, 0.45], [14, 0.5]]),
    bassStyle: 'eighths', prog: [0, 5, 3, 4], leadDensity: 0.34, padEvery8: true,
  },
  cinematic: {
    kick: hits([[0, 1], [3, 0.6], [8, 0.95], [11, 0.65], [14, 0.55]]),
    snare: hits([[4, 0.8], [12, 0.9]]),
    clap: hits([[4, 0.5], [12, 0.65]]),
    hat: hits([[0, 0.3], [4, 0.32], [8, 0.34], [12, 0.36]]),
    openhat: hits([[8, 0.35]]),
    bassStyle: 'long', prog: [0, 5, 3, 4], leadDensity: 0.22,
  },
};

function complexityBase(base: Recipe, complexity: BeatComplexity, rng: () => number): Record<DrumTrack, number[]> {
  const out = {
    kick: [...base.kick], snare: [...base.snare], clap: [...base.clap],
    hat: [...base.hat], openhat: [...base.openhat], sampler: Array(16).fill(0),
  };
  if (complexity === 'simple') {
    for (let s = 0; s < 16; s++) {
      if (out.hat[s] < 0.42) out.hat[s] = 0;
      if (out.openhat[s] < 0.4) out.openhat[s] = 0;
      if (out.snare[s] < 0.6) out.snare[s] = 0;
      if (out.clap[s] < 0.5) out.clap[s] = 0;
    }
  } else if (complexity === 'busy') {
    for (let s = 0; s < 16; s++) {
      if (s % 2 === 1 && out.hat[s] > 0 && rng() < 0.7) out.hat[s] = Math.max(out.hat[s], 0.3);
      if (s % 2 === 1 && out.hat[s] === 0 && rng() < 0.45) out.hat[s] = 0.28;
      if (out.snare[s] === 0 && (s === 7 || s === 15) && rng() < 0.55) out.snare[s] = 0.34;
      if (out.openhat[s] === 0 && (s === 14 || s === 6) && rng() < 0.4) out.openhat[s] = 0.34;
      if (out.kick[s] === 0 && (s === 11 || s === 3) && rng() < 0.3) out.kick[s] = 0.55;
    }
  }
  // Ensure the core kick/snare anchors are present at every complexity.
  out.kick[0] = Math.max(out.kick[0], 1);
  if (base.snare.some((v) => v > 0)) {
    for (let s = 0; s < 16; s++) if (base.snare[s] >= 0.8 && out.snare[s] === 0) out.snare[s] = base.snare[s] * 0.9;
  }
  return out;
}

function buildDrums(mode: ArrangeSection, base: Record<DrumTrack, number[]>, rng: () => number, style: BeatStyle, steps: number): MusicPattern {
  const p = makeEmptyPattern(steps);
  const barsPerPattern = Math.max(1, steps / 16);
  const fourFloor = style === 'house' || style === 'techno';
  for (let bar = 0; bar < barsPerPattern; bar++) {
    const off = bar * 16;
    for (let s = 0; s < 16; s++) {
      let k = base.kick[s], sn = base.snare[s], cl = base.clap[s], hh = base.hat[s], oh = base.openhat[s];
      if (mode === 'C') {
        k = s === 0 || s === 8 ? (base.kick[s] > 0 ? base.kick[s] : 0.85) : fourFloor ? base.kick[s] : 0;
        sn = s === 4 || s === 12 ? base.snare[s] * 0.75 : 0;
        cl = 0;
        hh = base.hat[s] > 0 && s % 2 === 0 ? base.hat[s] * 0.8 : 0;
        oh = 0;
      } else if (mode === 'D') {
        k = s === 0 ? base.kick[0] || 1 : 0;
        sn = s >= 13 ? 0.4 + (s - 13) * 0.18 : 0;
        cl = s === 0 ? 0.5 : 0;
        hh = s % 4 === 0 ? 0.34 : 0;
        oh = s === 0 ? 0.4 : 0;
      } else if (mode === 'B') {
        if (bar === barsPerPattern - 1 && s >= 12) {
          sn = Math.max(sn, s === 12 ? 0.8 : s === 13 ? 0.45 : s === 14 ? 0.65 : 0.9);
          hh = s >= 14 ? 0 : hh;
          if (s === 12) k = Math.max(k, 0.9);
        }
        if (s === 0) oh = Math.max(oh, 0.42);
        if (s === 14) k = Math.max(k, 0.6);
      }
      // Small seeded velocity humanization (rounding keeps render and live playback identical).
      const jit = () => 0.92 + rng() * 0.1;
      p.drums.kick[off + s] = r2(k * jit());
      p.drums.snare[off + s] = r2(sn * jit());
      p.drums.clap[off + s] = r2(cl * jit());
      p.drums.hat[off + s] = r2(hh * jit());
      p.drums.openhat[off + s] = r2(oh * jit());
    }
  }
  // Guarantee every generated pattern has at least one audible drum hit.
  const total = (['kick', 'snare', 'clap', 'hat', 'openhat'] as const).reduce((sum, t) => sum + p.drums[t].reduce((a, v) => a + v, 0), 0);
  if (total <= 0) p.drums.kick[0] = 0.9;
  return p;
}

function bassRow(rows: number[], deg: number, offset: number): number {
  return rows[clamp(deg + offset, 0, rows.length - 1)];
}

function addBass(p: MusicPattern, mode: ArrangeSection, recipe: Recipe, rows: number[], sLen: number, rng: () => number, complexity: BeatComplexity): void {
  const barsPerPattern = Math.max(1, p.steps / 16);
  const put = (s: number, v: number) => { if (s >= 0 && s < p.steps) p.bass[s] = v; };
  for (let bar = 0; bar < barsPerPattern; bar++) {
    const off = bar * 16;
    const deg = ((recipe.prog[bar % recipe.prog.length] % sLen) + sLen) % sLen;
    const root = bassRow(rows, deg, 0);
    const third = bassRow(rows, deg, 2);
    const fifth = bassRow(rows, deg, 4);
    const oct = bassRow(rows, deg, 7);
    if (mode === 'D') { put(off, root); continue; }
    if (mode === 'C') { put(off, root); if (!fourFloorRecipe(recipe)) put(off + 8, fifth); continue; }
    switch (recipe.bassStyle) {
      case '808': {
        const kicks: number[] = [];
        for (let s = 0; s < 16; s++) if (p.drums.kick[off + s] > 0) kicks.push(s);
        if (!kicks.length) kicks.push(0);
        kicks.forEach((s, i) => {
          const pick = i === 0 ? root : rng() < 0.45 ? root : rng() < 0.55 ? fifth : oct;
          put(off + s, pick);
        });
        if (mode === 'B') put(off + 14, oct);
        break;
      }
      case 'boombap': {
        put(off, root); put(off + 6, rng() < 0.5 ? third : fifth); put(off + 10, rng() < 0.55 ? fifth : root);
        if (mode === 'B') put(off + 14, oct);
        break;
      }
      case 'offbeat': {
        for (let s = 2; s < 16; s += 4) put(off + s, s === 14 && bar % 2 === 1 ? oct : fifth);
        break;
      }
      case 'rolling': {
        for (let s = 0; s < 16; s += 2) {
          if (complexity === 'simple' && s % 4 !== 0) continue;
          const r = rng();
          put(off + s, s === 0 ? root : r < 0.18 ? oct : r < 0.42 ? fifth : root);
        }
        break;
      }
      case 'eighths': {
        for (let s = 0; s < 16; s += 2) put(off + s, s === 0 ? root : s === 6 || s === 14 ? fifth : s === 10 ? oct : root);
        break;
      }
      case 'reese': {
        put(off, root); put(off + 10, bar % 2 === 0 ? root : fifth);
        if (mode === 'B') put(off + 14, oct);
        break;
      }
      case 'wobble': {
        put(off, root); put(off + 8, fifth); if (mode === 'B') put(off + 14, oct);
        break;
      }
      default: { // 'long'
        put(off, root);
        put(off + 8, bar === barsPerPattern - 1 ? fifth : root);
        if (mode === 'B') put(off + 12, oct);
      }
    }
  }
}

function fourFloorRecipe(recipe: Recipe): boolean {
  return recipe.bassStyle === 'offbeat' || recipe.bassStyle === 'rolling';
}

function addChords(p: MusicPattern, mode: ArrangeSection, recipe: Recipe, sLen: number): void {
  const barsPerPattern = Math.max(1, p.steps / 16);
  for (let bar = 0; bar < barsPerPattern; bar++) {
    const off = bar * 16;
    const deg = ((recipe.prog[bar % recipe.prog.length] % sLen) + sLen) % sLen;
    if (off < p.steps) p.pad[off] = deg;
    if (off + 8 < p.steps && (recipe.padEvery8 || mode === 'C' || mode === 'B')) p.pad[off + 8] = deg;
  }
}

function addMelody(p: MusicPattern, mode: ArrangeSection, recipe: Recipe, leadRows: number[], sLen: number, rng: () => number, complexity: BeatComplexity): void {
  const cFactor = complexity === 'simple' ? 0.65 : complexity === 'busy' ? 1.3 : 1;
  const mFactor = mode === 'A' ? 1 : mode === 'B' ? 1.1 : mode === 'C' ? 1.25 : 0.55;
  const density = clamp(recipe.leadDensity * cFactor * mFactor, 0.05, 0.85);
  const rhythm: number[] = [];
  for (let s = 0; s < 16; s++) {
    const weight = s % 4 === 0 ? 1.6 : s % 2 === 0 ? 1.05 : 0.45;
    if (rng() < density * weight) rhythm.push(s);
  }
  if (rhythm.length < 2) {
    rhythm.length = 0;
    rhythm.push(0, 8);
  }
  const barsPerPattern = Math.max(1, p.steps / 16);
  const put = (s: number, v: number) => { if (s >= 0 && s < p.steps) p.lead[s] = v; };
  const moves = [-2, -1, -1, 0, 1, 1, 2];
  for (let bar = 0; bar < barsPerPattern; bar++) {
    const off = bar * 16;
    const deg = ((recipe.prog[bar % recipe.prog.length] % sLen) + sLen) % sLen;
    let row = clamp(deg + (mode === 'C' ? 2 : 0) + (bar % 2 === 1 && mode === 'B' ? 1 : 0), 0, leadRows.length - 1);
    rhythm.forEach((s, i) => {
      if (i > 0) {
        row = clamp(row + moves[Math.floor(rng() * moves.length)], 0, leadRows.length - 1);
        if (rng() < 0.3) row = clamp(deg + (rng() < 0.5 ? 0 : 2), 0, leadRows.length - 1);
      }
      put(off + s, leadRows[row]);
    });
  }
}

/** Deterministic beat generator: same options and seed always write the same patterns. */
export function generateBeat(opts: BeatFactoryOptions): GeneratedBeat {
  const style: BeatStyle = isBeatStyle(opts.style) ? opts.style : 'trap';
  const styleMeta = beatStyleMeta(style);
  const complexity: BeatComplexity = isBeatComplexity(opts.complexity) ? opts.complexity : 'standard';
  const bars: BeatBarCount = BEAT_BAR_OPTIONS.includes(Number(opts.bars) as BeatBarCount) ? (Number(opts.bars) as BeatBarCount) : 4;
  const key = ((Math.round(Number(opts.key) || 0) % 12) + 12) % 12;
  const scale = opts.scale || 'minor';
  const recipe = RECIPES[style];
  const sLen = scaleLength(scale);
  const seedStr = String(opts.seed ?? '4207');

  // Pattern length: allow 16/32/64 steps when the requested bar count divides evenly.
  const requestedSteps = opts.steps === 32 || opts.steps === 64 ? opts.steps : 16;
  let steps: 16 | 32 | 64 = requestedSteps;
  if (bars < requestedSteps / 16 || bars % (requestedSteps / 16) !== 0) steps = 16;
  const unitBars = steps / 16;
  const totalPlays = Math.max(1, Math.round(bars / unitBars));

  const rng = mulberry32((hashSeed(seedStr) ^ hashSeed(`${style}:${complexity}:${bars}:${key}:${scale}`)) >>> 0);
  const base = complexityBase(recipe, complexity, rng);
  const patterns: PatternSet = {
    A: buildDrums('A', base, rng, style, steps),
    B: buildDrums('B', base, rng, style, steps),
    C: buildDrums('C', base, rng, style, steps),
    D: buildDrums('D', base, rng, style, steps),
  };

  const bassRows = scaleRows(36 + key, scale, 10);
  const leadRows = scaleRows(60 + key, scale, 12);
  for (const id of ['A', 'B', 'C', 'D'] as ArrangeSection[]) {
    const p = patterns[id];
    if (opts.addBass) addBass(p, id, recipe, bassRows, sLen, rng, complexity);
    if (opts.addChords) addChords(p, id, recipe, sLen);
    if (opts.addMelody) addMelody(p, id, recipe, leadRows, sLen, rng, complexity);
  }

  const plan: { name: string; pattern: ArrangeSection }[] = [];
  if (!opts.addFills) {
    plan.push({ name: 'Main groove', pattern: 'A' });
    for (let i = 1; i < totalPlays; i++) plan.push({ name: 'Groove', pattern: 'A' });
  } else if (totalPlays <= 1) {
    plan.push({ name: 'Main groove', pattern: 'A' });
  } else if (totalPlays === 2) {
    plan.push({ name: 'Main groove', pattern: 'A' }, { name: 'Variation + fill', pattern: 'B' });
  } else if (totalPlays === 4) {
    plan.push({ name: 'Main groove', pattern: 'A' }, { name: 'Groove', pattern: 'A' }, { name: 'Groove', pattern: 'A' }, { name: 'Fill', pattern: 'B' });
  } else if (totalPlays === 8) {
    plan.push(
      { name: 'Intro / pickup', pattern: 'D' },
      { name: 'Main groove', pattern: 'A' }, { name: 'Main groove', pattern: 'A' },
      { name: 'Fill', pattern: 'B' },
      { name: 'Main groove', pattern: 'A' }, { name: 'Main groove', pattern: 'A' },
      { name: 'Breakdown', pattern: 'C' },
      { name: 'Fill', pattern: 'B' },
    );
  } else {
    for (let i = 0; i < totalPlays; i++) {
      const isLast = i === totalPlays - 1;
      plan.push({ name: isLast ? 'Fill' : i === 0 ? 'Main groove' : 'Groove', pattern: isLast && opts.addFills ? 'B' : 'A' });
    }
  }

  const arrangement: ArrangeItem[] = [];
  for (const entry of plan) {
    const last = arrangement[arrangement.length - 1];
    if (last && last.pattern === entry.pattern) last.repeat += 1;
    else arrangement.push({ pattern: entry.pattern, repeat: 1 });
  }
  const sections: BeatSection[] = plan.map((entry) => ({ name: entry.name, pattern: entry.pattern, bars: unitBars }));

  const layers = ['drums'];
  if (opts.addBass) layers.push('bass');
  if (opts.addChords) layers.push('chords');
  if (opts.addMelody) layers.push('melody');
  if (opts.addFills) layers.push('fills');
  const cLabel = BEAT_COMPLEXITIES.find((c) => c.id === complexity)?.label || complexity;
  const summary = `${styleMeta.label} · ${bars} bar${bars === 1 ? '' : 's'} · ${styleMeta.bpm} BPM · ${cLabel} · ${layers.join(' + ')}`;

  return {
    patterns, arrangement, bars, bpm: styleMeta.bpm, style, styleLabel: styleMeta.label,
    complexity, summary, sections, seed: seedStr,
  };
}
