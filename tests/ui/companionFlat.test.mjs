// Owner, 2026-12-26: "i don't want it to bounce around like this, i want it to walk around flat" (and "he's
// sideways, i don't want that"). Wandering walkers stay on the floor; walking doesn't bob; listening, thinking and
// being petted don't tilt the body.
import test from "node:test";
import assert from "node:assert/strict";
import { newRoam, roamStep } from "../../src/lib/companion/roam.ts";
import { CHARACTERS } from "../../src/lib/companion/characters.ts";
import { bodyFor } from "../../src/lib/companion/common.ts";

const area = { left: 0, top: 0, right: 1920, bottom: 1040 };
const edges = [{ x0: 200, x1: 1200, y: 400 }, { x0: 900, x1: 1700, y: 700 }];
const ctx = (over = {}) => ({ mode: "wander", floats: false, speed: 120, area, edges, cursor: null, wantMove: true, dt: 1 / 30, rng: Math.random, halfW: 40, height: 90, hold: false, ...over });

test("wandering on foot never leaves the floor, even with windows around", () => {
  const st = newRoam(500, area.bottom);
  for (let i = 0; i < 3000; i++) {
    roamStep(st, ctx());
    assert.equal(Math.round(st.y), area.bottom, `frame ${i}: y=${st.y}`);
  }
});

test("one left on a window top in wander mode walks down to the floor and stays there", () => {
  const st = newRoam(600, 400);
  st.edge = edges[0];
  for (let i = 0; i < 300; i++) roamStep(st, ctx());
  assert.equal(Math.round(st.y), area.bottom);
});

test("'Sit on window edges' still perches on windows", () => {
  const st = newRoam(600, area.bottom);
  let up = false;
  for (let i = 0; i < 6000 && !up; i++) {
    roamStep(st, ctx({ mode: "edges" }));
    if (st.y < area.bottom - 50) up = true;
  }
  assert.ok(up);
});

test("walking keeps the body level: no bob, no tilt", () => {
  const crt = CHARACTERS.crt;
  const ys = new Set();
  for (let t = 0; t < 880; t += 20) {
    const pose = crt.rig({ state: "moving", t, clock: t, facing: 1, look: { x: 1, y: 0 }, level: 0, vx: 120, gesture: null, gestureT: -1 });
    ys.add(pose.body.dy);
    assert.equal(pose.body.rot ?? 0, 0);
    const head = pose.layers.find((l) => /screen|head/i.test(l.id ?? ""));
    if (head) ys.add(`h${head.y}`);
  }
  assert.ok([...ys].filter((v) => String(v).startsWith("h")).length <= 1, `head moved: ${[...ys]}`);
});

test("listening, thinking and being petted don't tilt the body", () => {
  for (const state of ["listening", "thinking", "pet"]) {
    for (let t = 0; t < 3000; t += 100) {
      const b = bodyFor({ state, t, clock: t, facing: 1, look: { x: 1, y: 0 }, level: 0.5, vx: 0, gesture: null, gestureT: -1 }, false, () => 2000, 40);
      assert.equal(b.rot, 0, `${state} at ${t}`);
    }
  }
});
