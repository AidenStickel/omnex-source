// Voice control: audio helpers with no browser APIs (tested in tests/ui/voiceAudio.test.mjs).
// The microphone runs in the WebView; these decide when someone is talking and resample for whisper.cpp.

/** Joins sample chunks into one array (moved from controller.ts). */
export function concat(parts: Float32Array[]): Float32Array {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Loudness of one block of samples (-1..1). */
export function rms(frame: Float32Array): number {
  if (!frame.length) return 0;
  let s = 0;
  for (let i = 0; i < frame.length; i++) s += frame[i] * frame[i];
  return Math.sqrt(s / frame.length);
}

/** Averages blocks of samples down to `to` Hz (whisper.cpp wants 16 kHz mono). */
export function downsample(input: Float32Array, from: number, to = 16000): Float32Array {
  if (from === to) return Float32Array.from(input);
  const ratio = from / to;
  const out = new Float32Array(Math.round(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio);
    const b = Math.min(input.length, Math.floor((i + 1) * ratio));
    let s = 0;
    for (let j = a; j < b; j++) s += input[j];
    out[i] = b > a ? s / (b - a) : input[Math.min(a, input.length - 1)];
  }
  return out;
}

/** Cuts quiet lead-in and tail (keeping `padMs` around the speech), so whisper gets less audio to read. */
export function trimSilence(samples: Float32Array, rate: number, level = 0.01, padMs = 150): Float32Array {
  const win = Math.max(1, Math.round(rate * 0.02));
  let first = -1;
  let last = -1;
  for (let i = 0; i + win <= samples.length; i += win) {
    if (rms(samples.subarray(i, i + win)) > level) {
      if (first < 0) first = i;
      last = i + win;
    }
  }
  if (first < 0) return samples.subarray(0, 0);
  const pad = Math.round((rate * padMs) / 1000);
  return samples.subarray(Math.max(0, first - pad), Math.min(samples.length, last + pad));
}

export interface VadOptions {
  /** Length of one pushed block, ms. */
  frameMs: number;
  /** Quiet this long ends an utterance. */
  endSilenceMs: number;
  /** Shorter bursts (a click, a cough) are dropped. */
  minSpeechMs: number;
  /** Longer speech is cut here. */
  maxSpeechMs: number;
  /** Never treat anything quieter than this as speech. */
  minLevel?: number;
  /** Speech must be this many times louder than the room. */
  ratio?: number;
  /** A starting guess of the room's noise level (otherwise the first block sets it). */
  initialFloor?: number;
}

/** "start": speech may have begun (keep the audio); "end": a real utterance finished; "cancel": it was only a noise. */
export type VadEvent = "none" | "start" | "end" | "cancel";

/** Energy-based voice activity detection that learns the room's noise level as it goes. */
export class Vad {
  private o: Required<VadOptions>;
  private floor: number | null = null;
  private speaking = false;
  private startedAt = 0;
  private voicedMs = 0;
  private silentMs = 0;
  private sum = 0;
  private frames = 0;

  constructor(o: VadOptions) {
    this.o = { minLevel: 0.01, ratio: 3, initialFloor: -1, ...o };
    if (this.o.initialFloor >= 0) this.floor = this.o.initialFloor;
  }

  /** New timing (e.g. longer pauses for a command than for the wake phrase); the learned noise level stays. */
  retime(o: Partial<Pick<VadOptions, "endSilenceMs" | "minSpeechMs" | "maxSpeechMs">>) {
    this.o = { ...this.o, ...o };
    this.reset();
  }

  /** New timing for the utterance going on now (e.g. a shorter end pause once a command is recognized):
   *  unlike `retime`, it keeps listening to it. (A reset here restarted every sentence forever, 2026-12-25.) */
  setTiming(o: Partial<Pick<VadOptions, "endSilenceMs" | "minSpeechMs" | "maxSpeechMs">>) {
    this.o = { ...this.o, ...o };
  }

  reset() {
    this.speaking = false;
    this.voicedMs = 0;
    this.silentMs = 0;
    this.sum = 0;
    this.frames = 0;
  }

  get active() {
    return this.speaking;
  }

  push(level: number, now: number): VadEvent {
    if (this.floor === null) {
      this.floor = level;
      return "none";
    }
    const thr = Math.max(this.o.minLevel, this.floor * this.o.ratio);
    if (!this.speaking) {
      if (level > thr) {
        this.speaking = true;
        this.startedAt = now - this.o.frameMs;
        this.voicedMs = this.o.frameMs;
        this.silentMs = 0;
        this.sum = level;
        this.frames = 1;
        return "start";
      }
      this.floor = this.floor * 0.9 + level * 0.1;
      return "none";
    }
    this.sum += level;
    this.frames++;
    if (level > thr * 0.7) {
      this.voicedMs += this.o.frameMs;
      this.silentMs = 0;
    } else this.silentMs += this.o.frameMs;
    const tooLong = now - this.startedAt >= this.o.maxSpeechMs;
    if (this.silentMs >= this.o.endSilenceMs || tooLong) {
      const real = this.voicedMs >= this.o.minSpeechMs;
      // Cut off without a pause: probably steady noise (a fan), so raise the floor above it.
      if (tooLong) this.floor = Math.max(this.floor, this.sum / this.frames / 1.5);
      this.reset();
      return real ? "end" : "cancel";
    }
    return "none";
  }
}
