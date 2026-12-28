// Spotify for Argus: its settings (owner's 12 answers, 2026-12-27; spec docs/superpowers/specs/2026-12-27-spotify.md).
// This PC's own key (`device.` keys never sync): the Client ID of the owner's Spotify developer app (not a secret;
// the sign-in token lives only in Windows' credential store, in Rust), the loopback port, and every switch. Pure:
// tests in tests/ui/spotifyLogic.test.mjs.

export const SPOTIFY_KEY = "device.argus.spotify";
export const SPOTIFY_CHANGED = "omnex:spotify-changed";
export const DEFAULT_PORT = 43117;

export interface SpotifySettings {
  /** The Client ID from the owner's own Spotify developer app (32 letters and numbers). */
  clientId: string;
  /** The loopback port in the redirect address (http://127.0.0.1:<port>/callback). */
  port: number;
  /** Another device name to use instead of this PC's name ("" = this PC). Phones and speakers never count. */
  device: string;
  /** DJ announcements: a short line when a song starts (off by default). */
  dj: boolean;
  /** Spotify's level while Argus listens or speaks, percent of where it was. */
  duck: number;
  /** Lower Spotify while Argus listens or speaks. */
  duckOn: boolean;
  /** Camera gestures (swipe, palm, thumbs up) act on Spotify. */
  gestures: boolean;
  /** Hands on screen and gloves: pinch-and-turn for volume, flick to skip. */
  hands: boolean;
  /** Argus's rings react to the beat. */
  beat: boolean;
  /** A popup card when the song changes. */
  cards: boolean;
  /** Spotify in the HUD's now-playing panel (art and buttons). */
  hud: boolean;
  /** The private listening log ("What was that song I played yesterday?"). */
  log: boolean;
}

export const SPOTIFY_DEFAULTS: SpotifySettings = {
  clientId: "", port: DEFAULT_PORT, device: "", dj: false, duck: 25, duckOn: true, gestures: true, hands: true, beat: true, cards: true, hud: true, log: true,
};

const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : d);

/** A Client ID looks like Spotify's: 32 hex characters. */
export const validClientId = (id: string) => /^[0-9a-f]{32}$/i.test(id.trim());

export function decodeSpotify(raw: Record<string, string | undefined>): SpotifySettings {
  let v: Record<string, unknown> = {};
  try {
    v = JSON.parse(raw[SPOTIFY_KEY] || "{}") ?? {};
  } catch {
    v = {};
  }
  const d = SPOTIFY_DEFAULTS;
  const id = typeof v.clientId === "string" ? v.clientId.trim() : "";
  return {
    clientId: validClientId(id) ? id : "",
    port: num(v.port, d.port, 1024, 65535),
    device: typeof v.device === "string" ? v.device.trim().slice(0, 64) : "",
    dj: bool(v.dj, d.dj),
    duck: num(v.duck, d.duck, 0, 90),
    duckOn: bool(v.duckOn, d.duckOn),
    gestures: bool(v.gestures, d.gestures),
    hands: bool(v.hands, d.hands),
    beat: bool(v.beat, d.beat),
    cards: bool(v.cards, d.cards),
    hud: bool(v.hud, d.hud),
    log: bool(v.log, d.log),
  };
}

export const encodeSpotify = (s: SpotifySettings) => JSON.stringify(s);

/** The exact redirect address to paste into the Spotify developer app. */
export const redirectUri = (port: number) => `http://127.0.0.1:${port}/callback`;
