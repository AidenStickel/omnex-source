// Companion: where it goes by itself (owner's 4 options): wander the screen, sit on window edges and the taskbar
// (falls when the window moves away), follow the mouse, or stay put. Floaters (none now) fly
// anywhere; CRT Bot walks along the floor or an edge and hops between them. Screen px; x, y = the foot.
import type { Roam } from "./settings.ts";
import { tune } from "./tune.ts";

export interface Area { left: number; top: number; right: number; bottom: number }
/** A free strip along a window's top edge (screen px), from Rust (covered parts already cut away). */
export interface Edge { x0: number; x1: number; y: number }

export interface RoamState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  target: { x: number; y: number } | null;
  /** The edge it sits on (null = floor or air). */
  edge: Edge | null;
  falling: boolean;
  hop: { fromY: number; startX: number; dist: number } | null;
}

export interface RoamCtx {
  mode: Roam;
  floats: boolean;
  /** px/s */
  speed: number;
  area: Area;
  edges: Edge[];
  cursor: { x: number; y: number } | null;
  wantMove: boolean;
  dt: number;
  rng: () => number;
  halfW: number;
  height: number;
  /** Don't move (voice active, dragging, asleep…). */
  hold: boolean;
}

export const newRoam = (x: number, y: number): RoamState => ({ x, y, vx: 0, vy: 0, facing: 1, target: null, edge: null, falling: false, hop: null });

export function clampTo(a: Area, x: number, y: number, halfW: number, height: number) {
  return { x: Math.max(a.left + halfW, Math.min(a.right - halfW, x)), y: Math.max(a.top + height, Math.min(a.bottom, y)) };
}

/** The edge closest to (x, y) that the sprite fits on, other than `not`. */
export function pickEdge(edges: Edge[], x: number, y: number, halfW: number, height: number, area: Area, not?: Edge | null): Edge | null {
  let best: Edge | null = null;
  let bestD = Infinity;
  for (const e of edges) {
    if (e.x1 - e.x0 < halfW * 2 + 8) continue;
    if (e.y - height < area.top + 4 || e.y > area.bottom - 4) continue;
    if (not && Math.abs(e.y - not.y) < 2 && e.x0 === not.x0) continue;
    const cx = Math.max(e.x0 + halfW, Math.min(e.x1 - halfW, x));
    const d = Math.hypot(cx - x, e.y - y);
    if (d < bestD) {
      bestD = d;
      best = e;
    }
  }
  return best;
}

/** The edge is still there (same height, still under the character). */
export function edgeStill(e: Edge, edges: Edge[], x: number): boolean {
  return edges.some((n) => Math.abs(n.y - e.y) <= 3 && n.x0 <= x && n.x1 >= x);
}

/** The highest surface under x at or below y (an edge or the floor). */
export function landingY(edges: Edge[], x: number, y: number, floor: number): { y: number; edge: Edge | null } {
  let best = { y: floor, edge: null as Edge | null };
  for (const e of edges) if (e.x0 <= x && e.x1 >= x && e.y >= y - 1 && e.y < best.y) best = { y: e.y, edge: e };
  return best;
}

function moveToward(st: RoamState, tx: number, ty: number, speed: number, dt: number): boolean {
  const dx = tx - st.x;
  const dy = ty - st.y;
  const d = Math.hypot(dx, dy);
  if (d < 2) {
    st.x = tx;
    st.y = ty;
    st.vx = 0;
    st.vy = 0;
    return true;
  }
  const ease = tune("move.easePx");
  const v = Math.min(d / Math.max(dt, 0.001), speed * (d < ease ? 0.5 + d / (ease * 2) : 1));
  st.vx = (dx / d) * v;
  st.vy = (dy / d) * v;
  st.x += st.vx * dt;
  st.y += st.vy * dt;
  if (Math.abs(dx) > 1) st.facing = dx > 0 ? 1 : -1;
  return false;
}

/** One step. Returns true while it is travelling (the "moving" animation). */
export function roamStep(st: RoamState, c0: RoamCtx): boolean {
  // Walkers stay on the floor unless "Sit on window edges" is picked (owner, 2026-12-26: "i don't want it to bounce
  // around like this, i want it to walk around flat"). A perch it was sent to keeps working while it holds still.
  const c1 = !c0.floats && c0.mode !== "edges" && !c0.hold ? { ...c0, edges: [] } : c0;
  // Tune everything: the owner's walk speed scale ("move.speedScale", 1 = as set on the Companion page).
  const scale = tune("move.speedScale");
  const c = scale === 1 ? c1 : { ...c1, speed: c1.speed * scale };
  const floor = c.area.bottom;
  // Walkers (and anyone on an edge) fall when nothing holds them up.
  if (st.falling) {
    st.vy += tune("move.gravity") * c.dt;
    st.y += st.vy * c.dt;
    const land = landingY(c.edges, st.x, st.y - st.vy * c.dt, floor);
    if (st.y >= land.y) {
      st.y = land.y;
      st.vy = 0;
      st.falling = false;
      st.edge = land.edge;
    }
    return false;
  }
  if (st.edge && !edgeStill(st.edge, c.edges, st.x)) {
    st.edge = null;
    if (c.mode === "edges" || !c.floats) {
      st.falling = true;
      st.vy = 0;
      return false;
    }
  }
  // Stay put still goes where it is sent ("come here", a corner), then stays.
  if (c.hold || (c.mode === "stay" && !st.target)) {
    st.vx = 0;
    return false;
  }
  if (c.mode === "follow" && c.cursor) {
    const tx = c.cursor.x + tune("move.followGapPx");
    const ty = c.floats ? c.cursor.y + 60 : floor;
    const p = clampTo(c.area, tx, ty, c.halfW, c.height);
    if (Math.hypot(p.x - st.x, p.y - st.y) < tune("move.followNearPx") && !st.target) return false;
    const far = Math.hypot(p.x - st.x, p.y - st.y);
    const done = moveToward(st, p.x, c.floats ? p.y : floor, c.speed * Math.min(tune("move.followCatchUp"), 1 + far / tune("move.followRampPx")), c.dt);
    st.edge = null;
    return !done;
  }
  if (!st.target && c.wantMove) {
    if (c.mode === "edges") {
      const e = c.rng() < tune("move.edgeFloorOdds") ? null : pickEdge(c.edges, st.x + (c.rng() - 0.5) * tune("move.edgeReachPx"), st.y, c.halfW, c.height, c.area, st.edge);
      const tx = e ? Math.max(e.x0 + c.halfW, Math.min(e.x1 - c.halfW, e.x0 + (e.x1 - e.x0) * c.rng())) : c.area.left + c.halfW + c.rng() * (c.area.right - c.area.left - c.halfW * 2);
      st.target = { x: tx, y: e ? e.y : floor };
      st.edge = null;
      st.hop = { fromY: st.y, startX: st.x, dist: Math.abs(tx - st.x) || 1 };
    } else if (c.floats) {
      const p = clampTo(c.area, c.area.left + c.rng() * (c.area.right - c.area.left), c.area.top + c.height + 40 + c.rng() * (c.area.bottom - c.area.top - c.height - 60), c.halfW, c.height);
      st.target = p;
    } else {
      const lo = st.edge ? st.edge.x0 + c.halfW : c.area.left + c.halfW;
      const hi = st.edge ? st.edge.x1 - c.halfW : c.area.right - c.halfW;
      st.target = { x: lo + c.rng() * Math.max(0, hi - lo), y: st.edge ? st.edge.y : floor };
    }
  }
  if (!st.target) {
    // Walkers stand on something.
    if (!c.floats && !st.edge && st.y < floor - 1) {
      st.falling = true;
      st.vy = 0;
    }
    return false;
  }
  const t = st.target;
  let done: boolean;
  if (st.hop && !c.floats) {
    // Walkers hop to an edge: across in x, an arc in y.
    const dx = t.x - st.x;
    const stepX = Math.sign(dx) * Math.min(Math.abs(dx), c.speed * tune("move.hopSpeed") * c.dt);
    st.x += stepX;
    st.vx = stepX / Math.max(c.dt, 0.001);
    if (Math.abs(dx) > 1) st.facing = dx > 0 ? 1 : -1;
    const p = Math.min(1, Math.abs(st.x - st.hop.startX) / st.hop.dist);
    st.y = st.hop.fromY + (t.y - st.hop.fromY) * p - Math.sin(p * Math.PI) * Math.min(tune("move.hopMaxPx"), tune("move.hopBasePx") + st.hop.dist / 6);
    done = Math.abs(t.x - st.x) < 1;
    if (done) st.y = t.y;
  } else done = moveToward(st, t.x, t.y, c.speed, c.dt);
  if (done) {
    st.target = null;
    st.hop = null;
    st.edge = c.mode === "edges" ? landingY(c.edges, st.x, st.y, floor).edge : st.edge;
  }
  return !done;
}
