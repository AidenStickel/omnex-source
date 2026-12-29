// Hands on screen: "put it back" (hands 2, step 2.6; pure, tests/ui/handsUndo.test.mjs). Remembers where each window
// was before a hand moved, resized, threw, flicked or closed it, newest last. A closed window can't be brought back:
// it is remembered so that asking says so.
import type { Op, Win } from "./engine.ts";
import type { Rect } from "./geo.ts";

export interface Done {
  id: number;
  title: string;
  what: "moved" | "resized" | "minimized" | "closed";
  /** Where it was. */
  rect: Rect;
  /** It was maximized. */
  max: boolean;
  /** A hand changed its size (kept when a flick follows). */
  sized?: boolean;
  /** Snapped to full screen, a half or a quarter: made normal size again first. */
  snapped?: boolean;
}

export const KEPT = 10;

export class UndoList {
  private list: Done[] = [];
  /** Grabbed and not let go of yet, by window. */
  private held = new Map<number, Done>();

  get size() {
    return this.list.length;
  }

  /** What the engine asked for. A grab that moves nothing isn't remembered. */
  note(op: Op) {
    if (op.op === "grab") {
      const w: Win = op.win;
      this.held.set(op.id, { id: op.id, title: w.title, what: "moved", rect: { x: w.x, y: w.y, w: w.w, h: w.h }, max: w.max });
    } else if (op.op === "place" || op.op === "minimize" || op.op === "snap") {
      const d = this.held.get(op.id);
      if (!d) return;
      if (!this.list.includes(d)) this.add(d);
      if (op.op === "minimize") d.what = "minimized";
      else if (op.op === "snap" || op.size) d.what = "resized";
      if (op.op === "snap") d.snapped = d.sized = true;
      else if (op.op === "place" && op.size) d.sized = true;
    }
  }

  closed(w: Win) {
    this.add({ id: w.id, title: w.title, what: "closed", rect: { x: w.x, y: w.y, w: w.w, h: w.h }, max: w.max });
  }

  /** The window couldn't be touched after all: nothing to put back. */
  forget(id: number) {
    const d = this.held.get(id);
    this.held.delete(id);
    this.list = this.list.filter((x) => x !== d);
  }

  take(): Done | null {
    return this.list.pop() ?? null;
  }

  private add(d: Done) {
    this.list.push(d);
    if (this.list.length > KEPT) this.list.shift();
  }
}

/** The calls that put a window back (none for a closed one). */
export function restoreCalls(d: Done): [string, Record<string, unknown>][] {
  if (d.what === "closed") return [];
  const out: [string, Record<string, unknown>][] = [];
  if (d.snapped) out.push(["handscreen_snap", { id: d.id, how: "restore", area: null }]);
  if (d.what === "minimized") out.push(["pc_action", { kind: "window_id", args: { id: d.id, op: "restore" }, confirmed: true }]);
  if (d.max && d.title) {
    // Back onto its monitor (a half-size window in the middle of it), then maximized again.
    const { x, y, w, h } = d.rect;
    out.push(["handscreen_place", { id: d.id, x: Math.round(x + w / 4), y: Math.round(y + h / 4), w: Math.round(w / 2), h: Math.round(h / 2), size: true }]);
    out.push(["pc_action", { kind: "window", args: { op: "maximize", name: d.title }, confirmed: true }]);
  } else out.push(["handscreen_place", { id: d.id, ...d.rect, size: !!d.sized }]);
  return out;
}
