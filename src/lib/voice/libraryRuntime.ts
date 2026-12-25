// Voice library in the window: loads the three sources through the backend, plays previews and saves the
// main voice, favorites and recent voices (per computer). The rules are in library.ts (tested there).
import { invoke } from "@tauri-apps/api/core";
import { api } from "../api";
import { encodePref, PREF_KEYS, VOICE_PREFS_CHANGED, type VoicePrefs } from "./engines";
import { engineForUrl, LIBRARY_KEYS, mainVoicePrefs, mergeVoices, parseKeyList, pushRecent, sampleLine, setKnownVoices, SPEECH_SERVERS, toggleFavorite, type LibraryVoice, type VoiceEngine, type VoiceSources } from "./library";

export interface LoadedLibrary {
  voices: LibraryVoice[];
  notes: string[];
  path: string;
  found: boolean;
  libraryError: string | null;
  kokoroIds: string[];
}

interface NaturalStatus { ready: boolean; models: { voices: string[] }[] }
interface LibraryRead { path: string; found: boolean; raw: unknown; error: string | null }
interface ServerVoices { ready: boolean; raw: unknown }

let cache: { at: number; key: string; data: LoadedLibrary } | null = null;

/** Every voice from Kokoro, the speech servers (Orpheus, Chatterbox and the one in settings) and the library file. */
export async function loadVoiceLibrary(serverUrl: string, force = false): Promise<LoadedLibrary> {
  if (!force && cache && cache.key === serverUrl && Date.now() - cache.at < 15000) return cache.data;
  const servers: { engine: VoiceEngine; url: string }[] = [...SPEECH_SERVERS];
  const own = serverUrl.trim().replace(/\/+$/, "");
  if (own && engineForUrl(own) === "server") servers.push({ engine: "server", url: own });
  const [nat, lib, ...srv] = await Promise.all([
    invoke<NaturalStatus>("natural_voice_status", { root: null }).catch(() => ({ ready: false, models: [] }) as NaturalStatus),
    invoke<LibraryRead>("voice_library_read").catch((e) => ({ path: "", found: false, raw: null, error: String(e) }) as LibraryRead),
    ...servers.map((s) => invoke<ServerVoices>("voice_server_voices", { url: s.url }).catch(() => ({ ready: false, raw: null }) as ServerVoices)),
  ]);
  const kokoroIds = nat.models[0]?.voices ?? [];
  const sources: VoiceSources = {
    kokoro: { ready: nat.ready, voices: kokoroIds },
    servers: servers.map((s, i) => ({ ...s, ready: srv[i].ready, raw: srv[i].raw })),
    library: { found: lib.found, raw: lib.raw },
  };
  const merged = mergeVoices(sources);
  setKnownVoices(merged.voices.map((v) => v.name));
  const data: LoadedLibrary = { ...merged, path: lib.path, found: lib.found, libraryError: lib.error, kokoroIds };
  cache = { at: Date.now(), key: serverUrl, data };
  return data;
}

export function forgetLibraryCache() {
  cache = null;
}

/** A playable data URL: the preview file or clip, or the voice saying a sample line. */
export async function previewUrl(v: LibraryVoice, speed: number): Promise<string> {
  if (v.preview?.kind === "file") {
    try {
      return await invoke<string>("voice_library_preview", { preview: v.preview.path });
    } catch {
      /* fall through to a spoken sample */
    }
  }
  if (v.preview?.kind === "server" && v.serverUrl) {
    try {
      return await invoke<string>("voice_server_preview", { url: v.serverUrl, path: v.preview.path });
    } catch {
      /* fall through */
    }
  }
  if (v.engine === "kokoro") return invoke<string>("voice_tts_local", { text: sampleLine(v), sid: v.sid ?? 0, speed });
  return invoke<string>("voice_speak_server", { url: v.serverUrl, voice: v.id, text: sampleLine(v), speed });
}

let playing: HTMLAudioElement | null = null;
export async function playPreview(v: LibraryVoice, speed: number): Promise<void> {
  const url = await previewUrl(v, speed);
  playing?.pause();
  playing = new Audio(url);
  await playing.play();
}

/** The saved favorites and recent voices. */
export async function loadLists(): Promise<{ favorites: string[]; recent: string[] }> {
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  return { favorites: parseKeyList(raw[LIBRARY_KEYS.favorites]), recent: parseKeyList(raw[LIBRARY_KEYS.recent]) };
}

export async function setFavorite(key: string, on: boolean): Promise<string[]> {
  const { favorites } = await loadLists();
  const next = favorites.includes(key) === on ? favorites : toggleFavorite(favorites, key);
  await api.settingsSet(LIBRARY_KEYS.favorites, JSON.stringify(next));
  return next;
}

/** Makes `v` the main voice (and the most recent one). */
export async function makeMainVoice(v: LibraryVoice): Promise<Partial<VoicePrefs>> {
  const patch = mainVoicePrefs(v) as Partial<VoicePrefs>;
  for (const [k, val] of Object.entries(patch)) await api.settingsSet(PREF_KEYS[k as keyof VoicePrefs], encodePref(val as VoicePrefs[keyof VoicePrefs]));
  const { recent } = await loadLists();
  await api.settingsSet(LIBRARY_KEYS.recent, JSON.stringify(pushRecent(recent, v.key)));
  window.dispatchEvent(new Event(VOICE_PREFS_CHANGED));
  return patch;
}
