// Camera Part 6: every gesture the gesture manager lists, what each does in plain words, the search filter and the
// "What your hands do" summary. Pure: tests/ui/cameraGestureManager.test.mjs.
import { GESTURE_LABEL, type Gesture } from "./gestures.ts";
import { MAPPABLE } from "./moveCmds.ts";
import { ACTION_LABEL, customKey, isCustom, itemOf, macroSteps, type BuiltInAction, type GCtx, type GestureCfg } from "./gestureCfg.ts";
import { camNow } from "../argus/talk/camMove.ts";
import { HANDS_DEFS, handsDefault, moveKey } from "./handsplus/catalog.ts";

export type GKind = "hand" | "sign" | "count" | "head" | "body" | "draw" | "custom" | "face" | "hands";
export const KIND_LABEL: Record<GKind, string> = { hand: "Hand gesture", sign: "Hand sign", count: "Fingers", head: "Head", body: "Body", draw: "Air drawing", custom: "Taught", face: "Face", hands: "Hands on" };

export interface GDef {
  id: string;
  label: string;
  kind: GKind;
  /** Sensitivity can be changed (hand gestures, signs, air drawings, finger counts and taught gestures). */
  sensable: boolean;
}

export const HAND_IDS: Gesture[] = ["wave", "thumbsUp", "thumbsDown", "stop", "swipeLeft", "swipeRight", "pointLeft", "pointRight"];
export const COUNT_IDS = [1, 2, 3, 4, 5].map((n) => `count:${n}`);
/** The air-drawn check, X, circle and arrow. */
export const DRAW_IDS = MAPPABLE.filter((m) => m.id.startsWith("draw:")).map((m) => m.id);
/** The ids the old "Sign and move commands" setting covered (signs, moves, finger counts). */
export const SIGN_IDS = [...MAPPABLE.map((m) => m.id), ...COUNT_IDS];

const kindOf = (id: string): GKind => (id.startsWith("sign:") ? "sign" : id.startsWith("head:") ? "head" : id.startsWith("pose:") ? "body" : id.startsWith("draw:") ? "draw" : "sign");

/** Every gesture, in list order: hand gestures, signs and moves, finger counts, your taught ones, then (when `moves` is
 *  given: the gesture manager) the hands on gestures (handsplus/catalog.ts: they run while hands on or mouse mode is
 *  on) and your hand moves. */
export function catalog(customs: { id: string; name: string }[] = [], moves: { id: string; name: string }[] | null = null): GDef[] {
  return [
    ...HAND_IDS.map((g) => ({ id: g, label: g === "stop" ? "Open palm" : GESTURE_LABEL[g], kind: "hand" as const, sensable: true })),
    ...MAPPABLE.map((m) => {
      const kind = kindOf(m.id);
      return { id: m.id, label: m.label, kind, sensable: kind === "sign" || kind === "draw" };
    }),
    ...COUNT_IDS.map((id, i) => ({ id, label: i ? `${i + 1} fingers` : "1 finger", kind: "count" as const, sensable: true })),
    ...customs.map((c) => ({ id: customKey(c.id), label: c.name, kind: "custom" as const, sensable: true })),
    ...(moves ? HANDS_DEFS : []).map((d) => ({ id: d.id, label: d.label, kind: "hands" as const, sensable: false })),
    ...(moves ?? []).map((m) => ({ id: moveKey(m.id), label: `Move: ${m.name}`, kind: "hands" as const, sensable: false })),
  ];
}

/** What a gesture does by default, in plain words ("" = nothing yet). */
export function defaultText(id: string, customCmd = ""): string {
  // Argus: talk's look gesture (pinch unless changed).
  if (id === camNow.cfg.look) return `${id === "sign:ok" || id === "draw:check" ? "yes when Omnex asks; otherwise, " : ""}with Argus out, moves Argus to the monitor you look at`;
  switch (id) {
    case "wave":
      return "wake Omnex so it listens";
    case "thumbsUp":
      return "yes when Omnex asks; otherwise like (the answer or the song)";
    case "thumbsDown":
      return "no when Omnex asks; otherwise dislike";
    case "stop":
      return "pause or play music; stops Omnex talking";
    case "swipeRight":
      return "next song (next step in a tour)";
    case "pointRight":
      return "next song (next step in a tour); with Argus out and no music, moves Argus one monitor right";
    case "swipeLeft":
      return "previous song (back in a tour)";
    case "pointLeft":
      return "previous song (back in a tour); with Argus out and no music, moves Argus one monitor left";
    case "sign:ok":
    case "draw:check":
      return "yes when Omnex asks";
    case "draw:x":
      return "no when Omnex asks; otherwise cancel";
    case "draw:circle":
      return "say that again";
    case "draw:arrow":
      return "next (next step in a tour)";
  }
  if (/^count:[1-4]$/.test(id)) return `picks option ${id.slice(6)} when Omnex asks; with Argus out, moves Argus to monitor ${id.slice(6)}`;
  if (id.startsWith("count:")) return `picks option ${id.slice(6)} when Omnex asks`;
  if (isCustom(id) && customCmd) return `runs “${customCmd}”`;
  const h = handsDefault(id);
  if (h) return `with hands on: ${h.text}`;
  return "";
}

/** An action in words ("pauseMedia" → "Pause or play music", "say:open music" → "Says “open music”"). */
const CONTEXT_TEXT: Record<string, string> = { tourNext: "next step in the tour", tourBack: "back in the tour", details: "more details" };
export function actionText(action: string): string {
  if (action.startsWith("say:")) return `says “${action.slice(4)}”`;
  if (action.startsWith("key:")) return `presses ${action.slice(4).toUpperCase()}`;
  if (action.startsWith("app:")) return `opens ${action.slice(4)}`;
  if (action.startsWith("macro:")) return `runs ${macroSteps(action).length} steps (${macroSteps(action).filter((x) => !x.startsWith("wait:")).map(actionText).join(", then ")})`;
  if (CONTEXT_TEXT[action]) return CONTEXT_TEXT[action];
  const l = ACTION_LABEL[action as BuiltInAction];
  return l ? l.charAt(0).toLowerCase() + l.slice(1) : action;
}

/** "while music plays", "in lessons"… for a context-tied action. */
export const CTX_WORDS: Record<GCtx, string> = { music: "while music plays", lesson: "in lessons", present: "while presenting", game: "in games", desktop: "on the desktop" };

/** What a gesture does now, in words ("" = nothing). Off gestures do nothing. With the hub's lists: the ticked
 *  any-time actions joined with "and", then each context-tied one ("while presenting: next slide"). */
export function doesText(cfg: GestureCfg, id: string, customCmd = ""): string {
  const it = itemOf(cfg, id);
  if (!it.on || it.hidden) return "";
  const one = (a: string) => (a === "" ? defaultText(id, customCmd) : a === "none" ? "" : actionText(a));
  const list = it.acts.length ? it.acts : [{ a: "", on: true }];
  const any = list.filter((x) => x.on && !x.when?.length).map((x) => one(x.a)).filter(Boolean);
  const tied = list.filter((x) => x.on && x.when?.length).map((x) => `${(x.when ?? []).map((c) => CTX_WORDS[c]).join(" or ")}: ${one(x.a) || "nothing"}`);
  return [any.join(" and "), ...tied].filter(Boolean).join("; ");
}

export const capital = (t: string) => (t ? t.charAt(0).toUpperCase() + t.slice(1) : t);

/** Gestures that match a search (name, kind, id or what it does); an empty search matches everything. */
export function filterGestures(defs: GDef[], query: string, does: (d: GDef) => string): GDef[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return defs;
  return defs.filter((d) => {
    const hay = `${d.label} ${KIND_LABEL[d.kind]} ${d.id} ${does(d)}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

/** "What your hands do": each active gesture that does something, gestures that do the same thing on one line. */
export function summary(cfg: GestureCfg, defs: GDef[], customCmd: (id: string) => string = () => ""): string[] {
  const groups = new Map<string, string[]>();
  for (const d of defs) {
    const t = doesText(cfg, d.id, customCmd(d.id));
    if (!t) continue;
    groups.set(t, [...(groups.get(t) ?? []), d.label]);
  }
  return [...groups].map(([t, labels]) => `${labels.join(" or ")}: ${t}`);
}
