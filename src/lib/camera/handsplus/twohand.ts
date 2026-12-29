// Hands on (both modes): two-hand pinch zoom and rotate in apps (pure; tests/ui/handsPlusTwo.test.mjs). Both hands
// pinch at about the same moment (within `togetherMs`), NOT on the same window (that stays the two-hand resize of
// hands on screen): pulling apart zooms in, pushing together zooms out (Ctrl + mouse wheel, one step per `stepRatio`
// change in the hands' distance), and turning both hands like a steering wheel rotates (one step per `rotateDeg`,
// where the app has a rotate key). It ends when either hand opens. Pinches far apart in time stay two separate hands.

export interface TwoCfg {
  togetherMs: number;
  stepRatio: number;
  rotateDeg: number;
  rotate: boolean;
}

export const DEFAULT_TWO: TwoCfg = { togetherMs: 300, stepRatio: 1.12, rotateDeg: 40, rotate: true };

export interface TwoHandIn {
  id: number;
  pinched: boolean;
  /** Where the pinch is (any unit, the same for both hands: the picture or the desk). */
  at: { x: number; y: number };
  /** The window under it (0 / undefined: none). */
  win?: number;
  /** This hand already holds a window (hands on screen): never a zoom. */
  holding?: boolean;
}

export interface TwoOut {
  active: boolean;
  /** Zoom steps to send now (+ in, - out). */
  zoom: number;
  /** Rotate steps now (+ clockwise as you see it). */
  rotate: number;
  /** The two hands' ids while zooming (the window engine must leave them alone). */
  ids: number[];
  /** Just started (to say "Zoom"). */
  started: boolean;
}

const NONE: TwoOut = { active: false, zoom: 0, rotate: 0, ids: [], started: false };

export class TwoHandZoom {
  cfg: TwoCfg;
  private onset = new Map<number, number>();
  private on: { a: number; b: number; d0: number; a0: number; zoomed: number; turned: number } | null = null;

  constructor(cfg: TwoCfg = DEFAULT_TWO) {
    this.cfg = cfg;
  }

  get ids(): number[] {
    return this.on ? [this.on.a, this.on.b] : [];
  }

  reset() {
    this.onset.clear();
    this.on = null;
  }

  update(hands: TwoHandIn[], now: number): TwoOut {
    const c = this.cfg;
    for (const h of hands) {
      if (h.pinched && !this.onset.has(h.id)) this.onset.set(h.id, now);
      if (!h.pinched) this.onset.delete(h.id);
    }
    for (const id of [...this.onset.keys()]) if (!hands.some((h) => h.id === id)) this.onset.delete(id);
    const on = this.on;
    if (on) {
      const a = hands.find((h) => h.id === on.a);
      const b = hands.find((h) => h.id === on.b);
      if (!a || !b || !a.pinched || !b.pinched) {
        this.on = null;
        return NONE;
      }
      const d = Math.max(1e-6, Math.hypot(b.at.x - a.at.x, b.at.y - a.at.y));
      const want = Math.trunc(Math.log(d / on.d0) / Math.log(c.stepRatio));
      const zoom = want - on.zoomed;
      on.zoomed = want;
      let rotate = 0;
      if (c.rotate) {
        let da = Math.atan2(b.at.y - a.at.y, b.at.x - a.at.x) - on.a0;
        while (da > Math.PI) da -= 2 * Math.PI;
        while (da < -Math.PI) da += 2 * Math.PI;
        const turns = Math.trunc((da * 180) / Math.PI / c.rotateDeg);
        rotate = turns - on.turned;
        on.turned = turns;
      }
      return { active: true, zoom, rotate, ids: [on.a, on.b], started: false };
    }
    const p = hands.filter((h) => h.pinched && !h.holding);
    if (p.length < 2) return NONE;
    const [a, b] = p;
    const ta = this.onset.get(a.id) ?? now;
    const tb = this.onset.get(b.id) ?? now;
    if (Math.abs(ta - tb) > c.togetherMs || now - Math.max(ta, tb) > c.togetherMs) return NONE;
    if (a.win && b.win && a.win === b.win) return NONE;
    const d0 = Math.max(1e-6, Math.hypot(b.at.x - a.at.x, b.at.y - a.at.y));
    this.on = { a: a.id, b: b.id, d0, a0: Math.atan2(b.at.y - a.at.y, b.at.x - a.at.x), zoomed: 0, turned: 0 };
    return { active: true, zoom: 0, rotate: 0, ids: [a.id, b.id], started: true };
  }
}
