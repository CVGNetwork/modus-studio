// MODUS Music Studio — Synth Lab engine.
// A real Web Audio subtractive/hybrid synthesizer shared by live keyboard
// playback and offline WAV rendering: 3 oscillators + sub + noise, resonant
// filter with envelope, amp envelope, LFO, drive, unison, glide, arpeggiator,
// 12 presets, and offline loop rendering.

import { encodeWav, mtof } from './music';

export type SynthWave = 'sine' | 'triangle' | 'sawtooth' | 'square' | 'pulse' | 'noise';
export type SynthOsc = { on: boolean; wave: SynthWave; octave: number; semitone: number; detune: number; level: number };
export type SynthLfoWave = 'sine' | 'triangle' | 'square' | 'sawtooth';
export type SynthLfoTarget = 'off' | 'pitch' | 'filter' | 'amp';
export type SynthArpPattern = 'up' | 'down' | 'updown' | 'random';

export type SynthPreset = {
  id: string;
  name: string;
  category: string;
  osc: [SynthOsc, SynthOsc, SynthOsc];
  sub: { on: boolean; wave: 'sine' | 'triangle' | 'square'; octave: number; level: number };
  noise: { on: boolean; level: number };
  unison: { voices: number; spread: number };
  glide: number;
  drive: number;
  volume: number;
  polyphony: number;
  filter: { type: 'lowpass' | 'bandpass' | 'highpass'; cutoff: number; resonance: number; envAmount: number; keytrack: number };
  filterEnv: { a: number; d: number; s: number; r: number };
  ampEnv: { a: number; d: number; s: number; r: number };
  lfo: { wave: SynthLfoWave; rate: number; depth: number; target: SynthLfoTarget };
  arp: { on: boolean; pattern: SynthArpPattern; rate: number; octaves: number; gate: number; hold: boolean };
};

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

function osc(wave: SynthWave, octave: number, semitone: number, detune: number, level: number, on = true): SynthOsc {
  return { on, wave, octave, semitone, detune, level };
}

function preset(p: Partial<SynthPreset> & { id: string; name: string }): SynthPreset {
  const base: SynthPreset = {
    id: p.id,
    name: p.name,
    category: p.category || 'User',
    osc: p.osc || [osc('sawtooth', 0, 0, 0, 0.8), osc('sawtooth', 0, 0, 7, 0.5), osc('square', -1, 0, 0, 0.4, false)],
    sub: p.sub || { on: false, wave: 'triangle', octave: -1, level: 0.5 },
    noise: p.noise || { on: false, level: 0.06 },
    unison: p.unison || { voices: 1, spread: 8 },
    glide: p.glide ?? 0,
    drive: p.drive ?? 0.1,
    volume: p.volume ?? 0.55,
    polyphony: p.polyphony ?? 8,
    filter: p.filter || { type: 'lowpass', cutoff: 3200, resonance: 4, envAmount: 30, keytrack: 50 },
    filterEnv: p.filterEnv || { a: 0.005, d: 0.3, s: 0.5, r: 0.3 },
    ampEnv: p.ampEnv || { a: 0.006, d: 0.25, s: 0.75, r: 0.3 },
    lfo: p.lfo || { wave: 'sine', rate: 5, depth: 0, target: 'off' },
    arp: p.arp || { on: false, pattern: 'up', rate: 8, octaves: 1, gate: 0.6, hold: false },
  };
  return base;
}

export const SYNTH_PRESETS: SynthPreset[] = [
  preset({
    id: 'init-saw', name: 'Init Saw', category: 'Basic',
    osc: [osc('sawtooth', 0, 0, 0, 0.8), osc('sawtooth', 0, 0, 7, 0.5), osc('square', 0, 0, 0, 0.35, false)],
    unison: { voices: 2, spread: 8 }, drive: 0.1, volume: 0.5,
    filter: { type: 'lowpass', cutoff: 3200, resonance: 4, envAmount: 30, keytrack: 50 },
    filterEnv: { a: 0.005, d: 0.3, s: 0.5, r: 0.3 }, ampEnv: { a: 0.006, d: 0.25, s: 0.75, r: 0.3 }, polyphony: 8,
  }),
  preset({
    id: 'fat-bass', name: 'Fat Bass', category: 'Bass',
    osc: [osc('sawtooth', -1, 0, 0, 0.8), osc('square', -1, 0, 6, 0.6), osc('sine', -2, 0, 0, 0.55)],
    sub: { on: true, wave: 'triangle', octave: -1, level: 0.6 },
    unison: { voices: 2, spread: 6 }, glide: 0.02, drive: 0.35, volume: 0.58, polyphony: 4,
    filter: { type: 'lowpass', cutoff: 900, resonance: 6, envAmount: 55, keytrack: 30 },
    filterEnv: { a: 0.002, d: 0.25, s: 0.25, r: 0.15 }, ampEnv: { a: 0.004, d: 0.35, s: 0.7, r: 0.12 },
  }),
  preset({
    id: 'acid-line', name: 'Acid Line', category: 'Bass',
    osc: [osc('sawtooth', -1, 0, 0, 0.9), osc('square', 0, 0, 0, 0.3, false), osc('sawtooth', 0, 0, 0, 0.3, false)],
    glide: 0.04, drive: 0.5, volume: 0.52, polyphony: 2,
    filter: { type: 'lowpass', cutoff: 1200, resonance: 16, envAmount: 75, keytrack: 20 },
    filterEnv: { a: 0.002, d: 0.22, s: 0.08, r: 0.08 }, ampEnv: { a: 0.002, d: 0.2, s: 0.8, r: 0.06 },
    arp: { on: true, pattern: 'updown', rate: 8, octaves: 1, gate: 0.55, hold: false },
  }),
  preset({
    id: 'warm-pad', name: 'Warm Pad', category: 'Pad',
    osc: [osc('sawtooth', 0, 0, -6, 0.6), osc('sawtooth', 0, 0, 6, 0.6), osc('triangle', 1, 0, 0, 0.35)],
    noise: { on: true, level: 0.04 }, unison: { voices: 3, spread: 14 }, drive: 0.08, volume: 0.42, polyphony: 8,
    filter: { type: 'lowpass', cutoff: 1800, resonance: 2, envAmount: 20, keytrack: 30 },
    filterEnv: { a: 0.6, d: 1.2, s: 0.7, r: 1.2 }, ampEnv: { a: 0.7, d: 0.8, s: 0.85, r: 1.4 },
    lfo: { wave: 'sine', rate: 0.35, depth: 0.25, target: 'filter' },
  }),
  preset({
    id: 'neon-lead', name: 'Neon Lead', category: 'Lead',
    osc: [osc('sawtooth', 0, 0, 0, 0.75), osc('square', 0, 0, 9, 0.45), osc('sawtooth', 1, 0, -9, 0.3)],
    unison: { voices: 3, spread: 10 }, glide: 0.06, drive: 0.2, volume: 0.48, polyphony: 6,
    filter: { type: 'lowpass', cutoff: 4200, resonance: 6, envAmount: 35, keytrack: 60 },
    filterEnv: { a: 0.004, d: 0.4, s: 0.6, r: 0.3 }, ampEnv: { a: 0.006, d: 0.25, s: 0.8, r: 0.3 },
    lfo: { wave: 'sine', rate: 5.2, depth: 0.08, target: 'pitch' },
  }),
  preset({
    id: 'pluck', name: 'Pluck', category: 'Keys',
    osc: [osc('sawtooth', 0, 0, 0, 0.8), osc('triangle', 1, 0, 0, 0.4), osc('square', 0, 0, 0, 0.3, false)],
    unison: { voices: 2, spread: 6 }, drive: 0.12, volume: 0.55, polyphony: 8,
    filter: { type: 'lowpass', cutoff: 2600, resonance: 5, envAmount: 60, keytrack: 45 },
    filterEnv: { a: 0.001, d: 0.16, s: 0.0, r: 0.12 }, ampEnv: { a: 0.002, d: 0.22, s: 0.0, r: 0.16 },
  }),
  preset({
    id: 'brass-stab', name: 'Brass Stab', category: 'Keys',
    osc: [osc('sawtooth', 0, 0, 0, 0.8), osc('sawtooth', 0, 0, 8, 0.6), osc('square', -1, 0, 0, 0.35)],
    unison: { voices: 2, spread: 8 }, drive: 0.25, volume: 0.48, polyphony: 6,
    filter: { type: 'lowpass', cutoff: 1500, resonance: 4, envAmount: 65, keytrack: 40 },
    filterEnv: { a: 0.04, d: 0.3, s: 0.5, r: 0.25 }, ampEnv: { a: 0.03, d: 0.25, s: 0.75, r: 0.25 },
  }),
  preset({
    id: 'bell', name: 'Bell', category: 'Keys',
    osc: [osc('sine', 0, 0, 0, 0.8), osc('sine', 1, 7, 4, 0.45), osc('triangle', 2, 0, 0, 0.25)],
    drive: 0, volume: 0.5, polyphony: 8,
    filter: { type: 'lowpass', cutoff: 7000, resonance: 1, envAmount: 10, keytrack: 60 },
    filterEnv: { a: 0.001, d: 1.2, s: 0.2, r: 1.2 }, ampEnv: { a: 0.002, d: 1.4, s: 0.05, r: 1.6 },
    lfo: { wave: 'sine', rate: 4.5, depth: 0.1, target: 'amp' },
  }),
  preset({
    id: 'horror-drone', name: 'Horror Drone', category: 'Pad',
    osc: [osc('sawtooth', -1, 0, -12, 0.7), osc('sawtooth', -1, 0, 12, 0.7), osc('square', -2, 0, 0, 0.45)],
    noise: { on: true, level: 0.12 }, unison: { voices: 3, spread: 22 }, glide: 0.12, drive: 0.3, volume: 0.42, polyphony: 4,
    filter: { type: 'lowpass', cutoff: 620, resonance: 8, envAmount: 15, keytrack: 20 },
    filterEnv: { a: 1.2, d: 2, s: 0.8, r: 2.4 }, ampEnv: { a: 1.0, d: 1.5, s: 0.9, r: 2.6 },
    lfo: { wave: 'triangle', rate: 0.18, depth: 0.35, target: 'filter' },
  }),
  preset({
    id: 'sub-pulse', name: 'Sub Pulse', category: 'Bass',
    osc: [osc('square', -2, 0, 0, 0.65), osc('pulse', -1, 0, 0, 0.55), osc('sawtooth', -1, 0, 5, 0.3, false)],
    sub: { on: true, wave: 'triangle', octave: -1, level: 0.6 },
    glide: 0.015, drive: 0.25, volume: 0.56, polyphony: 4,
    filter: { type: 'lowpass', cutoff: 500, resonance: 5, envAmount: 40, keytrack: 30 },
    filterEnv: { a: 0.003, d: 0.3, s: 0.3, r: 0.2 }, ampEnv: { a: 0.005, d: 0.3, s: 0.8, r: 0.15 },
    arp: { on: true, pattern: 'up', rate: 4, octaves: 1, gate: 0.7, hold: true },
  }),
  preset({
    id: 'glass-keys', name: 'Glass Keys', category: 'Keys',
    osc: [osc('sine', 0, 0, 0, 0.7), osc('triangle', 1, 0, 0, 0.4), osc('sine', 1, 7, 0, 0.25)],
    unison: { voices: 3, spread: 12 }, drive: 0.04, volume: 0.5, polyphony: 10,
    filter: { type: 'lowpass', cutoff: 5000, resonance: 2, envAmount: 25, keytrack: 55 },
    filterEnv: { a: 0.002, d: 0.6, s: 0.25, r: 0.6 }, ampEnv: { a: 0.004, d: 0.9, s: 0.2, r: 0.9 },
    lfo: { wave: 'sine', rate: 3.8, depth: 0.08, target: 'pitch' },
  }),
  preset({
    id: 'wobble-bass', name: 'Wobble Bass', category: 'Bass',
    osc: [osc('sawtooth', -1, 0, 0, 0.8), osc('square', -1, 0, 8, 0.5), osc('pulse', -1, 0, 0, 0.3, false)],
    sub: { on: true, wave: 'sine', octave: -2, level: 0.5 },
    glide: 0.03, drive: 0.4, volume: 0.56, polyphony: 2,
    filter: { type: 'lowpass', cutoff: 480, resonance: 12, envAmount: 45, keytrack: 25 },
    filterEnv: { a: 0.005, d: 0.35, s: 0.35, r: 0.2 }, ampEnv: { a: 0.008, d: 0.3, s: 0.85, r: 0.18 },
    lfo: { wave: 'sine', rate: 4, depth: 0.6, target: 'filter' },
  }),
];

export const ARP_PATTERNS: { value: SynthArpPattern; label: string }[] = [
  { value: 'up', label: 'Up' },
  { value: 'down', label: 'Down' },
  { value: 'updown', label: 'Up / Down' },
  { value: 'random', label: 'Random' },
];

export const ARP_RATES: { value: number; label: string }[] = [
  { value: 2, label: '2 steps/s (slow)' },
  { value: 4, label: '4 steps/s' },
  { value: 6, label: '6 steps/s' },
  { value: 8, label: '8 steps/s' },
  { value: 12, label: '12 steps/s' },
  { value: 16, label: '16 steps/s (fast)' },
];

export function clonePreset(p: SynthPreset): SynthPreset {
  return JSON.parse(JSON.stringify(p));
}

export function newCustomPreset(base: SynthPreset, name: string): SynthPreset {
  const copy = clonePreset(base);
  copy.id = `custom-${Date.now().toString(36)}-${Math.floor(Math.random() * 9999)}`;
  copy.name = name.trim().slice(0, 40) || 'My Patch';
  copy.category = 'User';
  return copy;
}

// Repairs presets loaded from localStorage or saved JSON so a bad value can
// never break audio playback.
export function normalizeSynthPreset(raw: any): SynthPreset | null {
  if (!raw || typeof raw !== 'object' || typeof raw.name !== 'string') return null;
  const d = SYNTH_PRESETS[0];
  const num = (v: any, lo: number, hi: number, fb: number) => (Number.isFinite(Number(v)) ? clamp(Number(v), lo, hi) : fb);
  const bool = (v: any, fb: boolean) => (typeof v === 'boolean' ? v : fb);
  const waves: SynthWave[] = ['sine', 'triangle', 'sawtooth', 'square', 'pulse', 'noise'];
  const rawOsc = Array.isArray(raw.osc) ? raw.osc : [];
  const oscs = [0, 1, 2].map((i) => {
    const o = rawOsc[i] || {};
    return {
      on: bool(o.on, d.osc[i].on),
      wave: waves.includes(o.wave) ? o.wave as SynthWave : d.osc[i].wave,
      octave: Math.round(num(o.octave, -3, 3, d.osc[i].octave)),
      semitone: Math.round(num(o.semitone, -12, 12, d.osc[i].semitone)),
      detune: num(o.detune, -100, 100, d.osc[i].detune),
      level: num(o.level, 0, 1, d.osc[i].level),
    };
  }) as [SynthOsc, SynthOsc, SynthOsc];
  const lfoWaves: SynthLfoWave[] = ['sine', 'triangle', 'square', 'sawtooth'];
  const targets: SynthLfoTarget[] = ['off', 'pitch', 'filter', 'amp'];
  const arpPatterns: SynthArpPattern[] = ['up', 'down', 'updown', 'random'];
  const subWaves: ('sine' | 'triangle' | 'square')[] = ['sine', 'triangle', 'square'];
  const fTypes: ('lowpass' | 'bandpass' | 'highpass')[] = ['lowpass', 'bandpass', 'highpass'];
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 60) : `custom-${Math.floor(Math.random() * 1e9).toString(36)}`,
    name: raw.name.slice(0, 40) || 'Custom',
    category: typeof raw.category === 'string' ? raw.category.slice(0, 24) : 'User',
    osc: oscs,
    sub: {
      on: bool(raw.sub?.on, d.sub.on),
      wave: subWaves.includes(raw.sub?.wave) ? raw.sub.wave : d.sub.wave,
      octave: Math.round(num(raw.sub?.octave, -2, 1, d.sub.octave)),
      level: num(raw.sub?.level, 0, 1, d.sub.level),
    },
    noise: { on: bool(raw.noise?.on, d.noise.on), level: num(raw.noise?.level, 0, 1, d.noise.level) },
    unison: {
      voices: Math.round(num(raw.unison?.voices, 1, 5, d.unison.voices)),
      spread: num(raw.unison?.spread, 0, 60, d.unison.spread),
    },
    glide: num(raw.glide, 0, 1, d.glide),
    drive: num(raw.drive, 0, 1, d.drive),
    volume: num(raw.volume, 0, 1, d.volume),
    polyphony: Math.round(num(raw.polyphony, 1, 12, d.polyphony)),
    filter: {
      type: fTypes.includes(raw.filter?.type) ? raw.filter.type : d.filter.type,
      cutoff: num(raw.filter?.cutoff, 30, 18000, d.filter.cutoff),
      resonance: num(raw.filter?.resonance, 0, 24, d.filter.resonance),
      envAmount: num(raw.filter?.envAmount, -100, 100, d.filter.envAmount),
      keytrack: num(raw.filter?.keytrack, 0, 100, d.filter.keytrack),
    },
    filterEnv: {
      a: num(raw.filterEnv?.a, 0.002, 8, d.filterEnv.a), d: num(raw.filterEnv?.d, 0.005, 8, d.filterEnv.d),
      s: num(raw.filterEnv?.s, 0, 1, d.filterEnv.s), r: num(raw.filterEnv?.r, 0.01, 10, d.filterEnv.r),
    },
    ampEnv: {
      a: num(raw.ampEnv?.a, 0.002, 8, d.ampEnv.a), d: num(raw.ampEnv?.d, 0.005, 8, d.ampEnv.d),
      s: num(raw.ampEnv?.s, 0, 1, d.ampEnv.s), r: num(raw.ampEnv?.r, 0.01, 10, d.ampEnv.r),
    },
    lfo: {
      wave: lfoWaves.includes(raw.lfo?.wave) ? raw.lfo.wave : d.lfo.wave,
      rate: num(raw.lfo?.rate, 0.05, 24, d.lfo.rate),
      depth: num(raw.lfo?.depth, 0, 1, d.lfo.depth),
      target: targets.includes(raw.lfo?.target) ? raw.lfo.target : d.lfo.target,
    },
    arp: {
      on: bool(raw.arp?.on, d.arp.on),
      pattern: arpPatterns.includes(raw.arp?.pattern) ? raw.arp.pattern : d.arp.pattern,
      rate: num(raw.arp?.rate, 0.5, 24, d.arp.rate),
      octaves: Math.round(num(raw.arp?.octaves, 1, 4, d.arp.octaves)),
      gate: num(raw.arp?.gate, 0.05, 1.5, d.arp.gate),
      hold: bool(raw.arp?.hold, d.arp.hold),
    },
  };
}

// ---------- Shared buffers / waves ----------

const noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function getNoise(ctx: BaseAudioContext): AudioBuffer {
  let b = noiseCache.get(ctx);
  if (b) return b;
  b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
  const data = b.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  noiseCache.set(ctx, b);
  return b;
}

const pulseCache = new WeakMap<BaseAudioContext, PeriodicWave>();
function getPulseWave(ctx: BaseAudioContext): PeriodicWave {
  let w = pulseCache.get(ctx);
  if (w) return w;
  const n = 32;
  const real = new Float32Array(n + 1);
  const imag = new Float32Array(n + 1);
  const duty = 0.25;
  for (let k = 1; k <= n; k++) {
    real[k] = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
    imag[k] = (2 / (k * Math.PI)) * (1 - Math.cos(k * Math.PI * duty));
  }
  w = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  pulseCache.set(ctx, w);
  return w;
}

// ---------- Voice ----------

export type VoiceHandle = { release: (when: number) => void; stopAt: () => number };

function createVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  p: SynthPreset,
  midi: number,
  vel: number,
  when: number,
  dur: number | null,
  prevMidi: number | null,
): VoiceHandle {
  const start = Math.max(0, when);
  const freq = mtof(midi);
  const noiseBuf = getNoise(ctx);
  const amp = ctx.createGain();
  const pre = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = p.filter.type;
  filter.Q.value = clamp(p.filter.resonance, 0, 24);

  const kt = clamp(p.filter.keytrack, 0, 100) / 100;
  const baseCut = clamp(p.filter.cutoff * Math.pow(2, ((midi - 60) / 12) * kt), 20, 18000);
  const envAmt = clamp(p.filter.envAmount, -100, 100) / 100;
  const s = clamp(p.ampEnv.s, 0, 1);
  const fPeak = clamp(baseCut * Math.pow(2, envAmt * 4), 20, 18000);
  const fSus = clamp(baseCut * Math.pow(2, envAmt * 4 * s), 20, 18000);
  const fA = Math.max(0.002, p.filterEnv.a);
  const fD = Math.max(0.005, p.filterEnv.d);
  const fR = Math.max(0.01, p.filterEnv.r);
  filter.frequency.setValueAtTime(baseCut, start);
  filter.frequency.linearRampToValueAtTime(fPeak, start + fA);
  filter.frequency.linearRampToValueAtTime(fSus, start + fA + fD);

  // Sum -> drive -> filter -> amp -> destination.
  const driveAmt = clamp(p.drive, 0, 1);
  if (driveAmt > 0.01) {
    const shaper = ctx.createWaveShaper();
    const k = 1 + driveAmt * 12;
    const curve = new Float32Array(1024);
    const norm = Math.tanh(k) || 1;
    for (let i = 0; i < 1024; i++) {
      const x = (i / 1023) * 2 - 1;
      curve[i] = Math.tanh(k * x) / norm;
    }
    shaper.curve = curve;
    shaper.oversample = '2x';
    pre.connect(shaper).connect(filter);
  } else {
    pre.connect(filter);
  }
  filter.connect(amp).connect(dest);

  const a = Math.max(0.002, p.ampEnv.a);
  const d = Math.max(0.005, p.ampEnv.d);
  const r = Math.max(0.01, p.ampEnv.r);
  const peak = clamp(vel, 0, 1) * 0.34;
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.linearRampToValueAtTime(peak, start + a);
  amp.gain.linearRampToValueAtTime(Math.max(0.0001, peak * s), start + a + d);

  const stops: { stop: (t: number) => void }[] = [];
  const pitchOscs: OscillatorNode[] = [];
  const uni = clamp(Math.round(p.unison.voices), 1, 5);
  const spread = clamp(p.unison.spread, 0, 60);
  const glide = clamp(p.glide, 0, 1);
  const glideFrom = prevMidi !== null && glide > 0.002 ? mtof(prevMidi) : null;

  const startPitchedOsc = (wave: SynthWave, ratio: number, detuneCents: number, level: number) => {
    if (level <= 0.001) return;
    const count = uni > 1 ? uni : 1;
    for (let v = 0; v < count; v++) {
      const pos = count === 1 ? 0 : (v / (count - 1)) * 2 - 1;
      const oscNode = ctx.createOscillator();
      if (wave === 'sine' || wave === 'triangle' || wave === 'sawtooth' || wave === 'square') oscNode.type = wave;
      else if (wave === 'pulse') oscNode.setPeriodicWave(getPulseWave(ctx));
      else oscNode.type = 'sawtooth';
      const targetHz = freq * ratio;
      if (glideFrom !== null) {
        oscNode.frequency.setValueAtTime(Math.max(1, glideFrom * ratio), start);
        oscNode.frequency.exponentialRampToValueAtTime(Math.max(1, targetHz), start + Math.max(0.01, glide));
      } else {
        oscNode.frequency.setValueAtTime(targetHz, start);
      }
      oscNode.detune.value = clamp(detuneCents + pos * spread, -1200, 1200);
      const g = ctx.createGain();
      g.gain.value = level * 0.55 / Math.sqrt(count);
      oscNode.connect(g).connect(pre);
      oscNode.start(start);
      stops.push(oscNode);
      if (wave !== 'pulse') pitchOscs.push(oscNode);
    }
  };

  for (const o of p.osc) {
    if (!o.on || o.level <= 0.001) continue;
    if (o.wave === 'noise') {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;
      const g = ctx.createGain();
      g.gain.value = o.level * 0.4;
      src.connect(g).connect(pre);
      src.start(start);
      stops.push(src);
    } else {
      startPitchedOsc(o.wave, Math.pow(2, o.octave + o.semitone / 12), o.detune, o.level);
    }
  }
  if (p.sub.on && p.sub.level > 0.001) {
    const oscNode = ctx.createOscillator();
    oscNode.type = p.sub.wave;
    const targetHz = freq * Math.pow(2, clamp(p.sub.octave, -2, 1));
    if (glideFrom !== null) {
      oscNode.frequency.setValueAtTime(Math.max(1, glideFrom * Math.pow(2, clamp(p.sub.octave, -2, 1))), start);
      oscNode.frequency.exponentialRampToValueAtTime(Math.max(1, targetHz), start + Math.max(0.01, glide));
    } else {
      oscNode.frequency.setValueAtTime(targetHz, start);
    }
    const g = ctx.createGain();
    g.gain.value = p.sub.level * 0.6;
    oscNode.connect(g).connect(pre);
    oscNode.start(start);
    stops.push(oscNode);
  }
  if (p.noise.on && p.noise.level > 0.001) {
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const g = ctx.createGain();
    g.gain.value = p.noise.level * 0.35;
    src.connect(g).connect(pre);
    src.start(start);
    stops.push(src);
  }

  const lfoNodes: OscillatorNode[] = [];
  if (p.lfo.target !== 'off' && p.lfo.depth > 0.001) {
    const lfo = ctx.createOscillator();
    lfo.type = p.lfo.wave;
    lfo.frequency.value = clamp(p.lfo.rate, 0.05, 24);
    const lfoGain = ctx.createGain();
    if (p.lfo.target === 'pitch') {
      lfoGain.gain.value = p.lfo.depth * 120;
      lfo.connect(lfoGain);
      for (const o of pitchOscs) lfoGain.connect(o.detune);
    } else if (p.lfo.target === 'filter') {
      lfoGain.gain.value = p.lfo.depth * Math.max(150, Math.min(6000, baseCut * 0.9));
      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);
    } else {
      lfoGain.gain.value = p.lfo.depth * peak * 0.45;
      lfo.connect(lfoGain);
      lfoGain.connect(amp.gain);
    }
    lfo.start(start);
    lfoNodes.push(lfo);
  }

  let stopTime = 0;
  let released = false;
  const release = (whenAt: number) => {
    if (released) return;
    released = true;
    const w = Math.max(start + 0.001, whenAt);
    try {
      if (typeof amp.gain.cancelAndHoldAtTime === 'function') amp.gain.cancelAndHoldAtTime(w);
      else { amp.gain.cancelScheduledValues(w); amp.gain.setValueAtTime(Math.max(0.0001, peak * s), w); }
    } catch { /* fall through to the release ramp */ }
    amp.gain.setTargetAtTime(0.0001, w, Math.max(0.004, r / 3.2));
    try {
      if (typeof filter.frequency.cancelAndHoldAtTime === 'function') filter.frequency.cancelAndHoldAtTime(w);
      filter.frequency.setTargetAtTime(baseCut, w, Math.max(0.004, fR / 3.2));
    } catch { /* filter release is optional */ }
    stopTime = w + r + 0.25;
    for (const sNode of stops) { try { sNode.stop(stopTime); } catch { /* already stopped */ } }
    for (const l of lfoNodes) { try { l.stop(stopTime); } catch { /* already stopped */ } }
  };
  if (dur !== null) release(start + Math.max(0.01, dur));
  return { release, stopAt: () => stopTime };
}

// ---------- Live engine (keyboard + arpeggiator) ----------

export class SynthEngine {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private preset: SynthPreset;
  private voices = new Map<number, { handle: VoiceHandle; startedAt: number }>();
  private physical = new Set<number>();
  private heldOrder: number[] = [];
  private arpTimer: number | null = null;
  private arpNext = 0;
  private arpIndex = 0;
  private lastMidi: number | null = null;
  private lastActiveSig = '';
  onActive?: (notes: number[]) => void;

  constructor(initial: SynthPreset) {
    this.preset = clonePreset(initial);
  }

  private ensureCtx(): AudioContext {
    if (!this.ctx) {
      const Ctor: typeof AudioContext = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctor) throw new Error('This browser does not support Web Audio playback.');
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = clamp(this.preset.volume, 0, 1);
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => { /* blocked until a gesture */ });
    return this.ctx;
  }

  private notify() {
    const set = new Set<number>();
    for (const k of this.voices.keys()) set.add(k);
    for (const n of this.heldOrder) set.add(n);
    const list = [...set].sort((a, b) => a - b);
    const sig = list.join(',');
    if (sig === this.lastActiveSig) return;
    this.lastActiveSig = sig;
    this.onActive?.(list);
  }

  setPreset(p: SynthPreset) {
    const prev = this.preset;
    this.preset = clonePreset(p);
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(clamp(p.volume, 0, 1), this.ctx.currentTime, 0.02);
    }
    if (!prev.arp.on && p.arp.on) {
      // Fresh arpeggio: release sustained notes and let held keys drive the arp.
      this.releaseVoices();
      this.heldOrder = [...this.physical];
      if (this.heldOrder.length) this.startArp();
    } else if (prev.arp.on && !p.arp.on) {
      this.stopArp();
      this.heldOrder = [];
      this.notify();
    } else if (p.arp.on && prev.arp.hold && !p.arp.hold) {
      this.heldOrder = this.heldOrder.filter((n) => this.physical.has(n));
      if (!this.heldOrder.length) this.stopArp();
      this.notify();
    }
  }

  private releaseVoices() {
    if (!this.ctx) return;
    for (const v of this.voices.values()) v.handle.release(this.ctx.currentTime);
    this.voices.clear();
  }

  private startVoice(midi: number, vel: number, when: number, dur: number | null) {
    const ctx = this.ensureCtx();
    const prev = this.preset.glide > 0.002 ? this.lastMidi : null;
    if (dur === null) {
      const existing = this.voices.get(midi);
      if (existing) { existing.handle.release(ctx.currentTime); this.voices.delete(midi); }
      const poly = clamp(Math.round(this.preset.polyphony), 1, 12);
      if (this.voices.size >= poly) {
        let oldestKey: number | null = null;
        let oldest = Infinity;
        for (const [k, v] of this.voices) if (v.startedAt < oldest) { oldest = v.startedAt; oldestKey = k; }
        if (oldestKey !== null) {
          this.voices.get(oldestKey)?.handle.release(ctx.currentTime);
          this.voices.delete(oldestKey);
        }
      }
    }
    const handle = createVoice(ctx, this.master!, this.preset, midi, vel, when, dur, prev);
    this.lastMidi = midi;
    if (dur === null) {
      this.voices.set(midi, { handle, startedAt: performance.now() });
      this.notify();
    }
  }

  private releaseVoice(midi: number) {
    const ctx = this.ctx;
    const v = this.voices.get(midi);
    if (v && ctx) { v.handle.release(ctx.currentTime); this.voices.delete(midi); this.notify(); }
  }

  private arpNotes(): number[] {
    const base = [...this.heldOrder].sort((a, b) => a - b);
    if (!base.length) return [];
    const octaves = clamp(Math.round(this.preset.arp.octaves), 1, 4);
    const expanded: number[] = [];
    for (let o = 0; o < octaves; o++) for (const n of base) expanded.push(n + 12 * o);
    if (this.preset.arp.pattern === 'down') return [...expanded].reverse();
    if (this.preset.arp.pattern === 'updown' && expanded.length > 1) return [...expanded, ...expanded.slice(1, -1).reverse()];
    return expanded;
  }

  private startArp() {
    if (this.arpTimer !== null) return;
    const ctx = this.ensureCtx();
    this.arpNext = ctx.currentTime + 0.04;
    this.arpIndex = 0;
    this.arpTimer = window.setInterval(() => this.arpTick(), 25);
  }

  private stopArp() {
    if (this.arpTimer !== null) { window.clearInterval(this.arpTimer); this.arpTimer = null; }
  }

  private arpTick() {
    const ctx = this.ctx;
    if (!ctx || !this.master) { this.stopArp(); return; }
    if (!this.heldOrder.length) { this.stopArp(); this.notify(); return; }
    const rate = clamp(this.preset.arp.rate, 0.5, 24);
    const stepDur = 1 / rate;
    const notes = this.arpNotes();
    if (!notes.length) return;
    if (this.arpNext < ctx.currentTime) this.arpNext = ctx.currentTime + 0.03;
    const ahead = ctx.currentTime + 0.12;
    let guard = 0;
    while (this.arpNext < ahead && guard++ < 16) {
      let midi: number;
      if (this.preset.arp.pattern === 'random') midi = notes[Math.floor(Math.random() * notes.length)];
      else { midi = notes[this.arpIndex % notes.length]; this.arpIndex++; }
      const gateDur = Math.max(0.03, stepDur * clamp(this.preset.arp.gate, 0.05, 1.5));
      const prev = this.preset.glide > 0.002 ? this.lastMidi : null;
      createVoice(ctx, this.master, this.preset, midi, 0.9, this.arpNext, gateDur, prev);
      this.lastMidi = midi;
      this.arpNext += stepDur;
    }
  }

  keyDown(midi: number) {
    const ctx = this.ensureCtx();
    const arp = this.preset.arp;
    if (!arp.on) {
      this.startVoice(midi, 0.9, ctx.currentTime, null);
      return;
    }
    const idle = this.physical.size === 0;
    this.physical.add(midi);
    if (arp.hold) {
      if (idle) { this.heldOrder = [midi]; this.arpIndex = 0; }
      else if (!this.heldOrder.includes(midi)) this.heldOrder.push(midi);
    } else if (!this.heldOrder.includes(midi)) {
      this.heldOrder.push(midi);
    }
    this.startArp();
    this.notify();
  }

  keyUp(midi: number) {
    this.physical.delete(midi);
    const arp = this.preset.arp;
    if (!arp.on) { this.releaseVoice(midi); return; }
    if (!arp.hold) {
      this.heldOrder = this.heldOrder.filter((n) => n !== midi);
      if (!this.heldOrder.length) this.stopArp();
    }
    this.notify();
  }

  // Schedules one note at an exact time on the live engine (used by the step sequencer).
  playScheduled(midi: number, vel: number, when: number, dur: number) {
    const ctx = this.ensureCtx();
    const prev = this.preset.glide > 0.002 ? this.lastMidi : null;
    createVoice(ctx, this.master!, this.preset, Math.round(midi), clamp(vel, 0, 1), when, Math.max(0.02, dur), prev);
    this.lastMidi = midi;
  }

  now(): number {
    return this.ensureCtx().currentTime;
  }

  // Stops every sounding note, clears the arpeggio and held keys.
  panic() {
    if (this.arpTimer !== null) {
      // Also release arp voices that were scheduled with a short duration.
      this.physical.clear();
      this.heldOrder = [];
      this.stopArp();
    } else {
      this.physical.clear();
      this.heldOrder = [];
    }
    this.releaseVoices();
    this.notify();
  }

  dispose() {
    try { this.panic(); } catch { /* ignore */ }
    if (this.ctx) { this.ctx.close().catch(() => { /* already closed */ }); this.ctx = null; this.master = null; }
  }
}

// ---------- Offline render to WAV ----------

export type SynthNote = { midi: number; start: number; dur: number; vel?: number };

// Converts a 16-step note lane (one note per step, holds until the next note,
// up to 4 steps) into timed notes for one or more bars.
export function sequenceToSynthNotes(steps: (number | null)[], bpm: number, bars: number, stepDiv = 4): SynthNote[] {
  const n = steps.length || 16;
  const stepDur = 60 / clamp(bpm, 40, 220) / stepDiv;
  const notes: SynthNote[] = [];
  for (let bar = 0; bar < bars; bar++) {
    for (let s = 0; s < n; s++) {
      const midi = steps[s];
      if (midi === null || midi === undefined) continue;
      let hold = 1;
      let k = 1;
      while (k < n - s && hold < 4 && (steps[s + k] === null || steps[s + k] === undefined)) { hold++; k++; }
      notes.push({ midi, start: (bar * n + s) * stepDur, dur: Math.max(0.04, hold * stepDur * 0.92), vel: 0.9 });
    }
  }
  return notes;
}

// Builds arpeggio notes offline from held keys (used when the step grid is empty).
export function buildArpNotes(held: number[], p: SynthPreset, loopSec: number): SynthNote[] {
  const base = [...new Set(held)].sort((a, b) => a - b);
  if (!base.length) return [];
  const octaves = clamp(Math.round(p.arp.octaves), 1, 4);
  const expanded: number[] = [];
  for (let o = 0; o < octaves; o++) for (const n of base) expanded.push(n + 12 * o);
  const ordered = p.arp.pattern === 'down'
    ? [...expanded].reverse()
    : p.arp.pattern === 'updown' && expanded.length > 1
      ? [...expanded, ...expanded.slice(1, -1).reverse()]
      : expanded;
  const stepDur = 1 / clamp(p.arp.rate, 0.5, 24);
  const out: SynthNote[] = [];
  let idx = 0;
  for (let t = 0; t < loopSec - 0.001 && out.length < 512; t += stepDur) {
    out.push({ midi: ordered[idx % ordered.length], start: t, dur: Math.max(0.03, stepDur * clamp(p.arp.gate, 0.05, 1.5)), vel: 0.9 });
    idx++;
  }
  return out;
}

export async function renderSynthWav(o: {
  preset: SynthPreset;
  notes: SynthNote[];
  loopSec: number;
  tailSec?: number;
  sampleRate?: number;
}): Promise<{ blob: Blob; duration: number; loopSec: number }> {
  const sr = o.sampleRate || 44100;
  const tail = Math.max(0.2, o.tailSec ?? 1.4);
  const loopSec = Math.max(0.25, Math.min(120, o.loopSec));
  const total = loopSec + tail;
  const Ctor: typeof OfflineAudioContext = window.OfflineAudioContext || (window as any).webkitOfflineAudioContext;
  if (!Ctor) throw new Error('This browser does not support offline audio rendering.');
  const ctx = new Ctor(2, Math.ceil(total * sr), sr);
  const master = ctx.createGain();
  master.gain.value = clamp(o.preset.volume, 0, 1);
  master.connect(ctx.destination);
  const notes = [...o.notes].filter((n) => Number.isFinite(n.midi) && Number.isFinite(n.start)).sort((a, b) => a.start - b.start).slice(0, 2000);
  if (!notes.length) throw new Error('No notes to render. Place notes on the step grid or hold keys on the keyboard.');
  let prev: number | null = null;
  for (const n of notes) {
    createVoice(ctx, master, o.preset, Math.round(n.midi), clamp(n.vel ?? 0.9, 0, 1), Math.max(0, n.start), Math.max(0.02, n.dur), prev);
    prev = n.midi;
  }
  const rendered = await ctx.startRendering();
  const L = rendered.getChannelData(0);
  const R = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : L;
  let peak = 0.0001;
  for (let i = 0; i < L.length; i++) {
    const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    if (a > peak) peak = a;
  }
  const norm = peak > 0.98 ? 0.98 / peak : peak < 0.05 ? 0.9 / peak : 1;
  const outL = new Float32Array(L.length);
  const outR = new Float32Array(R.length);
  for (let i = 0; i < L.length; i++) { outL[i] = L[i] * norm; outR[i] = R[i] * norm; }
  return { blob: encodeWav([outL, outR], sr), duration: total, loopSec };
}

// ---------- Keyboard helpers ----------

export const SYNTH_KEY_MAP: Record<string, number> = {
  a: 0, w: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12,
};

export function isBlackKey(midi: number): boolean {
  return [1, 3, 6, 8, 10].includes(((midi % 12) + 12) % 12);
}

export function buildKeyboardMidi(baseOctave: number): number[] {
  const first = 12 * (baseOctave + 1);
  return Array.from({ length: 25 }, (_, i) => first + i);
}

export const KEY_LABELS: Record<number, string> = {
  0: 'A', 1: 'W', 2: 'S', 3: 'E', 4: 'D', 5: 'F', 6: 'T', 7: 'G', 8: 'Y', 9: 'H', 10: 'U', 11: 'J', 12: 'K',
};
