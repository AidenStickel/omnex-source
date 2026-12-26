// Companion sprite engine: the state machine. Base modes run until something changes them (idle, listening,
// thinking, talking, sleeping, moving, watch); one-shots play once and return to the base (reactions, wave,
// point, poke, pet, surprise idles, yawn, wake); physical states (drag, thrown) last until released or landed.
// A higher priority interrupts a lower one. Sleep goes yawn → sleeping → wake stretch.
import type { AnimId, StateId } from "./types.ts";
import { EMO_FALLBACK, EMO_REACT_MS, EMO_REACTS, EMOTIONS, emoReact } from "./emotions.ts";
import { GEN_ANIMS, GEN_INFO } from "./moreAnims.ts";
import { tune, tuneDef, tuneDefault } from "./tune.ts";
import type { AnimMsKey } from "./tune/motion2.ts";

export type Kind = "base" | "oneshot" | "physical";
export interface StateSpec { kind: Kind; prio: number; dur?: number }

export const SPECS: Record<StateId, StateSpec> = {
  idle: { kind: "base", prio: 0 },
  watch: { kind: "base", prio: 0 },
  moving: { kind: "base", prio: 0 },
  sleeping: { kind: "base", prio: 0 },
  listening: { kind: "base", prio: 0 },
  thinking: { kind: "base", prio: 0 },
  talking: { kind: "base", prio: 0 },
  rare1: { kind: "oneshot", prio: 10, dur: 2800 },
  rare2: { kind: "oneshot", prio: 10, dur: 2800 },
  rare3: { kind: "oneshot", prio: 10, dur: 2800 },
  yawn: { kind: "oneshot", prio: 30, dur: 1700 },
  wake: { kind: "oneshot", prio: 30, dur: 1400 },
  waving: { kind: "oneshot", prio: 40, dur: 1900 },
  pointing: { kind: "oneshot", prio: 40, dur: 2600 },
  happy: { kind: "oneshot", prio: 50, dur: 1700 },
  worried: { kind: "oneshot", prio: 50, dur: 2100 },
  surprised: { kind: "oneshot", prio: 50, dur: 1200 },
  sorry: { kind: "oneshot", prio: 50, dur: 2100 },
  excited: { kind: "oneshot", prio: 50, dur: 1900 },
  pet: { kind: "oneshot", prio: 55, dur: 1500 },
  poke: { kind: "oneshot", prio: 60, dur: 700 },
  dizzy: { kind: "oneshot", prio: 65, dur: 2600 },
  annoyed: { kind: "oneshot", prio: 66, dur: 1900 },
  drop: { kind: "oneshot", prio: 80, dur: 750 },
  thrown: { kind: "physical", prio: 90 },
  drag: { kind: "physical", prio: 100 },
  // Extra animations. "typing" is a base mode (it loops while a job runs); the rest are one-shots: idle-ish
  // ones at the surprise-idle priority (never cut into anything), reactions at the reaction priority.
  typing: { kind: "base", prio: 0 },
  reading: { kind: "oneshot", prio: 10, dur: 3600 },
  coffee: { kind: "oneshot", prio: 10, dur: 3600 },
  glitch: { kind: "oneshot", prio: 50, dur: 3000 },
  boot: { kind: "oneshot", prio: 30, dur: 3600 },
  shutdown: { kind: "oneshot", prio: 30, dur: 3000 },
  loadbar: { kind: "oneshot", prio: 10, dur: 3200 },
  radar: { kind: "oneshot", prio: 10, dur: 3000 },
  robodance: { kind: "oneshot", prio: 10, dur: 3200 },
  jump: { kind: "oneshot", prio: 50, dur: 1700 },
  juggle: { kind: "oneshot", prio: 10, dur: 3600 },
  sneeze: { kind: "oneshot", prio: 10, dur: 2600 },
  rocket: { kind: "oneshot", prio: 10, dur: 3400 },
  laser: { kind: "oneshot", prio: 10, dur: 3000 },
  thumbsup: { kind: "oneshot", prio: 50, dur: 1700 },
  facepalm: { kind: "oneshot", prio: 50, dur: 2400 },
  shrug: { kind: "oneshot", prio: 50, dur: 1700 },
  salute: { kind: "oneshot", prio: 50, dur: 1900 },
  clap: { kind: "oneshot", prio: 50, dur: 2000 },
  sit: { kind: "oneshot", prio: 10, dur: 4000 },
  tinker: { kind: "oneshot", prio: 10, dur: 3600 },
  charging: { kind: "oneshot", prio: 10, dur: 3600 },
  headphones: { kind: "oneshot", prio: 10, dur: 4000 },
  binoculars: { kind: "oneshot", prio: 10, dur: 3400 },
  hearteyes: { kind: "oneshot", prio: 55, dur: 2600 },
  pong: { kind: "oneshot", prio: 10, dur: 3600 },
  weather: { kind: "oneshot", prio: 10, dur: 3800 },
  clockface: { kind: "oneshot", prio: 10, dur: 3200 },
  victory: { kind: "oneshot", prio: 50, dur: 2800 },
  raincloud: { kind: "oneshot", prio: 50, dur: 3800 },
  // Camera animations (CRT Bot answers your face, and plays camera games). Reactions at the reaction priority;
  // game poses that must hold for a round (staredown) run longer.
  smileback: { kind: "oneshot", prio: 50, dur: 1800 },
  laughback: { kind: "oneshot", prio: 50, dur: 2200 },
  gasp: { kind: "oneshot", prio: 50, dur: 1500 },
  comfort: { kind: "oneshot", prio: 50, dur: 3200 },
  calmdown: { kind: "oneshot", prio: 50, dur: 3200 },
  yawnback: { kind: "oneshot", prio: 50, dur: 2400 },
  peekaround: { kind: "oneshot", prio: 50, dur: 2600 },
  winkback: { kind: "oneshot", prio: 50, dur: 1600 },
  kissback: { kind: "oneshot", prio: 50, dur: 2000 },
  tongueback: { kind: "oneshot", prio: 50, dur: 1800 },
  nodyes: { kind: "oneshot", prio: 50, dur: 1600 },
  shakeno: { kind: "oneshot", prio: 50, dur: 1600 },
  browraise: { kind: "oneshot", prio: 50, dur: 1800 },
  countdown: { kind: "oneshot", prio: 50, dur: 3200 },
  rps_rock: { kind: "oneshot", prio: 50, dur: 2400 },
  rps_paper: { kind: "oneshot", prio: 50, dur: 2400 },
  rps_scissors: { kind: "oneshot", prio: 50, dur: 2400 },
  windance: { kind: "oneshot", prio: 50, dur: 2800 },
  soreloser: { kind: "oneshot", prio: 50, dur: 2600 },
  tiegame: { kind: "oneshot", prio: 50, dur: 2000 },
  simonpoint: { kind: "oneshot", prio: 50, dur: 2400 },
  staredown: { kind: "oneshot", prio: 50, dur: 6000 },
  wateryeyes: { kind: "oneshot", prio: 50, dur: 2600 },
  peeksearch: { kind: "oneshot", prio: 50, dur: 3200 },
  peekfound: { kind: "oneshot", prio: 50, dur: 1800 },
  trophy: { kind: "oneshot", prio: 50, dur: 3200 },
  copyme: { kind: "oneshot", prio: 50, dur: 3000 },
  flashready: { kind: "oneshot", prio: 50, dur: 3600 },
  guessing: { kind: "oneshot", prio: 50, dur: 3000 },
  drawguess: { kind: "oneshot", prio: 50, dur: 3600 },
  stretchlead: { kind: "oneshot", prio: 50, dur: 4000 },
  posturetip: { kind: "oneshot", prio: 50, dur: 2600 },
  dancealong: { kind: "oneshot", prio: 50, dur: 4000 },
  // Emotion reactions (emotions.ts) at the reaction priority; the 20 more everyday ones at the surprise-idle one.
  ...(Object.fromEntries(EMOTIONS.map((e) => [emoReact(e), { kind: "oneshot", prio: 50, dur: EMO_REACT_MS[e] }])) as Record<`emo_${string}`, StateSpec>),
  ...(Object.fromEntries(GEN_ANIMS.map((g) => [g, { kind: "oneshot", prio: 10, dur: GEN_INFO[g].ms }])) as Record<string, StateSpec>),
  // Desk life: climbing a window (a loop the window code replays while he climbs; above idle tricks).
  climb: { kind: "oneshot", prio: 45, dur: 1600 },
} as Record<StateId, StateSpec>;

/** The 33 camera animations: expression reactions (13), then camera games and body-tracking helpers (20). */
export const CAM_ANIMS: AnimId[] = [
  "smileback", "laughback", "gasp", "comfort", "calmdown", "yawnback", "peekaround", "winkback", "kissback",
  "tongueback", "nodyes", "shakeno", "browraise", "countdown", "rps_rock", "rps_paper", "rps_scissors", "windance",
  "soreloser", "tiegame", "simonpoint", "staredown", "wateryeyes", "peeksearch", "peekfound", "trophy", "copyme",
  "flashready", "guessing", "drawguess", "stretchlead", "posturetip", "dancealong",
];

/** The 29 emotion reactions ("emo_sad"…, emotions.ts) and the 20 more everyday animations (moreAnims.ts). */
export const EMO_ANIMS: AnimId[] = [...EMO_REACTS];
export const GEN_ANIM_STATES: AnimId[] = [...GEN_ANIMS];
/** Desk life: climbing a window's side. */
export const DESK_ANIMS: AnimId[] = ["climb"];

/** The extra animations (CRT Bot draws them all; see types.ts AnimId): 30 everyday ones, the 33 camera ones, the 29
 *  emotion reactions, then 20 more everyday ones. */
export const ANIM_STATES: AnimId[] = [
  "typing", "reading", "coffee", "glitch", "boot", "shutdown", "loadbar", "radar", "robodance", "jump",
  "juggle", "sneeze", "rocket", "laser", "thumbsup", "facepalm", "shrug", "salute", "clap", "sit",
  "tinker", "charging", "headphones", "binoculars", "hearteyes", "pong", "weather", "clockface", "victory", "raincloud",
  ...CAM_ANIMS, ...EMO_ANIMS, ...GEN_ANIM_STATES, ...DESK_ANIMS,
];

/** What a character that doesn't draw an extra animation shows instead (an existing state every character has). */
export const ANIM_FALLBACK: Record<AnimId, StateId> = {
  typing: "thinking", reading: "watch", coffee: "rare1", glitch: "dizzy", boot: "wake", shutdown: "yawn", loadbar: "thinking",
  radar: "listening", robodance: "rare2", jump: "happy", juggle: "rare2", sneeze: "surprised", rocket: "excited", laser: "pointing",
  thumbsup: "happy", facepalm: "sorry", shrug: "sorry", salute: "waving", clap: "excited", sit: "watch", tinker: "rare3",
  charging: "thinking", headphones: "rare2", binoculars: "pointing", hearteyes: "pet", pong: "watch", weather: "rare1",
  clockface: "thinking", victory: "excited", raincloud: "sorry",
  smileback: "happy", laughback: "excited", gasp: "surprised", comfort: "pet", calmdown: "sorry", yawnback: "yawn",
  peekaround: "pointing", winkback: "happy", kissback: "pet", tongueback: "excited", nodyes: "happy",
  shakeno: "sorry", browraise: "surprised",
  countdown: "thinking", rps_rock: "happy", rps_paper: "happy", rps_scissors: "happy", windance: "excited",
  soreloser: "sorry", tiegame: "surprised", simonpoint: "pointing", staredown: "watch", wateryeyes: "dizzy",
  peeksearch: "pointing",
  peekfound: "surprised", trophy: "excited", copyme: "waving", flashready: "listening", guessing: "thinking",
  drawguess: "thinking", stretchlead: "waving", posturetip: "pointing", dancealong: "excited",
  ...(Object.fromEntries(EMOTIONS.map((e) => [emoReact(e), EMO_FALLBACK[e]])) as Record<`emo_${string}`, StateId>),
  ...(Object.fromEntries(GEN_ANIMS.map((g) => [g, GEN_INFO[g].fallback])) as Record<string, StateId>),
  climb: "moving",
} as Record<AnimId, StateId>;

export const isAnim = (s: string): s is AnimId => s in ANIM_FALLBACK;

/** Every state a character must draw (the extra animations are optional: they fall back). */
export const ALL_STATES = (Object.keys(SPECS) as StateId[]).filter((s) => !isAnim(s));
/** The reactions (owner's list). */
export const REACTIONS: StateId[] = ["happy", "worried", "surprised", "sorry", "excited", "dizzy"];
/** Base modes the voice drives. */
export const VOICE_MODES: StateId[] = ["listening", "thinking", "talking"];

/** Pokes within this window count together (the default; live: "anim.pokeWindowMs"). */
export const POKE_WINDOW_MS = tuneDefault("anim.pokeWindowMs");
/** This many pokes in the window → dizzy (the default; live: "anim.pokesDizzy"). */
export const POKES_DIZZY = tuneDefault("anim.pokesDizzy");
/** And this many → annoyed (the default; live: "anim.pokesAnnoyed"). */
export const POKES_ANNOYED = tuneDefault("anim.pokesAnnoyed");

/** Tune everything: how much a state's time is stretched (above 1) or squeezed, from the owner's length for that
 *  one-shot ("anim.ms.<id>", relative to its SPECS length) and the overall "anim.speed". Exactly 1 at the defaults. */
export function durScale(s: StateId): number {
  const speed = tune("anim.speed") || 1;
  const base = SPECS[s]?.dur;
  if (!base) return 1 / speed;
  const k = `anim.ms.${s}` as AnimMsKey;
  return (tuneDef(k) ? tune(k) / base : 1) / speed;
}

/** A state's length as it plays now: the character's own length (else SPECS) times durScale. Read every length here. */
export const durOf = (s: StateId, durations: Partial<Record<StateId, number>> = {}): number => (durations[s] ?? SPECS[s].dur ?? 0) * durScale(s);

export class StateMachine {
  base: StateId = "idle";
  cur: StateId = "idle";
  since = 0;
  private durations: Partial<Record<StateId, number>>;
  private pokes: number[] = [];
  /** Called when the state changes (sounds, bubble). */
  onChange: ((s: StateId, prev: StateId) => void) | null = null;
  constructor(durations: Partial<Record<StateId, number>> = {}) {
    this.durations = durations;
  }

  setDurations(d: Partial<Record<StateId, number>>) {
    this.durations = d;
  }

  dur(s: StateId): number {
    return durOf(s, this.durations);
  }

  get asleep(): boolean {
    return this.base === "sleeping";
  }

  private go(s: StateId, now: number) {
    const prev = this.cur;
    this.cur = s;
    this.since = now;
    if (prev !== s) this.onChange?.(s, prev);
  }

  /** Changes the base mode. Waking from sleep plays the stretch first. */
  setBase(b: StateId, now: number) {
    if (SPECS[b].kind !== "base" || b === this.base) return;
    const wasAsleep = this.base === "sleeping";
    this.base = b;
    if (wasAsleep && b !== "sleeping" && this.cur !== "drag" && this.cur !== "thrown") return void this.go("wake", now);
    if (SPECS[this.cur].kind === "base") this.go(b, now);
  }

  /** Plays a one-shot or starts a physical state. False when something more important is playing. */
  play(s: StateId, now: number): boolean {
    const spec = SPECS[s];
    if (spec.kind === "base") {
      this.setBase(s, now);
      return true;
    }
    const cur = SPECS[this.cur];
    if (cur.kind !== "base" && spec.prio < cur.prio) return false;
    if (this.asleep && spec.kind === "oneshot" && spec.prio < 50 && s !== "wake" && s !== "yawn") return false;
    this.go(s, now);
    return true;
  }

  /** Falls asleep: a yawn, then sleeping. */
  sleep(now: number) {
    if (this.asleep) return;
    this.base = "sleeping";
    if (SPECS[this.cur].kind === "physical") return;
    this.go("yawn", now);
  }

  /** Wakes up with a stretch. */
  wake(now: number) {
    if (!this.asleep) return;
    this.base = "idle";
    if (SPECS[this.cur].kind !== "physical") this.go("wake", now);
  }

  /** Ends a physical state (drag let go, thrown landed): `next` or back to the base. */
  release(now: number, next?: StateId) {
    if (SPECS[this.cur].kind !== "physical") return;
    if (next) this.go(next, now);
    else this.go(this.base, now);
  }

  /** A poke: giggle; many in a row → dizzy, then annoyed. Returns what it played. */
  poke(now: number): StateId {
    const win = tune("anim.pokeWindowMs");
    this.pokes = this.pokes.filter((t) => now - t < win);
    this.pokes.push(now);
    const n = this.pokes.length;
    const s: StateId = n >= tune("anim.pokesAnnoyed") ? "annoyed" : n >= tune("anim.pokesDizzy") ? "dizzy" : "poke";
    if (this.asleep) {
      this.wake(now);
      return "wake";
    }
    // Dizzy keeps going while it is poked more (until annoyed).
    if (s === "dizzy" && this.cur === "dizzy") return "dizzy";
    this.play(s, now);
    return s;
  }

  get pokeCount(): number {
    return this.pokes.length;
  }

  /** Ends finished one-shots. Call every frame. */
  update(now: number) {
    const spec = SPECS[this.cur];
    if (spec.kind !== "oneshot") return;
    if (now - this.since >= this.dur(this.cur)) this.go(this.base, now);
  }
}
