// Hands on screen: dropping a held window on a monitor's edge (pure; tests/ui/handsSnap.test.mjs). Drag it to the top
// of any monitor and it fills that monitor, to a side for half of it, to a corner for a quarter. The edges are
// generous bands (the hand's point is never as exact as a mouse), sizes come from the monitor's work area (the
// taskbar left out), and an outline with a label shows where it will go before you let go. On an edge between two
// monitors the half only counts once the hand slows there, so moving a window across monitors still works.
import type { Pt } from "../mouse/pointer.ts";
import { screenOf, type Rect } from "./geo.ts";

export type SnapKind = "max" | "left" | "right" | "tl" | "tr" | "bl" | "br";

export const SNAP_LABEL: Record<SnapKind | "restore", string> = {
  max: "Full screen",
  left: "Left half",
  right: "Right half",
  tl: "Top-left quarter",
  tr: "Top-right quarter",
  bl: "Bottom-left quarter",
  br: "Bottom-right quarter",
  restore: "Normal size",
};

export const EDGE = {
  /** The top band: this many pixels, or this share of the monitor's height, whichever is more. */
  topPx: 60,
  topShare: 0.06,
  /** The side bands (also the corners' bottom band height uses the top band's). */
  sidePx: 40,
  sideShare: 0.025,
  /** An edge between two monitors: slower than this (px/s) for `dwellMs` first. */
  slow: 300,
  dwellMs: 220,
  /** Zones count once the hand has left the zone it grabbed in, or moved this far. */
  freePx: 200,
};

export interface Zone {
  kind: SnapKind;
  /** The monitor (index into the screens). */
  mon: number;
  /** Its work area. */
  area: Rect;
  /** Where the window goes. */
  rect: Rect;
}

/** The window's place for a snap inside a work area. */
export function snapRect(a: Rect, kind: SnapKind): Rect {
  const hw = Math.floor(a.w / 2);
  const hh = Math.floor(a.h / 2);
  const L = { x: a.x, w: hw };
  const R = { x: a.x + hw, w: a.w - hw };
  const T = { y: a.y, h: hh };
  const B = { y: a.y + hh, h: a.h - hh };
  const full = { y: a.y, h: a.h };
  switch (kind) {
    case "max":
      return { ...a };
    case "left":
      return { ...L, ...full };
    case "right":
      return { ...R, ...full };
    case "tl":
      return { ...L, ...T };
    case "tr":
      return { ...R, ...T };
    case "bl":
      return { ...L, ...B };
    case "br":
      return { ...R, ...B };
  }
}

/** The work area of monitor `i` (the monitor itself when none is known). */
export const workOf = (i: number, screens: Rect[], work: Rect[]): Rect => {
  const s = screens[i];
  const w = work.find((r) => s && r.x >= s.x && r.y >= s.y && r.x + r.w <= s.x + s.w && r.y + r.h <= s.y + s.h);
  return w ?? s;
};

/** Another monitor touches this side (-1 left, 1 right) of `m`. */
export function inner(m: Rect, side: -1 | 1, screens: Rect[]): boolean {
  const edge = side < 0 ? m.x : m.x + m.w;
  return screens.some((s) => s !== m && Math.abs((side < 0 ? s.x + s.w : s.x) - edge) <= 2 && s.y < m.y + m.h && s.y + s.h > m.y);
}

/** The zone under the hand, and whether it sits on an edge between two monitors. */
export function zoneAt(p: Pt, screens: Rect[], work: Rect[]): { zone: Zone; inner: boolean } | null {
  const i = screenOf(p, screens);
  const m = screens[i];
  if (!m) return null;
  const top = Math.max(EDGE.topPx, EDGE.topShare * m.h);
  const side = Math.max(EDGE.sidePx, EDGE.sideShare * m.w);
  const atTop = p.y < m.y + top;
  const atBottom = p.y >= m.y + m.h - top;
  const atLeft = p.x < m.x + side;
  const atRight = p.x >= m.x + m.w - side;
  let kind: SnapKind | null = null;
  let onInner = false;
  if (atLeft || atRight) {
    const s = atLeft ? -1 : 1;
    onInner = inner(m, s, screens);
    kind = atTop ? (s < 0 ? "tl" : "tr") : atBottom ? (s < 0 ? "bl" : "br") : s < 0 ? "left" : "right";
  } else if (atTop) kind = "max";
  if (!kind) return null;
  const area = workOf(i, screens, work);
  return { zone: { kind, mon: i, area, rect: snapRect(area, kind) }, inner: onInner };
}

const same = (a: Zone | null, b: Zone | null) => !!a && !!b && a.kind === b.kind && a.mon === b.mon;

/** One held window's edge watch: the zone shown now (null: none). */
export class EdgeWatch {
  private start: Pt;
  private free = false;
  private first: Zone | null = null;
  private cand: Zone | null = null;
  private since = 0;

  constructor(at: Pt, screens: Rect[], work: Rect[]) {
    this.start = at;
    this.first = zoneAt(at, screens, work)?.zone ?? null;
    this.free = !this.first;
  }

  update(p: Pt, speed: number, now: number, screens: Rect[], work: Rect[]): Zone | null {
    const z = zoneAt(p, screens, work);
    if (!this.free && (!z || !same(z.zone, this.first) || Math.hypot(p.x - this.start.x, p.y - this.start.y) >= EDGE.freePx)) this.free = true;
    if (!z || !this.free) {
      this.cand = null;
      return null;
    }
    if (!z.inner) return (this.cand = z.zone);
    // Between two monitors: only once the hand has slowed there for a moment.
    if (!same(z.zone, this.cand) || speed > EDGE.slow) {
      this.cand = speed > EDGE.slow ? null : z.zone;
      this.since = now;
      return null;
    }
    return now - this.since >= EDGE.dwellMs ? z.zone : null;
  }
}

/** A window's title bar band (its caption buttons left out): where a quick double pinch toggles full screen. */
export const TITLE_PX = 40;
export function onTitle(w: Rect & { max?: boolean }, p: Pt): boolean {
  // A maximized window's frame hangs a few pixels past its monitor.
  const off = w.max ? 8 : 0;
  return p.x >= w.x && p.x < w.x + w.w - 3 * 46 - off && p.y >= w.y && p.y - w.y <= TITLE_PX + off;
}
