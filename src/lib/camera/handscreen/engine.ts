// Hands on screen: what each hand does to windows, frame by frame (pure; tests/ui/handScreen.test.mjs).
// - Tap: a quick pinch (let go within `tapMs`, barely moved) clicks where the pinch was.
// - Pinch + drag: a pinch held or moved grabs the window under it and moves it anywhere across the monitors. A pinch
//   on a browser's tab strip drags with the real mouse instead, so a tab tears off (or the window moves) as usual.
// - Two-hand resize: both hands pinching the same window resize it as they pull apart or push together, its edges
//   following the hands (kept on the desk, never smaller than `minW` x `minH`).
// - Throw: let go while still sweeping sideways and the window lands on the next monitor (jump.ts).
// - Flick: a grabbed window flicked down is minimized (it comes back where it was), up is maximized (flick.ts).
// - Edge drops: let go on a monitor's top edge, side or corner: full screen, half or quarter (snapzone.ts). A
//   maximized window let go where it was grabbed goes back to full screen; a quick double pinch on a title bar toggles.
// - Fist-crush: a clear closed fist held `fistMs` over a window, the hand still, asks to close it (the runner checks
//   unsaved work first).
// Pinch hysteresis: closes under `closeAt`, opens over `openAt` hand sizes, and must stay open `releaseMs` before a
// grab drops. A fist always wins over a pinch that just started.
// A hand that vanishes while holding keeps holding for `holdMs` (then lets go: a held real-mouse button gets its
// up). It usually comes back under a new id: once it pinches again (its first pictures may be half open or a fist),
// a hand of the same side within `rejoinPx` takes the hold over and the window glides to it over `rejoinMs` instead
// of jumping. Until then such a new hand neither clicks, grabs nor crushes. A resize with one hand gone pauses.
// Other hands are forgotten after `lostMs`.
// The camera may check 30 times a second or 5: a hand is lost when checks happen without it, and every time limit
// that needs two sights stretches with the measured time between checks.
import type { HandPose } from "../gestures.ts";
import type { Pt } from "../mouse/pointer.ts";
import { FOUR_MONITORS, screenOf, type Rect } from "./geo.ts";
import { nextMonitor, throwOf } from "./jump.ts";
import { settle } from "./sticky.ts";
import { flickOf, type FSight } from "./flick.ts";
import { EdgeWatch, onTitle, workOf, type SnapKind, type Zone } from "./snapzone.ts";

/** A window under a hand (from Rust: never Omnex's own, the desktop or the taskbar). */
export interface Win extends Rect {
  id: number;
  title: string;
  unsaved: boolean;
  browser: boolean;
  max: boolean;
}

export interface HandIn {
  id: number;
  /** Smoothed place on the desk (pixels). */
  at: Pt;
  /** Unsmoothed place (pixels): the flick's speed. */
  raw: Pt;
  /** Thumb tip to index tip, in hand sizes. */
  pinch: number;
  /** Where a click or grab goes when the pointer has stuck to something (sticky.ts); else `at`. */
  aim?: Pt;
  pose: HandPose;
  /** Palm middle on the picture (0..1): the fist must hold still. */
  palm: Pt;
  /** The window under the hand now (null: none, or one it may not touch). */
  hover: Win | null;
  /** Filled in by the tracker from the hand's speed (the camera didn't see it this check). */
  predicted?: boolean;
  /** Left or right, as the model says. */
  side?: string;
}

export type Op =
  | { op: "place"; id: number; rect: Rect; size: boolean; jump?: boolean }
  | { op: "grab"; id: number; at: Pt; win: Win }
  | { op: "minimize"; id: number; back: Rect; from?: Rect; max?: Rect }
  | { op: "snap"; id: number; kind: SnapKind | "restore"; area: Rect; why: "flick" | "edge" | "place" | "title"; from?: Rect }
  | { op: "crush"; win: Win }
  | { op: "click"; at: Pt; hand?: number }
  | { op: "down" | "drag" | "up"; at: Pt };

export type HState = "idle" | "pinch" | "grab" | "tab" | "resize" | "fist" | "none";

export interface HandView {
  id: number;
  state: HState;
  /** The fist's progress (0..1). */
  prog: number;
  /** The window outlined: hovered, or grabbed (its rect now). */
  win: Rect | null;
  /** Just grabbed: the brief glow. */
  flash: boolean;
  /** Out of view but still holding. */
  lost?: boolean;
  /** Where the held window goes if let go now (an edge drop). */
  snap?: Zone | null;
}

export interface EngineCfg {
  closeAt: number;
  openAt: number;
  releaseMs: number;
  tapMs: number;
  tapMovePx: number;
  lostMs: number;
  holdMs: number;
  rejoinMs: number;
  /** 0: a hand back under a new id never takes a hold over. */
  rejoinPx: number;
  flickSpeed: number;
  flickDist: number;
  flickMs: number;
  fistMs: number;
  fistStill: number;
  cooldownMs: number;
  minW: number;
  minH: number;
  /** A browser's tab strip: this many pixels from the window's top. */
  stripPx: number;
  flashMs: number;
  tap: boolean;
  flick: boolean;
  crush: boolean;
  resize: boolean;
  /** A sideways throw moves the window to the next monitor. */
  jump: boolean;
  /** A held window settles against monitor edges when slow. */
  sticky: boolean;
  flickUp: boolean;
  edges: boolean;
  inPlace: boolean;
  dblTitle: boolean;
}

export const DEFAULT_ENGINE: EngineCfg = {
  closeAt: 0.24,
  openAt: 0.4,
  releaseMs: 90,
  tapMs: 280,
  tapMovePx: 28,
  lostMs: 400,
  holdMs: 900,
  rejoinMs: 150,
  rejoinPx: 1600,
  flickSpeed: 1.2,
  flickDist: 0.12,
  flickMs: 200,
  fistMs: 400,
  fistStill: 0.06,
  cooldownMs: 1500,
  minW: 320,
  minH: 200,
  stripPx: 44,
  flashMs: 300,
  tap: true,
  flick: true,
  crush: true,
  resize: true,
  jump: true,
  sticky: true,
  flickUp: true,
  edges: true,
  inPlace: true,
  dblTitle: true,
};

interface Rec {
  state: HState;
  at: Pt;
  seen: number;
  t0: number;
  p0: Pt;
  /** Where the pinch aims (`p0` stuck to a target). */
  aim: Pt;
  openSince: number;
  win: Win | null;
  /** The grabbed window's rect when the grab (or its last rebase) began, and the hand's place then. */
  rect0: Rect | null;
  grabAt: Pt;
  /** The rect before the grab (where a flicked window comes back). */
  first: Rect | null;
  cur: Rect | null;
  grabbedAt: number;
  hist: FSight[];
  edge: EdgeWatch | null;
  zone: Zone | null;
  fistSince: number;
  fistPalm: Pt;
  fistWin: Win | null;
  fired: boolean;
  cool: number;
  lastDrag: Pt;
  /** The side most of the recent pictures said (one wrong label doesn't count). */
  side?: string;
  sides: string[];
  /** When this hand was first seen, and how many checks have happened since its last sight. */
  born: number;
  missed: number;
  /** Rejoining: how far the hand is from where it vanished, and since when it's being taken up. */
  ease: { x: number; y: number; t0: number } | null;
}

interface Resize {
  a: number;
  b: number;
  win: Win;
  rect0: Rect;
  a0: Pt;
  b0: Pt;
  /** A hand is out of view: nothing is resized until both are back. */
  paused?: boolean;
}

const dist = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y);
const inside = (p: Pt, r: Rect) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h;
const rectOf = (r: Rect): Rect => ({ x: r.x, y: r.y, w: r.w, h: r.h });
const holds = (s: HState) => s === "grab" || s === "tab" || s === "resize";
/** A holding hand missed by a check and unseen this long (ms) counts as lost: it is taken up again smoothly. */
const GAP_MS = 100;

/** A pinch on a browser's tab strip (the real mouse drags it: a tab tears off, the window moves). */
export const onTabStrip = (w: Win, p: Pt, stripPx: number) => w.browser && !w.max && inside(p, w) && p.y - w.y <= stripPx;

/** Moving: the grab's rect shifted by how far the hand went. */
export const moved = (r: Rect, from: Pt, to: Pt): Rect => ({ x: Math.round(r.x + to.x - from.x), y: Math.round(r.y + to.y - from.y), w: r.w, h: r.h });

/** Two-hand resize: the edges follow the hands (the window grows by as much as the hands moved apart along each
 *  side, and shrinks as they come together), the middle follows the hands' middle, the size stays between the minimum
 *  and the desk, and the window stays on the desk. */
export function resized(r: Rect, a0: Pt, b0: Pt, a: Pt, b: Pt, desk: Rect, minW: number, minH: number): Rect {
  const w = Math.round(Math.min(desk.w, Math.max(minW, r.w + Math.abs(b.x - a.x) - Math.abs(b0.x - a0.x))));
  const h = Math.round(Math.min(desk.h, Math.max(minH, r.h + Math.abs(b.y - a.y) - Math.abs(b0.y - a0.y))));
  const cx = r.x + r.w / 2 + (a.x + b.x) / 2 - (a0.x + b0.x) / 2;
  const cy = r.y + r.h / 2 + (a.y + b.y) / 2 - (a0.y + b0.y) / 2;
  return onDesk({ x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w, h }, desk);
}

/** Shifted (never shrunk further) so the whole rect is on the desk. */
export function onDesk(r: Rect, desk: Rect): Rect {
  const x = Math.min(Math.max(r.x, desk.x), desk.x + desk.w - r.w);
  const y = Math.min(Math.max(r.y, desk.y), desk.y + desk.h - r.h);
  return { x: Math.round(Math.max(desk.x, x)), y: Math.round(Math.max(desk.y, y)), w: r.w, h: r.h };
}

/** A real downward throw on a monitor `monH` tall (flick.ts). */
export const isFlick = (hist: { t: number; y: number }[], now: number, c: Pick<EngineCfg, "flickSpeed" | "flickDist" | "flickMs">, monH = 1080) => flickOf(hist.map((s) => ({ x: 0, ...s })), now, monH, c) === 1;
/** Mid-hold a flick must be this much faster than one that ends with letting go (a brisk drag is not a flick). */
const LIVE = 1.4;
/** A flick may end this long (ms) before the fingers are seen opening. */
const LOOKBACK = 150;

export class HandScreenEngine {
  cfg: EngineCfg;
  desk: Rect;
  private recs = new Map<number, Rec>();
  private rs: Resize | null = null;
  /** The monitors, for the throw to the next one. */
  screens: Rect[] = FOUR_MONITORS;
  /** Their work areas (the taskbar left out), for edge drops. */
  work: Rect[] = [];
  /** The last tap on a title bar (a second one soon after toggles full screen). */
  private tap1: { t: number; id: number; at: Pt } | null = null;
  /** The time between checks as measured (ms). */
  private every = 33;
  private lastStep = -1;
  /** The hands really seen by this check. */
  private present = new Set<number>();

  constructor(desk: Rect, cfg: EngineCfg = DEFAULT_ENGINE) {
    this.desk = desk;
    this.cfg = cfg;
  }

  private rec(id: number, at: Pt, now: number): Rec {
    let r = this.recs.get(id);
    if (!r) {
      r = { state: "idle", at, seen: now, t0: 0, p0: at, aim: at, openSince: -1, win: null, rect0: null, grabAt: at, first: null, cur: null, grabbedAt: -Infinity, sides: [], born: now, missed: 0, hist: [], edge: null, zone: null, fistSince: -1, fistPalm: { x: 0, y: 0 }, fistWin: null, fired: false, cool: -Infinity, lastDrag: at, ease: null };
      this.recs.set(id, r);
    }
    return r;
  }

  /** Something is grabbed or being dragged (the runner keeps hover lookups off meanwhile). */
  holding(id: number): boolean {
    const s = this.recs.get(id)?.state;
    return !!s && holds(s);
  }

  /** Lets go of everything held, now (a guest, the camera stalled, a question on screen): a real-mouse drag gets its
   *  button up. Other states stay (a fist's cooldown still counts). */
  release(): Op[] {
    const ops: Op[] = [];
    for (const [id, r] of this.recs) {
      if (!holds(r.state)) continue;
      if (r.state === "tab") ops.push({ op: "up", at: r.at });
      this.recs.delete(id);
    }
    this.rs = null;
    return ops;
  }

  /** Rust answered a grab (a maximized window was restored first): carry on from its real rect. */
  rebase(winId: number, rect: Rect) {
    for (const r of this.recs.values())
      if ((r.state === "grab" || r.state === "resize") && r.win?.id === winId) {
        r.rect0 = rectOf(rect);
        r.cur = rectOf(rect);
        r.grabAt = r.at;
        if (r.win.max) r.first = rectOf(rect);
      }
    const rs = this.rs;
    if (rs?.win.id === winId) {
      rs.rect0 = rectOf(rect);
      rs.a0 = this.recs.get(rs.a)?.at ?? rs.a0;
      rs.b0 = this.recs.get(rs.b)?.at ?? rs.b0;
    }
  }

  /** A held window was snapped another way (by voice): the hand lets go of it and must open before it grabs again. */
  drop(winId: number) {
    for (const r of this.recs.values()) if ((r.state === "grab" || r.state === "resize") && r.win?.id === winId) r.state = "none";
    if (this.rs?.win.id === winId) this.rs = null;
  }

  /** A hand the hands on layer took over (a two-hand zoom, Alt-Tab, a right-click): what it was doing is forgotten,
   *  so it can't click or grab when it comes back (the layer hands it back only once it has opened). */
  forget(id: number) {
    if (!holds(this.recs.get(id)?.state ?? "idle")) this.recs.delete(id);
  }

  /** Everything let go (hands off): a real-mouse drag gets its button up. */
  end(): Op[] {
    const ops: Op[] = [];
    for (const r of this.recs.values()) if (r.state === "tab") ops.push({ op: "up", at: r.at });
    this.recs.clear();
    this.rs = null;
    return ops;
  }

  /** One camera frame. */
  step(hands: HandIn[], now: number): { ops: Op[]; views: HandView[] } {
    const c = this.cfg;
    const ops: Op[] = [];
    const gap = now - this.lastStep;
    if (this.lastStep >= 0 && gap > 0 && gap < 600) this.every += (gap - this.every) * 0.3;
    this.lastStep = now;
    // Out of view too long: let go (a real-mouse drag gets its button up). A filled-in hand is not a sighting.
    const present = (this.present = new Set(hands.filter((h) => !h.predicted).map((h) => h.id)));
    for (const [id, r] of this.recs) if (!present.has(id)) r.missed++;
    for (const [id, r] of this.recs) {
      if (present.has(id) || now - r.seen < (holds(r.state) ? c.holdMs : c.lostMs)) continue;
      if (r.state === "tab") ops.push({ op: "up", at: r.at });
      this.recs.delete(id);
    }
    this.rejoin(hands, now);
    const seenIds = new Set<number>();
    for (const real of hands) {
      seenIds.add(real.id);
      let r = this.recs.get(real.id);
      // A filled-in hand starts nothing; it only carries on a hold.
      if (real.predicted && (!r || !holds(r.state))) continue;
      r ??= this.rec(real.id, real.at, now);
      // Back after checks without it, or after the checks themselves stalled.
      const gone = (r.missed > 0 && now - r.seen > GAP_MS) || now - r.seen > Math.max(GAP_MS, this.every * 2.5);
      if (!real.predicted && holds(r.state) && gone && !r.ease) this.takeUp(r, real.at, now);
      let h = real;
      if (r.ease) {
        const k = Math.min(1, (now - r.ease.t0) / Math.max(1, c.rejoinMs));
        const left = 1 - k * k * (3 - 2 * k);
        h = { ...real, at: { x: real.at.x - r.ease.x * left, y: real.at.y - r.ease.y * left } };
        if (k >= 1) r.ease = null;
      }
      r.at = h.at;
      if (!h.predicted) {
        r.seen = now;
        r.missed = 0;
        this.label(r, h.side);
      }
      this.hand(r, h, now, ops, hands);
    }
    this.pairs(now, ops);
    const views: HandView[] = hands.flatMap((h) => {
      const r = this.recs.get(h.id);
      if (!r) return [];
      const holding = r.state === "grab" || r.state === "resize";
      const prog = r.state === "fist" && r.fistSince >= 0 && !r.fired ? Math.min(1, (now - r.fistSince) / c.fistMs) : 0;
      const win = holding ? r.cur : r.state === "fist" ? r.fistWin : r.state === "tab" ? null : h.hover;
      return [{ id: h.id, state: r.state, prog, win: win ? rectOf(win) : null, flash: holding && now - r.grabbedAt < c.flashMs, snap: r.state === "grab" ? r.zone : null }];
    });
    // Held windows of hands out of view stay outlined.
    for (const [id, r] of this.recs)
      if (!seenIds.has(id) && (r.state === "grab" || r.state === "resize") && r.cur) views.push({ id, state: r.state, prog: 0, win: rectOf(r.cur), flash: false, lost: true });
    return { ops, views };
  }

  /** A holding hand is back after a gap: what it did meanwhile is not a throw or a release, and the window glides. */
  private takeUp(r: Rec, at: Pt, now: number) {
    r.ease = { x: at.x - r.at.x, y: at.y - r.at.y, t0: now };
    r.hist = [];
    r.openSince = -1;
  }

  /** A holding hand that checks have been passing by. */
  private away(id: number, r: Rec, now: number): boolean {
    return !this.present.has(id) && r.missed > 0 && now - r.seen > GAP_MS;
  }

  private label(r: Rec, side?: string) {
    if (!side) return;
    r.sides.push(side);
    if (r.sides.length > 9) r.sides.shift();
    const n = (s: string) => r.sides.filter((x) => x === s).length;
    if (!r.side || n(side) > n(r.side)) r.side = side;
  }

  /** A new hand that may be a vanished holding hand coming back: it starts nothing of its own meanwhile. */
  private returning(r: Rec): boolean {
    if (!(this.cfg.rejoinPx > 0)) return false;
    for (const [id, o] of this.recs)
      if (o !== r && holds(o.state) && !this.present.has(id) && r.born > o.seen && !(o.side && r.side && o.side !== r.side)) return true;
    return false;
  }

  /** A new pinching hand near where a holding hand vanished takes its hold over. */
  private rejoin(hands: HandIn[], now: number) {
    const c = this.cfg;
    if (!(c.rejoinPx > 0)) return;
    const here = this.present;
    for (const h of hands) {
      const own = this.recs.get(h.id);
      if (h.predicted || (own && holds(own.state)) || h.pose === "fist" || !(h.pinch < c.openAt)) continue;
      const side = own?.side ?? h.side;
      let best: [number, Rec] | null = null;
      for (const [id, r] of this.recs) {
        // A hand that was already there when the holder vanished is a second hand, not the holder coming back.
        if (here.has(id) || !holds(r.state) || (r.side && side && r.side !== side) || (own && own.born <= r.seen)) continue;
        const d = dist(h.at, r.at);
        if (d <= c.rejoinPx && (!best || d < dist(h.at, best[1].at))) best = [id, r];
      }
      if (!best) continue;
      const [old, r] = best;
      this.recs.delete(old);
      this.recs.set(h.id, r);
      if (this.rs?.a === old) this.rs.a = h.id;
      if (this.rs?.b === old) this.rs.b = h.id;
      this.takeUp(r, h.at, now);
      r.missed = 0;
      r.seen = now;
    }
  }

  /** Pinch open for long enough to count (the hysteresis and the grace). */
  private released(r: Rec, h: HandIn, now: number): boolean {
    // A filled-in hand's shape is a guess: it never lets go.
    if (h.predicted || h.pinch < this.cfg.openAt) {
      r.openSince = -1;
      return false;
    }
    if (r.openSince < 0) r.openSince = now;
    return now - r.openSince >= this.cfg.releaseMs;
  }

  private other(id: number, hands: HandIn[]): Rec | null {
    for (const h of hands) if (h.id !== id) return this.recs.get(h.id) ?? null;
    return null;
  }

  private beginGrab(r: Rec, win: Win, now: number, ops: Op[]) {
    r.state = "grab";
    r.win = win;
    r.rect0 = rectOf(win);
    r.first = rectOf(win);
    r.cur = rectOf(win);
    r.grabAt = r.p0;
    r.grabbedAt = now;
    r.hist = [];
    r.edge = new EdgeWatch(r.p0, this.screens, this.work);
    r.zone = null;
    // Another hand grabbing what a vanished hand held takes it: no resizing with a hand that isn't there.
    for (const [id, o] of this.recs) if (o !== r && o.state === "grab" && o.win?.id === win.id && this.away(id, o, now)) this.recs.delete(id);
    // The second hand on a window already held (a resize starting) doesn't grab it again.
    const held = [...this.recs.values()].some((o) => o !== r && (o.state === "grab" || o.state === "resize") && o.win?.id === win.id);
    if (!held) ops.push({ op: "grab", id: win.id, at: r.aim, win });
  }

  private hand(r: Rec, h: HandIn, now: number, ops: Op[], hands: HandIn[]): void {
    const c = this.cfg;
    const fist = h.pose === "fist";
    switch (r.state) {
      case "idle": {
        r.openSince = -1;
        if (this.returning(r)) return;
        if (fist && c.crush && h.hover && now >= r.cool) {
          r.state = "fist";
          r.fistSince = now;
          r.fistPalm = h.palm;
          r.fistWin = h.hover;
          r.fired = false;
        } else if (!fist && h.pinch < c.closeAt) {
          r.state = "pinch";
          r.t0 = now;
          r.p0 = h.at;
          r.aim = h.aim ?? h.at;
          r.win = h.hover;
        }
        return;
      }
      case "fist": {
        if (!fist) {
          r.state = "idle";
          r.fistSince = -1;
          return;
        }
        if (r.fired) return;
        if (Math.hypot(h.palm.x - r.fistPalm.x, h.palm.y - r.fistPalm.y) > c.fistStill) {
          // Moved: the hold starts again where the hand is now (over whatever window is there).
          r.fistSince = now;
          r.fistPalm = h.palm;
          r.fistWin = h.hover ?? r.fistWin;
          return;
        }
        if (now - r.fistSince >= c.fistMs && r.fistWin) {
          r.fired = true;
          r.cool = now + c.cooldownMs;
          ops.push({ op: "crush", win: r.fistWin });
        }
        return;
      }
      case "pinch": {
        if (fist && now - r.t0 < 250) {
          // A fist closing passes through a pinch: no click, the fist takes over.
          r.state = "idle";
          return this.hand(r, h, now, ops, hands);
        }
        if (this.released(r, h, now)) {
          const o = this.other(h.id, hands);
          const busy = !!o && (o.state === "grab" || o.state === "resize");
          // An unreadable pinch lets go, but never clicks.
          if (c.tap && !busy && r.win && Number.isFinite(h.pinch) && now - r.t0 <= c.tapMs + Math.max(c.releaseMs, this.every) && dist(h.at, r.p0) <= c.tapMovePx) ops.push(this.tapOp(r.win, r.aim, now, h.id));
          r.state = "idle";
          return;
        }
        // Opening (inside the grace) or still short and still: not a grab yet.
        if (r.openSince >= 0 || (now - r.t0 < c.tapMs && dist(h.at, r.p0) <= c.tapMovePx)) return;
        const w = r.win;
        if (!w) {
          r.state = "none";
          return;
        }
        if (onTabStrip(w, r.aim, c.stripPx)) {
          r.state = "tab";
          r.lastDrag = h.at;
          ops.push({ op: "down", at: r.aim }, { op: "drag", at: this.stuck(r, h.at) });
          return;
        }
        this.beginGrab(r, w, now, ops);
        return this.moveGrab(r, h, now, ops);
      }
      case "grab":
        if (this.released(r, h, now)) {
          this.letGoOf(r, h, now, ops);
          r.state = "idle";
          return;
        }
        return this.moveGrab(r, h, now, ops);
      case "tab":
        if (this.released(r, h, now)) {
          ops.push({ op: "up", at: this.stuck(r, h.at) });
          r.state = "idle";
          return;
        }
        if (dist(h.at, r.lastDrag) >= 2) {
          r.lastDrag = h.at;
          ops.push({ op: "drag", at: this.stuck(r, h.at) });
        }
        return;
      case "resize":
        // Both hands are handled together (pairs); one letting go goes back to moving with the other.
        if (this.released(r, h, now)) {
          r.state = "idle";
          this.endResize(h.id);
        }
        return;
      case "none":
        if (this.released(r, h, now)) r.state = "idle";
        return;
    }
  }

  private moveGrab(r: Rec, h: HandIn, now: number, ops: Op[]): void {
    if (!r.win || !r.rect0) return;
    // The tracker's guesses count for a flick's distance (a fast hand blurs), never alone.
    r.hist.push({ t: now, x: h.raw.x, y: h.raw.y, p: !!h.predicted });
    r.hist = r.hist.filter((s) => now - s.t <= Math.max(600, this.every * 5));
    const c = this.cfg;
    const live = { ...c, flickSpeed: c.flickSpeed * LIVE };
    if (c.flick && this.flickOp(r, flickOf(r.hist, now, this.screens[screenOf(h.at, this.screens)]?.h ?? 1080, live, this.every), ops)) {
      r.state = "none";
      return;
    }
    const speed = this.speedOf(this.real(r));
    let next = moved(r.rect0, r.grabAt, h.at);
    if (c.sticky) next = settle(next, speed, this.screens);
    r.zone = c.edges && r.edge ? r.edge.update(h.at, speed, now, this.screens, this.work) : null;
    if (!r.cur || next.x !== r.cur.x || next.y !== r.cur.y) ops.push({ op: "place", id: r.win.id, rect: next, size: false });
    r.cur = next;
  }

  private real = (r: Rec) => r.hist.filter((s) => !s.p);
  /** The work area of the monitor a rect's middle is on. */
  private areaOf = (q: Rect) => workOf(screenOf({ x: q.x + q.w / 2, y: q.y + q.h / 2 }, this.screens), this.screens, this.work) ?? this.desk;

  /** A flick: down minimizes (back where it was before the grab), up maximizes on the window's monitor. */
  private flickOp(r: Rec, dir: number, ops: Op[]): boolean {
    const w = r.win;
    if (!w || !dir || (dir < 0 && !this.cfg.flickUp)) return false;
    const from = rectOf(r.cur ?? w);
    if (dir > 0) ops.push({ op: "minimize", id: w.id, back: rectOf(r.first ?? r.rect0 ?? w), from, max: w.max ? this.areaOf(w) : undefined });
    else ops.push({ op: "snap", id: w.id, kind: "max", area: this.areaOf(from), why: "flick", from });
    return true;
  }

  /** Let go: a flick that ended as the fingers opened, an edge drop, a throw, or a maximized window let go where it
   *  was grabbed (full screen again). */
  private letGoOf(r: Rec, h: HandIn, now: number, ops: Op[]) {
    const w = r.win;
    const c = this.cfg;
    if (!w) return;
    if (c.flick && this.flickOp(r, flickOf(r.hist, r.openSince - 1, this.screens[screenOf(r.at, this.screens)]?.h ?? 1080, c, this.every, LOOKBACK), ops)) return;
    if (r.zone) return void ops.push({ op: "snap", id: w.id, kind: r.zone.kind, area: r.zone.area, why: "edge" });
    if (this.thrown(r, ops)) return;
    if (c.inPlace && w.max && (dist(h.at, r.p0) <= 40 || now - r.grabbedAt <= 250)) ops.push({ op: "snap", id: w.id, kind: "max", area: this.areaOf(w), why: "place" });
  }

  /** A tap clicks; a second quick one on the same title bar toggles full screen instead. */
  private tapOp(w: Win, at: Pt, now: number, hand: number): Op {
    const t = this.tap1;
    const title = this.cfg.dblTitle && onTitle(w, at);
    this.tap1 = title ? { t: now, id: w.id, at } : null;
    if (!title || !t || t.id !== w.id || now - t.t > 450 || dist(t.at, at) > 80) return { op: "click", at, hand };
    this.tap1 = null;
    return { op: "snap", id: w.id, kind: w.max ? "restore" : "max", area: this.areaOf(w), why: "title" };
  }

  /** Let go mid-sweep: one monitor over from where the window was grabbed. */
  private thrown(r: Rec, ops: Op[]): boolean {
    if (!this.cfg.jump || !r.win || !r.first) return false;
    const t = throwOf(this.real(r), r.openSince, this.every, this.desk.w);
    if (!t) return false;
    // Only from the monitor it was grabbed on (a long drag has already got where it's going), and never backwards.
    const home = screenOf({ x: r.first.x + r.first.w / 2, y: r.first.y + r.first.h / 2 }, this.screens);
    if (screenOf(r.grabAt, this.screens) !== screenOf(t.at, this.screens) || screenOf(t.at, this.screens) !== home) return false;
    if ((t.at.x - r.grabAt.x) * t.dir < 0) return false;
    const to = nextMonitor(r.first, t.dir, this.screens);
    if (to) ops.push({ op: "place", id: r.win.id, rect: to, size: false, jump: true });
    return !!to;
  }

  /** A dragged tab moves with the hand from where it was aimed. */
  private stuck(r: Rec, at: Pt): Pt {
    const dx = r.aim.x - r.p0.x;
    const dy = r.aim.y - r.p0.y;
    return dx || dy ? { x: at.x + dx, y: at.y + dy } : at;
  }

  /** The hand's speed over the last tenth of a second or so (pixels a second). */
  private speedOf(hist: FSight[]): number {
    const b = hist[hist.length - 1];
    if (!b) return Infinity;
    const a = hist.find((s) => b.t - s.t <= Math.max(120, this.every * 1.5));
    return !a || a === b ? Infinity : (Math.hypot(b.x - a.x, b.y - a.y) * 1000) / (b.t - a.t);
  }

  private endResize(gone: number) {
    const rs = this.rs;
    if (!rs) return;
    this.rs = null;
    const keep = this.recs.get(rs.a === gone ? rs.b : rs.a);
    if (keep && keep.state === "resize" && keep.cur) {
      keep.state = "grab";
      keep.rect0 = rectOf(keep.cur);
      keep.grabAt = keep.at;
      keep.hist = [];
    }
  }

  /** Two hands on the same window: start or continue the resize. */
  private pairs(now: number, ops: Op[]) {
    if (!this.cfg.resize) return;
    const rs = this.rs;
    if (rs) {
      const a = this.recs.get(rs.a);
      const b = this.recs.get(rs.b);
      if (!a || !b || a.state !== "resize" || b.state !== "resize") {
        if (a?.state === "resize") this.endResize(rs.b);
        else if (b?.state === "resize") this.endResize(rs.a);
        else this.rs = null;
        return;
      }
      if (this.away(rs.a, a, now) || this.away(rs.b, b, now)) {
        rs.paused = true;
        return;
      }
      if (rs.paused) {
        // Both are back: carry on from the window as it is now.
        rs.paused = false;
        rs.rect0 = rectOf(a.cur ?? rs.rect0);
        rs.a0 = a.at;
        rs.b0 = b.at;
      }
      const next = resized(rs.rect0, rs.a0, rs.b0, a.at, b.at, this.desk, this.cfg.minW, this.cfg.minH);
      const cur = a.cur;
      if (!cur || next.x !== cur.x || next.y !== cur.y || next.w !== cur.w || next.h !== cur.h) ops.push({ op: "place", id: rs.win.id, rect: next, size: true });
      a.cur = next;
      b.cur = next;
      return;
    }
    const grabs = [...this.recs.entries()].filter(([id, r]) => r.state === "grab" && r.win && !this.away(id, r, now));
    for (let i = 0; i < grabs.length; i++)
      for (let j = i + 1; j < grabs.length; j++) {
        const [ia, a] = grabs[i];
        const [ib, b] = grabs[j];
        if (a.win!.id !== b.win!.id) continue;
        // The first hand's rect now is where the resize starts.
        const start = rectOf(a.cur ?? a.rect0 ?? a.win!);
        a.state = "resize";
        b.state = "resize";
        a.cur = start;
        b.cur = start;
        b.grabbedAt = now;
        this.rs = { a: ia, b: ib, win: a.win!, rect0: start, a0: a.at, b0: b.at };
        return;
      }
  }
}
