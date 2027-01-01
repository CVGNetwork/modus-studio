// Audio Restoration Studio DSP. Real STFT and filter processing on sample data.

import { fft, hannWindow, applyBiquad, stftProcessChannels, clampSample } from './dsp';

export type SpectralSelection = { startSec: number; endSec: number; lowHz: number; highHz: number };

export function computeSpectrogram(
  channels: Float32Array[], sampleRate: number, opts: { fftSize?: number; maxFrames?: number } = {},
): { frames: Float32Array[]; frameCount: number; bins: number; duration: number; maxDb: number; minDb: number } {
  const fftSize = opts.fftSize || 1024;
  const maxFrames = opts.maxFrames || 900;
  const n = channels[0]?.length || 0;
  if (!n) return { frames: [], frameCount: 0, bins: 0, duration: 0, maxDb: 0, minDb: -100 };
  const hop = Math.max(Math.floor(fftSize / 4), Math.ceil(n / maxFrames));
  const bins = fftSize / 2 + 1;
  const win = hannWindow(fftSize);
  const frames: Float32Array[] = [];
  const re = new Float64Array(fftSize), im = new Float64Array(fftSize);
  let maxDb = -120;
  for (let at = 0; at < n; at += hop) {
    re.fill(0); im.fill(0);
    for (let i = 0; i < fftSize; i++) {
      let v = 0;
      const idx = at + i;
      if (idx < n) {
        for (const ch of channels) v += ch[idx] || 0;
        v /= channels.length;
        re[i] = v * win[i];
      }
    }
    fft(re, im, false);
    const mag = new Float32Array(bins);
    for (let k = 0; k < bins; k++) {
      const m = Math.hypot(re[k], im[k]) * (2 / (fftSize * 0.5));
      const db = 20 * Math.log10(Math.max(1e-7, m));
      mag[k] = db;
      if (db > maxDb) maxDb = db;
    }
    frames.push(mag);
  }
  return { frames, frameCount: frames.length, bins, duration: n / sampleRate, maxDb, minDb: maxDb - 84 };
}

/** Spectral noise reduction with a measured noise profile from the first seconds. */
export function spectralDenoise(
  channels: Float32Array[], sampleRate: number,
  opts: { reductionDb?: number; sensitivity?: number; noiseProfileSec?: number; fftSize?: number } = {},
): Float32Array[] {
  const reductionDb = Math.max(0, Math.min(48, opts.reductionDb ?? 18));
  const sensitivity = Math.max(0.5, Math.min(6, opts.sensitivity ?? 1.8));
  const noiseSec = Math.max(0.15, Math.min(8, opts.noiseProfileSec ?? 1.2));
  const fftSize = opts.fftSize || 2048;
  const hop = fftSize / 4;
  const bins = fftSize / 2 + 1;
  const win = hannWindow(fftSize);
  const n = channels[0]?.length || 0;
  if (!n || reductionDb <= 0) return channels.map((c) => new Float32Array(c));
  const noiseAvg = new Float64Array(bins);
  const noiseFrames = Math.max(1, Math.min(Math.floor((noiseSec * sampleRate) / hop), Math.ceil(n / hop)));
  const re = new Float64Array(fftSize), im = new Float64Array(fftSize);
  for (let m = 0; m < noiseFrames; m++) {
    re.fill(0); im.fill(0);
    for (let i = 0; i < fftSize; i++) {
      const idx = m * hop + i;
      let v = 0;
      if (idx < n) { for (const ch of channels) v += ch[idx] || 0; v /= channels.length; }
      re[i] = v * win[i];
    }
    fft(re, im, false);
    for (let k = 0; k < bins; k++) noiseAvg[k] += Math.hypot(re[k], im[k]);
  }
  for (let k = 0; k < bins; k++) noiseAvg[k] /= noiseFrames;
  const minGain = Math.pow(10, -reductionDb / 20);
  const prevGain = new Float64Array(bins).fill(1);
  const rawGain = new Float64Array(bins);
  const smoothGain = new Float64Array(bins);
  return stftProcessChannels(channels, sampleRate, (fr, fi) => {
    for (let k = 0; k < bins; k++) {
      const mag = Math.hypot(fr[k], fi[k]);
      const noise = noiseAvg[k] * sensitivity;
      if (mag > 1e-9) {
        const snr = Math.max(0, 1 - (noise * noise) / (mag * mag));
        rawGain[k] = Math.max(minGain, Math.sqrt(snr));
      } else {
        rawGain[k] = minGain;
      }
    }
    // Smooth across neighbouring bins and over time to reduce musical-noise chatter.
    for (let k = 0; k < bins; k++) {
      const lo = rawGain[Math.max(0, k - 1)];
      const hi = rawGain[Math.min(bins - 1, k + 1)];
      smoothGain[k] = (lo + rawGain[k] * 2 + hi) / 4;
    }
    for (let k = 0; k < bins; k++) {
      const g = prevGain[k] * 0.5 + smoothGain[k] * 0.5;
      prevGain[k] = g;
      fr[k] *= g; fi[k] *= g;
    }
  }, { fftSize, hop });
}

/** Remove hum at a fundamental frequency and its harmonics with narrow notch filters. */
export function dehum(
  channels: Float32Array[], sampleRate: number, opts: { frequency?: number; harmonics?: number; depth?: number } = {},
): Float32Array[] {
  const base = opts.frequency === 50 ? 50 : 60;
  const harmonics = Math.max(1, Math.min(12, Math.round(opts.harmonics ?? 6)));
  const q = Math.max(8, Math.min(90, 16 + (opts.depth ?? 0.7) * 50));
  let out: Float32Array[] = channels.map((c) => new Float32Array(c));
  for (let h = 1; h <= harmonics; h++) {
    const f = base * h;
    if (f >= sampleRate * 0.46) break;
    out = applyBiquad(out, sampleRate, 'notch', f, q);
  }
  return out;
}

/** Repair short clicks and crackle by detecting isolated outliers and interpolating from neighbours. */
export function declick(
  channels: Float32Array[], sampleRate: number, opts: { sensitivity?: number; maxWidth?: number } = {},
): Float32Array[] {
  const sens = Math.max(0, Math.min(1, opts.sensitivity ?? 0.5));
  const threshold = 0.45 * Math.pow(1 - sens, 2) + 0.025;
  const maxWidth = Math.max(1, Math.min(12, Math.round(opts.maxWidth ?? 4)));
  return channels.map((input) => {
    const out = new Float32Array(input);
    const len = input.length;
    let i = 2;
    while (i < len - maxWidth - 2) {
      const pred = input[i - 1] + (input[i - 1] - input[i - 2]);
      const err = Math.abs(input[i] - pred);
      if (err > threshold) {
        let width = 1;
        while (width < maxWidth && i + width < len - 2) {
          const p = input[i + width - 1] + (input[i + width - 1] - (i + width >= 2 ? input[i + width - 2] : 0));
          if (Math.abs(input[i + width] - p) < threshold * 0.7) break;
          width++;
        }
        const left = input[i - 1], right = input[i + width];
        for (let k = 0; k < width; k++) {
          const t = (k + 1) / (width + 1);
          out[i + k] = left * (1 - t) + right * t;
        }
        i += width + 1;
      } else i++;
    }
    // Gentle smoothing at sample-rate edges keeps repaired seams quiet.
    for (let s = 1; s < len - 1; s++) out[s] = clampSample(out[s]);
    return out;
  });
}

/** Suppress reverb tails with a temporal spectral expander. */
export function suppressReverb(
  channels: Float32Array[], sampleRate: number,
  opts: { reductionDb?: number; threshold?: number; decayMs?: number } = {},
): Float32Array[] {
  const reductionDb = Math.max(0, Math.min(36, opts.reductionDb ?? 12));
  const threshold = Math.max(0.1, Math.min(0.95, opts.threshold ?? 0.55));
  const decayMs = Math.max(20, Math.min(1200, opts.decayMs ?? 260));
  const fftSize = 2048, hop = fftSize / 4, bins = fftSize / 2 + 1;
  const n = channels[0]?.length || 0;
  if (!n || reductionDb <= 0) return channels.map((c) => new Float32Array(c));
  const hopSec = hop / sampleRate;
  const release = Math.exp(-hopSec / (decayMs / 1000));
  const ema = new Float64Array(bins);
  const minGain = Math.pow(10, -reductionDb / 20);
  return stftProcessChannels(channels, sampleRate, (re, im) => {
    for (let k = 0; k < bins; k++) {
      const mag = Math.hypot(re[k], im[k]);
      if (ema[k] === 0) ema[k] = mag;
      const avg = ema[k];
      const target = mag < avg * threshold ? Math.max(minGain, Math.pow(mag / Math.max(1e-9, avg * threshold), 0.7)) : 1;
      // Smooth gain in time toward target.
      ema[k] = Math.max(mag, avg * release + mag * (1 - release));
      re[k] *= target; im[k] *= target;
    }
  }, { fftSize, hop });
}

/** Isolate dialogue: band-limit to the speech range and gate steady noise. */
export function isolateDialogue(
  channels: Float32Array[], sampleRate: number, opts: { strength?: number } = {},
): Float32Array[] {
  const strength = Math.max(0, Math.min(1, opts.strength ?? 0.6));
  let out = applyBiquad(channels, sampleRate, 'highpass', 110, 0.8);
  out = applyBiquad(out, sampleRate, 'lowpass', 7600, 0.8);
  if (strength > 0.02) out = spectralDenoise(out, sampleRate, { reductionDb: 8 + strength * 16, sensitivity: 1.4 + strength * 1.2, noiseProfileSec: 0.8 });
  return out;
}

/** Reduce wind and low-frequency rumble without touching the voice band. */
export function windReduction(channels: Float32Array[], sampleRate: number, opts: { strength?: number } = {}): Float32Array[] {
  const strength = Math.max(0, Math.min(1, opts.strength ?? 0.5));
  let out = applyBiquad(channels, sampleRate, 'highpass', 60 + strength * 160, 0.8);
  out = applyBiquad(out, sampleRate, 'peaking', 180, 0.9, -4 - strength * 6);
  return out;
}

/** Manual spectral repair: attenuate or heal a selected time and frequency region. */
export function spectralRepair(
  channels: Float32Array[], sampleRate: number, region: SpectralSelection,
  opts: { amountDb?: number; heal?: boolean; fftSize?: number } = {},
): Float32Array[] {
  const amountDb = Math.max(6, Math.min(60, opts.amountDb ?? 36));
  const heal = opts.heal !== false;
  const fftSize = opts.fftSize || 2048;
  const hop = fftSize / 4;
  const bins = fftSize / 2 + 1;
  const maxHz = sampleRate / 2;
  const start = Math.max(0, Math.min(region.startSec, region.endSec));
  const end = Math.min(sampleRate > 0 ? (channels[0]?.length || 0) / sampleRate : 0, Math.max(region.startSec, region.endSec));
  const lo = Math.max(0, Math.min(region.lowHz, region.highHz));
  const hi = Math.min(maxHz, Math.max(region.lowHz, region.highHz));
  const minGain = Math.pow(10, -amountDb / 20);
  const frameSpan = hop / sampleRate;
  return stftProcessChannels(channels, sampleRate, (re, im, _m, timeSec) => {
    const tCenter = timeSec + fftSize / (2 * sampleRate);
    if (tCenter < start || tCenter > end) return;
    const tEdge = Math.min(tCenter - start, end - tCenter);
    const tFade = heal ? Math.min(1, Math.max(0, tEdge / Math.max(0.01, frameSpan * 6))) : 1;
    for (let k = 0; k < bins; k++) {
      const f = (k * sampleRate) / fftSize;
      if (f < lo || f > hi) continue;
      const fEdge = Math.min(f - lo, hi - f);
      const fFade = heal ? Math.min(1, Math.max(0, fEdge / Math.max(20, (hi - lo) * 0.15))) : 1;
      const mask = heal ? Math.max(0, Math.min(1, tFade * fFade)) : 1;
      const gain = 1 - (1 - minGain) * mask;
      re[k] *= gain; im[k] *= gain;
    }
  }, { fftSize, hop });
}

export type RestorationPreset = {
  id: string; label: string; desc: string;
  denoiseDb: number; sensitivity: number; noiseSec: number; hum: 0 | 50 | 60; harmonics: number;
  declick: number; dereverbDb: number; dialogue: number; wind: number;
};

export const RESTORATION_PRESETS: RestorationPreset[] = [
  { id: 'voice', label: 'Voice cleanup', desc: 'Gentle noise gate, 60 Hz hum removal and click repair for speech.', denoiseDb: 14, sensitivity: 1.6, noiseSec: 1, hum: 60, harmonics: 4, declick: 0.35, dereverbDb: 6, dialogue: 0.45, wind: 0.35 },
  { id: 'music', label: 'Music denoise', desc: 'Broadband hiss reduction with light click cleanup.', denoiseDb: 20, sensitivity: 2, noiseSec: 1.5, hum: 0, harmonics: 0, declick: 0.3, dereverbDb: 0, dialogue: 0, wind: 0.15 },
  { id: 'vinyl', label: 'Vinyl crackle & rumble', desc: 'Strong click repair, turntable rumble filter and hum notches.', denoiseDb: 16, sensitivity: 1.8, noiseSec: 1.2, hum: 50, harmonics: 6, declick: 0.72, dereverbDb: 0, dialogue: 0, wind: 0.7 },
  { id: 'hum', label: 'Hum only', desc: '50/60 Hz mains hum and harmonics with steep notches.', denoiseDb: 0, sensitivity: 1.8, noiseSec: 1, hum: 60, harmonics: 8, declick: 0, dereverbDb: 0, dialogue: 0, wind: 0 },
  { id: 'room', label: 'Reduce room reverb', desc: 'Temporal spectral expander lowers tails and room wash.', denoiseDb: 6, sensitivity: 1.8, noiseSec: 1, hum: 0, harmonics: 0, declick: 0.15, dereverbDb: 16, dialogue: 0, wind: 0.25 },
  { id: 'dialogue', label: 'Dialogue isolate', desc: 'Speech band limit with strong steady-noise reduction.', denoiseDb: 16, sensitivity: 2, noiseSec: 1, hum: 60, harmonics: 3, declick: 0.35, dereverbDb: 8, dialogue: 0.8, wind: 0.5 },
];

export function runRestorationChain(
  channels: Float32Array[], sampleRate: number, preset: RestorationPreset,
): Float32Array[] {
  let out: Float32Array[] = channels.map((c) => new Float32Array(c));
  if (preset.wind > 0.02) out = windReduction(out, sampleRate, { strength: preset.wind });
  if (preset.hum) out = dehum(out, sampleRate, { frequency: preset.hum, harmonics: preset.harmonics, depth: 0.75 });
  if (preset.declick > 0.02) out = declick(out, sampleRate, { sensitivity: preset.declick });
  if (preset.dialogue > 0.02) out = isolateDialogue(out, sampleRate, { strength: preset.dialogue });
  if (preset.dereverbDb > 0.5) out = suppressReverb(out, sampleRate, { reductionDb: preset.dereverbDb, threshold: 0.55 });
  if (preset.denoiseDb > 0.5) out = spectralDenoise(out, sampleRate, { reductionDb: preset.denoiseDb, sensitivity: preset.sensitivity, noiseProfileSec: preset.noiseSec });
  return out.map((ch) => { const o = new Float32Array(ch.length); for (let i = 0; i < ch.length; i++) o[i] = clampSample(ch[i]); return o; });
}
