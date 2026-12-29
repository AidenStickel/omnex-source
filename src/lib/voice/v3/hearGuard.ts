// Hearing guards (owner, 2026-12-27: "my mic is picking up words that are completely different than what I'm
// saying"). Measured on the owner's PC: the mic and whisper heard three read lines correctly, but whisper invents
// "You" / "Thank you." on silence, Argus's own sentences came back through the mic, garbled lines ("OX-O-D-2") went
// to the chat brain, and the 1.5x boost pushed peaks to 1.5 (clipped). Plain code, no AI calls.
// Tests: tests/ui/hearGuard.test.mjs.
import { isEcho } from "../smart.ts";
import { normalize } from "../text.ts";

export interface SpeechStats {
  /** Milliseconds of the clip that are clearly voiced (20 ms windows over the level). */
  voicedMs: number;
  /** The loudest 20 ms window's level (RMS). */
  peak: number;
}

/** A 20 ms window louder than this (RMS, after the boost) counts as voiced. */
export const VOICED_RMS = 0.015;

export function speechStats(samples: Float32Array, rate: number): SpeechStats {
  const win = Math.max(1, Math.round(rate * 0.02));
  let voiced = 0;
  let peak = 0;
  for (let i = 0; i + win <= samples.length; i += win) {
    let s = 0;
    for (let j = i; j < i + win; j++) s += samples[j] * samples[j];
    const r = Math.sqrt(s / win);
    if (r > peak) peak = r;
    if (r > VOICED_RMS) voiced++;
  }
  return { voicedMs: voiced * 20, peak };
}

/** Whisper's well-known inventions on silence and noise: never something the owner said to Omnex. */
const ALWAYS = new Set(["thanks for watching", "thank you for watching", "thank you so much for watching", "please subscribe", "like and subscribe", "subtitles by the amara org community", "see you in the next video", "see you next time", "silence", "music", "blank audio"]);
/** Inventions that can also be real words: dropped only when the clip has (almost) no voice in it. */
const WEAK: Record<string, number> = { you: 800, "thank you": 300, thanks: 250, bye: 250, so: 300, oh: 300, okay: 250, ok: 250, um: 400, uh: 400, hmm: 400, "i m sorry": 300, the: 400, and: 400 };

/** True when the transcript is very likely whisper making words up from silence or noise. */
export function isPhantom(text: string, stats: SpeechStats | null): boolean {
  const n = normalize(text);
  if (!n) return true;
  if (ALWAYS.has(n)) return true;
  const need = WEAK[n];
  return need !== undefined && !!stats && stats.voicedMs < need;
}

/** Short words that are real on their own (so "go to tv" isn't counted as garbled). */
const SHORT_OK = new Set(["a", "i", "to", "ok", "on", "up", "go", "tv", "pc", "hi", "no", "so", "it", "is", "me", "my", "of", "in", "at", "do", "be", "we", "us", "an", "or", "by", "oh", "am", "as", "he", "if", "ai", "vs", "yo", "ya"]);

const SUM_WORD = /^(?:whats?|times|plus|minus|divided|percent|over|how)$/;

/** A line that is letter-and-number soup ("OX-O-D-2", "k t 4 r"), not words. */
export function isGarbled(text: string): boolean {
  const raw = text.trim();
  if (!raw) return true;
  // Hyphen-joined runs of 1–2 character pieces: spelled-out noise.
  if (/(?:^|\s)[a-z0-9]{1,2}(?:-[a-z0-9]{1,2}){2,}(?=\s|[.!?,]|$)/i.test(raw)) return true;
  const words = normalize(raw).split(" ").filter(Boolean);
  if (!words.length) return true;
  // Numbers in a sum, or no more of them than real words ("volume 40"), are amounts, not soup ("1 2 3 4 you").
  const nums = words.filter((w) => /^\d+$/.test(w)).length;
  const talk = words.some((w) => SUM_WORD.test(w)) || nums <= words.filter((w) => /^[a-z]{3,}$/.test(w)).length;
  const odd = words.filter((w) => !(talk && /^\d+$/.test(w))).filter((w) => (w.length <= 2 && !SHORT_OK.has(w)) || /\d/.test(w) && /[a-z]/.test(w)).length;
  return words.length >= 2 && odd / words.length >= 0.5;
}

/** Worth sending to the chat brain: at least two real words and not soup. */
export function chattable(text: string): boolean {
  if (isGarbled(text)) return false;
  return normalize(text).split(" ").filter(Boolean).length >= 2;
}

/** Omnex's own recent sentences: a long answer is several sentences, and one can come back through the mic after
 *  the next has started. Kept for `holdMs` after each was spoken. */
export class EchoMemory {
  private list: { text: string; until: number }[] = [];
  private readonly holdMs: number;
  constructor(holdMs = 8000) {
    this.holdMs = holdMs;
  }
  add(text: string, now: number) {
    if (!text.trim()) return;
    this.list = [...this.list.filter((e) => e.until > now), { text, until: now + this.holdMs }].slice(-12);
  }
  /** Heard text that is mostly one of those sentences (3 words or more, so a short "yes" or a repeated command still works). */
  has(heard: string, now: number): boolean {
    if (normalize(heard).split(" ").filter(Boolean).length < 3) return false;
    return this.list.some((e) => e.until > now && isEcho(heard, e.text));
  }
  clear() {
    this.list = [];
  }
  /** What was said and is still kept (Fast Brain step 1: the echo words test, bargeIn.ts ownWords). */
  recent(now: number): string[] {
    return this.list.filter((e) => e.until > now).map((e) => e.text);
  }
}

/** The mic limiter's curve: unchanged below 0.7, then a smooth bend that never passes 1. Input domain ±2 (the
 *  shaper is fed half the level, so a 1.5x boost can't hard-clip). */
export function softClipCurve(n = 1024): Float32Array {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = ((i / (n - 1)) * 2 - 1) * 2;
    const a = Math.abs(x);
    c[i] = Math.sign(x) * (a <= 0.7 ? a : 0.7 + 0.3 * Math.tanh((a - 0.7) / 0.3));
  }
  return c;
}

/** All the guards for voice control: note the clip, note what Omnex said, then ask whether heard text should be
 *  dropped. `plain`: not an answer to a question (answers may repeat Omnex's words or be one short word). */
export class HearGuard {
  private stats: SpeechStats | null = null;
  readonly echo = new EchoMemory();
  clip(samples: Float32Array, rate: number) {
    this.stats = speechStats(samples, rate);
  }
  spoke(text: string, now: number) {
    this.echo.add(text, now);
  }
  blocks(text: string, plain: boolean, now: number): boolean {
    const s = this.stats;
    this.stats = null;
    return (plain && this.echo.has(text, now)) || isPhantom(text, s) || (plain && isGarbled(text));
  }
}
