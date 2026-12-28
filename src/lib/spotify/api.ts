// Spotify for Argus: the one Rust command (spotify_call) with this PC's settings added (the loopback port, a device
// name override), and its plain error text. Loaded lazily with the rest of src/lib/spotify.
import { invoke } from "@tauri-apps/api/core";
import { decodeSpotify, SPOTIFY_DEFAULTS, type SpotifySettings } from "./settings";

export const spCfg: { s: SpotifySettings } = { s: { ...SPOTIFY_DEFAULTS } };

export async function loadSpotifyCfg(raw?: Record<string, string | undefined>): Promise<SpotifySettings> {
  const r = raw ?? (await (await import("../api")).api.settingsAll().catch(() => ({}) as Record<string, string>));
  spCfg.s = decodeSpotify(r);
  return spCfg.s;
}

/** Calls a Spotify op (see src-tauri/src/spotify/mod.rs). */
export function sp<T = unknown>(op: string, args: Record<string, unknown> = {}): Promise<T> {
  const s = spCfg.s;
  return invoke<T>("spotify_call", { op, args: { port: s.port, ...(s.device ? { device: s.device } : {}), ...args } });
}

export const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : String(e));

export interface SpStatus { connected: boolean; name: string; clientId: string; redirect: string; pc: string; scopes: string }
export interface SpNow { uri: string; title: string; artist: string; album: string; art: string; progressMs: number; durationMs: number; playing: boolean; shuffle: boolean; repeat: string; volume: number | null; here: boolean }
export interface SpPlaylist { id: string; name: string; uri: string; count: number; art: string }
