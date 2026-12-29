// How loud Omnex's voice is right now, for the companion's talking mouth. Reply clips are WAV: their loudness is
// read once into an envelope (30 ms steps) and played back in time; the system voice gives word pulses; anything
// else reads 0 and the companion moves its mouth by syllables. Tests: tests/ui/companionEngine.test.mjs.
// Hologram (2026-12-27): the samples are kept for the 12 frequency bands (speechBands.ts, lazy), streamed replies
// are fed in chunk by chunk (they now have a level too), and the tone the line was spoken in is kept for the
// companion (tests/ui/companionHolo.test.mjs).

const STEP = 0.03;
let env: Float32Array | null = null;
let start = 0;
let speaking = false;
let pulse = -1e9;
let tone = "";
/** The current reply's samples (WAV or streamed chunks), its rate and loudest 30 ms step (RMS). */
let pcm: Float32Array | null = null;
let pcmLen = 0;
let rate = 24000;
let peak = 0;
const now = () => (typeof performance === "undefined" ? Date.now() : performance.now());

/** Mono samples (the first channel) of a base64 16-bit PCM WAV, or null when it isn't one. */
export function decodeWav(b64: string): { pcm: Float32Array; rate: number } | null {
  try {
    const bin = atob(b64);
    const u8 = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const dv = new DataView(u8.buffer);
    if (bin.slice(0, 4) !== "RIFF" || bin.slice(8, 12) !== "WAVE") return null;
    let p = 12;
    let ch = 1;
    let r = 16000;
    let bits = 16;
    while (p + 8 <= u8.length) {
      const id = bin.slice(p, p + 4);
      const size = dv.getUint32(p + 4, true);
      if (id === "fmt ") {
        ch = dv.getUint16(p + 10, true);
        r = dv.getUint32(p + 12, true);
        bits = dv.getUint16(p + 22, true);
      } else if (id === "data") {
        if (bits !== 16) return null;
        const n = Math.floor(Math.min(size, u8.length - p - 8) / 2 / ch);
        const out = new Float32Array(n);
        for (let i = 0; i < n; i++) out[i] = dv.getInt16(p + 8 + i * 2 * ch, true) / 32768;
        return { pcm: out, rate: r };
      }
      p += 8 + size + (size % 2);
    }
    return null;
  } catch {
    return null;
  }
}

/** RMS per step of samples. */
function stepRms(x: Float32Array, n: number, win: number): Float32Array {
  const out = new Float32Array(Math.ceil(n / win));
  for (let w = 0; w < out.length; w++) {
    let sum = 0;
    let k = 0;
    for (let i = w * win; i < Math.min(n, (w + 1) * win); i++, k++) sum += x[i] * x[i];
    out[w] = Math.sqrt(sum / Math.max(1, k));
  }
  return out;
}

/** Loudness per 30 ms (0..1) of a base64 PCM WAV, or null when it isn't one. */
export function wavEnvelope(b64: string, step = STEP): Float32Array | null {
  const d = decodeWav(b64);
  return d ? envelopeOf(d.pcm, d.rate, step) : null;
}

function envelopeOf(x: Float32Array, r: number, step = STEP): Float32Array {
  const out = stepRms(x, x.length, Math.max(1, Math.round(r * step)));
  let max = 1e-6;
  for (const v of out) if (v > max) max = v;
  for (let w = 0; w < out.length; w++) out[w] = Math.min(1, Math.sqrt(out[w] / max));
  return out;
}

function resetPcm() {
  pcm = null;
  pcmLen = 0;
  peak = 0;
}

/** A clip started (pass its URL: WAV data URLs give the real loudness and bands). */
export function meterStart(url?: string) {
  speaking = true;
  start = now();
  resetPcm();
  env = null;
  const d = url?.startsWith("data:audio/wav;base64,") ? decodeWav(url.slice(22)) : null;
  if (d) {
    pcm = d.pcm;
    pcmLen = d.pcm.length;
    rate = d.rate;
    for (const v of stepRms(d.pcm, d.pcm.length, Math.max(1, Math.round(d.rate * STEP)))) peak = Math.max(peak, v);
    env = envelopeOf(d.pcm, d.rate);
  }
}

/** A streamed reply's chunk, scheduled `atSec` after the first one started (speaker.ts stream()). */
export function meterFeed(samples: Float32Array, r: number, atSec: number) {
  if (!speaking || !samples.length) return;
  if (!pcm || r !== rate) {
    if (pcm && r !== rate) resetPcm();
    rate = r;
    pcm = new Float32Array(Math.max(r * 4, samples.length));
  }
  const at = Math.max(0, Math.round(atSec * r));
  const need = at + samples.length;
  if (need > pcm.length) {
    const grown = new Float32Array(Math.max(need, pcm.length * 2));
    grown.set(pcm.subarray(0, pcmLen));
    pcm = grown;
  }
  pcm.set(samples, at);
  pcmLen = Math.max(pcmLen, need);
  for (const v of stepRms(samples, samples.length, Math.max(1, Math.round(r * STEP)))) peak = Math.max(peak, v);
}

export function meterStop() {
  speaking = false;
  env = null;
  resetPcm();
}
/** A word started (system voice). */
export const meterPulse = () => void (pulse = now());
export const isSpeaking = () => speaking;
/** The tone the current line is spoken in (calm, excited, apologetic, neutral; "" = auto). */
export const meterTone = (t?: string | null) => void (tone = (t ?? "").trim().toLowerCase());
export const speechTone = () => tone;

/** 0..1 now (0 when quiet or unknown). */
export function speechLevel(t = now()): number {
  if (!speaking) return 0;
  const step = Math.floor((t - start) / 1000 / STEP);
  if (env) return env[step] ?? 0;
  if (pcm && peak > 0) {
    const win = Math.max(1, Math.round(rate * STEP));
    const s = step * win;
    if (s >= pcmLen) return 0;
    let sum = 0;
    const e = Math.min(pcmLen, s + win);
    for (let i = s; i < e; i++) sum += pcm[i] * pcm[i];
    return Math.min(1, Math.sqrt(Math.sqrt(sum / Math.max(1, e - s)) / peak));
  }
  const p = t - pulse;
  return p < 200 ? 0.15 + 0.7 * (1 - p / 200) : 0;
}

/** The current reply for the band analysis (speechBands.ts, loaded only by the companion bridge): its samples,
 *  how many are filled, their rate, the loudest step's RMS, when it started and the last word pulse. */
export function meterClip() {
  return { speaking, pcm, len: pcmLen, rate, peak, start, pulse, step: STEP };
}
