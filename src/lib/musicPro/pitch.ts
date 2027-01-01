// Pitch analysis and correction DSP for the Vocal & Pitch Studio.
// Detected note events and rendered corrections use real sample processing.

import { MP_SCALES } from './types';
import { fft, hannWindow, applyBiquad, clampSample } from './dsp';

export type PitchNoteEvent = {
  id: string;
  startSec: number;
  endSec: number;
  hz: number;
  midi: number;
  cents: number;
  confidence: number;
  level: number;
};

export type PitchNoteEdit = {
  /** Pitch offset in semitones (whole semitones + fine cents). */
  semitones: number;
  cents: number;
  /** Extra vibrato depth in semitones and rate in Hz. */
  vibratoDepth: number;
  vibratoRate: number;
  /** Real peaking-EQ formant shift in semitones. */
  formantSemitones: number;
  gainDb: number;
  /** Move the note audio earlier (negative) or later (positive), in milliseconds. */
  timeNudgeMs: number;
};

export const DEFAULT_PITCH_EDIT: PitchNoteEdit = {
  semitones: 0, cents: 0, vibratoDepth: 0, vibratoRate: 5.2, formantSemitones: 0, gainDb: 0, timeNudgeMs: 0,
};

export function defaultPitchEdit(): PitchNoteEdit { return { ...DEFAULT_PITCH_EDIT }; }

export function hzToMidi(hz: number): number {
  return 69 + 12 * Math.log2(Math.max(1, hz) / 440);
}

export function midiToHz(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function midiNoteName(midi: number): string {
  const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const m = Math.round(midi);
  return `${names[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
}

/** Nearest MIDI note in a key and scale, used by Snap to Scale. */
export function snapMidiToScale(midi: number, keyRoot: number, scaleId: string): number {
  const steps = MP_SCALES[scaleId]?.steps || MP_SCALES.chromatic.steps;
  const root = ((Math.round(keyRoot) % 12) + 12) % 12;
  let best = Math.round(midi);
  let bestDist = Infinity;
  for (let delta = -12; delta <= 12; delta++) {
    const candidate = Math.round(midi) + delta;
    const pc = ((candidate - root) % 12 + 12) % 12;
    if (!steps.includes(pc)) continue;
    const dist = Math.abs(candidate - midi);
    if (dist < bestDist) { bestDist = dist; best = candidate; }
  }
  return best;
}

/**
 * Monophonic note detection with normalized autocorrelation. The input is
 * downsampled for speed, then frames with a strong pitch peak are joined into
 * note events with stable pitch. Works on speech and sung notes; polyphonic
 * material is reported as one dominant pitch per frame.
 */
export function detectPitchNotes(
  channels: Float32Array[],
  sampleRate: number,
  opts: { minHz?: number; maxHz?: number; maxSeconds?: number; sensitivity?: number } = {},
): PitchNoteEvent[] {
  const minHz = opts.minHz ?? 65;
  const maxHz = opts.maxHz ?? 1100;
  const sensitivity = Math.max(0.25, Math.min(0.92, opts.sensitivity ?? 0.62));
  const total = channels[0]?.length || 0;
  if (!total) return [];
  const limit = Math.min(total, Math.floor(sampleRate * (opts.maxSeconds ?? 180)));
  const factor = Math.max(1, Math.round(sampleRate / 11025));
  const sr = sampleRate / factor;
  const mono = new Float32Array(Math.floor(limit / factor));
  for (let i = 0; i < mono.length; i++) {
    let sum = 0;
    for (let c = 0; c < channels.length; c++) {
      const base = i * factor;
      for (let j = 0; j < factor && base + j < channels[c].length; j++) sum += channels[c][base + j];
    }
    mono[i] = sum / (factor * channels.length);
  }
  const frameSize = 1024;
  const hop = 256;
  const minLag = Math.max(2, Math.floor(sr / maxHz));
  const maxLag = Math.min(frameSize - 2, Math.floor(sr / minHz));
  const frames: { midi: number; conf: number; level: number; t: number }[] = [];
  for (let at = 0; at + frameSize <= mono.length; at += hop) {
    let energy = 0;
    for (let i = 0; i < frameSize; i++) energy += mono[at + i] * mono[at + i];
    const rms = Math.sqrt(energy / frameSize);
    if (rms < 0.006) { frames.push({ midi: NaN, conf: 0, level: rms, t: at / sr }); continue; }
    let bestLag = 0, bestCorr = 0;
    const window = hannWindow(frameSize);
    for (let lag = minLag; lag <= maxLag; lag++) {
      let dot = 0, e1 = 0, e2 = 0;
      for (let i = 0; i < frameSize - lag; i++) {
        const a = mono[at + i] * window[i];
        const b = mono[at + i + lag] * window[i + lag];
        dot += a * b; e1 += a * a; e2 += b * b;
      }
      const denom = Math.sqrt(e1 * e2);
      const corr = denom > 1e-9 ? dot / denom : 0;
      if (corr > bestCorr) { bestCorr = corr; bestLag = lag; }
    }
    if (bestLag <= 0 || bestCorr < sensitivity) { frames.push({ midi: NaN, conf: bestCorr, level: rms, t: at / sr }); continue; }
    // Parabolic interpolation around the best lag for sub-sample accuracy.
    let refined = bestLag;
    if (bestLag > minLag && bestLag < maxLag) {
      const corrAt = (lag: number) => {
        let dot = 0, e1 = 0, e2 = 0;
        for (let i = 0; i < frameSize - lag; i++) {
          const a = mono[at + i] * window[i];
          const b = mono[at + i + lag] * window[i + lag];
          dot += a * b; e1 += a * a; e2 += b * b;
        }
        const denom = Math.sqrt(e1 * e2);
        return denom > 1e-9 ? dot / denom : 0;
      };
      const c0 = corrAt(bestLag - 1), c1 = bestCorr, c2 = corrAt(bestLag + 1);
      const denom = c0 - 2 * c1 + c2;
      if (Math.abs(denom) > 1e-7) refined = bestLag + (0.5 * (c0 - c2)) / denom;
    }
    const hz = sr / Math.max(1, refined);
    frames.push({ midi: hzToMidi(hz), conf: bestCorr, level: rms, t: at / sr });
  }
  const notes: PitchNoteEvent[] = [];
  let cur: { start: number; end: number; weighted: number; weight: number; conf: number; level: number; count: number } | null = null;
  const close = () => {
    if (!cur) return;
    const dur = cur.end - cur.start;
    if (dur >= 0.07 && cur.weight > 0) {
      const midi = cur.weighted / cur.weight;
      const idx = notes.length;
      notes.push({
        id: `pn_${idx}_${Math.round(cur.start * 1000)}`,
        startSec: Math.max(0, cur.start), endSec: cur.end,
        hz: midiToHz(midi), midi,
        cents: Math.round((midi - Math.round(midi)) * 100),
        confidence: cur.conf / cur.count, level: cur.level / cur.count,
      });
    }
    cur = null;
  };
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i];
    const step = hop / sr;
    if (!Number.isFinite(f.midi)) {
      if (cur && f.t - cur.end > step * 2.2) close();
      continue;
    }
    if (cur && Math.abs(f.midi - cur.weighted / cur.weight) <= 0.65 && f.t - cur.end <= step * 2.5) {
      const w = Math.max(0.1, f.conf) * Math.max(0.1, f.level);
      cur.end = f.t + step; cur.weighted += f.midi * w; cur.weight += w; cur.conf += f.conf; cur.level += f.level; cur.count++;
    } else {
      close();
      cur = { start: f.t, end: f.t + step, weighted: f.midi * f.conf, weight: f.conf, conf: f.conf, level: f.level, count: 1 };
    }
  }
  close();
  return notes;
}

/** Phase-vocoder time stretch. Output length is input.length * stretch. */
function phaseVocoderStretch(input: Float32Array, stretch: number): Float32Array {
  const n = input.length;
  const fftSize = 2048;
  const hopS = fftSize / 4;
  const hopA = hopS / stretch;
  const win = hannWindow(fftSize);
  const frames = Math.max(2, Math.floor((n - 1) / hopA) + 1);
  const outLen = Math.max(1, Math.ceil((frames - 1) * hopS + fftSize));
  const out = new Float32Array(outLen);
  const norm = new Float32Array(outLen);
  const re = new Float64Array(fftSize), im = new Float64Array(fftSize);
  const prevPhase = new Float64Array(fftSize / 2 + 1);
  const synthPhase = new Float64Array(fftSize / 2 + 1);
  let started = false;
  for (let m = 0; m < frames; m++) {
    const at = m * hopA;
    re.fill(0); im.fill(0);
    for (let i = 0; i < fftSize; i++) {
      const src = Math.floor(at) + i;
      if (src >= 0 && src < n) re[i] = input[src] * win[i];
    }
    fft(re, im, false);
    const bins = fftSize / 2 + 1;
    if (!started) {
      for (let k = 0; k < bins; k++) { prevPhase[k] = Math.atan2(im[k], re[k]); synthPhase[k] = prevPhase[k]; }
      started = true;
    } else {
      for (let k = 0; k < bins; k++) {
        const phase = Math.atan2(im[k], re[k]);
        const expected = (2 * Math.PI * k * hopA) / fftSize;
        let delta = phase - prevPhase[k] - expected;
        delta -= 2 * Math.PI * Math.round(delta / (2 * Math.PI));
        const trueAdvance = expected + delta;
        synthPhase[k] += trueAdvance * (hopS / hopA);
        prevPhase[k] = phase;
        const mag = Math.hypot(re[k], im[k]);
        re[k] = mag * Math.cos(synthPhase[k]);
        im[k] = mag * Math.sin(synthPhase[k]);
      }
      im[0] = 0; im[bins - 1] = 0;
      for (let k = 1; k < bins - 1; k++) { re[fftSize - k] = re[k]; im[fftSize - k] = -im[k]; }
    }
    fft(re, im, true);
    const dstAt = m * hopS;
    for (let i = 0; i < fftSize; i++) {
      const dst = dstAt + i;
      if (dst >= outLen) break;
      out[dst] += re[i] * win[i];
      norm[dst] += win[i] * win[i];
    }
  }
  for (let i = 0; i < outLen; i++) if (norm[i] > 1e-7) out[i] /= norm[i];
  return out;
}

/** Pitch shift a region by a fixed number of semitones with duration preserved. */
export function pitchShiftSegment(segment: Float32Array, sampleRate: number, semitones: number): Float32Array {
  if (Math.abs(semitones) < 0.001 || segment.length < 256) return new Float32Array(segment);
  const ratio = Math.pow(2, Math.max(-24, Math.min(24, semitones)) / 12);
  const stretched = phaseVocoderStretch(segment, ratio);
  // Phase-vocoder output has frame padding at the end. Read it at exactly
  // `ratio` samples per output sample so the resulting pitch is exact.
  const out = new Float32Array(segment.length);
  for (let i = 0; i < out.length; i++) {
    const p = i * ratio;
    const a = Math.floor(p), b = Math.min(stretched.length - 1, a + 1);
    const f = p - a;
    out[i] = a < stretched.length ? stretched[a] * (1 - f) + stretched[b] * f : 0;
  }
  return out;
}

/** Apply sinusoidal vibrato with modulated fractional delay (pitch moves, duration stays). */
export function applyVibratoSegment(segment: Float32Array, sampleRate: number, rateHz: number, depthSemitones: number): Float32Array {
  if (depthSemitones <= 0.001 || rateHz <= 0.05) return new Float32Array(segment);
  const out = new Float32Array(segment.length);
  const w = 2 * Math.PI * rateHz;
  const delayDepth = (Math.pow(2, Math.min(4, depthSemitones) / 12) - 1) / w;
  const base = delayDepth + 1;
  for (let i = 0; i < segment.length; i++) {
    const delay = base + delayDepth * Math.sin((w * i) / sampleRate);
    const pos = i - delay;
    const a = Math.floor(pos), b = a + 1;
    const f = pos - a;
    const va = a >= 0 && a < segment.length ? segment[a] : 0;
    const vb = b >= 0 && b < segment.length ? segment[b] : 0;
    out[i] = va * (1 - f) + vb * f;
  }
  return out;
}

export function formantColorSegment(
  segment: Float32Array[], sampleRate: number, formantSemitones: number, gainDb: number,
): Float32Array[] {
  let out: Float32Array[] = segment.map((c) => new Float32Array(c));
  const gain = Math.pow(10, gainDb / 20);
  if (Math.abs(gain - 1) > 0.001) for (const ch of out) for (let i = 0; i < ch.length; i++) ch[i] *= gain;
  if (Math.abs(formantSemitones) > 0.01) {
    const factor = Math.pow(2, Math.max(-12, Math.min(12, formantSemitones)) / 12);
    const bands: { base: number; gain: number; q: number }[] = [
      { base: 700, gain: 4.5, q: 1.2 }, { base: 1220, gain: -2.5, q: 1.6 }, { base: 2600, gain: 3.5, q: 2.0 },
    ];
    for (const b of bands) out = applyBiquad(out, sampleRate, 'peaking', b.base * factor, b.q, b.gain);
  }
  return out;
}

/** Move a segment in time by deltaMs inside the clip length. The old area is faded out. */
export function nudgeSegmentTime(
  channels: Float32Array[], startSample: number, endSample: number, deltaSamples: number,
): Float32Array[] {
  if (!deltaSamples) return channels.map((c) => new Float32Array(c));
  const len = channels[0]?.length || 0;
  const segLen = Math.max(1, endSample - startSample);
  const fade = Math.min(Math.floor(segLen / 4), 220);
  return channels.map((input) => {
    const out = new Float32Array(input);
    // Fade out the original region's edges toward silence, then fade the moved copy in/out.
    for (let i = 0; i < fade; i++) {
      const g = i / Math.max(1, fade);
      if (startSample + i < len) out[startSample + i] *= g;
      if (endSample - 1 - i >= 0) out[endSample - 1 - i] *= g;
    }
    const newStart = Math.max(0, Math.min(len - 1, startSample + Math.round(deltaSamples)));
    const usable = Math.min(segLen, len - newStart);
    for (let i = 0; i < usable; i++) {
      const src = startSample + i;
      if (src >= input.length) break;
      let g = 1;
      if (i < fade) g = i / Math.max(1, fade);
      else if (i > usable - fade) g = (usable - i) / Math.max(1, fade);
      out[newStart + i] += input[src] * Math.max(0, Math.min(1, g));
    }
    return out;
  });
}

export type RenderedPitchResult = {
  channels: Float32Array[];
  processedNotes: number;
  message: string;
};

/** Render all pitch edits for the edited notes. Unedited notes stay untouched. */
export function renderPitchEdits(
  channels: Float32Array[], sampleRate: number, notes: PitchNoteEvent[], edits: Record<string, PitchNoteEdit>,
): RenderedPitchResult {
  const len = channels[0]?.length || 0;
  let out: Float32Array[] = channels.map((c) => new Float32Array(c));
  let processed = 0;
  // Process in time order. Each note is transformed on its own sample range.
  const sorted = [...notes].sort((a, b) => a.startSec - b.startSec);
  for (const note of sorted) {
    const e = edits[note.id];
    if (!e) continue;
    const semis = e.semitones + e.cents / 100;
    const pitchChanged = Math.abs(semis) > 0.001;
    const vibrato = e.vibratoDepth > 0.001;
    const formant = Math.abs(e.formantSemitones) > 0.01;
    const gain = Math.abs(e.gainDb) > 0.01;
    const nudge = Math.abs(e.timeNudgeMs) > 0.5;
    if (!pitchChanged && !vibrato && !formant && !gain && !nudge) continue;
    const audio = out.filter((c) => c.length === len);
    const a = Math.max(0, Math.floor(note.startSec * sampleRate));
    const b = Math.min(len, Math.ceil(note.endSec * sampleRate));
    if (b - a < 64) continue;
    let seg: Float32Array[] = audio.map((c) => c.slice(a, b));
    if (pitchChanged) seg = seg.map((s) => pitchShiftSegment(s, sampleRate, semis));
    if (vibrato) seg = seg.map((s) => applyVibratoSegment(s, sampleRate, e.vibratoRate, e.vibratoDepth));
    seg = formantColorSegment(seg, sampleRate, e.formantSemitones, e.gainDb);
    // Write back into out; keep channel count aligned with output channels.
    for (let c = 0; c < Math.min(out.length, seg.length); c++) out[c].set(seg[c].subarray(0, b - a), a);
    if (nudge) out = nudgeSegmentTime(out, a, b, (e.timeNudgeMs / 1000) * sampleRate);
    processed++;
  }
  for (const ch of out) for (let i = 0; i < ch.length; i++) ch[i] = clampSample(ch[i]);
  return {
    channels: out,
    processedNotes: processed,
    message: processed ? `Processed ${processed} edited note${processed === 1 ? '' : 's'} offline.` : 'No note changes to render. Edit a note first.',
  };
}

/** Add a small tremolo-free gain helper used by the UI for preview normalization. */
export function peakNormalize(channels: Float32Array[], targetDb = -1): Float32Array[] {
  let peak = 0;
  for (const c of channels) for (let i = 0; i < c.length; i++) peak = Math.max(peak, Math.abs(c[i]));
  if (peak < 1e-7) return channels.map((c) => new Float32Array(c));
  const gain = Math.pow(10, targetDb / 20) / peak;
  return channels.map((c) => { const out = new Float32Array(c.length); for (let i = 0; i < c.length; i++) out[i] = c[i] * gain; return out; });
}
