// Hands on, the big update: everything new, frame by frame, for both modes (pure; tests/ui/handsPlusLayer.test.mjs).
// The window engine (hands on screen) and the finger mouse keep the pinch; this layer adds, per hand: thumb + middle =
// right-click, two fingers up / down = scroll, the air tap, palm swipes (desktops), two-finger swipes (skip), thumbs up
// held (play / pause), an open palm turned in place (volume), the four-finger Alt-Tab, the "L" held (dictation) and
// your own moves; across hands: the second hand's shortcuts and the two-hand zoom. Who wins:
// - Two hands pinching together (not one window) zoom: both are left out of everything else meanwhile.
// - With two hands, a hand in a shortcut shape (the other one not) is the shortcut hand: only its shortcuts count.
// - Alt-Tab open or dictation listening: that hand does nothing else.
// - The thumb nearer the middle finger than the index is a right-click, never an index pinch (`busy`).
// - Scrolling hands, fists (mouse mode) and the hands above are `busy`: the engine / finger mouse sees them open.
// Clicks of every kind ask the click guard (guard.ts) first; refusals and near misses come out as `trouble` for coaching.
import { fingerOut, type P3 } from "../gestures.ts";
import type { Pt } from "../mouse/pointer.ts";
import { indexBend, midGapOf, palmOf, plusPose, pts3, rollOf } from "./poses.ts";
import { ClickGuard } from "./guard.ts";
import { AirTap } from "./airtap.ts";
import { SmoothScroll } from "./scroll.ts";
import { TwoHandZoom } from "./twohand.ts";
import { AltTab, DESK_SWIPE, Hold, Knob, SKIP_SWIPE, Swipe, type AltOut } from "./swipes.ts";
import { DictateHold, NearMiss, type Trouble } from "./coach.ts";
import { matchMove, PathCutter, type HandMove } from "./moves.ts";
import { moveKey, SHORTCUT_POSES } from "./catalog.ts";
import { DEFAULT_PLUS, type PlusCfg } from "./cfg.ts";

export interface LHand {
  id: number;
  pts: P3[] & { world?: P3[] | null };
  predicted?: boolean;
  /** Thumb to index in hand sizes (after the pinch gate). */
  pinch: number;
  /** Where a click from this hand goes (desk pixels; mouse mode: unused, the cursor is where it is). */
  at: Pt;
  /** The window under it (hands on screen). */
  win?: number;
  /** It holds a window or a drag now. */
  holding?: boolean;
}

export interface LIn {
  mode: "screen" | "mouse";
  hands: LHand[];
  now: number;
  aspect: number;
  closeAt: number;
  openAt: number;
}

export type LEv =
  | { k: "fire"; id: string; hand: number }
  | { k: "click" | "right"; at: Pt; hand: number }
  | { k: "scroll"; lines: number; at: Pt }
  | { k: "zoom"; steps: number; at: Pt }
  | { k: "rotate"; steps: number }
  | { k: "alt"; op: Exclude<AltOut, null> }
  | { k: "volume"; steps: number }
  | { k: "dictate"; op: "start" | "stop" }
  | { k: "trouble"; t: Trouble }
  | { k: "zoomOn" };

export interface LOut {
  evs: LEv[];
  /** Hands the engine / finger mouse must see as open this frame. */
  busy: number[];
  /** Mouse mode: hold the cursor still (an air tap is dipping, or scrolling). */
  freeze: boolean;
  altOpen: boolean;
  listening: boolean;
  zooming: boolean;
}

class PerHand {
  tap = new AirTap();
  scroll = new SmoothScroll();
  desk = new Swipe("palm", DESK_SWIPE);
  skip = new Swipe("two", SKIP_SWIPE);
  play = new Hold(500, 0.06, 150);
  knob = new Knob();
  cut = new PathCutter();
  near = new NearMiss();
  midDown = false;
  pinched = false;
  /** Where the hand pointed lately (the air tap clicks where it pointed when the dip began). */
  ats: { t: number; at: Pt }[] = [];
  seen = 0;
}

const SC = SHORTCUT_POSES as readonly string[];
const mid = (a: Pt, b: Pt): Pt => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

export class HandsLayer {
  cfg: PlusCfg;
  guard = new ClickGuard();
  moves: HandMove[] = [];
  private two = new TwoHandZoom();
  private alt = new AltTab();
  private altHand = -1;
  private dict = new DictateHold();
  private dictHand = -1;
  private sc = new Hold(320, 0.06, 120);
  private per = new Map<number, PerHand>();

  constructor(cfg: PlusCfg = DEFAULT_PLUS) {
    this.cfg = cfg;
  }

  private hand(id: number, now: number): PerHand {
    let p = this.per.get(id);
    if (!p) this.per.set(id, (p = new PerHand()));
    p.seen = now;
    return p;
  }

  /** Everything let go (hands on turned off): Alt comes up, dictation stops. */
  end(): LEv[] {
    const evs: LEv[] = this.alt.end().map((op) => ({ k: "alt", op: op! }) as LEv);
    if (this.dict.stop()) evs.push({ k: "dictate", op: "stop" });
    this.per.clear();
    this.two.reset();
    this.altHand = this.dictHand = -1;
    return evs;
  }

  /** May a click from this hand happen now? Refusals come back as a trouble to coach on (null = click). */
  clickOk(id: number, now: number): Trouble | null | "quiet" {
    if (!this.cfg.guard) return null;
    const why = this.guard.why(id, now);
    if (!why) return null;
    return why === "fast" ? "fast" : why === "edge" ? "edge" : "quiet";
  }

  step(i: LIn): LOut {
    const c = this.cfg;
    const { now } = i;
    const evs: LEv[] = [];
    const busy = new Set<number>();
    let freeze = false;
    const real = i.hands.filter((h) => !h.predicted && h.pts.length >= 21);
    const info = real.map((h) => {
      const pose = plusPose(h.pts);
      const v = pts3(h.pts, i.aspect);
      const palm = palmOf(h.pts);
      this.guard.observe(h.id, h.pts, now, pose === "fist", h.pinch, i.closeAt, i.openAt);
      const p = this.hand(h.id, now);
      if (h.pinch < i.closeAt) p.pinched = true;
      else if (h.pinch > i.openAt || !Number.isFinite(h.pinch)) p.pinched = false;
      return { h, pose, v, palm, p };
    });
    for (const [id, p] of this.per) if (now - p.seen > 1500) this.per.delete(id);
    this.guard.forget(now);

    // Two hands pinching together: zoom and rotate.
    let zooming = false;
    if (c.zoom) {
      const z = this.two.update(info.map((x) => ({ id: x.h.id, pinched: x.p.pinched, at: x.h.at, win: x.h.win, holding: x.h.holding })), now);
      if (z.active) {
        zooming = true;
        for (const id of z.ids) busy.add(id);
        const [a, b] = z.ids.map((id) => info.find((x) => x.h.id === id)!.h.at);
        if (z.started) evs.push({ k: "zoomOn" });
        if (z.zoom) evs.push({ k: "zoom", steps: z.zoom, at: mid(a, b) });
        if (z.rotate && (c.rotCw || c.rotCcw)) evs.push({ k: "rotate", steps: z.rotate });
      }
    }

    // The second hand's shortcuts: exactly one of two hands in a shortcut shape, still.
    let scHand = -1;
    if (c.shortcuts && info.length >= 2 && !zooming) {
      const cand = info.filter((x) => SC.includes(x.pose) && !x.h.holding);
      if (cand.length === 1) {
        scHand = cand[0].h.id;
        const fired = this.sc.update(cand[0].pose, cand[0].palm, now, (q) => SC.includes(q));
        if (fired) evs.push({ k: "fire", id: `hands:sc:${fired}`, hand: scHand });
      } else this.sc.update(null, null, now, () => false);
    } else this.sc.update(null, null, now, () => false);

    // Alt-Tab: the hand that opened it keeps it until its four fingers drop.
    if (c.altTab && !zooming) {
      if (this.altHand >= 0) {
        const x = info.find((y) => y.h.id === this.altHand);
        for (const op of this.alt.update(x?.pose ?? null, x?.palm ?? null, now)) if (op) evs.push({ k: "alt", op });
        if (!this.alt.isOpen) this.altHand = -1;
        else busy.add(this.altHand);
      } else {
        const x = info.find((y) => y.pose === "four" && y.h.id !== scHand && !y.h.holding);
        if (this.alt.update(x?.pose ?? null, x?.palm ?? null, now).includes("open") && x) {
          this.altHand = x.h.id;
          busy.add(x.h.id);
          evs.push({ k: "alt", op: "open" });
        }
      }
    } else if (this.alt.isOpen) for (const op of this.alt.end()) if (op) evs.push({ k: "alt", op });

    // Dictation: the "L" held.
    if (c.dictate) {
      if (this.dictHand >= 0) {
        const x = info.find((y) => y.h.id === this.dictHand);
        const r = this.dict.update(x?.pose ?? null, now);
        if (r) evs.push({ k: "dictate", op: r });
        if (!this.dict.listening) this.dictHand = -1;
        else busy.add(this.dictHand);
      } else {
        const x = info.find((y) => y.pose === "L" && y.h.id !== scHand && !busy.has(y.h.id));
        if (x) {
          if (this.dict.update("L", now) === "start") {
            this.dictHand = x.h.id;
            evs.push({ k: "dictate", op: "start" });
          }
        } else this.dict.update(null, now);
      }
    } else if (this.dict.listening) evs.push({ k: "dictate", op: this.dict.stop() ?? "stop" });

    for (const x of info) {
      const { h, pose, v, palm, p } = x;
      // Mouse mode: a fist (the stop hold) never pinches, clicks or drags.
      if (i.mode === "mouse" && pose === "fist") busy.add(h.id);
      if (busy.has(h.id) || h.id === scHand || h.holding) {
        p.tap.reset();
        p.scroll.reset();
        p.cut.reset();
        continue;
      }
      // Right-click: the thumb on the middle finger (and nearer it than the index).
      const mg = c.right ? midGapOf(v) : Infinity;
      const midNear = mg < i.openAt && mg < h.pinch;
      if (midNear) busy.add(h.id);
      if (c.right) {
        if (mg < i.closeAt && midNear && !p.midDown) {
          p.midDown = true;
          const why = this.clickOk(h.id, now);
          if (why === null) {
            evs.push({ k: "right", at: h.at, hand: h.id });
            this.guard.clicked(now);
          } else if (why !== "quiet") evs.push({ k: "trouble", t: why });
        } else if (mg > i.openAt) p.midDown = false;
      }
      // Scroll: two fingers up, moved up or down.
      if (c.scroll && pose === "two") {
        const lines = p.scroll.update((h.pts[8].y + h.pts[12].y) / 2, now);
        if (p.scroll.active) busy.add(h.id);
        if (lines) evs.push({ k: "scroll", lines, at: h.at });
        if (i.mode === "mouse") freeze = true;
      } else p.scroll.update(null, now);
      // The air tap: the index finger pointing, the thumb well away from it.
      if (c.airTap && !midNear) {
        const ready = fingerOut(h.pts, 1) && h.pinch > i.openAt && (pose === "point" || pose === "other");
        p.ats.push({ t: now, at: h.at });
        while (p.ats.length > 1 && now - p.ats[0].t > 600) p.ats.shift();
        const t = p.tap.update({ bend: indexBend(v), palm, ready, ok: h.pinch > i.closeAt }, now);
        if (t.dipping) freeze = true;
        if (t.fire) {
          const why = this.clickOk(h.id, now);
          const at = [...p.ats].reverse().find((a) => a.t <= (t.since ?? now))?.at ?? h.at;
          if (why === null) {
            evs.push({ k: "click", at, hand: h.id });
            this.guard.clicked(now);
          } else if (why !== "quiet") evs.push({ k: "trouble", t: why });
        }
      }
      if (c.desktops) {
        const s = p.desk.update(pose, palm, now);
        if (s) evs.push({ k: "fire", id: s === "left" ? "hands:deskLeft" : "hands:deskRight", hand: h.id });
      }
      if (c.media) {
        const s = p.skip.update(pose, palm, now);
        if (s) evs.push({ k: "fire", id: s === "left" ? "hands:skipPrev" : "hands:skipNext", hand: h.id });
        if (p.play.update(pose, palm, now, (q) => q === "thumbsUp")) evs.push({ k: "fire", id: "hands:play", hand: h.id });
        const vol = p.knob.update(pose, rollOf(h.pts), now, palm);
        if (vol) evs.push({ k: "volume", steps: vol });
      }
      if (c.moves && this.moves.length) {
        // Mouse mode: the index finger steers, so moves drawn with it (or with any shape) don't count there.
        const usable = this.moves.filter((m) => !(i.mode === "mouse" && (m.pose === "point" || m.pose === "any")));
        const wanted = usable.some((m) => m.pose === "any" || m.pose === pose);
        const tip = pose === "palm" || pose === "fist" ? palm : h.pts[8];
        const done = p.cut.update(wanted ? pose : null, wanted ? tip : null, palm.s, now);
        if (done) {
          const m = matchMove(done.path, done.pose, usable);
          if (m) evs.push({ k: "fire", id: moveKey(m.id), hand: h.id });
        }
      }
      if (c.coach && p.near.update(h.pinch, i.closeAt, i.openAt, p.pinched)) evs.push({ k: "trouble", t: "near" });
    }
    return { evs, busy: [...busy], freeze, altOpen: this.alt.isOpen, listening: this.dict.listening, zooming };
  }
}
