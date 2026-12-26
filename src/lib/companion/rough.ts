// Companion Part 1d: rough-handling reactions (spec docs/superpowers/specs/2026-12-26-companion-voice-commands.md,
// "Rough-handling reactions", owner's 10 answers). Pure: the 5-stage patience meter, the 15 s cool-down, the three
// fed-up modes, making up, the light memory ("You've thrown me 12 times today!") and the toss game. The window
// (src/companion/play.ts) plays the lines, animations, sounds and pixel effects. Tests: tests/ui/companionPlay.test.mjs.
import type { StateId } from "./types.ts";
import { tune, tuneDefault } from "./tune.ts";

/** What happened: a throw, a landing, being dragged (and dragged a long time), bouncing off an edge, poke spam. */
export type RoughKind = "throw" | "land" | "drag" | "dragLong" | "edge" | "poke";
/** How it reacts: a short spoken line and the bubble (instant cached voice), the bubble only, or a sound only. */
export type ReactStyle = "voice" | "bubble" | "sound";
/** Fully fed up: sulks then forgives (~30 s), storms off and hides (~1 min), or throws a pixel back at the cursor. */
export type FedUpPick = "sulk" | "storm" | "pixel";
export type MakeUp = "pet" | "sorry" | "treat" | "wait";
export type RoughFx = "stars" | "bandage" | "steam";

export const STAGE_LINES = ["Ouch!", "Hey, careful!", "Seriously?!", "I'm getting dizzy…", "That's it, I'm out!"] as const;
/** CRT Bot's own animations for each stage (surprised, worried, facepalm, dizzy, glitch). */
export const STAGE_ANIMS: StateId[] = ["surprised", "worried", "facepalm", "dizzy", "glitch"];
/** "Where are we going?" at most this often. */
export const DRAG_LINE_MS = tuneDefault("rough.dragLineMs");
export const KIND_LINES: Record<Exclude<RoughKind, "throw">, string> = { land: "Oof!", drag: "Where are we going?", dragLong: "Put me down!", edge: "Boing!", poke: "Stop poking me!" };
export const FED_LINES: Record<FedUpPick, string> = { sulk: "Hmph. I'm not talking to you.", storm: "I'm out of here!", pixel: "Take that!" };
/** What it does while fed up. */
export const FED_ANIMS: Record<FedUpPick, StateId> = { sulk: "raincloud", storm: "annoyed", pixel: "laser" };
export const MAKEUP_LINES: Record<MakeUp, string> = { pet: "Aww… okay. Friends again.", sorry: "Apology accepted!", treat: "Ooh, a treat! All is forgiven.", wait: "Okay… I'm over it." };

/** Patience refills this long after the last rough handling. */
export const CALM_MS = 15000;
/** How long each fed-up mode lasts unless you make up. */
export const FED_MS: Record<FedUpPick, number> = { sulk: 30000, storm: 60000, pixel: 10000 };
export const STARS_MS = 2600;
/** The tiny bandage stays this long (it heals; making up doesn't take it off). */
export const BANDAGE_MS = 90000;
/** A landing or bounce this soon after a throw belongs to that throw (no second strike). */
export const THROW_GROUP_MS = 6000;
/** Light memory: it jokes when today's throws reach one of these. */
export const JOKE_AT = [5, 12, 20, 30, 50, 100];
/** A landing this hard (px/s into the floor) shows dizzy stars even at the first stage. */
export const HARD_HIT = 1800;
/** A drop (not thrown) this hard counts as a hard landing ("Oof!"): about a 280 px fall. */
export const DROP_HIT = 1200;

export interface Reaction {
  line: string;
  anim: StateId | null;
  /** 1–5 (0 = not a rough reaction, e.g. a toss cheer). */
  stage: number;
  /** Just got fed up (and how). */
  fedUp: FedUpPick | null;
  /** A memory joke to say after the line ("" = none). */
  joke: string;
  /** Toss game: this landing set a new best distance. */
  record?: boolean;
}

export interface Day { d: string; thrown: number }

/** Today as YYYY-MM-DD (local time). */
export const dayKey = (now: Date) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;

/** The saved day count ("2026-12-26|12"); another day starts at 0 (no lasting grudge). */
export function decodeDay(raw: string, today: string): Day {
  const [d, n] = raw.split("|");
  const thrown = Number(n);
  return d === today && Number.isFinite(thrown) && thrown >= 0 ? { d, thrown: Math.floor(thrown) } : { d: today, thrown: 0 };
}
export const encodeDay = (d: Day) => `${d.d}|${d.thrown}`;

/** The toss game's line for a throw's distance (px), and whether it beat the best. */
export function tossLine(dist: number, best: number): { line: string; anim: StateId; record: boolean } {
  const d = Math.round(dist);
  if (d > best && d >= 150) return { line: `New record! ${d.toLocaleString("en-US")} px!`, anim: "victory", record: true };
  if (d >= 900) return { line: "Wheee! What a throw!", anim: "excited", record: false };
  if (d >= 400) return { line: "Nice one! Again!", anim: "happy", record: false };
  return { line: "Throw me farther!", anim: "jump", record: false };
}

export class Patience {
  strikes = 0;
  last = -Infinity;
  fed: { mode: FedUpPick; until: number } | null = null;
  toss = { on: false, best: 0, throws: 0 };
  day: Day = { d: "", thrown: 0 };
  private lastThrow = -Infinity;
  private edgeSaid = -Infinity;
  private lastDragLine = -Infinity;
  private lastPokeLine = -Infinity;
  private starsUntil = 0;
  private bandageUntil = 0;

  /** The stage now (strikes after the cool-down), 0–5. */
  stage(now: number): number {
    if (!this.fed && now - this.last > CALM_MS) this.strikes = 0;
    return Math.min(5, this.strikes);
  }

  /**
   * Rough handling happened. `power` is how hard (a landing's speed into the floor; in the toss game the throw's
   * distance in px); `fedUp` the setting. Returns what to say and play, or null for nothing (fed up already, or too soon after the last line).
   */
  hit(kind: RoughKind, now: number, fedUp: FedUpPick, power = 0, date = new Date()): Reaction | null {
    const stage = this.stage(now);
    if (this.toss.on) return this.tossHit(kind, now, power);
    if (this.fed) return null;
    const inThrow = now - this.lastThrow < THROW_GROUP_MS;
    switch (kind) {
      case "throw": {
        this.lastThrow = now;
        const joke = this.countThrow(date);
        // The line comes when it lands; a throw only counts.
        return this.strike(now, stage, fedUp, false, joke);
      }
      case "land":
        if (inThrow) {
          this.lastThrow = -Infinity;
          if (power >= HARD_HIT || stage >= 2) this.starsUntil = now + STARS_MS;
          return this.react(now, stage, fedUp);
        }
        // A drop from high up (not thrown): "Oof!", and it counts.
        if (power < DROP_HIT) return null;
        this.starsUntil = power >= HARD_HIT ? now + STARS_MS : this.starsUntil;
        return this.strike(now, stage, fedUp, true, "", KIND_LINES.land);
      case "edge":
        if (now - this.edgeSaid < 1500) return null;
        this.edgeSaid = now;
        return { line: KIND_LINES.edge, anim: null, stage, fedUp: null, joke: "" };
      case "drag":
        // Once every 3 minutes at most (was 20 s; owner: it "constantly pops up").
        if (now - this.lastDragLine < tune("rough.dragLineMs")) return null;
        this.lastDragLine = now;
        return { line: KIND_LINES.drag, anim: "surprised", stage, fedUp: null, joke: "" };
      case "dragLong":
        return this.strike(now, stage, fedUp, true, "", stage < 2 ? KIND_LINES.dragLong : undefined);
      case "poke":
        if (now - this.lastPokeLine < 3000) return null;
        this.lastPokeLine = now;
        return this.strike(now, stage, fedUp, true, "", stage < 2 ? KIND_LINES.poke : undefined);
    }
  }

  /** A strike: one stage more. `speak` = say the line now (else the landing says it). */
  private strike(now: number, stage: number, fedUp: FedUpPick, speak: boolean, joke: string, line?: string): Reaction | null {
    this.strikes = Math.min(5, stage + 1);
    this.last = now;
    if (this.strikes >= 3) this.bandageUntil = now + BANDAGE_MS;
    if (!speak) return { line: "", anim: null, stage: this.strikes, fedUp: null, joke };
    const r = this.react(now, this.strikes - 1, fedUp);
    if (line && r && !r.fedUp) r.line = line;
    if (r) r.joke = joke;
    return r;
  }

  /** The stage's line and animation (fed up at stage 5). `before` = the stage before this hit's strike. */
  private react(now: number, before: number, fedUp: FedUpPick): Reaction {
    const s = Math.max(1, Math.min(5, this.strikes || before + 1));
    if (s >= 5) {
      this.fed = { mode: fedUp, until: now + FED_MS[fedUp] };
      return { line: STAGE_LINES[4], anim: STAGE_ANIMS[4], stage: 5, fedUp, joke: "" };
    }
    return { line: STAGE_LINES[s - 1], anim: STAGE_ANIMS[s - 1], stage: s, fedUp: null, joke: "" };
  }

  private tossHit(kind: RoughKind, now: number, power: number): Reaction | null {
    switch (kind) {
      case "throw":
        this.lastThrow = now;
        return null;
      case "land": {
        if (now - this.lastThrow > THROW_GROUP_MS) return null;
        this.lastThrow = -Infinity;
        this.toss.throws++;
        const t = tossLine(power, this.toss.best);
        if (t.record) this.toss.best = Math.round(power);
        return { line: t.line, anim: t.anim, stage: 0, fedUp: null, joke: "", record: t.record };
      }
      case "edge":
        if (now - this.edgeSaid < 1500) return null;
        this.edgeSaid = now;
        return { line: KIND_LINES.edge, anim: null, stage: 0, fedUp: null, joke: "" };
      default:
        return null;
    }
  }

  private countThrow(date: Date): string {
    const today = dayKey(date);
    if (this.day.d !== today) this.day = { d: today, thrown: 0 };
    this.day.thrown++;
    return JOKE_AT.includes(this.day.thrown) ? `You've thrown me ${this.day.thrown} times today!` : "";
  }

  /** Every so often: a fed-up mode that ran out forgives by itself ("just wait"). Returns the line, or "". */
  tick(now: number): string {
    if (this.fed && now >= this.fed.until) {
      this.fed = null;
      this.strikes = 0;
      return MAKEUP_LINES.wait;
    }
    this.stage(now);
    return "";
  }

  /** Making up: pet, "sorry", a treat. Returns its line, or "" when there was nothing to forgive (a pet stays a pet). */
  makeUp(how: MakeUp, now: number): string {
    const upset = !!this.fed || this.stage(now) > 0;
    this.fed = null;
    this.strikes = 0;
    if (upset) return MAKEUP_LINES[how];
    if (how === "sorry") return "No worries, I'm fine!";
    if (how === "treat") return "Yum! Thank you!";
    return "";
  }

  /** The pixel effects showing now. */
  fx(now: number): RoughFx[] {
    const out: RoughFx[] = [];
    if (now < this.starsUntil) out.push("stars");
    if (now < this.bandageUntil) out.push("bandage");
    if (this.fed) out.push("steam");
    return out;
  }

  /** Toss game on or off ("let's play toss"). */
  setToss(on: boolean) {
    this.toss.on = on;
    if (on) {
      this.fed = null;
      this.strikes = 0;
      this.toss.throws = 0;
    }
  }
}
