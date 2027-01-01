// MODUS Music Studio Pro — real audio measurement helpers.
// All values are calculated from the sample data of an AudioBuffer.
// Loudness uses ITU-R BS.1770-style K-weighting (approximate biquad filters),
// 400 ms blocks with 75% overlap, -70 LUFS absolute gate and -10 LU relative gate.
// True peak uses 4x cubic (Catmull-Rom) interpolation, so it is an estimate of
// inter-sample peak, not a certified ITU-R BS.1770 meter.

export type AudioAnalysis = {
  duration: number;
  sampleRate: number;
  channels: number;
  peakDb: number;
  truePeakDb: number;
  rmsDb: number;
  lufs: number;
  crestDb: number;
  correlation: number;
  clippingSamples: number;
  stereoBalance: number;
};

const MIN_DB = -120;
const LOG_FLOOR = 1e-12;

function toDb(v: number): number {
  if (!Number.isFinite(v) || v <= LOG_FLOOR) return MIN_DB;
  return Math.max(MIN_DB, 20 * Math.log10(v));
}

function powerToLufs(power: number): number {
  if (!Number.isFinite(power) || power <= LOG_FLOOR) return MIN_DB;
  return -0.691 + 10 * Math.log10(power);
}

export function fmtDb(n: number, digits = 1): string {
  if (!Number.isFinite(n) || n <= MIN_DB + 0.05) return '-∞ dB';
  return `${n.toFixed(digits)} dB`;
}

export function fmtLufs(n: number): string {
  if (!Number.isFinite(n) || n <= MIN_DB + 0.05) return '-∞ LUFS';
  return `${n.toFixed(1)} LUFS`;
}

// ---------- Biquad design (RBJ cookbook) for K-weighting approximation ----------

type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number };

function highShelf(fs: number, f0: number, gainDb: number, q: number): Biquad {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * f0) / fs;
  const cosW = Math.cos(w0);
  const sinW = Math.sin(w0);
  const alpha = sinW / (2 * q);
  const twoSqrtAAlpha = 2 * Math.sqrt(A) * alpha;
  const a0 = A + 1 - (A - 1) * cosW + twoSqrtAAlpha;
  return {
    b0: (A * (A + 1 + (A - 1) * cosW + twoSqrtAAlpha)) / a0,
    b1: (-2 * A * (A - 1 + (A + 1) * cosW)) / a0,
    b2: (A * (A + 1 + (A - 1) * cosW - twoSqrtAAlpha)) / a0,
    a1: (2 * ((A - 1) - (A + 1) * cosW)) / a0,
    a2: (A + 1 - (A - 1) * cosW - twoSqrtAAlpha) / a0,
  };
}

function highPass(fs: number, f0: number, q: number): Biquad {
  const w0 = (2 * Math.PI * f0) / fs;
  const cosW = Math.cos(w0);
  const sinW = Math.sin(w0);
  const alpha = sinW / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: (1 + cosW) / 2 / a0,
    b1: (-(1 + cosW)) / a0,
    b2: (1 + cosW) / 2 / a0,
    a1: (-2 * cosW) / a0,
    a2: (1 - alpha) / a0,
  };
}

/** Filter one channel in place with two cascaded biquads, returning a new array. */
function kWeightChannel(data: Float32Array, fs: number): Float32Array {
  const shelf = highShelf(fs, 1681.974450955533, 4, 0.7071752369554196);
  const hp = highPass(fs, 38.13547087602444, 0.5003270373238773);
  const out = new Float32Array(data.length);
  let sx1 = 0, sx2 = 0, sy1 = 0, sy2 = 0; // shelf state
  let hx1 = 0, hx2 = 0, hy1 = 0, hy2 = 0; // high-pass state
  for (let i = 0; i < data.length; i++) {
    const x = data[i];
    const yShelf = shelf.b0 * x + shelf.b1 * sx1 + shelf.b2 * sx2 - shelf.a1 * sy1 - shelf.a2 * sy2;
    sx2 = sx1; sx1 = x; sy2 = sy1; sy1 = yShelf;
    const y = hp.b0 * yShelf + hp.b1 * hx1 + hp.b2 * hx2 - hp.a1 * hy1 - hp.a2 * hy2;
    hx2 = hx1; hx1 = yShelf; hy2 = hy1; hy1 = y;
    out[i] = y;
  }
  return out;
}

/** Integrated loudness in LUFS with BS.1770-style K-weighting and gating. */
function integratedLufs(channels: Float32Array[], sampleRate: number): number {
  const n = channels[0]?.length || 0;
  if (!n) return MIN_DB;
  const sr = sampleRate > 0 ? sampleRate : 44100;
  // Use the L/R pair (or mono); weights are 1.0 for stereo channels.
  const used = channels.length >= 2 ? [channels[0], channels[1]] : [channels[0]];
  const blockLen = Math.round(0.4 * sr);
  const hop = Math.max(1, Math.round(0.1 * sr));
  const useBlocks = n >= blockLen;
  const blockCount = useBlocks ? Math.floor((n - blockLen) / hop) + 1 : 0;
  const blockPower = new Float64Array(blockCount);
  let shortPower = 0;

  for (const ch of used) {
    const y = kWeightChannel(ch, sr);
    if (useBlocks) {
      // Prefix sum of squared K-weighted samples, so each 400 ms window is O(1).
      const prefix = new Float64Array(n + 1);
      for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + y[i] * y[i];
      for (let b = 0; b < blockCount; b++) {
        const s = b * hop;
        blockPower[b] += (prefix[s + blockLen] - prefix[s]) / blockLen;
      }
    } else {
      let sum = 0;
      for (let i = 0; i < n; i++) sum += y[i] * y[i];
      shortPower += sum / n;
    }
  }

  if (!useBlocks) {
    // Too short for a 400 ms block: fall back to ungated K-weighted mean square.
    return powerToLufs(shortPower);
  }

  const absGate = -70;
  const absKept: number[] = [];
  let absSum = 0;
  for (let b = 0; b < blockCount; b++) {
    const l = powerToLufs(blockPower[b]);
    if (l > absGate) { absKept.push(blockPower[b]); absSum += blockPower[b]; }
  }
  if (!absKept.length || absSum <= 0) return MIN_DB;
  const relGate = powerToLufs(absSum / absKept.length) - 10;
  let relSum = 0;
  let relCount = 0;
  for (let b = 0; b < blockCount; b++) {
    const l = powerToLufs(blockPower[b]);
    if (l > absGate && l > relGate) { relSum += blockPower[b]; relCount++; }
  }
  if (!relCount || relSum <= 0) return MIN_DB;
  return powerToLufs(relSum / relCount);
}

// ---------- True peak estimate (4x cubic interpolation) ----------

function cubicHermite(y0: number, y1: number, y2: number, y3: number, t: number): number {
  // Catmull-Rom interpolation between y1 and y2.
  const a0 = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3;
  const a1 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
  const a2 = -0.5 * y0 + 0.5 * y2;
  return ((a0 * t + a1) * t + a2) * t + y1;
}

function estimateTruePeak(channels: Float32Array[], samplePeak: number): number {
  let peak = samplePeak;
  for (const d of channels) {
    const n = d.length;
    if (n < 2) continue;
    for (let i = 0; i < n - 1; i++) {
      // Interpolate only where the local samples are meaningful, to keep long files fast
      // without missing peaks: skip intervals where all four neighbours are well below the
      // current peak and below -40 dBFS.
      const y0 = d[Math.max(0, i - 1)];
      const y1 = d[i];
      const y2 = d[i + 1];
      const y3 = d[Math.min(n - 1, i + 2)];
      const localMax = Math.max(Math.abs(y0), Math.abs(y1), Math.abs(y2), Math.abs(y3));
      if (localMax < 0.01 && localMax * 1.5 < peak) continue;
      for (let s = 1; s <= 3; s++) {
        const v = Math.abs(cubicHermite(y0, y1, y2, y3, s / 4));
        if (v > peak) peak = v;
      }
    }
  }
  return peak;
}

// ---------- Main measurement ----------

export function analyzeAudio(buffer: AudioBuffer): AudioAnalysis {
  const sampleRate = buffer.sampleRate || 44100;
  const channels = Math.max(1, buffer.numberOfChannels);
  const data: Float32Array[] = [];
  for (let ch = 0; ch < channels; ch++) data.push(buffer.getChannelData(ch));
  const len = data[0]?.length || 0;

  let peak = 0;
  let sumSq = 0;
  let totalSamples = 0;
  let clippingSamples = 0;
  for (const ch of data) {
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i];
      const a = Math.abs(v);
      if (a > peak) peak = a;
      if (a >= 0.999) clippingSamples++;
      sumSq += v * v;
    }
    totalSamples += ch.length;
  }
  const rms = totalSamples ? Math.sqrt(sumSq / totalSamples) : 0;
  const peakDb = toDb(peak);
  const rmsDb = toDb(rms);
  const truePeak = estimateTruePeak(data, peak);
  const lufs = len ? integratedLufs(data, sampleRate) : MIN_DB;

  // Stereo correlation and balance (mono reports 0 for correlation).
  let correlation = 0;
  let stereoBalance = 0;
  if (channels >= 2 && len > 0) {
    const L = data[0];
    const R = data[1];
    let sumLR = 0, sumL2 = 0, sumR2 = 0;
    let energyL = 0, energyR = 0;
    for (let i = 0; i < len; i++) {
      const l = L[i], r = R[i];
      sumLR += l * r;
      sumL2 += l * l;
      sumR2 += r * r;
      energyL += l * l;
      energyR += r * r;
    }
    const denom = Math.sqrt(sumL2 * sumR2);
    correlation = denom > 0 ? Math.max(-1, Math.min(1, sumLR / denom)) : 0;
    const eSum = energyL + energyR;
    stereoBalance = eSum > 0 ? Math.max(-1, Math.min(1, (energyR - energyL) / eSum)) : 0;
  }

  return {
    duration: buffer.duration || (len / sampleRate),
    sampleRate,
    channels,
    peakDb,
    truePeakDb: toDb(truePeak),
    rmsDb,
    lufs,
    crestDb: Math.max(0, peakDb - rmsDb),
    correlation,
    clippingSamples,
    stereoBalance,
  };
}

// ---------- Spectrum (real radix-2 FFT with Hann window) ----------

function nextPowerOfTwo(n: number): number {
  let p = 64;
  while (p < n && p < 16384) p <<= 1;
  return p;
}

function fftInPlace(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const ang = (-2 * Math.PI) / size;
    const wR = Math.cos(ang);
    const wI = Math.sin(ang);
    for (let i = 0; i < n; i += size) {
      let curR = 1, curI = 0;
      for (let j = 0; j < half; j++) {
        const uR = re[i + j], uI = im[i + j];
        const vR = re[i + j + half] * curR - im[i + j + half] * curI;
        const vI = re[i + j + half] * curI + im[i + j + half] * curR;
        re[i + j] = uR + vR; im[i + j] = uI + vI;
        re[i + j + half] = uR - vR; im[i + j + half] = uI - vI;
        const nextR = curR * wR - curI * wI;
        curI = curR * wI + curI * wR;
        curR = nextR;
      }
    }
  }
}

/**
 * Single-sided magnitude spectrum of a central window, in dBFS.
 * A full-scale sine at a bin centre reads about 0 dB. The mono mix averages channels.
 */
export function computeSpectrum(buffer: AudioBuffer, fftSize = 2048): { freqs: number[]; db: number[] } {
  const size = nextPowerOfTwo(Math.max(64, Math.round(fftSize || 2048)));
  const sr = buffer.sampleRate || 44100;
  const channels = Math.max(1, buffer.numberOfChannels);
  const len = buffer.length;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const start = Math.max(0, Math.floor((len - size) / 2));
  const win = new Float64Array(size);
  let winSum = 0;
  for (let i = 0; i < size; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1));
    win[i] = w;
    winSum += w;
  }
  const data: Float32Array[] = [];
  for (let ch = 0; ch < channels; ch++) data.push(buffer.getChannelData(ch));
  for (let i = 0; i < size; i++) {
    const idx = start + i;
    let v = 0;
    if (idx >= 0 && idx < len) {
      for (const ch of data) v += ch[idx];
      v /= channels;
    }
    re[i] = v * win[i];
  }
  fftInPlace(re, im);
  const bins = size / 2 + 1;
  const freqs = new Array<number>(bins);
  const db = new Array<number>(bins);
  const norm = winSum > 0 ? 2 / winSum : 1;
  for (let k = 0; k < bins; k++) {
    freqs[k] = (k * sr) / size;
    const mag = Math.sqrt(re[k] * re[k] + im[k] * im[k]) * norm;
    db[k] = Math.max(MIN_DB, toDb(mag));
  }
  return { freqs, db };
}

// ---------- Waveform peaks ----------

/** Mono-mix min/max peaks per bucket, for waveform drawing. */
export function computeWaveformPeaks(buffer: AudioBuffer, buckets = 800): { min: Float32Array; max: Float32Array } {
  const count = Math.max(1, Math.min(20000, Math.floor(buckets) || 800));
  const min = new Float32Array(count);
  const max = new Float32Array(count);
  const channels = Math.max(1, buffer.numberOfChannels);
  const len = buffer.length;
  if (!len) return { min, max };
  const data: Float32Array[] = [];
  for (let ch = 0; ch < channels; ch++) data.push(buffer.getChannelData(ch));
  const per = len / count;
  for (let b = 0; b < count; b++) {
    const s = Math.floor(b * per);
    const e = Math.min(len, Math.max(s + 1, Math.floor((b + 1) * per)));
    let lo = Infinity, hi = -Infinity;
    for (let i = s; i < e; i++) {
      let v = 0;
      for (const ch of data) v += ch[i];
      v /= channels;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    if (lo === Infinity) { lo = 0; hi = 0; }
    min[b] = Math.max(-1, lo);
    max[b] = Math.min(1, hi);
  }
  return { min, max };
}
