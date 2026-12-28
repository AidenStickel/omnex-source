// Hands on screen: the 30-second personal setup (hands 2, step 2.1; pure but for the storage passed in,
// tests/ui/handsSetup.test.mjs). Three steps: an open hand, pinching the way you normally do, and moving as far as is
// comfortable. It sets this person's pinch close and open points (pinch.ts's readings) and the part of the picture
// that reaches the whole desk. Kept on this computer only (localStorage, never synced): a few numbers, no pictures.
// Limits: the points stay where pinching is always possible, and a step that went badly changes nothing.
import type { Box } from "../mouse/mouseCfg.ts";
import type { Pt } from "../mouse/pointer.ts";

export interface Personal {
  closeAt?: number;
  openAt?: number;
  box?: Box;
  /** When it was set up (ms since 1970). */
  at: number;
}

export const SETUP_STEPS = [
  { ms: 8000, say: "Setup 1 of 3: hold your hand open and relaxed, facing the camera." },
  { ms: 10000, say: "Setup 2 of 3: pinch and let go a few times, the way you normally would." },
  { ms: 12000, say: "Setup 3 of 3: move your hand as far left, right, up and down as is comfortable." },
];
/** The first part of each step isn't counted: you are still reading and moving into place. */
export const SETTLE_MS = 1500;

/** `openMax` stays near the standard 0.4: a relaxed hand (about 0.55) has to count as let go. */
export const LIMITS = { closeMin: 0.2, closeMax: 0.34, gapMin: 0.1, openMax: 0.45, boxW: 0.15, boxH: 0.1 };

const pct = (v: number[], p: number) => {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))];
};
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const r3 = (v: number) => Math.round(v * 1000) / 1000;

/** This person's close and open points, or null when the open hand, the pinch and the let-go couldn't be told
 *  apart. The open point comes from how far the fingers part between pinches, not from a spread hand: people let go
 *  only a little. */
export function pinchPoints(open: number[], pinching: number[]): { closeAt: number; openAt: number } | null {
  const fine = (v: number[]) => v.filter(Number.isFinite);
  const [o, q] = [fine(open), fine(pinching)];
  if (o.length < 20 || q.length < 20) return null;
  const p = pct(q, 0.15);
  if (pct(o, 0.5) - p < 0.3 || p > LIMITS.closeMax - 0.05) return null;
  // The readings between pinches: the upper side of step 2, and its lower end (the smallest let-go).
  const mid = (p + pct(q, 0.9)) / 2;
  const apart = q.filter((v) => v > mid);
  if (apart.length < 10) return null;
  const rel = pct(apart, 0.2);
  const closeAt = Math.max(clamp(p + 0.35 * (rel - p), LIMITS.closeMin, LIMITS.closeMax), p + 0.05);
  const openAt = Math.min(Math.max(p + 0.6 * (rel - p), closeAt + LIMITS.gapMin), LIMITS.openMax, rel - 0.05);
  return openAt - closeAt < LIMITS.gapMin - 1e-9 ? null : { closeAt: r3(closeAt), openAt: r3(openAt) };
}

/** The part of the picture that reaches the whole desk, mirrored the way `base` is, or null when the hand hardly
 *  moved. */
export function reachBox(at: Pt[], base: Box): Box | null {
  if (at.length < 40) return null;
  const xs = at.map((p) => p.x);
  const ys = at.map((p) => p.y);
  const [x0, x1] = [clamp(pct(xs, 0.03), 0, 1), clamp(pct(xs, 0.97), 0, 1)];
  const [y0, y1] = [clamp(pct(ys, 0.03), 0, 1), clamp(pct(ys, 0.97), 0, 1)];
  if (x1 - x0 < LIMITS.boxW || y1 - y0 < LIMITS.boxH) return null;
  const mx = base.x0 > base.x1;
  const my = base.y0 > base.y1;
  return { x0: r3(mx ? x1 : x0), y0: r3(my ? y1 : y0), x1: r3(mx ? x0 : x1), y1: r3(my ? y0 : y1) };
}

export interface SetupState {
  /** 0..2, or 3 when done. */
  step: number;
  say: string;
  /** Seconds left in this step. */
  left: number;
  /** When done: what to save (null: nothing usable). */
  result?: Personal | null;
}

export class HandSetup {
  private t0 = -1;
  private open: number[] = [];
  private pinching: number[] = [];
  private reach: Pt[] = [];
  private base: Box;
  private old: Personal | null;

  constructor(base: Box, old: Personal | null = null) {
    this.base = base;
    this.old = old;
  }

  /** One camera check: the main hand's pinch reading and its action point on the picture (null: no hand). */
  update(hand: { pinch: number; at: Pt } | null, now: number): SetupState {
    if (this.t0 < 0) this.t0 = now;
    let t = now - this.t0;
    for (let i = 0; i < SETUP_STEPS.length; i++) {
      const s = SETUP_STEPS[i];
      if (t < s.ms) {
        if (hand && t >= SETTLE_MS) {
          if (i === 0) this.open.push(hand.pinch);
          else if (i === 1) this.pinching.push(hand.pinch);
          else this.reach.push(hand.at);
        }
        return { step: i, say: s.say, left: Math.ceil((s.ms - t) / 1000) };
      }
      t -= s.ms;
    }
    return this.finish();
  }

  private finish(): SetupState {
    const pinch = pinchPoints(this.open, this.pinching);
    const box = reachBox(this.reach, this.base);
    const done = (say: string, result: Personal | null): SetupState => ({ step: SETUP_STEPS.length, say, left: 0, result });
    if (!pinch && !box) return done("I couldn't measure your hand, so nothing changed. Try again with your whole hand in view.", null);
    const result: Personal = { ...this.old, ...pinch, ...(box ? { box } : {}), at: Date.now() };
    if (!pinch) return done("Your reach is saved. I couldn't tell your pinch from your open hand, so the pinch is as before.", result);
    if (!box) return done("Your pinch is saved. Your hand didn't move far enough to set the reach, so that is as before.", result);
    return done("Your hands are set up.", result);
  }
}

// ---------- kept on this computer ----------

export const PERSONAL_STORE = "omnex.camera.handScreen.personal";
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const local = (): Store | null => (typeof localStorage === "undefined" ? null : localStorage);

/** The saved setup, with anything outside the limits left out. */
export function loadPersonal(store: Store | null = local()): Personal | null {
  try {
    const o = JSON.parse(store?.getItem(PERSONAL_STORE) ?? "null");
    if (!o || typeof o !== "object") return null;
    const out: Personal = { at: Number(o.at) || 0 };
    const { closeAt: c, openAt: p, box: b } = o;
    if (c >= LIMITS.closeMin && c <= LIMITS.closeMax && p - c >= LIMITS.gapMin - 1e-9 && p <= LIMITS.openMax) Object.assign(out, { closeAt: c, openAt: p });
    const inPicture = b && [b.x0, b.y0, b.x1, b.y1].every((v) => typeof v === "number" && v >= 0 && v <= 1);
    if (inPicture && Math.abs(b.x1 - b.x0) >= LIMITS.boxW - 0.002 && Math.abs(b.y1 - b.y0) >= LIMITS.boxH - 0.002) out.box = { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 };
    return out.closeAt || out.box ? out : null;
  } catch {
    return null;
  }
}

export function savePersonal(p: Personal, store: Store | null = local()) {
  try {
    store?.setItem(PERSONAL_STORE, JSON.stringify(p));
  } catch {
    /* storage full or blocked: the setup lasts until hands on screen turns off */
  }
}

export function clearPersonal(store: Store | null = local()) {
  try {
    store?.removeItem(PERSONAL_STORE);
  } catch {
    /* nothing to clear */
  }
}
