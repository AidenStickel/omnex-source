// Argus Hands: games by voice (answer 12). Matching a spoken name to the owner's game list (Rust scans Steam, Epic,
// Riot, EA app and GOG Galaxy: src-tauri/src/argus/hands_games.rs), nicknames people say ("league", "cs2", "gta
// five"), and the short spoken summary for "what games do I have". Plain code, no AI.

export interface GameRow {
  id: string;
  name: string;
  store: string;
  lastPlayed?: number | null;
}

/** Nicknames → words in the real name. */
export const NICKNAMES: Record<string, string> = {
  lol: "league of legends",
  league: "league of legends",
  val: "valorant",
  cs: "counter strike 2",
  cs2: "counter strike 2",
  "cs 2": "counter strike 2",
  csgo: "counter strike",
  "counter strike": "counter strike 2",
  gta: "grand theft auto v",
  "gta 5": "grand theft auto v",
  "gta v": "grand theft auto v",
  "gta five": "grand theft auto v",
  rdr2: "red dead redemption 2",
  "red dead": "red dead redemption 2",
  "red dead 2": "red dead redemption 2",
  apex: "apex legends",
  cod: "call of duty",
  warzone: "call of duty",
  pubg: "pubg battlegrounds",
  r6: "rainbow six siege",
  siege: "rainbow six siege",
  "rainbow six": "rainbow six siege",
  ow: "overwatch",
  "overwatch 2": "overwatch",
  tf2: "team fortress 2",
  dota: "dota 2",
  lor: "legends of runeterra",
  runeterra: "legends of runeterra",
  witcher: "the witcher 3",
  "witcher 3": "the witcher 3",
  bf: "battlefield",
  fifa: "ea sports fc",
  "ea fc": "ea sports fc",
  mc: "minecraft",
  "rocket league": "rocket league",
};

const STORES: Record<string, string> = { steam: "Steam", epic: "Epic", riot: "Riot", ea: "the EA app", gog: "GOG" };

/** Lowercase words, symbols and "the" out, roman numerals for the spoken numbers people use. */
export function gameWords(s: string): string {
  return s
    .toLowerCase()
    .replace(/[™®©]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .replace(/\b(the|game)\b/g, " ")
    .replace(/\b(5|five)\b/g, "v")
    .replace(/\b(4|four)\b/g, "iv")
    .replace(/\b(3|three)\b/g, "iii")
    .replace(/\s+/g, " ")
    .trim();
}

function score(said: string, name: string): number {
  const s = gameWords(said);
  const n = gameWords(name);
  if (!s || !n) return 0;
  if (s === n) return 100;
  if (n.startsWith(`${s} `) || n.startsWith(s)) return s.length >= 3 ? 85 : 0;
  const sw = s.split(" ");
  const nw = n.split(" ");
  if (sw.every((w) => nw.includes(w))) return 75;
  // Initials: "gta" for "grand theft auto v" (3 letters or more, the whole initials or all but a number).
  const initials = nw.map((w) => w[0]).join("");
  const letters = nw.filter((w) => !/^(\d+|[ivx]+)$/.test(w)).map((w) => w[0]).join("");
  if (!s.includes(" ") && s.length >= 3 && (initials === s || letters === s)) return 65;
  return 0;
}

/** Words after "play" / "start" that are never a game name. */
const NOT_GAMES = new Set(["music", "a song", "song", "songs", "next", "previous", "video", "videos", "playlist", "spotify", "youtube", "something", "anything", "a game", "game", "it", "that", "this", "again", "radio", "podcast", "recording", "a timer", "timer", "voice mode"]);

export type GameMatch = { game: GameRow } | { ambiguous: GameRow[] } | null;

/** The game the owner means, two or three close ones to choose from, or null. */
export function matchGame(games: GameRow[], said: string): GameMatch {
  const raw = said.toLowerCase().replace(/^(the|my) /, "").replace(/ (game|please|now)$/, "").trim();
  if (!raw || !games.length || NOT_GAMES.has(raw)) return null;
  const nick = NICKNAMES[raw];
  const tries = nick ? [nick, raw] : [raw];
  const ranked = games
    .map((g) => ({ g, s: Math.max(...tries.map((t) => score(t, g.name))) }))
    .filter((r) => r.s >= 65)
    .sort((a, b) => b.s - a.s || a.g.name.length - b.g.name.length);
  if (!ranked.length) return null;
  const close = ranked.filter((r) => r.s === ranked[0].s);
  if (ranked[0].s >= 100 || close.length === 1) return { game: ranked[0].g };
  return { ambiguous: close.slice(0, 3).map((r) => r.g) };
}

const andList = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}` : xs[0] ?? "");

/** "You have 12 games: 9 on Steam, 2 on Epic and 1 on Riot. Recently played: X, Y and Z." */
export function summarize(games: GameRow[]): string {
  if (!games.length) return "I couldn't find any games. I look in Steam, Epic, Riot, the EA app and GOG Galaxy.";
  const by = new Map<string, number>();
  for (const g of games) by.set(g.store, (by.get(g.store) ?? 0) + 1);
  const parts = [...by.entries()].sort((a, b) => b[1] - a[1]).map(([s, n]) => `${n} on ${STORES[s] ?? s}`);
  const recent = games.filter((g) => g.lastPlayed).sort((a, b) => (b.lastPlayed ?? 0) - (a.lastPlayed ?? 0)).slice(0, 3).map((g) => g.name);
  const head = `You have ${games.length} game${games.length === 1 ? "" : "s"}: ${andList(parts)}.`;
  return recent.length ? `${head} Recently played: ${andList(recent)}.` : head;
}

export function storeLabel(store: string): string {
  return STORES[store] ?? store;
}
