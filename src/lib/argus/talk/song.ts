// Argus's welcome-home song (owner, 2026-12-27): "wake up, daddy's home" → "Welcome home, sir." and the song plays
// in the window (the bytes come from argus_song, so no player window opens). The song's path is this computer's
// own setting `device.argus.welcomeSong`. "Stop the song" stops it.
import { invoke } from "@tauri-apps/api/core";
import { audioSetup } from "../../voice/v3/switches";

export const SONG_KEY = "device.argus.welcomeSong";

let cur: HTMLAudioElement | null = null;
let url = "";

export function stopSong(): boolean {
  const was = !!cur;
  cur?.pause();
  cur = null;
  if (url) URL.revokeObjectURL(url);
  url = "";
  return was;
}

/** Plays the song; resolves to an error in plain words, or "" when it started. */
export async function playSong(path: string): Promise<string> {
  stopSong();
  if (!path.trim()) return "No welcome song is set.";
  try {
    const [b64, mime] = await invoke<[string, string]>("argus_song", { path });
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    url = URL.createObjectURL(new Blob([bin], { type: mime }));
    const a = new Audio(url);
    a.volume = 0.85;
    a.onended = () => void stopSong();
    const sink = audioSetup().speakerId;
    const withSink = a as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (sink && withSink.setSinkId) await withSink.setSinkId(sink).catch(() => {});
    cur = a;
    await a.play();
    return "";
  } catch (e) {
    stopSong();
    return e instanceof Error ? e.message : String(e);
  }
}

export { welcomeLine } from "./welcome";
