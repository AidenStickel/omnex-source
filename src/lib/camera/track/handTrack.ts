// Camera Part 4: hands that stay the same hand. Each picture's hands (up to two) are matched to the hands already
// tracked by where their palms are, so a hand keeps its id and the main hand never swaps with the other one; every
// point goes through the One-Euro filter (euro.ts); a hand that drops out for a few pictures is filled in from its
// speed (marked `predicted`) instead of vanishing and breaking a stroke. Pure: tests/ui/cameraTrack.test.mjs.
import { DEFAULT_EURO, PointsFilter, type EuroParams, type P3 } from "./euro.ts";

/** A tracked hand: its 21 points (0..1 of the picture, smoothed) plus what the tracker knows about it. Still a
 *  plain point list, so everything that takes `P3[]` keeps working. */
export type Hand = P3[] & {
  id?: number;
  /** MediaPipe's 3D points in meters (no picture stretch, no foreshortening), smoothed, when given. */
  world?: P3[] | null;
  /** The model's confidence 0..1. */
  score?: number;
  side?: string;
  /** Filled in from the hand's speed: the model lost it for a moment. */
  predicted?: boolean;
  /** The hand-sign model's answer, when it runs. */
  gesture?: { name: string; score: number } | null;
  /** The model's points before smoothing (the auto-improver retunes the smoothing on them). */
  raw?: P3[] | null;
};

export interface RawHand {
  pts: P3[];
  world?: P3[] | null;
  score?: number;
  side?: string;
  gesture?: { name: string; score: number } | null;
}

export interface TrackParams {
  euro: EuroParams;
  /** How long a lost hand is filled in (ms). 0 = never. */
  gapMs: number;
  /** Largest jump (in palm sizes) that still counts as the same hand. */
  gate: number;
}

export const DEFAULT_TRACK: TrackParams = { euro: DEFAULT_EURO, gapMs: 150, gate: 3 };

interface Track {
  id: number;
  img: PointsFilter;
  world: PointsFilter;
  last: Hand;
  seen: number;
  center: { x: number; y: number };
  size: number;
  side?: string;
  frames: number;
}

/** Palm middle and size with x stretched by the picture's aspect, so sizes are the same in every direction. */
export function palmOf(h: P3[], aspect = 1): { x: number; y: number; size: number } {
  const ids = [0, 5, 9, 13, 17];
  const x = (ids.reduce((a, i) => a + h[i].x, 0) / 5) * aspect;
  const y = ids.reduce((a, i) => a + h[i].y, 0) / 5;
  const dd = (i: number) => Math.hypot((h[i].x - h[0].x) * aspect, h[i].y - h[0].y);
  return { x, y, size: Math.max(1e-4, (dd(5) + dd(9) + dd(17)) / 3) };
}

const asHand = (pts: P3[], extra: Partial<Hand>): Hand => Object.assign(pts, extra) as Hand;

export class HandTracker {
  p: TrackParams;
  aspect: number;
  private tracks: Track[] = [];
  private nextId = 1;
  private primary = -1;

  constructor(p: TrackParams = DEFAULT_TRACK, aspect = 1) {
    this.p = p;
    this.aspect = aspect;
  }

  setParams(p: TrackParams) {
    this.p = p;
    for (const t of this.tracks) {
      t.img.setParams(p.euro);
      t.world.setParams(p.euro);
    }
  }

  reset() {
    this.tracks = [];
    this.primary = -1;
  }

  /** The hands now: the main hand first (it stays first while it is in view), then the other one. */
  update(raw: RawHand[], now: number): Hand[] {
    const hands = raw.filter((r) => r.pts && r.pts.length >= 21);
    const palms = hands.map((r) => palmOf(r.pts, this.aspect));
    // Every (track, hand) pair by distance in palm sizes; a different left/right label costs a little extra.
    const pairs: { t: number; h: number; c: number }[] = [];
    this.tracks.forEach((t, ti) =>
      palms.forEach((p, hi) => {
        const c = Math.hypot(p.x - t.center.x, p.y - t.center.y) / Math.max(t.size, p.size) + (t.side && hands[hi].side && t.side !== hands[hi].side ? 0.75 : 0);
        if (c <= this.p.gate) pairs.push({ t: ti, h: hi, c });
      }),
    );
    pairs.sort((a, b) => a.c - b.c);
    const tUsed = new Set<number>();
    const hUsed = new Set<number>();
    const match = new Map<number, number>();
    for (const pr of pairs) {
      if (tUsed.has(pr.t) || hUsed.has(pr.h)) continue;
      tUsed.add(pr.t);
      hUsed.add(pr.h);
      match.set(pr.h, pr.t);
    }
    const out: Hand[] = [];
    hands.forEach((r, hi) => {
      let t = match.has(hi) ? this.tracks[match.get(hi) as number] : undefined;
      if (!t) {
        t = { id: this.nextId++, img: new PointsFilter(this.p.euro), world: new PointsFilter(this.p.euro), last: [] as unknown as Hand, seen: now, center: palms[hi], size: palms[hi].size, side: r.side, frames: 0 };
        this.tracks.push(t);
      }
      const scale = 1 / palms[hi].size;
      const pts = t.img.filter(r.pts, now, scale);
      const world = r.world && r.world.length >= 21 ? t.world.filter(r.world, now, 1 / 0.08) : null;
      const h = asHand(pts, { id: t.id, world, score: r.score ?? 1, side: r.side, predicted: false, gesture: r.gesture ?? null, raw: r.pts });
      const pc = palmOf(pts, this.aspect);
      t.last = h;
      t.seen = now;
      t.center = pc;
      t.size = pc.size;
      t.side = r.side ?? t.side;
      t.frames++;
      out.push(h);
    });
    // Lost hands: filled in from their speed for a moment, then forgotten.
    const keep: Track[] = [];
    for (const t of this.tracks) {
      if (t.seen === now) {
        keep.push(t);
        continue;
      }
      const gone = now - t.seen;
      if (gone > this.p.gapMs) continue;
      keep.push(t);
      const pred = t.img.predict(gone);
      if (pred) out.push(asHand(pred, { id: t.id, world: t.last.world ?? null, score: (t.last.score ?? 1) * 0.5, side: t.side, predicted: true, gesture: t.last.gesture ?? null }));
    }
    this.tracks = keep;
    if (!out.length) {
      this.primary = -1;
      return out;
    }
    // The main hand stays the main hand; a new one is the biggest (closest to the camera).
    if (!out.some((h) => h.id === this.primary)) this.primary = [...out].sort((a, b) => palmOf(b, this.aspect).size - palmOf(a, this.aspect).size)[0].id ?? -1;
    return out.sort((a, b) => (a.id === this.primary ? -1 : b.id === this.primary ? 1 : palmOf(b, this.aspect).size - palmOf(a, this.aspect).size));
  }
}
