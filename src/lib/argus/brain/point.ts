// Argus brain part 2, Task 7: pointing + voice (plan 2026-12-29-argus-brain-part2.md; owner: "put that there" with
// the camera). With hands on screen, the pointing hand's screen spot is kept for a few seconds (camera/handscreen/
// pointed.ts); without it, the mouse cursor is the pointer (the camera's finger mouse moves it too). "What's that"
// names the control and window there, "close this" closes that window (it asks itself about unsaved work), and "put
// that there" moves the window pointed at first to where the hand points now (undo puts it back). Rust:
// argus/point.rs. Pure. Tests: tests/ui/brainPoint.test.mjs.
import type { AbilityResult } from "./abilities.ts";

export interface Spot {
  x: number;
  y: number;
  t: number;
}
export interface PointDeps {
  /** The pointing hand's recent spots (oldest first); empty = use the mouse cursor. */
  history: () => Spot[];
  point: (op: "what" | "close" | "move" | "place", args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  now: () => number;
}

const FRESH_MS = 1500;
const dist = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);

/** The spot pointed at now (null = no fresh hand: Rust uses the mouse cursor). */
export function nowSpot(h: Spot[], now: number): Spot | null {
  const last = h[h.length - 1];
  return last && now - last.t <= FRESH_MS ? last : null;
}

/** "That" (where the hand rested first, in the last few seconds) and "there" (where it points now). */
export function thatThere(h: Spot[], now: number, windowMs = 6000): { that: Spot; there: Spot } | null {
  const there = nowSpot(h, now);
  if (!there) return null;
  const recent = h.filter((p) => p.t >= now - windowMs && p.t <= now - 500);
  // A rest: two readings close together (the hand held still for a moment), far from where it points now.
  for (let i = 0; i + 1 < recent.length; i++) {
    const a = recent[i], b = recent[i + 1];
    if (dist(a, b) <= 40 && b.t - a.t <= 700 && dist(a, there) > 120) return { that: a, there };
  }
  return null;
}

const at = (p: Spot | null) => (p ? { at: [Math.round(p.x), Math.round(p.y)] } : {});

export function pointOps(d: PointDeps) {
  const fail = (e: unknown): AbilityResult => ({ ok: false, say: typeof e === "string" ? e : e instanceof Error ? e.message : String(e) });
  return {
    whats_that: async (): Promise<AbilityResult> => {
      try {
        const r = await d.point("what", at(nowSpot(d.history(), d.now())));
        const name = String(r.name ?? ""), kind = String(r.kind ?? ""), title = String(r.title ?? "");
        if (!name && !title) return { ok: false, say: "There's nothing there I can read. Try look_at_screen." };
        const thing = name ? `${kind && kind !== "other" ? `the ${kind} ` : ""}“${name}”` : "a part with no name";
        return { ok: true, say: `You're pointing at ${thing}${title ? ` in “${title}”` : ""}.` };
      } catch (e) {
        return fail(e);
      }
    },
    close_this: async (): Promise<AbilityResult> => {
      try {
        const r = await d.point("close", at(nowSpot(d.history(), d.now())));
        return { ok: true, say: `Closing “${String(r.title ?? "that window")}”. If it has unsaved work it will ask.`, spoken: "Closing it." };
      } catch (e) {
        return fail(e);
      }
    },
    put_that_there: async (): Promise<AbilityResult> => {
      const h = d.history();
      const tt = thatThere(h, d.now());
      if (!tt) return { ok: false, say: nowSpot(h, d.now()) ? "Point at the window first, hold a moment, then point where it goes." : "Turn on hands on screen and point: at the window, then where it goes." };
      try {
        const r = await d.point("move", { at: [tt.that.x, tt.that.y], to: [tt.there.x, tt.there.y] });
        const old = r.old as number[] | undefined;
        return { ok: true, say: `Moved “${String(r.title ?? "the window")}”.`, undo: old ? async () => void (await d.point("place", { id: r.id, rect: old })) : undefined };
      } catch (e) {
        return fail(e);
      }
    },
  };
}

export const POINT_OPS = ["whats_that", "close_this", "put_that_there"] as const;
