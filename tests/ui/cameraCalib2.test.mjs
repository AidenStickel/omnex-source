// Camera calibration step runners without a camera: each waits to see you, holds or watches a window, and ends with
// a sample the section's apply understands. Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { Count2Runner, FaceRunner, GameRunner, GestureRunner, HeadRunner, mode, PenRunner, PoseRunner, SceneRunner, SignRunner, spread } from "../../src/lib/camera/calib/runners.ts";
import { gameTargets } from "../../src/lib/camera/calib/steps.ts";
import { seeded, synthHand } from "../../src/lib/camera/track/synthHand.ts";

const hand = (curl, thumb = "tucked", seed = 1) => {
  const h = synthHand({ curl, thumb, rnd: seeded(seed) });
  return Object.assign(h.image, { world: h.world });
};
const PALM = [0.05, 0.05, 0.05, 0.05];
const FIST = [0.95, 0.95, 0.95, 0.95];
const live = (o = {}) => ({ hands: [], scores: null, head: null, scene: null, gesture: null, body: null, ...o });
const opts = { holdMs: 1000, waitMs: 3000, samples: 4, read: (h) => (h[8].y < h[5].y ? { sign: "palm", count: 5 } : { sign: "fist", count: 0 }) };
const run = (r, frames) => {
  let last;
  for (const [l, t] of frames) {
    last = r.frame(l, t);
    if (last.status === "done") break;
  }
  return last;
};

test("helpers: spread over the settled part, the most common answer", () => {
  assert.deepEqual(spread([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 3), [3, 6, 10]);
  assert.deepEqual(spread([1, 2], 5), [1, 2]);
  assert.equal(mode(["a", "b", "a"]), "a");
  assert.equal(mode([]), null);
});

test("a sign step waits for the hand, holds, then gives spread shape numbers and what the reader said", () => {
  const r = new SignRunner("palm", 5, opts);
  assert.equal(r.frame(live(), 0).status, "wait");
  assert.match(r.frame(live(), 4000).line, /can't see your hand/);
  const frames = Array.from({ length: 20 }, (_, i) => [live({ hands: [hand(PALM, "out", i)] }), 4100 + i * 70]);
  const t = run(r, frames);
  assert.equal(t.status, "done");
  assert.equal(t.ok, true);
  assert.equal(t.sample.k, "hand");
  assert.equal(t.sample.f.length, 4);
  assert.equal(t.sample.f[0].length, 12);
  assert.equal(t.sample.said, "palm");
  assert.equal(t.sample.saidCount, 5);
});

test("two hands, the pen, the game check", () => {
  const c = new Count2Runner(10, opts);
  const t = run(c, Array.from({ length: 20 }, (_, i) => [live({ hands: [hand(PALM, "out"), hand(PALM, "out", 2)] }), i * 70]));
  assert.equal(t.sample.said, 10);
  assert.equal(t.sample.f.length, 2);
  const p = new PenRunner("point", opts);
  const frames = [];
  for (let i = 0; i < 20; i++) frames.push([live({ hands: [hand([0.05, 0.95, 0.95, 0.95])] }), i * 70]);
  for (let i = 0; i < 25; i++) frames.push([live({ hands: [hand(FIST, "side")] }), 2000 + i * 70]);
  const pt = run(p, frames);
  assert.equal(pt.status, "done");
  assert.ok(pt.sample.down.length > 0 && pt.sample.up.length > 0);
  const asked = [];
  const targets = [{ ask: "Show paper!", want: "palm" }, { ask: "Show rock!", want: "fist" }, { ask: "What is 2 + 3?", want: "", count: 5 }];
  const g = new GameRunner(targets, { ...opts, settleMs: 300 }, (a) => asked.push(a));
  const gf = [];
  let t0 = 0;
  for (const h of [hand(PALM, "out"), hand(PALM, "out"), hand(PALM, "out")]) {
    for (let i = 0; i < 25; i++) gf.push([live({ hands: [h] }), t0 + i * 70]);
    t0 += 25 * 70;
  }
  const gt = run(g, gf);
  assert.deepEqual(asked, targets.map((x) => x.ask));
  assert.equal(gt.status, "done");
  assert.deepEqual(gt.sample.rounds.map((r) => r.want ? r.said === r.want : r.saidCount === r.count), [true, false, true]);
  assert.equal(gt.ok, true, "2 of 3 is a pass");
  assert.equal(gameTargets("rps", 3, 1).length, 3);
});

test("face, head, body, gesture and scene steps", () => {
  const need = () => 0.5;
  const f = new FaceRunner("smile", need, (e, v) => v, { holdMs: 1000, waitMs: 3000 });
  const ft = run(f, Array.from({ length: 20 }, (_, i) => [live({ scores: { smile: 0.8, sad: 0.45, surprise: 0.1 } }), i * 70]));
  assert.deepEqual([ft.sample.expr, ft.sample.v, ft.sample.scores, ft.ok], ["smile", 0.8, { sad: 0.45 }, true]);
  const h = new HeadRunner("nod", 2000);
  h.frame(live({ head: { yaw: 0, pitch: 0 } }), 0);
  h.event("head", "nod", 500);
  const ht = run(h, Array.from({ length: 30 }, (_, i) => [live({ head: { yaw: 0, pitch: 0.1 } }), 100 + i * 70]));
  assert.equal(ht.sample.fired, true);
  assert.ok(ht.sample.seq.length >= 6 && ht.sample.seq.length % 3 === 0);
  const p = new PoseRunner(null, 1000);
  p.event("pose", "leanIn", 10);
  const pt = run(p, [[live({ body: [] }), 0], [live({ body: [] }), 1100]]);
  assert.deepEqual([pt.ok, pt.sample.fired], [false, ["leanIn"]]);
  const g = new GestureRunner("swipe", 3000);
  g.frame(live(), 0);
  const gt = g.frame(live({ gesture: { g: "swipeLeft", at: 50 } }), 100);
  assert.equal(gt.sample.fired, true);
  const s = new SceneRunner(1000);
  assert.equal(s.frame(live(), 0).status, "wait");
  const st = s.frame(live({ scene: { score: 60, tips: ["More light"], light: "dim", distance: "ok", angle: "ok" } }), 1200);
  assert.deepEqual([st.ok, st.sample.score, st.sample.tip], [false, 60, "More light"]);
});
