// Hands on: point and talk (owner's answer 9). While hands on screen or mouse mode is on, "click that", "double click
// that" / "open this", "right click that", "drag this there" and "close those two" act where you point (the pointing
// hand's spots kept by handscreen/pointed.ts; in mouse mode, the cursor's). "That" is where the hand rested; "those
// two" are the last two places it rested on (far enough apart). Voice phrases: voice/handsPointCommands.ts. Pure parts
// tested in tests/ui/handsPlusPoint.test.mjs; the doing (pointDo) runs in the main window.
import { invoke } from "@tauri-apps/api/core";
import type { Spot } from "../handscreen/pointed";

const dist = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y);

/** The places the hand rested on in the last `windowMs` (a rest: two readings within 40 px and 700 ms), newest last,
 *  each more than `apart` px from the one before it. */
export function restSpots(h: Spot[], now: number, windowMs = 9000, apart = 120): Spot[] {
  const recent = h.filter((p) => p.t >= now - windowMs && p.t <= now);
  const out: Spot[] = [];
  for (let i = 0; i + 1 < recent.length; i++) {
    const a = recent[i], b = recent[i + 1];
    if (dist(a, b) > 40 || b.t - a.t > 700) continue;
    const last = out[out.length - 1];
    if (!last || dist(last, a) > apart) out.push(a);
  }
  return out;
}

/** The spot pointed at now (fresh within 1.5 s), or null. */
export function spotNow(h: Spot[], now: number): Spot | null {
  const last = h[h.length - 1];
  return last && now - last.t <= 1500 ? last : null;
}

export type PointOp = "click" | "double" | "right" | "drag" | "close2" | "close3";

/** "close those two" → close2; "click that" → click … (null: not one of these). */
export function pointOpOf(arg: string): PointOp | null {
  return (["click", "double", "right", "drag", "close2", "close3"] as const).find((o) => o === arg) ?? null;
}

const xy = (p: Spot) => ({ x: Math.round(p.x), y: Math.round(p.y) });

/** Does one (main window). Returns what to say. */
export async function pointDo(op: PointOp): Promise<string> {
  const [{ pointHistory }, { hsFlag }] = await Promise.all([import("../handscreen/pointed"), import("../handscreen/flag")]);
  if (!hsFlag.on && !hsFlag.mouse) return "Turn hands on first (say “hands on” or “mouse mode”), then point.";
  const h = pointHistory();
  const now = Date.now();
  const here = spotNow(h, now);
  const screen = hsFlag.on;
  const input = (o: string, p: Spot) => invoke("handscreen_input", { op: o, ...xy(p) });
  try {
    if (op === "click" || op === "double" || op === "right") {
      if (screen) {
        if (!here) return "Point at it first.";
        if (op === "right") await input("right", here);
        else for (let n = op === "double" ? 2 : 1; n > 0; n--) await input("click", here);
      } else await invoke("mouse_button", { button: op === "right" ? "right" : "left", op: op === "double" ? "double" : "click" });
      return op === "right" ? "Right-clicked." : op === "double" ? "Opened it." : "Clicked.";
    }
    if (op === "drag") {
      const rests = restSpots(h, now);
      const to = here;
      const from = [...rests].reverse().find((r) => to && dist(r, to) > 120);
      if (!from || !to) return "Point at it, hold a moment, then point where it goes and say it again.";
      if (screen) {
        await input("sdown", from);
        await input("move", { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2, t: 0 });
        await input("move", to);
        await input("up", to);
      } else await (await import("./mouseGlue")).dragTo(from, to);
      return "Dragged it there.";
    }
    const n = op === "close3" ? 3 : 2;
    const rests = restSpots(h, now).slice(-n);
    if (rests.length < n) return `Point at each of the ${n} windows for a moment first, then say it.`;
    const closed: string[] = [];
    for (const p of rests) {
      const r = await invoke<{ title?: string }>("argus_do", { op: "point.close", args: { at: [Math.round(p.x), Math.round(p.y)] } }).catch(() => null);
      if (r?.title && !closed.includes(r.title)) closed.push(r.title);
    }
    return closed.length ? `Closing ${closed.map((t) => `“${t}”`).join(" and ")}. Anything unsaved will ask first.` : "There were no windows there I could close.";
  } catch (e) {
    return typeof e === "string" ? e : "That didn't work.";
  }
}
