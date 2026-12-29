// Camera Part 6: what a gesture runs with the gesture manager's settings, and the Try-it test. An action is a
// meaning keyword (meaning.ts: "pauseMedia", "nextSong", "yes"…) or "say:<text>" (run as if typed to voice
// control), or null for nothing. Off and deleted gestures run nothing. Context rules stay while a gesture's action is
// the default: during a tour swipes move the tour; while Omnex asks, thumbs, OK and the air check / X answer yes or
// no and fingers pick an option; during a tour the air-drawn arrow is the next step. Games never come here (they read hands directly). Pure apart from the Try-it
// listeners: tests/ui/cameraGestureManager.test.mjs.
// Gestures hub (2026-12-27): a gesture runs every ticked action of its list that applies in the context (`gctx`:
// music, lesson, present, game, desktop; hub/acts.ts pickSlots); the single-action functions return the first.
// Argus camera moves (2026-12-27, ../argus/talk/camMove.ts): with Argus out, the defaults of point left / right, 1-4
// fingers and the look gesture move it between monitors (`argus` in the context; missing = the old defaults).
import type { Gesture } from "./gestures.ts";
import { gestureMeaning } from "./meaning.ts";
import { drawGate, itemOf, type GCtx, type GestureCfg } from "./gestureCfg.ts";
import { pickSlots } from "./hub/acts.ts";
import { argusMoveDefault, argusPoint, type ArgusCam } from "../argus/talk/camMove.ts";

export interface HandCtx {
  phase: string;
  speaking: boolean;
  tour: boolean;
  details: boolean;
  /** What's happening (hub/context.ts); missing = the plain desktop. */
  gctx?: GCtx;
  /** Argus is out: its camera-move settings. */
  argus?: ArgusCam;
}

const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x && x !== "none"))];

/** Everything one of the 8 hand gestures runs now ([] = nothing). */
export function handActions(cfg: GestureCfg, g: Gesture, ctx: HandCtx): string[] {
  const it = itemOf(cfg, g);
  if (!it.on || it.hidden) return [];
  return uniq(pickSlots(it, ctx.gctx ?? "desktop").map((a) => (a ? a : argusPoint(g, ctx) ?? gestureMeaning(g, ctx))));
}

/** What one of the 8 hand gestures runs now (the first of its actions). */
export function handAction(cfg: GestureCfg, g: Gesture, ctx: HandCtx): string | null {
  return handActions(cfg, g, ctx)[0] ?? null;
}

/** The id a finger-count event goes by ("count:3"), or null outside 1-5. */
export const countId = (n: number | undefined) => (n && n >= 1 && n <= 5 ? `count:${n}` : null);

export interface MoveCtx {
  asking: boolean;
  /** A taught gesture's own command. */
  customCmd?: string;
  /** A guided tour is open. */
  tour?: boolean;
  gctx?: GCtx;
  /** Argus is out: its camera-move settings. */
  argus?: ArgusCam;
}

/** A sign's or move's default action in a context ("" in its list). */
function moveDefault(id: string, ctx: MoveCtx): string | null {
  // The defaults: air commands (X = cancel, circle = repeat, arrow = next); a taught gesture runs its command; the
  // peace sign's screenshot stays off (owner, 2026-12-26). Everything else waits for an action.
  if (id === "draw:x") return "say:cancel";
  if (id === "draw:circle") return "say:say that again";
  if (id === "draw:arrow") return ctx.tour ? "tourNext" : ctx.gctx === "present" ? "slideNext" : ctx.gctx === "lesson" ? "lessonNext" : "say:next";
  if (id.startsWith("sign:custom:") && ctx.customCmd?.trim()) return `say:${ctx.customCmd.trim()}`;
  return argusMoveDefault(id, ctx);
}

/** Everything a sign, move, air drawing, finger count, taught gesture or face gesture runs now. While Omnex asks,
 *  the question meaning (fingers pick, OK / check = yes, X = no) wins as long as the main action is the default. */
export function moveActions(cfg: GestureCfg, id: string, ctx: MoveCtx): string[] {
  const it = itemOf(cfg, id);
  if (!it.on || it.hidden) return [];
  const def = !it.action;
  if (ctx.asking && (def || it.ctx)) {
    if (id.startsWith("count:")) return [`say:${id.slice(6)}`];
    if (id === "sign:ok" || id === "draw:check") return ["say:yes"];
    if (id === "draw:x") return ["say:no"];
  }
  return uniq(pickSlots(it, ctx.gctx ?? "desktop").map((a) => (a ? a : moveDefault(id, ctx))));
}

/** What a sign, move, air drawing, finger count or taught gesture runs now (the first of its actions). */
export function moveAction(cfg: GestureCfg, id: string, ctx: MoveCtx): string | null {
  return moveActions(cfg, id, ctx)[0] ?? null;
}

/** Everything an air-drawn shape ("draw:check", scored 0..1 by the recognizer) runs now: its sensitivity is how
 *  clearly it must be that shape (`minScore` = the Default level), then its actions with the context rules. */
export function drawActions(cfg: GestureCfg, id: string, score: number, ctx: MoveCtx & { tour: boolean; minScore: number }): string[] {
  return score >= drawGate(cfg, id, ctx.minScore) ? moveActions(cfg, id, ctx) : [];
}
export function drawAction(cfg: GestureCfg, id: string, score: number, ctx: MoveCtx & { tour: boolean; minScore: number }): string | null {
  return drawActions(cfg, id, score, ctx)[0] ?? null;
}

/** Should the vision loop look for air drawings (`ids` = the four): only with gestures on, outside games, and while
 *  one of them is on (Try-it watches them all). Mouse mode pauses them like every gesture, so then only while one
 *  of them turns mouse mode off. */
export function airWatch(cfg: GestureCfg, ids: string[], o: { gestures: boolean; game: boolean; trying: boolean; mouse: boolean }): boolean {
  if (!o.gestures || o.game) return false;
  if (o.trying) return true;
  const on = ids.filter((id) => {
    const it = itemOf(cfg, id);
    return it.on && !it.hidden && it.action !== "none";
  });
  return o.mouse ? on.some((id) => itemOf(cfg, id).action === "mouseMode") : on.length > 0;
}

// ---------- Try-it ----------

export interface Seen {
  id: string;
  /** What it would have run (null = nothing). */
  action: string | null;
  at: number;
  /** Every action it would have run, when more than one. */
  actions?: string[];
}
let trying = false;
const subs = new Set<(s: Seen) => void>();
export const tryOn = () => trying;
export function setTryIt(on: boolean) {
  trying = on;
}
export function onTry(f: (s: Seen) => void): () => void {
  subs.add(f);
  return () => void subs.delete(f);
}

// ---------- gates (hands-free mouse, more than one person) ----------

/** A gate may stop a gesture's action: mouse mode lets only "Mouse mode" through, guest mode and face recognition
 *  stop everything while a guest is here or the person isn't known. Each gate has a name; null removes it. */
type Gate = (id: string, action: string) => boolean;
const gates = new Map<string, Gate>();
export function setGate(name: string, g: Gate | null) {
  if (g) gates.set(name, g);
  else gates.delete(name);
}
export const gated = (id: string, action: string) => [...gates.values()].some((g) => !g(id, action));

/** The last action a gesture ran (the hold that turns mouse mode on undoes the palm's pause). */
let last: { id: string; action: string; at: number } | null = null;
export const lastRan = () => last;

/** Every gesture that ran an action (the hub's reliability counts real use, and undos). */
const ranSubs = new Set<(id: string, action: string, at: number) => void>();
export function onRan(f: (id: string, action: string, at: number) => void): () => void {
  ranSubs.add(f);
  return () => void ranSubs.delete(f);
}

/** Gesture doctor: what happened after a hand gesture was seen ("ran", "noAction" = nothing to do in this context,
 *  "gated" = mouse or guest mode stopped it, "try" = Try-it), for the why overlay. */
export type Outcome = "ran" | "noAction" | "gated" | "try";
const outSubs = new Set<(id: string, o: Outcome, ctx: string) => void>();
export function onOutcome(f: (id: string, o: Outcome, ctx: string) => void): () => void {
  outSubs.add(f);
  return () => void outSubs.delete(f);
}
export const noteOutcome = (id: string, o: Outcome, ctx = "") => outSubs.forEach((f) => f(id, o, ctx));

/** Runs a gesture's actions (one or more), or during Try-it only reports what it would run. True when one ran. */
export function routeAll(id: string, actions: string[], run: (a: string) => void, now = Date.now()): boolean {
  if (trying) {
    subs.forEach((f) => f({ id, action: actions[0] ?? null, at: now, ...(actions.length > 1 ? { actions: [...actions] } : {}) }));
    return false;
  }
  let ran = false;
  for (const action of actions) {
    if (!action || gated(id, action)) continue;
    last = { id, action, at: now };
    ranSubs.forEach((f) => f(id, action, now));
    run(action);
    ran = true;
  }
  return ran;
}

/** Runs a gesture's action, or during Try-it only reports what it would run. Returns true when it ran. */
export function route(id: string, action: string | null, run: (a: string) => void, now = Date.now()): boolean {
  return routeAll(id, action ? [action] : [], run, now);
}

/** Hands on (handsplus/plusRun.ts): its gestures run while hands on or mouse mode has paused every other gesture, so
 *  they skip the gates (a guest or a stranger already stops hands on itself); Try-it still only reports them, and the
 *  reliability counts and "last ran" see them like any gesture. */
export function routeFree(id: string, action: string, run: (a: string) => void, now = Date.now()): boolean {
  if (trying) {
    subs.forEach((f) => f({ id, action, at: now }));
    return false;
  }
  last = { id, action, at: now };
  ranSubs.forEach((f) => f(id, action, now));
  run(action);
  return true;
}
