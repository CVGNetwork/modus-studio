// MODUS Music Studio — Song Maker (Suno-style local song builder).
// Everything in this file is pure, deterministic logic: it reads a prompt,
// writes original lyrics from templates, builds a complete section-based song
// with real chord progressions and loads the result into the existing DAW
// pattern/arrangement model. It is rule-based, not a neural music model.

import {
  MAX_SONG_BARS, GENRES, MOODS, NOTE_NAMES, SCALES, ROMAN,
  composeSectionPattern, songPartProgression, hashSeed, scaleLength,
  type ArrangeItem, type ArrangeSection, type PatternSet, type SongPart,
} from './music';

export type SongVocalMode = 'instrumental' | 'vocal';
export type SongSectionKind = 'intro' | 'verse' | 'prechorus' | 'chorus' | 'bridge' | 'outro';

export type SongSection = {
  index: number;
  kind: SongSectionKind;
  name: string;
  pattern: ArrangeSection;
  bars: number;
  startBar: number;
  endBar: number;
  startSec: number;
  endSec: number;
  chords: string[];
  lines: string[];
};

export type GeneratedSong = {
  title: string;
  prompt: string;
  seed: string;
  genre: string;
  mood: string;
  key: number;
  scale: string;
  bpm: number;
  lengthSec: number;
  actualSec: number;
  totalBars: number;
  vocalMode: SongVocalMode;
  sections: SongSection[];
  lyrics: string;
  patterns: PatternSet;
  arrangement: ArrangeItem[];
  summary: string;
};

export type GenerateSongOptions = {
  prompt: string;
  genre: string;
  mood: string;
  key: number;
  scale: string;
  bpm: number;
  lengthSec: number;
  vocalMode: SongVocalMode;
  seed: string | number;
  lyricsText?: string;
};

const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'but', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'from', 'by', 'about', 'into', 'over', 'under',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'am', 'as', 'it', 'its', 'this', 'that', 'these', 'those', 'i', 'me', 'my', 'we',
  'us', 'our', 'you', 'your', 'they', 'them', 'their', 'he', 'she', 'his', 'her', 'song', 'track', 'music', 'beat', 'tune', 'make',
  'create', 'write', 'generate', 'style', 'genre', 'mood', 'vibe', 'like', 'very', 'really', 'just', 'some', 'any', 'new', 'with',
  'sounds', 'sound', 'feeling', 'feel', 'full', 'minute', 'minutes', 'second', 'seconds', 'vocal', 'vocals', 'lyrics', 'about',
]);

const FALLBACK_KEYWORDS: Record<string, string[]> = {
  'dark-synth': ['neon', 'night', 'signal'],
  trap: ['smoke', 'city', 'pressure'],
  lofi: ['rain', 'window', 'coffee'],
  house: ['lights', 'floor', 'motion'],
  retrowave: ['chrome', 'highway', 'sunset'],
  cinematic: ['horizon', 'ashes', 'crown'],
  ambient: ['clouds', 'drift', 'silence'],
  rock: ['engine', 'thunder', 'road'],
  dnb: ['speed', 'pulse', 'underground'],
  phonk: ['shadow', 'engine', 'smoke'],
};

const DEFAULT_PROMPT = 'A song about neon rain and lost signals in the city at night';

const VERSE_POOL = [
  'The {a} is calling from the far side of midnight',
  'I trace the {b} through the static in my head',
  'Every shadow on the highway keeps a {a} that I left behind',
  'We were running through the {b} with our eyes on the wire',
  'Something in the {c} tells me not to look away',
  'I built a quiet kingdom out of {a} and dust',
  'The radio keeps whispering the {b} we used to know',
  'Footsteps in the {c}, and the city holds its breath',
  'You left a spark of {a} burning on the avenue',
  'I count the {b} like seconds till the morning breaks',
  'Another {c} morning, another chance to start again',
  'We wear the {a} like armor when the {b} comes down',
  'Chasing the {c} down a road that never ends',
  'The {a} on the dashboard flickers like a warning',
];

const PRECHORUS_POOL = [
  'Can you feel the {a} rising?',
  'Hold your breath, the {b} is getting louder',
  'One more step and we are over the edge',
  'Every heartbeat sounds like {c}',
  'Tell me we are not too far gone',
  'The {a} is pulling us in',
  'Count to three and let the {b} begin',
  'No way back once the {c} starts',
];

const CHORUS_HOOKS: string[][] = [
  ['{A} in the {b}, burning like a signal in the dark', 'We are running with the {c} till the morning lights the spark', 'Hold on, hold on, let the {a} carry us home', '{A} in the {b}, we are never dancing alone'],
  ['We are {A} and {b}, shining through the noise', 'Every {c} in the city is calling out our name', 'Hold on, hold on, do not let the moment go', 'We are {A} and {b}, and we are not afraid to glow'],
  ['Light the {a} up, let it burn through the {b}', 'We were made for the {c}, we were born to break the night', 'Hold on, hold on, the horizon is on fire', 'Light the {a} up, we are taking this one higher'],
  ['{A} on the {b}, we are wild and alive', 'Every beat of the {c} keeps our hearts in overdrive', 'Hold on, hold on, we are almost at the sun', '{A} on the {b}, and the night has just begun'],
];

const BRIDGE_POOL = [
  'Take it slow, let the {c} fade',
  'All the {a} we carried turns to gold',
  'If the {b} falls, I will still be here',
  'Quiet now, the {c} knows our name',
  'Strip it back to the sound of our breathing',
  'Let the {a} wash over everything',
];

const OUTRO_POOL = [
  'The {a} fades out slow',
  'Carry the {b} home',
  'We are the {c} still',
  'The {a} and the {b} fade into blue',
  'One last {c} before the silence',
];

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rnd: () => number, arr: T[]): T {
  return arr[Math.floor(rnd() * arr.length) % arr.length];
}

function shuffled<T>(rnd: () => number, arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function titleCase(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function keywordsFrom(text: string): string[] {
  const words = (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]+/g, ' ')
    .split(/\s+/)
    .map((w) => w.replace(/^['-]+|['-]+$/g, ''))
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
  const out: string[] = [];
  for (const w of words) if (!out.includes(w)) out.push(w);
  return out;
}

export function extractKeywords(prompt: string, genre = 'dark-synth'): string[] {
  const text = prompt || '';
  // Words after "about" describe the theme; prefer them over style words.
  const idx = text.toLowerCase().search(/\babout\b/);
  let out = idx >= 0 ? keywordsFrom(text.slice(idx + 5)) : [];
  if (out.length < 2) {
    const all = keywordsFrom(text);
    for (const w of all) if (!out.includes(w)) out.push(w);
  }
  if (out.length) return out.slice(0, 6);
  const fb = FALLBACK_KEYWORDS[genre] || FALLBACK_KEYWORDS['dark-synth'];
  return [...fb];
}

function fillLine(template: string, kws: string[]): string {
  const a = kws[0] || 'signal';
  const b = kws[1] || a;
  const c = kws[2] || b;
  return template
    .replace(/\{a\}/g, a)
    .replace(/\{b\}/g, b)
    .replace(/\{c\}/g, c)
    .replace(/\{A\}/g, titleCase(a));
}

export function songTitle(prompt: string, genre: string, seed: string | number): string {
  const kws = extractKeywords(prompt, genre);
  const rnd = mulberry32(hashSeed(`title-${seed}-${prompt}-${genre}`));
  const k0 = titleCase(kws[0] || 'Neon');
  const k1 = titleCase(kws[1] || pick(rnd, ['Night', 'Signal', 'Dream', 'Run', 'Echo', 'Sky']));
  return pick(rnd, [`${k0} ${k1}`, `${k0} of ${k1}`, `The ${k0} ${k1}`, `${k0} & ${k1}`]);
}

// ---------- Section planning ----------

type PlannedSection = { kind: SongSectionKind; name: string; pattern: ArrangeSection };

const SECTION_WEIGHT: Record<SongSectionKind, number> = { intro: 0.7, verse: 1.35, prechorus: 0.7, chorus: 1.4, bridge: 0.7, outro: 0.65 };

function sectionPlan(lengthSec: number): PlannedSection[] {
  const s = (kind: SongSectionKind, name: string, pattern: ArrangeSection): PlannedSection => ({ kind, name, pattern });
  if (lengthSec <= 35) {
    return [s('intro', 'Intro', 'D'), s('verse', 'Verse 1', 'A'), s('chorus', 'Chorus', 'C'), s('outro', 'Outro', 'D')];
  }
  if (lengthSec <= 75) {
    return [
      s('intro', 'Intro', 'D'), s('verse', 'Verse 1', 'A'), s('prechorus', 'Pre-Chorus', 'B'), s('chorus', 'Chorus', 'C'),
      s('verse', 'Verse 2', 'A'), s('chorus', 'Chorus', 'C'), s('outro', 'Outro', 'D'),
    ];
  }
  return [
    s('intro', 'Intro', 'D'), s('verse', 'Verse 1', 'A'), s('prechorus', 'Pre-Chorus', 'B'), s('chorus', 'Chorus', 'C'),
    s('verse', 'Verse 2', 'A'), s('chorus', 'Chorus', 'C'), s('bridge', 'Bridge', 'D'), s('chorus', 'Final Chorus', 'C'),
    s('outro', 'Outro', 'D'),
  ];
}

function partForKind(kind: SongSectionKind): SongPart {
  if (kind === 'verse') return 'verse';
  if (kind === 'prechorus') return 'prechorus';
  if (kind === 'chorus') return 'chorus';
  return 'bridge';
}

// Distributes total bars (multiple of 2, because every Song Maker pattern is
// 2 bars / 32 steps) across the planned sections.
function allocateBars(plan: PlannedSection[], lengthSec: number, bpm: number): number[] {
  const rawTotal = (lengthSec * bpm) / 240;
  let totalBars = Math.max(8, Math.round(rawTotal / 2) * 2);
  totalBars = Math.min(MAX_SONG_BARS, totalBars);
  const weights = plan.map((p) => SECTION_WEIGHT[p.kind]);
  const sumW = weights.reduce((a, b) => a + b, 0);
  const bars = plan.map((_, i) => Math.max(2, Math.round((weights[i] / sumW) * totalBars / 2) * 2));
  let diff = totalBars - bars.reduce((a, b) => a + b, 0);
  const priority = ['chorus', 'verse', 'prechorus', 'intro', 'bridge', 'outro'];
  let guard = 0;
  while (diff !== 0 && guard++ < 200) {
    let changed = false;
    for (const kind of priority) {
      if (diff === 0) break;
      for (let i = 0; i < plan.length && diff !== 0; i++) {
        if (plan[i].kind !== kind) continue;
        if (diff > 0) { bars[i] += 2; diff -= 2; changed = true; }
        else if (bars[i] > 2) { bars[i] -= 2; diff += 2; changed = true; }
      }
    }
    if (!changed) break;
  }
  // Last resort if rounding could not settle (very small targets): trim or grow the last section.
  if (diff > 0) bars[bars.length - 1] += diff;
  if (diff < 0) {
    let left = -diff;
    for (let i = bars.length - 1; i >= 0 && left > 0; i--) {
      const take = Math.min(bars[i] - 2, left);
      bars[i] -= take;
      left -= take;
    }
  }
  return bars;
}

// ---------- Lyrics ----------

function lyricsForStructure(
  plan: PlannedSection[],
  kws: string[],
  rnd: () => number,
): { bySection: string[][]; full: string } {
  const [k0, k1, k2] = [kws[0] || 'signal', kws[1] || kws[0] || 'night', kws[2] || kws[1] || 'echo'];
  const tags = [k0, k1, k2];
  const versePool = [...VERSE_POOL];
  const hook = pick(rnd, CHORUS_HOOKS).map((l) => fillLine(l, tags));
  const pre = shuffled(rnd, PRECHORUS_POOL).slice(0, 2).map((l) => fillLine(l, tags));
  const bridge = shuffled(rnd, BRIDGE_POOL).slice(0, 2).map((l) => fillLine(l, tags));
  const outro = shuffled(rnd, OUTRO_POOL).slice(0, 2).map((l) => fillLine(l, tags));

  const drawVerse = (used: Set<string>): string[] => {
    const lines: string[] = [];
    let guard = 0;
    while (lines.length < 4 && guard++ < 80) {
      const raw = pick(rnd, versePool);
      if (used.has(raw)) continue;
      used.add(raw);
      lines.push(fillLine(raw, tags));
    }
    if (lines.length < 4) lines.push(fillLine(versePool[0], tags));
    return lines;
  };
  const used1 = new Set<string>();
  const used2 = new Set<string>();
  const verse1 = drawVerse(used1);
  const verse2 = drawVerse(used2);

  const bySection: string[][] = [];
  const blocks: { name: string; lines: string[] }[] = [];
  let verseCount = 0;
  for (const sec of plan) {
    let lines: string[] = [];
    if (sec.kind === 'verse') { lines = verseCount === 0 ? verse1 : verse2; verseCount++; }
    else if (sec.kind === 'prechorus') { lines = pre; }
    else if (sec.kind === 'chorus') { lines = hook; }
    else if (sec.kind === 'bridge') { lines = bridge; }
    else if (sec.kind === 'outro') { lines = outro; }
    bySection.push(lines);
    if (lines.length) blocks.push({ name: sec.name, lines });
  }
  const full = blocks.map((b) => `[${b.name}]\n${b.lines.join('\n')}`).join('\n\n');
  return { bySection, full };
}

// Built-in offline lyric writer for the "Write lyrics" button. Works without any model.
export function writeLyricsFor(opts: { prompt: string; genre: string; mood: string; seed: string | number; lengthSec: number; vocalMode: SongVocalMode }): string {
  const plan = sectionPlan(opts.lengthSec);
  const kws = extractKeywords(opts.prompt, opts.genre);
  const rnd = mulberry32(hashSeed(`lyrics-${opts.seed}-${opts.prompt}-${opts.genre}-${opts.mood}-${opts.vocalMode}`));
  return lyricsForStructure(plan, kws, rnd).full;
}

function normalizeHeader(raw: string): SongSectionKind | null {
  const h = raw.toLowerCase();
  if (h.includes('intro')) return 'intro';
  if (h.includes('pre')) return 'prechorus';
  if (h.includes('chorus')) return 'chorus';
  if (h.includes('verse')) return 'verse';
  if (h.includes('bridge')) return 'bridge';
  if (h.includes('outro')) return 'outro';
  return null;
}

// Parses user-edited lyrics: sections with [Headers] are mapped by kind; plain
// text is split across the vocal sections in order.
function parseCustomLyrics(text: string, plan: PlannedSection[]): { bySection: string[][]; full: string } {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim());
  const hasHeaders = lines.some((l) => /^\[[^\]]+\]$/.test(l));
  const bySection: string[][] = plan.map(() => []);
  if (hasHeaders) {
    const blocks: { kind: SongSectionKind; lines: string[] }[] = [];
    let cur: { kind: SongSectionKind; lines: string[] } | null = null;
    for (const line of lines) {
      const m = line.match(/^\[([^\]]+)\]$/);
      if (m) {
        const kind = normalizeHeader(m[1]);
        cur = kind ? { kind, lines: [] } : null;
        if (cur) blocks.push(cur);
      } else if (line && cur) {
        cur.lines.push(line);
      }
    }
    const used = new Set<number>();
    plan.forEach((sec, i) => {
      let idx = blocks.findIndex((b, bi) => !used.has(bi) && b.kind === sec.kind);
      // Reuse the first block of a kind when the song repeats a section (for example one [Chorus] block).
      if (idx < 0) idx = blocks.findIndex((b) => b.kind === sec.kind);
      if (idx >= 0) { used.add(idx); bySection[i] = blocks[idx].lines.slice(0, 16); }
    });
  } else {
    const textLines = lines.filter((l) => l && !/^\[[^\]]+\]$/.test(l));
    let cursor = 0;
    const need: Record<SongSectionKind, number> = { intro: 0, verse: 4, prechorus: 2, chorus: 4, bridge: 2, outro: 2 };
    plan.forEach((sec, i) => {
      if (sec.kind === 'intro') return;
      const want = need[sec.kind] || 2;
      const take = textLines.slice(cursor, cursor + want);
      cursor += take.length;
      bySection[i] = take;
    });
    // Extra lines beyond the plan's capacity go to the last vocal section.
    if (cursor < textLines.length) {
      const last = [...plan].map((p, i) => ({ p, i })).reverse().find(({ p }) => p.kind !== 'intro');
      if (last) bySection[last.i] = [...bySection[last.i], ...textLines.slice(cursor)].slice(0, 24);
    }
  }
  const full = plan.map((sec, i) => (bySection[i].length ? `[${sec.name}]\n${bySection[i].join('\n')}` : '')).filter(Boolean).join('\n\n');
  return { bySection, full };
}

// ---------- Song generation ----------

export function generateSong(opts: GenerateSongOptions): GeneratedSong {
  const genre = GENRES.some((g) => g.id === opts.genre) ? opts.genre : 'dark-synth';
  const mood = MOODS.some((m) => m.id === opts.mood) ? opts.mood : 'dark';
  const bpm = Math.max(40, Math.min(220, Math.round(Number(opts.bpm) || 100)));
  const key = Math.max(0, Math.min(11, Math.round(Number(opts.key) || 0)));
  const scale = SCALES[opts.scale] ? opts.scale : 'minor';
  const lengthSec = Math.max(15, Math.min(360, Math.round(Number(opts.lengthSec) || 60)));
  const vocalMode: SongVocalMode = opts.vocalMode === 'instrumental' ? 'instrumental' : 'vocal';
  const promptText = (opts.prompt || '').trim() || DEFAULT_PROMPT;
  const seedStr = String(opts.seed ?? '4207').trim() || '4207';
  const kws = extractKeywords(promptText, genre);
  const rnd = mulberry32(hashSeed(`lyrics-${seedStr}-${promptText}-${genre}-${mood}-${vocalMode}`));

  const plan = sectionPlan(lengthSec);
  const barsAlloc = allocateBars(plan, lengthSec, bpm);
  const totalBars = barsAlloc.reduce((a, b) => a + b, 0);
  const barSec = 240 / bpm;
  const actualSec = totalBars * barSec;

  const common = { seed: seedStr, genre, mood, key, scale, steps: 32 };
  const patterns: PatternSet = {
    A: composeSectionPattern({ ...common, part: 'verse', variant: 0 }),
    B: composeSectionPattern({ ...common, part: 'prechorus', variant: 0 }),
    C: composeSectionPattern({ ...common, part: 'chorus', variant: 0 }),
    D: composeSectionPattern({ ...common, part: 'bridge', variant: 0 }),
  };

  let lyricsBySection: string[][];
  let lyricsFull: string;
  if (vocalMode === 'vocal') {
    const custom = (opts.lyricsText || '').trim();
    if (custom) {
      const parsed = parseCustomLyrics(custom, plan);
      lyricsBySection = parsed.bySection;
      lyricsFull = parsed.full || custom;
    } else {
      const filled = lyricsForStructure(plan, kws, rnd);
      lyricsBySection = filled.bySection;
      lyricsFull = filled.full;
    }
  } else {
    lyricsBySection = plan.map(() => []);
    lyricsFull = '';
  }

  const sections: SongSection[] = [];
  const arrangement: ArrangeItem[] = [];
  let cursorBar = 0;
  plan.forEach((p, i) => {
    const bars = barsAlloc[i];
    const part = partForKind(p.kind);
    const prog = songPartProgression(genre, part);
    const sLen = scaleLength(scale);
    const chords = Array.from({ length: bars }, (_, b) => ROMAN[prog[b % prog.length] % sLen] || 'I');
    sections.push({
      index: i,
      kind: p.kind,
      name: p.name,
      pattern: p.pattern,
      bars,
      startBar: cursorBar,
      endBar: cursorBar + bars,
      startSec: cursorBar * barSec,
      endSec: (cursorBar + bars) * barSec,
      chords,
      lines: lyricsBySection[i] || [],
    });
    arrangement.push({ pattern: p.pattern, repeat: Math.max(1, Math.round(bars / 2)) });
    cursorBar += bars;
  });

  const gLabel = GENRES.find((g) => g.id === genre)?.label || genre;
  const mLabel = MOODS.find((m) => m.id === mood)?.label || mood;
  const sLabel = SCALES[scale]?.label || scale;
  const summary = `${gLabel} · ${mLabel} · ${bpm} BPM · ${NOTE_NAMES[key]} ${sLabel} · ${sections.length} sections · ${totalBars} bars · ${actualSec.toFixed(1)} s (target ${lengthSec} s) · ${vocalMode === 'vocal' ? 'vocal melody + lyrics' : 'instrumental'} · seed ${seedStr}`;

  return {
    title: songTitle(promptText, genre, seedStr),
    prompt: promptText,
    seed: seedStr,
    genre, mood, key, scale, bpm,
    lengthSec,
    actualSec,
    totalBars,
    vocalMode,
    sections,
    lyrics: lyricsFull,
    patterns,
    arrangement,
    summary,
  };
}

export function songLengthOptions(): { value: number; label: string }[] {
  return [
    { value: 30, label: '30 s' },
    { value: 60, label: '1 min' },
    { value: 120, label: '2 min' },
    { value: 180, label: '3 min' },
  ];
}

export const SONG_VOCAL_LABEL: Record<SongVocalMode, string> = {
  instrumental: 'Instrumental',
  vocal: 'Vocal melody + lyrics',
};
