// Hands on (both modes): fewer missed and fewer accidental clicks (owner's #1 pain; pure, tests/ui/handsPlusClicks.test.mjs
// measures it on made-up camera traces at 30 and 60 checks a second).
// Missed pinches (PinchGate): a pinch counts at `closeAt` hand sizes as before, and also a little looser (up to
// `soft` times closeAt) when the fingers close quickly from open (within 300 ms) to under 60% of how far apart THIS
// hand's fingers usually are when open: a light pinch from a small or turned hand still counts, a hand slowly relaxing
// doesn't.
// Accidental clicks (ClickGuard): no click while the hand moves fast (over `maxSpeed` hand sizes a second), with the
// hand touching the picture's edge (the points are guessed there), from a pinch that began within `rejoinMs` of the
// hand coming back into view (a hand returning half closed), in a fist, or within `debounceMs` of the last click. Every limit is in ms or hand sizes, so 30 and 60 checks a second
// behave the same.
import type { P3 } from "../gestures.ts";
import { edgeOf, palmOf } from "./poses.ts";

export interface GateCfg {
  closeAt: number;
  openAt: number;
  /** How much looser a quick light pinch may be (1 = off). */
  soft: number;
}

/** A light pinch must stay light this long (ms) to count. */
export const CONFIRM_MS = 60;

/** Remaps each hand's pinch reading so a quick light pinch reads as closed (the engines keep their own hysteresis). */
export class PinchGate {
  private seen = new Map<number, { open: number; openFrom: number; wasOpen: boolean; lastOpenAt: number; closedAt: number; at: number; soft: boolean; pend: number; out: number }>();

  adjust(id: number, gap: number, now: number, c: GateCfg): number {
    if (!Number.isFinite(gap)) return gap;
    let e = this.seen.get(id);
    if (!e || now - e.at > 400) this.seen.set(id, (e = { open: NaN, openFrom: now, wasOpen: false, lastOpenAt: -Infinity, closedAt: -Infinity, at: now, soft: false, pend: -1, out: -1 }));
    e.at = now;
    if (gap >= c.openAt) {
      // How far apart this hand's fingers are when open (followed slowly; a wide-open moment doesn't count fully).
      e.open = Number.isFinite(e.open) ? e.open + (Math.min(gap, 1.6) - e.open) * 0.15 : Math.min(gap, 1.6);
      if (!e.wasOpen) e.openFrom = now;
      e.wasOpen = true;
      e.lastOpenAt = now;
      e.soft = false;
      e.pend = -1;
      return gap;
    }
    e.wasOpen = false;
    if (gap < c.closeAt) {
      e.closedAt = now;
      e.pend = -1;
      return gap;
    }
    if (e.soft) {
      e.closedAt = now;
      return Math.min(gap, c.closeAt * 0.95);
    }
    const light = gap <= c.closeAt * c.soft && Number.isFinite(e.open) && gap <= e.open * 0.6;
    if (c.soft <= 1 || !light) {
      // A pending light pinch survives one noisy reading (up to 50 ms) just outside the band.
      if (e.pend >= 0 && e.out < 0) e.out = now;
      if (e.pend >= 0 && now - e.out > 35) e.pend = -1;
      return gap;
    }
    e.out = -1;
    // It must stay light for `CONFIRM_MS` (a camera's one- or two-reading dip is not a pinch) after closing quickly
    // from a real open (two readings, 50 ms), not a flicker right after letting go of a pinch.
    if (e.pend < 0) {
      const opened = e.lastOpenAt - e.openFrom;
      if (now - e.lastOpenAt <= 300 && opened >= 50 && now - e.closedAt >= 350) e.pend = now;
      return gap;
    }
    if (now - e.pend < CONFIRM_MS) return gap;
    e.soft = true;
    e.closedAt = now;
    return c.closeAt * 0.95;
  }

  reset() {
    this.seen.clear();
  }
}

export type GuardWhy = "" | "fast" | "edge" | "back" | "fist" | "soon";

export interface GuardCfg {
  /** Hand sizes a second: faster than this never clicks. */
  maxSpeed: number;
  /** Picture share from the edge where a pinch is ignored. */
  edge: number;
  /** After the hand comes back into view, no click for this long (ms). */
  rejoinMs: number;
  /** Two clicks closer than this (ms) are one. */
  debounceMs: number;
  /** A hand unseen this long (ms) and then seen again has "come back". */
  gapMs: number;
}

export const DEFAULT_GUARD: GuardCfg = { maxSpeed: 2.4, edge: 0.012, rejoinMs: 260, debounceMs: 150, gapMs: 150 };

interface Track {
  pts: { t: number; x: number; y: number; s: number }[];
  last: number;
  back: number;
  edge: number;
  fist: boolean;
  /** When the latest pinch closed (-1: none yet), and whether the fingers are together now. */
  pinchAt: number;
  closed: boolean;
}

/** Watches each hand and says why a click must not happen now ("" = it may). */
export class ClickGuard {
  cfg: GuardCfg;
  private hands = new Map<number, Track>();
  private lastClick = -Infinity;

  constructor(cfg: GuardCfg = DEFAULT_GUARD) {
    this.cfg = cfg;
  }

  /** One camera check of a hand (`pinch`: its reading, to know when a pinch began). A guessed hand (the tracker
   *  filled it in) is not a sighting. */
  observe(id: number, h: P3[], now: number, fist = false, pinch = NaN, closeAt = 0.24, openAt = 0.4) {
    let t = this.hands.get(id);
    if (!t) this.hands.set(id, (t = { pts: [], last: -Infinity, back: now, edge: 1, fist, pinchAt: -1, closed: false }));
    else if (now - t.last > this.cfg.gapMs) {
      t.back = now;
      t.pts = [];
    }
    t.last = now;
    t.edge = edgeOf(h);
    t.fist = fist;
    if (pinch < closeAt) {
      if (!t.closed) t.pinchAt = now;
      t.closed = true;
    } else if (!(pinch <= openAt)) t.closed = false;
    const p = palmOf(h);
    t.pts.push({ t: now, x: p.x, y: p.y, s: p.s });
    while (t.pts.length > 2 && now - t.pts[0].t > 400) t.pts.shift();
  }

  /** Hand sizes a second over about the last tenth of a second (0 with too few sights). */
  speed(id: number, now: number): number {
    const t = this.hands.get(id);
    if (!t || t.pts.length < 2 || now - t.last > 300) return 0;
    const b = t.pts[t.pts.length - 1];
    // At least two sights apart (at 60 a second the last 17 ms alone is too noisy).
    const a = t.pts.find((p) => b.t - p.t <= 140) ?? t.pts[0];
    if (a === b || b.t <= a.t) return 0;
    return Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1e-6, b.s) / ((b.t - a.t) / 1000);
  }

  why(id: number, now: number): GuardWhy {
    const t = this.hands.get(id);
    if (now - this.lastClick < this.cfg.debounceMs) return "soon";
    if (!t) return "";
    if (now - t.back < this.cfg.rejoinMs || (t.pinchAt >= 0 && now - t.pinchAt < 1500 && t.pinchAt - t.back < this.cfg.rejoinMs)) return "back";
    if (t.fist) return "fist";
    if (t.edge < this.cfg.edge) return "edge";
    if (this.speed(id, now) > this.cfg.maxSpeed) return "fast";
    return "";
  }

  /** A click happened now (any hand). */
  clicked(now: number) {
    this.lastClick = now;
  }

  forget(now: number) {
    for (const [id, t] of this.hands) if (now - t.last > 2000) this.hands.delete(id);
  }

  reset() {
    this.hands.clear();
    this.lastClick = -Infinity;
  }
}
