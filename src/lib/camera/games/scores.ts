// Camera games' scores (owner: a local scoreboard, never synced): wins and losses per game, streaks, pixel trophies,
// a daily challenge and "he remembers" ("Rematch? You won 5 to 3 yesterday."). Kept in this window's local storage
// only. Pure (the storage is passed in): tests/ui/cameraGames.test.mjs.
import { gl, gt } from "./lines.ts";

/** Where the scores live: this window's local storage only, never synced. */
export const SCORES_KEY = "omnex.camera.scores";

export type GameId = "rps" | "simon" | "stare" | "peek" | "copy" | "charades" | "reaction" | "math" | "draw";
/** The owner's eight games (finger math and air drawing share the eighth). */
export const GAMES: { id: GameId; name: string; two?: boolean; pose?: boolean }[] = [
  { id: "rps", name: "Rock paper scissors", two: true },
  { id: "simon", name: "Simon says" },
  { id: "stare", name: "Staring contest", two: true },
  { id: "peek", name: "Peekaboo / hide and seek" },
  { id: "copy", name: "Copy me / mirror dance" },
  { id: "charades", name: "Guess my face" },
  { id: "reaction", name: "Reaction speed", two: true },
  { id: "math", name: "Finger math" },
  { id: "draw", name: "Air drawing" },
];
export const gameName = (id: string) => GAMES.find((g) => g.id === id)?.name ?? id;

export interface GameStat {
  played: number;
  won: number;
  lost: number;
  tied: number;
  /** Best score (for reaction speed: the fastest ms). */
  best: number | null;
  streak: number;
  bestStreak: number;
  /** Rounds you and he won, per day (the last 14 days). */
  days: Record<string, { me: number; him: number }>;
}

export interface Scores {
  games: Partial<Record<GameId, GameStat>>;
  /** Trophy id → the day it was earned. */
  trophies: Record<string, string>;
  daily: { day: string; done: boolean };
  dailyDone: number;
}

export const EMPTY: Scores = { games: {}, trophies: {}, daily: { day: "", done: false }, dailyDone: 0 };
const stat = (): GameStat => ({ played: 0, won: 0, lost: 0, tied: 0, best: null, streak: 0, bestStreak: 0, days: {} });

export const TROPHIES: { id: string; name: string; how: string }[] = [
  { id: "firstWin", name: "First win", how: "Win any camera game" },
  { id: "streak3", name: "Hot streak", how: "Win 3 in a row" },
  { id: "streak5", name: "On fire", how: "Win 5 in a row" },
  { id: "rps10", name: "Rock star", how: "Win 10 rock paper scissors rounds" },
  { id: "simon10", name: "Simon's favorite", how: "Reach round 10 in Simon says" },
  { id: "stare30", name: "Iron eyes", how: "Don't blink for 30 seconds" },
  { id: "quick300", name: "Lightning", how: "React in under 300 ms" },
  { id: "math10", name: "Finger whiz", how: "Solve 10 finger sums in one game" },
  { id: "detective", name: "Face reader", how: "Guess his face in charades" },
  { id: "artist", name: "Air artist", how: "Save an air doodle" },
  { id: "allGames", name: "Arcade explorer", how: "Play all 8 games" },
  { id: "daily3", name: "Daily player", how: "Finish 3 daily challenges" },
];

/** Reads stored scores (broken data starts fresh). */
export function parseScores(raw: string | null): Scores {
  try {
    const o = JSON.parse(raw ?? "");
    if (!o || typeof o !== "object") return structuredClone(EMPTY);
    return { games: o.games ?? {}, trophies: o.trophies ?? {}, daily: o.daily ?? { day: "", done: false }, dailyDone: Number(o.dailyDone) || 0 };
  } catch {
    return structuredClone(EMPTY);
  }
}

export interface Outcome {
  game: GameId;
  result: "win" | "lose" | "tie" | "done";
  /** Rounds won in this game by you and by him (added to today's tally). */
  me?: number;
  him?: number;
  /** A score (round reached, seconds, sums solved, ms for reaction speed). */
  score?: number;
  lowerBetter?: boolean;
}

/** Adds a finished game. Returns the new scores, trophies earned now and whether it was a new best. */
export function record(s0: Scores, o: Outcome, day: string): { s: Scores; trophies: string[]; best: boolean } {
  const s: Scores = structuredClone(s0);
  const g = { ...stat(), ...(s.games[o.game] ?? {}) };
  g.days = { ...g.days };
  g.played++;
  if (o.result === "win") {
    g.won++;
    g.streak++;
    g.bestStreak = Math.max(g.bestStreak, g.streak);
  } else if (o.result === "lose") {
    g.lost++;
    g.streak = 0;
  } else if (o.result === "tie") g.tied++;
  const t = g.days[day] ?? { me: 0, him: 0 };
  g.days[day] = { me: t.me + (o.me ?? (o.result === "win" ? 1 : 0)), him: t.him + (o.him ?? (o.result === "lose" ? 1 : 0)) };
  for (const d of Object.keys(g.days).sort().slice(0, -14)) delete g.days[d];
  let best = false;
  if (typeof o.score === "number" && Number.isFinite(o.score)) {
    if (g.best === null || (o.lowerBetter ? o.score < g.best : o.score > g.best)) {
      best = g.best !== null;
      g.best = o.score;
    }
  }
  s.games[o.game] = g;
  const earned: string[] = [];
  const give = (id: string, ok: boolean) => {
    if (ok && !s.trophies[id]) {
      s.trophies[id] = day;
      earned.push(id);
    }
  };
  give("firstWin", o.result === "win");
  give("streak3", g.streak >= 3);
  give("streak5", g.streak >= 5);
  give("rps10", o.game === "rps" && Object.values(g.days).reduce((n, d) => n + d.me, 0) >= 10);
  give("simon10", o.game === "simon" && (o.score ?? 0) >= 10);
  give("stare30", o.game === "stare" && (o.score ?? 0) >= 30);
  give("quick300", o.game === "reaction" && typeof o.score === "number" && o.score < 300);
  give("math10", o.game === "math" && (o.score ?? 0) >= 10);
  give("detective", o.game === "charades" && o.result === "win");
  const eight = ["rps", "simon", "stare", "peek", "copy", "charades", "reaction"].every((id) => (s.games[id as GameId]?.played ?? 0) > 0) && ((s.games.math?.played ?? 0) > 0 || (s.games.draw?.played ?? 0) > 0);
  give("allGames", eight);
  return { s, trophies: earned, best };
}

/** A trophy earned outside a game's end (saving a doodle). */
export function award(s0: Scores, id: string, day: string): { s: Scores; earned: boolean } {
  if (s0.trophies[id]) return { s: s0, earned: false };
  return { s: { ...s0, trophies: { ...s0.trophies, [id]: day } }, earned: true };
}

// ---------- daily challenge ----------

export interface Daily {
  game: GameId;
  text: string;
  target: number;
  lowerBetter?: boolean;
}

const CHALLENGES: Daily[] = [
  { game: "rps", text: "Win 3 rounds of rock paper scissors", target: 3 },
  { game: "simon", text: "Reach round 6 in Simon says", target: 6 },
  { game: "stare", text: "Win a staring contest lasting 15 seconds", target: 15 },
  { game: "reaction", text: "React in under 450 ms", target: 450, lowerBetter: true },
  { game: "math", text: "Solve 5 finger sums", target: 5 },
  { game: "copy", text: "Copy 6 moves", target: 6 },
  { game: "charades", text: "Get 3 faces right in charades", target: 3 },
  { game: "peek", text: "Stay hidden for 15 seconds in hide and seek", target: 15 },
  { game: "draw", text: "Draw 3 shapes in the air that he recognizes", target: 3 },
];

/** Today's challenge (the same all day, a different game most days). */
export function dailyFor(day: string): Daily {
  let h = 0;
  for (const c of day) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return CHALLENGES[h % CHALLENGES.length];
}

/** Marks today's challenge done when a game reached it. Returns the new scores and whether it just got done. */
export function checkDaily(s0: Scores, day: string, game: GameId, value: number): { s: Scores; done: boolean; trophies: string[] } {
  const d = dailyFor(day);
  const today = s0.daily.day === day ? s0.daily : { day, done: false };
  if (today.done || d.game !== game || !(d.lowerBetter ? value > 0 && value <= d.target : value >= d.target)) return { s: { ...s0, daily: today }, done: false, trophies: [] };
  const s: Scores = { ...s0, daily: { day, done: true }, dailyDone: s0.dailyDone + 1, trophies: { ...s0.trophies } };
  const trophies: string[] = [];
  if (s.dailyDone >= 3 && !s.trophies.daily3) {
    s.trophies.daily3 = day;
    trophies.push("daily3");
  }
  return { s, done: true, trophies };
}

// ---------- he remembers ----------

/** "Rematch? You won 5 to 3 yesterday." from the last earlier day you played this game, or "". */
export function remember(s: Scores, game: GameId, today: string, yesterday: string): string {
  const g = s.games[game];
  if (!g) return "";
  const prev = Object.keys(g.days).filter((d) => d < today).sort().pop();
  if (!prev) return "";
  const t = g.days[prev];
  const v = { me: t.me, him: t.him, when: prev === yesterday ? gt("game.line.yesterday") : gt("game.line.lastTime") };
  if (t.me > t.him) return gl("game.line.rememberWin", v);
  if (t.him > t.me) return gl("game.line.rememberLose", v);
  return t.me ? gl("game.line.rememberTie", v) : "";
}
