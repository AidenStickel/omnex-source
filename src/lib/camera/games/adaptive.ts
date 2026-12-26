// Companion games Part 5: opponent strength. Easy / normal / hard are fixed; adaptive (the default) keeps a rating
// per game (0..1) that rises when you win and falls when you lose, and inside a game he softens when you trail by a
// lot and sharpens when you lead, so games stay close. Board games turn strength into search depth and a chance of a
// deliberate mistake. Pure: tests/ui/games2Boards.test.mjs.

export type Strength = "easy" | "normal" | "hard" | "adaptive";
export const STRENGTHS: Strength[] = ["easy", "normal", "hard", "adaptive"];

const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** How strong he plays, 0..1. */
export function strengthValue(setting: string, rating: number): number {
  if (setting === "easy") return 0.15;
  if (setting === "normal") return 0.5;
  if (setting === "hard") return 1;
  return clamp(rating);
}

/** The rating after a game: `margin` from -1 (you lost badly) to 1 (you won easily). */
export const adaptStep = (rating: number, margin: number, rate = 0.12) => clamp(rating + rate * Math.max(-1, Math.min(1, margin)));

/** Inside a game: a lead of 2 or more moves his strength toward yours. */
export function inGame(base: number, me: number, him: number, step = 0.15): number {
  const d = me - him;
  if (Math.abs(d) < 2) return base;
  return clamp(base + step * Math.sign(d) * (Math.abs(d) - 1));
}

/** Search depth for a board game at this strength (tic-tac-toe at full strength searches to the end). */
export function depthFor(game: "ttt" | "c4", s: number): number {
  if (game === "ttt") return s >= 0.99 ? 9 : 1 + Math.round(clamp(s) * 4);
  return 1 + Math.round(clamp(s) * 5);
}

/** The chance of a deliberate random move (none at full strength). */
export const mistakeFor = (s: number) => (s >= 0.95 ? 0 : 0.45 * (1 - clamp(s)));

/** The rating store (one number per game), as read from local storage. */
export function parseRatings(raw: string | null): Record<string, number> {
  try {
    const o = JSON.parse(raw ?? "");
    if (!o || typeof o !== "object") return {};
    return Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === "number" && Number.isFinite(v)).map(([k, v]) => [k, clamp(v as number)]));
  } catch {
    return {};
  }
}
