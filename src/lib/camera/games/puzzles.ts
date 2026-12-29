// Companion games Part 5: the memory sequence (repeat his growing color, sound or sign sequence; it speeds up), the
// math sprint (sums by level; with fingers every answer is 0–10) and the sliding puzzle (shuffled by legal moves
// from solved, so it can always be solved). Pure: tests/ui/games2Boards.test.mjs.

export class MemorySeq {
  seq: number[] = [];
  pos = 0;
  readonly kinds: number;
  private rnd: () => number;
  constructor(kinds: number, rnd: () => number) {
    this.kinds = kinds;
    this.rnd = rnd;
  }

  /** One more step at the end; your turn starts from the first. */
  grow() {
    this.seq.push(Math.floor(this.rnd() * this.kinds) % this.kinds);
    this.pos = 0;
  }

  /** Your next step: "ok" (keep going), "round" (the whole sequence done) or "fail". */
  input(x: number): "ok" | "round" | "fail" {
    if (x !== this.seq[this.pos]) return "fail";
    this.pos++;
    return this.pos >= this.seq.length ? "round" : "ok";
  }

  /** How long each step shows in round `round` (faster each round, never under `floor`). */
  showMs(round: number, base: number, floor: number, step: number): number {
    return Math.max(floor, base - (round - 1) * step);
  }
}

// ---------- math sprint ----------

const int = (rnd: () => number, lo: number, hi: number) => lo + (Math.floor(rnd() * (hi - lo + 1)) % (hi - lo + 1));

/** A sum for the level (1–3). With `fingers` the answer is always 0–10 so it can be shown on two hands. */
export function mathSprintQ(level: number, rnd: () => number, fingers: boolean): { text: string; answer: number } {
  const ops = level <= 1 ? ["+", "−"] : level === 2 ? ["+", "−", "×"] : ["+", "−", "×", "÷"];
  const op = ops[Math.floor(rnd() * ops.length) % ops.length];
  const big = fingers ? 10 : level <= 1 ? 20 : level === 2 ? 50 : 100;
  const tab = fingers ? 5 : level === 2 ? 10 : 12;
  let a: number;
  let b: number;
  let answer: number;
  if (op === "+") {
    answer = int(rnd, fingers ? 0 : 2, big);
    a = int(rnd, 0, answer);
    b = answer - a;
  } else if (op === "−") {
    a = int(rnd, 1, big);
    b = int(rnd, 0, a);
    answer = a - b;
  } else if (op === "×") {
    a = int(rnd, fingers ? 1 : 2, tab);
    const most = fingers ? Math.floor(10 / a) : tab;
    b = int(rnd, fingers ? 0 : 2, Math.max(fingers ? 0 : 2, most));
    answer = a * b;
  } else {
    b = int(rnd, 2, tab);
    answer = int(rnd, fingers ? 0 : 2, fingers ? 10 : tab);
    a = answer * b;
  }
  return { text: `${a} ${op} ${b}`, answer };
}

/** Points for a right answer: quicker and harder is worth more. */
export const sprintPoints = (ms: number, level: number) => Math.round(level * (10 + Math.max(0, 10 - ms / 500)));

// ---------- sliding puzzle ----------

/** Solved: 1, 2, …, n²−1, then the gap (0). */
export const slideSolved = (t: readonly number[]) => t.every((x, i) => x === (i === t.length - 1 ? 0 : i + 1));

/** Whether a layout can be solved (inversions, and for even sizes the gap's row from the bottom). */
export function isSolvable(t: readonly number[], n: number): boolean {
  const tiles = t.filter((x) => x !== 0);
  let inv = 0;
  for (let i = 0; i < tiles.length; i++) for (let j = i + 1; j < tiles.length; j++) if (tiles[i] > tiles[j]) inv++;
  if (n % 2 === 1) return inv % 2 === 0;
  const rowFromBottom = n - Math.floor(t.indexOf(0) / n);
  return (inv + rowFromBottom) % 2 === 1;
}

const nextTo = (a: number, b: number, n: number) => (Math.abs(a - b) === 1 && Math.floor(a / n) === Math.floor(b / n)) || Math.abs(a - b) === n;

/** Slides the tile at `idx` into the gap when it's next to it; null otherwise. */
export function slideMove(t: readonly number[], n: number, idx: number): number[] | null {
  const g = t.indexOf(0);
  if (idx < 0 || idx >= t.length || !nextTo(idx, g, n)) return null;
  const out = [...t];
  [out[g], out[idx]] = [out[idx], out[g]];
  return out;
}

/** By voice or arrow keys: "right" slides the tile left of the gap to the right, and so on. */
export function slideDir(t: readonly number[], n: number, dir: "up" | "down" | "left" | "right"): number[] | null {
  const g = t.indexOf(0);
  const idx = dir === "right" ? g - 1 : dir === "left" ? g + 1 : dir === "down" ? g - n : g + n;
  if ((dir === "right" && g % n === 0) || (dir === "left" && g % n === n - 1)) return null;
  return slideMove(t, n, idx);
}

/** A shuffled n×n puzzle made by `moves` random legal slides from solved (never solved itself). */
export function slideShuffle(n: number, rnd: () => number, moves: number): number[] {
  let t = Array.from({ length: n * n }, (_, i) => (i === n * n - 1 ? 0 : i + 1));
  let prev = -1;
  for (let k = 0; k < moves || slideSolved(t); k++) {
    const g = t.indexOf(0);
    const opts = [g - 1, g + 1, g - n, g + n].filter((i) => i >= 0 && i < t.length && nextTo(i, g, n) && i !== prev);
    const pick = opts[Math.floor(rnd() * opts.length) % opts.length];
    prev = g;
    t = slideMove(t, n, pick) ?? t;
  }
  return t;
}
