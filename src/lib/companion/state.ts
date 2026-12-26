// Companion sprite engine: the state machine. Base modes run until something changes them (idle, listening,
// thinking, talking, sleeping, moving, watch); one-shots play once and return to the base (reactions, wave,
// point, poke, pet, surprise idles, yawn, wake); physical states (drag, thrown) last until released or landed.
// A higher priority interrupts a lower one. Sleep goes yawn → sleeping → wake stretch.
import type { StateId } from "./types.ts";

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
};

/** Every state a character must draw. */
export const ALL_STATES = Object.keys(SPECS) as StateId[];
/** The reactions (owner's list). */
export const REACTIONS: StateId[] = ["happy", "worried", "surprised", "sorry", "excited", "dizzy"];
/** Base modes the voice drives. */
export const VOICE_MODES: StateId[] = ["listening", "thinking", "talking"];

/** Pokes within this window count together. */
export const POKE_WINDOW_MS = 3000;
/** This many pokes in the window → dizzy. */
export const POKES_DIZZY = 4;
/** And this many → annoyed. */
export const POKES_ANNOYED = 7;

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
    return this.durations[s] ?? SPECS[s].dur ?? 0;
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
    this.pokes = this.pokes.filter((t) => now - t < POKE_WINDOW_MS);
    this.pokes.push(now);
    const n = this.pokes.length;
    const s: StateId = n >= POKES_ANNOYED ? "annoyed" : n >= POKES_DIZZY ? "dizzy" : "poke";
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
