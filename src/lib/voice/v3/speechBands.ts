// The voice's 12 frequency bands right now, for the hologram companion's visualizer (bands.ts on the samples
// speechMeter.ts keeps). Loaded only with the companion bridge, so the FFT stays out of the start-up bundle.
// Tests: tests/ui/companionHolo.test.mjs.
import { BANDS, bandAmps, bandLevels } from "./bands.ts";
import { meterClip } from "./speechMeter.ts";

let cache = new Map<number, number[]>();
let cacheFor: { pcm: Float32Array | null; start: number } = { pcm: null, start: -1 };
const now = () => (typeof performance === "undefined" ? Date.now() : performance.now());

/** Made-up syllable bands for a voice that gives no loudness at all (an MP3 cloud voice). */
function syllableBands(sec: number): number[] {
  const lvl = 0.25 + 0.45 * Math.abs(Math.sin(sec * Math.PI * 4.2)) * (0.6 + 0.4 * Math.sin(sec * 1.7));
  return Array.from({ length: BANDS }, (_, i) => Math.round(Math.min(1, lvl * (1 - i / (BANDS * 1.4)) * (0.8 + 0.2 * Math.sin(sec * 9 + i))) * 100) / 100);
}

/**
 * 12 bands now, 0..1 each. Real for WAV and streamed replies (one FFT per 30 ms step shown, cached); [] for the
 * system voice (the hologram makes its own from the word pulses' level) and when quiet; syllable-shaped for a
 * voice that gives no loudness.
 */
export function speechBands(t = now()): number[] {
  const c = meterClip();
  if (!c.speaking) return [];
  const step = Math.floor((t - c.start) / 1000 / c.step);
  if (c.pcm && c.peak > 0) {
    if (cacheFor.start !== c.start) ((cache = new Map()), (cacheFor = { pcm: c.pcm, start: c.start }));
    const hit = cache.get(step);
    if (hit) return hit;
    const win = Math.max(1, Math.round(c.rate * c.step));
    const v = step * win >= c.len ? new Array<number>(BANDS).fill(0) : bandLevels(bandAmps(c.pcm, step * win, win, c.rate), c.peak * Math.SQRT2);
    if (cache.size > 64) cache.clear();
    if ((step + 1) * win <= c.len) cache.set(step, v);
    return v;
  }
  if (now() - c.pulse < 5000) return [];
  return syllableBands((t - c.start) / 1000);
}
