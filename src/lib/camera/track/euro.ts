// Camera Part 4: the One-Euro filter (Casiez, Roussel and Vogel, CHI 2012), used on every hand point. It smooths
// hard when the hand is still (no jitter) and follows quickly when it moves (little lag). `scale` turns speeds into
// palm sizes per second, so the same settings work near and far from the camera. Pure: tests/ui/cameraTrack.test.mjs.

export interface EuroParams {
  /** Hz. Lower = smoother when still, more lag. */
  minCutoff: number;
  /** How fast the cutoff rises with speed (per palm size per second). Higher = less lag when moving. */
  beta: number;
  /** Hz, for the speed estimate. */
  dCutoff: number;
}

export const DEFAULT_EURO: EuroParams = { minCutoff: 1.2, beta: 0.6, dCutoff: 1.0 };

const alpha = (cutoff: number, dt: number) => {
  const tau = 1 / (2 * Math.PI * Math.max(1e-3, cutoff));
  return 1 / (1 + tau / dt);
};

export class OneEuro {
  p: EuroParams;
  private x: number | null = null;
  private dx = 0;
  private t = 0;

  constructor(p: EuroParams = DEFAULT_EURO) {
    this.p = p;
  }

  reset() {
    this.x = null;
    this.dx = 0;
  }

  /** The value now (null before the first sample). */
  get value(): number | null {
    return this.x;
  }

  /** Units per second. */
  get speed(): number {
    return this.dx;
  }

  /** One sample at `tMs` (milliseconds). */
  filter(v: number, tMs: number, scale = 1): number {
    if (this.x === null) {
      this.x = v;
      this.t = tMs;
      this.dx = 0;
      return v;
    }
    if (tMs <= this.t) return this.x;
    const dt = Math.min(0.5, (tMs - this.t) / 1000);
    const raw = (v - this.x) / dt;
    this.dx += alpha(this.p.dCutoff, dt) * (raw - this.dx);
    const cutoff = this.p.minCutoff + this.p.beta * Math.abs(this.dx * scale);
    this.x += alpha(cutoff, dt) * (v - this.x);
    this.t = tMs;
    return this.x;
  }
}

export interface P3 {
  x: number;
  y: number;
  z?: number;
}

/** One-Euro on a list of points (x, y and z each). */
export class PointsFilter {
  private f: OneEuro[] = [];
  p: EuroParams;

  constructor(p: EuroParams = DEFAULT_EURO) {
    this.p = p;
  }

  reset() {
    this.f = [];
  }

  setParams(p: EuroParams) {
    this.p = p;
    for (const f of this.f) f.p = p;
  }

  filter(pts: P3[], tMs: number, scale = 1): P3[] {
    if (this.f.length !== pts.length * 3) this.f = Array.from({ length: pts.length * 3 }, () => new OneEuro(this.p));
    return pts.map((q, i) => ({ x: this.f[i * 3].filter(q.x, tMs, scale), y: this.f[i * 3 + 1].filter(q.y, tMs, scale), z: this.f[i * 3 + 2].filter(q.z ?? 0, tMs, scale) }));
  }

  /** Where the points would be `ms` after the last sample, from their speed (gap filling). */
  predict(ms: number, damp = 0.6): P3[] | null {
    if (!this.f.length || this.f[0].value === null) return null;
    const dt = (Math.min(ms, 120) / 1000) * damp;
    const out: P3[] = [];
    for (let i = 0; i < this.f.length; i += 3) out.push({ x: (this.f[i].value ?? 0) + this.f[i].speed * dt, y: (this.f[i + 1].value ?? 0) + this.f[i + 1].speed * dt, z: (this.f[i + 2].value ?? 0) + this.f[i + 2].speed * dt });
    return out;
  }
}
