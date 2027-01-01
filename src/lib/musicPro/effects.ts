// Native MODUS Music plugins: declarative manifests plus real Web Audio DSP builders.
// Installed plugin manifests can add presets and parameters, but the DSP engine only
// runs allowlisted engines from this file. No arbitrary code runs in the audio thread.

export type MusicParamDef = {
  key: string;
  label: string;
  default: number | string | boolean;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  kind?: 'range' | 'select' | 'toggle' | 'text';
  options?: string[];
};

export type MusicPluginKind = 'effect' | 'midi' | 'instrument' | 'utility' | 'analyzer';
export type MusicPluginCategory =
  | 'eq' | 'dynamics' | 'reverb' | 'delay' | 'modulation' | 'distortion' | 'filter' | 'stereo' | 'mastering' | 'utility' | 'midi' | 'synth' | 'sampler' | 'drums';

export type MusicPluginManifest = {
  manifestVersion: 1;
  id: string;
  name: string;
  version: string;
  developer: string;
  description: string;
  kind: MusicPluginKind;
  category: MusicPluginCategory;
  tags: string[];
  /** Allowlisted native DSP engine. Instruments use their preset engine instead. */
  engine: string;
  params: MusicParamDef[];
  presets?: { name: string; params: Record<string, any> }[];
  permissions: string[];
  license?: string;
  homepage?: string;
  minAppVersion?: string;
  builtIn?: boolean;
};

export const EFFECT_ENGINES = [
  'gain', 'eq3', 'compressor', 'limiter', 'delay', 'reverb', 'chorus', 'flanger', 'phaser',
  'distortion', 'bitcrusher', 'filter', 'stereo', 'tremolo', 'multiband', 'exciter', 'deesser',
] as const;
export type EffectEngine = typeof EFFECT_ENGINES[number];

export const MIDI_ENGINES = ['arp', 'chord', 'scale', 'velocity', 'humanize', 'echo'] as const;
export type MidiEngine = typeof MIDI_ENGINES[number];

const r = (key: string, label: string, def: number, min: number, max: number, step = 0.01, unit = ''): MusicParamDef => ({ key, label, default: def, min, max, step, unit, kind: 'range' });
const sel = (key: string, label: string, def: string, options: string[]): MusicParamDef => ({ key, label, default: def, kind: 'select', options });

const base = { manifestVersion: 1 as const, permissions: ['audio.process'], license: 'MODUS Native Plugin License', builtIn: true };

/** Built-in native MODUS effects and MIDI tools. Every entry has a real DSP implementation in effects.ts. */
export const BUILTIN_PLUGINS: MusicPluginManifest[] = [
  {
    ...base, id: 'com.modus.music.eq3', name: 'MODUS Console EQ', version: '1.2.0', developer: 'MODUS Labs', kind: 'effect', category: 'eq',
    description: 'Three-band console EQ with low shelf, parametric mid and high shelf.', engine: 'eq3', tags: ['eq', 'console', 'tone'],
    params: [r('lowDb', 'Low shelf', 0, -18, 18, 0.1, 'dB'), r('midDb', 'Mid', 0, -18, 18, 0.1, 'dB'), r('midHz', 'Mid frequency', 1000, 150, 8000, 10, 'Hz'), r('midQ', 'Mid Q', 0.9, 0.2, 8, 0.05), r('highDb', 'High shelf', 0, -18, 18, 0.1, 'dB')],
    presets: [{ name: 'Flat', params: { lowDb: 0, midDb: 0, midHz: 1000, midQ: 0.9, highDb: 0 } }, { name: 'Warm Low End', params: { lowDb: 3.5, midDb: -1.5, midHz: 420, midQ: 0.8, highDb: 1.5 } }, { name: 'Air & Clarity', params: { lowDb: -1, midDb: 1.5, midHz: 2400, midQ: 1.1, highDb: 3.5 } }],
  },
  {
    ...base, id: 'com.modus.music.compressor', name: 'MODUS Bus Compressor', version: '1.3.0', developer: 'MODUS Labs', kind: 'effect', category: 'dynamics',
    description: 'Glue compressor with threshold, ratio, attack, release, knee and makeup gain.', engine: 'compressor', tags: ['dynamics', 'bus', 'glue'],
    params: [r('thresholdDb', 'Threshold', -18, -60, 0, 0.5, 'dB'), r('ratio', 'Ratio', 4, 1, 20, 0.1, ':1'), r('attackMs', 'Attack', 12, 0.1, 200, 0.1, 'ms'), r('releaseMs', 'Release', 160, 10, 1000, 1, 'ms'), r('kneeDb', 'Knee', 12, 0, 40, 0.5, 'dB'), r('makeupDb', 'Makeup', 0, -12, 24, 0.1, 'dB'), r('mix', 'Mix', 1, 0, 1, 0.01)],
    presets: [{ name: 'Bus Glue', params: { thresholdDb: -16, ratio: 3, attackMs: 20, releaseMs: 180, kneeDb: 10, makeupDb: 2, mix: 1 } }, { name: 'Vocal Punch', params: { thresholdDb: -22, ratio: 4.5, attackMs: 4, releaseMs: 90, kneeDb: 8, makeupDb: 4, mix: 1 } }, { name: 'Drum Smash', params: { thresholdDb: -24, ratio: 8, attackMs: 1, releaseMs: 60, kneeDb: 4, makeupDb: 5, mix: 0.9 } }],
  },
  {
    ...base, id: 'com.modus.music.limiter', name: 'MODUS Brickwall Limiter', version: '1.2.0', developer: 'MODUS Labs', kind: 'effect', category: 'mastering',
    description: 'Fast peak limiter for the master bus or a drum bus.', engine: 'limiter', tags: ['master', 'limiter', 'ceiling'],
    params: [r('thresholdDb', 'Ceiling', -1, -12, 0, 0.1, 'dB'), r('releaseMs', 'Release', 80, 10, 500, 1, 'ms'), r('makeupDb', 'Input gain', 0, -6, 18, 0.1, 'dB')],
    presets: [{ name: 'Streaming Safe', params: { thresholdDb: -1, releaseMs: 80, makeupDb: 2 } }, { name: 'Club Loud', params: { thresholdDb: -0.3, releaseMs: 50, makeupDb: 5 } }],
  },
  {
    ...base, id: 'com.modus.music.reverb', name: 'MODUS Hall Reverb', version: '1.4.0', developer: 'MODUS Labs', kind: 'effect', category: 'reverb',
    description: 'Convolution-style algorithmic reverb with generated impulse responses, decay, damping and pre-delay.', engine: 'reverb', tags: ['space', 'hall', 'room'],
    params: [r('sizeSec', 'Decay', 2.4, 0.3, 8, 0.1, 's'), r('damping', 'Damping', 0.45, 0, 1, 0.01), r('preDelayMs', 'Pre-delay', 18, 0, 120, 1, 'ms'), r('mix', 'Mix', 0.28, 0, 1, 0.01)],
    presets: [{ name: 'Studio Room', params: { sizeSec: 1.1, damping: 0.55, preDelayMs: 8, mix: 0.2 } }, { name: 'Concert Hall', params: { sizeSec: 3.6, damping: 0.35, preDelayMs: 24, mix: 0.32 } }, { name: 'Cathedral', params: { sizeSec: 6.5, damping: 0.25, preDelayMs: 40, mix: 0.4 } }],
  },
  {
    ...base, id: 'com.modus.music.delay', name: 'MODUS Stereo Delay', version: '1.2.0', developer: 'MODUS Labs', kind: 'effect', category: 'delay',
    description: 'Tempo-friendly stereo delay with feedback, tone and dry/wet mix.', engine: 'delay', tags: ['echo', 'ping pong', 'space'],
    params: [r('timeMs', 'Time', 360, 30, 1500, 1, 'ms'), r('feedback', 'Feedback', 0.32, 0, 0.88, 0.01), r('toneHz', 'Tone', 4200, 400, 16000, 50, 'Hz'), r('mix', 'Mix', 0.22, 0, 1, 0.01)],
    presets: [{ name: 'Slapback', params: { timeMs: 110, feedback: 0.12, toneHz: 5200, mix: 0.2 } }, { name: 'Quarter Echo', params: { timeMs: 450, feedback: 0.38, toneHz: 3200, mix: 0.25 } }, { name: 'Dub Trail', params: { timeMs: 600, feedback: 0.62, toneHz: 2200, mix: 0.3 } }],
  },
  {
    ...base, id: 'com.modus.music.distortion', name: 'MODUS Drive Station', version: '1.1.0', developer: 'MODUS Labs', kind: 'effect', category: 'distortion',
    description: 'Soft-clip and hard-drive saturator with tone control and mix.', engine: 'distortion', tags: ['drive', 'saturation', 'warmth'],
    params: [r('drive', 'Drive', 2.2, 0.1, 12, 0.1), r('toneHz', 'Tone', 6500, 800, 18000, 100, 'Hz'), r('outputDb', 'Output', -2, -24, 6, 0.1, 'dB'), r('mix', 'Mix', 0.7, 0, 1, 0.01)],
    presets: [{ name: 'Warm Tape', params: { drive: 1.4, toneHz: 5200, outputDb: -1, mix: 0.55 } }, { name: 'Tube Drive', params: { drive: 3.6, toneHz: 6800, outputDb: -3, mix: 0.85 } }, { name: 'Fuzz Wall', params: { drive: 9, toneHz: 4000, outputDb: -6, mix: 0.95 } }],
  },
  {
    ...base, id: 'com.modus.music.chorus', name: 'MODUS Wide Chorus', version: '1.1.0', developer: 'MODUS Labs', kind: 'effect', category: 'modulation',
    description: 'Stereo chorus with rate, depth, delay and mix controls.', engine: 'chorus', tags: ['wide', 'modulation', 'lush'],
    params: [r('rateHz', 'Rate', 0.55, 0.05, 8, 0.01, 'Hz'), r('depthMs', 'Depth', 4.5, 0.2, 12, 0.1, 'ms'), r('delayMs', 'Delay', 18, 5, 40, 0.5, 'ms'), r('mix', 'Mix', 0.38, 0, 1, 0.01)],
    presets: [{ name: 'Subtle Width', params: { rateHz: 0.35, depthMs: 2.4, delayMs: 14, mix: 0.24 } }, { name: '80s Chorus', params: { rateHz: 0.8, depthMs: 5.5, delayMs: 20, mix: 0.48 } }],
  },
  {
    ...base, id: 'com.modus.music.flanger', name: 'MODUS Jet Flanger', version: '1.0.0', developer: 'MODUS Labs', kind: 'effect', category: 'modulation',
    description: 'Short modulated delay with feedback for jet sweep effects.', engine: 'flanger', tags: ['sweep', 'jet', 'modulation'],
    params: [r('rateHz', 'Rate', 0.28, 0.02, 5, 0.01, 'Hz'), r('depth', 'Depth', 0.65, 0, 1, 0.01), r('feedback', 'Feedback', 0.45, 0, 0.9, 0.01), r('mix', 'Mix', 0.45, 0, 1, 0.01)],
    presets: [{ name: 'Soft Sweep', params: { rateHz: 0.2, depth: 0.4, feedback: 0.2, mix: 0.3 } }, { name: 'Jet Plane', params: { rateHz: 0.45, depth: 0.95, feedback: 0.72, mix: 0.55 } }],
  },
  {
    ...base, id: 'com.modus.music.phaser', name: 'MODUS Phase Motion', version: '1.0.0', developer: 'MODUS Labs', kind: 'effect', category: 'modulation',
    description: 'Four-stage all-pass phaser with feedback and mix.', engine: 'phaser', tags: ['phase', 'swirl', 'modulation'],
    params: [r('rateHz', 'Rate', 0.4, 0.02, 6, 0.01, 'Hz'), r('depth', 'Depth', 0.75, 0, 1, 0.01), r('feedback', 'Feedback', 0.35, 0, 0.85, 0.01), r('mix', 'Mix', 0.5, 0, 1, 0.01)],
    presets: [{ name: 'Slow Swirl', params: { rateHz: 0.22, depth: 0.6, feedback: 0.25, mix: 0.4 } }, { name: 'Deep Phase', params: { rateHz: 0.8, depth: 0.95, feedback: 0.55, mix: 0.55 } }],
  },
  {
    ...base, id: 'com.modus.music.filter', name: 'MODUS Morph Filter', version: '1.2.0', developer: 'MODUS Labs', kind: 'effect', category: 'filter',
    description: 'Resonant low-pass, high-pass or band-pass filter with LFO option.', engine: 'filter', tags: ['filter', 'sweep', 'lfo'],
    params: [sel('mode', 'Mode', 'lowpass', ['lowpass', 'highpass', 'bandpass']), r('cutoffHz', 'Cutoff', 2400, 30, 18000, 10, 'Hz'), r('q', 'Resonance', 1.4, 0.1, 18, 0.1), r('lfoHz', 'LFO rate', 0, 0, 12, 0.01, 'Hz'), r('lfoDepth', 'LFO depth', 0, 0, 1, 0.01), r('mix', 'Mix', 1, 0, 1, 0.01)],
    presets: [{ name: 'Telephone', params: { mode: 'bandpass', cutoffHz: 1400, q: 4, lfoHz: 0, lfoDepth: 0, mix: 1 } }, { name: 'Slow Sweep', params: { mode: 'lowpass', cutoffHz: 1600, q: 3, lfoHz: 0.12, lfoDepth: 0.5, mix: 1 } }, { name: 'Air Cut', params: { mode: 'highpass', cutoffHz: 320, q: 0.7, lfoHz: 0, lfoDepth: 0, mix: 1 } }],
  },
  {
    ...base, id: 'com.modus.music.bitcrusher', name: 'MODUS Bit Crusher', version: '1.0.0', developer: 'MODUS Labs', kind: 'effect', category: 'distortion',
    description: 'Reduces bit depth for lo-fi digital grit.', engine: 'bitcrusher', tags: ['lofi', 'digital', 'grit'],
    params: [r('bits', 'Bits', 8, 2, 16, 1), r('toneHz', 'Tone', 9000, 800, 18000, 100, 'Hz'), r('outputDb', 'Output', -2, -24, 6, 0.1, 'dB'), r('mix', 'Mix', 0.8, 0, 1, 0.01)],
    presets: [{ name: '12-bit Sampler', params: { bits: 12, toneHz: 11000, outputDb: -1, mix: 0.7 } }, { name: 'Game Boy', params: { bits: 5, toneHz: 6500, outputDb: -4, mix: 0.9 } }],
  },
  {
    ...base, id: 'com.modus.music.stereo', name: 'MODUS Stereo Image', version: '1.1.0', developer: 'MODUS Labs', kind: 'effect', category: 'stereo',
    description: 'Mid/side width control with mono-maker for the low end.', engine: 'stereo', tags: ['width', 'mid side', 'master'],
    params: [r('width', 'Width', 1.2, 0, 2, 0.01), r('bassMonoHz', 'Bass mono below', 0, 0, 400, 5, 'Hz')],
    presets: [{ name: 'Natural', params: { width: 1.08, bassMonoHz: 0 } }, { name: 'Wide Master', params: { width: 1.3, bassMonoHz: 120 } }, { name: 'Mono Focus', params: { width: 0.5, bassMonoHz: 0 } }],
  },
  {
    ...base, id: 'com.modus.music.tremolo', name: 'MODUS Auto Tremolo', version: '1.0.0', developer: 'MODUS Labs', kind: 'effect', category: 'modulation',
    description: 'Tempo-independent amplitude modulation with shape control.', engine: 'tremolo', tags: ['tremolo', 'rhythm', 'motion'],
    params: [r('rateHz', 'Rate', 5, 0.1, 20, 0.05, 'Hz'), r('depth', 'Depth', 0.5, 0, 1, 0.01), sel('shape', 'Shape', 'sine', ['sine', 'square', 'sawtooth']), r('mix', 'Mix', 1, 0, 1, 0.01)],
    presets: [{ name: 'Slow Pulse', params: { rateHz: 2, depth: 0.45, shape: 'sine', mix: 1 } }, { name: 'Stutter Gate', params: { rateHz: 8, depth: 0.95, shape: 'square', mix: 1 } }],
  },
  {
    ...base, id: 'com.modus.music.multiband', name: 'MODUS Multiband Compressor', version: '1.1.0', developer: 'MODUS Labs', kind: 'effect', category: 'mastering',
    description: 'Three-band compressor with independent thresholds and a shared ratio.', engine: 'multiband', tags: ['master', 'multiband', 'dynamics'],
    params: [r('lowThreshDb', 'Low threshold', -16, -60, 0, 0.5, 'dB'), r('midThreshDb', 'Mid threshold', -18, -60, 0, 0.5, 'dB'), r('highThreshDb', 'High threshold', -16, -60, 0, 0.5, 'dB'), r('ratio', 'Ratio', 3, 1, 12, 0.1, ':1'), r('attackMs', 'Attack', 12, 0.5, 100, 0.5, 'ms'), r('releaseMs', 'Release', 180, 20, 800, 1, 'ms'), r('makeupDb', 'Makeup', 0, -12, 18, 0.1, 'dB')],
    presets: [{ name: 'Gentle Master Glue', params: { lowThreshDb: -14, midThreshDb: -16, highThreshDb: -16, ratio: 2.2, attackMs: 18, releaseMs: 200, makeupDb: 1.2 } }, { name: 'Dense & Loud', params: { lowThreshDb: -22, midThreshDb: -24, highThreshDb: -22, ratio: 4, attackMs: 6, releaseMs: 120, makeupDb: 3 } }],
  },
  {
    ...base, id: 'com.modus.music.exciter', name: 'MODUS High Exciter', version: '1.0.0', developer: 'MODUS Labs', kind: 'effect', category: 'mastering',
    description: 'Adds harmonic air above the cutoff with an adjustable high-pass and drive.', engine: 'exciter', tags: ['air', 'harmonics', 'master'],
    params: [r('cutoffHz', 'Cutoff', 4500, 1200, 12000, 100, 'Hz'), r('amount', 'Amount', 0.35, 0, 1, 0.01), r('mix', 'Mix', 0.5, 0, 1, 0.01)],
    presets: [{ name: 'Subtle Air', params: { cutoffHz: 6000, amount: 0.22, mix: 0.35 } }, { name: 'Bright Sparkle', params: { cutoffHz: 4200, amount: 0.5, mix: 0.55 } }],
  },
  {
    ...base, id: 'com.modus.music.deesser', name: 'MODUS De-Esser', version: '1.0.0', developer: 'MODUS Labs', kind: 'effect', category: 'dynamics',
    description: 'Dynamic high-band compressor that tames harsh sibilance.', engine: 'deesser', tags: ['vocal', 'sibilance', 'dynamic eq'],
    params: [r('freqHz', 'Frequency', 6800, 3500, 11000, 50, 'Hz'), r('thresholdDb', 'Threshold', -22, -50, 0, 0.5, 'dB'), r('ratio', 'Ratio', 5, 1, 16, 0.1, ':1'), r('mix', 'Mix', 0.8, 0, 1, 0.01)],
    presets: [{ name: 'Vocal Tame', params: { freqHz: 6800, thresholdDb: -24, ratio: 5, mix: 0.85 } }, { name: 'Harsh Cymbal', params: { freqHz: 8200, thresholdDb: -20, ratio: 7, mix: 0.7 } }],
  },
  {
    ...base, id: 'com.modus.music.gain', name: 'MODUS Utility Gain', version: '1.0.0', developer: 'MODUS Labs', kind: 'effect', category: 'utility',
    description: 'Clean trim and phase invert utility.', engine: 'gain', tags: ['gain', 'utility', 'trim'],
    params: [r('gainDb', 'Gain', 0, -36, 24, 0.1, 'dB'), sel('phase', 'Phase', 'normal', ['normal', 'invert'])],
    presets: [],
  },
  // MIDI tools (processed on notes before the instrument plays).
  {
    ...base, id: 'com.modus.music.midi.arp', name: 'MODUS MIDI Arpeggiator', version: '1.0.0', developer: 'MODUS Labs', kind: 'midi', category: 'midi',
    description: 'Turns held notes into an arpeggio in up, down, up/down or random order.', engine: 'arp', permissions: ['midi.process'], tags: ['midi', 'arp', 'performance'],
    params: [r('rateBeats', 'Step length', 0.25, 0.0625, 2, 0.0625, 'beat'), r('octaves', 'Octaves', 1, 1, 4, 1), sel('mode', 'Order', 'up', ['up', 'down', 'updown', 'random']), r('gate', 'Gate', 0.8, 0.1, 1, 0.01), r('mix', 'Mix', 1, 0, 1, 0.01)],
    presets: [{ name: 'Classic 1/16 Up', params: { rateBeats: 0.25, octaves: 1, mode: 'up', gate: 0.8, mix: 1 } }, { name: 'Wide Trance', params: { rateBeats: 0.25, octaves: 2, mode: 'updown', gate: 0.75, mix: 1 } }],
  },
  {
    ...base, id: 'com.modus.music.midi.chord', name: 'MODUS MIDI Chord', version: '1.1.0', developer: 'MODUS Labs', kind: 'midi', category: 'midi',
    description: 'Adds harmony notes to each incoming note.', engine: 'chord', permissions: ['midi.process'], tags: ['midi', 'chords', 'harmony'],
    params: [sel('type', 'Chord', 'minor7', ['power', 'major', 'minor', 'sus4', 'major7', 'minor7', 'dom7', 'add9', 'octave']), r('spread', 'Spread', 0, 0, 1, 0.01), r('mix', 'Mix', 1, 0, 1, 0.01)],
    presets: [{ name: 'Power Stack', params: { type: 'power', spread: 0, mix: 1 } }, { name: 'Lo-fi Minor 7', params: { type: 'minor7', spread: 0.1, mix: 1 } }, { name: 'Big Octaves', params: { type: 'octave', spread: 0.25, mix: 1 } }],
  },
  {
    ...base, id: 'com.modus.music.midi.velocity', name: 'MODUS MIDI Velocity Shaper', version: '1.0.0', developer: 'MODUS Labs', kind: 'midi', category: 'midi',
    description: 'Shapes note velocity with gain, curve and compression toward a target.', engine: 'velocity', permissions: ['midi.process'], tags: ['midi', 'velocity', 'groove'],
    params: [r('gain', 'Gain', 1, 0, 2, 0.01), r('curve', 'Curve', 1.2, 0.4, 2.5, 0.05), r('floor', 'Minimum', 0.05, 0, 0.8, 0.01), r('mix', 'Mix', 1, 0, 1, 0.01)],
    presets: [{ name: 'Soft Keys', params: { gain: 0.8, curve: 1.4, floor: 0.12, mix: 1 } }, { name: 'Hard Drums', params: { gain: 1.2, curve: 0.7, floor: 0.3, mix: 1 } }],
  },
  {
    ...base, id: 'com.modus.music.midi.echo', name: 'MODUS MIDI Note Echo', version: '1.0.0', developer: 'MODUS Labs', kind: 'midi', category: 'midi',
    description: 'Repeats notes at a set beat distance with decreasing velocity and optional transposition.', engine: 'echo', permissions: ['midi.process'], tags: ['midi', 'echo', 'generative'],
    params: [r('timeBeats', 'Echo every', 0.25, 0.0625, 2, 0.0625, 'beat'), r('repeats', 'Repeats', 2, 1, 6, 1), r('feedback', 'Velocity falloff', 0.65, 0.1, 1, 0.01), r('pitchShift', 'Semitone shift', 0, -12, 12, 1, 'st'), r('mix', 'Mix', 0.7, 0, 1, 0.01)],
    presets: [{ name: 'Stutter Echo', params: { timeBeats: 0.125, repeats: 3, feedback: 0.7, pitchShift: 0, mix: 0.65 } }, { name: 'Octave Trail', params: { timeBeats: 0.5, repeats: 2, feedback: 0.55, pitchShift: 12, mix: 0.5 } }],
  },
];

export const MIDI_PLUGIN_IDS = new Set(BUILTIN_PLUGINS.filter((p) => p.kind === 'midi').map((p) => p.id));

export function pluginById(id: string, extra: MusicPluginManifest[] = []): MusicPluginManifest | undefined {
  return extra.find((p) => p.id === id) || BUILTIN_PLUGINS.find((p) => p.id === id);
}

export function defaultParams(plugin: MusicPluginManifest): Record<string, any> {
  const out: Record<string, any> = {};
  for (const p of plugin.params) out[p.key] = p.default;
  return out;
}

export function validateMusicPluginManifest(raw: any): { ok: boolean; errors: string[]; plugin?: MusicPluginManifest } {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') return { ok: false, errors: ['The file is not a JSON object.'] };
  if (raw.manifestVersion !== 1) errors.push('manifestVersion must be 1.');
  if (typeof raw.id !== 'string' || !/^[a-z0-9][a-z0-9._-]{2,80}$/i.test(raw.id)) errors.push('id must be 3-81 characters: letters, numbers, dots, dashes or underscores.');
  if (typeof raw.name !== 'string' || !raw.name.trim()) errors.push('name is required.');
  if (typeof raw.version !== 'string' || !/^\d+\.\d+(\.\d+)?/.test(raw.version)) errors.push('version must look like 1.0.0.');
  if (typeof raw.developer !== 'string' || !raw.developer.trim()) errors.push('developer is required.');
  if (typeof raw.description !== 'string' || !raw.description.trim()) errors.push('description is required.');
  if (!['effect', 'midi', 'utility'].includes(raw.kind)) errors.push('kind must be effect, midi or utility. Instruments are created in the Instrument Lab.');
  const engines = raw.kind === 'midi' ? MIDI_ENGINES : EFFECT_ENGINES;
  if (typeof raw.engine !== 'string' || !(engines as readonly string[]).includes(raw.engine)) errors.push(`engine must be an allowlisted MODUS engine: ${engines.join(', ')}.`);
  if (!Array.isArray(raw.params)) errors.push('params must be an array.');
  else {
    const keys = new Set<string>();
    raw.params.forEach((p: any, i: number) => {
      if (!p || typeof p.key !== 'string' || !p.key) errors.push(`params[${i}].key is required.`);
      else if (keys.has(p.key)) errors.push(`params[${i}].key is a duplicate.`); else keys.add(p.key);
      if (!p || typeof p.label !== 'string') errors.push(`params[${i}].label is required.`);
      if (!p || p.default === undefined) errors.push(`params[${i}].default is required.`);
    });
  }
  if (raw.presets !== undefined && !Array.isArray(raw.presets)) errors.push('presets must be an array when present.');
  if (errors.length) return { ok: false, errors };
  const allowed = raw.kind === 'midi' ? MIDI_ENGINES : EFFECT_ENGINES;
  const plugin: MusicPluginManifest = {
    manifestVersion: 1, id: String(raw.id), name: String(raw.name).trim().slice(0, 80), version: String(raw.version), developer: String(raw.developer).trim().slice(0, 80),
    description: String(raw.description).trim().slice(0, 600), kind: raw.kind, category: typeof raw.category === 'string' ? raw.category : (raw.kind === 'midi' ? 'midi' : 'utility'),
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t: any) => typeof t === 'string').slice(0, 20) : [],
    engine: (allowed as readonly string[]).includes(raw.engine) ? raw.engine : (raw.kind === 'midi' ? 'arp' : 'gain'),
    params: (raw.params || []).slice(0, 64).map((p: any) => ({
      key: String(p.key).slice(0, 40), label: String(p.label).slice(0, 60),
      default: ['number', 'string', 'boolean'].includes(typeof p.default) ? p.default : 0,
      min: Number.isFinite(Number(p.min)) ? Number(p.min) : undefined, max: Number.isFinite(Number(p.max)) ? Number(p.max) : undefined,
      step: Number.isFinite(Number(p.step)) ? Number(p.step) : undefined, unit: typeof p.unit === 'string' ? p.unit.slice(0, 12) : undefined,
      kind: ['range', 'select', 'toggle', 'text'].includes(p.kind) ? p.kind : undefined,
      options: Array.isArray(p.options) ? p.options.filter((o: any) => typeof o === 'string').slice(0, 24) : undefined,
    })),
    presets: Array.isArray(raw.presets) ? raw.presets.slice(0, 32).map((p: any) => ({ name: String(p?.name || 'Preset').slice(0, 60), params: p?.params && typeof p.params === 'object' ? p.params : {} })) : [],
    permissions: Array.isArray(raw.permissions) ? raw.permissions.filter((t: any) => typeof t === 'string').slice(0, 10) : [],
    license: typeof raw.license === 'string' ? raw.license.slice(0, 120) : undefined,
    homepage: typeof raw.homepage === 'string' ? raw.homepage.slice(0, 200) : undefined,
    builtIn: false,
  };
  return { ok: true, errors: [], plugin };
}

// ---------- DSP builders ----------

function n(v: any, d: number): number {
  return Number.isFinite(Number(v)) ? Number(v) : d;
}

function makeCurve(drive: number, samples = 1024): Float32Array<ArrayBuffer> {
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const k = Math.max(0.1, drive);
  const norm = Math.tanh(k) || 1;
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.tanh(k * x) / norm;
  }
  return curve;
}

function makeQuantCurve(bits: number): Float32Array<ArrayBuffer> {
  const samples = 1024;
  const curve = new Float32Array(new ArrayBuffer(samples * 4));
  const steps = Math.max(2, Math.pow(2, Math.max(2, Math.min(16, Math.round(bits)))) - 1);
  for (let i = 0; i < samples; i++) {
    const x = (i / (samples - 1)) * 2 - 1;
    curve[i] = Math.round(x * steps) / steps;
  }
  return curve;
}

const impulseCache = new WeakMap<BaseAudioContext, Map<string, AudioBuffer>>();
export function makeImpulse(ctx: BaseAudioContext, seconds: number, damping: number): AudioBuffer {
  let cache = impulseCache.get(ctx);
  if (!cache) { cache = new Map(); impulseCache.set(ctx, cache); }
  const key = `${Math.round(seconds * 10)}:${Math.round(damping * 20)}:${ctx.sampleRate}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const sr = ctx.sampleRate;
  const len = Math.max(1, Math.floor(Math.min(9, Math.max(0.2, seconds)) * sr));
  const buf = ctx.createBuffer(2, len, sr);
  let seed = 1337;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };
  for (let ch = 0; ch < 2; ch++) {
    const data = buf.getChannelData(ch);
    let lp = 0;
    const damp = Math.max(0, Math.min(1, damping));
    for (let i = 0; i < len; i++) {
      const t = i / len;
      const env = Math.pow(1 - t, 1.4 + damp * 1.8);
      const white = rnd();
      lp += (white - lp) * (1 - damp * 0.82);
      data[i] = lp * env * (i < sr * 0.004 ? i / (sr * 0.004) : 1);
    }
  }
  cache.set(key, buf);
  return buf;
}

export type EffectStage = { input: AudioNode; output: AudioNode; cleanup?: () => void };

/** Build one real Web Audio effect stage between input and output. Returns null for unknown / bypassed plugins. */
export function buildEffectStage(ctx: BaseAudioContext, plugin: Pick<MusicPluginManifest, 'engine' | 'params'> | undefined, params: Record<string, any>): EffectStage | null {
  if (!plugin) return null;
  const P = (key: string, d: number) => n(params?.[key] ?? plugin.params.find((p) => p.key === key)?.default, d);
  const S = (key: string, d: string) => String(params?.[key] ?? plugin.params.find((p) => p.key === key)?.default ?? d);
  const gain = (v: number) => { const g = ctx.createGain(); g.gain.value = Math.max(0, Math.min(4, v)); return g; };
  const filter = (type: BiquadFilterType, hz: number, q = 0.7) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = Math.max(10, Math.min(20000, hz)); f.Q.value = q; return f; };
  const dryWet = (wet: AudioNode, wetGain: GainNode, mix: number, extra?: (input: GainNode, sum: GainNode) => void) => {
    const input = ctx.createGain();
    const output = ctx.createGain();
    const dry = gain(1 - mix);
    input.connect(dry).connect(output);
    wetGain.gain.value = mix;
    wet.connect(wetGain).connect(output);
    return { input, output, extra: () => extra?.(input, output) };
  };
  switch (plugin.engine) {
    case 'gain': {
      const g = ctx.createGain();
      g.gain.value = (S('phase', 'normal') === 'invert' ? -1 : 1) * Math.pow(10, P('gainDb', 0) / 20);
      return { input: g, output: g };
    }
    case 'eq3': {
      const low = filter('lowshelf', 160);
      low.gain.value = P('lowDb', 0);
      const mid = filter('peaking', P('midHz', 1000), P('midQ', 0.9));
      mid.gain.value = P('midDb', 0);
      const high = filter('highshelf', 5200);
      high.gain.value = P('highDb', 0);
      low.connect(mid).connect(high);
      return { input: low, output: high };
    }
    case 'compressor': {
      const input = ctx.createGain();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = P('thresholdDb', -18);
      comp.ratio.value = P('ratio', 4);
      comp.attack.value = Math.max(0.0001, P('attackMs', 12) / 1000);
      comp.release.value = Math.max(0.01, P('releaseMs', 160) / 1000);
      comp.knee.value = P('kneeDb', 12);
      const outWet = gain(Math.pow(10, P('makeupDb', 0) / 20));
      input.connect(comp).connect(outWet);
      const mix = Math.max(0, Math.min(1, P('mix', 1)));
      if (mix >= 0.999) return { input, output: outWet };
      const sum = ctx.createGain();
      const dry = gain(1 - mix); outWet.gain.value *= mix;
      input.connect(dry).connect(sum); outWet.connect(sum);
      return { input, output: sum };
    }
    case 'limiter': {
      const input = ctx.createGain();
      const pre = gain(Math.pow(10, P('makeupDb', 0) / 20));
      const comp = ctx.createDynamicsCompressor();
      const ceilingDb = Math.max(-12, Math.min(0, P('thresholdDb', -1)));
      comp.threshold.value = ceilingDb;
      comp.ratio.value = 20; comp.attack.value = 0.0015; comp.release.value = Math.max(0.01, P('releaseMs', 80) / 1000); comp.knee.value = 0;
      // A DynamicsCompressorNode still lets short peaks pass above its threshold.
      // A final WaveShaper stage clamps the signal to the ceiling for a real brickwall limit.
      const ceiling = Math.pow(10, ceilingDb / 20);
      const clip = ctx.createWaveShaper();
      const n = 2049;
      const curve = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const x = (i / (n - 1)) * 2 - 1;
        curve[i] = Math.max(-ceiling, Math.min(ceiling, x));
      }
      clip.curve = curve;
      clip.oversample = 'none';
      input.connect(pre).connect(comp).connect(clip);
      return { input, output: clip };
    }
    case 'reverb': {
      const input = ctx.createGain();
      const output = ctx.createGain();
      const mix = Math.max(0, Math.min(1, P('mix', 0.28)));
      const dry = gain(1 - mix);
      const pre = ctx.createDelay(0.5);
      pre.delayTime.value = Math.max(0, Math.min(0.2, P('preDelayMs', 18) / 1000));
      const conv = ctx.createConvolver();
      conv.buffer = makeImpulse(ctx, P('sizeSec', 2.4), P('damping', 0.45));
      const wet = gain(mix);
      input.connect(dry).connect(output);
      input.connect(pre).connect(conv).connect(wet).connect(output);
      return { input, output };
    }
    case 'delay': {
      const input = ctx.createGain();
      const output = ctx.createGain();
      const mix = Math.max(0, Math.min(1, P('mix', 0.22)));
      const dry = gain(1 - mix);
      const dL = ctx.createDelay(2); dL.delayTime.value = Math.min(2, P('timeMs', 360) / 1000);
      const fb = gain(Math.min(0.9, P('feedback', 0.32)));
      const tone = filter('lowpass', P('toneHz', 4200));
      const wet = gain(mix);
      input.connect(dry).connect(output);
      input.connect(dL);
      dL.connect(tone).connect(fb).connect(dL);
      tone.connect(wet).connect(output);
      return { input, output };
    }
    case 'distortion': {
      const input = ctx.createGain();
      const sum = ctx.createGain();
      const shaper = ctx.createWaveShaper(); shaper.curve = makeCurve(P('drive', 2.2)); shaper.oversample = '2x';
      const tone = filter('lowpass', P('toneHz', 6500), 0.7);
      const outWet = gain(Math.pow(10, P('outputDb', -2) / 20));
      const mix = Math.max(0, Math.min(1, P('mix', 0.7)));
      const dry = gain(1 - mix); dry.connect(sum);
      const wet = gain(mix);
      input.connect(shaper).connect(tone).connect(outWet).connect(wet).connect(sum);
      input.connect(dry);
      return { input, output: sum };
    }
    case 'bitcrusher': {
      const input = ctx.createGain();
      const sum = ctx.createGain();
      const shaper = ctx.createWaveShaper(); shaper.curve = makeQuantCurve(P('bits', 8)); shaper.oversample = 'none';
      const tone = filter('lowpass', P('toneHz', 9000), 0.7);
      const outWet = gain(Math.pow(10, P('outputDb', -2) / 20));
      const mix = Math.max(0, Math.min(1, P('mix', 0.8)));
      input.connect(shaper).connect(tone).connect(outWet).connect(gain(mix)).connect(sum);
      input.connect(gain(1 - mix)).connect(sum);
      return { input, output: sum };
    }
    case 'filter': {
      const f = filter(S('mode', 'lowpass') as BiquadFilterType, P('cutoffHz', 2400), P('q', 1.4));
      const mix = Math.max(0, Math.min(1, P('mix', 1)));
      const lfoHz = P('lfoHz', 0), lfoDepth = Math.max(0, Math.min(1, P('lfoDepth', 0)));
      if (lfoHz > 0.001 && lfoDepth > 0.001 && typeof (f.frequency as any).value === 'number') {
        const lfo = ctx.createOscillator(); lfo.frequency.value = Math.min(20, lfoHz);
        const lg = ctx.createGain(); lg.gain.value = f.frequency.value * 0.75 * lfoDepth;
        lfo.connect(lg).connect(f.frequency); lfo.start(0);
      }
      if (mix >= 0.999) return { input: f, output: f };
      const input = ctx.createGain(), sum = ctx.createGain();
      input.connect(f).connect(gain(mix)).connect(sum);
      input.connect(gain(1 - mix)).connect(sum);
      return { input, output: sum };
    }
    case 'chorus': {
      const input = ctx.createGain();
      const sum = ctx.createGain();
      const mix = Math.max(0, Math.min(1, P('mix', 0.38)));
      const dry = gain(1 - mix); input.connect(dry).connect(sum);
      const wet = gain(mix);
      for (let ch = 0; ch < 2; ch++) {
        const d = ctx.createDelay(0.2); d.delayTime.value = Math.max(0.005, Math.min(0.05, (P('delayMs', 18) + ch * 5) / 1000));
        const lfo = ctx.createOscillator(); lfo.frequency.value = P('rateHz', 0.55) + ch * 0.11;
        const lg = ctx.createGain(); lg.gain.value = P('depthMs', 4.5) / 1000 * 0.5;
        lfo.connect(lg).connect(d.delayTime); lfo.start(0);
        const pan = ctx.createStereoPanner(); pan.pan.value = ch === 0 ? -0.55 : 0.55;
        input.connect(d); d.connect(pan).connect(wet);
      }
      wet.connect(sum);
      return { input, output: sum };
    }
    case 'flanger': {
      const input = ctx.createGain();
      const sum = ctx.createGain();
      const mix = Math.max(0, Math.min(1, P('mix', 0.45)));
      const d = ctx.createDelay(0.05); d.delayTime.value = 0.004;
      const fb = gain(Math.min(0.88, P('feedback', 0.45)));
      const lfo = ctx.createOscillator(); lfo.frequency.value = P('rateHz', 0.28);
      const lg = ctx.createGain(); lg.gain.value = 0.0035 * Math.max(0, Math.min(1, P('depth', 0.65)));
      lfo.connect(lg).connect(d.delayTime); lfo.start(0);
      input.connect(d); d.connect(fb).connect(d);
      d.connect(gain(mix)).connect(sum);
      input.connect(gain(1 - mix)).connect(sum);
      return { input, output: sum };
    }
    case 'phaser': {
      const input = ctx.createGain();
      const sum = ctx.createGain();
      const mix = Math.max(0, Math.min(1, P('mix', 0.5)));
      const stages = 4;
      const filters: BiquadFilterNode[] = [];
      let prev: AudioNode = input;
      for (let i = 0; i < stages; i++) {
        const ap = ctx.createBiquadFilter(); ap.type = 'allpass'; ap.frequency.value = 500 + i * 380; ap.Q.value = 1.2;
        prev.connect(ap); prev = ap; filters.push(ap);
      }
      const lfo = ctx.createOscillator(); lfo.frequency.value = P('rateHz', 0.4);
      const lg = ctx.createGain(); lg.gain.value = 420 * Math.max(0, Math.min(1, P('depth', 0.75)));
      lfo.connect(lg); for (const f of filters) lg.connect(f.frequency); lfo.start(0);
      prev.connect(gain(Math.min(0.85, P('feedback', 0.35)))).connect(filters[0]);
      prev.connect(gain(mix)).connect(sum);
      input.connect(gain(1 - mix)).connect(sum);
      return { input, output: sum };
    }
    case 'stereo': {
      const input = ctx.createGain();
      const splitter = ctx.createChannelSplitter(2);
      const merger = ctx.createChannelMerger(2);
      const mid = ctx.createGain(); const side = ctx.createGain();
      // Mid = (L + R) / 2, Side = (L - R) / 2
      const lToM = gain(0.5), rToM = gain(0.5), lToS = gain(0.5), rToS = gain(-0.5);
      input.connect(splitter);
      splitter.connect(lToM, 0).connect(mid); splitter.connect(rToM, 1).connect(mid);
      splitter.connect(lToS, 0).connect(side); splitter.connect(rToS, 1).connect(side);
      const width = Math.max(0, Math.min(2, P('width', 1.2)));
      const bassMono = P('bassMonoHz', 0);
      let sideSrc: AudioNode = side;
      if (bassMono > 10) {
        const hp = filter('highpass', bassMono, 0.71);
        side.connect(hp); sideSrc = hp;
      }
      const left = ctx.createGain(); const right = ctx.createGain();
      const sideW = gain(width / 2); const sideInv = gain(-width / 2);
      mid.connect(left); sideSrc.connect(sideW).connect(left);
      mid.connect(right); sideSrc.connect(sideInv).connect(right);
      left.connect(merger, 0, 0); right.connect(merger, 0, 1);
      const out = ctx.createGain(); merger.connect(out);
      return { input, output: out };
    }
    case 'tremolo': {
      const input = ctx.createGain();
      const sum = ctx.createGain();
      const mix = Math.max(0, Math.min(1, P('mix', 1)));
      const depth = Math.max(0, Math.min(1, P('depth', 0.5)));
      const vca = ctx.createGain(); vca.gain.value = 1 - depth * 0.5;
      const lfo = ctx.createOscillator(); lfo.type = (['sine', 'square', 'sawtooth'].includes(S('shape', 'sine')) ? S('shape', 'sine') : 'sine') as OscillatorType;
      lfo.frequency.value = P('rateHz', 5);
      const lg = gain(depth * 0.5); lfo.connect(lg).connect(vca.gain); lfo.start(0);
      input.connect(vca).connect(gain(mix)).connect(sum);
      input.connect(gain(1 - mix)).connect(sum);
      return { input, output: sum };
    }
    case 'multiband': {
      const input = ctx.createGain();
      const sum = ctx.createGain();
      const mk = (type: BiquadFilterType, hz: number, q: number, threshKey: string) => {
        const f = filter(type, hz, q);
        const c = ctx.createDynamicsCompressor();
        c.threshold.value = P(threshKey, -16); c.ratio.value = P('ratio', 3);
        c.attack.value = Math.max(0.0002, P('attackMs', 12) / 1000); c.release.value = Math.max(0.02, P('releaseMs', 180) / 1000); c.knee.value = 8;
        input.connect(f).connect(c).connect(sum);
      };
      mk('lowpass', 250, 0.71, 'lowThreshDb');
      const hp1 = filter('highpass', 250, 0.71), lp1 = filter('lowpass', 2500, 0.71), cMid = ctx.createDynamicsCompressor();
      cMid.threshold.value = P('midThreshDb', -18); cMid.ratio.value = P('ratio', 3); cMid.attack.value = Math.max(0.0002, P('attackMs', 12) / 1000); cMid.release.value = Math.max(0.02, P('releaseMs', 180) / 1000); cMid.knee.value = 8;
      input.connect(hp1).connect(lp1).connect(cMid).connect(sum);
      mk('highpass', 2500, 0.71, 'highThreshDb');
      const out = gain(Math.pow(10, P('makeupDb', 0) / 20));
      sum.connect(out);
      return { input, output: out };
    }
    case 'exciter': {
      const input = ctx.createGain();
      const sum = ctx.createGain();
      const mix = Math.max(0, Math.min(1, P('mix', 0.5)));
      const hp = filter('highpass', P('cutoffHz', 4500), 0.71);
      const shaper = ctx.createWaveShaper(); shaper.curve = makeCurve(1 + P('amount', 0.35) * 6); shaper.oversample = '2x';
      input.connect(hp).connect(shaper).connect(gain(mix * 0.7)).connect(sum);
      input.connect(gain(1)).connect(sum);
      return { input, output: sum };
    }
    case 'deesser': {
      const input = ctx.createGain();
      const sum = ctx.createGain();
      const mix = Math.max(0, Math.min(1, P('mix', 0.8)));
      const hp = filter('highpass', P('freqHz', 6800), 0.71);
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = P('thresholdDb', -22); comp.ratio.value = P('ratio', 5); comp.attack.value = 0.001; comp.release.value = 0.08; comp.knee.value = 6;
      input.connect(hp).connect(comp);
      // Wet path: subtract compressed highs from original highs. We approximate with compressed high band plus dry body.
      const body = filter('lowpass', P('freqHz', 6800) * 0.9, 0.71);
      input.connect(body).connect(sum);
      comp.connect(gain(mix)).connect(sum);
      return { input, output: sum };
    }
    default:
      return null;
  }
}

/** Apply enabled MIDI plugins to a note list before scheduling. Real transformations, no UI-only switches. */
export function applyMidiEffects(notes: { pitch: number; start: number; length: number; velocity: number }[], fx: { plugin: MusicPluginManifest; params: Record<string, any> }[], clipLength: number): { pitch: number; start: number; length: number; velocity: number }[] {
  let out = notes.map((n) => ({ ...n }));
  for (const { plugin, params } of fx) {
    const P = (key: string, d: number) => n(params?.[key] ?? plugin.params.find((p) => p.key === key)?.default, d);
    const S = (key: string, d: string) => String(params?.[key] ?? plugin.params.find((p) => p.key === key)?.default ?? d);
    const mix = Math.max(0, Math.min(1, P('mix', 1)));
    let next: typeof out = [];
    if (plugin.engine === 'arp') {
      const rate = Math.max(0.0625, P('rateBeats', 0.25));
      const octaves = Math.max(1, Math.min(4, Math.round(P('octaves', 1))));
      const mode = S('mode', 'up'); const gate = Math.max(0.05, Math.min(1, P('gate', 0.8)));
      // Group overlapping notes into chords
      const groups: typeof out[] = [];
      for (const note of [...out].sort((a, b) => a.start - b.start)) {
        const g = groups.find((x) => note.start < Math.min(...x.map((y) => y.start + y.length)) && note.start >= Math.min(...x.map((y) => y.start)));
        if (g) g.push(note); else groups.push([note]);
      }
      for (const g of groups) {
        const base = [...g].sort((a, b) => a.pitch - b.pitch);
        const expanded: typeof out = [];
        for (let o = 0; o < octaves; o++) for (const nn of base) expanded.push({ ...nn, pitch: nn.pitch + o * 12 });
        let seq = expanded;
        if (mode === 'down') seq = [...expanded].reverse();
        else if (mode === 'updown') seq = [...expanded, ...[...expanded].slice(1, -1).reverse()];
        const start = Math.min(...g.map((x) => x.start));
        const end = Math.max(...g.map((x) => x.start + x.length));
        let i = 0;
        for (let t = start; t < end - 0.001; t += rate) {
          const src = mode === 'random' ? seq[Math.floor(Math.random() * seq.length)] : seq[i % seq.length];
          next.push({ pitch: src.pitch, velocity: src.velocity, start: t, length: Math.min(rate * gate, end - t) });
          i++;
        }
      }
    } else if (plugin.engine === 'chord') {
      const intervals: Record<string, number[]> = { power: [0, 7, 12], major: [0, 4, 7], minor: [0, 3, 7], sus4: [0, 5, 7], major7: [0, 4, 7, 11], minor7: [0, 3, 7, 10], dom7: [0, 4, 7, 10], add9: [0, 4, 7, 14], octave: [0, 12] };
      const iv = intervals[S('type', 'minor7')] || intervals.minor7;
      const spread = Math.max(0, Math.min(1, P('spread', 0))) * 0.025;
      for (const note of out) {
        iv.forEach((semi, idx) => {
          if (idx === 0) next.push({ ...note });
          else if (idx / Math.max(1, iv.length - 1) <= mix) next.push({ ...note, pitch: Math.max(0, Math.min(127, note.pitch + semi)), start: Math.max(0, note.start + idx * spread), velocity: note.velocity * (1 - idx * 0.04) });
        });
      }
    } else if (plugin.engine === 'velocity') {
      const g = P('gain', 1), curve = P('curve', 1.2), floor = P('floor', 0.05);
      next = out.map((note) => {
        const shaped = Math.max(floor, Math.min(1, Math.pow(note.velocity, curve) * g));
        return { ...note, velocity: note.velocity + (shaped - note.velocity) * mix };
      });
    } else if (plugin.engine === 'humanize') {
      const amount = Math.max(0, Math.min(1, P('amount', 0.25))) * mix;
      next = out.map((note) => ({ ...note, start: Math.max(0, note.start + (Math.random() - 0.5) * 0.06 * amount), velocity: Math.max(0.05, Math.min(1, note.velocity + (Math.random() - 0.5) * 0.18 * amount)) }));
    } else if (plugin.engine === 'echo') {
      const time = Math.max(0.0625, P('timeBeats', 0.25)), reps = Math.max(1, Math.min(6, Math.round(P('repeats', 2))));
      const fb = Math.max(0.05, Math.min(1, P('feedback', 0.65))), shift = Math.round(P('pitchShift', 0));
      for (const note of out) {
        next.push({ ...note });
        for (let k = 1; k <= reps; k++) {
          if (k / reps > mix) break;
          const start = note.start + time * k;
          if (start >= clipLength) break;
          next.push({ ...note, start, length: Math.min(note.length, clipLength - start), pitch: Math.max(0, Math.min(127, note.pitch + shift * k)), velocity: Math.max(0.05, note.velocity * Math.pow(fb, k)) });
        }
      }
    } else if (plugin.engine === 'scale') {
      // Snap notes in the chosen scale and root.
      const root = P('root', 0); const scaleName = S('scale', 'minor');
      const steps = ({ major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], pentatonicMinor: [0, 3, 5, 7, 10] } as Record<string, number[]>)[scaleName] || [0, 2, 3, 5, 7, 8, 10];
      const allowed = new Set<number>(); for (let o = -1; o <= 10; o++) for (const s of steps) allowed.add(root + o * 12 + s);
      next = out.map((note) => {
        if (allowed.has(Math.round(note.pitch)) || mix < Math.random()) return { ...note };
        let best = note.pitch, bestD = 99;
        for (const cand of allowed) { const d = Math.abs(cand - note.pitch); if (d < bestD) { bestD = d; best = cand; } }
        return { ...note, pitch: Math.max(0, Math.min(127, best)) };
      });
    } else {
      next = out;
    }
    out = next.filter((note) => note.start < clipLength && note.start >= 0);
  }
  return out;
}
