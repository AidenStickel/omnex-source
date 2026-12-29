// Hands at 60 frames a second (owner, 2026-12-29: "Yes, add 60 fps"): the governor that drops to 30 by itself and
// tries 60 again later, and the time-based pieces that must feel the same at 30 and 60 fps: the pointer's smoothing
// and acceleration, the pinch filter, the hand speed estimate. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { BUDGET_MS, DROP_AFTER_MS, FpsGovernor, fpsLine, fpsNote, FPS_HIGH, FPS_LOW, RETRY_MAX_MS, RETRY_MS, SETTLE_MS, hsFpsCap, setHsFpsCap } from "../../src/lib/camera/handscreen/fps60.ts";
import { accelGain, Pointer, REF_FRAME_MS, timedGain } from "../../src/lib/camera/mouse/pointer.ts";
import { PinchFilter } from "../../src/lib/camera/handscreen/pinch.ts";
import { Speeds } from "../../src/lib/camera/handscreen/sticky.ts";
import { HANDS_MODE } from "../../src/lib/camera/handscreen/speed.ts";
import { Meter } from "../../src/lib/camera/handscreen/meter.ts";

/** Runs the governor at `fps` checks a second from `t0` for `ms`, with each check taking `checkMs` and the camera
 *  giving `camFps`; returns the outputs that changed something and the last one. */
function run(g, { t0 = 0, ms, fps = 60, checkMs = 10, camFps = 60, wantHigh = true }) {
  const changes = [];
  let last = null;
  for (let t = t0; t < t0 + ms; t += 1000 / fps) {
    last = g.update({ now: t, wantHigh, camFps, checkMs });
    if (last.changed) changes.push({ t, ...last });
  }
  return { changes, last, end: t0 + ms };
}

test("60 fps stays while tracking keeps up and the camera gives 60", () => {
  const g = new FpsGovernor();
  const r = run(g, { ms: 20_000, checkMs: 12, camFps: 59.9 });
  assert.equal(r.changes.length, 0);
  assert.equal(r.last.cap, FPS_HIGH);
  assert.ok(BUDGET_MS > 16.6 && BUDGET_MS < 19);
});

test("a camera asked for 30 means 30, and asking for 60 again goes straight back", () => {
  const g = new FpsGovernor();
  assert.equal(run(g, { ms: 1000, fps: 30, wantHigh: false }).last.cap, FPS_LOW);
  const r = run(g, { t0: 1000, ms: 100, wantHigh: true });
  assert.equal(r.changes[0].changed, "up");
  assert.equal(r.last.cap, FPS_HIGH);
});

test("slow checks for 3 seconds drop it to 30, it says why, and it retries after a minute", () => {
  const g = new FpsGovernor();
  // Checks of 25 ms can't fit a 16.7 ms frame.
  const r = run(g, { ms: SETTLE_MS + DROP_AFTER_MS + 500, checkMs: 25 });
  assert.equal(r.changes.length, 1);
  const d = r.changes[0];
  assert.equal(d.changed, "down");
  assert.equal(d.why, "slow");
  assert.ok(d.t >= SETTLE_MS + DROP_AFTER_MS - 100, `not before 3 s of slow checks (${d.t})`);
  assert.equal(fpsNote(d, d.t), "Hands: down to 30 fps, tracking can't keep up at 60. I'll try 60 again in 1 minute.");
  // At 30 until the retry.
  const wait = run(g, { t0: r.end, ms: RETRY_MS - 5000, fps: 30, checkMs: 25 });
  assert.equal(wait.changes.length, 0);
  assert.equal(wait.last.cap, FPS_LOW);
  const up = run(g, { t0: d.t + RETRY_MS, ms: 200, checkMs: 25 });
  assert.equal(up.changes[0].changed, "up");
  assert.equal(fpsNote(up.changes[0], 0), "Hands: trying 60 fps again.");
});

test("a retry that fails again waits twice as long, up to 10 minutes", () => {
  const g = new FpsGovernor();
  let t = 0;
  const waits = [];
  for (let i = 0; i < 6; i++) {
    const r = run(g, { t0: t, ms: SETTLE_MS + DROP_AFTER_MS + 1000, checkMs: 30 });
    const d = r.changes.find((c) => c.changed === "down");
    assert.ok(d, `drop ${i}`);
    waits.push(Math.round(d.retryAt - d.t));
    t = d.retryAt;
    run(g, { t0: t, ms: 50, checkMs: 30 });
  }
  assert.deepEqual(waits, [RETRY_MS, RETRY_MS * 2, RETRY_MS * 4, RETRY_MS * 8, RETRY_MAX_MS, RETRY_MAX_MS]);
});

test("a camera that really gives about 30 (low light) drops it to 30 and says so", () => {
  const g = new FpsGovernor();
  const r = run(g, { ms: SETTLE_MS + DROP_AFTER_MS + 500, checkMs: 8, camFps: 30 });
  assert.equal(r.changes[0]?.why, "camera");
  assert.match(fpsNote(r.changes[0], r.changes[0].t), /the camera is giving about 30 frames a second \(often low light\)/);
  // A short dip doesn't.
  const h = new FpsGovernor();
  run(h, { ms: SETTLE_MS + 500, camFps: 60 });
  const dip = run(h, { t0: SETTLE_MS + 500, ms: 1500, camFps: 30 });
  const back = run(h, { t0: SETTLE_MS + 2000, ms: 5000, camFps: 60 });
  assert.equal(dip.changes.length + back.changes.length, 0);
  assert.equal(fpsLine(58.6, 57.2, 60), "camera 59 fps · tracking 57 a second (up to 60)");
  assert.equal(fpsLine(0, 0, 30), "camera fps not known yet · tracking 0 a second (up to 30)");
  setHsFpsCap(30);
  assert.equal(hsFpsCap(), 30);
  setHsFpsCap(60);
  assert.deepEqual(HANDS_MODE, { width: 1280, height: 720, fps: 60 });
});

test("the meter counts the camera's real frames a second", () => {
  const m = new Meter(0);
  assert.equal(m.camFpsNow(), 0, "not known yet");
  for (let i = 0; i < 180; i++) m.cameraFrame(i * (1000 / 60), i);
  assert.ok(Math.abs(m.camFpsNow() - 60) < 0.6, String(m.camFpsNow()));
  const m30 = new Meter(0);
  for (let i = 0; i < 90; i++) m30.cameraFrame(i * (1000 / 30), i);
  assert.ok(Math.abs(m30.camFpsNow() - 30) < 0.6);
});

/** A hand moving at `v` screen-units a second (picture units map 1:1 with this box), sampled at `fps`. */
function trace(fps, { accel = 1, smoothing = 0.5, v = 0.08, ms = 1500 } = {}) {
  const p = new Pointer({ speed: 1, smoothing, accel, deadZone: 0 });
  const box = { x0: 0, y0: 0, x1: 1, y1: 1 };
  const out = new Map();
  for (let t = 0; t <= ms + 1e-6; t += 1000 / fps) {
    const r = p.update({ x: 0.3 + (v * t) / 1000, y: 0.5 }, box, t);
    if (r) out.set(Math.round(t), r.x);
  }
  return out;
}

test("the pointer feels the same at 30 and 60 fps (smoothing and acceleration are timed)", () => {
  assert.equal(timedGain(0.005, 1, REF_FRAME_MS), accelGain(0.005, 1), "one 30 fps frame: the tuned curve as before");
  // Half the frame time: the same step reads as twice as big for the curve, and covers less of the way per frame.
  assert.ok(timedGain(0.005, 1, REF_FRAME_MS / 2) < accelGain(0.01, 1));
  assert.equal(timedGain(0.05, 1, REF_FRAME_MS / 2), 1, "a big step goes all the way at any rate");
  for (const accel of [0, 1, 2]) {
    const a = trace(30, { accel });
    const b = trace(60, { accel });
    for (const t of [500, 1000, 1500]) {
      const x30 = a.get(t);
      const x60 = b.get(t);
      assert.ok(x30 !== undefined && x60 !== undefined, `${t} ms sampled`);
      const travel = x30 - 0.3;
      assert.ok(Math.abs(x60 - x30) < Math.max(0.002, travel * 0.2), `accel ${accel} at ${t} ms: 30 fps ${x30.toFixed(4)}, 60 fps ${x60.toFixed(4)}`);
    }
  }
});

/** How long the cursor takes to cover 90% of a small move (the precise, slow part of the acceleration curve). */
function settleMs(fps, accel, jump) {
  const p = new Pointer({ speed: 1, smoothing: 0, accel, deadZone: 0 });
  const box = { x0: 0, y0: 0, x1: 1, y1: 1 };
  let t = 0;
  for (; t < 500; t += 1000 / fps) p.update({ x: 0.3, y: 0.5 }, box, t);
  const t0 = t;
  for (; t < 3000; t += 1000 / fps) {
    const r = p.update({ x: 0.3 + jump, y: 0.5 }, box, t);
    if (r && r.x - 0.3 >= jump * 0.9) return t - t0;
  }
  return Infinity;
}

test("a small precise move settles in the same time at 30 and 60 fps", () => {
  // Measured before the fix (per-frame curve): 60 fps settled in about 283 ms where 30 fps took 400-500 ms.
  for (const accel of [1, 2])
    for (const jump of [0.004, 0.01]) {
      const a = settleMs(30, accel, jump);
      const b = settleMs(60, accel, jump);
      assert.ok(Math.abs(b - a) <= a * 0.25, `accel ${accel}, move ${jump}: 30 fps ${Math.round(a)} ms, 60 fps ${Math.round(b)} ms`);
    }
});

test("the pinch filter takes the same time at 30 and 60 fps and still ignores bad frames", () => {
  // Pinched (0.1) with one bad open reading (0.9) at 30 fps, or two bad readings in a row at 60 fps (the same 33 ms).
  const f30 = new PinchFilter();
  const r30 = [0.1, 0.1, 0.1, 0.9, 0.1, 0.1].map((v, i) => f30.update(1, v, i * 33.3));
  assert.ok(r30.every((v) => v < 0.5), `30 fps: ${r30}`);
  const f60 = new PinchFilter();
  const r60 = [0.1, 0.1, 0.1, 0.1, 0.1, 0.9, 0.9, 0.1, 0.1, 0.1].map((v, i) => f60.update(1, v, i * 16.7));
  assert.ok(r60.every((v) => v < 0.5), `60 fps: ${r60}`);
  // A real release shows up about as fast in time at both rates (within one 30 fps frame).
  const opensAt = (fps) => {
    const f = new PinchFilter();
    const dt = 1000 / fps;
    for (let i = 0; i < 10; i++) f.update(1, 0.1, i * dt);
    for (let i = 10; i < 30; i++) if (f.update(1, 0.9, i * dt) > 0.5) return (i - 10) * dt;
    return Infinity;
  };
  assert.ok(Math.abs(opensAt(30) - opensAt(60)) <= 34, `${opensAt(30)} ms vs ${opensAt(60)} ms`);
});

test("the hand speed estimate is in pixels a second at any frame rate", () => {
  for (const fps of [30, 60]) {
    const s = new Speeds();
    let v = 0;
    for (let i = 0; i <= fps; i++) v = s.update(1, { x: (i * 300) / fps, y: 0 }, (i * 1000) / fps);
    assert.ok(Math.abs(v - 300) < 10, `${fps} fps: ${v}`);
  }
});
