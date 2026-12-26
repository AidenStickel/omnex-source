// How loud Omnex's voice is right now, for the companion's talking mouth. Reply clips are WAV: their loudness is
// read once into an envelope (30 ms steps) and played back in time; the system voice gives word pulses; anything
// else reads 0 and the companion moves its mouth by syllables. Tests: tests/ui/companionEngine.test.mjs.
const STEP = 0.03;
let env: Float32Array | null = null;
let start = 0;
let speaking = false;
let pulse = -1e9;
const now = () => (typeof performance === "undefined" ? Date.now() : performance.now());

/** Loudness per 30 ms (0..1) of a base64 PCM WAV, or null when it isn't one. */
export function wavEnvelope(b64: string, step = STEP): Float32Array | null {
  try {
    const bin = atob(b64);
    const u8 = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const dv = new DataView(u8.buffer);
    if (bin.slice(0, 4) !== "RIFF" || bin.slice(8, 12) !== "WAVE") return null;
    let p = 12;
    let ch = 1;
    let rate = 16000;
    let bits = 16;
    while (p + 8 <= u8.length) {
      const id = bin.slice(p, p + 4);
      const size = dv.getUint32(p + 4, true);
      if (id === "fmt ") {
        ch = dv.getUint16(p + 10, true);
        rate = dv.getUint32(p + 12, true);
        bits = dv.getUint16(p + 22, true);
      } else if (id === "data") {
        if (bits !== 16) return null;
        const n = Math.floor(Math.min(size, u8.length - p - 8) / 2 / ch);
        const win = Math.max(1, Math.round(rate * step));
        const out = new Float32Array(Math.ceil(n / win));
        let max = 1e-6;
        for (let w = 0; w < out.length; w++) {
          let sum = 0;
          let k = 0;
          for (let i = w * win; i < Math.min(n, (w + 1) * win); i++, k++) {
            const s = dv.getInt16(p + 8 + i * 2 * ch, true) / 32768;
            sum += s * s;
          }
          out[w] = Math.sqrt(sum / Math.max(1, k));
          if (out[w] > max) max = out[w];
        }
        for (let w = 0; w < out.length; w++) out[w] = Math.min(1, Math.sqrt(out[w] / max));
        return out;
      }
      p += 8 + size + (size % 2);
    }
    return null;
  } catch {
    return null;
  }
}

/** A clip started (pass its URL: WAV data URLs give the real loudness). */
export function meterStart(url?: string) {
  speaking = true;
  start = now();
  env = url?.startsWith("data:audio/wav;base64,") ? wavEnvelope(url.slice(22)) : null;
}
export function meterStop() {
  speaking = false;
  env = null;
}
/** A word started (system voice). */
export const meterPulse = () => void (pulse = now());
export const isSpeaking = () => speaking;

/** 0..1 now (0 when quiet or unknown). */
export function speechLevel(t = now()): number {
  if (!speaking) return 0;
  if (env) return env[Math.floor((t - start) / 1000 / STEP)] ?? 0;
  const p = t - pulse;
  return p < 200 ? 0.15 + 0.7 * (1 - p / 200) : 0;
}
