// Camera Part 2: what CRT Bot does with your face. He copies light expressions (mirror), answers stronger ones
// like a friend, and changes how he behaves when a mood lasts (calmer, quieter, suggests things). Every choice the
// owner made a setting is read here: speaking, how often, long moods, the mood log, face shortcuts and what a
// thumbs up rates. Pure: tests/ui/cameraReact.test.mjs.
import type { Expr } from "./face.ts";
import type { CameraPlus, LongMood, Often, Speak, Thumbs } from "./plus.ts";
import { tune, tuneLine, type TuneKey } from "../companion/tune.ts";

export interface Reaction {
  /** The new CRT Bot animation (drawn by the animation builder) and what plays until it exists. */
  anim: string;
  fallback: string;
  /** "mirror" copies you; "friend" answers you. */
  kind: "mirror" | "friend";
  /** The lines he picks from (live from Tune everything, "cam.say.<expression>"). */
  readonly lines: readonly string[];
}

/** A reaction whose lines are read live from Tune everything. */
const said = (anim: string, fallback: string, kind: Reaction["kind"], key: TuneKey): Reaction => ({
  anim,
  fallback,
  kind,
  get lines() {
    return tune(key) as unknown as readonly string[];
  },
});

/** Every expression's reaction (names and fallbacks from the build brief; lines in tune/camera.ts). */
export const REACTIONS: Partial<Record<Expr, Reaction>> = {
  smile: said("smileback", "happy", "mirror", "cam.say.smile"),
  laugh: said("laughback", "excited", "friend", "cam.say.laugh"),
  surprise: said("gasp", "surprised", "friend", "cam.say.surprise"),
  sad: said("comfort", "pet", "friend", "cam.say.sad"),
  angry: said("calmdown", "sorry", "friend", "cam.say.angry"),
  tired: said("yawnback", "yawn", "mirror", "cam.say.tired"),
  yawn: said("yawnback", "yawn", "mirror", "cam.say.yawn"),
  lookAway: said("peekaround", "pointing", "friend", "cam.say.lookAway"),
  wink: said("winkback", "happy", "mirror", "cam.say.wink"),
  kiss: said("kissback", "pet", "mirror", "cam.say.kiss"),
  tongue: said("tongueback", "excited", "mirror", "cam.say.tongue"),
  nod: said("nodyes", "happy", "mirror", "cam.say.nod"),
  shake: said("shakeno", "sorry", "mirror", "cam.say.shake"),
  browRaise: said("browraise", "surprised", "mirror", "cam.say.browRaise"),
  mouthOpen: said("gasp", "surprised", "mirror", "cam.say.mouthOpen"),
  // While you talk he nods along quietly (no line: he never talks over you).
  talking: { anim: "nodyes", fallback: "happy", kind: "friend", lines: [] },
  cover: said("peeksearch", "pointing", "friend", "cam.say.cover"),
  eyesClosed: said("yawnback", "yawn", "friend", "cam.say.eyesClosed"),
};

/** Cooldowns for "how often" (ms): per expression, between any two reactions, and the cap for repeats (live from
 *  Tune everything; defaults 20 s / 6 s / 2 min smart, 1.5 s every time, 5 min / 1 min rarely). */
function oftenMs(o: Often): { each: number; any: number; max: number } {
  if (o === "every") {
    const v = tune("cam.often.everyMs");
    return { each: v, any: v, max: v };
  }
  if (o === "rarely") return { each: tune("cam.often.rarelyEachMs"), any: tune("cam.often.rarelyAnyMs"), max: tune("cam.often.rarelyEachMs") };
  return { each: tune("cam.often.smartEachMs"), any: tune("cam.often.smartAnyMs"), max: tune("cam.often.smartMaxMs") };
}

/** Decides whether to react to an expression now. Smart cooldown: each expression waits 20 s, any two reactions are
 *  6 s apart, and the same expression over and over waits twice as long each time (up to 2 minutes). */
export class Cooldown {
  private last = new Map<string, number>();
  private wait = new Map<string, number>();
  private lastAny = -Infinity;
  often: Often;
  constructor(often: Often = "smart") {
    this.often = often;
  }
  ok(e: string, now: number): boolean {
    const o = oftenMs(this.often);
    const w = this.wait.get(e) ?? o.each;
    const prev = this.last.get(e) ?? -Infinity;
    if (now - this.lastAny < o.any || now - prev < w) return false;
    // A repeat soon after the cooldown ends doubles the next wait; a long gap resets it.
    this.wait.set(e, this.often === "smart" && now - prev < w * 2 ? Math.min(o.max, w * 2) : o.each);
    this.last.set(e, now);
    this.lastAny = now;
    return true;
  }
}

/** How a reaction's line comes out: spoken + bubble, bubble only, or nothing. "Sometimes" speaks about one reaction
 *  in three and never twice within 30 s. */
export function lineMode(speak: Speak, rnd: number, sinceSpoke: number): "voice" | "bubble" | "none" {
  if (speak === "never") return "none";
  if (speak === "bubble") return "bubble";
  if (speak === "always") return "voice";
  return rnd < tune("cam.sometimesOdds") && sinceSpoke >= tune("cam.sometimesGapMs") ? "voice" : "none";
}

/** A line that isn't the same as last time. */
export function pickLine(lines: readonly string[], last: string, rnd: number): string {
  const pool = lines.length > 1 ? lines.filter((l) => l !== last) : lines;
  return pool[Math.floor(rnd * pool.length) % pool.length] ?? "";
}

// ---------- long moods ----------

export type MoodKind = "sad" | "tired" | "annoyed";
const MOOD_OF: Partial<Record<Expr, MoodKind>> = { sad: "sad", tired: "tired", yawn: "tired", eyesClosed: "tired", angry: "annoyed" };

/** Sad, tired or annoyed for minutes (not just a moment): five readings of the same mood within 4 minutes, the
 *  first and last at least 2 minutes apart. After an answer it waits 20 minutes. */
export class LongMoodTracker {
  private seen: { t: number; m: MoodKind }[] = [];
  private quietUntil = -Infinity;
  update(e: Expr, now: number): MoodKind | null {
    const m = MOOD_OF[e];
    if (!m) return null;
    this.seen.push({ t: now, m });
    this.seen = this.seen.filter((x) => now - x.t <= tune("cam.mood.windowMs"));
    if (now < this.quietUntil) return null;
    const same = this.seen.filter((x) => x.m === m);
    if (same.length >= tune("cam.mood.readings") && now - same[0].t >= tune("cam.mood.spanMs")) {
      this.quietUntil = now + tune("cam.mood.quietMs");
      this.seen = [];
      return m;
    }
    return null;
  }
}

/** What he does about a long mood (a line, and for "adapt" a calmer, quieter companion). */
export function longMoodPlan(choice: LongMood, m: MoodKind, rnd: () => number = Math.random): { line: string; calm: boolean } | null {
  if (choice === "off") return null;
  // The lines live in Tune everything (tune/camera.ts).
  const CHECK: Record<MoodKind, TuneKey> = { sad: "cam.mood.checkSad", tired: "cam.mood.checkTired", annoyed: "cam.mood.checkAnnoyed" };
  const SUGGEST: Record<MoodKind, TuneKey> = { sad: "cam.mood.suggestSad", tired: "cam.mood.suggestTired", annoyed: "cam.mood.suggestAnnoyed" };
  if (choice === "checkin") return { line: tuneLine(CHECK[m], rnd), calm: false };
  if (choice === "suggest") return { line: tuneLine(SUGGEST[m], rnd), calm: false };
  return { line: "", calm: true };
}

// ---------- mood log (daily counts only) ----------

export type MoodLog = Record<string, Partial<Record<Expr, number>>>;

/** Adds one expression to today's counts; keeps 90 days (tunable). Never pictures, only numbers. */
export function logMood(log: MoodLog, day: string, e: Expr): MoodLog {
  const out: MoodLog = { ...log, [day]: { ...(log[day] ?? {}), [e]: ((log[day] ?? {})[e] ?? 0) + 1 } };
  const days = Object.keys(out).sort();
  for (const d of days.slice(0, Math.max(0, days.length - tune("cam.moodLogDays")))) delete out[d];
  return out;
}

export const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// ---------- face shortcuts ----------

/** Face shortcuts: with "a few", nod or smile = yes, shake or frown = no, raised eyebrows = tell me more, only while a
 *  question waits. With "many", any expression can run any command (custom map) at any time. */
export function faceShortcut(p: Pick<CameraPlus, "faceShortcuts">, custom: Record<string, string>, e: Expr, ctx: { asking: boolean; details: boolean }): string | null {
  if (p.faceShortcuts === "off") return null;
  if (ctx.asking) {
    if (e === "nod" || e === "smile") return "yes";
    if (e === "shake" || e === "sad") return "no";
  }
  if (e === "browRaise" && ctx.details) return "tell me more";
  if (p.faceShortcuts === "many" && custom[e]) return custom[e];
  return null;
}

// ---------- thumbs up / down ----------

export type ThumbTarget = "question" | "answer" | "song" | "move" | "details";

/** What a thumbs up / down rates (owner: a setting). A waiting yes / no question always comes first. */
export function thumbTarget(t: Thumbs, ctx: { asking: boolean; details: boolean; music: boolean; answerAgoMs: number }): ThumbTarget {
  if (ctx.asking) return "question";
  if (t === "answer") return "answer";
  if (t === "song") return "song";
  if (t === "move") return ctx.details ? "details" : "move";
  if (ctx.details) return "details";
  if (ctx.music) return "song";
  if (ctx.answerAgoMs < tune("cam.thumbAnswerMs")) return "answer";
  return "move";
}
