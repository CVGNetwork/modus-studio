// Shared DSP helpers for the pitch and restoration studios.
// Pure sample processing: no browser APIs, so the functions also run in tests.

export function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/** In-place radix-2 FFT. Inverse divides by n. */
export function fft(re: Float64Array, im: Float64Array, inverse = false): void {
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
    const ang = ((inverse ? 2 : -2) * Math.PI) / size;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += size) {
      let cr = 1, ci = 0;
      for (let j = 0; j < half; j++) {
        const ur = re[i + j], ui = im[i + j];
        const vr = re[i + j + half] * cr - im[i + j + half] * ci;
        const vi = re[i + j + half] * ci + im[i + j + half] * cr;
        re[i + j] = ur + vr; im[i + j] = ui + vi;
        re[i + j + half] = ur - vr; im[i + j + half] = ui - vi;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
  if (inverse) {
    for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
}

export function hannWindow(n: number): Float64Array {
  const w = new Float64Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, n - 1));
  return w;
}

/** Frame-by-frame STFT magnitude/phase editor with Hann overlap-add. */
export function stftProcessChannels(
  channels: Float32Array[],
  sampleRate: number,
  processor: (re: Float64Array, im: Float64Array, frame: number, timeSec: number) => void,
  options: { fftSize?: number; hop?: number } = {},
): Float32Array[] {
  const fftSize = options.fftSize || 2048;
  const hop = options.hop || Math.floor(fftSize / 4);
  const win = hannWindow(fftSize);
  const bins = fftSize / 2 + 1;
  return channels.map((input) => {
    const n = input.length;
    const out = new Float32Array(n);
    const norm = new Float32Array(n);
    const frames = Math.ceil(n / hop) + 1;
    const re = new Float64Array(fftSize);
    const im = new Float64Array(fftSize);
    for (let m = 0; m < frames; m++) {
      const at = m * hop;
      if (at >= n) break;
      re.fill(0); im.fill(0);
      for (let i = 0; i < fftSize; i++) {
        const src = at + i;
        if (src < n) re[i] = input[src] * win[i];
      }
      fft(re, im, false);
      processor(re, im, m, at / sampleRate);
      // Keep Hermitian symmetry and remove tiny numerical noise above Nyquist.
      for (let k = 1; k < bins - 1; k++) {
        re[fftSize - k] = re[k];
        im[fftSize - k] = -im[k];
      }
      fft(re, im, true);
      for (let i = 0; i < fftSize; i++) {
        const dst = at + i;
        if (dst >= n) break;
        out[dst] += re[i] * win[i];
        norm[dst] += win[i] * win[i];
      }
    }
    for (let i = 0; i < n; i++) {
      if (norm[i] > 1e-7) out[i] /= norm[i];
    }
    return out;
  });
}

export function clampSample(v: number): number {
  return Math.max(-1, Math.min(1, v));
}

export function resampleLinear(input: Float32Array, targetLength: number): Float32Array {
  const out = new Float32Array(Math.max(1, targetLength));
  if (input.length === 0) return out;
  const ratio = (input.length - 1) / Math.max(1, out.length - 1);
  for (let i = 0; i < out.length; i++) {
    const p = i * ratio;
    const a = Math.floor(p), b = Math.min(input.length - 1, a + 1);
    const f = p - a;
    out[i] = input[a] * (1 - f) + input[b] * f;
  }
  return out;
}

/** Biquad filters operate on raw channels for restoration (notch, high-pass, low-pass, peaking). */
export type BiquadKind = 'lowpass' | 'highpass' | 'bandpass' | 'notch' | 'peaking';

export function applyBiquad(
  channels: Float32Array[], sampleRate: number, kind: BiquadKind, frequency: number, q = 0.707, gainDb = 0,
): Float32Array[] {
  const f = Math.max(10, Math.min(sampleRate * 0.48, frequency));
  const w0 = (2 * Math.PI * f) / sampleRate;
  const cos = Math.cos(w0), sin = Math.sin(w0);
  const alpha = sin / (2 * Math.max(0.05, q));
  const A = Math.pow(10, gainDb / 40);
  let b0 = 1, b1 = 0, b2 = 0, a0 = 1, a1 = 0, a2 = 0;
  if (kind === 'lowpass') {
    b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2;
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else if (kind === 'highpass') {
    b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2;
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else if (kind === 'bandpass') {
    b0 = alpha; b1 = 0; b2 = -alpha;
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else if (kind === 'notch') {
    b0 = 1; b1 = -2 * cos; b2 = 1;
    a0 = 1 + alpha; a1 = -2 * cos; a2 = 1 - alpha;
  } else {
    b0 = 1 + alpha * A; b1 = -2 * cos; b2 = 1 - alpha * A;
    a0 = 1 + alpha / A; a1 = -2 * cos; a2 = 1 - alpha / A;
  }
  const B0 = b0 / a0, B1 = b1 / a0, B2 = b2 / a0, A1 = a1 / a0, A2 = a2 / a0;
  return channels.map((input) => {
    const out = new Float32Array(input.length);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < input.length; i++) {
      const x = input[i];
      const y = B0 * x + B1 * x1 + B2 * x2 - A1 * y1 - A2 * y2;
      x2 = x1; x1 = x; y2 = y1; y1 = y;
      out[i] = Number.isFinite(y) ? y : 0;
    }
    return out;
  });
}
