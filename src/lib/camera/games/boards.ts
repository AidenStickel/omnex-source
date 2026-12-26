// Companion games Part 5: tic-tac-toe and Connect 4 against CRT Bot. Tic-tac-toe uses minimax (to the end on hard,
// so he never loses; shallower with deliberate mistakes when easier). Connect 4 uses a negamax search with
// alpha-beta and a window heuristic (threes and twos, the middle column), with depth by difficulty. Moves are cell
// or column numbers; boards are flat arrays ("" for empty). Pure: tests/ui/games2Boards.test.mjs.
import { depthFor, mistakeFor } from "./adaptive.ts";

export type Mark = "X" | "O" | "";
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];

/** The winning three, or null. */
export function tttLine(b: readonly string[]): number[] | null {
  return LINES.find(([a, c, d]) => b[a] && b[a] === b[c] && b[a] === b[d]) ?? null;
}

export function tttWinner(b: readonly string[]): "X" | "O" | "draw" | null {
  const l = tttLine(b);
  if (l) return b[l[0]] as "X" | "O";
  return b.every((c) => c) ? "draw" : null;
}

const other = (m: string) => (m === "X" ? "O" : "X");

function minimax(b: string[], turn: string, me: string, depth: number, alpha: number, beta: number, ply: number): number {
  const w = tttWinner(b);
  if (w === me) return 10 - ply;
  if (w === "draw") return 0;
  if (w) return ply - 10;
  if (depth <= 0) return 0;
  const max = turn === me;
  let best = max ? -Infinity : Infinity;
  for (let i = 0; i < 9; i++) {
    if (b[i]) continue;
    b[i] = turn;
    const v = minimax(b, other(turn), me, depth - 1, alpha, beta, ply + 1);
    b[i] = "";
    if (max) {
      best = Math.max(best, v);
      alpha = Math.max(alpha, v);
    } else {
      best = Math.min(best, v);
      beta = Math.min(beta, v);
    }
    if (beta <= alpha) break;
  }
  return best;
}

/** His tic-tac-toe move (a cell 0–8) at strength 0..1. */
export function tttMove(b0: readonly string[], me: "X" | "O", strength: number, rnd: () => number): number {
  const b = [...b0];
  const empty = b.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0);
  if (!empty.length) return -1;
  if (rnd() < mistakeFor(strength)) return empty[Math.floor(rnd() * empty.length) % empty.length];
  const depth = depthFor("ttt", strength);
  let best = -Infinity;
  let picks: number[] = [];
  for (const i of empty) {
    b[i] = me;
    const v = minimax(b, other(me), me, depth - 1, -Infinity, Infinity, 1);
    b[i] = "";
    if (v > best) (best = v), (picks = [i]);
    else if (v === best) picks.push(i);
  }
  return picks[Math.floor(rnd() * picks.length) % picks.length];
}

// ---------- Connect 4 ----------

export const C4_COLS = 7;
export const C4_ROWS = 6;
const ORDER = [3, 2, 4, 1, 5, 0, 6];
const at = (r: number, c: number) => r * C4_COLS + c;

/** Drops a piece in a column; returns the row it landed in (0 is the top), or -1 when the column is full. */
export function c4Drop(b: string[], col: number, p: string): number {
  if (col < 0 || col >= C4_COLS) return -1;
  for (let r = C4_ROWS - 1; r >= 0; r--)
    if (!b[at(r, col)]) {
      b[at(r, col)] = p;
      return r;
    }
  return -1;
}

const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];

/** Four in a row through (r, c) for p, as cells, or null. */
function fourAt(b: readonly string[], r: number, c: number, p: string): number[] | null {
  for (const [dr, dc] of DIRS) {
    const cells = [at(r, c)];
    for (const s of [1, -1])
      for (let k = 1; k < 4; k++) {
        const rr = r + dr * k * s;
        const cc = c + dc * k * s;
        if (rr < 0 || rr >= C4_ROWS || cc < 0 || cc >= C4_COLS || b[at(rr, cc)] !== p) break;
        cells.push(at(rr, cc));
      }
    if (cells.length >= 4) return cells.slice(0, 4);
  }
  return null;
}

/** The winner and the four cells, a draw on a full board, or null while the game goes on. */
export function c4Winner(b: readonly string[]): { who: string; cells: number[] } | null {
  for (let r = 0; r < C4_ROWS; r++)
    for (let c = 0; c < C4_COLS; c++) {
      const p = b[at(r, c)];
      if (!p) continue;
      const f = fourAt(b, r, c, p);
      if (f) return { who: p, cells: f };
    }
  return b.every((x) => x) ? { who: "draw", cells: [] } : null;
}

/** How good the board looks for p: open threes and twos, minus the opponent's, plus the middle column. */
function heur(b: readonly string[], p: string): number {
  const o = p === "R" ? "Y" : "R";
  let s = 0;
  for (let r = 0; r < C4_ROWS; r++) if (b[at(r, 3)] === p) s += 3;
  for (let r = 0; r < C4_ROWS; r++)
    for (let c = 0; c < C4_COLS; c++)
      for (const [dr, dc] of DIRS) {
        const er = r + dr * 3;
        const ec = c + dc * 3;
        if (er < 0 || er >= C4_ROWS || ec < 0 || ec >= C4_COLS) continue;
        let mine = 0;
        let theirs = 0;
        for (let k = 0; k < 4; k++) {
          const x = b[at(r + dr * k, c + dc * k)];
          if (x === p) mine++;
          else if (x === o) theirs++;
        }
        if (theirs === 0) s += mine === 3 ? 5 : mine === 2 ? 2 : 0;
        else if (mine === 0) s -= theirs === 3 ? 4 : theirs === 2 ? 1 : 0;
      }
  return s;
}

const WIN = 100000;

function search(b: string[], p: string, depth: number, alpha: number, beta: number): number {
  const o = p === "R" ? "Y" : "R";
  let best = -Infinity;
  let moved = false;
  for (const c of ORDER) {
    const r = c4Drop(b, c, p);
    if (r < 0) continue;
    moved = true;
    const v = fourAt(b, r, c, p) ? WIN + depth : depth <= 1 ? heur(b, p) : -search(b, o, depth - 1, -beta, -alpha);
    b[at(r, c)] = "";
    if (v > best) best = v;
    if (best > alpha) alpha = best;
    if (alpha >= beta) break;
  }
  return moved ? best : 0;
}

/** His Connect 4 column for player p ("R" or "Y"), searching `depth` moves ahead, with a chance of a random move. */
export function c4Move(b0: readonly string[], p: string, depth: number, mistake: number, rnd: () => number): number {
  const b = [...b0];
  const o = p === "R" ? "Y" : "R";
  const valid = ORDER.filter((c) => !b[at(0, c)]);
  if (!valid.length) return -1;
  if (rnd() < mistake) return valid[Math.floor(rnd() * valid.length) % valid.length];
  let best = -Infinity;
  let picks: number[] = [];
  for (const c of valid) {
    const r = c4Drop(b, c, p);
    const v = fourAt(b, r, c, p) ? WIN + depth : depth <= 1 ? heur(b, p) : -search(b, o, depth - 1, -Infinity, Infinity);
    b[at(r, c)] = "";
    if (v > best) (best = v), (picks = [c]);
    else if (v === best) picks.push(c);
  }
  return picks[Math.floor(rnd() * picks.length) % picks.length];
}
