// Camera Part 4: a simple 3D hand (21 points like MediaPipe's) built from finger bends, turned and placed in the
// picture. The sign classifier's built-in examples come from it, and the tests use it to make realistic hands at any
// angle without a camera. Pure. Units: the palm (wrist to middle knuckle) is 1 long.
import type { P3 } from "./euro.ts";

export type Thumb = "out" | "tucked" | "side" | "touch";

export interface HandSpec {
  /** Index, middle, ring, pinky: 0 = straight … 1 = curled into the palm. */
  curl: [number, number, number, number];
  thumb: Thumb;
  /** Turn in the picture (radians), around the up axis, and forward / back. */
  roll?: number;
  yaw?: number;
  pitch?: number;
  /** Palm length in the picture (0..1 of its height). */
  scale?: number;
  cx?: number;
  cy?: number;
  /** Picture width / height. */
  aspect?: number;
  left?: boolean;
  /** Point jitter, in palm lengths. */
  noise?: number;
  /** Extra spread of the fingers (radians). */
  spread?: number;
  /** Finger length multipliers (index … pinky, then thumb): hands differ. */
  prop?: number[];
  rnd?: () => number;
}

type V = [number, number, number];
const MCP: V[] = [[0.36, -0.92, 0], [0.12, -1.0, 0], [-0.12, -0.95, 0], [-0.34, -0.83, 0]];
const LEN = [[0.44, 0.26, 0.21], [0.5, 0.3, 0.22], [0.46, 0.28, 0.21], [0.35, 0.21, 0.19]];
const FAN = [0.12, 0.02, -0.08, -0.2];
const BEND = [1.45, 1.75, 1.05];
const CMC: V = [0.22, -0.22, 0];
const TLEN = [0.34, 0.3, 0.24];

const add = (a: V, b: V, k = 1): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const norm = (a: V): V => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** A seeded random number generator (the same seed gives the same hands). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The hand in its own frame: palm facing the camera, fingers up (y down, like the picture), thumb toward +x. */
function handFrame(s: HandSpec, rnd: () => number): V[] {
  const p: V[] = new Array(21);
  p[0] = [0, 0, 0];
  const j = (k: number) => (rnd() - 0.5) * k;
  for (let f = 0; f < 4; f++) {
    const a = FAN[f] * (1 + (s.spread ?? 0) * 4) + j(0.06);
    const up = norm([Math.sin(a), -Math.cos(a), 0]);
    let at: V = MCP[f];
    p[5 + f * 4] = at;
    let phi = 0;
    for (let b = 0; b < 3; b++) {
      phi += Math.max(0, s.curl[f] * BEND[b] + j(0.12));
      const dir: V = [up[0] * Math.cos(phi), up[1] * Math.cos(phi), -Math.sin(phi)];
      at = add(at, dir, LEN[f][b] * (s.prop?.[f] ?? 1));
      p[6 + f * 4 + b] = at;
    }
  }
  p[1] = CMC;
  const chain = (dirs: V[]) => {
    let at = CMC;
    dirs.forEach((d, i) => {
      at = add(at, norm(d), TLEN[i] * (s.prop?.[4] ?? 1));
      p[2 + i] = at;
    });
  };
  if (s.thumb === "out") chain([[0.85 + j(0.1), -0.5 + j(0.1), -0.1], [0.82, -0.56 + j(0.1), -0.12], [0.78, -0.62 + j(0.1), -0.12]]);
  else if (s.thumb === "side") chain([[0.35, -0.9, -0.2], [0.15, -0.95, -0.3], [0.05, -0.95, -0.35]]);
  else if (s.thumb === "tucked") chain([[0.25 + j(0.1), -0.8, -0.35], [-0.55, -0.55 + j(0.1), -0.6], [-0.85 + j(0.1), -0.2, -0.5]]);
  else {
    // Touching the index tip: the thumb reaches the tip in two bends.
    const tip = add(p[8], [0.03, 0.04, -0.02]);
    const mcp = add(CMC, norm([0.45, -0.75, -0.3]), TLEN[0]);
    const ip: V = [(mcp[0] + tip[0]) / 2 + 0.06, (mcp[1] + tip[1]) / 2 + 0.03, (mcp[2] + tip[2]) / 2 - 0.05];
    p[2] = mcp;
    p[3] = ip;
    p[4] = tip;
  }
  return p;
}

/** The angle that turns the thumb (as drawn) to point at `target` radians in the picture (y down). */
export function rollFor(target: number, left = false): number {
  const dir = Math.atan2(-0.56, left ? -0.82 : 0.82);
  return target - dir;
}

/** A hand: its picture points (0..1, x by width, z like MediaPipe's) and its world points (meters). */
export function synthHand(s: HandSpec): { image: P3[]; world: P3[] } {
  const rnd = s.rnd ?? seeded(7);
  let p = handFrame(s, rnd);
  if (s.left) p = p.map((q) => [-q[0], q[1], q[2]]);
  // Centered on the palm, then turned: roll in the picture, yaw around the up axis, pitch forward.
  const c = [0, 5, 9, 13, 17].reduce<V>((a, i) => add(a, p[i], 0.2), [0, 0, 0]);
  const r = s.roll ?? 0;
  const y = s.yaw ?? 0;
  const t = s.pitch ?? 0;
  const turn = (q: V): V => {
    let [x0, y0, z0] = [q[0] - c[0], q[1] - c[1], q[2] - c[2]];
    [x0, y0] = [x0 * Math.cos(r) - y0 * Math.sin(r), x0 * Math.sin(r) + y0 * Math.cos(r)];
    [x0, z0] = [x0 * Math.cos(y) + z0 * Math.sin(y), -x0 * Math.sin(y) + z0 * Math.cos(y)];
    [y0, z0] = [y0 * Math.cos(t) - z0 * Math.sin(t), y0 * Math.sin(t) + z0 * Math.cos(t)];
    return [x0, y0, z0];
  };
  const q = p.map(turn);
  const k = s.scale ?? 0.18;
  const asp = s.aspect ?? 1;
  const n = s.noise ?? 0;
  const g = () => (rnd() + rnd() + rnd() - 1.5) * n;
  const cx = s.cx ?? 0.5;
  const cy = s.cy ?? 0.5;
  return {
    image: q.map((v) => ({ x: cx + ((v[0] + g()) * k) / asp, y: cy + (v[1] + g()) * k, z: ((v[2] + g()) * k) / asp })),
    world: q.map((v) => ({ x: (v[0] + g()) * 0.09, y: (v[1] + g()) * 0.09, z: (v[2] + g()) * 0.09 })),
  };
}
