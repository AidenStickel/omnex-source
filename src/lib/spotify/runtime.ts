// Spotify for Argus at run time (main window; started after start-up by argus/control/boot.ts, its own lazy chunk).
// - Rust watches Windows' media session and sends only changes (omnex://spotify-track): no Web API polling. On a new
//   song, Spotify's own details (art, liked) are fetched once, when connected and something shows them.
// - A popup card on a song change (Argus out, HUD panels on), DJ announcements (off by default; Spotify ducks first).
// - Ducking: while Spotify plays, every 150 ms the welcome song's rule (welcomePlan.ts duckNow) decides; Spotify's own
//   mixer level drops to the ducking level and comes back (Rust, Windows' per-app volume: instant, no network).
// - The beat finder (Rust, the PC's sound) runs only while Spotify plays, the beat setting is on and Argus is out.
// - The HUD asks hudSong(); the Spotify card and the HUD refresh Spotify's details at most every 5 s while they show.
import { listen } from "@tauri-apps/api/event";
import { errText, loadSpotifyCfg, sp, spCfg, type SpNow, type SpStatus } from "./api";
import { SPOTIFY_CHANGED } from "./settings";
import { SONG_CARD_ID, djLine, shouldDuck, songCard, type Song } from "./talk";

export interface TrackEv { title: string; artist: string; album: string; durationMs: number; positionMs: number; playing: boolean; started: boolean }
export interface Details { uri: string; title: string; art: string; liked: boolean; durationMs: number; album: string; artist: string }

export const spLive = {
  started: false,
  connected: false,
  name: "",
  track: null as TrackEv | null,
  /** When the track event came (ms), to move the position on while playing. */
  at: 0,
  details: null as Details | null,
  ducked: false,
  beat: false,
  /** Last Web API refresh of the details (ms): at most every 5 s. */
  fetchedAt: 0,
};

export const POLL_MS = 5000;
const sameSong = (d: Details | null, t: TrackEv | null) => !!d && !!t && d.title.trim().toLowerCase() === t.title.trim().toLowerCase();

export async function refreshStatus(): Promise<SpStatus | null> {
  const st = await sp<SpStatus>("status").catch(() => null);
  if (st) (spLive.connected = st.connected), (spLive.name = st.name);
  return st;
}

/** Spotify's details for what plays (art as a data: picture, liked), at most every 5 s unless `force`. */
export async function fetchDetails(force = false): Promise<Details | null> {
  if (!spLive.connected) return null;
  if (!force && Date.now() - spLive.fetchedAt < POLL_MS) return spLive.details;
  spLive.fetchedAt = Date.now();
  const n = await sp<SpNow | null>("now").catch(() => null);
  if (!n?.uri) return spLive.details;
  const old = spLive.details?.uri === n.uri ? spLive.details : null;
  const art = old?.art ?? (n.art ? await sp<string>("art", { url: n.art }).catch(() => "") : "");
  const liked = old ? old.liked : await sp<{ liked: boolean }>("liked", { uri: n.uri }).then((r) => r.liked, () => false);
  spLive.details = { uri: n.uri, title: n.title, art, liked, durationMs: n.durationMs, album: n.album, artist: n.artist };
  return spLive.details;
}

/** Spotify's exact track for the lyrics feature, when it matches what plays. */
export function exactTrack(): { title: string; artist: string; album: string; durationMs: number } | null {
  const d = spLive.details;
  return d && sameSong(d, spLive.track) ? { title: d.title, artist: d.artist, album: d.album, durationMs: d.durationMs } : null;
}

/** Position now (s), moved on while playing. */
const posNow = (t: TrackEv) => (t.positionMs + (t.playing ? Date.now() - spLive.at : 0)) / 1000;

/** The HUD's now-playing panel (null = not Spotify, or the HUD setting is off). */
export async function hudSong() {
  const t = spLive.track;
  if (!spCfg.s.hud || !t?.title) return null;
  const d = spLive.connected ? await fetchDetails().catch(() => null) : null;
  const ok = sameSong(d, t);
  const len = t.durationMs / 1000;
  return { title: t.title, artist: t.artist, pos: Math.min(len || Infinity, posNow(t)), len, playing: t.playing, app: "Spotify", spotify: true, ...(ok && d?.art ? { art: d.art } : {}), ...(ok ? { liked: d!.liked } : {}) };
}

async function argusOut(): Promise<{ out: boolean; panels: boolean; address: "sir" | "name" | "none"; name: string; witty: boolean }> {
  const { talk } = await import("../argus/talk/state");
  return { out: talk.argus, panels: talk.s.panels, address: talk.s.address, name: talk.s.callName || talk.userName, witty: talk.s.wit !== "neutral" };
}

async function showSongCard(t: TrackEv) {
  if (!spCfg.s.cards) return;
  const a = await argusOut();
  if (!a.out || !a.panels) return;
  const { showPanel } = await import("../argus/talk/panels");
  const song: Song = { title: t.title, artist: t.artist, album: t.album };
  showPanel(songCard(song));
  const d = spLive.connected ? await fetchDetails(true).catch(() => null) : null;
  if (d && sameSong(d, spLive.track) && spLive.track?.title === t.title) showPanel(songCard({ ...song, art: d.art, liked: d.liked }));
}

async function dj(t: TrackEv) {
  if (!spCfg.s.dj) return;
  const a = await argusOut();
  const { voiceCtl } = await import("../companion/cmdKit");
  const ctl = await voiceCtl();
  if (!["off", "wake", "asleep", "idle", "follow"].includes(ctl.ui.phase)) return; // never over a conversation
  const line = djLine({ title: t.title, artist: t.artist, album: t.album }, { address: a.address, name: a.name, witty: a.witty });
  // Duck first, so the line is never over the song's vocals at full volume.
  await setDuck(true);
  await ctl.speak(line).catch(() => {});
  await setDuck(false);
}

async function setDuck(on: boolean) {
  if (on === spLive.ducked || (on && !spCfg.s.duckOn)) return;
  spLive.ducked = on;
  await sp("duck", { on, pct: spCfg.s.duck }).catch(() => (spLive.ducked = false));
}

async function setBeat(on: boolean) {
  if (on === spLive.beat) return;
  spLive.beat = on;
  await sp("beat", { on }).catch(() => (spLive.beat = false));
}

// ---------------------------------------------------------------- the loop while Spotify plays

let tick = 0;
let ticks = 0;
type LoopMods = { duckNow: (ui: { phase: string; status: string; partial: string }, speaking: boolean) => boolean; isSpeaking: () => boolean; ctl: { ui: { phase: string; status: string; partial: string } } | null };
let mods: LoopMods | null = null;
async function loop() {
  const t = spLive.track;
  if (!t?.playing) return stopLoop();
  if (!mods) {
    const [{ duckNow }, { isSpeaking }, { voiceCtl }] = await Promise.all([import("../argus/talk/welcomePlan"), import("../voice/v3/speechMeter"), import("../companion/cmdKit")]);
    mods = { duckNow, isSpeaking, ctl: await voiceCtl().catch(() => null) };
  }
  if (mods.ctl) await setDuck(shouldDuck(spCfg.s.duckOn, true, mods.duckNow(mods.ctl.ui, mods.isSpeaking())));
  // Every ~2 s: is Argus still out for the beat?
  if (ticks++ % 13 === 0) await setBeat(spCfg.s.beat && (await argusOut()).out);
}

function startLoop() {
  if (tick) return;
  ticks = 0;
  tick = window.setInterval(() => void loop().catch(() => {}), 150);
}

function stopLoop() {
  if (tick) window.clearInterval(tick);
  tick = 0;
  void setDuck(false);
  void setBeat(false);
}

let first = true;
function onTrack(ev: TrackEv) {
  const prev = spLive.track;
  spLive.track = ev.title ? ev : null;
  spLive.at = Date.now();
  if (!ev.title || !ev.playing) return stopLoop();
  startLoop();
  // The song already playing when Omnex opens gets no card or announcement.
  const wasFirst = first;
  first = false;
  if (ev.started && !(prev && prev.title === ev.title && prev.artist === ev.artist)) {
    spLive.fetchedAt = 0;
    if (wasFirst) return;
    void showSongCard(ev).catch(() => {});
    void dj(ev).catch(() => {});
  }
}

// ---------------------------------------------------------------- start

let unlisten: Promise<() => void> | null = null;
/** Start-up and after the Spotify card saves: the voice phrases (once), the settings, the watcher. */
export async function startSpotify(raw?: Record<string, string | undefined>) {
  const { installSpotify } = await import("../voice/spotifyCommands");
  installSpotify();
  const s = await loadSpotifyCfg(raw);
  if (!spLive.started) {
    spLive.started = true;
    unlisten = listen<TrackEv>("omnex://spotify-track", (e) => e.payload && onTrack(e.payload));
    window.addEventListener(SPOTIFY_CHANGED, () => void startSpotify().catch(() => {}));
  }
  await refreshStatus();
  const wanted = s.log || s.cards || s.dj || s.duckOn || s.beat || s.hud || s.hands || s.gestures;
  await sp("watch", { on: wanted, log: s.log }).catch(() => {});
  if (!wanted) stopLoop();
}

export function stopSpotify() {
  stopLoop();
  void unlisten?.then((f) => f());
  unlisten = null;
  spLive.started = false;
}

/** A popup card's or the HUD's button: like, next, previous, pause, resume. */
export async function cardAction(op: string): Promise<string> {
  const { runSpotifyOp } = await import("./ops");
  const r = await runSpotifyOp(op, {});
  if (op === "like" && spLive.details) {
    spLive.details.liked = true;
    const t = spLive.track;
    if (t) void import("../argus/talk/panels").then((m) => m.showPanel(songCard({ title: t.title, artist: t.artist, album: t.album, art: spLive.details?.art, liked: true }))).catch(() => {});
  }
  return r.say;
}

export const songCardId = SONG_CARD_ID;
export const spError = errText;
