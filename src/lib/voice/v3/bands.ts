// Frequency bands of a short slice of speech, for the hologram companion's visualizer: a small radix-2 FFT over
// a Hann-windowed 30 ms step, summed into 12 log-spaced bands (90 Hz to 5.2 kHz, like the picked demo). Cheap:
// one 1024-point FFT per step, only for the step being shown. Tests: tests/ui/companionHolo.test.mjs.

export const BANDS = 12;
export const F_LO = 90;
export const F_HI = 5200;

/** Band edges in Hz (n + 1 values, log-spaced). */
export function bandEdges(n = BANDS, lo = F_LO, hi = F_HI): number[] {
  return Array.from({ length: n + 1 }, (_, i) => lo * Math.pow(hi / lo, i / n));
}

/** Which band a frequency falls in (-1 outside). */
export function bandOf(hz: number, n = BANDS): number {
  const e = bandEdges(n);
  for (let i = 0; i < n; i++) if (hz >= e[i] && hz < e[i + 1]) return i;
  return -1;
}

/** In-place iterative radix-2 FFT (re/im length a power of two). */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

const pow2 = (n: number) => 1 << Math.ceil(Math.log2(Math.max(2, n)));

/**
 * Per band, the amplitude of the sound in it (a sine of amplitude a that sits in one band reads about a there),
 * for `len` samples from `start`. Samples past the end count as silence.
 */
export function bandAmps(pcm: Float32Array, start: number, len: number, rate: number, n = BANDS): Float32Array {
  const N = pow2(len);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  let w2 = 0;
  for (let i = 0; i < len; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, len - 1));
    w2 += w * w;
    re[i] = (pcm[start + i] ?? 0) * w;
  }
  fft(re, im);
  const e = bandEdges(n);
  const out = new Float32Array(n);
  for (let b = 0; b < n; b++) {
    const k0 = Math.max(1, Math.floor((e[b] * N) / rate));
    const k1 = Math.min(N / 2, Math.max(k0 + 1, Math.floor((e[b + 1] * N) / rate)));
    let s = 0;
    for (let k = k0; k < k1; k++) s += re[k] * re[k] + im[k] * im[k];
    out[b] = Math.sqrt((4 * s) / (N * Math.max(1e-9, w2)));
  }
  return out;
}

/** Amplitudes to 0..1 on a 48 dB scale under `ref` (the clip's loudest sine-equivalent amplitude). */
export function bandLevels(amps: Float32Array, ref: number): number[] {
  const r = Math.max(1e-6, ref);
  return Array.from(amps, (a) => Math.round(Math.max(0, Math.min(1, 1 + (20 * Math.log10(Math.max(1e-9, a) / r)) / 48)) * 100) / 100);
}
