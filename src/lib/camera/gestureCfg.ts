// Camera Part 6: the gesture manager's settings (spec "Part 6: a tidier Camera page and a gesture manager"). Every
// gesture the camera acts on outside games (the 8 hand gestures, the signs and moves, finger counts 1-5 and your
// taught gestures) can be turned on or off, given another action, a sensitivity, or deleted (a built-in is hidden
// until Restore defaults). Kept in one raw setting, `camera.gestures` (JSON of only what differs from the defaults);
// without it, the old "Sign and move commands" (Off / A few / Many) and its custom map migrate with no change in
// behavior. Gestures hub (2026-12-27): a gesture holds a LIST of actions (`acts`), each ticked on or off and maybe
// tied to contexts (music, lesson, presenting, game, desktop); a one-action list is still stored as `action`, so older
// settings read the same. Pure: tests/ui/cameraGestureManager.test.mjs, tests/ui/gestureHub.test.mjs.
import { cameraKey } from "./settings.ts";

/** Careful / Normal / Easy; "" = the default (the 8 hand gestures follow Gesture sensitivity in Settings). */
export type Sens = "" | "careful" | "normal" | "easy";
export const SENS: Sens[] = ["careful", "normal", "easy"];
export const SENS_LABEL: Record<Sens, string> = { "": "Default", careful: "Careful", normal: "Normal", easy: "Easy" };

/** Built-in actions a gesture can run instead of its default; "say:<text>" runs any voice command and "key:<keys>"
 *  presses keys ("key:alt+tab"). "mouseMode" turns the hands-free mouse on or off (mouse/control.ts); it is the one
 *  action that still runs while mouse mode is on. The hub added slides, lessons, windows and volume; the "argus…"
 *  actions move Argus between monitors (../argus/talk/camMove.ts). */
export const ACTIONS = [
  "nextSong",
  "previousSong",
  "pauseMedia",
  "stopTalking",
  "wake",
  "yes",
  "no",
  "like",
  "dislike",
  "mouseMode",
  "slideNext",
  "slidePrev",
  "lessonNext",
  "lessonBack",
  "nextWindow",
  "showDesktop",
  "minimize",
  "maximize",
  "volumeUp",
  "volumeDown",
  "mute",
  "argusLook",
  "argusLeft",
  "argusRight",
  "argusMon1",
  "argusMon2",
  "argusMon3",
  "argusMon4",
  "spotifyNext",
  "spotifyPrev",
  "spotifyPause",
  "spotifyLike",
  "none",
] as const;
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
  slideNext: "Next slide",
  slidePrev: "Previous slide",
  lessonNext: "Next lesson step",
  lessonBack: "Previous lesson step",
  nextWindow: "Switch window",
  showDesktop: "Show the desktop",
  minimize: "Minimize the window",
  maximize: "Maximize the window",
  volumeUp: "Volume up",
  volumeDown: "Volume down",
  mute: "Mute or unmute",
  argusLook: "Move Argus to the monitor I look at",
  argusLeft: "Move Argus one monitor left",
  argusRight: "Move Argus one monitor right",
  argusMon1: "Move Argus to monitor 1",
  argusMon2: "Move Argus to monitor 2",
  argusMon3: "Move Argus to monitor 3",
  argusMon4: "Move Argus to monitor 4",
  spotifyNext: "Spotify: next song",
  spotifyPrev: "Spotify: previous song",
  spotifyPause: "Spotify: pause or play",
  spotifyLike: "Spotify: like this song",
  none: "Nothing",
};

/** When an action applies: music playing, a lesson or quiz, a slideshow, a game, or the plain desktop. */
export const CTXS = ["music", "lesson", "present", "game", "desktop"] as const;
export type GCtx = (typeof CTXS)[number];
/** One action in a gesture's list: ticked on or off, and only in these contexts (none = any time). "" = the default. */
export interface Slot {
  a: string;
  on: boolean;
  when?: GCtx[];
}

export interface ItemCfg {
  on?: boolean;
  /** "" = the default action (with its context rules); a built-in action; or "say:<voice command>". */
  action?: string;
  sens?: Sens;
  /** A deleted built-in (comes back with Restore defaults). */
  hidden?: boolean;
  /** Keeps the question meaning (thumbs / OK = yes or no) with a changed action: set only by the migration. */
  ctx?: boolean;
  /** The hub's action list (kept only when it isn't one plain action). */
  acts?: Slot[];
}
export interface Item {
  on: boolean;
  /** The main action: the first ticked any-time action ("" = default, "none" = nothing outside its contexts). */
  action: string;
  sens: Sens;
  hidden: boolean;
  ctx: boolean;
  /** Every action in the list ([] = just the default). */
  acts: Slot[];
}
export interface GestureCfg {
  items: Record<string, ItemCfg>;
}

export const GESTURES_SETTING = "gestures";
/** Taught gestures without an entry of their own follow this one. */
export const CUSTOM_ALL = "sign:custom:*";
export const isCustom = (id: string) => id.startsWith("sign:custom:");
export const customKey = (customId: string) => `sign:custom:${customId}`;

const BASE: Item = { on: true, action: "", sens: "", hidden: false, ctx: false, acts: [] };

/** Keys a "key:" action may press (the same names the PC's press-keys action knows). */
const KEY_NAMES = ["ctrl", "shift", "alt", "win", "enter", "escape", "tab", "space", "backspace", "delete", "insert", "home", "end", "pageup", "pagedown", "up", "down", "left", "right"];
export function validKeys(combo: string): boolean {
  const keys = combo.split("+").map((k) => k.trim().toLowerCase());
  if (!keys.length || keys.length > 4 || keys.some((k) => !k)) return false;
  if (keys.includes("win") && (keys.includes("r") || keys.includes("x"))) return false;
  return keys.every((k) => KEY_NAMES.includes(k) || /^[a-z0-9]$/.test(k) || /^f([1-9]|1[0-2])$/.test(k));
}

/** Hands on update: "app:<name>" opens an app (as "open <name>" by voice) and "macro:<step>; <step>…" runs up to 8
 *  steps in order (any action but another macro, or "wait:<ms>" up to 5 s). */
export const MACRO_MAX = 8;
export const macroSteps = (a: string) => a.slice(6).split(";").map((x) => x.trim()).filter(Boolean);
export function validAction(a: unknown): a is string {
  if (typeof a !== "string") return false;
  if (a === "") return true;
  if ((ACTIONS as readonly string[]).includes(a)) return true;
  if (a.startsWith("key:")) return validKeys(a.slice(4));
  if (a.startsWith("app:")) return a.slice(4).trim().length > 0 && a.length <= 84;
  if (a.startsWith("macro:")) {
    const steps = macroSteps(a);
    return a.length <= 400 && steps.length > 0 && steps.length <= MACRO_MAX && steps.every((x) => (/^wait:\d{1,4}$/.test(x) && Number(x.slice(5)) <= 5000) || (!x.startsWith("macro:") && x !== "" && validAction(x)));
  }
  return a.startsWith("say:") && a.slice(4).trim().length > 0 && a.length <= 204;
}

const sameWhen = (x?: GCtx[], y?: GCtx[]) => [...(x ?? [])].sort().join() === [...(y ?? [])].sort().join();
/** A list's slots, cleaned: valid actions, known contexts, no duplicates (same action and contexts), at most 12. */
export function cleanSlots(o: unknown): Slot[] | null {
  if (!Array.isArray(o)) return null;
  const out: Slot[] = [];
  for (const r of o.slice(0, 24)) {
    if (!r || typeof r !== "object") continue;
    const x = r as Record<string, unknown>;
    if (!validAction(x.a)) continue;
    const when = Array.isArray(x.when) ? [...new Set(x.when.filter((c): c is GCtx => (CTXS as readonly unknown[]).includes(c)))] : [];
    const slot: Slot = { a: x.a, on: x.on !== false, ...(when.length ? { when } : {}) };
    if (out.some((y) => y.a === slot.a && sameWhen(y.when, slot.when))) continue;
    out.push(slot);
  }
  return out.slice(0, 12);
}
export const slotKey = (s: Slot) => `${s.a}@${[...(s.when ?? [])].sort().join(",")}`;
/** The main action of a list: the first ticked any-time action; "" for an empty list; "none" when nothing is
 *  ticked for any time. */
export function primaryOf(acts: Slot[]): string {
  if (!acts.length) return "";
  return acts.find((s) => s.on && !s.when?.length)?.a ?? "none";
}
/** A list that is just one ticked any-time action (or nothing) is stored as a plain action. */
const simple = (acts: Slot[]) => acts.length === 0 || (acts.length === 1 && acts[0].on && !acts[0].when?.length);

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
  const acts = cleanSlots(r.acts);
  if (acts) out.acts = acts;
  return out;
}

/** The settings for one gesture (a taught gesture without its own entry follows CUSTOM_ALL). */
export function itemOf(cfg: GestureCfg, id: string): Item {
  const wild = isCustom(id) && id !== CUSTOM_ALL ? cfg.items[CUSTOM_ALL] : undefined;
  const raw: ItemCfg = { ...(wild ?? {}), ...(cfg.items[id] ?? {}) };
  const base = { ...BASE, ...raw };
  // The list wins; an older plain action is a one-action list.
  const acts = raw.acts ? raw.acts.map((s) => ({ ...s, ...(s.when ? { when: [...s.when] } : {}) })) : base.action ? [{ a: base.action, on: true }] : [];
  return { ...base, action: raw.acts ? primaryOf(acts) : base.action, acts };
}

/** Only what differs from the defaults is kept. */
function normalize(cfg: GestureCfg): GestureCfg {
  const items: Record<string, ItemCfg> = {};
  for (const [id, raw] of Object.entries(cfg.items)) {
    const base = isCustom(id) && id !== CUSTOM_ALL ? { ...BASE, ...(cfg.items[CUSTOM_ALL] ?? {}) } : BASE;
    const o: ItemCfg = {};
    if (raw.on !== undefined && raw.on !== base.on) o.on = raw.on;
    let action = raw.action;
    if (raw.acts) {
      // A plain list is stored as its one action; a real list keeps its main action too, for older readers.
      action = simple(raw.acts) ? raw.acts[0]?.a ?? "" : primaryOf(raw.acts);
      if (!simple(raw.acts)) o.acts = raw.acts;
    }
    if (action !== undefined && (action !== base.action || o.acts)) o.action = action;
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
/** A new action (the migration's question meaning goes with the old one). With a list, it becomes the one ticked
 *  any-time action; the list's other actions stay in it, unticked, and context ones stay as they are. */
export function setAction(cfg: GestureCfg, id: string, action: string): GestureCfg {
  if (!validAction(action)) return cfg;
  const cur = cfg.items[id] ?? {};
  if (!cur.acts) return normalize({ items: { ...cfg.items, [id]: { ...cur, action, ctx: false } } });
  const acts = cur.acts.map((s) => (s.when?.length ? s : { ...s, on: s.a === action }));
  if (!acts.some((s) => !s.when?.length && s.a === action)) acts.unshift({ a: action, on: true });
  return normalize({ items: { ...cfg.items, [id]: { ...cur, acts, action: undefined, ctx: false } } });
}
/** A gesture's whole action list (the hub's ticks, contexts, added and removed actions). */
export function setActs(cfg: GestureCfg, id: string, acts: Slot[]): GestureCfg {
  const cur = cfg.items[id] ?? {};
  return normalize({ items: { ...cfg.items, [id]: { ...cur, acts: cleanSlots(acts) ?? [], action: undefined, ctx: false } } });
}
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
export const taught = (cfg: GestureCfg, customId: string) => patch(cfg, customKey(customId), { on: true, action: "", ctx: false, acts: undefined });
/** Every built-in back as it came (shown, on, default action and sensitivity); taught gestures and hand moves keep
 *  their settings. */
export function restoreDefaults(cfg: GestureCfg): GestureCfg {
  return normalize({ items: Object.fromEntries(Object.entries(cfg.items).filter(([id]) => isCustom(id) || id.startsWith("hands:move:"))) });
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
