// Made-up pinch traces for hands 2, step 2.2: pinches held while the hand turns (in the picture, sideways and
// forward), with jitter and bad frames, and a relaxed hand in between. Points come from track/synthHand.ts blended
// between an open and a pinching shape (k: 0 open, 1 pinched), with world points (meters, noisier in depth) as
// MediaPipe gives them. Never anyone's real hand.
import { HandTracker } from "../../src/lib/camera/track/handTrack.ts";
import { seeded, synthHand } from "../../src/lib/camera/track/synthHand.ts";

export const ASPECT = 16 / 9;
const gauss = (rnd) => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const mix = (a, b, k) => a.map((p, i) => ({ x: p.x + (b[i].x - p.x) * k, y: p.y + (b[i].y - p.y) * k, z: p.z + (b[i].z - p.z) * k }));

/** One hand: openness k, turned by roll / yaw / pitch. */
export function pose(k, { roll = 0, yaw = 0, pitch = 0, cx = 0.5, cy = 0.5 } = {}) {
  const spec = (thumb, index) => ({ curl: [index, 0.1, 0.12, 0.15], thumb, roll, yaw, pitch, cx, cy, scale: 0.15, aspect: ASPECT, rnd: seeded(7) });
  const open = synthHand(spec("out", 0.05));
  const shut = synthHand(spec("touch", 0.45));
  return { pts: mix(open.image, shut.image, k), world: mix(open.world, shut.world, k) };
}

const ramp = (t, a, b) => Math.max(0, Math.min(1, (t - a) / Math.max(1, b - a)));

/** `turn` scales how far the hand turns (radians at most: roll 0.9, yaw 1.0, pitch 0.7). Returns
 *  { frames, holds: [[from, to]] (fingers really together), relaxed: how close a relaxed hand comes (k) }. */
export function pinchTrace({ seed = 1, fps = 30, noise = 1, turn = 1, relaxed = 0.55, ms = 24000 } = {}) {
  const rnd = seeded(seed);
  const phase = [rnd() * 6, rnd() * 6, rnd() * 6];
  // Every 4 s: relaxed, then the fingers close (150 ms), stay, and open again (150 ms).
  const holds = [];
  for (let at = 1500; at + 2400 < ms; at += 4000) holds.push([at, at + 2200]);
  const frames = [];
  const step = 1000 / fps;
  for (let n = 0; n * step <= ms; n++) {
    const t = Math.round(n * step + (rnd() - 0.5) * 8);
    if (rnd() < 0.02 && n > 5) continue;
    const s = t / 1000;
    const loose = relaxed + 0.06 * Math.sin(s * 2.3 + phase[0]);
    let k = loose;
    for (const [a, b] of holds) k += (1 - loose) * ramp(t, a - 75, a + 75) * (1 - ramp(t, b - 75, b + 75));
    const turned = { roll: 0.9 * turn * Math.sin(s * 1.9 + phase[0]), yaw: 1.0 * turn * Math.sin(s * 2.7 + phase[1]), pitch: 0.7 * turn * Math.sin(s * 1.3 + phase[2]) };
    const h = pose(k, { ...turned, cx: 0.5 + 0.03 * Math.sin(s * 0.9), cy: 0.5 });
    const bad = rnd() < 0.012 ? 6 : 1;
    // Turned hands are read worse.
    const worse = noise * bad * (1 + 0.8 * Math.abs(Math.sin(turned.yaw)));
    const pts = h.pts.map((p) => ({ x: p.x + gauss(rnd) * 0.0016 * worse, y: p.y + gauss(rnd) * 0.0026 * worse, z: p.z + gauss(rnd) * 0.004 * worse }));
    const world = h.world.map((p) => ({ x: p.x + gauss(rnd) * 0.0025 * worse, y: p.y + gauss(rnd) * 0.0025 * worse, z: p.z + gauss(rnd) * 0.005 * worse }));
    frames.push({ t, hands: [{ pts, world, side: "Right" }] });
  }
  return { frames, holds, relaxed };
}

/** Runs a trace through the hand tracker and the engine with `read(hand, now) → { pinch, held? }`. */
export function runPinch(trace, engine, read, hover) {
  const tracker = new HandTracker(undefined, ASPECT);
  const states = [];
  for (const f of trace.frames) {
    const hands = tracker.update(f.hands, f.t);
    const ins = hands.slice(0, 1).map((h) => ({ id: h.id, at: { x: 400, y: 300 }, raw: { x: 400, y: 300 }, pose: "other", palm: { x: 0.5, y: 0.5 }, hover, side: h.side, predicted: !!h.predicted, ...read(h, f.t) }));
    const out = engine.step(ins, f.t);
    states.push({ t: f.t, state: out.views[0]?.state ?? "idle" });
  }
  return states;
}

const on = (s) => s === "pinch" || s === "grab" || s === "tab" || s === "none";

/** Counts over one trace: caught pinches, false pinches, dropped holds, and the delay to notice a pinch and a let
 *  go (ms after the fingers really met / parted). */
export function score(trace, states) {
  const out = { pinches: trace.holds.length, caught: 0, false: 0, holds: 0, dropped: 0, inMs: [], outMs: [] };
  let was = false;
  for (const s of states) {
    const now = on(s.state);
    if (now && !was && !trace.holds.some(([a, b]) => s.t >= a - 120 && s.t <= b + 250)) out.false++;
    was = now;
  }
  for (const [a, b] of trace.holds) {
    const inside = states.filter((s) => s.t >= a - 120 && s.t <= b);
    const first = inside.find((s) => on(s.state));
    if (!first) continue;
    out.caught++;
    out.inMs.push(first.t - a);
    out.holds++;
    if (inside.some((s) => s.t > first.t && s.t < b - 80 && !on(s.state))) out.dropped++;
    const gone = states.find((s) => s.t >= b - 80 && !on(s.state));
    if (gone) out.outMs.push(gone.t - b);
  }
  return out;
}
