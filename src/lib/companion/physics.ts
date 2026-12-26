// Companion: throw and drop physics. The character is a box (its foot at x, y) inside the screen's work area;
// gravity pulls it down, walls, ceiling and floor bounce it back, the floor slows it until it settles.

export interface Body { x: number; y: number; vx: number; vy: number }
/** The area it may move in (screen px). `floor` is where it lands (the work area's bottom or a window edge). */
export interface Bounds { left: number; right: number; top: number; floor: number }

export const GRAVITY = 2600;
export const BOUNCE = 0.55;
export const FLOOR_FRICTION = 0.82;
export const MAX_SPEED = 4200;
/** Below this speed on the floor it stops. */
export const SETTLE_SPEED = 60;

export interface StepResult {
  /** It hit a wall, the ceiling or the floor this step (how hard: speed into it). */
  hit: number;
  /** Came to rest on the floor. */
  settled: boolean;
}

/** Advances the body by `dt` seconds. `halfW` and `height` keep its whole sprite inside the bounds. */
export function step(b: Body, dt: number, bounds: Bounds, halfW: number, height: number): StepResult {
  const d = Math.min(0.05, Math.max(0, dt));
  b.vx = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, b.vx));
  b.vy = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, b.vy + GRAVITY * d));
  b.x += b.vx * d;
  b.y += b.vy * d;
  let hit = 0;
  if (b.x - halfW < bounds.left) {
    b.x = bounds.left + halfW;
    hit = Math.max(hit, Math.abs(b.vx));
    b.vx = Math.abs(b.vx) * BOUNCE;
  } else if (b.x + halfW > bounds.right) {
    b.x = bounds.right - halfW;
    hit = Math.max(hit, Math.abs(b.vx));
    b.vx = -Math.abs(b.vx) * BOUNCE;
  }
  if (b.y - height < bounds.top) {
    b.y = bounds.top + height;
    hit = Math.max(hit, Math.abs(b.vy));
    b.vy = Math.abs(b.vy) * BOUNCE;
  }
  let settled = false;
  if (b.y >= bounds.floor) {
    b.y = bounds.floor;
    if (b.vy > 0) {
      hit = Math.max(hit, b.vy);
      b.vy = -b.vy * BOUNCE;
    }
    b.vx *= FLOOR_FRICTION;
    if (Math.abs(b.vy) < SETTLE_SPEED * 2 && Math.abs(b.vx) < SETTLE_SPEED) {
      b.vy = 0;
      b.vx = 0;
      settled = true;
    }
  }
  return { hit: hit > SETTLE_SPEED * 2 ? hit : 0, settled };
}

/** Speed of the last pointer moves (px/s), for a throw. `samples` = [time ms, x, y], oldest first. */
export function throwVelocity(samples: [number, number, number][], windowMs = 90): { vx: number; vy: number } {
  if (samples.length < 2) return { vx: 0, vy: 0 };
  const last = samples[samples.length - 1];
  let first = samples[0];
  for (const s of samples) if (last[0] - s[0] <= windowMs) {
    first = s;
    break;
  }
  const dt = (last[0] - first[0]) / 1000;
  if (dt <= 0) return { vx: 0, vy: 0 };
  return { vx: (last[1] - first[1]) / dt, vy: (last[2] - first[2]) / dt };
}

/** A let-go counts as a throw above this speed (px/s). */
export const THROW_SPEED = 700;
