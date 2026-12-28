// Spotify by voice, the work (main window, lazy): runs the steps parse.ts makes, upgrades "play …" (play_media) and
// "what's playing" when Spotify is connected, and keeps working without a connection where it can: pause, resume,
// next and previous fall back to the PC's media keys, Spotify's volume to its mixer level on this PC. Everything else
// says plainly what's missing ("Spotify isn't connected. Open the Spotify card to connect.").
import { invoke } from "@tauri-apps/api/core";
import type { RunResult } from "../voice/registry";
import { errText, sp, spCfg } from "./api";
import { playKind, timeRange } from "./parse";
import { refreshStatus, spLive } from "./runtime";
import { SPOTIFY_CHANGED, SPOTIFY_KEY, encodeSpotify } from "./settings";
import { aboutSay, historySay, playRoute, type Play } from "./talk";

export const NOT_CONNECTED = "Spotify isn't connected. Open the Spotify card to connect.";
const MEDIA: Record<string, string> = { pause: "pause", resume: "play", next: "next", previous: "previous" };
const LOCAL = new Set(["pause", "resume", "next", "previous", "volume", "about", "history", "dj", "setup", "disconnect"]);

async function connected(): Promise<boolean> {
  if (!spLive.started || !spLive.connected) await refreshStatus();
  return spLive.connected;
}

const say = (text: string): RunResult => ({ say: text });

/** Spotify's volume on this PC without a connection: its mixer level. */
async function localVolume(how: string, n?: number): Promise<RunResult> {
  const cur = await sp<{ level: number | null }>("local_volume").catch(() => null);
  if (!cur || cur.level == null) return say("That needs Spotify open on this PC.");
  const pct = Math.round(cur.level * 100);
  const next = Math.max(0, Math.min(100, how === "up" ? pct + (n ?? 10) : how === "down" ? pct - (n ?? 10) : n ?? pct));
  await sp("local_volume", { level: next / 100 });
  return say(`Spotify volume ${next} percent.`);
}

export async function runSpotifyOp(op: string, a: Record<string, unknown>): Promise<RunResult> {
  const on = await connected();
  if (!on && !LOCAL.has(op)) return say(NOT_CONNECTED);
  try {
    switch (op) {
      case "pause":
      case "resume":
      case "next":
      case "previous":
        if (!on) {
          await invoke("pc_action", { kind: "media", args: { op: MEDIA[op] }, confirmed: true });
          return say(op === "pause" ? "Paused." : op === "resume" ? "Playing." : op === "next" ? "Skipped." : "Going back.");
        }
        break;
      case "volume":
        if (!on) return await localVolume(String(a.how ?? "to"), typeof a.n === "number" ? a.n : undefined);
        break;
      case "about": {
        const what = a.what === "album" ? "album" : a.what === "song" ? "song" : "artist";
        const d = on ? await (await import("./runtime")).fetchDetails(true).catch(() => null) : null;
        const t = spLive.track;
        return say(aboutSay(d ? { title: d.title, artist: d.artist, album: d.album } : t ? { title: t.title, artist: t.artist, album: t.album } : null, what));
      }
      case "history": {
        if (!spCfg.s.log) return say("The listening log is off. Turn it on in the Spotify card.");
        const r = timeRange(String(a.when ?? ""), new Date());
        const q = String(a.q ?? "");
        const plays = await sp<Play[]>("log_find", q ? { from: 0, to: Date.now() + 1, q, limit: 5 } : { from: r.from, to: r.to, limit: 20 });
        return say(historySay(plays ?? [], r.say, q, Date.now()));
      }
      case "dj": {
        const next = { ...spCfg.s, dj: a.on === true };
        await (await import("../api")).api.settingsSet(SPOTIFY_KEY, encodeSpotify(next));
        spCfg.s = next;
        window.dispatchEvent(new Event(SPOTIFY_CHANGED));
        return say(next.dj ? "DJ announcements are on. I'll name each song as it starts." : "DJ announcements are off.");
      }
      case "setup": {
        const { NAVIGATE } = await import("../api");
        window.dispatchEvent(new CustomEvent(NAVIGATE, { detail: "companion" }));
        return say(on ? `Spotify is connected${spLive.name ? ` as ${spLive.name}` : ""}. The Spotify card is on the Companion page.` : "Open the Spotify card on the Companion page and follow the steps to connect.");
      }
      case "disconnect":
        await sp("disconnect");
        spLive.connected = false;
        return say("Spotify is disconnected. I forgot the sign-in on this PC.");
    }
    const r = await sp<{ say?: string }>(op, a);
    return say(r?.say || "Done.");
  } catch (e) {
    return say(errText(e));
  }
}

/** The voice action "spotify" / "spotify_confirm" (the confirm one was already said yes to). */
export async function runSpotify(a: Record<string, unknown>): Promise<RunResult> {
  const { op, ...rest } = a;
  // Voice steps carry text: numbers back to numbers for Rust.
  if (typeof rest.n === "string" && /^\d+$/.test(rest.n)) rest.n = Number(rest.n);
  return runSpotifyOp(String(op ?? ""), rest);
}

/** "play …": Spotify's own search on this PC when connected; null = use the old way (search link / YouTube). */
export async function playOnSpotify(query: string, app: string): Promise<RunResult | null> {
  if (playRoute(await connected(), app) !== "api") return null;
  const k = playKind(query);
  try {
    const r = await sp<{ say: string }>("play", { query: k.q, kind: k.kind });
    return say(r.say);
  } catch (e) {
    const msg = errText(e);
    // Signed out or offline: the old way still opens Spotify's search.
    if (/isn't connected|Offline mode/.test(msg)) return null;
    return say(msg);
  }
}

/** "What's playing?" from Spotify when it's what plays here; null = the old answer. */
export async function whatsPlayingSpotify(): Promise<RunResult | null> {
  if (!spLive.track?.title) return null;
  return runSpotifyOp("about", { what: "song" });
}
