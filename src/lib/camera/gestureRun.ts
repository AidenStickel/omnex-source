// Camera Part 6: what a gesture runs with the gesture manager's settings, and the Try-it test. An action is a
// meaning keyword (meaning.ts: "pauseMedia", "nextSong", "yes"…) or "say:<text>" (run as if typed to voice
// control), or null for nothing. Off and deleted gestures run nothing. Context rules stay while a gesture's action is
// the default: during a tour swipes move the tour; while Omnex asks, thumbs, OK and the air check / X answer yes or
// no and fingers pick an option. Games never come here (they read hands directly). Pure apart from the Try-it
// listeners: tests/ui/cameraGestureManager.test.mjs.
import type { Gesture } from "./gestures.ts";
import { gestureMeaning } from "./meaning.ts";
import { itemOf, type GestureCfg } from "./gestureCfg.ts";

export interface HandCtx {
  phase: string;
  speaking: boolean;
  tour: boolean;
  details: boolean;
}

/** What one of the 8 hand gestures runs now. */
export function handAction(cfg: GestureCfg, g: Gesture, ctx: HandCtx): string | null {
  const it = itemOf(cfg, g);
  if (!it.on || it.hidden) return null;
  if (!it.action) return gestureMeaning(g, ctx);
  return it.action === "none" ? null : it.action;
}

/** The id a finger-count event goes by ("count:3"), or null outside 1-5. */
export const countId = (n: number | undefined) => (n && n >= 1 && n <= 5 ? `count:${n}` : null);

/** What a sign, move, finger count or taught gesture runs now (`customCmd` = a taught gesture's own command). */
export function moveAction(cfg: GestureCfg, id: string, ctx: { asking: boolean; customCmd?: string }): string | null {
  const it = itemOf(cfg, id);
  if (!it.on || it.hidden) return null;
  const def = !it.action;
  if (ctx.asking && (def || it.ctx)) {
    if (id.startsWith("count:")) return `say:${id.slice(6)}`;
    if (id === "sign:ok" || id === "draw:check") return "say:yes";
    if (id === "draw:x") return "say:no";
  }
  if (!def) return it.action === "none" ? null : it.action;
  // The defaults: air commands (X = cancel, circle = repeat, arrow = next); a taught gesture runs its command; the
  // peace sign's screenshot stays off (owner, 2026-12-26). Everything else waits for an action.
  if (id === "draw:x") return "say:cancel";
  if (id === "draw:circle") return "say:say that again";
  if (id === "draw:arrow") return "say:next";
  if (id.startsWith("sign:custom:") && ctx.customCmd?.trim()) return `say:${ctx.customCmd.trim()}`;
  return null;
}

// ---------- Try-it ----------

export interface Seen {
  id: string;
  /** What it would have run (null = nothing). */
  action: string | null;
  at: number;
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

/** Runs a gesture's action, or during Try-it only reports what it would run. Returns true when it ran. */
export function route(id: string, action: string | null, run: (a: string) => void, now = Date.now()): boolean {
  if (trying) {
    subs.forEach((f) => f({ id, action, at: now }));
    return false;
  }
  if (!action || gated(id, action)) return false;
  last = { id, action, at: now };
  run(action);
  return true;
}
