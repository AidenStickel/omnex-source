// Camera Part 6: the gesture manager's settings (spec "Part 6: a tidier Camera page and a gesture manager"). Every
// gesture the camera acts on outside games (the 8 hand gestures, the signs and moves, finger counts 1-5 and your
// taught gestures) can be turned on or off, given another action, a sensitivity, or deleted (a built-in is hidden
// until Restore defaults). Kept in one raw setting, `camera.gestures` (JSON of only what differs from the defaults);
// without it, the old "Sign and move commands" (Off / A few / Many) and its custom map migrate with no change in
// behavior. Pure: tests/ui/cameraGestureManager.test.mjs.
import { cameraKey } from "./settings.ts";

/** Careful / Normal / Easy; "" = the default (the 8 hand gestures follow Gesture sensitivity in Settings). */
export type Sens = "" | "careful" | "normal" | "easy";
export const SENS: Sens[] = ["careful", "normal", "easy"];
export const SENS_LABEL: Record<Sens, string> = { "": "Default", careful: "Careful", normal: "Normal", easy: "Easy" };

/** Built-in actions a gesture can run instead of its default; "say:<text>" runs any voice command. "mouseMode" turns
 *  the hands-free mouse on or off (mouse/control.ts); it is the one action that still runs while mouse mode is on. */
export const ACTIONS = ["nextSong", "previousSong", "pauseMedia", "stopTalking", "wake", "yes", "no", "like", "dislike", "mouseMode", "none"] as const;
export type BuiltInAction = (typeof ACTIONS)[number];
export const ACTION_LABEL: Record<BuiltInAction, string> = {
  nextSong: "Next song",
  previousSong: "Previous song",
  pauseMedia: "Pause or play music",
  stopTalking: "Stop Omnex talking",
  wake: "Wake Omnex (listen)",
  yes: "Yes",
  no: "No",
  like: "Like",
  dislike: "Dislike",
  mouseMode: "Mouse mode on / off",
  none: "Nothing",
};

export interface ItemCfg {
  on?: boolean;
  /** "" = the default action (with its context rules); a built-in action; or "say:<voice command>". */
  action?: string;
  sens?: Sens;
  /** A deleted built-in (comes back with Restore defaults). */
  hidden?: boolean;
  /** Keeps the question meaning (thumbs / OK = yes or no) with a changed action: set only by the migration. */
  ctx?: boolean;
}
export interface Item {
  on: boolean;
  action: string;
  sens: Sens;
  hidden: boolean;
  ctx: boolean;
}
export interface GestureCfg {
  items: Record<string, ItemCfg>;
}

export const GESTURES_SETTING = "gestures";
/** Taught gestures without an entry of their own follow this one. */
export const CUSTOM_ALL = "sign:custom:*";
export const isCustom = (id: string) => id.startsWith("sign:custom:");
export const customKey = (customId: string) => `sign:custom:${customId}`;

const BASE: Item = { on: true, action: "", sens: "", hidden: false, ctx: false };

export function validAction(a: unknown): a is string {
  if (typeof a !== "string") return false;
  if (a === "") return true;
  if ((ACTIONS as readonly string[]).includes(a)) return true;
  return a.startsWith("say:") && a.slice(4).trim().length > 0 && a.length <= 204;
}

/** A voice command as an action ("open music" → "say:open music"); empty text = the default. */
export const sayAction = (text: string) => (text.trim() ? `say:${text.trim().slice(0, 200)}` : "");

function cleanItem(o: unknown): ItemCfg | null {
  if (!o || typeof o !== "object") return null;
  const r = o as Record<string, unknown>;
  const out: ItemCfg = {};
  if (typeof r.on === "boolean") out.on = r.on;
  if (validAction(r.action)) out.action = r.action;
  if (typeof r.sens === "string" && (SENS as string[]).includes(r.sens)) out.sens = r.sens as Sens;
  if (r.hidden === true) out.hidden = true;
  if (r.ctx === true) out.ctx = true;
  return out;
}

/** The settings for one gesture (a taught gesture without its own entry follows CUSTOM_ALL). */
export function itemOf(cfg: GestureCfg, id: string): Item {
  const wild = isCustom(id) && id !== CUSTOM_ALL ? cfg.items[CUSTOM_ALL] : undefined;
  return { ...BASE, ...(wild ?? {}), ...(cfg.items[id] ?? {}) };
}

/** Only what differs from the defaults is kept. */
function normalize(cfg: GestureCfg): GestureCfg {
  const items: Record<string, ItemCfg> = {};
  for (const [id, raw] of Object.entries(cfg.items)) {
    const base = isCustom(id) && id !== CUSTOM_ALL ? { ...BASE, ...(cfg.items[CUSTOM_ALL] ?? {}) } : BASE;
    const o: ItemCfg = {};
    if (raw.on !== undefined && raw.on !== base.on) o.on = raw.on;
    if (raw.action !== undefined && raw.action !== base.action) o.action = raw.action;
    if (raw.sens !== undefined && raw.sens !== base.sens) o.sens = raw.sens;
    if (raw.hidden && !isCustom(id)) o.hidden = true;
    if (raw.ctx && o.action) o.ctx = true;
    if (Object.keys(o).length) items[id] = o;
  }
  return { items };
}

/** The old setting ("off" / "few" / "many" + a JSON map of sign or move → command) as per-gesture settings. */
export function migrateSigns(mode: string | undefined, rawMap: string | undefined, ids: string[]): GestureCfg {
  const items: Record<string, ItemCfg> = {};
  const m = mode === "off" || mode === "many" ? mode : "few";
  if (m === "off") {
    // Nothing ran: every sign, move and finger count, and every taught gesture.
    for (const id of ids) items[id] = { on: false };
    items[CUSTOM_ALL] = { on: false };
    return normalize({ items });
  }
  // "A few" ignored the custom map, so taught gestures ran nothing.
  items[CUSTOM_ALL] = { on: false };
  if (m === "many") {
    let map: Record<string, unknown> = {};
    try {
      const o = JSON.parse(rawMap ?? "{}");
      if (o && typeof o === "object" && !Array.isArray(o)) map = o;
    } catch {
      map = {};
    }
    for (const [id, v] of Object.entries(map)) {
      if (typeof v !== "string" || !v.trim() || id.length > 80) continue;
      // OK, the air-drawn check and X still answered a waiting question with a custom command.
      items[id] = { on: true, action: sayAction(v), ...(["sign:ok", "draw:check", "draw:x"].includes(id) ? { ctx: true } : {}) };
    }
  }
  return normalize({ items });
}

/** The gesture settings from the raw store (`ids` = the signs, moves and counts the old setting covered). */
export function decodeGestures(raw: Record<string, string | undefined>, ids: string[]): GestureCfg {
  const v = raw[cameraKey(GESTURES_SETTING)];
  if (v) {
    try {
      const o = JSON.parse(v);
      if (o && typeof o === "object" && o.items && typeof o.items === "object" && !Array.isArray(o.items)) {
        const items: Record<string, ItemCfg> = {};
        for (const [id, it] of Object.entries(o.items as Record<string, unknown>)) {
          const c = id.length <= 80 ? cleanItem(it) : null;
          if (c) items[id] = c;
        }
        return normalize({ items });
      }
    } catch {
      // broken: fall back to the old setting below
    }
  }
  return migrateSigns(raw[cameraKey("signCmds")], raw[cameraKey("signMap")], ids);
}

export const encodeGestures = (cfg: GestureCfg) => JSON.stringify(normalize(cfg));

function patch(cfg: GestureCfg, id: string, p: ItemCfg): GestureCfg {
  return normalize({ items: { ...cfg.items, [id]: { ...(cfg.items[id] ?? {}), ...p } } });
}
export const setOn = (cfg: GestureCfg, id: string, on: boolean) => patch(cfg, id, { on });
/** A new action (the migration's question meaning goes with the old one). */
export const setAction = (cfg: GestureCfg, id: string, action: string) => (validAction(action) ? normalize({ items: { ...cfg.items, [id]: { ...(cfg.items[id] ?? {}), action, ctx: false } } }) : cfg);
export const setSens = (cfg: GestureCfg, id: string, sens: Sens) => patch(cfg, id, { sens });
/** Deletes a built-in (hidden until Restore defaults). Taught gestures are removed with removeItem. */
export const hide = (cfg: GestureCfg, id: string) => (isCustom(id) ? cfg : patch(cfg, id, { hidden: true }));
/** A taught gesture deleted for good: its settings go too. */
export function removeItem(cfg: GestureCfg, id: string): GestureCfg {
  const items = { ...cfg.items };
  delete items[id];
  return normalize({ items });
}
/** A gesture you just taught (or taught again) is on and runs the command picked while teaching it. */
export const taught = (cfg: GestureCfg, customId: string) => patch(cfg, customKey(customId), { on: true, action: "", ctx: false });
/** Every built-in back as it came (shown, on, default action and sensitivity); taught gestures keep their settings. */
export function restoreDefaults(cfg: GestureCfg): GestureCfg {
  return normalize({ items: Object.fromEntries(Object.entries(cfg.items).filter(([id]) => isCustom(id))) });
}
/** How many built-ins are deleted (for "Restore defaults"). */
export const hiddenCount = (cfg: GestureCfg) => Object.entries(cfg.items).filter(([id, it]) => it.hidden && !isCustom(id)).length;

// ---------- sensitivity ----------

/** Careful / Normal / Easy as the hand gestures' sensitivity number (0 = few false triggers, 1 = quick). */
export const SENS_NUM: Record<Exclude<Sens, "">, number> = { careful: 0.2, normal: 0.55, easy: 0.85 };
/** The level a sensitivity number reads as (the same bands as the Settings slider's words). */
export const sensLevel = (n: number): Exclude<Sens, ""> => (n < 0.4 ? "careful" : n > 0.7 ? "easy" : "normal");
/** A hand gesture's sensitivity: its own level, else the global one. */
export function gestureSens(cfg: GestureCfg, id: string, global: number): number {
  const s = itemOf(cfg, id).sens;
  return s ? SENS_NUM[s] : global;
}
/** Signs and finger counts: how sure the reading must be (the default adds no check, as before). */
export const SIGN_GATE: Record<Exclude<Sens, "">, number> = { careful: 0.85, normal: 0.65, easy: 0 };
export function signGate(cfg: GestureCfg, id: string): number {
  const s = itemOf(cfg, id).sens;
  return s ? SIGN_GATE[s] : 0;
}
/** Air-drawn check, X, circle and arrow: how clearly the drawing must be that shape (the recognizer's score). The
 *  default is Tune everything's "Air gestures: least match" (`def`). */
export const DRAW_GATE: Record<Exclude<Sens, "">, number> = { careful: 0.65, normal: 0.55, easy: 0.45 };
export function drawGate(cfg: GestureCfg, id: string, def = 0.55): number {
  const s = itemOf(cfg, id).sens;
  return s ? DRAW_GATE[s] : def;
}
/** Taught gestures: how long they are held before they run (the default is the old 600 ms). */
export const CUSTOM_HOLD: Record<Exclude<Sens, "">, number> = { careful: 900, normal: 600, easy: 350 };
export function customHoldMs(cfg: GestureCfg, id: string): number {
  const s = itemOf(cfg, id).sens;
  return s ? CUSTOM_HOLD[s] : 600;
}
