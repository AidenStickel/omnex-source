// Feeds a made-up trace (hands-traces.mjs) through the real hands-on code: the hand tracker (stable ids, its
// smoothing, filled-in gaps), the same per-check inputs as run.ts, the mapper and the engine.
import { HandTracker } from "../../src/lib/camera/track/handTrack.ts";
import { CALM } from "../../src/lib/camera/handscreen/adapt.ts";
import { DEFAULT_ENGINE, HandScreenEngine } from "../../src/lib/camera/handscreen/engine.ts";
import { FOUR_DESK, HandMapper, rawPx } from "../../src/lib/camera/handscreen/geo.ts";
import { handInputs } from "../../src/lib/camera/handscreen/inputs.ts";
import { PinchFilter } from "../../src/lib/camera/handscreen/pinch.ts";
import { dragCfg } from "../../src/lib/camera/handscreen/speed.ts";
import { DEFAULT_BOX, DEFAULT_MOUSE } from "../../src/lib/camera/mouse/mouseCfg.ts";
import { ASPECT } from "./hands-traces.mjs";

export const BOX = DEFAULT_BOX.finger;
const M = DEFAULT_MOUSE;
export const WIN = { id: 7, x: -1920, y: 0, w: 7680, h: 1080, title: "notes.txt - Notepad", unsaved: false, browser: false, max: false };

/** What the mapper did before hands 2 (the finger mouse's filter, light) and what it does now. */
export const BEFORE = { calm: null, engine: { holdMs: 400, rejoinPx: 0 } };
export const AFTER = { calm: CALM, engine: {} };

/** → { checks: [{ t, at: [per trace hand, pixels or null], ops, views }], truth(who, t) in desk pixels, places } */
export function replay(trace, how = AFTER, win = WIN) {
  const tracker = new HandTracker(undefined, ASPECT);
  const pc = dragCfg({ speed: M.speed, smoothing: M.smoothing, accel: M.accel, deadZone: M.deadZone });
  const mapper = new HandMapper(pc, true, how.calm);
  const engine = new HandScreenEngine(FOUR_DESK, { ...DEFAULT_ENGINE, ...how.engine });
  const pinch = new PinchFilter();
  const checks = [];
  for (const f of trace.frames) {
    const hands = tracker.update(f.hands, f.t);
    const xs = handInputs(hands, { mapper, box: BOX, speed: M.speed, desk: FOUR_DESK, now: f.t, hover: () => win, pinch, aspect: ASPECT });
    mapper.forget(f.t);
    const { ops, views } = engine.step(xs.map((x) => x.in), f.t);
    const at = trace.hands.map(() => null);
    for (const x of xs) {
      // Which made-up hand this tracked one is: the nearest true place.
      let best = 0;
      let d = Infinity;
      trace.hands.forEach((_, who) => {
        const w = rawPx(trace.truth(who, f.t), BOX, M.speed, FOUR_DESK);
        const k = Math.hypot(w.x - x.in.at.x, w.y - x.in.at.y);
        if (k < d) (d = k), (best = who);
      });
      if (!x.in.predicted) at[best] = x.in.at;
    }
    checks.push({ t: f.t, at, ops, views, inputs: xs.map((x) => x.in) });
  }
  const truth = (who, t) => rawPx(trace.truth(who, t), BOX, M.speed, FOUR_DESK);
  return { checks, truth, ops: checks.flatMap((c) => c.ops.map((o) => ({ ...o, t: c.t }))) };
}

const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;

/** Shake between `from` and `to`: `tremble` is the frame-to-frame jitter beyond the true motion, `wander` the
 *  spread of the error around its mean (both px). */
export function shake(r, from, to, who = 0) {
  const e = r.checks.filter((c) => c.t >= from && c.t <= to && c.at[who]).map((c) => {
    const w = r.truth(who, c.t);
    return [c.at[who].x - w.x, c.at[who].y - w.y];
  });
  const mx = mean(e.map((v) => v[0]));
  const my = mean(e.map((v) => v[1]));
  const d = e.slice(1).map((v, i) => (v[0] - e[i][0]) ** 2 + (v[1] - e[i][1]) ** 2);
  return { tremble: Math.sqrt(mean(d)), wander: Math.sqrt(mean(e.map((v) => (v[0] - mx) ** 2 + (v[1] - my) ** 2))) };
}

/** Delay behind the true path (ms) over the given [from, to] spans: the time shift that fits best. */
export function lag(r, spans, who = 0) {
  let best = [0, Infinity];
  for (let d = -40; d <= 700; d += 2) {
    let s = 0;
    let n = 0;
    for (const [a, b] of spans)
      for (const c of r.checks) {
        if (c.t < a || c.t > b || !c.at[who]) continue;
        const w = r.truth(who, c.t - d);
        s += (c.at[who].x - w.x) ** 2 + (c.at[who].y - w.y) ** 2;
        n++;
      }
    if (s / n < best[1]) best = [d, s / n];
  }
  return best[0];
}

/** The furthest past a stopping place, in the direction of travel (px). moves: [from, to, stop]. */
export function overshoot(r, moves, who = 0) {
  let m = 0;
  for (const [a, , stop] of moves) {
    const p0 = r.truth(who, a);
    const p1 = r.truth(who, stop);
    const len = Math.hypot(p1.x - p0.x, p1.y - p0.y);
    for (const c of r.checks) if (c.t >= stop - 50 && c.t <= stop + 500 && c.at[who]) m = Math.max(m, ((c.at[who].x - p1.x) * (p1.x - p0.x) + (c.at[who].y - p1.y) * (p1.y - p0.y)) / len);
  }
  return m;
}
