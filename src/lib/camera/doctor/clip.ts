// Gesture doctor (spec docs/superpowers/specs/2026-12-27-gesture-doctor.md): a clip is a few seconds of one hand
// (21 points a picture, or none). The vision loop keeps the last 6 s in a ring (cheap: 42 numbers a picture); when
// you say "that was a swipe left" or tap Missed?, the best 2.5 s of it becomes a labeled example. Clips are stored
// compactly: two base-36 characters a number (about a pixel at 1080p), at most ~16 pictures a second.
// Pure: tests/ui/gestureDoctor.test.mjs.
import type { P3 } from "../gestures.ts";

export interface Frame {
  /** ms (a clip's first picture is 0). */
  t: number;
  h: P3[] | null;
}
export interface Clip {
  /** Picture width / height. */
  aspect: number;
  frames: Frame[];
}

/** The ring the loop fills: the last `ms` of pictures of the main hand. */
export class FrameRing {
  ms: number;
  private t: number[] = [];
  private p: (Float32Array | null)[] = [];
  aspect = 16 / 9;

  constructor(ms = 6000) {
    this.ms = ms;
  }

  get size() {
    return this.t.length;
  }

  /** One picture (null = no hand). Copies the points. */
  push(now: number, hand: P3[] | null, aspect?: number) {
    if (aspect && aspect > 0) this.aspect = aspect;
    let a: Float32Array | null = null;
    if (hand && hand.length >= 21) {
      a = new Float32Array(42);
      for (let i = 0; i < 21; i++) {
        a[i * 2] = hand[i].x;
        a[i * 2 + 1] = hand[i].y;
      }
    }
    this.t.push(now);
    this.p.push(a);
    let cut = 0;
    while (cut < this.t.length && now - this.t[cut] > this.ms) cut++;
    if (cut) {
      this.t.splice(0, cut);
      this.p.splice(0, cut);
    }
  }

  clear() {
    this.t = [];
    this.p = [];
  }

  /** The pictures from `from` to `to` (ms, absolute) as a clip (times from the first one). */
  clip(from = -Infinity, to = Infinity): Clip {
    const frames: Frame[] = [];
    let t0 = -1;
    for (let i = 0; i < this.t.length; i++) {
      const t = this.t[i];
      if (t < from || t > to) continue;
      if (t0 < 0) t0 = t;
      const a = this.p[i];
      frames.push({ t: t - t0, h: a ? Array.from({ length: 21 }, (_, k) => ({ x: a[k * 2], y: a[k * 2 + 1] })) : null });
    }
    return { aspect: this.aspect, frames };
  }

  /** The time of the newest picture (-1 when empty). */
  last(): number {
    return this.t.length ? this.t[this.t.length - 1] : -1;
  }
}

/** The middle of the palm. */
export const palmOf = (h: P3[]) => {
  const ids = [0, 5, 9, 13, 17];
  return { x: ids.reduce((a, i) => a + h[i].x, 0) / 5, y: ids.reduce((a, i) => a + h[i].y, 0) / 5 };
};
/** Wrist to middle knuckle with x stretched by the aspect (the unit for moves). */
export const sizeOf = (h: P3[], aspect: number) => Math.hypot((h[9].x - h[0].x) * aspect, h[9].y - h[0].y) || 1e-6;

/** Which kind of gesture a label is: moving (swipes, wave) or held (the rest). */
export const isMoving = (l: string) => l === "wave" || l === "swipeLeft" || l === "swipeRight";

/** The best `ms` of a clip for a gesture: for swipes and waves the most sideways movement, for held gestures the
 *  most still pictures with a hand, for "none" the most movement of any kind. Lets a voice label said a second or
 *  two after the gesture still find it. */
export function pickSegment(c: Clip, label: string, ms = 2500): Clip {
  const f = c.frames;
  if (!f.length || f[f.length - 1].t - f[0].t <= ms) return c;
  const step: number[] = f.map((fr, i) => {
    const prev = f[i - 1];
    if (!i || !fr.h || !prev?.h) return 0;
    const a = palmOf(prev.h);
    const b = palmOf(fr.h);
    const s = sizeOf(fr.h, c.aspect);
    const dx = Math.abs(b.x - a.x) * c.aspect;
    const dy = Math.abs(b.y - a.y);
    if (label === "none") return Math.hypot(dx, dy) / s;
    if (isMoving(label)) return dx / s;
    // Held: a picture with a hand that barely moved scores 1.
    return Math.hypot(dx, dy) / s < 0.15 ? 1 : 0;
  });
  let best = 0;
  let bestScore = -1;
  let j = 0;
  let sum = 0;
  for (let i = 0; i < f.length; i++) {
    sum += step[i];
    while (f[i].t - f[j].t > ms) sum -= step[j++];
    // Ties go to the latest window (closest to the label).
    if (sum >= bestScore) (bestScore = sum), (best = j);
  }
  const t0 = f[best].t;
  const frames = f.filter((x) => x.t >= t0 && x.t <= t0 + ms).map((x) => ({ t: x.t - t0, h: x.h }));
  return { aspect: c.aspect, frames };
}

// ---------- compact storage ----------

const Q = 1295;
const enc = (v: number) => {
  const q = Math.round(((Math.max(-0.1, Math.min(1.1, v)) + 0.1) / 1.2) * Q);
  return q.toString(36).padStart(2, "0");
};
const dec = (s: string) => (parseInt(s, 36) / Q) * 1.2 - 0.1;

/** A clip as a short string: "a<aspect>;<t>:<points or ->;…", at most one picture per 60 ms. */
export function encodeClip(c: Clip): string {
  const out: string[] = [`a${Math.round(c.aspect * 1000) / 1000}`];
  let lastT = -Infinity;
  for (const fr of c.frames) {
    if (fr.t - lastT < 60) continue;
    lastT = fr.t;
    out.push(`${Math.round(fr.t).toString(36)}:${fr.h ? fr.h.slice(0, 21).map((p) => enc(p.x) + enc(p.y)).join("") : "-"}`);
  }
  return out.join(";");
}

export function decodeClip(s: unknown): Clip | null {
  if (typeof s !== "string" || !s.startsWith("a")) return null;
  const parts = s.split(";");
  const aspect = Number(parts[0].slice(1));
  if (!Number.isFinite(aspect) || aspect <= 0 || aspect > 5) return null;
  const frames: Frame[] = [];
  for (const p of parts.slice(1)) {
    const [ts, body] = p.split(":");
    const t = parseInt(ts, 36);
    if (!Number.isFinite(t) || body === undefined) return null;
    if (body === "-") {
      frames.push({ t, h: null });
      continue;
    }
    if (body.length !== 84) return null;
    const h: P3[] = [];
    for (let i = 0; i < 21; i++) h.push({ x: dec(body.slice(i * 4, i * 4 + 2)), y: dec(body.slice(i * 4 + 2, i * 4 + 4)) });
    frames.push({ t, h });
  }
  return { aspect, frames };
}
