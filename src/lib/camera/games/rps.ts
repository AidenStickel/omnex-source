// Camera game: rock paper scissors with your hand. His brain is a setting (owner): fair (random), smart (learns your
// patterns) or cheeky (sometimes "peeks" at your hand and admits it). With two people in view he referees.
// Pure: tests/ui/cameraGames.test.mjs.
import type { Rps } from "../signs.ts";
import type { RpsBrain } from "../plus.ts";
import { tune, tuneDefault } from "../../companion/tune.ts";
import { nth } from "./lines.ts";

export const MOVES: Rps[] = ["rock", "paper", "scissors"];
const BEATS: Record<Rps, Rps> = { rock: "scissors", paper: "rock", scissors: "paper" };
/** The move that beats `m`. */
export const counter = (m: Rps): Rps => (MOVES.find((x) => BEATS[x] === m) as Rps);

/** "win" when `a` beats `b`. */
export function judge(a: Rps, b: Rps): "win" | "lose" | "tie" {
  if (a === b) return "tie";
  return BEATS[a] === b ? "win" : "lose";
}

/** Two players: 1 or 2 wins, 0 is a tie. */
export const referee = (p1: Rps, p2: Rps): 0 | 1 | 2 => (judge(p1, p2) === "win" ? 1 : judge(p1, p2) === "lose" ? 2 : 0);

/** What you will probably throw next, from what usually followed your last throw (and your favorite overall). */
export function predict(history: Rps[]): Rps | null {
  if (history.length < 3) return null;
  const last = history[history.length - 1];
  const after = new Map<Rps, number>();
  const all = new Map<Rps, number>();
  for (let i = 0; i < history.length; i++) {
    all.set(history[i], (all.get(history[i]) ?? 0) + 1);
    if (i > 0 && history[i - 1] === last) after.set(history[i], (after.get(history[i]) ?? 0) + 1);
  }
  const top = (m: Map<Rps, number>) => [...m.entries()].sort((a, b) => b[1] - a[1])[0];
  const a = top(after);
  if (a && a[1] >= 2) return a[0];
  const b = top(all);
  return b && b[1] / history.length > 0.4 ? b[0] : null;
}

/** His throw. `yours` is your throw, known only to the cheeky brain when it peeks. */
export function pickMove(brain: RpsBrain, history: Rps[], rnd: () => number, yours?: Rps): { move: Rps; peeked: boolean } {
  const random = MOVES[Math.floor(rnd() * 3) % 3];
  if (brain === "cheeky" && yours && rnd() < tune("game.rps.peekOdds")) return { move: counter(yours), peeked: true };
  if (brain === "smart") {
    const p = predict(history);
    // A little randomness so he stays beatable.
    if (p && rnd() < tune("game.rps.smartOdds")) return { move: counter(p), peeked: false };
  }
  return { move: random, peeked: false };
}

/** The countdown words and when each one shows (ms from the start); "shoot" is when your hand counts. Live from the
 *  tunables (game.rps.countWords, game.rps.beatMs). */
export const countdown = (): { word: string; at: number }[] => [0, 1, 2, 3].map((i) => ({ word: nth("game.rps.countWords", i), at: i * tune("game.rps.beatMs") }));
export const shootAt = () => 3 * tune("game.rps.beatMs");
/** After "shoot" your hand has this long to show a throw. */
export const readMs = () => tune("game.rps.readMs");
/** The built-in countdown (kept for older readers; the game uses countdown()). */
export const COUNTDOWN: { word: string; at: number }[] = [0, 1, 2, 3].map((i) => ({ word: tuneDefault("game.rps.countWords")[i], at: i * tuneDefault("game.rps.beatMs") }));
export const SHOOT_AT = 3 * tuneDefault("game.rps.beatMs");
export const READ_MS = tuneDefault("game.rps.readMs");

/** First to `to` wins the match (best of five by default; the owner tunes game.rps.winTo). */
export function matchOver(me: number, him: number, to = tune("game.rps.winTo")): "me" | "him" | null {
  return me >= to ? "me" : him >= to ? "him" : null;
}
