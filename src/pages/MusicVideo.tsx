import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Disc3, Music, Sparkles, Download, Film, ArrowRight, ArrowUp, ArrowDown, Copy, Trash2, Plus, X,
  Image as ImageIcon, RefreshCw, CheckCircle2, AlertTriangle, Info, Clock, FolderKanban, Layers, Wand2, Lock, LockOpen, Scissors,
} from 'lucide-react';
import {
  PageHeader, Badge, Segmented, RangeField, Toggle, Spinner, InfoNote, EmptyState, AssetPicker, AssetThumb, ProgressBar,
} from '../components/ui';
import { api, runJob, fmtTime, formatBytes, timeAgo } from '../lib/api';
import { useAuth, useWorkspace, useToast } from '../lib/store';
import type { Asset } from '../lib/types';
import '../styles/video.css';
import '../styles/pro-musicvideo.css';

type Mode = 'cinematic' | 'amv' | 'gmv' | 'horror' | 'lyric' | 'visualizer';
type Motion = 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right';
type Scene = {
  id: string;
  title: string;
  description: string;
  prompt: string;
  style: string;
  seed: string;
  duration: number;
  motion: Motion;
  assetId?: string | null;
  mood?: string;
  // Video scenes (AMV / GMV auto edits): a source clip segment, used once, hard-cut on its slot.
  kind?: 'still' | 'video';
  videoAssetId?: string | null;
  start?: number;
  score?: number;
  tags?: string[];
  // Locked scenes keep their content, position and timing during auto-edit, re-sync, split and sort.
  locked?: boolean;
};
type BeatRaw = { duration: number; waveform: number[]; energy: number[]; novelty: Float32Array; frameDur: number };
type Section = { name: string; start: number; end: number };
type BeatAnalysis = { duration: number; bpm: number; autoBpm: number; beats: number[]; waveform: number[]; energy: number[]; sections: Section[] };
type ClipScan = {
  assetId: string;
  name: string;
  duration: number;
  width?: number;
  height?: number;
  sceneTimes: number[];
  scorePerSec: number[];
  engine?: string;
  error?: string;
};
type ClipPlan = { scenes: Scene[]; covered: number; target: number; clipsUsed: number; segments: number; note: string };
const MAX_AUTO_CUTS = 80;
const MAX_SOURCE_CLIPS = 24;
const FPS_GRID = 30;

const uid = (p = '') => `${p}${Math.random().toString(36).slice(2, 10)}`;

const MODES: { value: Mode; label: string; hint: string }[] = [
  { value: 'cinematic', label: 'Cinematic', hint: 'Trailer-scale shots and film grade' },
  { value: 'amv', label: 'AMV', hint: 'Anime-style impact cuts' },
  { value: 'gmv', label: 'GMV', hint: 'Game-world epic montage' },
  { value: 'horror', label: 'Horror', hint: 'Dread, red light, darkness' },
  { value: 'lyric', label: 'Lyric Video', hint: 'Karaoke typography over visuals' },
  { value: 'visualizer', label: 'Visualizer', hint: 'Abstract looping neon motion' },
];
const STYLES = ['Cinematic', 'Wasteland', 'Neon Noir', 'Horror', 'Retro Synth', 'Cosmic'];
const STYLE_HINTS: Record<string, string> = {
  Cinematic: 'Cinematic teal and amber palette, volumetric haze, film grain.',
  Wasteland: 'Wasteland palette of amber, rust, toxic teal and deep charcoal, dust and embers.',
  'Neon Noir': 'Neon noir palette of emerald green, cyan and wet black, rain and reflections.',
  Horror: 'Horror palette of blood red, ash grey and pitch black, deep shadow and fog.',
  'Retro Synth': 'Retro synthwave palette of hot magenta, orange and midnight violet, eclipse sun and neon grid.',
  Cosmic: 'Cosmic palette of deep blue, cyan and nebula violet, star field and cold rim light.',
};
const MOTIONS: { value: Motion; label: string }[] = [
  { value: 'zoom-in', label: 'Push in' },
  { value: 'zoom-out', label: 'Pull out' },
  { value: 'pan-right', label: 'Pan right' },
  { value: 'pan-left', label: 'Pan left' },
];
const ASPECTS = [
  { value: '16:9', label: '16:9', w: 1280, h: 720 },
  { value: '9:16', label: '9:16', w: 720, h: 1280 },
  { value: '1:1', label: '1:1', w: 960, h: 960 },
];

const SCENE_TEMPLATES: Record<Mode, { title: string; desc: string; mood: string }[]> = {
  cinematic: [
    { title: 'Cold open', desc: 'Wide establishing shot at golden hour, lone silhouette against a huge amber sun, desolate horizon, drifting dust', mood: 'intro' },
    { title: 'Into the world', desc: 'Low tracking shot through a ruined neon city street, toxic teal haze, shafts of amber light, cinematic depth', mood: 'verse' },
    { title: 'The hero', desc: 'Heroic low-angle portrait of a hooded ranger with a glowing visor, embers crossing the frame, dramatic rim light', mood: 'verse' },
    { title: 'Quiet tension', desc: 'Abandoned control room, glowing teal monitors, dust in a single beam of light, slow push in, silence before the storm', mood: 'build' },
    { title: 'Full impact', desc: 'Massive emerald neon energy burst over the skyline, dynamic low angle, rain and sparks, maximum scale', mood: 'drop' },
    { title: 'Afterglow', desc: 'Small figure on a ridge facing a distant glowing horizon at dawn, footprints in ash, calm wide frame, negative space', mood: 'outro' },
  ],
  amv: [
    { title: 'Impact frame', desc: 'Anime-inspired dramatic sky with speed lines, lone warrior silhouette on a rooftop, saturated cyan and coral red, ink black shadows', mood: 'intro' },
    { title: 'Eyes of resolve', desc: 'Extreme close-up of a determined hero, glowing neon green eye, sharp highlights, manga ink texture, dark background', mood: 'verse' },
    { title: 'Blade draw', desc: 'Dynamic diagonal slash of light across a night city, energy trails and motion streaks, high-contrast anime action frame', mood: 'build' },
    { title: 'The drop hits', desc: 'Explosive neon shockwave over a cyberpunk skyline, shattered glass suspended mid-air, maximal contrast and speed lines', mood: 'drop' },
    { title: 'Falling quiet', desc: 'Lonely figure under a broken streetlight in rain, soft teal glow, distant emerald signs, quiet emotional beat', mood: 'breakdown' },
    { title: 'Final stand', desc: 'Monumental low-angle hero shot against an eclipse, swirling embers and wind, epic anime finale framing', mood: 'outro' },
  ],
  gmv: [
    { title: 'Spawn point', desc: 'Epic wide shot of a lone armored ranger on a ridge overlooking a ruined game world, amber sun and toxic teal fog, loot distant in the ruins', mood: 'intro' },
    { title: 'Into the zone', desc: 'First-person style push through an abandoned neon alley, rain on asphalt, danger glowing emerald in the dark, cinematic tension', mood: 'verse' },
    { title: 'Boss approach', desc: 'Towering dark monolith rising over a ruined city skyline, tiny hero in the foreground, lightning, ominous scale, endgame energy', mood: 'build' },
    { title: 'Clutch play', desc: 'Explosive last-second impact, neon green shockwave tearing across the skyline, sparks and debris, heroic low angle, victory frame', mood: 'drop' },
    { title: 'Game over?', desc: 'Silent horror corridor with a single red emergency light and thick floor fog, abandoned outpost, suspense before the final round', mood: 'breakdown' },
    { title: 'Victory screen', desc: 'Quiet dawn over the wasteland, lone figure walking toward a green horizon, footprints in ash, legendary run complete', mood: 'outro' },
  ],
  horror: [
    { title: 'Do not enter', desc: 'Abandoned hospital corridor at night, peeling walls, single flickering red emergency light, thick floor fog, deep empty shadows', mood: 'intro' },
    { title: 'Something moved', desc: 'Extreme wide shot of a pitch black doorway with a thin blade of blood red light, dust motes hanging still, dreadful negative space', mood: 'verse' },
    { title: 'The signal', desc: 'Old control room with cracked monitors glowing dead teal, red warning glow bleeding through fog, unsettling stillness', mood: 'build' },
    { title: 'Breakdown', desc: 'Long dark hallway stretched in perspective, walls closing in, red light pulsing, shadow figure barely visible at the far end', mood: 'drop' },
    { title: 'False calm', desc: 'Empty hospital bed under a dying fluorescent tube, blood red stain on concrete floor, cold fog, eerie quiet', mood: 'breakdown' },
    { title: 'No way out', desc: 'Ruined neon city swallowed by darkness, lone red beacon on a dead tower, ash falling, bleak cinematic end frame', mood: 'outro' },
  ],
  lyric: [
    { title: 'First line', desc: 'Moody wide wasteland horizon under amber sunset, huge negative space for typography, drifting dust, cinematic haze', mood: 'intro' },
    { title: 'Second line', desc: 'Rain-slick neon alley in emerald and cyan, soft bokeh, reflective asphalt, calm composition with open sky area', mood: 'verse' },
    { title: 'Pre-chorus', desc: 'Hooded ranger portrait with neon visor glow, embers floating slowly, dark backdrop with clean space for bold lyric text', mood: 'build' },
    { title: 'Karaoke drop', desc: 'Eclipse sun over a neon perspective grid, bold magenta and orange glow, wide open foreground for large kinetic lyrics', mood: 'drop' },
    { title: 'Bridge', desc: 'Quiet corridor with red emergency light and fog, moody shadows, strong leading lines toward the vanishing point', mood: 'breakdown' },
    { title: 'Last line', desc: 'Lone astronaut drifting before a ringed planet and green nebula, deep black space, calm iconic final frame with negative space', mood: 'outro' },
  ],
  visualizer: [
    { title: 'Pulse one', desc: 'Abstract neon fluid rings on a black field, emerald green and cyan gradients, soft glow, minimal centered composition', mood: 'intro' },
    { title: 'Pulse two', desc: 'Layered glowing arcs and orbital lines rotating around a bright amber core, deep charcoal background, hypnotic motion', mood: 'verse' },
    { title: 'Build three', desc: 'Tilted neon grid tunnel sweeping toward a distant eclipse, magenta and orange light streaks, energetic diagonal flow', mood: 'build' },
    { title: 'Drop four', desc: 'Explosive radial burst of neon green light shards, high contrast on pure black, festival visualizer energy', mood: 'drop' },
    { title: 'Break five', desc: 'Slow dark ocean of blue and violet nebula clouds, tiny bright stars, calm wide gradients, meditative depth', mood: 'breakdown' },
    { title: 'Loop six', desc: 'Minimal chrome horizon with a single neon line and floating geometric sun, clean loop-ready composition, deep negative space', mood: 'outro' },
  ],
};

// ---------- Audio analysis (pure local, Web Audio buffer) ----------

function buildRawFromBuffer(buf: AudioBuffer): BeatRaw {
  const sr = buf.sampleRate;
  const len = buf.length;
  const left = buf.getChannelData(0);
  const right = buf.numberOfChannels > 1 ? buf.getChannelData(1) : left;
  const hop = 512;
  const win = 1024;
  const frameCount = Math.max(1, Math.floor((len - win) / hop) + 1);
  const frameDur = hop / sr;
  const rms = new Float32Array(frameCount);
  const low = new Float32Array(frameCount);
  const alpha = 1 - Math.exp((-2 * Math.PI * 160) / sr);
  let lp = 0;
  for (let f = 0; f < frameCount; f++) {
    const start = f * hop;
    let sq = 0;
    let lsq = 0;
    for (let i = 0; i < win; i++) {
      const idx = start + i;
      const x = idx < len ? (left[idx] + right[idx]) * 0.5 : 0;
      lp += alpha * (x - lp);
      sq += x * x;
      lsq += lp * lp;
    }
    rms[f] = Math.sqrt(sq / win);
    low[f] = Math.sqrt(lsq / win);
  }
  // Onset novelty: emphasise low-frequency (kick/bass) attacks plus broadband transients.
  const nov = new Float32Array(frameCount);
  let maxNov = 0;
  for (let f = 1; f < frameCount; f++) {
    const v = Math.max(0, low[f] - low[f - 1]) + 0.4 * Math.max(0, rms[f] - rms[f - 1]);
    nov[f] = v;
    if (v > maxNov) maxNov = v;
  }
  if (maxNov > 0) for (let f = 0; f < frameCount; f++) nov[f] /= maxNov;

  const sorted = Array.from(rms).sort((a, b) => a - b);
  const p97 = sorted[Math.floor(sorted.length * 0.97)] || sorted[sorted.length - 1] || 1;
  const energy: number[] = [];
  for (let f = 0; f < frameCount; f++) energy.push(Math.max(0, Math.min(1, rms[f] / p97)));

  const buckets = 420;
  const waveform: number[] = [];
  for (let b = 0; b < buckets; b++) {
    const s0 = Math.floor((b * len) / buckets);
    const s1 = Math.max(s0 + 1, Math.floor(((b + 1) * len) / buckets));
    const step = Math.max(1, Math.floor((s1 - s0) / 64));
    let peak = 0;
    for (let i = s0; i < s1; i += step) {
      const v = Math.max(Math.abs(left[i] || 0), Math.abs(right[i] || 0));
      if (v > peak) peak = v;
    }
    waveform.push(peak);
  }
  const peakMax = Math.max(...waveform, 0.0001);
  for (let b = 0; b < buckets; b++) waveform[b] = Math.min(1, waveform[b] / peakMax);
  return { duration: buf.duration, waveform, energy, novelty: nov, frameDur };
}

function corrAt(nov: Float32Array, lag: number): number {
  const l = Math.round(lag);
  if (l < 1 || l >= nov.length - 2) return 0;
  let s = 0;
  let n = 0;
  for (let i = l; i < nov.length; i += 2) {
    s += nov[i] * nov[i - l];
    n++;
  }
  return n ? s / n : 0;
}

function estimateBpm(nov: Float32Array, frameDur: number): number {
  let best = 100;
  let bestScore = -1;
  for (let bpm = 70; bpm <= 160; bpm += 0.5) {
    const lag = 60 / bpm / frameDur;
    let score = 0;
    let weightSum = 0;
    for (const [mul, w] of [[1, 1], [2, 0.6], [3, 0.35], [4, 0.22]] as [number, number][]) {
      const l = lag * mul;
      if (l < nov.length - 2) {
        score += corrAt(nov, l) * w;
        weightSum += w;
      }
    }
    score = score / (weightSum || 1) + 0.02 * Math.exp(-Math.pow((bpm - 105) / 38, 2));
    if (score > bestScore) {
      bestScore = score;
      best = bpm;
    }
  }
  return Math.round(best);
}

function beatsForBpm(raw: BeatRaw, bpm: number): number[] {
  const periodFrames = 60 / bpm / raw.frameDur;
  const n = raw.novelty.length;
  const steps = Math.max(1, Math.round(periodFrames));
  let bestOffset = 0;
  let bestScore = -1;
  for (let off = 0; off < steps; off++) {
    let s = 0;
    for (let pos = off; pos < n; pos += periodFrames) {
      const i = Math.round(pos);
      if (i < n) s += raw.novelty[i];
    }
    if (s > bestScore) {
      bestScore = s;
      bestOffset = off;
    }
  }
  const startT = bestOffset * raw.frameDur;
  const period = 60 / bpm;
  const beats: number[] = [];
  for (let k = 0; k < 2000; k++) {
    const t = startT + k * period;
    if (t >= raw.duration - 0.04) break;
    beats.push(Number(t.toFixed(3)));
  }
  return beats;
}

function sectionsFromRaw(raw: BeatRaw): Section[] {
  const e = raw.energy;
  if (!e.length) return [];
  const chunkCount = raw.duration < 12 || e.length < 48 ? 4 : 8;
  const overall = e.reduce((a, b) => a + b, 0) / e.length || 0.001;
  const out: Section[] = [];
  let prevAvg = overall;
  for (let i = 0; i < chunkCount; i++) {
    const s0 = Math.floor((i * e.length) / chunkCount);
    const s1 = Math.max(s0 + 1, Math.floor(((i + 1) * e.length) / chunkCount));
    const slice = e.slice(s0, s1);
    const avg = slice.reduce((a, b) => a + b, 0) / (slice.length || 1);
    let name = 'Groove';
    if (i === 0) name = 'Intro';
    else if (i === chunkCount - 1) name = 'Outro';
    else if (avg < overall * 0.62) name = 'Breakdown';
    else if (avg > overall * 1.12) name = 'Drop';
    else if (avg > prevAvg * 1.1) name = 'Build';
    const start = Number(((i * raw.duration) / chunkCount).toFixed(2));
    const end = Number((((i + 1) * raw.duration) / chunkCount).toFixed(2));
    const last = out[out.length - 1];
    if (last && last.name === name) last.end = end;
    else out.push({ name, start, end });
    prevAvg = avg;
  }
  return out;
}

function buildAnalysisFromRaw(raw: BeatRaw, bpmOverride?: number): BeatAnalysis {
  const autoBpm = estimateBpm(raw.novelty, raw.frameDur);
  const bpm = Math.max(40, Math.min(220, Math.round((bpmOverride ?? autoBpm) * 10) / 10));
  return {
    duration: raw.duration, bpm, autoBpm,
    beats: beatsForBpm(raw, bpm),
    waveform: raw.waveform, energy: raw.energy,
    sections: sectionsFromRaw(raw),
  };
}

// Shift the whole beat grid by the pro offset control. Beats outside the song are dropped.
function shiftAnalysisBeats(a: BeatAnalysis, offsetSec: number): BeatAnalysis {
  if (!offsetSec) return a;
  const beats = a.beats.map((b) => Number((b + offsetSec).toFixed(3))).filter((b) => b >= 0 && b < a.duration - 0.04);
  return { ...a, beats };
}

// ---------- Beat-synced scene timing ----------
// Backend montage output length = sum(scene.duration) - transition * (scenes - 1).
// Scene 0..n-2 get (slot + transition); the last scene gets its slot. Then xfade offsets land exactly on the cuts and total output == song length.

function computeCutTimes(sceneCount: number, beats: number[], duration: number): number[] {
  if (sceneCount <= 1) return [0, Number(duration.toFixed(3))];
  const cuts = [0];
  let last = 0;
  const minGap = Math.max(0.25, Math.min(1.25, duration / (sceneCount * 3)));
  for (let k = 1; k < sceneCount; k++) {
    const target = (duration * k) / sceneCount;
    const remaining = sceneCount - k;
    const lo = last + minGap;
    const hi = duration - minGap * remaining;
    let chosen = target;
    if (beats.length > 1) {
      const candidates = beats.filter((b) => b >= lo && b <= hi);
      if (candidates.length) {
        chosen = candidates.reduce((best, b) => (Math.abs(b - target) < Math.abs(best - target) ? b : best), candidates[0]);
      } else {
        chosen = Math.max(lo, Math.min(hi, target));
      }
    } else {
      chosen = Math.max(lo, Math.min(hi, target));
    }
    if (lo <= hi) chosen = Math.max(lo, Math.min(hi, chosen));
    chosen = Number(chosen.toFixed(3));
    if (chosen <= last + 0.05) chosen = Number((last + 0.2).toFixed(3));
    cuts.push(chosen);
    last = chosen;
  }
  cuts.push(Number(duration.toFixed(3)));
  return cuts;
}

function durationsFromCuts(cuts: number[], transition: number, count: number): number[] {
  const t = Math.max(0.1, Math.min(1, transition));
  const durs: number[] = [];
  for (let i = 0; i < count; i++) {
    const slot = Math.max(0.1, cuts[i + 1] - cuts[i]);
    durs.push(Number((i < count - 1 ? slot + t : slot).toFixed(3)));
  }
  return durs;
}

function cutPointsFromDurations(scenes: Scene[], transition: number): number[] {
  if (!scenes.length) return [];
  const t = Math.max(0.1, Math.min(1, transition));
  const cuts: number[] = [0];
  for (let i = 1; i < scenes.length; i++) {
    const prevStart = cuts[i - 1];
    const start = prevStart + scenes[i - 1].duration - t;
    cuts.push(Number(Math.max(0, start).toFixed(3)));
  }
  const lastStart = cuts[cuts.length - 1];
  cuts.push(Number((lastStart + scenes[scenes.length - 1].duration).toFixed(3)));
  return cuts;
}

function parseLyricsText(text: string, duration: number): { start: number; end: number; text: string }[] {
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return [];
  const total = Math.max(2, duration || lines.length * 3);
  const usableStart = 0.4;
  const usableEnd = Math.max(usableStart + 1, total - 0.7);
  const gap = Math.min(0.15, ((usableEnd - usableStart) * 0.03) / Math.max(1, lines.length));
  const weights = lines.map((l) => Math.max(4, l.length));
  const weightSum = weights.reduce((a, b) => a + b, 0);
  const spanTotal = Math.max(0.5, usableEnd - usableStart - gap * (lines.length - 1));
  const cues: { start: number; end: number; text: string }[] = [];
  let t = usableStart;
  lines.forEach((line, i) => {
    const span = (spanTotal * weights[i]) / weightSum;
    const start = t;
    const end = Math.min(usableEnd, t + span);
    cues.push({ start: Number(start.toFixed(2)), end: Number(Math.max(start + 0.25, end).toFixed(2)), text: line });
    t = end + gap;
  });
  return cues;
}

// ---------- AMV / GMV auto edit planner ----------
// Builds an edit from scanned source clips: picks the strongest distinct moment for each beat-aligned
// slot, pairs the highest-action segments with the loudest song sections, and never repeats a source
// range. Clip scores come from the local FFmpeg signal scan (loudness, jumps, speech, scene cuts).

function evenCuts(count: number, duration: number): number[] {
  const n = Math.max(1, count);
  const cuts = [0];
  for (let i = 1; i < n; i++) cuts.push(Number(((duration * i) / n).toFixed(3)));
  cuts.push(Number(duration.toFixed(3)));
  return cuts;
}

function slotEnergyAt(a: BeatAnalysis | null, start: number, end: number): number {
  if (!a || !a.energy?.length || !(a.duration > 0)) return 0.5;
  const n = a.energy.length;
  const i0 = Math.max(0, Math.min(n - 1, Math.floor((start / a.duration) * n)));
  const i1 = Math.max(i0 + 1, Math.min(n, Math.ceil((end / a.duration) * n)));
  let s = 0;
  for (let i = i0; i < i1; i++) s += a.energy[i] || 0;
  return s / (i1 - i0);
}

function sectionMoodAt(a: BeatAnalysis | null, t: number): string {
  const sec = a?.sections?.find((s) => t >= s.start && t < s.end);
  return (sec?.name || 'groove').toLowerCase();
}

function planClipEdit(scans: ClipScan[], opts: { analysis: BeatAnalysis | null; target: number; beatSync: boolean; mode: Mode }): ClipPlan | { error: string } {
  const usable = scans.filter((c) => !c.error && c.duration > 0.6 && c.scorePerSec.length > 0);
  if (!usable.length) return { error: 'None of the selected clips has usable video.' };
  const target = Math.max(0, Number(opts.target) || 0);
  if (target < 1) return { error: 'Choose a song first so MODUS knows the song length.' };
  const song = opts.analysis;
  const beats = opts.beatSync && song && song.beats.length > 1 ? song.beats : [];
  const totalFootage = usable.reduce((a, c) => a + Math.max(0, c.duration - 0.06), 0);
  if (totalFootage < 0.8) return { error: 'The selected clips are too short for an edit.' };
  const maxClipDur = Math.max(...usable.map((c) => c.duration));

  const prefix = new Map<string, number[]>();
  for (const c of usable) {
    const p = [0];
    for (let i = 0; i < c.scorePerSec.length; i++) p.push(p[i] + (c.scorePerSec[i] || 0));
    prefix.set(c.assetId, p);
  }
  const avgScore = (clip: ClipScan, s: number, e: number): number => {
    const p = prefix.get(clip.assetId)!;
    const n = clip.scorePerSec.length;
    const i0 = Math.max(0, Math.min(n - 1, Math.floor(s)));
    const i1 = Math.max(i0 + 1, Math.min(n, Math.ceil(e)));
    return (p[i1] - p[i0]) / (i1 - i0);
  };
  const cutBonus = (clip: ClipScan, s: number): number => {
    let best = 0;
    for (const t of clip.sceneTimes) {
      const d = Math.abs(t - s);
      if (d <= 0.6) best = Math.max(best, 0.09 * (1 - d / 0.6));
    }
    return best;
  };

  let coveredTarget = Math.min(target, Number(totalFootage.toFixed(2)));
  let k = Math.max(1, Math.min(MAX_AUTO_CUTS, Math.round(coveredTarget / 2.4) || 1));
  for (let attempt = 0; attempt < 8; attempt++) {
    const cuts = beats.length > 1 ? computeCutTimes(k, beats, coveredTarget) : evenCuts(k, coveredTarget);
    const slots = cuts.slice(1).map((c, i) => ({ index: i, slotStart: cuts[i], slotEnd: c, dur: Number((c - cuts[i]).toFixed(3)), energy: slotEnergyAt(song, cuts[i], c) }));
    const order = [...slots].sort((x, y) => y.energy - x.energy || x.index - y.index);
    const used: Record<string, { s: number; e: number }[]> = {};
    const uses: Record<string, number> = {};
    const picked = new Map<number, { clip: ClipScan; start: number; score: number }>();
    let failed = 0;
    let achieved = 0;
    for (const slot of order) {
      const D = slot.dur;
      let best: { clip: ClipScan; start: number; val: number } | null = null;
      for (const clip of usable) {
        if (clip.duration < D + 0.06) continue;
        const ranges = used[clip.assetId] || [];
        const maxStart = clip.duration - D - 0.03;
        if (maxStart < 0) continue;
        const starts = new Set<number>();
        for (let t = 0; t <= maxStart; t += 0.5) starts.add(Number(t.toFixed(2)));
        for (const st of clip.sceneTimes) if (st >= 0 && st <= maxStart) starts.add(Number(st.toFixed(2)));
        starts.add(Number(maxStart.toFixed(2)));
        const pen = 0.26 * (uses[clip.assetId] || 0);
        for (const st of starts) {
          if (st < 0 || st > maxStart + 0.001) continue;
          const en = st + D;
          if (ranges.some((r) => !(en <= r.s - 0.1 || st >= r.e + 0.1))) continue;
          const val = avgScore(clip, st, en) + cutBonus(clip, st) - pen;
          if (!best || val > best.val) best = { clip, start: st, val };
        }
      }
      if (!best) { failed++; continue; }
      picked.set(slot.index, { clip: best.clip, start: best.start, score: Math.max(0, best.val + 0.26 * (uses[best.clip.assetId] || 0)) });
      const ranges = used[best.clip.assetId] || (used[best.clip.assetId] = []);
      ranges.push({ s: best.start, e: best.start + D });
      uses[best.clip.assetId] = (uses[best.clip.assetId] || 0) + 1;
      achieved += D;
    }
    if (failed > 0) {
      // Not enough distinct footage (or clips are too short) for this length: shrink the plan to what fit.
      let next = Math.max(0.8, Number(Math.max(achieved, coveredTarget * 0.82).toFixed(2)));
      if (achieved === 0) next = Math.min(coveredTarget - 0.3, maxClipDur);
      if (next >= coveredTarget - 0.15) next = Number((coveredTarget - 0.5).toFixed(2));
      if (next < 0.8) break;
      coveredTarget = next;
      k = Math.max(1, Math.min(MAX_AUTO_CUTS, Math.round(coveredTarget / 2.4) || 1));
      continue;
    }
    const scenes: Scene[] = [];
    let sumDur = 0;
    for (const slot of slots) {
      const pick = picked.get(slot.index)!;
      const frames = Math.max(2, Math.round(slot.dur * FPS_GRID));
      const dur = Number((frames / FPS_GRID).toFixed(3));
      const start = Number(Math.max(0, Math.min(pick.clip.duration - dur - 0.01, pick.start)).toFixed(2));
      const safeDur = Number(Math.max(0.15, Math.min(dur, pick.clip.duration - start)).toFixed(3));
      const baseTitle = pick.clip.name.replace(/\.[^.]+$/, '').replace(/\s+[—–-]\s+.*$/, '').trim() || 'Clip';
      const q = avgScore(pick.clip, start, start + safeDur) + cutBonus(pick.clip, start);
      scenes.push({
        id: uid('sc_'), kind: 'video', videoAssetId: pick.clip.assetId, start,
        title: `${baseTitle.slice(0, 34)} · ${fmtTime(start)}`,
        description: '', prompt: '', style: opts.mode === 'gmv' ? 'Wasteland' : 'Cinematic',
        seed: `clip-${slot.index}`, duration: safeDur, motion: MOTIONS[slot.index % MOTIONS.length].value,
        assetId: null, mood: sectionMoodAt(song, slot.slotStart),
        score: Number(Math.max(0, Math.min(100, Math.round(q * 100)))), tags: [],
      });
      sumDur += safeDur;
    }
    const clipsUsed = new Set(scenes.map((s) => s.videoAssetId)).size;
    const covered = Number(sumDur.toFixed(2));
    const shortBy = target - covered;
    const note = shortBy > 0.6
      ? `Auto edit: ${scenes.length} cuts from ${clipsUsed} clip${clipsUsed === 1 ? '' : 's'} across ${fmtTime(covered)} (song ${fmtTime(target)}). The selected clips have only ${fmtTime(covered)} of usable footage; every segment is used once, with no reuse. Add more or longer clips for the full length.`
      : `Auto edit: ${scenes.length} cuts from ${clipsUsed} clip${clipsUsed === 1 ? '' : 's'} over ${fmtTime(covered)}${beats.length > 1 ? ` on the ${song?.bpm || ''} BPM beat grid` : ' with even cuts (beat sync off)'}. Strongest moments land on the loudest song sections; every segment is used once, with no reuse.`;
    return { scenes, covered, target, clipsUsed, segments: scenes.length, note };
  }
  return { error: 'Could not fit the clips to the song length. Add more or longer clips, or pick a shorter length.' };
}

export default function MusicVideo() {
  const { canWrite } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { activeProjectId, refreshProjects, setActiveProjectId } = useWorkspace();
  const initialProjectRef = useRef(searchParams.get('project') || '');

  // Core state
  const [loading, setLoading] = useState(true);
  const [assetsList, setAssetsList] = useState<Asset[]>([]);
  const [projectId, setProjectId] = useState<string | null>(initialProjectRef.current || null);
  const [projectName, setProjectName] = useState('');
  const projectMetaRef = useRef<any>({});
  const hydratedRef = useRef(false);
  const skipSaveRef = useRef(false);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [lastSavedAt, setLastSavedAt] = useState('');

  // Setup
  const [title, setTitle] = useState('');
  const [mode, setMode] = useState<Mode>('cinematic');
  const [style, setStyle] = useState('Wasteland');
  const [aspect, setAspect] = useState('16:9');
  const [sceneCount, setSceneCount] = useState(6);
  const [idea, setIdea] = useState('');
  const [refIds, setRefIds] = useState<string[]>([]);
  const [refPickerOpen, setRefPickerOpen] = useState(false);
  const [transition, setTransitionState] = useState(0.4);
  const transitionRef = useRef(0.4);
  const [beatSync, setBeatSyncState] = useState(true);
  const beatSyncRef = useRef(true);
  const [lengthMode, setLengthModeState] = useState<'full' | 'limit'>('full');
  const lengthModeRef = useRef<'full' | 'limit'>('full');
  const [targetLen, setTargetLenState] = useState(360);
  const targetLenRef = useRef(360);
  // Source video clips for AMV / GMV auto edits (optional).
  const [clipIds, setClipIds] = useState<string[]>([]);
  const [clipPickerOpen, setClipPickerOpen] = useState(false);
  const [clipScanning, setClipScanning] = useState(false);
  const [autoEditNote, setAutoEditNote] = useState('');

  // Storyboard + song
  const [scenes, setScenesState] = useState<Scene[]>([]);
  const scenesRef = useRef<Scene[]>([]);
  const [audioAsset, setAudioAssetState] = useState<Asset | null>(null);
  const audioRef = useRef<Asset | null>(null);
  const [audioPickerOpen, setAudioPickerOpen] = useState(false);
  const [stillBusy, setStillBusy] = useState<Record<string, boolean>>({});
  const [scenePickerId, setScenePickerId] = useState<string | null>(null);

  // Beat analysis
  const [analysis, setAnalysisState] = useState<BeatAnalysis | null>(null);
  const analysisRef = useRef<BeatAnalysis | null>(null);
  const rawRef = useRef<BeatRaw | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState('');
  const [bpmInput, setBpmInput] = useState('');
  const [timingManual, setTimingManual] = useState(false);
  const timingManualRef = useRef(false);
  const [lyricsText, setLyricsText] = useState('');
  const [beatOffsetMs, setBeatOffsetMsState] = useState(0);
  const beatOffsetRef = useRef(0);
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [splitAt, setSplitAt] = useState('2');
  const [sceneFilter, setSceneFilter] = useState('all');

  // Render
  const [rendering, setRendering] = useState(false);
  const [job, setJob] = useState<any>(null);
  const [renderError, setRenderError] = useState('');
  const [resultAsset, setResultAsset] = useState<Asset | null>(null);
  const [generatingBoard, setGeneratingBoard] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);
  const waveformRef = useRef<HTMLCanvasElement>(null);

  function applyScenes(next: Scene[]) {
    scenesRef.current = next;
    setScenesState(next);
  }
  function applyAnalysis(next: BeatAnalysis | null) {
    analysisRef.current = next;
    setAnalysisState(next);
    if (next) setBpmInput(String(next.bpm));
  }
  function applyAudio(asset: Asset | null) {
    audioRef.current = asset;
    setAudioAssetState(asset);
  }
  function applyTransition(v: number) {
    const clamped = Math.max(0.1, Math.min(1, Math.round(v * 100) / 100));
    transitionRef.current = clamped;
    setTransitionState(clamped);
  }

  const assetById = (id?: string | null) => (id ? assetsList.find((a) => a.id === id) || null : null);
  const audioDuration = analysis?.duration || Number(audioAsset?.meta?.duration) || 0;
  const effectiveTarget = lengthMode === 'limit' ? Math.min(audioDuration || targetLen, targetLen) : audioDuration;
  const clipSceneCount = scenes.filter((s) => s.kind === 'video').length;
  const cutPoints = useMemo(() => {
    if (scenes.some((s) => s.kind === 'video')) {
      const cuts = [0];
      for (const s of scenes) cuts.push(Number((cuts[cuts.length - 1] + s.duration).toFixed(3)));
      return cuts;
    }
    return cutPointsFromDurations(scenes, transition);
  }, [scenes, transition]);
  const totalEstimate = useMemo(() => {
    if (!scenes.length) return audioDuration || 0;
    const overlap = scenes.some((s) => s.kind === 'video') ? 0 : transition;
    return Math.max(0, scenes.reduce((a, s) => a + s.duration, 0) - overlap * (scenes.length - 1));
  }, [scenes, transition, audioDuration]);
  const lyricSpan = useMemo(() => {
    if (totalEstimate > 0 && effectiveTarget > 0) return Math.min(totalEstimate, effectiveTarget);
    return totalEstimate || effectiveTarget || audioDuration;
  }, [totalEstimate, effectiveTarget, audioDuration]);
  const aspectDims = ASPECTS.find((a) => a.value === aspect) || ASPECTS[0];
  const parsedLyrics = useMemo(() => parseLyricsText(lyricsText, lyricSpan), [lyricsText, lyricSpan]);
  const isRendering = rendering || Boolean(job && (job.status === 'queued' || job.status === 'running'));
  const selectedScene = scenes.find((s) => s.id === selectedSceneId) || null;
  const selectedIndex = selectedScene ? scenes.findIndex((s) => s.id === selectedScene.id) : -1;
  const lockedCount = scenes.filter((s) => s.locked).length;
  const clipSourceOptions = Array.from(new Set(scenes.filter((s) => s.kind === 'video' && s.videoAssetId).map((s) => s.videoAssetId as string)));
  const visibleScenes = scenes
    .map((scene, index) => ({ scene, index }))
    .filter(({ scene }) => {
      if (sceneFilter === 'all') return true;
      if (sceneFilter === 'stills') return scene.kind !== 'video';
      if (sceneFilter === 'clips') return scene.kind === 'video';
      if (sceneFilter.startsWith('clip:')) return scene.kind === 'video' && scene.videoAssetId === sceneFilter.slice(5);
      return true;
    });

  // Keep a valid selected scene for the timeline strip and split/shortcut tools.
  useEffect(() => {
    if (!scenes.length) { if (selectedSceneId) setSelectedSceneId(null); return; }
    if (!selectedSceneId || !scenes.some((s) => s.id === selectedSceneId)) setSelectedSceneId(scenes[0].id);
  }, [scenes, selectedSceneId]);

  useEffect(() => {
    const s = scenesRef.current.find((x) => x.id === selectedSceneId);
    if (!s) return;
    const minPart = s.kind === 'video' ? 0.2 : 0.5;
    const half = Math.max(minPart, Math.min(s.duration - minPart, s.duration / 2));
    setSplitAt(String(half.toFixed(2)));
  }, [selectedSceneId]);

  useEffect(() => {
    if (sceneFilter === 'all' || sceneFilter === 'stills' || sceneFilter === 'clips') return;
    if (!scenes.some((s) => sceneFilter === `clip:${s.videoAssetId}`)) setSceneFilter('all');
  }, [scenes, sceneFilter]);

  // Keyboard scene tools: Alt+Up/Down moves the selected scene, [ and ] selects prev/next.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName) || t.isContentEditable)) return;
      if (!selectedSceneId) return;
      const cur = scenesRef.current;
      const idx = cur.findIndex((s) => s.id === selectedSceneId);
      if (idx < 0) return;
      if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        e.preventDefault();
        if (cur[idx].locked) { toast.info('This scene is locked. Unlock it before moving it.'); return; }
        const dir: -1 | 1 = e.key === 'ArrowUp' ? -1 : 1;
        const target = idx + dir;
        if (target < 0 || target >= cur.length) return;
        if (cur[target].locked) { toast.info('The target scene is locked. Unlock it before reordering.'); return; }
        moveScene(idx, dir);
      } else if (!e.altKey && !e.ctrlKey && !e.metaKey && (e.key === '[' || e.key === ']')) {
        const target = idx + (e.key === '[' ? -1 : 1);
        if (target < 0 || target >= cur.length) return;
        e.preventDefault();
        selectScene(cur[target].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSceneId]);

  // ---------- Timing helpers (song length, beat sync, clip segment fitting) ----------
  function timingFor(target?: number): number {
    const a = analysisRef.current;
    const songDur = a?.duration || Number(audioRef.current?.meta?.duration) || 0;
    if (lengthModeRef.current === 'limit') return Math.min(songDur || targetLenRef.current, targetLenRef.current);
    return songDur || target || 0;
  }
  function durationsForScenes(list: Scene[], target?: number): number[] {
    const n = list.length;
    const a = analysisRef.current;
    const dur = target ?? timingFor();
    // Clip edits use hard cuts, so the crossfade overlap does not apply.
    const trans = list.some((s) => s.kind === 'video') ? 0 : transitionRef.current;
    if (!n) return [];
    if (!(dur > 0)) return list.map((s) => s.duration || 4);
    // Locked scenes keep their exact timing. Unlocked scenes share the remaining song time
    // evenly so the full timeline still fits the chosen length.
    if (list.some((s) => s.locked)) {
      const unlocked = list.filter((s) => !s.locked).length;
      const lockedSum = list.reduce((sum, s) => sum + (s.locked ? (s.duration || 0) : 0), 0);
      const targetSum = dur + trans * (n - 1);
      const remaining = targetSum - lockedSum;
      const each = unlocked > 0 && remaining >= unlocked * 0.5 ? remaining / unlocked : 0.5;
      return list.map((s) => (s.locked ? s.duration : Number(Math.max(0.5, each).toFixed(3))));
    }
    if (beatSyncRef.current && a && a.beats.length > 1) {
      const cuts = computeCutTimes(n, a.beats, dur);
      return trans > 0 ? durationsFromCuts(cuts, trans, n) : cuts.slice(1).map((c, i) => Number((c - cuts[i]).toFixed(3)));
    }
    const slot = dur / n;
    return list.map((_, i) => Number((i < n - 1 ? slot + trans : slot).toFixed(3)));
  }
  function scenesWithDurations(list: Scene[], durs: number[]): Scene[] {
    return list.map((s, i) => {
      if (s.locked) return s;
      let d = durs[i];
      if (s.kind === 'video') {
        const clip = assetById(s.videoAssetId);
        const clipDur = Number(clip?.meta?.duration);
        if (clipDur > 0.2) {
          const start = Math.min(Math.max(0, s.start || 0), Math.max(0, clipDur - 0.2));
          d = Math.max(0.2, Math.min(d, Number((clipDur - start).toFixed(3))));
          return { ...s, start: Number(start.toFixed(2)), duration: Number(d.toFixed(3)) };
        }
      }
      return { ...s, duration: d };
    });
  }
  function resyncDurations(target?: number) {
    const cur = scenesRef.current;
    if (!cur.length) return;
    applyScenes(scenesWithDurations(cur, durationsForScenes(cur, target)));
  }
  function autoApplyScenes(next: Scene[]) {
    if (!next.length) { applyScenes([]); return; }
    if (!timingManualRef.current) applyScenes(scenesWithDurations(next, durationsForScenes(next)));
    else applyScenes(next);
  }
  function applyBeatSync(v: boolean) {
    beatSyncRef.current = v;
    setBeatSyncState(v);
    if (!timingManualRef.current) resyncDurations();
  }
  function applyLengthMode(v: 'full' | 'limit') {
    lengthModeRef.current = v;
    setLengthModeState(v);
    if (!timingManualRef.current) resyncDurations();
  }
  function applyTargetLen(v: number) {
    const n = Math.max(15, Math.min(360, Math.round(v)));
    targetLenRef.current = n;
    setTargetLenState(n);
    if (!timingManualRef.current) resyncDurations();
  }

  // Pro beat-grid offset: moves every beat marker and all beat-synced cuts by the same amount.
  // The shifted beat grid feeds duration sync, Auto edit and the waveform cut markers; the
  // resulting scene durations/cutPoints go to the FFmpeg renderer.
  function setBeatOffset(nextMs: number) {
    if (!canWrite) return;
    const clamped = Math.max(-250, Math.min(250, Math.round(nextMs / 5) * 5));
    const delta = (clamped - beatOffsetRef.current) / 1000;
    beatOffsetRef.current = clamped;
    setBeatOffsetMsState(clamped);
    const a = analysisRef.current;
    if (a && delta !== 0) {
      const shifted: BeatAnalysis = { ...a, beats: a.beats.map((b) => Number((b + delta).toFixed(3))).filter((b) => b >= 0 && b < a.duration - 0.04) };
      analysisRef.current = shifted;
      setAnalysisState(shifted);
    }
    if (a && scenesRef.current.length && !timingManualRef.current) resyncDurations();
  }

  // ---------- Beat analysis ----------

  async function analyzeSong(asset: Asset, opts: { silent?: boolean; preserveTiming?: boolean } = {}) {
    setAnalyzing(true);
    setAnalyzeError('');
    try {
      const res = await fetch(asset.fileUrl, { credentials: 'same-origin' });
      if (!res.ok) throw new Error(`Could not load audio (${res.status}).`);
      const arr = await res.arrayBuffer();
      const Ctor = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctor) throw new Error('This browser does not support Web Audio decoding.');
      const ctx = new Ctor();
      let buf: AudioBuffer;
      try {
        buf = await ctx.decodeAudioData(arr.slice(0));
      } finally {
        try { await ctx.close(); } catch {}
      }
      if (!buf || !buf.length) throw new Error('The decoded audio buffer is empty.');
      const raw = buildRawFromBuffer(buf);
      rawRef.current = raw;
      const a = shiftAnalysisBeats(buildAnalysisFromRaw(raw), beatOffsetRef.current / 1000);
      applyAnalysis(a);
      // On project load keep the saved scene timing (manual splits, locks and locked auto edits).
      if (!opts.preserveTiming) {
        timingManualRef.current = false;
        setTimingManual(false);
        if (scenesRef.current.length) resyncDurations();
      }
      if (!opts.silent) toast.success(`Analyzed "${asset.name}": ${a.bpm} BPM with ${a.beats.length} beat markers${beatOffsetRef.current ? ` · offset ${beatOffsetRef.current > 0 ? '+' : ''}${beatOffsetRef.current} ms` : ''}.`);
    } catch (e: any) {
      rawRef.current = null;
      applyAnalysis(null);
      setAnalyzeError(e?.message || 'Audio analysis failed. The file may use an unsupported codec. Try MP3, WAV or M4A.');
    } finally {
      setAnalyzing(false);
    }
  }

  function chooseAudio(asset: Asset) {
    applyAudio(asset);
    applyAnalysis(null);
    rawRef.current = null;
    setAnalyzeError('');
    if (asset.meta?.bpm && !audioAsset) setBpmInput(String(asset.meta.bpm));
    analyzeSong(asset);
  }

  function applyManualBpm() {
    const raw = rawRef.current;
    if (!raw) { toast.error('Choose a song first so MODUS can read its beat grid.'); return; }
    const bpm = Number(bpmInput);
    if (!Number.isFinite(bpm) || bpm < 40 || bpm > 220) { toast.error('Enter a BPM between 40 and 220.'); return; }
    const a = shiftAnalysisBeats(buildAnalysisFromRaw(raw, bpm), beatOffsetRef.current / 1000);
    applyAnalysis(a);
    timingManualRef.current = false;
    setTimingManual(false);
    if (scenesRef.current.length) resyncDurations();
    toast.success(`Beat grid rebuilt at ${a.bpm} BPM and scenes re-synced.`);
  }

  function redetectBpm() {
    if (!audioAsset) { toast.error('Choose a song first.'); return; }
    if (rawRef.current) {
      const a = shiftAnalysisBeats(buildAnalysisFromRaw(rawRef.current), beatOffsetRef.current / 1000);
      applyAnalysis(a);
      timingManualRef.current = false;
      setTimingManual(false);
      if (scenesRef.current.length) resyncDurations();
      toast.success(`Auto-detected ${a.bpm} BPM.`);
    } else {
      analyzeSong(audioAsset);
    }
  }

  function resyncScenes() {
    const a = analysisRef.current;
    const cur = scenesRef.current;
    if (!a || !(a.duration > 0)) { toast.info('Choose a song and wait for beat analysis before syncing.'); return; }
    if (!cur.length) { toast.info('Generate a storyboard or run Auto edit from clips first.'); return; }
    const hasLocks = cur.some((s) => s.locked);
    timingManualRef.current = false;
    setTimingManual(false);
    resyncDurations();
    toast.success(hasLocks
      ? 'Unlocked scenes re-synced; locked scenes kept their timing and the other scenes share the remaining song time.'
      : beatSyncRef.current && a.beats.length > 1 ? 'Scene durations re-synced to the detected beats.' : 'Scene durations re-synced to the song length with even cuts.');
  }

  function changeTransition(v: number) {
    applyTransition(v);
    if (scenesRef.current.length && !timingManualRef.current) resyncDurations();
  }

  // ---------- Project / persistence ----------
  async function ensureProject(name: string): Promise<string | null> {
    if (projectId) return projectId;
    if (!canWrite) { toast.error('Your role has read-only access.'); return null; }
    try {
      const { project } = await api('/api/projects', {
        body: {
          name: (name || 'Untitled Music Video').slice(0, 100),
          description: 'Music video production created in the Music Video Studio. Scenes, beat grid and lyrics autosave to this project.',
          type: 'music-video', accent: '#ff2333', status: 'in_progress',
        },
      });
      projectMetaRef.current = project.meta || {};
      setProjectId(project.id);
      setProjectName(project.name);
      window.history.replaceState(null, '', `/music-videos?project=${project.id}`);
      setActiveProjectId(project.id);
      refreshProjects();
      hydratedRef.current = true;
      return project.id as string;
    } catch (e: any) {
      toast.error(e?.message || 'Could not create a project.');
      return null;
    }
  }

  // Load project / library on first mount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const assetsRes = await api('/api/assets?limit=500');
        let list: Asset[] = assetsRes.assets || [];
        const pid = initialProjectRef.current;
        if (pid) {
          try {
            const pd = await api(`/api/projects/${pid}`);
            if (cancelled) return;
            const p = pd.project;
            const meta = p.meta || {};
            projectMetaRef.current = meta;
            const st = meta.studioState || {};
            const loadedTitle = st.title || p.name || '';
            const loadedMode: Mode = ['cinematic', 'amv', 'gmv', 'horror', 'lyric', 'visualizer', 'story'].includes(st.mode || meta.mode) ? ((st.mode || meta.mode) === 'story' ? 'cinematic' : (st.mode || meta.mode)) : 'cinematic';
            const loadedAspect = ASPECTS.some((a) => a.value === (st.aspect || meta.aspect)) ? st.aspect || meta.aspect : '16:9';
            const loadedStyle = STYLES.includes(st.style || meta.style) ? st.style || meta.style : 'Wasteland';
            const loadedTrans = Number(st.transition ?? meta.transition ?? 0.4);
            const loadedScenes: Scene[] = Array.isArray(st.scenes)
              ? st.scenes.map((s: any, i: number) => ({
                  id: s.id || uid('sc_'),
                  title: s.title || `Scene ${i + 1}`,
                  description: s.description || '',
                  prompt: s.prompt || '',
                  style: STYLES.includes(s.style) ? s.style : loadedStyle,
                  seed: String(s.seed || `${p.id}-${i}`),
                  duration: Number(s.duration) > 0.2 ? Number(s.duration) : 4,
                  motion: ['zoom-in', 'zoom-out', 'pan-left', 'pan-right'].includes(s.motion) ? s.motion : MOTIONS[i % MOTIONS.length].value,
                  assetId: s.assetId || null,
                  mood: s.mood || '',
                  kind: s.kind === 'video' && s.videoAssetId ? 'video' as const : 'still' as const,
                  videoAssetId: s.videoAssetId || null,
                  start: Number(s.start) > 0 ? Number(s.start) : 0,
                  score: s.score !== undefined && s.score !== null && Number.isFinite(Number(s.score)) ? Number(s.score) : undefined,
                  tags: Array.isArray(s.tags) ? s.tags : undefined,
                  locked: Boolean(s.locked),
                }))
              : [];
            setTitle(loadedTitle);
            setProjectName(p.name);
            setMode(loadedMode);
            setAspect(loadedAspect);
            setStyle(loadedStyle);
            applyTransition(Number.isFinite(loadedTrans) ? loadedTrans : 0.4);
            const loadedBeatSync = st.beatSync !== false;
            beatSyncRef.current = loadedBeatSync;
            setBeatSyncState(loadedBeatSync);
            const loadedBeatOffset = Math.max(-250, Math.min(250, Math.round((Number(st.beatOffsetMs) || 0) / 5) * 5));
            beatOffsetRef.current = loadedBeatOffset;
            setBeatOffsetMsState(loadedBeatOffset);
            const loadedManual = Boolean(st.timingManual);
            timingManualRef.current = loadedManual;
            setTimingManual(loadedManual);
            const loadedLengthMode: 'full' | 'limit' = st.lengthMode === 'limit' ? 'limit' : 'full';
            lengthModeRef.current = loadedLengthMode;
            setLengthModeState(loadedLengthMode);
            const loadedTarget = Math.max(15, Math.min(360, Number(st.targetLen) || 360));
            targetLenRef.current = loadedTarget;
            setTargetLenState(loadedTarget);
            setClipIds(Array.isArray(st.clipIds) ? st.clipIds.map(String).slice(0, MAX_SOURCE_CLIPS) : []);
            applyScenes(loadedScenes);
            skipSaveRef.current = true;
            setLyricsText(st.lyricsText || '');
            const audioId = st.audioAssetId || meta.audioAssetId || null;
            if (audioId) {
              let a = list.find((x) => x.id === audioId) || null;
              if (!a) {
                try { const ad = await api(`/api/assets/${audioId}`); const fetched = ad.asset as Asset; a = fetched; list = [fetched, ...list]; } catch {}
              }
              if (a) {
                applyAudio(a);
                if (st.bpm) setBpmInput(String(st.bpm));
              }
            }
          } catch (e: any) {
            if (!cancelled) toast.error(e?.message || 'Could not load the project.');
          }
        } else if (activeProjectId) {
          // No project in the URL: start fresh. A new project is created on the first storyboard/render action.
        }
        if (cancelled) return;
        setAssetsList(list);
        hydratedRef.current = true;
        const audio = audioRef.current;
        if (audio) {
          // Ensure state flush, then run the local beat analysis for the loaded song.
          // preserveTiming keeps saved scene durations (manual splits, locks and locked auto edits).
          setTimeout(() => { analyzeSong(audio, { silent: true, preserveTiming: true }); }, 0);
        }
      } catch (e: any) {
        if (!cancelled) toast.error(e?.message || 'Could not load the studio.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Autosave storyboard + beat state into the linked project (debounced).
  useEffect(() => {
    if (!hydratedRef.current || !projectId || !canWrite) return;
    if (skipSaveRef.current) { skipSaveRef.current = false; return; }
    const t = setTimeout(async () => {
      setSaveState('saving');
      const meta = projectMetaRef.current || {};
      const studioState = {
        ...(meta.studioState || {}),
        title, mode, aspect, style, transition, scenes, lyricsText,
        beatSync, lengthMode, targetLen, clipIds, beatOffsetMs, timingManual,
        audioAssetId: audioRef.current?.id || null,
        bpm: analysisRef.current?.bpm ?? (Number(bpmInput) || null),
        autoBpm: analysisRef.current?.autoBpm ?? null,
        cutPoints,
        updatedAt: new Date().toISOString(),
      };
      try {
        const { project } = await api(`/api/projects/${projectId}`, { method: 'PATCH', body: { meta: { studioState } } });
        projectMetaRef.current = project.meta || meta;
        setSaveState('saved');
        setLastSavedAt(new Date().toLocaleTimeString());
      } catch {
        setSaveState('error');
      }
    }, 1300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenes, audioAsset?.id, aspect, mode, title, style, transition, lyricsText, bpmInput, cutPoints, projectId, canWrite, beatSync, lengthMode, targetLen, clipIds, beatOffsetMs, timingManual]);

  // ---------- Waveform + beat overlay ----------
  useEffect(() => {
    const canvas = waveformRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#080c09';
    ctx.fillRect(0, 0, W, H);
    if (!analysis) {
      ctx.fillStyle = 'rgba(139,154,144,0.75)';
      ctx.font = '12px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(analyzing ? 'ANALYZING SONG STRUCTURE…' : 'SELECT A SONG TO SEE ITS WAVEFORM + BEAT GRID', W / 2, H / 2);
      ctx.textAlign = 'left';
      return;
    }
    const dur = Math.max(0.5, analysis.duration);
    // Section bands + labels
    analysis.sections.forEach((sec, i) => {
      const x0 = (sec.start / dur) * W;
      const x1 = (sec.end / dur) * W;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 35, 51,0.035)' : 'rgba(91,200,255,0.03)';
      ctx.fillRect(x0, 0, x1 - x0, H);
      ctx.fillStyle = 'rgba(255, 35, 51,0.55)';
      ctx.font = '9px "JetBrains Mono", monospace';
      if (x1 - x0 > 44) ctx.fillText(sec.name.toUpperCase(), x0 + 5, H - 7);
    });
    // Waveform bars
    const wf = analysis.waveform || [];
    const n = wf.length;
    if (n) {
      const barW = W / n;
      for (let i = 0; i < n; i++) {
        const h = Math.max(1.5, wf[i] * H * 0.62);
        const g = ctx.createLinearGradient(0, H / 2 - h / 2, 0, H / 2 + h / 2);
        g.addColorStop(0, 'rgba(255, 35, 51,0.82)');
        g.addColorStop(0.5, 'rgba(255, 35, 51,0.42)');
        g.addColorStop(1, 'rgba(255, 106, 92,0.6)');
        ctx.fillStyle = g;
        ctx.fillRect(i * barW, H / 2 - h / 2, Math.max(0.8, barW * 0.62), h);
      }
    }
    // Beat grid
    analysis.beats.forEach((b) => {
      const x = (b / dur) * W;
      ctx.fillStyle = 'rgba(255,255,255,0.13)';
      ctx.fillRect(x, 0, 1, H);
    });
    // Scene cut markers
    cutPoints.slice(1, -1).forEach((t, i) => {
      const x = Math.max(0, Math.min(W, (t / dur) * W));
      ctx.fillStyle = '#ffb347';
      ctx.fillRect(x - 1, 0, 2, H);
      ctx.beginPath();
      ctx.moveTo(x - 5, 0);
      ctx.lineTo(x + 5, 0);
      ctx.lineTo(x, 8);
      ctx.closePath();
      ctx.fill();
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(255,214,150,0.9)';
      ctx.fillText(`S${i + 2}`, Math.min(W - 18, x + 5), 18);
    });
    ctx.fillStyle = 'rgba(238,245,235,0.85)';
    ctx.font = 'bold 10px "JetBrains Mono", monospace';
    ctx.fillText(`${analysis.bpm} BPM`, 8, 16);
    ctx.fillStyle = 'rgba(139,154,144,0.9)';
    ctx.font = '9px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText(fmtTime(dur), W - 8, H - 7);
    ctx.textAlign = 'left';
  }, [analysis, cutPoints, analyzing, loading]);

  // ---------- Storyboard + scene editing ----------
  async function generateStoryboard() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    const cleanTitle = title.trim() || (audioAsset ? audioAsset.name.replace(/\.[^.]+$/, '').replace(/\s+—.*$/, '') : '') || 'Untitled Music Video';
    const existing = scenesRef.current;
    const lockedExisting = existing.filter((s) => s.locked);
    const hasLocks = lockedExisting.length > 0;
    if (hasLocks && existing.every((s) => s.locked)) {
      toast.info('All scenes are locked. Unlock at least one scene to regenerate it, or unlock all in the scene timeline.');
      return;
    }
    if (existing.length && !window.confirm(hasLocks ? `Replace unlocked scenes with a new storyboard? ${lockedExisting.length} locked scene${lockedExisting.length === 1 ? '' : 's'} will stay in place.` : 'Replace the current storyboard with a new one?')) return;
    setGeneratingBoard(true);
    try {
      const pid = await ensureProject(cleanTitle);
      if (!pid) return;
      if (!title.trim()) setTitle(cleanTitle);
      const templates = SCENE_TEMPLATES[mode];
      const count = Math.max(3, Math.min(10, sceneCount));
      const refs = refIds.map((id) => assetById(id)).filter(Boolean) as Asset[];
      const extra = idea.trim();
      const styleHint = STYLE_HINTS[style] || '';
      const lastLocked = existing.reduce((last, s, i) => (s.locked ? i : last), -1);
      const total = hasLocks ? Math.max(count, lastLocked + 1) : count;
      let freshIdx = 0;
      const next: Scene[] = Array.from({ length: total }, (_, i) => {
        const old = existing[i];
        if (old?.locked) return old;
        const tpl = templates[freshIdx % templates.length];
        const cycle = Math.floor(freshIdx / templates.length);
        const ref = refs.length ? refs[freshIdx % refs.length] : null;
        const prompt = `${tpl.desc}${extra ? '. ' + extra : ''}. ${styleHint}`.trim();
        const scene: Scene = {
          id: uid('sc_'),
          title: cycle > 0 ? `${tpl.title} — Reprise ${cycle + 1}` : tpl.title,
          description: tpl.desc,
          prompt: cycle > 0 ? `${prompt} Alternate framing and new composition, variation ${cycle + 1}.` : prompt,
          style,
          seed: `${pid}-s${freshIdx + 1}-${Math.floor(Math.random() * 9999)}`,
          duration: 4,
          motion: MOTIONS[freshIdx % MOTIONS.length].value,
          assetId: ref?.id || null,
          mood: tpl.mood,
        };
        freshIdx++;
        return scene;
      });
      const kept = next.filter((s) => s.locked).length;
      const freshCount = next.length - kept;
      const a = analysisRef.current;
      const finalScenes = scenesWithDurations(next, durationsForScenes(next));
      timingManualRef.current = false;
      setTimingManual(false);
      applyScenes(finalScenes);
      setAutoEditNote('');
      setSaveState('saving');
      toast.success(kept
        ? `Storyboard rebuilt with ${freshCount} new scene${freshCount === 1 ? '' : 's'}. ${kept} locked scene${kept === 1 ? '' : 's'} kept in place; unlocked scenes share the remaining song time.`
        : `Storyboard created with ${count} scenes${a ? (beatSyncRef.current ? ' synced to the detected beats' : ' fitted to the song length with even cuts') : ''}.`);
    } finally {
      setGeneratingBoard(false);
    }
  }

  function updateScene(id: string, patch: Partial<Scene>) {
    const cur = scenesRef.current;
    const target = cur.find((s) => s.id === id);
    if (target?.locked && !('locked' in patch)) { toast.info('This scene is locked. Unlock it before editing it.'); return; }
    applyScenes(cur.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  }
  function toggleSceneLock(id: string) {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    const target = scenesRef.current.find((s) => s.id === id);
    if (!target) return;
    const locked = !target.locked;
    applyScenes(scenesRef.current.map((s) => (s.id === id ? { ...s, locked } : s)));
    toast.info(locked
      ? `Scene "${target.title || 'Untitled'}" locked. It keeps its content, position and timing during auto edit, re-sync, split and sort.`
      : `Scene "${target.title || 'Untitled'}" unlocked.`);
  }
  function selectScene(id: string) {
    setSelectedSceneId(id);
    setTimeout(() => document.getElementById(`mv-scene-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 40);
  }
  function setSceneDuration(id: string, value: number) {
    const target = scenesRef.current.find((s) => s.id === id);
    if (target?.locked) { toast.info('This scene is locked. Unlock it before changing its duration.'); return; }
    const v = Math.max(0.5, Math.min(600, Number(value) || 0.5));
    timingManualRef.current = true;
    setTimingManual(true);
    applyScenes(scenesRef.current.map((s) => (s.id === id ? { ...s, duration: v } : s)));
  }
  function removeScene(id: string) {
    const target = scenesRef.current.find((s) => s.id === id);
    if (target?.locked) { toast.info('This scene is locked. Unlock it before removing it.'); return; }
    autoApplyScenes(scenesRef.current.filter((s) => s.id !== id));
  }
  function moveScene(index: number, dir: -1 | 1) {
    const target = index + dir;
    const cur = scenesRef.current;
    if (target < 0 || target >= cur.length) return;
    if (cur[index]?.locked || cur[target]?.locked) { toast.info('Unlock locked scenes before moving them.'); return; }
    const next = [...cur];
    [next[index], next[target]] = [next[target], next[index]];
    applyScenes(next);
  }
  function duplicateScene(index: number) {
    const cur = scenesRef.current;
    const src = cur[index];
    if (!src) return;
    if (src.locked) { toast.info('This scene is locked. Unlock it before duplicating it.'); return; }
    // Video clip segments are never duplicated: each source range is used once.
    if (src.kind === 'video') return;
    const copy: Scene = { ...src, id: uid('sc_'), kind: 'still', title: `${src.title} copy`, seed: `${src.seed}-c${Math.floor(Math.random() * 999)}`, duration: 3 };
    const next = [...cur.slice(0, index + 1), copy, ...cur.slice(index + 1)];
    autoApplyScenes(next);
  }
  // Split the selected scene into two scenes. Clip cuts keep the same source footage (the two ranges
  // are adjacent, so no source range is reused). Still scenes add the xfade overlap to the first half
  // so the total timeline length stays unchanged.
  function splitSelectedScene() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    const cur = scenesRef.current;
    const idx = cur.findIndex((s) => s.id === selectedSceneId);
    if (idx < 0) { toast.info('Select a scene in the scene timeline first.'); return; }
    const s = cur[idx];
    if (s.locked) { toast.info('This scene is locked. Unlock it before splitting it.'); return; }
    const isClip = s.kind === 'video';
    const minPart = isClip ? 0.2 : 0.5;
    const offset = Number(splitAt);
    if (!Number.isFinite(offset) || offset < minPart || offset > s.duration - minPart) {
      toast.error(`Enter a split point from ${minPart.toFixed(1)} s to ${Math.max(minPart, s.duration - minPart).toFixed(2)} s for this scene.`);
      return;
    }
    const overlap = cur.some((x) => x.kind === 'video') ? 0 : Math.max(0.1, Math.min(1, transitionRef.current));
    const firstDur = isClip ? Number(offset.toFixed(3)) : Number((offset + overlap).toFixed(3));
    const secondDur = Number((s.duration - offset).toFixed(3));
    if (firstDur < minPart || secondDur < minPart) { toast.error('This scene is too short to split at that point.'); return; }
    const first: Scene = { ...s, id: uid('sc_'), title: `${s.title} · 1`, duration: firstDur };
    const second: Scene = isClip
      ? { ...s, id: uid('sc_'), title: `${s.title} · 2`, start: Number(((s.start || 0) + offset).toFixed(3)), duration: secondDur }
      : { ...s, id: uid('sc_'), title: `${s.title} · 2`, duration: secondDur };
    timingManualRef.current = true;
    setTimingManual(true);
    applyScenes([...cur.slice(0, idx), first, second, ...cur.slice(idx + 1)]);
    setSelectedSceneId(second.id);
    toast.success(`Scene split at ${offset.toFixed(2)} s. Manual timing is now on; use Re-sync to beats to change timing later.`);
  }
  function sortScenesByScore() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    const cur = scenesRef.current;
    const movableIdx = cur.map((s, i) => ({ s, i })).filter(({ s }) => !s.locked).map(({ i }) => i);
    if (!movableIdx.some((i) => typeof cur[i].score === 'number')) {
      toast.info('Score sorting needs clip scenes from Auto edit from clips.');
      return;
    }
    const sorted = movableIdx.map((i) => cur[i]).sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
    const next = [...cur];
    movableIdx.forEach((pos, k) => { next[pos] = sorted[k]; });
    applyScenes(next);
    toast.success(cur.some((s) => s.locked) ? 'Unlocked scenes sorted by highlight score. Locked scenes kept their positions.' : 'Scenes sorted by highlight score.');
  }
  function clearLocks() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    if (!scenesRef.current.some((s) => s.locked)) return;
    applyScenes(scenesRef.current.map((s) => (s.locked ? { ...s, locked: false } : s)));
    toast.success('All scene locks cleared.');
  }
  function addScene() {
    const idx = scenesRef.current.length;
    const tpl = SCENE_TEMPLATES[mode][idx % SCENE_TEMPLATES[mode].length];
    const fresh: Scene = {
      id: uid('sc_'), title: `Scene ${idx + 1}`, description: '', prompt: `${idea.trim() || tpl.desc}. ${STYLE_HINTS[style] || ''}`.trim(),
      style, seed: `${projectId || 'draft'}-s${idx + 1}-${Math.floor(Math.random() * 9999)}`, duration: 3, motion: MOTIONS[idx % MOTIONS.length].value, assetId: null, mood: 'verse',
    };
    autoApplyScenes([...scenesRef.current, fresh]);
  }

  async function generateStill(sceneId: string) {
    const scene = scenesRef.current.find((s) => s.id === sceneId);
    if (!scene || stillBusy[sceneId]) return;
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    if (scene.locked) { toast.info('This scene is locked. Unlock it before rendering a new still.'); return; }
    if (!scene.prompt.trim()) { toast.error('Add a prompt to this scene first.'); return; }
    setStillBusy((b) => ({ ...b, [sceneId]: true }));
    try {
      const pid = await ensureProject(title.trim() || 'Untitled Music Video');
      if (!pid) return;
      const W = 768;
      const H = aspect === '9:16' ? 1365 : aspect === '1:1' ? 768 : 432;
      const done = await runJob('image_generate', {
        prompt: scene.prompt, style: scene.style || style, width: W, height: H, count: 1, seed: scene.seed, format: 'png',
        showTitle: false, projectId: pid, namePrefix: 'MV Scene',
      });
      const asset: Asset | undefined = done.asset || done.output?.asset;
      if (!asset) throw new Error('The still render finished without an asset.');
      setAssetsList((prev) => [asset, ...prev.filter((x) => x.id !== asset.id)]);
      applyScenes(scenesRef.current.map((s) => (s.id === sceneId ? { ...s, assetId: asset.id } : s)));
      toast.success(`Still rendered for "${scene.title}".`);
    } catch (e: any) {
      toast.error(e?.message || 'Still generation failed.');
    } finally {
      setStillBusy((b) => ({ ...b, [sceneId]: false }));
    }
  }

  // ---------- AMV / GMV auto edit from video clips ----------
  async function autoEditFromClips() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    if (!audioAsset) { toast.error('Choose or upload a song first.'); return; }
    const a = analysisRef.current;
    if (!a || !(a.duration > 0)) { toast.error('Wait for the song analysis to finish, then press Auto edit from clips again.'); return; }
    const existing = scenesRef.current;
    const lockedExisting = existing.filter((s) => s.locked);
    const hasLocks = lockedExisting.length > 0;
    // Locked clip scenes keep their footage; skip those clips so Auto edit never reuses a range.
    const lockedClipIds = new Set(lockedExisting.filter((s) => s.kind === 'video' && s.videoAssetId).map((s) => s.videoAssetId as string));
    const ids = clipIds.filter((id) => Boolean(id) && !lockedClipIds.has(id)).slice(0, MAX_SOURCE_CLIPS);
    if (!ids.length) {
      toast.error(lockedClipIds.size
        ? 'Every selected clip is used by a locked scene. Unlock those scenes or add another video clip.'
        : 'Add at least one video clip first. Video clips are optional — you can also use Generate storyboard with stills.');
      return;
    }
    if (existing.length && !window.confirm(hasLocks ? `Replace unlocked scenes with an auto edit? ${lockedExisting.length} locked scene${lockedExisting.length === 1 ? '' : 's'} will stay in place.` : 'Replace the current storyboard with an auto edit from your video clips?')) return;
    setClipScanning(true);
    setAutoEditNote('');
    try {
      const res = await api('/api/music-video/scan', { body: { assetIds: ids, mode: mode === 'gmv' ? 'gmv' : 'amv' } });
      const scans: ClipScan[] = Array.isArray(res.clips) ? res.clips : [];
      const failed = scans.filter((c) => c.error);
      const lockedDur = lockedExisting.reduce((sum, s) => sum + s.duration, 0);
      const planTarget = hasLocks ? Math.max(0.8, timingFor() - lockedDur) : timingFor();
      const plan = planClipEdit(scans, { analysis: a, target: planTarget, beatSync: beatSyncRef.current, mode });
      if ('error' in plan) { toast.error(plan.error); setAutoEditNote(plan.error); return; }
      const pid = await ensureProject(title.trim() || projectName || 'Untitled Music Video');
      if (!pid) return;
      let finalScenes = plan.scenes;
      if (hasLocks) {
        const out: Scene[] = [];
        let p = 0;
        for (const s of existing) {
          if (s.locked) out.push(s);
          else if (p < plan.scenes.length) out.push(plan.scenes[p++]);
        }
        while (p < plan.scenes.length) out.push(plan.scenes[p++]);
        finalScenes = out;
      }
      // With locked scenes the merged timeline is a manual layout: keep it until the user re-syncs.
      timingManualRef.current = hasLocks;
      setTimingManual(hasLocks);
      applyScenes(finalScenes);
      const lockNote = hasLocks ? ` ${lockedExisting.length} locked scene${lockedExisting.length === 1 ? '' : 's'} kept in place${lockedClipIds.size ? '; their source clips were skipped' : ''}.` : '';
      setAutoEditNote(plan.note + lockNote);
      setSaveState('saving');
      const warn = failed.length ? ` ${failed.length} clip${failed.length === 1 ? '' : 's'} could not be scanned and ${failed.length === 1 ? 'was' : 'were'} skipped.` : '';
      toast.success(`Auto edit built: ${plan.segments} cuts from ${plan.clipsUsed} clip${plan.clipsUsed === 1 ? '' : 's'} over ${fmtTime(plan.covered)}.${warn}${hasLocks ? ` ${lockedExisting.length} locked scene${lockedExisting.length === 1 ? '' : 's'} kept.` : ''}`);
    } catch (e: any) {
      const msg = e?.message || 'Could not scan the selected clips.';
      setAutoEditNote(msg);
      toast.error(msg);
    } finally {
      setClipScanning(false);
    }
  }

  // ---------- Assemble / render ----------
  async function assemble() {
    if (!canWrite) { toast.error('Your role has read-only access.'); return; }
    if (!audioAsset) { toast.error('Choose or upload a song before assembling.'); return; }
    const cur = scenesRef.current;
    if (!cur.length) { toast.error('Generate a storyboard, run Auto edit from clips, or add scenes first.'); return; }
    const bad = cur.find((s) => s.kind !== 'video' && !s.assetId && !s.prompt.trim());
    if (bad) { toast.error(`Scene "${bad.title || 'Untitled'}" needs a prompt or an assigned image.`); return; }
    const badClip = cur.find((s) => s.kind === 'video' && (!s.videoAssetId || !assetById(s.videoAssetId)));
    if (badClip) { toast.error(`The source clip for scene "${badClip.title || 'Clip'}" was not found in the library. Add the clip again or remove that scene.`); return; }
    setRenderError('');
    setRendering(true);
    setJob(null);
    setResultAsset(null);
    try {
      const finalTitle = title.trim() || projectName || 'MODUS Music Video';
      const pid = await ensureProject(finalTitle);
      if (!pid) return;
      const dims = ASPECTS.find((a) => a.value === aspect) || ASPECTS[0];
      const cues = parseLyricsText(lyricsText, lyricSpan);
      const a = analysisRef.current;
      const payload = {
        title: finalTitle, mode, aspect, width: dims.w, height: dims.h,
        audioAssetId: audioAsset.id,
        bpm: a?.bpm ?? (Number(bpmInput) || null),
        beatSync: beatSyncRef.current,
        targetDuration: lengthModeRef.current === 'limit' ? timingFor() : null,
        scenes: cur.map((s) => s.kind === 'video'
          ? { kind: 'video', title: s.title, videoAssetId: s.videoAssetId, start: s.start || 0, duration: s.duration, motion: s.motion }
          : { title: s.title, prompt: s.prompt, style: s.style || style, seed: s.seed, duration: s.duration, motion: s.motion, assetId: s.assetId || undefined }),
        lyrics: cues, transition: transitionRef.current, projectId: pid, seed: `${pid}-mv`, cutPoints,
      };
      const done = await runJob('music_video_render', payload, (j) => setJob(j));
      const asset: Asset | undefined = done.asset || done.output?.asset;
      if (!asset) throw new Error('The render completed without an output file.');
      setResultAsset(asset);
      setAssetsList((prev) => [asset, ...prev.filter((x) => x.id !== asset.id)]);
      refreshProjects();
      setSaveState('saving');
      toast.success('Music video rendered and saved to the library.');
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 100);
    } catch (e: any) {
      setRenderError(e?.message || 'The music video render failed.');
      toast.error(e?.message || 'The music video render failed.');
    } finally {
      setRendering(false);
    }
  }

  function sendToEditor(asset: Asset) {
    localStorage.setItem('modus.editor.pending', JSON.stringify({ assetId: asset.id, name: asset.name, at: Date.now() }));
    toast.success('Sent to Video Editor. The master is queued on V1.');
    navigate(`/editor${projectId ? `?project=${projectId}` : ''}`);
  }

  async function useAsCover(asset: Asset) {
    if (!projectId) return;
    try {
      await api(`/api/projects/${projectId}`, { method: 'PATCH', body: { coverAssetId: asset.id } });
      refreshProjects();
      toast.success('Project cover updated.');
    } catch (e: any) {
      toast.error(e?.message || 'Could not update the cover.');
    }
  }

  const selectedAudioName = audioAsset?.name || '';
  const aspectStyle: CSSProperties = { aspectRatio: aspect.replace(':', ' / ') };

  return (
    <div className="page mv-page">
      <PageHeader
        eyebrow="PRODUCE · MUSIC VIDEO CREATION"
        title="Music Video Studio"
        icon={<Disc3 size={20} />}
        subtitle="Automated AMV, GMV, cinematic, horror, lyric and visualizer music videos. Analyze your song, build a beat-synced storyboard with stills, or upload AMV/GMV clips for an auto edit that fits the song; then assemble the cut on the beat."
        actions={
          <>
            <Badge tone="green" dot>Web Audio beat sync</Badge>
            <Link to="/editor" className="btn"><Film size={15} />Video Editor</Link>
          </>
        }
      />

      <div className="mv-strip card card-tight">
        <div className="row gap-8 wrap">
          <FolderKanban size={15} className="accent" />
          <span className="fs-12 fw-500">{projectName || title || 'New music video'}</span>
          {projectId ? <Badge tone="green">PROJECT LINKED</Badge> : <Badge>NEW PROJECT ON FIRST ACTION</Badge>}
          {mode === 'lyric' && <Badge tone="amber">LYRIC MODE</Badge>}
        </div>
        <div className="row gap-8 wrap">
          {projectId && (
            <span className="mono-small">
              {saveState === 'saving' ? 'Autosaving…' : saveState === 'error' ? 'Autosave failed' : lastSavedAt ? `Autosaved ${lastSavedAt}` : 'Autosave on'}
            </span>
          )}
          {!canWrite && <Badge tone="amber">READ-ONLY ROLE</Badge>}
        </div>
      </div>

      {loading ? (
        <div className="card"><div className="loading-block"><Spinner size={20} /><span>Loading studio and project…</span></div></div>
      ) : (
        <div className="mv-layout">
          {/* ---------------- Left: setup ---------------- */}
          <aside className="studio-panel mv-left">
            <div className="studio-panel-title"><span><Wand2 size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Production setup</span><span className="eyebrow">STEP 1</span></div>

            <label className="field">
              <span className="label">VIDEO TITLE</span>
              <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Wasteland Echoes" maxLength={80} />
            </label>

            <div className="field">
              <span className="label">MUSIC VIDEO FORMAT</span>
              <div className="preset-grid">
                {MODES.map((m) => (
                  <button key={m.value} type="button" className={`preset-card ${mode === m.value ? 'active' : ''}`} onClick={() => setMode(m.value)}>
                    <strong>{m.label}</strong>
                    <span>{m.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="form-grid">
              <label className="field">
                <span className="label">ART STYLE</span>
                <select className="select" value={style} onChange={(e) => setStyle(e.target.value)}>
                  {STYLES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <div className="field">
                <span className="label">ASPECT RATIO</span>
                <div className="row gap-4">
                  {ASPECTS.map((a) => (
                    <button key={a.value} type="button" className={`chip ${aspect === a.value ? 'active' : ''}`} onClick={() => setAspect(a.value)} style={{ padding: '5px 9px' }}>{a.label}</button>
                  ))}
                </div>
              </div>
            </div>

            <RangeField label="NUMBER OF SCENES" value={sceneCount} min={3} max={10} step={1} onChange={setSceneCount} />

            <div className="mv-timing-box">
              <div className="field">
                <span className="label">VIDEO LENGTH</span>
                <div className="row gap-6 wrap">
                  <button type="button" className={`chip ${lengthMode === 'full' ? 'active' : ''}`} onClick={() => applyLengthMode('full')} style={{ padding: '5px 9px' }}>Full song</button>
                  <button type="button" className={`chip ${lengthMode === 'limit' ? 'active' : ''}`} onClick={() => applyLengthMode('limit')} style={{ padding: '5px 9px' }}>Up to 6 min</button>
                </div>
                {lengthMode === 'limit' && (
                  <RangeField label="TARGET LENGTH" value={targetLen} min={15} max={360} step={5} suffix="s" onChange={applyTargetLen} />
                )}
                <span className="field-hint">
                  {lengthMode === 'limit'
                    ? audioDuration > targetLen
                      ? `The edit stops at ${fmtTime(targetLen)} and the song fades out. The full track is ${fmtTime(audioDuration)}.`
                      : `The full song is ${fmtTime(audioDuration || targetLen)}, under 6 minutes, so the whole track is used.`
                    : 'Full song uses the whole track, even above 6 minutes.'}
                </span>
              </div>
              <Toggle
                checked={beatSync}
                onChange={(v) => applyBeatSync(v)}
                label="Beat sync"
                hint={beatSync
                  ? (analysis ? `Cuts land on the song beats (${analysis.bpm} BPM). Turn off for even cut lengths.` : 'Cuts land on the song beats once the song is analyzed.')
                  : 'Beat sync is off: cuts are spread evenly across the song length.'}
              />
            </div>

            <label className="field">
              <span className="label">CREATIVE DIRECTION <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>(optional)</span></span>
              <textarea className="textarea" rows={3} value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="Fallout-inspired, dusty amber wasteland, emerald neon energy, lone ranger…" />
            </label>

            <div className="field">
              <span className="label">REFERENCE IMAGES <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>({refIds.length})</span></span>
              {refIds.length > 0 && (
                <div className="mv-ref-chips">
                  {refIds.map((id) => {
                    const a = assetById(id);
                    return (
                      <span key={id} className="chip chip-removable mv-ref-chip" title={a?.name || 'Reference'}>
                        {a && <img src={a.thumbUrl} alt="" />}
                        <span className="truncate" style={{ maxWidth: 130 }}>{a?.name || 'Asset'}</span>
                        <button type="button" className="chip-x" onClick={() => setRefIds((r) => r.filter((x) => x !== id))} aria-label="Remove reference">×</button>
                      </span>
                    );
                  })}
                </div>
              )}
              <div className="row gap-8 wrap">
                <button type="button" className="btn btn-sm" onClick={() => setRefPickerOpen(true)}><ImageIcon size={14} />Add reference images</button>
                {refIds.length > 0 && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setRefIds([])}>Clear</button>}
              </div>
              <span className="field-hint">References are assigned to scenes in order. You can change each scene's image later. Use only media you own or have permission to use.</span>
            </div>

            {(mode === 'amv' || mode === 'gmv') && (
              <div className="mv-clip-edit">
                <div className="row between gap-6">
                  <span className="label">{mode === 'amv' ? 'AMV VIDEO CLIPS' : 'GMV VIDEO CLIPS'} <span className="dim" style={{ textTransform: 'none', letterSpacing: 0 }}>(optional)</span></span>
                  {clipIds.length > 0 && <span className="mono-small">{clipIds.length} clip{clipIds.length === 1 ? '' : 's'}</span>}
                </div>
                {clipIds.length > 0 && (
                  <div className="mv-clip-chips">
                    {clipIds.map((id) => {
                      const a = assetById(id);
                      return (
                        <span key={id} className="chip chip-removable mv-clip-chip" title={a?.name || 'Clip'}>
                          {a && <img src={a.thumbUrl} alt="" />}
                          <span className="truncate" style={{ maxWidth: 128 }}>{a?.name || 'Clip'}</span>
                          <button type="button" className="chip-x" onClick={() => setClipIds((ids) => ids.filter((x) => x !== id))} disabled={clipScanning} aria-label="Remove clip">×</button>
                        </span>
                      );
                    })}
                  </div>
                )}
                <div className="row gap-8 wrap">
                  <button type="button" className="btn btn-sm" onClick={() => setClipPickerOpen(true)} disabled={clipScanning || !canWrite}><Film size={14} />Add video clips</button>
                  {clipIds.length > 0 && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setClipIds([])} disabled={clipScanning || !canWrite}>Clear</button>}
                </div>
                <button type="button" className="btn btn-soft btn-block" onClick={autoEditFromClips} disabled={clipScanning || !canWrite || !clipIds.length || !audioAsset}>
                  {clipScanning ? <Spinner size={15} /> : <Wand2 size={15} />}
                  {clipScanning ? 'Scanning clips for best moments…' : 'Auto edit from clips'}
                </button>
                {autoEditNote && <span className="field-hint">{autoEditNote}</span>}
                <span className="field-hint">
                  {mode === 'amv' ? 'Upload anime or AMV clips' : 'Upload gameplay or GMV clips'} and press Auto edit from clips. MODUS scores each clip locally (loudness, loudness jumps, speech, scene cuts), picks the strongest moments, rearranges them to match the song energy and beats, and uses every source segment once — no repeated footage. Video clips are optional: without them, use Generate storyboard with stills and images.
                </span>
              </div>
            )}

            <button type="button" className="btn btn-primary btn-lg btn-block" onClick={generateStoryboard} disabled={generatingBoard || !canWrite || clipScanning}>
              {generatingBoard ? <Spinner size={17} /> : <Sparkles size={17} />}
              {generatingBoard ? 'Building storyboard…' : scenes.length ? 'Regenerate storyboard' : 'Generate storyboard'}
            </button>
            <span className="field-hint">Generate storyboard builds still scenes from your prompts and images, fitted to the video length and beat grid (when beat sync is on). No finished media is claimed here — stills render only when you press Generate still or Assemble.</span>
          </aside>

          {/* ---------------- Center: beat panel + storyboard ---------------- */}
          <main className="col gap-14" style={{ minWidth: 0 }}>
            <div className="studio-panel mv-beat-panel">
              <div className="row between gap-10 wrap">
                <div className="studio-panel-title"><span><Layers size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Beat timeline</span></div>
                <div className="row gap-6 wrap">
                  {analyzing ? <Badge tone="blue"><Spinner size={11} />ANALYZING</Badge> : analysis ? (
                    <>
                      <Badge tone="green">{analysis.bpm} BPM {analysis.bpm !== analysis.autoBpm ? '(MANUAL)' : '(AUTO)'}</Badge>
                      <Badge>{analysis.beats.length} BEATS</Badge>
                      {beatOffsetMs !== 0 && <Badge tone="amber">OFFSET {beatOffsetMs > 0 ? '+' : ''}{beatOffsetMs} ms</Badge>}
                    </>
                  ) : <Badge>NO SONG ANALYZED</Badge>}
                  <Badge tone="amber">CUTS</Badge>
                </div>
              </div>
              <div className="mv-wave-wrap">
                <canvas ref={waveformRef} width={760} height={168} className="mv-wave-canvas" />
              </div>
              <div className="mvx-offset-row">
                <div className="row gap-6 wrap" style={{ alignItems: 'center' }}>
                  <span className="mono-small">BEAT OFFSET</span>
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setBeatOffset(beatOffsetMs - 10)} disabled={!analysis || !canWrite || beatOffsetMs <= -250} title="Move the beat grid 10 ms earlier">−10 ms</button>
                  <input type="range" className="mvx-offset-range" min={-250} max={250} step={5} value={beatOffsetMs} onChange={(e) => setBeatOffset(Number(e.target.value))} disabled={!analysis || !canWrite} aria-label="Beat grid offset in milliseconds" />
                  <button type="button" className="btn btn-sm btn-ghost" onClick={() => setBeatOffset(beatOffsetMs + 10)} disabled={!analysis || !canWrite || beatOffsetMs >= 250} title="Move the beat grid 10 ms later">+10 ms</button>
                  <span className="mono-small mvx-offset-val">{beatOffsetMs > 0 ? '+' : ''}{beatOffsetMs} ms</span>
                  {beatOffsetMs !== 0 && <button type="button" className="btn btn-sm btn-ghost" onClick={() => setBeatOffset(0)} disabled={!canWrite} title="Reset the beat offset to 0 ms"><RefreshCw size={12} />Reset</button>}
                </div>
                <span className="field-hint">Shift the beat grid earlier or later in 5 ms steps. Beat markers, beat-synced cuts and Auto edit use the offset. With manual scene durations, press Re-sync to beats to apply it.</span>
              </div>
              {analyzeError && (
                <div className="inline-error"><AlertTriangle size={14} /><span>{analyzeError}</span></div>
              )}
              {analysis ? (
                <div className="row between gap-10 wrap">
                  <div className="mv-sections">
                    {analysis.sections.map((s, i) => (
                      <span key={`${s.name}-${i}`} className={`mv-section-chip mood-${s.name.toLowerCase()}`} title={`${fmtTime(s.start)} – ${fmtTime(s.end)}`}>
                        <strong>{s.name}</strong><span>{fmtTime(s.start)}–{fmtTime(s.end)}</span>
                      </span>
                    ))}
                  </div>
                  <div className="row gap-6 wrap">
                    <span className="mono-small">Faint lines = beats</span>
                    <span className="mono-small">·</span>
                    <span className="mono-small" style={{ color: '#ffb347' }}>Amber = scene cuts</span>
                  </div>
                </div>
              ) : (
                <div className="muted fs-12 lh-16">Pick a song in the right panel. MODUS decodes it in your browser, detects BPM and beats, maps drops and breakdowns, then snaps storyboard cuts to the beat grid. Everything runs locally in the Web Audio engine.</div>
              )}
              {timingManual && (
                <div className="row between gap-8 wrap mv-manual-note">
                  <span className="fs-12 warn-text"><AlertTriangle size={13} style={{ verticalAlign: '-2px', marginRight: 5 }} />Manual scene durations override beat sync.</span>
                  <button type="button" className="btn btn-sm btn-soft" onClick={resyncScenes}><RefreshCw size={13} />Re-sync to beats</button>
                </div>
              )}
            </div>

            {resultAsset && (
              <div ref={resultRef} className="studio-panel mv-result">
                <div className="row between gap-10 wrap">
                  <div className="studio-panel-title"><span><CheckCircle2 size={16} className="accent" style={{ verticalAlign: '-3px', marginRight: 6 }} />Master ready</span></div>
                  <Badge tone="green" dot>RENDERED</Badge>
                </div>
                <video key={resultAsset.id} className="video-frame" controls src={resultAsset.fileUrl} poster={resultAsset.thumbUrl} />
                <div className="row between gap-10 wrap">
                  <div style={{ minWidth: 180 }} className="grow">
                    <div className="fs-13 fw-600 truncate">{resultAsset.name}</div>
                    <div className="mono-small mt-4">
                      {resultAsset.meta?.width || '—'}×{resultAsset.meta?.height || '—'} · {fmtTime(resultAsset.meta?.duration || 0)} · {formatBytes(resultAsset.size)} · {resultAsset.meta?.engine || 'Music Video Assembler'} · {timeAgo(resultAsset.created_at)}
                    </div>
                  </div>
                  <div className="row gap-8 wrap">
                    <a className="btn btn-soft" href={`/api/assets/${resultAsset.id}/download`}><Download size={15} />Download</a>
                    <button type="button" className="btn btn-primary" onClick={() => sendToEditor(resultAsset)} disabled={!canWrite}><Film size={15} />Open in Video Editor<ArrowRight size={14} /></button>
                    {projectId && <button type="button" className="btn btn-ghost" onClick={() => useAsCover(resultAsset)} title="Use this render as the project cover"><ImageIcon size={15} />Set as cover</button>}
                  </div>
                </div>
              </div>
            )}

            <div className="row between gap-10 wrap">
              <div>
                <div className="section-title"><Disc3 size={17} className="accent" />Storyboard <span className="muted fw-500 fs-13">· {scenes.length} scene{scenes.length === 1 ? '' : 's'}{lockedCount ? ` · ${lockedCount} locked` : ''}{sceneFilter !== 'all' ? ` · ${visibleScenes.length} shown` : ''}</span></div>
                <div className="muted fs-12 mt-4">Select a scene in the timeline strip to split, lock or nudge it. Edit prompts, swap images or clip cuts, and fine-tune timing. Cut markers show as amber lines on the waveform.</div>
              </div>
              <div className="row gap-8 wrap">
                {analysis && scenes.length > 0 && <button type="button" className="btn btn-sm btn-soft" onClick={resyncScenes} disabled={!canWrite}><RefreshCw size={13} />Re-sync to beats</button>}
                <button type="button" className="btn btn-sm" onClick={addScene} disabled={!canWrite || scenes.length >= 14}><Plus size={14} />Add scene</button>
              </div>
            </div>

            {scenes.length > 0 && (
              <div className="studio-panel mvx-pro-panel">
                <div className="row between gap-8 wrap">
                  <div className="row gap-8 wrap" style={{ alignItems: 'center' }}>
                    <span className="mono-small">SCENE TIMELINE</span>
                    <span className="mono-small dim">Click to select · Alt+↑/↓ moves selected · [ / ] selects prev/next</span>
                  </div>
                  <div className="row gap-6 wrap">
                    <select className="select input-sm mvx-filter" value={sceneFilter} onChange={(e) => setSceneFilter(e.target.value)} aria-label="Filter scenes by source">
                      <option value="all">All sources</option>
                      <option value="stills">Stills only</option>
                      <option value="clips">All clip cuts</option>
                      {clipSourceOptions.map((id) => <option key={id} value={`clip:${id}`}>{assetById(id)?.name || 'Clip'}</option>)}
                    </select>
                    <button type="button" className="btn btn-sm" onClick={sortScenesByScore} disabled={!canWrite || !scenes.some((s) => !s.locked && typeof s.score === 'number')} title="Sort unlocked scenes by highlight score. Locked scenes keep their positions."><ArrowDown size={13} />Sort by score</button>
                    {lockedCount > 0 && <button type="button" className="btn btn-sm btn-soft" onClick={clearLocks} disabled={!canWrite}><LockOpen size={13} />Unlock all ({lockedCount})</button>}
                  </div>
                </div>
                <div className="mvx-strip" role="listbox" aria-label="Scene timeline" aria-orientation="horizontal">
                  {scenes.map((s, i) => {
                    const isClip = s.kind === 'video';
                    const slotStart = cutPoints[i] ?? 0;
                    const slotEnd = cutPoints[i + 1] ?? slotStart + s.duration;
                    const energy = analysis ? slotEnergyAt(analysis, slotStart, slotEnd) : 0;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        role="option"
                        aria-selected={selectedSceneId === s.id}
                        className={`mvx-clip ${selectedSceneId === s.id ? 'selected' : ''} ${isClip ? 'is-clip' : 'is-still'} ${s.locked ? 'is-locked' : ''}`}
                        style={{ flexGrow: Math.max(0.25, s.duration), flexBasis: 0 }}
                        onClick={() => selectScene(s.id)}
                        title={`Scene ${i + 1}: ${s.title} · ${s.duration.toFixed(2)} s${s.locked ? ' · locked' : ''}${analysis ? ` · energy ${Math.round(energy * 100)}%` : ''}`}
                      >
                        <span className="mvx-clip-head"><span>SC {String(i + 1).padStart(2, '0')}</span>{s.locked && <Lock size={10} />}</span>
                        <span className="mvx-clip-name">{s.title}</span>
                        <span className="mvx-clip-foot">{isClip ? 'CLIP' : 'STILL'} · {s.duration.toFixed(2)} s</span>
                        {analysis && <span className="mvx-energy" aria-hidden="true"><i style={{ width: `${Math.round(energy * 100)}%` }} /></span>}
                      </button>
                    );
                  })}
                </div>
                {selectedScene && (
                  <div className="mvx-selected-bar">
                    <div className="row gap-8 wrap" style={{ alignItems: 'center' }}>
                      <Badge tone={selectedScene.locked ? 'amber' : 'neutral'}>SCENE {String(selectedIndex + 1).padStart(2, '0')} SELECTED</Badge>
                      <span className="fs-12 muted truncate" style={{ maxWidth: 260 }}>{selectedScene.title}</span>
                      {selectedScene.locked && <span className="mono-small"><Lock size={11} style={{ verticalAlign: '-1px' }} /> LOCKED</span>}
                    </div>
                    <div className="row gap-6 wrap" style={{ alignItems: 'center' }}>
                      <label className="row gap-6" style={{ alignItems: 'center' }}>
                        <span className="mono-small">SPLIT AT</span>
                        <input
                          className="input input-sm mvx-split-input"
                          type="number"
                          min={selectedScene.kind === 'video' ? 0.2 : 0.5}
                          max={Math.max(0.2, selectedScene.duration - (selectedScene.kind === 'video' ? 0.2 : 0.5))}
                          step={0.1}
                          value={splitAt}
                          onChange={(e) => setSplitAt(e.target.value)}
                          disabled={!canWrite || selectedScene.locked}
                          aria-label="Split point in seconds from the scene start"
                        />
                        <span className="mono-small">s</span>
                      </label>
                      <button
                        type="button"
                        className="btn btn-sm btn-soft"
                        onClick={splitSelectedScene}
                        disabled={!canWrite || selectedScene.locked || selectedScene.duration < (selectedScene.kind === 'video' ? 0.4 : 1.0)}
                        title={selectedScene.locked ? 'Unlock the scene before splitting it' : 'Split the selected scene into two scenes at this point'}
                      ><Scissors size={13} />Split scene</button>
                    </div>
                  </div>
                )}
                {lockedCount > 0 && (
                  <span className="field-hint">{lockedCount} locked scene{lockedCount === 1 ? '' : 's'} keep their content, position and timing during Regenerate storyboard, Auto edit from clips, Re-sync to beats and Sort by score. Unlocked scenes share the remaining song time evenly.</span>
                )}
              </div>
            )}

            {scenes.length === 0 ? (
              <EmptyState
                icon={<Disc3 size={24} />}
                title="No storyboard yet"
                text="Set a title, choose a format and pick your song. Then press Generate storyboard for still scenes. For AMV or GMV, you can also add video clips in the left panel and press Auto edit from clips: MODUS picks the strongest moments, arranges them to the song and renders the cut without reusing footage."
                action={<button type="button" className="btn btn-primary" onClick={generateStoryboard} disabled={generatingBoard || !canWrite}>{generatingBoard ? <Spinner size={15} /> : <Sparkles size={15} />}Generate storyboard</button>}
              />
            ) : (
              <div className="mv-scenes">
                {visibleScenes.length === 0 && (
                  <div className="mvx-filter-empty">
                    <span>No scenes match this source filter.</span>
                    <button type="button" className="btn btn-sm" onClick={() => setSceneFilter('all')}>Show all scenes</button>
                  </div>
                )}
                {visibleScenes.map(({ scene, index: i }) => {
                  const isClip = scene.kind === 'video';
                  const clipAsset = isClip ? assetById(scene.videoAssetId) : null;
                  const sceneAsset = isClip ? clipAsset : assetById(scene.assetId);
                  const busy = Boolean(stillBusy[scene.id]);
                  const clipDur = Number(clipAsset?.meta?.duration) || 0;
                  const locked = Boolean(scene.locked);
                  return (
                    <article
                      key={scene.id}
                      id={`mv-scene-${scene.id}`}
                      className={`mv-scene ${isClip ? 'mv-scene-clipcard' : ''} ${selectedSceneId === scene.id ? 'mvx-selected' : ''} ${locked ? 'mvx-locked' : ''}`}
                      onClick={() => setSelectedSceneId(scene.id)}
                    >
                      <div className="mv-scene-media" style={aspectStyle}>
                        {sceneAsset ? (
                          <img src={sceneAsset.thumbUrl} alt={scene.title} loading="lazy" />
                        ) : (
                          <div className="mv-scene-placeholder">
                            {isClip ? <Film size={20} /> : <Sparkles size={20} />}
                            <span>{isClip ? 'Clip asset missing' : 'Procedural still at render'}</span>
                          </div>
                        )}
                        <span className="mv-scene-index">SCENE {String(i + 1).padStart(2, '0')}</span>
                        {isClip && <span className="mv-scene-clip">CLIP · {fmtTime(scene.start || 0)}</span>}
                        <span className="mv-scene-mood">{scene.mood || 'scene'}</span>
                        <span className="mv-scene-dur">{scene.duration.toFixed(2)}s</span>
                        {busy && <div className="mv-scene-busy"><Spinner size={18} /><span>Rendering still…</span></div>}
                      </div>
                      <div className="mv-scene-body">
                        <input className="input input-sm" value={scene.title} onChange={(e) => updateScene(scene.id, { title: e.target.value })} placeholder="Scene title" disabled={!canWrite || locked} />
                        {locked && <span className="mvx-lock-note"><Lock size={11} /> Locked: unlock to edit, move, split, delete or change timing.</span>}
                        {isClip ? (
                          <>
                            <div className="mv-scene-src">
                              <div className="row between gap-6">
                                <span className="mono-small">SOURCE CLIP</span>
                                {typeof scene.score === 'number' && <span className="mv-scene-score">{Math.round(scene.score)}/100</span>}
                              </div>
                              <div className="fs-12 fw-550 truncate" title={clipAsset?.name || ''}>{clipAsset?.name || 'Clip not in the library list'}</div>
                              <div className="mono-small">{fmtTime(scene.start || 0)} → {fmtTime((scene.start || 0) + scene.duration)}{clipDur > 0 ? ` · clip ${fmtTime(clipDur)}` : ''}</div>
                            </div>
                            <span className="field-hint">This source range is used once. Reorder with the arrows; DUR trims the cut.</span>
                          </>
                        ) : (
                          <>
                            <textarea className="textarea mv-scene-prompt" rows={4} value={scene.prompt} onChange={(e) => updateScene(scene.id, { prompt: e.target.value })} placeholder="Describe this scene's visual…" disabled={!canWrite || locked} />
                            <div className="form-grid" style={{ gap: 8 }}>
                              <label className="field">
                                <span className="label">STYLE</span>
                                <select className="select input-sm" value={scene.style} onChange={(e) => updateScene(scene.id, { style: e.target.value })} disabled={!canWrite || locked}>
                                  {STYLES.map((s) => <option key={s} value={s}>{s}</option>)}
                                </select>
                              </label>
                              <label className="field">
                                <span className="label">CAMERA MOTION</span>
                                <select className="select input-sm" value={scene.motion} onChange={(e) => updateScene(scene.id, { motion: e.target.value as Motion })} disabled={!canWrite || locked}>
                                  {MOTIONS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                                </select>
                              </label>
                            </div>
                            <div className="row gap-6 wrap">
                              <button type="button" className="btn btn-sm btn-soft" onClick={() => generateStill(scene.id)} disabled={busy || !canWrite || locked}>
                                {busy ? <Spinner size={13} /> : <Sparkles size={13} />}{scene.assetId ? 'Regenerate still' : 'Generate still'}
                              </button>
                              <button type="button" className="btn btn-sm" onClick={() => setScenePickerId(scene.id)} disabled={!canWrite || locked}><ImageIcon size={13} />{scene.assetId ? 'Change image' : 'Choose image'}</button>
                              {scene.assetId && <button type="button" className="btn btn-sm btn-ghost" onClick={() => updateScene(scene.id, { assetId: null })} disabled={!canWrite || locked}><X size={13} />Use procedural</button>}
                            </div>
                          </>
                        )}
                        <div className="row between gap-6 mv-scene-foot">
                          <div className="row gap-2">
                            <button type="button" className="btn btn-sm btn-ghost btn-icon" disabled={i === 0 || !canWrite || locked || Boolean(scenes[i - 1]?.locked)} onClick={() => moveScene(i, -1)} title={locked || scenes[i - 1]?.locked ? 'Unlock locked scenes to reorder' : 'Move earlier'}><ArrowUp size={13} /></button>
                            <button type="button" className="btn btn-sm btn-ghost btn-icon" disabled={i === scenes.length - 1 || !canWrite || locked || Boolean(scenes[i + 1]?.locked)} onClick={() => moveScene(i, 1)} title={locked || scenes[i + 1]?.locked ? 'Unlock locked scenes to reorder' : 'Move later'}><ArrowDown size={13} /></button>
                            <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => duplicateScene(i)} disabled={!canWrite || isClip || locked} title={locked ? 'Unlock the scene before duplicating it' : isClip ? 'Clip segments are used once and are not duplicated' : 'Duplicate scene'}><Copy size={13} /></button>
                            <button
                              type="button"
                              className={`btn btn-sm btn-ghost btn-icon ${locked ? 'mvx-lock-on' : ''}`}
                              onClick={() => toggleSceneLock(scene.id)}
                              disabled={!canWrite}
                              aria-label={locked ? `Unlock scene ${i + 1}` : `Lock scene ${i + 1}`}
                              aria-pressed={locked}
                              title={locked ? 'Unlock scene (allows editing, moving, split and automatic timing changes)' : 'Lock scene (keeps content, position and timing during auto edit, re-sync, split and sort)'}
                            >{locked ? <Lock size={13} /> : <LockOpen size={13} />}</button>
                          </div>
                          <label className="row gap-6">
                            <span className="mono-small">DUR</span>
                            <input className="input input-sm" style={{ width: 66 }} type="number" min={isClip ? 0.2 : 0.5} step={0.1} value={Number(scene.duration.toFixed(2))} onChange={(e) => setSceneDuration(scene.id, Number(e.target.value))} disabled={!canWrite || locked} aria-label="Scene duration in seconds" />
                            <span className="mono-small">s</span>
                          </label>
                          <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => removeScene(scene.id)} disabled={!canWrite || locked} title={locked ? 'Unlock the scene before removing it' : 'Remove scene'}><Trash2 size={13} /></button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            <InfoNote tone="neutral" icon={<Info size={15} />}>
              <strong>Rights + engine note.</strong> Use only music, footage and images that you own, have permission to use, or that are properly licensed. Beat analysis runs locally with the Web Audio API. AMV and GMV clip auto edits scan loudness, loudness jumps, speech activity and scene cuts with FFmpeg signals (no AI model), pick the strongest distinct moments, arrange them on the song's beat grid and never reuse a source range. Scenes without an assigned image are rendered as original stills by the local procedural engine (not diffusion). Diffusion video models are optional and not installed.
            </InfoNote>
          </main>

          {/* ---------------- Right: song, lyrics, render ---------------- */}
          <aside className="col gap-14 mv-right">
            <div className="studio-panel">
              <div className="studio-panel-title"><span><Music size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Song + beat analysis</span><span className="eyebrow">STEP 2</span></div>
              {audioAsset ? (
                <>
                  <div className="mv-audio-card">
                    <div className="row gap-10">
                      <AssetThumb asset={audioAsset} className="mv-audio-thumb" />
                      <div className="grow" style={{ minWidth: 0 }}>
                        <div className="fs-12 fw-550 truncate" title={selectedAudioName}>{selectedAudioName}</div>
                        <div className="mono-small mt-4">{fmtTime(audioAsset.meta?.duration || analysis?.duration || 0)} · {formatBytes(audioAsset.size)} · {audioAsset.ext?.toUpperCase()}</div>
                      </div>
                    </div>
                    <audio
                      key={audioAsset.id}
                      controls
                      preload="metadata"
                      src={audioAsset.fileUrl}
                      className="mv-audio"
                      data-np-title={selectedAudioName}
                      data-np-source="Music Video Studio"
                      data-np-kind="Song preview"
                    />
                  </div>
                  <div className="row gap-8 wrap">
                    <button type="button" className="btn btn-sm" onClick={() => setAudioPickerOpen(true)} disabled={analyzing}><RefreshCw size={13} />Change song</button>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => analyzeSong(audioAsset)} disabled={analyzing}>{analyzing ? <Spinner size={13} /> : <Sparkles size={13} />}Analyze again</button>
                  </div>
                  <div className="mv-bpm-row">
                    <label className="field grow">
                      <span className="label">BPM (AUTO / MANUAL)</span>
                      <input className="input mono" type="number" min={40} max={220} step={0.5} value={bpmInput} onChange={(e) => setBpmInput(e.target.value)} placeholder="Auto" />
                    </label>
                    <button type="button" className="btn btn-soft" onClick={applyManualBpm} disabled={analyzing || !rawRef.current || !canWrite} title="Rebuild the beat grid at this BPM and re-sync scenes"><RefreshCw size={14} />Apply BPM</button>
                  </div>
                  {analysis && (
                    <div className="mv-analysis-stats">
                      <div><span className="mono-small">LENGTH</span><strong>{fmtTime(analysis.duration)}</strong></div>
                      <div><span className="mono-small">BEATS</span><strong>{analysis.beats.length}</strong></div>
                      <div><span className="mono-small">SECTIONS</span><strong>{analysis.sections.length}</strong></div>
                    </div>
                  )}
                  {analyzing && <div className="row gap-8 muted fs-12"><Spinner size={14} />Reading waveform, beats, drops and breakdowns…</div>}
                  {analyzeError && (
                    <div className="inline-error"><AlertTriangle size={14} /><span>{analyzeError}</span></div>
                  )}
                </>
              ) : (
                <div className="col gap-10">
                  <div className="muted fs-12 lh-16">Choose an audio asset or upload your own song. MODUS reads BPM, beat positions, energy sections and cut points locally — no audio leaves this computer.</div>
                  <button type="button" className="btn btn-soft btn-block" onClick={() => setAudioPickerOpen(true)} disabled={!canWrite}><Music size={15} />Choose or upload song</button>
                </div>
              )}
            </div>

            <div className="studio-panel">
              <div className="studio-panel-title"><span><Disc3 size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Lyrics + on-screen text</span><span className="eyebrow">OPTIONAL</span></div>
              <textarea
                className="textarea mv-lyrics"
                rows={6}
                value={lyricsText}
                onChange={(e) => setLyricsText(e.target.value)}
                placeholder={'One line per lyric cue…\nThe signal came from beyond the ruins\nWe followed it into the amber dust'}
                disabled={!canWrite}
              />
              <div className="row between gap-8 wrap">
                <span className="mono-small">{parsedLyrics.length} cue{parsedLyrics.length === 1 ? '' : 's'} · auto-timed across {fmtTime(audioDuration || totalEstimate)}</span>
                {parsedLyrics.length > 0 && <span className="badge badge-amber">KARAOKE WORDS</span>}
              </div>
              <span className="field-hint">Lyric mode shows bold karaoke-style cues on the beat. Lines also overlay in other modes if entered. Cues are distributed by line length across the song length; edit timings later in Caption Studio.</span>
            </div>

            <div className="studio-panel mv-assemble">
              <div className="studio-panel-title"><span><Film size={15} style={{ verticalAlign: '-2px', marginRight: 6, color: 'var(--accent)' }} />Assemble music video</span><span className="eyebrow">STEP 3</span></div>
              <RangeField label="CROSSFADE LENGTH" value={transition} min={0.2} max={0.8} step={0.05} suffix="s" onChange={changeTransition} disabled={isRendering} />
              <div className="kv"><span>Song</span><span>{audioAsset ? 'Ready' : 'Missing'}</span></div>
              <div className="kv"><span>Scenes</span><span>{scenes.length || 'None'}{clipSceneCount > 0 ? ` · ${clipSceneCount} clip cut${clipSceneCount === 1 ? '' : 's'}, no reuse` : ''}</span></div>
              <div className="kv"><span>Length</span><span>{lengthMode === 'limit' ? `Up to ${fmtTime(targetLen)}${audioDuration > targetLen ? ` of ${fmtTime(audioDuration)}` : ''}` : `Full song${audioDuration ? ` · ${fmtTime(audioDuration)}` : ''}`}</span></div>
              <div className="kv"><span>Beat sync</span><span>{beatSync ? (analysis ? (timingManual ? 'Manual durations' : `${analysis.bpm} BPM grid${beatOffsetMs !== 0 ? ` · ${beatOffsetMs > 0 ? '+' : ''}${beatOffsetMs} ms offset` : ''}`) : 'On (no analysis yet)') : 'Off (even cuts)'}</span></div>
              {lockedCount > 0 && <div className="kv"><span>Scene locks</span><span>{lockedCount} locked · content, position and timing kept</span></div>}
              <div className="kv"><span>Output</span><span>{aspectDims.w}×{aspectDims.h} · ~{fmtTime(totalEstimate || effectiveTarget || audioDuration)}</span></div>
              <div className="kv"><span>Renderer</span><span>FFmpeg Music Video Assembler (local)</span></div>

              {isRendering && (
                <div className="mv-job">
                  <div className="row between gap-8">
                    <span className="fs-12 fw-500">{job?.status === 'queued' ? 'Queued for render…' : 'Assembling scenes, beats and audio…'}</span>
                    <span className="mono-small">{Math.round(job?.progress || 0)}%</span>
                  </div>
                  <ProgressBar value={job?.progress || 0} />
                  <span className="mono-small">FFmpeg builds each scene (camera motion on stills, beat cuts on clips), blends still transitions and muxes your song. Keep this tab open while it renders.</span>
                </div>
              )}
              {renderError && <div className="inline-error"><AlertTriangle size={14} /><span>{renderError}</span></div>}

              <button type="button" className="btn btn-primary btn-lg btn-block" onClick={assemble} disabled={isRendering || !canWrite || !audioAsset || scenes.length === 0}>
                {isRendering ? <Spinner size={17} /> : <Film size={17} />}
                {isRendering ? 'Rendering music video…' : resultAsset ? 'Render again' : 'Assemble music video'}
              </button>
              {!audioAsset || scenes.length === 0 ? (
                <span className="field-hint">{!audioAsset ? 'Add a song first. ' : ''}{scenes.length === 0 ? 'Generate a storyboard or run Auto edit from clips first.' : ''}</span>
              ) : (
                <span className="field-hint">Clip scenes are cut from your source clips once each (hard cuts); still scenes without an image are rendered procedurally during assembly. The render is saved as a new MP4 asset in the project library.</span>
              )}
              {resultAsset && <div className="inline-success"><CheckCircle2 size={14} /><span>Last render: {resultAsset.name} ({fmtTime(resultAsset.meta?.duration || 0)})</span></div>}
            </div>
          </aside>
        </div>
      )}

      <AssetPicker
        open={refPickerOpen}
        onClose={() => setRefPickerOpen(false)}
        onPick={(picked) => setRefIds((prev) => Array.from(new Set([...prev, ...picked.map((p) => p.id)])))}
        kinds={['image']}
        multiple
        title="Add storyboard reference images"
        projectId={projectId}
      />
      <AssetPicker
        open={audioPickerOpen}
        onClose={() => setAudioPickerOpen(false)}
        onPick={(picked) => { if (picked[0]) chooseAudio(picked[0]); }}
        kinds={['audio']}
        title="Choose or upload your song"
        projectId={projectId}
      />
      <AssetPicker
        open={Boolean(scenePickerId)}
        onClose={() => setScenePickerId(null)}
        onPick={(picked) => {
          const id = scenePickerId;
          setScenePickerId(null);
          if (!id || !picked[0]) return;
          const asset = picked[0];
          setAssetsList((prev) => (prev.some((x) => x.id === asset.id) ? prev : [asset, ...prev]));
          applyScenes(scenesRef.current.map((s) => (s.id === id ? { ...s, assetId: asset.id } : s)));
        }}
        kinds={['image']}
        title="Choose an image for this scene"
        projectId={projectId}
      />
      <AssetPicker
        open={clipPickerOpen}
        onClose={() => setClipPickerOpen(false)}
        onPick={(picked) => {
          setClipIds((prev) => Array.from(new Set([...prev, ...picked.map((p) => p.id)])).slice(0, MAX_SOURCE_CLIPS));
          setAssetsList((prev) => [...picked.filter((p) => !prev.some((x) => x.id === p.id)), ...prev]);
        }}
        kinds={['video']}
        multiple
        title={mode === 'gmv' ? 'Add GMV video clips' : 'Add AMV video clips'}
        projectId={projectId}
      />
    </div>
  );
}
