// Advanced camera calibration without a camera: the live outline guide, adaptive holds with the per-item target,
// targeted drills that skip pairs already told apart, pen practice, the blind test, retries, setups per camera and
// light, and "Teach a new gesture". Run: node --test tests/ui
import { test } from "node:test";
import assert from "node:assert/strict";
import { handBox, onTarget, outlineRect, target } from "../../src/lib/camera/calib/outline.ts";
import { AdaptiveRunner, DrillRunner, pairSolid, Retry, TRACE_PATH, TraceRunner, verifyItems, VerifyRunner } from "../../src/lib/camera/calib/runners2.ts";
import { decodeSetups, DEFAULT_SETUP, LightHold, lightClass, mergeLists, pickSetup, removeSetup, setupSuffix } from "../../src/lib/camera/track/setups.ts";
import { CustomHold, CustomReader, customId, decodeCustom, upsertCustom } from "../../src/lib/camera/track/custom.ts";
import { gestureFrom, gestureLine, gestureTool } from "../../src/lib/camera/calib/gesture.ts";
import { features } from "../../src/lib/camera/track/handFeat.ts";
import { signSeeds } from "../../src/lib/camera/track/seeds.ts";
import { seeded, synthHand } from "../../src/lib/camera/track/synthHand.ts";

const hand = (curl, thumb = "tucked", o = {}) => {
  const h = synthHand({ curl, thumb, rnd: seeded(o.seed ?? 1), ...o });
  return Object.assign(h.image, { world: h.world });
};
const PALM = [0.05, 0.05, 0.05, 0.05];
const live = (o = {}) => ({ hands: [], scores: null, head: null, scene: null, gesture: null, body: null, ...o });
const run = (r, frames) => {
  let last;
  for (const [l, t] of frames) {
    last = r.frame(l, t);
    if (last.status === "done") break;
  }
  return last;
};
const frames = (h, n, t0 = 0, dt = 70) => Array.from({ length: n }, (_, i) => [live({ hands: [typeof h === "function" ? h(i) : h] }), t0 + i * dt]);

test("outline guide: where the hand is (mirrored), tips until it is there", () => {
  const h = hand(PALM, "out", { cx: 0.7, cy: 0.5, scale: 0.12 });
  const b = handBox(h);
  assert.ok(Math.abs(b.x - 0.3) < 0.08, "mirrored: right of the picture is the left as you see it");
  assert.equal(onTarget(b, target("left", "normal")).ok, true);
  assert.match(onTarget(b, target("right", "normal")).tip, /right/);
  assert.match(onTarget({ ...b, s: 0.05 }, target("left", "normal")).tip, /closer/);
  assert.match(onTarget({ ...b, s: 0.6 }, target("left", "normal")).tip, /back/);
  const r = outlineRect(target());
  assert.ok(r.x > 0 && r.y > 0 && r.w > 0 && r.h > 0);
});

test("adaptive holds: an easy sign stops early, a confusing one asks again and is flagged after five", () => {
  const o = { holdMs: 500, waitMs: 3000, samples: 4, target: 0.95, maxHolds: 5, prior: [] };
  const easy = new AdaptiveRunner({ sign: "palm", count: 5 }, null, { ...o, judge: () => ({ sign: "palm", count: 5 }) });
  const t1 = run(easy, frames(hand(PALM, "out"), 40));
  assert.equal(t1.status, "done");
  assert.equal(t1.ok, true);
  assert.equal(t1.sample.holds, 1, "already read right: one hold");
  // A reader that only gets it once it has seen two holds of yours.
  const learns = new AdaptiveRunner({ sign: "ok", count: null }, null, { ...o, judge: (f, extra) => ({ sign: extra.length >= 8 ? "ok" : "pinch", count: 0 }) });
  const t2 = run(learns, frames(hand(PALM, "out"), 200));
  assert.equal(t2.ok, true);
  assert.equal(t2.sample.holds, 3);
  assert.equal(t2.sample.said, "pinch", "what it read before learning");
  const never = new AdaptiveRunner({ sign: "ok", count: null }, null, { ...o, judge: () => ({ sign: "pinch", count: 0 }) });
  const t3 = run(never, frames(hand(PALM, "out"), 400));
  assert.deepEqual([t3.sample.holds, t3.sample.flagged, t3.ok], [5, true, false]);
  // The outline: no capture until the hand is in the green box.
  const placed = new AdaptiveRunner({ sign: "palm", count: 5 }, target("right", "normal"), { ...o, judge: () => ({ sign: "palm", count: 5 }) });
  const off = placed.frame(live({ hands: [hand(PALM, "out", { cx: 0.7, scale: 0.12 })] }), 0);
  assert.equal(off.status, "wait");
  assert.equal(off.guide, "amber");
  const on = run(placed, frames(hand(PALM, "out", { cx: 0.3, scale: 0.12 }), 30, 100));
  assert.equal(on.status, "done");
});

test("drills: skipped when the pair is already told apart, else alternated", () => {
  const ex = (l, n) => Array.from({ length: n }, (_, i) => ({ l, f: [i], count: null }));
  const good = (f, extra) => ({ sign: extra.find((e) => e.f === f) ? "x" : f[0] < 100 ? "a" : "b", count: 0 });
  assert.equal(pairSolid((f) => ({ sign: f[0] >= 100 ? "b" : "a", count: 0 }), ex("a", 4), ex("b", 4).map((e) => ({ ...e, f: [100 + e.f[0]] }))), true);
  assert.equal(pairSolid(() => ({ sign: "a", count: 0 }), ex("a", 4), ex("b", 4)), false);
  assert.equal(pairSolid(good, ex("a", 1), ex("b", 1)), false, "too few examples to tell");
  const o = { holdMs: 300, waitMs: 3000, samples: 3, target: 0.95, maxHolds: 2, prior: [], judge: () => ({ sign: "palm", count: 5 }) };
  const skip = new DrillRunner({ sign: "ok", count: null }, { sign: "pinch", count: null }, 2, o, true);
  assert.equal(skip.frame(live(), 0).sample.skipped, true);
  const d = new DrillRunner({ sign: "palm", count: 5 }, { sign: null, count: 4 }, 1, { ...o, judge: (f) => ({ sign: "palm", count: 5 }) }, false);
  const t = run(d, frames(hand(PALM, "out"), 300));
  assert.equal(t.status, "done");
  assert.equal(t.sample.items.length, 2);
  assert.equal(t.sample.items[1].flagged, true, "4 kept reading as 5");
});

test("pen practice, the blind test and retries", () => {
  const tip = (i) => TRACE_PATH[Math.min(TRACE_PATH.length - 1, Math.floor(i / 6))];
  const tr = new TraceRunner(TRACE_PATH, (f, now) => now % 700 > 50, (h) => tip(h.__i), "point");
  const tt = run(tr, Array.from({ length: 40 }, (_, i) => [live({ hands: [Object.assign(hand([0.05, 0.95, 0.95, 0.95]), { __i: i })] }), i * 70]));
  assert.equal(tt.status, "done");
  assert.ok(tt.sample.down.length > 0);
  assert.ok(tt.sample.breaks >= 0 && tt.sample.breaks < 0.5);
  assert.equal(TraceRunner.along(TRACE_PATH, TRACE_PATH[0]).t, 0);
  const items = verifyItems(6, 42, true);
  assert.equal(items.length, 6);
  assert.deepEqual(verifyItems(6, 42, true), items, "same seed, same test");
  assert.ok(items.every((it, i) => !i || it.want !== items[i - 1].want), "never the same twice in a row");
  const v = new VerifyRunner([{ kind: "sign", want: "palm", ask: "" }, { kind: "count", want: "5", ask: "" }, { kind: "face", want: "smile", ask: "" }], () => ({ sign: "palm", count: 5 }), () => 0.5, () => {}, 100, 300);
  const vt = run(v, Array.from({ length: 60 }, (_, i) => [live({ hands: [hand(PALM, "out")], scores: { smile: 0.2 } }), i * 50]));
  assert.deepEqual(vt.sample.items.map((x) => x.ok), [true, true, false]);
  let n = 0;
  const retry = new Retry(() => ({ frame: () => ({ status: "done", progress: 1, line: "", ok: ++n >= 2, sample: { k: "face", v: n } }) }), 3);
  let rt = retry.frame(live(), 0);
  assert.equal(rt.status, "watch");
  rt = retry.frame(live(), 1000);
  assert.deepEqual([rt.status, rt.ok, rt.sample.tries, rt.sample.flagged], ["done", true, 2, false]);
});

test("setups: picked by camera and light, a new one copies the closest, steady light only, merge and delete", () => {
  assert.equal(lightClass("dark"), "dim");
  assert.equal(lightClass("flat"), "normal");
  let sl = decodeSetups(null);
  let r = pickSetup(sl, "cam1", "normal", "Logitech", 0);
  assert.deepEqual([r.id, r.created, r.copyFrom], [DEFAULT_SETUP, true, null]);
  sl = r.list;
  r = pickSetup(sl, "cam1", "dim", "Logitech", 1);
  assert.deepEqual([r.id, r.created, r.copyFrom], ["s1", true, DEFAULT_SETUP]);
  assert.equal(r.list.list[1].name, "Logitech · dim light");
  sl = r.list;
  assert.equal(pickSetup(sl, "cam1", "normal", "", 2).id, DEFAULT_SETUP, "back to the first");
  assert.equal(pickSetup(sl, "cam2", "dim", "", 3).copyFrom, "s1", "another camera copies the active one");
  assert.deepEqual(decodeSetups(JSON.stringify(sl)), sl);
  assert.equal(setupSuffix(DEFAULT_SETUP), "");
  assert.equal(setupSuffix("s1"), "#s1");
  assert.equal(removeSetup(sl, "s1").list.length, 1);
  assert.equal(removeSetup(removeSetup(sl, "s1"), DEFAULT_SETUP).list.length, 1, "never the last one");
  const hold = new LightHold(60_000);
  assert.equal(hold.update("dim", 0), null);
  assert.equal(hold.update("dim", 30_000), null);
  assert.equal(hold.update("normal", 40_000), null, "a passing cloud starts over");
  assert.equal(hold.update("normal", 100_000), "normal");
  const m = mergeLists([{ l: "a", t: 1, f: [1] }, { l: "a", t: 2, f: [2] }], [{ l: "a", t: 2, f: [2] }, { l: "b", t: 3, f: [3] }]);
  assert.deepEqual(m.map((x) => x.t), [1, 2, 3]);
});

test("teach a new gesture: named, captured, read as itself and never as a built-in sign", () => {
  const spock = (seed) => features(...(() => {
    const h = synthHand({ curl: [0.05, 0.05, 0.95, 0.05], thumb: "out", rnd: seeded(seed), noise: 0.01 });
    return [h.image, h.world];
  })());
  const g = { id: customId("Spock salute!"), name: "Spock salute", cmd: "open notes", ex: [1, 2, 3, 4, 5, 6].map(spock), t: 1 };
  assert.equal(g.id, "spock-salute");
  const reader = new CustomReader([g], signSeeds());
  assert.equal(reader.read(spock(99)), "spock-salute");
  const peace = synthHand({ curl: [0.05, 0.05, 0.95, 0.95], thumb: "tucked", rnd: seeded(5) });
  assert.equal(reader.read(features(peace.image, peace.world)), null, "a peace sign is not it");
  assert.equal(new CustomReader([], signSeeds()).read(spock(1)), null);
  const hold = new CustomHold(600);
  assert.equal(hold.update("spock-salute", 0), null);
  assert.equal(hold.update("spock-salute", 700), "spock-salute");
  assert.equal(hold.update("spock-salute", 900), null, "once until the hand changes");
  assert.equal(upsertCustom([g], { ...g, ex: [spock(7)] })[0].ex.length, 7, "builds on the old examples");
  assert.deepEqual(decodeCustom(JSON.parse(JSON.stringify([g]))), [g]);
  assert.deepEqual(decodeCustom([{ id: "x", name: "x", cmd: "", ex: [[1]] }]), []);
  const tool = gestureTool();
  assert.equal(tool.steps[0].kind, "name");
  assert.equal(tool.steps.filter((s) => s.kind === "custom").length, 5);
  const all = { "gesture.name": [{ at: 1, value: { k: "name", name: "Spock salute", cmd: "open notes" } }], "gesture.c1": [{ at: 2, value: { k: "hand", sign: "custom", f: g.ex } }] };
  const r = gestureFrom(all, 5);
  assert.equal(r.gesture.id, "spock-salute");
  assert.equal(r.gesture.ex.length, 6);
  assert.equal(gestureFrom({ "gesture.c1": all["gesture.c1"] }, 5).gesture, null);
  assert.match(gestureLine(r.gesture, false).note, /once you turn it on \(Camera → Gestures\)/);
});
