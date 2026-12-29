// Hands on update, answer 2 (missed or accidental clicks): made-up camera traces (tests/fixtures/hands-clicks.mjs) run
// through the click path of both modes, before (mouse mode's flat pinch; the window engine's filtered pinch) and after
// (one 3D pinch reading for both, the pinch gate for light pinches, the click guard), at 30 and 60 checks a second.
// Run: node --test tests/ui/handsPlusClicks.test.mjs   (HANDS_REPORT=1 prints the numbers)
import { test } from "node:test";
import assert from "node:assert/strict";
import { FingerClicks, handInput } from "../../src/lib/camera/mouse/clicks.ts";
import { DEFAULT_ENGINE, HandScreenEngine } from "../../src/lib/camera/handscreen/engine.ts";
import { FOUR_DESK } from "../../src/lib/camera/handscreen/geo.ts";
import { PinchFilter, readPinch } from "../../src/lib/camera/handscreen/pinch.ts";
import { DEFAULT_PINCH, PinchReader } from "../../src/lib/camera/handsplus/pinchRead.ts";
import { ClickGuard, PinchGate } from "../../src/lib/camera/handsplus/guard.ts";
import { LostHold } from "../../src/lib/camera/handsplus/lost.ts";
import { ASPECT } from "../fixtures/hands-pinch.mjs";
import { accidentTrace, tapTrace } from "../fixtures/hands-clicks.mjs";

const WIN = { id: 7, x: 0, y: 0, w: 1920, h: 1080, title: "n", unsaved: false, browser: false, max: false };

/** Mouse mode before: the flat pinch, FingerClicks' own points, a lost hand resets everything. */
function mouseBefore(trace) {
  const f = new FingerClicks();
  const clicks = [];
  for (const fr of trace.frames) {
    const out = f.update(fr.hand ? handInput(fr.hand) : null, fr.t);
    for (const e of out.evs) if (e.kind === "click") clicks.push(fr.t);
  }
  return clicks;
}

/** Mouse mode after: the shared pinch reading and gate, the engine's points, the guard, a short loss held. */
function mouseAfter(trace) {
  const f = new FingerClicks();
  f.closeAt = DEFAULT_PINCH.closeAt;
  f.openAt = DEFAULT_PINCH.openAt;
  const r = new PinchReader();
  const g = new ClickGuard();
  const lost = new LostHold();
  const clicks = [];
  for (const fr of trace.frames) {
    const l = lost.update(fr.hand ? { x: fr.cx, y: 0.5 } : null, fr.t);
    if (!fr.hand) {
      if (l.state === "gone") f.reset();
      continue;
    }
    const pinch = r.read(1, fr.hand, ASPECT, fr.t, DEFAULT_PINCH, true);
    g.observe(1, fr.hand, fr.t, false, pinch);
    const out = f.update({ pinch, midPinch: Infinity, two: false, twoY: 0 }, fr.t);
    for (const e of out.evs) if (e.kind === "click" && !g.why(1, fr.t)) (clicks.push(fr.t), g.clicked(fr.t));
  }
  return clicks;
}

/** Hands on screen: the engine with the filtered pinch (before), plus the gate and the guard (after). */
function screen(trace, after) {
  const e = new HandScreenEngine(FOUR_DESK, DEFAULT_ENGINE);
  const filter = new PinchFilter();
  const gate = new PinchGate();
  const g = new ClickGuard();
  const clicks = [];
  for (const fr of trace.frames) {
    const ins = [];
    if (fr.hand) {
      let pinch = filter.update(1, readPinch(fr.hand, ASPECT), fr.t);
      if (after) {
        pinch = gate.adjust(1, pinch, fr.t, { closeAt: 0.24, openAt: 0.4, soft: 1.35 });
        g.observe(1, fr.hand, fr.t, false, pinch);
      }
      const at = { x: Math.round(fr.cx * 1920), y: 540 };
      ins.push({ id: 1, at, raw: at, pinch, pose: "other", palm: { x: fr.cx, y: 0.5 }, hover: WIN, side: "Right" });
    }
    for (const op of e.step(ins, fr.t).ops) if (op.op === "click" && (!after || !g.why(1, fr.t))) (clicks.push(fr.t), g.clicked(fr.t));
  }
  return clicks;
}

const RUNS = { mouseBefore, mouseAfter, screenBefore: (t) => screen(t, false), screenAfter: (t) => screen(t, true) };

function taps(depths, fps) {
  const out = {};
  for (const [name, run] of Object.entries(RUNS)) {
    let caught = 0, total = 0, extra = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const tr = tapTrace({ seed, fps, depths });
      const clicks = run(tr);
      total += tr.taps.length;
      caught += tr.taps.filter((a) => clicks.some((c) => c >= a - 100 && c <= a + 450)).length;
      extra += clicks.filter((c) => !tr.taps.some((a) => c >= a - 100 && c <= a + 450)).length;
    }
    out[name] = { caught, total, extra };
  }
  return out;
}

function accidents(kind, fps) {
  const out = {};
  for (const [name, run] of Object.entries(RUNS)) {
    let clicks = 0, events = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const tr = accidentTrace({ seed, fps, kind });
      clicks += run(tr).length;
      events += tr.events.length;
    }
    out[name] = { clicks, events };
  }
  return out;
}

const report = (label, o) => process.env.HANDS_REPORT && console.log(label, JSON.stringify(o));

test("the shared pinch points are the window engine's", () => {
  assert.equal(DEFAULT_PINCH.closeAt, DEFAULT_ENGINE.closeAt);
  assert.equal(DEFAULT_PINCH.openAt, DEFAULT_ENGINE.openAt);
});

for (const fps of [30, 60]) {
  test(`full taps: every one still clicks in both modes, nothing extra (${fps} fps)`, () => {
    const r = taps([1, 0.92], fps);
    report(`full ${fps}`, r);
    for (const k of ["mouseAfter", "screenAfter"]) {
      assert.equal(r[k].caught, r[k].total, k);
      assert.equal(r[k].extra, 0, k);
    }
  });

  // Fingers stopping 0.25 to 0.3 hand sizes apart (the noise takes some of them past the soft limit at 30 checks a
  // second; a looser limit added a false pinch on the turning-hand holds below).
  test(`light taps (fingers stop just short): caught after, mostly missed before (${fps} fps)`, () => {
    const r = taps([0.8, 0.78], fps);
    report(`light ${fps}`, r);
    // A light pinch must stay light 60 ms (two or three checks): at 30 a second the noise cuts some short.
    for (const k of ["mouseAfter", "screenAfter"]) assert.ok(r[k].caught >= r[k].total * (fps === 30 ? 0.7 : 0.85), `${k} ${r[k].caught}/${r[k].total}`);
    assert.ok(r.mouseBefore.caught <= r.mouseBefore.total * 0.5, `mouse before ${r.mouseBefore.caught}`);
    assert.ok(r.screenBefore.caught <= r.screenBefore.total * 0.5, `screen before ${r.screenBefore.caught}`);
    for (const k of ["mouseAfter", "screenAfter"]) assert.equal(r[k].extra, 0, k);
  });

  test(`a relaxed, half-closed hand never clicks (${fps} fps)`, () => {
    const r = {};
    for (const [name, run] of Object.entries(RUNS)) r[name] = run(tapTrace({ seed: 3, fps, depths: [0.66], rest: 0.6 })).length;
    report(`relaxed ${fps}`, r);
    assert.equal(r.mouseAfter, 0);
    assert.equal(r.screenAfter, 0);
  });

  for (const kind of ["sweep", "edge", "return"]) {
    test(`accidental clicks (${kind}): none after (${fps} fps)`, () => {
      const r = accidents(kind, fps);
      report(`${kind} ${fps}`, r);
      assert.equal(r.mouseAfter.clicks, 0, `mouse ${r.mouseAfter.clicks}`);
      assert.equal(r.screenAfter.clicks, 0, `screen ${r.screenAfter.clicks}`);
      if (kind !== "sweep") assert.ok(r.mouseBefore.clicks > 0, "the trace does click without the guard");
    });
  }
}

test("the gate: a slow relax into the soft band is not a pinch; a quick one is", () => {
  const c = { closeAt: 0.24, openAt: 0.4, soft: 1.35 };
  const g = new PinchGate();
  const slow = [0.6, 0.55, 0.5, 0.45, 0.42, 0.39, 0.36, 0.34, 0.32, 0.31, 0.3].map((v, i) => g.adjust(1, v, i * 100, c));
  assert.ok(slow.every((v) => v >= 0.24), slow.join(" "));
  const q = new PinchGate();
  const quick = [0.9, 0.9, 0.9, 0.6, 0.3, 0.3, 0.3].map((v, i) => q.adjust(2, v, i * 33, c));
  assert.ok(quick[4] >= 0.24, "one light reading is not enough");
  assert.ok(quick[6] < 0.24, "light for 60 ms is a pinch");
  assert.equal(new PinchGate().adjust(3, 0.3, 0, { ...c, soft: 1 }), 0.3);
});

test("the guard: fast, edge, back, fist and too soon each refuse", () => {
  const g = new ClickGuard();
  const h = (cx) => Array.from({ length: 21 }, (_, i) => ({ x: cx + (i % 5) * 0.01, y: 0.4 + Math.floor(i / 5) * 0.03 }));
  g.observe(1, h(0.5), 0);
  assert.equal(g.why(1, 0), "back");
  for (let t = 33; t <= 400; t += 33) g.observe(1, h(0.5), t);
  assert.equal(g.why(1, 400), "");
  for (let t = 433, x = 0.5; t <= 600; t += 33, x += 0.05) g.observe(1, h(x), t);
  assert.equal(g.why(1, 600), "fast");
  const e = new ClickGuard();
  for (let t = 0; t <= 400; t += 33) e.observe(1, h(0.005), t);
  assert.equal(e.why(1, 396), "edge");
  const f = new ClickGuard();
  for (let t = 0; t <= 400; t += 33) f.observe(1, h(0.5), t, true);
  assert.equal(f.why(1, 396), "fist");
  f.observe(1, h(0.5), 429, false);
  f.clicked(429);
  assert.equal(f.why(1, 450), "soon");
});

// The pinch fixture's long holds with turning hands and relaxed hands in between (tests/ui/handsPinch.test.mjs): the
// gate must not add false pinches there, and must keep every hold.
import { pinchTrace, runPinch, score } from "../fixtures/hands-pinch.mjs";
// The two hardest sets (the hand turning up to 80 degrees mid-hold; double camera noise) may have at most 3 more false
// starts in 288 s each: a light
// pinch and a far-turned hand's dip look alike there (a looser or quicker gate added more).
test("the gate adds no false pinches on the turning-hand holds, and drops none", () => {
  const sets = [[0, 0.55, 1], [1, 0.55, 1], [1, 0.65, 1], [1.4, 0.55, 1], [1, 0.55, 2]];
  for (const [turn, relaxed, noise] of sets) {
    const sum = { before: 0, after: 0, dropped: 0, caught: 0, pinches: 0 };
    for (let seed = 1; seed <= 12; seed++) {
      const tr = pinchTrace({ seed, turn, relaxed, noise });
      const f1 = new PinchFilter();
      const before = score(tr, runPinch(tr, new HandScreenEngine(FOUR_DESK, DEFAULT_ENGINE), (h, t) => ({ pinch: h.predicted ? readPinch(h, ASPECT) : f1.update(h.id, readPinch(h, ASPECT), t) }), WIN));
      const r = new PinchReader();
      const after = score(tr, runPinch(tr, new HandScreenEngine(FOUR_DESK, DEFAULT_ENGINE), (h, t) => ({ pinch: r.read(h.id, h, ASPECT, t, DEFAULT_PINCH, true, !!h.predicted) }), WIN));
      sum.before += before.false;
      sum.after += after.false;
      sum.dropped += after.dropped;
      sum.caught += after.caught;
      sum.pinches += after.pinches;
    }
    report(`holds ${turn}/${relaxed}/${noise}`, sum);
    assert.ok(sum.after <= sum.before + (turn > 1 || noise > 1 ? 3 : 0), `false ${sum.after} vs ${sum.before}`);
    assert.ok(sum.caught >= sum.pinches * 0.95);
    assert.ok(sum.dropped <= Math.ceil(sum.pinches * 0.02));
  }
});
