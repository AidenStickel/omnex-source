// Gestures hub: named sets of gesture settings that switch the whole set at once (owner: Music, Gaming, Lessons,
// Presenting, plus owner-made). The active set is always `camera.gestures` (what the camera reads); the others wait
// in `camera.gestureProfiles` with the owner's context lock. Switching keeps the current set's changes. A built-in
// that was never used starts from its preset. Pure: tests/ui/gestureHub.test.mjs.
import { cameraKey } from "../settings.ts";
import { CTXS, decodeGestures, encodeGestures, type GCtx, type GestureCfg, type ItemCfg } from "../gestureCfg.ts";
import type { Force } from "./context.ts";

export const PROFILES_SETTING = "gestureProfiles";

export interface Profile {
  name: string;
  items: Record<string, ItemCfg>;
}
export interface ProfState {
  /** The active profile's id. */
  active: string;
  /** Saved sets (built-ins only once used or changed). */
  sets: Record<string, Profile>;
  /** The owner's context lock ("" = automatic). */
  force: Force;
}

export const BUILT_INS: { id: string; name: string; ctx?: GCtx; blurb: string }[] = [
  { id: "normal", name: "My gestures", blurb: "Your everyday set." },
  { id: "music", name: "Music", blurb: "Swipes skip songs, open palm pauses, thumbs like or dislike, points change the volume." },
  { id: "gaming", name: "Gaming", ctx: "game", blurb: "Quiet hands while you play: only wave and open palm do anything." },
  { id: "lessons", name: "Lessons", ctx: "lesson", blurb: "Swipes move through lesson steps, thumbs and fingers answer, the circle repeats." },
  { id: "presenting", name: "Presenting", ctx: "present", blurb: "Swipes and points change slides, everything else stays off." },
];
export const DEFAULT_PROFILES: ProfState = { active: "normal", sets: {}, force: "" };

const HANDS = ["wave", "thumbsUp", "thumbsDown", "stop", "swipeLeft", "swipeRight", "pointLeft", "pointRight"];
const off = (ids: string[]) => Object.fromEntries(ids.map((id) => [id, { on: false }])) as Record<string, ItemCfg>;
/** Signs, moves, air drawings and finger counts a quiet profile turns off (taught gestures follow "sign:custom:*"). */
const QUIET = ["sign:ok", "sign:peace", "sign:rockOn", "sign:pinch", "sign:three", "sign:heart", "head:lookLeft", "head:lookRight", "head:lookUp", "pose:armsUp", "pose:clap", "pose:leanIn", "pose:leanBack", "pose:standUp", "draw:check", "draw:x", "draw:circle", "draw:arrow", "count:1", "count:2", "count:3", "count:4", "count:5", "sign:custom:*"];

/** A built-in profile's starting set. */
export function presetItems(id: string): Record<string, ItemCfg> {
  switch (id) {
    case "music":
      return { swipeRight: { action: "nextSong" }, swipeLeft: { action: "previousSong" }, stop: { action: "pauseMedia" }, thumbsUp: { action: "like" }, thumbsDown: { action: "dislike" }, pointRight: { action: "volumeUp" }, pointLeft: { action: "volumeDown" } };
    case "gaming":
      return { ...off(HANDS.filter((g) => g !== "wave" && g !== "stop")), ...off(QUIET) };
    case "lessons":
      return { swipeRight: { action: "lessonNext" }, swipeLeft: { action: "lessonBack" }, pointRight: { action: "lessonNext" }, pointLeft: { action: "lessonBack" }, "draw:circle": { action: "say:repeat" } };
    case "presenting":
      return { ...off(["wave", "thumbsUp", "thumbsDown", "stop"]), ...off(QUIET), swipeRight: { action: "slideNext" }, swipeLeft: { action: "slidePrev" }, pointRight: { action: "slideNext" }, pointLeft: { action: "slidePrev" } };
    default:
      return {};
  }
}

const builtIn = (id: string) => BUILT_INS.find((b) => b.id === id);
export const isBuiltIn = (id: string) => !!builtIn(id);

export function decodeProfiles(raw: Record<string, string | undefined>): ProfState {
  const v = raw[cameraKey(PROFILES_SETTING)];
  if (!v) return { ...DEFAULT_PROFILES, sets: {} };
  try {
    const o = JSON.parse(v) as Partial<ProfState>;
    const sets: Record<string, Profile> = {};
    if (o.sets && typeof o.sets === "object") {
      for (const [id, p] of Object.entries(o.sets)) {
        if (!p || typeof p !== "object" || id.length > 40 || typeof p.name !== "string") continue;
        // The same cleaning as the camera's own setting.
        const items = decodeGestures({ [cameraKey("gestures")]: JSON.stringify({ items: p.items ?? {} }) }, []).items;
        sets[id] = { name: p.name.slice(0, 40), items };
      }
    }
    const force = (CTXS as readonly string[]).includes(o.force as string) ? (o.force as GCtx) : "";
    const active = typeof o.active === "string" && (isBuiltIn(o.active) || sets[o.active]) ? o.active : "normal";
    return { active, sets, force };
  } catch {
    return { ...DEFAULT_PROFILES, sets: {} };
  }
}
export const encodeProfiles = (st: ProfState) => JSON.stringify(st);

/** Every profile: the built-ins, then the owner's own (by name). */
export function listProfiles(st: ProfState): { id: string; name: string; builtIn: boolean; active: boolean; blurb: string }[] {
  const own = Object.entries(st.sets)
    .filter(([id]) => !isBuiltIn(id))
    .map(([id, p]) => ({ id, name: p.name, builtIn: false, active: st.active === id, blurb: "Your own set." }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return [...BUILT_INS.map((b) => ({ id: b.id, name: st.sets[b.id]?.name ?? b.name, builtIn: true, active: st.active === b.id, blurb: b.blurb })), ...own];
}
export const profileName = (st: ProfState, id = st.active) => st.sets[id]?.name ?? builtIn(id)?.name ?? id;
/** The context the active profile stands for (Gaming = game…), or "". */
export const profileCtx = (st: ProfState): GCtx | "" => builtIn(st.active)?.ctx ?? "";

const ALIASES: [RegExp, string][] = [
  [/^(normal|default|usual|regular|everyday|my|mine|my gestures|my own|standard)$/, "normal"],
  [/^(music|songs?|listening)$/, "music"],
  [/^(gaming|games?|gamer|play|playing)$/, "gaming"],
  [/^(lessons?|learning|quiz|quizzes|study|studying|school)$/, "lessons"],
  [/^(presenting|presentations?|present|slides?|slideshows?|slide show)$/, "presenting"],
];
/** A profile from words ("gaming", "my presentation", "Sam's set"), or null. */
export function findProfile(st: ProfState, words: string): string | null {
  const w = words.toLowerCase().replace(/[^a-z0-9' ]/g, " ").replace(/\s+/g, " ").trim().replace(/^(the|my|a) /, "").replace(/ (profile|set|mode|gestures)$/, "").trim();
  if (!w) return null;
  for (const [id, p] of Object.entries(st.sets)) if (p.name.toLowerCase() === w || id === w) return id;
  for (const [re, id] of ALIASES) if (re.test(w)) return id;
  for (const b of BUILT_INS) if (b.name.toLowerCase() === w) return b.id;
  return null;
}

const itemsCopy = (items: Record<string, ItemCfg>) => JSON.parse(JSON.stringify(items)) as Record<string, ItemCfg>;
const asCfg = (items: Record<string, ItemCfg>): GestureCfg => decodeGestures({ [cameraKey("gestures")]: encodeGestures({ items }) }, []);

/** Switches to another profile: the current set is kept under the active one, the new one's set becomes current. */
export function switchProfile(st: ProfState, cur: GestureCfg, to: string): { st: ProfState; cfg: GestureCfg } | null {
  if (!isBuiltIn(to) && !st.sets[to]) return null;
  const sets = { ...st.sets, [st.active]: { name: profileName(st), items: itemsCopy(cur.items) } };
  const items = sets[to]?.items ?? presetItems(to);
  return { st: { ...st, active: to, sets }, cfg: asCfg(itemsCopy(items)) };
}

/** Saves the current set as a new profile (or over an owner-made one of that name) and makes it active. */
export function saveAsProfile(st: ProfState, cur: GestureCfg, name: string): { st: ProfState; id: string } | null {
  const clean = name.trim().replace(/\s+/g, " ").slice(0, 40);
  if (!clean) return null;
  const found = findProfile(st, clean);
  const id = found ?? uniqueId(st, clean);
  const sets = { ...st.sets, [st.active]: { name: profileName(st), items: itemsCopy(cur.items) }, [id]: { name: isBuiltIn(id) ? profileName(st, id) : clean, items: itemsCopy(cur.items) } };
  return { st: { ...st, active: id, sets }, id };
}
function uniqueId(st: ProfState, name: string): string {
  const base = `p-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "set"}`;
  let id = base;
  for (let i = 2; st.sets[id] || isBuiltIn(id); i++) id = `${base}-${i}`;
  return id;
}

/** Deletes an owner-made profile (built-ins can only be reset). If it was active, My gestures comes back. */
export function deleteProfile(st: ProfState, cur: GestureCfg, id: string): { st: ProfState; cfg: GestureCfg | null } {
  if (isBuiltIn(id) || !st.sets[id]) return { st, cfg: null };
  if (st.active !== id) {
    const sets = { ...st.sets };
    delete sets[id];
    return { st: { ...st, sets }, cfg: null };
  }
  const sw = switchProfile(st, cur, "normal");
  const sets = { ...(sw?.st.sets ?? st.sets) };
  delete sets[id];
  return { st: { ...(sw?.st ?? st), sets, active: "normal" }, cfg: sw?.cfg ?? null };
}

/** A built-in back to its preset (the current set too when it is active). */
export function resetProfile(st: ProfState, id: string): { st: ProfState; cfg: GestureCfg | null } {
  if (!isBuiltIn(id)) return { st, cfg: null };
  const sets = { ...st.sets };
  delete sets[id];
  return { st: { ...st, sets }, cfg: st.active === id ? asCfg(presetItems(id)) : null };
}
