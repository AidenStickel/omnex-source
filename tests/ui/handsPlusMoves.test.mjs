// Hands on update, answer 6: your own hand moves and the library (handsplus/moves.ts), on made-up paths.
// Run: node --test tests/ui/handsPlusMoves.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkTakes, decodeMoves, fromLibrary, LIBRARY, matchMove, moveId, normalize, PathCutter, resample, thresholdOf } from "../../src/lib/camera/handsplus/moves.ts";
import { seeded } from "../../src/lib/camera/track/synthHand.ts";
import { times } from "../fixtures/hands-plus.mjs";

const jitter = (p, seed, k = 0.03) => {
  const r = seeded(seed);
  return p.map((q) => ({ x: q.x + (r() - 0.5) * k, y: q.y + (r() - 0.5) * k }));
};
const place = (p, s, dx, dy) => p.map((q) => ({ x: q.x * s + dx, y: q.y * s + dy }));

test("resample and normalize: 32 points, centered, size 1", () => {
  const r = resample([{ x: 0, y: 0 }, { x: 10, y: 0 }]);
  assert.equal(r.length, 32);
  assert.ok(Math.abs(r[31].x - 10) < 1e-9 && Math.abs(r[16].x - 10 * (16 / 31)) < 1e-6);
  const n = normalize([{ x: 5, y: 5 }, { x: 7, y: 9 }]);
  assert.ok(Math.abs(n.reduce((s, q) => s + q.x, 0)) < 1e-9);
  assert.ok(Math.abs(Math.max(...n.map((q) => q.y)) - Math.min(...n.map((q) => q.y)) - 1) < 1e-9);
});

test("every library move finds itself drawn anywhere, any size, a bit shaky; nothing else does", () => {
  const all = [];
  for (const l of LIBRARY) all.push(fromLibrary(l.lib, all, "rock"));
  for (const [i, l] of LIBRARY.entries())
    for (const seed of [1, 2, 3]) {
      const drawn = jitter(place(l.path, 2 + seed, seed * 3, -seed), seed);
      const m = matchMove(drawn, "rock", all);
      assert.equal(m?.id, all[i].id, `${l.name} (seed ${seed}) read as ${m?.id}`);
    }
  // A plain line or a scribble is none of them.
  assert.equal(matchMove([{ x: 0, y: 0 }, { x: 1, y: 0.02 }], "rock", all), null);
  assert.equal(matchMove(jitter(Array.from({ length: 40 }, (_, i) => ({ x: Math.sin(i * 2.7), y: Math.cos(i * 1.3) })), 9, 0.4), "rock", all), null);
});

test("circles clockwise and counterclockwise are told apart; the shape must match", () => {
  const cw = fromLibrary("circleCw", [], "rock");
  const ccw = fromLibrary("circleCcw", [cw], "rock");
  const circle = (dir) => Array.from({ length: 30 }, (_, i) => ({ x: Math.cos(-Math.PI / 2 + (dir * i * 2 * Math.PI) / 29), y: Math.sin(-Math.PI / 2 + (dir * i * 2 * Math.PI) / 29) }));
  assert.equal(matchMove(circle(1), "rock", [cw, ccw])?.id, cw.id);
  assert.equal(matchMove(circle(-1), "rock", [cw, ccw])?.id, ccw.id);
  assert.equal(matchMove(circle(1), "palm", [cw, ccw]), null, "drawn with another shape");
  assert.equal(matchMove(circle(1), "palm", [{ ...cw, pose: "any" }])?.id, cw.id);
});

test("recording: three alike takes are enough, unlike ones are refused; ids are unique", () => {
  const z = LIBRARY.find((l) => l.lib === "zed").path;
  const takes = [1, 2, 3].map((s) => normalize(jitter(z, s)));
  assert.equal(checkTakes(takes.slice(0, 2)), "Show it 1 more time.");
  assert.equal(checkTakes(takes), "");
  assert.ok(thresholdOf({ takes }) <= 0.22);
  const mixed = [normalize(z), normalize(LIBRARY[0].path), normalize(LIBRARY[4].path)];
  assert.match(checkTakes(mixed), /didn't look alike/);
  assert.equal(moveId("Big circle!", []), "big-circle");
  assert.equal(moveId("Big circle", [{ id: "big-circle" }]), "big-circle-2");
});

test("saved moves are checked when read back", () => {
  const ok = fromLibrary("check", [], "rock", 5);
  const list = decodeMoves([ok, { id: "BAD ID", name: "x", takes: [] }, { ...ok, id: "short", takes: [[{ x: 0, y: 0 }]] }, "junk"]);
  assert.deepEqual(list.map((m) => m.id), [ok.id]);
  assert.equal(list[0].takes.length, 3);
});

for (const fps of [30, 60]) {
  test(`the path cutter: a stroke between two pauses comes out once, mirrored back (${fps} fps)`, () => {
    const c = new PathCutter();
    const out = [];
    const ts = times(fps, 2000);
    for (const t of ts) {
      // Still for 400 ms, a 600 ms stroke to the picture's left (your right), still again.
      const k = Math.max(0, Math.min(1, (t - 400) / 600));
      const r = c.update("rock", { x: 0.6 - 0.3 * k, y: 0.5 + 0.1 * Math.sin(k * Math.PI) }, 0.15, t);
      if (r) out.push(r);
    }
    assert.equal(out.length, 1);
    assert.equal(out[0].pose, "rock");
    assert.ok(out[0].path[out[0].path.length - 1].x > out[0].path[0].x, "your right is +x after the mirror is undone");
    const tiny = new PathCutter();
    let n = 0;
    for (const t of ts) n += tiny.update("rock", { x: 0.5 + 0.01 * Math.sin(t / 50), y: 0.5 }, 0.15, t) ? 1 : 0;
    assert.equal(n, 0, "a shaky still hand draws nothing");
  });
}

import { MoveRecorder } from "../../src/lib/camera/handsplus/recorder.ts";
test("recording: takes, then a check that must be recognized before saving", () => {
  const r = new MoveRecorder();
  let t = 0;
  // One stroke: still 300 ms, a V drawn over 600 ms (as you see it), still 400 ms; the picture mirrors x.
  const stroke = (shift = 0) => {
    for (let ms = 0; ms <= 1300; ms += 33, t += 33) {
      const k = Math.max(0, Math.min(1, (ms - 300) / 600));
      r.update("rock", { x: 0.65 - 0.3 * k + shift, y: 0.4 + 0.25 * (k < 0.5 ? k * 2 : 2 - k * 2) }, 0.15, t);
    }
  };
  stroke();
  stroke(0.02);
  assert.equal(r.takes.length, 2);
  assert.equal(r.startCheck(), false, "two takes are not enough");
  stroke(-0.02);
  assert.equal(r.problem, "");
  assert.equal(r.pose, "rock");
  assert.ok(r.startCheck());
  stroke(0.01);
  assert.equal(r.phase, "passed");
  assert.equal(r.draft("v", "V").takes.length, 3);
});
