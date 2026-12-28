// Argus's full HUD (owner's answer 9, 2026-12-27, spec docs/superpowers/specs/2026-12-27-jarvis-next.md): what the
// helmet-style overlay shows and where. The main window gathers a snapshot every couple of seconds while it's on
// (hudRt.ts) and sends it to the HUD window (HudWindow.tsx), which lays the panels out across the monitors:
//   main monitor        the time and date on top, Argus's rings in the middle with what he's doing, now playing below
//   left of main        system status (Guardian: CPU, GPU, VRAM, RAM, drives, network)
//   right of main       his tasks and what waits on you, the next calendar event
//   next one right      the latest cards and the weather
// With fewer monitors the groups share one (left and right columns). Pure: tests in tests/ui/jarvisHud.test.mjs.
import type { Scr } from "../talk/monitors.ts";
import type { CardRow, Meter } from "../talk/cardModel.ts";

export type HudPanel = "clock" | "rings" | "song" | "system" | "tasks" | "calendar" | "cards" | "weather";
export type Col = "left" | "center" | "right";

/** Main → HUD window: the snapshot. */
export const HUD_DATA_EVENT = "omnex://argus-hud-data";
/** HUD window → main: it has loaded and wants a snapshot now (and its button presses: "off", "open:<page>"). */
export const HUD_ASK_EVENT = "omnex://argus-hud-ask";
/** Rust → every window: Esc (or HUD off) hid the HUD. */
export const HUD_CLOSED_EVENT = "omnex://argus-hud-closed";
/** How often the main window sends a fresh snapshot while the HUD shows (ms). */
export const HUD_TICK_MS = 2000;
/** Weather is fetched at most this often while the HUD is used (ms). */
export const WEATHER_MS = 20 * 60_000;

/** `spotify`: Spotify on this PC (the panel adds its buttons); `art` a data: picture; `liked` in the owner's library. */
export interface HudSong { title: string; artist: string; pos: number; len: number; playing: boolean; app: string; spotify?: boolean; art?: string; liked?: boolean }
export interface HudEvent { title: string; start: number; end: number; allDay: boolean; where: string }

export interface HudSnapshot {
  at: number;
  /** "Denver · 41°F, clear" (only with the city set, weather allowed and not offline). */
  weather: string | null;
  /** System status bars and the status line (cards.ts systemCard's parts). */
  meters: Meter[];
  status: string;
  /** "Network: online" / "offline mode". */
  network: string;
  /** His tasks and what waits on you (cards.ts activityRows). */
  tasks: CardRow[];
  /** The voice phase ("listening", "working", "speaking", "wake", "asleep", "off"…). */
  phase: string;
  song: HudSong | null;
  next: HudEvent | null;
  motion: "subtle" | "full" | "off";
  /** The owner's form of address for the greeting line (", sir"). */
  address: string;
}

export const emptySnapshot = (now = Date.now()): HudSnapshot => ({ at: now, weather: null, meters: [], status: "", network: "", tasks: [], phase: "off", song: null, next: null, motion: "subtle", address: "" });

/** The panels that show now: the time, the rings, system and tasks always; the rest only with something in them. */
export function visiblePanels(s: HudSnapshot, cardCount: number): HudPanel[] {
  const out: HudPanel[] = ["clock", "rings", "system", "tasks"];
  if (s.song) out.push("song");
  if (s.next) out.push("calendar");
  if (cardCount > 0) out.push("cards");
  if (s.weather) out.push("weather");
  return out;
}

const GROUP: Record<HudPanel, "A" | "B" | "C" | "D"> = { clock: "A", rings: "A", song: "A", system: "B", tasks: "C", calendar: "C", cards: "D", weather: "D" };
const ORDER: HudPanel[] = ["clock", "rings", "song", "system", "tasks", "calendar", "cards", "weather"];

export interface Placed { panel: HudPanel; screen: number; col: Col }

/** Where each visible panel goes: its monitor (index into `screens`) and column. `main` = the main monitor's index. */
export function hudLayout(screens: Scr[], main: number, panels: HudPanel[]): Placed[] {
  if (!screens.length) return [];
  const m = main >= 0 && main < screens.length ? main : 0;
  const order = screens.map((s, i) => ({ i, c: (s.left + s.right) / 2 })).sort((a, b) => a.c - b.c).map((x) => x.i);
  const at = order.indexOf(m);
  const left = order[at - 1];
  const right = order[at + 1];
  const right2 = order[at + 2];
  const B = left ?? right ?? m;
  const C = right !== undefined && right !== B ? right : order.find((i) => i !== m && i !== B) ?? m;
  const D = right2 !== undefined && right2 !== B && right2 !== C ? right2 : order.find((i) => i !== m && i !== B && i !== C) ?? C;
  // On the main monitor the rings own the middle: system goes left, the rest right. Elsewhere a panel is centered.
  const col = (g: "A" | "B" | "C" | "D", scr: number): Col => (g === "A" || scr !== m ? "center" : g === "B" ? "left" : "right");
  const scrOf = { A: m, B, C, D };
  return ORDER.filter((p) => panels.includes(p)).map((p) => {
    const g = GROUP[p];
    return { panel: p, screen: scrOf[g], col: col(g, scrOf[g]) };
  });
}

// ---------------------------------------------------------------- showing and hiding

export type HudEventName = "on" | "off" | "toggle" | "esc" | "closed";

/** Whether the HUD shows after an event: on/off/toggle by voice, Esc and "closed" (from Rust) always hide it. */
export function nextShown(shown: boolean, ev: HudEventName): boolean {
  if (ev === "on") return true;
  if (ev === "toggle") return !shown;
  return false;
}

/** What Argus says. `allowed` = the HUD switch (Companion page) is on. */
export function hudSay(ev: HudEventName, wasShown: boolean, allowed: boolean, address: string): string {
  if (!allowed && ev !== "off") return "The full HUD is off. Turn it on in Companion, Argus: talk.";
  const on = nextShown(wasShown, ev);
  if (on) return wasShown ? `The HUD is already up${address}.` : `HUD online${address}.`;
  return wasShown ? `HUD offline${address}.` : "";
}

/** The motion actually used: reduced motion in Settings (or the system) always means still. */
export const motionOf = (pick: HudSnapshot["motion"], reduce: boolean): HudSnapshot["motion"] => (reduce ? "off" : pick);

// ---------------------------------------------------------------- words on the panels

/** "10:42 PM" and "Sunday, December 27". */
export function clockParts(now: number): { time: string; date: string } {
  const d = new Date(now);
  return { time: d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }), date: d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" }) };
}

/** What he's doing, in a few words under the rings. */
export function phaseLine(phase: string, tasks: CardRow[]): string {
  if (tasks.some((t) => t.tag === "waiting")) return "Waiting on you";
  switch (phase) {
    case "listening": case "command": return "Listening";
    case "working": case "thinking": return "Working on it";
    case "speaking": return "Speaking";
    case "confirm": case "slot": case "ask": return "Waiting on you";
    case "off": return "Voice off";
    default: return tasks.length ? "On it" : "Standing by";
  }
}

/** The next event that hasn't ended (the soonest first), within the next day. */
export function nextEvent<E extends HudEvent>(events: E[], now: number): E | null {
  return [...events].filter((e) => e.end > now && e.start < now + 24 * 3_600_000).sort((a, b) => a.start - b.start)[0] ?? null;
}

/** "Now", "in 25 min", "in 2 h 5 min", "all day". */
export function whenLine(e: HudEvent, now: number): string {
  if (e.allDay) return "All day";
  if (e.start <= now) return "Now";
  const mins = Math.round((e.start - now) / 60000);
  if (mins < 60) return `In ${Math.max(1, mins)} min`;
  const h = Math.floor(mins / 60);
  const r = mins % 60;
  return `In ${h} h${r ? ` ${r} min` : ""}`;
}

/** "3:05 / 4:12". */
export const songTime = (pos: number, len: number) => {
  const f = (s: number) => `${Math.floor(Math.max(0, s) / 60)}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, "0")}`;
  return len > 0 ? `${f(pos)} / ${f(len)}` : f(pos);
};
