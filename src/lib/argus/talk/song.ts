// Argus's welcome-home song (owner, 2026-12-27): "wake up, daddy's home" → "Welcome home, sir." and the song plays
// in the window (the bytes come from argus_song, so no player window opens). The song's path is this computer's
// own setting `device.argus.welcomeSong`, its volume `device.argus.welcomeVolume` (welcomePlan.ts). "Stop the song"
// stops it. While it plays, claps don't wake voice control (its drums can sound like claps).
import { invoke } from "@tauri-apps/api/core";
import { audioSetup } from "../../voice/v3/switches";
import { clapPause } from "../../voice/v3/clapWake";

export { SONG_KEY, VOLUME_KEY } from "./welcomePlan";

let cur: HTMLAudioElement | null = null;
let url = "";
let path = "";
let ended: (() => void) | null = null;

export function stopSong(): boolean {
  const was = !!cur;
  cur?.pause();
  cur = null;
  if (url) URL.revokeObjectURL(url);
  url = "";
  path = "";
  clapPause.song = false;
  const e = ended;
  ended = null;
  e?.();
  return was;
}

/** The song is playing now. */
export const songPlaying = () => !!cur && !cur.paused && !cur.ended;

/** Sets the playing song's volume (0..1). */
export function setSongVolume(v: number) {
  if (cur) cur.volume = Math.max(0, Math.min(1, v));
}

/** The playing song's volume (0..1), or 0. */
export const songVolume = () => cur?.volume ?? 0;

/** The playing song's file and where it is (seconds; length 0 while unknown), for the Now playing card. */
export const songNow = () => (cur ? { path, pos: cur.currentTime || 0, len: Number.isFinite(cur.duration) ? cur.duration : 0 } : null);

/** Plays the song at `volume` (0..1); `onEnd` runs once when it ends or is stopped. Resolves to an error in plain
 *  words, or "" when it started. */
export async function playSong(file: string, volume = 0.6, onEnd?: () => void): Promise<string> {
  stopSong();
  if (!file.trim()) return "No welcome song is set.";
  try {
    const [b64, mime] = await invoke<[string, string]>("argus_song", { path: file });
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    url = URL.createObjectURL(new Blob([bin], { type: mime }));
    const a = new Audio(url);
    a.volume = Math.max(0, Math.min(1, volume));
    a.onended = () => void stopSong();
    const sink = audioSetup().speakerId;
    const withSink = a as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (sink && withSink.setSinkId) await withSink.setSinkId(sink).catch(() => {});
    cur = a;
    path = file;
    clapPause.song = true;
    await a.play();
    ended = onEnd ?? null;
    return "";
  } catch (e) {
    stopSong();
    return e instanceof Error ? e.message : String(e);
  }
}

export { welcomeLine } from "./welcome";
