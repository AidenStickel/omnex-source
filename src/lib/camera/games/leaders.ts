// Companion games Part 5: local leaderboards, kept with the scores (this PC only, never synced): the top ten per game
// with who played ("You", "Player 1", "Player 2") and each week's record (ISO weeks, "2026-W52"). Lower is better
// for some games (sliding puzzle moves). Pure: tests/ui/games2Boards.test.mjs.
import type { GameId, LeaderEntry, Scores } from "./scores.ts";

export const BOARD_SIZE = 10;

/** The ISO week of a "YYYY-MM-DD" day, as "2026-W52". */
export function weekOf(day: string): string {
  const [y, m, d] = day.split("-").map(Number);
  const t = new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  const wd = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - wd);
  const start = Date.UTC(t.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((t.getTime() - start) / 86400000 + 1) / 7);
  return `${t.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

const better = (a: number, b: number, lower?: boolean) => (lower ? a < b : a > b);

/** Adds a finished game's score. `rank` is its place on the board (0 when it didn't make the top ten). */
export function addEntry(s0: Scores, game: GameId, e: LeaderEntry): { s: Scores; rank: number; weekBest: boolean } {
  const list = [...(s0.boards?.[game] ?? []), e].sort((a, b) => (a.score === b.score ? 0 : better(a.score, b.score, e.lowerBetter) ? -1 : 1)).slice(0, BOARD_SIZE);
  const wk = weekOf(e.day);
  const weeks = { ...(s0.weeks?.[game] ?? {}) };
  const prev = weeks[wk];
  const weekBest = prev === undefined || better(e.score, prev, e.lowerBetter);
  if (weekBest) weeks[wk] = e.score;
  // Only the last 12 weeks are kept.
  for (const k of Object.keys(weeks).sort().slice(0, -12)) delete weeks[k];
  const s: Scores = { ...s0, boards: { ...(s0.boards ?? {}), [game]: list }, weeks: { ...(s0.weeks ?? {}), [game]: weeks } };
  return { s, rank: list.indexOf(e) + 1, weekBest };
}

/** The top ten for a game, best first. */
export const board = (s: Scores, game: GameId): LeaderEntry[] => s.boards?.[game] ?? [];

/** A week's record for a game, or null. */
export const weekBest = (s: Scores, game: GameId, week: string): number | null => s.weeks?.[game]?.[week] ?? null;
