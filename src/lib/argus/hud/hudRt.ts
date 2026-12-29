// Argus's full HUD, main window side (loaded on "HUD on"). Shows or hides the HUD window (Rust argus_hud_show) and,
// while it shows, sends it a snapshot every two seconds: the weather (the owner's city, weather allowed, not
// offline; at most every 20 minutes), the Guardian's readings as bars, his tasks and what waits on you, the voice
// phase, what's playing (Omnex's own song or the PC's media session), the next calendar event (Mind). The latest
// cards reach the HUD window by themselves (it listens to the same panel event as the companion). Esc in the HUD
// (Rust watches the key) stops the snapshots. Tests: tests/ui/jarvisHud.test.mjs (model.ts) and jarvisHudScreen.
import { invoke } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { api } from "../../api";
import type { VoiceController } from "../../voice/controller";
import { addressOf } from "../../convo/replies";
import { activityRows, songTitle, systemCard } from "../talk/cards";
import { decodeTalk, parsePlace, type TalkSettings } from "../talk/settings";
import { parseWeather, weatherSay } from "../talk/weather";
import { HUD_ASK_EVENT, HUD_CLOSED_EVENT, HUD_DATA_EVENT, HUD_TICK_MS, WEATHER_MS, emptySnapshot, hudSay, nextEvent, type HudSnapshot, type HudSong } from "./model";

let shown = false;
let timer: number | null = null;
let stops: (() => void)[] = [];
let s: TalkSettings | null = null;
let weather: { at: number; text: string | null } = { at: 0, text: null };
let ctl: VoiceController | null = null;

export const hudShown = () => shown;

const offline = () => (typeof navigator !== "undefined" && navigator.onLine === false) || !!ctl?.env.offline;

async function weatherNow(t: TalkSettings): Promise<string | null> {
  const place = parsePlace(t.location);
  if (!place || !t.briefWeather || offline()) return null;
  if (Date.now() - weather.at < WEATHER_MS) return weather.text;
  const f = t.units === "f";
  const j = await invoke<unknown>("argus_weather", { lat: place.lat, lon: place.lon, fahrenheit: f }).catch(() => null);
  const w = j ? parseWeather(j, f ? "F" : "C") : null;
  weather = { at: Date.now(), text: w ? `${place.name.split(",")[0]} · ${weatherSay(w, "").line.replace(/^[\s:·-]+/, "")}` : null };
  return weather.text;
}

interface Track { title: string; artist: string; durationMs: number; positionMs: number; playing: boolean; app: string }

async function songNowAny(): Promise<HudSong | null> {
  const own = await import("../talk/song");
  const n = own.songPlaying() ? own.songNow() : null;
  if (n) return { title: songTitle(n.path), artist: "", pos: n.pos, len: n.len, playing: true, app: "Omnex" };
  // Spotify (spec 2026-12-27-spotify): art, liked and buttons when it's what plays.
  const spot = await import("../../spotify/runtime").then((m) => (m.spLive.started ? m.hudSong() : null)).catch(() => null);
  if (spot) return spot;
  const np = await invoke<{ track: Track | null }>("lyrics_now_playing").catch(() => null);
  const t = np?.track;
  return t && t.title ? { title: t.title, artist: t.artist, pos: t.positionMs / 1000, len: t.durationMs / 1000, playing: t.playing, app: t.app } : null;
}

async function systemNow() {
  const [{ guardianApi }, rules, gset] = await Promise.all([import("../guardian/api"), import("../guardian/rules"), import("../guardian/settings")]);
  const h = await guardianApi.health().catch(() => null);
  const raw = await api.settingsAll().catch(() => ({}) as Record<string, string>);
  const alerts = h ? rules.healthAlerts(h, gset.decodeGuardian(raw)) : [];
  const c = systemCard(h, alerts);
  return { meters: c.meters ?? [], status: c.status ?? "" };
}

async function nextNow() {
  const { mind } = await import("../mind/state");
  const e = nextEvent(mind.events, Date.now());
  return e ? { title: e.title, start: e.start, end: e.end, allDay: e.allDay, where: e.where } : null;
}

/** One snapshot of everything the HUD shows. */
export async function snapshot(): Promise<HudSnapshot> {
  const t = s ?? decodeTalk(await api.settingsAll().catch(() => ({})));
  const { activityNow } = await import("../talk/cardsRt");
  const [w, sys, a, song, next] = await Promise.all([
    weatherNow(t).catch(() => null),
    systemNow().catch(() => ({ meters: [], status: "No readings yet." })),
    activityNow(false, ctl ?? undefined).catch(() => null),
    songNowAny().catch(() => null),
    nextNow().catch(() => null),
  ]);
  return {
    ...emptySnapshot(),
    weather: w,
    meters: sys.meters,
    status: sys.status,
    network: offline() ? "Offline mode" : "Network online",
    tasks: a ? activityRows(a) : [],
    phase: ctl?.ui.phase ?? "off",
    song,
    next,
    motion: t.hudMotion,
    address: addressOf({ persona: "argus", address: t.address, name: t.callName }),
  };
}

async function push() {
  if (!shown) return;
  const snap = await snapshot().catch(() => null);
  if (snap && shown) await emit(HUD_DATA_EVENT, snap).catch(() => {});
}

function stopPump() {
  if (timer !== null) window.clearInterval(timer);
  timer = null;
  stops.forEach((f) => f());
  stops = [];
}

/** Shows or hides the HUD window. Returns whether it shows now. */
export async function hudShow(on: boolean): Promise<boolean> {
  if (!on) {
    shown = false;
    stopPump();
    await invoke("argus_hud_show", { on: false }).catch(() => {});
    return false;
  }
  s = decodeTalk(await api.settingsAll().catch(() => ({})));
  try {
    const { voiceCtl } = await import("../../companion/cmdKit");
    ctl = await voiceCtl();
  } catch {
    ctl = null;
  }
  await invoke("argus_hud_show", { on: true });
  shown = true;
  if (!stops.length) {
    const closed = listen(HUD_CLOSED_EVENT, () => {
      shown = false;
      stopPump();
    });
    const ask = listen<{ action?: string }>(HUD_ASK_EVENT, (e) => {
      const act = e.payload?.action ?? "";
      if (act === "off") void hudShow(false);
      else if (act.startsWith("sp:")) void import("../../spotify/runtime").then((m) => m.cardAction(act.slice(3))).then(() => push()).catch(() => {});
      // A HUD widget's button (lib/argus/hud/edit.ts): the same as saying it.
      else if (act.startsWith("do:")) void ctl?.handleTyped(act.slice(3).slice(0, 200));
      else void push();
    });
    stops = [() => void closed.then((f) => f()), () => void ask.then((f) => f())];
  }
  if (timer === null) timer = window.setInterval(() => void push(), HUD_TICK_MS);
  void push();
  return true;
}

/** "HUD on" / "HUD off" / "toggle the HUD". HUD off also clears the panels beside Argus. */
export async function hudVoice(op: string, speak?: (t: string) => Promise<void>): Promise<{ say: string; quiet?: boolean }> {
  const t = decodeTalk(await api.settingsAll().catch(() => ({})));
  const ev = op === "off" ? "off" : op === "toggle" ? "toggle" : "on";
  const was = shown;
  const address = addressOf({ persona: "argus", address: t.address, name: t.callName });
  const line = hudSay(ev, was, t.hud, address);
  if (!t.hud && ev !== "off") return { say: line };
  const want = ev === "on" ? true : ev === "off" ? false : !was;
  if (!want) {
    const { HUD_EVENT } = await import("../talk/hud");
    await emit(HUD_EVENT, { hide: "*" }).catch(() => {});
  }
  try {
    await hudShow(want);
  } catch (e) {
    return { say: `I couldn't bring up the HUD: ${e instanceof Error ? e.message : String(e)}` };
  }
  if (!line) return { say: "", quiet: true };
  if (speak) {
    void speak(line);
    return { say: "", quiet: true };
  }
  return { say: line };
}
