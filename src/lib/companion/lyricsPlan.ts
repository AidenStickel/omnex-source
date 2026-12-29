// Lyrics and captions in the companion's bubble, the pure decisions: which one shows now (the When setting, what
// you asked for, what plays and whether lyrics were found), whether captions pause while you talk to him (the
// Sharing setting), the voice commands' plans and the "What song is this?" answer.
// Tests: tests/ui/companionLyrics.test.mjs.
import { cleanTrack } from "./lrc.ts";
import type { CompanionSettings } from "./settings.ts";
import { tuneLine } from "./tune.ts";

/** A line with {name} tokens filled in (Tune everything lines keep their placeholders). */
const fill = (line: string, vals: Record<string, string>) => line.replace(/\{(\w+)\}/g, (all, k: string) => vals[k] ?? all);

export type LyricsWhen = "off" | "ask" | "music" | "all";
export type LyricsMode = "off" | "lyrics" | "captions";
/** What was asked by voice ("show the lyrics" / "caption this"), "" = nothing. */
export type LyricsAsk = "" | "lyrics" | "captions";
/** The LRCLIB lookup for the song playing now. */
export type Lookup = "none" | "pending" | "found" | "missing";

export interface ModeIn {
  when: LyricsWhen;
  asked: LyricsAsk;
  /** A media session is playing (Windows' now-playing info). `lookup` is "none" when no song is known at all. */
  playing: boolean;
  lookup: Lookup;
  /** "Stop captions" was said during this song: the automatic modes wait for the next one. */
  stopped: boolean;
}

/** Lyrics, captions or nothing, right now. */
export function pickMode(p: ModeIn): LyricsMode {
  if (p.when === "off") return "off";
  if (p.asked === "captions") return "captions";
  // Asked for lyrics: the song's lyrics (kept while it's paused), else captions of whatever plays.
  if (p.asked === "lyrics") return p.lookup === "found" ? "lyrics" : p.lookup === "pending" ? "off" : "captions";
  if (p.stopped || !p.playing || p.when === "ask") return "off";
  if (p.lookup === "found") return "lyrics";
  return p.when === "all" && p.lookup === "missing" ? "captions" : "off";
}

/** Voice first: captions pause while you talk to him and while he answers. Captions first: never. */
export function captionsPaused(share: CompanionSettings["lyricsShare"], phase: string, speaking: boolean): boolean {
  if (share !== "voice") return false;
  return speaking || ["command", "confirm", "ask", "slot", "working", "speaking"].includes(phase);
}

export interface LyricsPlan {
  say: string;
  tell: { op: string; arg: string } | null;
  /** Open the companion window first (it was off). */
  open: boolean;
}

/** "Show the lyrics" / "caption this" / "stop captions". */
export function planLyrics(arg: string, s: CompanionSettings): LyricsPlan {
  if (arg === "stop") return { say: tuneLine("lyrics.line.stop"), tell: { op: "lyrics", arg: "stop" }, open: false };
  if (s.lyricsWhen === "off") return { say: tuneLine("lyrics.line.off"), tell: null, open: false };
  const captions = arg === "captions";
  return { say: tuneLine(captions ? "lyrics.line.captions" : "lyrics.line.show"), tell: { op: "lyrics", arg: captions ? "captions" : "show" }, open: !s.on };
}

/** "What song is this?": the LRCLIB match, else the cleaned title, else the words he hears. null = nothing known. */
export function songSay(np: { title: string; artist: string } | null, hit: { track: string; artist: string } | null, heard: string): string | null {
  const by = (t: string, a: string) => (a ? fill(tuneLine("lyrics.line.songBy"), { song: t, artist: a }) : fill(tuneLine("lyrics.line.song"), { song: t }));
  if (hit?.track) return by(hit.track, hit.artist);
  const c = np ? cleanTrack(np.title, np.artist) : null;
  if (c?.title) return by(c.title, c.artist);
  const h = heard.trim().split(/\s+/).slice(-12).join(" ");
  return h ? fill(tuneLine("lyrics.line.heard"), { heard: h }) : null;
}
