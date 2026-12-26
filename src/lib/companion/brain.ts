// Companion behaviour brain: picks animations by itself from what is going on. Deterministic code, no AI.
// Signals (voice, Omnex events, time of day, typing and idle time, full screen, music/video, the program in front,
// how the owner treats it) move three moods (energy, boredom, happiness) and a utility chooser scores the idle-life
// moves: weighted pick among the best few, cooldowns, never the same move twice in a row, minimum hold times.
// Priorities: voice > events > context > idle life; it never plays around while answering.
// Tests: tests/ui/companionBrain.test.mjs.
import type { AppKind } from "./appKinds.ts";
import type { Roam } from "./settings.ts";
import type { Gesture, Mood, StateId } from "./types.ts";
import type { Cue } from "../voice/v3/cues.ts";

export type VoiceMode = "off" | "idle" | "listening" | "thinking" | "talking";
export interface Signals {
  now: number;
  hour: number;
  voice: VoiceMode;
  idleSecs: number;
  typing: boolean;
  fullscreen: boolean;
  media: "playing" | "paused" | "none" | "unknown";
  app: AppKind;
  quietHours: boolean;
  roam: Roam;
  /** Minutes idle before sleeping (0 = never). */
  sleepAfter: number;
}
export interface Moods { energy: number; boredom: number; happiness: number }
export type BrainEvent = "downloadDone" | "downloadFailed" | "jobDone" | "jobFailed" | "voiceError" | "pet" | "poke" | "drag" | "thrown" | "stopThat" | "hidden" | "wakeWord" | "nearLimit" | "limitReset";
/** Part 1c: how close the AI plans are to their limits (its mood follows: relaxed, worried, sweating). */
export type UsageLevel = "relaxed" | "worried" | "sweating";
export interface Groups { events: boolean; context: boolean; time: boolean; play: boolean }
export interface BrainOpts { liveliness: number; reactions: boolean; groups: Groups; rng?: () => number }
export type Likes = Record<string, { l: number; d: number }>;

export interface Decision {
  /** The base mode to show. */
  base: StateId;
  /** A one-shot to play now (or null). */
  play: StateId | null;
  /** Why, for the "Show why" line. */
  why: string;
  /** No sounds now (video, coding focus, quiet hours). */
  quiet: boolean;
  /** Music beat to bob to (bpm, 0 = none). */
  beat: number;
  /** The roaming should take a walk now. */
  wantMove: boolean;
}

export interface Candidate { state: StateId; score: number; why: string }

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const IDLE_LIFE: StateId[] = ["rare1", "rare2", "rare3", "happy", "waving", "moving"];
/** Cooldown per move after it played (ms). */
export const COOLDOWNS: Partial<Record<StateId, number>> = { rare1: 40000, rare2: 40000, rare3: 40000, happy: 60000, waving: 90000, moving: 15000 };
/** How long a base mode is held at least (ms) before the context may change it. */
export const MIN_HOLD_MS = 3000;
export const LIKE_MAX = 20;

/** Bounded weight from what the owner liked (pets) and disliked (poke spam, "stop that", hiding it). */
export function likeWeight(likes: Likes, s: StateId): number {
  const v = likes[s];
  if (!v) return 1;
  return Math.max(0.5, Math.min(1.6, 1 + 0.12 * (v.l - v.d)));
}

export function parseLikes(raw: string): Likes {
  try {
    const v = JSON.parse(raw || "{}");
    return v && typeof v === "object" ? v : {};
  } catch {
    return {};
  }
}

/** Scores the idle-life moves (higher = more likely). */
export function scoreCandidates(sig: Signals, m: Moods, o: BrainOpts, likes: Likes, cooldownUntil: Partial<Record<StateId, number>>, last: StateId | null): Candidate[] {
  const lively = 0.5 + o.liveliness;
  const calm = 1.5 - o.liveliness;
  const out: Candidate[] = [{ state: "idle", score: 1.1 * calm, why: "nothing going on" }];
  const add = (state: StateId, score: number, why: string) => {
    if (score <= 0) return;
    if ((cooldownUntil[state] ?? 0) > sig.now || state === last) return;
    out.push({ state, score: score * likeWeight(likes, state), why });
  };
  add("rare1", m.boredom * 1.3 * lively, `bored ${m.boredom.toFixed(1)}`);
  add("rare2", m.boredom * 1.2 * lively, `bored ${m.boredom.toFixed(1)}`);
  add("rare3", m.boredom * 1.1 * lively, `bored ${m.boredom.toFixed(1)}`);
  if (m.happiness > 0.75) add("happy", (m.happiness - 0.6) * 1.5 * lively, `happy ${m.happiness.toFixed(1)}`);
  if (sig.roam !== "stay" && sig.roam !== "follow") add("moving", (m.energy * 0.7 + m.boredom * 0.5) * lively, `energy ${m.energy.toFixed(1)}`);
  if (o.groups.time && sig.hour >= 6 && sig.hour < 11 && m.energy > 0.6) add("waving", 0.15 * lively, "morning");
  // Busy owner: quieter.
  if (o.groups.context && (sig.app === "coding" || sig.typing)) for (const c of out) if (c.state !== "idle") c.score *= 0.35;
  if (o.groups.context && sig.app === "video") for (const c of out) if (c.state !== "idle") c.score *= 0.2;
  return out.sort((a, b) => b.score - a.score);
}

/** Weighted pick among the best `top`. */
export function pick(cands: Candidate[], rng: () => number, top = 3): Candidate {
  const best = cands.slice(0, top);
  const sum = best.reduce((n, c) => n + c.score, 0);
  let r = rng() * sum;
  for (const c of best) {
    r -= c.score;
    if (r <= 0) return c;
  }
  return best[best.length - 1];
}

/** Cue → what the talking companion does: a gesture and/or a face. */
export function cueAction(c: Cue): { gesture: Gesture; mood: Mood | null; oneShot: StateId } {
  switch (c) {
    case "point": return { gesture: "point", mood: null, oneShot: "pointing" };
    case "wave": return { gesture: "wave", mood: null, oneShot: "waving" };
    case "nod": return { gesture: "nod", mood: null, oneShot: "happy" };
    case "excited": return { gesture: "bounce", mood: "excited", oneShot: "excited" };
    case "happy": return { gesture: "none", mood: "happy", oneShot: "happy" };
    case "sorry": return { gesture: "none", mood: "sorry", oneShot: "sorry" };
    default: return { gesture: "none", mood: "curious", oneShot: "surprised" };
  }
}

export class Brain {
  moods: Moods = { energy: 0.75, boredom: 0.2, happiness: 0.6 };
  likes: Likes = {};
  opts: BrainOpts;
  private cooldown: Partial<Record<StateId, number>> = {};
  private lastPick: StateId | null = null;
  private nextAt = 0;
  private moveUntil = 0;
  private base: StateId = "idle";
  private baseSince = 0;
  private greetedDay = -1;
  /** The last animation shown and when (for likes and dislikes). */
  shown: { state: StateId; at: number } = { state: "idle", at: 0 };
  why = "";
  /** Part 1c: usage near a limit keeps it a little less happy until the limit resets. */
  usage: UsageLevel = "relaxed";
  private rng: () => number;

  constructor(opts: BrainOpts) {
    this.opts = opts;
    this.rng = opts.rng ?? Math.random;
  }

  /** Moods drift with time and what is going on. */
  drift(sig: Signals, dt: number, asleep: boolean) {
    const m = this.moods;
    const night = sig.hour >= 23 || sig.hour < 6;
    const morning = sig.hour >= 6 && sig.hour < 10;
    const target = this.opts.groups.time ? (night ? 0.2 : morning ? 0.9 : 0.7) : 0.7;
    m.energy = clamp01(m.energy + (asleep ? 0.01 : (target - m.energy) * 0.004) * dt);
    const busy = sig.voice !== "off" && sig.voice !== "idle";
    m.boredom = clamp01(m.boredom + (busy ? -0.05 : asleep ? -0.01 : 0.0045) * dt);
    const calm = this.usage === "sweating" ? 0.35 : this.usage === "worried" ? 0.5 : 0.6;
    m.happiness = clamp01(m.happiness + (calm - m.happiness) * 0.002 * dt);
  }

  /** The decision for this moment. `dt` in seconds since the last tick. */
  tick(sig: Signals, dt: number, asleep = false): Decision {
    this.drift(sig, dt, asleep);
    const m = this.moods;
    const d: Decision = { base: "idle", play: null, why: "", quiet: sig.quietHours, beat: 0, wantMove: false };
    // 1. Voice comes first.
    if (sig.voice === "listening" || sig.voice === "thinking" || sig.voice === "talking") {
      return this.hold({ ...d, base: sig.voice, why: `voice: ${sig.voice}` }, sig.now, true);
    }
    // 2. Sleep: quiet hours, idle long enough, or out of energy.
    if (sig.quietHours) return this.hold({ ...d, base: "sleeping", quiet: true, why: "quiet hours → sleep" }, sig.now, true);
    if (sig.sleepAfter > 0 && sig.idleSecs >= sig.sleepAfter * 60) return this.hold({ ...d, base: "sleeping", why: `idle ${Math.round(sig.idleSecs / 60)} min → sleep` }, sig.now, true);
    if (m.energy < 0.08) return this.hold({ ...d, base: "sleeping", why: `energy ${m.energy.toFixed(2)} → sleep` }, sig.now, true);
    // 3. Context.
    let base: StateId = "idle";
    let why = "idle";
    if (this.opts.groups.context) {
      if (sig.app === "video") ([base, why, d.quiet] = ["watch", "video → watching", true]);
      else if (sig.typing) ([base, why] = ["watch", "typing → watches"]);
      else if (sig.app === "coding") ([base, why, d.quiet] = ["watch", "coding → quiet", true]);
      if (sig.media === "playing" && sig.app !== "video") ([d.beat, why] = [112, "music → bobbing"]);
    }
    d.base = base;
    d.why = why;
    // Morning hello once a day.
    const day = Math.floor(sig.now / 86400000);
    if (this.opts.groups.time && this.greetedDay !== day && sig.hour >= 6 && sig.hour < 11 && sig.idleSecs < 5) {
      this.greetedDay = day;
      d.play = "waving";
      d.why = "good morning → wave";
    }
    // 4. Idle life, every 5–14 s (sooner when lively).
    if (!d.play && sig.now >= this.nextAt) {
      const gap = (14000 - this.opts.liveliness * 9000) * (0.7 + this.rng() * 0.6);
      this.nextAt = sig.now + gap;
      const c = pick(scoreCandidates(sig, m, this.opts, this.likes, this.cooldown, this.lastPick), this.rng);
      if (c.state !== "idle") {
        this.lastPick = c.state;
        this.cooldown[c.state] = sig.now + (COOLDOWNS[c.state] ?? 20000);
        if (c.state === "moving") this.moveUntil = sig.now + 4000 + this.rng() * 5000;
        else d.play = c.state;
        if (c.state.startsWith("rare")) m.boredom = clamp01(m.boredom - 0.35);
        d.why = `${c.why} → ${c.state === "moving" ? "a walk" : c.state.startsWith("rare") ? "surprise idle" : c.state}`;
      }
    }
    d.wantMove = sig.now < this.moveUntil && sig.roam !== "stay";
    return this.hold(d, sig.now, false);
  }

  /** Keeps a base at least MIN_HOLD_MS, unless `force` (voice, sleep). */
  private hold(d: Decision, now: number, force: boolean): Decision {
    if (d.base !== this.base) {
      if (!force && now - this.baseSince < MIN_HOLD_MS && this.base !== "sleeping" && !["listening", "thinking", "talking"].includes(this.base)) d.base = this.base;
      else {
        this.base = d.base;
        this.baseSince = now;
      }
    }
    this.why = d.why;
    return d;
  }

  /** Something happened: the reaction to play (or null), and the moods move. */
  event(e: BrainEvent, now: number): StateId | null {
    const m = this.moods;
    const g = this.opts.groups;
    const on = this.opts.reactions;
    switch (e) {
      case "downloadDone":
      case "jobDone":
        m.happiness = clamp01(m.happiness + 0.15);
        m.boredom = clamp01(m.boredom - 0.2);
        return on && g.events ? this.say("happy", `${e} → cheer`) : null;
      case "downloadFailed":
      case "jobFailed":
      case "voiceError":
        m.happiness = clamp01(m.happiness - 0.05);
        return on && g.events ? this.say("worried", `${e} → worried`) : null;
      case "pet":
        m.happiness = clamp01(m.happiness + 0.08);
        m.boredom = clamp01(m.boredom - 0.1);
        if (now - this.shown.at < 4000 && this.shown.state !== "pet") this.like(this.shown.state, 1);
        return on && g.play ? this.say("pet", "petted → hearts") : null;
      case "poke":
        m.happiness = clamp01(m.happiness - 0.03);
        m.boredom = clamp01(m.boredom - 0.05);
        return null;
      case "drag":
      case "thrown":
        m.boredom = clamp01(m.boredom - 0.2);
        m.energy = clamp01(m.energy + 0.05);
        return null;
      case "stopThat":
        this.like(this.shown.state, -1);
        m.happiness = clamp01(m.happiness - 0.05);
        return this.say("sorry", `"stop that" → sorry`);
      case "hidden":
        if (now - this.shown.at < 10000) this.like(this.shown.state, -1);
        return null;
      case "wakeWord":
        m.boredom = 0;
        m.energy = clamp01(m.energy + 0.2);
        return null;
      case "nearLimit":
        m.happiness = clamp01(m.happiness - (this.usage === "sweating" ? 0.15 : 0.08));
        return on && g.events ? this.say("worried", `usage ${this.usage} → ${this.usage === "sweating" ? "sweating" : "worried"}`) : null;
      case "limitReset":
        this.usage = "relaxed";
        m.happiness = clamp01(m.happiness + 0.2);
        return on && g.events ? this.say("excited", "limit reset → cheer") : null;
      default:
        return null;
    }
  }

  /** Many pokes in a row count against the last animation (the owner wanted it to stop). */
  pokeSpam(now: number) {
    if (now - this.shown.at < 10000) this.like(this.shown.state, -1);
    this.moods.happiness = clamp01(this.moods.happiness - 0.1);
  }

  private say(s: StateId, why: string): StateId {
    this.why = why;
    return s;
  }

  like(s: StateId, delta: 1 | -1) {
    if (["idle", "sleeping", "listening", "thinking", "talking", "drag", "thrown", "drop"].includes(s)) return;
    const v = this.likes[s] ?? { l: 0, d: 0 };
    if (delta > 0) v.l = Math.min(LIKE_MAX, v.l + 1);
    else v.d = Math.min(LIKE_MAX, v.d + 1);
    this.likes[s] = v;
  }

  /** Call when an animation starts showing. */
  noteShown(s: StateId, now: number) {
    if (s !== this.shown.state) this.shown = { state: s, at: now };
  }

  /** "bored 0.7 · energy 0.8 · happy 0.6 → surprise idle" */
  line(): string {
    const m = this.moods;
    return `energy ${m.energy.toFixed(2)} · bored ${m.boredom.toFixed(2)} · happy ${m.happiness.toFixed(2)} — ${this.why || "idle"}`;
  }
}

export { IDLE_LIFE };
