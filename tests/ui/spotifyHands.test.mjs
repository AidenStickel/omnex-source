// Spotify with your hands (owner's answer 6): a middle-finger pinch turned like a knob steps the volume every 15°;
// the index pinch (hands on screen's grab) never turns it; an open hand flicked sideways skips (to your right =
// next, the picture mirrors you), with a pause after each flick. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { FLICK_COOL_MS, HandMusic, rollOf, STEP_RAD } from "../../src/lib/spotify/handsGest.ts";

const base = { turnPinch: false, grab: false, open: false, angle: 0, x: null };

test("pinch and turn: a volume step every 15°, both ways", () => {
  const m = new HandMusic();
  assert.equal(m.step({ ...base, now: 0, turnPinch: true, angle: 0 }), null, "the pinch sets the start");
  assert.equal(m.step({ ...base, now: 30, turnPinch: true, angle: STEP_RAD * 0.5 }), null);
  assert.deepEqual(m.step({ ...base, now: 60, turnPinch: true, angle: STEP_RAD * 1.2 }), { kind: "volume", steps: 1 });
  assert.deepEqual(m.step({ ...base, now: 90, turnPinch: true, angle: STEP_RAD * 3.1 }), { kind: "volume", steps: 2 });
  assert.deepEqual(m.step({ ...base, now: 120, turnPinch: true, angle: STEP_RAD * 0.9 }), { kind: "volume", steps: -2 });
  assert.equal(m.step({ ...base, now: 150 }), null, "let go");
  assert.equal(m.step({ ...base, now: 180, turnPinch: true, angle: 2 }), null, "a new pinch starts fresh");
});

test("the knob wraps around and never runs while grabbing a window", () => {
  const m = new HandMusic();
  m.step({ ...base, now: 0, turnPinch: true, angle: Math.PI - 0.05 });
  assert.deepEqual(m.step({ ...base, now: 20, turnPinch: true, angle: -Math.PI + 0.25 }), { kind: "volume", steps: 1 }, "across ±180°");
  const g = new HandMusic();
  g.step({ ...base, now: 0, turnPinch: true, grab: true, angle: 0 });
  assert.equal(g.step({ ...base, now: 20, turnPinch: true, grab: true, angle: 1 }), null, "the index pinch is hands on screen's grab");
});

test("flick to skip, then a pause", () => {
  const m = new HandMusic();
  const open = (now, x) => m.step({ ...base, now, open: true, x });
  assert.equal(open(0, 0.6), null);
  assert.equal(open(80, 0.55), null);
  assert.deepEqual(open(160, 0.4), { kind: "skip", dir: "next" }, "toward your right (the picture's left)");
  assert.equal(open(200, 0.7), null);
  assert.equal(open(260, 0.95), null, "cooling down");
  const t = 160 + FLICK_COOL_MS + 10;
  open(t, 0.3);
  assert.deepEqual(open(t + 100, 0.5), { kind: "skip", dir: "previous" });
  const slow = new HandMusic();
  slow.step({ ...base, now: 0, open: true, x: 0.6 });
  assert.equal(slow.step({ ...base, now: 600, open: true, x: 0.3 }), null, "a slow move isn't a flick");
  const fist = new HandMusic();
  fist.step({ ...base, now: 0, x: 0.6 });
  assert.equal(fist.step({ ...base, now: 100, x: 0.3 }), null, "only an open hand flicks");
});

test("the hand's roll from its points", () => {
  const pts = Array.from({ length: 21 }, () => ({ x: 0, y: 0 }));
  pts[5] = { x: 0.4, y: 0.5 };
  pts[17] = { x: 0.5, y: 0.5 };
  assert.equal(rollOf(pts), 0);
  pts[17] = { x: 0.4, y: 0.6 };
  assert.ok(Math.abs(rollOf(pts) - Math.PI / 2) < 1e-9);
});
