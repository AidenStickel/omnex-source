// Camera: the hands-free mouse's clicks. Finger mouse: pinch (thumb + index) and let go = click, pinch and hold = drag
// (the button stays down until you let go), pinch the thumb and middle finger = right-click, index and middle
// fingers up together and moving = scroll. Head mouse: a long blink (default), a blink, opening your mouth or holding
// still (dwell) clicks; keeping it a little longer right-clicks. The cursor holds still while a click starts so it
// doesn't jump. Pure: tests/ui/cameraMouse.test.mjs.
import { fingerIn, fingerOut, handSize, type P3 } from "../gestures.ts";
import type { ClickTrigger } from "./mouseCfg.ts";
import { gloveFingers } from "../../gloves/hook.ts";
import type { Pt } from "./pointer.ts";

export type MouseEv = { kind: "click" | "rightClick" | "down" | "up" } | { kind: "scroll"; lines: number };
export interface ClickOut {
  evs: MouseEv[];
  /** The cursor shouldn't move this frame (a click is starting, scrolling, eyes closed). */
  freeze: boolean;
  /** What the cursor ring shows: "" idle, "pinch", "drag", "scroll", "click" (eyes or mouth closing). */
  look: string;
}

/** What the finger mouse needs from one hand. Distances are in hand sizes (wrist to middle knuckle). */
export interface HandIn {
  /** Thumb tip to index tip. */
  pinch: number;
  /** Thumb tip to middle tip. */
  midPinch: number;
  /** Index and middle up together, ring and pinky curled (the scroll pose). */
  two: boolean;
  /** The two fingertips' height (picture 0..1, down is bigger). */
  twoY: number;
}

const d = (a: P3, b: P3) => Math.hypot(a.x - b.x, a.y - b.y);

export function handInput(h: P3[]): HandIn {
  const s = handSize(h);
  // Smart gloves: a fresh paired glove decides pinched or not (its own hysteresis; 0.1 and 0.5 sit either side of
  // closeAt / openAt below). The camera still gives the scroll height and how close the two fingertips are.
  const g = gloveFingers(h);
  if (g) {
    const two = g.curl[1] < 0.35 && g.curl[2] < 0.35 && g.curl[3] > 0.6 && g.curl[4] > 0.6 && d(h[8], h[12]) < s * 0.6;
    return { pinch: g.pinch[0] ? 0.1 : 0.5, midPinch: g.pinch[1] ? 0.1 : 0.5, two, twoY: (h[8].y + h[12].y) / 2 };
  }
  const two = fingerOut(h, 1) && fingerOut(h, 2) && fingerIn(h, 3) && fingerIn(h, 4) && d(h[8], h[12]) < s * 0.6;
  return { pinch: d(h[4], h[8]) / s, midPinch: d(h[4], h[12]) / s, two, twoY: (h[8].y + h[12].y) / 2 };
}

/** The point the finger mouse steers with: the index fingertip. */
export const fingerPoint = (h: P3[]): Pt => ({ x: h[8].x, y: h[8].y });

type FState = "open" | "pinch" | "drag" | "mid" | "scroll";

export class FingerClicks {
  /** Pinch held this long = drag; shorter = click. */
  holdMs = 350;
  /** Fingertips closer than this (hand sizes) = pinched; farther than `openAt` = let go (hysteresis). */
  closeAt = 0.22;
  openAt = 0.34;
  /** The cursor holds still this long after a pinch starts (no jump while you click). */
  settleMs = 200;
  /** Lines scrolled per picture height moved, times the scroll speed setting. */
  scrollGain = 40;
  scrollSpeed = 1;
  state: FState = "open";
  private t0 = 0;
  private lastY = 0;
  private acc = 0;

  reset(): MouseEv[] {
    const held = this.state === "drag";
    this.state = "open";
    this.acc = 0;
    return held ? [{ kind: "up" }] : [];
  }

  update(h: HandIn | null, now: number): ClickOut {
    const evs: MouseEv[] = [];
    // The hand left: a drag lets go, nothing else happens.
    if (!h) return { evs: this.reset(), freeze: true, look: "" };
    switch (this.state) {
      case "open":
        if (h.pinch < this.closeAt) {
          this.state = "pinch";
          this.t0 = now;
        } else if (h.midPinch < this.closeAt && h.pinch > this.openAt) {
          this.state = "mid";
          evs.push({ kind: "rightClick" });
        } else if (h.two) {
          this.state = "scroll";
          this.lastY = h.twoY;
          this.acc = 0;
        }
        break;
      case "pinch":
        if (h.pinch > this.openAt) {
          this.state = "open";
          if (now - this.t0 < this.holdMs) evs.push({ kind: "click" });
        } else if (now - this.t0 >= this.holdMs) {
          this.state = "drag";
          evs.push({ kind: "down" });
        }
        break;
      case "drag":
        if (h.pinch > this.openAt) {
          this.state = "open";
          evs.push({ kind: "up" });
        }
        break;
      case "mid":
        if (h.midPinch > this.openAt) this.state = "open";
        break;
      case "scroll": {
        if (!h.two) {
          this.state = "open";
          break;
        }
        const dy = h.twoY - this.lastY;
        this.lastY = h.twoY;
        // Moving up scrolls up. Tiny wobbles don't count.
        if (Math.abs(dy) > 0.003) this.acc += -dy * this.scrollGain * this.scrollSpeed;
        if (Math.abs(this.acc) >= 0.5) {
          const lines = Math.round(this.acc * 2) / 2;
          evs.push({ kind: "scroll", lines });
          this.acc -= lines;
        }
        break;
      }
    }
    const freeze = (this.state === "pinch" && now - this.t0 < this.settleMs) || this.state === "scroll" || this.state === "mid";
    const look = this.state === "pinch" ? "pinch" : this.state === "drag" ? "drag" : this.state === "scroll" ? "scroll" : "";
    return { evs, freeze, look };
  }
}

/** Face readings the head mouse clicks with (0..1 each, from the face landmarker's blend shapes). */
export interface FaceIn {
  /** Both eyes closed. */
  eyes: number;
  mouth: number;
}

/** How long a trigger is held (ms) for a click and for a right-click; shorter, longer or in between = nothing. */
export const TRIGGER_MS: Record<Exclude<ClickTrigger, "dwell">, { click: [number, number]; right: [number, number]; on: number; off: number }> = {
  longBlink: { click: [450, 1200], right: [1200, 2500], on: 0.55, off: 0.35 },
  blink: { click: [60, 600], right: [600, 1800], on: 0.55, off: 0.35 },
  mouth: { click: [250, 1000], right: [1000, 2500], on: 0.45, off: 0.25 },
};

export class HeadClicks {
  trigger: ClickTrigger;
  /** Dwell: still (within `dwellRadius` of the screen) this long = a click; move `rearm` away for the next one. */
  dwellMs = 1200;
  dwellRadius = 0.012;
  rearm = 0.03;
  private since = -1;
  private anchor: Pt | null = null;
  private anchorAt = 0;
  private dwelled = false;

  constructor(trigger: ClickTrigger = "longBlink") {
    this.trigger = trigger;
  }

  reset() {
    this.since = -1;
    this.anchor = null;
    this.dwelled = false;
  }

  update(f: FaceIn | null, pos: Pt | null, now: number): ClickOut {
    if (this.trigger === "dwell") return this.dwell(pos, now);
    if (!f) {
      this.since = -1;
      return { evs: [], freeze: true, look: "" };
    }
    const t = TRIGGER_MS[this.trigger];
    const v = this.trigger === "mouth" ? f.mouth : f.eyes;
    const evs: MouseEv[] = [];
    if (this.since < 0) {
      if (v >= t.on) this.since = now;
    } else if (v <= t.off) {
      const held = now - this.since;
      this.since = -1;
      if (held >= t.click[0] && held < t.click[1]) evs.push({ kind: "click" });
      else if (held >= t.right[0] && held < t.right[1]) evs.push({ kind: "rightClick" });
    }
    const closing = this.since >= 0;
    return { evs, freeze: closing, look: closing ? "click" : "" };
  }

  private dwell(pos: Pt | null, now: number): ClickOut {
    if (!pos) {
      this.anchor = null;
      return { evs: [], freeze: false, look: "" };
    }
    const evs: MouseEv[] = [];
    const away = this.anchor ? Math.hypot(pos.x - this.anchor.x, pos.y - this.anchor.y) : Infinity;
    if (away > (this.dwelled ? this.rearm : this.dwellRadius)) {
      this.anchor = { ...pos };
      this.anchorAt = now;
      this.dwelled = false;
    } else if (!this.dwelled && now - this.anchorAt >= this.dwellMs) {
      this.dwelled = true;
      evs.push({ kind: "click" });
    }
    const filling = !this.dwelled && this.anchor !== null && now - this.anchorAt > 300;
    return { evs, freeze: false, look: filling ? "click" : "" };
  }
}
