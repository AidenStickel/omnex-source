// Voice calibration: its own microphone (the chosen mic and boost, like voice control) with a live level for
// the meter, level samples for the mic check, and "hear one try": speech start/end by the same energy check
// voice control uses, then the same local speech engines (hearing_transcribe: Parakeet, whisper.cpp as the
// second opinion). Nothing is saved or sent anywhere: only the text is kept as a calibration sample.
import { downsample, rms, Vad } from "../audio";
import { encodeWav, toBase64 } from "../../speech";
import { hearText } from "../v3/backend";
import { Mic } from "../v3/mic";

export interface Heard { text: string; alt: string | null; ms: number; level: number; engine: string }

const NONE: Heard = { text: "", alt: null, ms: 0, level: 0, engine: "" };

export class Capture {
  private mic: Mic | null = null;
  level = 0;
  private taps = new Set<(level: number, block: Float32Array) => void>();
  private opening: Promise<void> | null = null;

  async open(): Promise<void> {
    if (this.mic) return;
    this.opening ??= (async () => {
      const m = new Mic();
      await m.open((b) => {
        this.level = rms(b);
        this.taps.forEach((t) => t(this.level, b));
      });
      this.mic = m;
    })().finally(() => (this.opening = null));
    return this.opening;
  }

  get rate() {
    return this.mic?.rate ?? 48000;
  }

  /** Live level (0..1) for the meter; returns the unsubscribe. */
  onLevel(f: (level: number) => void): () => void {
    const t = (l: number) => f(l);
    this.taps.add(t);
    return () => this.taps.delete(t);
  }

  /** Every block's level for `ms` milliseconds (the room, or your voice). */
  async measure(ms: number): Promise<number[]> {
    await this.open();
    const out: number[] = [];
    const t = (l: number) => void out.push(l);
    this.taps.add(t);
    await new Promise((r) => setTimeout(r, ms));
    this.taps.delete(t);
    return out;
  }

  /** Hears one try: waits up to `waitMs` for speech, then what the engines wrote. Empty text = nothing heard. */
  async hear(purpose: "command" | "wake", waitMs = 8000, signal?: { cancelled: boolean }): Promise<Heard> {
    await this.open();
    const mic = this.mic;
    if (!mic) return NONE;
    const vad = new Vad({ frameMs: mic.frameMs, endSilenceMs: purpose === "wake" ? 500 : 800, minSpeechMs: 200, maxSpeechMs: 8000, initialFloor: 0.004 });
    const pre: Float32Array[] = [];
    let seg: Float32Array[] | null = null;
    let peak = 0;
    const audio = await new Promise<Float32Array[] | null>((done) => {
      const timer = setTimeout(() => finish(null), waitMs);
      const tap = (l: number, b: Float32Array) => {
        if (signal?.cancelled) return finish(null);
        const ev = vad.push(l, performance.now());
        if (seg) seg.push(b);
        else (pre.push(b), pre.length > 8 && pre.shift());
        if (ev === "start") (seg = [...pre]), clearTimeout(timer);
        if (seg) peak = Math.max(peak, l);
        if (ev === "cancel") seg = null;
        if (ev === "end" && seg) finish(seg);
      };
      const finish = (v: Float32Array[] | null) => {
        clearTimeout(timer);
        this.taps.delete(tap);
        done(v);
      };
      this.taps.add(tap);
    });
    if (!audio?.length) return NONE;
    const all = new Float32Array(audio.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of audio) (all.set(p, at), (at += p.length));
    const wav = toBase64(encodeWav(downsample(all, mic.rate, 16000), 16000));
    const t0 = performance.now();
    const h = await hearText(wav, purpose);
    return { text: h.text, alt: h.alt ?? null, ms: h.ms || Math.round(performance.now() - t0), level: peak, engine: h.engine };
  }

  close() {
    this.mic?.close();
    this.mic = null;
    this.taps.clear();
    this.level = 0;
  }
}
