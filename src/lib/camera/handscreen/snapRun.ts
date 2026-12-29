// Hands on screen, running: snaps (full screen on a monitor, halves, quarters, normal size) through Rust
// (src-tauri/src/camera/handsnap.rs), the short flash on a flicked window, the edge-drop previews for the overlay,
// and the window voice may still snap ("maximize", "half left", "half right", "restore") while a hand holds it or
// just after. Part of run.ts's lazy chunk (never at start-up).
import { invoke } from "@tauri-apps/api/core";
import { screenOf, type Rect } from "./geo";
import { SNAP_LABEL, snapRect, workOf, type SnapKind } from "./snapzone";
import { hsFlag, heldWindow } from "./flag";
import type { HandView, Op } from "./engine";

export type SnapOp = Extract<Op, { op: "snap" }>;
type MinOp = Extract<Op, { op: "minimize" }>;
type UnitRect = (r: Rect) => { x: number; y: number; w: number; h: number };

/** How long a flick's flash shows (ms). */
export const FLASH_MS = 450;

/** The window a hand holds or last held, and where it is now. */
let last: { id: number; rect: Rect } | null = null;
const flashes: { rect: Rect; text: string; until: number }[] = [];

const errText = (e: unknown) => (typeof e === "string" ? e : e instanceof Error ? e.message : String(e));
const areaArg = (a: Rect | null) => (a ? [a.x, a.y, a.w, a.h] : null);

/** Follows what the engine does to windows (which one voice means, where it is). */
export function track(op: Op) {
  if (op.op === "grab") last = { id: op.id, rect: { x: op.win.x, y: op.win.y, w: op.win.w, h: op.win.h } };
  else if (op.op === "place" && last?.id === op.id) last.rect = op.rect;
  else if (op.op === "snap" && last?.id === op.id && op.kind !== "restore") last.rect = snapRect(op.area, op.kind);
  if (op.op === "grab") hsFlag.heldAt = Date.now();
}

export function flash(rect: Rect, text: string, now = performance.now()) {
  flashes.push({ rect, text, until: now + FLASH_MS });
  if (flashes.length > 4) flashes.shift();
}

export function snapCall(id: number, how: SnapKind | "restore", area: Rect | null): Promise<void> {
  return invoke<void>("handscreen_snap", { id, how, area: areaArg(area) });
}

/** A snap the engine asked for, once the window's grab or last move (`after`) is done. */
export function runSnap(op: SnapOp, note: (text: string) => void, after: Promise<unknown> = Promise.resolve()) {
  if (op.why === "flick" && op.from) flash(op.from, "Flick: full screen");
  if (op.why === "title") flash(op.kind === "restore" ? op.area : snapRect(op.area, op.kind), SNAP_LABEL[op.kind]);
  void after
    .catch(() => {})
    .then(() => snapCall(op.id, op.kind, op.kind === "restore" ? null : op.area))
    .catch((e) => note(errText(e)));
}

/** A flick down: a maximized window is minimized from full screen (it comes back full screen), any other one from
 *  where it was before the grab. */
export function runMinimize(op: MinOp, note: (text: string) => void, after: Promise<unknown> = Promise.resolve()) {
  if (op.from) flash(op.from, "Flick: minimized");
  const min = (back: Rect | null) => invoke("handscreen_minimize", { id: op.id, back: back ? [back.x, back.y, back.w, back.h] : null });
  const go = () => (op.max ? snapCall(op.id, "max", op.max).then(() => min(null)) : min(op.back));
  void after
    .catch(() => {})
    .then(go)
    .catch((e) => note(errText(e)));
}

/** The overlay's extras: edge-drop previews (`p`) and flick flashes (outlines of kind "flick", with a label). */
export function overlayParts(views: HandView[], unit: UnitRect, now = performance.now()) {
  const p = views.filter((v) => v.snap).map((v) => ({ ...unit(v.snap!.rect), t: SNAP_LABEL[v.snap!.kind] }));
  while (flashes.length && flashes[0].until <= now) flashes.shift();
  const fx = flashes.map((f, i) => ({ ...unit(f.rect), i: -1 - i, k: "flick", t: f.text }));
  return { p, fx };
}

/** "Maximize", "half left", "half right", "restore" by voice: the window a hand holds or held a moment ago. */
export async function snapHeld(kind: SnapKind | "restore", screens: Rect[], work: Rect[], drop: (id: number) => Promise<unknown>): Promise<string> {
  if (!last || !heldWindow(Date.now())) return "Grab a window with your hand first, then say that.";
  const { id } = last;
  // The hand lets go of it, and its last move lands first.
  await drop(id).catch(() => {});
  const rect = last?.id === id ? last.rect : { x: 0, y: 0, w: 1, h: 1 };
  const area = workOf(screenOf({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }, screens), screens, work) ?? null;
  try {
    await snapCall(id, kind, kind === "restore" ? null : area);
  } catch (e) {
    return errText(e);
  }
  if (kind !== "restore" && area) last = { id, rect: snapRect(area, kind) };
  const said: Partial<Record<SnapKind | "restore", string>> = { max: "Full screen.", left: "Left half.", right: "Right half.", restore: "Back to normal size." };
  return said[kind] ?? `${SNAP_LABEL[kind]}.`;
}
