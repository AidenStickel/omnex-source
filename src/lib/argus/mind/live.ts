// Argus Mind live answers (answer 14): weather, headlines, scores and quick facts, spoken briefly. Key-less feeds
// only (Open-Meteo, BBC / NPR / Google News RSS, ESPN's public scoreboard, DuckDuckGo instant answers, Wikipedia
// summaries); Rust fetches them from a fixed host list (argus_feed). Everything here is plain parsing, zero tokens.
// Tests: tests/ui/argusMindLive.test.mjs.

// ---------------------------------------------------------------- weather

export const geoUrl = (city: string) => `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city.trim())}&count=1&language=en&format=json`;

export function forecastUrl(lat: number, lon: number, units: "us" | "metric") {
  const u = units === "us" ? "&temperature_unit=fahrenheit&wind_speed_unit=mph" : "";
  return `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lon.toFixed(3)}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,weather_code&timezone=auto&forecast_days=2${u}`;
}

export interface Place { name: string; lat: number; lon: number; region: string }
export function parsePlace(json: string): Place | null {
  try {
    const r = JSON.parse(json)?.results?.[0];
    return r && typeof r.latitude === "number" ? { name: String(r.name), lat: r.latitude, lon: r.longitude, region: String(r.admin1 ?? r.country ?? "") } : null;
  } catch {
    return null;
  }
}

/** WMO weather codes in plain words. */
export function sky(code: number): string {
  if (code === 0) return "clear";
  if (code <= 2) return "partly cloudy";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "foggy";
  if (code >= 51 && code <= 57) return "drizzly";
  if (code >= 61 && code <= 67) return "rainy";
  if (code >= 71 && code <= 77) return "snowy";
  if (code >= 80 && code <= 82) return "showery";
  if (code === 85 || code === 86) return "snow showers";
  if (code >= 95) return "stormy";
  return "mixed";
}

/** "It's 41 degrees and cloudy in Portland, feels like 37. Today: high 46, low 35, 60% chance of rain." */
export function weatherLine(json: string, place: string, tomorrow = false): string | null {
  try {
    const j = JSON.parse(json);
    const c = j.current;
    const d = j.daily;
    if (!c || !d) return null;
    const r = (n: number) => Math.round(n);
    const i = tomorrow ? 1 : 0;
    const rain = d.precipitation_probability_max?.[i];
    const day = `${tomorrow ? "Tomorrow" : "Today"}: ${sky(d.weather_code?.[i] ?? 0)}, high ${r(d.temperature_2m_max[i])}, low ${r(d.temperature_2m_min[i])}${typeof rain === "number" && rain >= 20 ? `, ${rain}% chance of rain` : ""}.`;
    if (tomorrow) return `${day} In ${place}.`;
    const feels = Math.abs(c.apparent_temperature - c.temperature_2m) >= 3 ? `, feels like ${r(c.apparent_temperature)}` : "";
    return `It's ${r(c.temperature_2m)} degrees and ${sky(c.weather_code)} in ${place}${feels}. ${day}`;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- headlines

export const NEWS_FEEDS: Record<string, string> = {
  bbc: "https://feeds.bbci.co.uk/news/rss.xml",
  npr: "https://feeds.npr.org/1001/rss.xml",
  google: "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en",
};

const unescape = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/<[^>]+>/g, "").trim();

/** The first item titles of an RSS feed (Google News's " - Source" ends are dropped). */
export function headlines(rss: string, n = 3): string[] {
  const out: string[] = [];
  for (const m of rss.matchAll(/<item\b[\s\S]*?<title>([\s\S]*?)<\/title>/g)) {
    const t = unescape(m[1]).replace(/ - [^-]{2,40}$/, "");
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= n) break;
  }
  return out;
}

export const newsLine = (titles: string[]) => (titles.length ? `Top headlines: ${titles.join(". ")}.` : null);

// ---------------------------------------------------------------- scores

export const LEAGUES: Record<string, string> = {
  nfl: "football/nfl", nba: "basketball/nba", mlb: "baseball/mlb", nhl: "hockey/nhl", wnba: "basketball/wnba",
  "college football": "football/college-football", "college basketball": "basketball/mens-college-basketball",
  mls: "soccer/usa.1", "premier league": "soccer/eng.1",
};
export const scoreUrl = (league: string) => `https://site.api.espn.com/apis/site/v2/sports/${LEAGUES[league]}/scoreboard`;

/** "nba", "football" (NFL), "hockey"… in what was said; "" when no league was named. */
export function leagueOf(text: string): string {
  const t = text.toLowerCase();
  if (/college football/.test(t)) return "college football";
  if (/college basketball|march madness/.test(t)) return "college basketball";
  if (/premier league|epl/.test(t)) return "premier league";
  for (const k of ["wnba", "nba", "nfl", "mlb", "nhl", "mls"]) if (new RegExp(`\\b${k}\\b`).test(t)) return k;
  if (/\bfootball\b/.test(t)) return "nfl";
  if (/\bbasketball\b/.test(t)) return "nba";
  if (/\bbaseball\b/.test(t)) return "mlb";
  if (/\bhockey\b/.test(t)) return "nhl";
  if (/\bsoccer\b/.test(t)) return "mls";
  return "";
}

export interface Game { home: string; away: string; homeScore: string; awayScore: string; status: string; state: string; names: string[] }

export function parseScores(json: string): Game[] {
  try {
    const j = JSON.parse(json);
    return (j.events ?? []).map((e: { competitions?: { competitors?: { homeAway: string; score?: string; team?: { displayName?: string; shortDisplayName?: string; name?: string; abbreviation?: string } }[] }[]; status?: { type?: { shortDetail?: string; state?: string } } }) => {
      const cs = e.competitions?.[0]?.competitors ?? [];
      const h = cs.find((c) => c.homeAway === "home");
      const a = cs.find((c) => c.homeAway === "away");
      const names = cs.flatMap((c) => [c.team?.displayName, c.team?.shortDisplayName, c.team?.name, c.team?.abbreviation].filter(Boolean).map((x) => String(x).toLowerCase()));
      return { home: h?.team?.shortDisplayName ?? "", away: a?.team?.shortDisplayName ?? "", homeScore: h?.score ?? "", awayScore: a?.score ?? "", status: e.status?.type?.shortDetail ?? "", state: e.status?.type?.state ?? "", names };
    }).filter((g: Game) => g.home && g.away);
  } catch {
    return [];
  }
}

export function gameLine(g: Game): string {
  if (g.state === "pre") return `${g.away} at ${g.home}, ${g.status}.`;
  const lead = Number(g.homeScore) >= Number(g.awayScore) ? `${g.home} ${g.homeScore}, ${g.away} ${g.awayScore}` : `${g.away} ${g.awayScore}, ${g.home} ${g.homeScore}`;
  return `${lead}${g.state === "post" ? ", final" : `, ${g.status}`}.`;
}

/** The team's game, or the first few games of the league. */
export function scoresLine(games: Game[], team: string): string | null {
  const t = team.toLowerCase().replace(/^the /, "").trim();
  if (t) {
    const g = games.find((x) => x.names.some((n) => n === t || n.endsWith(` ${t}`)));
    return g ? gameLine(g) : null;
  }
  return games.length ? games.slice(0, 3).map(gameLine).join(" ") : null;
}

// ---------------------------------------------------------------- quick facts

export const ddgUrl = (q: string) => `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_html=1&skip_disambig=1`;
export const wikiUrl = (title: string) => `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.trim().replace(/\s+/g, "_"))}`;

const twoSentences = (s: string) => (s.match(/[^.!?]+[.!?]+/g) ?? [s]).slice(0, 2).map((x) => x.trim()).join(" ");

export function factFromDdg(json: string): string | null {
  try {
    const j = JSON.parse(json);
    const t = String(j.Answer || j.AbstractText || j.Definition || "").trim();
    return t ? twoSentences(t) : null;
  } catch {
    return null;
  }
}

export function factFromWiki(json: string): string | null {
  try {
    const j = JSON.parse(json);
    if (j.type === "disambiguation") return null;
    const t = String(j.extract ?? "").trim();
    return t ? twoSentences(t) : null;
  } catch {
    return null;
  }
}
