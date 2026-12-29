// Gestures hub: a gesture's list of actions (owner: "Thumbs up: [Like song ✓] [Confirm ✗] [Next lesson step ✗]").
// One or more can be ticked; each may be tied to contexts (only while music plays, only in lessons…). Which ticked
// actions run in a context: those tied to it, else the any-time ones. "" in a list is the default (with its own
// context rules). Pure: tests/ui/gestureHub.test.mjs.
import { itemOf, setAction, setActs, slotKey, type GCtx, type GestureCfg, type Item, type Slot } from "../gestureCfg.ts";

/** The list the hub shows: the stored one, or just the default. */
export const listOf = (it: Item): Slot[] => (it.acts.length ? it.acts : [{ a: "", on: true }]);

const sameWhen = (x?: GCtx[], y?: GCtx[]) => [...(x ?? [])].sort().join() === [...(y ?? [])].sort().join();
const find = (list: Slot[], a: string, when?: GCtx[]) => list.findIndex((s) => s.a === a && sameWhen(s.when, when));
const tidy = (when?: GCtx[]) => (when?.length ? { when: [...new Set(when)] } : {});

/** The ticked actions that apply in a context, as stored ("" = the default, "none" = nothing). */
export function pickSlots(it: Item, ctx: GCtx): string[] {
  const on = listOf(it).filter((s) => s.on);
  const here = on.filter((s) => s.when?.includes(ctx));
  return [...new Set((here.length ? here : on.filter((s) => !s.when?.length)).map((s) => s.a))];
}

/** Ticks or unticks an action (added to the list when it isn't there). */
export function toggleAct(cfg: GestureCfg, id: string, a: string, on: boolean, when?: GCtx[]): GestureCfg {
  const list = listOf(itemOf(cfg, id)).map((s) => ({ ...s }));
  const i = find(list, a, when);
  if (i >= 0) list[i].on = on;
  else if (on) list.push({ a, on: true, ...tidy(when) });
  else return cfg;
  return setActs(cfg, id, list);
}

/** Takes an action out of the list. */
export function removeAct(cfg: GestureCfg, id: string, a: string, when?: GCtx[]): GestureCfg {
  const list = listOf(itemOf(cfg, id));
  const i = find(list, a, when);
  if (i < 0) return cfg;
  return setActs(cfg, id, list.filter((_, j) => j !== i));
}

/** Changes when one action applies (`key` = slotKey of it; [] = any time). */
export function setWhen(cfg: GestureCfg, id: string, key: string, when: GCtx[]): GestureCfg {
  const list = listOf(itemOf(cfg, id));
  const i = list.findIndex((s) => slotKey(s) === key);
  if (i < 0) return cfg;
  const next = list.map((s, j) => (j === i ? { a: s.a, on: s.on, ...tidy(when) } : s));
  return setActs(cfg, id, next);
}

/** "Make thumbs up pause the music [while presenting]": the one ticked action for any time (or for that context),
 *  the others stay in the list unticked. */
export function pickAct(cfg: GestureCfg, id: string, a: string, when?: GCtx): GestureCfg {
  if (!when) return setAction(cfg, id, a);
  const w = [when];
  const list = listOf(itemOf(cfg, id)).map((s) => (sameWhen(s.when, w) ? { ...s, on: s.a === a } : s));
  if (find(list, a, w) < 0) list.push({ a, on: true, when: w });
  return setActs(cfg, id, list);
}

/** Unticks every ticked action `drop` says yes to (returns the config unchanged when none was ticked). */
export function untickWhere(cfg: GestureCfg, id: string, drop: (s: Slot) => boolean): GestureCfg {
  const list = listOf(itemOf(cfg, id));
  if (!list.some((s) => s.on && drop(s))) return cfg;
  return setActs(cfg, id, list.map((s) => (s.on && drop(s) ? { ...s, on: false } : s)));
}

/** Actions the hub offers for a gesture that aren't in its list yet (shown unticked, a tick adds them). */
const OFFER: Record<string, string[]> = {
  wave: ["wake", "stopTalking", "mouseMode"],
  thumbsUp: ["like", "yes", "lessonNext"],
  thumbsDown: ["dislike", "no", "lessonBack"],
  stop: ["pauseMedia", "stopTalking", "mute", "mouseMode"],
  swipeRight: ["nextSong", "slideNext", "lessonNext", "nextWindow"],
  swipeLeft: ["previousSong", "slidePrev", "lessonBack", "nextWindow"],
  pointRight: ["nextSong", "slideNext", "lessonNext", "volumeUp", "argusRight"],
  pointLeft: ["previousSong", "slidePrev", "lessonBack", "volumeDown", "argusLeft"],
  "sign:ok": ["yes", "lessonNext"],
  "sign:peace": ["pauseMedia", "showDesktop"],
  "sign:rockOn": ["nextSong", "volumeUp"],
  "sign:pinch": ["pauseMedia", "argusLook"],
  "head:lookLeft": ["previousSong", "slidePrev"],
  "head:lookRight": ["nextSong", "slideNext"],
  "pose:armsUp": ["pauseMedia", "showDesktop"],
  "pose:clap": ["pauseMedia", "like"],
  "pose:leanIn": ["volumeUp", "maximize"],
  "pose:leanBack": ["volumeDown", "minimize"],
  "draw:check": ["yes", "lessonNext"],
  "draw:x": ["no", "stopTalking"],
  "draw:circle": ["lessonNext"],
  "draw:arrow": ["slideNext", "lessonNext", "nextSong"],
  "expr:nod": ["yes", "lessonNext"],
  "expr:shake": ["no"],
  "expr:smile": ["like"],
  "expr:wink": ["nextSong", "like"],
  "expr:browRaise": ["wake"],
};
export function offers(id: string, it: Item): string[] {
  const have = new Set(listOf(it).filter((s) => !s.when?.length).map((s) => s.a));
  const count = /^count:([1-4])$/.exec(id);
  const base = OFFER[id] ?? (count ? ["yes", "lessonNext", `argusMon${count[1]}`] : id.startsWith("count:") ? ["yes", "lessonNext"] : ["pauseMedia", "nextSong"]);
  return ["", ...base].filter((a) => !have.has(a));
}
