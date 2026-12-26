// Companion fun (Part 1b), the pure part: a built-in list of clean jokes and fun facts (works offline; the home
// AI may add new ones when it runs), "how are you feeling?" from the brain's real moods and why, and the mini
// games' rules (rock-paper-scissors, guess the number, catch). Tests: tests/ui/companionFun.test.mjs.
import type { Moods } from "./brain.ts";
import { onTune, tune, tuneDefault, tuneLine, type TuneKey } from "./tune.ts";

/** A spoken line from a "lines" tunable with its {placeholders} filled in. */
const line = (k: TuneKey, vars: Record<string, string> = {}) => tuneLine(k).replace(/\{(\w+)\}/g, (m, v: string) => vars[v] ?? m);

/** The built-in jokes and facts. The owner's lists ("fun.jokes", "fun.facts") replace them live: these arrays are
 *  kept in step with the tunables (onTune below), so everything that reads them sees his lines. */
export const JOKES: string[] = [...tuneDefault("fun.jokes")];

export const FACTS: string[] = [...tuneDefault("fun.facts")];
const syncLists = () => {
  JOKES.splice(0, JOKES.length, ...tune("fun.jokes"));
  FACTS.splice(0, FACTS.length, ...tune("fun.facts"));
};
onTune(syncLists);

/** A line nobody heard in a while: skips the ones in `seen` until the list runs out, then starts over. */
export function pickFresh(list: string[], seen: Set<string>, rng: () => number = Math.random): string {
  let left = list.filter((t) => !seen.has(t));
  if (!left.length) {
    for (const t of list) seen.delete(t);
    left = list;
  }
  const t = left[Math.floor(rng() * left.length) % left.length];
  seen.add(t);
  return t;
}

/** "How are you feeling?" answered from the real moods and the brain's last reason. */
export function feelingLine(m: Moods, why: string, asleep = false): { say: string; mood: "happy" | "sorry" | "curious" | "excited" | "neutral" } {
  if (asleep) return { say: line("fun.feel.asleep"), mood: "neutral" };
  const reason = { reason: whyText(why) };
  if (m.energy < tune("fun.feelTiredBelow")) return { say: line("fun.feel.tired", reason), mood: "sorry" };
  if (m.boredom > tune("fun.feelBoredAbove")) return { say: line("fun.feel.bored", reason), mood: "curious" };
  if (m.happiness > tune("fun.feelGreatAbove") && m.energy > 0.6) return { say: line("fun.feel.great", reason), mood: "excited" };
  if (m.happiness > tune("fun.feelGoodAbove")) return { say: line("fun.feel.good", reason), mood: "happy" };
  if (m.happiness < tune("fun.feelDownBelow")) return { say: line("fun.feel.down", reason), mood: "sorry" };
  return { say: line("fun.feel.okay", reason), mood: "neutral" };
}

/** The brain's "why" ("music → bobbing", "petted → hearts") as words after "because". */
export function whyText(why: string): string {
  const w = why.split("→")[0].trim().toLowerCase();
  const map: [RegExp, TuneKey][] = [
    [/music/, "fun.why.music"], [/pet/, "fun.why.pet"], [/typing|coding/, "fun.why.work"], [/video/, "fun.why.video"],
    [/download.*done|jobdone|cheer/, "fun.why.done"], [/fail|error|worried/, "fun.why.fail"], [/quiet hours/, "fun.why.quiet"],
    [/morning/, "fun.why.morning"], [/idle|bored/, "fun.why.idle"], [/stop that/, "fun.why.stop"],
  ];
  for (const [re, k] of map) if (re.test(w)) return `, ${tuneLine(k)}`;
  return "";
}

// ---------- mini games ----------

export type Rps = "rock" | "paper" | "scissors";
const BEATS: Record<Rps, Rps> = { rock: "scissors", paper: "rock", scissors: "paper" };

export function rpsRound(you: Rps, rng: () => number = Math.random): { me: Rps; result: "win" | "lose" | "tie"; say: string } {
  const me = (["rock", "paper", "scissors"] as Rps[])[Math.floor(rng() * 3) % 3];
  const result = you === me ? "tie" : BEATS[you] === me ? "win" : "lose";
  const say = line(result === "tie" ? "fun.rps.tie" : result === "win" ? "fun.rps.win" : "fun.rps.lose", { me: cap(me) });
  return { me, result, say };
}

/** Guess the number: higher, lower, or got it (with the number of tries). */
export function guessStep(secret: number, guess: number, tries: number): { done: boolean; say: string; tries: number } {
  const n = tries + 1;
  if (!Number.isFinite(guess) || guess < 1 || guess > 100) return { done: false, say: line("fun.guess.range"), tries };
  if (guess === secret) return { done: true, say: line("fun.guess.won", { guess: String(guess), tries: `${n} ${n === 1 ? "try" : "tries"}` }), tries: n };
  return { done: false, say: line(guess < secret ? "fun.guess.higher" : "fun.guess.lower"), tries: n };
}

/** Catch: a ball thrown up from the companion's hand, falling with gravity, bouncing off the window sides. */
export interface Ball { x: number; y: number; vx: number; vy: number }
/** The default; the live value is "fun.ballGravity". */
export const BALL_GRAVITY = tuneDefault("fun.ballGravity");

export function throwBall(w: number, h: number, rng: () => number = Math.random): Ball {
  return { x: w / 2, y: h * 0.62, vx: (rng() - 0.5) * tune("fun.ballSpread"), vy: -tune("fun.ballUp") - rng() * tune("fun.ballUpExtra") };
}

/** One step; `missed` when it reaches the floor. */
export function ballStep(b: Ball, dt: number, w: number, floor: number, r = 8): { ball: Ball; missed: boolean } {
  let { x, y, vx, vy } = b;
  vy += tune("fun.ballGravity") * dt;
  x += vx * dt;
  y += vy * dt;
  if (x < r) (x = r), (vx = Math.abs(vx));
  if (x > w - r) (x = w - r), (vx = -Math.abs(vx));
  return { ball: { x, y, vx, vy }, missed: y >= floor - r };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
