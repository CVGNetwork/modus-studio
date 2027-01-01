// MODUS Music Studio Pro — synthesized instrument library.
// Each engine renders real Web Audio sound in an AudioContext or OfflineAudioContext.
// These are original synthesized models, not recorded sample libraries.

import type { MPEngineId } from './types';

export type InstrumentPreset = {
  id: string;
  name: string;
  engine: MPEngineId;
  category: string;
  description: string;
  tags: string[];
  params: Record<string, number | string | boolean>;
};

export const INSTRUMENT_CATEGORIES: string[] = [
  'Analog', 'Digital', 'FM', 'Wavetable', 'Additive', 'Physical', 'Granular',
  'Bass', 'Keys', 'Organ', 'Strings', 'Orchestral', 'Brass', 'Woodwinds', 'Guitar',
  'Percussion', 'Cinematic', 'Ambient', 'Experimental', 'Leads', 'Pad', 'Sampler', 'Drums',
];

const P = (o: Record<string, number | string | boolean>): Record<string, number | string | boolean> => o;

const ANALOG_BASE = {
  wave1: 'sawtooth', wave2: 'sawtooth', detune: 8, mix: 0.7, sub: 0.25, noise: 0.03,
  cutoff: 2400, resonance: 2.2, envAmount: 0.55, attack: 0.008, decay: 0.28, sustain: 0.72, release: 0.24,
  lfoRate: 5.2, lfoDepth: 0.08, glide: 0,
};

function mk(
  id: string, name: string, engine: MPEngineId, category: string, description: string, tags: string[], params: Record<string, number | string | boolean>,
): InstrumentPreset {
  return { id, name, engine, category, description, tags, params };
}

/** Factory presets across every engine. IDs are stable and saved in project files. */
export const INSTRUMENT_PRESETS: InstrumentPreset[] = [
  // Analog
  mk('analog.saw_lead', 'Analog Saw Lead', 'analog', 'Leads', 'Two detuned saw oscillators through a resonant low-pass filter with envelope sweep.', ['analog', 'lead', 'saw'], P({ ...ANALOG_BASE, cutoff: 2600, resonance: 3.1, envAmount: 0.7 })),
  mk('analog.sub808', 'Sub 808 Bass', 'analog', 'Bass', 'Deep sine sub with a short pitch-drop feel, soft saturation edge and long decay.', ['808', 'bass', 'sub'], P({ ...ANALOG_BASE, wave1: 'sine', wave2: 'triangle', detune: 2, mix: 0.5, sub: 0.8, noise: 0, cutoff: 420, resonance: 1.2, envAmount: 0.15, attack: 0.004, decay: 0.65, sustain: 0.62, release: 0.3 })),
  mk('analog.supersaw_pad', 'Supersaw Pad', 'analog', 'Pad', 'Wide detuned saw stack with a soft filter envelope and slow release.', ['pad', 'wide', 'supersaw'], P({ ...ANALOG_BASE, detune: 22, mix: 0.85, sub: 0.1, noise: 0.05, cutoff: 1900, resonance: 1.6, envAmount: 0.35, attack: 0.35, decay: 0.8, sustain: 0.82, release: 1.1, lfoRate: 0.28, lfoDepth: 0.18 })),
  mk('analog.square_bass', 'Square Acid Bass', 'analog', 'Bass', 'Square-wave acid bass with high resonance and a snappy filter envelope.', ['acid', 'bass', 'square'], P({ ...ANALOG_BASE, wave1: 'square', wave2: 'sawtooth', detune: 3, mix: 0.6, sub: 0.5, noise: 0, cutoff: 780, resonance: 7.5, envAmount: 0.85, attack: 0.004, decay: 0.18, sustain: 0.35, release: 0.12, glide: 0.05 })),
  mk('analog.pluck_synth', 'Analog Pluck', 'analog', 'Analog', 'Short percussive saw/triangle pluck for arpeggios and stabs.', ['pluck', 'short'], P({ ...ANALOG_BASE, wave1: 'sawtooth', wave2: 'triangle', mix: 0.55, sub: 0.15, noise: 0.02, cutoff: 3400, resonance: 3.4, envAmount: 0.8, attack: 0.003, decay: 0.16, sustain: 0.08, release: 0.14 })),
  mk('analog.hoover', 'Rave Hoover', 'analog', 'Leads', 'Aggressive detuned rave lead with filter movement.', ['rave', 'lead', 'hard'], P({ ...ANALOG_BASE, wave1: 'sawtooth', wave2: 'square', detune: 35, mix: 0.9, sub: 0.2, noise: 0.1, cutoff: 3200, resonance: 4.2, envAmount: 0.5, attack: 0.02, decay: 0.4, sustain: 0.8, release: 0.2, lfoRate: 6.4, lfoDepth: 0.22 })),
  mk('analog.soft_keys', 'Analog Soft Keys', 'analog', 'Keys', 'Mellow triangle and sine keys for chords and pads.', ['keys', 'soft', 'chords'], P({ ...ANALOG_BASE, wave1: 'triangle', wave2: 'sine', detune: 6, mix: 0.55, sub: 0.2, noise: 0.01, cutoff: 1800, resonance: 1.3, envAmount: 0.3, attack: 0.02, decay: 0.5, sustain: 0.7, release: 0.55 })),
  mk('analog.brass_stab', 'Analog Brass Stab', 'analog', 'Brass', 'Punchy synthetic brass stab with a singing filter envelope.', ['brass', 'stab'], P({ ...ANALOG_BASE, wave1: 'sawtooth', wave2: 'square', detune: 11, mix: 0.8, sub: 0.12, noise: 0.04, cutoff: 1250, resonance: 2.6, envAmount: 0.72, attack: 0.035, decay: 0.32, sustain: 0.55, release: 0.2 })),
  mk('analog.studio_strings', 'Studio Strings Ensemble', 'analog', 'Strings', 'Synthetic string ensemble: detuned saws with slow bow attack and vibrato.', ['strings', 'ensemble'], P({ ...ANALOG_BASE, wave1: 'sawtooth', wave2: 'sawtooth', detune: 18, mix: 0.84, sub: 0.08, noise: 0.03, cutoff: 2350, resonance: 1.1, envAmount: 0.25, attack: 0.24, decay: 0.6, sustain: 0.84, release: 0.65, lfoRate: 5, lfoDepth: 0.06 })),
  mk('analog.orchestral_strings', 'Orchestral Strings', 'analog', 'Orchestral', 'Broad cinematic string section tone with soft attack and long release.', ['orchestral', 'strings', 'cinematic'], P({ ...ANALOG_BASE, wave1: 'sawtooth', wave2: 'triangle', detune: 24, mix: 0.86, sub: 0.15, noise: 0.04, cutoff: 2100, resonance: 0.9, envAmount: 0.22, attack: 0.42, decay: 0.8, sustain: 0.86, release: 1.2, lfoRate: 4.6, lfoDepth: 0.05 })),
  mk('analog.brass_section', 'Brass Section', 'analog', 'Brass', 'Warm synthetic brass ensemble with a brassy filter swell.', ['brass', 'orchestral'], P({ ...ANALOG_BASE, wave1: 'sawtooth', wave2: 'sawtooth', detune: 14, mix: 0.86, sub: 0.18, noise: 0.04, cutoff: 1050, resonance: 2.1, envAmount: 0.65, attack: 0.08, decay: 0.38, sustain: 0.68, release: 0.32, lfoRate: 5.1, lfoDepth: 0.04 })),
  mk('analog.woodwind', 'Flute & Reed Lead', 'analog', 'Woodwinds', 'Breathy synthetic flute and reed lead with gentle vibrato.', ['woodwind', 'flute', 'reed'], P({ ...ANALOG_BASE, wave1: 'sine', wave2: 'triangle', detune: 4, mix: 0.45, sub: 0.05, noise: 0.14, cutoff: 2900, resonance: 1.4, envAmount: 0.3, attack: 0.055, decay: 0.35, sustain: 0.8, release: 0.28, lfoRate: 5.6, lfoDepth: 0.1 })),
  mk('analog.grand', 'Studio Grand Tone', 'analog', 'Keys', 'Synthesized piano-like tone built from additive-style oscillator layers; not a recorded piano.', ['piano', 'keys', 'synthetic'], P({ ...ANALOG_BASE, wave1: 'triangle', wave2: 'sine', detune: 3, mix: 0.6, sub: 0.35, noise: 0.05, cutoff: 3200, resonance: 0.9, envAmount: 0.42, attack: 0.004, decay: 0.9, sustain: 0.35, release: 0.55 })),
  mk('analog.cinematic_braam', 'Cinematic Braam', 'analog', 'Cinematic', 'Low, wide brass-like braam for trailers and dark scores.', ['cinematic', 'trailer', 'low'], P({ ...ANALOG_BASE, wave1: 'sawtooth', wave2: 'square', detune: 26, mix: 0.9, sub: 0.55, noise: 0.08, cutoff: 760, resonance: 2.4, envAmount: 0.6, attack: 0.09, decay: 0.95, sustain: 0.76, release: 1.35, lfoRate: 0.34, lfoDepth: 0.2 })),
  mk('analog.ambient_pad', 'Ambient Sky Pad', 'analog', 'Ambient', 'Slow atmospheric pad with gentle filter drift and long tail.', ['ambient', 'pad', 'slow'], P({ ...ANALOG_BASE, wave1: 'sawtooth', wave2: 'triangle', detune: 20, mix: 0.75, sub: 0.2, noise: 0.14, cutoff: 1350, resonance: 1.8, envAmount: 0.25, attack: 0.8, decay: 1.2, sustain: 0.8, release: 1.8, lfoRate: 0.14, lfoDepth: 0.3 })),
  mk('analog.noise_sweep', 'Noise Sweep Generator', 'analog', 'Experimental', 'Filtered noise riser and sweep texture for transitions.', ['noise', 'sweep', 'texture'], P({ ...ANALOG_BASE, wave1: 'sine', wave2: 'sine', mix: 0, sub: 0, noise: 0.75, cutoff: 1500, resonance: 4.5, envAmount: 0.9, attack: 0.55, decay: 0.8, sustain: 0.7, release: 0.9, lfoRate: 0.35, lfoDepth: 0.35 })),

  // FM
  mk('fm.electric_piano', 'FM Electric Piano', 'fm', 'Keys', 'Classic two-operator FM electric piano with tine-like attack.', ['fm', 'ep', 'keys'], P({ ratio: 1, index: 2.2, indexDecay: 0.22, detune: 0, attack: 0.004, decay: 0.9, sustain: 0.32, release: 0.5, tone: 5200, modDecay: 0.6 })),
  mk('fm.bell', 'FM Crystal Bell', 'fm', 'Digital', 'Glass-like FM bell with inharmonic ratio and bright strike.', ['fm', 'bell', 'bright'], P({ ratio: 3.5, index: 4.5, indexDecay: 0.45, detune: 4, attack: 0.003, decay: 1.5, sustain: 0.12, release: 1.2, tone: 9500, modDecay: 1.1 })),
  mk('fm.bass', 'FM Growl Bass', 'fm', 'Bass', 'Dark FM bass with a moving modulation index for growl.', ['fm', 'bass', 'growl'], P({ ratio: 1, index: 3.6, indexDecay: 0.18, detune: 0, attack: 0.004, decay: 0.3, sustain: 0.55, release: 0.16, tone: 1300, modDecay: 0.32 })),
  mk('fm.epiano_tine', 'FM Tine Piano', 'fm', 'Keys', 'Brighter FM electric piano with a sharper bell tine layer.', ['fm', 'ep', 'tine'], P({ ratio: 2, index: 3.1, indexDecay: 0.14, detune: 3, attack: 0.003, decay: 0.75, sustain: 0.25, release: 0.42, tone: 6800, modDecay: 0.4 })),
  mk('fm.metal_pad', 'FM Metal Pad', 'fm', 'FM', 'Slow metallic pad from a high FM ratio and long release.', ['fm', 'pad', 'metal'], P({ ratio: 2.5, index: 2.4, indexDecay: 0.9, detune: 11, attack: 0.35, decay: 0.8, sustain: 0.7, release: 1.4, tone: 4600, modDecay: 0.8 })),
  mk('fm.bass_pluck', 'FM Bass Pluck', 'fm', 'Bass', 'Short FM pluck for synthwave bass lines.', ['fm', 'bass', 'pluck'], P({ ratio: 1, index: 3.2, indexDecay: 0.12, detune: 2, attack: 0.003, decay: 0.18, sustain: 0.12, release: 0.12, tone: 2500, modDecay: 0.2 })),
  mk('fm.drone', 'Experimental FM Drone', 'fm', 'Experimental', 'Slow inharmonic FM drone for experimental and industrial sound design.', ['fm', 'drone', 'experimental'], P({ ratio: 1.414, index: 5.2, indexDecay: 1.6, detune: 18, attack: 0.8, decay: 1.2, sustain: 0.8, release: 2.2, tone: 3400, modDecay: 1.5 })),

  // Wavetable
  mk('wt.morph_pad', 'Wavetable Morph Pad', 'wavetable', 'Wavetable', 'Harmonic wavetable pad that morphs from soft sine toward bright saw.', ['wavetable', 'pad', 'morph'], P({ morph: 0.65, harmonics: 14, cutoff: 2300, resonance: 1.6, attack: 0.32, decay: 0.8, sustain: 0.8, release: 1.1, detune: 14 })),
  mk('wt.digital_pluck', 'Digital Pluck', 'wavetable', 'Digital', 'Clean digital pluck with a bright attack and tight decay.', ['wavetable', 'pluck', 'digital'], P({ morph: 0.85, harmonics: 18, cutoff: 3800, resonance: 2.4, attack: 0.002, decay: 0.18, sustain: 0.08, release: 0.16, detune: 5 })),
  mk('wt.choir_wave', 'Wavetable Choir', 'wavetable', 'Ambient', 'Vowel-like wavetable pad with slow attack.', ['wavetable', 'choir', 'pad'], P({ morph: 0.4, harmonics: 10, cutoff: 1700, resonance: 3.2, attack: 0.45, decay: 0.9, sustain: 0.82, release: 1.3, detune: 9 })),
  mk('wt.growl_bass', 'Wavetable Growl Bass', 'wavetable', 'Bass', 'Aggressive wavetable bass with high resonance.', ['wavetable', 'bass', 'growl'], P({ morph: 0.92, harmonics: 20, cutoff: 820, resonance: 5.2, attack: 0.004, decay: 0.28, sustain: 0.6, release: 0.15, detune: 4 })),
  mk('wt.lead_sync', 'Wavetable Sync Lead', 'wavetable', 'Leads', 'Bright hard-edged wavetable lead for modern electronic hooks.', ['wavetable', 'lead'], P({ morph: 0.78, harmonics: 16, cutoff: 3100, resonance: 2.8, attack: 0.005, decay: 0.3, sustain: 0.72, release: 0.22, detune: 10 })),
  mk('wt.bell_glass', 'Wavetable Glass', 'wavetable', 'Digital', 'Sparkling glassy wavetable tone with long shimmer.', ['wavetable', 'bell', 'glass'], P({ morph: 0.2, harmonics: 22, cutoff: 7200, resonance: 1.2, attack: 0.004, decay: 1.3, sustain: 0.18, release: 1.1, detune: 6 })),
  mk('wt.grand_stage', 'Bright Stage Piano', 'wavetable', 'Keys', 'Bright synthesized stage-piano tone; not a sampled piano.', ['wavetable', 'piano', 'keys'], P({ morph: 0.55, harmonics: 12, cutoff: 4200, resonance: 0.9, attack: 0.003, decay: 0.95, sustain: 0.32, release: 0.5, detune: 4 })),

  // Additive
  mk('add.organ', 'Drawbar Organ', 'additive', 'Organ', 'Tonewheel-style drawbar organ built from summed sine harmonics.', ['additive', 'organ', 'drawbar'], P({ h1: 1, h2: 0.7, h3: 0.5, h4: 0.32, h5: 0.2, h6: 0.16, h7: 0.1, h8: 0.08, attack: 0.008, decay: 0.12, sustain: 0.9, release: 0.14, vibrato: 0.08, perc: 0.2 })),
  mk('add.glass', 'Additive Glass', 'additive', 'Additive', 'Glassy additive bell with sparse upper harmonics.', ['additive', 'glass', 'bell'], P({ h1: 1, h2: 0.1, h3: 0.45, h4: 0.08, h5: 0.3, h6: 0.12, h7: 0.2, h8: 0.05, attack: 0.004, decay: 1.2, sustain: 0.15, release: 1, vibrato: 0.03, perc: 0.1 })),
  mk('add.pad', 'Additive Dream Pad', 'additive', 'Additive', 'Warm evolving additive pad with soft harmonic bloom.', ['additive', 'pad', 'dreamy'], P({ h1: 1, h2: 0.55, h3: 0.42, h4: 0.3, h5: 0.22, h6: 0.16, h7: 0.1, h8: 0.07, attack: 0.45, decay: 0.9, sustain: 0.8, release: 1.2, vibrato: 0.06, perc: 0 })),
  mk('add.bright_pluck', 'Additive Bright Pluck', 'additive', 'Additive', 'Clear additive pluck with plenty of upper partials.', ['additive', 'pluck'], P({ h1: 1, h2: 0.6, h3: 0.5, h4: 0.4, h5: 0.35, h6: 0.25, h7: 0.2, h8: 0.16, attack: 0.002, decay: 0.22, sustain: 0.1, release: 0.2, vibrato: 0, perc: 0.3 })),
  mk('add.brass_organ', 'Additive Brass Organ', 'additive', 'Brass', 'Reedy additive brass/organ hybrid with a bright reed edge.', ['additive', 'brass', 'organ'], P({ h1: 1, h2: 0.85, h3: 0.62, h4: 0.46, h5: 0.32, h6: 0.22, h7: 0.16, h8: 0.1, attack: 0.03, decay: 0.3, sustain: 0.72, release: 0.24, vibrato: 0.05, perc: 0.15 })),

  // Physical
  mk('phys.pluck_guitar', 'Nylon Guitar Tone', 'physical', 'Guitar', 'Karplus-Strong plucked string model with soft nylon damping.', ['physical', 'guitar', 'pluck'], P({ mode: 'pluck', decay: 0.86, brightness: 3200, damping: 0.55, attack: 0.002, sustain: 0.12, release: 0.3, noise: 0.5 })),
  mk('phys.electric_guitar', 'Clean Electric Guitar Tone', 'physical', 'Physical', 'Brighter plucked-string model with a longer sustain.', ['physical', 'guitar', 'clean'], P({ mode: 'pluck', decay: 0.93, brightness: 5600, damping: 0.3, attack: 0.002, sustain: 0.22, release: 0.45, noise: 0.42 })),
  mk('phys.upright_bass', 'Upright Bass Tone', 'physical', 'Bass', 'Round plucked upright bass string model.', ['physical', 'bass', 'upright'], P({ mode: 'pluck', decay: 0.9, brightness: 950, damping: 0.7, attack: 0.004, sustain: 0.16, release: 0.28, noise: 0.45 })),
  mk('phys.mallet', 'Wood Mallet', 'physical', 'Percussion', 'Short modal mallet tone for marimba and wooden percussion.', ['physical', 'mallet', 'percussion'], P({ mode: 'mallet', decay: 0.9, brightness: 2600, damping: 0.5, attack: 0.002, sustain: 0.04, release: 0.22, noise: 0.3 })),
  mk('phys.kalimba', 'Kalimba Pluck', 'physical', 'Percussion', 'Small metal-tine pluck model with quick decay.', ['physical', 'kalimba', 'pluck'], P({ mode: 'mallet', decay: 0.94, brightness: 4200, damping: 0.4, attack: 0.001, sustain: 0.02, release: 0.3, noise: 0.35 })),

  // Granular
  mk('gr.texture', 'Granular Cloud Texture', 'granular', 'Granular', 'Clouds of short grains scattered around the played pitch.', ['granular', 'texture', 'cloud'], P({ grainMs: 55, density: 28, spread: 0.7, tone: 1, attack: 0.08, release: 0.4 })),
  mk('gr.riser', 'Granular Riser', 'granular', 'Cinematic', 'Dense rising grain cluster for builds and transitions.', ['granular', 'riser', 'cinematic'], P({ grainMs: 32, density: 60, spread: 1.2, tone: 1.7, attack: 0.2, release: 0.5, rise: 1 })),
  mk('gr.ambient_drift', 'Granular Ambient Drift', 'granular', 'Ambient', 'Sparse, wide grains with soft tails.', ['granular', 'ambient', 'drift'], P({ grainMs: 120, density: 14, spread: 0.45, tone: 0.7, attack: 0.3, release: 0.9 })),
  mk('gr.noise_choir', 'Granular Noise Choir', 'granular', 'Experimental', 'High-density noisy grain cluster with broad spread.', ['granular', 'noise', 'experimental'], P({ grainMs: 80, density: 44, spread: 1.6, tone: 1.3, attack: 0.1, release: 0.6 })),
  mk('gr.rain', 'Granular Rain Texture', 'granular', 'Ambient', 'Fine high grains like rain on glass.', ['granular', 'rain', 'texture'], P({ grainMs: 18, density: 85, spread: 2, tone: 2.6, attack: 0.05, release: 0.5 })),

  // Sampler
  mk('smp.init', 'Sampler Init', 'sampler', 'Sampler', 'Basic sampler slot. Load an audio asset into the instrument to play it chromatically.', ['sampler', 'init'], P({ sampleAssetId: '', loop: false, attack: 0.003, release: 0.12, gain: 0.85, tune: 0, startSec: 0 })),
  mk('smp.chop', 'Sampler Chop', 'sampler', 'Sampler', 'One-shot sampler slice with a tight envelope for chopped beats.', ['sampler', 'chop', 'oneshot'], P({ sampleAssetId: '', loop: false, attack: 0.001, release: 0.04, gain: 0.9, tune: 0, startSec: 0 })),
  mk('smp.loop_pad', 'Sampler Loop Pad', 'sampler', 'Sampler', 'Looped sampler pad with a soft attack and long release.', ['sampler', 'loop', 'pad'], P({ sampleAssetId: '', loop: true, attack: 0.25, release: 0.8, gain: 0.8, tune: 0, startSec: 0 })),
  mk('smp.oneshot', 'Sampler One Shot', 'sampler', 'Sampler', 'Full-length sampler playback at the original speed.', ['sampler', 'oneshot'], P({ sampleAssetId: '', loop: false, attack: 0.001, release: 0.03, gain: 0.9, tune: 0, startSec: 0 })),

  // Drum machine
  mk('drum.machine', 'MODUS Drum Machine', 'drum', 'Drums', 'Synthesized drum kit: kick=36, rim=37, snare=38, clap=39, closed hat=42, open hat=46, toms=41/45/47, crash=49, ride=51, cowbell=56.', ['drums', 'kit', 'synthesizer'], P({ tune: 0, decay: 1, noise: 1, punch: 0.6 })),
  mk('drum.808_kit', '808 Electro Kit', 'drum', 'Drums', 'Deep long-decay electronic kit for trap and electro beats.', ['808', 'drums', 'electro'], P({ tune: -2, decay: 1.6, noise: 0.8, punch: 0.8 })),
  mk('drum.acoustic_kit', 'Studio Acoustic Kit', 'drum', 'Drums', 'Punchier acoustic-style synthesized kit with a balanced noise mix.', ['acoustic', 'drums'], P({ tune: 0, decay: 0.9, noise: 1.25, punch: 1 })),
  mk('drum.lofi_kit', 'Lo-fi Dust Kit', 'drum', 'Drums', 'Softer kit with shorter decay for dusty lo-fi rhythms.', ['lofi', 'drums', 'dusty'], P({ tune: -1, decay: 0.65, noise: 0.7, punch: 0.4 })),
];

const DEFAULT_ANALOG = instrumentPresetByIdInternal('analog.saw_lead');

function instrumentPresetByIdInternal(id: string): InstrumentPreset {
  return INSTRUMENT_PRESETS.find((p) => p.id === id) || INSTRUMENT_PRESETS[0];
}

export function instrumentPresetById(id: string): InstrumentPreset {
  return instrumentPresetByIdInternal(id);
}

export function instrumentPresetsByEngine(engine: MPEngineId): InstrumentPreset[] {
  return INSTRUMENT_PRESETS.filter((p) => p.engine === engine);
}

export function normalizeInstrumentPreset(raw: any): InstrumentPreset | null {
  if (!raw || typeof raw !== 'object') return null;
  const engines: MPEngineId[] = ['analog', 'fm', 'wavetable', 'additive', 'physical', 'granular', 'sampler', 'drum'];
  if (typeof raw.name !== 'string' || !raw.name.trim()) return null;
  if (!engines.includes(raw.engine)) return null;
  const params: Record<string, number | string | boolean> = {};
  if (raw.params && typeof raw.params === 'object') {
    for (const [k, v] of Object.entries(raw.params).slice(0, 64)) {
      if (typeof v === 'number' && Number.isFinite(v)) params[k.slice(0, 32)] = Math.max(-100000, Math.min(100000, v));
      else if (typeof v === 'boolean' || typeof v === 'string') params[k.slice(0, 32)] = typeof v === 'string' ? v.slice(0, 120) : v;
    }
  }
  const id = typeof raw.id === 'string' && /^[\w.-]{3,80}$/.test(raw.id) ? raw.id : `user.${raw.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'preset'}`;
  return {
    id,
    name: raw.name.trim().slice(0, 70),
    engine: raw.engine,
    category: typeof raw.category === 'string' && raw.category.trim() ? raw.category.trim().slice(0, 40) : 'Analog',
    description: typeof raw.description === 'string' ? raw.description.slice(0, 300) : 'User instrument preset.',
    tags: Array.isArray(raw.tags) ? raw.tags.filter((t: any) => typeof t === 'string').slice(0, 12) : ['user'],
    params,
  };
}

// ---------- shared helpers ----------

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);
const num = (v: any, d: number) => (Number.isFinite(Number(v)) ? Number(v) : d);
const str = (v: any, d: string) => (typeof v === 'string' && v ? v : d);
const bool = (v: any, d = false) => (typeof v === 'boolean' ? v : d);

const noiseBuffers = new WeakMap<BaseAudioContext, AudioBuffer>();
function getNoise(ctx: BaseAudioContext): AudioBuffer {
  const hit = noiseBuffers.get(ctx);
  if (hit) return hit;
  const len = Math.max(1, Math.floor(ctx.sampleRate * 1.5));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let s = 0x1234567;
  for (let i = 0; i < len; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    d[i] = (s / 4294967296) * 2 - 1;
  }
  noiseBuffers.set(ctx, buf);
  return buf;
}

function noiseSource(ctx: BaseAudioContext, loop = false): AudioBufferSourceNode {
  const src = ctx.createBufferSource();
  src.buffer = getNoise(ctx);
  src.loop = loop;
  return src;
}

/** Deterministic pseudo-random generator for repeatable grain clouds. */
function rng(seed: number): () => number {
  let a = (Math.floor(seed) || 1) >>> 0;
  return () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return a / 4294967296;
  };
}

function ampEnvelope(param: AudioParam, start: number, end: number, peak: number, a: number, d: number, s: number, r: number) {
  const atk = Math.max(0.002, a);
  const dec = Math.max(0.005, d);
  const rel = Math.max(0.01, r);
  const p = Math.max(0.0001, peak);
  const sus = Math.max(0.0001, p * clamp(s, 0, 1));
  param.setValueAtTime(0.0001, start);
  param.linearRampToValueAtTime(p, start + atk);
  param.linearRampToValueAtTime(sus, start + atk + dec);
  const relStart = Math.max(start + atk + 0.001, end);
  if (typeof (param as any).cancelAndHoldAtTime === 'function') {
    try { (param as any).cancelAndHoldAtTime(relStart); } catch { /* offline fallback */ }
  }
  param.setTargetAtTime(0.0001, relStart, rel / 3.2);
  return relStart + rel + 0.12;
}

function safeStop(src: AudioScheduledSourceNode, at: number, sources: AudioScheduledSourceNode[]) {
  sources.push(src);
  try { src.stop(Math.max(0, at)); } catch { /* already stopped */ }
}

function cleanup(sources: AudioScheduledSourceNode[]) {
  return () => { for (const s of sources) { try { s.stop(); } catch { /* not started or already stopped */ } } };
}

// ---------- engine voices ----------

function analogVoice(ctx: BaseAudioContext, dest: AudioNode, p: InstrumentPreset, pitch: number, vel: number, start: number, dur: number): { stop: () => void } {
  const pr = p.params;
  const freq = mtof(pitch);
  const sources: AudioScheduledSourceNode[] = [];
  const end = start + Math.max(0.02, dur);
  const amp = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  const cutoff = clamp(num(pr.cutoff, 2400), 40, 18000);
  const q = clamp(num(pr.resonance, 2), 0.1, 22);
  filter.Q.value = q;
  const attack = num(pr.attack, 0.008), decay = num(pr.decay, 0.28), sustain = num(pr.sustain, 0.7), release = num(pr.release, 0.24);
  const envAmt = num(pr.envAmount, 0.55);
  const peakCut = clamp(cutoff * Math.pow(2, envAmt * 4), 40, 18000);
  const susCut = clamp(cutoff * Math.pow(2, envAmt * 4 * clamp(sustain, 0, 1)), 40, 18000);
  const fA = Math.max(0.002, attack), fD = Math.max(0.005, decay);
  filter.frequency.setValueAtTime(cutoff, start);
  filter.frequency.linearRampToValueAtTime(peakCut, start + fA);
  filter.frequency.linearRampToValueAtTime(susCut, start + fA + fD);
  const filterEnd = end;
  filter.frequency.setTargetAtTime(cutoff, filterEnd, Math.max(0.004, Math.max(0.01, release) / 3.2));
  filter.connect(amp).connect(dest);

  const glide = clamp(num(pr.glide, 0), 0, 1);
  const mkOsc = (wave: string, ratio: number, detune: number, level: number) => {
    if (level <= 0.001) return;
    const osc = ctx.createOscillator();
    const w = wave === 'sine' || wave === 'triangle' || wave === 'sawtooth' || wave === 'square' ? wave : (wave === 'saw' ? 'sawtooth' : wave === 'tri' ? 'triangle' : 'sawtooth');
    osc.type = w as OscillatorType;
    const target = freq * ratio;
    if (glide > 0.001) {
      osc.frequency.setValueAtTime(Math.max(10, target * Math.pow(2, -3 / 12)), start);
      osc.frequency.exponentialRampToValueAtTime(Math.max(10, target), start + Math.max(0.02, glide));
    } else {
      osc.frequency.setValueAtTime(target, start);
    }
    osc.detune.value = detune;
    const g = ctx.createGain();
    g.gain.value = level;
    osc.connect(g).connect(filter);
    safeStop(osc, end + release + 0.4, sources);
    osc.start(start);
  };
  const mix = clamp(num(pr.mix, 0.7), 0, 1);
  const detune = num(pr.detune, 8);
  mkOsc(str(pr.wave1, 'sawtooth'), 1, -detune * 0.5, 0.45);
  mkOsc(str(pr.wave2, 'sawtooth'), 1, detune * 0.5, 0.45 * mix);
  if (num(pr.sub, 0) > 0.001) mkOsc('sine', 0.5, 0, clamp(num(pr.sub, 0), 0, 1) * 0.55);
  if (num(pr.noise, 0) > 0.001) {
    const ns = noiseSource(ctx, true);
    const ng = ctx.createGain(); ng.gain.value = clamp(num(pr.noise, 0), 0, 1) * 0.25;
    ns.connect(ng).connect(filter);
    ns.start(start);
    safeStop(ns, end + release + 0.45, sources);
  }
  if (num(pr.lfoDepth, 0) > 0.001) {
    const lfo = ctx.createOscillator();
    lfo.frequency.value = clamp(num(pr.lfoRate, 5), 0.05, 30);
    const lg = ctx.createGain();
    lg.gain.value = clamp(num(pr.lfoDepth, 0), 0, 1) * cutoff * 0.35;
    lfo.connect(lg).connect(filter.frequency);
    lfo.start(start);
    safeStop(lfo, end + release + 0.5, sources);
  }
  const stopAll = ampEnvelope(amp.gain, start, end, vel * 0.3, attack, decay, sustain, release);
  for (const s of sources) { try { s.stop(Math.max(stopAll, end + release + 0.25)); } catch { /* noop */ } }
  return { stop: cleanup(sources) };
}

function fmVoice(ctx: BaseAudioContext, dest: AudioNode, p: InstrumentPreset, pitch: number, vel: number, start: number, dur: number): { stop: () => void } {
  const pr = p.params;
  const freq = mtof(pitch);
  const sources: AudioScheduledSourceNode[] = [];
  const end = start + Math.max(0.02, dur);
  const attack = num(pr.attack, 0.005), decay = num(pr.decay, 0.8), sustain = num(pr.sustain, 0.3), release = num(pr.release, 0.4);
  const ratio = clamp(num(pr.ratio, 1), 0.25, 16);
  const index = clamp(num(pr.index, 2), 0, 20);
  const indexDecay = Math.max(0.02, num(pr.indexDecay, 0.2));
  const detune = num(pr.detune, 0);
  const carrier = ctx.createOscillator();
  carrier.type = 'sine'; carrier.frequency.value = freq; carrier.detune.value = detune;
  const mod = ctx.createOscillator();
  mod.type = 'sine'; mod.frequency.value = freq * ratio;
  const modGain = ctx.createGain();
  modGain.gain.setValueAtTime(Math.max(0.01, freq * index), start);
  modGain.gain.exponentialRampToValueAtTime(Math.max(0.01, freq * index * 0.12), start + indexDecay);
  mod.connect(modGain).connect(carrier.frequency);
  const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = clamp(num(pr.tone, 6000), 200, 18000); tone.Q.value = 0.7;
  const amp = ctx.createGain();
  carrier.connect(tone).connect(amp).connect(dest);
  const stopAt = ampEnvelope(amp.gain, start, end, vel * 0.3, attack, decay, sustain, release);
  carrier.start(start); mod.start(start);
  safeStop(carrier, stopAt, sources); safeStop(mod, stopAt + 0.01, sources);
  return { stop: cleanup(sources) };
}

function periodicWave(ctx: BaseAudioContext, imag: number[], real?: number[]): PeriodicWave {
  const r = new Float32Array(imag.length);
  const im = new Float32Array(imag.length);
  for (let i = 0; i < imag.length; i++) { im[i] = imag[i] || 0; r[i] = real?.[i] || 0; }
  return ctx.createPeriodicWave(r, im, { disableNormalization: false });
}

function wavetableVoice(ctx: BaseAudioContext, dest: AudioNode, p: InstrumentPreset, pitch: number, vel: number, start: number, dur: number): { stop: () => void } {
  const pr = p.params;
  const freq = mtof(pitch);
  const sources: AudioScheduledSourceNode[] = [];
  const end = start + Math.max(0.02, dur);
  const harmonics = clamp(Math.round(num(pr.harmonics, 14)), 2, 32);
  const morph = clamp(num(pr.morph, 0.5), 0, 1);
  const im = new Array(harmonics + 1).fill(0);
  const re = new Array(harmonics + 1).fill(0);
  for (let n = 1; n <= harmonics; n++) {
    const odd = n % 2 === 1;
    im[n] = (1 / n) * (odd ? 1 : morph) * (1 - morph * 0.25);
    re[n] = (1 / n) * morph * 0.2 * (odd ? 1 : -0.5);
  }
  const wave = periodicWave(ctx, im, re);
  const makeOsc = (detune: number, level: number) => {
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    osc.frequency.value = freq; osc.detune.value = detune;
    const g = ctx.createGain(); g.gain.value = level;
    osc.connect(g);
    return { osc, g };
  };
  const detune = num(pr.detune, 8);
  const main = makeOsc(-detune * 0.5, 0.52);
  const second = makeOsc(detune * 0.5, 0.4);
  const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = clamp(num(pr.cutoff, 2400), 60, 18000); filter.Q.value = clamp(num(pr.resonance, 1.6), 0.1, 18);
  const amp = ctx.createGain();
  main.g.connect(filter); second.g.connect(filter); filter.connect(amp).connect(dest);
  const attack = num(pr.attack, 0.01), decay = num(pr.decay, 0.4), sustain = num(pr.sustain, 0.7), release = num(pr.release, 0.3);
  const stopAt = ampEnvelope(amp.gain, start, end, vel * 0.3, attack, decay, sustain, release);
  main.osc.start(start); second.osc.start(start);
  safeStop(main.osc, stopAt, sources); safeStop(second.osc, stopAt, sources);
  return { stop: cleanup(sources) };
}

function additiveVoice(ctx: BaseAudioContext, dest: AudioNode, p: InstrumentPreset, pitch: number, vel: number, start: number, dur: number): { stop: () => void } {
  const pr = p.params;
  const freq = mtof(pitch);
  const sources: AudioScheduledSourceNode[] = [];
  const end = start + Math.max(0.02, dur);
  const harmonics = 8;
  const im = new Array(harmonics + 1).fill(0);
  for (let n = 1; n <= harmonics; n++) im[n] = clamp(num(pr[`h${n}`], n === 1 ? 1 : 0), 0, 1.5);
  const wave = periodicWave(ctx, im);
  const osc = ctx.createOscillator();
  osc.setPeriodicWave(wave);
  osc.frequency.value = freq;
  const vibrato = clamp(num(pr.vibrato, 0), 0, 1);
  if (vibrato > 0.001) {
    const lfo = ctx.createOscillator(); lfo.frequency.value = 5.2;
    const lg = ctx.createGain(); lg.gain.value = vibrato * 14;
    lfo.connect(lg).connect(osc.detune); lfo.start(start);
    safeStop(lfo, end + num(pr.release, 0.3) + 0.3, sources);
  }
  const perc = clamp(num(pr.perc, 0), 0, 1);
  const amp = ctx.createGain();
  const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 8000; tone.Q.value = 0.7;
  if (perc > 0.01) {
    // Add a short upper-harmonic click for organ percussion / mallet attack.
    const clickIm = new Array(10).fill(0); clickIm[3] = 0.7; clickIm[6] = 0.4;
    const clickOsc = ctx.createOscillator(); clickOsc.setPeriodicWave(periodicWave(ctx, clickIm)); clickOsc.frequency.value = freq * 2;
    const cg = ctx.createGain(); cg.gain.setValueAtTime(vel * perc * 0.16, start); cg.gain.exponentialRampToValueAtTime(0.0001, start + 0.14);
    clickOsc.connect(cg).connect(tone); clickOsc.start(start);
    safeStop(clickOsc, start + 0.2, sources);
  }
  osc.connect(tone).connect(amp).connect(dest);
  const stopAt = ampEnvelope(amp.gain, start, end, vel * 0.32, num(pr.attack, 0.01), num(pr.decay, 0.2), num(pr.sustain, 0.8), num(pr.release, 0.2));
  osc.start(start);
  safeStop(osc, stopAt, sources);
  return { stop: cleanup(sources) };
}

function physicalVoice(ctx: BaseAudioContext, dest: AudioNode, p: InstrumentPreset, pitch: number, vel: number, start: number, dur: number, sampleBuffers?: Record<string, AudioBuffer>): { stop: () => void } {
  const pr = p.params;
  const freq = mtof(pitch);
  const sources: AudioScheduledSourceNode[] = [];
  const end = start + Math.max(0.02, dur);
  const attack = num(pr.attack, 0.002), decay = num(pr.decay, 0.9), sustain = num(pr.sustain, 0.12), release = num(pr.release, 0.3);
  const brightness = clamp(num(pr.brightness, 3200), 200, 14000);
  const mode = str(pr.mode, 'pluck');
  const amp = ctx.createGain();
  ampEnvelope(amp.gain, start, end, vel * 0.34, attack, Math.max(0.05, 0.4 + decay * 0.5), sustain, release);
  if (mode === 'mallet') {
    // Modal mallet: a few decaying partials.
    const partials = [[1, 1], [2.76, 0.42], [5.4, 0.22], [8.93, 0.1]];
    const out = ctx.createGain();
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = brightness; lp.Q.value = 0.7;
    lp.connect(amp); amp.connect(dest);
    for (const [ratio, level] of partials) {
      const freqRatio = freq * ratio;
      if (freqRatio > 18000) continue;
      const osc = ctx.createOscillator(); osc.type = 'sine'; osc.frequency.value = freqRatio;
      const g = ctx.createGain();
      const lifetime = Math.max(0.12, (0.25 + decay * 0.8) / Math.pow(ratio, 0.6));
      g.gain.setValueAtTime(0.0001, start);
      g.gain.linearRampToValueAtTime(level * 0.8, start + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, start + lifetime);
      osc.connect(g).connect(lp);
      osc.start(start);
      safeStop(osc, Math.max(end + release + 0.1, start + lifetime + 0.05), sources);
    }
    out.gain.value = 1;
    return { stop: cleanup(sources) };
  }
  // Karplus-Strong style plucked string: filtered noise burst into a short feedback delay.
  const delaySec = clamp(1 / Math.max(40, freq), 0.0007, 0.06);
  const delay = ctx.createDelay(0.12);
  delay.delayTime.value = delaySec;
  const damp = ctx.createBiquadFilter();
  damp.type = 'lowpass';
  const cutoff = clamp(brightness * (0.35 + clamp(num(pr.damping, 0.5), 0, 1) * 0.25), 150, 12000);
  damp.frequency.value = cutoff; damp.Q.value = 0.7;
  const fb = ctx.createGain();
  fb.gain.value = clamp(0.74 + decay * 0.18, 0.5, 0.985);
  const burst = noiseSource(ctx, false);
  const burstDur = Math.max(0.01, delaySec * 2);
  const burstGain = ctx.createGain();
  burstGain.gain.setValueAtTime(0.0001, start);
  burstGain.gain.linearRampToValueAtTime(vel * num(pr.noise, 0.5) * 1.5, start + 0.001);
  burstGain.gain.exponentialRampToValueAtTime(0.0001, start + burstDur);
  burst.connect(burstGain).connect(delay);
  delay.connect(damp).connect(fb).connect(delay);
  damp.connect(amp).connect(dest);
  burst.start(start);
  safeStop(burst, start + burstDur + 0.02, sources);
  // Delay feedback never stops on its own; stop the source feeding it and let the gain envelope mute the tail.
  const stopAt = end + release + 0.35;
  // A tiny keep-alive source is not needed for offline rendering; stop loop by muting feedback at stop time.
  fb.gain.setValueAtTime(fb.gain.value, Math.max(start, stopAt - 0.02));
  fb.gain.linearRampToValueAtTime(0.0001, stopAt);
  // The delay output path also fades with amp (above), so the sound is silent after stopAt.
  // For live contexts, a dedicated low-level source keeps the graph alive until stopAt then stops.
  return { stop: cleanup(sources) };
}

function granularVoice(ctx: BaseAudioContext, dest: AudioNode, p: InstrumentPreset, pitch: number, vel: number, start: number, dur: number, sampleBuffers?: Record<string, AudioBuffer>): { stop: () => void } {
  const pr = p.params;
  const sources: AudioScheduledSourceNode[] = [];
  const total = Math.max(0.05, dur);
  const grainSec = clamp(num(pr.grainMs, 55), 8, 400) / 1000;
  const density = clamp(num(pr.density, 28), 2, 120);
  const count = clamp(Math.round(density * total), 4, 72);
  const spread = clamp(num(pr.spread, 0.7), 0, 3);
  const tone = clamp(num(pr.tone, 1), 0.2, 5);
  const rise = clamp(num(pr.rise, 0), 0, 1);
  const rnd = rng(pitch * 7919 + Math.round(start * 1000) + 17);
  const base = mtof(pitch) * tone;
  const buf = sampleBuffers ? Object.values(sampleBuffers)[0] : undefined;
  const master = ctx.createGain();
  master.gain.value = clamp(vel, 0.05, 1) * 0.24 / Math.sqrt(count);
  master.connect(dest);
  const attack = Math.max(0.01, num(pr.attack, 0.08));
  const release = Math.max(0.02, num(pr.release, 0.4));
  for (let i = 0; i < count; i++) {
    const frac = (i + rnd()) / count;
    const at = start + Math.min(total, frac * total);
    const len = Math.min(grainSec, Math.max(0.008, total - (at - start) + 0.02));
    const pitchMul = Math.pow(2, ((rnd() - 0.5) * spread * 24 + rise * frac * 12) / 12);
    const pan = ctx.createStereoPanner(); pan.pan.value = (rnd() - 0.5) * 1.3;
    const g = ctx.createGain();
    const env = 0.55 + rnd() * 0.45;
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(env, at + Math.min(0.012, len * 0.4));
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    g.connect(pan).connect(master);
    if (buf && buf.duration > 0.01) {
      const src = ctx.createBufferSource(); src.buffer = buf;
      src.playbackRate.value = clamp(pitchMul * Math.pow(2, (pitch - 60) / 12), 0.25, 4);
      const maxOff = Math.max(0, buf.duration - len * src.playbackRate.value - 0.01);
      src.connect(g);
      src.start(at, rnd() * maxOff, len + 0.01);
      safeStop(src, at + len + 0.05, sources);
    } else {
      const osc = ctx.createOscillator();
      osc.type = rnd() > 0.55 ? 'sine' : 'triangle';
      osc.frequency.value = clamp(base * pitchMul * (0.75 + rnd() * 0.5), 20, 18000);
      osc.connect(g);
      osc.start(at);
      safeStop(osc, at + len + 0.03, sources);
    }
  }
  // envelope on master for soft attack / release
  master.gain.setValueAtTime(0.0001, start);
  master.gain.linearRampToValueAtTime(clamp(vel, 0.05, 1) * 0.24 / Math.sqrt(count), start + attack);
  master.gain.setTargetAtTime(0.0001, start + total, release / 3.2);
  return { stop: cleanup(sources) };
}

function samplerVoice(ctx: BaseAudioContext, dest: AudioNode, p: InstrumentPreset, pitch: number, vel: number, start: number, dur: number, sampleBuffers?: Record<string, AudioBuffer>): { stop: () => void } {
  const pr = p.params;
  const sources: AudioScheduledSourceNode[] = [];
  const end = start + Math.max(0.02, dur);
  const attack = Math.max(0.001, num(pr.attack, 0.003)), release = Math.max(0.01, num(pr.release, 0.12));
  const gainVal = clamp(num(pr.gain, 0.85), 0, 2);
  const loop = bool(pr.loop, false);
  const wantId = typeof pr.sampleAssetId === 'string' ? pr.sampleAssetId : '';
  const buf = (sampleBuffers && (sampleBuffers[wantId] || Object.values(sampleBuffers)[0])) || null;
  const amp = ctx.createGain();
  amp.connect(dest);
  if (buf) {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = loop;
    const rate = clamp(Math.pow(2, (pitch - 60 + num(pr.tune, 0)) / 12), 0.06, 16);
    src.playbackRate.value = rate;
    src.connect(amp);
    const stopAt = ampEnvelope(amp.gain, start, end, vel * gainVal, attack, 0.01, 1, release);
    const off = clamp(num(pr.startSec, 0), 0, Math.max(0, buf.duration - 0.01));
    if (loop) src.start(start, off);
    else src.start(start, off, Math.max(0.01, Math.min(buf.duration - off, (dur + release) * rate)));
    safeStop(src, stopAt + 0.02, sources);
    return { stop: cleanup(sources) };
  }
  // No sample is loaded: fall back to a soft synth tone so the note still plays, and never claim sample playback.
  const osc = ctx.createOscillator(); osc.type = 'triangle'; osc.frequency.value = mtof(pitch);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2400;
  osc.connect(lp).connect(amp);
  const stopAt = ampEnvelope(amp.gain, start, end, vel * 0.24 * gainVal, attack, 0.12, 0.5, release);
  osc.start(start);
  safeStop(osc, stopAt, sources);
  return { stop: cleanup(sources) };
}

// ---------- synthesized drum machine ----------

function drumVoice(ctx: BaseAudioContext, dest: AudioNode, p: InstrumentPreset, pitch: number, vel: number, start: number, sampleBuffers?: Record<string, AudioBuffer>): { stop: () => void } {
  const pr = p.params;
  const sources: AudioScheduledSourceNode[] = [];
  const tune = clamp(num(pr.tune, 0), -12, 12);
  const decayScale = clamp(num(pr.decay, 1), 0.2, 3);
  const noiseAmt = clamp(num(pr.noise, 1), 0, 2);
  const punch = clamp(num(pr.punch, 0.6), 0, 1.5);
  const t = start;
  const stopAfter = (node: AudioScheduledSourceNode, max: number) => safeStop(node, t + max, sources);
  const noiseHit = (filterType: BiquadFilterType, hz: number, q: number, peak: number, hold: number, extraDecay = 0.01) => {
    const src = noiseSource(ctx, false);
    const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = Math.max(20, hz); f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, peak * vel * noiseAmt), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(0.02, hold + extraDecay));
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.floor(Math.random() * 100) / 100);
    stopAfter(src, hold + extraDecay + 0.08);
  };
  const tone = (type: OscillatorType, f0: number, f1: number, peak: number, dropTime: number, hold: number) => {
    const osc = ctx.createOscillator(); osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, f0 * Math.pow(2, tune / 12)), t);
    if (f1 > 0) osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1 * Math.pow(2, tune / 12)), t + Math.max(0.01, Math.min(dropTime, hold)));
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0001, peak * vel), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + hold);
    osc.connect(g).connect(dest);
    osc.start(t);
    stopAfter(osc, hold + 0.06);
  };
  switch (pitch) {
    case 36: { // kick
      tone('sine', 190 + punch * 60, 45, 0.95, 0.12, 0.3 * decayScale);
      if (punch > 0.05) noiseHit('highpass', 2500, 0.6, 0.15 * punch, 0.012);
      break;
    }
    case 37: { // rim
      tone('square', 1700, 1100, 0.3, 0.01, 0.035);
      noiseHit('bandpass', 2800, 2, 0.32, 0.025);
      break;
    }
    case 38: case 40: { // snare
      tone('triangle', 220, 160, 0.5, 0.05, 0.14 * decayScale);
      noiseHit('highpass', 1400, 0.8, 0.55, 0.17 * decayScale);
      break;
    }
    case 39: { // clap
      for (let i = 0; i < 3; i++) {
        const at = t + i * 0.012;
        const src = noiseSource(ctx, false);
        const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1300; f.Q.value = 1.4;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.45 * vel * noiseAmt, at);
        g.gain.exponentialRampToValueAtTime(0.0001, at + 0.035);
        src.connect(f).connect(g).connect(dest);
        src.start(at, i * 0.13);
        safeStop(src, at + 0.06, sources);
      }
      noiseHit('bandpass', 1500, 1.1, 0.3, 0.16 * decayScale);
      break;
    }
    case 41: tone('sine', 140, 95, 0.75, 0.12, 0.28 * decayScale); noiseHit('lowpass', 700, 0.7, 0.12, 0.06); break; // low tom
    case 42: noiseHit('highpass', 8500, 0.6, 0.36, 0.045 * decayScale); break; // closed hat
    case 43: tone('triangle', 780, 480, 0.28, 0.02, 0.09); noiseHit('bandpass', 2200, 2, 0.16, 0.05); break; // perc
    case 45: tone('sine', 180, 115, 0.72, 0.12, 0.3 * decayScale); noiseHit('lowpass', 800, 0.7, 0.12, 0.06); break; // tom
    case 46: noiseHit('highpass', 7200, 0.5, 0.32, 0.3 * decayScale); break; // open hat
    case 47: tone('sine', 115, 75, 0.72, 0.14, 0.34 * decayScale); noiseHit('lowpass', 600, 0.7, 0.1, 0.07); break; // floor tom
    case 49: noiseHit('highpass', 5200, 0.4, 0.34, 0.9 * decayScale); tone('triangle', 420, 180, 0.12, 0.25, 0.5 * decayScale); break; // crash
    case 51: noiseHit('bandpass', 7200, 1.2, 0.2, 0.45 * decayScale); tone('square', 5200, 0, 0.06, 0, 0.2); break; // ride
    case 56: tone('square', 560, 0, 0.25, 0, 0.18); tone('square', 845, 0, 0.2, 0, 0.16); break; // cowbell
    default: tone('sine', 185, 48, 0.9, 0.11, 0.28 * decayScale); noiseHit('highpass', 2500, 0.6, 0.12, 0.012);
  }
  return { stop: cleanup(sources) };
}

/** Create and start one instrument voice. Works in AudioContext and OfflineAudioContext. */
export function createInstrumentVoice(
  ctx: BaseAudioContext,
  dest: AudioNode,
  opts: { preset: InstrumentPreset; pitch: number; velocity: number; when: number; duration: number; sampleBuffers?: Record<string, AudioBuffer> },
): { stop?: () => void } {
  const preset = opts.preset || DEFAULT_ANALOG;
  const pitch = clamp(Number.isFinite(opts.pitch) ? opts.pitch : 60, 0, 127);
  const vel = clamp(Number.isFinite(opts.velocity) ? opts.velocity : 0.8, 0.01, 1.5);
  const start = Math.max(0, Number.isFinite(opts.when) ? opts.when : 0);
  const dur = Math.max(0.02, Number.isFinite(opts.duration) ? opts.duration : 0.5);
  switch (preset.engine) {
    case 'analog': return analogVoice(ctx, dest, preset, pitch, vel, start, dur);
    case 'fm': return fmVoice(ctx, dest, preset, pitch, vel, start, dur);
    case 'wavetable': return wavetableVoice(ctx, dest, preset, pitch, vel, start, dur);
    case 'additive': return additiveVoice(ctx, dest, preset, pitch, vel, start, dur);
    case 'physical': return physicalVoice(ctx, dest, preset, pitch, vel, start, dur, opts.sampleBuffers);
    case 'granular': return granularVoice(ctx, dest, preset, pitch, vel, start, dur, opts.sampleBuffers);
    case 'sampler': return samplerVoice(ctx, dest, preset, pitch, vel, start, dur, opts.sampleBuffers);
    case 'drum': return drumVoice(ctx, dest, preset, pitch, vel, start, opts.sampleBuffers);
    default: return analogVoice(ctx, dest, preset, pitch, vel, start, dur);
  }
}
