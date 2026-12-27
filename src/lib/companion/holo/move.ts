// Where Argus floats, pure: it stays on the screen, glides to a spot a voice command picked, and works out that
// spot (beside the mouse for "come", a corner with room for the ring). No walking: it otherwise stays exactly
// where the owner drags it. Tests: tests/ui/companionHolo.test.mjs.

export interface Box { left: number; top: number; right: number; bottom: number }
export interface Pt { x: number; y: number }

/** The center kept at least half a ring from every edge. */
export function holoClamp(p: Pt, a: Box, size: number): Pt {
  const r = size / 2;
  return { x: Math.max(a.left + r, Math.min(a.right - r, p.x)), y: Math.max(a.top + r, Math.min(a.bottom - r, p.y)) };
}

/** One frame of gliding toward `to`: fast at first, easing in, at least 120 px/s; `arrived` within 1.5 px. */
export function glideStep(p: Pt, to: Pt, dt: number): Pt & { arrived: boolean } {
  const dx = to.x - p.x;
  const dy = to.y - p.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1.5) return { x: to.x, y: to.y, arrived: true };
  const step = Math.min(dist, Math.max(dist * (1 - Math.pow(0.03, dt)), 120 * dt));
  return { x: p.x + (dx / dist) * step, y: p.y + (dy / dist) * step, arrived: false };
}

/** "Come here" (beside the mouse, on the side with room) and "go to the corner" (tl, tr, bl, br). */
export function holoSpot(op: string, arg: string, cursor: Pt | null, a: Box, size: number): Pt | null {
  const m = size / 2 + 16;
  if (op === "come") return cursor ? { x: cursor.x + (cursor.x + m * 2 < a.right ? m : -m), y: cursor.y } : null;
  if (op === "corner") return { x: arg.endsWith("l") ? a.left + m : a.right - m, y: arg.startsWith("t") ? a.top + m : a.bottom - m };
  return null;
}
