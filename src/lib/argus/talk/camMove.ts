// Move Argus to another monitor with the camera (owner, 2026-12-27: "move my Argus companion to any one of my monitor
// screens using my camera"; all four ways, each with its own switch in Argus: talk). Look + gesture (look at a
// monitor, do one sign), fingers = monitor (1-4, left to right), point left / right (one monitor that way) and follow
// my eyes (the older `monitors: "follow"`). Only a gesture's DEFAULT action changes, only while Argus is out; a
// gesture the owner gave another action in the Gestures hub keeps it. The main window decides the action
// (gestureRun.ts), then sends ARGUS_MOVE_EVENT; the companion window picks the monitor (argusTalkWin.ts, monitors.ts).
// Pure and tiny (the gesture code reads it): tests in tests/ui/argusCamMove.test.mjs.

/** The camera ways that are on while Argus is out (`look` = the look gesture's id, "" = off). */
export interface ArgusCam {
  look: string;
  fingers: boolean;
  point: boolean;
}

/** Signs that can be the look gesture: none of them does anything by default outside a question. Pinch is the
 *  default ("pick it up and put it there"; its own default is nothing). */
export const LOOK_GESTURES: [string, string][] = [
  ["sign:pinch", "Pinch"],
  ["sign:rockOn", "Rock on"],
  ["sign:peace", "Peace / V"],
  ["sign:three", "Three fingers"],
  ["sign:heart", "Heart hands"],
  ["sign:ok", "OK sign"],
  ["draw:check", "Air-drawn check"],
];
export const DEFAULT_LOOK = "sign:pinch";

/** Kept in step by the main window (talkRt.ts): Argus is out, and its camera-move settings. */
export const camNow: { out: boolean; cfg: ArgusCam } = { out: false, cfg: { look: DEFAULT_LOOK, fingers: true, point: true } };

/** The camera-move context for a gesture now (undefined while Argus isn't out). */
export const argusNow = (): ArgusCam | undefined => (camNow.out ? camNow.cfg : undefined);

/** The camera-move context for a gesture, from the settings (undefined while Argus isn't out). */
export function argusCam(out: boolean, s: { camLook: boolean; camLookGesture: string; camFingers: boolean; camPoint: boolean }): ArgusCam | undefined {
  if (!out) return undefined;
  return { look: s.camLook ? s.camLookGesture : "", fingers: s.camFingers, point: s.camPoint };
}

/** Where a move sends Argus: monitor n (1 = leftmost), one monitor left (-1) or right (1), or the one looked at. */
export type MoveReq = { kind: "to"; n: number } | { kind: "step"; dir: -1 | 1 } | { kind: "look" };
export const ARGUS_MOVE_EVENT = "omnex://argus-move";

/** A move action ("argusLook", "argusLeft", "argusRight", "argusMon1".."argusMon4") as a request, else null. */
export function moveReqOf(action: string): MoveReq | null {
  if (action === "argusLook") return { kind: "look" };
  if (action === "argusLeft") return { kind: "step", dir: -1 };
  if (action === "argusRight") return { kind: "step", dir: 1 };
  const m = /^argusMon([1-9])$/.exec(action);
  return m ? { kind: "to", n: Number(m[1]) } : null;
}

/** A request from another window, checked. */
export function cleanReq(r: unknown): MoveReq | null {
  if (!r || typeof r !== "object") return null;
  const o = r as Record<string, unknown>;
  if (o.kind === "look") return { kind: "look" };
  if (o.kind === "step" && (o.dir === 1 || o.dir === -1)) return { kind: "step", dir: o.dir };
  if (o.kind === "to" && typeof o.n === "number" && Number.isInteger(o.n) && o.n >= 1 && o.n <= 16) return { kind: "to", n: o.n };
  return null;
}

/** Point left / right's default with Argus out: one monitor that way, except during a tour or while music plays
 *  (and in lessons and slideshows, where pointing already moves the step or slide). null = the usual meaning. */
export function argusPoint(g: string, ctx: { tour: boolean; gctx?: string; argus?: ArgusCam }): string | null {
  if (!ctx.argus?.point || ctx.tour || (ctx.gctx ?? "desktop") !== "desktop") return null;
  return g === "pointLeft" ? "argusLeft" : g === "pointRight" ? "argusRight" : null;
}

/** A sign's or finger count's default with Argus out (a waiting question is answered before this): the look gesture
 *  moves Argus to the monitor looked at, 1-4 fingers to that monitor. null = the usual default. */
export function argusMoveDefault(id: string, ctx: { argus?: ArgusCam }): string | null {
  const a = ctx.argus;
  if (!a) return null;
  if (a.look && id === a.look) return "argusLook";
  const m = /^count:([1-4])$/.exec(id);
  return m && a.fingers ? `argusMon${m[1]}` : null;
}

/** Words for a monitor number ("three", "3rd", "third" → 3), 1-9, else 0. */
const WORDS: Record<string, number> = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6 };
export function monitorNum(w: string | undefined): number {
  const t = (w ?? "").trim().toLowerCase().replace(/^(the|number) /, "");
  if (/^[1-9](st|nd|rd|th)?$/.test(t)) return Number(t[0]);
  return WORDS[t] ?? 0;
}

/** What Argus says to a spoken move, and whether it goes (`count` = monitors, 0 = unknown). */
export function moveSay(req: MoveReq, count: number): { go: boolean; text: string } {
  if (req.kind === "to") {
    if (count && req.n > count) return { go: false, text: `There's no monitor ${req.n}. You have ${count === 1 ? "one monitor" : `${count} monitors`}.` };
    return { go: true, text: `Monitor ${req.n}.` };
  }
  return { go: true, text: req.kind === "look" ? "Coming." : `One monitor ${req.dir < 0 ? "left" : "right"}.` };
}
