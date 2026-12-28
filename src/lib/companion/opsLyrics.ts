// Lyrics and captions by voice, run in the main window (loaded when one runs): "show the lyrics", "caption this",
// "stop captions" open the companion when it's off and tell it what to show; "What song is this?" answers from
// Windows' now-playing info, the lyrics match LRCLIB already gave (never a new lookup) or the captions he hears.
// The plans are pure in lyricsPlan.ts.
import { invoke } from "@tauri-apps/api/core";
import type { RunResult } from "../voice/registry";
import { loadCompanion, openCompanion, tell } from "./cmdKit";
import { cleanTrack } from "./lrc";
import { planLyrics, songSay } from "./lyricsPlan";

export interface Track { title: string; artist: string; album: string; durationMs: number; positionMs: number; playing: boolean; app: string }
export interface NowPlaying { track: Track | null; heard: string; captions: boolean }
export interface LyricsHit { track: string; artist: string; synced: string | null; plain: string | null; instrumental: boolean }

export async function runLyrics(arg: string): Promise<RunResult> {
  const s = await loadCompanion();
  const p = planLyrics(arg, s);
  if (p.open) await openCompanion(s);
  // A new window needs a moment before it listens.
  // Spotify connected: its exact track (title, artist, album, length) goes along for the lookup.
  const exact = p.tell?.arg === "show" ? await import("../spotify/runtime").then((m) => (m.spLive.started ? m.exactTrack() : null)).catch(() => null) : null;
  if (p.tell) tell(p.tell.op, exact ? `exact:${JSON.stringify(exact)}` : p.tell.arg, p.open ? 2500 : 0);
  return { say: p.say, quiet: !p.say };
}

/** The "What song is this?" answer, or null when nothing is known (the caller falls back to window titles). */
export async function songAnswer(): Promise<string | null> {
  const np = await invoke<NowPlaying>("lyrics_now_playing").catch(() => null);
  const t = np?.track ?? null;
  let hit: LyricsHit | null = null;
  if (t?.title) {
    const c = cleanTrack(t.title, t.artist);
    hit = await invoke<LyricsHit | null>("lyrics_lookup", { title: c.title, artist: c.artist, album: t.album, durationSecs: Math.round(t.durationMs / 1000), cacheOnly: true }).catch(() => null);
  }
  return songSay(t, hit, np?.captions ? np.heard : "");
}
