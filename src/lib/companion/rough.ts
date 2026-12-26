// Companion Part 1d: rough-handling reactions (spec docs/superpowers/specs/2026-12-26-companion-voice-commands.md,
// "Rough-handling reactions", owner's 10 answers). Pure: the 5-stage patience meter, the 15 s cool-down, the three
// fed-up modes, making up, the light memory ("You've thrown me 12 times today!") and the toss game. The window
// (src/companion/play.ts) plays the lines, animations, sounds and pixel effects. Tests: tests/ui/companionPlay.test.mjs.
import type { StateId } from "./types.ts";
import { tune, tuneDefault, tuneLine, type TuneKey } from "./tune.ts";

/** What happened: a throw, a landing, being dragged (and dragged a long time), bouncing off an edge, poke spam. */
export type RoughKind = "throw" | "land" | "drag" | "dragLong" | "edge" | "poke";
/** How it reacts: a short spoken line and the bubble (instant cached voice), the bubble only, or a sound only. */
export type ReactStyle = "voice" | "bubble" | "sound";
/** Fully fed up: sulks then forgives (~30 s), storms off and hides (~1 min), or throws a pixel back at the cursor. */
export type FedUpPick = "sulk" | "storm" | "pixel";
export type MakeUp = "pet" | "sorry" | "treat" | "wait";
export type RoughFx = "stars" | "bandage" | "steam";

// Every number and line below is a Tune everything tunable (tune/talk.ts, keys "rough.*"), read when it is used so
// a change applies at once. The exported constants are the built-in defaults (the tests pin them).
const STAGE_KEYS = ["rough.line.stage1", "rough.line.stage2", "rough.line.stage3", "rough.line.stage4", "rough.line.stage5"] as const;
const KIND_KEYS = { land: "rough.line.land", drag: "rough.line.drag", dragLong: "rough.line.dragLong", edge: "rough.line.edge", poke: "rough.line.poke" } as const;
const FED_KEYS = { sulk: "rough.line.sulk", storm: "rough.line.storm", pixel: "rough.line.pixel" } as const;
const MAKEUP_KEYS = { pet: "rough.line.makeUpPet", sorry: "rough.line.makeUpSorry", treat: "rough.line.makeUpTreat", wait: "rough.line.makeUpWait" } as const;
const FED_SECS = { sulk: "rough.sulkSecs", storm: "rough.stormSecs", pixel: "rough.pixelSecs" } as const;
const first = (k: TuneKey) => (tuneDefault(k) as readonly string[])[0];
const pick = <T extends string>(keys: Record<T, TuneKey>) => Object.fromEntries(Object.entries(keys).map(([k, v]) => [k, first(v as TuneKey)])) as Record<T, string>;
/** A line with {n} filled in. */
const fill = (line: string, n: string) => line.replace(/\{n\}/g, n);

export const STAGE_LINES: readonly string[] = STAGE_KEYS.map(first);
/** CRT Bot's own animations for each stage (surprised, worried, facepalm, dizzy, glitch). */
export const STAGE_ANIMS: StateId[] = ["surprised", "worried", "facepalm", "dizzy", "glitch"];
/** "Where are we going?" at most this often. */
export const DRAG_LINE_MS = tuneDefault("rough.dragLineMs");
export const KIND_LINES: Record<Exclude<RoughKind, "throw">, string> = pick(KIND_KEYS);
export const FED_LINES: Record<FedUpPick, string> = pick(FED_KEYS);
/** What it does while fed up. */
export const FED_ANIMS: Record<FedUpPick, StateId> = { sulk: "raincloud", storm: "annoyed", pixel: "laser" };
export const MAKEUP_LINES: Record<MakeUp, string> = pick(MAKEUP_KEYS);
/** The line he says when he gets fed up this way (the owner's, else the built-in one). */
export const fedLine = (mode: FedUpPick) => tuneLine(FED_KEYS[mode]);

/** Patience refills this long after the last rough handling. */
export const CALM_MS = tuneDefault("rough.calmMs");
/** How long each fed-up mode lasts unless you make up. */
export const FED_MS: Record<FedUpPick, number> = { sulk: tuneDefault("rough.sulkSecs") * 1000, storm: tuneDefault("rough.stormSecs") * 1000, pixel: tuneDefault("rough.pixelSecs") * 1000 };
export const STARS_MS = tuneDefault("rough.starsMs");
/** The tiny bandage stays this long (it heals; making up doesn't take it off). */
export const BANDAGE_MS = tuneDefault("rough.bandageSecs") * 1000;
/** A landing or bounce this soon after a throw belongs to that throw (no second strike). */
export const THROW_GROUP_MS = tuneDefault("rough.throwGroupMs");
/** "5, 12, 20" → [5, 12, 20] (whole counts above 0); null when nothing reads. */
const parseCounts = (raw: string) => {
  const v = raw.split(/[,;\s]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  return v.length ? v : null;
};
/** Light memory: it jokes when today's throws reach one of these. */
export const JOKE_AT = parseCounts(tuneDefault("rough.jokeAt")) ?? [];
const jokeAt = () => parseCounts(tune("rough.jokeAt")) ?? JOKE_AT;
/** A landing this hard (px/s into the floor) shows dizzy stars even at the first stage. */
export const HARD_HIT = tuneDefault("rough.hardHit");
/** A drop (not thrown) this hard counts as a hard landing ("Oof!"): about a 280 px fall. */
export const DROP_HIT = tuneDefault("rough.dropHit");
/** How many strikes make him fed up (1–5). */
const fedAt = () => Math.max(1, Math.min(5, Math.round(tune("rough.fedUpAt"))));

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
  if (d > best && d >= tune("rough.toss.recordMin")) return { line: fill(tuneLine("rough.line.tossRecord"), d.toLocaleString("en-US")), anim: "victory", record: true };
  if (d >= tune("rough.toss.bigPx")) return { line: tuneLine("rough.line.tossBig"), anim: "excited", record: false };
  if (d >= tune("rough.toss.goodPx")) return { line: tuneLine("rough.line.tossGood"), anim: "happy", record: false };
  return { line: tuneLine("rough.line.tossSmall"), anim: "jump", record: false };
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
    if (!this.fed && now - this.last > tune("rough.calmMs")) this.strikes = 0;
    return Math.min(fedAt(), this.strikes);
  }

  /**
   * Rough handling happened. `power` is how hard (a landing's speed into the floor; in the toss game the throw's
   * distance in px); `fedUp` the setting. Returns what to say and play, or null for nothing (fed up already, or too soon after the last line).
   */
  hit(kind: RoughKind, now: number, fedUp: FedUpPick, power = 0, date = new Date()): Reaction | null {
    const stage = this.stage(now);
    if (this.toss.on) return this.tossHit(kind, now, power);
    if (this.fed) return null;
    const inThrow = now - this.lastThrow < tune("rough.throwGroupMs");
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
          if (power >= tune("rough.hardHit") || stage >= tune("rough.starsAt")) this.starsUntil = now + tune("rough.starsMs");
          return this.react(now, stage, fedUp);
        }
        // A drop from high up (not thrown): "Oof!", and it counts.
        if (power < tune("rough.dropHit")) return null;
        this.starsUntil = power >= tune("rough.hardHit") ? now + tune("rough.starsMs") : this.starsUntil;
        return this.strike(now, stage, fedUp, true, "", tuneLine(KIND_KEYS.land));
      case "edge":
        if (now - this.edgeSaid < tune("rough.edgeGapMs")) return null;
        this.edgeSaid = now;
        return { line: tuneLine(KIND_KEYS.edge), anim: null, stage, fedUp: null, joke: "" };
      case "drag":
        // Once every 3 minutes at most (was 20 s; owner: it "constantly pops up").
        if (now - this.lastDragLine < tune("rough.dragLineMs")) return null;
        this.lastDragLine = now;
        return { line: tuneLine(KIND_KEYS.drag), anim: "surprised", stage, fedUp: null, joke: "" };
      case "dragLong":
        return this.strike(now, stage, fedUp, true, "", stage < tune("rough.ownLineBelow") ? tuneLine(KIND_KEYS.dragLong) : undefined);
      case "poke":
        if (now - this.lastPokeLine < tune("rough.pokeGapMs")) return null;
        this.lastPokeLine = now;
        return this.strike(now, stage, fedUp, true, "", stage < tune("rough.ownLineBelow") ? tuneLine(KIND_KEYS.poke) : undefined);
    }
  }

  /** A strike: one stage more. `speak` = say the line now (else the landing says it). */
  private strike(now: number, stage: number, fedUp: FedUpPick, speak: boolean, joke: string, line?: string): Reaction | null {
    this.strikes = Math.min(fedAt(), stage + 1);
    this.last = now;
    if (this.strikes >= tune("rough.bandageAt")) this.bandageUntil = now + tune("rough.bandageSecs") * 1000;
    if (!speak) return { line: "", anim: null, stage: this.strikes, fedUp: null, joke };
    const r = this.react(now, this.strikes - 1, fedUp);
    if (line && r && !r.fedUp) r.line = line;
    if (r) r.joke = joke;
    return r;
  }

  /** The stage's line and animation (fed up at stage 5). `before` = the stage before this hit's strike. */
  private react(now: number, before: number, fedUp: FedUpPick): Reaction {
    const top = fedAt();
    const s = Math.max(1, Math.min(top, this.strikes || before + 1));
    if (s >= top) {
      this.fed = { mode: fedUp, until: now + tune(FED_SECS[fedUp]) * 1000 };
      return { line: tuneLine(STAGE_KEYS[4]), anim: STAGE_ANIMS[4], stage: 5, fedUp, joke: "" };
    }
    return { line: tuneLine(STAGE_KEYS[s - 1]), anim: STAGE_ANIMS[s - 1], stage: s, fedUp: null, joke: "" };
  }

  private tossHit(kind: RoughKind, now: number, power: number): Reaction | null {
    switch (kind) {
      case "throw":
        this.lastThrow = now;
        return null;
      case "land": {
        if (now - this.lastThrow > tune("rough.throwGroupMs")) return null;
        this.lastThrow = -Infinity;
        this.toss.throws++;
        const t = tossLine(power, this.toss.best);
        if (t.record) this.toss.best = Math.round(power);
        return { line: t.line, anim: t.anim, stage: 0, fedUp: null, joke: "", record: t.record };
      }
      case "edge":
        if (now - this.edgeSaid < tune("rough.edgeGapMs")) return null;
        this.edgeSaid = now;
        return { line: tuneLine(KIND_KEYS.edge), anim: null, stage: 0, fedUp: null, joke: "" };
      default:
        return null;
    }
  }

  private countThrow(date: Date): string {
    const today = dayKey(date);
    if (this.day.d !== today) this.day = { d: today, thrown: 0 };
    this.day.thrown++;
    return jokeAt().includes(this.day.thrown) ? fill(tuneLine("rough.line.joke"), String(this.day.thrown)) : "";
  }

  /** Every so often: a fed-up mode that ran out forgives by itself ("just wait"). Returns the line, or "". */
  tick(now: number): string {
    if (this.fed && now >= this.fed.until) {
      this.fed = null;
      this.strikes = 0;
      return tuneLine(MAKEUP_KEYS.wait);
    }
    this.stage(now);
    return "";
  }

  /** Making up: pet, "sorry", a treat. Returns its line, or "" when there was nothing to forgive (a pet stays a pet). */
  makeUp(how: MakeUp, now: number): string {
    const upset = !!this.fed || this.stage(now) > 0;
    this.fed = null;
    this.strikes = 0;
    if (upset) return tuneLine(MAKEUP_KEYS[how]);
    if (how === "sorry") return tuneLine("rough.line.sorryFine");
    if (how === "treat") return tuneLine("rough.line.treatFine");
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
