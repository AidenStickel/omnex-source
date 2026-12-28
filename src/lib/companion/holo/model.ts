// The holographic companion's animation state, pure math (no canvas, no DOM), ported from the picked demo
// (G:\OmnexWork\hologram\demo\holo.js). One companion that morphs: Pulse Core rings while idle, listening and
// thinking; it unfolds into the wave ring while it speaks and folds back after. draw.ts paints this state.
// Every ease is frame-rate independent (the demo's per-frame lerps, scaled to 60 fps). Tests:
// tests/ui/companionHolo.test.mjs. The welcome-home celebration is celebrate.ts.
import { celebrateStart, celebrateStep } from "./celebrate.ts";

export type HoloState = "idle" | "listen" | "think" | "speak" | "error";
export type HoloMood = "calm" | "neutral" | "excited" | "sorry";
export type Rgb = [number, number, number];

/** Owner's answer 6: cyan, shifting per state. */
export const COLORS: Record<HoloState, Rgb> = { idle: [47, 230, 255], speak: [200, 250, 255], listen: [47, 214, 184], think: [60, 205, 255], error: [255, 176, 46] };
/** Owner's answer 7: the voice's tone changes speed and intensity only. */
export const MOODS: Record<HoloMood, { spd: number; amp: number; sharp: number }> = {
  calm: { spd: 0.6, amp: 0.75, sharp: 1.0 },
  neutral: { spd: 1, amp: 1, sharp: 1.4 },
  excited: { spd: 1.55, amp: 1.3, sharp: 2.2 },
  sorry: { spd: 0.7, amp: 0.55, sharp: 1.0 },
};
/** Frequency bands around the ring (mirrored to 72). */
export const NB = 36;
/** Boot-up and sleep lengths, seconds (owner's answer 8). */
export const BOOT_S = 1.8;
export const SLEEP_S = 1.2;
/** Stressed syllables: louder than 1.45× the running average and 0.08, at most every 190 ms (answer 4). */
export const ONSET = { ratio: 1.45, floor: 0.08, gapMs: 190 } as const;

export const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
/** The demo's `lerp(a, b, rate)` per 60 fps frame, for any frame length. */
export const ease = (a: number, b: number, rate: number, dt: number) => a + (b - a) * (1 - Math.pow(1 - rate, Math.max(0, dt) * 60));

/** The voice payload fields the hologram reads (lib/companion/events.ts VoicePayload). */
export interface VoiceLike {
  phase: string;
  speaking: boolean;
  error?: string;
}

const LISTENING = new Set(["command", "confirm", "ask", "slot"]);

/** Which look a voice state shows. `talking` holds the speaking look across the gaps between sentences;
 *  `errorActive` is a short window after a new error. Speaking comes first, then an error, listening, thinking. */
export function holoState(p: VoiceLike | null, o: { talking?: boolean; errorActive?: boolean } = {}): HoloState {
  if (p && (p.speaking || p.phase === "speaking")) return "speak";
  if (o.talking) return "speak";
  if (o.errorActive) return "error";
  if (!p || p.phase === "off") return "idle";
  if (LISTENING.has(p.phase)) return "listen";
  if (p.phase === "working") return "think";
  return "idle";
}

/** The tone sent with the speech wins; with none (or "auto") an apology in the reply reads as sorry. */
export function holoMood(tone: string | undefined | null, reply = ""): HoloMood {
  const t = (tone ?? "").toLowerCase().trim();
  if (t === "calm" || t === "neutral" || t === "excited") return t;
  if (t === "apologetic" || t === "sorry") return "sorry";
  if (/\b(sorry|can't|cannot|couldn't|failed|unable|error|problem)\b/i.test(reply)) return "sorry";
  return "neutral";
}

/** A stressed syllable now? */
export function isOnset(level: number, avg: number, now: number, lastOnset: number): boolean {
  return level > ONSET.floor && level > avg * ONSET.ratio && now - lastOnset > ONSET.gapMs;
}

/** Spreads any number of bands (the speech meter sends 12) over `out` by linear interpolation. */
export function expandBands(src: ArrayLike<number>, out: Float32Array): Float32Array {
  const n = src.length;
  if (!n) return out.fill(0);
  for (let i = 0; i < out.length; i++) {
    const p = out.length === 1 ? 0 : (i / (out.length - 1)) * (n - 1);
    const a = Math.floor(p);
    const b = Math.min(n - 1, a + 1);
    out[i] = (src[a] ?? 0) + ((src[b] ?? 0) - (src[a] ?? 0)) * (p - a);
  }
  return out;
}

/** Lively made-up bands from one level (the microphone, or a voice without real bands): low bands lead. */
export function pseudoBands(level: number, t: number, out: Float32Array): Float32Array {
  const n = out.length;
  for (let i = 0; i < n; i++) {
    const wob = (0.5 + 0.5 * Math.sin(t * 7.3 + i * 1.7)) * (0.6 + 0.4 * Math.sin(t * 3.1 + i * 0.9));
    out[i] = clamp(level * (0.35 + 0.65 * wob) * (1 - (0.5 * i) / Math.max(1, n)));
  }
  return out;
}

/** How loud a set of bands is (0..1). */
export function bandsLevel(b: ArrayLike<number> | null | undefined): number {
  if (!b || !b.length) return 0;
  let s = 0;
  for (let i = 0; i < b.length; i++) s += b[i];
  return clamp((s / b.length) * 1.6);
}

/** The voice level to animate: the meter's level, or the bands' when the meter reads 0 (voices without a WAV). */
export const voiceLevel = (speakLevel: number, bands: ArrayLike<number> | null | undefined) => clamp(speakLevel > 0 ? speakLevel : bandsLevel(bands));

export interface HoloInputs {
  state: HoloState;
  /** Awake and showing (false = sleep: the layers reverse out). */
  awake: boolean;
  /** Microphone level 0..1. */
  mic: number;
  /** Its own voice level 0..1. */
  voice: number;
  /** Its voice's frequency bands (any count), or null. */
  bands: ArrayLike<number> | null;
  mood: HoloMood;
  dragging: boolean;
}

export interface Ripple { k: number }
export interface Inward { r: number; a: number }
export interface TrailDot { x: number; y: number; a: number }

const RELEASE = (cur: number, v: number, dt: number) => (v > cur ? ease(cur, v, 0.6, dt) : ease(cur, v, 0.18, dt));

/** The whole animated state. `step()` once per frame; `drag()` / `drop()` from the pointer. */
export class HoloModel {
  state: HoloState = "idle";
  mood: HoloMood = "neutral";
  /** 0 asleep … 1 fully drawn (each layer draws itself in, one by one). */
  boot = 0;
  awake = false;
  col: Rgb = [...COLORS.idle];
  /** 0 Pulse Core rings … 1 wave ring. */
  morph = 0;
  tight = 1;
  pop = 1;
  flash = 0;
  t = 0;
  rot = 0;
  micLvl = 0;
  micAvg = 0;
  voiceLvl = 0;
  voiceAvg = 0;
  lastOnset = -1e9;
  lastRipple = -1e9;
  onsets = 0;
  bands = new Float32Array(NB);
  micBands = new Float32Array(NB);
  tiltX = 0;
  tiltY = 0;
  tx = 0;
  ty = 0;
  dragging = false;
  /** Where the hologram is on screen (the trail is drawn relative to it). */
  pos = { x: 0, y: 0 };
  trail: TrailDot[] = [];
  ripples: Ripple[] = [];
  inward: Inward[] = [];
  /** The welcome-home celebration: seconds left, and until the next pulse burst. */
  cele = 0;
  celeBeat = 0;
  private tmp = new Float32Array(NB);
  private rising = true;

  /** Starts the boot-up again (it appeared). */
  reboot() {
    this.boot = 0;
    this.rising = true;
  }

  /** "Wake up, daddy's home": the boot-up again with bright pulse bursts for ~3 s (celebrate.ts). */
  celebrate() {
    celebrateStart(this);
    this.rising = true;
  }

  step(dt: number, now: number, i: HoloInputs) {
    this.t += dt;
    this.state = i.state;
    this.mood = i.mood;
    this.awake = i.awake;
    this.dragging = i.dragging;
    // Boot-up / sleep: the ignite pulse once fully drawn.
    if (i.awake && this.boot < 1) {
      this.boot = Math.min(1, this.boot + dt / BOOT_S);
      if (this.boot >= 1 && this.rising) {
        this.pop = 1.12;
        this.flash = 1;
        this.rising = false;
      }
    } else if (!i.awake && this.boot > 0) {
      this.boot = Math.max(0, this.boot - dt / SLEEP_S);
      this.rising = true;
    }
    const m = MOODS[i.mood];
    const speaking = i.state === "speak";
    const listening = i.state === "listen";
    this.morph = ease(this.morph, speaking ? 1 : 0, speaking ? 0.07 : 0.05, dt);
    this.tight = ease(this.tight, listening ? 0.92 : 1, 0.08, dt);
    this.pop = ease(this.pop, 1, 0.15, dt);
    this.flash *= Math.pow(0.9, dt * 60);
    const target = COLORS[i.state];
    for (let k = 0; k < 3; k++) this.col[k] = ease(this.col[k], target[k], 0.06, dt);
    this.rot += dt * m.spd * (i.state === "idle" ? 0.55 : i.state === "think" ? 0.8 : 0.18);
    // Its voice: level, bands (fast attack, slow release) and stressed syllables.
    this.voiceLvl = ease(this.voiceLvl, speaking ? clamp(i.voice) : 0, speaking ? 0.4 : 0.1, dt);
    if (speaking && i.bands && i.bands.length) {
      expandBands(i.bands, this.tmp);
      for (let k = 0; k < NB; k++) this.bands[k] = RELEASE(this.bands[k], clamp(this.tmp[k] * 1.35), dt);
    } else if (speaking) {
      pseudoBands(this.voiceLvl, this.t, this.tmp);
      for (let k = 0; k < NB; k++) this.bands[k] = RELEASE(this.bands[k], this.tmp[k], dt);
    } else for (let k = 0; k < NB; k++) this.bands[k] *= Math.pow(0.9, dt * 60);
    this.voiceAvg = ease(this.voiceAvg, this.voiceLvl, 0.04, dt);
    if (speaking && isOnset(this.voiceLvl, this.voiceAvg, now, this.lastOnset)) {
      this.flash = 1;
      this.pop = Math.max(this.pop, 1.05);
      this.lastOnset = now;
      this.onsets++;
    }
    // Your voice: the bars follow the mic, ripples flow inward on its peaks.
    this.micLvl = ease(this.micLvl, listening ? clamp(i.mic) : 0, 0.35, dt);
    this.micAvg = ease(this.micAvg, this.micLvl, 0.03, dt);
    pseudoBands(clamp(this.micLvl * 1.6), this.t, this.tmp);
    for (let k = 0; k < NB; k++) this.micBands[k] = RELEASE(this.micBands[k], this.tmp[k], dt);
    if (listening && this.micLvl > Math.max(0.06, this.micAvg * 1.25) && now - this.lastRipple > 170) {
      this.inward.push({ r: 1.02, a: 0.9 });
      this.lastRipple = now;
    }
    for (const r of this.inward) ((r.r -= dt * 0.55), (r.a -= dt * 0.9));
    this.inward = this.inward.filter((r) => r.a > 0 && r.r > 0.25);
    // Dragging: the tilt eases back, the trail fades, the drop ripple spreads.
    this.tiltX = ease(this.tiltX, i.dragging ? this.tx : 0, 0.15, dt);
    this.tiltY = ease(this.tiltY, i.dragging ? this.ty : 0, 0.15, dt);
    this.trail = this.trail.filter((p) => (p.a -= dt * 2.2) > 0);
    for (const r of this.ripples) r.k += dt * 1.6;
    this.ripples = this.ripples.filter((r) => r.k < 1);
    celebrateStep(this, dt, i.awake);
  }

  /** A music beat (Spotify, found on the PC's sound; strength 0..1): a small pop and flash on the rings, never while
   *  it speaks or listens (those looks keep their own motion). */
  beat(s: number) {
    if (this.state === "speak" || this.state === "listen" || this.boot < 1) return;
    const k = clamp(s);
    this.pop = Math.max(this.pop, 1 + 0.035 * k);
    this.flash = Math.max(this.flash, 0.45 * k);
  }

  /** The pointer moved it to (x, y) on screen at (vx, vy) px per ms: tilt toward the move, leave a trail. */
  drag(x: number, y: number, vx: number, vy: number) {
    this.ty = clamp(vx * 0.55, -0.9, 0.9);
    this.tx = clamp(vy * 0.55, -0.9, 0.9);
    if (Math.hypot(x - this.pos.x, y - this.pos.y) > 0.5) this.trail.push({ x: this.pos.x, y: this.pos.y, a: 1 });
    if (this.trail.length > 40) this.trail.shift();
    this.pos = { x, y };
  }

  /** Let go: a shockwave ripple and a small pop. */
  drop() {
    this.ripples.push({ k: 0 });
    this.pop = Math.max(this.pop, 1.06);
  }

  /** Moved by something else (a voice command's glide): no trail. */
  moveTo(x: number, y: number) {
    this.pos = { x, y };
  }

  /** Busy enough to need every frame (otherwise asleep and settled: a few frames a second). */
  lively(): boolean {
    return this.boot > 0.001 || this.cele > 0 || this.ripples.length > 0 || this.trail.length > 0 || this.dragging;
  }
}
