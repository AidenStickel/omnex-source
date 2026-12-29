// Made-up click traces for the hands on update (never anyone's real hand): quick taps of different depths, taps made
// while the hand sweeps across, at the picture's edge, and right as a lost hand comes back. Hands come from the pinch
// fixture's open-to-pinched blend (k: 0 open … 1 fingers together), with jitter like a camera's.
import { seeded } from "../../src/lib/camera/track/synthHand.ts";
import { pose } from "./hands-pinch.mjs";

const gauss = (rnd) => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
const ramp = (t, a, b) => Math.max(0, Math.min(1, (t - a) / Math.max(1, b - a)));

/** One quick tap's openness at time t: closes over 70 ms to `depth`, stays 120 ms, opens over 70 ms. */
const tapK = (t, at, depth, rest) => rest + (depth - rest) * ramp(t, at - 70, at) * (1 - ramp(t, at + 120, at + 190));

function frame(rnd, k, o, noise) {
  const h = pose(k, o);
  const n = (s) => gauss(rnd) * s * noise;
  const pts = h.pts.map((p) => ({ x: p.x + n(0.0016), y: p.y + n(0.0026), z: p.z + n(0.004) }));
  pts.world = h.world.map((p) => ({ x: p.x + n(0.0025), y: p.y + n(0.0025), z: p.z + n(0.005) }));
  return pts;
}

/** Taps every 1.2 s at `depths` (cycled), the hand nearly still. { frames: [{t, hand|null, cx}], taps: [t] } */
export function tapTrace({ seed = 1, fps = 30, depths = [1], rest = 0.5, noise = 1, ms = 14400 } = {}) {
  const rnd = seeded(seed);
  const taps = [];
  for (let at = 800, i = 0; at + 500 < ms; at += 1200, i++) taps.push({ at, depth: depths[i % depths.length] });
  const frames = [];
  for (let n = 0; (n * 1000) / fps <= ms; n++) {
    const t = Math.round((n * 1000) / fps);
    let k = rest + 0.04 * Math.sin(t / 700);
    for (const p of taps) if (Math.abs(t - p.at) < 300) k = tapK(t, p.at, p.depth, k);
    const cx = 0.5 + 0.01 * Math.sin(t / 900);
    frames.push({ t, cx, hand: frame(rnd, k, { cx, cy: 0.5 }, noise) });
  }
  return { frames, taps: taps.map((p) => p.at) };
}

/** Things that must NOT click: full taps while the hand sweeps fast (`speed` picture widths a second), taps at the
 *  picture's edge, and a pinched hand coming back after vanishing for 400 ms (opening as it returns). */
export function accidentTrace({ seed = 1, fps = 30, kind = "sweep", speed = 0.9, noise = 1, ms = 12000 } = {}) {
  const rnd = seeded(seed);
  const frames = [];
  const events = [];
  for (let at = 1000; at + 1200 < ms; at += 2000) events.push(at);
  for (let n = 0; (n * 1000) / fps <= ms; n++) {
    const t = Math.round((n * 1000) / fps);
    let k = 0.5;
    let cx = 0.5;
    let gone = false;
    for (const at of events) {
      if (kind === "sweep" && Math.abs(t - at) < 500) {
        cx = 0.5 + speed * ((t - at) / 1000);
        k = tapK(t, at, 1, 0.5);
      }
      if (kind === "edge" && Math.abs(t - at) < 500) {
        cx = 0.03;
        k = tapK(t, at, 1, 0.5);
      }
      if (kind === "return") {
        if (t >= at - 400 && t < at) gone = true;
        if (t >= at && t < at + 120) k = 1;
        else if (t >= at + 120 && t < at + 220) k = 1 - (t - at - 120) / 100;
      }
    }
    frames.push({ t, cx, hand: gone ? null : frame(rnd, k, { cx, cy: 0.5 }, noise) });
  }
  return { frames, events };
}
