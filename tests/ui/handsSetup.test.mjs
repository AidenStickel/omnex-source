// Hands 2, step 2.1: the 30-second personal setup with made-up traces: the pinch points and reach it sets, its safe
// limits, saving on this computer, and the voice phrases. Run: node --test tests/ui/handsSetup.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_ENGINE, HandScreenEngine } from "../../src/lib/camera/handscreen/engine.ts";
import { FOUR_DESK, rawPx } from "../../src/lib/camera/handscreen/geo.ts";
import { readPinch } from "../../src/lib/camera/handscreen/pinch.ts";
import { clearPersonal, HandSetup, LIMITS, loadPersonal, pinchPoints, savePersonal, SETUP_STEPS } from "../../src/lib/camera/handscreen/setup.ts";
import { DEFAULT_BOX } from "../../src/lib/camera/mouse/mouseCfg.ts";
import { matchCommand } from "../../src/lib/voice/commands.ts";
import { installCameraVoice } from "../../src/lib/voice/cameraCommands.ts";
import { PinchFilter } from "../../src/lib/camera/handscreen/pinch.ts";
import { ASPECT, pinchTrace, pose, runPinch } from "../fixtures/hands-pinch.mjs";

const BASE = DEFAULT_BOX.finger;
const reading = (k) => {
  const h = pose(k);
  return readPinch(Object.assign(h.pts, { world: h.world }), ASPECT);
};

/** Runs a whole setup at 30 checks a second: k(step, t) → how closed the hand is, at(step, t) → where it is. */
function run({ k, at = () => ({ x: 0.5, y: 0.5 }), seen = () => true, old = null }) {
  const s = new HandSetup(BASE, old);
  let t = 0;
  for (;;) {
    let into = t;
    let step = 0;
    while (step < SETUP_STEPS.length && into >= SETUP_STEPS[step].ms) into -= SETUP_STEPS[step++].ms;
    const r = s.update(step < 3 && seen(step) ? { pinch: reading(k(step, into)), at: at(step, into) } : null, t);
    if (r.result !== undefined) return { ...r, ms: t };
    t += 33;
  }
}
/** A loose pinch: the fingers stop a little short of each other. */
const loose = (step, t) => (step === 0 ? 0.05 : step === 1 ? (t % 1600 < 800 ? 0.84 : 0.1) : 0.84);
const sweep = (step, t) => (step === 2 ? { x: 0.5 + 0.18 * Math.sin(t / 700), y: 0.5 + 0.12 * Math.cos(t / 1100) } : { x: 0.5, y: 0.5 });

test("setup: 30 seconds give this person's pinch points and reach", () => {
  const r = run({ k: loose, at: sweep });
  assert.ok(r.ms >= 30000 && r.ms < 30100);
  const p = r.result;
  assert.ok(p.closeAt > reading(0.84) && p.closeAt <= LIMITS.closeMax, `${p.closeAt} vs pinch ${reading(0.84)}`);
  assert.ok(p.openAt >= p.closeAt + LIMITS.gapMin - 0.001 && p.openAt <= LIMITS.openMax && p.openAt < reading(0.1), `${p.openAt}`);
  // Comfortable reach → the whole desk, mirrored like the standard box.
  const left = rawPx({ x: p.box.x0, y: p.box.y0 }, p.box, 1, FOUR_DESK);
  const right = rawPx({ x: p.box.x1, y: p.box.y1 }, p.box, 1, FOUR_DESK);
  assert.deepEqual([left, right], [{ x: -1920, y: 0 }, { x: 5759, y: 1079 }]);
  assert.ok(p.box.x0 > p.box.x1 && p.box.x0 - p.box.x1 > 0.3 && p.box.x0 - p.box.x1 < 0.37);
});

test("setup: this person's loose pinch, missed with the standard points, is caught after setup", () => {
  const p = run({ k: loose, at: sweep }).result;
  const pinch = reading(0.79);
  const grabs = (cfg) => {
    const e = new HandScreenEngine(FOUR_DESK, cfg);
    const WIN = { id: 7, x: 0, y: 0, w: 800, h: 600, title: "n", unsaved: false, browser: false, max: false };
    let n = 0;
    for (let t = 0; t < 700; t += 33) n += e.step([{ id: 1, at: { x: 9, y: 9 }, raw: { x: 9, y: 9 }, pinch, pose: "other", palm: { x: 0.5, y: 0.5 }, hover: WIN }], t).ops.filter((o) => o.op === "grab").length;
    return n;
  };
  assert.equal(grabs(DEFAULT_ENGINE), 0, `reading ${pinch}`);
  assert.equal(grabs({ ...DEFAULT_ENGINE, closeAt: p.closeAt, openAt: p.openAt }), 1);
});

test("setup: a spread hand in step 1 doesn't make letting go hard (relaxed-hand replays)", () => {
  const WIN = { id: 7, x: 0, y: 100, w: 800, h: 600, title: "n", unsaved: false, browser: false, max: false };
  // Step 1 spread wide, between pinches only relaxed, as people do.
  const p = run({ k: (step, t) => (step === 0 ? 0 : step === 1 ? (t % 1600 < 800 ? 1 : 0.55) : 0.55), at: sweep }).result;
  assert.ok(p.openAt <= LIMITS.openMax && p.openAt < reading(0.55), `${p.openAt} vs relaxed ${reading(0.55)}`);
  const stuck = (cfg) => {
    let n = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const tr = pinchTrace({ seed, turn: 0, relaxed: 0.55 });
      const f = new PinchFilter();
      const states = runPinch(tr, new HandScreenEngine(FOUR_DESK, cfg), (h, t) => ({ pinch: f.update(h.id, readPinch(h, ASPECT), t) }), WIN);
      for (const [, b] of tr.holds) {
        const later = states.filter((s) => s.t > b + 600 && s.t < b + 1500);
        if (later.length && later.every((s) => s.state === "grab")) n++;
      }
    }
    return n;
  };
  assert.equal(stuck({ ...DEFAULT_ENGINE, closeAt: p.closeAt, openAt: p.openAt }), 0);
});

test("setup: a bad run can't make pinching impossible; what failed stays as it was", () => {
  // Never opened the hand, never pinched, or no hand at all: the pinch isn't touched.
  for (const k of [() => 1, () => 0.05, () => 0.6]) assert.equal(run({ k }).result, null);
  assert.equal(run({ k: loose, at: sweep, seen: () => false }).result, null);
  const old = { closeAt: 0.3, openAt: 0.5, at: 1 };
  assert.equal(run({ k: () => 0.05, at: sweep, old }).result.closeAt, 0.3);
  assert.equal(run({ k: loose, old }).result.box, undefined, "a hand that didn't move sets no reach");
  // Whatever the readings, the points are within the limits.
  for (let o = 0; o <= 1.5; o += 0.05)
    for (let p = 0; p <= 1; p += 0.02) {
      const r = pinchPoints(Array(30).fill(o), [...Array(30).fill(p), ...Array(30).fill(o * 0.8)]);
      if (r) assert.ok(r.closeAt >= LIMITS.closeMin && r.closeAt <= LIMITS.closeMax && r.openAt - r.closeAt >= LIMITS.gapMin - 0.001 && r.openAt <= LIMITS.openMax && r.openAt < o && r.closeAt > p, `${o} ${p} ${JSON.stringify(r)}`);
    }
});

test("setup: saved on this computer, redone and reset; broken or unsafe values are ignored", () => {
  const m = new Map();
  const store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
  assert.equal(loadPersonal(store), null);
  const p = run({ k: loose, at: sweep }).result;
  savePersonal(p, store);
  assert.deepEqual(loadPersonal(store), p);
  clearPersonal(store);
  assert.equal(loadPersonal(store), null);
  for (const bad of ["x", "5", '{"closeAt":0.02,"openAt":0.03}', '{"closeAt":0.3,"openAt":2}', '{"box":{"x0":0.5,"y0":0.5,"x1":0.51,"y1":0.9}}']) {
    store.setItem("omnex.camera.handScreen.personal", bad);
    assert.equal(loadPersonal(store), null, bad);
  }
});

test("setup: voice phrases", () => {
  installCameraVoice();
  for (const s of ["set up my hands", "setup my hands", "crt bot set up my hands again"]) assert.deepEqual(matchCommand(s)?.args, { op: "hands", arg: "setup" }, s);
  assert.deepEqual(matchCommand("reset my hands")?.args, { op: "hands", arg: "reset" });
  assert.deepEqual(matchCommand("calibrate my hands")?.args, { op: "calibrate", arg: "hands" });
});
