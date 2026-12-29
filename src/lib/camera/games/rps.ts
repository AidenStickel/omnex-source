// Camera game: rock paper scissors with your hand. His brain is a setting (owner): fair (random), smart (learns your
// patterns) or cheeky (sometimes "peeks" at your hand and admits it). With two people in view he referees.
// Pure: tests/ui/cameraGames.test.mjs.
import type { Rps } from "../signs.ts";
import type { RpsBrain } from "../plus.ts";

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
  if (brain === "cheeky" && yours && rnd() < 0.25) return { move: counter(yours), peeked: true };
  if (brain === "smart") {
    const p = predict(history);
    // A little randomness so he stays beatable.
    if (p && rnd() < 0.75) return { move: counter(p), peeked: false };
  }
  return { move: random, peeked: false };
}

/** The countdown words and when each one shows (ms from the start); "shoot" is when your hand counts. */
export const COUNTDOWN: { word: string; at: number }[] = [
  { word: "Rock…", at: 0 },
  { word: "Paper…", at: 700 },
  { word: "Scissors…", at: 1400 },
  { word: "Shoot!", at: 2100 },
];
export const SHOOT_AT = 2100;
/** After "shoot" your hand has this long to show a throw. */
export const READ_MS = 1200;

/** First to `to` wins the match (best of five by default). */
export function matchOver(me: number, him: number, to = 3): "me" | "him" | null {
  return me >= to ? "me" : him >= to ? "him" : null;
}

/** Part 4: reads your throw right after "shoot". People pump a fist on "rock, paper, scissors", so the first fist
 *  isn't the throw: the throw is what the hand settles on. A throw counts early once the hand has been still for
 *  `stillMs` and most of those still pictures agree (`need`); otherwise, at the end of the window, the vote favors
 *  later and stiller pictures. */
export class ThrowReader {
  p: { stillMs: number; need: number };
  private f: { t: number; r: Rps | null; w: number; still: boolean }[] = [];
  constructor(p = { stillMs: 150, need: 0.7 }) {
    this.p = p;
  }
  reset() {
    this.f = [];
  }
  /** One picture: the throw it shows (null = none), how sure, and how fast the hand moves (palm sizes / s). */
  push(t: number, r: Rps | null, conf: number, speed: number) {
    this.f.push({ t, r, w: 0.3 + conf, still: speed < 2.5 });
  }
  early(now: number): Rps | null {
    const recent = this.f.filter((x) => now - x.t <= this.p.stillMs);
    if (recent.length < 3 || !recent.every((x) => x.still) || now - (this.f[0]?.t ?? now) < this.p.stillMs) return null;
    return this.vote(recent, this.p.need);
  }
  final(): Rps | null {
    if (!this.f.length) return null;
    const t0 = this.f[0].t;
    const span = Math.max(1, this.f[this.f.length - 1].t - t0);
    return this.vote(this.f.map((x) => ({ ...x, w: x.w * (0.4 + (x.t - t0) / span) * (x.still ? 1.5 : 0.6) })), 0.45);
  }
  private vote(list: { r: Rps | null; w: number }[], need: number): Rps | null {
    const m = new Map<Rps | null, number>();
    let total = 0;
    for (const x of list) {
      m.set(x.r, (m.get(x.r) ?? 0) + x.w);
      total += x.w;
    }
    let best: Rps | null = null;
    let bw = 0;
    for (const [k, v] of m) if (k && v > bw) [best, bw] = [k, v];
    return best && bw / total >= need ? best : null;
  }
}
