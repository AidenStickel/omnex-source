// Argus Control: Home Assistant by voice (owner's answer 5). UNTESTED on a real hub: the owner has none yet.
// The hub's address and token are saved and used only on the PC side (src-tauri/src/argus_control_ha.rs); this
// file finds the device a phrase means ("the desk lamp" → light.desk_lamp) and picks the service. Lights,
// switches, fans, input booleans, scenes and media players (TVs, speakers) only. The device list is cached here
// so voice phrases can match without waiting. Tests: tests/ui/argusControl.test.mjs.
import { colorHex, hexRgb } from "./colors.ts";
import type { Invoke } from "./signalrgb.ts";

export interface HaEntity { id: string; domain: string; name: string; state: string }
export interface HaPlan { domain: string; service: string; entity: string; data?: Record<string, unknown> }

/** The cached device list (filled at start-up when Home Assistant is on, and by "find my smart home devices"). */
export const haCache: { list: HaEntity[]; at: number } = { list: [], at: 0 };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim().replace(/^(the|my|our) /, "");

/** The device a spoken name means, optionally only in some domains. */
export function findEntity(words: string, list: HaEntity[], domains?: string[]): HaEntity | null {
  const w = norm(words);
  if (!w) return null;
  const pool = domains ? list.filter((e) => domains.includes(e.domain)) : list;
  const names = (e: HaEntity) => [norm(e.name), norm(e.id.split(".")[1]?.replace(/_/g, " ") ?? "")];
  return pool.find((e) => names(e).includes(w)) ?? (w.length >= 3 ? pool.find((e) => names(e).some((n) => n.split(" ").length > 1 && (n.includes(w) || w.includes(n)))) : undefined) ?? null;
}

/** What a phrase does to a device: on, off, toggle, play, pause, stop, next, previous, volume N/up/down, mute, brightness N, a color. */
export function haPlan(op: string, e: HaEntity, value = ""): HaPlan | null {
  const p = (service: string, data?: Record<string, unknown>): HaPlan => ({ domain: e.domain, service, entity: e.id, ...(data ? { data } : {}) });
  const onoff = ["light", "switch", "fan", "input_boolean", "media_player"].includes(e.domain);
  switch (op) {
    case "on": return e.domain === "scene" ? p("turn_on") : onoff ? p("turn_on") : null;
    case "off": return onoff ? p("turn_off") : null;
    case "toggle": return onoff && e.domain !== "media_player" ? p("toggle") : null;
    case "brightness": {
      const n = Number(value);
      return e.domain === "light" && Number.isFinite(n) ? p("turn_on", { brightness_pct: Math.max(0, Math.min(100, n)) }) : null;
    }
    case "color": {
      const hex = colorHex(value);
      return e.domain === "light" && hex ? p("turn_on", { rgb_color: hexRgb(hex) }) : null;
    }
  }
  if (e.domain !== "media_player") return null;
  switch (op) {
    case "play": return p("media_play");
    case "pause": return p("media_pause");
    case "stop": return p("media_stop");
    case "next": return p("media_next_track");
    case "previous": return p("media_previous_track");
    case "volume_up": return p("volume_up");
    case "volume_down": return p("volume_down");
    case "mute": return p("volume_mute", { is_volume_muted: true });
    case "unmute": return p("volume_mute", { is_volume_muted: false });
    case "volume": {
      const n = Number(value);
      return Number.isFinite(n) ? p("volume_set", { volume_level: Math.max(0, Math.min(100, n)) / 100 }) : null;
    }
  }
  return null;
}

const DONE: Record<string, string> = {
  turn_on: "on", turn_off: "off", toggle: "switched", media_play: "playing", media_pause: "paused", media_stop: "stopped",
  media_next_track: "next", media_previous_track: "back one", volume_set: "volume set", volume_up: "louder", volume_down: "quieter", volume_mute: "done",
};
/** "Desk lamp on." */
export const planLine = (e: HaEntity, pl: HaPlan) => `${e.name} ${DONE[pl.service] ?? "done"}.`;

export async function refreshHa(invoke: Invoke): Promise<HaEntity[]> {
  const list = await invoke<HaEntity[]>("argus_ha_states");
  haCache.list = Array.isArray(list) ? list : [];
  haCache.at = Date.now();
  return haCache.list;
}

export async function haRun(invoke: Invoke, pl: HaPlan): Promise<void> {
  await invoke("argus_ha_service", { domain: pl.domain, service: pl.service, entity: pl.entity, data: pl.data ?? null });
}

/** Spoken summary of the device list. */
export function haSummary(list: HaEntity[]): string {
  if (!list.length) return "I don't see any lights, switches, fans, scenes or media players in Home Assistant.";
  const by = (d: string) => list.filter((e) => e.domain === d).length;
  const parts = [["light", "light", "lights"], ["switch", "switch", "switches"], ["fan", "fan", "fans"], ["media_player", "TV or speaker", "TVs or speakers"], ["scene", "scene", "scenes"]]
    .map(([d, one, many]) => [by(d), one, many] as const).filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  return `Home Assistant has ${parts.join(", ")}.`;
}
