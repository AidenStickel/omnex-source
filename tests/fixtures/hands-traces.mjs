// Made-up traces of hand points for the hands-on replays (never pictures, never anyone's real hand). A fixed seed
// gives the same frames every run. Coordinates are 0..1 of a 16:9 camera picture, the 21 points from
// track/synthHand.ts, with jitter of the size MediaPipe shows on a 640 px copy: about 1 px per point, a shared
// wobble of the whole hand, a small 9 Hz tremor and now and then a bad frame. Frame times wobble around the frame
// rate and a few camera frames are missed.
import { seeded, synthHand } from "../../src/lib/camera/track/synthHand.ts";

export const ASPECT = 16 / 9;
const SCALE = 0.15;

/** Minimum-jerk ease (how a reaching hand moves). */
const ease = (k) => k * k * k * (10 - 15 * k + 6 * k * k);

/** A path through keyframes [ms, x, y, how]: how = "ease" (default) or "line" (constant speed, a hard stop). */
export function path(keys) {
  return (t) => {
    if (t <= keys[0][0]) return { x: keys[0][1], y: keys[0][2] };
    for (let i = 1; i < keys.length; i++) {
      const [t1, x1, y1, how] = keys[i];
      if (t > t1) continue;
      const [t0, x0, y0] = keys[i - 1];
      const k = (t - t0) / Math.max(1, t1 - t0);
      const e = how === "line" ? k : ease(k);
      return { x: x0 + (x1 - x0) * e, y: y0 + (y1 - y0) * e };
    }
    const last = keys[keys.length - 1];
    return { x: last[1], y: last[2] };
  };
}

const POSE = {
  pinch: { curl: [0.45, 0, 0, 0], thumb: "touch" },
  open: { curl: [0, 0, 0, 0], thumb: "out" },
};

const gauss = (rnd) => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

/** The hand without any jitter at `c`, and where its action point (thumb and index tips' middle) is from `c`. */
function shape(pose) {
  const pts = synthHand({ ...POSE[pose], scale: SCALE, cx: 0.5, cy: 0.5, aspect: ASPECT }).image;
  return { pts, off: { x: (pts[4].x + pts[8].x) / 2 - 0.5, y: (pts[4].y + pts[8].y) / 2 - 0.5 } };
}

/**
 * hands: [{ at: path(), pose: (t) => "pinch" | "open", gone: [[from, to]], side }]
 * Returns { frames: [{ t, hands: [{ pts, side, who }] }], truth(who, t) → the true action point, hands }.
 */
export function makeTrace({ hands, ms, fps = 30, seed = 1, noise = 1 }) {
  const rnd = seeded(seed);
  const shapes = { pinch: shape("pinch"), open: shape("open") };
  const truth = (who, t) => {
    const h = hands[who];
    const c = h.at(t);
    const o = shapes[h.pose ? h.pose(t) : "pinch"].off;
    return { x: c.x + o.x, y: c.y + o.y };
  };
  const frames = [];
  const step = 1000 / fps;
  for (let k = 0; k * step <= ms; k++) {
    const t = Math.round(k * step + (rnd() - 0.5) * 8);
    if (rnd() < 0.02 && k > 5) continue; // a camera frame never processed
    const out = [];
    hands.forEach((h, who) => {
      if (h.gone?.some(([a, b]) => t >= a && t < b)) return;
      const c = h.at(t);
      const s = shapes[h.pose ? h.pose(t) : "pinch"];
      const bad = rnd() < 0.008 ? 5 : 1;
      // The whole hand's wobble (0.0007 of the picture, ~0.45 px at 640) and a small tremor.
      const wx = gauss(rnd) * 0.0007 * bad * noise + Math.sin((t / 1000) * 2 * Math.PI * 9 + who) * 0.0004 * noise;
      const wy = gauss(rnd) * 0.001 * bad * noise + Math.cos((t / 1000) * 2 * Math.PI * 9 + who) * 0.0006 * noise;
      const pts = s.pts.map((p) => ({
        x: p.x - 0.5 + c.x + wx + gauss(rnd) * 0.0011 * noise,
        y: p.y - 0.5 + c.y + wy + gauss(rnd) * 0.0017 * noise,
        z: p.z,
      }));
      out.push({ pts, side: h.side ?? (who ? "Left" : "Right"), who });
    });
    frames.push({ t, hands: out });
  }
  return { frames, truth, hands };
}

// ---------- the scenarios ----------

const pinchFrom = (ms) => (t) => (t < ms ? "open" : "pinch");

/** Holding still, pinched. */
export const stillTrace = (seed = 1, fps = 30) =>
  makeTrace({ seed, fps, ms: 6000, hands: [{ at: path([[0, 0.5, 0.5]]), pose: pinchFrom(400) }] });

/** A slow drag: about 2% of the picture a second (a few hundred pixels of desk a second). */
export const slowTrace = (seed = 2, fps = 30) =>
  makeTrace({ seed, fps, ms: 6500, hands: [{ at: path([[0, 0.56, 0.48], [1000, 0.56, 0.48], [5500, 0.46, 0.52, "line"]]), pose: pinchFrom(400) }] });

/** Fast drags: eased reaches, and constant speed with a hard stop (the worst case for overshoot). */
export const fastTrace = (seed = 3, fps = 30) =>
  makeTrace({
    seed,
    fps,
    ms: 8000,
    hands: [{
      at: path([[0, 0.66, 0.45], [1000, 0.66, 0.45], [1600, 0.36, 0.45], [2800, 0.36, 0.45], [3400, 0.66, 0.5], [4600, 0.66, 0.5], [5000, 0.42, 0.45, "line"], [6200, 0.42, 0.45], [6600, 0.64, 0.45, "line"]]),
      pose: pinchFrom(400),
    }],
  });
/** When the fast trace's moves are (lag) and where its stops are (overshoot): [from, to, stopMs]. */
export const FAST_MOVES = [[1100, 1600, 1600], [2900, 3400, 3400], [4600, 5000, 5000], [6200, 6600, 6600]];

/** A small target: reach for it, settle, hold on it. */
export const targetTrace = (seed = 4, fps = 30) =>
  makeTrace({ seed, fps, ms: 6000, hands: [{ at: path([[0, 0.62, 0.55], [800, 0.62, 0.55], [1700, 0.5, 0.47], [2200, 0.508, 0.474], [6000, 0.508, 0.474]]), pose: () => "open" }] });

/** Dragging with the hand lost for a while, several times (made-up dropout lengths, mostly short). */
export const DROPOUTS = [100, 120, 150, 180, 200, 220, 250, 280, 300, 330, 350, 380, 420, 460, 500, 550, 600, 650, 700, 800];
export function leaveTrace(gapMs, seed = 5, fps = 30, speed = 0.05) {
  const from = 1500;
  return makeTrace({
    seed,
    fps,
    ms: from + gapMs + 1500,
    hands: [{ at: path([[0, 0.62, 0.5], [800, 0.62, 0.5], [6000, 0.62 - speed * 5.2, 0.5, "line"]]), pose: pinchFrom(400), gone: [[from, from + gapMs]] }],
  });
}

/** The hand really leaves while holding, and never comes back. */
export const goneTrace = (seed = 6, fps = 30) =>
  makeTrace({ seed, fps, ms: 4500, hands: [{ at: path([[0, 0.6, 0.5], [800, 0.6, 0.5], [1500, 0.5, 0.5]]), pose: pinchFrom(400), gone: [[1500, 99999]] }] });

/** Two hands on one window: pinch, then pull apart. */
export const twoTrace = (seed = 7, fps = 30) =>
  makeTrace({
    seed,
    fps,
    ms: 5000,
    hands: [
      { at: path([[0, 0.62, 0.5], [1200, 0.62, 0.5], [2600, 0.7, 0.5]]), pose: pinchFrom(400) },
      { at: path([[0, 0.4, 0.5], [1200, 0.4, 0.5], [2600, 0.32, 0.5]]), pose: pinchFrom(700) },
    ],
  });

/** A creep: fine positioning at about 0.6% of the picture a second (~100 px of desk a second). */
export const creepTrace = (seed = 8, fps = 30) =>
  makeTrace({ seed, fps, ms: 8000, hands: [{ at: path([[0, 0.53, 0.5], [2000, 0.53, 0.5], [8000, 0.494, 0.5, "line"]]), pose: pinchFrom(400) }] });
