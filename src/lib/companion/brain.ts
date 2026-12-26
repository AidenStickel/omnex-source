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
import { tune, tuneDefault } from "./tune.ts";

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
type CooldownKey = "brain.cooldown.rareMs" | "brain.cooldown.happyMs" | "brain.cooldown.waveMs" | "brain.cooldown.walkMs";
const COOLDOWN_KEY: Partial<Record<StateId, CooldownKey>> = { rare1: "brain.cooldown.rareMs", rare2: "brain.cooldown.rareMs", rare3: "brain.cooldown.rareMs", happy: "brain.cooldown.happyMs", waving: "brain.cooldown.waveMs", moving: "brain.cooldown.walkMs" };
/** Cooldown per move after it played (ms): the defaults; the live values are the "brain.cooldown.*" tunables. */
export const COOLDOWNS: Partial<Record<StateId, number>> = Object.fromEntries(Object.entries(COOLDOWN_KEY).map(([s, k]) => [s, tuneDefault(k)]));
/** A move's cooldown now (ms). */
export const cooldownOf = (s: StateId): number => {
  const k = COOLDOWN_KEY[s];
  return k ? tune(k) : tune("brain.cooldown.otherMs");
};
/** How long a base mode is held at least (ms) before the context may change it (default; live: "brain.minHoldMs"). */
export const MIN_HOLD_MS = tuneDefault("brain.minHoldMs");
export const LIKE_MAX = tuneDefault("brain.likeMemory");
/** A chance tunable: always when 1 (and then no dice are rolled, so the rng sequence is unchanged), never at 0. */
const chance = (k: "brain.react.done" | "brain.react.fail" | "brain.react.pet" | "brain.react.stop" | "brain.react.limit", rng: () => number) => {
  const p = tune(k);
  return p >= 1 || (p > 0 && rng() < p);
};

/** Bounded weight from what the owner liked (pets) and disliked (poke spam, "stop that", hiding it). */
export function likeWeight(likes: Likes, s: StateId): number {
  const v = likes[s];
  if (!v) return 1;
  return Math.max(tune("brain.likeMin"), Math.min(tune("brain.likeMax"), 1 + tune("brain.likeStep") * (v.l - v.d)));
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
  const out: Candidate[] = [{ state: "idle", score: tune("brain.idleWeight") * calm, why: "nothing going on" }];
  const add = (state: StateId, score: number, why: string) => {
    if (score <= 0) return;
    if ((cooldownUntil[state] ?? 0) > sig.now || state === last) return;
    out.push({ state, score: score * likeWeight(likes, state), why });
  };
  const trick = tune("brain.trickWeight");
  add("rare1", m.boredom * 1.3 * trick * lively, `bored ${m.boredom.toFixed(1)}`);
  add("rare2", m.boredom * 1.2 * trick * lively, `bored ${m.boredom.toFixed(1)}`);
  add("rare3", m.boredom * 1.1 * trick * lively, `bored ${m.boredom.toFixed(1)}`);
  if (m.happiness > tune("brain.happyAt")) add("happy", (m.happiness - 0.6) * tune("brain.happyWeight") * lively, `happy ${m.happiness.toFixed(1)}`);
  if (sig.roam !== "stay" && sig.roam !== "follow") add("moving", (m.energy * tune("brain.walkEnergyWeight") + m.boredom * tune("brain.walkBoredWeight")) * lively, `energy ${m.energy.toFixed(1)}`);
  if (o.groups.time && sig.hour >= tune("brain.nightEnd") && sig.hour < tune("brain.helloEnd") && m.energy > 0.6) add("waving", tune("brain.morningWave") * lively, "morning");
  // Busy owner: quieter.
  if (o.groups.context && (sig.app === "coding" || sig.typing)) for (const c of out) if (c.state !== "idle") c.score *= tune("brain.workDamp");
  if (o.groups.context && (sig.app === "video" || sig.app === "game")) for (const c of out) if (c.state !== "idle") c.score *= tune("brain.videoDamp");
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
  moods: Moods = { energy: tune("brain.startEnergy"), boredom: tune("brain.startBoredom"), happiness: tune("brain.startHappiness") };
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
  /** Hook: every event as it happens (the mood system listens, companion/moodRt.ts). */
  onEvent: ((e: BrainEvent, now: number) => void) | null = null;
  private rng: () => number;

  constructor(opts: BrainOpts) {
    this.opts = opts;
    this.rng = opts.rng ?? Math.random;
  }

  /** Moods drift with time and what is going on. */
  drift(sig: Signals, dt: number, asleep: boolean) {
    const m = this.moods;
    const dawn = tune("brain.nightEnd");
    const night = sig.hour >= tune("brain.nightStart") || sig.hour < dawn;
    const morning = sig.hour >= dawn && sig.hour < tune("brain.morningEnd");
    const day = tune("brain.energyDay");
    const target = this.opts.groups.time ? (night ? tune("brain.energyNight") : morning ? tune("brain.energyMorning") : day) : day;
    m.energy = clamp01(m.energy + (asleep ? 0.01 * tune("brain.rechargeRate") : (target - m.energy) * 0.004 * tune("brain.energyRate")) * dt);
    const busy = sig.voice !== "off" && sig.voice !== "idle";
    m.boredom = clamp01(m.boredom + (busy ? -0.05 * tune("brain.busyUnbore") : asleep ? -0.01 * tune("brain.busyUnbore") : 0.0045 * tune("brain.boredomRate")) * dt);
    const calm = this.usage === "sweating" ? tune("brain.happySweating") : this.usage === "worried" ? tune("brain.happyWorried") : tune("brain.happyCalm");
    m.happiness = clamp01(m.happiness + (calm - m.happiness) * 0.002 * tune("brain.happyRate") * dt);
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
    if (m.energy < tune("brain.sleepEnergy")) return this.hold({ ...d, base: "sleeping", why: `energy ${m.energy.toFixed(2)} → sleep` }, sig.now, true);
    // 3. Context.
    let base: StateId = "idle";
    let why = "idle";
    if (this.opts.groups.context) {
      if (sig.app === "video") ([base, why, d.quiet] = ["watch", "video → watching", true]);
      else if (sig.typing) ([base, why] = ["watch", "typing → watches"]);
      else if (sig.app === "coding") ([base, why, d.quiet] = ["watch", "coding → quiet", true]);
      // Screen awareness (owner's answer 4): a game in front, he cheers once (aware.ts), then goes quiet.
      else if (sig.app === "game") ([base, why, d.quiet] = ["watch", "game → quiet", true]);
      if (sig.media === "playing" && sig.app !== "video" && tune("music.on")) ([d.beat, why] = [tune("music.bpm"), "music → bobbing"]);
    }
    d.base = base;
    d.why = why;
    // Morning hello once a day.
    const day = Math.floor(sig.now / 86400000);
    if (this.opts.groups.time && tune("brain.morningHello") && this.greetedDay !== day && sig.hour >= tune("brain.nightEnd") && sig.hour < tune("brain.helloEnd") && sig.idleSecs < 5) {
      this.greetedDay = day;
      d.play = "waving";
      d.why = "good morning → wave";
    }
    // 4. Idle life, every 5–14 s (sooner when lively).
    if (!d.play && sig.now >= this.nextAt) {
      const calmGap = tune("brain.idleGapCalmMs");
      const jitter = tune("brain.idleJitter");
      const gap = (calmGap - this.opts.liveliness * (calmGap - tune("brain.idleGapLivelyMs"))) * (1 - jitter + this.rng() * jitter * 2);
      this.nextAt = sig.now + gap;
      const c = pick(scoreCandidates(sig, m, this.opts, this.likes, this.cooldown, this.lastPick), this.rng, tune("brain.pickTop"));
      if (c.state !== "idle") {
        this.lastPick = c.state;
        this.cooldown[c.state] = sig.now + cooldownOf(c.state);
        if (c.state === "moving") this.moveUntil = sig.now + tune("brain.walkMinMs") + this.rng() * tune("brain.walkExtraMs");
        else d.play = c.state;
        if (c.state.startsWith("rare")) m.boredom = clamp01(m.boredom - tune("brain.trickUnbore"));
        d.why = `${c.why} → ${c.state === "moving" ? "a walk" : c.state.startsWith("rare") ? "surprise idle" : c.state}`;
      }
    }
    d.wantMove = sig.now < this.moveUntil && sig.roam !== "stay";
    return this.hold(d, sig.now, false);
  }

  /** Keeps a base at least MIN_HOLD_MS, unless `force` (voice, sleep). */
  private hold(d: Decision, now: number, force: boolean): Decision {
    if (d.base !== this.base) {
      if (!force && now - this.baseSince < tune("brain.minHoldMs") && this.base !== "sleeping" && !["listening", "thinking", "talking"].includes(this.base)) d.base = this.base;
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
    this.onEvent?.(e, now);
    const m = this.moods;
    const g = this.opts.groups;
    const on = this.opts.reactions;
    switch (e) {
      case "downloadDone":
      case "jobDone":
        m.happiness = clamp01(m.happiness + tune("brain.doneJoy"));
        m.boredom = clamp01(m.boredom - 0.2);
        return on && g.events && chance("brain.react.done", this.rng) ? this.say("happy", `${e} → cheer`) : null;
      case "downloadFailed":
      case "jobFailed":
      case "voiceError":
        m.happiness = clamp01(m.happiness - tune("brain.failSad"));
        return on && g.events && chance("brain.react.fail", this.rng) ? this.say("worried", `${e} → worried`) : null;
      case "pet":
        m.happiness = clamp01(m.happiness + tune("brain.petJoy"));
        m.boredom = clamp01(m.boredom - 0.1);
        if (now - this.shown.at < tune("brain.likeWindowMs") && this.shown.state !== "pet") this.like(this.shown.state, 1);
        return on && g.play && chance("brain.react.pet", this.rng) ? this.say("pet", "petted → hearts") : null;
      case "poke":
        m.happiness = clamp01(m.happiness - tune("brain.pokeSad"));
        m.boredom = clamp01(m.boredom - 0.05);
        return null;
      case "drag":
      case "thrown":
        m.boredom = clamp01(m.boredom - 0.2);
        m.energy = clamp01(m.energy + tune("brain.dragEnergy"));
        return null;
      case "stopThat":
        this.like(this.shown.state, -1);
        m.happiness = clamp01(m.happiness - tune("brain.stopSad"));
        return chance("brain.react.stop", this.rng) ? this.say("sorry", `"stop that" → sorry`) : null;
      case "hidden":
        if (now - this.shown.at < tune("brain.dislikeWindowMs")) this.like(this.shown.state, -1);
        return null;
      case "wakeWord":
        m.boredom = 0;
        m.energy = clamp01(m.energy + tune("brain.wakeEnergy"));
        return null;
      case "nearLimit":
        m.happiness = clamp01(m.happiness - (this.usage === "sweating" ? tune("brain.limitSweatSad") : tune("brain.limitSad")));
        return on && g.events && chance("brain.react.limit", this.rng) ? this.say("worried", `usage ${this.usage} → ${this.usage === "sweating" ? "sweating" : "worried"}`) : null;
      case "limitReset":
        this.usage = "relaxed";
        m.happiness = clamp01(m.happiness + tune("brain.resetJoy"));
        return on && g.events && chance("brain.react.limit", this.rng) ? this.say("excited", "limit reset → cheer") : null;
      default:
        return null;
    }
  }

  /** Many pokes in a row count against the last animation (the owner wanted it to stop). */
  pokeSpam(now: number) {
    if (now - this.shown.at < tune("brain.dislikeWindowMs")) this.like(this.shown.state, -1);
    this.moods.happiness = clamp01(this.moods.happiness - tune("brain.spamSad"));
  }

  private say(s: StateId, why: string): StateId {
    this.why = why;
    return s;
  }

  like(s: StateId, delta: 1 | -1) {
    if (["idle", "sleeping", "listening", "thinking", "talking", "drag", "thrown", "drop"].includes(s)) return;
    const v = this.likes[s] ?? { l: 0, d: 0 };
    const cap = tune("brain.likeMemory");
    if (delta > 0) v.l = Math.min(cap, v.l + 1);
    else v.d = Math.min(cap, v.d + 1);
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
