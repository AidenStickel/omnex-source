// Argus conversations (owner's answer 4, 2026-12-27): once a conversation starts it keeps listening without the wake
// word until a silence or "that's all"; talking over it stops it (barge-in) but its own voice never does; whispering
// (or quiet hours) makes it answer softer and shorter. Pure: tests in tests/ui/argusTalk.test.mjs.

/** Follow-up listening for the controller: the conversation's silence window when it's on and Argus is out,
 *  never shorter than what the companion already asked for (a game, a chat). */
export function convoFollowMs(base: number | null, on: boolean, secs: number): number | null {
  if (!on) return base;
  return Math.max(base ?? 0, Math.round(secs * 1000));
}

const END = /^(?:(?:ok(?:ay)?|thanks|thank you|cheers|great|perfect|cool|alright|all right)[, ]+)?(?:that'?s all|thats all|that is all|that'?s it|thats it|that will be all|thatll be all|nothing else|no more questions|were done|we are done|im done|i'm done|done for now|goodbye|bye|bye for now|see you|dismissed|end conversation|stop the conversation)(?:[, ]+(?:for now|thanks|thank you|argus))*$/;

/** "That's all", "thanks, that's it", "goodbye Argus": the conversation ends (wake word needed again). */
export function isEndPhrase(text: string): boolean {
  const n = text.toLowerCase().replace(/['\u2019]/g, "").replace(/^(hey |ok |okay )?argus[, ]+/, "").replace(/[.!?]+$/, "").replace(/\s+/g, " ").trim();
  return END.test(n);
}

/** Barge-in while Argus speaks (barge.ts, small because voice control's start-up code uses it). */
export { BARGE, bargeLevel } from "./barge.ts";

// ---------- whisper ----------

export interface Stats {
  /** Loudness of the speech frames (RMS). */
  rms: number;
  /** How voiced the speech is, 0..1 (pitch strength; whispers have no pitch). */
  voiced: number;
  /** Speech frames found. */
  frames: number;
}

/** Loudness and voicing of an utterance: 30 ms frames at 16 kHz, the louder half counted as speech. */
export function utteranceStats(samples: Float32Array, rate: number): Stats {
  const k = Math.max(1, Math.round(rate / 16000));
  const n = Math.floor(samples.length / k);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 0; j < k; j++) s += samples[i * k + j];
    x[i] = s / k;
  }
  const F = 480;
  const frames: { rms: number; at: number }[] = [];
  for (let at = 0; at + F <= n; at += F) {
    let e = 0;
    for (let i = at; i < at + F; i++) e += x[i] * x[i];
    frames.push({ rms: Math.sqrt(e / F), at });
  }
  if (!frames.length) return { rms: 0, voiced: 0, frames: 0 };
  const sorted = frames.map((f) => f.rms).sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.5)];
  const speech = frames.filter((f) => f.rms >= floor && f.rms > 0.002);
  if (!speech.length) return { rms: 0, voiced: 0, frames: 0 };
  let rms = 0;
  let voiced = 0;
  for (const f of speech) {
    rms += f.rms;
    voiced += pitchStrength(x, f.at, F);
  }
  return { rms: rms / speech.length, voiced: voiced / speech.length, frames: speech.length };
}

/** Normalized autocorrelation peak for 80–400 Hz at 16 kHz (lag 40–200): ~0.7+ voiced, low for whispers. */
function pitchStrength(x: Float32Array, at: number, len: number): number {
  let e0 = 0;
  for (let i = at; i < at + len; i++) e0 += x[i] * x[i];
  if (e0 <= 1e-9) return 0;
  let best = 0;
  for (let lag = 40; lag <= 200; lag += 2) {
    let c = 0;
    let e1 = 0;
    for (let i = at; i < at + len - lag; i++) {
      c += x[i] * x[i + lag];
      e1 += x[i + lag] * x[i + lag];
    }
    const r = c / Math.sqrt(e0 * e1 + 1e-12);
    if (r > best) best = r;
  }
  return best;
}

/** Learns the owner's normal speaking level and says when an utterance is a whisper: little pitch, and quieter
 *  than usual (or simply very quiet before there's a normal level to compare with). */
export class WhisperMeter {
  private normal: number[] = [];
  isWhisper(s: Stats): boolean {
    if (s.frames < 5) return false;
    const usual = this.usual();
    const quiet = usual ? s.rms < usual * 0.55 : s.rms < 0.02;
    const whisper = s.voiced < 0.42 && quiet;
    if (!whisper && s.voiced >= 0.5) this.normal = [...this.normal, s.rms].slice(-20);
    return whisper;
  }
  /** The median of the owner's recent normal utterances (0 = not known yet). */
  usual(): number {
    if (this.normal.length < 3) return 0;
    const v = [...this.normal].sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  }
}

/** Whisper mode's reply: the first sentence (at most 140 characters) and a softer volume. */
export const WHISPER_VOLUME = 0.45;
export function whisperText(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  const first = t.split(/(?<=[.!?…])\s+/)[0] ?? t;
  return first.length <= 140 ? first : `${first.slice(0, 137).replace(/\s+\S*$/, "")}…`;
}
