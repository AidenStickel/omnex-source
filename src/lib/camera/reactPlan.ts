// Camera Part 2: what CRT Bot does with your face. He copies light expressions (mirror), answers stronger ones
// like a friend, and changes how he behaves when a mood lasts (calmer, quieter, suggests things). Every choice the
// owner made a setting is read here: speaking, how often, long moods, the mood log, face shortcuts and what a
// thumbs up rates. Pure: tests/ui/cameraReact.test.mjs.
import type { Expr } from "./face.ts";
import type { CameraPlus, LongMood, Often, Speak, Thumbs } from "./plus.ts";

export interface Reaction {
  /** The new CRT Bot animation (drawn by the animation builder) and what plays until it exists. */
  anim: string;
  fallback: string;
  /** "mirror" copies you; "friend" answers you. */
  kind: "mirror" | "friend";
  lines: string[];
}

/** Every expression's reaction (names and fallbacks from the build brief). */
export const REACTIONS: Partial<Record<Expr, Reaction>> = {
  smile: { anim: "smileback", fallback: "happy", kind: "mirror", lines: ["Nice smile!", "That smile is contagious.", "You look happy!"] },
  laugh: { anim: "laughback", fallback: "excited", kind: "friend", lines: ["Ha! What's so funny?", "Your laugh made my screen flicker!", "Haha, I love that."] },
  surprise: { anim: "gasp", fallback: "surprised", kind: "friend", lines: ["Whoa! What happened?", "Oh! Surprised?", "Did something just pop up?"] },
  sad: { anim: "comfort", fallback: "pet", kind: "friend", lines: ["Hey, I'm here for you.", "Rough moment? I'm right here.", "Want to talk about it?"] },
  angry: { anim: "calmdown", fallback: "sorry", kind: "friend", lines: ["Deep breath. You've got this.", "Something bugging you? Let's slow down.", "Easy there. Want a quick break?"] },
  tired: { anim: "yawnback", fallback: "yawn", kind: "mirror", lines: ["You look sleepy.", "Running low on battery?", "Maybe a little break?"] },
  yawn: { anim: "yawnback", fallback: "yawn", kind: "mirror", lines: ["*yawn* Now you've got me doing it.", "Sleepy? Me too.", "That was a big yawn!"] },
  lookAway: { anim: "peekaround", fallback: "pointing", kind: "friend", lines: ["Whatcha looking at?", "Over there? What's up?", "I'll wait right here."] },
  wink: { anim: "winkback", fallback: "happy", kind: "mirror", lines: ["*wink*", "Winking right back!", "Our secret."] },
  kiss: { anim: "kissback", fallback: "pet", kind: "mirror", lines: ["Aww, mwah!", "Right back at you!", "You're sweet."] },
  tongue: { anim: "tongueback", fallback: "excited", kind: "mirror", lines: ["Bleh! Two can play that game.", "Hey! Bleeeh!", "Ha, cheeky!"] },
  nod: { anim: "nodyes", fallback: "happy", kind: "mirror", lines: ["Yes!", "Agreed.", "Mm-hm."] },
  shake: { anim: "shakeno", fallback: "sorry", kind: "mirror", lines: ["Nope?", "Okay, not that.", "Got it, no."] },
  browRaise: { anim: "browraise", fallback: "surprised", kind: "mirror", lines: ["Hmm?", "Curious?", "Oh really?"] },
  mouthOpen: { anim: "gasp", fallback: "surprised", kind: "mirror", lines: ["Ooh!", "Whoa.", "Oh!"] },
  // While you talk he nods along quietly (no line: he never talks over you).
  talking: { anim: "nodyes", fallback: "happy", kind: "friend", lines: [] },
  cover: { anim: "peeksearch", fallback: "pointing", kind: "friend", lines: ["Hey, where did you go?", "I can't see you!", "Peekaboo?"] },
  eyesClosed: { anim: "yawnback", fallback: "yawn", kind: "friend", lines: ["Resting your eyes?", "Little break?", "I'll be quiet for a bit."] },
};

/** Cooldowns for "how often" (ms): per expression, between any two reactions, and the cap for repeats. */
const OFTEN: Record<Often, { each: number; any: number; max: number }> = {
  smart: { each: 20000, any: 6000, max: 120000 },
  every: { each: 1500, any: 1500, max: 1500 },
  rarely: { each: 300000, any: 60000, max: 300000 },
};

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
    const o = OFTEN[this.often];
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
  return rnd < 0.34 && sinceSpoke >= 30000 ? "voice" : "none";
}

/** A line that isn't the same as last time. */
export function pickLine(lines: string[], last: string, rnd: number): string {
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
    this.seen = this.seen.filter((x) => now - x.t <= 240000);
    if (now < this.quietUntil) return null;
    const same = this.seen.filter((x) => x.m === m);
    if (same.length >= 5 && now - same[0].t >= 120000) {
      this.quietUntil = now + 20 * 60000;
      this.seen = [];
      return m;
    }
    return null;
  }
}

/** What he does about a long mood (a line, and for "adapt" a calmer, quieter companion). */
export function longMoodPlan(choice: LongMood, m: MoodKind): { line: string; calm: boolean } | null {
  if (choice === "off") return null;
  const CHECK: Record<MoodKind, string> = { sad: "You've seemed a bit down for a while. Want to talk, or should I just keep you company?", tired: "You look pretty tired. How are you doing?", annoyed: "Something's been bugging you for a while. Anything I can help with?" };
  const SUGGEST: Record<MoodKind, string> = { sad: "How about a favorite song, or a short walk? I can put on music if you like.", tired: "Maybe a 5-minute break, some water, or a quick stretch? Say “stretch break” and I'll lead it.", annoyed: "Want to take a breather? I can set a 5-minute timer and keep quiet." };
  if (choice === "checkin") return { line: CHECK[m], calm: false };
  if (choice === "suggest") return { line: SUGGEST[m], calm: false };
  return { line: "", calm: true };
}

// ---------- mood log (daily counts only) ----------

export type MoodLog = Record<string, Partial<Record<Expr, number>>>;

/** Adds one expression to today's counts; keeps 90 days. Never pictures, only numbers. */
export function logMood(log: MoodLog, day: string, e: Expr): MoodLog {
  const out: MoodLog = { ...log, [day]: { ...(log[day] ?? {}), [e]: ((log[day] ?? {})[e] ?? 0) + 1 } };
  const days = Object.keys(out).sort();
  for (const d of days.slice(0, Math.max(0, days.length - 90))) delete out[d];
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
  if (ctx.answerAgoMs < 120000) return "answer";
  return "move";
}
