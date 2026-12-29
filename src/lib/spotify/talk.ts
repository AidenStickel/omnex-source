// Spotify for Argus, the words and the pure decisions (owner's answers 5b, 7, 8): the DJ line when a song starts
// (src/lib/convo/wit.ts style, never back to back), "who sings this / what album is this", the listening log's
// answers, when to duck, the popup card on a song change, and how "play …" is routed. Pure: tests in
// tests/ui/spotifyLogic.test.mjs.
import { fillWit, pickFresh } from "../convo/wit.ts";
import type { Panel } from "../argus/talk/hud.ts";
import type { Address } from "../argus/talk/settings.ts";

export interface Song { title: string; artist: string; album: string }

// {t} title, {r} artist, {a} ", sir" / "".
export const DJ_LINES = {
  plain: ["Now playing {t} by {r}.", "This is {t} by {r}."],
  witty: ["Up next{a}: {t}, by {r}.", "Here's {r} with {t}.", "Coming up{a}: {t}.", "A little {r} for you{a}. {t}.", "Spinning {t} by {r}.", "{t}, by {r}. Excellent choice{a}, if I may.", "And now, {r}. {t}."],
  noArtist: ["Now playing {t}.", "Up next{a}: {t}."],
};

/** The DJ's short line for a new song. `witty` follows Argus's wit setting (light / lots). */
export function djLine(s: Song, o: { address: Address; name?: string; witty: boolean }, rnd: () => number = Math.random): string {
  const pool = !s.artist ? DJ_LINES.noArtist : o.witty ? DJ_LINES.witty : DJ_LINES.plain;
  const line = pickFresh("spotify-dj", pool, rnd).replace(/\{t\}/g, s.title).replace(/\{r\}/g, s.artist);
  return fillWit(line, { address: o.address, name: o.name ?? "" });
}

/** "Who sings this?" / "What album is this?" / "What's this song?" */
export function aboutSay(s: Song | null, what: "artist" | "album" | "song"): string {
  if (!s || !s.title) return "Nothing is playing on Spotify right now.";
  if (what === "artist") return s.artist ? `That's ${s.artist}. The song is ${s.title}.` : `I can't tell who sings ${s.title}.`;
  if (what === "album") return s.album ? `It's from ${s.album}${s.artist ? `, by ${s.artist}` : ""}.` : `I can't tell which album ${s.title} is from.`;
  return `This is ${s.title}${s.artist ? ` by ${s.artist}` : ""}${s.album ? `, from ${s.album}` : ""}.`;
}

export interface Play { at: number; title: string; artist: string; album: string }

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const dayName = (ms: number, now: number) => {
  const d = new Date(ms);
  const n = new Date(now);
  const days = Math.round((new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000);
  return days === 0 ? "today" : days === 1 ? "yesterday" : `on ${d.toLocaleDateString([], { weekday: "long" })}`;
};
const one = (p: Play) => `${p.title}${p.artist ? ` by ${p.artist}` : ""}`;

/** The listening log's answer: newest first, at most three; `q` = "when did I last play …". */
export function historySay(plays: Play[], say: string, q: string, now: number): string {
  if (q) {
    const p = plays[0];
    return p ? `You last played ${one(p)} ${dayName(p.at, now)} at ${clock(p.at)}.` : `I don't have ${q} in your listening log.`;
  }
  if (!plays.length) return `I don't have any songs from ${say} in your listening log.`;
  const head = say.charAt(0).toUpperCase() + say.slice(1);
  if (plays.length === 1) return `${head} you played ${one(plays[0])}, at ${clock(plays[0].at)}.`;
  const list = plays.slice(0, 3).map((p) => `${one(p)} at ${clock(p.at)}`);
  const more = plays.length > 3 ? ` That's the last three of ${plays.length}.` : "";
  return `${head} you played ${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}.${more}`;
}

/** Duck Spotify now? (the same rule as the welcome song: welcomePlan.ts duckNow, passed in) — only while it plays. */
export const shouldDuck = (on: boolean, playing: boolean, argusBusy: boolean) => on && playing && argusBusy;

export const SONG_CARD_ID = "spotify-song";
/** How long the popup on a song change stays (ms). */
export const SONG_CARD_MS = 9000;

/** The popup card on a song change: art, title, artist and album, Like and Skip. */
export function songCard(s: Song & { art?: string; liked?: boolean }): Panel {
  return {
    id: SONG_CARD_ID, kind: "nowPlaying", title: "Spotify", big: s.title, sub: [s.artist, s.album].filter(Boolean).join(" · "), lines: [], ttlMs: SONG_CARD_MS,
    ...(s.art ? { art: s.art } : {}),
    buttons: [{ label: s.liked ? "Liked" : "Like", action: s.liked ? "dismiss" : "sp:like" }, { label: "Skip", action: "sp:next" }],
  };
}

/** Where "play …" goes: Spotify's own search when connected (and not asked for YouTube), else the old way. */
export const playRoute = (connected: boolean, app: string) => (connected && app !== "youtube" ? "api" : "fallback");
